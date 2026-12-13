// Anhänge: Dateien in den Chat ziehen (PDF, Word, Excel, Text/Code, Bilder).
// Jeder Anhang wird nach FreeChat-Daten/Dateien/Anhaenge kopiert (bleibt auf dem Stick) und der Text herausgelesen.
const fs = require('fs');
const path = require('path');

const IMAGE_EXT = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.bmp': 'image/bmp' };
const TEXT_EXT = /\.(txt|md|csv|tsv|json|xml|html?|css|js|ts|py|ino|c|cpp|h|hpp|java|cs|bat|ps1|sh|yaml|yml|ini|cfg|log|sql|svg|toml|env)$/i;
const MAX_TEXT = 40000;

async function extractPdf(file) {
  const { extractText, getDocumentProxy } = await import('unpdf');
  const doc = await getDocumentProxy(new Uint8Array(fs.readFileSync(file)));
  const { text, totalPages } = await extractText(doc, { mergePages: false });
  const pages = Array.isArray(text) ? text : [text];
  const joined = pages.map((t, i) => `--- Seite ${i + 1} ---\n${String(t).trim()}`).join('\n\n');
  return { text: joined, seiten: totalPages };
}

async function extractXlsx(file) {
  const ExcelJS = require('exceljs');
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(file);
  return wb.worksheets.map(ws => {
    const lines = [`## Blatt: ${ws.name}`];
    ws.eachRow(r => lines.push(r.values.slice(1).map(v => (v && v.formula) ? `=${v.formula}` + (v.result !== undefined ? ` (${v.result})` : '') : (v && v.text) ? v.text : (v && v.result !== undefined ? v.result : v ?? '')).join(' | ')));
    return lines.join('\n');
  }).join('\n\n');
}

class Attachments {
  constructor(store) {
    this.store = store;
    this.dir = path.join(store.filesDir, 'Anhaenge');
  }

  uniqueName(name) {
    fs.mkdirSync(this.dir, { recursive: true });
    const clean = String(name || 'anhang').replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').slice(0, 120) || 'anhang';
    let full = path.join(this.dir, clean);
    if (!fs.existsSync(full)) return full;
    const ext = path.extname(clean), base = clean.slice(0, clean.length - ext.length);
    for (let i = 2; i < 999; i++) { full = path.join(this.dir, `${base} (${i})${ext}`); if (!fs.existsSync(full)) return full; }
    return path.join(this.dir, `${base}-${Date.now()}${ext}`);
  }

  rel(full) { return path.relative(this.store.filesDir, full).split(path.sep).join('/'); }

  // Von einem Pfad auf dem PC (Ziehen & Ablegen, Dateiauswahl) – wird auf den Stick kopiert
  async addFromPath(src) {
    const st = fs.statSync(src);
    if (!st.isFile()) throw new Error('Kein Datei-Pfad');
    if (st.size > 50e6) throw new Error('Datei ist größer als 50 MB');
    const inFiles = path.resolve(src).startsWith(path.resolve(this.store.filesDir) + path.sep);
    const target = inFiles ? src : this.uniqueName(path.basename(src));
    if (!inFiles) fs.copyFileSync(src, target);
    return this.describe(target, path.basename(src));
  }

  // Aus der Zwischenablage (eingefügtes Bild) – Daten als Base64
  async addFromData(name, base64) {
    const target = this.uniqueName(name || `Bild-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.png`);
    fs.writeFileSync(target, Buffer.from(base64, 'base64'));
    return this.describe(target, path.basename(target));
  }

  async describe(full, shownName) {
    const ext = path.extname(full).toLowerCase();
    const base = { name: shownName, datei: this.rel(full), groesse: fs.statSync(full).size };
    if (IMAGE_EXT[ext]) return { ...base, art: 'bild', mime: IMAGE_EXT[ext] };
    let text = '', extra = {};
    try {
      if (ext === '.pdf') { const r = await extractPdf(full); text = r.text; extra.seiten = r.seiten; if (!text.replace(/--- Seite \d+ ---/g, '').trim()) extra.hinweis = 'PDF enthält keinen Text (vermutlich eingescannt)'; }
      else if (ext === '.docx') text = await require('./tools').readDocxText(full);
      else if (ext === '.xlsx' || ext === '.xlsm') text = await extractXlsx(full);
      else if (TEXT_EXT.test(ext)) text = fs.readFileSync(full, 'utf8');
      else {
        const buf = fs.readFileSync(full);
        if (buf.slice(0, 8000).includes(0)) return { ...base, art: 'datei', hinweis: 'Dateityp kann nicht gelesen werden' };
        text = buf.toString('utf8');
      }
    } catch (e) { return { ...base, art: 'datei', hinweis: 'Konnte nicht gelesen werden: ' + e.message }; }
    const cut = text.length > MAX_TEXT;
    return { ...base, art: 'text', zeichen: text.length, gekuerzt: cut || undefined, text: cut ? text.slice(0, MAX_TEXT) + '\n…(gekürzt)' : text, ...extra };
  }
}

module.exports = { Attachments, IMAGE_EXT };
