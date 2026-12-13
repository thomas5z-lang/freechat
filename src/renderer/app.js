/* FreeChat – Oberfläche */
const $ = s => document.querySelector(s);
const $$ = s => Array.from(document.querySelectorAll(s));
const el = (tag, attrs = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') e.className = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (v !== undefined && v !== null) e.setAttribute(k, v);
  }
  for (const k of kids.flat()) if (k !== null && k !== undefined) e.append(k.nodeType ? k : document.createTextNode(k));
  return e;
};

let settings, info, chats = [], currentId = null, current = null, catalog = {};
let pending = []; // Anhänge für die nächste Nachricht
const live = new Map(); // chatId -> laufende Antwort {content, reasoning, switches, tools, model}

marked.setOptions({ gfm: true, breaks: true });

/* ---------- Start ---------- */
(async function init() {
  [settings, info] = await Promise.all([fc.getSettings(), fc.info()]);
  I18N.start(settings.sprache);
  hydrateIcons();
  applyTheme();
  bindUi();
  refreshDisk();
  setInterval(refreshDisk, 60000);
  await loadChats();
  newChat();
  renderModelSelect();
  loadModels(false);
  const hour = new Date().getHours();
  $('#greeting').textContent = hour < 11 ? 'Guten Morgen! Wie kann ich helfen?' : hour < 18 ? 'Wie kann ich helfen?' : 'Guten Abend! Was steht an?';
  if (!Object.values(settings.keys).some(Boolean)) openSettings('keys');
})();

function bindUi() {
  $('#btnNew').onclick = newChat;
  $('#btnCollapse').onclick = () => $('#app').classList.add('collapsed');
  $('#btnExpand').onclick = () => $('#app').classList.remove('collapsed');
  $('#btnSettings').onclick = () => openSettings('keys');
  $('#btnFiles').onclick = () => fc.openFilesFolder();
  $('#chatSearch').oninput = () => { clearTimeout(searchTimer); searchTimer = setTimeout(runSearch, 180); };
  $('#btnBackup').onclick = doBackup;
  $('#btnTheme').onclick = async () => { settings.theme = currentTheme() === 'hell' ? 'dunkel' : 'hell'; applyTheme(); settings = await fc.saveSettings(settings); };
  $('#btnTpl').onclick = e => { e.stopPropagation(); toggleTplMenu(); };
  $('#btnMic').onclick = toggleMic;
  $('#btnWorkStop').onclick = () => { if (live.has(currentId)) { fc.stop(currentId); $('#workText').textContent = 'Wird gestoppt …'; } };
  $('#btnNacht').onclick = () => { nachtOn = !nachtOn; updateStatus(); toast(nachtOn ? '🌙 Nachtmodus an: die nächste Aufgabe läuft ohne Rückfragen' : 'Nachtmodus aus'); };
  fc.onChatsChanged(() => loadChats());
  $('#btnTurbo').onclick = () => { const t = settings.turbo || {}; setTurbo(!(t.enabled && (settings.fixedModel || '').startsWith('turbo:'))); };
  for (const id of ['#btnHelp', '#btnHelpWelcome', '#btnHelpKeys', '#btnHelpKeysTop']) $(id).onclick = () => fc.openHelp();
  $('#btnKeysWelcome').onclick = () => openSettings('keys');
  fc.onReminder(showReminderBanner);
  document.addEventListener('mousedown', e => { if (!e.target.closest('.tpl-wrap')) $('#tplMenu').hidden = true; });
  matchMedia('(prefers-color-scheme: light)').addEventListener('change', applyTheme);
  $('#btnSend').onclick = () => (live.has(currentId) ? fc.stop(currentId) : send());
  const input = $('#input');
  // Klick irgendwo ins Eingabe-Feld setzt den Cursor immer in die Textzeile
  $('#box').addEventListener('mousedown', e => { if (!e.target.closest('select, button, label, input')) setTimeout(() => input.focus(), 0); });
  window.addEventListener('focus', () => { if (!document.querySelector('.modal:not([hidden])')) input.focus(); });
  input.addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); if (!live.has(currentId)) send(); }
  });
  input.addEventListener('input', autosize);
  $$('.suggestions button').forEach(b => b.onclick = () => { input.value = b.dataset.p; autosize(); input.focus(); });
  $('#modelSelect').onchange = async e => { if (e.target.value === '__turbo_all') { e.target.value = settings.fixedModel || ''; return openTurboSearch(); } settings.fixedModel = e.target.value; settings = await fc.saveSettings(settings); rememberTurbo(settings.fixedModel); updateStatus(); };
  $('#toolsToggle').checked = settings.toolsEnabled;
  $('#toolsToggle').onchange = async e => { settings.toolsEnabled = e.target.checked; settings = await fc.saveSettings(settings); };
  $('#chatTitle').ondblclick = renameCurrent;
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') { closeSettings(); $('#tplMenu').hidden = true; }
    if (e.ctrlKey && e.code === 'Space') { e.preventDefault(); toggleTplMenu(); }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'n') { e.preventDefault(); newChat(); }
  });
  bindAttachments();
  fc.onEvent(onEngineEvent);
  fc.onPermission(showPermission);
  fc.onPermissionClose(({ id }) => { const c = document.getElementById('perm-' + id); if (c) c.remove(); });
  bindSettings();
}

function autosize() { const t = $('#input'); t.style.height = 'auto'; t.style.height = Math.min(t.scrollHeight, 260) + 'px'; }

// Eigener Dialog statt confirm()/prompt() – die nativen Windows-Dialoge blockieren in Electron danach die Eingabefelder.
function askDialog({ title, text, input, ok = 'OK', danger = false }) {
  return new Promise(resolve => {
    const field = input !== undefined ? el('input', { type: 'text', class: 'dlg-input', value: input }) : null;
    const close = v => { wrap.remove(); resolve(v); setTimeout(() => $('#input').focus(), 0); };
    const okBtn = el('button', { class: 'btn ' + (danger ? 'danger' : 'primary'), onclick: () => close(field ? field.value : true) }, ok);
    const wrap = el('div', { class: 'modal small-modal' },
      el('div', { class: 'dialog mini' },
        el('h3', { class: 'mini-title' }, title),
        text ? el('p', { class: 'muted' }, text) : null,
        field,
        el('div', { class: 'btns end' }, el('button', { class: 'btn', onclick: () => close(field ? null : false) }, 'Abbrechen'), okBtn)));
    wrap.addEventListener('mousedown', e => { if (e.target === wrap) close(field ? null : false); });
    wrap.addEventListener('keydown', e => { if (e.key === 'Enter') okBtn.click(); if (e.key === 'Escape') close(field ? null : false); });
    document.body.append(wrap);
    (field || okBtn).focus();
    if (field) field.select();
  });
}

function toast(msg, ms = 2600) { const t = $('#toast'); t.textContent = msg; t.hidden = false; clearTimeout(toast._t); toast._t = setTimeout(() => (t.hidden = true), ms); }

/* ---------- Chats ---------- */
async function loadChats() { chats = await fc.listChats(); if ($('#chatSearch').value.trim()) return runSearch(); renderChatList(); }

let searchTimer = null, searchHits = null;
async function runSearch() {
  const q = $('#chatSearch').value.trim();
  searchHits = q ? await fc.searchChats(q) : null;
  renderChatList();
}
function markWords(text, q) {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const out = el('span', { class: 'snip' });
  let rest = text;
  while (rest) {
    const low = rest.toLowerCase();
    let best = -1, len = 0;
    for (const w of words) { const i = low.indexOf(w); if (i >= 0 && (best < 0 || i < best)) { best = i; len = w.length; } }
    if (best < 0) { out.append(rest); break; }
    out.append(rest.slice(0, best), el('mark', {}, rest.slice(best, best + len)));
    rest = rest.slice(best + len);
  }
  return out;
}

function renderChatList() {
  const q = $('#chatSearch').value.trim();
  const list = $('#chatList');
  list.innerHTML = '';
  const shown = q && searchHits ? searchHits : chats;
  const anyPinned = !q && shown.some(c => c.pinned);
  $('#sbLabel').textContent = anyPinned ? 'Angepinnt' : q ? 'Suchergebnisse' : 'Verlauf';
  let headerDone = false;
  for (const c of shown) {
    if (anyPinned && !c.pinned && !headerDone) { list.append(el('div', { class: 'sb-label' }, 'Verlauf')); headerDone = true; }
    const item = el('div', { class: 'chat-item' + (c.id === currentId ? ' active' : '') + (live.has(c.id) ? ' busy' : '') + (c.snippet ? ' hit' : '') + (c.pinned ? ' pinned' : ''), title: c.title },
      el('span', { class: 't' }, c.title),
      el('button', { class: 'del pin', title: c.pinned ? 'Pin-Farbe ändern oder lösen' : 'Oben anpinnen (Farbe wählen)', onclick: ev => { ev.stopPropagation(); pinMenu(c, ev.currentTarget); } }, ico('pin', 14)),
      el('button', { class: 'del', title: 'Löschen', onclick: async ev => {
        ev.stopPropagation();
        if (!(await askDialog({ title: 'Chat löschen?', text: `„${c.title}“ wird endgültig gelöscht.`, ok: 'Löschen', danger: true }))) return;
        await fc.deleteChat(c.id);
        if (c.id === currentId) newChat();
        loadChats();
      } }, '✕'));
    if (c.pinned && c.pinFarbe) item.style.setProperty('--pin', c.pinFarbe);
    item.oncontextmenu = ev => { ev.preventDefault(); pinMenu(c, item); };
    if (c.snippet) item.append(markWords(c.snippet, q));
    item.onclick = () => openChat(c.id);
    list.append(item);
  }
  if (!list.children.length) list.append(el('div', { class: 'muted small', style: 'padding:8px 10px' }, q ? 'Nichts gefunden.' : 'Noch keine Chats.'));
}

function newChat() {
  currentId = null; current = { id: null, title: 'Neuer Chat', messages: [] };
  renderAll();
  $('#input').focus();
}

async function openChat(id) {
  currentId = id;
  current = await fc.getChat(id);
  if (!current) { newChat(); return loadChats(); }
  renderAll();
}

async function renameCurrent() {
  if (!currentId) return;
  const t = await askDialog({ title: 'Chat umbenennen', input: current.title, ok: 'Speichern' });
  if (!t || !t.trim()) return;
  await fc.renameChat(currentId, t.trim());
  current.title = t.trim();
  $('#chatTitle').textContent = current.title;
  loadChats();
}

async function send(forcedText) {
  const input = $('#input');
  const text = typeof forcedText === 'string' ? forcedText : input.value.trim();
  const atts = pending.filter(a => a.art !== 'fehler');
  if (!text && !atts.length) return;
  if (pending.some(a => a.laedt)) return toast('Anhang wird noch gelesen …');
  if (typeof forcedText !== 'string') { input.value = ''; autosize(); }
  pending = []; renderAttachBar();
  const userMsg = { role: 'user', content: text };
  if (atts.length) userMsg.anhaenge = atts;
  current.messages.push(userMsg);
  const nacht = nachtOn && nachtMoeglich();
  const { chatId, title } = await fc.send(currentId, text, atts, nacht);
  if (!currentId) { currentId = chatId; current.id = chatId; current.title = title; }
  live.set(chatId, { content: '', reasoning: '', switches: [], tools: [], model: null, t0: Date.now(), nacht });
  renderAll();
  loadChats();
}

/* ---------- Ereignisse der Engine ---------- */
function onEngineEvent(ev) {
  const st = live.get(ev.chatId) || { content: '', reasoning: '', switches: [], tools: [], model: null, t0: Date.now() };
  live.set(ev.chatId, st);
  switch (ev.type) {
    case 'model': st.model = ev; st.toolRunning = null; break;
    case 'delta': st.content = ev.content; st.reasoning = ev.reasoning || st.reasoning; break;
    case 'switch': st.switches.push(ev); break;
    case 'tool-start': st.toolRunning = ev.name; st.toolDetail = ev.detail || ''; st.toolStart = Date.now(); st.writing = null; break;
    case 'cost': st.kosten = ev.usd; updateWorkBar(); return;
    case 'reload': if (ev.chatId === currentId) fc.getChat(currentId).then(c => { if (c) { current = c; renderAll(); } }); return;
    case 'writing': st.writing = { chars: ev.chars, name: ev.name }; updateWorkBar(); return;
    case 'tool': st.tools.push(ev.tool); st.toolRunning = null; st.progress = ''; st.writing = null;
      if (ev.tool.name === 'schaltplan_erstellen' && ev.tool.result && ev.tool.result.ok && ev.chatId === currentId) fc.preview(ev.tool.result.datei);
      break;
    case 'tool-progress': st.progress = ((st.progress || '') + ev.text).slice(-1500); break;
    case 'compact': st.toolRunning = null; st.compacted = true; break;
    case 'done':
      live.delete(ev.chatId);
      if (ev.chatId === currentId) {
        current.messages.push(ev.message);
        if (st.compacted) fc.getChat(currentId).then(c => { if (c && c.id === currentId) { current.zusammenfassung = c.zusammenfassung; renderMessages(); } });
        renderMessages();
      }
      loadChats();
      updateComposer();
      updateStatus(ev.message);
      if (ev.message && ev.message.tools && ev.message.tools.some(t => t.result && t.result.art === 'gedaechtnis')) toast('Gedächtnis aktualisiert');
      return;
  }
  if (ev.chatId === currentId) { renderLive(); updateStatus(); updateWorkBar(); }
}

/* ---------- Nachtmodus (nur lokales Modell mit Turbo-Rechten) ---------- */
let nachtOn = false;
const nachtMoeglich = () => !!(settings.fixedModel && settings.fixedModel.startsWith('lokal:') && settings.lokal && settings.lokal.wieTurbo);

/* ---------- Arbeits-Anzeige: deutlich sichtbar, mit Zeit und Stopp ---------- */
let workTimer = 0;
function updateWorkBar() {
  const bar = $('#workBar');
  const st = live.get(currentId);
  if (!st) { bar.hidden = true; clearInterval(workTimer); workTimer = 0; return; }
  bar.hidden = false;
  const who = st.model ? shortModel(st.model.model) : null;
  let text;
  if (st.writing) text = `${who || 'Modell'} schreibt ${st.writing.name ? toolLabel(st.writing.name).replace(/ wird erstellt| …$/, '') : 'einen Werkzeug-Aufruf'} … ${(st.writing.chars / 1000).toFixed(1).replace('.', ',')} Tsd. Zeichen`;
  else if ([...document.querySelectorAll('#permissions .perm')].length) text = 'Wartet auf deine Freigabe – bitte unten bestätigen oder ablehnen';
  else if (st.toolRunning) {
    const lbl = { befehl_ausfuehren: 'Befehl läuft', programm_oeffnen: 'Öffnet Programm' }[st.toolRunning] || toolLabel(st.toolRunning);
    const since = Math.round((Date.now() - (st.toolStart || Date.now())) / 1000);
    text = lbl + (st.toolDetail ? ': ' + st.toolDetail : ' …') + (since >= 20 ? ` (seit ${since >= 60 ? Math.floor(since / 60) + ' min ' + (since % 60) + ' s' : since + ' s'})` : '');
    if (since >= 60 && /\b(npm|pnpm|yarn)\s+(i|install|ci)\b|electron-builder|pip install/i.test(st.toolDetail)) text += ' · dauert auf dem Stick einige Min.';
  }
  else if (who) text = `${who} ${st.content ? 'schreibt' : 'denkt nach'} …`;
  else text = 'Sucht ein freies Modell …';
  if (st.tools.length) text += ` · Schritt ${st.tools.length + 1}`;
  if (st.nacht) text = '🌙 ' + text;
  $('#workText').textContent = text;
  const sec = Math.max(0, Math.round((Date.now() - (st.t0 || Date.now())) / 1000));
  $('#workTime').textContent = (sec >= 60 ? `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')} min` : `${sec} s`) + (st.kosten ? ' · ' + st.kosten.toFixed(2).replace('.', ',') + ' $' : '');
  if (!workTimer) workTimer = setInterval(updateWorkBar, 1000);
}

/* ---------- Freigaben ---------- */
function showPermission(r) {
  const card = el('div', { class: 'perm' + (r.danger ? ' danger' : ''), id: 'perm-' + r.id });
  const icon = ico(r.kind === 'kosten' ? 'zap' : r.kind === 'befehl' ? 'terminal' : r.kind === 'oeffnen' ? 'rocket' : r.kind === 'bildschirm' ? 'monitor' : 'plug', 20);
  card.append(...[
    el('div', { class: 'perm-head' }, el('span', { class: 'pi' }, r.danger ? ico('alert', 20) : icon),
      el('div', {}, el('b', {}, 'FreeChat möchte: ' + r.title), r.purpose ? el('div', { class: 'muted small' }, r.purpose) : null)),
    r.danger ? el('div', { class: 'perm-warn' }, 'Achtung: Das kann Daten löschen oder den PC verändern. Nur erlauben, wenn du genau das willst.') : null,
    el('pre', { class: 'perm-cmd' }, r.detail),
    r.extra ? el('div', { class: 'muted small' }, r.extra) : null,
    el('div', { class: 'perm-btns' },
      el('button', { class: 'btn', onclick: () => answer('deny') }, (r.labels && r.labels.deny) || 'Ablehnen'),
      r.danger ? null : el('button', { class: 'btn', onclick: () => answer('chat') }, (r.labels && r.labels.chat) || 'Für diesen Chat erlauben'),
      el('button', { class: 'btn primary', onclick: () => answer('once') }, (r.labels && r.labels.once) || 'Einmal erlauben'))].filter(Boolean));
  function answer(a) { fc.answerPermission(r.id, a); card.remove(); updateWorkBar(); }
  $('#permissions').append(card);
  updateWorkBar();
  if (r.chatId && r.chatId !== currentId) toast('Ein anderer Chat wartet auf deine Freigabe');
  scrollDown(true);
}

/* ---------- Darstellung ---------- */
function renderAll() {
  $('#chatTitle').textContent = current.title || I18N.t('Neuer Chat');
  renderMessages();
  renderChatList();
  updateComposer();
  updateStatus();
}

// Trennlinie: bis hierher bekommt die KI nur noch eine Zusammenfassung (im Chat bleibt alles sichtbar)
function compactDivider(z) {
  const d = el('details', { class: 'compact-div' },
    el('summary', {}, ico('brain', 14), ` Die ${z.bis} Nachrichten darüber hat FreeChat für die KI zusammengefasst – hier bleibt alles vollständig gespeichert. Zusammenfassung ansehen`),
    el('div', { class: 'compact-text' }, z.text || ''));
  return d;
}

function renderMessages() {
  const box = $('#messages');
  box.innerHTML = '';
  $('#welcome').classList.toggle('hidden', current.messages.length > 0 || live.has(currentId));
  const anyKey = Object.values(settings.keys || {}).some(Boolean) || (settings.lokal && settings.lokal.enabled);
  $('#firstSteps').hidden = !!anyKey;
  const z = current.zusammenfassung;
  current.messages.forEach((m, i) => {
    if (z && z.bis > 0 && i === z.bis) box.append(compactDivider(z));
    box.append(m.role === 'user' ? userMsg(m) : aiMsg(m, i));
  });
  if (live.has(currentId)) box.append(el('div', { class: 'msg ai', id: 'liveMsg' }));
  renderLive();
  scrollDown(true);
}

function userMsg(m) {
  const atts = m.anhaenge || [];
  return el('div', { class: 'msg user' }, el('div', { class: 'user-col' },
    atts.length ? el('div', { class: 'att-list' }, atts.map(a => attChip(a, null))) : null,
    m.content ? el('div', { class: 'bubble' }, m.content) : null));
}

/* ---------- Anhänge ---------- */
const attIcon = a => ico(a.art === 'bild' ? 'image' : /\.pdf$/i.test(a.name) ? 'pdf' : /\.docx$/i.test(a.name) ? 'doc' : /\.xls/i.test(a.name) ? 'table' : a.art === 'fehler' ? 'alert' : 'file', 16);
function attChip(a, onRemove) {
  const info = a.laedt ? 'wird gelesen …' : a.art === 'bild' ? 'Bild' : a.art === 'text' ? (a.seiten ? a.seiten + ' S. · ' : '') + Math.round((a.zeichen || 0) / 1000) + 'k Zeichen' + (a.gekuerzt ? ' (gekürzt)' : '') : (a.hinweis || '');
  const chip = el('div', { class: 'att-chip' + (a.art === 'fehler' ? ' bad' : ''), title: a.hinweis || a.datei || '' },
    el('span', { class: 'ai' }, attIcon(a)), el('span', { class: 'an' }, a.name), el('small', {}, info),
    onRemove ? el('button', { title: 'Entfernen', onclick: onRemove }, '✕') : null);
  if (!onRemove && a.datei) chip.addEventListener('click', () => fc.openFile(a.datei));
  return chip;
}
function renderAttachBar() {
  const bar = $('#attachBar');
  bar.innerHTML = '';
  pending.forEach((a, i) => bar.append(attChip(a, () => { pending.splice(i, 1); renderAttachBar(); })));
}
async function addAttachments(promiseOrList, names) {
  const placeholders = names.map(n => ({ name: n, laedt: true }));
  pending.push(...placeholders); renderAttachBar();
  const res = await promiseOrList;
  pending = pending.filter(p => !placeholders.includes(p)).concat(res || []);
  renderAttachBar();
  for (const r of res || []) if (r.art === 'fehler' || r.hinweis) toast(`${r.name}: ${r.hinweis}`, 4000);
  $('#input').focus();
}
function bindAttachments() {
  $('#btnAttach').onclick = async () => { const r = await fc.attachPick(); if (r.length) addAttachments(Promise.resolve(r), []); };
  let depth = 0;
  const dz = $('#dropZone');
  document.addEventListener('dragenter', e => { if (e.dataTransfer && [...e.dataTransfer.types].includes('Files')) { depth++; dz.hidden = false; } });
  document.addEventListener('dragleave', () => { depth = Math.max(0, depth - 1); if (!depth) dz.hidden = true; });
  document.addEventListener('dragover', e => e.preventDefault());
  document.addEventListener('drop', e => {
    e.preventDefault(); depth = 0; dz.hidden = true;
    const files = [...(e.dataTransfer && e.dataTransfer.files || [])];
    const paths = files.map(f => fc.pathForFile(f)).filter(Boolean);
    if (paths.length) addAttachments(fc.attachPaths(paths), files.map(f => f.name));
  });
  $('#input').addEventListener('paste', e => {
    const items = [...(e.clipboardData && e.clipboardData.items || [])].filter(i => i.kind === 'file');
    if (!items.length) return;
    e.preventDefault();
    for (const it of items) {
      const f = it.getAsFile(); if (!f) continue;
      const p = fc.pathForFile(f);
      if (p) { addAttachments(fc.attachPaths([p]), [f.name]); continue; }
      const reader = new FileReader();
      reader.onload = () => addAttachments(fc.attachData(f.name && f.name !== 'image.png' ? f.name : '', String(reader.result).split(',')[1]).then(r => [r]), ['Bild aus Zwischenablage']);
      reader.readAsDataURL(f);
    }
  });
}

function aiMsg(m, index) {
  const wrap = el('div', { class: 'msg ai' });
  if (m.switches && m.switches.length) wrap.append(switchList(m.switches));
  if (m.reasoning && m.reasoning.trim()) wrap.append(thinkingBlock(m.reasoning, false));
  if (m.tools && m.tools.length) wrap.append(toolList(m.tools));
  if (m.content) wrap.append(contentEl(m.content));
  const isLast = index === current.messages.length - 1;
  const canAct = isLast && !live.has(currentId);
  const resumeBtns = () => el('div', { class: 'resume-btns' },
    (m.tools || []).length ? el('button', { class: 'btn primary', title: 'Die Aufgabe ab dem letzten Stand fortsetzen (bisherige Schritte bleiben erledigt)', onclick: () => send('Bitte mach genau dort weiter, wo du unterbrochen wurdest. Die bisherigen Schritte sind erledigt – prüfe kurz den Stand und arbeite den Plan zu Ende.') }, ico('rocket', 14), ' Weitermachen') : null,
    el('button', { class: 'btn', title: 'Die letzte Frage noch einmal stellen', onclick: () => regenerate(false) }, '↻ Nochmal versuchen'));
  if (m.stopped) wrap.append(el('div', { class: 'stopped-box' }, el('span', { class: 'muted' }, 'Gestoppt.'), canAct ? resumeBtns() : null));
  if (m.error) wrap.append(el('div', { class: 'error' }, el('div', {}, ico('alert', 15), ' ' + m.error), canAct ? resumeBtns() : null));
  if (m.nacht) wrap.append(el('details', { class: 'nacht-info' },
    el('summary', {}, `🌙 Nachtmodus: ${m.nacht.erlaubt} Schritte automatisch erlaubt, ${m.nacht.abgelehnt.length} abgelehnt`),
    ...(m.nacht.abgelehnt.length ? m.nacht.abgelehnt.map(a => el('div', { class: 'small muted' }, '✖ ' + a)) : [el('div', { class: 'small muted' }, 'Nichts abgelehnt.')])));
  const foot = el('div', { class: 'foot' });
  if (m.model) foot.append(el('span', { class: 'chip', title: providerName(m.provider) }, shortModel(m.model)));
  if (m.ms) foot.append(el('span', { title: (m.firstMs ? 'Erstes Wort nach ' + (m.firstMs / 1000).toFixed(1) + ' s · ' : '') + 'fertig nach ' + (m.ms / 1000).toFixed(1) + ' s' }, ico('clock', 13), ' ' + (m.firstMs ? (m.firstMs / 1000).toFixed(1) + ' s / ' : '') + (m.ms / 1000).toFixed(1) + ' s'));
  if (m.turbo) foot.append(el('span', { class: 'chip turbo', title: 'Geschätzte Kosten dieser Antwort' }, ico('zap', 13), ' ≈ ' + (m.kosten < 0.01 ? (m.kosten * 100).toFixed(2) + ' Cent' : m.kosten.toFixed(3) + ' $')));
  if (m.content) foot.append(el('button', { title: 'Antwort kopieren', onclick: () => { navigator.clipboard.writeText(m.content); toast('Kopiert'); } }, '⧉ Kopieren'));
  if (isLast && !live.has(currentId)) {
    if (!m.error && !m.stopped) foot.append(el('button', { title: 'Nochmal fragen', onclick: () => regenerate(false) }, '↻ Nochmal'));
    if (!settings.fixedModel) foot.append(el('button', { title: 'Mit einem anderen Modell neu antworten lassen', onclick: () => regenerate(true) }, '⇄ Anderes Modell'));
  }
  wrap.append(foot);
  return wrap;
}

async function regenerate(other) {
  while (current.messages.length && current.messages[current.messages.length - 1].role === 'assistant') current.messages.pop();
  live.set(currentId, { content: '', reasoning: '', switches: [], tools: [], model: null, t0: Date.now() });
  renderAll();
  await fc.regenerate(currentId, other);
}

let liveRaf = 0;
function renderLive() {
  if (liveRaf) return;
  liveRaf = requestAnimationFrame(() => {
    liveRaf = 0;
    const host = $('#liveMsg');
    const st = live.get(currentId);
    if (!host || !st) return;
    const nearBottom = isNearBottom();
    host.innerHTML = '';
    if (st.switches.length) host.append(switchList(st.switches));
    if (st.reasoning && st.reasoning.trim() && !st.content) host.append(thinkingBlock(st.reasoning, true));
    if (st.tools.length) host.append(toolList(st.tools));
    if (st.toolRunning) host.append(el('div', { class: 'muted small tool-run' }, ico('wrench', 14), ' ' + toolLabel(st.toolRunning) + ' …'));
    if (st.toolRunning && st.progress) host.append(el('pre', { class: 'progress-log' }, st.progress.split('\n').slice(-8).join('\n')));
    if (st.content) host.append(contentEl(st.content));
    else if (!st.toolRunning) host.append(el('div', { class: 'typing' }, el('i'), el('i'), el('i')));
    if (nearBottom) scrollDown();
  });
}

function switchList(sw) {
  return el('div', { class: 'switches' }, sw.map(s => el('div', { title: s.detail || '' }, `${shortModel(s.model)} (${providerName(s.provider)}): ${s.reason} → gewechselt`)));
}

function thinkingBlock(text, open) {
  const d = el('details', { class: 'thinking' }, el('summary', {}, open ? 'Denkt nach …' : 'Gedankengang'), el('pre', {}, text));
  if (open) d.open = false;
  return d;
}

const TOOL_INFO = {
  zusammenfassen: ['brain', 'Langer Chat: ältere Nachrichten werden für die KI zusammengefasst'],
  powerpoint_erstellen: ['slides', 'Präsentation erstellt'],
  word_bearbeiten: ['doc', 'Word-Datei bearbeitet (Kopie)'],
  excel_bearbeiten: ['table', 'Excel-Datei bearbeitet (Kopie)'],
  email_entwurf: ['mail', 'E-Mail-Entwurf erstellt'],
  termin_erstellen: ['calendar', 'Termin erstellt'],
  pdf_aus_office: ['pdf', 'PDF erstellt'],
  qr_code_erstellen: ['qr', 'QR-Code erstellt'],
  erinnerung_stellen: ['bell', 'Erinnerung gestellt'],
  erinnerungen_verwalten: ['bell', 'Erinnerungen'],
  rechnen: ['calc', 'Gerechnet'],
  minecraft_addon_erstellen: ['cube', 'Minecraft-Add-on erstellt'],
  ls_mod_erstellen: ['box', 'LS25-Mod erstellt'],
  bildschirm_ansehen: ['monitor', 'Bildschirm angesehen'],
  fortschritt: ['check', 'Plan'],
  herunterladen: ['download', 'Heruntergeladen'],
  software_installieren: ['box', 'Programm installiert'],
  ordner_freigeben: ['folder', 'Ordner freigegeben'],
  datei_bearbeiten: ['edit', 'Datei geändert'],
  code_lesen: ['code', 'Code gelesen'],
  code_suchen: ['search', 'Im Code gesucht'],
  node_einrichten: ['box', 'Node.js eingerichtet'],
  maus_klicken: ['mouse', 'Geklickt'],
  text_tippen: ['keyboard', 'Getippt'],
  taste_druecken: ['keyboard', 'Taste gedrückt'],
  scrollen: ['mouse', 'Gescrollt'],
  datei_erstellen: ['file', 'Datei erstellt'],
  word_erstellen: ['doc', 'Word-Dokument erstellt'],
  excel_erstellen: ['table', 'Excel-Tabelle erstellt'],
  dateien_auflisten: ['folder', 'Dateien angesehen'],
  datei_lesen: ['eye', 'Datei gelesen'],
  merken: ['brain', 'Gemerkt'],
  vergessen: ['close', 'Vergessen'],
  web_suche: ['search', 'Im Internet gesucht'],
  webseite_lesen: ['globe', 'Webseite gelesen'],
  befehl_ausfuehren: ['terminal', 'Befehl ausgeführt'],
  programm_oeffnen: ['rocket', 'Geöffnet'],
  system_info: ['monitor', 'Systeminfo abgefragt'],
  brief_erstellen: ['mail', 'Brief erstellt (DIN 5008)'],
  pdf_erstellen: ['pdf', 'PDF erstellt'],
  schaltplan_erstellen: ['plug', 'Schaltplan erstellt'],
  esp32_einrichten: ['wrench', 'ESP32-Werkzeuge eingerichtet'],
  esp32_ports: ['usb', 'Boards gesucht'],
  esp32_programmieren: ['chip', 'ESP32-Programm'],
  serieller_monitor: ['chart', 'Serieller Monitor']
};
const toolLabel = n => n.startsWith('mcp_') ? 'MCP-Werkzeug läuft' : ({ zusammenfassen: 'Langer Chat – ältere Nachrichten werden für die KI zusammengefasst', brief_erstellen: 'Schreibt den Brief', pdf_erstellen: 'Erstellt PDF', schaltplan_erstellen: 'Zeichnet Schaltplan', esp32_einrichten: 'Richtet ESP32-Werkzeuge ein (dauert)', esp32_ports: 'Sucht Boards', esp32_programmieren: 'Kompiliert / lädt hoch', serieller_monitor: 'Liest seriellen Monitor',  web_suche: 'Sucht im Internet', webseite_lesen: 'Liest Webseite', befehl_ausfuehren: 'Wartet auf Freigabe / führt Befehl aus', programm_oeffnen: 'Wartet auf Freigabe / öffnet', system_info: 'Fragt Systeminfo ab', datei_erstellen: 'Datei wird erstellt', word_erstellen: 'Word-Dokument wird erstellt', excel_erstellen: 'Excel-Tabelle wird erstellt', dateien_auflisten: 'Dateien werden angesehen', datei_lesen: 'Datei wird gelesen', merken: 'Wird gemerkt', vergessen: 'Wird vergessen' }[n] || n);

function toolList(tools) {
  const lastPlan = tools.map(t => t.name).lastIndexOf('fortschritt'); // nur den aktuellen Plan zeigen
  return el('div', { class: 'tools' }, tools.map((t, ti) => {
    if (t.name === 'fortschritt' && ti !== lastPlan) return null;
    const [icon, label] = TOOL_INFO[t.name] || (t.name.startsWith('mcp_') ? ['plug', 'MCP: ' + t.name.replace(/^mcp_/, '')] : ['wrench', t.name]);
    const r = t.result || {};
    if (t.name === 'befehl_ausfuehren' && (r.ausgabe !== undefined || r.exitcode !== undefined)) {
      const out = [r.ausgabe, r.fehlerausgabe, r.abgebrochen].filter(Boolean).join('\n') || '(keine Ausgabe)';
      return el('details', { class: 'tool cmd' + (r.ok ? '' : ' fail') },
        el('summary', {}, el('span', { class: 'ti' }, ico('terminal')), el('div', { class: 'tn' }, r.ok ? 'Befehl ausgeführt' : `Befehl beendet (Code ${r.exitcode})`, el('small', {}, t.args.befehl || ''))),
        el('pre', {}, out));
    }
    if (!r.ok) return el('div', { class: 'tool fail' }, el('span', { class: 'ti' }, ico('alert')), el('div', { class: 'tn' }, label.replace(/erstellt|ausgeführt|gesucht|gelesen|Geöffnet/, m => m + ' – fehlgeschlagen'), el('small', {}, r.fehler || 'Fehler')));
    let sub = r.datei || (t.name === 'merken' ? t.args.text : t.name === 'vergessen' ? r.geloescht : r.anzahl !== undefined ? `${r.anzahl} Dateien` : '');
    if (t.name === 'web_suche') sub = `„${t.args.suchbegriff || ''}“ – ${(r.ergebnisse || []).length} Treffer (${r.quelle || ''})`;
    if (t.name === 'webseite_lesen') sub = r.titel ? `${r.titel} – ${r.url}` : (r.url || t.args.url);
    if (t.name === 'programm_oeffnen') sub = r.gestartet || t.args.ziel;
    if (t.name.startsWith('mcp_')) sub = String(r.ergebnis || '').slice(0, 120);
    if (t.name === 'esp32_programmieren') sub = `${r.sketch || ''} · ${r.hochgeladen ? 'hochgeladen auf ' + r.port : r.kompiliert ? 'kompiliert' : ''}${r.groesse ? ' · ' + r.groesse : ''}`;
    if (t.name === 'esp32_ports') sub = (r.ports || []).map(p => p.port + (p.board ? ' (' + p.board + ')' : '')).join(', ') || r.hinweis || 'keine';
    if (t.name === 'serieller_monitor') sub = String(r.ausgabe || '').split('\n').slice(-2).join(' ⏎ ').slice(0, 140);
    if (t.name === 'schaltplan_erstellen') sub = `${r.datei} · ${r.bauteile} Bauteile, ${r.verbindungen} Verbindungen` + (r.stueckliste ? ' · ' + r.stueckliste : '');
    if (t.name === 'datei_bearbeiten') sub = `${r.datei} · ab Zeile ${r.ab_zeile}${r.ersetzt > 1 ? ' · ' + r.ersetzt + '×' : ''}`;
    if (t.name === 'code_lesen') sub = `${r.datei} · Zeilen ${r.von}–${r.bis} von ${r.zeilen_gesamt}`;
    if (t.name === 'code_suchen') sub = `„${t.args.muster || ''}“ – ${r.treffer} Treffer in ${r.durchsuchte_dateien} Dateien`;
    if (t.name === 'node_einrichten') sub = r.version || r.hinweis || '';
    if (t.name === 'herunterladen') sub = r.ordner || r.datei || '';
    if (t.name === 'software_installieren') sub = t.args.paket || '';
    if (t.name === 'ordner_freigeben') sub = r.freigegeben || '';
    if (t.name === 'fortschritt' && Array.isArray(r.schritte)) {
      sub = `${r.erledigt} von ${r.gesamt} erledigt`;
      const ul = el('ul', { class: 'plan' }, ...r.schritte.map(x => el('li', { class: x.erledigt ? 'done' : '' }, ico(x.erledigt ? 'check' : 'clock', 13), ' ' + x.text)));
      return el('div', { class: 'tool plan-box' }, el('span', { class: 'ti' }, ico('check')), el('div', { class: 'tn' }, 'Plan', el('span', { class: 'muted small' }, ' · ' + sub), ul));
    }
    if (t.name === 'bildschirm_ansehen') sub = `${r.breite}×${r.hoehe}`;
    if (t.name === 'maus_klicken') sub = `${t.args.x}, ${t.args.y}${t.args.doppelklick ? ' (doppelt)' : ''}`;
    if (t.name === 'text_tippen') sub = String(t.args.text || '').slice(0, 80);
    if (t.name === 'taste_druecken') sub = t.args.tasten;
    if (t.name === 'termin_erstellen') sub = `${r.wann || ''} · ${r.datei}`;
    if (t.name === 'erinnerung_stellen') sub = `${r.um} – ${t.args.text || ''}`;
    if (t.name === 'erinnerungen_verwalten') sub = r.geloescht ? 'Gelöscht: ' + r.geloescht : `${(r.offen || []).length} offen`;
    if (t.name === 'rechnen') sub = t.args.ausdruck ? `${t.args.ausdruck} = ${r.ergebnis_de}` : r.ergebnis_de || Object.entries(r).filter(([k]) => !['ok', 'formel'].includes(k)).map(([k, v]) => `${k.replace(/_/g, ' ')}: ${v}`).join(' · ');
    if (t.name === 'email_entwurf') sub = `${t.args.betreff || ''}${t.args.anhaenge ? ' · Anhänge: ' + String(t.args.anhaenge).replace(/^\[(\d+) Einträge\]$/, '$1') : ''} · ${r.geoeffnet ? 'im Mailprogramm geöffnet' : r.datei}`;
    if (t.name === 'ls_mod_erstellen') sub = `${r.datei}${r.kopiert ? ' · in den Mods-Ordner kopiert' : ''}`;
    if (t.name === 'brief_erstellen') sub = [r.datei, r.pdf].filter(Boolean).join(' + ') + (r.hinweis ? ' – ' + r.hinweis : '');
    const row = el('div', { class: 'tool' }, el('span', { class: 'ti' }, ico(icon)), el('div', { class: 'tn' }, label, sub ? el('small', {}, sub) : null));
    if (r.datei && /\.(html?|svg)$/i.test(r.datei)) {
      row.append(el('button', { onclick: () => fc.preview(r.datei) }, 'Vorschau'));
      row.append(el('button', { onclick: async () => { const x = await fc.toPdf(r.datei); if (x.ok) { toast('PDF erstellt: ' + x.datei); fc.openFile(x.datei); } else toast(x.fehler || 'PDF fehlgeschlagen', 4000); } }, 'Als PDF'));
    }
    if (r.pdf) row.append(el('button', { onclick: () => fc.openFile(r.pdf) }, 'PDF öffnen'));
    if (r.stueckliste) row.append(el('button', { onclick: () => fc.openFile(r.stueckliste) }, 'Stückliste'));
    if (r.svg) row.append(el('button', { onclick: () => fc.preview(r.svg) }, 'SVG'));
    if (r.datei && /(erstellen|bearbeiten|entwurf|aus_office)$/.test(t.name)) {
      row.append(el('button', { onclick: () => fc.openFile(r.datei).then(err => err && toast('Öffnen fehlgeschlagen: ' + err)) }, 'Öffnen'));
      row.append(el('button', { onclick: () => fc.showFile(r.datei) }, 'Im Ordner'));
    }
    return row;
  }));
}

function contentEl(md) {
  const div = el('div', { class: 'content' });
  div.innerHTML = DOMPurify.sanitize(marked.parse(md), { ADD_ATTR: ['target'] });
  div.querySelectorAll('a').forEach(a => a.addEventListener('click', e => { e.preventDefault(); fc.openExternal(a.href); }));
  div.querySelectorAll('pre').forEach(pre => {
    const code = pre.querySelector('code');
    const lang = code && (code.className.match(/language-([\w+#-]+)/) || [])[1];
    const wrap = el('div', { class: 'codeblock' });
    const head = el('div', { class: 'cb-head' }, el('span', {}, lang || 'Code'), el('button', { onclick: () => { navigator.clipboard.writeText(code ? code.textContent : pre.textContent); toast('Code kopiert'); } }, '⧉ Kopieren'));
    pre.replaceWith(wrap);
    wrap.append(head, pre);
  });
  return div;
}

function isNearBottom() { const s = $('#scroller'); return s.scrollHeight - s.scrollTop - s.clientHeight < 120; }
function scrollDown(force) { const s = $('#scroller'); if (force || isNearBottom()) s.scrollTop = s.scrollHeight; }

function updateComposer() {
  const busy = live.has(currentId);
  const b = $('#btnSend');
  updateWorkBar();
  b.textContent = busy ? '■' : '↑';
  b.title = busy ? 'Stoppen' : 'Senden (Enter)';
  b.classList.toggle('stop', busy);
}

function updateStatus(lastMsg) {
  const s = $('#modelStatus');
  const st = live.get(currentId);
  s.classList.toggle('busy', !!st);
  s.innerHTML = '';
  let text;
  if (st && st.model) text = `${providerName(st.model.provider)} · ${shortModel(st.model.model)}`;
  else if (st) text = 'Sucht ein freies Modell …';
  else if (settings.fixedModel) text = (info.providers[settings.fixedModel.split(':')[0]]?.turbo ? 'Turbo (kostet Geld): ' : 'Fest: ') + shortModel(settings.fixedModel.split(':').slice(1).join(':'));
  else {
    const m = lastMsg || [...(current ? current.messages : [])].reverse().find(x => x.role === 'assistant' && x.model);
    text = 'Automatik' + (m && m.model ? ' · zuletzt ' + shortModel(m.model) : '');
  }
  s.append(el('span', { class: 'dot' }), text);
  const tb = $('#btnTurbo');
  if (tb) {
    const t = settings.turbo || {};
    tb.hidden = !(t.url && t.key);
    tb.classList.toggle('on', !!(t.enabled && (settings.fixedModel || '').startsWith('turbo:')));
  }
  const nb = $('#btnNacht');
  if (nb) { nb.hidden = !nachtMoeglich(); nb.classList.toggle('on', nachtOn && nachtMoeglich()); }
  if (agentOn()) s.append(el('span', { class: 'chip agent', title: 'Arbeitsmodus: FreeChat erledigt größere Aufgaben selbstständig in vielen Schritten (mit Freigaben)' }, ico('rocket', 12), ' Arbeitsmodus'));
}

const providerName = p => (p === 'turbo' ? turboLabel() : info && info.providers[p] ? info.providers[p].name : p || '');
const TURBO_PRESETS = [
  { name: 'OpenAI (GPT)', url: 'https://api.openai.com/v1', keys: 'https://platform.openai.com/api-keys' },
  { name: 'Claude', url: 'https://api.anthropic.com/v1', keys: 'https://console.anthropic.com/settings/keys' },
  { name: 'OpenRouter', url: 'https://openrouter.ai/api/v1', keys: 'https://openrouter.ai/keys' },
  { name: 'DeepSeek', url: 'https://api.deepseek.com/v1', keys: 'https://platform.deepseek.com/api_keys' },
  { name: 'Mistral', url: 'https://api.mistral.ai/v1', keys: 'https://console.mistral.ai/api-keys' }
];
function turboLabel(url) {
  const u = String(url ?? (settings.turbo || {}).url ?? '').replace(/\/+$/, '');
  const p = TURBO_PRESETS.find(x => x.url === u);
  if (p) return 'Turbo · ' + p.name;
  try { return 'Turbo · ' + new URL(u).hostname.replace(/^api\./, ''); } catch { return 'Turbo'; }
}
// Turbo-Modelle: von Hand eingetragene zuerst, dann die Liste des Anbieters (beste zuerst)
function turboList() {
  const manual = ((settings.turbo || {}).modelle || []).map(id => ({ id, name: id, manuell: true }));
  const fromApi = ((catalog.models || {}).turbo || []).filter(m => !manual.some(x => x.id === m.id));
  return [...manual, ...fromApi];
}
// Welches Turbo-Modell beim Einschalten? Zuletzt gewähltes – sonst ein gutes Preis-Leistungs-Modell (nicht das teuerste)
function turboDefault() {
  const list = turboList();
  if (!list.length) return null;
  const last = (settings.turbo || {}).letztesModell;
  const hit = last && list.find(m => m.id === last);
  if (hit) return hit;
  const value = /sonnet|gpt-6\.2-sol|gpt-[\d.]+-sol|deepseek-(chat|v\d)|mistral-medium|gemini-[\d.]+-flash(?!-lite)/i;
  return list.find(m => value.test(m.id)) || list.find(m => !/opus|fable|mythos|astra|pro\b/i.test(m.id)) || list[0];
}
async function rememberTurbo(id) {
  if (!String(id || '').startsWith('turbo:')) return;
  settings.turbo = { ...(settings.turbo || {}), letztesModell: id.slice(6) };
  settings = await fc.saveSettings(settings);
}

// Turbo an/aus (Schalter in den Einstellungen und Knopf im Eingabefeld): an = bestes Turbo-Modell fest + Arbeitsmodus
async function setTurbo(on) {
  const t = settings.turbo || {};
  settings.turbo = { ...t, enabled: on };
  let msg;
  if (on) {
    if (!(t.url && t.key)) { msg = 'Turbo an – jetzt noch Anbieter und Schlüssel eintragen'; }
    else {
      if (!((catalog.models || {}).turbo || []).length) await loadModels(true);
      const best = turboDefault();
      if (best) { if (!(settings.fixedModel || '').startsWith('turbo:')) settings.fixedModel = 'turbo:' + best.id; msg = 'Turbo an: ' + (best.name || best.id) + ' + Arbeitsmodus (kostet Geld)'; }
      else msg = 'Turbo an – aber keine Modelle gefunden. Anbieter prüfen oder Modellnamen von Hand eintragen.';
    }
  } else {
    if ((settings.fixedModel || '').startsWith('turbo:')) settings.fixedModel = '';
    msg = 'Turbo aus – FreeChat ist wieder komplett kostenlos';
  }
  settings = await fc.saveSettings(settings);
  if ($('#turboOnText')) { $('#turboEnabled').checked = on; $('#turboOnText').textContent = on ? 'an' : 'aus'; }
  toast(msg, 4000);
  renderModelSelect(); updateStatus();
}

function openTurboSearch() {
  const list = turboList();
  const input = el('input', { type: 'text', placeholder: 'Modell suchen … (z. B. sonnet, gpt, deepseek)', class: 'dlg-input' });
  const box = el('div', { class: 'model-search' });
  const modal = el('div', { class: 'modal small-modal' }, el('div', { class: 'dialog mini', style: 'width:520px;max-width:92vw' },
    el('h3', { class: 'mini-title' }, turboLabel() + ' – Modell wählen'),
    el('p', { class: 'muted small' }, 'Kostet Geld. Wird nur benutzt, wenn du es hier auswählst.'), input, box,
    el('div', { class: 'btns end' }, el('button', { class: 'btn', onclick: () => modal.remove() }, 'Abbrechen'))));
  modal.addEventListener('keydown', e => { if (e.key === 'Escape') modal.remove(); });
  const draw = () => {
    const q = input.value.trim().toLowerCase();
    box.innerHTML = '';
    for (const m of list.filter(m => !q || (m.id + ' ' + (m.name || '')).toLowerCase().includes(q)).slice(0, 200))
      box.append(el('button', { onclick: async () => { modal.remove(); settings.fixedModel = 'turbo:' + m.id; settings = await fc.saveSettings(settings); rememberTurbo(settings.fixedModel); renderModelSelect(); updateStatus(); } }, el('span', {}, (m.manuell ? '✎ ' : '') + (m.name || m.id)), el('span', { class: 'price' }, m.score ? 'Güte ' + m.score : '')));
  };
  input.oninput = draw; draw();
  modal.onmousedown = e => { if (e.target === modal) modal.remove(); };
  document.body.append(modal); input.focus();
}
const shortModel = id => String(id || '').replace(/:free$/, '').split('/').pop();

/* ---------- Modelle ---------- */
async function loadModels(force) {
  try {
    const r = await fc.listModels(force);
    catalog = r;
    renderModelSelect();
    if (!$('#settingsModal').hidden) renderModelTable();
    const errs = Object.entries(r.errors || {});
    if (force && errs.length) toast('Fehler beim Laden: ' + errs.map(([p, e]) => providerName(p)).join(', '), 4000);
    else if (force) toast('Modelllisten aktualisiert');
  } catch (e) { toast('Modelle konnten nicht geladen werden'); }
}

function renderModelSelect() {
  const sel = $('#modelSelect');
  sel.innerHTML = '';
  const total = Object.values(catalog.models || {}).reduce((n, l) => n + (l ? l.length : 0), 0);
  sel.append(el('option', { value: '' }, `Automatisch (${total} freie Modelle)`));
  for (const p of settings.providerOrder) {
    const list = (catalog.models || {})[p] || [];
    if (!list.length) continue;
    const g = el('optgroup', { label: providerName(p) });
    for (const m of list) g.append(el('option', { value: `${p}:${m.id}` }, `${shortModel(m.name || m.id)}  ·  Güte ${m.score ?? '?'}` + (m.tools ? '' : ' (ohne Werkzeuge)')));
    sel.append(g);
  }
  // Turbo (bezahlt): die besten 15 + von Hand eingetragene, der Rest über „Alle anzeigen …“
  const t = settings.turbo || {};
  if (t.enabled && t.url && t.key) {
    const list = turboList();
    if (list.length) {
      const g = el('optgroup', { label: turboLabel() + ' – kostet Geld' });
      for (const m of list.slice(0, 15)) g.append(el('option', { value: `turbo:${m.id}` }, `${m.manuell ? '✎ ' : ''}${m.name || m.id}` + (m.score ? `  ·  Güte ${m.score}` : '')));
      if (list.length > 15) g.append(el('option', { value: '__turbo_all' }, `Alle ${list.length} Turbo-Modelle anzeigen …`));
      sel.append(g);
    }
  }
  sel.value = settings.fixedModel || '';
  if (sel.value !== (settings.fixedModel || '')) { sel.append(el('option', { value: settings.fixedModel }, shortModel(settings.fixedModel))); sel.value = settings.fixedModel; }
}

/* ---------- Einstellungen ---------- */
function openSettings(tab) {
  $('#settingsModal').hidden = false;
  showTab(tab || 'keys');
}
function closeSettings() { $('#settingsModal').hidden = true; }
function showTab(name) {
  $$('.tab').forEach(t => t.classList.toggle('active', t.dataset.tab === name));
  $$('.tab-body').forEach(b => (b.hidden = b.dataset.body !== name));
  if (name === 'keys') renderKeys();
  if (name === 'models') { renderProviderOrder(); renderModelTable(); }
  if (name === 'behavior') renderBehavior();
  if (name === 'memory') renderMemory();
  if (name === 'mcp') renderMcp();
  if (name === 'turbo') renderTurbo();
  if (name === 'sender') { const a = settings.absender || {}; for (const k of ['name', 'strasse', 'plz_ort', 'ort', 'telefon', 'email']) $('#abs_' + k).value = a[k] || ''; }
  if (name === 'about') renderAbout();
}

function bindSettings() {
  $$('[data-close]').forEach(b => b.onclick = closeSettings);
  $('#settingsModal').addEventListener('mousedown', e => { if (e.target.id === 'settingsModal') closeSettings(); });
  $$('.tab').forEach(t => t.onclick = () => showTab(t.dataset.tab));
  $('#btnImportKeys').onclick = async () => {
    const r = await fc.importKeys();
    if (r.canceled) return;
    const out = $('#importResult');
    if (r.error) { out.textContent = '✖ ' + r.error; return; }
    settings = await fc.getSettings();
    out.textContent = '✔ Importiert: ' + r.imported.map(providerName).join(', ') + (r.unknown && r.unknown.length ? ' · Nicht zuordenbar: ' + r.unknown.join(', ') : '');
    renderKeys();
    setTimeout(() => loadModels(true), 300);
  };
  $('#btnRefreshModels').onclick = () => loadModels(true);
  $$('input[name=sortMode]').forEach(r => r.onchange = async () => { settings.sortMode = r.value; settings = await fc.saveSettings(settings); renderModelTable(); });
  $('#btnResetPauses').onclick = async () => { await fc.resetPauses(); toast('Alle Pausen aufgehoben'); renderModelTable(); };
  $('#temp').oninput = e => ($('#tempVal').textContent = e.target.value);
  $('#btnSaveBehavior').onclick = async () => {
    settings.systemPrompt = $('#sysPrompt').value.trim() || settings.systemPrompt;
    settings.temperature = Number($('#temp').value);
    settings.firstTokenTimeoutSec = Math.max(10, Math.min(300, Number($('#timeout').value) || 60));
    settings.toolsEnabled = $('#toolsSetting').checked;
    settings.webSearch = $('#webSetting').checked;
    settings.braveKey = $('#braveKey').value.trim();
    settings.pcControl = ($$('input[name=pcControl]').find(r => r.checked) || {}).value || 'ask';
    settings.esp32Tools = $('#esp32Setting').checked;
    settings.theme = ($$('input[name=theme]').find(r => r.checked) || {}).value || 'dunkel';
    settings.erweiterungen = { buero: $('#extBuero').checked, alltag: $('#extAlltag').checked, modding: $('#extModding').checked, bildschirm: $('#extScreen').checked };
    settings.vorlagen = readVorlagen();
    applyTheme();
    $('#toolsToggle').checked = settings.toolsEnabled;
    settings = await fc.saveSettings(settings);
    toast('Gespeichert');
  };
  $('#btnMemAdd').onclick = async () => {
    const v = $('#memNew').value.trim(); if (!v) return;
    const mem = await fc.getMemory(); mem.push({ text: v, datum: new Date().toISOString().slice(0, 10) });
    await fc.saveMemory(mem); $('#memNew').value = ''; renderMemory();
  };
  $('#memNew').addEventListener('keydown', e => { if (e.key === 'Enter') $('#btnMemAdd').click(); });
  $('#btnOpenData').onclick = () => fc.openDataFolder();
  $('#btnSaveTurbo').onclick = async () => {
    const url = $('#turboUrl').value.trim().replace(/\/+$/, '');
    const key = $('#turboKey').value.trim();
    const modelle = $('#turboManual').value.split(/[\n,]+/).map(x => x.trim()).filter(Boolean);
    settings.turbo = { ...(settings.turbo || {}), limitUsd: Math.max(0, Number($('#turboLimit').value) || 0), aufgabeUsd: Math.max(0, Number($('#turboTask').value) || 0), url, key, modelle };
    if (settings.fixedModel && settings.fixedModel.startsWith('turbo:') && (!settings.turbo.enabled || !url || !key)) settings.fixedModel = '';
    settings = await fc.saveSettings(settings);
    const st = $('#turboState');
    if (url && key) {
      st.className = 'keystate'; st.textContent = 'Prüfe …';
      const r = await fc.testTurbo(url, key);
      st.className = 'keystate ' + (r.ok ? 'ok' : modelle.length ? '' : 'bad');
      st.textContent = r.ok ? `✔ ${turboLabel(url)} funktioniert – ${r.count} Modelle gefunden` : (modelle.length ? 'ℹ Keine Modell-Liste erhalten – deine von Hand eingetragenen Modelle werden benutzt. (' + r.error + ')' : '✖ ' + r.error);
    } else { st.className = 'keystate'; st.textContent = url || key ? 'Adresse und Schlüssel ausfüllen' : 'Noch kein Anbieter eingetragen'; }
    toast('Anbieter gespeichert');
    loadModels(true);
  };
  // Turbo-Schalter wirkt sofort (ohne Speichern)
  $('#turboEnabled').onchange = () => setTurbo($('#turboEnabled').checked);
  $('#turboTask').onchange = async () => { settings.turbo = { ...(settings.turbo || {}), aufgabeUsd: Math.max(0, Number($('#turboTask').value) || 0) }; settings = await fc.saveSettings(settings); toast('Kostenbremse gespeichert'); };
  $('#turboLimit').onchange = async () => { settings.turbo = { ...(settings.turbo || {}), limitUsd: Math.max(0, Number($('#turboLimit').value) || 0) }; settings = await fc.saveSettings(settings); toast('Limit gespeichert'); };
  // Arbeitsmodus mit freien Modellen + freigegebene Ordner (wirken sofort)
  $('#agentFree').onchange = async () => { settings.arbeitsmodus = { ...(settings.arbeitsmodus || {}), frei: $('#agentFree').checked }; settings = await fc.saveSettings(settings); updateStatus(); toast($('#agentFree').checked ? 'Arbeitsmodus auch mit kostenlosen Modellen an' : 'Arbeitsmodus nur noch mit Turbo'); };
  $('#btnFolderAdd').onclick = async () => {
    const p = await fc.pickFolder(); if (!p) return;
    if (/^[a-zA-Z]:\\?$/.test(p) || /\\windows(\\|$)/i.test(p)) { toast('Ganze Laufwerke oder Systemordner werden nicht freigegeben', 5000); return; }
    const list = [...new Set([...(settings.freigegebeneOrdner || []), p])];
    settings.freigegebeneOrdner = list; settings = await fc.saveSettings(settings); renderFolders();
  };
  $('#btnTurboShow').onclick = () => { const i = $('#turboKey'); i.type = i.type === 'password' ? 'text' : 'password'; };
  $('#turboUrl').oninput = () => renderTurboPresets();
  $('#btnTurboReset').onclick = async () => { if (await askDialog({ title: 'Zähler zurücksetzen?', text: 'Der geschätzte Turbo-Verbrauch dieses Monats wird auf 0 gesetzt.', ok: 'Zurücksetzen' })) { await fc.turboReset(); renderTurbo(); } };
  $('#btnSaveSender').onclick = async () => {
    settings.absender = {}; for (const k of ['name', 'strasse', 'plz_ort', 'ort', 'telefon', 'email']) settings.absender[k] = $('#abs_' + k).value.trim();
    settings = await fc.saveSettings(settings); toast('Absender gespeichert');
  };
  $('#btnMcpSave').onclick = async () => {
    renderMcpStatus([{ name: '…', status: 'verbinde', tools: [] }]);
    const r = await fc.mcpSave($('#mcpText').value);
    if (r.error) { toast(r.error, 5000); return renderMcp(); }
    renderMcpStatus(r.status); toast('MCP gespeichert');
  };
  $('#btnMcpReconnect').onclick = async () => { renderMcpStatus([{ name: '…', status: 'verbinde', tools: [] }]); renderMcpStatus((await fc.mcpReconnect()).status); };
  $('#mcpSetting').onchange = async e => { settings.mcpEnabled = e.target.checked; settings = await fc.saveSettings(settings); };
  fc.onEsp32Log(t => { const l = $('#esp32Log'); l.hidden = false; l.textContent = (l.textContent + t).slice(-6000); l.scrollTop = l.scrollHeight; });
  $('#btnEsp32Setup').onclick = async () => {
    const b = $('#btnEsp32Setup'); b.disabled = true; b.textContent = 'Läuft … (Fenster kann offen bleiben)';
    const r = await fc.esp32Setup();
    b.disabled = false; b.textContent = 'Jetzt einrichten';
    toast(r.ok ? '✔ ESP32-Werkzeuge eingerichtet' : '✖ ' + (r.fehler || 'Fehler'), 5000);
    refreshEsp32State();
  };
  $('#nodeLink').onclick = e => { e.preventDefault(); fc.openExternal('https://nodejs.org'); };
  $('#btnExport').onclick = async () => { if (await fc.exportChats()) toast('Exportiert'); };
  $('#btnBackup2').onclick = doBackup;
  $('#btnRestore').onclick = doRestore;
  $$('input[name=theme]').forEach(r => r.onchange = async () => { settings.theme = r.value; applyTheme(); settings = await fc.saveSettings(settings); });
  $$('input[name=sprache]').forEach(r => r.onchange = async () => {
    settings.sprache = r.value;
    // Standard-Anweisung an die KI passend zur Sprache tauschen (eigene Anweisungen bleiben unverändert)
    const de = (info.standardPrompt || {}).de, en = (info.standardPrompt || {}).en;
    if (r.value === 'en' && settings.systemPrompt === de) settings.systemPrompt = en;
    if (r.value === 'de' && settings.systemPrompt === en) settings.systemPrompt = de;
    // Standard-Vorlagen mitübersetzen (eigene Texte bleiben, wie sie sind)
    const rev = Object.fromEntries(Object.entries(I18N.dict).map(([k, v]) => [v, k]));
    const map = r.value === 'en' ? I18N.dict : rev;
    settings.vorlagen = (settings.vorlagen || []).map(v => ({ ...v, name: map[v.name] || v.name, text: map[v.text] || v.text }));
    settings = await fc.saveSettings(settings); location.reload();
  });
  $('#btnVorlageAdd').onclick = () => { renderVorlagen([...readVorlagen(), { name: '', text: '' }]); const rows = $$('#vorlagenList .vorlage-row'); rows[rows.length - 1].querySelector('input').focus(); };
  $('#btnVorlagenReset').onclick = async () => { if (await askDialog({ title: 'Standard-Vorlagen wiederherstellen?', text: 'Deine eigenen Vorlagen in der Liste werden durch die Standard-Vorlagen ersetzt (erst beim Speichern).', ok: 'Wiederherstellen' })) renderVorlagen(info.standardVorlagen || []); };
}

function renderKeys() {
  const box = $('#keyFields');
  box.innerHTML = '';
  for (const p of settings.providerOrder) {
    const pr = info.providers[p];
    if (!pr || pr.turbo || p === 'lokal') continue;
    box.append(keyRow(p));
  }
  box.append(localBlock());
}

// Von unterwegs: WireGuard-Tunnel nur für Ollama (ohne Treiber, ohne Adminrechte)
function wgBlock() {
  const W = (settings.lokal || {}).wg || {};
  const box = el('div', { class: 'wg-box' });
  const on = el('input', { type: 'checkbox' }); on.checked = !!W.an;
  const ziel = el('input', { type: 'text', value: W.ziel || '', placeholder: 'PC mit Ollama im Heimnetz, z. B. 192.168.178.26:11434', spellcheck: 'false' });
  const state = el('div', { class: 'keystate' });
  const file = el('div', { class: 'muted small' });
  const show = i => {
    file.textContent = i.hasConf ? `WireGuard-Datei gespeichert${i.endpoint ? ' (Ziel: ' + i.endpoint + ')' : ''}` : 'Noch keine WireGuard-Datei.';
    state.className = 'keystate ' + (i.status === 'läuft' ? 'ok' : i.status === 'Fehler' ? 'bad' : '');
    state.textContent = i.status === 'läuft' ? `Tunnel aktiv – FreeChat erreicht Ollama über 127.0.0.1:${i.port}` : i.status === 'Fehler' ? '✖ Tunnel-Fehler: ' + (i.log || '').trim().split('\n').slice(-2).join(' ') : 'Tunnel aus';
  };
  fc.wgInfo().then(show);
  const apply = async () => {
    if (on.checked && !ziel.value.trim()) { toast('Bitte die Adresse des PCs mit Ollama eintragen'); on.checked = false; return; }
    state.textContent = on.checked ? 'Tunnel wird aufgebaut …' : '';
    const i = await fc.wgSet(on.checked, ziel.value.trim());
    settings = await fc.getSettings(); show(i); loadModels(true);
  };
  on.onchange = apply;
  return el('div', { class: 'wg-box' },
    el('div', { class: 'kh', style: 'margin-top:12px' }, el('b', {}, 'Von unterwegs: über WireGuard nach Hause'), el('span', { class: 'muted small' }, 'ohne Installation, nur für Ollama')),
    el('div', { class: 'muted small' }, 'In der FRITZ!Box unter Internet → Freigaben → VPN (WireGuard) eine eigene Verbindung „Einzelnes Gerät“ für FreeChat anlegen und die Datei hier einlesen. Geht der Stick verloren: die Verbindung in der FRITZ!Box löschen.'),
    el('div', { class: 'kin', style: 'margin-top:6px' }, el('button', { class: 'btn', onclick: async () => { const r = await fc.wgImport(); if (r.ok) { show(r.info); toast('WireGuard-Datei gespeichert'); } else if (r.error) toast(r.error); } }, 'WireGuard-Datei einlesen …'),
      el('button', { class: 'btn', onclick: async () => { if (!(await askDialog({ title: 'WireGuard-Datei entfernen?', text: 'Der Tunnel wird beendet und die Datei vom Stick gelöscht.', ok: 'Entfernen', danger: true }))) return; show(await fc.wgRemove()); settings = await fc.getSettings(); on.checked = false; } }, 'Entfernen')),
    file,
    el('div', { class: 'kin', style: 'margin-top:6px' }, ziel),
    el('label', { class: 'check', style: 'margin-top:6px' }, on, el('span', {}, 'Tunnel benutzen (dann wird die Adresse oben ignoriert)')),
    state);
}

// Eigener Endpunkt: Ollama, LM Studio oder ein anderer OpenAI-kompatibler Server
function localBlock() {
  const L = settings.lokal || {};
  const en = el('input', { type: 'checkbox' }); en.checked = !!L.enabled;
  const url = el('input', { type: 'text', value: L.url || 'http://localhost:11434/v1', spellcheck: 'false' });
  const key = el('input', { type: 'password', value: L.key || '', placeholder: 'Schlüssel (meist nicht nötig)', spellcheck: 'false' });
  const state = el('div', { class: 'keystate' }, L.enabled ? 'Eingeschaltet' : 'Aus');
  const details = el('div', { class: 'local-models' });
  const power = el('input', { type: 'checkbox' }); power.checked = !!L.wieTurbo;
  const ctxSel = el('select', {}, ...[[8192, '8.000 Tokens'], [16384, '16.000 Tokens'], [32768, '32.000 Tokens (empfohlen)'], [65536, '64.000 Tokens']].map(([v, t]) => el('option', { value: v }, t)));
  ctxSel.value = String(L.kontext || 32768);
  const savePower = async () => {
    settings.lokal = { ...(settings.lokal || {}), wieTurbo: power.checked, kontext: Number(ctxSel.value) };
    settings = await fc.saveSettings(settings); updateStatus();
    toast(power.checked ? 'Lokale Modelle bekommen jetzt Turbo-Rechte (kostenlos)' : 'Lokale Modelle wieder mit normalen Rechten');
  };
  power.onchange = savePower; ctxSel.onchange = savePower;
  const save = async () => {
    settings.lokal = { ...(settings.lokal || {}), enabled: en.checked, url: url.value.trim(), key: key.value.trim() };
    settings = await fc.saveSettings(settings);
    if (!en.checked) { state.className = 'keystate'; state.textContent = 'Aus'; loadModels(true); return; }
    state.className = 'keystate'; state.textContent = 'Prüfe …';
    const r = await fc.testKey('lokal', settings.lokal.key);
    state.className = 'keystate ' + (r.ok ? 'ok' : 'bad');
    state.textContent = r.ok ? `✔ Erreichbar – ${r.count} lokale Modelle` + (r.ollama ? ` · Ollama ${r.ollama.version}` : '') : '✖ Nicht erreichbar: ' + r.error + ' (läuft Ollama/LM Studio? Bei einem anderen PC: OLLAMA_HOST=0.0.0.0 gesetzt und VPN verbunden?)';
    details.innerHTML = '';
    if (r.ok && r.ollama) for (const m of r.ollama.models) details.append(el('div', { class: 'small' },
      el('code', {}, m.name), ` · ${String(m.gb).replace('.', ',')} GB · `,
      el('span', { class: m.tools ? 'ok' : 'bad' }, m.tools ? '✔ Werkzeuge' : '✖ keine Werkzeuge'),
      m.vision ? ' · ✔ Bilder' : ''));
    loadModels(true);
  };
  const preset = (label, u) => el('button', { class: 'btn small-btn', onclick: () => { url.value = u; } }, label);
  return el('div', { class: 'keyrow' },
    el('div', { class: 'kh' }, el('label', { class: 'check', style: 'margin:0' }, en, el('b', {}, 'Lokal / eigener Endpunkt')), el('span', { class: 'muted small' }, 'kostenlos & offline, z. B. Ollama oder LM Studio')),
    el('div', { class: 'kin' }, url, preset('Ollama', 'http://localhost:11434/v1'), preset('LM Studio', 'http://localhost:1234/v1')),
    el('div', { class: 'kin', style: 'margin-top:6px' }, key, el('button', { class: 'btn primary', onclick: save }, 'Speichern & testen')),
    state, details,
    el('label', { class: 'check', style: 'margin-top:10px' }, power, el('span', {}, el('b', {}, 'Lokales Modell wie Turbo behandeln'), ' – wenn du ein lokales Modell fest auswählst: Arbeitsmodus, Entwickler-Werkzeuge und lange Aufgaben. Kostenlos, Freigaben bleiben.')),
    el('div', { class: 'kin', style: 'margin-top:6px' }, el('span', { class: 'muted small' }, 'Gedächtnis (Kontext) für Ollama:'), ctxSel),
    wgBlock(),
    el('div', { class: 'muted small', style: 'margin-top:6px' }, 'Lokale Modelle sind der Notnagel der Automatik (wenn alles Online-Kontingent leer ist) – oder unten im Modell-Menü fest auswählbar. Mehr Gedächtnis braucht mehr Grafikspeicher: 32.000 passt für ein 14B-Modell auf 16 GB. Ollama auf einem anderen PC: dort OLLAMA_HOST=0.0.0.0 setzen und hier dessen Adresse eintragen (von unterwegs nur über VPN).'));
}

function keyRow(p) {
  {
    const pr = info.providers[p];
    const input = el('input', { type: 'password', placeholder: 'Schlüssel einfügen…', value: settings.keys[p] || '', spellcheck: 'false' });
    const state = el('div', { class: 'keystate' }, settings.keys[p] ? 'Gespeichert (…' + settings.keys[p].slice(-4) + ')' : 'Kein Schlüssel');
    const enabled = el('input', { type: 'checkbox' }); enabled.checked = settings.providerEnabled[p] !== false;
    enabled.onchange = async () => { settings.providerEnabled[p] = enabled.checked; settings = await fc.saveSettings(settings); };
    const save = async () => {
      settings.keys[p] = input.value.trim();
      settings = await fc.saveSettings(settings);
      if (!settings.keys[p]) { state.className = 'keystate'; state.textContent = 'Kein Schlüssel'; loadModels(true); return; }
      state.className = 'keystate'; state.textContent = 'Prüfe …';
      const r = await fc.testKey(p, settings.keys[p]);
      state.className = 'keystate ' + (r.ok ? 'ok' : 'bad');
      state.textContent = r.ok ? `✔ Funktioniert – ${r.count} ${pr.turbo ? "Modelle" : "kostenlose Modelle"} gefunden` : '✖ ' + r.error;
      if (r.ok) loadModels(true);
    };
    const show = el('button', { class: 'btn', onclick: () => (input.type = input.type === 'password' ? 'text' : 'password') }, ico('eye'));
    return el('div', { class: 'keyrow' },
      el('div', { class: 'kh' }, pr.turbo ? el('b', {}, pr.name) : el('label', { class: 'check', style: 'margin:0' }, enabled, el('b', {}, pr.name)), el('a', { onclick: () => fc.openExternal(pr.keyUrl) }, 'Schlüssel holen ↗')),
      el('div', { class: 'kin' }, input, show, el('button', { class: 'btn primary', onclick: save }, 'Speichern & testen')),
      state);
  }
}

function renderProviderOrder() {
  const box = $('#providerOrder');
  box.innerHTML = '';
  settings.providerOrder.forEach((p, i) => {
    const move = async d => {
      const o = settings.providerOrder; const j = i + d; if (j < 0 || j >= o.length) return;
      [o[i], o[j]] = [o[j], o[i]]; settings = await fc.saveSettings(settings); renderProviderOrder(); renderModelTable(); renderModelSelect();
    };
    box.append(el('div', { class: 'porder' }, el('b', {}, `${i + 1}.`), providerName(p),
      el('button', { title: 'nach vorne', onclick: () => move(-1) }, '◀'), el('button', { title: 'nach hinten', onclick: () => move(1) }, '▶')));
  });
}

function renderModelTable() {
  const box = $('#modelTable');
  box.innerHTML = '';
  $$('input[name=sortMode]').forEach(r => (r.checked = r.value === (settings.sortMode || 'quality')));
  if ((settings.sortMode || 'quality') === 'quality') return renderQualityTable(box);
  const stats = catalog.stats || {};
  const paused = catalog.paused || {};
  for (const p of settings.providerOrder) {
    const list = (catalog.models || {})[p] || [];
    const g = el('div', { class: 'mgroup' }, el('h4', {}, providerName(p) + (list.length ? ` – ${list.length} Modelle` : settings.keys[p] ? ' – keine Modelle geladen' : ' – kein Schlüssel')));
    if (paused[p + ':*']) g.append(el('div', { class: 'muted small' }, 'Anbieter pausiert bis ' + new Date(paused[p + ':*']).toLocaleTimeString('de-DE')));
    for (const m of list) {
      const k = `${p}:${m.id}`;
      const st = stats[k];
      const on = el('input', { type: 'checkbox', title: 'In der Automatik benutzen' }); on.checked = !settings.disabledModels.includes(k);
      on.onchange = async () => { settings.disabledModels = on.checked ? settings.disabledModels.filter(x => x !== k) : [...settings.disabledModels, k]; settings = await fc.saveSettings(settings); };
      const fav = settings.favoriteModels.includes(k);
      const star = el('button', { class: 'star' + (fav ? ' on' : ''), title: 'Bevorzugen' }, fav ? '★' : '☆');
      star.onclick = async () => { settings.favoriteModels = fav ? settings.favoriteModels.filter(x => x !== k) : [...settings.favoriteModels, k]; settings = await fc.saveSettings(settings); renderModelTable(); };
      const rate = st ? `${st.ok}✔ ${st.fail}✖` : '–';
      const pz = paused[k];
      g.append(el('div', { class: 'mrow' }, on, star, el('span', { class: 'q', title: m.scoreLabel || '' }, m.score ?? '–'),
        el('span', { class: 'mid', title: m.id }, shortModel(m.name || m.id), m.tools ? null : el('span', { class: 'badge' }, 'ohne Werkzeuge'), m.vision ? el('span', { class: 'badge' }, 'Bilder') : null),
        el('span', { class: 'rate', title: st && st.ms ? 'Ø ' + (st.ms / 1000).toFixed(1) + ' s' : '' }, rate),
        el('span', { class: 'st' + (pz ? ' paused' : '') }, pz ? 'pausiert bis ' + new Date(pz).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }) : st && st.ms ? 'Ø ' + (st.ms / 1000).toFixed(1) + ' s' : 'bereit')));
    }
    box.append(g);
  }
}

// Eine gemeinsame Liste aller Modelle, beste zuerst – so wie die Automatik sie durchgeht.
function renderQualityTable(box) {
  const stats = catalog.stats || {}, paused = catalog.paused || {};
  const all = [];
  for (const p of settings.providerOrder) {
    if (!settings.keys[p] || settings.providerEnabled[p] === false) continue;
    for (const m of ((catalog.models || {})[p] || [])) all.push({ p, m, k: `${p}:${m.id}` });
  }
  const fav = k => settings.favoriteModels.includes(k);
  all.sort((a, b) => (fav(b.k) - fav(a.k)) || ((b.m.score || 0) - (a.m.score || 0)) || (settings.providerOrder.indexOf(a.p) - settings.providerOrder.indexOf(b.p)));
  box.append(el('div', { class: 'mrow head' }, el('span'), el('span'), el('span', { class: 'q' }, 'Güte'), el('span', {}, 'Modell · Anbieter'), el('span', { class: 'rate' }, 'Erfolg'), el('span', {}, 'Status')));
  all.forEach(({ p, m, k }, i) => {
    const st = stats[k], pz = paused[k] || paused[p + ':*'];
    const on = el('input', { type: 'checkbox', title: 'In der Automatik benutzen' }); on.checked = !settings.disabledModels.includes(k);
    on.onchange = async () => { settings.disabledModels = on.checked ? settings.disabledModels.filter(x => x !== k) : [...settings.disabledModels, k]; settings = await fc.saveSettings(settings); };
    const star = el('button', { class: 'star' + (fav(k) ? ' on' : ''), title: 'Immer zuerst' }, fav(k) ? '★' : '☆');
    star.onclick = async () => { settings.favoriteModels = fav(k) ? settings.favoriteModels.filter(x => x !== k) : [...settings.favoriteModels, k]; settings = await fc.saveSettings(settings); renderModelTable(); };
    box.append(el('div', { class: 'mrow' }, on, star,
      el('span', { class: 'q', title: (m.scoreLabel || '') + (m.scoreKnown === false ? ' – geschätzt' : '') }, (m.score ?? '–') + (m.scoreKnown === false ? '?' : '')),
      el('span', { class: 'mid', title: m.id }, `${i + 1}. ${shortModel(m.name || m.id)}`, el('span', { class: 'badge' }, providerName(p)), m.tools ? null : el('span', { class: 'badge' }, 'ohne Werkzeuge')),
      el('span', { class: 'rate', title: st && st.ms ? 'Ø ' + (st.ms / 1000).toFixed(1) + ' s' : '' }, st ? `${st.ok}✔ ${st.fail}✖` : '–'),
      el('span', { class: 'st' + (pz ? ' paused' : '') }, pz ? 'pausiert bis ' + new Date(pz).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }) : 'bereit')));
  });
  if (!all.length) box.append(el('p', { class: 'muted' }, 'Noch keine Modelle geladen – Schlüssel eintragen und „Neu laden“ klicken.'));
}

function renderBehavior() {
  $('#sysPrompt').value = settings.systemPrompt;
  $('#temp').value = settings.temperature; $('#tempVal').textContent = settings.temperature;
  $('#timeout').value = settings.firstTokenTimeoutSec;
  $('#toolsSetting').checked = settings.toolsEnabled;
  $('#webSetting').checked = settings.webSearch !== false;
  $('#braveKey').value = settings.braveKey || '';
  $$('input[name=pcControl]').forEach(r => (r.checked = r.value === (settings.pcControl || 'ask')));
  $('#esp32Setting').checked = settings.esp32Tools !== false;
  $$('input[name=theme]').forEach(r => (r.checked = r.value === (settings.theme || 'dunkel')));
  $$('input[name=sprache]').forEach(r => (r.checked = r.value === (settings.sprache || 'de')));
  renderPalette();
  const ex = settings.erweiterungen || {};
  $('#extBuero').checked = ex.buero !== false; $('#extAlltag').checked = ex.alltag !== false; $('#extModding').checked = !!ex.modding; $('#extScreen').checked = !!ex.bildschirm;
  renderReminderList();
  $('#agentFree').checked = !!(settings.arbeitsmodus && settings.arbeitsmodus.frei);
  renderFolders();
  renderVorlagen(settings.vorlagen || []);
  refreshEsp32State();
}

function renderFolders() {
  const box = $('#folderList'); box.innerHTML = '';
  const list = settings.freigegebeneOrdner || [];
  if (!list.length) { box.append(el('div', { class: 'muted', style: 'margin:4px 0' }, 'Keine – FreeChat arbeitet nur auf dem Stick.')); return; }
  for (const p of list) box.append(el('div', { class: 'rem-row' }, el('code', {}, p), el('button', { class: 'icon-btn', title: 'Freigabe entfernen', onclick: async () => { settings.freigegebeneOrdner = list.filter(x => x !== p); settings = await fc.saveSettings(settings); renderFolders(); } }, ico('close', 14))));
}
const agentOn = () => !!((settings.fixedModel && (settings.fixedModel.startsWith('turbo:') || (settings.fixedModel.startsWith('lokal:') && settings.lokal && settings.lokal.wieTurbo))) || (settings.arbeitsmodus && settings.arbeitsmodus.frei));

/* ---------- Erinnerungen ---------- */
async function renderReminderList() {
  const box = $('#reminderList'); box.innerHTML = '';
  const list = await fc.remindersList();
  if (!list.length) return;
  box.append(el('div', { class: 'muted', style: 'margin:6px 0 2px' }, 'Offene Erinnerungen:'));
  for (const r of list) box.append(el('div', { class: 'rem-row' }, el('span', {}, new Date(r.at).toLocaleString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) + ' – ' + r.text), el('button', { class: 'icon-btn', title: 'Löschen', onclick: async () => { await fc.remindersRemove(r.id); renderReminderList(); } }, '✕')));
}
function beep() {
  try {
    const ac = new AudioContext(); const o = ac.createOscillator(); const g = ac.createGain();
    o.connect(g); g.connect(ac.destination); o.frequency.value = 880; g.gain.setValueAtTime(0.15, ac.currentTime);
    o.start(); g.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + 0.6); o.stop(ac.currentTime + 0.6);
  } catch {}
}
function showReminderBanner(r) {
  beep();
  const b = el('div', { class: 'reminder-banner' }, ico('bell', 20), el('b', {}, r.verpasst ? 'Verpasste Erinnerung' : 'Erinnerung'), el('span', {}, r.text), el('button', { class: 'btn', onclick: () => b.remove() }, 'OK'));
  document.body.append(b);
}

/* ---------- Diktieren ---------- */
let rec = null;
async function toggleMic() {
  const btn = $('#btnMic');
  if (rec) { rec.stop(); return; }
  if (!settings.keys.groq) { toast('Diktieren braucht einen kostenlosen Groq-Schlüssel (Einstellungen → Schlüssel).', 5000); return; }
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }); }
  catch { toast('Kein Mikrofon gefunden oder Zugriff verweigert (Windows-Einstellungen → Datenschutz → Mikrofon).', 6000); return; }
  const mime = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg'].find(m => MediaRecorder.isTypeSupported(m)) || '';
  const chunks = [];
  rec = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
  rec.ondataavailable = e => { if (e.data && e.data.size) chunks.push(e.data); };
  const maxTimer = setTimeout(() => rec && rec.state === 'recording' && rec.stop(), 5 * 60e3);
  rec.onstop = async () => {
    clearTimeout(maxTimer);
    stream.getTracks().forEach(t => t.stop());
    rec = null; btn.classList.remove('rec'); setIcon(btn, 'loader'); btn.classList.add('spin'); btn.disabled = true;
    try {
      const blob = new Blob(chunks, { type: mime || 'audio/webm' });
      if (blob.size < 1500) { toast('Nichts aufgenommen'); return; }
      const r = await fc.transcribe(await blob.arrayBuffer(), blob.type);
      if (!r.ok) { toast('Diktieren: ' + r.fehler, 6000); return; }
      if (!r.text) { toast('Nichts verstanden'); return; }
      const input = $('#input'); const s = input.selectionStart ?? input.value.length, e2 = input.selectionEnd ?? s;
      const before = input.value.slice(0, s), after = input.value.slice(e2);
      const ins = (before && !/\s$/.test(before) ? ' ' : '') + r.text;
      input.value = before + ins + after; input.focus(); input.setSelectionRange(before.length + ins.length, before.length + ins.length); autosize();
    } finally { setIcon(btn, 'mic'); btn.classList.remove('spin'); btn.disabled = false; }
  };
  rec.start();
  btn.classList.add('rec'); setIcon(btn, 'stop');
}

/* ---------- Farbige Pins ---------- */
const PIN_COLORS = ['#e10600', '#ff8a00', '#f5c400', '#2ecc71', '#1e90ff', '#9b59ff', '#ff4fa3', '#9aa0a6'];
function pinMenu(c, anchor) {
  document.querySelectorAll('.pin-pop').forEach(p => p.remove());
  const pop = el('div', { class: 'pin-pop' },
    el('div', { class: 'muted small' }, c.pinned ? 'Pin-Farbe' : 'Anpinnen in Farbe'),
    el('div', { class: 'row' }, ...PIN_COLORS.map(col => el('button', { class: 'swatch' + (c.pinned && c.pinFarbe === col ? ' on' : ''), style: `background:${col}`, title: col, onclick: async () => { pop.remove(); await fc.pinChat(c.id, true, col); loadChats(); } }))),
    c.pinned ? el('button', { class: 'btn', onclick: async () => { pop.remove(); await fc.pinChat(c.id, false); loadChats(); } }, 'Nicht mehr anpinnen') : null);
  document.body.append(pop);
  const r = anchor.getBoundingClientRect();
  pop.style.left = Math.min(window.innerWidth - pop.offsetWidth - 8, r.left) + 'px';
  pop.style.top = Math.min(window.innerHeight - pop.offsetHeight - 8, r.bottom + 4) + 'px';
  setTimeout(() => document.addEventListener('click', function off(e) { if (!pop.contains(e.target)) { pop.remove(); document.removeEventListener('click', off); } }), 0);
}

/* ---------- Akzentfarbe ---------- */
const ACCENTS = [['#e10600', 'Rot'], ['#ff6a00', 'Orange'], ['#f5b700', 'Gelb'], ['#39d353', 'Grün'], ['#00b8d9', 'Türkis'], ['#1e6bff', 'Blau'], ['#8a5cff', 'Lila'], ['#ff3d8b', 'Pink']];
function hexRgb(h) { const n = parseInt(String(h).replace('#', ''), 16); return [n >> 16 & 255, n >> 8 & 255, n & 255]; }
function rgbHex(r) { return '#' + r.map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join(''); }
function mix(h, to, f) { const a = hexRgb(h), b = hexRgb(to); return rgbHex(a.map((v, i) => v + (b[i] - v) * f)); }
function lum(h) { const c = hexRgb(h).map(v => { v /= 255; return v <= .03928 ? v / 12.92 : Math.pow((v + .055) / 1.055, 2.4); }); return .2126 * c[0] + .7152 * c[1] + .0722 * c[2]; }
function applyAccent() {
  const a = /^#[0-9a-f]{6}$/i.test(settings.akzent || '') ? settings.akzent : '#e10600';
  const root = document.documentElement.style, light = currentTheme() === 'hell';
  root.setProperty('--accent', a);
  root.setProperty('--accent2', mix(a, '#000000', .18));
  // Schrift in Akzentfarbe muss auf dem Hintergrund gut lesbar bleiben
  let t = a;
  if (light) { while (lum(t) > .18) t = mix(t, '#000000', .12); }
  else { while (lum(t) < .16) t = mix(t, '#ffffff', .12); }
  root.setProperty('--accent-text', t);
  root.setProperty('--on-accent', lum(a) > .45 ? '#111111' : '#ffffff');
}
function renderPalette() {
  const box = $('#palette'); if (!box) return;
  box.innerHTML = '';
  const cur = (settings.akzent || '#e10600').toLowerCase();
  const set = async col => { settings.akzent = col; applyAccent(); renderPalette(); settings = await fc.saveSettings(settings); };
  for (const [col, name] of ACCENTS) box.append(el('button', { class: 'swatch' + (cur === col ? ' on' : ''), style: `background:${col}`, title: name, onclick: () => set(col) }));
  const pick = el('input', { type: 'color', value: cur, title: 'Eigene Farbe wählen' });
  pick.oninput = () => { settings.akzent = pick.value; applyAccent(); };
  pick.onchange = () => set(pick.value);
  box.append(pick);
}

/* ---------- Design ---------- */
function currentTheme() {
  const t = settings.theme || 'dunkel';
  if (t === 'system') return matchMedia('(prefers-color-scheme: light)').matches ? 'hell' : 'dunkel';
  return t;
}
function applyTheme() {
  const t = currentTheme();
  document.documentElement.dataset.theme = t;
  applyAccent();
  const b = $('#btnTheme'); if (b) { setIcon(b, t === 'hell' ? 'moon' : 'sun'); b.title = t === 'hell' ? 'Dunkles Design' : 'Helles Design'; }
}

/* ---------- Vorlagen ---------- */
function toggleTplMenu() {
  const m = $('#tplMenu');
  if (!m.hidden) { m.hidden = true; return; }
  m.innerHTML = '';
  for (const v of settings.vorlagen || []) m.append(el('button', { title: v.text, onclick: () => useVorlage(v) }, v.name || v.text.slice(0, 40)));
  if (!(settings.vorlagen || []).length) m.append(el('div', { class: 'muted small', style: 'padding:6px 10px' }, 'Noch keine Vorlagen.'));
  m.append(el('div', { class: 'sep' }), el('button', { class: 'edit', onclick: () => { m.hidden = true; openSettings('behavior'); setTimeout(() => $('#vorlagenList').scrollIntoView({ block: 'center' }), 50); } }, '✎ Vorlagen bearbeiten …'));
  m.hidden = false;
}
function useVorlage(v) {
  $('#tplMenu').hidden = true;
  const input = $('#input');
  const text = I18N.t(v.text);
  input.value = input.value.trim() ? input.value.replace(/\s*$/, '\n') + text : text;
  autosize(); input.focus();
  const i = input.value.indexOf('[');
  const j = i >= 0 ? input.value.indexOf(']', i) : -1;
  if (i >= 0 && j > i) input.setSelectionRange(i, j + 1); else input.setSelectionRange(input.value.length, input.value.length);
}
function renderVorlagen(list) {
  const box = $('#vorlagenList');
  box.innerHTML = '';
  list.forEach((v, idx) => {
    const name = el('input', { type: 'text', value: v.name || '', placeholder: 'Name' });
    const text = el('textarea', { rows: '1', placeholder: 'Text der Vorlage' }); text.value = v.text || '';
    const row = el('div', { class: 'vorlage-row' }, name, text, el('button', { class: 'icon-btn', title: 'Entfernen', onclick: () => { row.remove(); } }, '✕'));
    box.append(row);
  });
}
function readVorlagen() {
  return $$('#vorlagenList .vorlage-row').map(r => ({ name: r.querySelector('input').value.trim(), text: r.querySelector('textarea').value.trim() })).filter(v => v.text);
}

/* ---------- Stick-Platz & Sicherung ---------- */
const fmtBytes = b => b >= 1e9 ? (b / 1e9).toFixed(1).replace('.', ',') + ' GB' : b >= 1e6 ? Math.round(b / 1e6) + ' MB' : Math.max(1, Math.round(b / 1e3)) + ' KB';
async function refreshDisk() {
  const d = await fc.diskSpace();
  const box = $('#disk');
  if (!d || !d.gesamt) { box.hidden = true; return; }
  const used = 1 - d.frei / d.gesamt;
  box.hidden = false;
  box.className = 'disk' + (d.frei < 500e6 ? ' full' : used > 0.85 ? ' warn' : '');
  box.title = `Laufwerk mit FreeChat-Daten: ${fmtBytes(d.gesamt - d.frei)} belegt von ${fmtBytes(d.gesamt)}`;
  box.innerHTML = '';
  box.append(ico('drive', 13), ' Stick: ' + fmtBytes(d.frei) + ' frei von ' + fmtBytes(d.gesamt) + (d.frei < 500e6 ? ' – fast voll!' : ''), el('div', { class: 'bar' }, el('i', { style: `width:${Math.round(used * 100)}%` })));
  return d;
}
async function renderAbout() {
  $('#ver').textContent = 'v' + info.version; $('#dataDir').textContent = info.dataDir;
  const d = await refreshDisk();
  $('#diskInfo').textContent = d ? `Stick: ${fmtBytes(d.frei)} frei von ${fmtBytes(d.gesamt)}. Größe der FreeChat-Bereiche wird berechnet …` : 'Speicherplatz konnte nicht gelesen werden.';
  const t = $('#sizeTable'); t.innerHTML = '';
  const s = await fc.diskSizes();
  const rows = [['Chats', s.chats], ['Meine Dateien', s.dateien], ['ESP32-Werkzeuge', s.werkzeuge], ['Interner Cache', s.intern]];
  for (const [n, b] of rows) t.append(el('tr', {}, el('td', {}, n), el('td', {}, b ? fmtBytes(b) : '–')));
  t.append(el('tr', {}, el('td', {}, el('b', {}, 'Zusammen')), el('td', {}, el('b', {}, fmtBytes(rows.reduce((a, r) => a + (r[1] || 0), 0))))));
  if (d) $('#diskInfo').textContent = `Stick: ${fmtBytes(d.frei)} frei von ${fmtBytes(d.gesamt)}.`;
}
async function doBackup() {
  toast('Sicherung wird erstellt …', 8000);
  const r = await fc.backupCreate();
  if (r.canceled) { toast('Abgebrochen'); return; }
  if (!r.ok) { toast('✖ ' + (r.fehler || 'Sicherung fehlgeschlagen'), 5000); return; }
  toast(`✔ Gesichert: ${r.chats} Chats, ${fmtBytes(r.groesse)}` + (r.uebersprungen.length ? ` (${r.uebersprungen.length} sehr große Datei(en) übersprungen)` : ''), 5000);
  fc.backupShow(r.datei);
}
async function doRestore() {
  const r = await fc.backupRestore();
  if (r.canceled) return;
  if (!r.ok) { toast('✖ ' + (r.fehler || 'Einspielen fehlgeschlagen'), 5000); return; }
  toast(`✔ Eingespielt: ${r.chats} Chats, ${r.dateien} Dateien, ${r.notizen} Notizen neu`, 5000);
  loadChats();
}

async function refreshEsp32State() {
  const s = await fc.esp32Status();
  $('#esp32State').textContent = s.eingerichtet ? '✔ Eingerichtet (arduino-cli + ESP32-Paket auf dem Stick)' : s.arduinoCli ? 'Teilweise eingerichtet – ESP32-Paket fehlt noch' : 'Noch nicht eingerichtet (einmalig ca. 6 GB auf dem Stick, 5–30 Minuten)';
  $('#btnEsp32Setup').hidden = !!s.eingerichtet;
}

function renderTurboPresets() {
  const box = $('#turboPresets'); box.innerHTML = '';
  const cur = $('#turboUrl').value.trim().replace(/\/+$/, '');
  for (const p of TURBO_PRESETS) box.append(el('button', { class: cur === p.url ? 'on' : '', onclick: () => { $('#turboUrl').value = p.url; renderTurboPresets(); $('#turboKey').focus(); } }, p.name));
  const p = TURBO_PRESETS.find(x => x.url === cur);
  const link = $('#turboKeyLink');
  link.hidden = !p;
  if (p) { link.textContent = p.name + ': Schlüssel holen ↗'; link.onclick = () => fc.openExternal(p.keys); }
}
async function renderTurbo() {
  $('#turboEnabled').checked = !!(settings.turbo && settings.turbo.enabled);
  $('#turboOnText').textContent = $('#turboEnabled').checked ? 'an' : 'aus';
  $('#turboLimit').value = (settings.turbo && settings.turbo.limitUsd) ?? 5;
  $('#turboTask').value = (settings.turbo && settings.turbo.aufgabeUsd) ?? 2;
  const t = settings.turbo || {};
  $('#turboUrl').value = t.url || '';
  $('#turboKey').value = t.key || ''; $('#turboKey').type = 'password';
  $('#turboManual').value = (t.modelle || []).join('\n');
  $('#turboState').className = 'keystate';
  $('#turboState').textContent = t.url && t.key ? `Gespeichert: ${turboLabel()} (Schlüssel …${t.key.slice(-4)})` : 'Noch kein Anbieter eingetragen – oben einen Anbieter antippen, dann den Schlüssel einfügen.';
  renderTurboPresets();
  const s = await fc.turboStatus();
  $('#turboSpent').textContent = s.verbrauch.usd.toFixed(s.verbrauch.usd < 1 ? 4 : 2) + ' $';
  $('#turboCalls').textContent = `(${s.verbrauch.anfragen || 0} Anfragen im ${s.verbrauch.monat})`;
  const pt = el('table', { class: 'price-table' }, el('tr', {}, el('th', {}, 'Modell'), el('th', {}, 'Eingabe'), el('th', {}, 'Ausgabe')));
  for (const p of s.preise) pt.append(el('tr', {}, el('td', {}, p.muster.replace(/\\./g, '.').replace(/[()?!|\\]|\(\?!.*?\)/g, ' ').trim()), el('td', {}, p.input + ' $'), el('td', {}, p.output + ' $')));
  const pb = $('#turboPrices'); pb.innerHTML = ''; pb.append(pt, el('p', { class: 'muted small' }, 'Unbekannte Modelle werden vorsichtshalber mit 10 $ / 50 $ gerechnet.'));
}

async function renderMcp() {
  const r = await fc.mcpGet();
  $('#mcpText').value = r.text;
  $('#mcpSetting').checked = settings.mcpEnabled !== false;
  renderMcpStatus(r.status);
}
function renderMcpStatus(list) {
  const box = $('#mcpStatus');
  box.innerHTML = '';
  if (!list || !list.length) { box.append(el('p', { class: 'muted small' }, 'Kein MCP-Server aktiv. Trage unten einen ein (Einträge mit "disabled": true werden übersprungen).')); return; }
  for (const s of list) box.append(el('div', { class: 'mcp-row' },
    el('b', {}, s.name), el('span', { class: 'mcp-st ' + s.status }, s.status === 'verbunden' ? `✔ verbunden – ${s.tools.length} Werkzeuge` : s.status === 'fehler' ? '✖ ' + (s.error || 'Fehler') : '… verbinde'),
    s.tools.length ? el('div', { class: 'muted small' }, s.tools.join(', ')) : null));
}

async function renderMemory() {
  const mem = await fc.getMemory();
  const box = $('#memoryList');
  box.innerHTML = '';
  if (!mem.length) box.append(el('p', { class: 'muted' }, 'Noch nichts gespeichert.'));
  mem.forEach((m, i) => box.append(el('div', { class: 'mem-item' },
    el('span', { class: 'n' }, i + 1 + '.'), el('span', { class: 'tx' }, m.text), el('span', { class: 'dt' }, m.datum || ''),
    el('button', { title: 'Löschen', onclick: async () => { mem.splice(i, 1); await fc.saveMemory(mem); renderMemory(); } }, '✕'))));
}
