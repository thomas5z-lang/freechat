// 🧪 Experiment: Bildschirmsteuerung (Windows). Bildschirmfoto ansehen, Maus klicken, tippen, Tasten, scrollen.
// - Nur wenn unter Einstellungen → Verhalten → Erweiterungen eingeschaltet.
// - Jede Aktion braucht eine Freigabe (Einmal / Für diesen Chat / Ablehnen).
// - Notbremse: Strg+Alt+Esc oder die Maus in die linke obere Bildschirmecke schieben.
// - Bildschirmfotos werden NICHT gespeichert, sie gehen nur an das Modell.
// Eingaben laufen über einen kleinen PowerShell-Helfer (Windows-API SendInput) – kein Zusatzprogramm nötig.
const { spawn } = require('child_process');

const TOOLS = [
  {
    type: 'function',
    function: {
      name: 'bildschirm_ansehen',
      description: '🧪 Macht ein Bildschirmfoto des Hauptbildschirms und zeigt es dir. Immer zuerst aufrufen und nach jeder Aktion erneut, um das Ergebnis zu prüfen. Koordinaten beziehen sich auf dieses Bild (Breite/Höhe stehen im Ergebnis).',
      parameters: { type: 'object', properties: {} }
    }
  },
  {
    type: 'function',
    function: {
      name: 'maus_klicken',
      description: '🧪 Klickt an eine Stelle des letzten Bildschirmfotos (x/y in Pixeln dieses Bildes, Mitte des Ziels treffen).',
      parameters: { type: 'object', properties: { x: { type: 'integer' }, y: { type: 'integer' }, taste: { type: 'string', enum: ['links', 'rechts'], description: 'Standard links' }, doppelklick: { type: 'boolean' } }, required: ['x', 'y'] }
    }
  },
  {
    type: 'function',
    function: {
      name: 'text_tippen',
      description: '🧪 Tippt Text an der aktuellen Cursor-Position (vorher ins Feld klicken). Niemals Passwörter, PINs oder Zahlungsdaten tippen.',
      parameters: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] }
    }
  },
  {
    type: 'function',
    function: {
      name: 'taste_druecken',
      description: '🧪 Drückt eine Taste oder Kombination, z. B. "enter", "tab", "esc", "strg+s", "alt+tab", "win", "strg+shift+esc", "f5", "pfeil_runter".',
      parameters: { type: 'object', properties: { tasten: { type: 'string' } }, required: ['tasten'] }
    }
  },
  {
    type: 'function',
    function: {
      name: 'scrollen',
      description: '🧪 Scrollt an einer Stelle des letzten Bildschirmfotos.',
      parameters: { type: 'object', properties: { x: { type: 'integer' }, y: { type: 'integer' }, richtung: { type: 'string', enum: ['hoch', 'runter'] }, schritte: { type: 'integer', description: '1–15, Standard 5' } }, required: ['richtung'] }
    }
  }
];
const NAMES = new Set(TOOLS.map(t => t.function.name));

const CSHARP = `
using System; using System.Runtime.InteropServices; using System.Threading;
public static class FcIn {
  [StructLayout(LayoutKind.Sequential)] public struct MOUSEINPUT { public int dx; public int dy; public uint mouseData; public uint dwFlags; public uint time; public IntPtr dwExtraInfo; }
  [StructLayout(LayoutKind.Sequential)] public struct KEYBDINPUT { public ushort wVk; public ushort wScan; public uint dwFlags; public uint time; public IntPtr dwExtraInfo; }
  [StructLayout(LayoutKind.Explicit)] public struct InputUnion { [FieldOffset(0)] public MOUSEINPUT mi; [FieldOffset(0)] public KEYBDINPUT ki; }
  [StructLayout(LayoutKind.Sequential)] public struct INPUT { public uint type; public InputUnion u; }
  [StructLayout(LayoutKind.Sequential)] public struct POINT { public int X; public int Y; }
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] public static extern bool GetCursorPos(out POINT p);
  [DllImport("user32.dll")] static extern uint SendInput(uint n, INPUT[] i, int size);
  static void Send(INPUT x) { SendInput(1, new INPUT[] { x }, Marshal.SizeOf(typeof(INPUT))); }
  static void Mouse(uint flags, int data) { var x = new INPUT(); x.type = 0; x.u.mi.dwFlags = flags; x.u.mi.mouseData = (uint)data; Send(x); }
  public static void Click(int px, int py, bool right, bool dbl) {
    SetCursorPos(px, py); Thread.Sleep(60);
    int n = dbl ? 2 : 1;
    for (int i = 0; i < n; i++) { Mouse(right ? 0x0008u : 0x0002u, 0); Thread.Sleep(30); Mouse(right ? 0x0010u : 0x0004u, 0); Thread.Sleep(80); }
  }
  public static void Wheel(int px, int py, int clicks) { SetCursorPos(px, py); Thread.Sleep(50); Mouse(0x0800, clicks * 120); }
  public static void Key(ushort vk, bool up) { var x = new INPUT(); x.type = 1; x.u.ki.wVk = vk; x.u.ki.dwFlags = up ? 0x0002u : 0u; if (vk == 0x25 || vk == 0x26 || vk == 0x27 || vk == 0x28 || vk == 0x2D || vk == 0x2E || vk == 0x24 || vk == 0x23 || vk == 0x21 || vk == 0x22) x.u.ki.dwFlags |= 0x0001u; Send(x); }
  public static void Combo(ushort[] vks) { foreach (var v in vks) { Key(v, false); Thread.Sleep(25); } for (int i = vks.Length - 1; i >= 0; i--) { Key(vks[i], true); Thread.Sleep(25); } }
  public static void Type(string s) {
    foreach (char c in s) {
      if (c == '\\n') { Key(0x0D, false); Key(0x0D, true); Thread.Sleep(15); continue; }
      if (c == '\\r') continue;
      var d = new INPUT(); d.type = 1; d.u.ki.wScan = c; d.u.ki.dwFlags = 0x0004u; Send(d);
      var u = new INPUT(); u.type = 1; u.u.ki.wScan = c; u.u.ki.dwFlags = 0x0004u | 0x0002u; Send(u);
      Thread.Sleep(8);
    }
  }
  public static string Pos() { POINT p; GetCursorPos(out p); return p.X + "," + p.Y; }
}`;

// Steuerbefehle lesen wir zeilenweise als JSON; Zahlen/Text kommen nie in den PowerShell-Befehl selbst.
const PS_LOOP = `
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition $env:FC_CS
[FcIn]::SetProcessDPIAware() | Out-Null
[Console]::Out.WriteLine('BEREIT')
while ($null -ne ($line = [Console]::In.ReadLine())) {
  try {
    $c = $line | ConvertFrom-Json
    switch ($c.op) {
      'click' { [FcIn]::Click([int]$c.x, [int]$c.y, [bool]$c.right, [bool]$c.dbl) }
      'wheel' { [FcIn]::Wheel([int]$c.x, [int]$c.y, [int]$c.n) }
      'type'  { [FcIn]::Type([string]$c.text) }
      'combo' { [FcIn]::Combo([uint16[]]$c.vks) }
      'pos'   { }
    }
    [Console]::Out.WriteLine('OK ' + [FcIn]::Pos())
  } catch { [Console]::Out.WriteLine('ERR ' + $_.Exception.Message) }
}`;

const VK = {
  strg: 0x11, ctrl: 0x11, control: 0x11, alt: 0x12, shift: 0x10, umschalt: 0x10, win: 0x5B, windows: 0x5B,
  enter: 0x0D, eingabe: 0x0D, return: 0x0D, tab: 0x09, esc: 0x1B, escape: 0x1B, space: 0x20, leertaste: 0x20, leer: 0x20,
  backspace: 0x08, ruecktaste: 0x08, entf: 0x2E, delete: 0x2E, del: 0x2E, einfg: 0x2D, insert: 0x2D,
  pos1: 0x24, home: 0x24, ende: 0x23, end: 0x23, bild_hoch: 0x21, pageup: 0x21, bild_runter: 0x22, pagedown: 0x22,
  pfeil_hoch: 0x26, up: 0x26, hoch: 0x26, pfeil_runter: 0x28, down: 0x28, runter: 0x28, pfeil_links: 0x25, left: 0x25, links: 0x25, pfeil_rechts: 0x27, right: 0x27, rechts: 0x27,
  druck: 0x2C, printscreen: 0x2C
};
function parseCombo(s) {
  const parts = String(s || '').toLowerCase().replace(/\s+/g, '').split('+').filter(Boolean);
  if (!parts.length || parts.length > 4) throw new Error('Ungültige Tastenkombination');
  return parts.map(p => {
    if (VK[p] !== undefined) return VK[p];
    let m = p.match(/^f([1-9]|1[0-2])$/); if (m) return 0x6F + Number(m[1]);
    if (/^[a-z]$/.test(p)) return p.toUpperCase().charCodeAt(0);
    if (/^[0-9]$/.test(p)) return p.charCodeAt(0);
    throw new Error('Unbekannte Taste: ' + p);
  });
}
// Kombinationen, die nur mit ausdrücklicher Einzelfreigabe laufen (Abmelden, Sperren, Herunterfahren …)
const RISKY_COMBO = /^(win\+l|strg\+alt\+entf|ctrl\+alt\+delete|alt\+f4)$/i;

class ScreenControl {
  constructor({ getWindow, onAbort }) {
    this.getWindow = getWindow; this.onAbort = onAbort;
    this.proc = null; this.queue = []; this.buf = '';
    this.shot = null;      // { w, h, scale } des letzten Bildschirmfotos
    this.hidden = false;   // FreeChat-Fenster für die Steuerung minimiert?
    this.chatId = null;
  }
  static tools() { return TOOLS; }
  static has(name) { return NAMES.has(name); }

  helper() {
    if (this.proc && !this.proc.killed) return this.ready;
    this.proc = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', PS_LOOP], { windowsHide: true, env: { ...process.env, FC_CS: CSHARP } });
    this.ready = new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('Eingabe-Helfer startet nicht')), 20000);
      this.proc.stdout.on('data', d => {
        this.buf += d.toString();
        let i;
        while ((i = this.buf.indexOf('\n')) >= 0) {
          const line = this.buf.slice(0, i).trim(); this.buf = this.buf.slice(i + 1);
          if (line === 'BEREIT') { clearTimeout(t); resolve(); continue; }
          const q = this.queue.shift(); if (q) q(line);
        }
      });
      this.proc.on('exit', () => { this.proc = null; for (const q of this.queue.splice(0)) q('ERR Helfer beendet'); });
    });
    return this.ready;
  }
  async cmd(obj) {
    if (process.platform !== 'win32') throw new Error('Bildschirmsteuerung gibt es nur unter Windows');
    await this.helper();
    const line = await new Promise(resolve => { this.queue.push(resolve); this.proc.stdin.write(JSON.stringify(obj) + '\n'); });
    if (line.startsWith('ERR')) throw new Error(line.slice(4));
    const m = line.match(/OK (-?\d+),(-?\d+)/);
    return m ? { x: +m[1], y: +m[2] } : null;
  }

  async begin(chatId) {
    this.chatId = chatId;
    const { globalShortcut } = require('electron');
    if (!globalShortcut.isRegistered('Control+Alt+Escape')) {
      try { globalShortcut.register('Control+Alt+Escape', () => this.abort('Strg+Alt+Esc')); } catch {}
    }
    const win = this.getWindow();
    if (win && !win.isMinimized()) { win.minimize(); this.hidden = true; await new Promise(r => setTimeout(r, 450)); }
  }
  end() {
    try { require('electron').globalShortcut.unregister('Control+Alt+Escape'); } catch {}
    const win = this.getWindow();
    if (this.hidden && win && !win.isDestroyed()) { win.restore(); win.focus(); }
    this.hidden = false; this.shot = null; this.chatId = null;
  }
  abort(why) { const id = this.chatId; this.end(); if (id && this.onAbort) this.onAbort(id, why); }
  async checkCorner() { // Notbremse: Maus in die linke obere Ecke
    const p = await this.cmd({ op: 'pos' });
    if (p && p.x <= 2 && p.y <= 2) { this.abort('Maus in der Ecke'); throw new Error('Vom Nutzer gestoppt (Maus in die Ecke geschoben).'); }
  }

  async screenshot() {
    const { desktopCapturer, screen } = require('electron');
    const d = screen.getPrimaryDisplay();
    const physW = Math.round(d.size.width * d.scaleFactor), physH = Math.round(d.size.height * d.scaleFactor);
    const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: physW, height: physH } });
    const src = sources.find(s => String(s.display_id) === String(d.id)) || sources[0];
    if (!src) throw new Error('Kein Bildschirm gefunden');
    let img = src.thumbnail;
    const realW = img.getSize().width || physW;
    const maxW = 1280;
    if (realW > maxW) img = img.resize({ width: maxW, quality: 'good' });
    const { width: w, height: h } = img.getSize();
    this.shot = { w, h, scale: physW / w };
    return { mime: 'image/jpeg', base64: img.toJPEG(70).toString('base64'), w, h };
  }
  map(x, y) {
    if (!this.shot) throw new Error('Zuerst „bildschirm_ansehen“ aufrufen');
    const X = Math.round(Number(x)), Y = Math.round(Number(y));
    if (!(X >= 0 && Y >= 0 && X < this.shot.w && Y < this.shot.h)) throw new Error(`Koordinaten außerhalb des Bildes (0–${this.shot.w - 1} / 0–${this.shot.h - 1})`);
    return { x: Math.round(X * this.shot.scale), y: Math.round(Y * this.shot.scale) };
  }

  // Ausführen mit Freigabe. ask(req) kommt vom ToolRunner.
  async run(name, a, ask, chatId) {
    if (process.platform !== 'win32') return { ok: false, fehler: 'Bildschirmsteuerung gibt es (noch) nur unter Windows.' };
    const desc = {
      bildschirm_ansehen: 'Bildschirmfoto ansehen',
      maus_klicken: `${a.doppelklick ? 'Doppelklick' : a.taste === 'rechts' ? 'Rechtsklick' : 'Klick'} bei ${a.x}, ${a.y}`,
      text_tippen: `Text tippen: „${String(a.text || '').slice(0, 80)}${String(a.text || '').length > 80 ? '…' : ''}“`,
      taste_druecken: `Tasten: ${a.tasten}`,
      scrollen: `Scrollen ${a.richtung}`
    }[name];
    const risky = name === 'taste_druecken' && RISKY_COMBO.test(String(a.tasten || '').replace(/\s+/g, ''));
    const ok = await ask({ kind: 'bildschirm', danger: risky, title: 'Bildschirmsteuerung (Experiment): ' + desc, purpose: 'FreeChat steuert Maus und Tastatur. Notbremse: Strg+Alt+Esc oder Maus in die linke obere Ecke.', detail: name === 'text_tippen' ? String(a.text || '').slice(0, 2000) : '' });
    if (!ok) return { ok: false, fehler: 'Der Nutzer hat die Bildschirmsteuerung abgelehnt.' };
    if (this.chatId !== chatId) await this.begin(chatId);
    if (name !== 'bildschirm_ansehen') await this.checkCorner();
    switch (name) {
      case 'bildschirm_ansehen': {
        const s = await this.screenshot();
        return { ok: true, breite: s.w, hoehe: s.h, hinweis: 'Bild folgt als nächste Nachricht.', _bild: { mime: s.mime, base64: s.base64 } };
      }
      case 'maus_klicken': { const p = this.map(a.x, a.y); await this.cmd({ op: 'click', x: p.x, y: p.y, right: a.taste === 'rechts', dbl: !!a.doppelklick }); await wait(400); return { ok: true, geklickt: [a.x, a.y] }; }
      case 'text_tippen': { const t = String(a.text || ''); if (t.length > 4000) return { ok: false, fehler: 'Text zu lang (max. 4000 Zeichen)' }; await this.cmd({ op: 'type', text: t }); await wait(300); return { ok: true, getippt: t.length + ' Zeichen' }; }
      case 'taste_druecken': { const vks = parseCombo(a.tasten); await this.cmd({ op: 'combo', vks }); await wait(400); return { ok: true, tasten: a.tasten }; }
      case 'scrollen': {
        const n = Math.max(1, Math.min(15, Number(a.schritte) || 5)) * (a.richtung === 'hoch' ? 1 : -1);
        const p = a.x !== undefined && a.y !== undefined ? this.map(a.x, a.y) : this.map(Math.floor(this.shot ? this.shot.w / 2 : 0), Math.floor(this.shot ? this.shot.h / 2 : 0));
        await this.cmd({ op: 'wheel', x: p.x, y: p.y, n }); await wait(400); return { ok: true };
      }
    }
    return { ok: false, fehler: 'Unbekannt' };
  }
  dispose() { this.end(); if (this.proc) { try { this.proc.kill(); } catch {} } }
}
const wait = ms => new Promise(r => setTimeout(r, ms));

module.exports = { ScreenControl, parseCombo, SCREEN_TOOLS: TOOLS };
