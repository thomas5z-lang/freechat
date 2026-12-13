const { scoreModel, NOT_CHAT } = require('./ranking');
// Anbieter, Modelllisten und Streaming-Aufruf.
// Google läuft über die eigene Gemini-Schnittstelle (funktioniert mit alten "AIza…" und neuen "AQ.…"-Schlüsseln),
// alle anderen über die OpenAI-kompatible Schnittstelle.
const PROVIDERS = {
  google: {
    name: 'Google AI Studio',
    base: 'https://generativelanguage.googleapis.com/v1beta',
    native: 'gemini',
    keyUrl: 'https://aistudio.google.com/apikey',
    keyPattern: /(?:AIza[0-9A-Za-z_\-]{30,}|AQ\.[0-9A-Za-z_\-.]{20,})/g
  },
  groq: {
    name: 'Groq',
    base: 'https://api.groq.com/openai/v1',
    keyUrl: 'https://console.groq.com/keys',
    keyPattern: /gsk_[0-9A-Za-z]{20,}/g
  },
  openrouter: {
    name: 'OpenRouter (Free)',
    base: 'https://openrouter.ai/api/v1',
    keyUrl: 'https://openrouter.ai/keys',
    keyPattern: /sk-or-v1-[0-9A-Za-z]{20,}/g
  },
  turbo: {
    // Ein frei wählbarer, BEZAHLTER Anbieter (OpenAI, Claude, OpenRouter, DeepSeek, Mistral …) – Adresse + Schlüssel aus den Einstellungen
    name: 'Turbo',
    base: '',
    turbo: true,
    keyUrl: '',
    keyPattern: /(?!)/g
  },
  lokal: {
    name: 'Lokal (eigener Endpunkt)',
    base: 'http://localhost:11434/v1', // wird aus den Einstellungen gesetzt (Ollama, LM Studio …)
    local: true,
    keyUrl: 'https://ollama.com/download',
    keyPattern: /(?!)/g
  },
  nvidia: {
    name: 'NVIDIA',
    base: 'https://integrate.api.nvidia.com/v1',
    keyUrl: 'https://build.nvidia.com/settings/api-keys',
    keyPattern: /nvapi-[0-9A-Za-z_\-]{20,}/g
  }
};

// Bevorzugte Reihenfolge innerhalb eines Anbieters (gute deutsche Antworten + Werkzeuge).
const PREFERRED = {
  groq: ['openai/gpt-oss-120b', 'llama-3.3-70b-versatile', 'moonshotai/kimi-k2-instruct-0905', 'moonshotai/kimi-k2-instruct', 'qwen/qwen3-32b', 'meta-llama/llama-4-maverick-17b-128e-instruct', 'openai/gpt-oss-20b', 'llama-3.1-8b-instant'],
  google: [],
  nvidia: ['meta/llama-3.3-70b-instruct', 'deepseek-ai/deepseek-v3.1', 'moonshotai/kimi-k2-instruct', 'qwen/qwen3-235b-a22b', 'nvidia/llama-3.3-nemotron-super-49b-v1.5', 'mistralai/mistral-small-3.1-24b-instruct-2503', 'meta/llama-3.1-70b-instruct']
};

// Nur für automatische Tests: alle Anbieter auf einen lokalen Test-Server umleiten.
if (process.env.FC_TEST_BASE) for (const [id, p] of Object.entries(PROVIDERS)) p.base = process.env.FC_TEST_BASE + '/' + id;

class ProviderError extends Error {
  constructor(status, message, extra = {}) {
    super(message);
    this.status = status;
    Object.assign(this, extra);
  }
}

async function listModels(provider, key, fetchImpl = fetch) {
  const p = PROVIDERS[provider];
  const headers = p.native === 'gemini' ? { 'x-goog-api-key': key }
    : p.native === 'anthropic' ? { 'x-api-key': key, 'anthropic-version': '2023-06-01' }
    : (key ? { Authorization: 'Bearer ' + key } : {});
  // Zeitlimit: ein Anbieter, der nicht antwortet (z. B. Tunnel ohne Gegenstelle), darf nichts blockieren
  const ctrl = new AbortController(); const timer = setTimeout(() => ctrl.abort(), provider === 'lokal' ? 6000 : 20000);
  let res;
  try { res = await fetchImpl(p.base + '/models' + (p.native === 'gemini' ? '?pageSize=200' : ''), { headers, signal: ctrl.signal }); }
  catch (e) { throw ctrl.signal.aborted ? new ProviderError(0, `${p.name}: keine Antwort (Zeitlimit)`) : e; }
  finally { clearTimeout(timer); }
  if (!res.ok) {
    let msg = res.statusText;
    try { const j = await res.json(); msg = (j.error && (j.error.message || j.error)) || msg; } catch {}
    throw new ProviderError(res.status, `${p.name}: ${msg}`);
  }
  const j = await res.json();
  const data = j.data || j.models || [];
  let list = [];
  if (provider === 'openrouter') {
    list = data
      .filter(m => String(m.id).endsWith(':free'))
      .filter(m => !m.architecture || (m.architecture.output_modalities || ['text']).includes('text'))
      .map(m => ({
        id: m.id,
        name: (m.name || m.id).replace(/\s*\(free\)\s*$/i, ''),
        ctx: m.context_length || 0,
        tools: (m.supported_parameters || []).includes('tools'),
        vision: ((m.architecture && m.architecture.input_modalities) || []).includes('image')
      }))
      .sort((a, b) => (b.tools - a.tools) || (b.ctx - a.ctx));
  } else if (provider === 'groq') {
    list = data
      .filter(m => m.active !== false)
      .filter(m => !/whisper|tts|guard|playai|orpheus|distil|safeguard|compound/i.test(m.id))
      .map(m => ({ id: m.id, name: m.id, ctx: m.context_window || 0, tools: true, vision: /llama-4|vision/i.test(m.id) }));
    list = sortPreferred(list, PREFERRED.groq);
  } else if (provider === 'google') {
    list = data
      .filter(m => !m.supportedGenerationMethods || m.supportedGenerationMethods.includes('generateContent'))
      .map(m => ({ ...m, id: String(m.id || m.name || '').replace(/^models\//, '') }))
      .filter(m => /gemini/i.test(m.id) && /flash/i.test(m.id))
      .filter(m => !/tts|image|live|audio|embedding|exp-|thinking|computer-use|native/i.test(m.id))
      .map(m => ({ id: m.id, name: m.id, ctx: 0, tools: true, vision: true }));
    // Stabile vor Preview, neuere Versionen vor älteren, "lite" zuletzt.
    list.sort((a, b) =>
      (/preview/.test(a.id) - /preview/.test(b.id)) ||
      (/lite/.test(a.id) - /lite/.test(b.id)) ||
      b.id.localeCompare(a.id, 'en', { numeric: true }));
  } else if (provider === 'turbo') {
    list = data
      .map(m => ({ id: m.id || m.name, name: m.display_name || m.name || m.id, ctx: m.context_length || 0, tools: true, vision: !((m.architecture && m.architecture.input_modalities) && !m.architecture.input_modalities.includes('image')) }))
      .filter(m => m.id && !/embed|whisper|tts|transcribe|audio|realtime|moderation|dall-e|image|imagen|rerank|guard|search-preview|\d{4}-\d{2}-\d{2}/i.test(m.id))
      .filter(m => !/:free$/.test(m.id)); // bei OpenRouter: die kostenlosen laufen schon in der Automatik
  } else if (provider === 'lokal') {
    list = data.map(m => ({ id: m.id || m.name, name: m.id || m.name, ctx: 0, tools: true, vision: /llava|vision|vl\b|-vl|gemma-?3|qwen.*vl|minicpm-v|llama3\.2-vision/i.test(m.id || '') }))
      .filter(m => m.id && !/embed/i.test(m.id));
  } else if (provider === 'nvidia') {
    list = data
      .filter(m => !/embed|rerank|guard|safety|reward|retriev|parse|ocr|clip|asr|tts|riva|flux|sdxl|stable-diffusion|cosmos|bge|detector|paligemma|deplot|kosmos|fuyu|neva|vila|nemoretriever|translate|starcoder|codegemma|granite-guardian|content-safety|topic-control|calibration|usdcode|-base$/i.test(m.id))
      .map(m => ({ id: m.id, name: m.id, ctx: 0, tools: true, vision: /vision|vl\b|-vl-/i.test(m.id) }));
    list = sortPreferred(list, PREFERRED.nvidia);
  }
  return rankList(list);
}

// Keine Video-/Spezialmodelle, Güte-Wert anhängen, beste zuerst (auch für ältere zwischengespeicherte Listen).
// Genauere Ursache bei Netzwerkfehlern (Node: e.cause.code, Chromium/net.fetch: „net::ERR_…“)
function netDetail(e) {
  const m = e && e.message ? String(e.message) : String(e);
  const c = e && e.cause ? (e.cause.code || e.cause.message || '') : '';
  return c && !m.includes(c) ? `${m} (${c})` : m;
}

// Verständlicher Hinweis zu einem Netzwerkfehler – typisch im Firmennetz
function netHint(text) {
  const t = String(text || '');
  if (/CERT|certificate|issuer|SSL|TLS/i.test(t)) return 'Die sichere Verbindung wird blockiert – vermutlich prüft das Netzwerk (z. B. Firmennetz) alle Verbindungen mit einem eigenen Zertifikat.';
  if (/PROXY|TUNNEL/i.test(t)) return 'Der Proxy-Server des Netzwerks lässt die Verbindung nicht durch.';
  if (/NAME_NOT_RESOLVED|ENOTFOUND|EAI_AGAIN/i.test(t)) return 'Die Adresse der KI-Anbieter wird nicht gefunden – kein Internet oder im Netzwerk gesperrt.';
  if (/INTERNET_DISCONNECTED|ENETUNREACH|NETWORK_CHANGED/i.test(t)) return 'Keine Internetverbindung.';
  if (/BLOCKED|REFUSED|RESET|ECONNRESET|TIMED_OUT|ETIMEDOUT|CONNECTION_CLOSED/i.test(t)) return 'Die Verbindung wird abgelehnt oder abgebrochen – evtl. sperrt eine Firewall KI-Seiten.';
  return 'Die KI-Anbieter sind aus diesem Netzwerk nicht erreichbar (kein Internet, Proxy oder Firewall).';
}

// Turbo-Adresse setzen. Claude-Adressen laufen über die eigene Claude-Schnittstelle (Werkzeuge, Bilder, Kosten am zuverlässigsten).
function setTurboEndpoint(url) {
  const u = String(url || '').trim().replace(/\/+$/, '');
  PROVIDERS.turbo.base = /^https?:\/\//i.test(u) ? u : '';
  PROVIDERS.turbo.native = /api\.anthropic\.com/i.test(u) ? 'anthropic' : undefined;
  PROVIDERS.turbo.name = turboName(u);
}
function turboName(url) {
  const u = String(url || '').toLowerCase();
  const known = [[/anthropic\.com/, 'Claude'], [/openai\.com/, 'OpenAI (GPT)'], [/openrouter\.ai/, 'OpenRouter'], [/deepseek\.com/, 'DeepSeek'], [/mistral\.ai/, 'Mistral'], [/x\.ai/, 'xAI (Grok)'], [/googleapis\.com/, 'Google'], [/together/, 'Together'], [/groq\.com/, 'Groq']];
  for (const [re, n] of known) if (re.test(u)) return 'Turbo · ' + n;
  try { return 'Turbo · ' + new URL(u).hostname.replace(/^api\./, ''); } catch { return 'Turbo'; }
}

function setLocalEndpoint(url) {
  if (url && /^https?:\/\//i.test(url)) {
    const b = String(url).replace(/\/+$/, '');
    if (b !== PROVIDERS.lokal.base) ollamaCheck = null;
    PROVIDERS.lokal.base = b;
  }
}

/* ---------- Ollama direkt (eigene Schnittstelle) ----------
   Über die eigene Schnittstelle kann FreeChat die Kontextgröße (num_ctx) festlegen.
   Ollama gibt Modellen sonst nur ein kleines Gedächtnis – die Werkzeugliste würde abgeschnitten. */
// Pro Adresse merken, ob dort Ollama läuft (im Rechnerverbund gibt es mehrere Adressen gleichzeitig)
const ollamaChecks = new Map(); // base → { ok, version, ts }
let ollamaCheck = null;
function ollamaRoot(base) { return (base || PROVIDERS.lokal.base).replace(/\/v1$/i, ''); }
async function isOllama(fetchImpl = fetch, baseUrl) {
  const base = baseUrl || PROVIDERS.lokal.base;
  const c = ollamaChecks.get(base);
  if (c && Date.now() - c.ts < 5 * 60e3) { ollamaCheck = { base, ...c }; return c.ok; }
  let ok = false, version = '';
  try {
    const ctrl = new AbortController(); const t = setTimeout(() => ctrl.abort(), 2500);
    const r = await fetchImpl(ollamaRoot(base) + '/api/version', { signal: ctrl.signal });
    clearTimeout(t);
    if (r.ok) { const j = await r.json(); ok = !!(j && j.version); version = (j && j.version) || ''; }
  } catch {}
  ollamaCheck = { base, ok, version, ts: Date.now() };
  ollamaChecks.set(base, { ok, version, ts: Date.now() });
  return ok;
}
// Verbindungstest für die Einstellungen: erreichbar? Version? Welche Modelle können Werkzeuge / Bilder?
async function ollamaInfo(fetchImpl = fetch, baseUrl) {
  const base = baseUrl || PROVIDERS.lokal.base;
  ollamaChecks.delete(base);
  if (!(await isOllama(fetchImpl, base))) return null;
  const out = { version: ollamaCheck.version, models: [] };
  try {
    const r = await fetchImpl(ollamaRoot(base) + '/api/tags', { signal: AbortSignal.timeout(8000) }); const j = await r.json();
    for (const m of (j.models || []).slice(0, 30)) {
      let caps = [];
      try { const s = await fetchImpl(ollamaRoot(base) + '/api/show', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ model: m.name }), signal: AbortSignal.timeout(8000) }); const sj = await s.json(); caps = sj.capabilities || []; } catch {}
      out.models.push({ name: m.name, gb: +(m.size / 1e9).toFixed(1), tools: caps.includes('tools'), vision: caps.includes('vision'), thinking: caps.includes('thinking') });
    }
  } catch {}
  return out;
}
function toOllamaMessages(messages) {
  return messages.map(m => {
    const o = { role: m.role, content: '' };
    if (Array.isArray(m.content)) {
      o.content = m.content.filter(p => p.type === 'text').map(p => p.text).join('\n');
      const imgs = m.content.filter(p => p.type === 'image_url').map(p => String(p.image_url && p.image_url.url || '').replace(/^data:[^,]*,/, ''));
      if (imgs.length) o.images = imgs;
    } else o.content = m.content == null ? '' : String(m.content);
    if (m.role === 'assistant' && m.tool_calls && m.tool_calls.length) {
      o.tool_calls = m.tool_calls.map(tc => { let a = {}; try { a = JSON.parse(tc.function.arguments || '{}'); } catch {} return { function: { name: tc.function.name, arguments: a } }; });
    }
    if (m.role === 'tool') o.tool_name = m.name;
    return o;
  });
}
async function streamOllama({ model, messages, tools, toolChoice, temperature, numCtx, baseUrl, signal, firstTokenTimeoutSec = 60, onDelta, fetchImpl = fetch }) {
  const ctrl = new AbortController();
  const onOuterAbort = () => ctrl.abort('user');
  if (signal) { if (signal.aborted) ctrl.abort('user'); else signal.addEventListener('abort', onOuterAbort); }
  // Das erste Laden eines großen Modells in die Grafikkarte dauert – deshalb mindestens 3 Minuten warten
  const waitSec = Math.max(180, firstTokenTimeoutSec);
  let timer = setTimeout(() => ctrl.abort('timeout'), waitSec * 1000);
  const clearFirst = () => { if (timer) { clearTimeout(timer); timer = null; } };
  // draft_num_predict 0: die Mehr-Token-Vorhersage (MTP, z. B. Qwen4) kostet Grafikspeicher; passt das Modell nicht
  // ganz auf die Karte, halbiert sie das Tempo (gemessen: 27 → 60 Tokens/s auf 16 GB). Andere Modelle ignorieren den Wert.
  const body = { model, messages: toOllamaMessages(messages), stream: true, keep_alive: '30m', options: { num_ctx: numCtx || 32768, draft_num_predict: 0 } };
  if (typeof temperature === 'number') body.options.temperature = temperature;
  if (tools && tools.length && toolChoice !== 'none') body.tools = tools;
  let content = '', reasoning = '';
  const calls = [];
  const usage = { input: 0, output: 0 };
  try {
    const res = await fetchImpl(ollamaRoot(baseUrl) + '/api/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: ctrl.signal });
    if (!res.ok) {
      let msg = res.statusText; try { const j = await res.json(); msg = j.error || msg; } catch {}
      if (/does not support tools/i.test(msg)) throw new ProviderError(400, 'Modell kann keine Werkzeuge (' + model + ')');
      throw new ProviderError(res.status, msg || ('HTTP ' + res.status));
    }
    const reader = res.body.getReader();
    const dec = new TextDecoder();
    let buf = '';
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let nl;
      while ((nl = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, nl).trim(); buf = buf.slice(nl + 1);
        if (!line) continue;
        let j; try { j = JSON.parse(line); } catch { continue; }
        if (j.error) throw new ProviderError(500, String(j.error));
        const m = j.message || {};
        if (m.thinking) { reasoning += m.thinking; clearFirst(); }
        if (m.content) { content += m.content; clearFirst(); }
        if (Array.isArray(m.tool_calls)) { clearFirst(); for (const tc of m.tool_calls) calls.push({ id: 'ol_' + Date.now() + '_' + calls.length, name: tc.function && tc.function.name, arguments: JSON.stringify((tc.function && tc.function.arguments) || {}) }); }
        if (onDelta && (m.content || m.thinking)) onDelta({ content, reasoning });
        if (j.done) { usage.input = j.prompt_eval_count || 0; usage.output = j.eval_count || 0; }
      }
    }
    const toolCalls = calls.filter(c => c.name);
    if (!content.trim() && !toolCalls.length) throw new ProviderError(0, 'Leere Antwort vom Modell');
    return { content, reasoning, toolCalls, usage };
  } catch (e) {
    if (ctrl.signal.aborted) {
      if (ctrl.signal.reason === 'user') throw new ProviderError(-1, 'Abgebrochen', { user: true, partialContent: content, partial: !!content });
      throw new ProviderError(408, `Keine Antwort innerhalb von ${waitSec} s`, { partial: !!content });
    }
    if (e instanceof ProviderError) { e.partial = e.partial || !!content; e.partialContent = content; throw e; }
    throw new ProviderError(0, 'Netzwerkfehler: ' + netDetail(e), { partial: !!content, partialContent: content, network: true });
  } finally {
    clearFirst();
    if (signal) signal.removeEventListener('abort', onOuterAbort);
  }
}

function rankList(list) {
  return (list || []).filter(m => !NOT_CHAT.test(m.id)).map(m => {
    const r = scoreModel(m.id);
    return { ...m, score: r.score, scoreLabel: r.label, scoreKnown: r.known };
  }).sort((a, b) => b.score - a.score);
}

function sortPreferred(list, pref) {
  const rank = id => { const i = pref.indexOf(id); return i === -1 ? 999 : i; };
  return list.sort((a, b) => rank(a.id) - rank(b.id) || (b.ctx - a.ctx));
}

// Ein einzelner Streaming-Aufruf. Liefert {content, reasoning, toolCalls}.
// Wirft ProviderError; err.partial = true, wenn schon Text kam.
async function streamChat(opts) {
  if (opts.provider === 'lokal' && await isOllama(opts.fetchImpl, opts.baseUrl)) return streamOllama(opts);
  if (PROVIDERS[opts.provider].native === 'gemini') return streamGemini(opts);
  if (PROVIDERS[opts.provider].native === 'anthropic') return streamAnthropic(opts);
  return streamOpenAI(opts);
}

// Nur die Standardfelder schicken – strenge Anbieter lehnen unbekannte Felder ab.
function cleanMessages(messages) {
  return messages.map(m => {
    const o = { role: m.role, content: m.content };
    if (m.tool_calls) o.tool_calls = m.tool_calls;
    if (m.tool_call_id) o.tool_call_id = m.tool_call_id;
    if (m.role === 'tool' && m.name) o.name = m.name;
    return o;
  });
}

async function streamOpenAI({ provider, model, key, messages, tools, toolChoice, temperature, baseUrl, signal, firstTokenTimeoutSec = 60, onDelta, fetchImpl = fetch }) {
  const p = PROVIDERS[provider];
  const ctrl = new AbortController();
  const onOuterAbort = () => ctrl.abort('user');
  if (signal) { if (signal.aborted) ctrl.abort('user'); else signal.addEventListener('abort', onOuterAbort); }
  let timer = setTimeout(() => ctrl.abort('timeout'), firstTokenTimeoutSec * 1000);
  const clearFirst = () => { if (timer) { clearTimeout(timer); timer = null; } };

  const body = { model, messages: cleanMessages(messages), stream: true };
  if (typeof temperature === 'number') body.temperature = temperature;
  if (tools && tools.length) { body.tools = tools; body.tool_choice = toolChoice === 'none' ? 'none' : 'auto'; }
  if (provider === 'turbo' && !p.noStreamOptions) body.stream_options = { include_usage: true }; // für die Kostenzählung
  let usage = null;

  const headers = { 'Content-Type': 'application/json' };
  if (key) headers.Authorization = 'Bearer ' + key;
  if (provider === 'openrouter') { headers['HTTP-Referer'] = 'https://github.com/zerocool/freechat'; headers['X-Title'] = 'FreeChat'; }

  let content = '', reasoning = '';
  const calls = [];
  try {
    const res = await fetchImpl((baseUrl || p.base) + '/chat/completions', { method: 'POST', headers, body: JSON.stringify(body), signal: ctrl.signal });
    if (!res.ok) {
      let msg = res.statusText, raw = null;
      try { raw = await res.json(); const e = Array.isArray(raw) ? raw[0] && raw[0].error : raw.error; msg = (e && (e.message || (typeof e === 'string' ? e : ''))) || msg; if (e && e.metadata && e.metadata.raw) msg += ' – ' + String(e.metadata.raw).slice(0, 200); } catch {}
      // Manche Anbieter kennen „stream_options“ nicht → einmal ohne wiederholen (Kosten werden dann geschätzt)
      if (provider === 'turbo' && res.status === 400 && /stream_options|include_usage/i.test(msg) && !p.noStreamOptions) {
        p.noStreamOptions = true; clearFirst();
        if (signal) signal.removeEventListener('abort', onOuterAbort);
        return streamOpenAI({ provider, model, key, messages, tools, temperature, signal, firstTokenTimeoutSec, onDelta, fetchImpl });
      }
      throw new ProviderError(res.status, msg || ('HTTP ' + res.status));
    }
    let stopReason = '', lastToolPing = 0;
    const reader = res.body.getReader();
    const dec = new TextDecoder();
    let buf = '';
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let nl;
      while ((nl = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, nl).trim();
        buf = buf.slice(nl + 1);
        if (!line.startsWith('data:')) continue;
        const data = line.slice(5).trim();
        if (!data || data === '[DONE]') continue;
        let j; try { j = JSON.parse(data); } catch { continue; }
        if (j.error) throw new ProviderError(j.error.code || j.error.status || 500, j.error.message || 'Fehler im Datenstrom', { partial: !!content });
        if (j.usage) {
          // Zwischengespeicherte Eingabe (Prompt-Cache) ist viel billiger: Lesen 10 %, Schreiben 125 % des Eingabepreises
          const d = j.usage.prompt_tokens_details || {};
          const cached = d.cached_tokens || j.usage.cache_read_input_tokens || 0, created = d.cache_creation_tokens || j.usage.cache_creation_input_tokens || 0;
          const plain = Math.max(0, (j.usage.prompt_tokens || 0) - cached - created);
          usage = { input: plain + Math.round(created * 1.25) + Math.round(cached * 0.1), output: j.usage.completion_tokens || 0, cacheRead: cached };
        }
        const choice = j.choices && j.choices[0];
        if (!choice) continue;
        const d = choice.delta || choice.message || {};
        const r = d.reasoning || d.reasoning_content;
        if (r) { reasoning += r; clearFirst(); onDelta && onDelta({ content, reasoning }); }
        if (d.content) { content += d.content; clearFirst(); onDelta && onDelta({ content, reasoning }); }
        if (Array.isArray(d.tool_calls)) {
          clearFirst();
          for (const tc of d.tool_calls) {
            let slot;
            if (typeof tc.index === 'number') slot = calls[tc.index] || (calls[tc.index] = { id: '', name: '', arguments: '' });
            else { slot = (tc.id && calls.find(c => c.id === tc.id)) || null; if (!slot) { slot = { id: '', name: '', arguments: '' }; calls.push(slot); } }
            if (tc.id) slot.id = tc.id;
            if (tc.function) {
              if (tc.function.name) slot.name += tc.function.name;
              if (tc.function.arguments) slot.arguments += typeof tc.function.arguments === 'string' ? tc.function.arguments : JSON.stringify(tc.function.arguments);
            }
          }
          // Fortschritt melden, während das Modell z. B. eine große Datei schreibt
          if (onDelta && Date.now() - lastToolPing > 700) { lastToolPing = Date.now(); const last = calls.filter(Boolean).slice(-1)[0] || {}; onDelta({ content, reasoning, toolChars: calls.filter(Boolean).reduce((n, c) => n + c.arguments.length, 0), toolName: last.name }); }
        }
        if (choice.finish_reason === 'length') stopReason = 'max_tokens';
      }
    }
    const toolCalls = calls.filter(Boolean).filter(c => c.name).map((c, i) => ({ ...c, id: c.id || `call_${Date.now()}_${i}`, truncated: stopReason === 'max_tokens' }));
    if (!content.trim() && !toolCalls.length) throw new ProviderError(0, 'Leere Antwort vom Modell');
    return { content, reasoning, toolCalls, usage };
  } catch (e) {
    if (ctrl.signal.aborted) {
      if (ctrl.signal.reason === 'user') throw new ProviderError(-1, 'Abgebrochen', { user: true, partialContent: content, partial: !!content });
      throw new ProviderError(408, `Keine Antwort innerhalb von ${firstTokenTimeoutSec} s`, { partial: !!content });
    }
    if (e instanceof ProviderError) { e.partial = e.partial || !!content; e.partialContent = content; throw e; }
    throw new ProviderError(0, 'Netzwerkfehler: ' + netDetail(e), { partial: !!content, partialContent: content, network: true });
  } finally {
    clearFirst();
    if (signal) signal.removeEventListener('abort', onOuterAbort);
  }
}

// --- Google Gemini (eigene Schnittstelle) ---
function toGeminiSchema(s) {
  if (!s || typeof s !== 'object') return s;
  const out = {};
  for (const [k, v] of Object.entries(s)) {
    if (k === 'properties') out.properties = Object.fromEntries(Object.entries(v).map(([pk, pv]) => [pk, toGeminiSchema(pv)]));
    else if (k === 'items') out.items = v && Object.keys(v).length ? toGeminiSchema(v) : { type: 'string' };
    else if (['type', 'description', 'required', 'enum', 'format', 'nullable'].includes(k)) out[k] = v;
  }
  return out;
}

function toGeminiContents(messages) {
  let system = '';
  const contents = [];
  const push = (role, parts) => {
    const last = contents[contents.length - 1];
    if (last && last.role === role) last.parts.push(...parts); else contents.push({ role, parts });
  };
  for (const m of messages) {
    if (m.role === 'system') { system += (system ? '\n\n' : '') + m.content; continue; }
    if (m.role === 'user') {
      if (Array.isArray(m.content)) {
        push('user', m.content.map(pt => {
          if (pt.type === 'image_url') {
            const mm = String(pt.image_url && pt.image_url.url || '').match(/^data:([^;]+);base64,(.*)$/);
            return mm ? { inlineData: { mimeType: mm[1], data: mm[2] } } : { text: '[Bild]' };
          }
          return { text: String(pt.text ?? '') };
        }));
      } else push('user', [{ text: String(m.content ?? '') }]);
      continue;
    }
    if (m.role === 'assistant') {
      if (Array.isArray(m._geminiParts) && m._geminiParts.length) { push('model', m._geminiParts); continue; }
      const parts = [];
      if (m.content) parts.push({ text: m.content });
      for (const tc of m.tool_calls || []) {
        let args = {}; try { args = JSON.parse(tc.function.arguments || '{}'); } catch {}
        // Werkzeug-Aufrufe anderer Anbieter haben keine Gemini-Gedankensignatur; Google erlaubt dafür diesen Platzhalter.
        parts.push({ functionCall: { name: tc.function.name, args }, thoughtSignature: 'skip_thought_signature_validator' });
      }
      if (parts.length) push('model', parts);
      continue;
    }
    if (m.role === 'tool') {
      let resp; try { resp = JSON.parse(m.content); } catch { resp = { ergebnis: m.content }; }
      if (!resp || typeof resp !== 'object' || Array.isArray(resp)) resp = { ergebnis: resp };
      const fr = { name: m.name || 'werkzeug', response: resp };
      if (m.tool_call_id && !String(m.tool_call_id).startsWith('call_')) fr.id = m.tool_call_id;
      push('user', [{ functionResponse: fr }]);
    }
  }
  return { system, contents };
}

async function streamGemini({ provider, model, key, messages, tools, toolChoice, temperature, signal, firstTokenTimeoutSec = 60, onDelta, fetchImpl = fetch }) {
  const p = PROVIDERS[provider];
  const ctrl = new AbortController();
  const onOuterAbort = () => ctrl.abort('user');
  if (signal) { if (signal.aborted) ctrl.abort('user'); else signal.addEventListener('abort', onOuterAbort); }
  let timer = setTimeout(() => ctrl.abort('timeout'), firstTokenTimeoutSec * 1000);
  const clearFirst = () => { if (timer) { clearTimeout(timer); timer = null; } };

  const { system, contents } = toGeminiContents(messages);
  const body = { contents };
  if (system) body.systemInstruction = { parts: [{ text: system }] };
  body.generationConfig = {};
  if (typeof temperature === 'number') body.generationConfig.temperature = temperature;
  // Gedanken mitstreamen: so kommt sofort ein Lebenszeichen, statt lange stumm zu „denken“.
  const thinks = /gemini-(2\.5|[3-9])|gemini-flash-latest|gemini-flash-lite-latest/.test(model);
  if (thinks) body.generationConfig.thinkingConfig = { includeThoughts: true };
  if (tools && tools.length) body.tools = [{ functionDeclarations: tools.map(t => ({ name: t.function.name, description: t.function.description, parameters: toGeminiSchema(t.function.parameters) })) }];
  if (tools && tools.length && toolChoice === 'none') body.toolConfig = { functionCallingConfig: { mode: 'NONE' } };

  let content = '', reasoning = '';
  const calls = [];
  const rawParts = [];
  try {
    const url = `${p.base}/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`;
    const send = () => fetchImpl(url, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key }, body: JSON.stringify(body), signal: ctrl.signal });
    let res = await send();
    if (res.status === 400 && body.generationConfig.thinkingConfig) {
      // Modell kennt keine Gedanken-Ausgabe → ohne erneut versuchen
      const txt = await res.clone().text().catch(() => '');
      if (/thinking/i.test(txt)) { delete body.generationConfig.thinkingConfig; res = await send(); }
    }
    if (!res.ok) {
      let msg = res.statusText;
      try { const j = await res.json(); const e = Array.isArray(j) ? j[0] && j[0].error : j.error; msg = (e && e.message) || msg; if (e && e.status) msg = e.status + ': ' + msg; } catch {}
      throw new ProviderError(res.status, msg || ('HTTP ' + res.status));
    }
    const reader = res.body.getReader();
    const dec = new TextDecoder();
    let buf = '';
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let nl;
      while ((nl = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, nl).trim();
        buf = buf.slice(nl + 1);
        if (!line.startsWith('data:')) continue;
        let j; try { j = JSON.parse(line.slice(5).trim()); } catch { continue; }
        if (j.error) throw new ProviderError(j.error.code || 500, j.error.message || 'Fehler im Datenstrom', { partial: !!content });
        const cand = j.candidates && j.candidates[0];
        if (!cand) {
          if (j.promptFeedback && j.promptFeedback.blockReason) throw new ProviderError(400, 'Von Google blockiert: ' + j.promptFeedback.blockReason, { partial: !!content });
          continue;
        }
        for (const part of (cand.content && cand.content.parts) || []) {
          rawParts.push(part);
          if (part.thought && part.text) { reasoning += part.text; clearFirst(); onDelta && onDelta({ content, reasoning }); }
          else if (part.text) { content += part.text; clearFirst(); onDelta && onDelta({ content, reasoning }); }
          else if (part.functionCall) {
            clearFirst();
            calls.push({ id: part.functionCall.id || `call_${Date.now()}_${calls.length}`, name: part.functionCall.name, arguments: JSON.stringify(part.functionCall.args || {}) });
          }
        }
      }
    }
    if (!content.trim() && !calls.length) throw new ProviderError(0, 'Leere Antwort vom Modell');
    // Original-Teile (inkl. thoughtSignature) für die nächste Runde aufheben – neuere Gemini-Modelle verlangen das.
    const geminiParts = mergeTextParts(rawParts.filter(pt => !(pt.thought && pt.text && !pt.thoughtSignature)));
    return { content, reasoning, toolCalls: calls, geminiParts };
  } catch (e) {
    if (ctrl.signal.aborted) {
      if (ctrl.signal.reason === 'user') throw new ProviderError(-1, 'Abgebrochen', { user: true, partialContent: content, partial: !!content });
      throw new ProviderError(408, `Keine Antwort innerhalb von ${firstTokenTimeoutSec} s`, { partial: !!content });
    }
    if (e instanceof ProviderError) { e.partial = e.partial || !!content; e.partialContent = content; throw e; }
    throw new ProviderError(0, 'Netzwerkfehler: ' + netDetail(e), { partial: !!content, partialContent: content, network: true });
  } finally {
    clearFirst();
    if (signal) signal.removeEventListener('abort', onOuterAbort);
  }
}

// Aufeinanderfolgende Textstücke zusammenfassen (Streaming liefert viele kleine Teile).
function mergeTextParts(parts) {
  const out = [];
  for (const pt of parts) {
    const last = out[out.length - 1];
    if (last && pt.text !== undefined && last.text !== undefined && !pt.thought && !last.thought && !pt.functionCall && !last.functionCall && !pt.thoughtSignature) last.text += pt.text;
    else out.push({ ...pt });
  }
  return out;
}

// --- Claude (Anthropic Messages API) ---
function toAnthropic(messages) {
  let system = '';
  const out = [];
  const push = (role, blocks) => {
    const last = out[out.length - 1];
    if (last && last.role === role) last.content.push(...blocks); else out.push({ role, content: [...blocks] });
  };
  const safeId = id => String(id || 'call').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64);
  for (const m of messages) {
    if (m.role === 'system') { system += (system ? '\n\n' : '') + m.content; continue; }
    if (m.role === 'user') {
      if (Array.isArray(m.content)) {
        push('user', m.content.map(pt => {
          if (pt.type === 'image_url') {
            const mm = String(pt.image_url && pt.image_url.url || '').match(/^data:([^;]+);base64,(.*)$/);
            return mm ? { type: 'image', source: { type: 'base64', media_type: mm[1], data: mm[2] } } : { type: 'text', text: '[Bild]' };
          }
          return { type: 'text', text: String(pt.text || ' ') };
        }));
      } else push('user', [{ type: 'text', text: String(m.content || ' ') }]);
      continue;
    }
    if (m.role === 'assistant') {
      const blocks = [];
      if (m.content) blocks.push({ type: 'text', text: m.content });
      for (const tc of m.tool_calls || []) {
        let input = {}; try { input = JSON.parse(tc.function.arguments || '{}'); } catch {}
        blocks.push({ type: 'tool_use', id: safeId(tc.id), name: tc.function.name, input });
      }
      if (blocks.length) push('assistant', blocks);
      continue;
    }
    if (m.role === 'tool') push('user', [{ type: 'tool_result', tool_use_id: safeId(m.tool_call_id), content: String(m.content || '') }]);
  }
  if (out.length && out[0].role !== 'user') out.unshift({ role: 'user', content: [{ type: 'text', text: '(Fortsetzung)' }] });
  return { system, messages: out };
}

async function streamAnthropic({ provider, model, key, messages, tools, toolChoice, temperature, signal, firstTokenTimeoutSec = 60, onDelta, fetchImpl = fetch }) {
  const p = PROVIDERS[provider];
  const ctrl = new AbortController();
  const onOuterAbort = () => ctrl.abort('user');
  if (signal) { if (signal.aborted) ctrl.abort('user'); else signal.addEventListener('abort', onOuterAbort); }
  let timer = setTimeout(() => ctrl.abort('timeout'), firstTokenTimeoutSec * 1000);
  const clearFirst = () => { if (timer) { clearTimeout(timer); timer = null; } };
  const { system, messages: msgs } = toAnthropic(messages);
  // Große Dateien brauchen viel Ausgabe – 32.000 Tokens (statt 8.192), damit nichts mittendrin abgeschnitten wird
  const body = { model, max_tokens: /haiku/i.test(model) ? 16000 : 32000, messages: msgs, stream: true };
  // Prompt-Caching: gleichbleibende Teile (Anweisungen, Werkzeuge, bisheriger Verlauf) kosten beim nächsten Schritt nur ~10 %
  if (system) body.system = [{ type: 'text', text: system, cache_control: { type: 'ephemeral' } }];
  if (typeof temperature === 'number') body.temperature = Math.min(1, temperature);
  if (tools && tools.length) {
    body.tools = tools.map(t => ({ name: t.function.name, description: t.function.description, input_schema: t.function.parameters || { type: 'object', properties: {} } }));
    body.tools[body.tools.length - 1].cache_control = { type: 'ephemeral' };
    if (toolChoice === 'none') body.tool_choice = { type: 'none' };
  }
  const lastMsg = msgs[msgs.length - 1];
  if (lastMsg && Array.isArray(lastMsg.content) && lastMsg.content.length) lastMsg.content[lastMsg.content.length - 1] = { ...lastMsg.content[lastMsg.content.length - 1], cache_control: { type: 'ephemeral' } };
  let content = '', reasoning = '';
  const blocks = {};
  const usage = { input: 0, output: 0 };
  let stopReason = '', toolChars = 0, lastToolPing = 0;
  try {
    const res = await fetchImpl(p.base + '/messages', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01' }, body: JSON.stringify(body), signal: ctrl.signal });
    if (!res.ok) {
      let msg = res.statusText;
      try { const j = await res.json(); msg = (j.error && (j.error.message || j.error.type)) || msg; } catch {}
      throw new ProviderError(res.status, msg || ('HTTP ' + res.status));
    }
    const reader = res.body.getReader();
    const dec = new TextDecoder();
    let buf = '';
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let nl;
      while ((nl = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, nl).trim();
        buf = buf.slice(nl + 1);
        if (!line.startsWith('data:')) continue;
        let j; try { j = JSON.parse(line.slice(5).trim()); } catch { continue; }
        if (j.type === 'error') throw new ProviderError(j.error && j.error.type === 'overloaded_error' ? 529 : 500, (j.error && j.error.message) || 'Fehler', { partial: !!content });
        if (j.type === 'message_start' && j.message && j.message.usage) {
          const u = j.message.usage;
          // Kosten-gewichtet: Cache-Schreiben 125 %, Cache-Lesen 10 % des normalen Eingabepreises
          usage.input = (u.input_tokens || 0) + Math.round((u.cache_creation_input_tokens || 0) * 1.25) + Math.round((u.cache_read_input_tokens || 0) * 0.1);
          usage.cacheRead = u.cache_read_input_tokens || 0;
        }
        if (j.type === 'message_delta' && j.usage) usage.output = j.usage.output_tokens || usage.output;
        if (j.type === 'message_delta' && j.delta && j.delta.stop_reason) stopReason = j.delta.stop_reason;
        if (j.type === 'content_block_start') { blocks[j.index] = { ...j.content_block, json: '' }; clearFirst(); }
        if (j.type === 'content_block_delta') {
          const d = j.delta || {};
          clearFirst();
          if (d.type === 'text_delta') { content += d.text; onDelta && onDelta({ content, reasoning }); }
          else if (d.type === 'thinking_delta') { reasoning += d.thinking; onDelta && onDelta({ content, reasoning }); }
          else if (d.type === 'input_json_delta' && blocks[j.index]) {
            blocks[j.index].json += d.partial_json;
            // Fortschritt melden, während das Modell z. B. eine große Datei schreibt
            toolChars += d.partial_json.length;
            if (onDelta && Date.now() - lastToolPing > 700) { lastToolPing = Date.now(); onDelta({ content, reasoning, toolChars, toolName: blocks[j.index].name }); }
          }
        }
      }
    }
    const toolCalls = Object.values(blocks).filter(b => b.type === 'tool_use').map(b => ({ id: b.id, name: b.name, arguments: b.json || JSON.stringify(b.input || {}), truncated: stopReason === 'max_tokens' }));
    if (!content.trim() && !toolCalls.length) throw new ProviderError(0, stopReason === 'max_tokens' ? 'Antwort zu lang – abgeschnitten' : 'Leere Antwort vom Modell');
    return { content, reasoning, toolCalls, usage, stopReason };
  } catch (e) {
    if (ctrl.signal.aborted) {
      if (ctrl.signal.reason === 'user') throw new ProviderError(-1, 'Abgebrochen', { user: true, partialContent: content, partial: !!content });
      throw new ProviderError(408, `Keine Antwort innerhalb von ${firstTokenTimeoutSec} s`, { partial: !!content });
    }
    if (e instanceof ProviderError) { e.partial = e.partial || !!content; e.partialContent = content; throw e; }
    throw new ProviderError(0, 'Netzwerkfehler: ' + netDetail(e), { partial: !!content, partialContent: content, network: true });
  } finally {
    clearFirst();
    if (signal) signal.removeEventListener('abort', onOuterAbort);
  }
}

// Fehler einordnen: wie lange pausieren, ob nur ohne Werkzeuge erneut versuchen usw.
function classifyError(err, provider) {
  const msg = String(err.message || '');
  const s = err.status;
  if (err.user) return { kind: 'user' };
  if (s === 401 || s === 403 || /api key|invalid.*key|unauthori[sz]ed|unauthenticated|permission/i.test(msg) && s !== 429 && s !== 404) {
    return { kind: 'key', providerPauseMs: 10 * 60e3, text: 'Schlüssel ungültig oder gesperrt' };
  }
  if (/data policy|privacy|no endpoints found matching your data/i.test(msg)) {
    return { kind: 'policy', modelPauseMs: 12 * 3600e3, text: 'Datenschutz-Einstellung bei OpenRouter blockiert dieses Modell' };
  }
  if (s === 413 || /request too large|payload too large|request entity too large/i.test(msg)) {
    // z. B. Groq: Anfrage größer als das Gratis-Limit pro Minute – dieses Modell eine Weile auslassen
    return { kind: 'context', modelPauseMs: 15 * 60e3, text: 'Anfrage zu groß für das Gratis-Limit dieses Modells (15 Min. ausgelassen)' };
  }
  if (s === 503 || s === 529 || /unavailable|high demand|overloaded|capacity|try again later/i.test(msg) && s !== 429) {
    return { kind: 'busy', modelPauseMs: 5 * 60e3, text: 'gerade überlastet (5 Min. pausiert)' };
  }
  if (s === 429 || /rate.?limit|quota|resource.?exhausted|too many requests/i.test(msg)) {
    const daily = /per.?day|daily|free-models-per-day|RPD|per day|quota exceeded|exceeded your current quota/i.test(msg);
    if (daily && provider === 'openrouter' && /free-models-per-day/i.test(msg)) return { kind: 'limit', providerPauseMs: msUntilTomorrowUtc(), text: 'Tageslimit für OpenRouter-Free-Modelle erreicht' };
    return { kind: 'limit', modelPauseMs: daily ? 6 * 3600e3 : 60e3, text: daily ? 'Tageslimit erreicht' : 'Limit erreicht (kurz pausiert)' };
  }
  if ((s === 400 || s === 404 || s === 422) && /tool|function.?call|function_call|functions? (is|are) not supported|werkzeuge/i.test(msg) && !/function not found|not found for account/i.test(msg)) return { kind: 'notools', text: 'Modell kann keine Werkzeuge' };
  if (s === 400 && /context|too long|maximum.*tokens|token limit/i.test(msg)) return { kind: 'context', modelPauseMs: 0, text: 'Unterhaltung zu lang für dieses Modell' };
  if (s === 404 || s === 400 || s === 422) return { kind: 'model', modelPauseMs: 30 * 60e3, text: 'Modell nicht verfügbar' };
  if (s === 402) return { kind: 'credits', modelPauseMs: 6 * 3600e3, text: 'Guthaben nötig' };
  if (s === 408) return { kind: 'timeout', modelPauseMs: 3 * 60e3, text: 'Zeitüberschreitung' };
  return { kind: 'other', modelPauseMs: 2 * 60e3, text: msg ? msg.slice(0, 120) : 'Fehler' };
}

function msUntilTomorrowUtc() {
  const now = new Date();
  const t = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1, 0, 5);
  return t - now.getTime();
}

// Schlüssel aus beliebigem Text herausfischen (für den Import aus der API-Datei).
function extractKeys(text) {
  const found = {};
  let rest = String(text);
  for (const [id, p] of Object.entries(PROVIDERS)) {
    const m = rest.match(p.keyPattern);
    if (m && m.length) { found[id] = m[0]; rest = rest.split(m[0]).join(' '); }
  }
  // Schlüsselartige Texte, die keinem Anbieter zugeordnet werden konnten (nur Anfang zeigen).
  const unknown = (rest.match(/\b(?:sk-[A-Za-z0-9_\-]{16,}|[A-Za-z]{2,6}[-_][A-Za-z0-9_\-]{24,})/g) || []).map(k => k.slice(0, 6) + '…');
  return { found, unknown };
}

module.exports = { isOllama, ollamaInfo, toOllamaMessages, netHint, netDetail, setTurboEndpoint, turboName, setLocalEndpoint, rankList, PROVIDERS, ProviderError, listModels, streamChat, classifyError, extractKeys };
