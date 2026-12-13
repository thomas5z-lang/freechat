// Erinnerungen: gespeichert auf dem Stick (erinnerungen.json), Benachrichtigung zur Zeit – solange FreeChat läuft.
// Verpasste Erinnerungen (FreeChat war zu) werden beim nächsten Start gezeigt.
const fs = require('fs');

class Reminders {
  constructor(file, notify) {
    this.file = file;
    this.notify = notify; // (erinnerung, verpasst) => void
    this.timers = new Map();
    this.items = [];
    try { this.items = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { this.items = []; }
    if (!Array.isArray(this.items)) this.items = [];
  }
  save() { try { fs.writeFileSync(this.file, JSON.stringify(this.items, null, 2)); } catch {} }
  start() {
    const now = Date.now();
    for (const r of [...this.items]) {
      if (r.at <= now) this.fire(r, now - r.at > 60e3);
      else this.schedule(r);
    }
  }
  schedule(r) {
    clearTimeout(this.timers.get(r.id));
    const ms = r.at - Date.now();
    // setTimeout kann höchstens ~24 Tage – länger: später neu planen
    const t = setTimeout(() => (r.at - Date.now() > 1000 ? this.schedule(r) : this.fire(r, false)), Math.max(0, Math.min(ms, 2 ** 31 - 1)));
    this.timers.set(r.id, t);
  }
  fire(r, verpasst) {
    this.items = this.items.filter(x => x.id !== r.id);
    this.timers.delete(r.id);
    this.save();
    try { this.notify(r, verpasst); } catch {}
  }
  add(text, at) {
    const r = { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), text: String(text).slice(0, 300), at: Math.round(at) };
    this.items.push(r);
    this.items.sort((a, b) => a.at - b.at);
    this.save();
    this.schedule(r);
    return r;
  }
  list() { return [...this.items].sort((a, b) => a.at - b.at); }
  remove(id) { clearTimeout(this.timers.get(id)); this.timers.delete(id); this.items = this.items.filter(x => x.id !== id); this.save(); }
  stopAll() { for (const t of this.timers.values()) clearTimeout(t); this.timers.clear(); }
}

module.exports = { Reminders };
