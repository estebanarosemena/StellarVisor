/* StellarVisor · office files, mail and documents in a markup of their own: what their viewers share with the rest of
   the app. The glyphs of the new store entries and the store's screenshots drawn in HTML (as js/mocks.js does for the
   others). The viewers are in their own files: js/workbook.js (Excel and LibreOffice sheets), js/odt.js (OpenDocument
   text, RTF and Word 97-2003 in the Word reader), js/msg.js (Outlook messages in the e-mail viewer), js/mbox.js
   (mailboxes) and js/markup.js (reStructuredText, Org, AsciiDoc, LaTeX, BibTeX and gettext), with js/cfb.js, the
   reader of Microsoft's compound files they share. Their strings are in i18n/<lang>/documents.json. */
'use strict';
(() => {
const R = window.R = window.R || {};
const t = (s, v) => R.t(s, v);
const esc = s => R.esc(s);

/* ---------- the store's glyphs (24 × 24, drawn with the stroke of the others) ---------- */
Object.assign(R.ICONS, {
  markup: '<path d="M6.5 3.5h8l4 4v13h-12z"/><path d="M14.5 3.5v4h4M9 12.5l-1.8 2 1.8 2M15 12.5l1.8 2-1.8 2M12.8 11.5l-1.6 6"/>',
  translate: '<path d="M3.5 5.5h9M8 3.5v2M5.5 5.5c.8 3 3 5.5 6 6.5M10.5 5.5c-.8 3-3 5.5-6 6.5M12 20.5l4-9 4 9M13.4 17.5h5.2"/>',
});

/* ---------- the store's screenshots ---------- */
const L = (w, c = '') => `<i class="ml ${c}" style="width:${w}%"></i>`;
const cells = (rows, cols, sel) => `<div class="mk-tbl" style="--c:${cols}">${Array.from({ length: rows * cols }, (_, i) => {
  const r = Math.floor(i / cols), head = r === 0;
  return `<i class="${head ? 'th' : ''}${sel === i ? ' sel' : ''}">${head ? '' : `<b style="width:${30 + ((i * 37) % 55)}%"></b>`}</i>`;
}).join('')}</div>`;
Object.assign(R.MOCK || (R.MOCK = {}), {
  workbook: () => `<div class="mk-wbbar"><b>C4</b><i>fx</i><code>=SUM(C2:C3)</code><span>→ 1,240.00</span></div>${cells(7, 5, 17)}
    <div class="mk-wbtabs">${[t('Budget'), t('January'), t('February')].map((s, i) => `<span class="${i ? '' : 'on'}">${esc(s)}</span>`).join('')}</div>`,
  msg: () => `<div class="mk-mail"><p><b>${esc(t('From'))}</b>Marta Gil</p><p><b>${esc(t('Subject'))}</b>${esc(t('Release notes for Thursday'))}</p></div>
    <div class="mk-atts"><span>${R.fic('markdown')}${esc(t('checklist.md'))}</span><span>${R.fic('email')}${esc(t('Forwarded message.eml'))}</span></div><div class="mk-paper dark">${L(88)}${L(70)}${L(92)}${L(40)}</div>`,
  mbox: () => `<div class="mk-mbx"><div>${[['Marta Gil', t('Train tickets for Friday'), 1], ['Luis Pardo', t('Trip costs')], ['Bookshop Lune', t('Your order has shipped')], ['Ana Ruiz', t('Re: Train tickets for Friday')]]
    .map(([f, s, on]) => `<p class="${on ? 'on' : ''}"><b>${esc(f)}</b><small>${esc(s)}</small></p>`).join('')}</div><div class="mk-paper dark"><b class="mh"></b>${L(90)}${L(76)}${L(84)}${L(50)}</div></div>`,
  markup: () => `<div class="mk-split w"><pre class="mk-code">${esc('Release notes\n=============\n\n- *Spreadsheets*\n- ``.msg`` files\n\n.. note::\n   Offline.')}</pre><div class="mk-paper"><b class="mh"></b>${L(70)}${L(84, 'hl')}${L(60)}${L(90)}</div></div>`,
  bib: () => `<div class="mk-bib">${[['knuth84', 'D. E. Knuth. “Literate Programming”. The Computer Journal, 27(2).', '1984'], ['lamport94', 'L. Lamport. LaTeX: A Document Preparation System.', '1994'], ['garcia2020', 'A. García, J. Müller, et al. “Reading on Screens”.', '2020']]
    .map(([k, r, y]) => `<p><code>${k}</code><span>${esc(r)}</span><small>${y}</small></p>`).join('')}</div>`,
  po: () => `<div class="mk-po"><p class="h"><span>${esc(t('Source text'))}</span><span>${esc(t('Translation'))}</span></p>${[['Open a file', 'Abrir un archivo'], ['Save a copy', 'Guardar', 'fz'], ['One file', 'Un archivo'], ['Night, Paper or Sepia', '', 'miss']]
    .map(([a, b, c]) => `<p class="${c || ''}"><span>${esc(a)}</span><span>${b ? esc(b) : '—'}</span></p>`).join('')}</div>`,
});
})();
