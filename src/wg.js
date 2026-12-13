// WireGuard ohne Treiber: FreeChat startet „wireproxy“ (Open Source, ISC-Lizenz) und tunnelt NUR die
// Verbindung zu Ollama im Heimnetz. Keine Administratorrechte, nichts wird auf dem PC installiert.
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const LOCAL_PORT = 11435; // FreeChat spricht lokal mit diesem Port, wireproxy leitet ihn durch den Tunnel

// Datei aus der FRITZ!Box (oder einem anderen WireGuard-Server) prüfen und auf das Nötige reduzieren
function sanitize(text) {
  const keepIf = { interface: ['privatekey', 'address', 'mtu', 'dns'], peer: ['publickey', 'presharedkey', 'endpoint', 'allowedips', 'persistentkeepalive'] };
  const out = []; let sec = null; let hasKey = false, hasPeer = false, hasEndpoint = false;
  for (const raw of String(text).split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#') || line.startsWith(';')) continue;
    const m = line.match(/^\[(\w+)\]$/);
    if (m) { sec = m[1].toLowerCase(); if (sec === 'interface' || sec === 'peer') { out.push('', `[${m[1][0].toUpperCase() + m[1].slice(1).toLowerCase()}]`); if (sec === 'peer') hasPeer = true; } continue; }
    const kv = line.match(/^([A-Za-z]+)\s*=\s*(.+)$/);
    if (!kv || !keepIf[sec]) continue;
    const k = kv[1].toLowerCase(); let v = kv[2].trim();
    if (!keepIf[sec].includes(k)) continue;
    if (k === 'dns') { // nur IP-Adressen (FRITZ!Box schreibt z. B. zusätzlich „fritz.box“)
      v = v.split(',').map(x => x.trim()).filter(x => /^[\d.]+$|^[0-9a-f:]+$/i.test(x)).join(', ');
      if (!v) continue;
    }
    if (k === 'privatekey') hasKey = true;
    if (k === 'endpoint') hasEndpoint = true;
    out.push(`${kv[1]} = ${v}`);
  }
  if (!hasKey || !hasPeer || !hasEndpoint) throw new Error('Das ist keine vollständige WireGuard-Datei (es fehlen PrivateKey, [Peer] oder Endpoint).');
  return out.join('\n').trim() + '\n';
}

function buildConfig(confText, target) {
  if (!/^[\w.-]+:\d{2,5}$/.test(String(target || ''))) throw new Error('Ziel bitte als Adresse:Port angeben, z. B. 192.168.178.26:11434');
  return sanitize(confText) + `\n[TCPClientTunnel]\nBindAddress = 127.0.0.1:${LOCAL_PORT}\nTarget = ${target}\n`;
}

class Tunnel {
  constructor({ dataDir, binPath }) {
    this.dataDir = dataDir; this.binPath = binPath;
    this.confFile = path.join(dataDir, 'wireguard.conf');
    this.proc = null; this.status = 'aus'; this.log = '';
  }
  hasConf() { return fs.existsSync(this.confFile); }
  saveConf(text) { const clean = sanitize(text); fs.writeFileSync(this.confFile, text, { mode: 0o600 }); return clean; }
  removeConf() { this.stop(); try { fs.unlinkSync(this.confFile); } catch {} }
  info() {
    let endpoint = '';
    try { const m = fs.readFileSync(this.confFile, 'utf8').match(/^\s*Endpoint\s*=\s*(.+)$/mi); endpoint = m ? m[1].trim().replace(/:\d+$/, '') : ''; } catch {}
    return { hasConf: this.hasConf(), status: this.status, endpoint, log: this.log.slice(-600), port: LOCAL_PORT };
  }
  url() { return `http://127.0.0.1:${LOCAL_PORT}/v1`; }
  start(target) {
    this.stop();
    if (!this.hasConf()) { this.status = 'keine Datei'; return false; }
    let conf;
    try { conf = buildConfig(fs.readFileSync(this.confFile, 'utf8'), target); }
    catch (e) { this.status = 'Fehler'; this.log = e.message; return false; }
    // Die erzeugte Datei liegt nur für die Laufzeit im Temp-Ordner und wird beim Beenden gelöscht
    const tmp = path.join(require('os').tmpdir(), `freechat-wg-${process.pid}.conf`);
    fs.writeFileSync(tmp, conf, { mode: 0o600 });
    this.tmp = tmp; this.log = '';
    try {
      this.proc = spawn(this.binPath, ['-c', tmp], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    } catch (e) { this.status = 'Fehler'; this.log = e.message; return false; }
    this.status = 'läuft';
    const add = d => { this.log = (this.log + d.toString()).slice(-4000); };
    this.proc.stdout.on('data', add); this.proc.stderr.on('data', add);
    this.proc.on('error', e => { this.status = 'Fehler'; this.log += '\n' + e.message; });
    this.proc.on('exit', code => { if (this.proc) { this.status = code ? 'Fehler' : 'aus'; this.proc = null; } this.cleanup(); });
    return true;
  }
  cleanup() { if (this.tmp) { try { fs.unlinkSync(this.tmp); } catch {} this.tmp = null; } }
  stop() {
    if (this.proc) { const p = this.proc; this.proc = null; try { p.kill(); } catch {} }
    this.status = 'aus'; this.cleanup();
  }
}

module.exports = { Tunnel, sanitize, buildConfig, LOCAL_PORT };
