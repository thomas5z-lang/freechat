const { app, BrowserWindow, ipcMain, shell, dialog, Menu, session, powerSaveBlocker } = require('electron');
const path = require('path');
const fs = require('fs');
const { Store, resolveDataDir, DEFAULT_SETTINGS } = require('./store');
const { Engine } = require('./engine');
const { PROVIDERS, extractKeys, listModels } = require('./providers');
const { readDocxText } = require('./tools');
const { McpManager } = require('./mcp');
const { Esp32Tools } = require('./esp32');
const { Attachments } = require('./attachments');
const backup = require('./backup');
const { Reminders } = require('./reminders');
const { ScreenControl } = require('./screen');
const { Notification } = require('electron');
const { nativeImage, webContents } = require('electron');

// Alle Internet-Anfragen über den Netzwerkteil von Chromium statt über Node.js:
// so gelten automatisch die Proxy-Einstellungen von Windows und die Zertifikate des Systems (wichtig in Firmennetzen).
const { net } = require('electron');
const nodeFetch = globalThis.fetch;
globalThis.fetch = (input, init) => (app.isReady() && !process.env.FC_NODE_FETCH ? net.fetch(input, init) : nodeFetch(input, init));

let win, store, engine, mcp, esp32, attachments, reminders, tunnel;
const { Tunnel } = require('./wg');
// Sprache der Fenster-/Dialogtitel (Deutsch Standard, Englisch umschaltbar)
const L = (de, en) => (store && store.getSettings().sprache === 'en' ? en : de);
const pendingPermits = new Map(); // id -> resolve

// --- Alles nur auf dem Stick ---
// Electron/Chromium legt sonst Cache, Einstellungen, Wörterbücher usw. unter %APPDATA% auf dem jeweiligen PC ab.
// Wir biegen alle diese Pfade in den Datenordner neben der .exe um, damit auf fremden PCs nichts zurückbleibt.
const DATA_DIR = resolveDataDir(app);
if (DATA_DIR) {
  const intern = path.join(DATA_DIR, '_intern');
  for (const [name, sub] of [['userData', ''], ['sessionData', 'sitzung'], ['crashDumps', 'absturzberichte'], ['logs', 'logs'], ['temp', 'temp']]) {
    const dir = path.join(intern, sub);
    try { fs.mkdirSync(dir, { recursive: true }); app.setPath(name, dir); } catch {}
  }
  app.commandLine.appendSwitch('disk-cache-dir', path.join(intern, 'cache'));
}

function createWindow() {
  win = new BrowserWindow({
    width: process.env.FC_WIN ? +process.env.FC_WIN.split('x')[0] : 1200, height: process.env.FC_WIN ? +process.env.FC_WIN.split('x')[1] : 820, minWidth: 720, minHeight: 500,
    backgroundColor: store && store.getSettings().theme === 'hell' ? '#faf9f5' : '#141414',
    title: 'FreeChat',
    icon: path.join(__dirname, 'renderer', 'icon.png'),
    autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: true }
  });
  Menu.setApplicationMenu(null);
  // Fenster-Fokus immer an die Seite weitergeben (sonst lassen sich Eingabefelder unter Windows manchmal nicht anklicken)
  win.on('focus', () => { if (!win.webContents.isFocused()) win.webContents.focus(); });
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  // Nur für automatische Tests: Bildschirmfoto der Oberfläche speichern und beenden.
  if (process.env.FC_SCREENSHOT) {
    win.webContents.on('console-message', (e, level, message) => console.log('[renderer]', message));
    win.webContents.once('did-finish-load', () => setTimeout(async () => {
      if (process.env.FC_EVAL) await win.webContents.executeJavaScript(process.env.FC_EVAL).catch(err => console.log('eval', err));
      setTimeout(async () => { const img = await win.webContents.capturePage(); fs.writeFileSync(process.env.FC_SCREENSHOT, img.toPNG()); app.quit(); }, 1500);
    }, 1500));
  }
  // Links aus Antworten im normalen Browser öffnen, nie im App-Fenster.
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:\/\//.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('file://')) { e.preventDefault(); if (/^https?:\/\//.test(url)) shell.openExternal(url); } });
  // Rechtschreibprüfung Deutsch + Englisch, Vorschläge per Rechtsklick
  try { win.webContents.session.setSpellCheckerLanguages(['de-DE', 'en-US']); } catch {}
  win.webContents.on('context-menu', (e, p) => {
    const items = [];
    for (const s of p.dictionarySuggestions || []) items.push({ label: s, click: () => win.webContents.replaceMisspelling(s) });
    if (items.length) items.push({ type: 'separator' });
    if (p.isEditable) items.push({ role: 'cut', label: 'Ausschneiden' }, { role: 'copy', label: 'Kopieren' }, { role: 'paste', label: 'Einfügen' }, { role: 'selectAll', label: 'Alles auswählen' });
    else if (p.selectionText) items.push({ role: 'copy', label: 'Kopieren' });
    if (items.length) Menu.buildFromTemplate(items).popup();
  });
}

app.whenReady().then(() => {
  if (!DATA_DIR) {
    dialog.showErrorBox('FreeChat – Speichern nicht möglich',
      'FreeChat speichert nur im Ordner neben der FreeChat.exe (z. B. auf deinem USB-Stick).\n\n' +
      'Dort kann gerade nicht geschrieben werden – ist der Stick schreibgeschützt oder voll?\n\nFreeChat wird beendet, damit nichts auf diesem PC gespeichert wird.');
    app.quit();
    return;
  }
  store = new Store(DATA_DIR);
  engine = new Engine(store);
  // WireGuard-Tunnel nach Hause (nur für Ollama, ohne Treiber/Adminrechte)
  tunnel = new Tunnel({ dataDir: store.dir, binPath: app.isPackaged ? path.join(process.resourcesPath, 'wireproxy.exe') : path.join(__dirname, '..', 'build', 'bin', process.platform === 'win32' ? 'wireproxy.exe' : 'wireproxy-linux') });
  engine.tunnel = tunnel;
  { const wg = (store.getSettings().lokal || {}).wg || {}; if (wg.an && wg.ziel) tunnel.start(wg.ziel); }
  mcp = new McpManager(store);
  engine.mcp = mcp;
  engine.permit = askPermission;
  esp32 = new Esp32Tools(store);
  engine.esp32 = esp32;
  attachments = new Attachments(store);
  engine.toPdf = htmlToPdf;
  engine.imageLoader = loadImageForModel;
  engine.renderPng = async (svg, w, h) => (await renderSvg(svg, w, h)).toPNG();
  engine.renderBgra = async (svg, w, h) => { const img = await renderSvg(svg, w, h); const s = img.getSize(); return { bgra: img.toBitmap(), w: s.width, h: s.height }; };
  engine.openPath = full => shell.openPath(full);
  engine.homeDir = app.getPath('home');
  if (process.platform === 'win32') app.setAppUserModelId('ZeroCool.FreeChat');
  engine.screen = new ScreenControl({ getWindow: () => win, onAbort: (chatId) => engine.stop(chatId) });
  reminders = new Reminders(path.join(DATA_DIR, 'erinnerungen.json'), showReminder);
  engine.reminders = reminders;
  // Mikrofon nur für das Hauptfenster (Diktieren), Vorschau-/PDF-Fenster bekommen gar keine Rechte
  session.defaultSession.setPermissionRequestHandler((wc, perm, cb, details) => {
    const main = win && wc === win.webContents;
    if (perm === 'media') return cb(!!main && (details.mediaTypes || []).every(t => t === 'audio'));
    cb(!!main);
  });
  createWindow();
  win.webContents.once('did-finish-load', () => { reminders.start(); const fs_ = auftraegeAus(process.argv); if (fs_.length) setTimeout(() => fs_.forEach(f => runAuftrag(f)), 1500); });
  // Anleitung auch als Datei neben die FreeChat.exe legen (zum Lesen ohne FreeChat, z. B. am Handy oder ausgedruckt)
  try {
    const exeDir = process.env.PORTABLE_EXECUTABLE_DIR;
    for (const [file, name] of [['anleitung.html', 'Anleitung.html'], ['guide.html', 'Guide (English).html']]) {
      const src = path.join(__dirname, 'renderer', file);
      if (!exeDir || !fs.existsSync(src)) continue;
      const dest = path.join(exeDir, name);
      const data = fs.readFileSync(src);
      if (!fs.existsSync(dest) || !fs.readFileSync(dest).equals(data)) fs.writeFileSync(dest, data);
    }
  } catch {}
  // Nur für automatische Tests: Werkzeuge mit echtem Bild-Rendering ausprobieren
  if (process.env.FC_SELFTEST) setTimeout(async () => {
    const ctx = { settings: store.getSettings(), toPdf: htmlToPdf, renderPng: engine.renderPng, renderBgra: engine.renderBgra, openPath: async () => 'test', reminders };
    const out = {};
    out.qr = await engine.tools.run('qr_code_erstellen', { inhalt: 'https://example.org', beschriftung: 'Beispiel' }, ctx);
    out.excel = await engine.tools.run('excel_erstellen', { dateiname: 'Diagramm.xlsx', blaetter: [{ name: 'Umsatz', spalten: ['Monat', 'Umsatz', 'Kosten'], zeilen: [['Jan', 100, 60], ['Feb', 150, 80], ['Mär', 120, 90]] }], diagramm: { typ: 'balken', titel: 'Umsatz 2026', kategorien_spalte: 'A', werte_spalten: ['B', 'C'] } }, ctx);
    out.pptx = await engine.tools.run('powerpoint_erstellen', { titel: 'Test', folien: [{ titel: 'Eins', punkte: ['a', 'b'] }] }, ctx);
    out.ls = await engine.tools.run('ls_mod_erstellen', { name: 'Test', lua_dateien: [{ pfad: 'scripts/Test.lua', inhalt: 'Test = {}' }] }, ctx);
    out.mc = await engine.tools.run('minecraft_addon_erstellen', { name: 'Test', ressourcen_dateien: [{ pfad: 'texts/de_DE.lang', inhalt: 'a=b' }] }, ctx);
    out.pdf = await engine.tools.run('pdf_aus_office', { datei: out.excel.datei }, ctx);
    const png = engine.renderPng; const chart = await png(require('./extras').chartSvg({ typ: 'balken', titel: 'Test', labels: ['A', 'B'], series: [{ name: 'x', values: [1, 2] }] }), 760, 420);
    fs.writeFileSync(path.join(store.filesDir, 'chart-test.png'), chart);
    console.log('SELFTEST ' + JSON.stringify(out));
    app.quit();
  }, 1500);
  // Nur für Entwicklung: Szenen für ein Vorstellungs-Video aufnehmen (Skript aus FC_VIDEO)
  if (process.env.FC_VIDEO) setTimeout(async () => {
    try {
      const js = c => win.webContents.executeJavaScript(`(async()=>{ ${c} })()`);
      const shot = async (file, ms = 350) => { await new Promise(r => setTimeout(r, ms)); fs.writeFileSync(file, (await win.webContents.capturePage()).toJPEG(94)); };
      await require(process.env.FC_VIDEO)({ win, store, engine, js, shot, BrowserWindow, path, fs });
    } catch (e) { console.error('VIDEO-FEHLER', e); }
    app.quit();
  }, 3000);
  // Nur für Entwicklung: im englischen Modus alle Bereiche öffnen und nicht übersetzte Texte sammeln
  if (process.env.FC_I18N_COLLECT) setTimeout(async () => {
    const shots = process.env.FC_I18N_SHOTS;
    const js = c => win.webContents.executeJavaScript(c);
    const snap = async n => { await new Promise(r => setTimeout(r, 700)); if (shots) fs.writeFileSync(path.join(shots, n + '.png'), (await win.webContents.capturePage()).toPNG()); };
    store.saveChat({ id: 'i18n', title: 'Demo', pinned: true, pinFarbe: '#39d353', created: Date.now(), messages: [{ role: 'user', content: 'Hi' }, { role: 'assistant', content: 'Hello', model: 'claude-sonnet-5', provider: 'turbo', kosten: 0.12, turbo: true, switches: [{ model: 'x', grund: 'Limit erreicht' }], tools: [{ name: 'fortschritt', args: {}, result: { ok: true, schritte: [{ text: 'A', erledigt: true }], erledigt: 1, gesamt: 1 } }, { name: 'datei_erstellen', args: {}, result: { ok: true, datei: 'a.html' } }, { name: 'befehl_ausfuehren', args: { befehl: 'dir' }, result: { ok: true, ausgabe: 'x' } }, { name: 'web_suche', args: {}, result: { ok: true } }, { name: 'rechnen', args: {}, result: { ok: true } }, { name: 'erinnerung_stellen', args: {}, result: { ok: true } }, { name: 'word_erstellen', args: {}, result: { ok: false, fehler: 'x' } }], error: 'Kein Modell hat geantwortet. Letzter Fehler: Netzwerkfehler: fetch failed' }] });
    await js(`closeSettings(); loadChats().then(()=>openChat('i18n'))`);
    await snap('chat');
    for (const t of ['keys', 'models', 'behavior', 'sender', 'memory', 'mcp', 'turbo', 'about']) { await js(`openSettings('${t}')`); await snap('set-' + t); if (t === 'behavior') { await js(`document.getElementById('palette').scrollIntoView({block:'center'}); 0`); await snap('palette'); } if (t === 'keys') { await js(`document.querySelector('.wg-box').scrollIntoView({block:'center'}); 0`); await snap('lokal'); } await js(`document.querySelectorAll('.modal').forEach(m=>{ if(m.id!=='settingsModal') return; }); 0`); }
    await js(`closeSettings(); newChat(); 0`); await snap('welcome');
    await js(`$('#btnTpl').click(); 0`); await snap('tpl');
    const miss = await js('JSON.stringify([...I18N.missing])');
    fs.writeFileSync(process.env.FC_I18N_COLLECT, miss);
    app.quit();
  }, 2500);
  // Nur für automatische Tests: Oberfläche mit laufender Aufgabe + Fehler fotografieren
  if (process.env.FC_UISHOT) setTimeout(async () => {
    const id = 'uishot';
    store.saveChat({ id, title: 'Testaufgabe', created: Date.now(), messages: [{ role: 'user', content: 'Baue mir eine kleine Webseite' }, { role: 'assistant', content: 'Ich habe angefangen …', provider: 'turbo', model: 'claude-sonnet-5', tools: [{ name: 'fortschritt', args: {}, result: { ok: true, schritte: [{ text: 'Ordner anlegen', erledigt: true }, { text: 'HTML schreiben', erledigt: false }], erledigt: 1, gesamt: 2 } }, { name: 'datei_erstellen', args: {}, result: { ok: true, datei: 'index.html' } }], error: 'Netzwerkfehler: Verbindung unterbrochen' }] });
    await win.webContents.executeJavaScript(`(async()=>{ document.querySelectorAll('dialog[open]').forEach(d=>d.close()); document.querySelectorAll('.modal,.overlay').forEach(d=>d.remove()); await openChat('${id}'); if(!${process.env.FC_UISHOT_IDLE ? 1 : 0}) live.set('${id}', { content:'', reasoning:'', switches:[], tools:[{name:'fortschritt'},{name:'datei_erstellen'}], model:{provider:'turbo',model:'claude-sonnet-5'}, t0: Date.now()-75000, toolRunning:'befehl_ausfuehren', toolDetail:'npm install', toolStart: Date.now()-95000 }); renderAll(); updateComposer(); })()`);
    await new Promise(r => setTimeout(r, 1200));
    fs.writeFileSync(process.env.FC_UISHOT, (await win.webContents.capturePage()).toPNG());
    app.quit();
  }, 2500);
  if (store.getSettings().mcpEnabled !== false) mcp.connectAll().catch(() => {});
  engine.refreshModels().catch(() => {});
});
if (!app.requestSingleInstanceLock({ argv: process.argv })) { app.quit(); }
app.on('second-instance', (e, argv, wd, data) => {
  const fs_ = auftraegeAus((data && data.argv) || argv);
  if (fs_.length) fs_.forEach(f => runAuftrag(f));
  else if (win) { if (win.isMinimized()) win.restore(); win.focus(); }
});

app.on('window-all-closed', () => app.quit());
app.on('before-quit', () => { if (tunnel) tunnel.stop(); if (mcp) mcp.closeAll(); if (reminders) reminders.stopAll(); if (engine && engine.screen) engine.screen.dispose(); });

// Freigabe-Abfrage: zeigt im Fenster eine Karte mit „Einmal erlauben / Für diesen Chat / Ablehnen“.
let permitSeq = 0;
function askPermission(chatId, req, signal) {
  return new Promise(resolve => {
    if (!win || win.isDestroyed()) return resolve('deny');
    const id = ++permitSeq;
    const done = answer => { if (pendingPermits.has(id)) { pendingPermits.delete(id); if (!win.isDestroyed()) win.webContents.send('permission:close', { id }); resolve(answer); } };
    pendingPermits.set(id, done);
    if (signal) signal.addEventListener('abort', () => done('deny'), { once: true });
    win.webContents.send('permission:request', { id, chatId, ...req });
    if (win.isMinimized()) win.restore();
    win.flashFrame(true);
  });
}
ipcMain.handle('permission:answer', (e, id, answer) => { const f = pendingPermits.get(id); if (f) f(['once', 'chat'].includes(answer) ? answer : 'deny'); return true; });

// MCP
ipcMain.handle('mcp:get', () => ({ text: fs.readFileSync(mcp.file, 'utf8'), status: mcp.status(), file: mcp.file }));
ipcMain.handle('mcp:save', async (e, text) => {
  try { mcp.saveConfig(text); } catch (err) { return { error: 'Kein gültiges JSON: ' + err.message }; }
  return { status: await mcp.connectAll() };
});
// ESP32-Werkzeuge
ipcMain.handle('esp32:status', () => esp32.status());
ipcMain.handle('esp32:setup', async e => {
  const send = t => { if (!e.sender.isDestroyed()) e.sender.send('esp32:log', t); };
  return await esp32.setup(send);
});

// Anhänge
ipcMain.handle('attach:paths', async (e, paths) => {
  const out = [];
  for (const p of paths || []) { try { out.push(await attachments.addFromPath(p)); } catch (err) { out.push({ name: path.basename(p), art: 'fehler', hinweis: err.message }); } }
  return out;
});
ipcMain.handle('attach:data', async (e, name, base64) => { try { return await attachments.addFromData(name, base64); } catch (err) { return { name, art: 'fehler', hinweis: err.message }; } });
ipcMain.handle('attach:pick', async () => {
  const r = await dialog.showOpenDialog(win, { title: L('Dateien anhängen', 'Attach files'), properties: ['openFile', 'multiSelections'], filters: [{ name: L('Alle unterstützten', 'All supported'), extensions: ['pdf', 'docx', 'xlsx', 'xlsm', 'txt', 'md', 'csv', 'json', 'html', 'png', 'jpg', 'jpeg', 'webp', 'gif', 'ino', 'py', 'js', 'c', 'cpp', 'h'] }, { name: 'Alle Dateien', extensions: ['*'] }] });
  if (r.canceled) return [];
  const out = [];
  for (const p of r.filePaths) { try { out.push(await attachments.addFromPath(p)); } catch (err) { out.push({ name: path.basename(p), art: 'fehler', hinweis: err.message }); } }
  return out;
});

// Bilder für das Modell verkleinern (max. 1600 px, JPEG) – spart Kontingent und passt zu allen Anbietern
function loadImageForModel(abs) {
  const img = nativeImage.createFromPath(abs);
  if (img.isEmpty()) return { mime: 'image/png', base64: fs.readFileSync(abs).toString('base64') };
  const { width, height } = img.getSize();
  const scale = Math.min(1, 1600 / Math.max(width, height));
  const out = scale < 1 ? img.resize({ width: Math.round(width * scale), height: Math.round(height * scale), quality: 'good' }) : img;
  return { mime: 'image/jpeg', base64: out.toJPEG(85).toString('base64') };
}

// HTML → PDF über ein unsichtbares Fenster (A4)
// SVG (Diagramm, Symbol, QR mit Text) in ein Bild umwandeln – über ein unsichtbares Fenster ohne JavaScript
async function renderSvg(svg, w, h) {
  const tmp = path.join(app.getPath('temp'), `freechat-bild-${Date.now()}-${Math.random().toString(36).slice(2)}.html`);
  fs.writeFileSync(tmp, `<!doctype html><html><head><meta charset="utf-8"><style>html,body{margin:0;padding:0;overflow:hidden;background:#fff}svg{display:block;width:${w}px;height:${h}px}</style></head><body>${svg}</body></html>`, 'utf8');
  const bw = new BrowserWindow({ show: false, width: w, height: h, useContentSize: true, frame: false, webPreferences: { sandbox: true, contextIsolation: true, javascript: false, offscreen: true, partition: 'bild', zoomFactor: 1 } });
  try {
    await bw.loadFile(tmp);
    await new Promise(r => setTimeout(r, 200));
    const img = await bw.webContents.capturePage({ x: 0, y: 0, width: w, height: h });
    const s = img.getSize();
    return s.width === w && s.height === h ? img : img.resize({ width: w, height: h, quality: 'best' });
  } finally { bw.destroy(); try { fs.unlinkSync(tmp); } catch {} }
}

// Erinnerung anzeigen: Windows-Benachrichtigung + Hinweis im Fenster (falls Benachrichtigungen aus sind)
function showReminder(r, verpasst) {
  const title = verpasst ? L('⏰ Verpasste Erinnerung', '⏰ Missed reminder') : L('⏰ Erinnerung', '⏰ Reminder');
  try {
    if (Notification.isSupported()) {
      const n = new Notification({ title, body: r.text, silent: false, icon: path.join(__dirname, 'renderer', 'icon.png') });
      n.on('click', () => { if (win) { if (win.isMinimized()) win.restore(); win.show(); win.focus(); } });
      n.show();
    }
  } catch {}
  if (win && !win.isDestroyed()) {
    win.webContents.send('reminder', { text: r.text, at: r.at, verpasst });
    if (!win.isFocused()) win.flashFrame(true);
  }
}

async function htmlToPdf(html, { margins = 'none' } = {}) {
  const tmp = path.join(app.getPath('temp'), `freechat-pdf-${Date.now()}-${Math.random().toString(36).slice(2)}.html`);
  fs.writeFileSync(tmp, html, 'utf8');
  const w = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true, javascript: false, partition: 'pdf' } });
  try {
    await w.loadFile(tmp);
    return await w.webContents.printToPDF({ pageSize: 'A4', printBackground: true, preferCSSPageSize: true, margins: { marginType: margins === 'none' ? 'none' : 'default' } });
  } finally { w.destroy(); try { fs.unlinkSync(tmp); } catch {} }
}
ipcMain.handle('files:toPdf', async (e, rel) => {
  const res = await engine.tools.run('pdf_erstellen', { aus_datei: rel }, { toPdf: htmlToPdf });
  return res;
});

// Vorschau für HTML/SVG-Dateien in einem eigenen, abgeschotteten Fenster
ipcMain.handle('files:preview', (e, rel) => {
  const full = insideFiles(rel);
  const w = new BrowserWindow({
    width: 1100, height: 800, title: L('Vorschau – ', 'Preview – ') + path.basename(full), backgroundColor: '#ffffff', autoHideMenuBar: true,
    icon: path.join(__dirname, 'renderer', 'icon.png'),
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, partition: 'vorschau' }
  });
  w.setMenu(null);
  w.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:\/\//.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  w.loadFile(full);
  return true;
});

ipcMain.handle('mcp:reconnect', async () => ({ status: await mcp.connectAll() }));

const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

// --- IPC ---
ipcMain.handle('info', () => ({ dataDir: store.dir, portable: !!process.env.PORTABLE_EXECUTABLE_DIR, filesDir: store.filesDir, version: app.getVersion(), standardVorlagen: DEFAULT_SETTINGS.vorlagen, standardPrompt: { de: DEFAULT_SETTINGS.systemPrompt, en: 'You are FreeChat, a helpful AI assistant. Answer in English unless the user writes in another language. Be clear and direct. If the user wants a file, a program, a Word document or an Excel sheet, create it with the tools instead of just writing the content into the chat.' }, providers: Object.fromEntries(Object.entries(PROVIDERS).map(([k, v]) => [k, { name: v.name, keyUrl: v.keyUrl, turbo: !!v.turbo }])) }));
ipcMain.handle('settings:get', () => store.getSettings());
ipcMain.handle('settings:save', (e, s) => store.saveSettings(s));

ipcMain.handle('chats:list', () => store.listChats());
ipcMain.handle('chats:get', (e, id) => store.getChat(id));
ipcMain.handle('chats:delete', (e, id) => { engine.stop(id); store.deleteChat(id); return true; });
ipcMain.handle('chats:rename', (e, id, title) => { const c = store.getChat(id); if (c) { c.title = String(title).slice(0, 80); store.saveChat(c); } return true; });

ipcMain.handle('chat:send', async (e, { chatId, text, anhaenge, nacht }) => {
  let chat = chatId && store.getChat(chatId);
  const atts = Array.isArray(anhaenge) ? anhaenge : [];
  if (!chat) chat = { id: newId(), title: makeTitle(text || (atts[0] && atts[0].name) || 'Anhang'), created: Date.now(), messages: [] };
  const msg = { role: 'user', content: String(text || '') };
  if (atts.length) msg.anhaenge = atts;
  chat.messages.push(msg);
  store.saveChat(chat);
  runResponse(e.sender, chat.id, nacht ? { nacht: true } : undefined);
  return { chatId: chat.id, title: chat.title };
});

// Letzte Antwort neu erzeugen, optional mit einem anderen Modell.
ipcMain.handle('chat:regenerate', async (e, { chatId, otherModel }) => {
  const chat = store.getChat(chatId);
  if (!chat) return false;
  let exclude = null;
  while (chat.messages.length && chat.messages[chat.messages.length - 1].role === 'assistant') {
    const m = chat.messages.pop();
    if (otherModel && m.provider && m.model) exclude = `${m.provider}:${m.model}`;
  }
  store.saveChat(chat);
  runResponse(e.sender, chat.id, { excludeModel: exclude });
  return true;
});

ipcMain.handle('chat:stop', (e, chatId) => { engine.stop(chatId); return true; });

function runResponse(sender, chatId, opts = {}) {
  const emit = ev => { if (sender && !sender.isDestroyed()) sender.send('chat:event', { chatId, ...ev }); };
  // Nachtmodus: PC wach halten, bei Fehlern bis zu 5-mal selbst weitermachen, am Ende melden
  const blocker = opts.nacht ? powerSaveBlocker.start('prevent-app-suspension') : null;
  return engine.respond(chatId, emit, opts)
    .catch(err => { const m = { role: 'assistant', content: '', error: 'Interner Fehler: ' + err.message }; emit({ type: 'done', message: m }); return m; })
    .then(async msg => {
      if (blocker !== null) powerSaveBlocker.stop(blocker);
      const retry = opts.retry || 0;
      if (opts.nacht && msg && msg.error && !msg.stopped && retry < 5 && !/Turbo|Schlüssel/.test(msg.error)) {
        await new Promise(r => setTimeout(r, 60e3)); // eine Minute warten (z. B. Netz weg, Modell wird neu geladen)
        const chat = store.getChat(chatId); if (!chat) return msg;
        chat.messages.push({ role: 'user', content: '(Automatisch im Nachtmodus) Es gab eine Unterbrechung. Bitte mach genau dort weiter, wo du aufgehört hast.' });
        store.saveChat(chat);
        emit({ type: 'reload' });
        return runResponse(sender, chatId, { ...opts, retry: retry + 1 });
      }
      if (opts.nacht && Notification.isSupported()) {
        try { new Notification({ title: L('🌙 Nachtauftrag fertig', '🌙 Night task finished'), body: msg && msg.error ? L('Mit Fehler beendet', 'Finished with an error') : L('Morgen-Bericht liegt im Chat bereit', 'Morning report is ready in the chat'), icon: path.join(__dirname, 'renderer', 'icon.png') }).show(); } catch {}
      }
      return msg;
    });
}

/* ---------- Aufträge per Datei (z. B. von Claude über die PC-Steuerung): FreeChat.exe --auftrag "pfad\\auftrag.md" ----------
   Der Auftrag läuft im Nachtmodus mit dem lokalen Modell. Daneben entstehen <name>.status.json (laufend) und <name>.bericht.md (am Ende). */
async function runAuftrag(file) {
  const base = file.replace(/\.(md|txt)$/i, '');
  const statusFile = base + '.status.json', reportFile = base + '.bericht.md';
  const writeStatus = o => { try { fs.writeFileSync(statusFile, JSON.stringify({ ...o, zeit: new Date().toISOString() }, null, 2)); } catch {} };
  let text;
  try { text = fs.readFileSync(file, 'utf8').trim(); } catch (e) { writeStatus({ status: 'fehler', fehler: 'Auftrag nicht lesbar: ' + e.message }); return; }
  const s = store.getSettings();
  // Modell: Zeile „MODELL: name“ im Auftrag, sonst das fest gewählte lokale Modell, sonst das erste lokale Modell mit Werkzeugen
  let model = (text.match(/^MODELL:\s*(\S+)\s*$/mi) || [])[1];
  // Rechnerverbund: Zeile „RECHNER: 192.168.178.30“ (oder mit :Port / http://…) – das Denken übernimmt Ollama auf diesem PC
  const rechner = (text.match(/^RECHNER:\s*(\S+)\s*$/mi) || [])[1];
  text = text.replace(/^(MODELL|RECHNER):.*$/gmi, '').trim();
  const lokalUrl = rechner ? (/^https?:\/\//i.test(rechner) ? rechner.replace(/\/+$/, '') : `http://${rechner}${/:\d+$/.test(rechner) ? '' : ':11434'}`).replace(/(\/v1)?$/, '/v1') : null;
  if (rechner) {
    const info = await require('./providers').ollamaInfo(fetch, lokalUrl);
    if (!info) { writeStatus({ status: 'fehler', rechner, fehler: `Ollama auf ${rechner} nicht erreichbar (läuft Ollama dort mit OLLAMA_HOST=0.0.0.0? Firewall?)` }); return; }
    if (!model) { const m = info.models.find(x => x.tools); model = m && m.name; }
    else if (!info.models.some(x => x.name === model || x.name === model + ':latest')) { writeStatus({ status: 'fehler', rechner, fehler: `Modell ${model} gibt es auf ${rechner} nicht. Vorhanden: ${info.models.map(x => x.name).join(', ')}` }); return; }
  }
  if (!model && s.fixedModel && s.fixedModel.startsWith('lokal:')) model = s.fixedModel.slice(6);
  if (!model) { try { await engine.refreshModels(); } catch {} const l = (engine.catalog.lokal || []).find(m => m.tools); model = l && l.id; }
  if (!model) { writeStatus({ status: 'fehler', fehler: 'Kein lokales Modell gefunden (Ollama läuft? Lokal eingeschaltet?)' }); return; }
  const chat = { id: newId(), title: makeTitle('Auftrag: ' + text.split('\n')[0]), created: Date.now(), messages: [{ role: 'user', content: text }] };
  store.saveChat(chat);
  const t0 = Date.now();
  writeStatus({ status: 'läuft', chatId: chat.id, modell: model, rechner: rechner || 'dieser PC' });
  if (win && !win.isDestroyed()) win.webContents.send('chats:changed');
  const msg = await runResponse(win ? win.webContents : null, chat.id, { nacht: true, fixedModel: 'lokal:' + model, lokalUrl });
  const full = store.getChat(chat.id) || chat;
  const tools = full.messages.filter(m => m.role === 'assistant').flatMap(m => m.tools || []);
  const files = [...new Set(tools.map(t => t.result && (t.result.pfad || t.result.datei)).filter(Boolean).map(f => path.isAbsolute(f) ? f : path.join(store.filesDir, f)))];
  const nacht = full.messages.filter(m => m.nacht).map(m => m.nacht);
  const abgelehnt = nacht.flatMap(n => n.abgelehnt);
  const fehler = tools.filter(t => t.result && t.result.ok === false).map(t => t.name + ': ' + String(t.result.fehler || '').slice(0, 160));
  const last = [...full.messages].reverse().find(m => m.role === 'assistant') || {};
  const report = [
    `# Bericht: ${chat.title}`, '',
    `- Status: ${last.error ? 'mit Fehler beendet' : last.stopped ? 'gestoppt' : 'fertig'}`,
    `- Modell: ${model}`, `- Rechner: ${rechner || 'dieser PC'}`, `- Dauer: ${Math.round((Date.now() - t0) / 60000)} min`, `- Werkzeug-Schritte: ${tools.length}`,
    `- Dateiordner: ${store.filesDir}`, '',
    '## Erstellte / geänderte Dateien', ...(files.length ? files.map(f => '- ' + f) : ['- (keine)']), '',
    '## Abgelehnte Aktionen (Nachtmodus)', ...(abgelehnt.length ? abgelehnt.map(a => '- ' + a) : ['- (keine)']), '',
    '## Fehlgeschlagene Schritte', ...(fehler.length ? fehler.slice(-15).map(a => '- ' + a) : ['- (keine)']), '',
    '## Abschlussantwort des Modells', '', String(last.content || last.error || '').trim()
  ].join('\n');
  try { fs.writeFileSync(reportFile, report); } catch {}
  writeStatus({ status: last.error ? 'fehler' : 'fertig', chatId: chat.id, modell: model, rechner: rechner || 'dieser PC', schritte: tools.length, bericht: reportFile });
}
// Robust, weil Chromium die Argumente einer zweiten Instanz umsortieren kann: --auftrag=pfad, --auftrag pfad, oder irgendeine .md/.txt nach --auftrag
function auftraegeAus(argv) {
  argv = (argv || []).map(String);
  const eq = argv.filter(a => a.startsWith('--auftrag=')).map(a => a.slice(10));
  if (!eq.length && !argv.includes('--auftrag')) return [];
  const cand = [...eq, ...argv.filter(a => a && !a.startsWith('--') && /\.(md|txt)$/i.test(a))];
  return [...new Set(cand.map(a => path.resolve(a)).filter(f => { try { return fs.existsSync(f); } catch { return false; } }))];
}
const auftragAus = argv => auftraegeAus(argv)[0] || null;

function makeTitle(t) {
  const s = String(t).replace(/\s+/g, ' ').trim();
  return s.length > 42 ? s.slice(0, 40) + '…' : s || 'Neuer Chat';
}

ipcMain.handle('models:list', async (e, force) => {
  const r = await engine.refreshModels(!!force);
  const now = Date.now();
  const paused = {};
  for (const [k, t] of Object.entries(engine.modelPause)) if (t > now) paused[k] = t;
  for (const [p, t] of Object.entries(engine.providerPause)) if (t > now) paused[p + ':*'] = t;
  return { ...r, stats: store.getStats(), paused };
});

ipcMain.handle('models:resetPauses', () => { engine.modelPause = {}; engine.providerPause = {}; return true; });
ipcMain.handle('turbo:status', () => ({ verbrauch: engine.budget.read(), preise: require('./turbo').PRICES.map(([re, i, o]) => ({ muster: String(re).replace(/^\/|\/$/g, ''), input: i, output: o })) }));
ipcMain.handle('turbo:reset', () => engine.budget.reset());
ipcMain.handle('stats:reset', () => { store.saveStats({}); return true; });

ipcMain.handle('turbo:test', async (e, url, key) => {
  require('./providers').setTurboEndpoint(url);
  if (!require('./providers').PROVIDERS.turbo.base) return { ok: false, error: 'Bitte eine Adresse eingeben, die mit https:// beginnt.' };
  try { const l = await listModels('turbo', key); return { ok: true, count: l.length, name: require('./providers').PROVIDERS.turbo.name }; }
  catch (err) { return { ok: false, error: err.message, name: require('./providers').PROVIDERS.turbo.name }; }
});

// WireGuard: Datei aus der FRITZ!Box einlesen, Tunnel an/aus, Status
ipcMain.handle('wg:info', () => tunnel.info());
ipcMain.handle('wg:import', async () => {
  const r = await dialog.showOpenDialog(win, { title: L('WireGuard-Datei aus der FRITZ!Box wählen', 'Choose WireGuard file'), properties: ['openFile'], filters: [{ name: 'WireGuard', extensions: ['conf', 'txt'] }] });
  if (r.canceled || !r.filePaths[0]) return { ok: false };
  try { tunnel.saveConf(fs.readFileSync(r.filePaths[0], 'utf8')); return { ok: true, info: tunnel.info() }; }
  catch (e) { return { ok: false, error: e.message }; }
});
ipcMain.handle('wg:remove', () => { tunnel.removeConf(); const s = store.getSettings(); s.lokal = { ...s.lokal, wg: { ...(s.lokal.wg || {}), an: false } }; store.saveSettings(s); return tunnel.info(); });
ipcMain.handle('wg:set', async (e, an, ziel) => {
  const s = store.getSettings();
  s.lokal = { ...s.lokal, wg: { an: !!an, ziel: String(ziel || '').trim() } };
  store.saveSettings(s);
  if (an) tunnel.start(s.lokal.wg.ziel); else tunnel.stop();
  await new Promise(r => setTimeout(r, 1500)); // kurz warten, bis der Tunnel steht
  return tunnel.info();
});

ipcMain.handle('keys:test', async (e, provider, key) => {
  if (provider === 'lokal') require('./providers').setLocalEndpoint(engine.localUrl(store.getSettings()));
  try {
    const l = await listModels(provider, key);
    // Ollama: zusätzlich Version und Fähigkeiten der Modelle (Werkzeuge / Bilder) anzeigen
    const ollama = provider === 'lokal' ? await require('./providers').ollamaInfo() : null;
    return { ok: true, count: l.length, ollama };
  }
  catch (err) { return { ok: false, error: err.message }; }
});

// Schlüssel aus einer Datei (z. B. API.txt auf dem Stick) übernehmen – die Schlüssel werden nur lokal gelesen.
ipcMain.handle('keys:import', async () => {
  const r = await dialog.showOpenDialog(win, {
    title: L('Datei mit API-Schlüsseln wählen', 'Choose file with API keys'),
    properties: ['openFile'],
    filters: [{ name: 'Text, Word, Excel', extensions: ['txt', 'md', 'json', 'csv', 'env', 'docx', 'xlsx', 'ini', 'cfg'] }, { name: 'Alle Dateien', extensions: ['*'] }]
  });
  if (r.canceled || !r.filePaths[0]) return { canceled: true };
  const file = r.filePaths[0];
  let text = '';
  try {
    const ext = path.extname(file).toLowerCase();
    if (ext === '.docx') text = await readDocxText(file);
    else if (ext === '.xlsx') {
      const ExcelJS = require('exceljs'); const wb = new ExcelJS.Workbook(); await wb.xlsx.readFile(file);
      wb.worksheets.forEach(ws => ws.eachRow(row => { text += row.values.join(' ') + '\n'; }));
    } else text = fs.readFileSync(file, 'utf8');
  } catch (err) { return { error: 'Datei konnte nicht gelesen werden: ' + err.message }; }
  const { found, unknown } = extractKeys(text);
  if (!Object.keys(found).length) return { error: 'In der Datei wurde kein bekannter Schlüssel gefunden (gesucht: Google „AIza…“ oder „AQ.…“, Groq „gsk_…“, OpenRouter „sk-or-v1-…“, NVIDIA „nvapi-…“).' + (unknown.length ? ' Nicht zuordenbar: ' + unknown.join(', ') : '') };
  const s = store.getSettings();
  Object.assign(s.keys, found);
  store.saveSettings(s);
  engine.refreshModels(true).catch(() => {});
  return { imported: Object.keys(found), unknown };
});

// Gedächtnis
ipcMain.handle('memory:get', () => store.getMemory());
ipcMain.handle('memory:save', (e, m) => store.saveMemory(m));

// Dateien öffnen – nur innerhalb des eigenen Dateien-Ordners.
function insideFiles(rel) {
  const full = path.resolve(store.filesDir, String(rel || ''));
  if (!(full + path.sep).startsWith(path.resolve(store.filesDir) + path.sep) && full !== path.resolve(store.filesDir)) throw new Error('Ungültiger Pfad');
  return full;
}
// Dateien öffnen: im Dateien-Ordner oder (Arbeitsmodus) in freigegebenen Ordnern
const openable = rel => {
  if (typeof rel === 'string' && path.isAbsolute(rel)) {
    const ag = engine && engine.tools && engine.tools.agent;
    const st = store.getSettings();
    const ok = ag && (ag.allowedAbs(rel, null, st) || [...ag.folders.keys()].some(id => ag.allowedAbs(rel, id, st)));
    if (!ok) throw new Error('Pfad nicht freigegeben');
    return path.resolve(rel);
  }
  return insideFiles(rel);
};
ipcMain.handle('files:open', (e, rel) => shell.openPath(openable(rel)));
ipcMain.handle('files:show', (e, rel) => { shell.showItemInFolder(openable(rel)); return true; });
ipcMain.handle('folders:pick', async () => { const r = await dialog.showOpenDialog(win, { title: L('Ordner für FreeChat freigeben', 'Share folder with FreeChat'), properties: ['openDirectory'] }); return r.canceled ? null : r.filePaths[0]; });
ipcMain.handle('files:openFolder', () => shell.openPath(store.filesDir));
ipcMain.handle('data:openFolder', () => shell.openPath(store.dir));
ipcMain.handle('open:external', (e, url) => { if (/^https:\/\//.test(url)) shell.openExternal(url); return true; });

ipcMain.handle('chats:search', (e, q) => store.searchChats(q));
// Anleitung in einem eigenen Fenster (offline, ohne JavaScript); Links ins Internet öffnen im Browser
let helpWin = null;
ipcMain.handle('help:open', () => {
  if (helpWin && !helpWin.isDestroyed()) { helpWin.show(); helpWin.focus(); return true; }
  helpWin = new BrowserWindow({ width: 1000, height: 860, title: L('FreeChat – Anleitung', 'FreeChat – Guide'), autoHideMenuBar: true, backgroundColor: '#fbfbf8', icon: path.join(__dirname, 'renderer', 'icon.png'), webPreferences: { sandbox: true, contextIsolation: true, javascript: false, partition: 'anleitung' } });
  helpWin.setMenu(null);
  helpWin.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:\/\//.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  helpWin.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('file://')) { e.preventDefault(); if (/^https?:\/\//.test(url)) shell.openExternal(url); } });
  const guide = path.join(__dirname, 'renderer', 'guide.html');
  helpWin.loadFile(L('', 'en') === 'en' && fs.existsSync(guide) ? guide : path.join(__dirname, 'renderer', 'anleitung.html'));
  helpWin.on('closed', () => { helpWin = null; });
  return true;
});
ipcMain.handle('chats:pin', (e, id, pinned, farbe) => { const c = store.getChat(id); if (!c) return false; c.pinned = !!pinned; c.pinFarbe = pinned && /^#[0-9a-f]{6}$/i.test(String(farbe || '')) ? farbe : ''; store.saveChat(c, { keepUpdated: true }); return true; });
ipcMain.handle('reminders:list', () => reminders ? reminders.list() : []);
ipcMain.handle('reminders:remove', (e, id) => { if (reminders) reminders.remove(String(id)); return true; });

// Diktieren: Aufnahme aus dem Fenster → Groq Whisper (kostenlos mit dem Groq-Schlüssel) → Text
ipcMain.handle('speech:transcribe', async (e, data, mime) => {
  const key = store.getSettings().keys.groq;
  if (!key) return { ok: false, fehler: 'Zum Diktieren wird ein (kostenloser) Groq-Schlüssel gebraucht – unter Einstellungen → Schlüssel eintragen.' };
  const buf = Buffer.from(data);
  if (!buf.length) return { ok: false, fehler: 'Keine Aufnahme' };
  if (buf.length > 24 * 1024 * 1024) return { ok: false, fehler: 'Aufnahme zu lang' };
  const ext = /ogg/.test(mime) ? 'ogg' : /mp4|m4a/.test(mime) ? 'm4a' : 'webm';
  const boundary = '----FreeChat' + Math.random().toString(36).slice(2);
  const field = (n, v) => Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${n}"\r\n\r\n${v}\r\n`);
  const body = Buffer.concat([
    field('model', 'whisper-large-v3-turbo'), field('language', 'de'), field('response_format', 'json'), field('temperature', '0'),
    Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="diktat.${ext}"\r\nContent-Type: ${mime || 'audio/webm'}\r\n\r\n`), buf, Buffer.from(`\r\n--${boundary}--\r\n`)
  ]);
  try {
    const res = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', { method: 'POST', headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'multipart/form-data; boundary=' + boundary }, body });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) return { ok: false, fehler: (j.error && j.error.message) || ('HTTP ' + res.status) };
    return { ok: true, text: String(j.text || '').trim() };
  } catch (err) { return { ok: false, fehler: 'Netzwerkfehler: ' + err.message }; }
});
ipcMain.handle('disk:space', () => backup.diskSpace(store.dir));
ipcMain.handle('disk:sizes', () => backup.folderSizes(store.dir));
ipcMain.handle('backup:create', async () => {
  const stamp = new Date().toISOString().slice(0, 10);
  const r = await dialog.showSaveDialog(win, { title: L('FreeChat sichern', 'Back up FreeChat'), defaultPath: `FreeChat-Sicherung-${stamp}.zip`, filters: [{ name: 'ZIP', extensions: ['zip'] }] });
  if (r.canceled || !r.filePath) return { canceled: true };
  try { return await backup.createBackup(store, r.filePath); } catch (err) { return { ok: false, fehler: err.message }; }
});
ipcMain.handle('backup:restore', async () => {
  const r = await dialog.showOpenDialog(win, { title: L('FreeChat-Sicherung einspielen', 'Restore FreeChat backup'), properties: ['openFile'], filters: [{ name: 'ZIP', extensions: ['zip'] }] });
  if (r.canceled || !r.filePaths.length) return { canceled: true };
  try { return await backup.restoreBackup(store, r.filePaths[0]); } catch (err) { return { ok: false, fehler: err.message }; }
});
ipcMain.handle('backup:showFile', (e, p) => { if (typeof p === 'string' && p.toLowerCase().endsWith('.zip')) shell.showItemInFolder(p); return true; });

ipcMain.handle('chats:export', async () => {
  const r = await dialog.showSaveDialog(win, { title: L('Alle Chats exportieren', 'Export all chats'), defaultPath: 'FreeChat-Export.json' });
  if (r.canceled || !r.filePath) return false;
  const all = store.listChats().map(c => store.getChat(c.id));
  fs.writeFileSync(r.filePath, JSON.stringify(all, null, 2), 'utf8');
  return true;
});
