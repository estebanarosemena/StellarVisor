/* StellarVisor · the "screenshots" of the viewer store: small windows drawn in HTML and CSS, so the store has a
   preview for every viewer without shipping images. R.mock(kind) returns the body of one window. The words drawn
   in them are English wrapped in R.t (translations in i18n/<lang>/viewers.json); code samples stay in English. */
'use strict';
(() => {
const L = (w, c = '') => `<i class="ml ${c}" style="width:${w}%"></i>`;
const lines = (ws, c) => ws.map(w => L(w, c)).join('');
const fic = id => R.fic(id);
const paper = (inner, c = '') => `<div class="mk-paper ${c}">${inner}</div>`;
const PH = ['linear-gradient(180deg,#26305c,#ff8d6e 58%,#ffcf9a 70%,#1b2b48 71%,#2f5a86)', 'linear-gradient(160deg,#b8d8f2,#6c8fb4 46%,#2c3f5c 47%,#1a2638)',
  'radial-gradient(circle at 35% 40%,rgba(255,122,102,.9),transparent 42%),radial-gradient(circle at 70% 62%,rgba(158,214,255,.85),transparent 46%),#0b1222',
  'linear-gradient(180deg,#0b1430,#1d2b55 62%,#f4c26b 63%,#0b1222 66%,#141d36)', 'linear-gradient(135deg,#7fe0b4,#2f5a86)', 'linear-gradient(200deg,#f4c26b,#ff7a66 60%,#3a1e2c)'];
const ph = (i, c = '') => `<i class="mk-ph ${c}" style="--g:${PH[i % PH.length]}"></i>`;
const code = (src, lang) => `<pre class="mk-code">${R.md.highlight(src, lang)}</pre>`;
const RS = `fn main() {\n    let path = "notes.md";\n    let doc = open(path)?;\n    render(&doc); // 4 ms\n}`;
const PY = `def summary(rows):\n    total = sum(r.amount for r in rows)\n    return round(total, 2)\n\nprint(summary(sales))`;
const table = (rows, cols, o = {}) => `<div class="mk-tbl" style="--c:${cols}">${Array.from({ length: rows * cols }, (_, i) => {
  const r = Math.floor(i / cols), c = i % cols, head = r === 0;
  return `<i class="${head ? 'th' : ''}${o.hl === c && !head ? ' hl' : ''}${o.sel === i ? ' sel' : ''}">${head ? '' : `<b style="width:${30 + ((i * 37) % 55)}%"></b>`}</i>`;
}).join('')}</div>`;
const tree = o => `<div class="mk-tree">${[
  ['{', 0], ['"name": "StellarVisor",', 1, 's'], ['"version": "0.1.0",', 1, 's'], ['"viewers": [', 1], ['"markdown", "pdf", "code"', 2, 's'], ['],', 1],
  ['"lightweight": true,', 1, 'k'], ['"startup_ms": 280', 1, 'n'], ['}', 0]].map(([t, d, c]) => `<p style="--d:${d}"${o === 'find' && d === 2 ? ' class="hl"' : ''}>${d && t.includes(':') ? `<span class="tk-f">${R.esc(t.split(':')[0])}</span>:<span class="tk-${c || 'n'}">${R.esc(t.split(':').slice(1).join(':'))}</span>` : `<span class="${c ? 'tk-' + c : ''}">${R.esc(t)}</span>`}</p>`).join('')}</div>`;
const logLines = filter => [['INFO', R.t('Server started on port 8080')], ['INFO', R.t('Connection from 10.0.0.12')], ['WARN', R.t('Slow response: 840 ms')], ['INFO', 'GET /api/files 200'],
  ['ERROR', R.t('Could not open backup.db')], ['INFO', 'GET /api/viewers 200'], ['WARN', R.t('Memory at {pct} %', { pct: 78 })], ['INFO', R.t('Scheduled task done')]]
  .filter(([lv]) => !filter || lv !== 'INFO').map(([lv, t], i) => `<p><span class="lv ${lv.toLowerCase()}">${lv}</span><span>12:0${i}:4${i}</span>${t}</p>`).join('');
const fileRows = sel => [[R.t('report.pdf'), `${R.num(3.2, 1)} MB`], [R.t('photos'), '—', 1], [R.t('notes.md'), '4 KB'], [R.t('budget.xlsx'), '180 KB'], ['logo.svg', '12 KB'], ['main.rs', '2 KB']]
  .map(([n, s, d], i) => `<p class="${sel && (i === 0 || i === 2) ? 'sel' : ''}">${sel ? `<i class="ck${i === 0 || i === 2 ? ' on' : ''}"></i>` : ''}${fic(d ? 'folder-images' : R.fileIcon(n))}<span>${n}</span><small>${s}</small></p>`).join('');
const gear = (wire, measure) => `<svg class="mk-3d${wire ? ' wire' : ''}" viewBox="0 0 120 90"><g transform="translate(60 47)">
  ${Array.from({ length: 12 }, (_, i) => `<path d="M-4 -34 L4 -34 L5 -27 L-5 -27Z" transform="rotate(${i * 30})"/>`).join('')}
  <ellipse rx="28" ry="28"/><ellipse rx="11" ry="11" class="h"/>${wire ? '<path class="w" d="M-28 0H28M0-28V28M-20-20 20 20M20-20-20 20"/>' : ''}</g>
  ${measure ? `<path class="ms" d="M22 84H98M22 80v8M98 80v8"/><text x="60" y="80" text-anchor="middle">${R.num(62, 1)} mm</text>` : ''}</svg>`;

R.MOCK = {
  md: () => paper(`<b class="mh"></b>${lines([94, 86, 60])}<b class="mh s"></b>${['', '', ''].map((_, i) => `<p class="mk-task"><i class="${i < 2 ? 'on' : ''}"></i>${L(50 + i * 12)}</p>`).join('')}`, 'dark'),
  mdEdit: () => `<div class="mk-split"><div class="mk-src"><p><span class="tk-k"># </span>${R.t('Notes')}</p><p>${R.t('Text with {bold}', { bold: `<span class="tk-k">**${R.t('bold')}**</span>` })}</p><p><span class="tk-f">- [x]</span> ${R.t('Done')}</p><p><span class="tk-f">- [ ]</span> ${R.t('To do')}</p></div>${paper(`<b class="mh"></b>${lines([90, 70])}<p class="mk-task"><i class="on"></i>${L(40)}</p><p class="mk-task"><i></i>${L(52)}</p>`, 'dark')}</div>`,
  mdToc: () => `<div class="mk-split w"><div class="mk-toc"><p class="on">${R.t('Welcome')}</p><p>${R.t('How it works')}</p><p>${R.t('Viewers')}</p><p>${R.t('Shortcuts')}</p></div>${paper(`<b class="mh"></b>${lines([92, 84, 90, 66, 88, 72])}`, 'dark')}</div>`,
  page: () => paper(`<b class="mh"></b>${lines([92, 88, 95, 70])}<i class="ml gap"></i>${lines([90, 94, 85, 60])}<i class="ml gap"></i>${lines([88, 76])}`),
  pageHl: () => paper(`<b class="mh"></b>${lines([92, 88])}${L(80, 'hl')}${lines([95, 70])}<i class="mk-note">${R.t('Check this figure')}</i>${lines([90, 94, 60])}`),
  thumbs: () => `<div class="mk-thumbs">${Array.from({ length: 6 }, (_, i) => `<div class="mk-mini${i === 2 ? ' sel' : ''}">${lines([70, 85, 60, 80], 's')}<small>${i + 1}</small></div>`).join('')}</div>`,
  doc: () => `<div class="mk-tools"><span class="pill">Onest</span><span class="pill">12</span><b>B</b><i>I</i><u>U</u><span class="dot" style="--c:var(--accent)"></span><span class="dot" style="--c:var(--accent2)"></span></div>${paper(`<b class="mh"></b>${lines([90, 84, 92, 50])}`)}`,
  docMargins: () => `<div class="mk-ruler"></div>${paper(`<div class="mk-margin">${lines([92, 84, 90, 70, 86])}</div>`)}`,
  docTable: () => paper(`<b class="mh s"></b>${lines([90, 70])}${table(4, 3)}${lines([80])}`),
  photo: () => `<div class="mk-view">${ph(0, 'big')}<div class="mk-strip">${[1, 2, 3, 4].map(i => ph(i)).join('')}</div></div>`,
  photoGrid: () => `<div class="mk-grid">${[0, 1, 2, 3, 4, 5, 2, 0].map(i => ph(i)).join('')}</div>`,
  crop: () => `<div class="mk-view">${ph(1, 'big')}<i class="mk-crop"></i></div>`,
  table: () => table(7, 5, { sel: 12 }),
  tableBig: () => `<div class="mk-badge">${R.t('{rows} rows · {time} s', { rows: R.num(2000000), time: R.num(0.4, 1) })}</div>${table(6, 5)}`,
  tableFilter: () => `<div class="mk-tools"><span class="pill on">${R.t('Region: North')}</span><span class="pill">${R.t('Amount')} ↓</span></div>${table(6, 5, { hl: 3 })}`,
  tree: () => tree(),
  treeOk: () => `<div class="mk-badge ok">${R.t('Valid JSON · {n} lines', { n: 9 })}</div>${tree()}`,
  treeFind: () => `<div class="mk-find">$.viewers[*]</div>${tree('find')}`,
  code: () => code(RS, 'rust'),
  codeLangs: () => `<div class="mk-tabs"><span class="on">${fic('python')}summary.py</span><span>${fic('rust')}main.rs</span><span>${fic('javascript')}app.js</span></div>${code(PY, 'py')}`,
  codeFind: () => `<div class="mk-find">render <span>→ draw</span> <small>${R.t('{n} of {total}', { n: 2, total: 5 })}</small></div>${code(RS, 'rust').replace(/render/g, '<mark>render</mark>')}`,
  files: () => `<div class="mk-files">${fileRows()}</div>`,
  filesPreview: () => `<div class="mk-split w2"><div class="mk-files">${fileRows()}</div>${paper(`<b class="mh"></b>${lines([88, 76, 90, 60])}`)}</div>`,
  filesSel: () => `<div class="mk-files">${fileRows(true)}</div><div class="mk-badge">${R.t('Extract {n} items', { n: 2 })}</div>`,
  book: night => `<div class="mk-book${night ? ' night' : ''}"><div>${lines([90, 94, 88, 92, 70, 90, 86])}</div><div>${lines([92, 85, 90, 94, 60])}<small>${R.t('Chapter {n} · {pct} %', { n: 3, pct: 42 })}</small></div></div>`,
  bookNight: () => R.MOCK.book(true),
  comic: () => `<div class="mk-comic"><div><i class="w" style="--g:${PH[3]}"></i><i style="--g:${PH[1]}"></i><i style="--g:${PH[5]}"></i></div><div><i class="t" style="--g:${PH[2]}"></i><i style="--g:${PH[0]}"></i><i style="--g:${PH[4]}"></i></div></div>`,
  mail: () => `<div class="mk-mail"><p><b>${R.t('From')}</b>${R.t('billing@example.com')}</p><p><b>${R.t('Subject')}</b>${R.t('Invoice 0042')}</p></div>${paper(lines([90, 84, 60, 88, 40]), 'dark')}`,
  mailAtt: () => `<div class="mk-mail"><p><b>${R.t('Subject')}</b>${R.t('Signed contract')}</p></div><div class="mk-atts"><span>${fic('pdf')}${R.t('contract.pdf')}</span><span>${fic('image')}${R.t('signature.png')}</span><span>${fic('word')}${R.t('annex.docx')}</span></div>`,
  log: () => `<div class="mk-log">${logLines()}</div>`,
  logFilter: () => `<div class="mk-tools"><span class="pill">${R.t('Info')}</span><span class="pill on">${R.t('Warnings')}</span><span class="pill on">${R.t('Errors')}</span></div><div class="mk-log">${logLines(true)}</div>`,
  logLive: () => `<div class="mk-badge live">${R.t('Live · {size}', { size: `${R.num(1.6, 1)} GB` })}</div><div class="mk-log">${logLines()}</div>`,
  sql: () => `${code('CREATE TABLE products (\n  id INTEGER PRIMARY KEY,\n  name TEXT NOT NULL,\n  price REAL\n);', 'js')}`,
  model: () => gear(),
  modelWire: () => gear(true),
  modelMeasure: () => gear(false, true),
  font: () => `<div class="mk-font"><b>Aa</b><div>${'ABCDEFGabcdefg0123'.split('').map(c => `<span>${c}</span>`).join('')}</div></div>`,
  fontText: () => `<div class="mk-font t"><p style="font-size:22px">${R.t('The quick brown fox')}</p><p style="font-size:15px">${R.t('jumps over the lazy dog')}</p><p style="font-size:11px">${R.t('0123456789 ?!@#$')}</p></div>`,
  fontWeights: () => `<div class="mk-font t">${[300, 400, 500, 600, 800].map(w => `<p style="font-weight:${w}">${R.t('Weight {n}', { n: w })}</p>`).join('')}</div>`,
  subs: () => subRows(),
  subsSync: () => `<div class="mk-tools"><span class="pill on">${R.t('Shift all')} +${R.num(.5, 1)} s</span><span class="pill">${R.t('Sync')}</span><span class="pill">${R.t('Fix overlaps ({n})', { n: 2 })}</span></div>${subRows(true)}`,
  cal: () => `<div class="mk-cal">${Array.from({ length: 35 }, (_, i) => `<i class="${i === 17 ? 'td' : ''}${i < 2 || i > 31 ? ' out' : ''}">${[3, 8, 10, 15, 17, 22, 24, 29].includes(i) ? `<b class="c${i % 3}"></b>` : ''}${[10, 17, 24].includes(i) ? '<b class="c1"></b>' : ''}</i>`).join('')}</div>`,
  calEvent: () => `<div class="mk-split w"><div class="mk-cal s">${Array.from({ length: 16 }, (_, i) => `<i class="${i === 6 ? 'td' : ''}">${[1, 6, 9, 12, 14].includes(i) ? `<b class="c${i % 3}"></b>` : ''}</i>`).join('')}</div><div class="mk-ev"><b>${R.t('Design review')}</b><p>${R.t('Thursday, 10:00 – 11:30')}</p><p>${R.t('Room Orion')}</p><span>${['A', 'L', 'M'].map((c, i) => `<i class="h${i}">${c}</i>`).join('')}</span></div></div>`,
  contacts: () => `<div class="mk-vc">${[['AR', 'Ana Ruiz'], ['LP', 'Luis Pérez'], ['MG', 'Marta Gil'], ['SL', 'Sam Lee'], ['CR', 'Chiara Rossi'], ['EN', 'Elena Novak']].map(([a, n], i) => `<p><i class="h${i % 6}">${a}</i><span><b>${n}</b>${L(70 - i * 6)}</span></p>`).join('')}</div>`,
  contactQr: () => `<div class="mk-split w2"><div class="mk-ev"><span><i class="h0 big">AR</i></span><b>Ana Ruiz</b><p>+34 600 123 456</p><p>ana@example.com</p></div><div class="mk-qr">${R.qr ? R.qr.svg('BEGIN:VCARD\nVERSION:3.0\nFN:Ana Ruiz\nTEL:+34600123456\nEND:VCARD') : ''}</div></div>`,
  audio: () => `<div class="mk-au"><div class="mk-au-top">${ph(5, 'cv')}<div class="mk-au-t"><b>Night drive</b><small>Harbor Lights · 2026</small><span class="mk-au-tags"><em>MP3</em><em>320 kbps</em><em>${R.num(44.1, 1)} kHz</em></span></div></div>${wave(56, 22, true)}${auCtl()}</div>`,
  audioLyrics: () => `<div class="mk-split w"><div class="mk-au">${ph(5, 'cv big')}${wave(22, 9)}</div><div class="mk-lrc">${[R.t('Headlights on an empty road'), R.t('the radio plays a song I know'), R.t('the city sleeps behind the hill'), R.t('and we keep driving, slow')].map((x, i) => `<p${i === 1 ? ' class="on"' : i === 0 ? ' class="past"' : ''}>${R.esc(x)}</p>`).join('')}</div></div>`,
  video: () => `<div class="mk-vd">${ph(3, 'big')}${vdBar()}</div>`,
  videoSubs: () => `<div class="mk-vd">${ph(1, 'big')}<p class="mk-vd-sub">${R.esc(R.t('The tide comes in at six. Wait for me at the pier.'))}</p>${vdBar()}</div>`,
};
/* a song's waveform: n bars, the first `played` lit, and an A-B loop over a part of it */
function wave(n, played, ab) {
  const bars = Array.from({ length: n }, (_, i) => `<i style="height:${Math.round(22 + 70 * Math.abs(Math.sin(i * .61) * Math.cos(i * .23)) + (i * 37) % 9)}%"${i < played ? ' class="on"' : ''}></i>`).join('');
  return `<div class="mk-wave">${bars}${ab ? '<b class="ab" style="left:30%;width:28%"></b>' : ''}</div>`;
}
const auCtl = () => `<div class="mk-au-ctl"><span>1:24</span><i class="pl"></i><span>3:52</span><em>${R.num(1.25, 2)}×</em><em class="on">A-B</em></div>`;
const vdBar = () => `<div class="mk-vd-bar"><i class="pl"></i><span class="tl"><u style="left:24%;width:30%"></u><b style="width:38%"></b></span><small>2:14 / 5:48</small><em>${R.num(1, 0)}×</em></div>`;
function subRows(edit) {
  const s = [['00:00:02,000', R.t('Where does this train go at night?')], ['00:00:05,700', R.t('North, past the last town on the map.')], ['00:00:09,400', R.t('And then?')], ['00:00:12,200', R.t('Then it comes back. It always comes back.')]];
  return `<div class="mk-tl">${Array.from({ length: 26 }, (_, i) => `<i style="left:${i * 3.8}%;width:${2 + (i % 3)}%"${i === 5 || i === 13 ? ' class="ov"' : ''}></i>`).join('')}</div><div class="mk-subs">${s.map(([tm, x], i) => `<p${edit && i === 1 ? ' class="ed"' : ''}><b>${i + 1}</b><span>${tm}</span>${R.esc(x)}</p>`).join('')}</div>`;
}
R.mock = kind => (R.MOCK[kind] || R.MOCK.page)();
/* 3D printing (js/gcode.js) and a table's chart (js/chart.js) */
const ring = (r, c) => `<circle cx="60" cy="45" r="${r}" class="${c}"/>`;
const vase = info => `<div class="mk-split${info ? ' w2' : ''}"><svg class="mk-gc" viewBox="0 0 120 90"><rect x="8" y="4" width="104" height="82" rx="3" class="bed"/>
  ${ring(33, 'sk')}${ring(26, 'in')}${ring(27.5, 'in')}${ring(29, 'out')}${Array.from({ length: 9 }, (_, i) => { const y = 23 + i * 5.5, h = Math.sqrt(Math.max(0, 600 - (y - 45) ** 2)); return `<path d="M${(60 - h).toFixed(1)} ${y}H${(60 + h).toFixed(1)}" class="fill"/>`; }).join('')}
  <path d="M60 45l18-30" class="tr"/></svg>${info ? `<div class="mk-ev"><b>${R.t('Print time')}</b><p>${R.t('{h} h {m} min', { h: 2, m: 14 })}</p><b>${R.t('Filament')}</b><p>${R.num(9.88, 2)} m · ${R.num(29.5, 1)} g</p><b>${R.t('Layer height')}</b><p>${R.num(.2, 1)} mm</p></div>` : ''}</div>`;
Object.assign(R.MOCK, {
  gcode: () => `<div class="mk-tools"><span class="pill on">${R.t('Layer {n} of {total}', { n: 92, total: 200 })}</span><span class="pill">${R.t('Travel moves')}</span></div>${vase()}`,
  gcodeInfo: () => vase(true),
  chart: () => `<div class="mk-tools"><span class="pill on">${R.t('Line')}</span><span class="pill">${R.t('Bars')}</span><span class="pill">${R.t('Dots')}</span></div><svg class="mk-ch" viewBox="0 0 120 70"><path d="M10 8v54h104" class="ax"/>${[20, 34, 48].map(y => `<path d="M10 ${y}h104" class="gr"/>`).join('')}
    <path d="M12 52 26 44 40 47 54 32 68 36 82 22 96 26 112 14" class="s0"/><path d="M12 58 26 55 40 50 54 51 68 44 82 46 96 38 112 34" class="s1"/></svg>`,
});
})();
