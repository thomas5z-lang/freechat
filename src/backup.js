// Sicherung per Klick: Chats, Gedächtnis, Einstellungen (OHNE Schlüssel), Absender, MCP (ohne Umgebungs-Werte) und Dateien als ZIP.
// Nicht gesichert: Schlüssel, ESP32-Werkzeuge (werkzeuge/, ~6 GB, lassen sich neu einrichten), interner Cache (_intern/).
const fs = require('fs');
const path = require('path');

const MAX_FILE = 50 * 1024 * 1024; // einzelne Riesen-Dateien überspringen
const SKIP_DIRS = new Set(['build', '.git', 'node_modules']);

function walk(dir, base, out) {
  let entries = [];
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  for (const e of entries) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) { if (!SKIP_DIRS.has(e.name)) walk(full, base, out); }
    else if (e.isFile()) out.push(full);
  }
  return out;
}

function stripSecrets(settings) {
  const s = JSON.parse(JSON.stringify(settings || {}));
  if (s.keys) for (const k of Object.keys(s.keys)) s.keys[k] = '';
  if (s.braveKey) s.braveKey = '';
  if (s.lokal) s.lokal.key = '';
  if (s.turbo) s.turbo.key = '';
  return s;
}

function stripMcp(text) {
  try {
    const j = JSON.parse(text);
    for (const srv of Object.values(j.mcpServers || {})) if (srv && srv.env) for (const k of Object.keys(srv.env)) srv.env[k] = '';
    return JSON.stringify(j, null, 2);
  } catch { return null; }
}

async function createBackup(store, target) {
  const JSZip = require('jszip');
  const zip = new JSZip();
  let count = 0, skipped = [];
  zip.file('LIES-MICH.txt', 'FreeChat-Sicherung vom ' + new Date().toLocaleString('de-DE') + '\r\n\r\nEnthalten: Chats, Gedächtnis, Einstellungen (ohne API-Schlüssel), Dateien.\r\nNicht enthalten: API-Schlüssel, ESP32-Werkzeuge, interner Cache.\r\n\r\nEinspielen: FreeChat > Einstellungen > Info > „Sicherung einspielen“.\r\n');
  zip.file('freechat-sicherung.json', JSON.stringify({ version: 1, datum: new Date().toISOString() }));
  zip.file('einstellungen.json', JSON.stringify(stripSecrets(store.getSettings()), null, 2));
  zip.file('gedaechtnis.json', JSON.stringify(store.getMemory(), null, 2));
  const mcpFile = path.join(store.dir, 'mcp.json');
  if (fs.existsSync(mcpFile)) { const t = stripMcp(fs.readFileSync(mcpFile, 'utf8')); if (t) zip.file('mcp.json', t); }
  for (const f of fs.readdirSync(store.chatsDir)) if (f.endsWith('.json')) { zip.file('chats/' + f, fs.readFileSync(path.join(store.chatsDir, f))); count++; }
  for (const f of walk(store.filesDir, store.filesDir, [])) {
    const rel = path.relative(store.filesDir, f).split(path.sep).join('/');
    const size = fs.statSync(f).size;
    if (size > MAX_FILE) { skipped.push(rel); continue; }
    zip.file('Dateien/' + rel, fs.readFileSync(f));
  }
  const buf = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE', compressionOptions: { level: 6 } });
  fs.writeFileSync(target, buf);
  return { ok: true, datei: target, chats: count, groesse: buf.length, uebersprungen: skipped };
}

// Einspielen: nichts wird überschrieben. Fehlende Chats und Dateien kommen dazu, Gedächtnis wird zusammengeführt.
// Einstellungen werden nicht angefasst (die eigenen Schlüssel bleiben erhalten).
async function restoreBackup(store, source) {
  const JSZip = require('jszip');
  const zip = await JSZip.loadAsync(fs.readFileSync(source));
  if (!zip.file('freechat-sicherung.json')) return { ok: false, fehler: 'Das ist keine FreeChat-Sicherung.' };
  let chats = 0, dateien = 0, notizen = 0;
  for (const [name, entry] of Object.entries(zip.files)) {
    if (entry.dir) continue;
    if (name.startsWith('chats/') && name.endsWith('.json')) {
      const target = path.join(store.chatsDir, path.basename(name).replace(/[^a-zA-Z0-9_.-]/g, ''));
      if (!fs.existsSync(target)) { fs.writeFileSync(target, await entry.async('nodebuffer')); chats++; }
    } else if (name.startsWith('Dateien/')) {
      const rel = name.slice(8);
      const target = path.resolve(store.filesDir, rel);
      if (!target.startsWith(path.resolve(store.filesDir) + path.sep)) continue; // Schutz gegen ../
      if (fs.existsSync(target)) continue;
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, await entry.async('nodebuffer'));
      dateien++;
    }
  }
  const memEntry = zip.file('gedaechtnis.json');
  if (memEntry) {
    try {
      const incoming = JSON.parse(await memEntry.async('string'));
      const mem = store.getMemory();
      const have = new Set(mem.map(m => (m.text || '').trim().toLowerCase()));
      for (const m of Array.isArray(incoming) ? incoming : []) if (m && m.text && !have.has(m.text.trim().toLowerCase())) { mem.push(m); notizen++; }
      store.saveMemory(mem);
    } catch {}
  }
  return { ok: true, chats, dateien, notizen };
}

// Platz auf dem Laufwerk, auf dem FreeChat-Daten liegt (USB-Stick)
function diskSpace(dir) {
  try {
    const s = fs.statfsSync(dir);
    return { frei: s.bavail * s.bsize, gesamt: s.blocks * s.bsize };
  } catch { return null; }
}

// Größe der Teilbereiche von FreeChat-Daten (für die Info-Seite; kann bei 6 GB ESP32-Werkzeugen ein paar Sekunden dauern)
async function folderSizes(dir) {
  const sizeOf = async d => {
    let total = 0;
    const stack = [d];
    while (stack.length) {
      const cur = stack.pop();
      let entries = [];
      try { entries = await fs.promises.readdir(cur, { withFileTypes: true }); } catch { continue; }
      for (const e of entries) {
        const full = path.join(cur, e.name);
        if (e.isDirectory()) stack.push(full);
        else if (e.isFile()) { try { total += (await fs.promises.stat(full)).size; } catch {} }
      }
    }
    return total;
  };
  const parts = { chats: 'chats', dateien: 'Dateien', werkzeuge: 'werkzeuge', intern: '_intern' };
  const out = {};
  for (const [k, sub] of Object.entries(parts)) out[k] = await sizeOf(path.join(dir, sub));
  return out;
}

module.exports = { createBackup, restoreBackup, diskSpace, folderSizes, stripSecrets, stripMcp };
