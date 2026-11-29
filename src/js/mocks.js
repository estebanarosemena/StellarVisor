/* StellarReader · the "screenshots" of the module store: small windows drawn in HTML and CSS, so the store has a
   preview for every module without shipping images. R.mock(kind) returns the body of one window. */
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
const RS = `fn main() {\n    let path = "notas.md";\n    let doc = open(path)?;\n    render(&doc); // 4 ms\n}`;
const PY = `def resumen(filas):\n    total = sum(f.monto for f in filas)\n    return round(total, 2)\n\nprint(resumen(ventas))`;
const table = (rows, cols, o = {}) => `<div class="mk-tbl" style="--c:${cols}">${Array.from({ length: rows * cols }, (_, i) => {
  const r = Math.floor(i / cols), c = i % cols, head = r === 0;
  return `<i class="${head ? 'th' : ''}${o.hl === c && !head ? ' hl' : ''}${o.sel === i ? ' sel' : ''}">${head ? '' : `<b style="width:${30 + ((i * 37) % 55)}%"></b>`}</i>`;
}).join('')}</div>`;
const tree = o => `<div class="mk-tree">${[
  ['{', 0], ['"nombre": "StellarReader",', 1, 's'], ['"version": "0.1.0",', 1, 's'], ['"modulos": [', 1], ['"markdown", "pdf", "code"', 2, 's'], ['],', 1],
  ['"ligero": true,', 1, 'k'], ['"arranque_ms": 280', 1, 'n'], ['}', 0]].map(([t, d, c]) => `<p style="--d:${d}"${o === 'find' && d === 2 ? ' class="hl"' : ''}>${d && t.includes(':') ? `<span class="tk-f">${R.esc(t.split(':')[0])}</span>:<span class="tk-${c || 'n'}">${R.esc(t.split(':').slice(1).join(':'))}</span>` : `<span class="${c ? 'tk-' + c : ''}">${R.esc(t)}</span>`}</p>`).join('')}</div>`;
const logLines = filter => [['INFO', 'Servidor iniciado en el puerto 8080'], ['INFO', 'Conexión desde 10.0.0.12'], ['WARN', 'Respuesta lenta: 840 ms'], ['INFO', 'GET /api/archivos 200'],
  ['ERROR', 'No se pudo abrir backup.db'], ['INFO', 'GET /api/modulos 200'], ['WARN', 'Memoria al 78 %'], ['INFO', 'Tarea programada lista']]
  .filter(([lv]) => !filter || lv !== 'INFO').map(([lv, t], i) => `<p><span class="lv ${lv.toLowerCase()}">${lv}</span><span>12:0${i}:4${i}</span>${t}</p>`).join('');
const fileRows = sel => [['informe.pdf', '3,2 MB'], ['fotos', '—', 1], ['notas.md', '4 KB'], ['presupuesto.xlsx', '180 KB'], ['logo.svg', '12 KB'], ['main.rs', '2 KB']]
  .map(([n, s, d], i) => `<p class="${sel && (i === 0 || i === 2) ? 'sel' : ''}">${sel ? `<i class="ck${i === 0 || i === 2 ? ' on' : ''}"></i>` : ''}${fic(d ? 'folder-images' : R.fileIcon(n))}<span>${n}</span><small>${s}</small></p>`).join('');
const gear = (wire, measure) => `<svg class="mk-3d${wire ? ' wire' : ''}" viewBox="0 0 120 90"><g transform="translate(60 47)">
  ${Array.from({ length: 12 }, (_, i) => `<path d="M-4 -34 L4 -34 L5 -27 L-5 -27Z" transform="rotate(${i * 30})"/>`).join('')}
  <ellipse rx="28" ry="28"/><ellipse rx="11" ry="11" class="h"/>${wire ? '<path class="w" d="M-28 0H28M0-28V28M-20-20 20 20M20-20-20 20"/>' : ''}</g>
  ${measure ? '<path class="ms" d="M22 84H98M22 80v8M98 80v8"/><text x="60" y="80" text-anchor="middle">62,0 mm</text>' : ''}</svg>`;

R.MOCK = {
  md: () => paper(`<b class="mh"></b>${lines([94, 86, 60])}<b class="mh s"></b>${['', '', ''].map((_, i) => `<p class="mk-task"><i class="${i < 2 ? 'on' : ''}"></i>${L(50 + i * 12)}</p>`).join('')}`, 'dark'),
  mdEdit: () => `<div class="mk-split"><div class="mk-src"><p><span class="tk-k"># </span>Notas</p><p>Texto con <span class="tk-k">**negrita**</span></p><p><span class="tk-f">- [x]</span> Hecho</p><p><span class="tk-f">- [ ]</span> Pendiente</p></div>${paper(`<b class="mh"></b>${lines([90, 70])}<p class="mk-task"><i class="on"></i>${L(40)}</p><p class="mk-task"><i></i>${L(52)}</p>`, 'dark')}</div>`,
  mdToc: () => `<div class="mk-split w"><div class="mk-toc"><p class="on">Bienvenido</p><p>Cómo funciona</p><p>Módulos</p><p>Atajos</p></div>${paper(`<b class="mh"></b>${lines([92, 84, 90, 66, 88, 72])}`, 'dark')}</div>`,
  page: () => paper(`<b class="mh"></b>${lines([92, 88, 95, 70])}<i class="ml gap"></i>${lines([90, 94, 85, 60])}<i class="ml gap"></i>${lines([88, 76])}`),
  pageHl: () => paper(`<b class="mh"></b>${lines([92, 88])}${L(80, 'hl')}${lines([95, 70])}<i class="mk-note">Revisar esta cifra</i>${lines([90, 94, 60])}`),
  thumbs: () => `<div class="mk-thumbs">${Array.from({ length: 6 }, (_, i) => `<div class="mk-mini${i === 2 ? ' sel' : ''}">${lines([70, 85, 60, 80], 's')}<small>${i + 1}</small></div>`).join('')}</div>`,
  doc: () => `<div class="mk-tools"><span class="pill">Onest</span><span class="pill">12</span><b>B</b><i>I</i><u>U</u><span class="dot" style="--c:var(--accent)"></span><span class="dot" style="--c:var(--accent2)"></span></div>${paper(`<b class="mh"></b>${lines([90, 84, 92, 50])}`)}`,
  docMargins: () => `<div class="mk-ruler"></div>${paper(`<div class="mk-margin">${lines([92, 84, 90, 70, 86])}</div>`)}`,
  docTable: () => paper(`<b class="mh s"></b>${lines([90, 70])}${table(4, 3)}${lines([80])}`),
  photo: () => `<div class="mk-view">${ph(0, 'big')}<div class="mk-strip">${[1, 2, 3, 4].map(i => ph(i)).join('')}</div></div>`,
  photoGrid: () => `<div class="mk-grid">${[0, 1, 2, 3, 4, 5, 2, 0].map(i => ph(i)).join('')}</div>`,
  crop: () => `<div class="mk-view">${ph(1, 'big')}<i class="mk-crop"></i></div>`,
  table: () => table(7, 5, { sel: 12 }),
  tableBig: () => `<div class="mk-badge">2.000.000 filas · 0,4 s</div>${table(6, 5)}`,
  tableFilter: () => `<div class="mk-tools"><span class="pill on">Región: Norte</span><span class="pill">Monto ↓</span></div>${table(6, 5, { hl: 3 })}`,
  tree: () => tree(),
  treeOk: () => `<div class="mk-badge ok">JSON válido · 9 líneas</div>${tree()}`,
  treeFind: () => `<div class="mk-find">$.modulos[*]</div>${tree('find')}`,
  code: () => code(RS, 'rust'),
  codeLangs: () => `<div class="mk-tabs"><span class="on">${fic('python')}resumen.py</span><span>${fic('rust')}main.rs</span><span>${fic('javascript')}app.js</span></div>${code(PY, 'py')}`,
  codeFind: () => `<div class="mk-find">render <span>→ dibujar</span> <small>2 de 5</small></div>${code(RS, 'rust').replace(/render/g, '<mark>render</mark>')}`,
  files: () => `<div class="mk-files">${fileRows()}</div>`,
  filesPreview: () => `<div class="mk-split w2"><div class="mk-files">${fileRows()}</div>${paper(`<b class="mh"></b>${lines([88, 76, 90, 60])}`)}</div>`,
  filesSel: () => `<div class="mk-files">${fileRows(true)}</div><div class="mk-badge">Extraer 2 elementos</div>`,
  book: night => `<div class="mk-book${night ? ' night' : ''}"><div>${lines([90, 94, 88, 92, 70, 90, 86])}</div><div>${lines([92, 85, 90, 94, 60])}<small>Capítulo 3 · 42 %</small></div></div>`,
  bookNight: () => R.MOCK.book(true),
  mail: () => `<div class="mk-mail"><p><b>De</b>facturas@ejemplo.com</p><p><b>Asunto</b>Factura 0042</p></div>${paper(lines([90, 84, 60, 88, 40]), 'dark')}`,
  mailAtt: () => `<div class="mk-mail"><p><b>Asunto</b>Contrato firmado</p></div><div class="mk-atts"><span>${fic('pdf')}contrato.pdf</span><span>${fic('image')}firma.png</span><span>${fic('word')}anexo.docx</span></div>`,
  log: () => `<div class="mk-log">${logLines()}</div>`,
  logFilter: () => `<div class="mk-tools"><span class="pill">Info</span><span class="pill on">Avisos</span><span class="pill on">Errores</span></div><div class="mk-log">${logLines(true)}</div>`,
  logLive: () => `<div class="mk-badge live">En vivo · 1,6 GB</div><div class="mk-log">${logLines()}</div>`,
  sql: () => `${code('CREATE TABLE productos (\n  id INTEGER PRIMARY KEY,\n  nombre TEXT NOT NULL,\n  precio REAL\n);', 'js')}`,
  model: () => gear(),
  modelWire: () => gear(true),
  modelMeasure: () => gear(false, true),
  font: () => `<div class="mk-font"><b>Aa</b><div>${'ABCDEFGabcdefg0123'.split('').map(c => `<span>${c}</span>`).join('')}</div></div>`,
  fontText: () => `<div class="mk-font t"><p style="font-size:22px">El veloz murciélago hindú</p><p style="font-size:15px">comía feliz cardillo y kiwi</p><p style="font-size:11px">0123456789 ¿¡ñáéíóú!?</p></div>`,
  fontWeights: () => `<div class="mk-font t">${[300, 400, 500, 600, 800].map(w => `<p style="font-weight:${w}">Peso ${w}</p>`).join('')}</div>`,
};
R.mock = kind => (R.MOCK[kind] || R.MOCK.page)();
})();
