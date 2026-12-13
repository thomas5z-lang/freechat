// Geschäftsbrief nach DIN 5008 (Form B) – als Word-Datei und/oder PDF.
const docx = require('docx');

const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const PLACEHOLDER = { name: 'Max Mustermann', strasse: 'Musterstraße 1', plz_ort: '12345 Musterstadt', telefon: '', email: '', ort: 'Musterstadt' };

function normalize(spec, absender) {
  const a = { ...PLACEHOLDER, ...(absender || {}) };
  const usedPlaceholder = !absender || !absender.name;
  if (usedPlaceholder) Object.assign(a, PLACEHOLDER);
  const datum = spec.datum || new Date().toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' });
  const empf = Array.isArray(spec.empfaenger) ? spec.empfaenger : String(spec.empfaenger || '').split(/\r?\n|,\s*(?=\S)/);
  return {
    a, usedPlaceholder, datum, ortDatum: `${a.ort ? a.ort + ', ' : ''}${datum}`,
    empfaenger: empf.map(s => String(s).trim()).filter(Boolean).slice(0, 6),
    betreff: spec.betreff || '',
    anrede: spec.anrede || 'Sehr geehrte Damen und Herren,',
    absaetze: String(spec.text || '').replace(/\r\n/g, '\n').split(/\n\s*\n/).map(p => p.trim()).filter(Boolean),
    gruss: spec.gruss || 'Mit freundlichen Grüßen',
    anlagen: (spec.anlagen || []).filter(Boolean),
    ihrZeichen: spec.ihr_zeichen || '', unserZeichen: spec.unser_zeichen || ''
  };
}

const inline = s => esc(s).replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>').replace(/\n/g, '<br>');

function letterHtml(spec, absender) {
  const L = normalize(spec, absender);
  const a = L.a;
  const kontakt = [a.telefon && 'Tel. ' + a.telefon, a.email].filter(Boolean);
  return { L, html: `<!DOCTYPE html><html lang="de"><head><meta charset="utf-8"><title>${esc(L.betreff || 'Brief')}</title>
<style>
@page { size: A4; margin: 0; }
* { box-sizing: border-box; }
body { margin: 0; font-family: Arial, Helvetica, sans-serif; font-size: 11pt; color: #000; }
.page { position: relative; width: 210mm; min-height: 297mm; padding: 0; }
.kopf { position: absolute; top: 15mm; left: 25mm; right: 20mm; text-align: right; font-size: 10pt; line-height: 1.35; }
.kopf .n { font-size: 15pt; font-weight: bold; margin-bottom: 2mm; }
.ruecksende { position: absolute; top: 50mm; left: 25mm; width: 85mm; font-size: 7pt; border-bottom: .3pt solid #000; padding-bottom: .6mm; white-space: nowrap; overflow: hidden; }
.anschrift { position: absolute; top: 62.7mm; left: 25mm; width: 85mm; height: 27.3mm; line-height: 1.25; }
.info { position: absolute; top: 50mm; left: 125mm; right: 20mm; font-size: 9.5pt; line-height: 1.5; }
.info .l { color: #444; font-size: 8pt; }
.inhalt { position: absolute; top: 103.4mm; left: 25mm; right: 20mm; line-height: 1.38; }
.betreff { font-weight: bold; margin-bottom: 8.5mm; }
p { margin: 0 0 4.2mm; text-align: left; }
.gruss { margin-top: 4.2mm; }
.unterschrift { margin-top: 13mm; }
.anlagen { margin-top: 8mm; font-size: 10pt; }
.falz { position: absolute; left: 4mm; width: 5mm; border-top: .3pt solid #888; }
</style></head><body><div class="page">
<div class="falz" style="top:105mm"></div><div class="falz" style="top:148.5mm;width:7mm"></div><div class="falz" style="top:210mm"></div>
<div class="kopf"><div class="n">${esc(a.name)}</div>${esc(a.strasse)}<br>${esc(a.plz_ort)}${kontakt.length ? '<br>' + kontakt.map(esc).join(' · ') : ''}</div>
<div class="ruecksende">${esc([a.name, a.strasse, a.plz_ort].filter(Boolean).join(' · '))}</div>
<div class="anschrift">${L.empfaenger.map(esc).join('<br>')}</div>
<div class="info">${L.ihrZeichen ? `<div><span class="l">Ihr Zeichen:</span> ${esc(L.ihrZeichen)}</div>` : ''}${L.unserZeichen ? `<div><span class="l">Unser Zeichen:</span> ${esc(L.unserZeichen)}</div>` : ''}<div><span class="l">Datum:</span> ${esc(L.ortDatum)}</div></div>
<div class="inhalt">
${L.betreff ? `<div class="betreff">${esc(L.betreff)}</div>` : ''}
<p>${esc(L.anrede)}</p>
${L.absaetze.map(p => `<p>${inline(p)}</p>`).join('\n')}
<div class="gruss">${esc(L.gruss)}</div>
<div class="unterschrift">${esc(a.name)}</div>
${L.anlagen.length ? `<div class="anlagen"><b>Anlagen</b><br>${L.anlagen.map(esc).join('<br>')}</div>` : ''}
</div></div></body></html>` };
}

const mm = v => Math.round(v * 56.6929); // Millimeter → Twips (1/20 pt)

function letterDocx(spec, absender) {
  const L = normalize(spec, absender);
  const a = L.a;
  const run = (text, o = {}) => new docx.TextRun({ text, font: 'Arial', size: 22, ...o });
  const para = (children, o = {}) => new docx.Paragraph({ children: Array.isArray(children) ? children : [children], spacing: { after: 0, line: 276 }, ...o });
  const kontakt = [a.telefon && 'Tel. ' + a.telefon, a.email].filter(Boolean).join(' · ');
  const header = new docx.Header({
    children: [
      para(run(a.name, { bold: true, size: 30 }), { alignment: docx.AlignmentType.RIGHT }),
      para(run(a.strasse, { size: 20 }), { alignment: docx.AlignmentType.RIGHT }),
      para(run(a.plz_ort, { size: 20 }), { alignment: docx.AlignmentType.RIGHT }),
      ...(kontakt ? [para(run(kontakt, { size: 20 }), { alignment: docx.AlignmentType.RIGHT })] : [])
    ]
  });
  // Anschriftfeld links, Infoblock rechts – als unsichtbare Tabelle, damit die Positionen in Word stabil bleiben
  const noBorder = { top: { style: docx.BorderStyle.NONE, size: 0, color: 'FFFFFF' }, bottom: { style: docx.BorderStyle.NONE, size: 0, color: 'FFFFFF' }, left: { style: docx.BorderStyle.NONE, size: 0, color: 'FFFFFF' }, right: { style: docx.BorderStyle.NONE, size: 0, color: 'FFFFFF' } };
  const leftCell = new docx.TableCell({
    width: { size: mm(100), type: docx.WidthType.DXA }, borders: noBorder,
    children: [
      para(run([a.name, a.strasse, a.plz_ort].filter(Boolean).join(' · '), { size: 14, underline: {} })),
      para(run('')),
      ...L.empfaenger.map(z => para(run(z)))
    ]
  });
  const info = [];
  if (L.ihrZeichen) info.push(para([run('Ihr Zeichen: ', { size: 16, color: '444444' }), run(L.ihrZeichen, { size: 19 })]));
  if (L.unserZeichen) info.push(para([run('Unser Zeichen: ', { size: 16, color: '444444' }), run(L.unserZeichen, { size: 19 })]));
  info.push(para([run('Datum: ', { size: 16, color: '444444' }), run(L.ortDatum, { size: 19 })]));
  const rightCell = new docx.TableCell({ width: { size: mm(65), type: docx.WidthType.DXA }, borders: noBorder, children: info });
  const table = new docx.Table({ width: { size: mm(165), type: docx.WidthType.DXA }, columnWidths: [mm(100), mm(65)], borders: noBorder, rows: [new docx.TableRow({ height: { value: mm(45), rule: docx.HeightRule.ATLEAST }, children: [leftCell, rightCell] })] });

  const body = [
    table,
    para(run(''), { spacing: { after: mm(8) } }),
    ...(L.betreff ? [para(run(L.betreff, { bold: true }), { spacing: { after: mm(8) } })] : []),
    para(run(L.anrede), { spacing: { after: mm(4.2) } }),
    ...L.absaetze.map(p => new docx.Paragraph({
      spacing: { after: mm(4.2), line: 276 },
      children: p.split(/(\*\*[^*]+\*\*)/).filter(Boolean).flatMap(seg => {
        const bold = /^\*\*[^*]+\*\*$/.test(seg);
        const t = bold ? seg.slice(2, -2) : seg;
        return t.split('\n').map((line, i) => run(line, { bold, break: i > 0 ? 1 : 0 }));
      })
    })),
    para(run(L.gruss), { spacing: { before: mm(2), after: mm(13) } }),
    para(run(a.name)),
    ...(L.anlagen.length ? [para(run('Anlagen', { bold: true, size: 20 }), { spacing: { before: mm(8) } }), ...L.anlagen.map(x => para(run(x, { size: 20 })))] : [])
  ];
  const doc = new docx.Document({
    creator: 'FreeChat',
    styles: { default: { document: { run: { font: 'Arial', size: 22 } } } },
    sections: [{ properties: { page: { size: { width: 11906, height: 16838 }, margin: { top: mm(45), bottom: mm(20), left: mm(25), right: mm(20), header: mm(12) } } }, headers: { default: header }, children: body }]
  });
  return { L, doc };
}

// Einfache Markdown-Seite → druckfertiges HTML (für PDF-Export)
function markdownPage(title, md) {
  const { marked } = require('marked');
  const body = marked.parse(String(md || ''), { gfm: true, breaks: false });
  return `<!DOCTYPE html><html lang="de"><head><meta charset="utf-8"><title>${esc(title || 'Dokument')}</title>
<style>@page{size:A4;margin:20mm 20mm 20mm 25mm}body{font-family:Calibri,Arial,sans-serif;font-size:11pt;line-height:1.45;color:#111}
h1{font-size:20pt;margin:0 0 6mm}h2{font-size:14pt;margin:7mm 0 3mm}h3{font-size:12pt;margin:5mm 0 2mm}
table{border-collapse:collapse;width:100%;margin:3mm 0}th,td{border:1px solid #bbb;padding:4px 7px;text-align:left}th{background:#eee}
code{font-family:Consolas,monospace;background:#f3f3f3;padding:0 3px}pre{background:#f3f3f3;padding:8px;white-space:pre-wrap}</style></head>
<body>${title && !/^\s*#\s/.test(String(md)) ? `<h1>${esc(title)}</h1>` : ''}${body}</body></html>`;
}

module.exports = { letterHtml, letterDocx, markdownPage, PLACEHOLDER };
