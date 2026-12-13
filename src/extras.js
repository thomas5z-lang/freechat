// Erweiterungen für Büro, Alltag und Modding.
// Jede Gruppe lässt sich in den Einstellungen (Verhalten → Erweiterungen) abschalten, damit kleine Modelle nicht
// mit zu vielen Werkzeugen überfordert werden. Alles Erstellte landet im Dateien-Ordner auf dem Stick.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFile } = require('child_process');
const ExcelJS = require('exceljs');
const JSZip = require('jszip');

const fn = (name, description, properties, required = []) => ({ type: 'function', function: { name, description, parameters: { type: 'object', properties, required } } });
const str = description => ({ type: 'string', description });
const num = description => ({ type: 'number', description });
const DIAGRAMM = {
  type: 'object',
  description: 'Optional: Diagramm als Bild ins Blatt einfügen. Daten kommen aus dem Blatt (Zeile 1 = Überschriften).',
  properties: {
    typ: { type: 'string', enum: ['balken', 'linie', 'kreis'] },
    titel: { type: 'string' },
    kategorien_spalte: { type: 'string', description: 'Spaltenbuchstabe der Beschriftungen, z. B. "A"' },
    werte_spalten: { type: 'array', items: { type: 'string' }, description: 'Spaltenbuchstaben der Zahlen, z. B. ["B","C"]' },
    blatt: { type: 'string', description: 'Name des Blatts (Standard: erstes Blatt)' }
  },
  required: ['typ', 'kategorien_spalte', 'werte_spalten']
};

/* ===================== Werkzeug-Beschreibungen ===================== */

const BUERO_TOOLS = [
  fn('powerpoint_erstellen', 'Erstellt eine PowerPoint-Präsentation (.pptx) mit Titelfolie und Inhaltsfolien. Pro Folie kurze Stichpunkte (max. 6), keine langen Sätze.', {
    dateiname: str('z. B. "Vortrag-Solar.pptx"'),
    titel: str('Titel der Präsentation (Titelfolie)'),
    untertitel: str('optional, z. B. Name oder Datum'),
    folien: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          titel: { type: 'string' },
          punkte: { type: 'array', items: { type: 'string' }, description: 'Stichpunkte' },
          rechts: { type: 'array', items: { type: 'string' }, description: 'optional: zweite Spalte mit Stichpunkten' },
          tabelle: { type: 'array', items: { type: 'array', items: { type: 'string' } }, description: 'optional: Tabelle, erste Zeile = Überschriften' },
          notizen: { type: 'string', description: 'optional: Sprechernotizen' }
        },
        required: ['titel']
      }
    },
    farbe: str('optional: Akzentfarbe als Hex, z. B. "E10600"')
  }, ['titel', 'folien']),
  fn('word_bearbeiten', 'Bearbeitet eine vorhandene Word-Datei (.docx) aus dem Dateien-Ordner (z. B. einen Anhang) und speichert eine KOPIE „… (bearbeitet).docx“ – das Original bleibt unverändert. Vorher mit „datei_lesen“ lesen. Für Rechtschreibkorrektur: jeden fehlerhaften Satz/Absatzteil als „alt“ und die korrigierte Fassung als „neu“ angeben.', {
    datei: str('Pfad im Dateien-Ordner, z. B. "Anhaenge/Bewerbung.docx"'),
    ersetzen: { type: 'array', items: { type: 'object', properties: { alt: { type: 'string' }, neu: { type: 'string' } }, required: ['alt', 'neu'] }, description: 'Textstellen ersetzen (genauer Wortlaut aus der Datei)' },
    anhaengen: str('optional: Text, der am Ende als neue Absätze angefügt wird (Zeilenumbrüche = neue Absätze)')
  }, ['datei']),
  fn('excel_bearbeiten', 'Bearbeitet eine vorhandene Excel-Datei (.xlsx) und speichert eine KOPIE „… (bearbeitet).xlsx“ – das Original bleibt unverändert. Vorher mit „datei_lesen“ lesen (zeigt Zeilennummern). Formeln mit englischen Funktionsnamen und Komma, z. B. "=SUM(B2:B10)".', {
    datei: str('Pfad im Dateien-Ordner, z. B. "Anhaenge/Kosten.xlsx"'),
    blatt: str('optional: Name des Blatts (Standard: erstes Blatt)'),
    zellen: { type: 'array', items: { type: 'object', properties: { zelle: { type: 'string', description: 'z. B. "D1"' }, wert: { type: 'string', description: 'Text, Zahl oder Formel mit "="' } }, required: ['zelle', 'wert'] }, description: 'einzelne Zellen setzen' },
    spalte_fuellen: { type: 'array', items: { type: 'object', properties: { bereich: { type: 'string', description: 'z. B. "D2:D20"' }, formel: { type: 'string', description: 'Formel mit {r} für die Zeilennummer, z. B. "=B{r}*C{r}"' } }, required: ['bereich', 'formel'] }, description: 'eine Formel über viele Zeilen' },
    zeilen_anhaengen: { type: 'array', items: { type: 'array', items: {} }, description: 'neue Zeilen am Ende' },
    diagramm: DIAGRAMM
  }, ['datei']),
  fn('email_entwurf', 'Erstellt einen E-Mail-Entwurf und öffnet ihn im Mailprogramm des PCs (z. B. Outlook) – optional mit Anhängen aus dem Dateien-Ordner. Der Nutzer prüft und sendet selbst; FreeChat sendet NIE selbst.', {
    an: str('Empfänger-Adresse(n), mehrere mit Komma; leer lassen, wenn unbekannt'),
    betreff: str('Betreff'),
    text: str('Text der E-Mail inkl. Anrede und Gruß'),
    anhaenge: { type: 'array', items: { type: 'string' }, description: 'optional: Dateien aus dem Dateien-Ordner, z. B. ["Brief-Kuendigung.pdf"]' }
  }, ['betreff', 'text']),
  fn('termin_erstellen', 'Erstellt einen Kalendertermin als .ics-Datei. Ein Doppelklick trägt ihn in Outlook, Google- oder Apple-Kalender ein. Uhrzeiten in Ortszeit.', {
    titel: str('Titel des Termins'),
    beginn: str('Datum und Uhrzeit, z. B. "2026-12-11T14:00" (ganztägig: nur "2026-12-11")'),
    ende: str('optional, gleiches Format; sonst Dauer'),
    dauer_minuten: num('optional, Standard 60'),
    ort: str('optional'),
    beschreibung: str('optional'),
    erinnerung_minuten: num('optional: Erinnerung so viele Minuten vorher (z. B. 30)')
  }, ['titel', 'beginn']),
  fn('pdf_aus_office', 'Wandelt eine Word- oder Excel-Datei aus dem Dateien-Ordner in ein PDF um (mit installiertem Microsoft Office originalgetreu, sonst vereinfacht).', {
    datei: str('z. B. "Anhaenge/Angebot.docx"')
  }, ['datei']),
  fn('qr_code_erstellen', 'Erstellt einen QR-Code als PNG und SVG (z. B. für Links, Text, Kontakt oder WLAN-Zugang).', {
    inhalt: str('Text oder Link für den QR-Code (leer lassen bei WLAN)'),
    wlan: { type: 'object', properties: { ssid: { type: 'string' }, passwort: { type: 'string' }, verschluesselung: { type: 'string', enum: ['WPA', 'WEP', 'nopass'] } }, description: 'optional: WLAN-Zugang' },
    beschriftung: str('optional: Text unter dem QR-Code'),
    dateiname: str('optional, z. B. "WLAN-Gaeste"')
  })
];
// Diagramm-Option auch beim Erstellen neuer Excel-Dateien
const EXCEL_DIAGRAMM_PARAM = DIAGRAMM;

const ALLTAG_TOOLS = [
  fn('erinnerung_stellen', 'Stellt eine Erinnerung: Zur Zeit erscheint eine Windows-Benachrichtigung (nur solange FreeChat geöffnet ist; verpasste Erinnerungen werden beim nächsten Start gezeigt).', {
    text: str('Woran erinnert werden soll'),
    in_minuten: num('in so vielen Minuten'),
    zeitpunkt: str('oder fester Zeitpunkt, z. B. "2026-12-08T18:30"')
  }, ['text']),
  fn('erinnerungen_verwalten', 'Zeigt offene Erinnerungen an oder löscht eine.', {
    aktion: { type: 'string', enum: ['anzeigen', 'loeschen'] },
    nummer: num('bei „loeschen“: Nummer aus der Liste')
  }, ['aktion']),
  fn('rechnen', 'Rechnet EXAKT mit Code statt zu schätzen. Immer benutzen für Rechnungen, Prozente, Einheiten-Umrechnung und Elektronik-Formeln. Genau EINE der drei Arten angeben.', {
    ausdruck: str('Rechenausdruck mit Punkt als Dezimaltrenner, z. B. "(1250*0.19)+12.5", "sqrt(2)^3", "15% * 80", "sin(30)" (Winkel in Grad). Funktionen: sqrt, abs, round(x,n), min, max, sin, cos, tan, asin, acos, atan, ln, log, exp, pi, e'),
    umrechnen: { type: 'object', properties: { wert: { type: 'number' }, von: { type: 'string' }, nach: { type: 'string' } }, required: ['wert', 'von', 'nach'], description: 'Einheiten, z. B. {wert:5, von:"mi", nach:"km"}; °C/°F/K, km/h, mph, kWh, PS, kW, bar, psi, GB, MiB …' },
    elektronik: {
      type: 'object',
      description: 'Elektronik-Formeln. formel = "vorwiderstand" (u_versorgung, u_led, i_ma), "spannungsteiler" (u_ein + r1 + r2 → u_aus, oder u_ein + u_aus + r2 → r1), "ohm" (zwei von u, i_ma, r), "akku_laufzeit" (kapazitaet_mah, strom_ma), "rc_zeit" (r, c_uf)',
      properties: { formel: { type: 'string', enum: ['vorwiderstand', 'spannungsteiler', 'ohm', 'akku_laufzeit', 'rc_zeit'] }, u_versorgung: { type: 'number' }, u_led: { type: 'number' }, i_ma: { type: 'number' }, u_ein: { type: 'number' }, u_aus: { type: 'number' }, r1: { type: 'number' }, r2: { type: 'number' }, u: { type: 'number' }, r: { type: 'number' }, kapazitaet_mah: { type: 'number' }, strom_ma: { type: 'number' }, c_uf: { type: 'number' } },
      required: ['formel']
    }
  })
];

const MODDING_TOOLS = [
  fn('minecraft_addon_erstellen', 'Erstellt ein Minecraft-Bedrock-Add-on (.mcaddon) aus Verhaltens- (BP) und Ressourcen-Paket (RP). manifest.json, UUIDs und Paket-Symbol werden AUTOMATISCH erzeugt – nicht selbst schreiben. Alle .json-Dateien müssen gültiges JSON sein. Ein Doppelklick auf die Datei importiert das Add-on in Minecraft.', {
    name: str('Name des Add-ons'),
    beschreibung: str('kurze Beschreibung'),
    verhalten_dateien: { type: 'array', items: { type: 'object', properties: { pfad: { type: 'string', description: 'z. B. "items/rubin.json", "recipes/rubin.json", "scripts/main.js"' }, inhalt: { type: 'string' } }, required: ['pfad', 'inhalt'] } },
    ressourcen_dateien: { type: 'array', items: { type: 'object', properties: { pfad: { type: 'string', description: 'z. B. "texts/de_DE.lang", "textures/item_texture.json"' }, inhalt: { type: 'string' } }, required: ['pfad', 'inhalt'] } },
    skript_einstieg: str('optional: Skriptdatei im BP, z. B. "scripts/main.js" (Script-API)'),
    skript_api_version: str('optional: Version von @minecraft/server, Standard "1.16.0"')
  }, ['name']),
  fn('ls_mod_erstellen', 'Erstellt eine Skript-Mod für den Landwirtschafts-Simulator 25 als fertige ZIP (FS25_Name.zip) mit modDesc.xml und Symbol. modDesc.xml wird AUTOMATISCH erzeugt – nur die Lua-Dateien schreiben.', {
    name: str('Mod-Name ohne Leerzeichen, z. B. "AutoLicht" (wird zu FS25_AutoLicht)'),
    titel: str('Anzeigename im Spiel'),
    beschreibung: str('Beschreibung (Deutsch)'),
    autor: str('optional'),
    version: str('optional, Standard "1.0.0.0"'),
    lua_dateien: { type: 'array', items: { type: 'object', properties: { pfad: { type: 'string', description: 'z. B. "scripts/AutoLicht.lua"' }, inhalt: { type: 'string' } }, required: ['pfad', 'inhalt'] } },
    weitere_dateien: { type: 'array', items: { type: 'object', properties: { pfad: { type: 'string' }, inhalt: { type: 'string' } }, required: ['pfad', 'inhalt'] }, description: 'optional, z. B. XML-Dateien' },
    multiplayer: { type: 'boolean', description: 'optional: mehrspielerfähig' },
    in_mods_ordner_kopieren: { type: 'boolean', description: 'optional: zusätzlich in den LS25-Mods-Ordner des PCs kopieren (fragt nach)' }
  }, ['name', 'lua_dateien'])
];

/* ===================== Hilfen ===================== */

const xmlEsc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const safeBase = (s, fallback) => String(s || fallback).replace(/\.[a-z0-9]{2,5}$/i, '').replace(/[^\wäöüÄÖÜß -]/g, '').trim().replace(/\s+/g, '-').slice(0, 60) || fallback;
const colNum = letters => String(letters).toUpperCase().split('').reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0);
const parseCell = ref => { const m = String(ref).trim().toUpperCase().match(/^([A-Z]{1,3})(\d+)$/); if (!m) throw new Error('Ungültige Zelle: ' + ref); return { col: colNum(m[1]), row: Number(m[2]) }; };
const decodeXml = s => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');

function cellValue(v) {
  if (v === null || v === undefined) return null;
  if (typeof v === 'number' || typeof v === 'boolean') return v;
  const s = String(v);
  if (s.startsWith('=')) return { formula: s.slice(1) };
  if (/^-?\d+(?:[.,]\d+)?$/.test(s.trim())) return Number(s.trim().replace(',', '.'));
  return s;
}

/* ---------- Diagramm als SVG ---------- */
const PALETTE = ['#E10600', '#4A90C2', '#6BA368', '#E2B33C', '#9B6BC2', '#C25B7A'];
function chartSvg({ typ = 'balken', titel = '', labels = [], series = [] }, W = 760, H = 420) {
  const esc = xmlEsc;
  let out = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="Segoe UI, Arial, sans-serif"><rect width="${W}" height="${H}" fill="#fff"/>`;
  out += `<text x="${W / 2}" y="28" text-anchor="middle" font-size="18" font-weight="600" fill="#222">${esc(titel)}</text>`;
  if (typ === 'kreis') {
    const vals = (series[0] || { values: [] }).values.map(v => Math.max(0, Number(v) || 0));
    const sum = vals.reduce((a, b) => a + b, 0) || 1;
    const cx = 230, cy = H / 2 + 14, r = 150;
    let a0 = -Math.PI / 2;
    vals.forEach((v, i) => {
      const a1 = a0 + (v / sum) * Math.PI * 2;
      const large = a1 - a0 > Math.PI ? 1 : 0;
      const p = (a) => `${cx + r * Math.cos(a)},${cy + r * Math.sin(a)}`;
      out += vals.length === 1 ? `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${PALETTE[0]}"/>` : `<path d="M${cx},${cy} L${p(a0)} A${r},${r} 0 ${large} 1 ${p(a1)} Z" fill="${PALETTE[i % PALETTE.length]}" stroke="#fff" stroke-width="2"/>`;
      out += `<rect x="430" y="${70 + i * 26}" width="14" height="14" fill="${PALETTE[i % PALETTE.length]}"/><text x="452" y="${82 + i * 26}" font-size="14" fill="#333">${esc(labels[i])} – ${(v / sum * 100).toFixed(1).replace('.', ',')} %</text>`;
      a0 = a1;
    });
    return out + '</svg>';
  }
  const L = 70, R = 20, T = 50, B = 80;
  const all = series.flatMap(s => s.values.map(v => Number(v) || 0));
  let max = Math.max(0, ...all), min = Math.min(0, ...all);
  if (max === min) max = min + 1;
  const pw = W - L - R, ph = H - T - B;
  const y = v => T + ph - ((v - min) / (max - min)) * ph;
  for (let i = 0; i <= 5; i++) {
    const v = min + (max - min) * i / 5;
    out += `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" stroke="#e5e5e5"/><text x="${L - 8}" y="${y(v) + 4}" text-anchor="end" font-size="12" fill="#666">${Number(v.toPrecision(4)).toLocaleString('de-DE')}</text>`;
  }
  const n = Math.max(1, labels.length), slot = pw / n;
  labels.forEach((lb, i) => { out += `<text x="${L + slot * i + slot / 2}" y="${H - B + 18}" text-anchor="end" font-size="12" fill="#444" transform="rotate(-30 ${L + slot * i + slot / 2} ${H - B + 18})">${esc(String(lb).slice(0, 18))}</text>`; });
  if (typ === 'linie') {
    series.forEach((s, k) => {
      const pts = s.values.map((v, i) => `${L + slot * i + slot / 2},${y(Number(v) || 0)}`);
      out += `<polyline points="${pts.join(' ')}" fill="none" stroke="${PALETTE[k % PALETTE.length]}" stroke-width="3"/>`;
      pts.forEach(p => { const [px, py] = p.split(','); out += `<circle cx="${px}" cy="${py}" r="4" fill="${PALETTE[k % PALETTE.length]}"/>`; });
    });
  } else {
    const bw = Math.max(4, (slot * 0.75) / Math.max(1, series.length));
    series.forEach((s, k) => s.values.forEach((v, i) => {
      const val = Number(v) || 0, x = L + slot * i + slot * 0.125 + bw * k;
      out += `<rect x="${x}" y="${Math.min(y(val), y(0))}" width="${bw - 2}" height="${Math.abs(y(val) - y(0))}" fill="${PALETTE[k % PALETTE.length]}"/>`;
    }));
  }
  out += `<line x1="${L}" x2="${W - R}" y1="${y(0)}" y2="${y(0)}" stroke="#999"/>`;
  series.forEach((s, k) => { out += `<rect x="${L + k * 150}" y="${H - 22}" width="12" height="12" fill="${PALETTE[k % PALETTE.length]}"/><text x="${L + k * 150 + 18}" y="${H - 12}" font-size="13" fill="#333">${esc(String(s.name).slice(0, 18))}</text>`; });
  return out + '</svg>';
}

function cellText(v) {
  if (v === null || v === undefined) return '';
  if (typeof v === 'object') { if ('result' in v) return v.result; if (v.richText) return v.richText.map(t => t.text).join(''); if (v.text) return v.text; return ''; }
  return v;
}

async function addChart(wb, spec, renderPng) {
  const ws = (spec.blatt && wb.getWorksheet(spec.blatt)) || wb.worksheets[0];
  if (!ws) throw new Error('Kein Tabellenblatt für das Diagramm');
  const kc = colNum(spec.kategorien_spalte || 'A');
  const vcs = (spec.werte_spalten || []).map(colNum);
  if (!vcs.length) throw new Error('Diagramm: werte_spalten fehlen');
  const labels = [], series = vcs.map(c => ({ name: String(cellText(ws.getRow(1).getCell(c).value) || ''), values: [] }));
  for (let r = 2; r <= ws.rowCount; r++) {
    const row = ws.getRow(r);
    const lb = cellText(row.getCell(kc).value);
    const vals = vcs.map(c => Number(cellText(row.getCell(c).value)));
    if ((lb === '' || lb === null) && vals.every(v => !Number.isFinite(v))) continue;
    if (/^(summe|gesamt|total)/i.test(String(lb))) continue; // Summenzeile nicht mitzeichnen
    labels.push(String(lb));
    vals.forEach((v, i) => series[i].values.push(Number.isFinite(v) ? v : 0));
  }
  const svg = chartSvg({ typ: spec.typ, titel: spec.titel || '', labels, series });
  if (!renderPng) return { svg, eingefuegt: false };
  const png = await renderPng(svg, 760, 420);
  const id = wb.addImage({ buffer: png, extension: 'png' });
  const lastCol = Math.max(ws.columnCount, ...vcs, kc);
  ws.addImage(id, { tl: { col: lastCol + 1, row: 1 }, ext: { width: 760, height: 420 } });
  return { svg, eingefuegt: true };
}

/* ---------- Rechner ---------- */
function evaluate(expr) {
  const src = String(expr || '').replace(/\s+/g, '').replace(/×/g, '*').replace(/÷/g, '/').replace(/−/g, '-');
  if (!src) throw new Error('Leerer Ausdruck');
  if (src.length > 500) throw new Error('Ausdruck zu lang');
  let i = 0;
  const deg = x => x * Math.PI / 180, rad = x => x * 180 / Math.PI;
  const FUN = {
    sqrt: Math.sqrt, abs: Math.abs, exp: Math.exp, ln: Math.log, log: Math.log10, floor: Math.floor, ceil: Math.ceil,
    sin: x => Math.sin(deg(x)), cos: x => Math.cos(deg(x)), tan: x => Math.tan(deg(x)),
    asin: x => rad(Math.asin(x)), acos: x => rad(Math.acos(x)), atan: x => rad(Math.atan(x)),
    round: (x, n = 0) => { const f = 10 ** n; return Math.round(x * f) / f; }, min: Math.min, max: Math.max
  };
  const CONST = { pi: Math.PI, e: Math.E };
  const peek = () => src[i];
  const expect = ch => { if (src[i] !== ch) throw new Error(`„${ch}“ erwartet an Stelle ${i + 1}`); i++; };
  function expression() { let v = term(); while (peek() === '+' || peek() === '-') { const op = src[i++]; const r = term(); v = op === '+' ? v + r : v - r; } return v; }
  function term() { let v = power(); while (peek() === '*' || peek() === '/') { const op = src[i++]; const r = power(); v = op === '*' ? v * r : v / r; } return v; }
  function power() { const b = unary(); if (peek() === '^') { i++; return b ** power(); } return b; }
  function unary() { if (peek() === '-') { i++; return -unary(); } if (peek() === '+') { i++; return unary(); } return postfix(); }
  function postfix() { let v = primary(); while (peek() === '%') { i++; v = v / 100; } return v; }
  function primary() {
    if (peek() === '(') { i++; const v = expression(); expect(')'); return v; }
    const num = src.slice(i).match(/^(\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?/i);
    if (num) { i += num[0].length; return Number(num[0]); }
    const id = src.slice(i).match(/^[a-z]+/i);
    if (id) {
      const name = id[0].toLowerCase(); i += id[0].length;
      if (peek() === '(') {
        if (!FUN[name]) throw new Error('Unbekannte Funktion: ' + name);
        i++; const args = [];
        if (peek() !== ')') { args.push(expression()); while (peek() === ',' || peek() === ';') { i++; args.push(expression()); } }
        expect(')'); return FUN[name](...args);
      }
      if (name in CONST) return CONST[name];
      throw new Error('Unbekannter Name: ' + name);
    }
    throw new Error(`Unerwartetes Zeichen „${peek() || 'Ende'}“ an Stelle ${i + 1}`);
  }
  const v = expression();
  if (i < src.length) throw new Error(`Unerwartetes Zeichen „${src[i]}“ an Stelle ${i + 1}`);
  if (!Number.isFinite(v)) throw new Error('Ergebnis ist keine endliche Zahl (z. B. Division durch 0)');
  return v;
}

// Einheiten: Faktor zur Basiseinheit je Größe
const UNITS = {
  laenge: { m: 1, mm: 1e-3, cm: 1e-2, dm: 0.1, km: 1e3, um: 1e-6, in: 0.0254, zoll: 0.0254, ft: 0.3048, fuss: 0.3048, yd: 0.9144, mi: 1609.344, meile: 1609.344, sm: 1852, nm: 1e-9 },
  masse: { kg: 1, g: 1e-3, mg: 1e-6, t: 1000, lb: 0.45359237, pfund: 0.5, oz: 0.028349523125 },
  volumen: { l: 1, ml: 1e-3, cl: 1e-2, dl: 0.1, m3: 1000, cm3: 1e-3, gal: 3.785411784, 'gal_uk': 4.54609, floz: 0.0295735 },
  flaeche: { m2: 1, cm2: 1e-4, mm2: 1e-6, km2: 1e6, ha: 1e4, ar: 100, ft2: 0.09290304, acre: 4046.8564224 },
  geschwindigkeit: { 'm/s': 1, 'km/h': 1 / 3.6, mph: 0.44704, kn: 0.514444, knoten: 0.514444 },
  energie: { j: 1, kj: 1e3, mj: 1e6, wh: 3600, kwh: 3.6e6, mwh: 3.6e9, cal: 4.184, kcal: 4184 },
  leistung: { w: 1, kw: 1e3, mw: 1e6, ps: 735.49875, hp: 745.69987 },
  druck: { pa: 1, hpa: 100, kpa: 1e3, mbar: 100, bar: 1e5, psi: 6894.757, atm: 101325 },
  daten: { b: 1, kb: 1e3, mb: 1e6, gb: 1e9, tb: 1e12, kib: 1024, mib: 1024 ** 2, gib: 1024 ** 3, tib: 1024 ** 4, bit: 0.125, kbit: 125, mbit: 125000, gbit: 1.25e8 },
  zeit: { s: 1, ms: 1e-3, min: 60, h: 3600, std: 3600, d: 86400, tag: 86400, woche: 604800, jahr: 31557600 }
};
const ALIAS = { 'µm': 'um', meter: 'm', kilometer: 'km', zentimeter: 'cm', millimeter: 'mm', inch: 'in', '"': 'in', feet: 'ft', foot: 'ft', liter: 'l', gramm: 'g', kilogramm: 'kg', tonne: 't', 'm²': 'm2', 'qm': 'm2', 'm³': 'm3', 'km²': 'km2', 'kmh': 'km/h', 'kmh/h': 'km/h', sekunde: 's', minute: 'min', stunde: 'h', byte: 'b' };
function convert(wert, von, nach) {
  const norm = u => { const k = String(u).trim().toLowerCase().replace(/\s+/g, ''); return ALIAS[k] || k; };
  const a = norm(von), b = norm(nach);
  const temp = { c: 'c', '°c': 'c', celsius: 'c', f: 'f', '°f': 'f', fahrenheit: 'f', k: 'k', kelvin: 'k' };
  if (temp[a] && temp[b] && !(a === 'k' && UNITS.masse[b])) {
    const toC = { c: v => v, f: v => (v - 32) * 5 / 9, k: v => v - 273.15 }[temp[a]](wert);
    return { c: toC, f: toC * 9 / 5 + 32, k: toC + 273.15 }[temp[b]];
  }
  for (const [gr, tab] of Object.entries(UNITS)) if (a in tab && b in tab) return { wert: wert * tab[a] / tab[b], groesse: gr };
  throw new Error(`Umrechnung von „${von}“ nach „${nach}“ nicht möglich (unbekannte oder unpassende Einheiten)`);
}

const E12 = [1.0, 1.2, 1.5, 1.8, 2.2, 2.7, 3.3, 3.9, 4.7, 5.6, 6.8, 8.2];
const E24 = [1.0, 1.1, 1.2, 1.3, 1.5, 1.6, 1.8, 2.0, 2.2, 2.4, 2.7, 3.0, 3.3, 3.6, 3.9, 4.3, 4.7, 5.1, 5.6, 6.2, 6.8, 7.5, 8.2, 9.1];
function nextE(r, series) { // nächster Normwert ≥ r
  const dec = 10 ** Math.floor(Math.log10(r));
  for (const m of [...series, 10]) { const v = m * dec; if (v >= r - 1e-9) return Number(v.toPrecision(3)); }
  return r;
}
const fmtR = r => r >= 1e6 ? (r / 1e6).toLocaleString('de-DE', { maximumFractionDigits: 2 }) + ' MΩ' : r >= 1e3 ? (r / 1e3).toLocaleString('de-DE', { maximumFractionDigits: 2 }) + ' kΩ' : r.toLocaleString('de-DE', { maximumFractionDigits: 2 }) + ' Ω';
const fmtN = (v, d = 4) => Number(v.toPrecision(d)).toLocaleString('de-DE', { maximumFractionDigits: 6 });

function electronics(p) {
  const f = p.formel;
  if (f === 'vorwiderstand') {
    const { u_versorgung: U, u_led: Uf, i_ma } = p;
    if (!(U > Uf) || !(i_ma > 0)) throw new Error('u_versorgung muss größer als u_led sein und i_ma > 0');
    const r = (U - Uf) / (i_ma / 1000), e12 = nextE(r, E12), e24 = nextE(r, E24);
    const pR = (U - Uf) * (U - Uf) / e12;
    return { widerstand_genau: fmtR(r), normwert_E12: fmtR(e12), normwert_E24: fmtR(e24), strom_mit_E12: fmtN((U - Uf) / e12 * 1000, 3) + ' mA', verlustleistung: fmtN(pR * 1000, 3) + ' mW', empfehlung: pR > 0.2 ? 'mind. 0,5-W-Widerstand' : pR > 0.1 ? '0,25-W-Widerstand reicht knapp – besser 0,5 W' : '0,25-W-Widerstand reicht' };
  }
  if (f === 'spannungsteiler') {
    const { u_ein, r1, r2, u_aus } = p;
    if (u_ein > 0 && r1 > 0 && r2 > 0) return { u_aus: fmtN(u_ein * r2 / (r1 + r2)) + ' V', querstrom: fmtN(u_ein / (r1 + r2) * 1000, 3) + ' mA' };
    if (u_ein > 0 && u_aus > 0 && r2 > 0 && u_aus < u_ein) { const R1 = r2 * (u_ein - u_aus) / u_aus; return { r1_genau: fmtR(R1), r1_E24: fmtR(nextE(R1, E24)), u_aus_mit_E24: fmtN(u_ein * r2 / (nextE(R1, E24) + r2)) + ' V' }; }
    throw new Error('Angeben: u_ein + r1 + r2 (→ u_aus) oder u_ein + u_aus + r2 (→ r1)');
  }
  if (f === 'ohm') {
    let { u, i_ma, r } = p; const i = i_ma !== undefined ? i_ma / 1000 : undefined;
    if (u !== undefined && i !== undefined) return { r: fmtR(u / i), leistung: fmtN(u * i * 1000) + ' mW' };
    if (u !== undefined && r !== undefined) return { i: fmtN(u / r * 1000) + ' mA', leistung: fmtN(u * u / r * 1000) + ' mW' };
    if (i !== undefined && r !== undefined) return { u: fmtN(i * r) + ' V', leistung: fmtN(i * i * r * 1000) + ' mW' };
    throw new Error('Zwei von u, i_ma, r angeben');
  }
  if (f === 'akku_laufzeit') {
    const { kapazitaet_mah: c, strom_ma: s } = p;
    if (!(c > 0 && s > 0)) throw new Error('kapazitaet_mah und strom_ma angeben');
    const h = c / s;
    return { laufzeit_theoretisch: fmtN(h, 3) + ' h', laufzeit_realistisch: fmtN(h * 0.8, 3) + ' h (≈ 80 % nutzbar)', in_tagen: fmtN(h * 0.8 / 24, 3) + ' Tage' };
  }
  if (f === 'rc_zeit') {
    const { r, c_uf } = p;
    if (!(r > 0 && c_uf > 0)) throw new Error('r (Ohm) und c_uf angeben');
    const tau = r * c_uf / 1e6;
    return { tau: fmtN(tau * 1000) + ' ms', auf_63_prozent: fmtN(tau * 1000) + ' ms', fast_voll_5tau: fmtN(tau * 5000) + ' ms', grenzfrequenz: fmtN(1 / (2 * Math.PI * tau)) + ' Hz' };
  }
  throw new Error('Unbekannte Formel');
}

/* ---------- Word bearbeiten (Absatzweise, Format des Absatzes bleibt) ---------- */
function editDocxXml(xml, ersetzen = [], anhaengen = '') {
  const done = new Array(ersetzen.length).fill(0);
  let out = xml.replace(/<w:p[ >][\s\S]*?<\/w:p>/g, para => {
    const parts = [...para.matchAll(/(<w:t(?: [^>]*)?>)([^<]*)(<\/w:t>)/g)];
    if (!parts.length) return para;
    const text = parts.map(m => decodeXml(m[2])).join('');
    let neu = text;
    ersetzen.forEach((e, k) => { if (e && e.alt && neu.includes(e.alt)) { neu = neu.split(e.alt).join(e.neu ?? ''); done[k]++; } });
    if (neu === text) return para;
    let first = true;
    return para.replace(/(<w:t)(?: [^>]*)?(>)([^<]*)(<\/w:t>)/g, (m, a, b, c, d) => {
      if (first) { first = false; return `<w:t xml:space="preserve">${xmlEsc(neu).replace(/&quot;/g, '"')}</w:t>`; }
      return '<w:t></w:t>';
    });
  });
  if (anhaengen && String(anhaengen).trim()) {
    const paras = String(anhaengen).split(/\r?\n/).map(l => `<w:p><w:r><w:t xml:space="preserve">${xmlEsc(l).replace(/&quot;/g, '"')}</w:t></w:r></w:p>`).join('');
    out = out.replace(/(<w:sectPr[\s\S]*?<\/w:sectPr>\s*<\/w:body>)/, paras + '$1');
    if (!out.includes(paras)) out = out.replace('</w:body>', paras + '</w:body>');
  }
  return { xml: out, nichtGefunden: ersetzen.filter((e, k) => !done[k]).map(e => e.alt) };
}

/* ---------- E-Mail als .eml-Entwurf ---------- */
const b64 = s => Buffer.from(String(s), 'utf8').toString('base64');
const encWord = s => /^[\x20-\x7e]*$/.test(s) ? s : `=?UTF-8?B?${b64(s)}?=`;
const wrap76 = s => s.replace(/(.{76})/g, '$1\r\n');
const MIME = { '.pdf': 'application/pdf', '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.txt': 'text/plain', '.ics': 'text/calendar', '.zip': 'application/zip', '.html': 'text/html' };
function buildEml({ an = '', betreff = '', text = '', anhaenge = [] }) {
  const boundary = 'FreeChat-' + crypto.randomBytes(8).toString('hex');
  const head = [
    'X-Unsent: 1', // Outlook öffnet die Datei als bearbeitbaren Entwurf
    `To: ${String(an).split(/[;,]/).map(s => s.trim()).filter(Boolean).join(', ')}`,
    `Subject: ${encWord(betreff)}`,
    'MIME-Version: 1.0',
    `Date: ${new Date().toUTCString()}`
  ];
  const body = wrap76(b64(String(text).replace(/\r?\n/g, '\r\n')));
  if (!anhaenge.length) return [...head, 'Content-Type: text/plain; charset=UTF-8', 'Content-Transfer-Encoding: base64', '', body, ''].join('\r\n');
  const parts = [...head, `Content-Type: multipart/mixed; boundary="${boundary}"`, '', `--${boundary}`, 'Content-Type: text/plain; charset=UTF-8', 'Content-Transfer-Encoding: base64', '', body];
  for (const a of anhaenge) {
    const name = path.basename(a.full);
    parts.push(`--${boundary}`, `Content-Type: ${MIME[path.extname(name).toLowerCase()] || 'application/octet-stream'}; name="${encWord(name)}"`, 'Content-Transfer-Encoding: base64', `Content-Disposition: attachment; filename="${encWord(name)}"; filename*=UTF-8''${encodeURIComponent(name)}`, '', wrap76(fs.readFileSync(a.full).toString('base64')));
  }
  parts.push(`--${boundary}--`, '');
  return parts.join('\r\n');
}

/* ---------- Kalender (.ics) ---------- */
function parseLocal(s) {
  const m = String(s || '').trim().match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{1,2}):(\d{2}))?/);
  if (!m) throw new Error('Datum bitte als "JJJJ-MM-TT" oder "JJJJ-MM-TTTHH:MM" angeben');
  return { y: +m[1], mo: +m[2], d: +m[3], h: m[4] !== undefined ? +m[4] : null, mi: m[5] !== undefined ? +m[5] : 0 };
}
const p2 = n => String(n).padStart(2, '0');
const icsEsc = s => String(s || '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
function buildIcs({ titel, beginn, ende, dauer_minuten, ort, beschreibung, erinnerung_minuten }) {
  const b = parseLocal(beginn);
  const allDay = b.h === null;
  const start = new Date(b.y, b.mo - 1, b.d, b.h || 0, b.mi);
  let end;
  if (ende) { const e = parseLocal(ende); end = new Date(e.y, e.mo - 1, e.d, e.h ?? 0, e.mi); }
  else end = allDay ? new Date(b.y, b.mo - 1, b.d + 1) : new Date(start.getTime() + (Number(dauer_minuten) || 60) * 60e3);
  if (end <= start) end = new Date(start.getTime() + (allDay ? 864e5 : 3600e3));
  const fmt = (d, dateOnly) => dateOnly ? `${d.getFullYear()}${p2(d.getMonth() + 1)}${p2(d.getDate())}` : `${d.getFullYear()}${p2(d.getMonth() + 1)}${p2(d.getDate())}T${p2(d.getHours())}${p2(d.getMinutes())}00`;
  const now = new Date();
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//ZeroCool//FreeChat//DE', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'BEGIN:VEVENT',
    `UID:${crypto.randomUUID()}@freechat`, `DTSTAMP:${now.toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z')}`,
    allDay ? `DTSTART;VALUE=DATE:${fmt(start, true)}` : `DTSTART:${fmt(start)}`,
    allDay ? `DTEND;VALUE=DATE:${fmt(end, true)}` : `DTEND:${fmt(end)}`,
    `SUMMARY:${icsEsc(titel)}`];
  if (ort) lines.push(`LOCATION:${icsEsc(ort)}`);
  if (beschreibung) lines.push(`DESCRIPTION:${icsEsc(beschreibung)}`);
  if (Number(erinnerung_minuten) > 0) lines.push('BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${icsEsc(titel)}`, `TRIGGER:-PT${Math.round(Number(erinnerung_minuten))}M`, 'END:VALARM');
  lines.push('END:VEVENT', 'END:VCALENDAR', '');
  return { ics: lines.join('\r\n'), start, end, allDay };
}

/* ---------- Office → PDF über installiertes Microsoft Office ---------- */
function officeToPdf(src, dest) {
  return new Promise(resolve => {
    if (process.platform !== 'win32') return resolve({ ok: false, fehler: 'nur unter Windows' });
    const ext = path.extname(src).toLowerCase();
    const ps = ext === '.docx' || ext === '.doc'
      ? `$ErrorActionPreference='Stop'; $w=New-Object -ComObject Word.Application; $w.Visible=$false; try { $d=$w.Documents.Open($env:FC_SRC,$false,$true); $d.ExportAsFixedFormat($env:FC_DEST,17); $d.Close($false) } finally { $w.Quit() }`
      : `$ErrorActionPreference='Stop'; $x=New-Object -ComObject Excel.Application; $x.Visible=$false; $x.DisplayAlerts=$false; try { $b=$x.Workbooks.Open($env:FC_SRC,0,$true); $b.ExportAsFixedFormat(0,$env:FC_DEST); $b.Close($false) } finally { $x.Quit() }`;
    // Pfade über Umgebungsvariablen – nie in den Befehl einsetzen
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', ps], { windowsHide: true, timeout: 120000, env: { ...process.env, FC_SRC: src, FC_DEST: dest } }, (err, stdout, stderr) => {
      if (!err && fs.existsSync(dest)) return resolve({ ok: true });
      resolve({ ok: false, fehler: String(stderr || (err && err.message) || 'unbekannt').slice(0, 300) });
    });
  });
}

/* ---------- Symbol-Bild (PNG) für Add-ons ---------- */
function iconSvg(text, size = 256, color = '#E10600') {
  const t = xmlEsc(String(text || '?').replace(/^FS25_/, '').slice(0, 2).toUpperCase());
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}"><rect width="${size}" height="${size}" rx="${size * 0.18}" fill="${color}"/><text x="50%" y="56%" dominant-baseline="middle" text-anchor="middle" font-family="Segoe UI, Arial" font-weight="700" font-size="${size * 0.42}" fill="#ffffff">${t}</text></svg>`;
}
// Unkomprimiertes DDS (A8R8G8B8) aus BGRA-Pixeln – LS erwartet Symbole als .dds
function ddsFromBgra(bgra, w, h) {
  const head = Buffer.alloc(128);
  head.write('DDS ', 0, 'ascii');
  head.writeUInt32LE(124, 4); head.writeUInt32LE(0x1 | 0x2 | 0x4 | 0x8 | 0x1000, 8); head.writeUInt32LE(h, 12); head.writeUInt32LE(w, 16);
  head.writeUInt32LE(w * 4, 20); head.writeUInt32LE(32, 76); head.writeUInt32LE(0x41, 80); head.writeUInt32LE(32, 88);
  head.writeUInt32LE(0x00ff0000, 92); head.writeUInt32LE(0x0000ff00, 96); head.writeUInt32LE(0x000000ff, 100); head.writeUInt32LE(0xff000000, 104);
  head.writeUInt32LE(0x1000, 108);
  return Buffer.concat([head, bgra]);
}

/* ===================== Ausführung ===================== */

class Extras {
  constructor(runner) { this.r = runner; } // runner: ToolRunner (resolveSafe, uniquePath, rel, store, ask)

  names() { return new Set([...BUERO_TOOLS, ...ALLTAG_TOOLS, ...MODDING_TOOLS].map(t => t.function.name)); }

  out(name, ext) { // Zieldatei im Dateien-Ordner (eindeutig)
    const full = this.r.uniquePath(this.r.resolveSafe(name.toLowerCase().endsWith(ext) ? name : name + ext));
    fs.mkdirSync(path.dirname(full), { recursive: true });
    return full;
  }
  copyName(src) { // „… (bearbeitet).ext“ neben dem Original
    const ext = path.extname(src);
    return this.r.uniquePath(src.slice(0, -ext.length) + ' (bearbeitet)' + ext);
  }

  async run(name, a, ctx) {
    switch (name) {
      case 'powerpoint_erstellen': return this.pptx(a);
      case 'word_bearbeiten': return this.wordEdit(a);
      case 'excel_bearbeiten': return this.excelEdit(a, ctx);
      case 'email_entwurf': return this.mail(a, ctx);
      case 'termin_erstellen': return this.termin(a);
      case 'pdf_aus_office': return this.officePdf(a, ctx);
      case 'qr_code_erstellen': return this.qr(a, ctx);
      case 'erinnerung_stellen': return this.reminder(a, ctx);
      case 'erinnerungen_verwalten': return this.reminders(a, ctx);
      case 'rechnen': return this.calc(a);
      case 'minecraft_addon_erstellen': return this.mcaddon(a, ctx);
      case 'ls_mod_erstellen': return this.lsMod(a, ctx);
    }
    return null;
  }

  async pptx({ dateiname, titel, untertitel, folien = [], farbe }) {
    const PptxGenJS = require('pptxgenjs');
    const accent = /^[0-9a-f]{6}$/i.test(String(farbe || '').replace('#', '')) ? String(farbe).replace('#', '') : 'E10600';
    const p = new PptxGenJS();
    p.layout = 'LAYOUT_WIDE'; p.author = 'FreeChat'; p.title = String(titel || '');
    const font = 'Segoe UI';
    const t = p.addSlide();
    t.background = { color: '1F1E1D' };
    t.addShape(p.ShapeType.rect, { x: 0.8, y: 3.05, w: 1.4, h: 0.08, fill: { color: accent } });
    t.addText(String(titel || ''), { x: 0.8, y: 1.4, w: 11.7, h: 1.5, fontFace: font, fontSize: 40, bold: true, color: 'FFFFFF', valign: 'bottom' });
    if (untertitel) t.addText(String(untertitel), { x: 0.8, y: 3.3, w: 11.7, h: 0.8, fontFace: font, fontSize: 20, color: 'C9C6BB' });
    let n = 1;
    for (const f of (Array.isArray(folien) ? folien : [])) {
      const s = p.addSlide();
      s.background = { color: 'FFFFFF' };
      s.addShape(p.ShapeType.rect, { x: 0, y: 0, w: 0.18, h: 7.5, fill: { color: accent } });
      s.addText(String(f.titel || ''), { x: 0.6, y: 0.35, w: 12, h: 0.9, fontFace: font, fontSize: 30, bold: true, color: '1F1E1D' });
      s.addText(String(++n), { x: 12.3, y: 6.9, w: 0.8, h: 0.4, fontFace: font, fontSize: 11, color: '999999', align: 'right' });
      const bullets = list => (list || []).map(x => ({ text: String(x), options: { bullet: { indent: 18 }, breakLine: true } }));
      if (Array.isArray(f.tabelle) && f.tabelle.length) {
        const rows = f.tabelle.map((r, i) => (Array.isArray(r) ? r : [r]).map(c => ({ text: String(c ?? ''), options: i === 0 ? { bold: true, color: 'FFFFFF', fill: { color: accent } } : {} })));
        s.addTable(rows, { x: 0.6, y: 1.5, w: 12.1, fontFace: font, fontSize: 14, border: { type: 'solid', color: 'DDDDDD', pt: 1 }, autoPage: false });
        if (f.punkte && f.punkte.length) s.addText(bullets(f.punkte), { x: 0.6, y: 5.6, w: 12.1, h: 1.2, fontFace: font, fontSize: 16, color: '333333' });
      } else if (Array.isArray(f.rechts) && f.rechts.length) {
        s.addText(bullets(f.punkte), { x: 0.6, y: 1.5, w: 5.9, h: 5.2, fontFace: font, fontSize: 20, color: '333333', valign: 'top', paraSpaceAfter: 8 });
        s.addShape(p.ShapeType.line, { x: 6.67, y: 1.6, w: 0, h: 4.8, line: { color: 'DDDDDD', width: 1 } });
        s.addText(bullets(f.rechts), { x: 6.9, y: 1.5, w: 5.9, h: 5.2, fontFace: font, fontSize: 20, color: '333333', valign: 'top', paraSpaceAfter: 8 });
      } else if (f.punkte && f.punkte.length) {
        s.addText(bullets(f.punkte), { x: 0.6, y: 1.5, w: 12.1, h: 5.3, fontFace: font, fontSize: f.punkte.length > 6 ? 18 : 22, color: '333333', valign: 'top', paraSpaceAfter: 10 });
      }
      if (f.notizen) s.addNotes(String(f.notizen));
    }
    const full = this.out(safeBase(dateiname || titel, 'Praesentation'), '.pptx');
    fs.writeFileSync(full, await p.write({ outputType: 'nodebuffer' }));
    return { ok: true, datei: this.r.rel(full), art: 'powerpoint', folien: n };
  }

  async wordEdit({ datei, ersetzen = [], anhaengen = '' }) {
    const src = this.r.resolveSafe(datei, { mustExist: true });
    if (path.extname(src).toLowerCase() !== '.docx') return { ok: false, fehler: 'Nur .docx-Dateien können bearbeitet werden.' };
    const zip = await JSZip.loadAsync(fs.readFileSync(src));
    const docFile = zip.file('word/document.xml');
    if (!docFile) return { ok: false, fehler: 'Keine gültige Word-Datei' };
    const list = (Array.isArray(ersetzen) ? ersetzen : []).filter(e => e && typeof e.alt === 'string' && e.alt);
    const r = editDocxXml(await docFile.async('string'), list, anhaengen);
    if (r.nichtGefunden.length === list.length && list.length && !anhaengen) return { ok: false, fehler: 'Keine der Textstellen wurde gefunden. Den genauen Wortlaut mit „datei_lesen“ prüfen (Textstellen innerhalb eines Absatzes).', nicht_gefunden: r.nichtGefunden.slice(0, 10) };
    zip.file('word/document.xml', r.xml);
    const full = this.copyName(src);
    fs.writeFileSync(full, await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }));
    return { ok: true, datei: this.r.rel(full), art: 'word', original_unveraendert: this.r.rel(src), ersetzt: list.length - r.nichtGefunden.length, nicht_gefunden: r.nichtGefunden.length ? r.nichtGefunden.slice(0, 10) : undefined };
  }

  async excelEdit({ datei, blatt, zellen = [], spalte_fuellen = [], zeilen_anhaengen = [], diagramm }, ctx) {
    const src = this.r.resolveSafe(datei, { mustExist: true });
    if (path.extname(src).toLowerCase() !== '.xlsx') return { ok: false, fehler: 'Nur .xlsx-Dateien können bearbeitet werden.' };
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.readFile(src);
    const ws = (blatt && wb.getWorksheet(blatt)) || wb.worksheets[0];
    if (!ws) return { ok: false, fehler: 'Tabellenblatt nicht gefunden' };
    let n = 0;
    for (const z of zellen || []) { const { row, col } = parseCell(z.zelle); ws.getRow(row).getCell(col).value = cellValue(z.wert); n++; }
    for (const s of spalte_fuellen || []) {
      const [a, b] = String(s.bereich).split(':'); const A = parseCell(a), B = parseCell(b || a);
      for (let r = A.row; r <= B.row; r++) for (let c = A.col; c <= B.col; c++) { ws.getRow(r).getCell(c).value = cellValue(String(s.formel).replace(/\{r\}/g, r)); n++; }
    }
    for (const row of zeilen_anhaengen || []) { ws.addRow((Array.isArray(row) ? row : [row]).map(cellValue)); n++; }
    let chart;
    if (diagramm) { chart = await addChart(wb, { blatt: ws.name, ...diagramm }, ctx && ctx.renderPng); }
    const full = this.copyName(src);
    await wb.xlsx.writeFile(full);
    return { ok: true, datei: this.r.rel(full), art: 'excel', original_unveraendert: this.r.rel(src), geaenderte_zellen: n, diagramm: chart ? (chart.eingefuegt ? 'eingefügt' : 'nicht möglich') : undefined };
  }

  async mail({ an, betreff, text, anhaenge = [] }, ctx) {
    const files = (Array.isArray(anhaenge) ? anhaenge : []).map(a => ({ full: this.r.resolveSafe(a, { mustExist: true }) }));
    const eml = buildEml({ an, betreff, text, anhaenge: files });
    const full = this.out('Mails/' + safeBase(betreff, 'Mail'), '.eml');
    fs.writeFileSync(full, eml, 'utf8');
    let geoeffnet = false;
    if (ctx && ctx.openPath) { const err = await ctx.openPath(full); geoeffnet = !err; }
    return { ok: true, datei: this.r.rel(full), art: 'mail', geoeffnet, hinweis: geoeffnet ? 'Der Entwurf ist im Mailprogramm geöffnet – bitte prüfen und selbst senden.' : 'Entwurf gespeichert. Doppelklick öffnet ihn (in Outlook als Entwurf; manche Mailprogramme zeigen .eml-Dateien nur an).' };
  }

  termin(a) {
    const r = buildIcs(a);
    const full = this.out('Termine/' + safeBase(a.titel, 'Termin'), '.ics');
    fs.writeFileSync(full, r.ics, 'utf8');
    const when = r.allDay ? r.start.toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }) + ' (ganztägig)' : r.start.toLocaleString('de-DE', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' }) + ' Uhr';
    return { ok: true, datei: this.r.rel(full), art: 'termin', wann: when, hinweis: 'Doppelklick auf die Datei (oder „Öffnen“) trägt den Termin in den Kalender ein.' };
  }

  async officePdf({ datei }, ctx) {
    const src = this.r.resolveSafe(datei, { mustExist: true });
    const ext = path.extname(src).toLowerCase();
    if (!['.docx', '.doc', '.xlsx', '.xls'].includes(ext)) return { ok: false, fehler: 'Nur Word- oder Excel-Dateien' };
    const dest = this.r.uniquePath(src.slice(0, -ext.length) + '.pdf');
    const viaOffice = await officeToPdf(src, dest);
    if (viaOffice.ok) return { ok: true, datei: this.r.rel(dest), art: 'pdf', weg: 'Microsoft Office (originalgetreu)' };
    if (!ctx || !ctx.toPdf) return { ok: false, fehler: 'Office nicht verfügbar: ' + viaOffice.fehler };
    // Vereinfacht: Inhalt als Text/Tabelle
    const { markdownPage } = require('./letter');
    let md = '';
    if (ext === '.docx') md = await require('./tools').readDocxText(src);
    else if (ext === '.xlsx') {
      const wb = new ExcelJS.Workbook(); await wb.xlsx.readFile(src);
      md = wb.worksheets.map(ws => { const rows = []; ws.eachRow(r => rows.push('| ' + r.values.slice(1).map(v => String(cellText(v) ?? '').replace(/\|/g, '/')).join(' | ') + ' |')); if (rows.length) rows.splice(1, 0, '|' + ' --- |'.repeat((ws.getRow(1).values.length || 2) - 1)); return `## ${ws.name}\n\n` + rows.join('\n'); }).join('\n\n');
    } else return { ok: false, fehler: 'Ohne Microsoft Office können nur .docx und .xlsx umgewandelt werden.' };
    fs.writeFileSync(dest, await ctx.toPdf(markdownPage(path.basename(src, ext), md), { margins: 'default' }));
    return { ok: true, datei: this.r.rel(dest), art: 'pdf', weg: 'vereinfacht (Microsoft Office nicht gefunden – Layout kann abweichen)' };
  }

  async qr({ inhalt, wlan, beschriftung, dateiname }, ctx) {
    const QR = require('qrcode');
    let data = inhalt;
    if (wlan && wlan.ssid) {
      const e = s => String(s || '').replace(/([\\;,:"])/g, '\\$1');
      const typ = wlan.verschluesselung || (wlan.passwort ? 'WPA' : 'nopass');
      data = `WIFI:T:${typ};S:${e(wlan.ssid)};${typ !== 'nopass' ? `P:${e(wlan.passwort)};` : ''};`;
    }
    if (!data) return { ok: false, fehler: 'Kein Inhalt für den QR-Code' };
    const base = 'QR-Codes/' + safeBase(dateiname || beschriftung || (wlan && wlan.ssid ? 'WLAN-' + wlan.ssid : 'QR-Code'), 'QR-Code');
    const qrSvg = await QR.toString(data, { type: 'svg', margin: 2, errorCorrectionLevel: 'M' });
    let svg = qrSvg;
    if (beschriftung) {
      const inner = qrSvg.replace(/^[\s\S]*?<svg[^>]*viewBox="0 0 (\d+) (\d+)"[^>]*>/, '').replace(/<\/svg>\s*$/, '');
      const size = Number((qrSvg.match(/viewBox="0 0 (\d+)/) || [])[1] || 33);
      svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size + 5}" width="600" height="${Math.round(600 * (size + 5) / size)}"><rect width="${size}" height="${size + 5}" fill="#fff"/>${inner}<text x="${size / 2}" y="${size + 3}" text-anchor="middle" font-family="Segoe UI, Arial" font-size="2.6" fill="#000">${xmlEsc(beschriftung)}</text></svg>`;
    }
    const svgPath = this.out(base, '.svg');
    fs.writeFileSync(svgPath, svg, 'utf8');
    const pngPath = svgPath.replace(/\.svg$/, '.png');
    if (beschriftung && ctx && ctx.renderPng) fs.writeFileSync(pngPath, await ctx.renderPng(svg, 600, Math.round(600 * 1.15)));
    else await QR.toFile(pngPath, data, { type: 'png', width: 600, margin: 2 });
    return { ok: true, datei: this.r.rel(pngPath), svg: this.r.rel(svgPath), art: 'bild', inhalt: wlan ? `WLAN „${wlan.ssid}“` : String(data).slice(0, 120) };
  }

  reminder({ text, in_minuten, zeitpunkt }, ctx) {
    if (!ctx || !ctx.reminders) return { ok: false, fehler: 'Erinnerungen sind hier nicht verfügbar' };
    let at;
    if (Number(in_minuten) > 0) at = Date.now() + Number(in_minuten) * 60e3;
    else if (zeitpunkt) { const p = parseLocal(zeitpunkt); at = new Date(p.y, p.mo - 1, p.d, p.h ?? 9, p.mi).getTime(); }
    else return { ok: false, fehler: 'in_minuten oder zeitpunkt angeben' };
    if (at < Date.now() - 60e3) return { ok: false, fehler: 'Der Zeitpunkt liegt in der Vergangenheit' };
    const r = ctx.reminders.add(String(text || 'Erinnerung'), at);
    return { ok: true, art: 'erinnerung', um: new Date(r.at).toLocaleString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) + ' Uhr', hinweis: 'Benachrichtigung kommt, solange FreeChat geöffnet ist.' };
  }

  reminders({ aktion, nummer }, ctx) {
    if (!ctx || !ctx.reminders) return { ok: false, fehler: 'Erinnerungen sind hier nicht verfügbar' };
    const list = ctx.reminders.list();
    if (aktion === 'loeschen') {
      const r = list[Number(nummer) - 1];
      if (!r) return { ok: false, fehler: 'Diese Nummer gibt es nicht', offen: list.length };
      ctx.reminders.remove(r.id);
      return { ok: true, geloescht: r.text };
    }
    return { ok: true, offen: list.map((r, i) => ({ nummer: i + 1, text: r.text, um: new Date(r.at).toLocaleString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) })) };
  }

  calc({ ausdruck, umrechnen, elektronik }) {
    if (ausdruck) { const v = evaluate(ausdruck); return { ok: true, ausdruck, ergebnis: v, ergebnis_de: v.toLocaleString('de-DE', { maximumFractionDigits: 10 }) }; }
    if (umrechnen) {
      const r = convert(Number(umrechnen.wert), umrechnen.von, umrechnen.nach);
      const v = typeof r === 'number' ? r : r.wert;
      return { ok: true, eingabe: `${umrechnen.wert} ${umrechnen.von}`, ergebnis: v, ergebnis_de: `${v.toLocaleString('de-DE', { maximumFractionDigits: 6 })} ${umrechnen.nach}` };
    }
    if (elektronik) return { ok: true, formel: elektronik.formel, ...electronics(elektronik) };
    return { ok: false, fehler: 'ausdruck, umrechnen oder elektronik angeben' };
  }

  async mcaddon({ name, beschreibung = '', verhalten_dateien = [], ressourcen_dateien = [], skript_einstieg, skript_api_version }, ctx) {
    const nm = String(name || 'Mein Add-on').replace(/[^\wäöüÄÖÜß -]/g, '').trim().slice(0, 40) || 'Mein Add-on';
    const bad = [];
    const check = (list, tag) => (Array.isArray(list) ? list : []).filter(f => f && f.pfad).map(f => {
      const p = String(f.pfad).replace(/\\/g, '/').replace(/^\/+/, '').split('/').filter(s => s && s !== '..' && s !== '.').join('/');
      if (/(^|\/)manifest\.json$/i.test(p)) return null; // wird automatisch erzeugt
      if (p.toLowerCase().endsWith('.json')) { try { JSON.parse(String(f.inhalt).replace(/^\uFEFF/, '')); } catch (e) { bad.push(`${tag}/${p}: ${e.message}`); } }
      return { p, inhalt: String(f.inhalt ?? '') };
    }).filter(Boolean);
    const bp = check(verhalten_dateien, 'BP'), rp = check(ressourcen_dateien, 'RP');
    if (bad.length) return { ok: false, fehler: 'Ungültiges JSON – bitte korrigieren und erneut aufrufen', details: bad.slice(0, 8) };
    if (!bp.length && !rp.length) return { ok: false, fehler: 'Keine Dateien angegeben' };
    const uuid = () => crypto.randomUUID();
    const bpId = uuid(), rpId = uuid();
    const ver = [1, 0, 0], engine = [1, 21, 0];
    const rpManifest = { format_version: 2, header: { name: nm + ' RP', description: beschreibung, uuid: rpId, version: ver, min_engine_version: engine }, modules: [{ type: 'resources', uuid: uuid(), version: ver }] };
    const bpManifest = { format_version: 2, header: { name: nm + ' BP', description: beschreibung, uuid: bpId, version: ver, min_engine_version: engine }, modules: [{ type: 'data', uuid: uuid(), version: ver }], dependencies: rp.length ? [{ uuid: rpId, version: ver }] : [] };
    if (skript_einstieg) {
      bpManifest.modules.push({ type: 'script', language: 'javascript', uuid: uuid(), version: ver, entry: String(skript_einstieg).replace(/^\/+/, '') });
      bpManifest.dependencies.push({ module_name: '@minecraft/server', version: String(skript_api_version || '1.16.0') });
    }
    const zip = new JSZip();
    let icon = null;
    if (ctx && ctx.renderPng) { try { icon = await ctx.renderPng(iconSvg(nm, 128), 128, 128); } catch {} }
    const add = (dir, manifest, files) => {
      zip.file(`${dir}/manifest.json`, JSON.stringify(manifest, null, 2));
      if (icon) zip.file(`${dir}/pack_icon.png`, icon);
      for (const f of files) zip.file(`${dir}/${f.p}`, f.inhalt);
    };
    if (bp.length || skript_einstieg) add(`${nm} BP`, bpManifest, bp);
    if (rp.length) add(`${nm} RP`, rpManifest, rp);
    const full = this.out('Minecraft/' + safeBase(nm, 'Addon'), '.mcaddon');
    fs.writeFileSync(full, await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }));
    return { ok: true, datei: this.r.rel(full), art: 'minecraft', pakete: [bp.length || skript_einstieg ? 'Verhaltenspaket' : null, rp.length ? 'Ressourcenpaket' : null].filter(Boolean), hinweis: 'Doppelklick auf die .mcaddon-Datei importiert das Add-on in Minecraft (Bedrock). Danach in der Welt unter „Verhaltenspakete“ aktivieren' + (skript_einstieg ? ' – Skripte brauchen ggf. die Option „Beta-APIs“.' : '.') };
  }

  async lsMod({ name, titel, beschreibung = '', autor, version, lua_dateien = [], weitere_dateien = [], multiplayer = false, in_mods_ordner_kopieren }, ctx) {
    const nm = 'FS25_' + (String(name || 'MeinMod').replace(/^FS25_/i, '').replace(/[^A-Za-z0-9_]/g, '') || 'MeinMod');
    const clean = p => String(p).replace(/\\/g, '/').replace(/^\/+/, '').split('/').filter(s => s && s !== '..' && s !== '.').join('/');
    const lua = (Array.isArray(lua_dateien) ? lua_dateien : []).filter(f => f && f.pfad).map(f => ({ p: clean(f.pfad), inhalt: String(f.inhalt ?? '') }));
    if (!lua.length) return { ok: false, fehler: 'Mindestens eine Lua-Datei angeben' };
    const other = (Array.isArray(weitere_dateien) ? weitere_dateien : []).filter(f => f && f.pfad && !/moddesc\.xml$/i.test(f.pfad)).map(f => ({ p: clean(f.pfad), inhalt: String(f.inhalt ?? '') }));
    const who = autor || (ctx && ctx.settings && ctx.settings.absender && ctx.settings.absender.name) || 'Unbekannt';
    const iconName = `icon_${nm.replace(/^FS25_/, '')}.dds`;
    const modDesc = `<?xml version="1.0" encoding="utf-8" standalone="no"?>
<modDesc descVersion="106">
    <author>${xmlEsc(who)}</author>
    <version>${xmlEsc(version || '1.0.0.0')}</version>
    <title>
        <en>${xmlEsc(titel || nm)}</en>
        <de>${xmlEsc(titel || nm)}</de>
    </title>
    <description>
        <en><![CDATA[${String(beschreibung).replace(/]]>/g, ']]]]><![CDATA[>')}]]></en>
        <de><![CDATA[${String(beschreibung).replace(/]]>/g, ']]]]><![CDATA[>')}]]></de>
    </description>
    <iconFilename>${iconName}</iconFilename>
    <multiplayer supported="${multiplayer ? 'true' : 'false'}"/>
    <extraSourceFiles>
${lua.filter(f => f.p.toLowerCase().endsWith('.lua')).map(f => `        <sourceFile filename="${xmlEsc(f.p)}"/>`).join('\n')}
    </extraSourceFiles>
</modDesc>
`;
    const zip = new JSZip();
    zip.file('modDesc.xml', modDesc);
    for (const f of [...lua, ...other]) zip.file(f.p, f.inhalt);
    let iconOk = false;
    if (ctx && ctx.renderBgra) { try { const { bgra, w, h } = await ctx.renderBgra(iconSvg(nm, 256), 256, 256); zip.file(iconName, ddsFromBgra(bgra, w, h)); iconOk = true; } catch {} }
    const full = this.out('LS25-Mods/' + nm, '.zip');
    fs.writeFileSync(full, await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }));
    const res = { ok: true, datei: this.r.rel(full), art: 'zip', mod: nm, symbol: iconOk ? 'automatisch erzeugt' : 'fehlt (im Spiel ohne Bild)', hinweis: 'Die ZIP-Datei unverändert in den Mods-Ordner kopieren: Dokumente\\My Games\\FarmingSimulator2025\\mods. Fehler stehen nach dem Spielstart in der log.txt im Ordner darüber.' };
    if (in_mods_ordner_kopieren && ctx && ctx.homeDir) {
      const target = path.join(ctx.homeDir, 'Documents', 'My Games', 'FarmingSimulator2025', 'mods');
      if (!fs.existsSync(target)) { res.kopiert = false; res.kopier_hinweis = 'Mods-Ordner nicht gefunden – ist der LS25 auf diesem PC installiert und einmal gestartet worden?'; }
      else {
        const ok = await this.r.ask(ctx, { kind: 'lsmods', title: 'Mod in den LS25-Mods-Ordner kopieren', purpose: 'Damit der Landwirtschafts-Simulator die Mod findet.', detail: path.join(target, nm + '.zip') });
        if (ok) { fs.copyFileSync(full, path.join(target, nm + '.zip')); res.kopiert = true; res.ziel = path.join(target, nm + '.zip'); } else res.kopiert = false;
      }
    }
    return res;
  }
}

function extraToolDefs(settings) {
  const e = { buero: true, alltag: true, modding: false, ...((settings && settings.erweiterungen) || {}) };
  const defs = [];
  if (e.buero) defs.push(...BUERO_TOOLS);
  if (e.alltag) defs.push(...ALLTAG_TOOLS);
  if (e.modding) defs.push(...MODDING_TOOLS);
  return defs;
}

module.exports = { Extras, extraToolDefs, BUERO_TOOLS, ALLTAG_TOOLS, MODDING_TOOLS, EXCEL_DIAGRAMM_PARAM, evaluate, convert, electronics, editDocxXml, buildEml, buildIcs, chartSvg, addChart, ddsFromBgra, iconSvg };
