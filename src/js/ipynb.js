/* StellarVisor · Jupyter notebooks (.ipynb, nbformat 4, and 3's worksheets). Read only, nothing runs: Markdown cells
   through the app's own renderer (js/markdown.js: its HTML cleaned, pictures attached to the cell shown, anything on
   the internet or beside the file not loaded), code cells in the colours of the Code viewer with their execution
   count, and their outputs: text and errors with their terminal colours (ANSI), tables and other HTML cleaned the
   same strict way (no script, style, frame or event handler survives, nor a link that isn't the web or mail), PNG,
   JPEG, GIF and SVG pictures (an SVG as a picture, where it can't run anything), Markdown, LaTeX and JSON as text.
   The outline is the notebook's headings. The cleaning and the reading are pure (tools/test.mjs). */
'use strict';
(() => {
const R = window.R = window.R || {};
const t = (s, v) => R.t(s, v);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const text = v => Array.isArray(v) ? v.join('') : typeof v === 'string' ? v : v == null ? '' : String(v);

/* ---------- reading: nbformat 4 (cells) and 3 (worksheets of cells, "input", "prompt_number") into one shape ---------- */
function parse(src) {
  let nb;
  try { nb = JSON.parse(String(src).replace(/^\uFEFF/, '')); }
  catch (e) { const err = new Error(t("This notebook isn't valid JSON: {why}", { why: e.message })); err.code = 'bad_json'; throw err; }
  if (!nb || typeof nb !== 'object' || (!Array.isArray(nb.cells) && !Array.isArray(nb.worksheets))) { const err = new Error(t("This file isn't a Jupyter notebook.")); err.code = 'not_nb'; throw err; }
  const meta = nb.metadata || {}, ks = meta.kernelspec || {}, li = meta.language_info || {};
  const lang = String(ks.language || li.name || meta.language || (nb.worksheets ? 'python' : '') || 'python').toLowerCase();
  const raw = Array.isArray(nb.cells) ? nb.cells : nb.worksheets.flatMap(w => (w && Array.isArray(w.cells) ? w.cells : []));
  const cells = raw.filter(c => c && typeof c === 'object').map(c => {
    const type = c.cell_type === 'heading' ? 'markdown' : c.cell_type === 'code' || c.cell_type === 'raw' ? c.cell_type : 'markdown';
    let source = text(c.source ?? c.input);
    if (c.cell_type === 'heading') source = `${'#'.repeat(Math.min(6, Math.max(1, +c.level || 1)))} ${source}`;
    return { type, source, count: c.execution_count ?? c.prompt_number ?? null, outputs: Array.isArray(c.outputs) ? c.outputs.map(out3) : [], attachments: c.attachments && typeof c.attachments === 'object' ? c.attachments : null };
  });
  return { cells, lang, kernel: ks.display_name || ks.name || '', version: `${nb.nbformat || 3}.${nb.nbformat_minor || 0}` };
}
/* nbformat 3's outputs ("pyout", "pyerr", "png": base64, "text") as 4's */
function out3(o) {
  if (!o || typeof o !== 'object') return { output_type: 'stream', name: 'stdout', text: '' };
  if (o.output_type === 'pyout') o = { ...o, output_type: 'execute_result' };
  if (o.output_type === 'pyerr') o = { ...o, output_type: 'error' };
  if ((o.output_type === 'execute_result' || o.output_type === 'display_data') && !o.data) {
    const map = { png: 'image/png', jpeg: 'image/jpeg', svg: 'image/svg+xml', html: 'text/html', latex: 'text/latex', json: 'application/json', text: 'text/plain' };
    const data = {}; for (const k in map) if (o[k] != null) data[map[k]] = o[k];
    o = { ...o, data };
  }
  if (o.output_type === 'stream' && o.stream && !o.name) o = { ...o, name: o.stream };
  return o;
}

/* ---------- terminal colours: an error's traceback, a progress bar's output ---------- */
const ANSI = ['k', 'r', 'g', 'y', 'b', 'm', 'c', 'w'];
const rgb256 = n => { if (n < 16) return null; if (n >= 232) { const v = 8 + (n - 232) * 10; return `rgb(${v},${v},${v})`; } n -= 16; const c = x => (x ? 55 + x * 40 : 0); return `rgb(${c(Math.floor(n / 36))},${c(Math.floor(n / 6) % 6)},${c(n % 6)})`; };
/* a carriage return draws the line again (a progress bar): only what was written last on each line stays */
const redrawn = s => (String(s).includes('\r') ? String(s).split('\n').map(l => { const k = l.lastIndexOf('\r'); return k >= 0 && k < l.length - 1 ? l.slice(k + 1) : l.replace(/\r$/, ''); }).join('\n') : String(s));
function ansi(s) {
  s = redrawn(s);
  s = s.replace(/\x1b\[[\d;?]*[A-Za-ln-z]|\x1b\][^\x07]*\x07|\x1b[()][A-Z0-9]/g, '');
  let out = '', st = { fg: null, bg: null, b: false, i: false, u: false };
  const rgb = v => /^rgb/.test(v || '');
  const parts = s.split(/\x1b\[([\d;]*)m/);
  for (let k = 0; k < parts.length; k++) {
    if (k % 2 === 0) {
      if (!parts[k]) continue;
      const cls = [st.fg && !rgb(st.fg) ? `a-${st.fg}` : '', st.bg && !rgb(st.bg) ? `a-bg-${st.bg}` : '', st.b ? 'a-bold' : '', st.i ? 'a-it' : '', st.u ? 'a-un' : ''].filter(Boolean).join(' ');
      const sty = [rgb(st.fg) ? `color:${st.fg}` : '', rgb(st.bg) ? `background:${st.bg}` : ''].filter(Boolean).join(';');
      out += cls || sty ? `<span${cls ? ` class="${cls}"` : ''}${sty ? ` style="${sty}"` : ''}>${esc(parts[k])}</span>` : esc(parts[k]);
      continue;
    }
    const codes = parts[k] === '' ? [0] : parts[k].split(';').map(Number);
    for (let j = 0; j < codes.length; j++) {
      const c = codes[j];
      if (c === 0) st = { fg: null, bg: null, b: false, i: false, u: false };
      else if (c === 1) st.b = true; else if (c === 3) st.i = true; else if (c === 4) st.u = true;
      else if (c === 22) st.b = false; else if (c === 23) st.i = false; else if (c === 24) st.u = false;
      else if (c >= 30 && c <= 37) st.fg = ANSI[c - 30]; else if (c >= 90 && c <= 97) st.fg = `${ANSI[c - 90]}2`; else if (c === 39) st.fg = null;
      else if (c >= 40 && c <= 47) st.bg = ANSI[c - 40]; else if (c >= 100 && c <= 107) st.bg = `${ANSI[c - 100]}2`; else if (c === 49) st.bg = null;
      else if ((c === 38 || c === 48) && codes[j + 1] === 5) { const n = codes[j + 2] | 0, v = n < 16 ? `${ANSI[n % 8]}${n >= 8 ? '2' : ''}` : rgb256(n); if (c === 38) st.fg = v; else st.bg = v; j += 2; }
      else if ((c === 38 || c === 48) && codes[j + 1] === 2) { const v = `rgb(${codes[j + 2] | 0},${codes[j + 3] | 0},${codes[j + 4] | 0})`; if (c === 38) st.fg = v; else st.bg = v; j += 4; }
    }
  }
  return out;
}

/* ---------- HTML from an output: a short list of harmless tags and attributes; everything else goes ---------- */
const KEEP = new Set(['div', 'span', 'p', 'br', 'hr', 'b', 'strong', 'i', 'em', 'u', 's', 'del', 'ins', 'sub', 'sup', 'small', 'mark', 'code', 'pre', 'kbd', 'samp', 'var', 'q', 'cite', 'abbr',
  'blockquote', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'ul', 'ol', 'li', 'dl', 'dt', 'dd', 'table', 'caption', 'colgroup', 'col', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td', 'a', 'img', 'details', 'summary', 'figure', 'figcaption', 'center']);
/* removed with everything inside them */
const DROP = 'script|style|iframe|frame|frameset|object|embed|applet|noscript|template|svg|math|canvas|video|audio|form|textarea|select|button|head|title|xml';
const VOID = new Set(['br', 'hr', 'img', 'col']);
const decodeEnt = s => String(s).replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);?/gi, (m, e) => e[0] === '#' ? String.fromCodePoint(Math.min(0x10FFFF, e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : +e.slice(1)) || 0xFFFD) : ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', colon: ':', tab: '\t', newline: '\n' })[e.toLowerCase()] ?? m);
const okHref = u => { const c = decodeEnt(u).replace(/[\u0000- \u007f-\u009f]/g, ''); return /^(https?:|mailto:|#)/i.test(c) ? c : null; };
const okImg = u => { const c = decodeEnt(u).replace(/\s/g, ''); return /^data:image\/(png|jpe?g|gif|webp|svg\+xml);base64,[a-z0-9+/=]+$/i.test(c) ? c : null; };
function cleanTag(tag) {
  const m = /^<(\/?)([a-zA-Z][\w-]*)([\s\S]*?)\/?>$/.exec(tag); if (!m) return '';
  const name = m[2].toLowerCase(); if (!KEEP.has(name)) return '';
  if (m[1]) return VOID.has(name) ? '' : `</${name}>`;
  let attrs = '';
  const re = /([^\s=/>"']+)(?:\s*=\s*("[^"]*"|'[^']*'|[^\s>]+))?/g; let a;
  while ((a = re.exec(m[3]))) {
    const k = a[1].toLowerCase(), v = (a[2] || '').replace(/^["']|["']$/g, '');
    if (k === 'href' && name === 'a') { const u = okHref(v); if (u) attrs += ` href="${esc(u)}" target="_blank" rel="noopener"`; }
    else if (k === 'src' && name === 'img') { const u = okImg(v); if (u) attrs += ` src="${esc(u)}"`; }
    else if ((k === 'width' || k === 'height') && /^\d{1,4}(%|px)?$/.test(v.trim())) attrs += ` ${k}="${esc(v.trim())}"`;
    else if ((k === 'colspan' || k === 'rowspan') && /^\d{1,3}$/.test(v.trim())) attrs += ` ${k}="${v.trim()}"`;
    else if ((k === 'align' || k === 'valign') && /^(left|right|center|top|middle|bottom|justify)$/i.test(v.trim())) attrs += ` ${k}="${v.trim().toLowerCase()}"`;
    else if ((k === 'title' || k === 'alt') && v) attrs += ` ${k}="${esc(decodeEnt(v))}"`;
    else if (k === 'open' && name === 'details') attrs += ' open';
    else if (k === 'class' && /\bdataframe\b/.test(v)) attrs += ' class="dataframe"';
  }
  if (name === 'img' && !/ src="/.test(attrs)) return '';
  return `<${name}${attrs}>`;
}
function cleanHtml(s) {
  s = String(s).replace(/<!--[\s\S]*?(-->|$)/g, '');
  const drop = new RegExp(`<(${DROP})\\b[^>]*>[\\s\\S]*?(<\\/\\1\\s*>|$)`, 'gi');
  for (let k = 0; k < 4 && drop.test(s); k++) { drop.lastIndex = 0; s = s.replace(drop, ''); }
  s = s.replace(new RegExp(`<\\/?(${DROP})\\b[^>]*>`, 'gi'), '');
  /* tags rebuilt from the list, the text between them escaped again (a stray < can never start a tag) */
  const out = s.split(/(<\/?[a-zA-Z][^<>]{0,4000}>)/).map((p, i) => i % 2 ? cleanTag(p) : p.replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/&(?!(#\d{1,7}|#x[0-9a-f]{1,6}|[a-z][a-z0-9]{1,31});)/gi, '&amp;'));
  /* tags left open are closed (a table cut off by an output limit can't take the page with it) */
  const html = out.join(''), stack = [];
  for (const m of html.matchAll(/<(\/?)([a-z0-9]+)\b[^>]*>/g)) { if (VOID.has(m[2])) continue; if (m[1]) { const i = stack.lastIndexOf(m[2]); if (i >= 0) stack.length = i; } else stack.push(m[2]); }
  return html + stack.reverse().map(n => `</${n}>`).join('');
}

/* ---------- a cell's outputs ---------- */
const IMG = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'];
const b64 = s => String(s).replace(/\s/g, '');
const utf8b64 = s => { const b = new TextEncoder().encode(s); let bin = ''; for (let i = 0; i < b.length; i += 0x8000) bin += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000)); return btoa(bin); };
const TEXT_MAX = 200000;
const cut = s => s.length > TEXT_MAX ? `${s.slice(0, TEXT_MAX)}\n…` : s;
function richOut(o, mdIds) {
  const data = o.data || {}, md = (o.metadata || {});
  for (const mime of IMG) if (data[mime]) {
    const m = md[mime] || md, w = +m.width || 0, h = +m.height || 0;
    return `<img class="nb-img" src="data:${mime};base64,${esc(b64(text(data[mime])))}" alt="${esc(t('Output picture'))}"${w ? ` width="${w}"` : ''}${h ? ` height="${h}"` : ''} draggable="false">`;
  }
  if (data['image/svg+xml']) return `<img class="nb-img svg" src="data:image/svg+xml;base64,${utf8b64(text(data['image/svg+xml']))}" alt="${esc(t('Output picture'))}" draggable="false">`;
  if (data['text/html']) {
    const h = cleanHtml(text(data['text/html']));
    /* what is left of a page that was all script (a Plotly chart, a widget): the plain text instead */
    if (h.replace(/<[^>]+>/g, '').trim() || /<(img|table)\b/.test(h)) return `<div class="nb-html">${h}</div>`;
  }
  if (data['text/markdown'] && R.md) return `<div class="nb-md">${tidyMd(R.md.render(text(data['text/markdown']), 0, mdIds).html)}</div>`;
  if (data['text/latex']) return `<pre class="nb-text">${esc(cut(text(data['text/latex'])))}</pre>`;
  if (data['application/json']) return `<pre class="nb-text">${esc(cut(JSON.stringify(data['application/json'], null, 2)))}</pre>`;
  if (data['text/plain']) return `<pre class="nb-text">${ansi(cut(text(data['text/plain'])))}</pre>`;
  if (Object.keys(data).some(k => /widget|plotly|bokeh|vega|javascript/i.test(k))) return `<p class="nb-note">${t('An interactive output (a widget or a chart that runs code): StellarVisor shows notebooks without running them.')}</p>`;
  return '';
}
/* writes to the same stream one after another are one text, as Jupyter shows them: a progress bar redrawn with \r over
   thousands of writes keeps only its last state, in one box instead of thousands */
function merged(list) {
  const out = [];
  for (const o of list) {
    const last = out[out.length - 1];
    if (o.output_type !== 'stream') { out.push(o); continue; }
    if (last && last.output_type === 'stream' && last.name === o.name) last.parts.push(text(o.text));
    else out.push({ output_type: 'stream', name: o.name, parts: [text(o.text)] });
  }
  return out;
}
function outputs(c, mdIds) {
  return merged(c.outputs).map(o => {
    /* the lines drawn again are let go before the text is cut to its size: thousands of writes of a progress bar are
       more than the size, and its last state is at their end */
    if (o.output_type === 'stream') return `<pre class="nb-text${o.name === 'stderr' ? ' err' : ''}">${ansi(cut(redrawn(o.parts.join(''))))}</pre>`;
    if (o.output_type === 'error') return `<pre class="nb-text nb-err">${ansi(cut((Array.isArray(o.traceback) && o.traceback.length ? o.traceback.join('\n') : `${o.ename || 'Error'}: ${o.evalue || ''}`)))}</pre>`;
    if (o.output_type === 'execute_result' || o.output_type === 'display_data') {
      const body = richOut(o, mdIds); if (!body) return '';
      const n = o.execution_count ?? (o.output_type === 'execute_result' ? c.count : null);
      return `<div class="nb-o"><span class="nb-p out" aria-hidden="true">${o.output_type === 'execute_result' ? `[${n ?? ' '}]` : ''}</span><div class="nb-ob">${body}</div></div>`;
    }
    return '';
  }).filter(Boolean).join('');
}
/* the renderer's HTML in a notebook: its tasks are not ticked from here (nothing is written back), its pictures are the
   cell's attachments or a note (a picture beside the file or on the internet is not loaded) */
/* an attachment's picture types: only these, by their exact name (the name is the file's own text, written into src) */
const ATT_IMG = /^image\/(png|jpeg|gif|webp|svg\+xml)$/;
function tidyMd(html, att) {
  return html.replace(/ data-task="\d+"/g, ' disabled').replace(/<img([^>]*?) data-src="([^"]*)"([^>]*)>/g, (m, a, src, b) => {
    const k = /^nb-att-(.+)$/.exec(src), alt = (/ alt="([^"]*)"/.exec(a + b) || [])[1] || '';
    let name = null; if (k) { try { name = decodeURIComponent(k[1]); } catch { name = null; } }  /* a malformed %-escape: no attachment */
    const bundle = name != null && att && Object.hasOwn(att, name) ? att[name] : null;
    if (bundle && typeof bundle === 'object') { const mime = Object.keys(bundle).find(x => ATT_IMG.test(x)); if (mime) return `<img class="nb-img" src="data:${mime};base64,${esc(mime === 'image/svg+xml' && !/^[A-Za-z0-9+/=\s]+$/.test(text(bundle[mime])) ? utf8b64(text(bundle[mime])) : b64(text(bundle[mime])))}" alt="${alt}" draggable="false">`; }
    return `<span class="nb-pic">${R.ic ? R.ic('img') : ''}${alt || esc(src)}</span>`;
  });
}

/* ---------- on the sheet ---------- */
function render(d, ctx) {
  const NB = d.view, ui = d.ui || (d.ui = { code: true });
  const ids = {}, toc = [], hl = R.md && R.md.highlight;
  let html = '', nCode = 0, nRun = 0;
  NB.cells.forEach((c, i) => {
    if (c.type === 'markdown') {
      const src = c.source.replace(/\]\(attachment:([^)\s]+)\)/g, (_, n) => `](nb-att-${encodeURIComponent(n)})`);
      const r = R.md ? R.md.render(src, 0, ids) : { html: `<p>${esc(src)}</p>`, toc: [] };
      toc.push(...r.toc);
      html += `<section class="nb-cell nb-mdc" data-cell="${i}"><div class="nb-md">${tidyMd(r.html, c.attachments)}</div></section>`;
    } else if (c.type === 'raw') {
      html += `<section class="nb-cell nb-raw" data-cell="${i}"><pre class="nb-text">${esc(cut(c.source))}</pre></section>`;
    } else {
      nCode++; if (c.count != null) nRun++;
      const code = c.source.length < 3e5 && hl ? hl(c.source, NB.lang === 'python' || NB.lang === 'python3' ? 'py' : NB.lang) : esc(c.source);
      const outs = outputs(c, ids);
      html += `<section class="nb-cell nb-code${ui.code ? '' : ' hide-in'}" data-cell="${i}"><div class="nb-i"><span class="nb-p" aria-label="${esc(c.count != null ? t('Cell run {n}', { n: c.count }) : t('Cell not run'))}">[${c.count ?? ' '}]</span><pre class="nb-src"><code>${code || ' '}</code></pre></div>${outs ? `<div class="nb-outs">${outs}</div>` : ''}</section>`;
    }
  });
  ctx.body.className = 'pages';
  ctx.body.innerHTML = `<div class="pg md-body nb-pg">
    <header class="nb-head"><span class="nb-lang">${R.ic ? R.ic('code') : ''}${esc(NB.kernel || NB.lang)}</span><span class="nb-faint">${t('nbformat {v}', { v: esc(NB.version) })} · ${t('Read only: nothing runs')}</span><span class="sb-sp"></span>
      ${nCode ? `<button class="btn ${ui.code ? 'sec' : 'pri'} sm" data-nbcode aria-pressed="${!ui.code}">${R.ic ? R.ic('eye') : ''}${t('Outputs only')}</button>` : ''}</header>
    ${NB.cells.length ? html : `<div class="es es-sm"><b>${t('An empty notebook')}</b><p>${t('It has no cells.')}</p></div>`}
  </div>`;
  const root = ctx.body.querySelector('.nb-pg');
  root.querySelector('[data-nbcode]')?.addEventListener('click', e => {
    ui.code = !ui.code; R.sound && R.sound(ui.code ? 'toggle_off' : 'toggle_on');
    root.querySelectorAll('.nb-code').forEach(s => s.classList.toggle('hide-in', !ui.code));
    const b = e.currentTarget; b.classList.toggle('pri', !ui.code); b.classList.toggle('sec', ui.code); b.setAttribute('aria-pressed', !ui.code);
    ctx.refind();
  });
  const words = NB.cells.filter(c => c.type === 'markdown').reduce((s, c) => s + (c.source.match(/[\p{L}\p{N}]+/gu) || []).length, 0);
  return {
    stats: [[R.num(NB.cells.length), NB.cells.length === 1 ? t('cell') : t('cells')], [R.num(nCode), nCode === 1 ? t('code cell') : t('code cells'), t('{n} of them run', { n: R.num(nRun) })], [NB.kernel || NB.lang, t('language'), NB.kernel || NB.lang], [R.num(words), t('words')]],
    toc,
  };
}
function open(buf) { const NB = parse(R.oxml ? R.oxml.decode(buf, 'utf-8') : new TextDecoder().decode(buf)); return NB; }

/* ---------- the preview's sample: a small analysis, with a table, a chart (SVG) and an error ---------- */
function sample() {
  const bars = [[42, 'Mon'], [58, 'Tue'], [51, 'Wed'], [73, 'Thu'], [88, 'Fri'], [64, 'Sat'], [37, 'Sun']];
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="560" height="260" viewBox="0 0 560 260" font-family="sans-serif" font-size="12"><rect width="560" height="260" fill="#ffffff"/><text x="280" y="22" text-anchor="middle" font-size="14" fill="#222">Readers per day</text>${bars.map(([v, l], i) => `<rect x="${60 + i * 68}" y="${220 - v * 2}" width="44" height="${v * 2}" fill="#1f77b4"/><text x="${82 + i * 68}" y="238" text-anchor="middle" fill="#444">${l}</text><text x="${82 + i * 68}" y="${214 - v * 2}" text-anchor="middle" fill="#444">${v}</text>`).join('')}<line x1="50" y1="220" x2="540" y2="220" stroke="#888"/></svg>`;
  const nb = {
    nbformat: 4, nbformat_minor: 5,
    metadata: { kernelspec: { display_name: 'Python 3', language: 'python', name: 'python3' }, language_info: { name: 'python', version: '3.12.4' } },
    cells: [
      { cell_type: 'markdown', metadata: {}, source: ['# Reading habits\n', '\n', 'A week of **reading sessions** from the StellarVisor beta, summarised with *pandas*.\n', '\n', '- Sessions are counted per day\n', '- Times are in minutes'] },
      { cell_type: 'code', execution_count: 1, metadata: {}, outputs: [], source: ['import pandas as pd\n', 'import matplotlib.pyplot as plt\n', '\n', 'df = pd.read_csv("sessions.csv", parse_dates=["day"])'] },
      { cell_type: 'markdown', metadata: {}, source: ['## The data'] },
      { cell_type: 'code', execution_count: 2, metadata: {}, source: ['df.groupby("weekday")[["readers", "minutes"]].mean().round(1).head(4)'],
        outputs: [{ output_type: 'execute_result', execution_count: 2, metadata: {}, data: {
          'text/plain': ['         readers  minutes\n', 'weekday                  \n', 'Mon         42.0     18.5\n', 'Tue         58.0     21.0'],
          'text/html': ['<div>\n<style scoped>\n    .dataframe tbody tr th { vertical-align: top; }\n</style>\n<table border="1" class="dataframe">\n  <thead>\n    <tr style="text-align: right;"><th></th><th>readers</th><th>minutes</th></tr>\n    <tr><th>weekday</th><th></th><th></th></tr>\n  </thead>\n  <tbody>\n',
            '    <tr><th>Mon</th><td>42.0</td><td>18.5</td></tr>\n    <tr><th>Tue</th><td>58.0</td><td>21.0</td></tr>\n    <tr><th>Wed</th><td>51.0</td><td>19.2</td></tr>\n    <tr><th>Thu</th><td>73.0</td><td>24.8</td></tr>\n  </tbody>\n</table>\n</div><script>alert("never runs")</script>'] } }] },
      { cell_type: 'markdown', metadata: {}, source: ['## Readers per day\n', '\n', 'Fridays are the busiest: people catch up before the weekend.'] },
      { cell_type: 'code', execution_count: 3, metadata: {}, source: ['ax = df.plot.bar(x="weekday", y="readers", legend=False)\n', 'ax.set_title("Readers per day")\n', 'plt.show()'],
        outputs: [{ output_type: 'stream', name: 'stdout', text: ['Plotting 7 days…\n'] }, { output_type: 'display_data', metadata: {}, data: { 'image/svg+xml': svg, 'text/plain': ['<Figure size 640x300 with 1 Axes>'] } }] },
      { cell_type: 'markdown', metadata: {}, source: ['## What went wrong\n', '\n', 'Errors keep their colours, as in Jupyter:'] },
      { cell_type: 'code', execution_count: 4, metadata: {}, source: ['df["pages"].mean()'],
        outputs: [{ output_type: 'error', ename: 'KeyError', evalue: "'pages'", traceback: ['\u001b[0;31m---------------------------------------------------------------------------\u001b[0m', '\u001b[0;31mKeyError\u001b[0m                                  Traceback (most recent call last)', 'Cell \u001b[0;32mIn[4], line 1\u001b[0m\n\u001b[0;32m----> 1\u001b[0m df[\u001b[38;5;124m"pages"\u001b[39m]\u001b[38;5;241m.\u001b[39mmean()', '\u001b[0;31mKeyError\u001b[0m: \'pages\''] }] },
      { cell_type: 'code', execution_count: null, metadata: {}, outputs: [], source: ['# next: minutes per reader'] },
    ],
  };
  return new TextEncoder().encode(JSON.stringify(nb, null, 1)).buffer;
}

R.ipynb = { parse, ansi, cleanHtml, tidyMd, outputs, open, render, sample };
})();
