// Baut aus docs/ANLEITUNG.md eine einzelne, offline lesbare HTML-Seite (Bilder eingebettet, druckbar).
const fs = require('fs');
const path = require('path');
const { marked } = require('marked');

const root = path.join(__dirname, '..');
function build(mdFile, outFile, L) {
const md = fs.readFileSync(path.join(root, 'docs', mdFile), 'utf8');
const slug = t => String(t).toLowerCase().replace(/<[^>]+>/g, '').replace(/[^\p{L}\p{N}\s-]/gu, '').trim().replace(/\s/g, '-');

const renderer = new marked.Renderer();
renderer.heading = (text, level, raw) => `<h${level} id="${slug(raw)}">${text}</h${level}>\n`;
renderer.image = (href, title, text) => {
  const file = path.join(root, 'docs', href);
  let src = href;
  if (fs.existsSync(file)) src = `data:image/${/\.png$/i.test(file) ? 'png' : 'jpeg'};base64,` + fs.readFileSync(file).toString('base64');
  return `<figure><img src="${src}" alt="${text}"><figcaption>${text}</figcaption></figure>`;
};
renderer.link = (href, title, text) => /^https?:/.test(href) ? `<a href="${href}" target="_blank" rel="noopener">${text}</a>` : `<a href="${href}">${text}</a>`;
const body = marked.parse(md, { renderer, gfm: true });
const icon = 'data:image/png;base64,' + fs.readFileSync(path.join(root, 'src', 'renderer', 'icon.png')).toString('base64');

const html = `<!doctype html>
<html lang="${L.lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${L.title}</title>
<link rel="icon" href="${icon}">
<style>
:root { --bg:#fbfbf8; --text:#1d1d1b; --muted:#5f5e58; --line:#e3e1d8; --box:#f1f0ea; --acc:#e10600; --acc-text:#c00500; --code:#efeee8; }
@media (prefers-color-scheme: dark) { :root { --bg:#1f1e1d; --text:#ecebe6; --muted:#a3a198; --line:#3a3936; --box:#2a2927; --acc-text:#ff3b30; --code:#2f2e2b; } }
* { box-sizing: border-box; }
body { margin:0; background:var(--bg); color:var(--text); font:16px/1.65 "Segoe UI", system-ui, sans-serif; }
header { background:#141413; color:#fff; padding:28px 0 22px; border-bottom:4px solid var(--acc); }
header .in, main { max-width:900px; margin:0 auto; padding:0 24px; }
header .in { display:flex; align-items:center; gap:16px; }
header img { width:54px; height:54px; }
header h1 { margin:0; font:600 28px/1.2 Georgia, serif; }
header p { margin:4px 0 0; color:#c9c6bb; font-size:15px; }
main { padding-top:12px; padding-bottom:60px; }
main > h1:first-child { display:none; }
h2 { font:600 24px/1.3 Georgia, serif; margin:46px 0 12px; padding-top:12px; border-top:1px solid var(--line); }
h3 { font-size:18px; margin:28px 0 8px; }
a { color:var(--acc-text); }
blockquote { margin:16px 0; padding:10px 16px; background:var(--box); border-left:4px solid var(--acc); border-radius:0 10px 10px 0; }
blockquote p { margin:4px 0; }
code { background:var(--code); padding:1px 6px; border-radius:5px; font:14px Consolas, monospace; }
table { border-collapse:collapse; width:100%; margin:14px 0; font-size:15px; }
th, td { border:1px solid var(--line); padding:8px 10px; text-align:left; vertical-align:top; }
th { background:var(--box); }
figure { margin:18px 0; }
figure img { max-width:100%; border-radius:12px; border:1px solid var(--line); box-shadow:0 4px 18px rgba(0,0,0,.12); display:block; }
figcaption { color:var(--muted); font-size:13px; margin-top:6px; }
ol li, ul li { margin:4px 0; }
hr { border:none; border-top:1px solid var(--line); margin:30px 0; }
.top { position:fixed; right:18px; bottom:18px; background:var(--acc); color:#fff; text-decoration:none; font-weight:700; border-radius:50%; width:42px; height:42px; display:grid; place-items:center; box-shadow:0 4px 14px rgba(0,0,0,.25); }
@media print {
  header { background:#fff; color:#000; border-bottom:3px solid #c00500; } header p { color:#444; }
  .top { display:none; } h2 { break-before:page; border-top:none; } h2:first-of-type { break-before:auto; }
  figure, table, blockquote { break-inside:avoid; } a { color:#000; }
  :root { --bg:#fff; --text:#000; --box:#f3f3f3; --line:#ccc; }
}
</style></head>
<body>
<header><div class="in"><img src="${icon}" alt=""><div><h1>${L.title}</h1><p>${L.sub}</p></div></div></header>
<main>
${body}
</main>
<a class="top" href="#" title="Nach oben">↑</a>
</body></html>
`;
fs.writeFileSync(path.join(root, 'src', 'renderer', outFile), html, 'utf8');
console.log(outFile + ' gebaut:', Math.round(html.length / 1024) + ' KB');
}
build('ANLEITUNG.md', 'anleitung.html', { lang: 'de', title: 'FreeChat – Anleitung', sub: 'Kostenloser KI-Chat vom USB-Stick · erstellt von ZeroCool' });
if (fs.existsSync(path.join(root, 'docs', 'GUIDE.md'))) build('GUIDE.md', 'guide.html', { lang: 'en', title: 'FreeChat – Guide', sub: 'Free AI chat from a USB stick · created by ZeroCool' });
