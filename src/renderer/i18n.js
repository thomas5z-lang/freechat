/* FreeChat – Sprachumschaltung Deutsch/Englisch (Standard: Deutsch).
   Die Oberfläche ist auf Deutsch geschrieben; bei Englisch übersetzt dieses Skript alle sichtbaren Texte
   (Textknoten und title/placeholder) über ein Wörterbuch. Chat-Inhalte, Titel und Eingaben bleiben unverändert. */
(function () {
  const I18N = window.I18N = { lang: 'de', dict: Object.create(null), patterns: [], missing: new Set() };
  const SKIP = '.bubble, .content, .chat-item .t, #chatTitle, pre, code, textarea, .perm-cmd, .thinking, .snip, .plan, .progress-log, [data-noi18n], .tx, script, style';
  const ATTRS = ['title', 'placeholder', 'aria-label', 'data-p'];
  const looksGerman = s => /[äöüÄÖÜß]|\b(der|die|das|und|nicht|ist|wird|mit|ein|eine|für|noch|kein|keine|bitte|Datei|Schlüssel|erstellt|gespeichert|Neu|Neuer|Öffnen|Löschen|Speichern|wählen|läuft)\b/.test(s);

  function tr(s) {
    if (I18N.lang === 'de' || !s) return s;
    const m = s.match(/^(\s*)([\s\S]*?)(\s*)$/);
    const core = m[2];
    if (!core) return s;
    let out = I18N.dict[core];
    if (out === undefined) {
      for (const [re, rep] of I18N.patterns) {
        const g = core.match(re);
        if (g) { out = rep.replace(/\$(\d)/g, (_, i) => (g[+i] ? tr(g[+i]) : '')); break; }
      }
    }
    if (out === undefined) {
      if (looksGerman(core) && I18N.missing.size < 2000) I18N.missing.add(core);
      return s;
    }
    return m[1] + out + m[3];
  }
  I18N.t = tr;

  function translateEl(e) {
    if (!e || e.nodeType !== 1) return;
    if (e.tagName !== 'TEXTAREA' && e.closest(SKIP)) return;
    if (e.tagName === 'TEXTAREA' && e.parentElement && e.parentElement.closest(SKIP)) return;
    for (const a of ATTRS) if (e.hasAttribute(a)) { const v = e.getAttribute(a), n = tr(v); if (n !== v) e.setAttribute(a, n); }
  }
  function walk(root) {
    if (I18N.lang === 'de') return;
    if (root.nodeType === 3) { const p = root.parentElement; if (p && !p.closest(SKIP)) { const n = tr(root.nodeValue); if (n !== root.nodeValue) root.nodeValue = n; } return; }
    if (root.nodeType !== 1 && root.nodeType !== 9 && root.nodeType !== 11) return;
    if (root.nodeType === 1) { if (root.closest(SKIP)) return; translateEl(root); }
    const it = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, { acceptNode: n => (n.nodeType === 1 && n.matches(SKIP)) ? (n.tagName === 'TEXTAREA' && translateEl(n), NodeFilter.FILTER_REJECT) : NodeFilter.FILTER_ACCEPT });
    let n;
    while ((n = it.nextNode())) {
      if (n.nodeType === 3) { const v = tr(n.nodeValue); if (v !== n.nodeValue) n.nodeValue = v; }
      else translateEl(n);
    }
  }
  I18N.walk = walk;

  I18N.start = function (lang) {
    I18N.lang = lang === 'en' ? 'en' : 'de';
    document.documentElement.lang = I18N.lang;
    if (I18N.lang === 'de') return;
    I18N.normalize();
    walk(document.body);
    new MutationObserver(list => {
      for (const m of list) {
        if (m.type === 'characterData') walk(m.target);
        else if (m.type === 'attributes') translateEl(m.target);
        else m.addedNodes.forEach(walk);
      }
    }).observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS });
  };
  // Muster für Texte mit Zahlen/Namen: [regulärer Ausdruck, englische Ersetzung]
  // Wörterbuch-Schlüssel ohne Leerzeichen am Rand nachschlagen
  I18N.normalize = () => { for (const k of Object.keys(I18N.dict)) { const t = k.trim(); if (t !== k && !(t in I18N.dict)) I18N.dict[t] = I18N.dict[k].trim(); } };
  I18N.addPatterns = list => { for (const [re, rep] of list) I18N.patterns.push([new RegExp('^' + re + '$'), rep]); };
})();
