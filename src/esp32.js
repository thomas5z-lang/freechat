// ESP32-Werkzeuge, komplett portabel im Datenordner (auf dem Stick):
// arduino-cli + ESP32-Boardpaket + Bibliotheken liegen in FreeChat-Daten/werkzeuge/arduino.
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const IS_WIN = process.platform === 'win32';
const ESP32_INDEX = 'https://espressif.github.io/arduino-esp32/package_esp32_index.json';

// Gängige Boards → FQBN
const BOARDS = {
  'esp32': 'esp32:esp32:esp32',
  'esp32-devkit': 'esp32:esp32:esp32',
  'esp32-s3': 'esp32:esp32:esp32s3',
  'esp32-s3-zero': 'esp32:esp32:esp32s3',
  'esp32-c3': 'esp32:esp32:esp32c3',
  'esp32-c3-mini': 'esp32:esp32:esp32c3',
  'esp32-c6': 'esp32:esp32:esp32c6',
  'esp32-s2': 'esp32:esp32:esp32s2',
  'esp32-cam': 'esp32:esp32:esp32cam',
  'wemos-d1-mini32': 'esp32:esp32:d1_mini32'
};
const fqbnFor = b => { const k = String(b || 'esp32').toLowerCase().trim(); return k.includes(':') ? k : (BOARDS[k] || BOARDS['esp32']); };

class Esp32Tools {
  constructor(store) {
    this.root = path.join(store.dir, 'werkzeuge', 'arduino');
    this.bin = path.join(this.root, IS_WIN ? 'arduino-cli.exe' : 'arduino-cli');
    this.config = path.join(this.root, 'arduino-cli.yaml');
    this.sketches = path.join(store.filesDir, 'esp32');
    this.setupRunning = null;
  }

  status() {
    const cli = fs.existsSync(this.bin);
    const core = fs.existsSync(path.join(this.root, 'data', 'packages', 'esp32', 'hardware', 'esp32'));
    return { eingerichtet: cli && core, arduinoCli: cli, esp32Paket: core, ordner: this.root };
  }

  writeConfig() {
    fs.mkdirSync(this.root, { recursive: true });
    const y = [
      'board_manager:', '  additional_urls:', `    - ${ESP32_INDEX}`,
      'directories:', `  data: ${JSON.stringify(path.join(this.root, 'data'))}`, `  downloads: ${JSON.stringify(path.join(this.root, 'downloads'))}`, `  user: ${JSON.stringify(path.join(this.root, 'user'))}`,
      // Zwischenstände beim Kompilieren ebenfalls auf dem Stick – sonst landen sie unter AppData des fremden PCs
      'build_cache:', `  path: ${JSON.stringify(path.join(this.root, 'cache'))}`,
      'updater:', '  enable_notification: false', 'metrics:', '  enabled: false', ''
    ].join('\n');
    fs.writeFileSync(this.config, y, 'utf8');
  }

  // arduino-cli ausführen; log(text) bekommt die Ausgabe live
  cli(args, { timeoutMs = 30 * 60e3, log } = {}) {
    return new Promise(resolve => {
      const tmp = path.join(this.root, 'tmp');
      try { fs.mkdirSync(tmp, { recursive: true }); } catch {}
      const env = { ...process.env, TEMP: tmp, TMP: tmp, TMPDIR: tmp };
      const child = spawn(this.bin, [...args, '--config-file', this.config], { cwd: this.root, windowsHide: true, env });
      let out = '';
      const shown = {};
      // Fortschrittsbalken von arduino-cli zu gut lesbaren Zeilen in 10-%-Schritten zusammenfassen
      const tidy = s => s.replace(/([\w:.@+-]+) [\d.]+ (?:[KMG]i)?B \/ [\d.]+ ([KMG]i)?B\s+([\d.]+)%(?: \d+m\d+s)?/g, (m, item, unit, pct) => {
        const step = Math.floor(Number(pct) / 10) * 10;
        if ((shown[item] ?? -1) >= step) return '';
        shown[item] = step;
        return `${item}: ${step} %\n`;
      }).replace(/([\w:.@+-]+) heruntergeladen/g, '$1: fertig\n');
      const add = b => { const s = b.toString('utf8'); out += s; if (out.length > 200000) out = out.slice(-100000); if (log) { const t = tidy(s); if (t.trim()) log(t); } };
      child.stdout.on('data', add); child.stderr.on('data', add);
      const t = setTimeout(() => { try { child.kill(); } catch {} }, timeoutMs);
      child.on('error', e => { clearTimeout(t); resolve({ code: -1, out: 'Start fehlgeschlagen: ' + e.message }); });
      child.on('close', code => { clearTimeout(t); resolve({ code, out }); });
    });
  }

  async downloadCli(log, fetchImpl = fetch) {
    const plat = IS_WIN ? 'Windows_64bit.zip' : process.arch === 'arm64' ? 'macOS_ARM64.tar.gz' : 'macOS_64bit.tar.gz';
    const url = 'https://downloads.arduino.cc/arduino-cli/arduino-cli_latest_' + plat;
    log && log(`Lade arduino-cli herunter …\n`);
    const res = await fetchImpl(url, { redirect: 'follow' });
    if (!res.ok) throw new Error('Download fehlgeschlagen: HTTP ' + res.status);
    const buf = Buffer.from(await res.arrayBuffer());
    fs.mkdirSync(this.root, { recursive: true });
    if (IS_WIN) {
      const JSZip = require('jszip');
      const zip = await JSZip.loadAsync(buf);
      const f = zip.file('arduino-cli.exe');
      if (!f) throw new Error('arduino-cli.exe nicht im Archiv');
      fs.writeFileSync(this.bin, await f.async('nodebuffer'));
    } else {
      const tgz = path.join(this.root, 'cli.tar.gz');
      fs.writeFileSync(tgz, buf);
      await new Promise((ok, fail) => spawn('tar', ['-xzf', tgz, '-C', this.root, 'arduino-cli']).on('close', c => (c === 0 ? ok() : fail(new Error('Entpacken fehlgeschlagen')))));
      fs.unlinkSync(tgz);
      fs.chmodSync(this.bin, 0o755);
    }
    log && log(`arduino-cli bereit (${(buf.length / 1e6).toFixed(1)} MB).\n`);
  }

  // Einmalige Einrichtung (dauert je nach Stick/Internet 5–30 Minuten)
  async setup(log, fetchImpl) {
    if (this.setupRunning) return this.setupRunning;
    this.setupRunning = (async () => {
      try {
        // Platz prüfen: Download ~1,6 GB + entpackt ~6 GB
        if (!fs.existsSync(path.join(this.root, 'data', 'packages', 'esp32'))) {
          let free = Infinity; try { const s = fs.statfsSync(fs.existsSync(this.root) ? this.root : path.dirname(this.root)); free = s.bavail * s.bsize; } catch {}
          if (free < 8e9) return { ok: false, fehler: `Zu wenig Platz auf dem Stick: ${(free / 1e9).toFixed(1).replace('.', ',')} GB frei, für die ESP32-Werkzeuge werden etwa 8 GB gebraucht. Empfohlen ist ein Stick mit mindestens 32 GB.` };
        }
        if (!fs.existsSync(this.bin)) await this.downloadCli(log, fetchImpl);
        this.writeConfig();
        log && log('Lade die Liste der Boardpakete …\n');
        let r = await this.cli(['core', 'update-index'], { log });
        if (r.code !== 0) return { ok: false, fehler: 'update-index fehlgeschlagen', ausgabe: tail(r.out) };
        log && log('Installiere das ESP32-Boardpaket (groß – bitte Geduld, auf einem USB-Stick kann das 10–30 Minuten dauern) …\n');
        r = await this.cli(['core', 'install', 'esp32:esp32'], { log, timeoutMs: 90 * 60e3 });
        if (r.code !== 0) return { ok: false, fehler: 'ESP32-Paket konnte nicht installiert werden', ausgabe: tail(r.out) };
        log && log('\n✔ ESP32-Werkzeuge sind eingerichtet.\n');
        return { ok: true, ...this.status() };
      } catch (e) {
        return { ok: false, fehler: e.message };
      } finally { this.setupRunning = null; }
    })();
    return this.setupRunning;
  }

  async ports() {
    if (!this.status().arduinoCli) return { ok: false, fehler: 'ESP32-Werkzeuge sind noch nicht eingerichtet (Werkzeug „esp32_einrichten“ oder Einstellungen → ESP32).' };
    const r = await this.cli(['board', 'list', '--format', 'json'], { timeoutMs: 30000 });
    try {
      const i = Math.min(...['{', '['].map(ch => r.out.indexOf(ch)).filter(x => x >= 0));
      const j = JSON.parse(r.out.slice(i));
      const list = (Array.isArray(j) ? j : (j.detected_ports || [])).map(p => {
        const port = p.port || p;
        const vid = port.properties && port.properties.vid;
        return { port: port.address, beschreibung: port.label || port.protocol_label, usb: vid ? `${vid}:${port.properties.pid || ''}` : undefined, board: ((p.matching_boards || [])[0] || {}).name };
      }).filter(p => p.port && !/^\/dev\/tty\.(Bluetooth|debug)/.test(p.port));
      const usb = list.filter(p => p.usb);
      return { ok: true, ports: list, usbGeraete: usb.length, hinweis: usb.length ? undefined : 'Kein USB-Gerät gefunden (COM1 o. ä. sind eingebaute Anschlüsse). ESP32 per USB-Datenkabel anschließen; evtl. fehlt der USB-Treiber (CP210x oder CH340).' };
    } catch { return { ok: false, fehler: 'Ports konnten nicht gelesen werden', ausgabe: tail(r.out) }; }
  }

  // Sketch speichern, Bibliotheken installieren, kompilieren und optional hochladen
  async build({ name, code, board, port, bibliotheken = [], hochladen = true }, log) {
    const st = this.status();
    if (!st.eingerichtet) return { ok: false, fehler: 'ESP32-Werkzeuge sind noch nicht eingerichtet. Rufe zuerst „esp32_einrichten“ auf (einmalig, lädt ca. 6 GB auf dem Stick, ca. 8 GB müssen frei sein).' };
    const safe = String(name || 'sketch').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 40) || 'sketch';
    const dir = path.join(this.sketches, safe);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, safe + '.ino'), String(code || ''), 'utf8');
    this.writeConfig(); // ältere Einrichtungen bekommen so auch den Cache-Pfad auf dem Stick
    let fqbn = fqbnFor(board);
    const buildDir = path.join(this.root, 'build', safe);
    // Port schon vor dem Kompilieren klären: ESP32-S3/C3/C6 am eingebauten USB brauchen „USB CDC On Boot“, sonst bleibt der serielle Monitor leer
    let portInfo = null;
    if (hochladen) {
      const p = await this.ports();
      const usb = (p.ports || []).filter(x => x.usb && !/bluetooth/i.test(x.beschreibung || ''));
      if (port) portInfo = (p.ports || []).find(x => String(x.port).toLowerCase() === String(port).toLowerCase()) || null;
      else if (usb.length === 1) { portInfo = usb[0]; port = usb[0].port; }
      else return { ok: false, sketch: `esp32/${safe}/${safe}.ino`, board: fqbn, fehler: usb.length ? 'Mehrere Geräte gefunden – bitte Port angeben' : 'Kein ESP32 per USB gefunden – bitte anschließen (Datenkabel; beim ESP32-S3/C3 notfalls BOOT-Taste beim Einstecken gedrückt halten)', ports: p.ports };
    }
    if (portInfo && /303a/i.test(portInfo.usb || '') && /:esp32(s3|c3|c6|h2)$/.test(fqbn)) fqbn += ':CDCOnBoot=cdc';
    const result = { sketch: `esp32/${safe}/${safe}.ino`, board: fqbn };
    for (const lib of bibliotheken || []) {
      log && log(`Bibliothek „${lib}“ …\n`);
      const r = await this.cli(['lib', 'install', String(lib)], { log, timeoutMs: 10 * 60e3 });
      if (r.code !== 0) { result.bibliothek_warnung = (result.bibliothek_warnung || '') + `${lib}: ${tail(r.out, 300)}\n`; }
    }
    log && log('Kompiliere …\n');
    const c = await this.cli(['compile', '--fqbn', fqbn, '--build-path', buildDir, dir], { log, timeoutMs: 20 * 60e3 });
    result.kompiliert = c.code === 0;
    if (c.code !== 0) return { ok: false, ...result, fehler: 'Kompilieren fehlgeschlagen – siehe ausgabe', ausgabe: compileErrors(c.out) };
    const size = c.out.match(/(Sketch uses|Der Sketch verwendet|Sketch verwendet)[^\n]*/);
    if (size) result.groesse = size[0];
    if (!hochladen) return { ok: true, ...result };
    log && log(`Lade auf ${port} hoch …\n`);
    const u = await this.cli(['upload', '-p', port, '--fqbn', fqbn, '--input-dir', buildDir, dir], { log, timeoutMs: 10 * 60e3 });
    result.port = port;
    result.hochgeladen = u.code === 0;
    if (u.code !== 0) return { ok: false, ...result, fehler: 'Hochladen fehlgeschlagen', ausgabe: tail(u.out, 2000), tipp: 'Falls „Failed to connect“: BOOT-Taste beim Start des Hochladens gedrückt halten; anderes USB-Kabel (Datenkabel) probieren.' };
    return { ok: true, ...result };
  }

  // Serielle Ausgabe für einige Sekunden mitlesen
  async monitor({ port, baud = 115200, sekunden = 8 }) {
    if (!this.status().arduinoCli) return { ok: false, fehler: 'ESP32-Werkzeuge sind noch nicht eingerichtet.' };
    if (!port) { const p = await this.ports(); const usb = (p.ports || []).filter(x => x.usb); if (usb.length === 1) port = usb[0].port; else return { ok: false, fehler: usb.length ? 'Mehrere Geräte – bitte Port angeben' : 'Kein ESP32 per USB gefunden', ports: p.ports }; }
    const secs = Math.min(60, Math.max(2, Number(sekunden) || 8));
    const r = await this.cli(['monitor', '-p', port, '--config', `baudrate=${Number(baud) || 115200}`, '--quiet'], { timeoutMs: secs * 1000 });
    return { ok: true, port, baud: Number(baud) || 115200, sekunden: secs, ausgabe: tail(r.out.replace(/\r/g, ''), 6000) || '(keine Ausgabe – richtiger Port und Baudrate? Läuft das Programm?)' };
  }
}

function tail(s, n = 4000) { s = String(s || '').trim(); return s.length > n ? '…' + s.slice(-n) : s; }
// Bei Kompilierfehlern nur die relevanten Zeilen zurückgeben
function compileErrors(out) {
  const lines = String(out).split(/\r?\n/);
  const rel = lines.filter(l => /error|Error|fatal|undefined reference|was not declared|No such file|expected/.test(l));
  return (rel.length ? rel.slice(0, 40).join('\n') : tail(out, 3000)).slice(0, 4000);
}

module.exports = { Esp32Tools, BOARDS, fqbnFor };
