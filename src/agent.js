// Arbeitsmodus: FreeChat arbeitet größere Aufgaben selbstständig in vielen Schritten ab (wie Claude).
// Automatisch an, sobald ein Turbo-Modell gewählt ist; für die kostenlosen Modelle per Schalter.
// Grundregeln: Alles passiert auf dem Stick. Andere Ordner nur nach ausdrücklicher Freigabe.
// Software wird portabel auf den Stick geladen; eine echte Installation auf dem PC nur einzeln freigegeben.
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const fn = (name, description, properties, required = []) => ({ type: 'function', function: { name, description, parameters: { type: 'object', properties, required } } });

const AGENT_TOOLS = [
  fn('fortschritt', 'Arbeitsmodus: Zeigt dem Nutzer deinen Plan als Abhakliste. Am Anfang einer größeren Aufgabe aufrufen und nach jedem erledigten Schritt mit aktualisiertem Stand erneut.', {
    schritte: { type: 'array', items: { type: 'object', properties: { text: { type: 'string' }, erledigt: { type: 'boolean' } }, required: ['text'] } }
  }, ['schritte']),
  fn('herunterladen', 'Lädt eine Datei aus dem Internet (nur https) auf den Stick – z. B. eine portable Software. Mit „als_werkzeug“ landet sie in FreeChat-Daten/werkzeuge/<ordnername> (ZIP wird entpackt) und ist danach in „befehl_ausfuehren“ direkt aufrufbar. Nur offizielle Quellen der Hersteller benutzen.', {
    url: { type: 'string', description: 'https-Adresse der Datei' },
    als_werkzeug: { type: 'boolean', description: 'true = portable Software nach werkzeuge/<ordnername>; false = nach Dateien/Downloads' },
    ordnername: { type: 'string', description: 'bei als_werkzeug: Ordnername, z. B. "7zip"' },
    dateiname: { type: 'string', description: 'optional' },
    entpacken: { type: 'boolean', description: 'ZIP-Dateien entpacken (Standard: bei als_werkzeug ja)' },
    zweck: { type: 'string', description: 'Ein Satz für den Nutzer: wofür' }
  }, ['url', 'zweck']),
  fn('software_installieren', 'Installiert ein Programm FEST AUF DEM PC über winget (nicht auf dem Stick!). Nur benutzen, wenn der Nutzer ausdrücklich eine Installation auf dem PC will oder es keine portable Version gibt – vorher fragen. Jede Installation wird einzeln freigegeben.', {
    paket: { type: 'string', description: 'winget-Paket-ID, z. B. "Python.Python.3.13" oder "Git.Git"' },
    zweck: { type: 'string', description: 'Ein Satz für den Nutzer: wofür' }
  }, ['paket', 'zweck']),
  fn('ordner_freigeben', 'Fragt den Nutzer, ob du für diesen Chat in einem Ordner AUSSERHALB des Sticks arbeiten darfst (lesen, schreiben, Befehle darin). Nur wenn der Nutzer einen solchen Ordner nennt oder die Aufgabe es zwingend braucht.', {
    pfad: { type: 'string', description: 'vollständiger Pfad, z. B. "C:\\\\Users\\\\Max\\\\Documents\\\\Projekt"' },
    grund: { type: 'string', description: 'warum' }
  }, ['pfad', 'grund'])
];
// Nur mit Turbo: Programmier-Werkzeuge für größere Projekte (gezielt ändern, suchen, Abschnitte lesen, Node.js portabel)
const DEV_TOOLS = [
  fn('datei_bearbeiten', 'Ändert eine Textdatei GEZIELT: ersetzt genau eine Textstelle durch neuen Text (wie Suchen & Ersetzen). Für Code statt die ganze Datei neu zu schreiben. „alt“ muss exakt (inkl. Einrückung) und eindeutig in der Datei vorkommen – vorher mit „code_lesen“ oder „code_suchen“ nachsehen. Mehrere Änderungen = mehrere Aufrufe.', {
    datei: { type: 'string', description: 'Pfad (relativ im Dateien-Ordner oder absolut in einem freigegebenen Ordner)' },
    alt: { type: 'string', description: 'exakter bisheriger Text' },
    neu: { type: 'string', description: 'neuer Text' },
    alle: { type: 'boolean', description: 'true = alle Vorkommen ersetzen (sonst muss „alt“ eindeutig sein)' }
  }, ['datei', 'alt', 'neu']),
  fn('code_lesen', 'Liest einen Abschnitt einer Textdatei MIT Zeilennummern (max. 400 Zeilen pro Aufruf). Für große Dateien statt alles zu laden.', {
    datei: { type: 'string' }, von_zeile: { type: 'integer', description: 'Standard 1' }, bis_zeile: { type: 'integer', description: 'Standard von_zeile+299' }
  }, ['datei']),
  fn('code_suchen', 'Sucht Text oder einen regulären Ausdruck in allen Dateien eines Ordners (rekursiv; node_modules, .git, dist werden übersprungen). Liefert Datei:Zeile: Text.', {
    muster: { type: 'string', description: 'Suchtext oder RegEx' },
    ordner: { type: 'string', description: 'Ordner (Standard: Dateien-Ordner)' },
    dateien: { type: 'string', description: 'optional: Dateiendungen, z. B. "js,html,css"' },
    regex: { type: 'boolean', description: 'muster als regulären Ausdruck behandeln' }
  }, ['muster']),
  fn('node_einrichten', 'Lädt die aktuelle LTS-Version von Node.js (inkl. npm) PORTABEL auf den Stick (FreeChat-Daten/werkzeuge/node). Danach sind „node“ und „npm“ in befehl_ausfuehren nutzbar; npm- und Electron-Zwischenspeicher liegen automatisch auf dem Stick.', {})
];
const DEV_NAMES = new Set(DEV_TOOLS.map(t => t.function.name));
const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'release', '_cache', '_downloads']);

const AGENT_NAMES = new Set([...AGENT_TOOLS.map(t => t.function.name), ...DEV_NAMES]);

const AGENT_PROMPT = ' ARBEITSMODUS ist aktiv: Du darfst größere Aufgaben selbstständig in vielen Schritten erledigen. Vorgehen: 1) Plan mit „fortschritt“ zeigen, 2) Schritt für Schritt umsetzen, 3) jedes Ergebnis prüfen (z. B. Programm ausführen, Datei lesen) und Fehler selbst beheben, 4) „fortschritt“ aktualisieren, 5) am Ende kurz zusammenfassen, was erledigt ist und was der Nutzer noch tun muss. Regeln: Arbeite standardmäßig NUR auf dem Stick (Dateien-Ordner; Befehle starten dort). Fremde Ordner nur nach „ordner_freigeben“. Software bevorzugt portabel mit „herunterladen“ (als_werkzeug) auf den Stick laden – nur von offiziellen Hersteller-Seiten. Eine feste Installation auf dem PC („software_installieren“) nur, wenn der Nutzer es ausdrücklich will. Niemals Passwörter, Zahlungen, Löschen außerhalb des Sticks oder Systemeinstellungen ohne ausdrücklichen Auftrag. Frage nach, wenn etwas unklar ist, statt zu raten.';

// „Turbo-Rechte“: bezahltes Turbo-Modell ODER ein fest gewähltes lokales Modell mit dem Schalter „wie Turbo behandeln“
function isLocalPower(settings) { return !!(settings && settings.fixedModel && settings.fixedModel.startsWith('lokal:') && settings.lokal && settings.lokal.wieTurbo); }
function isTurbo(settings) { return !!(settings && settings.fixedModel && (settings.fixedModel.startsWith('turbo:') || isLocalPower(settings))); }

const DEV_PROMPT = ' PROGRAMMIER-WERKZEUGE (Turbo): Bei Code-Projekten erst mit „code_suchen“/„code_lesen“ orientieren, dann mit „datei_bearbeiten“ gezielt ändern (nicht ganze große Dateien neu schreiben). Lange Befehle (npm install, Builds) mit „max_minuten“ in befehl_ausfuehren (bis 20). Node.js bei Bedarf mit „node_einrichten“ portabel auf den Stick holen. Ergebnisse immer testen.';

// Umgebung für Befehle: Werkzeuge im PATH; mit Turbo zusätzlich alle Zwischenspeicher (npm, Electron, pip …) auf dem Stick
function commandEnv(werkzeugeDir, turbo) {
  const extra = toolPaths(werkzeugeDir);
  const env = { ...process.env };
  if (turbo) {
    const c = path.join(werkzeugeDir, '_cache');
    const npmGlobal = path.join(werkzeugeDir, 'npm-global');
    Object.assign(env, {
      npm_config_cache: path.join(c, 'npm'), npm_config_prefix: npmGlobal, npm_config_update_notifier: 'false', npm_config_fund: 'false',
      ELECTRON_CACHE: path.join(c, 'electron'), ELECTRON_BUILDER_CACHE: path.join(c, 'electron-builder'),
      PIP_CACHE_DIR: path.join(c, 'pip'), PLAYWRIGHT_BROWSERS_PATH: path.join(c, 'playwright'), YARN_CACHE_FOLDER: path.join(c, 'yarn')
    });
    extra.unshift(npmGlobal, path.join(npmGlobal, 'bin'));
  }
  if (extra.length) {
    const cur = process.env.PATH || process.env.Path || '';
    delete env.Path; env.PATH = extra.join(path.delimiter) + path.delimiter + cur;
  }
  return env;
}

function isActive(settings) {
  return !!(isTurbo(settings) || (settings.arbeitsmodus && settings.arbeitsmodus.frei));
}

// Werkzeug-Ordner (und deren bin-Unterordner) für Befehle in den PATH
function toolPaths(werkzeugeDir) {
  const out = [];
  try {
    for (const d of fs.readdirSync(werkzeugeDir, { withFileTypes: true })) {
      if (!d.isDirectory()) continue;
      const base = path.join(werkzeugeDir, d.name);
      out.push(base);
      for (const sub of ['bin', 'cmd', 'Scripts']) if (fs.existsSync(path.join(base, sub))) out.push(path.join(base, sub));
      // ZIPs mit genau einem Unterordner (z. B. tool-1.2/…)
      try { const inner = fs.readdirSync(base, { withFileTypes: true }).filter(x => x.isDirectory()); if (inner.length === 1) { const ib = path.join(base, inner[0].name); out.push(ib); if (fs.existsSync(path.join(ib, 'bin'))) out.push(path.join(ib, 'bin')); } } catch {}
    }
  } catch {}
  return out;
}

function freeBytes(dir) { try { const s = fs.statfsSync(dir); return s.bavail * s.bsize; } catch { return Infinity; } }

async function download(url, target, { progress, signal, maxBytes = 4 * 1024 ** 3 } = {}) {
  const res = await fetch(url, { redirect: 'follow', signal, headers: { 'User-Agent': 'FreeChat (portable KI-Chat)' } });
  if (!res.ok) throw new Error('Download fehlgeschlagen: HTTP ' + res.status);
  const len = Number(res.headers.get('content-length')) || 0;
  if (len > maxBytes) throw new Error('Datei zu groß (' + Math.round(len / 1e6) + ' MB)');
  if (len && freeBytes(path.dirname(target)) < len * 2.2) throw new Error('Zu wenig Platz auf dem Stick');
  const tmp = target + '.teil';
  const fh = fs.openSync(tmp, 'w');
  let got = 0, lastLog = 0;
  try {
    const reader = res.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      got += value.length;
      if (got > maxBytes) throw new Error('Datei zu groß');
      fs.writeSync(fh, Buffer.from(value));
      if (progress && Date.now() - lastLog > 1500) { lastLog = Date.now(); progress(`Lade … ${Math.round(got / 1e6)} MB${len ? ' von ' + Math.round(len / 1e6) + ' MB' : ''}\n`); }
    }
  } finally { fs.closeSync(fh); }
  fs.renameSync(tmp, target);
  return got;
}

function unzip(zipFile, destDir) {
  fs.mkdirSync(destDir, { recursive: true });
  return new Promise((resolve, reject) => {
    if (process.platform === 'win32') {
      const ps = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', 'Expand-Archive -LiteralPath $env:FC_ZIP -DestinationPath $env:FC_DEST -Force'], { windowsHide: true, env: { ...process.env, FC_ZIP: zipFile, FC_DEST: destDir } });
      let err = ''; ps.stderr.on('data', d => (err += d));
      ps.on('close', code => (code === 0 ? resolve() : reject(new Error('Entpacken fehlgeschlagen: ' + err.slice(0, 200)))));
    } else {
      const p = spawn('unzip', ['-o', '-q', zipFile, '-d', destDir]);
      p.on('error', reject); p.on('close', code => (code === 0 ? resolve() : reject(new Error('Entpacken fehlgeschlagen'))));
    }
  });
}

function winget(paket) {
  return new Promise(resolve => {
    if (process.platform !== 'win32') return resolve({ ok: false, fehler: 'winget gibt es nur unter Windows' });
    const args = ['install', '--id', paket, '-e', '--accept-package-agreements', '--accept-source-agreements', '--disable-interactivity'];
    const p = spawn('winget', args, { windowsHide: true });
    let out = '';
    p.stdout.on('data', d => (out += d)); p.stderr.on('data', d => (out += d));
    p.on('error', e => resolve({ ok: false, fehler: 'winget nicht gefunden: ' + e.message }));
    const t = setTimeout(() => { try { p.kill(); } catch {} }, 20 * 60e3);
    p.on('close', code => { clearTimeout(t); resolve({ ok: code === 0, exitcode: code, ausgabe: out.replace(/[\r\b]/g, '').replace(/[-\\|/] *\n/g, '').slice(-3000) }); });
  });
}

class Agent {
  constructor(runner) {
    this.r = runner;
    this.folders = new Map(); // chatId -> Set(abs. Pfad)
  }
  has(name) { return AGENT_NAMES.has(name); }
  isDev(name) { return DEV_NAMES.has(name); }
  werkzeuge() { return path.join(this.r.store.dir, 'werkzeuge'); }

  granted(chatId, settings) {
    const s = new Set((settings && settings.freigegebeneOrdner) || []);
    for (const p of this.folders.get(chatId) || []) s.add(p);
    return [...s].map(p => path.resolve(p));
  }
  // Liegt ein absoluter Pfad in einem freigegebenen Ordner (oder auf dem Stick im Datenordner)?
  allowedAbs(full, chatId, settings) {
    const f = path.resolve(full);
    const norm = s => (process.platform === 'win32' ? s.toLowerCase() : s);
    const inside = (root) => { const r = norm(path.resolve(root)); const x = norm(f); return x === r || x.startsWith(r.endsWith(path.sep) ? r : r + path.sep); };
    if (inside(this.r.store.filesDir) || inside(this.werkzeuge())) return true;
    return this.granted(chatId, settings).some(inside);
  }

  async run(name, a, ctx) {
    if (DEV_NAMES.has(name) && !isTurbo(ctx.settings)) return { ok: false, fehler: 'Dieses Werkzeug gibt es nur mit Turbo.' };
    switch (name) {
      case 'datei_bearbeiten': {
        const full = this.r.resolveSafe(a.datei, { mustExist: true });
        // Zeilenenden vereinheitlichen (Windows-Dateien mit CRLF), beim Speichern wiederherstellen
        const raw = fs.readFileSync(full, 'utf8');
        const crlf = raw.includes('\r\n');
        const text = raw.replace(/\r\n/g, '\n');
        const old = String(a.alt ?? '').replace(/\r\n/g, '\n'), neu = String(a.neu ?? '').replace(/\r\n/g, '\n');
        if (!old) return { ok: false, fehler: '„alt“ darf nicht leer sein' };
        const count = text.split(old).length - 1;
        if (!count) {
          // Hilfe: ähnlichste Zeile zeigen (häufig falsche Einrückung oder Zeilenenden)
          const first = old.split(/\r?\n/).find(l => l.trim()) || '';
          const i = text.split(/\r?\n/).findIndex(l => l.trim() === first.trim());
          return { ok: false, fehler: 'Text nicht gefunden – exakt (inkl. Leerzeichen/Einrückung) aus code_lesen übernehmen.', hinweis: i >= 0 ? `Die erste Zeile steht ähnlich in Zeile ${i + 1} (Einrückung prüfen).` : undefined };
        }
        if (count > 1 && !a.alle) return { ok: false, fehler: `„alt“ kommt ${count}× vor – mehr Umgebung angeben oder alle=true.` };
        const out = a.alle ? text.split(old).join(neu) : text.replace(old, () => neu);
        fs.writeFileSync(full, crlf ? out.replace(/\n/g, '\r\n') : out, 'utf8');
        const line = text.slice(0, text.indexOf(old)).split('\n').length;
        return { ok: true, datei: this.r.rel(full), ersetzt: a.alle ? count : 1, ab_zeile: line };
      }
      case 'code_lesen': {
        const full = this.r.resolveSafe(a.datei, { mustExist: true });
        if (fs.statSync(full).size > 20e6) return { ok: false, fehler: 'Datei zu groß' };
        const lines = fs.readFileSync(full, 'utf8').split(/\r?\n/);
        const von = Math.max(1, Number(a.von_zeile) || 1);
        const bis = Math.min(lines.length, Number(a.bis_zeile) || von + 299, von + 399);
        const pad = String(bis).length;
        return { ok: true, datei: this.r.rel(full), zeilen_gesamt: lines.length, von, bis, inhalt: lines.slice(von - 1, bis).map((l, i) => String(von + i).padStart(pad) + '│' + l).join('\n') };
      }
      case 'code_suchen': {
        const root = a.ordner ? this.r.resolveSafe(String(a.ordner), { mustExist: true }) : this.r.store.filesDir;
        const exts = a.dateien ? String(a.dateien).split(/[,\s]+/).filter(Boolean).map(x => '.' + x.replace(/^\*?\./, '').toLowerCase()) : null;
        let re;
        try { re = a.regex ? new RegExp(String(a.muster), 'i') : null; } catch (e) { return { ok: false, fehler: 'Ungültiger regulärer Ausdruck: ' + e.message }; }
        const needle = String(a.muster || '').toLowerCase();
        const hits = []; let files = 0;
        const walk = dir => {
          let entries = []; try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
          for (const e of entries) {
            if (hits.length >= 200) return;
            const p = path.join(dir, e.name);
            if (e.isDirectory()) { if (!SKIP_DIRS.has(e.name)) walk(p); continue; }
            if (!e.isFile() || (exts && !exts.includes(path.extname(e.name).toLowerCase()))) continue;
            let st; try { st = fs.statSync(p); } catch { continue; }
            if (st.size > 2e6) continue;
            const buf = fs.readFileSync(p);
            if (buf.includes(0)) continue; // binär
            files++;
            buf.toString('utf8').split(/\r?\n/).forEach((l, i) => { if (hits.length < 200 && (re ? re.test(l) : l.toLowerCase().includes(needle))) hits.push(`${path.relative(root, p).split(path.sep).join('/')}:${i + 1}: ${l.trim().slice(0, 200)}`); });
          }
        };
        walk(root);
        return { ok: true, ordner: this.r.rel(root) || '.', durchsuchte_dateien: files, treffer: hits.length, ergebnisse: hits.join('\n') || '(keine Treffer)', gekuerzt: hits.length >= 200 || undefined };
      }
      case 'node_einrichten': {
        if (process.platform !== 'win32') return { ok: false, fehler: 'Portables Node.js wird hier nur für Windows eingerichtet.' };
        const dest = path.join(this.werkzeuge(), 'node');
        if (fs.existsSync(path.join(dest, 'node.exe'))) return { ok: true, hinweis: 'Node.js ist schon auf dem Stick', ordner: 'FreeChat-Daten/werkzeuge/node' };
        const idx = await (await fetch('https://nodejs.org/dist/index.json')).json();
        const rel = idx.find(v => v.lts && (v.files || []).includes('win-x64-zip'));
        if (!rel) return { ok: false, fehler: 'Keine passende Node.js-Version gefunden' };
        const url = `https://nodejs.org/dist/${rel.version}/node-${rel.version}-win-x64.zip`;
        const ok = await this.r.ask(ctx, { kind: 'download', title: 'Node.js portabel auf den Stick laden', purpose: `Node.js ${rel.version} (LTS) mit npm – ca. 35 MB, entpackt ca. 100 MB`, detail: url + '\n→ FreeChat-Daten/werkzeuge/node' });
        if (!ok) return { ok: false, fehler: 'Der Nutzer hat den Download abgelehnt.' };
        const tmpDir = path.join(this.werkzeuge(), '_downloads'); fs.mkdirSync(tmpDir, { recursive: true });
        const zip = path.join(tmpDir, `node-${rel.version}.zip`);
        await download(url, zip, { progress: ctx.progress, signal: ctx.signal });
        const unpack = path.join(tmpDir, 'node-entpackt');
        await unzip(zip, unpack);
        const inner = fs.readdirSync(unpack).find(n => n.startsWith('node-'));
        fs.renameSync(path.join(unpack, inner), dest);
        fs.rmSync(unpack, { recursive: true, force: true }); fs.unlinkSync(zip);
        return { ok: true, version: rel.version, ordner: 'FreeChat-Daten/werkzeuge/node', hinweis: '„node“ und „npm“ sind jetzt in befehl_ausfuehren direkt nutzbar.' };
      }
      case 'fortschritt': {
        const s = (Array.isArray(a.schritte) ? a.schritte : []).slice(0, 30).map(x => ({ text: String(x.text || '').slice(0, 200), erledigt: !!x.erledigt }));
        return { ok: true, schritte: s, erledigt: s.filter(x => x.erledigt).length, gesamt: s.length };
      }
      case 'herunterladen': {
        let u; try { u = new URL(String(a.url || '')); } catch { return { ok: false, fehler: 'Ungültige Adresse' }; }
        if (u.protocol !== 'https:') return { ok: false, fehler: 'Nur https-Adressen sind erlaubt' };
        if (/^(localhost|127\.|10\.|192\.168\.|169\.254\.|\[?::1)/i.test(u.hostname)) return { ok: false, fehler: 'Lokale Adressen sind nicht erlaubt' };
        const name0 = (a.dateiname || decodeURIComponent(path.basename(u.pathname)) || 'download').replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').slice(0, 120) || 'download';
        const asTool = !!a.als_werkzeug;
        const folder = asTool ? String(a.ordnername || name0.replace(/\.(zip|exe|msi)$/i, '')).replace(/[^\w.-]/g, '_').slice(0, 60) : null;
        const ok = await this.r.ask(ctx, { kind: 'download', title: asTool ? 'Software portabel auf den Stick laden' : 'Datei herunterladen', purpose: a.zweck || '', detail: `${u.href}\n→ ${asTool ? 'FreeChat-Daten/werkzeuge/' + folder : 'Dateien/Downloads/' + name0}` });
        if (!ok) return { ok: false, fehler: 'Der Nutzer hat den Download abgelehnt.' };
        const dir = asTool ? path.join(this.werkzeuge(), '_downloads') : path.join(this.r.store.filesDir, 'Downloads');
        fs.mkdirSync(dir, { recursive: true });
        const target = this.r.uniquePath(path.join(dir, name0));
        const bytes = await download(u.href, target, { progress: ctx.progress, signal: ctx.signal });
        const res = { ok: true, groesse_mb: +(bytes / 1e6).toFixed(1) };
        const isZip = /\.zip$/i.test(target);
        if (asTool) {
          const dest = path.join(this.werkzeuge(), folder);
          if (isZip && a.entpacken !== false) { await unzip(target, dest); fs.unlinkSync(target); res.ordner = 'FreeChat-Daten/werkzeuge/' + folder; res.hinweis = 'Entpackt. Programme darin sind in „befehl_ausfuehren“ direkt per Name aufrufbar (Ordner ist im PATH).'; }
          else { fs.mkdirSync(dest, { recursive: true }); const fin = path.join(dest, path.basename(target)); fs.renameSync(target, fin); res.ordner = 'FreeChat-Daten/werkzeuge/' + folder; res.datei_pfad = fin; if (/\.(exe|msi)$/i.test(fin)) res.hinweis = 'Das ist ein Installer bzw. Programm. Portable Programme direkt starten; Installer nur mit ausdrücklicher Zustimmung des Nutzers ausführen.'; }
          res.werkzeug_pfad = dest;
        } else {
          if (isZip && a.entpacken) { const dest = target.replace(/\.zip$/i, ''); await unzip(target, dest); res.entpackt = this.r.rel(dest); }
          res.datei = this.r.rel(target);
        }
        return res;
      }
      case 'software_installieren': {
        const id = String(a.paket || '').trim();
        if (!/^[\w][\w.+-]{1,99}$/.test(id)) return { ok: false, fehler: 'Ungültige Paket-ID' };
        const ok = await this.r.ask(ctx, { kind: 'install', danger: true, title: 'Programm FEST auf diesem PC installieren', purpose: (a.zweck || '') + ' – Achtung: Das wird auf dem PC installiert, nicht auf dem Stick, und dabei werden die Lizenzbedingungen des Pakets akzeptiert.', detail: 'winget install --id ' + id });
        if (!ok) return { ok: false, fehler: 'Der Nutzer hat die Installation abgelehnt. Biete eine portable Lösung auf dem Stick an.' };
        ctx.progress && ctx.progress('Installiere ' + id + ' über winget … (kann einige Minuten dauern)\n');
        return await winget(id);
      }
      case 'ordner_freigeben': {
        const p = String(a.pfad || '').trim();
        if (!p || !path.isAbsolute(p)) return { ok: false, fehler: 'Bitte einen vollständigen Pfad angeben' };
        if (!fs.existsSync(p) || !fs.statSync(p).isDirectory()) return { ok: false, fehler: 'Ordner nicht gefunden: ' + p };
        const bad = /^([a-z]:\\?|\/)$|\\windows(\\|$)|\\program files|\/(etc|bin|usr|system)(\/|$)/i;
        if (bad.test(p)) return { ok: false, fehler: 'Systemordner oder ganze Laufwerke werden nicht freigegeben.' };
        const ok = await this.r.ask(ctx, { kind: 'ordner', danger: true, title: 'Ordner außerhalb des Sticks freigeben (für diesen Chat)', purpose: a.grund || '', detail: path.resolve(p) });
        if (!ok) return { ok: false, fehler: 'Der Nutzer hat den Ordner nicht freigegeben. Arbeite auf dem Stick.' };
        const set = this.folders.get(ctx.chatId) || new Set(); set.add(path.resolve(p)); this.folders.set(ctx.chatId, set);
        return { ok: true, freigegeben: path.resolve(p), hinweis: 'Für diesen Chat freigegeben. Dateien darin mit vollständigem Pfad ansprechen; Befehle mit ordner=<Pfad>.' };
      }
    }
    return null;
  }
}

module.exports = { isLocalPower, Agent, AGENT_TOOLS, DEV_TOOLS, AGENT_PROMPT, DEV_PROMPT, isActive, isTurbo, toolPaths, commandEnv, freeBytes };
