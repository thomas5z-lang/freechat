// Speicherort und Datenhaltung von FreeChat.
// Alles liegt in einem Ordner "FreeChat-Daten" direkt neben der .exe,
// damit das Tool samt Chats, Gedächtnis und Dateien auf einem USB-Stick mitwandern kann.
const fs = require('fs');
const path = require('path');

// Gibt null zurück, wenn neben der .exe nicht geschrieben werden kann (z. B. schreibgeschützter Stick).
// Es gibt bewusst KEINEN Ausweichordner auf dem PC – FreeChat speichert nur auf dem Stick.
function resolveDataDir(app) {
  const candidates = [];
  if (process.env.PORTABLE_EXECUTABLE_DIR) candidates.push(process.env.PORTABLE_EXECUTABLE_DIR); // portable .exe (Windows)
  if (app && app.isPackaged) {
    let dir = path.dirname(process.execPath);
    const appIdx = dir.indexOf('.app/Contents');
    if (appIdx > -1) dir = path.dirname(dir.slice(0, appIdx + 4)); // macOS: Ordner neben FreeChat.app
    candidates.push(dir);
  } else {
    candidates.push(process.cwd());
  }
  for (const base of candidates) {
    const dir = path.join(base, 'FreeChat-Daten');
    try {
      fs.mkdirSync(dir, { recursive: true });
      fs.accessSync(dir, fs.constants.W_OK);
      return dir;
    } catch { /* nicht beschreibbar, nächster Kandidat */ }
  }
  return null;
}

const DEFAULT_SETTINGS = {
  keys: { google: '', groq: '', openrouter: '', nvidia: '' },
  providerOrder: ['google', 'groq', 'openrouter', 'nvidia', 'lokal'],
  providerEnabled: { google: true, groq: true, openrouter: true, nvidia: true },
  disabledModels: [],
  favoriteModels: [],
  fixedModel: '', // leer = Automatik
  sortMode: 'quality', // 'quality' = beste Modelle zuerst, 'provider' = nach Anbieter-Reihenfolge
  systemPrompt:
    'Du bist FreeChat, ein hilfsbereiter KI-Assistent. Antworte auf Deutsch, außer der Nutzer schreibt in einer anderen Sprache. ' +
    'Sei klar und direkt. Wenn der Nutzer eine Datei, ein Programm, ein Word-Dokument oder eine Excel-Tabelle möchte, erstelle sie mit den Werkzeugen, statt den Inhalt nur in den Chat zu schreiben.',
  temperature: 0.7,
  toolsEnabled: true,
  webSearch: true,       // Websuche + Webseiten lesen
  braveKey: '',          // optional: Brave-Search-Schlüssel für bessere Suchergebnisse
  pcControl: 'ask',      // 'ask' = PC-Steuerung mit Freigabe, 'off' = aus
  mcpEnabled: true,
  esp32Tools: true,
  turbo: { enabled: false, limitUsd: 5, aufgabeUsd: 2, url: '', key: '', modelle: [] }, // modelle: von Hand eingetragene Modellnamen
  lokal: { enabled: false, url: 'http://localhost:11434/v1', key: '', wieTurbo: false, kontext: 32768, wg: { an: false, ziel: '' } }, // Ollama / LM Studio / eigener OpenAI-kompatibler Server // optionale bezahlte Modelle (GPT/Claude) – nie automatisch
  absender: { name: '', strasse: '', plz_ort: '', telefon: '', email: '', ort: '' }, // für Briefe nach DIN 5008      // ESP32 programmieren (arduino-cli auf dem Stick)
  firstTokenTimeoutSec: 60,
  maxSwitches: 12,
  theme: 'dunkel', // 'dunkel' | 'hell' | 'system'
  akzent: '#e10600', // Akzentfarbe (Standard: Rot wie Shadow)
  sprache: 'de', // 'de' | 'en'
  erweiterungen: { buero: true, alltag: true, modding: false, bildschirm: false },
  arbeitsmodus: { frei: false }, // Arbeitsmodus auch mit kostenlosen Modellen (mit Turbo immer an)
  freigegebeneOrdner: [],         // dauerhaft freigegebene Ordner außerhalb des Sticks
  vorlagenVersion: 3,
  vorlagen: [
    { name: 'Brief nach DIN 5008', text: 'Schreib mir einen Brief nach DIN 5008 an [Empfänger] wegen [Anliegen]. Als Word und PDF.' },
    { name: 'Kündigung', text: 'Schreib mir eine Kündigung für [Vertrag/Abo] bei [Firma] zum nächstmöglichen Termin, als Brief nach DIN 5008 (Word und PDF).' },
    { name: 'Excel-Tabelle', text: 'Erstelle mir eine Excel-Tabelle für [Zweck] mit den Spalten [Spalten] und passenden Summenformeln.' },
    { name: 'ESP32-Projekt', text: 'Ich möchte mit einem ESP32 [Projektidee] bauen. Erstelle mir einen Schaltplan mit Bauteilliste, schreib den Code und spiel ihn auf, wenn ich es freigebe.' },
    { name: 'Kleines Programm', text: 'Programmiere mir ein kleines [Python/HTML]-Programm, das [Aufgabe]. Leg es in meinen Dateien ab und erkläre kurz, wie ich es starte.' },
    { name: 'Im Internet recherchieren', text: 'Such im Internet nach [Thema] und fasse mir die wichtigsten Punkte mit Quellen kurz zusammen.' },
    { name: 'Text aus Foto', text: 'Lies den Text auf dem angehängten Foto genau ab und gib ihn sauber formatiert wieder. Danach: [kurz zusammenfassen / als Word-Datei speichern].' },
    { name: 'E-Mail schreiben', text: 'Schreib eine E-Mail an [Empfänger] wegen [Anliegen] und öffne sie als Entwurf im Mailprogramm.' },
    { name: 'Präsentation', text: 'Erstelle mir eine PowerPoint-Präsentation mit [Anzahl] Folien über [Thema].' }
  ]
};

class Store {
  constructor(dataDir) {
    this.dir = dataDir;
    this.chatsDir = path.join(dataDir, 'chats');
    this.filesDir = path.join(dataDir, 'Dateien');
    fs.mkdirSync(this.chatsDir, { recursive: true });
    fs.mkdirSync(this.filesDir, { recursive: true });
    this.settingsFile = path.join(dataDir, 'einstellungen.json');
    this.memoryFile = path.join(dataDir, 'gedaechtnis.json');
    this.statsFile = path.join(dataDir, 'modell-statistik.json');
    this.cacheFile = path.join(dataDir, 'modell-cache.json');
  }

  _read(file, def) {
    try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return def; }
  }
  _write(file, data) {
    const tmp = file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8');
    fs.renameSync(tmp, file);
  }

  // Einstellungen
  getSettings() {
    const s = this._read(this.settingsFile, {});
    // Neue Anbieter, die in älteren Einstellungen fehlen, hinten anhängen.
    if (Array.isArray(s.providerOrder)) for (const p of DEFAULT_SETTINGS.providerOrder) if (!s.providerOrder.includes(p)) s.providerOrder.push(p);
    // Umstellung von früheren Versionen: zwei Turbo-Schlüssel (Claude/GPT) → ein Turbo-Anbieter mit Adresse + Schlüssel
    if (s.keys && (s.keys.anthropic || s.keys.openai) && !(s.turbo && s.turbo.key)) {
      const useClaude = !!s.keys.anthropic;
      s.turbo = { ...(s.turbo || {}), url: useClaude ? 'https://api.anthropic.com/v1' : 'https://api.openai.com/v1', key: useClaude ? s.keys.anthropic : s.keys.openai };
    }
    if (s.keys) { delete s.keys.anthropic; delete s.keys.openai; }
    if (s.fixedModel && /^(anthropic|openai):/.test(s.fixedModel)) s.fixedModel = '';
    if (!['dunkel', 'hell', 'system'].includes(s.theme)) delete s.theme; // ältere Versionen speicherten 'dark'
    // Neue Standard-Vorlagen auch bei gespeicherten eigenen Vorlagen ergänzen (einmalig je Version)
    if (Array.isArray(s.vorlagen) && (s.vorlagenVersion || 1) < DEFAULT_SETTINGS.vorlagenVersion) {
      // ab Version 3 ohne bunte Emoji im Namen
      const plain = n => String(n || '').replace(/^[\p{Extended_Pictographic}\uFE0F\u200D\s]+/u, '');
      for (const x of s.vorlagen) if (DEFAULT_SETTINGS.vorlagen.some(v => v.name === plain(x.name))) x.name = plain(x.name);
      for (const v of DEFAULT_SETTINGS.vorlagen) if (!s.vorlagen.some(x => x.name === v.name)) s.vorlagen.push(v);
      s.vorlagenVersion = DEFAULT_SETTINGS.vorlagenVersion;
    }
    return {
      ...DEFAULT_SETTINGS,
      ...s,
      keys: { ...DEFAULT_SETTINGS.keys, ...(s.keys || {}) },
      providerEnabled: { ...DEFAULT_SETTINGS.providerEnabled, ...(s.providerEnabled || {}) },
      turbo: { ...DEFAULT_SETTINGS.turbo, ...(s.turbo || {}) },
      erweiterungen: { ...DEFAULT_SETTINGS.erweiterungen, ...(s.erweiterungen || {}) },
      arbeitsmodus: { ...DEFAULT_SETTINGS.arbeitsmodus, ...(s.arbeitsmodus || {}) },
      lokal: { ...DEFAULT_SETTINGS.lokal, ...(s.lokal || {}) }
    };
  }
  saveSettings(s) { this._write(this.settingsFile, s); return this.getSettings(); }

  // Chats
  listChats() {
    const out = [];
    for (const f of fs.readdirSync(this.chatsDir)) {
      if (!f.endsWith('.json')) continue;
      const c = this._read(path.join(this.chatsDir, f), null);
      if (c) out.push({ id: c.id, title: c.title, updated: c.updated || c.created, pinned: !!c.pinned, pinFarbe: c.pinFarbe || '' });
    }
    return out.sort((a, b) => (b.pinned - a.pinned) || (b.updated - a.updated));
  }
  // Volltextsuche über Titel und alle Nachrichten; liefert Treffer mit kurzem Ausschnitt
  searchChats(query, limit = 60) {
    const words = String(query || '').toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) return [];
    const out = [];
    for (const f of fs.readdirSync(this.chatsDir)) {
      if (!f.endsWith('.json')) continue;
      const c = this._read(path.join(this.chatsDir, f), null);
      if (!c) continue;
      const texts = [c.title || '', ...(c.messages || []).map(m => m.content || '')];
      const all = texts.join('\n').toLowerCase();
      if (!words.every(w => all.includes(w))) continue;
      let snippet = '';
      if (!words.every(w => (c.title || '').toLowerCase().includes(w))) {
        for (const t of texts.slice(1)) {
          const i = t.toLowerCase().indexOf(words[0]);
          if (i >= 0) { snippet = (i > 30 ? '…' : '') + t.slice(Math.max(0, i - 30), i + 70).replace(/\s+/g, ' ').trim() + '…'; break; }
        }
      }
      out.push({ id: c.id, title: c.title, updated: c.updated || c.created, pinned: !!c.pinned, pinFarbe: c.pinFarbe || '', snippet });
    }
    return out.sort((a, b) => b.updated - a.updated).slice(0, limit);
  }
  getChat(id) { return this._read(path.join(this.chatsDir, safeId(id) + '.json'), null); }
  saveChat(chat, { keepUpdated = false } = {}) { if (!keepUpdated || !chat.updated) chat.updated = Date.now(); this._write(path.join(this.chatsDir, safeId(chat.id) + '.json'), chat); return chat; }
  deleteChat(id) { try { fs.unlinkSync(path.join(this.chatsDir, safeId(id) + '.json')); } catch {} }

  // Gedächtnis
  getMemory() { return this._read(this.memoryFile, []); }
  saveMemory(m) { this._write(this.memoryFile, m); return m; }

  // Statistik und Modell-Cache
  getStats() { return this._read(this.statsFile, {}); }
  saveStats(s) { this._write(this.statsFile, s); }
  getModelCache() { return this._read(this.cacheFile, { ts: 0, models: {} }); }
  saveModelCache(c) { this._write(this.cacheFile, c); }
}

function safeId(id) { return String(id).replace(/[^a-zA-Z0-9_-]/g, ''); }

module.exports = { Store, resolveDataDir, DEFAULT_SETTINGS };
