// Turbo: optionale, BEZAHLTE Modelle eines frei wählbaren Anbieters (OpenAI, Claude, OpenRouter, DeepSeek …) mit eigenem Schlüssel.
// Wird nie automatisch benutzt – nur, wenn der Nutzer ein Turbo-Modell ausdrücklich auswählt.
// Monatliches Ausgabenlimit wird lokal (auf dem Stick) mitgezählt.
const fs = require('fs');
const path = require('path');

const TURBO_PROVIDERS = ['turbo'];

// Preise in US-Dollar pro 1 Mio. Token (Eingabe / Ausgabe), Standardtarif – Stand Dezember 2026.
// Unbekannte Modelle werden vorsichtshalber teuer geschätzt.
const PRICES = [
  [/claude-haiku-5-5|claude-haiku-5\.5/, 0.10, 0.50],
  [/claude-sonnet-5-5|claude-sonnet-5\.5|claude-sonnet-5(?!-)/, 2, 10],
  [/claude-opus-5-5|claude-opus-5\.5/, 4, 20],
  [/claude-opus-5(?![-.]\d)/, 5, 25],
  [/claude-(fable|mythos)-5-2/, 8, 40],
  [/claude-haiku-4/, 1, 5],
  [/gpt-6\.2-astra/, 8, 40],
  [/gpt-6\.2-sol/, 2, 10],
  [/gpt-6\.1-terra/, 0.5, 2.5],
  [/gpt-6-luna|gpt-6\.\d-luna/, 0.05, 0.25],
  [/gpt-6\.1-sol/, 1, 5],
  [/gpt-6-astra/, 5, 25]
];
const UNKNOWN_PRICE = [10, 50];

function priceFor(model) {
  const m = String(model || '').toLowerCase();
  for (const [re, i, o] of PRICES) if (re.test(m)) return { input: i, output: o, bekannt: true };
  return { input: UNKNOWN_PRICE[0], output: UNKNOWN_PRICE[1], bekannt: false };
}

function costUsd(model, usage) {
  if (!usage) return 0;
  const p = priceFor(model);
  return ((usage.input || 0) * p.input + (usage.output || 0) * p.output) / 1e6;
}

class TurboBudget {
  constructor(store) { this.file = path.join(store.dir, 'turbo-verbrauch.json'); }
  month() { return new Date().toISOString().slice(0, 7); }
  read() {
    let d = {};
    try { d = JSON.parse(fs.readFileSync(this.file, 'utf8')); } catch {}
    if (d.monat !== this.month()) d = { monat: this.month(), usd: 0, anfragen: 0, verlauf: d.monat ? [...(d.verlauf || []), { monat: d.monat, usd: d.usd }].slice(-12) : (d.verlauf || []) };
    return d;
  }
  add(usd) {
    const d = this.read();
    d.usd = Math.round((d.usd + usd) * 1e6) / 1e6;
    d.anfragen = (d.anfragen || 0) + 1;
    fs.writeFileSync(this.file, JSON.stringify(d, null, 2), 'utf8');
    return d;
  }
  reset() { const d = this.read(); d.usd = 0; d.anfragen = 0; fs.writeFileSync(this.file, JSON.stringify(d, null, 2), 'utf8'); return d; }
}

module.exports = { TURBO_PROVIDERS, priceFor, costUsd, TurboBudget, PRICES };
