// Schaltplan-Zeichner: Das Modell liefert nur Bauteile und Verbindungen, FreeChat zeichnet daraus
// einen sauberen Verdrahtungsplan (SVG) mit Stückliste und Verbindungstabelle als HTML-Datei.

const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

const BOARD_NAMES = {
  'esp32': 'ESP32 DevKit', 'esp32-devkit': 'ESP32 DevKit', 'esp32-s3': 'ESP32-S3', 'esp32-s3-zero': 'ESP32-S3-Zero',
  'esp32-c3': 'ESP32-C3', 'esp32-c3-mini': 'ESP32-C3 SuperMini', 'esp32-c6': 'ESP32-C6', 'esp32-cam': 'ESP32-CAM',
  'arduino-uno': 'Arduino Uno', 'arduino-nano': 'Arduino Nano', 'raspberry-pi-pico': 'Raspberry Pi Pico'
};

const PALETTE = ['#1e6fd9', '#1a9e4b', '#e0a800', '#8e44ad', '#00a3a3', '#d35400', '#c2185b', '#6d4c41', '#2e7d32', '#5c6bc0', '#00897b', '#f06292'];
const netColor = (names, i) => {
  const s = names.join(' ').toUpperCase();
  if (/\bGND\b|MASSE|\bVSS\b|\bMINUS\b|\b0V\b/.test(s)) return { c: '#222222', n: 'schwarz' };
  if (/3V3|3\.3V|3,3V/.test(s)) return { c: '#e53935', n: 'rot' };
  if (/\b5V\b|\bVIN\b|\bVBUS\b|\bVCC\b|\bVDD\b|12V|\bPLUS\b|\bV\+/.test(s)) return { c: '#ef6c00', n: 'orange' };
  const names2 = ['blau', 'grün', 'gelb', 'lila', 'türkis', 'dunkelorange', 'pink', 'braun', 'dunkelgrün', 'indigo', 'petrol', 'rosa'];
  return { c: PALETTE[i % PALETTE.length], n: names2[i % names2.length] };
};
const COLOR_WORDS = { schwarz: '#222222', rot: '#e53935', orange: '#ef6c00', blau: '#1e6fd9', grün: '#1a9e4b', gruen: '#1a9e4b', gelb: '#e0a800', lila: '#8e44ad', violett: '#8e44ad', weiß: '#9e9e9e', weiss: '#9e9e9e', grau: '#757575', braun: '#6d4c41', türkis: '#00a3a3', pink: '#c2185b' };

const ICONS = [
  [/display|oled|lcd|tft/i, '🖥'], [/\bled\b|leuchtdiode/i, '💡'], [/widerstand|resistor|^r$/i, '▭'], [/taster|button|schalter|switch/i, '🔘'], [/poti|potentiometer/i, '🎛'],
  [/relais|relay/i, '🔌'], [/motor|servo/i, '⚙️'], [/display|oled|lcd|tft/i, '🖥'], [/sensor|dht|bme|bmp|ds18|ultraschall|hc-sr/i, '🌡'],
  [/buzzer|summer|piezo|lautsprecher/i, '🔊'], [/kondensator|capacitor|elko/i, '⫴'], [/transistor|mosfet/i, '⏚'], [/diode/i, '▷'],
  [/akku|batterie|battery|netzteil|spannung/i, '🔋'], [/can|transceiver|sn65|mcp2515|tja/i, '🚗'], [/stecker|buchse|klemme|connector|header/i, '🔗']
];
const iconFor = t => (ICONS.find(([re]) => re.test(t || '')) || [null, '◼'])[1];

function pinSort(a, b) {
  const rank = p => /3V3|3\.3/i.test(p) ? 0 : /5V|VIN|VBUS/i.test(p) ? 1 : /GND/i.test(p) ? 2 : 3;
  const num = p => { const m = String(p).match(/(\d+)/); return m ? Number(m[1]) : 999; };
  return rank(a) - rank(b) || num(a) - num(b) || String(a).localeCompare(String(b));
}

// "ESP32.GPIO4" → { dev:'ESP32', pin:'GPIO4' }
function splitEnd(s) {
  const t = String(s || '').trim();
  const i = t.indexOf('.');
  return i > 0 ? { dev: t.slice(0, i).trim(), pin: t.slice(i + 1).trim() } : { dev: t, pin: '' };
}

function buildSchematic(spec) {
  const title = spec.titel || 'Schaltplan';
  const boardKey = String(spec.board || 'esp32').toLowerCase();
  const boardName = BOARD_NAMES[boardKey] || spec.board || 'Mikrocontroller';
  const parts = (spec.bauteile || []).map((p, i) => ({ id: String(p.id || `B${i + 1}`).trim(), typ: p.typ || p.bezeichnung || '', wert: p.wert || '', menge: p.menge || 1, hinweis: p.hinweis || '', bezeichnung: p.bezeichnung || '', pins: (p.pins || []).map(String) }));
  const partIds = new Set(parts.map(p => p.id.toUpperCase()));
  const boardIds = new Set(['ESP32', 'MCU', 'BOARD', 'ESP', 'ARDUINO', 'PICO', String(spec.board_id || '').toUpperCase()].filter(Boolean));
  const isBoard = dev => !partIds.has(dev.toUpperCase()) && (boardIds.has(dev.toUpperCase()) || /esp|board|mcu|arduino|pico/i.test(dev));

  const conns = (spec.verbindungen || []).map(c => ({ a: splitEnd(c.von), b: splitEnd(c.nach), farbe: c.farbe, hinweis: c.hinweis || '' })).filter(c => c.a.dev && c.b.dev);
  // Board-Verbindung immer als a
  for (const c of conns) if (!isBoard(c.a.dev) && isBoard(c.b.dev)) [c.a, c.b] = [c.b, c.a];

  // Pins sammeln
  const boardPins = new Set();
  const partPins = new Map(parts.map(p => [p.id.toUpperCase(), [...p.pins]]));
  const touch = e => {
    if (isBoard(e.dev)) { boardPins.add(e.pin || '?'); return; }
    const k = e.dev.toUpperCase();
    if (!partPins.has(k)) { parts.push({ id: e.dev, typ: '', wert: '', menge: 1, hinweis: '', pins: [] }); partPins.set(k, []); partIds.add(k); }
    const list = partPins.get(k);
    if (e.pin && !list.includes(e.pin)) list.push(e.pin);
  };
  conns.forEach(c => { touch(c.a); touch(c.b); });
  const bPins = [...boardPins].sort(pinSort);

  // Netze (zusammenhängende Verbindungen) für Kabelfarben
  const key = e => (isBoard(e.dev) ? 'BOARD' : e.dev.toUpperCase()) + '.' + e.pin;
  const parent = {};
  const find = x => (parent[x] === undefined ? (parent[x] = x) : parent[x] === x ? x : (parent[x] = find(parent[x])));
  conns.forEach(c => { parent[find(key(c.a))] = find(key(c.b)); });
  const nets = new Map();
  conns.forEach(c => { const r = find(key(c.a)); if (!nets.has(r)) nets.set(r, []); nets.get(r).push(c.a.pin, c.b.pin); });
  const netCol = new Map(); let ci = 0;
  for (const [r, names] of nets) { const col = netColor(names, /GND|3V3|3\.3|5V|VIN|VCC|VDD|VBUS|12V/i.test(names.join(' ')) ? 0 : ci++); netCol.set(r, col); }

  // Geometrie
  const PIN_H = 26, TOP = 70, BOARD_X = 30, BOARD_W = 190;
  const boardH = Math.max(160, 60 + bPins.length * PIN_H);
  const nWires = conns.length;
  const CH_START = BOARD_X + BOARD_W + 30, CH_STEP = 14;
  const PARTS_X = CH_START + Math.max(1, nWires) * CH_STEP + 40;
  const PART_W = 250;
  const pinY = {};
  bPins.forEach((p, i) => { pinY['BOARD.' + p] = { x: BOARD_X + BOARD_W, y: TOP + 50 + i * PIN_H }; });
  // Bauteil-Pins liegen immer genau zwischen zwei Board-Pin-Zeilen → keine Linien auf gleicher Höhe
  let y = TOP + 15;
  const GAP = 32; // 46 + 32 = 78 = 3 × PIN_H, damit das Raster stimmt
  const partBoxes = parts.map(p => {
    const pins = partPins.get(p.id.toUpperCase()) || [];
    const h = 46 + Math.max(1, pins.length) * PIN_H;
    const box = { p, pins, x: PARTS_X, y, h };
    pins.forEach((pin, i) => { pinY[p.id.toUpperCase() + '.' + pin] = { x: PARTS_X, y: y + 40 + i * PIN_H + 8 }; });
    y += h + GAP;
    return box;
  });
  const height = Math.max(TOP + boardH + 40, y + 20);
  const width = PARTS_X + PART_W + 30;

  // SVG
  const svg = [];
  svg.push(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" font-family="Segoe UI, Arial, sans-serif">`);
  svg.push(`<rect width="100%" height="100%" fill="#fbfaf7"/>`);
  svg.push(`<text x="${BOARD_X}" y="36" font-size="20" font-weight="600" fill="#222">${esc(title)}</text>`);
  // Board
  svg.push(`<g><rect x="${BOARD_X}" y="${TOP}" width="${BOARD_W}" height="${boardH}" rx="10" fill="#1f3b57" stroke="#0f2236" stroke-width="2"/>`);
  svg.push(`<rect x="${BOARD_X + 55}" y="${TOP + 12}" width="80" height="22" rx="3" fill="#cfd8dc"/><text x="${BOARD_X + 95}" y="${TOP + 27}" text-anchor="middle" font-size="10" fill="#37474f">ESP</text>`);
  svg.push(`<text x="${BOARD_X + 14}" y="${TOP + boardH - 14}" font-size="13" font-weight="600" fill="#fff">${esc(boardName)}</text>`);
  for (const p of bPins) {
    const pt = pinY['BOARD.' + p];
    svg.push(`<rect x="${pt.x - 10}" y="${pt.y - 6}" width="12" height="12" rx="2" fill="#d4af37" stroke="#8d6e15"/><text x="${pt.x - 16}" y="${pt.y + 4}" text-anchor="end" font-size="12" fill="#fff" font-family="Consolas, monospace">${esc(p)}</text>`);
  }
  svg.push('</g>');
  // Bauteile
  for (const b of partBoxes) {
    svg.push(`<g><rect x="${b.x}" y="${b.y}" width="${PART_W}" height="${b.h}" rx="9" fill="#ffffff" stroke="#b0aca4" stroke-width="1.5"/>`);
    svg.push(`<text x="${b.x + 14}" y="${b.y + 24}" font-size="15">${iconFor(b.p.typ + ' ' + b.p.id)}</text>`);
    svg.push(`<text x="${b.x + 38}" y="${b.y + 22}" font-size="14" font-weight="600" fill="#222">${esc(b.p.id)}</text>`);
    svg.push(`<text x="${b.x + 38}" y="${b.y + 37}" font-size="11.5" fill="#666">${esc([b.p.typ, b.p.wert].filter(Boolean).join(' · ').slice(0, 38))}</text>`);
    b.pins.forEach(pin => {
      const pt = pinY[b.p.id.toUpperCase() + '.' + pin];
      svg.push(`<rect x="${pt.x - 2}" y="${pt.y - 6}" width="12" height="12" rx="2" fill="#d4af37" stroke="#8d6e15"/><text x="${pt.x + 18}" y="${pt.y + 4}" font-size="12" fill="#333" font-family="Consolas, monospace">${esc(pin)}</text>`);
    });
    svg.push('</g>');
  }
  // Kabel
  const rows = [];
  const order = conns.map((c, i) => i).sort((i, j) => {
    const a = pinY[key(conns[i].a)], b = pinY[key(conns[j].a)];
    const ta = pinY[key(conns[i].b)], tb = pinY[key(conns[j].b)];
    return (a && b ? a.y - b.y : 0) || (ta && tb ? tb.y - ta.y : 0);
  });
  const chan = {}; order.forEach((ci, k) => { chan[ci] = k; });
  conns.forEach((c, i) => {
    const A = pinY[key(c.a)], B = pinY[key(c.b)];
    if (!A || !B) return;
    const net = netCol.get(find(key(c.a)));
    const col = (c.farbe && COLOR_WORDS[String(c.farbe).toLowerCase()]) || net.c;
    const colName = c.farbe || net.n;
    const x = CH_START + chan[i] * CH_STEP;
    const d = `M${A.x + 2},${A.y} H${x} V${B.y} H${B.x - 2}`;
    svg.push(`<path d="${d}" fill="none" stroke="#fff" stroke-width="6" stroke-linejoin="round" opacity=".9"/><path d="${d}" fill="none" stroke="${col}" stroke-width="3" stroke-linejoin="round"/>`);
    svg.push(`<circle cx="${A.x + 2}" cy="${A.y}" r="3.5" fill="${col}"/><circle cx="${B.x - 2}" cy="${B.y}" r="3.5" fill="${col}"/>`);
    rows.push({ von: (isBoard(c.a.dev) ? boardName : c.a.dev) + (c.a.pin ? ' · ' + c.a.pin : ''), nach: c.b.dev + (c.b.pin ? ' · ' + c.b.pin : ''), farbe: colName, col, hinweis: c.hinweis });
  });
  svg.push('</svg>');

  // Stückliste
  const bom = [{ pos: 1, id: '—', bauteil: boardName, typ: 'Mikrocontroller', wert: '', menge: 1, hinweis: '' }]
    .concat(parts.map((p, i) => ({ pos: i + 2, id: p.id, bauteil: p.bezeichnung || p.typ || p.id, typ: p.typ, wert: p.wert, menge: p.menge, hinweis: p.hinweis })));
  if (conns.length) bom.push({ pos: bom.length + 1, id: '—', bauteil: 'Steckbrücken / Jumper-Kabel', typ: 'Kabel', wert: '', menge: conns.length, hinweis: 'je nach Aufbau (Breadboard)' });

  const html = `<!DOCTYPE html>
<html lang="de"><head><meta charset="utf-8"><title>${esc(title)}</title>
<style>
body{font-family:"Segoe UI",Arial,sans-serif;background:#f3f1ec;color:#222;margin:0;padding:24px}
.wrap{max-width:${Math.max(900, width + 40)}px;margin:0 auto}
h1{font-size:24px;margin:0 0 4px} .sub{color:#666;margin:0 0 18px}
.card{background:#fff;border:1px solid #ddd8cf;border-radius:12px;padding:16px 18px;margin-bottom:18px;overflow-x:auto}
h2{font-size:17px;margin:0 0 10px}
table{border-collapse:collapse;width:100%;font-size:14px} th,td{border-bottom:1px solid #eee;padding:7px 9px;text-align:left} th{background:#f6f4ef}
.sw{display:inline-block;width:22px;height:6px;border-radius:3px;vertical-align:middle;margin-right:6px}
ul{margin:0;padding-left:20px} li{margin:4px 0}
.foot{color:#999;font-size:12px;text-align:center;margin-top:10px}
@media print{body{background:#fff;padding:0}.card{border:none;break-inside:avoid}}
</style></head><body><div class="wrap">
<h1>${esc(title)}</h1>${spec.beschreibung ? `<p class="sub">${esc(spec.beschreibung)}</p>` : ''}
<div class="card">${svg.join('\n')}</div>
<div class="card"><h2>Stückliste</h2><table><tr><th>Pos.</th><th>Kürzel</th><th>Bauteil</th><th>Wert</th><th>Menge</th><th>Hinweis</th></tr>
${bom.map(r => `<tr><td>${r.pos}</td><td>${esc(r.id)}</td><td>${esc(r.bauteil)}</td><td>${esc(r.wert)}</td><td>${esc(r.menge)}</td><td>${esc(r.hinweis)}</td></tr>`).join('\n')}
</table></div>
<div class="card"><h2>Verbindungen</h2><table><tr><th>#</th><th>Von</th><th>Nach</th><th>Kabel</th><th>Hinweis</th></tr>
${rows.map((r, i) => `<tr><td>${i + 1}</td><td>${esc(r.von)}</td><td>${esc(r.nach)}</td><td><span class="sw" style="background:${r.col}"></span>${esc(r.farbe)}</td><td>${esc(r.hinweis)}</td></tr>`).join('\n')}
</table></div>
${(spec.hinweise || []).length ? `<div class="card"><h2>Hinweise</h2><ul>${spec.hinweise.map(h => `<li>${esc(h)}</li>`).join('')}</ul></div>` : ''}
<div class="foot">Erstellt mit FreeChat · Plan vor dem Einschalten bitte prüfen (Spannungen, Polung, Vorwiderstände).</div>
</div></body></html>`;
  return { html, bom, verbindungen: rows.length, bauteile: parts.length, boardName };
}

module.exports = { buildSchematic };
