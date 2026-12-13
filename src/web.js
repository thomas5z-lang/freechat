// Websuche und Webseiten lesen – kostenlos, ohne Schlüssel (Bing, DuckDuckGo, Wikipedia als Notnagel), optional mit Brave-Search-Schlüssel.
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36';

function decodeEntities(s) {
  return String(s)
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)));
}
const stripTags = s => decodeEntities(String(s).replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();

async function withTimeout(fetchImpl, url, opts = {}, ms = 15000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  try { return await fetchImpl(url, { ...opts, signal: ctrl.signal, redirect: 'follow' }); }
  finally { clearTimeout(t); }
}

async function searchDuckDuckGo(query, fetchImpl) {
  const res = await withTimeout(fetchImpl, 'https://html.duckduckgo.com/html/', {
    method: 'POST',
    headers: { 'User-Agent': UA, 'Content-Type': 'application/x-www-form-urlencoded', 'Accept-Language': 'de-DE,de;q=0.9,en;q=0.7' },
    body: 'q=' + encodeURIComponent(query) + '&kl=de-de'
  });
  if (!res.ok) throw new Error('DuckDuckGo HTTP ' + res.status);
  const html = await res.text();
  const out = [];
  const re = /<a[^>]+class="result__a"[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g;
  const hits = [];
  let m;
  while ((m = re.exec(html))) hits.push({ href: m[1], title: m[2], end: re.lastIndex, start: m.index });
  for (let i = 0; i < hits.length && out.length < 8; i++) {
    const h = hits[i];
    const block = html.slice(h.end, i + 1 < hits.length ? hits[i + 1].start : h.end + 3000);
    const sn = block.match(/class="result__snippet"[^>]*>([\s\S]*?)<\/(a|div|td)>/);
    let url = decodeEntities(h.href);
    const u = url.match(/[?&]uddg=([^&]+)/);
    if (u) url = decodeURIComponent(u[1]);
    if (url.startsWith('//')) url = 'https:' + url;
    if (/duckduckgo\.com\/y\.js|ad_provider|ad_domain/.test(url)) continue; // Werbung überspringen
    out.push({ titel: stripTags(h.title), url, auszug: stripTags(sn ? sn[1] : '') });
  }
  if (!out.length && /anomaly|captcha|challenge/i.test(html)) throw new Error('DuckDuckGo verlangt gerade eine Bot-Prüfung');
  return out;
}

function decodeBingUrl(href) {
  let url = decodeEntities(href);
  const m = url.match(/[?&]u=a1([^&]+)/);
  if (m) {
    try { url = Buffer.from(m[1].replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'); } catch {}
  }
  return url;
}

async function searchBing(query, fetchImpl) {
  const res = await withTimeout(fetchImpl, 'https://www.bing.com/search?setlang=de&cc=de&q=' + encodeURIComponent(query), {
    headers: { 'User-Agent': UA, 'Accept-Language': 'de-DE,de;q=0.9,en;q=0.7' }
  });
  if (!res.ok) throw new Error('Bing HTTP ' + res.status);
  const html = await res.text();
  const blocks = html.split(/<li class="b_algo"/).slice(1);
  const out = [];
  for (const b0 of blocks) {
    const b = b0.split(/<\/li>\s*<li class="b_/)[0];
    const h = b.match(/<h2[^>]*>\s*<a[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/);
    if (!h) continue;
    const url = decodeBingUrl(h[1]);
    if (!/^https?:\/\//.test(url) || /bing\.com\/(aclick|ck\/a)/.test(url)) continue;
    const after = b.slice(b.indexOf(h[0]) + h[0].length);
    const sn = after.match(/<p[^>]*>([\s\S]*?)<\/p>/);
    out.push({ titel: stripTags(h[2]), url, auszug: stripTags(sn ? sn[1] : '').replace(/^(Web|\d{1,2}\.\d{1,2}\.\d{4})\s*·?\s*/, '') });
    if (out.length >= 8) break;
  }
  return out;
}

async function searchBrave(query, key, fetchImpl) {
  const res = await withTimeout(fetchImpl, 'https://api.search.brave.com/res/v1/web/search?count=8&search_lang=de&q=' + encodeURIComponent(query), {
    headers: { Accept: 'application/json', 'X-Subscription-Token': key }
  });
  if (!res.ok) throw new Error('Brave HTTP ' + res.status);
  const j = await res.json();
  return ((j.web && j.web.results) || []).slice(0, 8).map(r => ({ titel: stripTags(r.title), url: r.url, auszug: stripTags(r.description || '') }));
}

async function webSearch(query, { braveKey, fetchImpl = fetch } = {}) {
  const q = String(query || '').trim();
  if (!q) return { ok: false, fehler: 'Kein Suchbegriff' };
  const errors = [];
  if (braveKey) {
    try { const r = await searchBrave(q, braveKey, fetchImpl); if (r.length) return { ok: true, quelle: 'Brave', ergebnisse: r }; } catch (e) { errors.push(e.message); }
  }
  try { const r = await searchBing(q, fetchImpl); if (r.length) return { ok: true, quelle: 'Bing', ergebnisse: r }; errors.push('Bing: keine Treffer'); } catch (e) { errors.push(e.message); }
  try { const r = await searchDuckDuckGo(q, fetchImpl); if (r.length) return { ok: true, quelle: 'DuckDuckGo', ergebnisse: r }; errors.push('DuckDuckGo: keine Treffer'); } catch (e) { errors.push(e.message); }
  // Notnagel: Wikipedia-Suche
  try {
    const res = await withTimeout(fetchImpl, 'https://de.wikipedia.org/w/api.php?action=query&list=search&format=json&srlimit=6&srsearch=' + encodeURIComponent(q), { headers: { 'User-Agent': 'FreeChat/0.2' } });
    const j = await res.json();
    const r = ((j.query && j.query.search) || []).map(x => ({ titel: x.title, url: 'https://de.wikipedia.org/wiki/' + encodeURIComponent(x.title.replace(/ /g, '_')), auszug: stripTags(x.snippet) }));
    if (r.length) return { ok: true, quelle: 'Wikipedia', ergebnisse: r, hinweis: 'Websuche nicht erreichbar (' + errors.join('; ') + '), Wikipedia-Treffer' };
  } catch (e) { errors.push('Wikipedia: ' + e.message); }
  return { ok: false, fehler: 'Suche fehlgeschlagen: ' + errors.join('; ') };
}

async function readPage(url, { fetchImpl = fetch, maxChars = 9000 } = {}) {
  let u = String(url || '').trim();
  if (!/^https?:\/\//i.test(u)) u = 'https://' + u;
  let host;
  try { host = new URL(u).hostname; } catch { return { ok: false, fehler: 'Ungültige Adresse' }; }
  // Keine Adressen im eigenen Netzwerk abrufen
  if (/^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.|\[?::1\]?$|0\.0\.0\.0)/i.test(host)) return { ok: false, fehler: 'Adressen im lokalen Netzwerk werden nicht abgerufen' };
  // Wikipedia & Co. wollen einen ehrlichen Absender statt Browser-Kennung
  const BOT_UA = 'FreeChat/0.2 (https://github.com/thomas5z-lang/freechat)';
  const honest = /(^|\.)(wikipedia|wikimedia|wiktionary|wikidata)\.org$/i.test(host);
  let res = await withTimeout(fetchImpl, u, { headers: { 'User-Agent': honest ? BOT_UA : UA, 'Accept-Language': 'de-DE,de;q=0.9,en;q=0.7' } }, 20000);
  if ((res.status === 403 || res.status === 429) && !honest) {
    res = await withTimeout(fetchImpl, u, { headers: { 'User-Agent': BOT_UA, 'Accept-Language': 'de-DE,de;q=0.9,en;q=0.7' } }, 20000);
  }
  if (!res.ok) return { ok: false, fehler: 'HTTP ' + res.status + (res.status === 403 || res.status === 429 ? ' (Seite blockiert automatische Abrufe – nimm ein anderes Suchergebnis)' : '') };
  const type = res.headers.get('content-type') || '';
  let raw = await res.text();
  if (!/html|xml|text|json/i.test(type)) return { ok: false, fehler: 'Kein Text (' + type + ')' };
  let title = '';
  if (/html/i.test(type)) {
    const t = raw.match(/<title[^>]*>([\s\S]*?)<\/title>/i); title = t ? stripTags(t[1]) : '';
    raw = raw
      .replace(/<(script|style|noscript|svg|template|iframe)[\s\S]*?<\/\1>/gi, ' ')
      .replace(/<(nav|footer|header|aside|form)[\s\S]*?<\/\1>/gi, ' ')
      .replace(/<!--[\s\S]*?-->/g, ' ')
      .replace(/\s(data-[\w-]+|style|class|title|alt)=("[^"]*"|'[^']*')/gi, ''); // Attribute mit „>“ darin würden sonst als Text durchrutschen
    const main = raw.match(/<(main|article)[\s\S]*?<\/\1>/i);
    if (main && main[0].length > 1500) raw = main[0];
    raw = raw.replace(/<\/(p|div|h[1-6]|li|tr|br|section)>/gi, '\n').replace(/<br\s*\/?>/gi, '\n').replace(/<li[^>]*>/gi, '• ');
    raw = decodeEntities(raw.replace(/<[^>]+>/g, ' ')).replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n\n').trim();
  }
  return { ok: true, url: res.url || u, titel: title, inhalt: raw.length > maxChars ? raw.slice(0, maxChars) + '\n…(gekürzt)' : raw };
}

module.exports = { webSearch, readPage };
