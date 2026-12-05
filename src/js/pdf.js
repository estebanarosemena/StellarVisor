/* StellarVisor · PDF (R.pdf). The pages are drawn by pdf.js (vendor/pdfjs, loaded the first time a PDF opens, never at
   start) on the desk's own white sheets: lazily as they scroll into view, crisp at the reader's zoom and the screen's
   pixel ratio, with a text layer under them (select, copy, Ctrl F), the PDF's bookmarks in the outline and its links.
   Edit marks the pages (highlight, text box, pen, signature); saving writes a new copy with the marks flattened into
   the pages by pdf-lib (vendor/pdf-lib, loaded on the first save). The original file is never written.
   A mark lives in the page's own units (PDF points, the page as it is shown: top left, rotation applied). */
'use strict';
(() => {
const { t, esc } = R;
const V = p => new URL(`vendor/${p}`, document.baseURI).href;
const SVGNS = 'http://www.w3.org/2000/svg';
const SHEET = 860;            /* the width of a sheet at 100 %, the same as the other documents' */
const MAX_PX = 16e6;          /* the most pixels one page's canvas gets (WebKit's limit is 16.7 M) */
const TEXT_MAX = 600;         /* pages whose text is laid out for selection and Ctrl F (more would be millions of nodes) */
const FONT = 'Arial, Helvetica, "Liberation Sans", sans-serif';
const BASE = .9465;           /* where the first baseline sits in a line of 1.2, for Arial / Liberation Sans (in em) */
/* the PDF's text you change is written again in one of the standard families (as pdf-lib's standard fonts when saved) */
const FAM = { sans: FONT, serif: '"Times New Roman", Times, "Liberation Serif", serif', mono: '"Courier New", Courier, "Liberation Mono", monospace' };
const STD = { sans: ['Helvetica', 'HelveticaOblique', 'HelveticaBold', 'HelveticaBoldOblique'], serif: ['TimesRoman', 'TimesRomanItalic', 'TimesRomanBold', 'TimesRomanBoldItalic'], mono: ['Courier', 'CourierOblique', 'CourierBold', 'CourierBoldOblique'] };
const rtFont = (m, size = m.size) => `${m.italic ? 'italic ' : ''}${m.bold ? 'bold ' : ''}${size}px ${FAM[m.fam] || FONT}`;

/* ---------- the libraries, on demand ---------- */
let libP = null, worker = null, plP = null;
const lib = () => libP || (libP = import(V('pdfjs/pdf.min.js')).then(m => { m.GlobalWorkerOptions.workerSrc = V('pdfjs/pdf.worker.min.js'); return m; }, e => { libP = null; throw e; }));
const pdfLib = () => plP || (plP = new Promise((ok, no) => {
  if (window.PDFLib) return ok(window.PDFLib);
  const s = document.createElement('script'); s.src = V('pdf-lib/pdf-lib.min.js');
  s.onload = () => window.PDFLib ? ok(window.PDFLib) : no(new Error('pdf-lib'));
  s.onerror = () => { plP = null; no(new Error('pdf-lib')); };
  document.head.appendChild(s);
}));

/* ---------- the tools ---------- */
const svg = d => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
const ICO = {
  select: svg('<path d="M6.5 4.5v13.6l3.4-3.3 2.5 5.4 2.4-1.1-2.5-5.3h4.8z"/>'),
  hl: svg('<path d="m14.8 4.6 4.6 4.6-8.3 8.3-4.6-4.6z"/><path d="m6.5 12.9-2 5.1h4.6l1-1"/><path d="M13.5 20h7"/>'),
  text: svg('<path d="M5.5 7V5h13v2M12 5v14M9.5 19h5"/>'),
  pen: svg('<path d="M3.5 16.5c2.6-5.6 5.4-9 7-7.6 1.7 1.4-2.6 6.2-.4 6.9 2.1.7 3.9-4.3 6.2-4.3 1.6 0 1.4 2.3 4.2 2.6"/>'),
  sign: svg('<path d="M3.5 19.5h17"/><path d="M4.5 15.5c1.8-3.8 3.9-5.8 5.1-4.8 1.3 1-1.6 4.5.4 4.3 1.9-.2 3.3-3.7 5-3.4 1.1.2.6 2 1.9 2.2 1 .2 1.8-.5 2.6-1.1"/>'),
  erase: svg('<path d="M9.5 19.5h10"/><path d="m4.9 13.9 8.5-8.5a2 2 0 0 1 2.8 0l3 3a2 2 0 0 1 0 2.8l-7.2 7.2a2 2 0 0 1-1.4.6H9.7a2 2 0 0 1-1.4-.6l-3.4-3.4a.8.8 0 0 1 0-1.1z"/><path d="m9.3 9.5 5.2 5.2"/>'),
  undo: svg('<path d="M9.5 6.5 5 11l4.5 4.5"/><path d="M5 11h9.5a4.5 4.5 0 0 1 0 9H12"/>'),
  print: svg('<path d="M7 9V4.5h10V9"/><rect x="4" y="9" width="16" height="7.5" rx="2"/><path d="M7.5 13.5h9v6h-9z"/>'),
  del: svg('<path d="M7 7l10 10M17 7 7 17"/>'),
  retext: R.ic('edit'),
};
const TOOLS = [['select', t('Select and move')], ['retext', t('Edit text')], ['hl', t('Highlight')], ['text', t('Text box')], ['pen', t('Draw')], ['sign', t('Signature')], ['erase', t('Erase')]];
const HL = ['#FFE066', '#B2F2BB', '#A5D8FF', '#FCC2D7', '#FFC078'];
const INK = ['#141A2A', '#1E6FD9', '#C92A2A', '#2B8A3E', '#7D3C98'];
const SIZES = [10, 12, 14, 18, 24, 32], WIDTHS = [1, 2, 3, 5, 8];
const pref = Object.assign({ tool: 'select', hl: HL[0], ink: INK[0], size: 14, width: 2 }, R.load('sr.pdfTools', {}));
pref.tool = 'select';
const keepPref = () => R.save('sr.pdfTools', { hl: pref.hl, ink: pref.ink, size: pref.size, width: pref.width });

/* the bar's PDF part (app.js puts it in the reader's tools): print, and the marking tools while editing */
R.pdf = {};
R.pdf.bar = () => `<button class="tb" data-pdft="print" data-k="pdf" title="${t('Print (Ctrl P)')}" aria-label="${t('Print')}">${ICO.print}</button>
  <span class="fmt-tools pfmt" data-k="pdf" id="pdfBar">${TOOLS.map(([k, label]) => `<button class="tb ft" data-pdft="tool:${k}" title="${label}" aria-label="${label}" aria-pressed="false">${ICO[k]}</button>`).join('')}
    <span class="dt-sep pf-sep"></span><span class="wcols pf-cols"></span><select class="wsel pf-size" data-pdfsel="size"></select>
    <button class="tb ft" data-pdft="undo" title="${t('Undo (Ctrl Z)')}" aria-label="${t('Undo')}">${ICO.undo}</button></span>`;
function paintBar() {
  const bar = document.getElementById('pdfBar'); if (!bar) return;
  const tool = pref.tool, sel = S && S.sel && markById(S.sel);
  const kind = sel ? sel.type : tool;
  bar.dataset.tool = kind;
  bar.querySelectorAll('[data-pdft^="tool:"]').forEach(b => { const on = b.dataset.pdft === `tool:${tool}`; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
  const hl = kind === 'hl', ink = kind === 'pen' || kind === 'text' || (kind === 'retext' && !!sel);
  const cols = bar.querySelector('.pf-cols'), size = bar.querySelector('.pf-size');
  const cur = sel && sel.color ? sel.color : hl ? pref.hl : pref.ink;
  cols.hidden = !(hl || ink);
  cols.innerHTML = (hl ? HL : INK).map(c => `<button class="wcol${c === cur ? ' on' : ''}" data-pdft="color:${c}" style="--s:${c}" title="${t('Color {value}', { value: c })}" aria-label="${t('Color {value}', { value: c })}" aria-pressed="${c === cur}"></button>`).join('');
  size.hidden = !ink;
  if (ink) {
    const text = kind === 'text' || kind === 'retext', v = sel ? (text ? sel.size : sel.width) : (text ? pref.size : pref.width);
    size.title = text ? t('Font size') : t('Line width'); size.setAttribute('aria-label', size.title);
    const list = text ? SIZES : WIDTHS, opts = list.includes(v) ? list : [...list, v].sort((a, b) => a - b);  /* changed text keeps the PDF's own size */
    size.innerHTML = opts.map(n => `<option value="${n}"${n === v ? ' selected' : ''}>${R.num(n, n % 1 ? 1 : 0)} pt</option>`).join('');
  }
  bar.querySelector('.pf-sep').hidden = !(hl || ink);
}

/* ---------- the open document ---------- */
let S = null;   /* { d, h, m, pdf, pages, sf, k, want, q, running, edit, sel } */
const markById = id => S && S.d.marks.find(x => x.id === id);
let seq = 0;
const newId = () => `m${Date.now().toString(36)}${(seq++).toString(36)}`;
const dpr = () => window.devicePixelRatio || 1;

R.pdf.close = () => {
  const st = S; if (!st) return;
  finishText(); drag = null; editing = null;  /* nothing of this document carries into the next one */
  S = null;
  if (st.h) delete st.h.body.dataset.tool;
  if (st.io) st.io.disconnect();
  if (st.ro) st.ro.disconnect();
  st.pages.forEach(p => { if (p.task) p.task.cancel(); if (p.cv) p.cv.width = 0; });
  if (st.pdf) st.pdf.destroy().catch(() => {}); else if (st.task) st.task.destroy().catch(() => {});
  closeSign();
};

/* h: { body, scroll, desk, ez(), editing(), meta({ pages, toc }), change(dirty), refind(), fit() (the reader's own fit) } */
R.pdf.render = async (d, h) => {
  if (!S || S.d !== d || !S.pdf) R.pdf.close();
  const st = S || (S = { d, pages: [], want: new Set(), q: new Set(), running: 0, sel: null });
  st.h = h; st.edit = h.editing();
  d.marks = d.marks || []; d.undo = d.undo || []; if (d.savedMarks == null) d.savedMarks = '[]';
  h.body.className = 'pages pdf-pages';
  if (!st.pdf) h.body.innerHTML = `<div class="pdf-pg pdf-wait"><span class="pdf-spin"></span><span>${t('Opening the PDF…')}</span></div>`;
  try {
    st.m = await lib();
    if (!d.bytes) d.bytes = new Uint8Array(await (await fetch(d.url)).arrayBuffer());
    if (S !== st) return;
    if (!st.pdf) {
      worker = worker || new st.m.PDFWorker();
      const task = st.task = st.m.getDocument({ data: d.bytes.slice(), worker, isEvalSupported: false, enableXfa: false,
        cMapUrl: V('pdfjs/cmaps/'), cMapPacked: true, standardFontDataUrl: V('pdfjs/standard_fonts/'), wasmUrl: V('pdfjs/wasm/'), iccUrl: V('pdfjs/iccs/') });
      task.onPassword = () => { st.locked = true; task.destroy().catch(() => {}); };
      st.pdf = await task.promise;
    }
  } catch (e) {
    if (S !== st) return;
    const why = st.locked ? t("This PDF has a password. StellarVisor can't open protected PDFs yet.") : /Invalid PDF|InvalidPDF|bad XRef|FormatError/i.test(`${e && e.name} ${e && e.message}`) ? t("The file is damaged or isn't a PDF.") : st.m ? String(e && e.message || e) : t("Couldn't load the PDF viewer.");
    h.body.innerHTML = `<div class="pdf-pg pdf-wait err"><b>${t("Couldn't open the PDF")}</b><span>${esc(why)}</span></div>`;
    R.toast(t("Couldn't open the PDF"), { sub: `${d.name}: ${why}`, sound: 'error' });
    return;
  }
  if (S !== st) return;
  try { await build(st); } catch (e) {
    if (S !== st) return;
    const why = String(e && e.message || e);
    h.body.innerHTML = `<div class="pdf-pg pdf-wait err"><b>${t("Couldn't open the PDF")}</b><span>${esc(why)}</span></div>`;
    R.toast(t("Couldn't open the PDF"), { sub: `${d.name}: ${why}`, sound: 'error' });
  }
};

async function build(st) {
  const { pdf, h } = st, n = pdf.numPages;
  /* the same document drawn again: the pages and watchers of the last drawing go first */
  if (st.io) st.io.disconnect(); if (st.ro) st.ro.disconnect();
  st.pages.forEach(p => { if (p.task) p.task.cancel(); if (p.cv) p.cv.width = 0; });
  const first = await getPage({ i: 0, st });
  if (S !== st) return;
  const vp = first.getViewport({ scale: 1 });
  st.base = vp.width;
  st.pages = Array.from({ length: n }, (_, i) => ({ i, st, w: vp.width, h: vp.height, page: i ? null : first, vp1: i ? null : vp, k: 0 }));
  st.want.clear(); st.q.clear(); st.dests = [];
  tints();
  h.body.innerHTML = st.pages.map(p => `<div class="pdf-pg" data-p="${p.i}"><div class="textLayer"></div><div class="pdf-rl"></div><svg class="pdf-hl" preserveAspectRatio="none"></svg><svg class="pdf-ink" preserveAspectRatio="none"></svg><div class="pdf-ml"></div><span class="pdf-pn">${t('{n} of {total}', { n: R.num(p.i + 1), total: R.num(n) })}</span></div>`).join('');
  h.body.querySelectorAll('.pdf-pg').forEach((el, i) => { const p = st.pages[i]; p.el = el; p.tl = el.firstElementChild; });
  h.body.dataset.tool = st.edit ? pref.tool : '';
  st.sf = 0; st.k = 0; fitNow(st);
  st.pages.forEach(p => { if (p.vp1) paintMarks(p); });
  st.io = new IntersectionObserver(es => es.forEach(e => {
    const p = st.pages[+e.target.dataset.p]; if (!p) return;
    if (e.isIntersecting) { st.want.add(p); queue(p); } else { st.want.delete(p); st.q.delete(p); release(p); }
  }), { root: h.scroll, rootMargin: '120% 0px' });
  st.pages.forEach(p => st.io.observe(p.el));
  /* the room changes without the window changing (the outline, the panel, focus mode): fitted again once it settles */
  let rw = h.scroll.clientWidth, rt = 0;
  st.ro = new ResizeObserver(() => { const w = h.scroll.clientWidth; if (w === rw || S !== st) return; rw = w; cancelAnimationFrame(rt); rt = requestAnimationFrame(() => { if (S === st) (h.fit || R.pdf.fit)(); }); });
  st.ro.observe(h.scroll);
  h.meta({ pages: n });
  R.anim(h.body.firstElementChild, [{ opacity: 0, transform: 'translate3d(0,10px,0)' }, { opacity: 1, transform: 'none' }], { d: 420, e: R.EASE.out, clear: true });
  outline(st).then(toc => { if (S === st && toc.length) h.meta({ toc }); }, () => {});
  background(st);
}

/* the sheet colours (app.js's Night · Paper · Sepia): the page and its marks are shown through a CSS filter (pdf.css),
   so printing and saving keep the PDF's own colours. Sepia is a warm tint (white to the sepia sheet, black to a dark
   brown), an SVG colour matrix in the page, since CSS's sepia() can't warm white */
function tints() {
  if (document.getElementById('pdfTints')) return;
  const s = document.createElementNS(SVGNS, 'svg'); s.id = 'pdfTints'; s.setAttribute('aria-hidden', 'true');
  s.setAttribute('style', 'position:absolute;width:0;height:0;overflow:hidden;pointer-events:none');
  s.innerHTML = '<filter id="pdfSepia" color-interpolation-filters="sRGB"><feColorMatrix type="matrix" values=".811 0 0 0 .15  0 .819 0 0 .11  0 0 .785 0 .07  0 0 0 1 0"/></filter>';
  document.body.append(s);
}

/* a page's pdf.js object (and its size, which may differ from the first page's) */
function getPage(p) {
  if (p.page) return Promise.resolve(p.page);
  return p.pp || (p.pp = p.st.pdf.getPage(p.i + 1).then(pg => {
    p.page = pg; p.vp1 = pg.getViewport({ scale: 1 });
    if (p.el && (Math.abs(p.vp1.width - p.w) > .5 || Math.abs(p.vp1.height - p.h) > .5)) { p.w = p.vp1.width; p.h = p.vp1.height; size(p); p.k = 0; if (p.st.want.has(p)) queue(p); }
    if (p.el) paintMarks(p);
    return pg;
  }));
}
function size(p) {
  const s = p.st.sf, el = p.el; if (!el) return;
  el.style.width = `${(p.w * s).toFixed(2)}px`; el.style.height = `${(p.h * s).toFixed(2)}px`; el.style.setProperty('--scale-factor', s);
  el.querySelectorAll('svg').forEach(v => v.setAttribute('viewBox', `0 0 ${p.w} ${p.h}`));
}
/* at 100 % a page is as wide as the other documents' sheet, or the room the window has (560 px at least: below that
   the reader scales the whole desk down); the reader's zoom then scales the desk, so the page grows with it */
function fitNow(st) {
  if (!st.pages.length) return;
  const cs = getComputedStyle(st.h.desk), pad = (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0);
  const room = Math.max(560, (st.h.scroll.clientWidth || SHEET) - pad);
  const sf = Math.max(.2, Math.min(SHEET, room) / st.base), k = sf * (st.h.ez() || 1) * dpr();
  if (Math.abs(sf - st.sf) > 1e-4) { st.sf = sf; st.pages.forEach(size); }
  if (Math.abs(k - st.k) > 1e-4) { st.k = k; st.want.forEach(queue); }
}
R.pdf.fit = () => { if (S && S.pages.length) fitNow(S); };
/* the screen's pixel ratio changes (the window goes to another monitor, Windows' scale changes): drawn again, and the
   query is made anew each time, since one only says when the ratio it was made for stops matching */
const watchDpr = () => matchMedia(`(resolution: ${dpr()}dppx)`).addEventListener?.('change', () => { R.pdf.fit(); watchDpr(); }, { once: true });
watchDpr();

/* ---------- drawing the pages: nearest first, two at a time; far ones give their pixels back ---------- */
function queue(p) { if (p.k === p.st.k && p.cv) return; p.st.q.add(p); pump(p.st); }
function pump(st) {
  while (st.running < 2 && st.q.size && S === st) {
    const mid = st.h.scroll.getBoundingClientRect(), cy = mid.top + mid.height / 2;
    let best = null, bd = Infinity;
    st.q.forEach(p => { const r = p.el.getBoundingClientRect(), dd = Math.abs(r.top + r.height / 2 - cy); if (dd < bd) { bd = dd; best = p; } });
    st.q.delete(best); st.running++;
    draw(best).catch(() => {}).finally(() => { st.running--; pump(st); });
  }
}
async function draw(p) {
  const st = p.st, k = st.k;
  if (!st.want.has(p) || (p.k === k && p.cv)) return;
  const page = await getPage(p); if (S !== st || !st.want.has(p)) return;
  let vp = page.getViewport({ scale: k });
  if (vp.width * vp.height > MAX_PX) vp = page.getViewport({ scale: k * Math.sqrt(MAX_PX / (vp.width * vp.height)) });
  const cv = document.createElement('canvas'); cv.className = 'pdf-cv'; cv.width = Math.floor(vp.width); cv.height = Math.floor(vp.height);
  const task = p.task = page.render({ canvasContext: cv.getContext('2d', { alpha: false }), viewport: vp });
  try { await task.promise; } catch { cv.width = 0; return; } finally { if (p.task === task) p.task = null; }
  if (S !== st || !st.want.has(p)) { cv.width = 0; return; }
  const first = !p.cv;
  if (p.cv) { p.cv.width = 0; p.cv.replaceWith(cv); } else p.el.prepend(cv);
  p.cv = cv; p.k = k;
  if (first) R.anim(cv, [{ opacity: 0 }, { opacity: 1 }], { d: 220, e: R.EASE.out, clear: true });
  if (!p.links) links(p);
  if (!p.text) text(p);
  if (k !== st.k) queue(p);
}
function release(p) { if (p.task) { p.task.cancel(); p.task = null; } if (p.cv) { p.cv.width = 0; p.cv.remove(); p.cv = null; } p.k = 0; if (p.page) p.page.cleanup(); }  /* pdf.js's drawing data for the page goes too */

/* the text under the page: transparent, for selecting and for the reader's find bar */
function text(p) {
  if (p.text) return p.text;
  return (p.text = (async () => {
    const st = p.st, page = await getPage(p), tc = await page.getTextContent();
    if (S !== st) return;
    p.tc = tc; p.runs = null;  /* kept for Edit text: the lines a click can change */
    const layer = new st.m.TextLayer({ textContentSource: tc, container: p.tl, viewport: page.getViewport({ scale: st.sf }) });
    await layer.render();
    const end = document.createElement('div'); end.className = 'endOfContent'; p.tl.append(end);
  })().catch(() => {}));
}
/* after the first pages: every page's size and text, a little at a time; Ctrl F then finds in the whole PDF */
async function background(st) {
  const idle = () => new Promise(r => (window.requestIdleCallback || setTimeout)(r, { timeout: 120 }));
  /* the pages of this drawing only: one drawn again (the same document) starts its own walk, and this one stops */
  const pages = st.pages;
  await new Promise(r => setTimeout(r, 350));
  for (const p of pages) {
    if (S !== st || st.pages !== pages) return;
    await getPage(p).catch(() => {});
    if (p.i < TEXT_MAX) await text(p);
    if (p.i % 8 === 7) await idle();
  }
  if (S === st && st.pages === pages) st.h.refind();
}
/* the PDF's links: the web opens outside (app.js), a place in the document scrolls there */
async function links(p) {
  p.links = true;
  let ann = []; try { ann = await p.page.getAnnotations({ intent: 'display' }); } catch { return; }
  const st = p.st; if (S !== st) return;
  const box = document.createElement('div'); box.className = 'pdf-ln';
  for (const a of ann) {
    if (a.subtype !== 'Link' || !a.rect) continue;
    const [x1, y1, x2, y2] = p.vp1.convertToViewportRectangle(a.rect), l = Math.min(x1, x2), tp = Math.min(y1, y2), w = Math.abs(x2 - x1), hh = Math.abs(y2 - y1);
    const el = document.createElement('a');
    if (a.url && /^(https?:|mailto:)/i.test(a.url)) { el.href = a.url; el.title = a.url; }
    else if (a.dest) { el.href = '#'; el.dataset.pdest = st.dests.push(a.dest) - 1; }
    else continue;
    Object.assign(el.style, { left: `${l / p.w * 100}%`, top: `${tp / p.h * 100}%`, width: `${w / p.w * 100}%`, height: `${hh / p.h * 100}%` });
    box.append(el);
  }
  if (box.childElementCount) p.el.append(box);
}
const destTop = d => { const k = d[1] && d[1].name; return k === 'XYZ' ? d[3] : k === 'FitH' || k === 'FitBH' ? d[2] : k === 'FitR' ? d[5] : null; };
async function resolve(st, dest) {
  if (typeof dest === 'string') dest = await st.pdf.getDestination(dest);
  if (!Array.isArray(dest)) return null;
  const ref = dest[0], i = Number.isInteger(ref) ? ref : await st.pdf.getPageIndex(ref), p = st.pages[i]; if (!p) return null;
  await getPage(p);
  const top = destTop(dest);
  return { p, y: top == null ? 0 : Math.max(0, Math.min(1, p.vp1.convertToViewportPoint(0, top)[1] / p.h)) };
}
async function goDest(dest) {
  const st = S; if (!st) return;
  const r = await resolve(st, dest).catch(() => null); if (!r || S !== st) return;
  const box = r.p.el.getBoundingClientRect(), top = st.h.scroll.getBoundingClientRect().top;
  st.h.scroll.scrollBy({ top: box.top + r.y * box.height - top - 24, behavior: 'smooth' });
  R.sound('focus_move');
}
/* the PDF's bookmarks, as the reader's outline: each one an anchor on its page */
async function outline(st) {
  const items = await st.pdf.getOutline(); if (!items || !items.length) return [];
  const flat = [];
  const walk = (list, lv) => { for (const it of list) { if (flat.length >= 500) return; flat.push([it, lv]); if (it.items && it.items.length && lv < 6) walk(it.items, lv + 1); } };
  walk(items, 1);
  const toc = [];
  for (const [n, [it, lv]] of flat.entries()) {
    const r = it.dest ? await resolve(st, it.dest).catch(() => null) : null;
    if (S !== st) return [];
    if (!r) continue;
    const a = document.createElement('i'); a.className = 'pdf-anc'; a.id = `pdfo-${n}`; a.style.top = `${r.y * 100}%`; r.p.el.append(a);
    toc.push({ id: a.id, lv, text: String(it.title || '').replace(/\s+/g, ' ').trim() || '…' });
  }
  return toc;
}

/* ---------- the marks ---------- */
const el = (tag, cls, ns) => { const e = ns ? document.createElementNS(SVGNS, tag) : document.createElement(tag); if (cls) e.setAttribute('class', cls); return e; };
const px = v => `calc(var(--scale-factor) * ${(+v).toFixed(2)}px)`;
const smooth = pts => {
  if (pts.length === 1) return `M${pts[0][0]} ${pts[0][1]}l.01 0`;
  let d = `M${pts[0][0].toFixed(2)} ${pts[0][1].toFixed(2)}`;
  for (let i = 1; i < pts.length - 1; i++) { const [x, y] = pts[i], [nx, ny] = pts[i + 1]; d += `Q${x.toFixed(2)} ${y.toFixed(2)} ${((x + nx) / 2).toFixed(2)} ${((y + ny) / 2).toFixed(2)}`; }
  const l = pts[pts.length - 1]; return `${d}L${l[0].toFixed(2)} ${l[1].toFixed(2)}`;
};
/* the box around points [[x, y], ...], walked once: a long stroke's points are never spread into Math.min's arguments
   (past about a hundred thousand of them that throws) */
const ptsBox = pts => { let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity; for (const q of pts) { if (q[0] < x1) x1 = q[0]; if (q[0] > x2) x2 = q[0]; if (q[1] < y1) y1 = q[1]; if (q[1] > y2) y2 = q[1]; } return [x1, y1, x2, y2]; };
function bbox(m) {
  if (m.type === 'hl') return ptsBox(m.rects.flatMap(r => [[r[0], r[1]], [r[0] + r[2], r[1] + r[3]]]));
  if (m.type === 'pen') { const [x1, y1, x2, y2] = ptsBox(m.pts), w = m.width / 2; return [x1 - w, y1 - w, x2 + w, y2 + w]; }
  if (m.type === 'text') { const lines = (m.text || ' ').split('\n'); let w = m.size * .6; for (const l of lines) w = Math.max(w, textW(l, m.size)); return [m.x, m.y, m.x + w, m.y + lines.length * m.size * 1.2]; }
  if (m.type === 'retext') { const [x, y, w, h] = m.cover, b = rtBox(m); return [Math.min(x, b[0]), Math.min(y, b[1]), Math.max(x + w, b[2]), Math.max(y + h, b[3])]; }
  return [m.x, m.y, m.x + m.w, m.y + m.h];
}
let mctx = null;
const measure = (s, font) => { mctx = mctx || document.createElement('canvas').getContext('2d'); mctx.font = font; return mctx.measureText(s); };
const textW = (s, size) => measure(s, `${size}px ${FONT}`).width;
/* where the baseline sits in a line of 1.2 for a family (in em): half the leading, then the font's ascent */
const bases = new Map();
const baseOf = m => {
  const k = rtFont(m, 100); if (bases.has(k)) return bases.get(k);
  const mt = measure('Hg', k), a = mt.fontBoundingBoxAscent / 100, d = mt.fontBoundingBoxDescent / 100;
  const v = a > 0 && d >= 0 ? (1.2 - a - d) / 2 + a : BASE; bases.set(k, v); return v;
};
/* changed text: where its new words are (the cover stays on the original's place) */
const rtBox = m => { const bs = baseOf(m), w = m.text ? measure(m.text, rtFont(m)).width : 0; return [m.x, m.b - bs * m.size, m.x + Math.max(w, m.size * .3), m.b + (1.2 - bs) * m.size]; };
function paintMarks(p) {
  if (!p.el || !p.vp1) return;
  const st = p.st, d = st.d, hl = p.el.querySelector('.pdf-hl'), ink = p.el.querySelector('.pdf-ink'), ml = p.el.querySelector('.pdf-ml'), rl = p.el.querySelector('.pdf-rl');
  const editing = ml.querySelector('.pdf-tx.editing'), reEditing = rl.querySelector('.pdf-rtx.editing');
  hl.innerHTML = ''; ink.innerHTML = ''; [...ml.children].forEach(c => { if (c !== editing) c.remove(); }); [...rl.children].forEach(c => { if (c !== reEditing) c.remove(); });
  for (const m of d.marks) {
    if (m.page !== p.i) continue;
    if (m.type === 'retext') {
      /* the original covered with the page's own colour, the new words on its baseline */
      const [cx, cy, cw, ch] = m.cover, c = el('div', 'pdf-rt'); c.dataset.id = m.id;
      Object.assign(c.style, { left: px(cx), top: px(cy), width: px(cw), height: px(ch), background: m.bg });
      rl.insertBefore(c, rl.firstChild);  /* covers first, then every mark's words over them */
      const s = { left: px(m.x), top: px(m.b - baseOf(m) * m.size), fontSize: px(m.size), fontFamily: FAM[m.fam] || FONT, fontWeight: m.bold ? '700' : '400', fontStyle: m.italic ? 'italic' : 'normal', color: m.color };
      if (reEditing && reEditing.dataset.id === m.id) { Object.assign(reEditing.style, s); continue; }
      const e = el('div', 'pdf-rtx'); e.dataset.id = m.id; e.textContent = m.text; Object.assign(e.style, s); rl.append(e);
      continue;
    }
    if (m.type === 'hl') m.rects.forEach(r => { const e = el('rect', '', 1); e.setAttribute('x', r[0]); e.setAttribute('y', r[1]); e.setAttribute('width', r[2]); e.setAttribute('height', r[3]); e.setAttribute('rx', 1.2); e.setAttribute('fill', m.color); hl.append(e); });
    else if (m.type === 'pen') { const e = el('path', '', 1); e.setAttribute('d', smooth(m.pts)); e.setAttribute('stroke', m.color); e.setAttribute('stroke-width', m.width); ink.append(e); }
    else if (m.type === 'text') {
      if (editing && editing.dataset.id === m.id) { Object.assign(editing.style, { left: px(m.x), top: px(m.y), fontSize: px(m.size), color: m.color }); continue; }
      const e = el('div', 'pdf-tx'); e.dataset.id = m.id; e.textContent = m.text; Object.assign(e.style, { left: px(m.x), top: px(m.y), fontSize: px(m.size), color: m.color }); ml.append(e);
    } else if (m.type === 'sign') { const e = el('img', 'pdf-sg'); e.src = m.src; e.alt = ''; e.draggable = false; Object.assign(e.style, { left: px(m.x), top: px(m.y), width: px(m.w), height: px(m.h) }); ml.append(e); }
  }
  const sel = st.sel && markById(st.sel);
  if (sel && sel.page === p.i && st.edit) {
    const [x1, y1, x2, y2] = bbox(sel), b = el('div', 'pdf-sel'), pad = 3;
    Object.assign(b.style, { left: px(x1 - pad), top: px(y1 - pad), width: px(x2 - x1 + pad * 2), height: px(y2 - y1 + pad * 2) });
    b.innerHTML = `<button class="pdf-del" data-pdft="delete" title="${t('Delete (Del)')}" aria-label="${t('Delete')}">${ICO.del}</button>${sel.type === 'sign' ? `<span class="pdf-rs" title="${t('Drag to resize')}"></span>` : ''}`;
    ml.append(b);
  }
  if (st.hover && st.hover.page === p.i) { const [x1, y1, x2, y2] = st.hover.box || bbox(st.hover), b = el('div', pref.tool === 'retext' ? 'pdf-sel rt' : 'pdf-sel erase'); Object.assign(b.style, { left: px(x1 - 3), top: px(y1 - 3), width: px(x2 - x1 + 6), height: px(y2 - y1 + 6) }); ml.append(b); }
}
const paintPage = i => { const p = S && S.pages[i]; if (p) paintMarks(p); };
const paintAll = () => S && S.pages.forEach(p => { if (p.vp1 && (p.el.querySelector('.pdf-ml').childElementCount || p.el.querySelector('.pdf-rl').childElementCount || p.el.querySelector('.pdf-hl').childElementCount || p.el.querySelector('.pdf-ink').childElementCount || S.d.marks.some(m => m.page === p.i))) paintMarks(p); });

/* one step for Undo: the marks as they were before a change */
const snap = () => JSON.stringify(S.d.marks);
function commit(before) {
  const d = S.d; if (before === snap()) return;
  d.undo.push(before); if (d.undo.length > 200) d.undo.shift();
  changed();
}
function changed() { const d = S.d; S.h.change(!!(d.marks && d.marks.length) && snap() !== d.savedMarks); }  /* no marks: the file as it is on disk */
function undo() {
  const st = S; if (!st) return;
  finishText();
  const prev = st.d.undo.pop();
  if (prev == null) { R.sound('unavailable'); return; }
  st.d.marks = JSON.parse(prev); st.sel = null; st.hover = null;
  paintAll(); paintBar(); changed(); R.sound('undo');
}
function remove(id) {
  const st = S, before = snap(), m = markById(id); if (!m) return;
  st.d.marks = st.d.marks.filter(x => x.id !== id);
  if (st.sel === id) st.sel = null; if (st.hover === m) st.hover = null;
  paintPage(m.page); paintBar(); commit(before); R.sound('delete');
}

/* what is under a point of a page (the last drawn first) */
function hit(p, x, y) {
  const near = (px0, py0, ax, ay, bx, by) => { const dx = bx - ax, dy = by - ay, l = dx * dx + dy * dy, u = l ? Math.max(0, Math.min(1, ((px0 - ax) * dx + (py0 - ay) * dy) / l)) : 0; return Math.hypot(px0 - ax - u * dx, py0 - ay - u * dy); };
  const ms = S.d.marks.filter(m => m.page === p.i);
  for (let i = ms.length - 1; i >= 0; i--) {
    const m = ms[i];
    if (m.type === 'pen') { const tol = m.width / 2 + 4; if (m.pts.length === 1 ? Math.hypot(x - m.pts[0][0], y - m.pts[0][1]) < tol : m.pts.some((q, k) => k && near(x, y, m.pts[k - 1][0], m.pts[k - 1][1], q[0], q[1]) < tol)) return m; continue; }
    if (m.type === 'hl') { if (m.rects.some(r => x >= r[0] - 1 && x <= r[0] + r[2] + 1 && y >= r[1] - 1 && y <= r[1] + r[3] + 1)) return m; continue; }
    const [x1, y1, x2, y2] = bbox(m); if (x >= x1 - 2 && x <= x2 + 2 && y >= y1 - 2 && y <= y2 + 2) return m;
  }
  return null;
}
/* ---------- Edit text: the PDF's own lines ---------- */
/* the page's text as lines: pdf.js's pieces, upright and in one font, joined when they sit on one baseline close together.
   In the page's units: x1, x2, top, bottom, the baseline b and the font size h */
function runs(p) {
  if (p.runs) return p.runs;
  if (!p.tc || !p.vp1) return [];
  const U = p.st.m.Util, vp = p.vp1, styles = p.tc.styles || {}, out = [];
  let cur = null;
  for (const it of p.tc.items) {
    if (typeof it.str !== 'string') continue;
    const tx = U.transform(vp.transform, it.transform), h = Math.hypot(tx[2], tx[3]);
    if (!h || tx[0] <= 0 || tx[3] >= 0 || Math.abs(tx[1]) > h * .01 || Math.abs(tx[2]) > h * .01) { cur = null; continue; }  /* turned or mirrored text stays as it is */
    const sty = styles[it.fontName] || {}, asc = sty.ascent > .3 && sty.ascent < 1.5 ? sty.ascent : .8, desc = sty.descent < 0 && sty.descent > -.8 ? sty.descent : -.2;
    const x1 = tx[4], b = tx[5], x2 = x1 + Math.abs(it.width || 0), top = b - asc * h, bot = b - desc * h;
    if (!it.str.trim()) { if (cur && it.hasEOL) cur = null; continue; }
    if (cur && cur.font === it.fontName && Math.abs(cur.h - h) < h * .15 && Math.abs(cur.b - b) < h * .25 && x1 > cur.x2 - h * .5 && x1 - cur.x2 < h * 1.2) {
      const gap = x1 - cur.x2 > h * .15 && !/\s$/.test(cur.text) && !/^\s/.test(it.str);
      cur.text += (gap ? ' ' : '') + it.str; cur.x2 = Math.max(cur.x2, x2); cur.top = Math.min(cur.top, top); cur.bot = Math.max(cur.bot, bot);
    } else { cur = { page: p.i, font: it.fontName, h, b, x1, x2, top, bot, text: it.str }; out.push(cur); }
    if (it.hasEOL) cur = null;
  }
  for (const r of out) { r.text = r.text.replace(/\s+/g, ' ').trim(); r.box = [r.x1, r.top, r.x2, r.bot]; }
  return (p.runs = out.filter(r => r.text && r.x2 - r.x1 > .5));
}
const runAt = (p, x, y) => {
  let best = null, ba = Infinity;
  for (const r of runs(p)) if (x >= r.x1 - 1.5 && x <= r.x2 + 1.5 && y >= r.top - 1 && y <= r.bot + 1) { const a = (r.x2 - r.x1) * (r.bot - r.top); if (a < ba) { ba = a; best = r; } }
  return best;
};
/* the family and style from the font's name (Helvetica / Times / Courier and their kin), or pdf.js's own guess */
function guessFont(p, id) {
  let name = '', bold = false, italic = false;
  try { const o = p.page.commonObjs; if (o.has(id)) { const f = o.get(id); name = String(f.name || f.fallbackName || ''); bold = !!f.bold; italic = !!f.italic; } } catch { /* not drawn yet */ }
  const n = name.replace(/^[A-Z]{6}\+/, ''), guess = ((p.tc && p.tc.styles[id]) || {}).fontFamily || '';
  const fam = /courier|mono|consol|menlo|typewriter|code/i.test(n) || (!n && guess === 'monospace') ? 'mono'
    : /sans|arial|helvet|verdana|calibri|segoe|tahoma|trebuchet|gothic|roboto|lato|futura|frutiger|myriad|univers|gill/i.test(n) ? 'sans'
    : /times|roman|serif|georgia|garamond|cambria|palatino|minion|baskerville|caslon|bodoni|century|book|antiqua/i.test(n) || (!n && guess === 'serif') ? 'serif' : 'sans';
  return { fam, bold: bold || /bold|black|heavy|semibold|demi|[-,]bd\b/i.test(n), italic: italic || /italic|oblique|[-,]it\b/i.test(n) };
}
/* the page's colour around the words and the words' own colour, read from the drawn page */
const hex = (r, g, b) => `#${[r, g, b].map(v => v.toString(16).padStart(2, '0')).join('')}`;
function inks(p, c) {
  const out = { fg: '#000000', bg: '#ffffff' }, cv = p.cv; if (!cv || !cv.width) return out;
  const k = cv.width / p.w, x0 = Math.max(0, Math.floor(c[0] * k) - 2), y0 = Math.max(0, Math.floor(c[1] * k) - 2);
  const x1 = Math.min(cv.width, Math.ceil((c[0] + c[2]) * k) + 2), y1 = Math.min(cv.height, Math.ceil((c[1] + c[3]) * k) + 2), w = x1 - x0, hh = y1 - y0;
  if (w < 3 || hh < 3) return out;
  let px0; try { px0 = cv.getContext('2d').getImageData(x0, y0, w, hh).data; } catch { return out; }
  const count = new Map(); let bk = 0, bn = 0;
  for (let y = 0; y < hh; y++) for (let x = 0; x < w; x++) {
    if (x > 1 && x < w - 2 && y > 1 && y < hh - 2) continue;  /* the edge of the box: the paper */
    const i = (y * w + x) * 4, q = (px0[i] >> 3) << 10 | (px0[i + 1] >> 3) << 5 | px0[i + 2] >> 3, n = (count.get(q) || 0) + 1;
    count.set(q, n); if (n > bn) { bn = n; bk = i; }
  }
  const br = px0[bk], bg = px0[bk + 1], bb = px0[bk + 2];
  let far = 0, fi = -1;
  for (let i = 0; i < px0.length; i += 4) { const dd = Math.abs(px0[i] - br) + Math.abs(px0[i + 1] - bg) + Math.abs(px0[i + 2] - bb); if (dd > far) { far = dd; fi = i; } }
  out.bg = br > 245 && bg > 245 && bb > 245 ? '#ffffff' : hex(br, bg, bb);
  if (fi >= 0 && far > 90) { const r = px0[fi], g = px0[fi + 1], b = px0[fi + 2]; out.fg = Math.max(r, g, b) < 16 ? '#000000' : hex(r, g, b); }
  return out;
}
const r2 = v => Math.round(v * 100) / 100;
function retextFrom(p, r) {
  const f = guessFont(p, r.font), pad = r.h * .06;
  const x = Math.max(0, r.x1 - pad), y = Math.max(0, r.top - pad), cover = [x, y, Math.min(p.w, r.x2 + pad) - x, Math.min(p.h, r.bot + pad) - y].map(r2);
  const c = inks(p, cover);
  return { id: newId(), type: 'retext', page: p.i, cover, x: r2(r.x1), b: r2(r.b), size: r2(r.h), fam: f.fam, bold: f.bold, italic: f.italic, color: c.fg, bg: c.bg, text: r.text, orig: r.text };
}

const pageAt = e => { const pe = e.target.closest && e.target.closest('.pdf-pg[data-p]'); return pe && S ? S.pages[+pe.dataset.p] : null; };
const ptIn = (p, e) => { const r = p.el.getBoundingClientRect(); return [(e.clientX - r.left) / r.width * p.w, (e.clientY - r.top) / r.height * p.h]; };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/* ---------- editing: the pointer on a page ---------- */
let drag = null;
function onDown(e) {
  const st = S; if (!st || !st.edit || e.button !== 0) return;
  if (e.target.closest('.pdf-tx.editing, .pdf-rtx.editing, .pdf-del')) return;
  const p = pageAt(e); if (!p || !p.vp1) return;
  const [x, y] = ptIn(p, e), tool = pref.tool;
  if (e.target.closest('.pdf-rs')) {
    const m = markById(st.sel); if (!m) return;
    e.preventDefault(); drag = { kind: 'resize', p, m, x, y, w0: m.w, h0: m.h, before: snap(), id: e.pointerId }; p.el.setPointerCapture(e.pointerId); return;
  }
  finishText();
  if (tool === 'select' || tool === 'erase') {
    const m = hit(p, x, y);
    if (tool === 'erase') { e.preventDefault(); if (m) remove(m.id); return; }
    if (!m) { if (st.sel) { st.sel = null; paintPage(p.i); paintAllSel(); paintBar(); } return; }
    e.preventDefault(); getSelection().removeAllRanges();
    const was = st.sel; st.sel = m.id; if (was && was !== m.id) paintAllSel(); paintPage(p.i); paintBar();
    drag = { kind: 'move', p, m, x, y, moved: false, before: snap(), again: was === m.id, id: e.pointerId }; p.el.setPointerCapture(e.pointerId);
    return;
  }
  if (tool === 'retext') {
    e.preventDefault(); getSelection().removeAllRanges();
    const m = hit(p, x, y), at = [e.clientX, e.clientY];
    if (m && m.type === 'retext') { st.sel = m.id; st.hover = null; paintAllSel(); editText(m, snap(), at); return; }
    const r = runAt(p, x, y);
    if (!r) { if (st.sel) { st.sel = null; paintAllSel(); paintBar(); } return; }
    const before = snap(), nm = retextFrom(p, r);
    st.d.marks.push(nm); st.sel = nm.id; st.hover = null; paintAllSel(); paintPage(p.i); editText(nm, before, at); R.sound('click'); return;
  }
  if (tool === 'hl') {
    if (e.target.closest('.textLayer span')) { p.tl.classList.add('selecting'); drag = { kind: 'select', p }; return; }  /* the browser selects the text */
    e.preventDefault(); getSelection().removeAllRanges();
    const r = el('div', 'pdf-box'); r.style.background = pref.hl; p.el.querySelector('.pdf-ml').append(r);
    drag = { kind: 'box', p, x, y, r, id: e.pointerId }; p.el.setPointerCapture(e.pointerId); onMove(e); return;
  }
  if (tool === 'pen') {
    e.preventDefault();
    const path = el('path', 'live', 1); path.setAttribute('stroke', pref.ink); path.setAttribute('stroke-width', pref.width); p.el.querySelector('.pdf-ink').append(path);
    drag = { kind: 'pen', p, pts: [[x, y]], path, id: e.pointerId }; p.el.setPointerCapture(e.pointerId); path.setAttribute('d', smooth(drag.pts)); return;
  }
  if (tool === 'text') {
    e.preventDefault();
    const m = hit(p, x, y);
    if (m && m.type === 'text') { st.sel = m.id; paintAllSel(); editText(m); return; }
    const before = snap(), nm = { id: newId(), type: 'text', page: p.i, x: clamp(x, 0, p.w - 10), y: clamp(y - pref.size * .6, 0, p.h - pref.size), size: pref.size, color: pref.ink, text: '' };
    st.d.marks.push(nm); st.sel = nm.id; paintAllSel(); paintPage(p.i); editText(nm, before); R.sound('click'); return;
  }
  if (tool === 'sign') {
    e.preventDefault();
    if (!sig) { openSign(); return; }
    const before = snap(), w = Math.min(170, p.w * .4), hh = w / sig.ar;
    const nm = { id: newId(), type: 'sign', page: p.i, x: clamp(x - w / 2, 0, p.w - w), y: clamp(y - hh / 2, 0, p.h - hh), w, h: hh, src: sig.src };
    st.d.marks.push(nm); st.sel = nm.id; setTool('select', true); paintPage(p.i); commit(before); R.sound('toggle_on');
  }
}
function onMove(e) {
  const st = S; if (!st || !st.edit) return;
  if (!drag) {
    if (pref.tool !== 'erase' && pref.tool !== 'retext') return;
    const p = pageAt(e); let m = null;
    if (p && p.vp1) {
      const [x, y] = ptIn(p, e); m = hit(p, x, y);
      if (pref.tool === 'retext') { if (m && m.type !== 'retext') m = null; if (!m) m = runAt(p, x, y); if (m && editing && editing.m === m) m = null; }  /* the PDF's lines, or the ones already changed */
    }
    if (m !== st.hover) { const old = st.hover; st.hover = m; if (old) paintPage(old.page); if (m) paintPage(m.page); }
    return;
  }
  if (drag.id != null && e.pointerId !== drag.id) return;
  const p = drag.p, [x, y] = ptIn(p, e);
  if (drag.kind === 'pen') {
    const l = drag.pts[drag.pts.length - 1], q = [clamp(x, 0, p.w), clamp(y, 0, p.h)];
    if (Math.hypot(q[0] - l[0], q[1] - l[1]) < .7 / (st.h.ez() || 1)) return;
    drag.pts.push(q); drag.path.setAttribute('d', smooth(drag.pts));
  } else if (drag.kind === 'box') {
    const x1 = clamp(Math.min(x, drag.x), 0, p.w), y1 = clamp(Math.min(y, drag.y), 0, p.h), x2 = clamp(Math.max(x, drag.x), 0, p.w), y2 = clamp(Math.max(y, drag.y), 0, p.h);
    drag.rect = [x1, y1, x2 - x1, y2 - y1];
    Object.assign(drag.r.style, { left: px(x1), top: px(y1), width: px(x2 - x1), height: px(y2 - y1) });
  } else if (drag.kind === 'move') {
    let dx = x - drag.x, dy = y - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < 2) return;
    drag.moved = true;
    const m = drag.m, [x1, y1, x2, y2] = m.type === 'retext' ? rtBox(m) : bbox(m);
    dx = clamp(dx, -x1, p.w - x2); dy = clamp(dy, -y1, p.h - y2);
    if (m.type === 'hl') m.rects.forEach(r => { r[0] += dx; r[1] += dy; });
    else if (m.type === 'pen') m.pts.forEach(q => { q[0] += dx; q[1] += dy; });
    else if (m.type === 'retext') { m.x += dx; m.b += dy; }  /* the new words move; the cover stays on the original */
    else { m.x += dx; m.y += dy; }
    drag.x += dx; drag.y += dy; paintPage(p.i);
  } else if (drag.kind === 'resize') {
    const m = drag.m, ar = drag.w0 / drag.h0, w = clamp(drag.w0 + (x - drag.x), 24, p.w - m.x);
    m.w = Math.min(w, (p.h - m.y) * ar); m.h = m.w / ar; paintPage(p.i);
  }
}
function onUp(e) {
  const st = S; if (!st || !drag) return;
  if (drag.id != null && e.pointerId !== drag.id) return;
  const g = drag; drag = null;
  const p = g.p; try { if (g.id != null) p.el.releasePointerCapture(g.id); } catch { /* already released */ }
  if (g.kind === 'select') { p.tl.classList.remove('selecting'); hlSelection(); return; }
  if (g.kind === 'pen') {
    g.path.remove();
    const before = snap(); st.d.marks.push({ id: newId(), type: 'pen', page: p.i, color: pref.ink, width: pref.width, pts: g.pts.map(q => [+q[0].toFixed(2), +q[1].toFixed(2)]) });
    paintPage(p.i); commit(before); return;
  }
  if (g.kind === 'box') {
    g.r.remove();
    if (!g.rect || g.rect[2] < 3 || g.rect[3] < 3) return;
    const before = snap(); st.d.marks.push({ id: newId(), type: 'hl', page: p.i, color: pref.hl, rects: [g.rect.map(v => +v.toFixed(2))] });
    paintPage(p.i); commit(before); R.sound('toggle_on'); return;
  }
  if (g.kind === 'move') {
    if (g.moved) commit(g.before);
    else if (g.again && (g.m.type === 'text' || g.m.type === 'retext')) editText(g.m, snap(), [e.clientX, e.clientY]);
    return;
  }
  if (g.kind === 'resize') commit(g.before);
}
/* the text selected with the highlighter: its lines, one mark per page */
function hlSelection() {
  const st = S, s = getSelection(); if (!st || !s.rangeCount || s.isCollapsed) return;
  const range = s.getRangeAt(0), rects = [...range.getClientRects()].filter(r => r.width > .5 && r.height > .5);
  /* only the pages the selection runs over are looked at (not every page of a long PDF for every piece) */
  const pageOf = n => { const e = n && (n.nodeType === 1 ? n : n.parentElement), pe = e && e.closest('.pdf-pg[data-p]'); return pe ? +pe.dataset.p : -1; };
  const a = pageOf(range.startContainer), z = pageOf(range.endContainer);
  const near = a >= 0 && z >= a ? st.pages.slice(a, z + 1) : st.pages, boxes = new Map();
  const boxOf = q => { let b = boxes.get(q); if (!b) boxes.set(q, b = q.el.getBoundingClientRect()); return b; };
  const by = new Map();
  for (const r of rects) {
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    const p = near.find(q => { if (!q.vp1) return false; const b = boxOf(q); return cx >= b.left && cx <= b.right && cy >= b.top && cy <= b.bottom; });
    if (!p) continue;
    const b = p.el.getBoundingClientRect(), fx = p.w / b.width, fy = p.h / b.height;
    const box = [(r.left - b.left) * fx, (r.top - b.top) * fy, r.width * fx, r.height * fy];
    if (!by.has(p)) by.set(p, []); by.get(p).push(box);
  }
  s.removeAllRanges();
  if (!by.size) return;
  const before = snap();
  by.forEach((list, p) => {
    /* the pieces of one line become one band */
    list.sort((a, b) => a[1] - b[1] || a[0] - b[0]);
    const out = [];
    for (const r of list) {
      const o = out.find(q => Math.min(q[1] + q[3], r[1] + r[3]) - Math.max(q[1], r[1]) > Math.min(q[3], r[3]) * .5 && r[0] <= q[0] + q[2] + 4 && r[0] + r[2] >= q[0] - 4);
      if (o) { const x1 = Math.min(o[0], r[0]), y1 = Math.min(o[1], r[1]), x2 = Math.max(o[0] + o[2], r[0] + r[2]), y2 = Math.max(o[1] + o[3], r[1] + r[3]); o.splice(0, 4, x1, y1, x2 - x1, y2 - y1); }
      else out.push(r.slice());
    }
    st.d.marks.push({ id: newId(), type: 'hl', page: p.i, color: pref.hl, rects: out.map(r => r.map(v => +v.toFixed(2))) });
    paintMarks(p);
  });
  commit(before); R.sound('toggle_on');
}
const paintAllSel = () => S && S.pages.forEach(p => { if (p.el && p.el.querySelector('.pdf-sel')) paintMarks(p); });

/* a text box: typed straight on the page */
let editing = null;
function editText(m, before = snap(), at = null) {
  const st = S, p = st.pages[m.page]; paintMarks(p);
  const re = m.type === 'retext';  /* the PDF's own line: one line, Enter finishes */
  const e = p.el.querySelector(`${re ? '.pdf-rtx' : '.pdf-tx'}[data-id="${m.id}"]`); if (!e) return;
  editing = { m, e, before };
  e.classList.add('editing'); if (re) e.parentNode.classList.add('live');
  try { e.contentEditable = 'plaintext-only'; } catch { e.contentEditable = 'true'; }
  if (e.contentEditable !== 'plaintext-only') e.contentEditable = 'true';
  e.spellcheck = false;
  e.focus({ preventScroll: true });
  /* the caret where the line was clicked, else at its end */
  let r = at && document.caretRangeFromPoint ? document.caretRangeFromPoint(at[0], at[1]) : null;
  if (!r || !e.contains(r.startContainer)) { r = document.createRange(); r.selectNodeContents(e); r.collapse(false); }
  const s = getSelection(); s.removeAllRanges(); s.addRange(r);
  e.addEventListener('input', () => { m.text = re ? e.innerText.replace(/\n/g, ' ') : e.innerText.replace(/\n$/, ''); if (S) S.h.change(true);  /* typed text counts as unsaved at once (Alt F4 asks) */ const sb = p.el.querySelector('.pdf-sel'); if (sb) { const [x1, y1, x2, y2] = bbox(m); sb.style.width = px(x2 - x1 + 6); sb.style.height = px(y2 - y1 + 6); } });
  e.addEventListener('blur', finishText, { once: true });
  e.addEventListener('keydown', k => { if (k.key === 'Escape' || (re && k.key === 'Enter')) { k.preventDefault(); k.stopPropagation(); e.blur(); } });
  paintBar();
}
function finishText() {
  const g = editing; if (!g) return; editing = null;
  const { m, e, before } = g, st = S; if (!st) return;
  const re = m.type === 'retext';
  m.text = (re ? e.innerText.replace(/\n/g, ' ') : e.innerText.replace(/\n$/, '')).replace(/ /g, ' ');
  e.classList.remove('editing'); e.contentEditable = 'false'; if (re && e.parentNode) e.parentNode.classList.remove('live');
  /* an empty text box goes; a line of the PDF clicked and left as it was covers nothing (an emptied one stays: it deletes) */
  if (re ? m.text === m.orig && !before.includes(`"${m.id}"`) : !m.text.trim()) { st.d.marks = st.d.marks.filter(x => x !== m); if (st.sel === m.id) st.sel = null; }
  paintPage(m.page); paintBar(); commit(before);
}

/* ---------- the bar ---------- */
function setTool(k, quiet) {
  finishText();
  pref.tool = k;
  if (S) { if (k !== 'select' && S.sel) { S.sel = null; paintAllSel(); } if (S.hover) { const h = S.hover; S.hover = null; paintPage(h.page); } S.h.body.dataset.tool = S.edit ? k : ''; }
  paintBar(); if (!quiet) R.sound('tab_switch');
  if (k === 'retext' && !quiet && !R.load('sr.pdfRetextTip', false)) {
    R.save('sr.pdfRetextTip', true);
    R.toast(t("Change the PDF's text"), { sub: t('Click a line to change it. The saved copy covers the original text (it stays in the file underneath) and writes yours over it in a standard font.'), sound: false });
  }
  if (k === 'sign' && !sig) openSign();
  else if (k === 'sign' && !quiet) R.toast(t('Click where the signature goes'), { sub: t('Then drag it to move it, or its corner to resize it.'), sound: false, action: t('Draw another'), onAction: openSign });
}
function setColor(c) {
  const st = S, m = st && st.sel && markById(st.sel);
  if (m && m.color) { const before = editing ? editing.before : snap(); m.color = c; if (m.type === 'hl') pref.hl = c; else pref.ink = c; paintPage(m.page); if (!editing) commit(before); else { editing.e.style.color = c; editing.e.focus({ preventScroll: true }); } }
  else if (pref.tool === 'hl') pref.hl = c; else pref.ink = c;
  keepPref(); paintBar(); R.sound('click');
}
function setSize(v) {
  const st = S, m = st && st.sel && markById(st.sel), kind = m ? m.type : pref.tool;
  if (kind === 'text') pref.size = v; else if (kind !== 'retext') pref.width = v;
  if (m && (m.type === 'text' || m.type === 'pen' || m.type === 'retext')) { const before = snap(); if (m.type === 'pen') m.width = v; else m.size = v; paintPage(m.page); commit(before); }
  keepPref(); paintBar();
}
document.addEventListener('click', e => {
  const b = e.target.closest('[data-pdft]');
  if (b) {
    const a = b.dataset.pdft;
    if (a === 'print') return R.pdf.print();
    if (!S) return;
    if (a.startsWith('tool:')) setTool(a.slice(5));
    else if (a.startsWith('color:')) setColor(a.slice(6));
    else if (a === 'undo') undo();
    else if (a === 'delete' && S.sel) remove(S.sel);
    return;
  }
  const l = e.target.closest('a[data-pdest]');
  if (l && S && !S.edit) { e.preventDefault(); goDest(S.dests[+l.dataset.pdest]); }
});
document.addEventListener('mousedown', e => { if (e.target.closest('.pf-cols [data-pdft], #pdfBar .tb')) e.preventDefault(); });
document.addEventListener('change', e => { const s = e.target.closest('[data-pdfsel]'); if (s && S) setSize(+s.value); });
document.addEventListener('pointerdown', onDown);
document.addEventListener('pointermove', onMove);
document.addEventListener('pointerup', onUp);
document.addEventListener('pointercancel', onUp);
document.addEventListener('keydown', e => {
  const st = S; if (!e.key || !st || !st.edit || !st.h.body.isConnected || st.h.body.hidden) return;
  /* only while the reader is the screen in view, with no dialog, menu or palette over it */
  if (!document.querySelector('#v-md.is-on') || document.querySelector('.overlay.on, #ctx:not([hidden]), .fmenu-o.on')) return;
  if (document.querySelector('.pdf-sign')) return;
  if (e.target.closest && e.target.closest('input, textarea, select, [contenteditable="true"], [contenteditable="plaintext-only"]')) return;
  const mod = e.ctrlKey || e.metaKey;
  if (mod && !e.shiftKey && e.key.toLowerCase() === 'z') { e.preventDefault(); undo(); }
  else if ((e.key === 'Delete' || e.key === 'Backspace') && st.sel) { e.preventDefault(); remove(st.sel); }
  else if (e.key === 'Escape' && (st.sel || pref.tool !== 'select')) { st.sel = null; paintAllSel(); setTool('select', true); }
});

/* Read / Edit (app.js's mode switch) */
R.pdf.mode = edit => {
  const st = S; if (!st) return;
  finishText();
  st.edit = edit; if (!edit) { st.sel = null; st.hover = null; }
  st.h.body.dataset.tool = edit ? pref.tool : '';
  getSelection().removeAllRanges();
  paintAll(); paintBar();
  if (edit && !st.d.editTip) { st.d.editTip = true; R.toast(t('Editing the PDF'), { sub: t("Change the text, highlight, write, draw or sign on the pages. Saving makes a new copy: the original isn't touched."), sound: false }); }
};
R.pdf.undo = undo;

/* ---------- the signature: drawn once in a small window, then placed on the pages ---------- */
let sig = null, signBox = null, signKeys = null, signBack = null;
function openSign() {
  if (signBox) return;
  signBack = document.activeElement;  /* where the focus goes back to when it closes (the Signature tool, Draw another) */
  const o = document.createElement('div'); o.className = 'overlay on pdf-sign';
  o.innerHTML = `<div class="scrim"></div><div class="sg-card" role="dialog" aria-modal="true" aria-label="${t('Your signature')}">
    <div class="sg-head"><b>${t('Your signature')}</b><span class="sg-inks">${['#141A2A', '#1E40AF'].map((c, i) => `<button class="wcol${i ? '' : ' on'}" data-ink="${c}" style="--s:${c}" title="${t('Color {value}', { value: c })}" aria-label="${t('Color {value}', { value: c })}"></button>`).join('')}</span></div>
    <div class="sg-pad"><canvas></canvas><i class="sg-line"></i><span class="sg-hint">${t('Sign here with the mouse, a pen or your finger')}</span></div>
    <div class="sg-acts"><button class="btn ghost" data-sg="clear">${t('Start over')}</button><span></span><button class="btn sec" data-sg="cancel">${t('Cancel')}</button><button class="btn pri" data-sg="ok" disabled>${t('Use this signature')}</button></div></div>`;
  document.body.append(o); signBox = o;
  const cv = o.querySelector('canvas'), pad = o.querySelector('.sg-pad'), ok = o.querySelector('[data-sg=ok]');
  const r0 = pad.getBoundingClientRect(), k = Math.max(2, dpr() * 1.5);
  cv.width = Math.round(r0.width * k); cv.height = Math.round(r0.height * k);
  const ctx = cv.getContext('2d'); ctx.scale(k, k); ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.lineWidth = 2.6;
  let ink = '#141A2A', strokes = [], cur = null;
  const redraw = () => {
    ctx.clearRect(0, 0, cv.width, cv.height);
    for (const s of strokes) { ctx.strokeStyle = s.ink; ctx.beginPath(); ctx.stroke(new Path2D(smooth(s.pts))); }
    pad.classList.toggle('inked', strokes.length > 0); ok.disabled = !strokes.length;
  };
  const at = e => { const r = cv.getBoundingClientRect(); return [(e.clientX - r.left) / r.width * r0.width, (e.clientY - r.top) / r.height * r0.height]; };
  cv.addEventListener('pointerdown', e => { e.preventDefault(); cv.setPointerCapture(e.pointerId); cur = { ink, pts: [at(e)] }; strokes.push(cur); redraw(); });
  cv.addEventListener('pointermove', e => { if (!cur) return; const q = at(e), l = cur.pts[cur.pts.length - 1]; if (Math.hypot(q[0] - l[0], q[1] - l[1]) > .8) { cur.pts.push(q); redraw(); } });
  const end = () => { cur = null; }; cv.addEventListener('pointerup', end); cv.addEventListener('pointercancel', end);
  o.addEventListener('click', e => {
    const c = e.target.closest('[data-ink]'); if (c) { ink = c.dataset.ink; strokes.forEach(s => { s.ink = ink; }); o.querySelectorAll('[data-ink]').forEach(b => b.classList.toggle('on', b === c)); redraw(); R.sound('click'); return; }
    const a = e.target.closest('[data-sg]'); if (!a && !e.target.classList.contains('scrim')) return;
    const act = a ? a.dataset.sg : 'cancel';
    if (act === 'clear') { strokes = []; redraw(); R.sound('delete'); return; }
    if (act === 'ok') {
      /* the ink, cut to its own box, as a transparent image */
      const b = ptsBox(strokes.flatMap(s => s.pts)), m = 4;
      const x1 = Math.max(0, b[0] - m), y1 = Math.max(0, b[1] - m), x2 = Math.min(r0.width, b[2] + m), y2 = Math.min(r0.height, b[3] + m);
      const out = document.createElement('canvas'); out.width = Math.max(1, Math.round((x2 - x1) * k)); out.height = Math.max(1, Math.round((y2 - y1) * k));
      out.getContext('2d').drawImage(cv, x1 * k, y1 * k, out.width, out.height, 0, 0, out.width, out.height);
      sig = { src: out.toDataURL('image/png'), ar: (x2 - x1) / (y2 - y1) };
      closeSign(); pref.tool = 'sign'; if (S) S.h.body.dataset.tool = S.edit ? 'sign' : ''; paintBar();
      R.toast(t('Click where the signature goes'), { sub: t('Then drag it to move it, or its corner to resize it.'), sound: 'success' });
      return;
    }
    closeSign(); if (!sig && pref.tool === 'sign') setTool('select', true);
  });
  /* the keys while it is open, wherever the focus is (a click on the card leaves it on the page): Escape closes it, Tab
     goes round its own buttons */
  signKeys = e => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeSign(); if (!sig && pref.tool === 'sign') setTool('select', true); return; }
    if (e.key !== 'Tab') return;
    const all = [...o.querySelectorAll('button:not(:disabled)')], i = all.indexOf(document.activeElement);
    if (!all.length || (i >= 0 && !(e.shiftKey ? i === 0 : i === all.length - 1))) return;
    e.preventDefault(); all[e.shiftKey ? all.length - 1 : 0].focus();
  };
  addEventListener('keydown', signKeys, true);
  R.anim(o.querySelector('.scrim'), [{ opacity: 0 }, { opacity: 1 }], { d: 260, e: R.EASE.out, fill: 'forwards' });
  R.anim(o.querySelector('.sg-card'), [{ opacity: 0, transform: 'translate3d(-50%,-46%,0) scale(.96)' }, { opacity: 1, transform: 'translate3d(-50%,-50%,0)' }], { d: 460, e: R.EASE.spring, clear: true });
  o.querySelector('[data-sg=cancel]').focus({ preventScroll: true });
  R.sound('panel_open');
}
function closeSign() {
  if (!signBox) return;
  removeEventListener('keydown', signKeys, true); signKeys = null; signBox.remove(); signBox = null; R.sound('panel_close');
  const b = signBack; signBack = null;
  if (b && b !== document.body && b.isConnected && document.activeElement === document.body) b.focus({ preventScroll: true });
}

/* ---------- drawing the marks on a canvas (printing) ---------- */
const inOrder = ms => [...ms.filter(m => m.type === 'retext').map(m => ({ ...m, type: 'cover' })), ...ms];  /* the covers under everything, as on screen */
async function marksOn(ctx, p, k) {
  for (const m of inOrder(S.d.marks)) {
    if (m.page !== p.i) continue;
    ctx.save();
    if (m.type === 'cover') { ctx.fillStyle = m.bg; ctx.fillRect(m.cover[0] * k, m.cover[1] * k, m.cover[2] * k, m.cover[3] * k); }
    else if (m.type === 'retext') { if (m.text) { ctx.fillStyle = m.color; ctx.font = rtFont(m, m.size * k); ctx.fillText(m.text, m.x * k, m.b * k); } }
    else if (m.type === 'hl') { ctx.globalCompositeOperation = 'multiply'; ctx.fillStyle = m.color; m.rects.forEach(r => ctx.fillRect(r[0] * k, r[1] * k, r[2] * k, r[3] * k)); }
    else if (m.type === 'pen') { ctx.scale(k, k); ctx.strokeStyle = m.color; ctx.lineWidth = m.width; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.stroke(new Path2D(smooth(m.pts))); }
    else if (m.type === 'text') { ctx.fillStyle = m.color; ctx.font = `${m.size * k}px ${FONT}`; m.text.split('\n').forEach((l, i) => ctx.fillText(l, m.x * k, (m.y + m.size * BASE + i * m.size * 1.2) * k)); }
    else if (m.type === 'sign') { const im = new Image(); im.src = m.src; await im.decode().catch(() => {}); ctx.drawImage(im, m.x * k, m.y * k, m.w * k, m.h * k); }
    ctx.restore();
  }
}
/* print: every page as an image at 150 dpi, with the marks, into the system's print dialog */
R.pdf.print = async () => {
  const st = S; if (!st || !st.pdf || st.printing) return;
  st.printing = true; finishText();
  const n = st.pages.length, note = n > 6 ? R.toast(t('Preparing to print'), { sub: t('{n} of {total}', { n: 0, total: R.num(n) }), sticky: true, sound: false }) : null;
  const box = document.createElement('div'); box.className = 'pdf-print'; const urls = [];
  try {
    for (const p of st.pages) {
      const page = await getPage(p); if (S !== st) { urls.forEach(u => URL.revokeObjectURL(u)); return; }
      /* a long PDF prints at a lower resolution, so hundreds of page images fit in memory */
      let k = (n <= 30 ? 150 : n <= 150 ? 110 : 72) / 72; if (p.w * p.h * k * k > MAX_PX) k = Math.sqrt(MAX_PX / (p.w * p.h));
      const vp = page.getViewport({ scale: k }), cv = document.createElement('canvas'); cv.width = Math.floor(vp.width); cv.height = Math.floor(vp.height);
      const ctx = cv.getContext('2d', { alpha: false });
      await page.render({ canvasContext: ctx, viewport: vp, intent: 'print' }).promise;
      await marksOn(ctx, p, cv.width / p.w);
      const blob = await new Promise(r => cv.toBlob(r, 'image/jpeg', .92)); cv.width = 0;
      const u = URL.createObjectURL(blob); urls.push(u);
      const im = new Image(); im.src = u; im.alt = ''; box.append(im);
      if (note) note.sub(t('{n} of {total}', { n: R.num(p.i + 1), total: R.num(n) }));
    }
    if (n <= 30) await Promise.all([...box.querySelectorAll('img')].map(i => i.decode().catch(() => {})));  /* a long one decodes as it prints */
  } catch (e) { R.toast(t("Couldn't print"), { sub: String(e && e.message || e), sound: 'error' }); urls.forEach(u => URL.revokeObjectURL(u)); return; }
  finally { st.printing = false; if (note) note.close(); }
  if (S !== st) { urls.forEach(u => URL.revokeObjectURL(u)); return; }
  st.h.body.append(box); document.body.classList.add('printing', 'pdf-printing');
  const done = () => { box.remove(); urls.forEach(u => URL.revokeObjectURL(u)); document.body.classList.remove('pdf-printing'); };
  addEventListener('afterprint', done, { once: true });
  setTimeout(() => window.print(), 60);
};

/* ---------- saving: the marks flattened into a copy of the file, by pdf-lib ---------- */
const rgb01 = (L, c) => { const n = parseInt(c.slice(1), 16); return L.rgb((n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255); };
R.pdf.save = async d => {
  const st = S; if (!st || st.d !== d || !st.pdf) throw new Error(t('The PDF is still opening.'));
  finishText();
  const L = await pdfLib();
  let doc;
  try { doc = await L.PDFDocument.load(d.bytes, { updateMetadata: false }); }
  catch (e) { if ((L.EncryptedPDFError && e instanceof L.EncryptedPDFError) || /encrypt/i.test(e && e.message)) throw new Error('encrypted'); throw e; }
  const pages = doc.getPages(), font = await doc.embedFont(L.StandardFonts.Helvetica), imgs = new Map(), fonts = new Map();
  const fontOf = async m => { const k = STD[m.fam in STD ? m.fam : 'sans'][(m.bold ? 2 : 0) + (m.italic ? 1 : 0)]; if (!fonts.has(k)) fonts.set(k, await doc.embedFont(L.StandardFonts[k])); return fonts.get(k); };
  let lost = false;
  /* the standard fonts have Western European letters only: anything else becomes ? */
  const safe = (s, f = font) => [...s].map(ch => { try { f.encodeText(ch); return ch; } catch { lost = true; return '?'; } }).join('');
  const quad = (vp, r) => { const P = (x, y) => vp.convertToPdfPoint(x, y); return [P(r[0], r[1]), P(r[0] + r[2], r[1]), P(r[0] + r[2], r[1] + r[3]), P(r[0], r[1] + r[3])].map((q, i) => `${i ? 'L' : 'M'}${q[0].toFixed(2)} ${(-q[1]).toFixed(2)}`).join('') + 'Z'; };
  for (const m of inOrder(d.marks)) {
    const p = st.pages[m.page], pg = pages[m.page]; if (!p || !pg) continue;
    await getPage(p);
    pg.node.normalize();  /* the page's own drawing is wrapped (q … Q), so ours starts from the page's plain space */
    const vp = p.vp1, P = (x, y) => vp.convertToPdfPoint(x, y), rot = L.degrees(vp.rotation || 0);
    if (m.type === 'cover') pg.drawSvgPath(quad(vp, m.cover), { x: 0, y: 0, color: rgb01(L, m.bg) });  /* the original text, covered (it stays in the file under it) */
    else if (m.type === 'retext') {
      if (!m.text) continue;
      const f = await fontOf(m), [x, y] = P(m.x, m.b);
      pg.drawText(safe(m.text, f), { x, y, size: m.size, font: f, color: rgb01(L, m.color), rotate: rot });
    } else if (m.type === 'hl') {
      const path = m.rects.map(r => quad(vp, r)).join('');
      pg.drawSvgPath(path, { x: 0, y: 0, color: rgb01(L, m.color), blendMode: L.BlendMode.Multiply });
    } else if (m.type === 'pen') {
      const pts = m.pts.map(q => P(q[0], q[1])), ops = [L.pushGraphicsState(), L.setStrokingColor(rgb01(L, m.color)), L.setLineWidth(m.width), L.setLineCap(L.LineCapStyle.Round), L.setLineJoin(L.LineJoinStyle.Round), L.moveTo(pts[0][0], pts[0][1])];
      if (pts.length === 1) ops.push(L.lineTo(pts[0][0] + .01, pts[0][1]));
      /* the same curve as on screen: quadratic pieces through the midpoints, written as cubic ones */
      let cur = pts[0];
      for (let i = 1; i < pts.length - 1; i++) {
        const q = pts[i], e = [(q[0] + pts[i + 1][0]) / 2, (q[1] + pts[i + 1][1]) / 2];
        ops.push(L.appendBezierCurve(cur[0] + 2 / 3 * (q[0] - cur[0]), cur[1] + 2 / 3 * (q[1] - cur[1]), e[0] + 2 / 3 * (q[0] - e[0]), e[1] + 2 / 3 * (q[1] - e[1]), e[0], e[1]));
        cur = e;
      }
      if (pts.length > 1) { const l = pts[pts.length - 1]; ops.push(L.lineTo(l[0], l[1])); }
      ops.push(L.stroke(), L.popGraphicsState());
      for (let i = 0; i < ops.length; i += 8192) pg.pushOperators(...ops.slice(i, i + 8192));  /* a long stroke in pieces: never one call with an argument per point */
    } else if (m.type === 'text') {
      m.text.split('\n').forEach((line, i) => {
        if (!line) return;
        const [x, y] = P(m.x, m.y + m.size * BASE + i * m.size * 1.2);
        pg.drawText(safe(line), { x, y, size: m.size, font, color: rgb01(L, m.color), rotate: rot });
      });
    } else if (m.type === 'sign') {
      let im = imgs.get(m.src); if (!im) { im = await doc.embedPng(m.src); imgs.set(m.src, im); }
      const [x, y] = P(m.x, m.y + m.h);
      pg.drawImage(im, { x, y, width: m.w, height: m.h, rotate: rot });
    }
  }
  const out = await doc.save();
  if (lost) R.toast(t('Some characters were replaced'), { sub: t("The PDF's standard font only has Western European letters."), sound: 'warning' });
  return out;
};
/* after a copy is written: what is on the pages now is what the copy has */
R.pdf.saved = d => { d.savedMarks = JSON.stringify(d.marks || []); };

/* ---------- the preview's sample PDF: three pages with sections, bookmarks, links and a chart ---------- */
const HW = [278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556, 1015,
  667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333,
  556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584];
const WIN = { '€': 128, '‚': 130, 'ƒ': 131, '„': 132, '…': 133, '†': 134, '‡': 135, 'ˆ': 136, '‰': 137, 'Š': 138, '‹': 139, 'Œ': 140, 'Ž': 142, '‘': 145, '’': 146, '“': 147, '”': 148, '•': 149, '–': 150, '—': 151, '˜': 152, '™': 153, 'š': 154, '›': 155, 'œ': 156, 'ž': 158, 'Ÿ': 159 };
const winByte = ch => { const c = ch.codePointAt(0); return c >= 32 && c < 127 ? c : c >= 160 && c <= 255 ? c : WIN[ch] || null; };
const charW = ch => { const c = ch.codePointAt(0); if (c >= 32 && c < 127) return HW[c - 32]; const b = ch.normalize('NFD')[0].codePointAt(0); return b >= 32 && b < 127 ? HW[b - 32] : 556; };
R.pdf.sample = name => {
  /* a line in the page's font (WinAnsi): the translation, or the English one when the language needs other letters */
  const fill = (s, v) => v ? s.replace(/\{(\w+)\}/g, (m, k) => (k in v ? v[k] : m)) : s;
  const ok = s => [...s].every(winByte);
  const tx = (k, v) => { const s = t(k, v); return ok(s) ? s : fill(k, v); };
  const lit = s => `(${[...s].map(ch => { const b = winByte(ch) || 63; return b === 40 || b === 41 || b === 92 ? `\\${ch}` : b > 126 ? `\\${b.toString(8)}` : String.fromCharCode(b); }).join('')})`;
  const wid = (s, size, bold) => [...s].reduce((a, ch) => a + charW(ch), 0) * size / 1000 * (bold ? 1.06 : 1);
  const wrap = (s, size, max) => { const out = []; let line = ''; for (const w of s.split(/\s+/)) { const n = line ? `${line} ${w}` : w; if (line && wid(n, size) > max) { out.push(line); line = w; } else line = n; } if (line) out.push(line); return out; };
  const hex = s => `<FEFF${Array.from({ length: s.length }, (_, i) => s.charCodeAt(i).toString(16).padStart(4, '0')).join('').toUpperCase()}>`;
  const INKC = '0.08 0.10 0.16', MUTE = '0.35 0.38 0.45', ACC = '0.75 0.25 0.18', ACC2 = '0.06 0.44 0.65';
  const pages = [[], [], []], links = [[], [], []], W = 595, H = 842, M = 72, TW = W - 2 * M;
  const T = (pg, s, x, y, size, o = {}) => pages[pg].push(`BT /${o.bold ? 'F2' : 'F1'} ${size} Tf ${o.color || INKC} rg ${x.toFixed(1)} ${y.toFixed(1)} Td ${lit(s)} Tj ET`);
  const para = (pg, s, y, size = 11.5, lead = 17) => { wrap(s, size, TW).forEach((l, i) => T(pg, l, M, y - i * lead, size)); return y - wrap(s, size, TW).length * lead; };
  const title = name.replace(/\.pdf$/i, '');
  const heads = [tx('Summary'), tx('Results'), tx('Next steps')], at = [[1, 770], [1, 520], [2, 770]];
  /* page 1: the cover and the contents */
  T(0, 'StellarVisor', M, 780, 10, { bold: true, color: ACC });
  T(0, ok(title) ? title : 'StellarVisor PDF', M, 740, 30, { bold: true });
  T(0, tx('A sample PDF from the StellarVisor preview.'), M, 712, 13, { color: MUTE });
  pages[0].push(`${MUTE} RG 0.6 w ${M} 690 m ${W - M} 690 l S`);
  let y = para(0, tx('StellarVisor draws every page itself, on the same sheet as your other documents. Select the text, find it with Ctrl F and go from section to section with the outline.'), 660);
  T(0, tx('Contents'), M, y - 26, 15, { bold: true }); y -= 58;
  heads.forEach((h, i) => { T(0, `${i + 1}.  ${h}`, M, y, 12, { color: ACC2 }); T(0, String(at[i][0] + 1), W - M - 8, y, 12, { color: MUTE }); links[0].push([M - 2, y - 5, W - M, y + 13, at[i]]); y -= 24; });
  /* page 2: the summary and a chart */
  T(1, `1.  ${heads[0]}`, M, 770, 18, { bold: true });
  para(1, tx('Sales grew in every quarter of the year. The new viewers brought more people to StellarVisor, and most of them stayed.'), 738);
  T(1, `2.  ${heads[1]}`, M, 520, 18, { bold: true });
  T(1, tx('Sales by quarter, in thousands of euros.'), M, 494, 11.5, { color: MUTE });
  const vals = [120, 145, 164, 198], bw = 62, gap = (TW - vals.length * bw) / (vals.length - 1), y0 = 230;
  pages[1].push(`0.85 0.86 0.89 RG 0.6 w ${M} ${y0} m ${W - M} ${y0} l S`);
  vals.forEach((v, i) => {
    const x = M + i * (bw + gap), hh = v * 1.12;
    pages[1].push(`${i === vals.length - 1 ? ACC : ACC2} rg ${x.toFixed(1)} ${y0} ${bw} ${hh.toFixed(1)} re f`);
    T(1, String(v), x + bw / 2 - wid(String(v), 11, true) / 2, y0 + hh + 8, 11, { bold: true });
    const q = tx('Q{n}', { n: i + 1 }); T(1, q, x + bw / 2 - wid(q, 10.5) / 2, y0 - 18, 10.5, { color: MUTE });
  });
  /* page 3: what to try */
  T(2, `3.  ${heads[2]}`, M, 770, 18, { bold: true });
  y = 738;
  [tx('Try Edit: highlight, write, draw or sign on this page.'), tx('Saving makes a new copy next to the original.'), tx('Open your own PDFs with Ctrl O.')].forEach(s => {
    T(2, '•', M, y, 11.5, { color: ACC }); wrap(s, 11.5, TW - 18).forEach((l, i) => T(2, l, M + 16, y - i * 17, 11.5)); y -= wrap(s, 11.5, TW - 18).length * 17 + 8;
  });
  pages.forEach((c, i) => T(i, `${i + 1} / 3`, W / 2 - 9, 40, 9, { color: MUTE }));
  /* the file: catalog, pages, fonts, bookmarks, then each page with its content and its links */
  const objs = [], add = s => objs.push(s), set = (n, s) => { objs[n - 1] = s; };
  const cat = add(''), pgs = add(''), f1 = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>'), f2 = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
  const outl = add(''), items = heads.map(() => add(''));
  const pageObj = pages.map(() => add(''));
  const dest = ([pg, yy]) => `[${pageObj[pg]} 0 R /XYZ 0 ${yy + 30} null]`;
  pages.forEach((c, i) => {
    const s = c.join('\n'), cs = add(`<< /Length ${s.length} >>\nstream\n${s}\nendstream`);
    const an = links[i].map(([x1, y1, x2, y2, d]) => add(`<< /Type /Annot /Subtype /Link /Rect [${x1} ${y1} ${x2} ${y2}] /Border [0 0 0] /Dest ${dest(d)} >>`));
    set(pageObj[i], `<< /Type /Page /Parent ${pgs} 0 R /MediaBox [0 0 ${W} ${H}] /Contents ${cs} 0 R /Resources << /Font << /F1 ${f1} 0 R /F2 ${f2} 0 R >> >>${an.length ? ` /Annots [${an.map(a => `${a} 0 R`).join(' ')}]` : ''} >>`);
  });
  heads.forEach((h, i) => set(items[i], `<< /Title ${hex(`${i + 1}. ${t(['Summary', 'Results', 'Next steps'][i])}`)} /Parent ${outl} 0 R${i ? ` /Prev ${items[i - 1]} 0 R` : ''}${i < heads.length - 1 ? ` /Next ${items[i + 1]} 0 R` : ''} /Dest ${dest(at[i])} >>`));
  set(outl, `<< /Type /Outlines /First ${items[0]} 0 R /Last ${items[items.length - 1]} 0 R /Count ${items.length} >>`);
  set(cat, `<< /Type /Catalog /Pages ${pgs} 0 R /Outlines ${outl} 0 R >>`);
  set(pgs, `<< /Type /Pages /Kids [${pageObj.map(n => `${n} 0 R`).join(' ')}] /Count ${pageObj.length} >>`);
  let out = '%PDF-1.4\n%\xe2\xe3\xcf\xd3\n'; const offs = [];
  objs.forEach((o, i) => { offs.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const x = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offs.map(o => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objs.length + 1} /Root ${cat} 0 R >>\nstartxref\n${x}\n%%EOF\n`;
  /* one byte per character (the escapes above keep everything in 0-255) */
  const b = new Uint8Array(out.length); for (let i = 0; i < out.length; i++) b[i] = out.charCodeAt(i) & 255;
  return b;
};
})();
