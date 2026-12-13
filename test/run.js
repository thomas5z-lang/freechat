process.env.FC_HEDGE_MS = '300';
// Offline-Test der Kernlogik mit simulierten Anbietern (kein Internet, keine echten Schlüssel nötig).
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert');
const { Store } = require('../src/store');
const { Engine } = require('../src/engine');
const { extractKeys, classifyError, ProviderError } = require('../src/providers');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fc-test-'));
const store = new Store(tmp);
const s = store.getSettings();
s.keys = { google: 'AIzaTEST', groq: 'gsk_TEST', openrouter: 'sk-or-v1-TEST' };
s.sortMode = 'provider'; // für den Wechsel-Test feste Anbieter-Reihenfolge
store.saveSettings(s);

const sse = chunks => new Response(new ReadableStream({
  start(c) { for (const ch of chunks) c.enqueue(new TextEncoder().encode('data: ' + JSON.stringify(ch) + '\n\n')); c.enqueue(new TextEncoder().encode('data: [DONE]\n\n')); c.close(); }
}), { status: 200 });
const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

let groqCalls = 0, geminiMode = false;
const geminiBodies = [];
const log = [];
async function fakeFetch(url, opts = {}) {
  if (/\/models(\?|$)/.test(url)) {
    if (url.includes('googleapis')) { assert(opts.headers['x-goog-api-key'], 'Google braucht x-goog-api-key'); return json(200, { models: [{ name: 'models/gemini-2.5-flash', supportedGenerationMethods: ['generateContent'] }, { name: 'models/gemini-2.5-flash-lite', supportedGenerationMethods: ['generateContent'] }, { name: 'models/text-embedding-004', supportedGenerationMethods: ['embedContent'] }] }); }
    if (url.includes('nvidia')) return json(200, { data: [] });
    if (url.includes('groq')) return json(200, { data: [{ id: 'llama-3.3-70b-versatile', context_window: 128000 }, { id: 'whisper-large-v3' }] });
    return json(200, { data: [{ id: 'deepseek/deepseek-chat:free', name: 'DeepSeek (free)', context_length: 64000, supported_parameters: ['tools'] }, { id: 'paid/model', pricing: { prompt: '1' } }] });
  }
  const body = JSON.parse(opts.body);
  log.push(body.model || url.split('/models/')[1]);
  if (url.includes('googleapis')) {
    if (!geminiMode) return json(429, { error: { code: 429, status: 'RESOURCE_EXHAUSTED', message: 'Resource has been exhausted (e.g. check quota).' } });
    geminiBodies.push(body);
    if (geminiBodies.length === 1) return sse([{ candidates: [{ content: { role: 'model', parts: [{ functionCall: { name: 'datei_erstellen', args: { dateiname: 'hallo.py', inhalt: 'print(\"Hallo\")' } }, thoughtSignature: 'SIG123' }] } }] }]);
    return sse([{ candidates: [{ content: { parts: [{ text: 'Programm ' }] } }] }, { candidates: [{ content: { parts: [{ text: 'hallo.py erstellt.' }] } }] }]);
  }
  if (url.includes('groq')) {
    groqCalls++;
    if (groqCalls === 1) {
      return sse([
        { choices: [{ delta: { tool_calls: [{ index: 0, id: 'c1', function: { name: 'word_erstellen', arguments: '{"dateiname":"Test.docx",' } }] } }] },
        { choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: '"inhalt":"# Titel\\n\\nHallo **Welt**\\n\\n- Punkt 1\\n- Punkt 2\\n\\n| A | B |\\n|---|---|\\n| 1 | 2 |"}' } }] } }] },
        { choices: [{ delta: { tool_calls: [{ index: 1, id: 'c2', function: { name: 'excel_erstellen', arguments: JSON.stringify({ dateiname: 'Liste', blaetter: [{ name: 'Daten', spalten: ['Name', 'Wert'], zeilen: [['a', '1,5'], ['b', 2], ['Summe', '=SUM(B2:B3)']] }] }) } }] } }] },
        { choices: [{ delta: { tool_calls: [{ index: 2, id: 'c3', function: { name: 'merken', arguments: '{"text":"Nutzer mag kurze Antworten"}' } }] } }] }
      ]);
    }
    if (groqCalls === 2) assert(body.messages.some(m => m.role === 'tool'), 'Werkzeug-Ergebnis fehlt im Verlauf');
    return sse([{ choices: [{ delta: { content: 'Fertig: ' } }] }, { choices: [{ delta: { content: 'Test.docx und Liste.xlsx sind erstellt.' } }] }]);
  }
  return json(500, { error: { message: 'sollte nicht aufgerufen werden' } });
}

(async () => {
  const engine = new Engine(store, { fetchImpl: fakeFetch });
  const r = await engine.refreshModels(true);
  assert.deepStrictEqual(r.models.google.map(m => m.id), ['gemini-2.5-flash', 'gemini-2.5-flash-lite']);
  assert.deepStrictEqual(r.models.groq.map(m => m.id), ['llama-3.3-70b-versatile']);
  assert.deepStrictEqual(r.models.openrouter.map(m => m.id), ['deepseek/deepseek-chat:free']);

  const chat = { id: 't1', title: 'Test', created: Date.now(), messages: [{ role: 'user', content: 'Mach mir ein Word und Excel' }] };
  store.saveChat(chat);
  const events = [];
  const msg = await engine.respond('t1', ev => events.push(ev));
  assert(!msg.error, 'Fehler: ' + msg.error);
  assert.strictEqual(msg.provider, 'groq');
  assert.strictEqual(msg.switches.length, 2, 'Zwei Google-Modelle sollten mit Limit übersprungen werden');
  assert.strictEqual(msg.tools.length, 3);
  assert(msg.content.includes('Fertig'), msg.content);
  assert(fs.existsSync(path.join(store.filesDir, 'Test.docx')));
  assert(fs.existsSync(path.join(store.filesDir, 'Liste.xlsx')));
  assert.strictEqual(store.getMemory()[0].text, 'Nutzer mag kurze Antworten');
  assert(events.some(e => e.type === 'switch') && events.some(e => e.type === 'tool') && events.some(e => e.type === 'done'));

  // Excel-Inhalt prüfen
  const ExcelJS = require('exceljs'); const wb = new ExcelJS.Workbook(); await wb.xlsx.readFile(path.join(store.filesDir, 'Liste.xlsx'));
  const ws = wb.getWorksheet('Daten');
  assert.strictEqual(ws.getCell('B2').value, 1.5);
  assert.strictEqual(ws.getCell('B4').value.formula, 'SUM(B2:B3)');
  // Word-Inhalt prüfen
  const txt = await engine.tools.run('datei_lesen', { dateiname: 'Test.docx' });
  assert(txt.ok && txt.inhalt.includes('Hallo Welt') && txt.inhalt.includes('Punkt 2'), JSON.stringify(txt));

  // Pfad-Ausbruch verhindern
  const bad = await engine.tools.run('datei_erstellen', { dateiname: '../../boese.txt', inhalt: 'x' });
  assert(bad.ok && !fs.existsSync(path.join(tmp, '..', 'boese.txt')) && bad.datei === 'boese.txt', JSON.stringify(bad));
  const bad2 = await engine.tools.run('datei_erstellen', { dateiname: 'C:\\Windows\\x.bat', inhalt: 'x' });
  assert(bad2.ok && bad2.datei === 'Windows/x.bat', JSON.stringify(bad2));

  // Zweiter Chat: Google pausiert -> direkt Groq ohne erneuten Google-Versuch
  log.length = 0; groqCalls = 5;
  store.saveChat({ id: 't2', title: 'T2', created: Date.now(), messages: [{ role: 'user', content: 'Hallo' }] });
  const m2 = await engine.respond('t2', () => {});
  assert(!m2.error && log.every(x => !x.startsWith('gemini')), 'Pausierte Modelle wurden erneut gefragt: ' + log.join(','));

  // Gemini (eigene Schnittstelle) mit Werkzeug und thoughtSignature
  geminiMode = true; engine.modelPause = {};
  const st = store.getSettings(); st.fixedModel = 'google:gemini-2.5-flash'; store.saveSettings(st);
  store.saveChat({ id: 't3', title: 'T3', created: Date.now(), messages: [{ role: 'user', content: 'Schreib ein Python-Hallo' }] });
  const m3 = await engine.respond('t3', () => {});
  assert(!m3.error, 'Gemini-Fehler: ' + m3.error);
  assert(m3.content.includes('hallo.py erstellt'), m3.content);
  assert(fs.existsSync(path.join(store.filesDir, 'hallo.py')));
  const b1 = geminiBodies[0], b2 = geminiBodies[1];
  assert(b1.systemInstruction && b1.tools[0].functionDeclarations.length === 29, 'Werkzeuge fehlen: ' + b1.tools[0].functionDeclarations.length);
  const ex = b1.tools[0].functionDeclarations.find(f => f.name === 'excel_erstellen');
  assert.strictEqual(ex.parameters.properties.blaetter.items.properties.zeilen.items.items.type, 'string', 'leeres items-Schema nicht ersetzt');
  const modelTurn = b2.contents.find(c => c.role === 'model');
  assert(modelTurn.parts[0].thoughtSignature === 'SIG123', 'thoughtSignature nicht zurückgeschickt');
  assert(b2.contents[b2.contents.length - 1].parts[0].functionResponse.name === 'datei_erstellen');
  st.fixedModel = ''; store.saveSettings(st);

  // Güte-Rangliste: beste Modelle zuerst über alle Anbieter
  const { scoreModel } = require('../src/ranking');
  assert(scoreModel('gemini-3.8-flash').score > scoreModel('moonshotai/kimi-k3.1-pro').score);
  assert(scoreModel('moonshotai/kimi-k3.1-pro').score > scoreModel('openai/gpt-oss-120b').score);
  assert(scoreModel('gemini-3.5-flash-lite').score < scoreModel('gemini-3.5-flash').score);
  assert(scoreModel('gemini-4.2-flash').score >= 59, 'unbekanntes neueres Gemini sollte hoch geschätzt werden');
  const eng2 = new Engine(store, { fetchImpl: fakeFetch });
  eng2.catalog = { google: [{ id: 'gemini-2.5-flash', score: 20, tools: true }], groq: [{ id: 'qwen/qwen3.8-27b', score: 52, tools: true }], openrouter: [{ id: 'x:free', score: 10, tools: true }], nvidia: [{ id: 'moonshotai/kimi-k3.1-pro', score: 56, tools: true }] };
  const st2 = store.getSettings(); st2.sortMode = 'quality'; st2.keys.nvidia = 'nvapi-x'; store.saveSettings(st2);
  // Kimi (Güte 56) läuft bei NVIDIA, das ohne Messung als sehr langsam gilt → Abzug; Qwen bei Groq ist schnell
  assert.deepStrictEqual(eng2.candidates(store.getSettings()).map(c => c.model), ['qwen/qwen3.8-27b', 'moonshotai/kimi-k3.1-pro', 'gemini-2.5-flash', 'x:free']);
  // Mit gemessener schneller Antwort rückt Kimi wieder nach oben
  const stt = store.getStats(); stt['nvidia:moonshotai/kimi-k3.1-pro'] = { ok: 2, fail: 0, ms: 3000, first: 2000 }; store.saveStats(stt);
  assert.strictEqual(eng2.candidates(store.getSettings())[0].model, 'moonshotai/kimi-k3.1-pro');
  st2.favoriteModels = ['openrouter:x:free']; store.saveSettings(st2);
  assert.strictEqual(eng2.candidates(store.getSettings())[0].model, 'x:free', 'Favorit muss zuerst kommen');

  // Wettlauf: erstes Modell hängt, zweites antwortet → zweites gewinnt nach ~HEDGE_MS, erstes wird abgebrochen
  {
    let slowAborted = false;
    const raceFetch = async (url, opts = {}) => {
      const body = JSON.parse(opts.body);
      if (body.model === 'slow') return new Promise((_, rej) => opts.signal.addEventListener('abort', () => { slowAborted = true; rej(Object.assign(new Error('abort'), { name: 'AbortError' })); }));
      return sse([{ choices: [{ delta: { content: 'Schnell da.' } }] }]);
    };
    const e3 = new Engine(store, { fetchImpl: raceFetch });
    e3.catalog = { groq: [{ id: 'slow', score: 90, tools: true }, { id: 'fast', score: 10, tools: true }], google: [], openrouter: [], nvidia: [] };
    const st3 = store.getSettings(); st3.favoriteModels = []; st3.toolsEnabled = false; store.saveSettings(st3);
    store.saveChat({ id: 't4', title: 'T4', created: Date.now(), messages: [{ role: 'user', content: 'Hi' }] });
    const t0 = Date.now();
    const m4 = await e3.respond('t4', () => {});
    assert(!m4.error && m4.model === 'fast' && m4.content === 'Schnell da.', JSON.stringify(m4));
    assert(Date.now() - t0 < 3000, 'Wettlauf zu langsam');
    assert(slowAborted, 'langsames Modell wurde nicht abgebrochen');
    // Überlastet (503) → sofort weiter, 5 Min. Pause
    const busyFetch = async (url, opts = {}) => { const b = JSON.parse(opts.body); if (b.model === 'slow') return json(503, { error: { message: 'This model is currently experiencing high demand.' } }); return sse([{ choices: [{ delta: { content: 'ok' } }] }]); };
    const e4 = new Engine(store, { fetchImpl: busyFetch }); e4.catalog = e3.catalog;
    store.saveChat({ id: 't5', title: 'T5', created: Date.now(), messages: [{ role: 'user', content: 'Hi' }] });
    const m5 = await e4.respond('t5', () => {});
    assert(m5.model === 'fast' && m5.switches[0].reason.includes('überlastet') && e4.modelPause['groq:slow'] > Date.now() + 4 * 60e3, JSON.stringify(m5));
    st3.toolsEnabled = true; store.saveSettings(st3);
  }

  // Gedächtnis-Sicherheitsnetz
  {
    const e5 = new Engine(store, { fetchImpl: async () => sse([{ choices: [{ delta: { content: 'Gerne, ich habe es mir gemerkt.' } }] }]) });
    e5.catalog = { groq: [{ id: 'fast', score: 10, tools: true }], google: [], openrouter: [], nvidia: [] };
    const before = store.getMemory().length;
    store.saveChat({ id: 't6', title: 'T6', created: Date.now(), messages: [{ role: 'user', content: 'Danke! Merk dir bitte, dass ich Max Mustermann heiße.' }] });
    const m6 = await e5.respond('t6', () => {});
    const mem = store.getMemory();
    assert(mem.length === before + 1 && mem[mem.length - 1].text === 'Vom Nutzer: ich Max Mustermann heiße', JSON.stringify(mem));
    assert(m6.tools.some(t => t.auto));
  }

  // Freigaben für PC-Steuerung
  {
    const { ToolRunner } = require('../src/tools');
    const tr = new ToolRunner(store);
    const asked = [];
    let answer = 'deny';
    const ctx = { chatId: 'c1', permit: async r => { asked.push(r); return answer; } };
    let r = await tr.run('befehl_ausfuehren', { befehl: 'echo hallo', zweck: 'Test' }, ctx);
    assert(!r.ok && /abgelehnt/.test(r.fehler) && asked.length === 1, 'Ablehnen');
    answer = 'once';
    r = await tr.run('befehl_ausfuehren', { befehl: 'echo hallo', zweck: 'Test' }, ctx);
    assert(r.ok && r.ausgabe === 'hallo' && asked.length === 2, 'Einmal: ' + JSON.stringify(r));
    answer = 'chat';
    await tr.run('befehl_ausfuehren', { befehl: 'echo eins', zweck: 'x' }, ctx);
    r = await tr.run('befehl_ausfuehren', { befehl: 'echo zwei', zweck: 'x' }, ctx);
    assert(r.ok && asked.length === 3, 'Für diesen Chat: zweiter Befehl ohne Nachfrage');
    answer = 'deny';
    r = await tr.run('befehl_ausfuehren', { befehl: 'rm -rf /tmp/nichtda', zweck: 'x' }, ctx);
    assert(!r.ok && asked.length === 4 && asked[3].danger, 'Gefährlich: trotz Chat-Freigabe fragen');
    r = await tr.run('befehl_ausfuehren', { befehl: 'echo x' }, { chatId: 'c2' });
    assert(!r.ok, 'Ohne Freigabe-Funktion nie ausführen');
    const pc = require('../src/pc');
    for (const d of ['Remove-Item C:\\x -Recurse -Force', 'del /s /q C:\\temp', 'format D:', 'shutdown /s', 'reg delete HKCU\\x', 'rd /s /q x']) assert(pc.isDangerous(d), 'nicht als gefährlich erkannt: ' + d);
    for (const d of ['Get-ChildItem C:\\', 'dir', 'notepad', 'Get-Process']) assert(!pc.isDangerous(d), 'fälschlich gefährlich: ' + d);
  }

  // Websuche (DuckDuckGo-Seite simuliert) und Webseite lesen
  {
    const { webSearch, readPage } = require('../src/web');
    const ddg = '<div class="result"><a rel="nofollow" class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fwww.playark.com%2F&amp;rut=x">ARK: Survival <b>Ascended</b></a><a class="result__snippet" href="#">Das offizielle <b>ARK</b> &amp; mehr</a></div>';
    const f = async (url, o) => /bing\.com/.test(url) ? new Response('<html>keine</html>', { status: 200 }) : url.includes('duckduckgo') ? new Response(ddg, { status: 200, headers: { 'content-type': 'text/html' } })
      : new Response('<html><head><title>Testseite</title><script>x()</script></head><body><nav>Menü</nav><main><h1>Überschrift</h1><p>Hallo &amp; Welt</p>' + 'Text '.repeat(400) + '</main></body></html>', { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } });
    const s1 = await webSearch('ark', { fetchImpl: f });
    assert(s1.ok && s1.ergebnisse[0].url === 'https://www.playark.com/' && s1.ergebnisse[0].titel === 'ARK: Survival Ascended' && s1.ergebnisse[0].auszug === 'Das offizielle ARK & mehr', JSON.stringify(s1));
    const p1 = await readPage('https://example.com', { fetchImpl: f });
    assert(p1.ok && p1.titel === 'Testseite' && p1.inhalt.includes('Hallo & Welt') && !p1.inhalt.includes('x()') && !p1.inhalt.includes('Menü'), JSON.stringify(p1).slice(0, 300));
    const p2 = await readPage('http://192.168.178.1', { fetchImpl: f });
    assert(!p2.ok, 'lokale Adressen dürfen nicht abgerufen werden');
  }

  // MCP: Mini-Server starten, Werkzeug listen und mit Freigabe aufrufen
  {
    const { McpManager } = require('../src/mcp');
    const { ToolRunner, buildToolDefs } = require('../src/tools');
    const mgr = new McpManager(store);
    fs.writeFileSync(mgr.file, JSON.stringify({ mcpServers: { echo: { command: process.execPath, args: [path.join(__dirname, 'mcp-echo-server.js')] }, aus: { command: 'gibtsnicht', disabled: true } } }));
    const st = await mgr.connectAll();
    assert(st.length === 1 && st[0].status === 'verbunden' && st[0].tools[0] === 'echo', JSON.stringify(st));
    const defs = buildToolDefs({ ...store.getSettings(), pcControl: 'ask' }, mgr);
    assert(defs.some(d => d.function.name === 'mcp_echo_echo'));
    const tr = new ToolRunner(store);
    const r = await tr.run('mcp_echo_echo', { text: 'hallo' }, { chatId: 'm', mcp: mgr, permit: async () => 'once' });
    assert(r.ok && r.ergebnis === 'Echo: hallo', JSON.stringify(r));
    const r2 = await tr.run('mcp_echo_echo', { text: 'x' }, { chatId: 'm', mcp: mgr, permit: async () => 'deny' });
    assert(!r2.ok);
    await mgr.closeAll();
  }

  // Schaltplan-Werkzeug
  {
    const { ToolRunner } = require('../src/tools');
    const tr = new ToolRunner(store);
    const r = await tr.run('schaltplan_erstellen', { titel: 'Blink', board: 'esp32-devkit', bauteile: [{ id: 'R1', typ: 'Widerstand', wert: '220 Ω' }, { id: 'LED1', typ: 'LED' }], verbindungen: [{ von: 'ESP32.GPIO2', nach: 'R1.1' }, { von: 'R1.2', nach: 'LED1.A' }, { von: 'LED1.K', nach: 'ESP32.GND' }], stueckliste_excel: true });
    assert(r.ok && r.datei === 'Blink.html' && r.verbindungen === 3 && r.stueckliste === 'Blink-Stueckliste.xlsx', JSON.stringify(r));
    const html = fs.readFileSync(path.join(store.filesDir, 'Blink.html'), 'utf8');
    assert(html.includes('<svg') && html.includes('Stückliste') && html.includes('GPIO2'));
    const ESP = require('../src/esp32');
    assert.strictEqual(ESP.fqbnFor('esp32-s3-zero'), 'esp32:esp32:esp32s3');
    const e32 = new ESP.Esp32Tools(store);
    const b = await e32.build({ name: 'x', code: 'void setup(){} void loop(){}' });
    assert(!b.ok && /nicht eingerichtet/.test(b.fehler), 'ohne Einrichtung klare Meldung');
  }

  // Anhänge, Brief, PDF
  {
    const { Attachments } = require('../src/attachments');
    const { ToolRunner } = require('../src/tools');
    const att = new Attachments(store);
    const tmpd = fs.mkdtempSync(path.join(os.tmpdir(), 'att-'));
    // PDF (Mini-PDF mit „Hallo PDF“)
    const pdfB64 = 'JVBERi0xLjQKMSAwIG9iago8PCAvVHlwZSAvQ2F0YWxvZyAvUGFnZXMgMiAwIFIgPj4KZW5kb2JqCjIgMCBvYmoKPDwgL1R5cGUgL1BhZ2VzIC9LaWRzIFszIDAgUl0gL0NvdW50IDEgPj4KZW5kb2JqCjMgMCBvYmoKPDwgL1R5cGUgL1BhZ2UgL1BhcmVudCAyIDAgUiAvTWVkaWFCb3ggWzAgMCAyMDAgMjAwXSAvQ29udGVudHMgNCAwIFIgL1Jlc291cmNlcyA8PCAvRm9udCA8PCAvRjEgNSAwIFIgPj4gPj4gPj4KZW5kb2JqCjQgMCBvYmoKPDwgL0xlbmd0aCA0NCA+PgpzdHJlYW0KQlQgL0YxIDI0IFRmIDIwIDEwMCBUZCAoSGFsbG8gUERGKSBUaiBFVAplbmRzdHJlYW0KZW5kb2JqCjUgMCBvYmoKPDwgL1R5cGUgL0ZvbnQgL1N1YnR5cGUgL1R5cGUxIC9CYXNlRm9udCAvSGVsdmV0aWNhID4+CmVuZG9iagp4cmVmCjAgNgowMDAwMDAwMDAwIDY1NTM1IGYgCjAwMDAwMDAwMDkgMDAwMDAgbiAKMDAwMDAwMDA1OCAwMDAwMCBuIAowMDAwMDAwMTE1IDAwMDAwIG4gCjAwMDAwMDAyNDEgMDAwMDAgbiAKMDAwMDAwMDMzNCAwMDAwMCBuIAp0cmFpbGVyCjw8IC9TaXplIDYgL1Jvb3QgMSAwIFIgPj4Kc3RhcnR4cmVmCjQwNAolJUVPRgo=';
    fs.writeFileSync(path.join(tmpd, 'Rechnung.pdf'), Buffer.from(pdfB64, 'base64'));
    const a1 = await att.addFromPath(path.join(tmpd, 'Rechnung.pdf'));
    assert(a1.art === 'text' && a1.text.includes('Hallo PDF') && a1.seiten === 1 && a1.datei === 'Anhaenge/Rechnung.pdf', JSON.stringify(a1));
    fs.copyFileSync(path.join(store.filesDir, 'Test.docx'), path.join(tmpd, 'Brief.docx'));
    const a2 = await att.addFromPath(path.join(tmpd, 'Brief.docx'));
    assert(a2.text.includes('Hallo Welt'), 'docx');
    const a3 = await att.addFromData('foto.png', Buffer.from('89504e470d0a1a0a', 'hex').toString('base64'));
    assert(a3.art === 'bild' && a3.mime === 'image/png');
    // Verlauf: Text-Anhang + Bild als Bildteil, nur Modelle mit Bilderkennung
    const seen = [];
    const visFetch = async (url, o) => { const b = JSON.parse(o.body); seen.push({ model: b.model, msgs: b.messages }); return sse([{ choices: [{ delta: { content: 'Ich sehe ein Foto.' } }] }]); };
    const e6 = new Engine(store, { fetchImpl: visFetch });
    e6.catalog = { groq: [{ id: 'blind', score: 90, tools: true }, { id: 'sieht', score: 10, tools: true, vision: true }], google: [], openrouter: [], nvidia: [] };
    store.saveChat({ id: 't7', title: 'T7', created: Date.now(), messages: [{ role: 'user', content: 'Was steht drin und was ist auf dem Bild?', anhaenge: [a1, a3] }] });
    const m7 = await e6.respond('t7', () => {});
    assert(!m7.error && m7.model === 'sieht', JSON.stringify(m7));
    const um = seen[0].msgs[seen[0].msgs.length - 1];
    assert(Array.isArray(um.content) && um.content[0].text.includes('Hallo PDF') && um.content[1].type === 'image_url' && um.content[1].image_url.url.startsWith('data:image/png;base64,'), JSON.stringify(um).slice(0, 300));
    // Brief (Word) mit Platzhalter-Absender und mit eigenem Absender
    const tr = new ToolRunner(store);
    let pdfHtml = '';
    const ctx = { settings: store.getSettings(), toPdf: async html => { pdfHtml = html; return Buffer.from('%PDF-1.4 test'); } };
    const b1r = await tr.run('brief_erstellen', { empfaenger: ['Fit GmbH', 'Hauptstr. 5', '12345 Stadt'], betreff: 'Kündigung meiner Mitgliedschaft', text: 'hiermit kündige ich fristgerecht.\n\nBitte bestätigen Sie mir **schriftlich** den Eingang.', ihr_zeichen: 'Mitglied 4711' }, ctx);
    assert(b1r.ok && b1r.datei.endsWith('.docx') && b1r.pdf.endsWith('.pdf') && /Max Mustermann/.test(b1r.hinweis), JSON.stringify(b1r));
    const btxt = await tr.run('datei_lesen', { dateiname: b1r.datei });
    assert(btxt.inhalt.includes('Kündigung meiner Mitgliedschaft') && btxt.inhalt.includes('Max Mustermann') && btxt.inhalt.includes('Mitglied 4711'), btxt.inhalt.slice(0, 300));
    assert(pdfHtml.includes('Fit GmbH') && pdfHtml.includes('<b>schriftlich</b>'));
    const ctx2 = { settings: { ...store.getSettings(), absender: { name: 'Erika Beispiel', strasse: 'Weg 2', plz_ort: '54321 Dorf', ort: 'Dorf' } }, toPdf: ctx.toPdf };
    const b2r = await tr.run('brief_erstellen', { empfaenger: 'Firma\nStraße 1\n11111 Ort', betreff: 'Anfrage', text: 'Text', format: 'word' }, ctx2);
    assert(b2r.ok && !b2r.pdf && !b2r.hinweis, JSON.stringify(b2r));
    const p1 = await tr.run('pdf_erstellen', { titel: 'Anleitung', inhalt: '# Anleitung\n\n- Schritt 1' }, ctx);
    assert(p1.ok && p1.datei === 'Anleitung.pdf' && pdfHtml.includes('<li>Schritt 1</li>'), JSON.stringify(p1));
    const p2 = await tr.run('pdf_erstellen', { aus_datei: 'Blink.html' }, ctx);
    assert(p2.ok && p2.datei === 'Blink.pdf', JSON.stringify(p2));
  }

  // Turbo: nie automatisch, nur ausgewählt, mit Limit und Kostenzählung (Claude-Streaming simuliert)
  {
    const { costUsd, priceFor } = require('../src/turbo');
    assert.strictEqual(priceFor('claude-sonnet-5-5').input, 2);
    assert(Math.abs(costUsd('claude-haiku-5-5', { input: 1e6, output: 1e6 }) - 0.6) < 1e-9);
    const calls = [];
    const anthSse = chunks => new Response(new ReadableStream({ start(c) { for (const ch of chunks) c.enqueue(new TextEncoder().encode('event: x\ndata: ' + JSON.stringify(ch) + '\n\n')); c.close(); } }), { status: 200 });
    const tf = async (url, o) => {
      calls.push(url);
      if (url.includes('anthropic')) {
        const b = JSON.parse(o.body);
        assert(o.headers['x-api-key'] && b.system && b.messages[0].role === 'user' && b.tools.length > 0, 'Claude-Anfrage falsch aufgebaut');
        return anthSse([{ type: 'message_start', message: { usage: { input_tokens: 1000 } } }, { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } }, { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'Hallo von Claude' } }, { type: 'message_delta', usage: { output_tokens: 500 } }]);
      }
      return sse([{ choices: [{ delta: { content: 'gratis' } }] }]);
    };
    const e8 = new Engine(store, { fetchImpl: tf });
    e8.catalog = { groq: [{ id: 'free1', score: 10, tools: true }], turbo: [{ id: 'claude-sonnet-5-5', score: 99, tools: true }], google: [], openrouter: [], nvidia: [] };
    const s8 = store.getSettings(); s8.turbo = { ...s8.turbo, url: 'https://api.anthropic.com/v1', key: 'sk-ant-test' }; s8.fixedModel = ''; s8.favoriteModels = []; store.saveSettings(s8);
    assert(!e8.candidates(store.getSettings()).some(c => c.provider === 'turbo'), 'Turbo darf nie in der Automatik sein');
    store.saveChat({ id: 't8', title: 'T8', created: Date.now(), messages: [{ role: 'user', content: 'Hi' }] });
    let m8 = await e8.respond('t8', () => {});
    assert(m8.content === 'gratis' && !calls.some(u => u.includes('anthropic')));
    // ausgewählt, aber Turbo aus → Fehler, kein Aufruf
    s8.fixedModel = 'turbo:claude-sonnet-5-5'; store.saveSettings(s8);
    store.saveChat({ id: 't9', title: 'T9', created: Date.now(), messages: [{ role: 'user', content: 'Hi' }] });
    m8 = await e8.respond('t9', () => {});
    assert(/ausgeschaltet/.test(m8.error) && !calls.some(u => u.includes('anthropic')));
    // eingeschaltet → Claude antwortet, Kosten werden gezählt (1000 × 2 $ + 500 × 10 $) / 1e6 = 0,007 $
    s8.turbo = { ...s8.turbo, enabled: true, limitUsd: 1 }; store.saveSettings(s8);
    store.saveChat({ id: 't10', title: 'T10', created: Date.now(), messages: [{ role: 'user', content: 'Hi' }] });
    m8 = await e8.respond('t10', () => {});
    assert(m8.content === 'Hallo von Claude' && m8.turbo && Math.abs(m8.kosten - 0.007) < 1e-9, JSON.stringify(m8));
    assert(Math.abs(e8.budget.read().usd - 0.007) < 1e-9);
    // Limit erreicht → gesperrt
    s8.turbo = { ...s8.turbo, enabled: true, limitUsd: 0.005 }; store.saveSettings(s8);
    store.saveChat({ id: 't11', title: 'T11', created: Date.now(), messages: [{ role: 'user', content: 'Hi' }] });
    m8 = await e8.respond('t11', () => {});
    assert(/Monatslimit erreicht/.test(m8.error), m8.error);
    // Beliebiger OpenAI-kompatibler Anbieter (z. B. DeepSeek): Bearer-Schlüssel, Kosten über stream_options;
    // kennt der Anbieter stream_options nicht → einmal ohne wiederholen
    e8.budget.reset();
    const oc = []; let rejectOpts = true;
    e8.fetchImpl = async (url, o) => {
      oc.push(url);
      const b = JSON.parse(o.body);
      assert.strictEqual(o.headers.Authorization, 'Bearer dk-test');
      if (b.stream_options && rejectOpts) return json(400, { error: { message: 'Unrecognized request argument: stream_options' } });
      return sse([{ choices: [{ delta: { content: 'Hallo von DeepSeek' } }] }]);
    };
    s8.turbo = { ...s8.turbo, enabled: true, limitUsd: 5, url: 'https://api.deepseek.com/v1', key: 'dk-test' }; s8.fixedModel = 'turbo:deepseek-v4'; store.saveSettings(s8);
    store.saveChat({ id: 't12', title: 'T12', created: Date.now(), messages: [{ role: 'user', content: 'Hi' }] });
    m8 = await e8.respond('t12', () => {});
    assert(m8.content === 'Hallo von DeepSeek' && m8.turbo && m8.kosten > 0, JSON.stringify(m8));
    assert(oc.length === 2 && oc.every(u => u.startsWith('https://api.deepseek.com/v1/chat/completions')), oc.join(' '));
    // ohne Adresse → klare Meldung, kein Aufruf
    s8.turbo = { ...s8.turbo, url: '' }; store.saveSettings(s8); oc.length = 0;
    store.saveChat({ id: 't13', title: 'T13', created: Date.now(), messages: [{ role: 'user', content: 'Hi' }] });
    m8 = await e8.respond('t13', () => {});
    assert(/Adresse oder Schlüssel/.test(m8.error) && !oc.length, m8.error);
    // Umstellung alter Einstellungen (zwei Schlüssel) → ein Turbo-Anbieter
    const raw = JSON.parse(fs.readFileSync(store.settingsFile, 'utf8'));
    raw.keys.anthropic = 'sk-ant-alt'; raw.turbo = { enabled: false, limitUsd: 5 }; raw.fixedModel = 'anthropic:claude-opus-5-5';
    fs.writeFileSync(store.settingsFile, JSON.stringify(raw));
    const mig = store.getSettings();
    assert(mig.turbo.url === 'https://api.anthropic.com/v1' && mig.turbo.key === 'sk-ant-alt' && !('anthropic' in mig.keys) && mig.fixedModel === '', JSON.stringify(mig.turbo));
    const { turboName } = require('../src/providers');
    assert(turboName('https://api.deepseek.com/v1') === 'Turbo · DeepSeek' && turboName('https://llm.example.org/v1') === 'Turbo · llm.example.org');
    s8.fixedModel = ''; s8.turbo = { enabled: false, limitUsd: 5, url: '', key: '', modelle: [] }; store.saveSettings(s8);
  }

  // Lokaler Endpunkt (Ollama/LM Studio): nur wenn eingeschaltet, als Notnagel ganz hinten
  {
    const lf = async (url, o) => {
      if (url.startsWith('http://127.0.0.1:11999/v1/models')) return json(200, { data: [{ id: 'qwen3.8-27b' }, { id: 'nomic-embed-text' }] });
      if (url.startsWith('http://127.0.0.1:11999')) { assert(!o.headers.Authorization, 'ohne Schlüssel kein Authorization-Kopf'); return sse([{ choices: [{ delta: { content: 'lokal da' } }] }]); }
      return json(429, { error: { message: 'Rate limit reached' } });
    };
    const e9 = new Engine(store, { fetchImpl: lf });
    const s9 = store.getSettings(); s9.lokal = { enabled: true, url: 'http://127.0.0.1:11999/v1', key: '' }; s9.fixedModel = ''; s9.toolsEnabled = false; store.saveSettings(s9);
    const r9 = await e9.refreshModels(true);
    assert.deepStrictEqual(r9.models.lokal.map(m => m.id), ['qwen3.8-27b'], JSON.stringify(r9.models.lokal));
    const order = e9.candidates(store.getSettings());
    assert.strictEqual(order[order.length - 1].provider, 'lokal', 'lokal muss Notnagel sein');
    store.saveChat({ id: 't12', title: 'T12', created: Date.now(), messages: [{ role: 'user', content: 'Hi' }] });
    const m9 = await e9.respond('t12', () => {});
    assert(m9.provider === 'lokal' && m9.content === 'lokal da', JSON.stringify(m9).slice(0, 300));
    s9.lokal.enabled = false; s9.toolsEnabled = true; store.saveSettings(s9);
  }

  // Erweiterungen: Büro, Alltag, Modding
  {
    const X = require('../src/extras');
    const { buildToolDefs, ToolRunner } = require('../src/tools');
    const JSZip = require('jszip');
    const names = st => buildToolDefs(st, null).map(d => d.function.name);
    const base = store.getSettings();
    assert(names(base).includes('powerpoint_erstellen') && names(base).includes('rechnen') && !names(base).includes('ls_mod_erstellen'), 'Standard: Büro+Alltag an, Modding aus');
    assert(!names({ ...base, erweiterungen: { buero: false, alltag: false, modding: true } }).includes('rechnen') && names({ ...base, erweiterungen: { modding: true } }).includes('minecraft_addon_erstellen'));
    // Rechner
    assert.strictEqual(X.evaluate('(1250*0.19)+12.5'), 250);
    assert.strictEqual(X.evaluate('2^3^2'), 512);
    assert(Math.abs(X.evaluate('sin(30)') - 0.5) < 1e-12 && X.evaluate('15%*80') === 12 && X.evaluate('round(2/3,2)') === 0.67 && X.evaluate('-3+max(1;4)') === 1);
    assert.throws(() => X.evaluate('process.exit()')); assert.throws(() => X.evaluate('1/0')); assert.throws(() => X.evaluate('2+'));
    assert(Math.abs(X.convert(5, 'mi', 'km').wert - 8.04672) < 1e-9 && Math.abs(X.convert(100, '°C', '°F') - 212) < 1e-9 && Math.abs(X.convert(1, 'kWh', 'J').wert - 3.6e6) < 1e-6 && Math.abs(X.convert(100, 'PS', 'kW').wert - 73.549875) < 1e-9);
    assert.throws(() => X.convert(1, 'kg', 'km'));
    const vr = X.electronics({ formel: 'vorwiderstand', u_versorgung: 5, u_led: 2, i_ma: 20 });
    assert(vr.widerstand_genau === '150 Ω' && vr.normwert_E12 === '150 Ω', JSON.stringify(vr));
    assert.strictEqual(X.electronics({ formel: 'spannungsteiler', u_ein: 5, r1: 10000, r2: 10000 }).u_aus, '2,5 V');
    assert.strictEqual(X.electronics({ formel: 'ohm', u: 12, r: 6 }).i, '2.000 mA');
    const tr = new ToolRunner(store);
    const rr = await tr.run('rechnen', { elektronik: { formel: 'akku_laufzeit', kapazitaet_mah: 2000, strom_ma: 100 } });
    assert(rr.ok && /20 h/.test(rr.laufzeit_theoretisch), JSON.stringify(rr));
    // PowerPoint
    const pp = await tr.run('powerpoint_erstellen', { titel: 'Solar auf dem Dach', untertitel: 'Max Mustermann', folien: [{ titel: 'Warum?', punkte: ['Strom sparen', 'Unabhängig'] }, { titel: 'Vergleich', punkte: ['A'], rechts: ['B'] }, { titel: 'Kosten', tabelle: [['Teil', 'Preis'], ['Modul', '120 €']], notizen: 'Preise prüfen' }] });
    assert(pp.ok && pp.folien === 4 && pp.datei.endsWith('.pptx'), JSON.stringify(pp));
    const pz = await JSZip.loadAsync(fs.readFileSync(path.join(store.filesDir, pp.datei)));
    assert(pz.file('ppt/slides/slide4.xml') && /Solar auf dem Dach/.test(await pz.file('ppt/slides/slide1.xml').async('string')));
    // Word bearbeiten: Kopie, Original bleibt
    const w0 = await tr.run('word_erstellen', { dateiname: 'Anhaenge/Bewerbung.docx', inhalt: '# Bewerbung\n\nIch bewerbe mich hirmit auf die Stelle.\n\nMit freundlichen Grüßen' });
    const before = fs.readFileSync(path.join(store.filesDir, w0.datei));
    const we = await tr.run('word_bearbeiten', { datei: w0.datei, ersetzen: [{ alt: 'hirmit', neu: 'hiermit' }, { alt: 'gibt es nicht', neu: 'x' }], anhaengen: 'PS: Anlage folgt.' });
    assert(we.ok && we.ersetzt === 1 && we.nicht_gefunden.length === 1 && /\(bearbeitet\)\.docx$/.test(we.datei), JSON.stringify(we));
    const txt = (await tr.run('datei_lesen', { dateiname: we.datei })).inhalt;
    assert(/hiermit auf die Stelle/.test(txt) && /PS: Anlage folgt/.test(txt) && !/hirmit/.test(txt), txt);
    assert(before.equals(fs.readFileSync(path.join(store.filesDir, w0.datei))), 'Original darf sich nicht ändern');
    assert(!(await tr.run('word_bearbeiten', { datei: '../../etc/passwd' })).ok);
    // Excel bearbeiten + Diagramm (ohne Bild-Renderer → nur Daten geprüft)
    const x0 = await tr.run('excel_erstellen', { dateiname: 'Anhaenge/Kosten.xlsx', blaetter: [{ name: 'Kosten', spalten: ['Teil', 'Menge', 'Preis'], zeilen: [['ESP32', 2, 8.5], ['Sensor', 3, 4]] }] });
    const xe = await tr.run('excel_bearbeiten', { datei: x0.datei, zellen: [{ zelle: 'D1', wert: 'Summe' }, { zelle: 'A4', wert: 'Gesamt' }, { zelle: 'D4', wert: '=SUM(D2:D3)' }], spalte_fuellen: [{ bereich: 'D2:D3', formel: '=B{r}*C{r}' }], diagramm: { typ: 'balken', kategorien_spalte: 'A', werte_spalten: ['B'] } }, {});
    assert(xe.ok && xe.geaenderte_zellen === 5 && xe.diagramm === 'nicht möglich', JSON.stringify(xe));
    const xr = (await tr.run('datei_lesen', { dateiname: xe.datei })).inhalt;
    assert(/2 \| ESP32 \| 2 \| 8\.5 \| =B2\*C2/.test(xr) && /4 \| Gesamt \|  \|  \| =SUM\(D2:D3\)/.test(xr), xr);
    let rendered = null;
    const xd = await tr.run('excel_erstellen', { dateiname: 'Diagramm.xlsx', blaetter: [{ name: 'Umsatz', spalten: ['Monat', 'Umsatz'], zeilen: [['Jan', 100], ['Feb', 150], ['Summe', 250]] }], diagramm: { typ: 'linie', titel: 'Umsatz', kategorien_spalte: 'A', werte_spalten: ['B'] } }, { renderPng: async (svg) => { rendered = svg; return Buffer.from('89504e470d0a1a0a0000000d4948445200000001000000010806000000', 'hex'); } });
    assert(xd.ok && xd.diagramm === 'eingefügt' && /polyline/.test(rendered) && /Jan/.test(rendered) && !/Summe/.test(rendered), JSON.stringify(xd));
    assert(/<path/.test(X.chartSvg({ typ: 'kreis', labels: ['a', 'b'], series: [{ name: 'x', values: [1, 3] }] })));
    // E-Mail-Entwurf mit Anhang (.eml mit X-Unsent)
    let opened = null;
    const em = await tr.run('email_entwurf', { an: 'max@example.org', betreff: 'Kündigung Fitnessstudio – Max Mustermann', text: 'Hallo,\nanbei die Kündigung.\nGrüße', anhaenge: [we.datei] }, { openPath: async p => { opened = p; return ''; } });
    assert(em.ok && em.geoeffnet && opened.endsWith('.eml'), JSON.stringify(em));
    const eml = fs.readFileSync(opened, 'utf8');
    assert(/^X-Unsent: 1/m.test(eml) && /^To: max@example.org/m.test(eml) && /=\?UTF-8\?B\?/.test(eml) && /filename\*=UTF-8''Bewerbung%20\(bearbeitet\)\.docx/.test(eml), eml.slice(0, 600));
    assert(!(await tr.run('email_entwurf', { betreff: 'x', text: 'y', anhaenge: ['gibtsnicht.pdf'] })).ok);
    // Termin (.ics)
    const te = await tr.run('termin_erstellen', { titel: 'Zahnarzt; Kontrolle', beginn: '2026-12-11T14:00', dauer_minuten: 45, ort: 'Heidelberg', erinnerung_minuten: 30 });
    const ics = fs.readFileSync(path.join(store.filesDir, te.datei), 'utf8');
    assert(te.ok && /DTSTART:20261211T140000/.test(ics) && /DTEND:20261211T144500/.test(ics) && ics.includes('SUMMARY:Zahnarzt\\; Kontrolle') && /TRIGGER:-PT30M/.test(ics) && /\r\n/.test(ics), ics);
    const ganz = X.buildIcs({ titel: 'Urlaub', beginn: '2026-12-24' });
    assert(/DTSTART;VALUE=DATE:20261224/.test(ganz.ics) && /DTEND;VALUE=DATE:20261225/.test(ganz.ics));
    // QR-Code (WLAN)
    const qr = await tr.run('qr_code_erstellen', { wlan: { ssid: 'Gast;Netz', passwort: 'geheim123' } });
    assert(qr.ok && fs.statSync(path.join(store.filesDir, qr.datei)).size > 200 && /<svg/.test(fs.readFileSync(path.join(store.filesDir, qr.svg), 'utf8')), JSON.stringify(qr));
    // Erinnerungen
    const { Reminders } = require('../src/reminders');
    const fired = [];
    const remFile = path.join(store.dir, 'erinnerungen-test.json');
    fs.writeFileSync(remFile, JSON.stringify([{ id: 'alt', text: 'Verpasst', at: Date.now() - 3600e3 }]));
    const rem = new Reminders(remFile, (r, verpasst) => fired.push([r.text, verpasst]));
    rem.start();
    assert.deepStrictEqual(fired, [['Verpasst', true]]);
    const er = await tr.run('erinnerung_stellen', { text: 'Tee', in_minuten: 0.002 }, { reminders: rem });
    assert(er.ok, JSON.stringify(er));
    assert.strictEqual((await tr.run('erinnerungen_verwalten', { aktion: 'anzeigen' }, { reminders: rem })).offen.length, 1);
    await new Promise(r => setTimeout(r, 300));
    assert.deepStrictEqual(fired[1], ['Tee', false]);
    assert(!(await tr.run('erinnerung_stellen', { text: 'x', zeitpunkt: '2020-01-01T10:00' }, { reminders: rem })).ok);
    rem.stopAll();
    // Minecraft-Add-on
    const mcBad = await tr.run('minecraft_addon_erstellen', { name: 'Rubin', verhalten_dateien: [{ pfad: 'items/rubin.json', inhalt: '{ kaputt' }] });
    assert(!mcBad.ok && /JSON/.test(mcBad.fehler));
    const mc = await tr.run('minecraft_addon_erstellen', { name: 'Rubin', beschreibung: 'Ein Rubin', verhalten_dateien: [{ pfad: 'items/rubin.json', inhalt: '{"format_version":"1.21.0","minecraft:item":{"description":{"identifier":"zc:rubin"},"components":{}}}' }, { pfad: 'manifest.json', inhalt: 'wird ignoriert' }], ressourcen_dateien: [{ pfad: 'texts/de_DE.lang', inhalt: 'item.zc:rubin=Rubin' }] }, {});
    assert(mc.ok && mc.datei.endsWith('.mcaddon'), JSON.stringify(mc));
    const mz = await JSZip.loadAsync(fs.readFileSync(path.join(store.filesDir, mc.datei)));
    const bpm = JSON.parse(await mz.file('Rubin BP/manifest.json').async('string')), rpm = JSON.parse(await mz.file('Rubin RP/manifest.json').async('string'));
    assert(bpm.dependencies[0].uuid === rpm.header.uuid && bpm.header.uuid !== rpm.header.uuid && mz.file('Rubin BP/items/rubin.json') && mz.file('Rubin RP/texts/de_DE.lang'));
    // LS25-Mod
    const ls = await tr.run('ls_mod_erstellen', { name: 'Auto Licht!', titel: 'Automatisches Licht', beschreibung: 'Schaltet nachts das Licht ein.', lua_dateien: [{ pfad: 'scripts/AutoLicht.lua', inhalt: 'AutoLicht = {}' }] }, { settings: { absender: { name: 'Max Mustermann' } } });
    assert(ls.ok && ls.mod === 'FS25_AutoLicht' && /LS25-Mods\/FS25_AutoLicht\.zip$/.test(ls.datei), JSON.stringify(ls));
    const lz = await JSZip.loadAsync(fs.readFileSync(path.join(store.filesDir, ls.datei)));
    const md = await lz.file('modDesc.xml').async('string');
    assert(/descVersion="106"/.test(md) && /<sourceFile filename="scripts\/AutoLicht.lua"\/>/.test(md) && /<author>Max Mustermann<\/author>/.test(md) && lz.file('scripts/AutoLicht.lua'));
    const dds = X.ddsFromBgra(Buffer.alloc(4 * 4 * 4, 255), 4, 4);
    assert(dds.slice(0, 4).toString() === 'DDS ' && dds.length === 128 + 64);
    // Office → PDF: ohne Office (Linux) → vereinfachter Weg über toPdf
    const op = await tr.run('pdf_aus_office', { datei: x0.datei }, { toPdf: async html => { assert(/ESP32/.test(html)); return Buffer.from('%PDF-1.4'); } });
    assert(op.ok && /vereinfacht/.test(op.weg), JSON.stringify(op));
  }

  // 🧪 Bildschirmsteuerung: Bild geht nur ans Modell (nicht in den Chat), ältere Fotos werden entfernt, nur Modelle mit Bilderkennung
  {
    const { parseCombo } = require('../src/screen');
    assert.deepStrictEqual(parseCombo('Strg+Shift+Esc'), [0x11, 0x10, 0x1B]);
    assert.deepStrictEqual(parseCombo('alt + f4'), [0x12, 0x73]);
    assert.deepStrictEqual(parseCombo('strg+s'), [0x11, 0x53]);
    assert.throws(() => parseCombo('strg+quatsch'));
    const bodies = []; let step = 0;
    const sf = async (url, o) => {
      const b = JSON.parse(o.body); bodies.push(b);
      step++;
      if (step === 1) return sse([{ choices: [{ delta: { tool_calls: [{ index: 0, id: 'c1', function: { name: 'bildschirm_ansehen', arguments: '{}' } }] } }] }]);
      if (step === 2) return sse([{ choices: [{ delta: { tool_calls: [{ index: 0, id: 'c2', function: { name: 'maus_klicken', arguments: '{"x":10,"y":20}' } }, { index: 1, id: 'c3', function: { name: 'bildschirm_ansehen', arguments: '{}' } }] } }] }]);
      return sse([{ choices: [{ delta: { content: 'Erledigt.' } }] }]);
    };
    const es = new Engine(store, { fetchImpl: sf });
    const calls = [];
    es.screen = { chatId: null, run: async (name, a, ask, chatId) => { calls.push(name); es.screen.chatId = chatId; return name === 'bildschirm_ansehen' ? { ok: true, breite: 1280, hoehe: 720, _bild: { mime: 'image/jpeg', base64: 'QUJD' + calls.length } } : { ok: true }; }, end() { this.chatId = null; this.ended = true; } };
    es.permit = async () => 'chat';
    es.catalog = { groq: [{ id: 'blind', score: 90, tools: true, vision: false }, { id: 'auge', score: 50, tools: true, vision: true }], google: [], openrouter: [], nvidia: [] };
    const ss = store.getSettings(); ss.keys.groq = 'x'; ss.keys.openrouter = ''; ss.fixedModel = ''; ss.erweiterungen = { ...ss.erweiterungen, bildschirm: true }; store.saveSettings(ss);
    store.saveChat({ id: 'scr', title: 'S', created: Date.now(), messages: [{ role: 'user', content: 'Öffne den Editor' }] });
    const ms = await es.respond('scr', () => {});
    assert.strictEqual(ms.content, 'Erledigt.', JSON.stringify(ms));
    assert.deepStrictEqual(calls, ['bildschirm_ansehen', 'maus_klicken', 'bildschirm_ansehen']);
    assert(bodies[0].tools.some(t => t.function.name === 'maus_klicken'), 'Bildschirm-Werkzeuge angeboten');
    assert.strictEqual(bodies[1].model, 'auge', 'nach dem Foto nur noch Modelle mit Bilderkennung');
    const imgs = b => b.messages.filter(m => Array.isArray(m.content) && m.content.some(p => p.type === 'image_url'));
    assert.strictEqual(imgs(bodies[1]).length, 1);
    assert.strictEqual(imgs(bodies[2]).length, 1, 'nur das neueste Bildschirmfoto bleibt');
    assert(/QUJD3/.test(JSON.stringify(imgs(bodies[2])[0])) && bodies[2].messages.some(m => m.content === '(älteres Bildschirmfoto entfernt)'));
    assert(!JSON.stringify(store.getChat('scr')).includes('QUJD'), 'Bildschirmfotos dürfen nicht im Chat gespeichert werden');
    assert(es.screen.ended, 'Steuerung am Ende beendet (Fenster zurück)');
    ss.erweiterungen.bildschirm = false; store.saveSettings(ss);
    assert(!require('../src/tools').buildToolDefs(store.getSettings(), null).some(d => d.function.name === 'maus_klicken'), 'standardmäßig aus');
  }

  // Arbeitsmodus: an mit Turbo-Modell oder Schalter; nur Stick + freigegebene Ordner; Downloads portabel auf den Stick
  {
    const { buildToolDefs, ToolRunner } = require('../src/tools');
    const names = st => buildToolDefs(st, null).map(d => d.function.name);
    const b0 = { ...store.getSettings(), fixedModel: '', arbeitsmodus: { frei: false }, pcControl: 'ask' };
    assert(!names(b0).includes('fortschritt'), 'ohne Turbo/Schalter aus');
    assert(names({ ...b0, fixedModel: 'turbo:claude-sonnet-5-5' }).includes('herunterladen'), 'mit Turbo-Modell an');
    assert(names({ ...b0, arbeitsmodus: { frei: true } }).includes('ordner_freigeben'), 'per Schalter an');
    assert(!names({ ...b0, arbeitsmodus: { frei: true }, pcControl: 'off' }).includes('software_installieren'), 'ohne PC-Steuerung keine Installation');
    const tr = new ToolRunner(store);
    const st = { ...b0, arbeitsmodus: { frei: true } };
    let asked = [];
    const ctx = { chatId: 'ag1', settings: st, permit: async r => { asked.push(r); return 'once'; } };
    // fremder Ordner: erst nach Freigabe
    const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'fc-fremd-'));
    const w1 = await tr.run('datei_erstellen', { dateiname: path.join(outside, 'a.txt'), inhalt: 'x' }, ctx);
    assert(!w1.ok && /freigegeben|ordner_freigeben/.test(w1.fehler), JSON.stringify(w1));
    assert(!fs.existsSync(path.join(outside, 'a.txt')));
    const g = await tr.run('ordner_freigeben', { pfad: outside, grund: 'Projekt' }, ctx);
    assert(g.ok && asked.pop().danger, JSON.stringify(g));
    const w2 = await tr.run('datei_erstellen', { dateiname: path.join(outside, 'a.txt'), inhalt: 'hallo' }, ctx);
    assert(w2.ok && fs.readFileSync(path.join(outside, 'a.txt'), 'utf8') === 'hallo' && w2.datei === path.join(outside, 'a.txt'), JSON.stringify(w2));
    const w3 = await tr.run('datei_erstellen', { dateiname: path.join(outside, 'b.txt'), inhalt: 'x' }, { ...ctx, chatId: 'anderer' });
    assert(!w3.ok, 'Freigabe gilt nur für diesen Chat');
    assert(!(await tr.run('ordner_freigeben', { pfad: '/', grund: 'x' }, ctx)).ok, 'ganzes Laufwerk nie');
    // Befehle starten standardmäßig im Dateien-Ordner auf dem Stick, Werkzeuge im PATH
    fs.mkdirSync(path.join(store.dir, 'werkzeuge', 'meintool', 'bin'), { recursive: true });
    const WIN = process.platform === 'win32';
    const cmd = await tr.run('befehl_ausfuehren', { befehl: WIN ? '(Get-Location).Path; $env:PATH' : 'pwd; echo "$PATH"', zweck: 'test' }, ctx);
    assert(cmd.ok && cmd.ausgabe.split(/\r?\n/)[0].trim().toLowerCase() === fs.realpathSync.native(store.filesDir).toLowerCase() && cmd.ausgabe.includes(path.join('werkzeuge', 'meintool', 'bin')), JSON.stringify(cmd));
    assert(!(await tr.run('befehl_ausfuehren', { befehl: 'pwd', zweck: 't', ordner: process.platform === 'win32' ? 'C:\\Windows' : '/etc' }, ctx)).ok, 'fremder Arbeitsordner nur mit Freigabe');
    // Download: nur https, landet portabel auf dem Stick
    assert(!(await tr.run('herunterladen', { url: 'http://example.org/x.zip', zweck: 't' }, ctx)).ok);
    const JSZip = require('jszip'); const z = new JSZip(); z.file('tool/bin/hallo.txt', 'hi'); const zipBuf = await z.generateAsync({ type: 'nodebuffer' });
    const realFetch = globalThis.fetch;
    globalThis.fetch = async () => new Response(zipBuf, { status: 200, headers: { 'content-length': String(zipBuf.length) } });
    try {
      const d = await tr.run('herunterladen', { url: 'https://example.org/tool-1.0.zip', als_werkzeug: true, ordnername: 'meinzip', zweck: 'Test' }, { ...ctx, progress: () => {} });
      assert(d.ok && fs.existsSync(path.join(store.dir, 'werkzeuge', 'meinzip', 'tool', 'bin', 'hallo.txt')), JSON.stringify(d));
      const d2 = await tr.run('herunterladen', { url: 'https://example.org/liste.zip', zweck: 'Test' }, ctx);
      assert(d2.ok && d2.datei.startsWith('Downloads/'), JSON.stringify(d2));
    } finally { globalThis.fetch = realFetch; }
    assert(!(await tr.run('software_installieren', { paket: 'x; rm -rf /', zweck: 't' }, ctx)).ok, 'Paket-ID wird geprüft');
    const pl = await tr.run('fortschritt', { schritte: [{ text: 'Planen', erledigt: true }, { text: 'Bauen' }] }, ctx);
    assert(pl.ok && pl.erledigt === 1 && pl.gesamt === 2);
    assert(!(await tr.run('fortschritt', { schritte: [] }, { ...ctx, settings: b0 })).ok, 'ohne Arbeitsmodus nicht verfügbar');
  }

  // Programmier-Werkzeuge nur mit Turbo: gezielt ändern, Abschnitte lesen, suchen, lange Befehle, Zwischenspeicher auf dem Stick
  {
    const { buildToolDefs, ToolRunner } = require('../src/tools');
    const { commandEnv } = require('../src/agent');
    const free = { ...store.getSettings(), fixedModel: '', arbeitsmodus: { frei: true }, pcControl: 'ask' };
    const turbo = { ...free, arbeitsmodus: { frei: false }, fixedModel: 'turbo:claude-sonnet-5-5' };
    const n = st => buildToolDefs(st, null).map(d => d.function.name);
    assert(!n(free).includes('datei_bearbeiten') && n(turbo).includes('datei_bearbeiten') && n(turbo).includes('node_einrichten'), 'nur mit Turbo');
    const bf = st => buildToolDefs(st, null).find(d => d.function.name === 'befehl_ausfuehren').function.parameters.properties;
    assert(!bf(free).max_minuten && bf(turbo).max_minuten, 'lange Befehle nur mit Turbo');
    assert(!require('../src/tools').PC_TOOLS.find(d => d.function.name === 'befehl_ausfuehren').function.parameters.properties.max_minuten, 'Original-Definition unverändert');
    const tr = new ToolRunner(store);
    const ctx = { chatId: 'dev', settings: turbo, permit: async () => 'once' };
    fs.mkdirSync(path.join(store.filesDir, 'Projekt', 'node_modules', 'x'), { recursive: true });
    fs.writeFileSync(path.join(store.filesDir, 'Projekt', 'app.js'), 'function a() {\r\n  return 1;\r\n}\r\nfunction b() {\r\n  return 1;\r\n}\r\n');
    fs.writeFileSync(path.join(store.filesDir, 'Projekt', 'node_modules', 'x', 'i.js'), 'return 1;');
    const s1 = await tr.run('code_suchen', { muster: 'return 1', ordner: 'Projekt' }, ctx);
    assert(s1.ok && s1.treffer === 2 && /app\.js:2:/.test(s1.ergebnisse) && !/node_modules/.test(s1.ergebnisse), JSON.stringify(s1));
    const l1 = await tr.run('code_lesen', { datei: 'Projekt/app.js', von_zeile: 4, bis_zeile: 5 }, ctx);
    assert(l1.ok && l1.inhalt === '4│function b() {\n5│  return 1;', JSON.stringify(l1));
    const e0 = await tr.run('datei_bearbeiten', { datei: 'Projekt/app.js', alt: '  return 1;', neu: '  return 2;' }, ctx);
    assert(!e0.ok && /2×/.test(e0.fehler), 'nicht eindeutig');
    const e1 = await tr.run('datei_bearbeiten', { datei: 'Projekt/app.js', alt: 'function b() {\n  return 1;', neu: 'function b() {\n  return 42;' }, ctx);
    assert(e1.ok && e1.ab_zeile === 4, JSON.stringify(e1));
    const txt = fs.readFileSync(path.join(store.filesDir, 'Projekt', 'app.js'), 'utf8');
    assert(txt.includes('function b() {\r\n  return 42;') && txt.includes('function a() {\r\n  return 1;'), 'Zeilenenden (CRLF) bleiben erhalten: ' + JSON.stringify(txt));
    const e2 = await tr.run('datei_bearbeiten', { datei: 'Projekt/app.js', alt: 'gibt es nicht', neu: 'x' }, ctx);
    assert(!e2.ok);
    assert(!(await tr.run('datei_bearbeiten', { datei: 'Projekt/app.js', alt: 'a', neu: 'b' }, { ...ctx, settings: free })).ok, 'ohne Turbo nicht nutzbar');
    const env = commandEnv(path.join(store.dir, 'werkzeuge'), true);
    assert(env.npm_config_cache.startsWith(store.dir) && env.ELECTRON_CACHE.startsWith(store.dir) && env.ELECTRON_BUILDER_CACHE.startsWith(store.dir));
    assert(!commandEnv(path.join(store.dir, 'werkzeuge'), false).npm_config_cache || !commandEnv(path.join(store.dir, 'werkzeuge'), false).npm_config_cache.startsWith(store.dir), 'ohne Turbo keine Umleitung');
    const c1 = await tr.run('befehl_ausfuehren', { befehl: process.platform === 'win32' ? '$env:npm_config_cache' : 'echo "$npm_config_cache"', zweck: 't', max_minuten: 15 }, ctx);
    assert(c1.ok && c1.ausgabe.includes(path.join('werkzeuge', '_cache', 'npm')), JSON.stringify(c1));
  }

  // Lange Chats: ältere Nachrichten werden zusammengefasst, nichts geht verloren
  {
    const long = 'x'.repeat(3000);
    const msgs = [];
    for (let i = 0; i < 24; i++) { msgs.push({ role: 'user', content: `Frage ${i}: ${long}` }); msgs.push({ role: 'assistant', content: `Antwort ${i}: ${long}` }); }
    msgs.push({ role: 'user', content: 'Was war meine erste Frage?' });
    store.saveChat({ id: 'lang', title: 'Lang', created: Date.now(), messages: msgs });
    const seen = [];
    const lf = async (url, o) => {
      const b = JSON.parse(o.body); seen.push(b);
      const sys = b.messages[0].content;
      if (/fasst den bisherigen Verlauf/.test(sys)) return sse([{ choices: [{ delta: { content: '- Nutzer stellte Fragen 0 bis 17 zu x\n- Erste Frage: Frage 0' } }] }]);
      return sse([{ choices: [{ delta: { content: 'Deine erste Frage war Frage 0.' } }] }]);
    };
    const el = new Engine(store, { fetchImpl: lf });
    el.catalog = { groq: [{ id: 'g', score: 50, tools: true }], google: [], openrouter: [], nvidia: [] };
    const sl = store.getSettings(); sl.keys.groq = 'x'; sl.keys.openrouter = ''; sl.fixedModel = ''; sl.erweiterungen = { ...sl.erweiterungen, bildschirm: false }; sl.arbeitsmodus = { frei: false }; store.saveChat; store.saveSettings(sl);
    const events = [];
    const ml = await el.respond('lang', e => events.push(e.type));
    assert.strictEqual(ml.content, 'Deine erste Frage war Frage 0.', JSON.stringify(ml));
    assert(events.includes('compact'), 'Zusammenfassung angestoßen');
    const saved = store.getChat('lang');
    assert(saved.zusammenfassung && saved.zusammenfassung.bis > 0 && /Erste Frage/.test(saved.zusammenfassung.text), JSON.stringify(saved.zusammenfassung));
    assert.strictEqual(saved.messages.length, 50, 'alle Nachrichten bleiben gespeichert');
    const req = seen[seen.length - 1];
    assert(/ZUSAMMENFASSUNG DES BISHERIGEN GESPRÄCHS/.test(req.messages[0].content), 'Zusammenfassung geht an die KI');
    const sentChars = JSON.stringify(req.messages).length;
    assert(sentChars < 40000, 'deutlich kürzer als der ganze Chat: ' + sentChars);
    assert(!req.messages.some(m => typeof m.content === 'string' && m.content.startsWith('Frage 0:')), 'alte Nachrichten nicht mehr wörtlich');
    assert(req.messages[req.messages.length - 1].content === 'Was war meine erste Frage?');
    assert(saved.messages[saved.zusammenfassung.bis].role === 'user', 'Schnitt vor einer Nutzer-Nachricht');
    // kurzer Chat: keine Zusammenfassung
    store.saveChat({ id: 'kurz', title: 'K', created: Date.now(), messages: [{ role: 'user', content: 'Hi' }] });
    const ev2 = []; await el.respond('kurz', e => ev2.push(e.type));
    assert(!ev2.includes('compact') && !store.getChat('kurz').zusammenfassung);
  }

  // Kein Netz zu den Anbietern (z. B. Firmennetz): nach 2 Anbietern klare Meldung statt alle Modelle durchzuprobieren
  {
    const { netHint } = require('../src/providers');
    assert(/Zertifikat/.test(netHint('net::ERR_CERT_AUTHORITY_INVALID')) && /Proxy/.test(netHint('net::ERR_PROXY_CONNECTION_FAILED')));
    let n = 0;
    const nf = async () => { n++; const e = new TypeError('fetch failed'); e.cause = { code: 'UNABLE_TO_GET_ISSUER_CERT_LOCALLY' }; throw e; };
    const en = new Engine(store, { fetchImpl: nf });
    en.catalog = { groq: [{ id: 'g1', score: 50, tools: true }, { id: 'g2', score: 49, tools: true }], openrouter: [{ id: 'o1:free', score: 48, tools: true }, { id: 'o2:free', score: 47, tools: true }], google: [], nvidia: [] };
    const sn = store.getSettings(); sn.keys.groq = 'x'; sn.keys.openrouter = 'y'; sn.fixedModel = ''; store.saveSettings(sn);
    store.saveChat({ id: 'net1', title: 'N', created: Date.now(), messages: [{ role: 'user', content: 'Hi' }] });
    const mn = await en.respond('net1', () => {});
    assert(/Keine Verbindung zu den KI-Anbietern/.test(mn.error) && /Zertifikat/.test(mn.error), mn.error);
    assert(n <= 3, 'zu viele Versuche: ' + n);
  }

  // Volltextsuche, Sicherung (ohne Schlüssel) und Einspielen, Speicherplatz
  {
    store.saveChat({ id: 'such1', title: 'Gartenplanung', created: Date.now(), messages: [{ role: 'user', content: 'Wie baue ich eine Bewässerung mit ESP32 und Feuchtesensor?' }, { role: 'assistant', content: 'Mit einem kapazitiven Sensor …' }] });
    const h = store.searchChats('feuchtesensor esp32');
    assert(h.length === 1 && h[0].id === 'such1' && /Feuchtesensor/i.test(h[0].snippet), JSON.stringify(h));
    assert.strictEqual(store.searchChats('garten')[0].snippet, '', 'Titeltreffer ohne Ausschnitt');
    assert.strictEqual(store.searchChats('gibtsnicht123').length, 0);
    const backup = require('../src/backup');
    const sx = store.getSettings(); sx.keys.groq = 'geheim-' + 'x'.repeat(20); sx.braveKey = 'brave-geheim'; store.saveSettings(sx);
    fs.writeFileSync(path.join(store.dir, 'mcp.json'), JSON.stringify({ mcpServers: { gh: { command: 'npx', env: { GITHUB_TOKEN: 'tok-geheim' } } } }));
    fs.mkdirSync(path.join(store.filesDir, 'esp32', 'proj', 'build'), { recursive: true });
    fs.writeFileSync(path.join(store.filesDir, 'esp32', 'proj', 'proj.ino'), 'void setup(){}');
    fs.writeFileSync(path.join(store.filesDir, 'esp32', 'proj', 'build', 'x.bin'), 'binär');
    const zipFile = path.join(os.tmpdir(), 'fc-backup-' + process.pid + '.zip');
    const b = await backup.createBackup(store, zipFile);
    assert(b.ok && b.chats >= 1, JSON.stringify(b));
    const JSZip = require('jszip'); const z = await JSZip.loadAsync(fs.readFileSync(zipFile));
    const allText = (await Promise.all(Object.values(z.files).filter(f => !f.dir).map(f => f.async('string')))).join('\n');
    assert(!allText.includes('geheim'), 'Sicherung darf keine Schlüssel enthalten');
    assert(z.file('Dateien/esp32/proj/proj.ino') && !z.file('Dateien/esp32/proj/build/x.bin'), 'Build-Ordner überspringen');
    assert(z.file('chats/such1.json'));
    // Einspielen in einen leeren Datenordner
    const tmp2 = fs.mkdtempSync(path.join(os.tmpdir(), 'fc-restore-'));
    const st2 = new Store(tmp2);
    st2.saveMemory([{ text: 'Schon da' }]);
    const r = await backup.restoreBackup(st2, zipFile);
    assert(r.ok && r.chats >= 1 && r.dateien >= 1, JSON.stringify(r));
    assert(st2.getChat('such1') && fs.existsSync(path.join(st2.filesDir, 'esp32', 'proj', 'proj.ino')));
    const r2 = await backup.restoreBackup(st2, zipFile);
    assert.strictEqual(r2.chats + r2.dateien + r2.notizen, 0, 'zweites Einspielen darf nichts doppeln');
    // ZIP mit ../ darf nichts außerhalb schreiben
    const evil = new JSZip(); evil.file('freechat-sicherung.json', '{}'); evil.file('Dateien/../../boese.txt', 'x');
    const evilFile = path.join(os.tmpdir(), 'fc-evil-' + process.pid + '.zip');
    fs.writeFileSync(evilFile, await evil.generateAsync({ type: 'nodebuffer' }));
    await backup.restoreBackup(st2, evilFile);
    assert(!fs.existsSync(path.join(tmp2, 'boese.txt')) && !fs.existsSync(path.join(path.dirname(tmp2), 'boese.txt')));
    const nz = new JSZip(); nz.file('irgendwas.txt', 'x'); const nzFile = zipFile + '.n.zip'; fs.writeFileSync(nzFile, await nz.generateAsync({ type: 'nodebuffer' }));
    assert.strictEqual((await backup.restoreBackup(st2, nzFile)).ok, false);
    const d = backup.diskSpace(store.dir); assert(d && d.gesamt > 0 && d.frei >= 0);
    const sz = await backup.folderSizes(store.dir); assert(sz.chats > 0);
    assert(Array.isArray(store.getSettings().vorlagen) && store.getSettings().vorlagen.length >= 4);
    for (const f of [zipFile, evilFile, nzFile]) fs.unlinkSync(f);
    sx.keys.groq = ''; sx.braveKey = ''; store.saveSettings(sx);
  }

  // Schlüssel-Erkennung (alte und neue Google-Schlüssel, NVIDIA) – Fantasie-Schlüssel, zur Laufzeit zusammengesetzt
  const fk = (pre, n) => pre + 'x'.repeat(n);
  const k = extractKeys(`Google: ${fk('AI' + 'za', 35)}\nGroq = ${fk('gs' + 'k_', 40)}\nOpenRouter ${fk('sk-or' + '-v1-', 64)}\n${fk('nv' + 'api-', 50)}`);
  assert.deepStrictEqual(Object.keys(k.found).sort(), ['google', 'groq', 'nvidia', 'openrouter']);
  const k2 = extractKeys(`${fk('sk-or' + '-v1-', 32)}\n${fk('gs' + 'k_', 26)}\n${fk('AQ' + '.Ab', 40)}\n${fk('nv' + 'api-', 24)}\n${fk('sk-pro' + 'j-', 30)}`);
  assert.strictEqual(k2.found.google, fk('AQ' + '.Ab', 40));
  assert.deepStrictEqual(Object.keys(k2.found).sort(), ['google', 'groq', 'nvidia', 'openrouter']);
  assert(k2.unknown.some(x => x.startsWith('sk-pro')), 'bezahlte Schlüssel werden beim Import nicht automatisch übernommen');

  // Fehler-Einordnung
  assert.strictEqual(classifyError(new ProviderError(429, 'Rate limit exceeded: free-models-per-day'), 'openrouter').kind, 'limit');
  assert(classifyError(new ProviderError(429, 'Rate limit exceeded: free-models-per-day'), 'openrouter').providerPauseMs > 0);
  assert.strictEqual(classifyError(new ProviderError(404, 'No endpoints found matching your data policy'), 'openrouter').kind, 'policy');
  assert.strictEqual(classifyError(new ProviderError(401, 'Invalid API Key'), 'groq').kind, 'key');
  assert.strictEqual(classifyError(new ProviderError(400, 'tools are not supported'), 'groq').kind, 'notools');


  // ---- 0.6.3: lange Turbo-Aufgabe (>12 Runden), Prompt-Caching, Stopp mitten im Befehl ----
  {
    const anthSse = chunks => new Response(new ReadableStream({ start(c) { for (const ch of chunks) c.enqueue(new TextEncoder().encode('event: x\ndata: ' + JSON.stringify(ch) + '\n\n')); c.close(); } }), { status: 200 });
    let n = 0; const bodies = [];
    const lf2 = async (url, o) => {
      const b = JSON.parse(o.body); bodies.push(b); n++;
      if (n <= 20) return anthSse([{ type: 'message_start', message: { usage: { input_tokens: 100, cache_read_input_tokens: 10000 } } }, { type: 'content_block_start', index: 0, content_block: { type: 'tool_use', id: 'tu' + n, name: 'rechnen', input: {} } }, { type: 'content_block_delta', index: 0, delta: { type: 'input_json_delta', partial_json: '{"ausdruck":"1+' + n + '"}' } }, { type: 'message_delta', usage: { output_tokens: 10 } }]);
      return anthSse([{ type: 'message_start', message: { usage: { input_tokens: 100 } } }, { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } }, { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'Fertig nach 20 Schritten' } }, { type: 'message_delta', usage: { output_tokens: 10 } }]);
    };
    const el2 = new Engine(store, { fetchImpl: lf2 });
    el2.catalog = { groq: [], turbo: [{ id: 'claude-sonnet-5', score: 99, tools: true }], google: [], openrouter: [], nvidia: [] };
    const s = store.getSettings(); s.turbo = { ...s.turbo, enabled: true, limitUsd: 50, url: 'https://api.anthropic.com/v1', key: 'sk-ant-test' }; s.fixedModel = 'turbo:claude-sonnet-5'; s.erweiterungen = { ...s.erweiterungen, alltag: true }; store.saveSettings(s);
    el2.budget.reset();
    store.saveChat({ id: 'long1', title: 'L', created: Date.now(), messages: [{ role: 'user', content: 'Rechne 20 Mal' }] });
    const ml = await el2.respond('long1', () => {});
    assert(ml.content === 'Fertig nach 20 Schritten' && !ml.error && ml.tools.length === 20, 'Lange Aufgabe abgebrochen: ' + (ml.error || ml.tools.length));
    const b0 = bodies[1];
    assert(Array.isArray(b0.system) && b0.system[0].cache_control && b0.tools[b0.tools.length - 1].cache_control, 'Prompt-Caching fehlt');
    const lm = b0.messages[b0.messages.length - 1]; assert(lm.content[lm.content.length - 1].cache_control, 'Cache-Markierung an letzter Nachricht fehlt');
    assert(b0.max_tokens >= 32000, 'max_tokens zu klein');
    // Cache-Lesen kostet nur 10 %: 20 × (100 + 1000) + 100 Eingabe-Tokens statt 20 × 10100
    assert(ml.kosten < 0.06, 'Cache-Kosten falsch: ' + ml.kosten);
    // Verlauf enthält erledigte Schritte für „Weitermachen“
    const h = el2.history(store.getChat('long1'), store.getSettings());
    assert(h.some(x => x.role === 'assistant' && /20 Werkzeug-Schritte/.test(x.content)), 'Schritte fehlen im Verlauf');
    // Stopp mitten in einem laufenden Befehl
    const pc = require('../src/pc');
    const ac = new AbortController(); const t = Date.now();
    setTimeout(() => ac.abort(), 400);
    const r = await pc.runCommand(process.platform === 'win32' ? 'ping -n 30 127.0.0.1' : 'sleep 30', { timeoutMs: 60000, signal: ac.signal });
    assert(Date.now() - t < 5000 && r.abgebrochen === 'vom Nutzer gestoppt', 'Befehl ließ sich nicht stoppen');
    s.fixedModel = ''; s.turbo = { ...s.turbo, enabled: false }; store.saveSettings(s);
  }

  // ---- 0.6.4: Kostenbremse + Cache-Kosten bei OpenAI-kompatiblen Zwischenhändlern ----
  {
    let n = 0; const asked = [];
    const of = async (url, o) => {
      n++;
      const usage = { prompt_tokens: 100000, completion_tokens: 100, prompt_tokens_details: { cached_tokens: 99000 } };
      if (n <= 30) return sse([{ choices: [{ delta: { tool_calls: [{ index: 0, id: 'c' + n, function: { name: 'rechnen', arguments: '{"ausdruck":"2+2"}' } }] } }] }, { choices: [], usage }]);
      return sse([{ choices: [{ delta: { content: 'fertig' } }] }, { choices: [], usage }]);
    };
    const eo = new Engine(store, { fetchImpl: of });
    eo.catalog = { groq: [], turbo: [{ id: 'claude-sonnet-5', score: 99, tools: true }], google: [], openrouter: [], nvidia: [] };
    const s = store.getSettings(); s.turbo = { ...s.turbo, enabled: true, limitUsd: 50, aufgabeUsd: 0.2, url: 'https://reseller.example.com', key: 'k' }; s.fixedModel = 'turbo:claude-sonnet-5'; store.saveSettings(s);
    eo.budget.reset();
    eo.permit = async (chatId, req) => { asked.push(req); return asked.length === 1 ? 'once' : 'deny'; };
    store.saveChat({ id: 'br1', title: 'B', created: Date.now(), messages: [{ role: 'user', content: 'los' }] });
    const mb = await eo.respond('br1', () => {});
    // pro Schritt: 1000 normal + 99000 × 0,1 = 10.900 Eingabe-Tokens → ca. 0,0228 $ (statt 0,201 $ ohne Cache)
    assert(asked.length === 2 && asked[0].kind === 'kosten' && mb.stopped && /Kostenbremse/.test(mb.content), 'Kostenbremse greift nicht: ' + asked.length);
    assert(mb.kosten > 0.38 && mb.kosten < 0.5 && mb.tools.length >= 16, 'Cache-Kosten falsch: ' + mb.kosten + ' / ' + mb.tools.length);
    s.fixedModel = ''; s.turbo = { ...s.turbo, enabled: false }; store.saveSettings(s);
  }

  // ---- 0.7.1: Endlos-Suche → nach 3 Suchen wird geantwortet statt abgebrochen ----
  {
    let calls = 0, sawNone = false;
    const sf = async (url, o) => {
      if (!/chat\/completions/.test(url)) return new Response('<html><body>nichts</body></html>', { status: 200, headers: { 'content-type': 'text/html' } });
      calls++;
      const b = JSON.parse(o.body);
      if (b.tool_choice === 'none') { sawNone = true; return sse([{ choices: [{ delta: { content: 'Kommt drauf an: Audi ist komfortabler, BMW sportlicher.' } }] }]); }
      return sse([{ choices: [{ delta: { tool_calls: [{ index: 0, id: 's' + calls, function: { name: 'web_suche', arguments: '{"suchbegriff":"Audi vs BMW ' + calls + '"}' } }] } }] }]);
    };
    const es = new Engine(store, { fetchImpl: sf });
    es.tools.fetchImpl = sf;
    es.catalog = { groq: [{ id: 'm1', score: 50, tools: true }], google: [], openrouter: [], nvidia: [], turbo: [] };
    const s = store.getSettings(); const old = { ...s }; s.keys = { ...(s.keys || {}), groq: 'gsk_test' }; s.fixedModel = ''; s.webSearch = true; s.toolsEnabled = true; s.arbeitsmodus = { frei: false }; store.saveSettings(s);
    store.saveChat({ id: 'ws1', title: 'W', created: Date.now(), messages: [{ role: 'user', content: 'was ist besser? audi oder bmw' }] });
    const mw = await es.respond('ws1', () => {});
    const n = mw.tools.filter(t => t.name === 'web_suche').length;
    assert(sawNone && /Audi ist komfortabler/.test(mw.content) && !/Abgebrochen/.test(mw.content) && n === 3, 'Endlos-Suche nicht gestoppt: ' + n + ' / ' + mw.content + ' / ' + mw.error);
    store.saveSettings({ ...store.getSettings(), keys: old.keys, webSearch: old.webSearch, arbeitsmodus: old.arbeitsmodus });
  }

  // Modell ignoriert „keine Werkzeuge“ → FreeChat fragt ganz ohne Werkzeuge nach
  {
    let calls = 0;
    const sf = async (url, o) => {
      if (!/chat\/completions/.test(url)) return new Response('<html><body>x</body></html>', { status: 200, headers: { 'content-type': 'text/html' } });
      calls++;
      const b = JSON.parse(o.body);
      if (!b.tools) { assert(!b.messages.some(m => m.role === 'tool' || m.tool_calls), 'Werkzeug-Verlauf nicht umgewandelt'); return sse([{ choices: [{ delta: { content: 'Antwort ohne Werkzeuge' } }] }]); }
      return sse([{ choices: [{ delta: { tool_calls: [{ index: 0, id: 't' + calls, function: { name: 'web_suche', arguments: '{"suchbegriff":"x' + calls + '"}' } }] } }] }]);
    };
    const es = new Engine(store, { fetchImpl: sf }); es.tools.fetchImpl = sf;
    es.catalog = { groq: [{ id: 'm1', score: 50, tools: true }], google: [], openrouter: [], nvidia: [], turbo: [] };
    const s = store.getSettings(); const old = { ...s }; s.keys = { ...(s.keys || {}), groq: 'gsk_test' }; s.webSearch = true; store.saveSettings(s);
    store.saveChat({ id: 'ws2', title: 'W', created: Date.now(), messages: [{ role: 'user', content: 'frage' }] });
    const mw = await es.respond('ws2', () => {});
    assert(mw.content === 'Antwort ohne Werkzeuge', 'Nachfrage ohne Werkzeuge fehlt: ' + mw.content + ' / ' + mw.error);
    store.saveSettings({ ...store.getSettings(), keys: old.keys });
  }

  // ---- 0.8.0: lokales Modell wie Turbo, Ollama mit großem Kontext, Erinnerungszettel, Reparatur, Wiederholungen ----
  {
    const { repairTextToolCalls } = require('../src/engine');
    const defs = [{ function: { name: 'datei_erstellen' } }];
    let r = repairTextToolCalls('Ich lege die Datei an.\n<tool_call>\n{"name": "datei_erstellen", "arguments": {"dateiname": "a.txt", "inhalt": "hi"}}\n</tool_call>', defs);
    assert(r.calls.length === 1 && JSON.parse(r.calls[0].arguments).dateiname === 'a.txt' && r.rest === 'Ich lege die Datei an.', 'Text-Werkzeugaufruf nicht repariert');
    r = repairTextToolCalls('```json\n{"name":"unbekannt","arguments":{}}\n```', defs);
    assert(r.calls.length === 0, 'Unbekanntes Werkzeug fälschlich ausgeführt');

    const bodies = []; let n = 0;
    const nd = lines => new Response(lines.map(l => JSON.stringify(l)).join('\n') + '\n', { status: 200 });
    const of = async (url, o) => {
      if (/\/api\/version$/.test(url)) return new Response(JSON.stringify({ version: '0.40.0' }), { status: 200 });
      if (/\/api\/chat$/.test(url)) {
        const b = JSON.parse(o.body); bodies.push(b); n++;
        if (n === 1) return nd([{ message: { role: 'assistant', content: '', tool_calls: [{ function: { name: 'datei_erstellen', arguments: { dateiname: 'x.txt', inhalt: 'eins' } } }] } }, { done: true, prompt_eval_count: 100, eval_count: 5 }]);
        if (n <= 4) return nd([{ message: { role: 'assistant', content: '', tool_calls: [{ function: { name: 'datei_lesen', arguments: { dateiname: 'x.txt' } } }] } }, { done: true }]);
        return nd([{ message: { role: 'assistant', content: 'Fertig.' } }, { done: true }]);
      }
      return new Response('{}', { status: 404 });
    };
    const eo = new Engine(store, { fetchImpl: of });
    eo.catalog = { groq: [], google: [], openrouter: [], nvidia: [], turbo: [], lokal: [{ id: 'qwen3:14b', score: 10, tools: true }] };
    const s = store.getSettings(); const old = JSON.parse(JSON.stringify(s));
    s.lokal = { ...s.lokal, enabled: true, url: 'http://192.168.178.20:11434/v1', wieTurbo: true, kontext: 32768 }; s.fixedModel = 'lokal:qwen3:14b'; s.toolsEnabled = true; s.temperature = 0.7; store.saveSettings(s);
    store.saveChat({ id: 'ol1', title: 'O', created: Date.now(), messages: [{ role: 'user', content: 'Leg eine Datei x.txt an und prüfe sie' }] });
    const mo = await eo.respond('ol1', () => {});
    assert(mo.content === 'Fertig.' && !mo.error, 'Ollama-Lauf fehlgeschlagen: ' + mo.error);
    assert(bodies[0].options.num_ctx === 32768 && bodies[0].options.temperature <= 0.6 && bodies[0].options.draft_num_predict === 0, 'Kontext/Temperatur nicht gesetzt');
    const names = bodies[0].tools.map(t => t.function.name);
    assert(names.includes('code_lesen') && names.includes('fortschritt'), 'Turbo-Rechte für lokal fehlen');
    assert(!names.includes('esp32_programmieren') && !names.includes('minecraft_addon_erstellen'), 'Unpassende Werkzeuge nicht ausgefiltert');
    assert(/Erinnerungszettel/.test(bodies[1].messages[bodies[1].messages.length - 1].content), 'Erinnerungszettel fehlt');
    assert(bodies[1].messages.some(m => m.role === 'tool' && m.tool_name === 'datei_erstellen'), 'Werkzeug-Ergebnis falsch an Ollama übergeben');
    const third = mo.tools[3];
    assert(third && third.result && /dreimal/.test(third.result.fehler || ''), 'Wiederholung nicht erkannt');
    store.saveSettings(old);
  }

  // ---- 0.8.1: WireGuard-Tunnel nur für Ollama (wireproxy, ohne Treiber) ----
  {
    const { sanitize, Tunnel } = require('../src/wg');
    const crypto = require('crypto'), http = require('http'), cp = require('child_process'), os = require('os');
    const kp = () => { const { publicKey, privateKey } = crypto.generateKeyPairSync('x25519'); const b = j => Buffer.from(j, 'base64url').toString('base64'); return { pub: b(publicKey.export({ format: 'jwk' }).x), priv: b(privateKey.export({ format: 'jwk' }).d) }; };
    const A = kp(), B = kp();
    const fritz = `# FRITZ!Box\n[Interface]\nPrivateKey = ${B.priv}\nAddress = 10.9.0.2/24\nDNS = 10.9.0.1\nDNS = fritz.box\n\n[Peer]\nPublicKey = ${A.pub}\nAllowedIPs = 10.9.0.0/24,0.0.0.0/0\nEndpoint = 127.0.0.1:51877\nPersistentKeepalive = 25\n`;
    const clean = sanitize(fritz);
    assert(!/fritz\.box/.test(clean) && /Endpoint = 127\.0\.0\.1:51877/.test(clean), 'WireGuard-Datei falsch bereinigt');
    let bad = false; try { sanitize('[Interface]\nAddress = 1.2.3.4/32'); } catch { bad = true; }
    assert(bad, 'Unvollständige WireGuard-Datei nicht erkannt');
    const bin = path.join(__dirname, '..', 'build', 'bin', 'wireproxy-linux');
    if (process.platform === 'linux' && fs.existsSync(bin)) {
      const srv = http.createServer((q, r) => { r.setHeader('content-type', 'application/json'); r.end('{"version":"0.99.0"}'); }).listen(19999, '127.0.0.1');
      const tmpd = fs.mkdtempSync(path.join(os.tmpdir(), 'wg-'));
      fs.writeFileSync(path.join(tmpd, 'home.conf'), `[Interface]\nAddress = 10.9.0.1/32\nPrivateKey = ${A.priv}\nListenPort = 51877\n\n[Peer]\nPublicKey = ${B.pub}\nAllowedIPs = 10.9.0.2/32\n\n[TCPServerTunnel]\nListenPort = 11434\nTarget = 127.0.0.1:19999\n`);
      const home = cp.spawn(bin, ['-c', path.join(tmpd, 'home.conf'), '-s']);
      const t = new Tunnel({ dataDir: tmpd, binPath: bin });
      t.saveConf(fritz);
      assert(t.start('10.9.0.1:11434') && t.info().status === 'läuft', 'Tunnel startet nicht');
      await new Promise(r => setTimeout(r, 2500));
      const eng = new Engine(store); eng.tunnel = t;
      const st = { ...store.getSettings() }; st.lokal = { ...st.lokal, url: 'http://192.168.1.1:11434/v1', wg: { an: true, ziel: '10.9.0.1:11434' } };
      assert(eng.localUrl(st) === 'http://127.0.0.1:11435/v1', 'Lokale Adresse zeigt nicht auf den Tunnel');
      const { isOllama, setLocalEndpoint } = require('../src/providers');
      setLocalEndpoint(eng.localUrl(st));
      assert(await isOllama(fetch), 'Ollama durch den Tunnel nicht erreichbar');
      t.stop(); home.kill(); srv.close();
      assert(t.info().status === 'aus', 'Tunnel nicht beendet');
      setLocalEndpoint('http://localhost:11434/v1');
    }
  }

  // ---- 0.9.0: Nachtmodus – sichere Schritte automatisch, Rest abgelehnt, keine Rückfrage ----
  {
    let n = 0; const sys = [];
    const nd = lines => new Response(lines.map(l => JSON.stringify(l)).join('\n') + '\n', { status: 200 });
    const of = async (url, o) => {
      if (/\/api\/version$/.test(url)) return new Response(JSON.stringify({ version: '0.40.21' }), { status: 200 });
      if (/\/api\/chat$/.test(url)) {
        const b = JSON.parse(o.body); n++; if (n === 1) sys.push(b.messages[0].content);
        if (n === 1) return nd([{ message: { content: '', tool_calls: [{ function: { name: 'befehl_ausfuehren', arguments: { befehl: process.platform === 'win32' ? 'echo hallo' : 'echo hallo' } } }] } }, { done: true }]);
        if (n === 2) return nd([{ message: { content: '', tool_calls: [{ function: { name: 'programm_oeffnen', arguments: { ziel: 'notepad' } } }] } }, { done: true }]);
        return nd([{ message: { content: 'MORGEN-BERICHT: fertig.' } }, { done: true }]);
      }
      return new Response('{}', { status: 404 });
    };
    const en = new Engine(store, { fetchImpl: of });
    en.catalog = { groq: [], google: [], openrouter: [], nvidia: [], turbo: [], lokal: [{ id: 'qwen4', score: 10, tools: true }] };
    let asked = 0; en.permit = async () => { asked++; return 'deny'; };
    const s = store.getSettings(); const old = JSON.parse(JSON.stringify(s));
    s.lokal = { ...s.lokal, enabled: true, url: 'http://127.0.0.1:11434/v1', wieTurbo: false }; s.fixedModel = ''; s.toolsEnabled = true; s.pcControl = true; store.saveSettings(s);
    store.saveChat({ id: 'na1', title: 'N', created: Date.now(), messages: [{ role: 'user', content: 'Arbeite über Nacht' }] });
    const mn = await en.respond('na1', () => {}, { nacht: true, fixedModel: 'lokal:qwen4' });
    assert(asked === 0, 'Nachtmodus hat trotzdem nachgefragt');
    assert(/NACHTMODUS/.test(sys[0]), 'Nacht-Anweisung fehlt');
    assert(mn.nacht && mn.nacht.erlaubt === 1 && mn.nacht.abgelehnt.length === 1 && /Öffnen/.test(mn.nacht.abgelehnt[0]), 'Nacht-Entscheidungen falsch: ' + JSON.stringify(mn.nacht));
    assert(mn.tools[0].result && mn.tools[0].result.ok !== false, 'Befehl nachts nicht ausgeführt: ' + JSON.stringify(mn.tools[0].result));
    assert(/MORGEN-BERICHT/.test(mn.content), 'Bericht fehlt');
    store.saveSettings(old);
  }

  // ---- 1.0: Rechnerverbund – zwei Aufträge gleichzeitig auf zwei verschiedenen PCs ----
  {
    const seen = { a: 0, b: 0 }; let parallel = 0, maxPar = 0;
    const nd = lines => new Response(lines.map(l => JSON.stringify(l)).join('\n') + '\n', { status: 200 });
    const of = async (url, o) => {
      const host = /10\.0\.0\.1/.test(url) ? 'a' : /10\.0\.0\.2/.test(url) ? 'b' : null;
      if (/\/api\/version$/.test(url)) return host ? new Response(JSON.stringify({ version: '0.40.21' }), { status: 200 }) : new Response('no', { status: 404 });
      if (/\/api\/chat$/.test(url) && host) {
        seen[host]++; parallel++; maxPar = Math.max(maxPar, parallel);
        await new Promise(r => setTimeout(r, 150)); parallel--;
        return nd([{ message: { content: 'Teil ' + host + ' fertig' } }, { done: true }]);
      }
      return new Response('{}', { status: 404 });
    };
    const ev = new Engine(store, { fetchImpl: of });
    ev.catalog = { groq: [], google: [], openrouter: [], nvidia: [], turbo: [], lokal: [] };
    const old = JSON.parse(JSON.stringify(store.getSettings()));
    store.saveChat({ id: 'va', title: 'A', created: Date.now(), messages: [{ role: 'user', content: 'Teil A' }] });
    store.saveChat({ id: 'vb', title: 'B', created: Date.now(), messages: [{ role: 'user', content: 'Teil B' }] });
    const [ra, rb] = await Promise.all([
      ev.respond('va', () => {}, { nacht: true, fixedModel: 'lokal:qwen4', lokalUrl: 'http://10.0.0.1:11434/v1' }),
      ev.respond('vb', () => {}, { nacht: true, fixedModel: 'lokal:qwen4', lokalUrl: 'http://10.0.0.2:11434/v1' })
    ]);
    assert(ra.content === 'Teil a fertig' && rb.content === 'Teil b fertig', 'Aufträge landeten auf dem falschen Rechner: ' + ra.content + ' / ' + rb.content + ' / ' + (ra.error || rb.error));
    assert(seen.a === 1 && seen.b === 1 && maxPar === 2, 'Nicht gleichzeitig gelaufen: ' + JSON.stringify(seen) + ' par=' + maxPar);
    store.saveSettings(old);
  }
  // ---- 1.0.1: Ein lokaler PC, der nicht antwortet (z. B. Tunnel ohne Gegenstelle), darf die Gratis-Modelle nicht blockieren ----
  {
    const old = store.getSettings();
    store.saveSettings({ ...old, keys: { ...old.keys, groq: 'gsk-x' }, lokal: { ...old.lokal, enabled: true, url: 'http://10.9.9.9:11434/v1', wg: { an: false } } });
    const hangFetch = (url, opts = {}) => {
      if (url.includes('10.9.9.9')) return new Promise((_, rej) => { if (opts.signal) opts.signal.addEventListener('abort', () => rej(new Error('aborted'))); });
      if (/\/models/.test(url)) return Promise.resolve(json(200, { data: [{ id: 'llama-3.3-70b-versatile', context_window: 128000 }] }));
      return Promise.resolve(json(500, { error: { message: 'x' } }));
    };
    const eh = new Engine(store, { fetchImpl: hangFetch });
    const t0 = Date.now();
    const r = await eh.refreshModels(true);
    assert(Date.now() - t0 < 9000, 'Modellabfrage hing am lokalen PC: ' + (Date.now() - t0) + ' ms');
    assert(r.models.groq.length === 1 && r.errors.lokal, 'Gratis-Modelle fehlen oder lokaler Fehler nicht gemeldet');
    store.saveSettings(old);
  }
  console.log('Alle Tests bestanden ✔  (Dateien unter', store.filesDir + ')');
  process.exit(0);
})().catch(e => { console.error('TEST FEHLGESCHLAGEN:', e); process.exit(1); });
