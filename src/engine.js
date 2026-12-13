// Herzstück: wählt Modelle aus, wechselt bei Limits automatisch und führt Werkzeuge aus.
const { netHint, setTurboEndpoint, setLocalEndpoint, rankList, PROVIDERS, listModels, streamChat, classifyError } = require('./providers');
const { buildToolDefs, ToolRunner } = require('./tools');
const { AGENT_PROMPT, DEV_PROMPT, isActive: agentActive, isTurbo, isLocalPower } = require('./agent');
const { TurboBudget, costUsd } = require('./turbo');

const MAX_TOOL_ROUNDS = 8;
const MAX_SCREEN_ROUNDS = 30;
const MAX_AGENT_ROUNDS = 40; // Arbeitsmodus: größere Aufgaben in vielen Schritten
// Lange Chats: ältere Nachrichten für die KI zusammenfassen (im Chat bleibt alles vollständig gespeichert und sichtbar)
const COMPACT_AT_CHARS = 48000;   // ab dieser Länge (≈ 14.000 Tokens) wird zusammengefasst
const KEEP_RECENT_CHARS = 16000;  // die letzten Nachrichten bleiben wörtlich
const KEEP_MIN_MSGS = 6;
const MAX_TURBO_ROUNDS = 80; // mit Turbo: auch größere Programmier-Projekte (Kosten bremst das Monatslimit) // Bildschirmsteuerung braucht viele kleine Schritte
const HEDGE_MS = Number(process.env.FC_HEDGE_MS) || 5000;      // kommt nach so vielen ms noch nichts, wird zusätzlich das nächste Modell gefragt
const MAX_PARALLEL = 3;     // höchstens so viele Modelle gleichzeitig
// Erfahrungswerte (Sekunden bis zum ersten Wort), bis eigene Messungen vorliegen – Stand Dezember 2026
const PROVIDER_SPEED_GUESS = { groq: 1, openrouter: 6, google: 15, nvidia: 45 };
// Abzug von der Güte für langsame Modelle: bis 8 s kein Abzug, danach 0,6 Punkte pro Sekunde, höchstens 20
const speedPenalty = sec => Math.min(20, Math.max(0, sec - 8) * 0.6);

// ---------- Nachtmodus ----------
const MAX_NIGHT_ROUNDS = 300;
const NACHT_PROMPT = '\n\nNACHTMODUS: Der Nutzer ist nicht da (z. B. nachts). Arbeite die Aufgabe komplett selbstständig ab – stelle KEINE Rückfragen, ' +
  'triff vernünftige Annahmen und notiere sie. Erlaubt sind Dateien und Befehle im Arbeitsordner auf dem Stick sowie Downloads auf den Stick. ' +
  'NICHT erlaubt (wird automatisch abgelehnt): Programme oder Fenster öffnen, Software fest installieren, fremde Ordner, gefährliche Befehle, ESP32 flashen, MCP-Werkzeuge, Bildschirmsteuerung. ' +
  'Plane mit „fortschritt“, teste deine Arbeit selbst (z. B. mit Python/Node/Syntaxprüfung) und behebe Fehler. ' +
  'Beende die Aufgabe mit einem kurzen MORGEN-BERICHT: Was ist fertig (mit Dateipfaden), was hat nicht geklappt, welche Entscheidungen muss der Nutzer treffen.';
const NACHT_ERLAUBT = new Set(['befehl', 'download']);
function nachtEntscheidung(nacht, req) {
  if (!req.danger && NACHT_ERLAUBT.has(req.kind)) { nacht.erlaubt++; return 'once'; }
  nacht.abgelehnt.push((req.title || req.kind) + (req.detail ? ': ' + String(req.detail).slice(0, 120) : ''));
  return 'deny';
}

// Werkzeug-Aufrufe, die ein Modell als Text geschrieben hat (<tool_call>{…}</tool_call> oder ```json {"name":…,"arguments":…}```)
function repairTextToolCalls(text, toolDefs) {
  const names = new Set((toolDefs || []).map(d => d.function.name));
  const calls = [];
  let rest = String(text);
  const take = (raw, whole) => {
    let j; try { j = JSON.parse(raw); } catch { return; }
    const name = j && (j.name || (j.function && j.function.name));
    let args = j && (j.arguments !== undefined ? j.arguments : j.parameters !== undefined ? j.parameters : j.function && j.function.arguments);
    if (!name || !names.has(name)) return;
    if (typeof args === 'string') { try { args = JSON.parse(args); } catch { return; } }
    calls.push({ id: 'txt_' + Date.now() + '_' + calls.length, name, arguments: JSON.stringify(args || {}) });
    rest = rest.replace(whole, '');
  };
  for (const m of String(text).matchAll(/<tool_call>\s*([\s\S]*?)\s*<\/tool_call>/g)) take(m[1], m[0]);
  if (!calls.length) for (const m of String(text).matchAll(/```(?:json)?\s*(\{[\s\S]*?\})\s*```/g)) take(m[1], m[0]);
  if (!calls.length) { const t = String(text).trim(); if (/^\{[\s\S]*\}$/.test(t)) take(t, t); }
  return { calls, rest: rest.trim() };
}

// Werkzeug-Verlauf in normalen Text umwandeln (für Modelle, die trotz Hinweis nicht aufhören, Werkzeuge aufzurufen)
function flattenTools(convo) {
  const out = [];
  for (const m of convo) {
    if (m.role === 'tool') out.push({ role: 'user', content: `Ergebnis von „${m.name || 'Werkzeug'}“: ${String(m.content).slice(0, 6000)}` });
    else if (m.role === 'assistant' && m.tool_calls && m.tool_calls.length) out.push({ role: 'assistant', content: (m.content ? m.content + '\n' : '') + m.tool_calls.map(t => `(Werkzeug „${t.function && t.function.name}“ aufgerufen)`).join('\n') });
    else out.push(m);
  }
  // aufeinanderfolgende gleiche Rollen zusammenfassen (manche Anbieter verlangen Wechsel)
  const merged = [];
  for (const m of out) {
    const last = merged[merged.length - 1];
    if (last && last.role === m.role && m.role !== 'system' && typeof last.content === 'string' && typeof m.content === 'string') last.content += '\n\n' + m.content;
    else merged.push({ ...m });
  }
  return merged;
}

class Engine {
  constructor(store, { fetchImpl } = {}) {
    this.store = store;
    this.tools = new ToolRunner(store, { fetchImpl });
    this.budget = new TurboBudget(store);
    this.permit = null; // (chatId, anfrage) => Promise<'once'|'chat'|'deny'> – wird von main.js gesetzt
    this.mcp = null;
    this.esp32 = null;
    this.toPdf = null;       // (html) => Buffer – von main.js gesetzt
    this.screen = null;
    this.renderPng = null; this.renderBgra = null; this.openPath = null; this.reminders = null; this.homeDir = null; // ebenfalls aus main.js
    // Bild laden (main.js ersetzt das durch eine verkleinernde Version); liefert { mime, base64 }
    this.imageLoader = abs => ({ mime: /\.png$/i.test(abs) ? 'image/png' : /\.webp$/i.test(abs) ? 'image/webp' : 'image/jpeg', base64: require('fs').readFileSync(abs).toString('base64') });
    this.fetchImpl = fetchImpl || ((...a) => fetch(...a));
    this.modelPause = {};    // "provider:model" -> Zeitstempel
    this.providerPause = {}; // provider -> Zeitstempel
    this.noTools = new Set();
    this.lastGood = null;
    this.catalog = Object.fromEntries(Object.entries(store.getModelCache().models || {}).map(([p, l]) => [p, rankList(l)]));
    this.running = new Map(); // chatId -> AbortController
  }

  // Adresse für „Lokal“: über den WireGuard-Tunnel (von unterwegs) oder direkt
  // Tunnel nur nutzen, wenn der PC nicht direkt erreichbar ist (zu Hause im gleichen Netz geht es direkt – und schneller)
  localUrl(s) { const wg = (s.lokal || {}).wg || {}; return wg.an && !this.lokalDirekt && this.tunnel && this.tunnel.status === 'läuft' ? this.tunnel.url() : s.lokal.url; }
  async pruefeLokalDirekt(s) {
    const wg = (s.lokal || {}).wg || {};
    if (!(s.lokal || {}).enabled || !wg.an) { this.lokalDirekt = false; return; }
    let ok = false;
    try { const r = await this.fetchImpl(String(s.lokal.url).replace(/\/v1\/?$/i, '') + '/api/version', { signal: AbortSignal.timeout(2500) }); ok = r.ok; } catch {}
    this.lokalDirekt = ok;
  }
  // Schlüssel je Anbieter (lokal: eigener, optionaler Schlüssel)
  keyFor(settings, p) { return p === 'lokal' ? (settings.lokal.key || '') : p === 'turbo' ? ((settings.turbo || {}).key || '') : settings.keys[p]; }
  usable(settings, p) {
    if (p === 'lokal') return !!settings.lokal.enabled;
    if (p === 'turbo') { const t = settings.turbo || {}; return !!(t.enabled && t.url && t.key); }
    return !!settings.keys[p];
  }

  // Modelllisten aller Anbieter mit Schlüssel laden (6 h Cache).
  async refreshModels(force = false) {
    const s = this.store.getSettings();
    await this.pruefeLokalDirekt(s);
    setLocalEndpoint(this.localUrl(s));
    setTurboEndpoint((s.turbo || {}).url);
    const cache = this.store.getModelCache();
    const fresh = Date.now() - (cache.ts || 0) < 6 * 3600e3;
    const result = { models: {}, errors: {} };
    // Alle Anbieter gleichzeitig abfragen – ein langsamer oder hängender Anbieter hält die anderen nicht auf
    await Promise.all(Object.keys(PROVIDERS).map(async p => {
      const key = this.keyFor(s, p);
      if (!this.usable(s, p) || (PROVIDERS[p].turbo && !(s.turbo && s.turbo.enabled))) { result.models[p] = []; return; }
      if (p === 'lokal') { // lokal immer frisch abfragen (läuft evtl. gerade nicht)
        try { result.models[p] = await listModels(p, key, this.fetchImpl); } catch (e) { result.errors[p] = 'nicht erreichbar (' + PROVIDERS.lokal.base + ')'; result.models[p] = []; }
        return;
      }
      if (!force && fresh && cache.models && cache.models[p] && cache.models[p].length) { result.models[p] = rankList(cache.models[p]); return; }
      try { result.models[p] = await listModels(p, key, this.fetchImpl); }
      catch (e) { result.errors[p] = e.message; result.models[p] = (cache.models && cache.models[p]) || []; }
    }));
    result.models = Object.fromEntries(Object.keys(PROVIDERS).map(p => [p, result.models[p] || []]));
    this.catalog = result.models;
    this.store.saveModelCache({ ts: Date.now(), models: result.models });
    return result;
  }

  // Reihenfolge der Kandidaten für die Automatik.
  candidates(settings) {
    const now = Date.now();
    if (settings.fixedModel) {
      const [provider, ...rest] = settings.fixedModel.split(':');
      const model = rest.join(':');
      const info = (this.catalog[provider] || []).find(m => m.id === model) || { tools: true };
      return [{ provider, model, tools: info.tools !== false, vision: info.vision !== false, fixed: true }];
    }
    const stats = this.store.getStats();
    const reliability = k => { const st = stats[k]; if (!st || st.ok + st.fail < 3) return 0.6; return st.ok / (st.ok + st.fail); };
    let list = [];
    for (const p of settings.providerOrder) {
      if (!PROVIDERS[p] || PROVIDERS[p].turbo) continue; // Turbo (bezahlt) nie automatisch
      if (settings.providerEnabled[p] === false || !this.usable(settings, p)) continue;
      if ((this.providerPause[p] || 0) > now) continue;
      for (const m of (this.catalog[p] || [])) {
        const k = `${p}:${m.id}`;
        if (settings.disabledModels.includes(k) || (this.modelPause[k] || 0) > now) continue;
        const speed = this.speedOf(k, p, stats);
        list.push({
          provider: p, model: m.id, tools: m.tools !== false && !this.noTools.has(k), vision: !!m.vision,
          score: m.score || 0, eff: (m.score || 0) - speedPenalty(speed) - (p === 'lokal' ? 100 : 0), speed, // lokal = Notnagel
          fav: settings.favoriteModels.includes(k), weak: reliability(k) < 0.3, pIdx: settings.providerOrder.indexOf(p)
        });
      }
    }
    // Sortierung: ★-Favoriten zuerst, dann nach Güte – abzüglich eines Abzugs für langsame Modelle
    // (gemessene Wartezeit bis zum ersten Wort). Oft scheiternde Modelle rutschen nach hinten.
    const byQuality = settings.sortMode !== 'provider';
    list.sort((a, b) =>
      (b.fav - a.fav) ||
      (a.weak - b.weak) ||
      (settings.toolsEnabled ? (b.tools === true) - (a.tools === true) : 0) ||
      (byQuality ? (b.eff - a.eff) || (a.pIdx - b.pIdx) : (a.pIdx - b.pIdx) || (b.eff - a.eff)));
    return list;
  }

  systemPrompt(settings) {
    const mem = this.store.getMemory();
    const now = new Date();
    const today = now.toLocaleDateString('de-DE', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
    const iso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}T${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    let sp = settings.systemPrompt + `\n\nHeute ist ${today}, ${now.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })} Uhr (${iso}).`;
    const ext = { buero: true, alltag: true, modding: false, ...(settings.erweiterungen || {}) };
    if (settings.toolsEnabled) {
      sp += '\n\nDu hast Werkzeuge: Dateien/Programme erstellen, Word- und Excel-Dateien erstellen, Dateien auflisten und lesen, Notizen merken und vergessen.';
      if (settings.webSearch !== false) sp += ' Außerdem kannst du im Internet suchen („web_suche“) und Webseiten lesen („webseite_lesen“) – nutze das für alles Aktuelle oder wenn du dir unsicher bist, und nenne die Quellen (Adressen) in deiner Antwort. Bei einfachen Fragen reichen 1–2 gezielte Suchen – danach sofort antworten, nicht immer neue Varianten derselben Suche probieren.';
      if (settings.pcControl === 'ask') sp += ' Du kannst auf dem PC des Nutzers Befehle ausführen („befehl_ausfuehren“) und Programme/Dateien/Adressen öffnen („programm_oeffnen“); der Nutzer gibt jede Aktion frei. Lehnt er ab, respektiere das.';
      sp += ' Briefe (Kündigung, Anfrage, Widerspruch …) immer mit „brief_erstellen“ (DIN 5008, Absender kommt automatisch). PDFs mit „pdf_erstellen“. Angehängte Dateien des Nutzers stehen direkt in seiner Nachricht (📎); Bilder siehst du direkt.';
      sp += ' Für Bastelprojekte: Verdrahtungspläne immer mit „schaltplan_erstellen“ zeichnen (nicht selbst als Bild/SVG). Kleine Webseiten/Tools als vollständige HTML-Datei mit „datei_erstellen“ anlegen (alles in einer Datei).';
      if (settings.esp32Tools !== false) sp += ' ESP32: Code mit „esp32_programmieren“ kompilieren und hochladen (bei Fehlern Code korrigieren und erneut versuchen), mit „esp32_ports“ Boards finden und mit „serieller_monitor“ die Ausgabe prüfen. Verwende Serial.begin(115200).';
      if (ext.buero) sp += ' Büro: PowerPoint mit „powerpoint_erstellen“; vorhandene Word-/Excel-Dateien (auch Anhänge) mit „word_bearbeiten“/„excel_bearbeiten“ ändern – das erzeugt eine Kopie, das Original bleibt; E-Mails mit „email_entwurf“ (öffnet einen Entwurf im Mailprogramm, der Nutzer sendet selbst – du sendest nie); Termine mit „termin_erstellen“ (.ics); Word/Excel zu PDF mit „pdf_aus_office“; QR-Codes mit „qr_code_erstellen“; Excel-Diagramme über den Parameter „diagramm“.';
      if (ext.alltag) sp += ' Alltag: Erinnerungen mit „erinnerung_stellen“. Für JEDE Rechnung, Prozentrechnung, Einheiten-Umrechnung oder Elektronik-Formel (Vorwiderstand, Spannungsteiler, Ohm …) das Werkzeug „rechnen“ benutzen statt selbst zu rechnen. Bei Fotos mit Text (Brief, Typenschild, Bon) den Text genau ablesen.';
      if (agentActive(settings)) sp += AGENT_PROMPT;
      if (isTurbo(settings)) sp += DEV_PROMPT;
      if (ext.bildschirm) sp += ' 🧪 Bildschirmsteuerung (Experiment): Du kannst den Bildschirm ansehen („bildschirm_ansehen“) und Maus/Tastatur bedienen („maus_klicken“, „text_tippen“, „taste_druecken“, „scrollen“). Arbeite in kleinen Schritten: Bildschirmfoto → eine Aktion → wieder Bildschirmfoto zur Kontrolle. Klicke auf die MITTE des Ziels. Nutze das nur, wenn der Nutzer es ausdrücklich will und es kein passendes anderes Werkzeug gibt. Tippe NIE Passwörter, PINs oder Zahlungsdaten, bestätige keine Käufe, Überweisungen oder Löschungen – das macht der Nutzer selbst.';
      if (ext.modding) sp += ' Modding: Minecraft-Bedrock-Add-ons mit „minecraft_addon_erstellen“ (Manifeste/UUIDs macht das Werkzeug), Mods für den Landwirtschafts-Simulator 25 mit „ls_mod_erstellen“ (modDesc.xml macht das Werkzeug, du schreibst nur Lua).';
      if (this.mcp && this.mcp.toolDefs().length) sp += ' Zusätzlich stehen MCP-Werkzeuge (Namen beginnen mit „mcp_“) zur Verfügung.';
      sp += ' Erstellte Dateien landen im Dateien-Ordner von FreeChat; nenne nach dem Erstellen kurz den Dateinamen. ' +
        'WICHTIG: Behaupte nie, etwas erstellt, gesucht, ausgeführt, gespeichert oder gemerkt zu haben, ohne das passende Werkzeug wirklich aufgerufen zu haben. Sage nie, du könntest nicht im Internet suchen, wenn „web_suche“ verfügbar ist. ' +
        'Sagt der Nutzer „merk dir …“, rufe das Werkzeug „merken“ auf; sagt er „vergiss …“, rufe „vergessen“ auf.';
    }
    if (mem.length) {
      sp += '\n\nGedächtnis (dauerhafte Notizen des Nutzers, nummeriert):\n' + mem.map((m, i) => `${i + 1}. ${m.text}`).join('\n');
    }
    if (settings.sprache === 'en') sp += '\n\nLANGUAGE: The user has set FreeChat to English. Always answer in English unless the user clearly writes in another language. Tool names and tool parameters stay as they are (German); file names, documents and letters you create should be in English unless the user asks otherwise.';
    return sp;
  }

  // Verlauf für das Modell: Werkzeug-Details früherer Antworten werden als kurze Notiz angehängt.
  // Zeichen einer Nachricht, wie sie an die KI geht (grob)
  msgChars(m) {
    let n = (m.content || '').length;
    for (const t of m.tools || []) n += 150;
    for (const a of m.anhaenge || []) if (a.art === 'text') n += 120;
    return n;
  }

  // Ältere Nachrichten zusammenfassen, wenn der Chat zu lang wird. Nichts geht verloren: der Chat bleibt komplett gespeichert.
  async compactIfNeeded(chat, settings, emit, signal) {
    const msgs = chat.messages;
    const z = chat.zusammenfassung || null;
    const start = z ? z.bis : 0;
    let total = 0;
    for (let i = start; i < msgs.length; i++) total += this.msgChars(msgs[i]);
    if (total < COMPACT_AT_CHARS) return false;
    // Schnittpunkt: die letzten Nachrichten (mind. KEEP_MIN_MSGS bzw. KEEP_RECENT_CHARS) bleiben wörtlich; Schnitt immer vor einer Nutzer-Nachricht
    let keep = 0, cut = msgs.length;
    for (let i = msgs.length - 1; i > start; i--) {
      keep += this.msgChars(msgs[i]);
      cut = i;
      if (msgs.length - i >= KEEP_MIN_MSGS && keep >= KEEP_RECENT_CHARS) break;
    }
    while (cut > start && msgs[cut] && msgs[cut].role !== 'user') cut--;
    if (cut <= start) return false;
    emit({ type: 'tool-start', name: 'zusammenfassen' });
    const transcript = msgs.slice(start, cut).map(m => {
      const who = m.role === 'user' ? 'Nutzer' : 'FreeChat';
      let t = (m.content || (m.error ? '(Fehler: ' + m.error + ')' : '')).slice(0, 4000);
      const files = (m.tools || []).filter(x => x.result && x.result.datei).map(x => x.result.datei);
      if (files.length) t += `\n(erstellte Dateien: ${files.join(', ')})`;
      for (const a of m.anhaenge || []) t += `\n(Anhang: ${a.name}${a.datei ? ' → ' + a.datei : ''})`;
      return `${who}: ${t}`;
    }).join('\n\n').slice(-90000);
    const prompt = [
      { role: 'system', content: 'Du fasst den bisherigen Verlauf eines Chats für eine KI zusammen, damit sie das Gespräch nahtlos fortsetzen kann. Schreibe auf ' + (settings.sprache === 'en' ? 'Englisch' : 'Deutsch') + ', sachlich, in Stichpunkten, höchstens etwa 450 Wörter. Behalte: Ziele und Aufgaben des Nutzers, getroffene Entscheidungen, wichtige Fakten, Zahlen, Namen, Dateinamen und Pfade, Vorlieben des Nutzers, offene Punkte und den letzten Stand. Erfinde nichts. Keine Einleitung, nur die Zusammenfassung.' },
      { role: 'user', content: (z && z.text ? 'Bisherige Zusammenfassung (älterer Teil):\n' + z.text + '\n\n' : '') + 'Neuer Verlaufsteil:\n\n' + transcript }
    ];
    // Kostenlose Modelle nehmen (auch wenn gerade Turbo gewählt ist), der Reihe nach
    const cands = this.candidates({ ...settings, fixedModel: '' }).filter(c => this.usable(settings, c.provider) && c.provider !== 'lokal').slice(0, 5);
    let text = '', used = null;
    for (const c of cands) {
      if (signal && signal.aborted) break;
      try {
        const r = await streamChat({ provider: c.provider, model: c.model, key: this.keyFor(settings, c.provider), messages: prompt, temperature: 0.2, signal, firstTokenTimeoutSec: Math.min(45, Number(settings.firstTokenTimeoutSec) || 45), fetchImpl: this.fetchImpl, onDelta: () => {} });
        text = String(r.content || '').trim();
        if (text.length > 40) { used = `${c.provider}:${c.model}`; break; }
      } catch { /* nächstes Modell */ }
    }
    if (!used) text = (z && z.text ? z.text + '\n' : '') + '- (Ältere Nachrichten wurden ausgelassen, weil gerade keine Zusammenfassung möglich war. Sie stehen weiter im Chat.)';
    chat.zusammenfassung = { text, bis: cut, datum: Date.now(), modell: used, anzahl: cut };
    this.store.saveChat(chat, { keepUpdated: true });
    emit({ type: 'compact', bis: cut, ok: !!used });
    return true;
  }

  history(chat, settings) {
    const z = chat.zusammenfassung;
    const msgs = [{ role: 'system', content: this.systemPrompt(settings) + (z && z.text ? `\n\nZUSAMMENFASSUNG DES BISHERIGEN GESPRÄCHS (die ${z.bis} ältesten Nachrichten; der Nutzer sieht sie weiterhin vollständig im Chat):\n${z.text}` : '') }];
    const userIdx = chat.messages.map((m, i) => (m.role === 'user' ? i : -1)).filter(i => i >= 0);
    const lastUser = userIdx[userIdx.length - 1];
    const recentUsers = new Set(userIdx.slice(-2));
    const path = require('path');
    for (const [i, m] of chat.messages.entries()) {
      if (z && i < z.bis) continue; // steckt in der Zusammenfassung
      if (m.role === 'user') {
        const atts = m.anhaenge || [];
        let text = m.content || '';
        for (const a of atts) {
          if (a.art === 'text') {
            text += recentUsers.has(i)
              ? `\n\n📎 Anhang „${a.name}“ (gespeichert als ${a.datei}${a.seiten ? ', ' + a.seiten + ' Seiten' : ''}):\n\"\"\"\n${a.text}\n\"\"\"`
              : `\n\n📎 (früherer Anhang „${a.name}“ – Inhalt bei Bedarf mit datei_lesen „${a.datei}“ abrufen)`;
          } else if (a.art === 'bild') {
            if (i !== lastUser) text += `\n\n🖼 (früher gesendetes Bild „${a.name}“)`;
          } else text += `\n\n📎 Anhang „${a.name}“ (${a.hinweis || 'nicht lesbar'})`;
        }
        const imgs = i === lastUser ? atts.filter(a => a.art === 'bild') : [];
        if (imgs.length) {
          const parts = [{ type: 'text', text: text || 'Was siehst du auf dem Bild?' }];
          for (const a of imgs) {
            try {
              const { mime, base64 } = this.imageLoader(path.join(this.store.filesDir, a.datei));
              parts.push({ type: 'image_url', image_url: { url: `data:${mime};base64,${base64}` } });
            } catch { parts[0].text += `\n\n(Bild „${a.name}“ konnte nicht geladen werden)`; }
          }
          msgs.push({ role: 'user', content: parts });
        } else msgs.push({ role: 'user', content: text });
        continue;
      }
      else if (m.role === 'assistant' && (!m.error || (m.tools || []).length)) {
        let c = m.content || '';
        const files = (m.tools || []).filter(t => t.result && t.result.datei).map(t => t.result.datei);
        if (files.length) c += `\n\n(Mit Werkzeug erstellt: ${[...new Set(files)].join(', ')})`;
        const plan = [...(m.tools || [])].reverse().find(t => t.name === 'fortschritt' && t.result && Array.isArray(t.result.schritte));
        if (plan) c += '\n\n(Letzter Stand des Plans: ' + plan.result.schritte.map(s => (s.erledigt ? '[x] ' : '[ ] ') + s.text).join('; ') + ')';
        if ((m.tools || []).length) c += `\n(${m.tools.length} Werkzeug-Schritte ausgeführt: ${[...new Set(m.tools.map(t => t.name))].join(', ')})`;
        if (m.error || m.stopped) c += `\n(Diese Antwort wurde unterbrochen${m.error ? ': ' + String(m.error).slice(0, 120) : ' (vom Nutzer gestoppt)'})`;
        if (c.trim()) msgs.push({ role: 'assistant', content: c });
      }
    }
    return msgs;
  }

  // Gemessene Sekunden bis zum ersten Wort; ohne Messung ein Erfahrungswert je Anbieter.
  speedOf(k, p, stats) {
    const st = (stats || this.store.getStats())[k];
    if (st && st.ok >= 1 && st.first) return st.first / 1000;
    return PROVIDER_SPEED_GUESS[p] ?? 10;
  }

  record(key, ok, ms, firstMs) {
    const st = this.store.getStats();
    const e = st[key] || { ok: 0, fail: 0, ms: 0 };
    if (ok) {
      e.ms = Math.round((e.ms * e.ok + ms) / (e.ok + 1));
      // Zeit bis zum ersten Wort: gleitender Mittelwert, neuere Messungen zählen stärker
      if (firstMs) e.first = e.first ? Math.round(e.first * 0.6 + firstMs * 0.4) : firstMs;
      e.ok++;
    } else e.fail++;
    e.last = Date.now();
    st[key] = e;
    this.store.saveStats(st);
  }

  stop(chatId) { const c = this.running.get(chatId); if (c) c.abort(); }

  // Eine Antwort erzeugen. emit(event) schickt Fortschritt an die Oberfläche.
  async respond(chatId, emit, opts = {}) {
    let settings = this.store.getSettings();
    // Auftrag / Nachtmodus: bestimmtes lokales Modell mit Turbo-Rechten für genau diesen Lauf
    if (opts.fixedModel) settings = { ...settings, fixedModel: opts.fixedModel, lokal: { ...settings.lokal, enabled: true, wieTurbo: true } };
    const chat = this.store.getChat(chatId);
    if (!chat) throw new Error('Chat nicht gefunden');
    setLocalEndpoint(this.localUrl(settings));
    setTurboEndpoint((settings.turbo || {}).url);
    if (!Object.values(settings.keys).some(Boolean) && !settings.lokal.enabled) {
      return this.finish(chat, { role: 'assistant', content: '', error: 'Noch kein API-Schlüssel eingetragen. Öffne die Einstellungen (Zahnrad unten links) und trage mindestens einen Schlüssel ein – oder importiere ihn aus deiner Schlüssel-Datei.' }, emit);
    }
    if (!Object.values(this.catalog).some(l => l && l.length)) {
      try { await this.refreshModels(); } catch {}
    }

    // Turbo (bezahlt): nur wenn eingeschaltet, Schlüssel vorhanden und Monatslimit nicht erreicht
    const fixedProvider = settings.fixedModel ? settings.fixedModel.split(':')[0] : null;
    if (fixedProvider && PROVIDERS[fixedProvider] && PROVIDERS[fixedProvider].turbo) {
      const t = settings.turbo || {};
      const spent = this.budget.read().usd;
      let err = null;
      if (!t.enabled) err = 'Turbo ist ausgeschaltet. Unter Einstellungen → Turbo einschalten oder unten wieder „Automatisch“ wählen.';
      else if (!t.url || !this.keyFor(settings, fixedProvider)) err = 'Für Turbo sind Adresse oder Schlüssel noch nicht eingetragen (Einstellungen → Turbo).';
      else if (spent >= (Number(t.limitUsd) || 0)) err = `Turbo-Monatslimit erreicht (${spent.toFixed(2)} $ von ${Number(t.limitUsd || 0).toFixed(2)} $). Limit unter Einstellungen → Turbo erhöhen oder unten „Automatisch“ (kostenlos) wählen.`;
      if (err) return this.finish(chat, { role: 'assistant', content: '', error: err }, emit);
    }

    const ctrl = new AbortController();
    this.running.set(chatId, ctrl);
    try { await this.compactIfNeeded(chat, settings, emit, ctrl.signal); } catch {}
    const convo = this.history(chat, settings);
    // Nachtmodus (nur lokal mit Turbo-Rechten): selbstständig ohne Rückfragen, sichere Schritte werden automatisch erlaubt
    const nacht = opts.nacht && isLocalPower(settings) ? { abgelehnt: [], erlaubt: 0 } : null;
    if (nacht) { (this._nacht = this._nacht || new Map()).set(chatId, nacht); }
    if (nacht && convo[0] && convo[0].role === 'system') convo[0] = { ...convo[0], content: convo[0].content + NACHT_PROMPT };
    let cands = this.candidates(settings);
    if (opts.excludeModel) cands = cands.filter(c => `${c.provider}:${c.model}` !== opts.excludeModel).concat(cands.filter(c => `${c.provider}:${c.model}` === opts.excludeModel));

    const msg = { role: 'assistant', content: '', reasoning: '', model: null, provider: null, switches: [], tools: [], ms: 0 };
    // Bilder dabei? Dann nur Modelle mit Bilderkennung
    const lastMsg = convo[convo.length - 1];
    if (lastMsg && Array.isArray(lastMsg.content) && lastMsg.content.some(p => p.type === 'image_url')) {
      const vis = cands.filter(c => c.vision);
      if (!vis.length) {
        msg.error = 'Gerade ist kein kostenloses Modell mit Bilderkennung verfügbar. Am besten klappt das mit einem Google-AI-Studio-Schlüssel (Gemini) – evtl. ist dort das Tageslimit erreicht.';
        return this.finish(chat, msg, emit);
      }
      cands = vis;
    }
    const t0 = Date.now();

    try {
      if (!cands.length) {
        msg.error = 'Gerade ist kein Modell verfügbar (alle pausiert oder keine Modelle geladen). Prüfe die Schlüssel in den Einstellungen oder versuche es in einer Minute erneut.';
        return this.finish(chat, msg, emit);
      }
      // Text der aktuellen Bitte (für die Werkzeug-Auswahl bei lokalen Modellen und den Erinnerungszettel)
      const lastUserMsg = [...chat.messages].reverse().find(m => m.role === 'user');
      const goal = lastUserMsg ? String(lastUserMsg.content || '').slice(0, 600) : '';
      const lokalFixed = !!(settings.fixedModel && settings.fixedModel.startsWith('lokal:'));
      const ctx = { t0, netFail: new Set(), cands, ci: 0, attempts: 0, toolDefs: buildToolDefs(settings, this.mcp, { text: goal }), lokalFixed, goal, lokalUrl: opts.lokalUrl || null };
      const maxRounds = nacht ? MAX_NIGHT_ROUNDS : isTurbo(settings) ? MAX_TURBO_ROUNDS : agentActive(settings) ? MAX_AGENT_ROUNDS : settings.erweiterungen && settings.erweiterungen.bildschirm ? MAX_SCREEN_ROUNDS : MAX_TOOL_ROUNDS;
      const brakeStep = Number((settings.turbo || {}).aufgabeUsd);
      let nextBrake = brakeStep > 0 ? brakeStep : Infinity;
      for (let round = 0; round < maxRounds; round++) {
        const roundStart = msg.content;
        // Platz sparen: alle 8 Runden lange, ältere Werkzeug-Ergebnisse kürzen (die letzten 4 bleiben vollständig).
        // Nur in Abständen, damit der Prompt-Cache dazwischen stabil bleibt.
        // Lokale Modelle haben ein kleineres Gedächtnis: schon alle 4 Runden kürzen, die letzten 3 bleiben vollständig
        const trimEvery = lokalFixed ? 4 : 8, keepLast = lokalFixed ? 3 : 4;
        if (round > 0 && round % trimEvery === 0) {
          const toolMsgs = convo.filter(m => m.role === 'tool');
          for (const m of toolMsgs.slice(0, -keepLast)) if (typeof m.content === 'string' && m.content.length > 2500) m.content = m.content.slice(0, 1200) + ' …(ältere Ausgabe gekürzt – bei Bedarf Datei erneut lesen)';
        }
        // Letzte erlaubte Runde (oder Suche ausgereizt): keine Werkzeuge mehr, das Modell muss jetzt antworten
        if ((round === maxRounds - 1 || ctx.searchDone) && !ctx.finalAnswer) {
          ctx.finalAnswer = true;
          convo.push({ role: 'user', content: '(Hinweis von FreeChat: Du hast genug Informationen gesammelt. Benutze jetzt KEINE Werkzeuge mehr, sondern beantworte die ursprüngliche Frage direkt und vollständig mit dem, was du bisher herausgefunden hast. Nenne die wichtigsten Quellen.)' });
        }
        ctx.reminder = null;
        if (lokalFixed && round > 0 && !ctx.finalAnswer) {
          const plan = [...msg.tools].reverse().find(t => t.name === 'fortschritt' && t.result && Array.isArray(t.result.schritte));
          const done = msg.tools.slice(-6).map(t => t.name + (t.result && t.result.ok === false ? ' (Fehler)' : '')).join(', ');
          ctx.reminder = '(Erinnerungszettel von FreeChat – nicht beantworten, nur beachten)\nZIEL: ' + goal +
            (plan ? '\nPLAN: ' + plan.result.schritte.map(s => (s.erledigt ? '[x] ' : '[ ] ') + s.text).join(' | ') : '') +
            '\nBISHER ' + msg.tools.length + ' Schritte, zuletzt: ' + done +
            '\nMach mit dem NÄCHSTEN sinnvollen Schritt weiter. Wiederhole keine erfolgreichen Schritte. Wenn das Ziel erreicht ist: kurz zusammenfassen und KEINE Werkzeuge mehr aufrufen.';
        }
        const out = await this.race({ ctx, convo, settings, msg, emit, roundStart, userSignal: ctrl.signal });
        if (out.user) {
          const partial = out.partial || '';
          msg.content = roundStart + (roundStart && partial ? '\n\n' : '') + partial;
          msg.stopped = true;
          return this.finish(chat, msg, emit);
        }
        if (out.error) { msg.error = out.error; return this.finish(chat, msg, emit); }
        const result = out.result, usedProvider = out.c.provider;
        if (PROVIDERS[usedProvider].turbo && result.toolCalls.length && this.budget.read().usd >= Number((settings.turbo || {}).limitUsd || 0)) {
          msg.content = (msg.content ? msg.content + '\n\n' : '') + (result.content || '') + '\n\n_(Turbo-Monatslimit erreicht – weitere Schritte abgebrochen.)_';
          msg.ms = Date.now() - t0;
          return this.finish(chat, msg, emit);
        }
        ctx.cands.splice(ctx.ci, 0, out.c); // in der nächsten Werkzeug-Runde zuerst wieder den Gewinner fragen
        ctx.attempts = 0; // Wechsel-Zähler gilt pro Runde (sonst bricht eine lange Aufgabe nach 12 Runden ab)
        msg.model = out.c.model; msg.provider = out.c.provider;

        // Text dieser Runde übernehmen
        // Kleine Modelle schreiben Werkzeug-Aufrufe manchmal als Text – erkennen und trotzdem ausführen
        if (!result.toolCalls.length && result.content && settings.toolsEnabled && !ctx.finalAnswer) {
          const rep = repairTextToolCalls(result.content, ctx.toolDefs);
          if (rep.calls.length) { result.toolCalls = rep.calls; result.content = rep.rest; }
        }
        if (result.content) msg.content = roundStart + (roundStart ? '\n\n' : '') + result.content;
        if (!result.toolCalls.length) break;
        if (ctx.finalAnswer) {
          // Modell will trotz Hinweis weiter Werkzeuge benutzen: einmal ganz ohne Werkzeuge nachfragen
          if (!result.content && !ctx.stripTools) { ctx.stripTools = true; round--; continue; }
          break;
        }

        if (ctrl.signal.aborted) { msg.stopped = true; msg.ms = Date.now() - t0; return this.finish(chat, msg, emit); }
        // Kostenbremse pro Aufgabe: ab dem eingestellten Betrag nachfragen, bevor weitergearbeitet wird
        if (msg.turbo && (msg.kosten || 0) >= nextBrake) {
          const k = (msg.kosten || 0).toFixed(2).replace('.', ',');
          const ans = this.permit ? await this.permit(chatId, { kind: 'kosten', title: `Weiterarbeiten? Diese Aufgabe hat bisher ca. ${k} $ gekostet`, purpose: `Kostenbremse: Alle ${String(brakeStep).replace('.', ',')} $ fragt FreeChat nach (Einstellungen → Turbo).`, detail: `Bisher ${msg.tools.length} Schritte erledigt. Weitere Schritte kosten weiter Geld.`, labels: { once: `Weiter (bis +${String(brakeStep).replace('.', ',')} $)`, chat: 'Ohne Bremse zu Ende machen', deny: 'Anhalten' } }, ctrl.signal) : 'deny';
          if (ans === 'deny') {
            msg.content = (msg.content ? msg.content + '\n\n' : '') + `_(Angehalten von der Kostenbremse bei ca. ${k} $. Mit „Weitermachen“ geht es ab hier weiter.)_`;
            msg.stopped = true; msg.ms = Date.now() - t0;
            return this.finish(chat, msg, emit);
          }
          nextBrake = ans === 'chat' ? Infinity : (msg.kosten || 0) + brakeStep;
        }
        // Werkzeuge ausführen
        const pendingImages = [];
        convo.push({ role: 'assistant', content: result.content || null, _geminiParts: usedProvider === 'google' ? result.geminiParts : undefined, tool_calls: result.toolCalls.map(tc => ({ id: tc.id, type: 'function', function: { name: tc.name, arguments: tc.arguments || '{}' } })) });
        for (const tc of result.toolCalls) {
          if (ctrl.signal.aborted) { msg.stopped = true; msg.ms = Date.now() - t0; return this.finish(chat, msg, emit); }
          let detail = '';
          try { const a = JSON.parse(tc.arguments || '{}'); detail = String(a.befehl || a.dateiname || a.datei || a.pfad || a.url || a.programm || a.suchbegriff || a.anfrage || '').replace(/\s+/g, ' ').slice(0, 90); } catch {}
          emit({ type: 'tool-start', name: tc.name, detail });
          // Abgeschnittener Werkzeug-Aufruf (Ausgabe zu lang): nicht mit halben Daten ausführen, sondern dem Modell sagen, wie es weitergeht
          let badArgs = false; try { JSON.parse(tc.arguments || '{}'); } catch { badArgs = true; }
          // Gleicher Aufruf zum dritten Mal hintereinander? Dann steckt das Modell fest → Hinweis statt Ausführung
          const sig = tc.name + '|' + (tc.arguments || '');
          ctx.lastSigs = (ctx.lastSigs || []).concat(sig).slice(-3);
          const stuck = ctx.lastSigs.length === 3 && ctx.lastSigs.every(x => x === sig);
          const res = stuck ? { ok: false, fehler: 'Du hast genau diesen Schritt jetzt dreimal hintereinander mit denselben Angaben aufgerufen – du steckst fest. Probiere einen ANDEREN Weg, ändere die Angaben, oder antworte dem Nutzer mit dem bisherigen Stand und frage nach.' } : (badArgs || tc.truncated) ? { ok: false, fehler: 'Dein Werkzeug-Aufruf war zu lang und wurde abgeschnitten – nichts wurde ausgeführt. Teile große Dateien auf: erst einen Teil mit datei_erstellen anlegen, dann den Rest stückweise mit datei_bearbeiten (oder in mehrere Dateien) ergänzen.' } : await this.tools.run(tc.name, tc.arguments, {
            signal: ctrl.signal,
            chatId, settings, mcp: this.mcp, esp32: this.esp32, screen: this.screen, toPdf: this.toPdf, renderPng: this.renderPng, renderBgra: this.renderBgra, openPath: this.openPath, reminders: this.reminders, homeDir: this.homeDir,
            progress: text => emit({ type: 'tool-progress', name: tc.name, text }),
            permit: nacht ? async req => nachtEntscheidung(nacht, req) : this.permit ? req => this.permit(chatId, req, ctrl.signal) : null
          });
          let args = {}; try { args = JSON.parse(tc.arguments || '{}'); } catch {}
          // Bildschirmfoto: nicht in den Chat speichern, sondern nur dem Modell als Bild zeigen
          let bild = null;
          if (res && res._bild) { bild = res._bild; delete res._bild; }
          // Für Anzeige/Speicherung lange Texte (Code-Abschnitte, Suchergebnisse) kürzen – das Modell bekommt alles
          const shown = res && typeof res === 'object' ? Object.fromEntries(Object.entries(res).map(([k, v]) => [k, typeof v === 'string' && v.length > 1500 ? v.slice(0, 1500) + ' …(gekürzt)' : v])) : res;
          const entry = { name: tc.name, args: summarizeArgs(args), result: shown };
          msg.tools.push(entry);
          emit({ type: 'tool', tool: entry });
          convo.push({ role: 'tool', tool_call_id: tc.id, name: tc.name, content: JSON.stringify(res) });
          if (bild) pendingImages.push(bild);
        }
        if (pendingImages.length) {
          // ältere Bildschirmfotos aus dem Verlauf nehmen (spart viel Platz), nur das neueste zeigen
          for (const m of convo) if (m._screen) { m.content = '(älteres Bildschirmfoto entfernt)'; delete m._screen; }
          const b = pendingImages[pendingImages.length - 1];
          convo.push({ role: 'user', _screen: true, content: [{ type: 'text', text: `Aktuelles Bildschirmfoto (${new Date().toLocaleTimeString('de-DE')}). Koordinaten für Klicks beziehen sich auf dieses Bild.` }, { type: 'image_url', image_url: { url: `data:${b.mime};base64,${b.base64}` } }] });
          pendingImages.length = 0;
          // ab jetzt nur noch Modelle mit Bilderkennung
          const rest = ctx.cands.slice(ctx.ci).filter(c => c.vision);
          if (!rest.length) { msg.error = 'Für die Bildschirmsteuerung ist gerade kein kostenloses Modell mit Bilderkennung verfügbar (am besten mit Google-AI-Studio-Schlüssel).'; return this.finish(chat, msg, emit); }
          ctx.cands = ctx.cands.slice(0, ctx.ci).concat(rest);
        }
        // Einfache Fragen: nach 3 Suchen (bzw. 5 Internet-Schritten) wird geantwortet statt endlos weiterzusuchen
        if (!agentActive(settings) && !isTurbo(settings)) {
          const web = msg.tools.filter(t => t.name === 'web_suche').length, webAll = msg.tools.filter(t => t.name === 'web_suche' || t.name === 'webseite_lesen').length;
          if (web >= 3 || webAll >= 5) ctx.searchDone = true;
        }
      }
      this.memoryFallback(chat, msg, emit);
      msg.ms = Date.now() - t0;
      return this.finish(chat, msg, emit);
    } finally {
      this.running.delete(chatId);
      if (this.screen && this.screen.chatId === chatId) { try { this.screen.end(); } catch {} }
    }
  }

  // Sicherheitsnetz: Hat der Nutzer „merk dir …“ gesagt, das Modell aber kein „merken“ aufgerufen,
  // speichert FreeChat den Satz selbst – kleine Gratis-Modelle vergessen das Werkzeug gern.
  memoryFallback(chat, msg, emit) {
    if (msg.error || msg.stopped) return;
    const last = [...chat.messages].reverse().find(m => m.role === 'user');
    if (!last || (msg.tools || []).some(t => t.name === 'merken')) return;
    const m = String(last.content).match(/\bmerk(?:e)?\s+dir\s*(?:bitte\s*)?[,:]?\s*(?:bitte\s*)?(.{3,300})/i);
    if (!m) return;
    let text = m[1].trim().replace(/^dass\s+/i, '').replace(/[.!]+$/, '');
    const res = this.tools.remember({ text: 'Vom Nutzer: ' + text });
    const entry = { name: 'merken', args: { text }, result: res, auto: true };
    msg.tools.push(entry);
    emit({ type: 'tool', tool: entry });
  }

  // Wettlauf: das beste Modell wird gefragt; kommt nach HEDGE_MS noch kein Wort, fragt FreeChat zusätzlich das
  // nächste (bis MAX_PARALLEL gleichzeitig). Wer zuerst schreibt, gewinnt – die anderen werden abgebrochen.
  // Fehler (Limit, überlastet …) führen sofort zum nächsten Modell, ohne zu warten.
  race({ ctx, convo, settings, msg, emit, roundStart, userSignal }) {
    return new Promise(resolve => {
      const active = new Map(); // id -> { c, sub, hedge }
      let winner = null, finished = false, nextId = 0;
      const finish = v => {
        if (finished) return;
        finished = true;
        for (const [id, a] of active) { clearTimeout(a.hedge); if (id !== winner) { a.lost = true; a.sub.abort(); } }
        userSignal.removeEventListener('abort', onUser);
        resolve(v);
      };
      const onUser = () => {
        const w = winner !== null && active.get(winner);
        for (const a of active.values()) a.sub.abort();
        finish({ user: true, partial: w ? w.partial : '' });
      };
      userSignal.addEventListener('abort', onUser);

      const launch = () => {
        if (finished || winner !== null) return;
        if (active.size >= MAX_PARALLEL) return;
        if (ctx.ci >= ctx.cands.length || ctx.attempts >= settings.maxSwitches) {
          if (!active.size) finish({ error: 'Kein Modell hat geantwortet. ' + (msg.switches.length ? 'Letzter Fehler: ' + msg.switches[msg.switches.length - 1].reason : '') });
          return;
        }
        const c = ctx.cands[ctx.ci++];
        ctx.attempts++;
        const id = nextId++;
        const a = { c, sub: new AbortController(), partial: '', t0: Date.now(), first: 0 };
        active.set(id, a);
        const k = `${c.provider}:${c.model}`;
        emit({ type: 'model', provider: c.provider, providerName: PROVIDERS[c.provider].name, model: c.model, parallel: active.size });
        a.hedge = setTimeout(launch, HEDGE_MS);
        streamChat({
          provider: c.provider, model: c.model, key: this.keyFor(settings, c.provider),
          messages: (() => { const base = ctx.stripTools ? flattenTools(convo) : convo; return ctx.reminder && c.provider === 'lokal' ? base.concat({ role: 'user', content: ctx.reminder }) : base; })(),
          numCtx: c.provider === 'lokal' ? Number((settings.lokal || {}).kontext) || 32768 : undefined,
          baseUrl: c.provider === 'lokal' && ctx.lokalUrl ? ctx.lokalUrl : undefined, // Rechnerverbund: anderer PC für diesen Auftrag
          tools: settings.toolsEnabled && c.tools && !ctx.stripTools ? ctx.toolDefs : undefined, toolChoice: ctx.finalAnswer ? 'none' : undefined,
          // Lokal mit Turbo-Rechten: ruhiger arbeiten (0,6 = Empfehlung für denkende Qwen-Modelle; noch niedriger führt zu Endlosschleifen)
          temperature: c.provider === 'lokal' && isLocalPower(settings) ? Math.min(0.6, Number(settings.temperature)) : Number(settings.temperature), signal: a.sub.signal,
          firstTokenTimeoutSec: settings.firstTokenTimeoutSec, fetchImpl: this.fetchImpl,
          onDelta: ({ content, reasoning, toolChars, toolName }) => {
            if (finished || a.lost) return;
            if (toolChars !== undefined) { emit({ type: 'writing', chars: toolChars, name: toolName }); if (winner !== null) return; }
            if (!a.first) a.first = Date.now() - a.t0;
            if (winner === null) {
              winner = id;
              if (!msg.firstMs && ctx.t0) msg.firstMs = Date.now() - ctx.t0;
              clearTimeout(a.hedge);
              for (const [oid, o] of active) if (oid !== id) { clearTimeout(o.hedge); o.lost = true; o.sub.abort(); }
              emit({ type: 'model', provider: c.provider, providerName: PROVIDERS[c.provider].name, model: c.model, winner: true });
            }
            if (winner !== id) return;
            a.partial = content;
            msg.reasoning = reasoning;
            emit({ type: 'delta', content: roundStart + (roundStart && content ? '\n\n' : '') + content, reasoning });
          }
        }).then(result => {
          clearTimeout(a.hedge);
          active.delete(id);
          if (finished || a.lost) return;
          winner = id;
          if (PROVIDERS[c.provider].turbo) {
            const usd = costUsd(c.model, result.usage || { input: estimateTokens(convo), output: Math.ceil((result.content || '').length / 3.5) });
            this.budget.add(usd);
            msg.kosten = (msg.kosten || 0) + usd;
            msg.turbo = true;
            emit({ type: 'cost', usd: msg.kosten });
          }
          this.record(k, true, Date.now() - a.t0, a.first || (Date.now() - a.t0));
          this.lastGood = k;
          finish({ result, c });
        }).catch(e => {
          clearTimeout(a.hedge);
          active.delete(id);
          if (finished || a.lost) return;
          const cls = classifyError(e, c.provider);
          if (cls.kind === 'user') return; // wird über onUser behandelt
          this.record(k, false);
          if (cls.kind === 'notools' && c.tools && !c.noToolsRetry) {
            // gleiches Modell genau einmal ohne Werkzeuge erneut versuchen
            c.noToolsRetry = true;
            this.noTools.add(k); c.tools = false; ctx.attempts--;
            ctx.cands.splice(ctx.ci, 0, c);
            if (winner === id) winner = null;
            return launch();
          }
          if (cls.providerPauseMs) {
            this.providerPause[c.provider] = Date.now() + cls.providerPauseMs;
            ctx.cands = ctx.cands.filter((x, i) => i < ctx.ci || x.provider !== c.provider);
          }
          if (cls.modelPauseMs) this.modelPause[k] = Date.now() + cls.modelPauseMs;
          if (c.provider === 'lokal' && (e.status === 0 || /ECONNREFUSED|fetch failed|Netzwerkfehler/i.test(e.message || ''))) {
            this.providerPause.lokal = Date.now() + 2 * 60e3;
            ctx.cands = ctx.cands.filter((x, i) => i < ctx.ci || x.provider !== 'lokal');
          }
          msg.switches.push({ provider: c.provider, model: c.model, reason: cls.text, detail: String(e.message || '').slice(0, 300) });
          // Mehrere Anbieter scheitern am Netzwerk → nicht alle Modelle durchprobieren, sondern klar sagen, woran es liegt
          if (e.network && c.provider !== 'lokal' && !e.partial) {
            ctx.netFail.add(c.provider);
            const others = new Set(ctx.cands.slice(ctx.ci).map(x => x.provider).filter(p => p !== 'lokal' && !ctx.netFail.has(p)));
            if (ctx.netFail.size >= 2 || !others.size) {
              emit({ type: 'switch', provider: c.provider, model: c.model, reason: cls.text, kind: cls.kind });
              return finish({ error: 'Keine Verbindung zu den KI-Anbietern. ' + netHint(e.message) + '\nGetestet: ' + [...ctx.netFail].map(p => PROVIDERS[p].name).join(', ') + '. Technische Meldung: ' + String(e.message || '').slice(0, 160) });
            }
          }
          emit({ type: 'switch', provider: c.provider, model: c.model, reason: cls.text, kind: cls.kind });
          if (winner === id) { winner = null; emit({ type: 'delta', content: roundStart, reasoning: '' }); }
          if (c.fixed) {
            return finish({ error: `${PROVIDERS[c.provider].name} / ${c.model}: ${cls.text}. ${e.message ? '(' + String(e.message).slice(0, 200) + ')' : ''}\nTipp: unten auf „Automatisch“ stellen, dann wird bei Limits gewechselt.` });
          }
          launch();
        });
      };
      launch();
    });
  }

  finish(chat, msg, emit) {
    if (this._nacht && this._nacht.get(chat.id)) { msg.nacht = this._nacht.get(chat.id); this._nacht.delete(chat.id); }
    chat.messages.push(msg);
    this.store.saveChat(chat);
    emit({ type: 'done', message: msg, index: chat.messages.length - 1 });
    return msg;
  }
}

// grobe Schätzung, falls ein Anbieter keine Token-Zahlen liefert (≈ 3,5 Zeichen pro Token)
function estimateTokens(msgs) {
  return Math.ceil(msgs.reduce((n, m) => n + (typeof m.content === 'string' ? m.content.length : JSON.stringify(m.content || '').length), 0) / 3.5);
}

function summarizeArgs(a) {
  const out = {};
  for (const [k, v] of Object.entries(a || {})) {
    if (typeof v === 'string') out[k] = v.length > 200 ? v.slice(0, 200) + '…' : v;
    else if (Array.isArray(v)) out[k] = `[${v.length} Einträge]`;
    else out[k] = v;
  }
  return out;
}

module.exports = { repairTextToolCalls, Engine };
