/* StellarVisor · office, notebooks and money: what their four viewers share with the rest of the app. The glyphs of
   their store icons, the file icons the theme lacks (bank statements and signed invoices), the preview's sample of an
   invoice in XML, and the store's screenshots drawn in HTML (as js/mocks.js does for the others). The viewers are in
   their own files: js/slides.js (presentations), js/ipynb.js (Jupyter notebooks), js/bank.js (bank statements) and
   js/invoice.js (electronic invoices, also inside the XML viewer), with js/oxml.js, the XML reader they share. Their
   strings are in i18n/<lang>/office.json. */
'use strict';
(() => {
const R = window.R = window.R || {};
const t = (s, v) => R.t(s, v);
const esc = s => R.esc(s);

/* ---------- the store's glyphs (24 × 24, drawn with the stroke of the others) ---------- */
Object.assign(R.ICONS, {
  slides: '<rect x="3.5" y="4.5" width="17" height="11.5" rx="1.8"/><path d="M12 16v3.5M8.5 20h7M7 12.5l3-3 2.5 2 4-4"/>',
  notebook: '<rect x="4.5" y="3.5" width="15" height="17" rx="2"/><path d="M8 8.5l2 1.8-2 1.8M12 12.5h3.5M8 16h8"/>',
  bank: '<path d="M3.5 9.5 12 4.5l8.5 5M5 20h14M6.5 11.5v6M10 11.5v6M14 11.5v6M17.5 11.5v6"/>',
  receipt: '<path d="M6 3.5h12v17l-2.4-1.5-2.4 1.5-1.2-1-1.2 1-2.4-1.5L6 20.5z"/><path d="M9 8h6M9 11.5h6M9 15h3.5"/>',
});

/* ---------- file icons the theme has no entry for (its own ones stay) ---------- */
{
  const FI = R.FILE_ICONS && R.FILE_ICONS.ext;
  if (FI) for (const [e, id] of Object.entries({ ofx: 'sv-bank', qfx: 'sv-bank', qif: 'sv-bank', xsig: 'sv-invoice', ppsx: 'powerpoint', potx: 'powerpoint', pptm: 'powerpoint' })) if (!FI[e]) FI[e] = id;
}

/* ---------- the preview's invoice in XML (Documents › Invoice RE-2026-0412.xml): the same as js/invoice.js draws ---------- */
if (R.DOCS && R.invoice) R.DOCS['Invoice RE-2026-0412.xml'] = new TextDecoder().decode(R.invoice.sample());

/* ---------- the store's screenshots ---------- */
const L = (w, c = '') => `<i class="ml ${c}" style="width:${w}%"></i>`;
const slide = (title, body, c = '') => `<div class="mk-sl ${c}"><b>${esc(title)}</b>${body}</div>`;
const bars = [42, 58, 51, 73, 88, 64];
const chart = `<span class="mk-bars">${bars.map(v => `<i style="height:${v}%"></i>`).join('')}</span>`;
Object.assign(R.MOCK || (R.MOCK = {}), {
  slides: () => `<div class="mk-split w"><div class="mk-sl-th">${[0, 1, 2, 3].map(i => `<i class="${i === 1 ? 'on' : ''}${i === 0 ? ' dk' : ''}"></i>`).join('')}</div>
    <div class="mk-sl-col">${slide(t('Sessions per month'), chart)}<p class="mk-sl-notes"><small>${esc(t('Notes'))}</small>${L(84)}${L(60)}</p></div></div>`,
  slidesShow: () => `<div class="mk-show">${slide(t('How a file travels'), `<span class="mk-flow">${['Open', 'Read', 'Find', 'Share'].map(s => `<i>${esc(t(s))}</i>`).join('')}</span>`, 'big')}<span class="mk-hud">‹ 5 / 6 ›</span></div>`,
  notebook: () => `<div class="mk-nb"><div class="mk-nbm"><b>${esc(t('Reading habits'))}</b>${L(70)}</div>
    <p class="mk-nbc"><small>[2]</small><code>${R.md.highlight('df.groupby("weekday").mean()', 'py')}</code></p>
    <div class="mk-nbo"><small>[2]</small><span class="mk-nbt">${[['', 'readers', 'minutes'], ['Mon', '42.0', '18.5'], ['Tue', '58.0', '21.0'], ['Wed', '51.0', '19.2']].map(r => `<span>${r.map(c => `<i>${c}</i>`).join('')}</span>`).join('')}</span></div>
    <p class="mk-nbc"><small>[3]</small><code>${R.md.highlight('df.plot.bar(x="weekday")', 'py')}</code></p><div class="mk-nbo"><small></small>${chart}</div></div>`,
  bank: () => `<div class="mk-facts">${[[t('Balance'), '€6,150.21'], [t('Money in'), '€8,700.89'], [t('Money out'), '€4,070.68'], [t('Period'), 'Sep – Nov 2026']].map(([k, v]) => `<p><small>${esc(k)}</small><span>${esc(v)}</span></p>`).join('')}</div>
    <div class="mk-bk">${[['28 Nov', 'Coffee Orbit', '−4.45'], ['26 Nov', 'Restaurant El Faro', '−57.59'], ['24 Nov', 'Transfer from Marta Gil', '+45.00'], ['21 Nov', 'Grocery Market', '−41.37'], ['18 Nov', 'Cinema Nova', '−19.80']].map(([d, p, a]) => `<p><small>${d}</small><span>${esc(p)}</span><b class="${a[0] === '+' ? 'in' : 'out'}">${a}</b></p>`).join('')}</div>`,
  bankMonths: () => `<div class="mk-bkm">${[[96, 44], [97, 45], [96, 46], [99, 41], [95, 48], [98, 52]].map(([a, b]) => `<span><i class="in" style="height:${a}%"></i><i class="out" style="height:${b}%"></i></span>`).join('')}</div>
    <div class="mk-bkw">${[[t('Housing'), 92], [t('Food'), 34], [t('Eating out'), 21], [t('Transport'), 12]].map(([k, v]) => `<p><span>${esc(k)}</span><i style="width:${v}%"></i></p>`).join('')}</div>`,
  invoice: () => `<p class="mk-inv-ok">${R.ic('check')}<span>${esc(t('The sums add up'))}</span></p><div class="mk-inv"><b>${esc(t('Invoice'))} RE-2026-0412</b><em>€679.75</em></div>
    <div class="mk-bk">${[['Poster printing A2', '240.00'], ['Bookbinding, 12 volumes', '336.00'], ['Delivery', '35.00']].map(([p, a]) => `<p><span>${esc(p)}</span><b>${a}</b></p>`).join('')}</div>`,
  invoiceBad: () => `<p class="mk-inv-ok bad">${R.ic('x')}<span>${esc(t("One sum doesn't add up"))}</span></p><div class="mk-facts">${[[t('Total before tax'), '611.00'], [t('Tax'), '109.85'], [t('Total'), '730.85'], [t('Amount due'), '630.85']].map(([k, v], i) => `<p${i === 2 ? ' class="bad"' : ''}><small>${esc(k)}</small><span>${esc(v)}</span></p>`).join('')}</div>`,
});
})();
