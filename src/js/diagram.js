/* StellarVisor · Mermaid diagrams (R.mmd): ```mermaid blocks in Markdown and .mmd/.mermaid files, drawn on the sheet.
   Mermaid (vendor/mermaid, MIT) is loaded the first time a diagram is drawn, never at start. It runs with
   securityLevel 'strict' (labels are cleaned by its DOMPurify, clicks and scripts in a diagram are off; a diagram's
   own %%{init}%% cannot change that) and under the app's CSP (script-src 'self', no eval). What it draws is cleaned
   once more before it is shown: no script, no event handler, no link that leads anywhere but inside the drawing.
   Nothing is fetched: a diagram that points to a picture on the internet shows without it.

   The colours are the sheet's own (Night, Paper, Sepia, and Night in light mode), read from its tokens, so a diagram
   looks like part of the page; it is drawn again when the sheet or the theme changes. Each diagram has a small bar:
   its source, and Save as SVG or PNG. A .mmd file opens as one diagram on a wide sheet; Edit puts the text beside it,
   redrawn as you type (a mistake keeps the last good drawing and says where it is). */
'use strict';
(() => {
const { esc, ic, t } = R;
const N = R.native, NATIVE = !!N;

R.ICONS.warnTri = '<path d="M12 4.2 21 19.5H3z"/><path d="M12 10v4.2M12 16.9v.1"/>';
R.ICONS.flow = '<rect x="3.5" y="3.5" width="7" height="5" rx="1.4"/><rect x="13.5" y="15.5" width="7" height="5" rx="1.4"/><rect x="3.5" y="15.5" width="7" height="5" rx="1.4"/><path d="M7 8.5v7M10.5 6h4.5a2 2 0 0 1 2 2v7.5"/>';

/* ---------- the library, once ---------- */
let libP = null;
const V = p => new URL(`vendor/mermaid/${p}`, document.baseURI).href;
/* the ELK layouts are not shipped (elkjs is EPL-2.0, vendor/mermaid/VENDOR.txt): a diagram that asks for one is laid out
   by dagre, Mermaid's classic layout, instead of failing */
const ELK = ['elk', 'elk.layered', 'elk.stress', 'elk.force', 'elk.mrtree', 'elk.sporeOverlap', 'elk.box', 'elk.rectpacking'];
const lib = () => libP || (libP = import(V('mermaid.esm.min.js')).then(mod => {
  const m = mod.default || mod;
  try { m.registerLayoutLoaders(ELK.map(name => ({ name, loader: () => import(V('chunks/dagre-HYZIYJDO.js')) }))); } catch { /* an older engine: its own loaders */ }
  return m;
}, e => { libP = null; throw e; }));

/* ---------- the sheet's colours ---------- */
const desk = document.getElementById('desk');
let cv = null;
function hex(css) {
  if (!cv) { cv = document.createElement('canvas'); cv.width = cv.height = 1; }
  const c = cv.getContext('2d', { willReadFrequently: true });
  c.globalCompositeOperation = 'copy'; c.fillStyle = '#000'; c.fillStyle = css; c.fillRect(0, 0, 1, 1);
  const [r, g, b] = c.getImageData(0, 0, 1, 1).data; return `#${[r, g, b].map(v => v.toString(16).padStart(2, '0')).join('')}`;
}
const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
const mix = (a, b, k) => { const x = rgb(a), y = rgb(b); return `#${x.map((v, i) => Math.round(v * k + y[i] * (1 - k)).toString(16).padStart(2, '0')).join('')}`; };
const lum = h => { const [r, g, b] = rgb(h).map(v => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }); return .2126 * r + .7152 * g + .0722 * b; };
let themeKey = '', themeVal = null;
function theme() {
  const key = `${desk ? desk.dataset.paper : ''}|${document.documentElement.dataset.mode}|${document.documentElement.dataset.theme}`;
  if (key === themeKey && themeVal) return themeVal;
  /* a hidden sheet reads the tokens the real one has */
  const pg = document.createElement('div'); pg.className = 'pg'; pg.style.cssText = 'position:absolute;visibility:hidden;width:10px;height:10px;padding:0;left:-99px;top:0';
  (desk || document.body).appendChild(pg);
  const cs = getComputedStyle(pg), read = v => { pg.style.color = `var(${v})`; return hex(getComputedStyle(pg).color); };
  const bg = hex(cs.getPropertyValue('--sheet-bg').trim() || cs.backgroundColor), ink = read('--ink'), mute = read('--mute'), faint = read('--faint'),
    a1 = read('--accent'), a2 = read('--accent2'), ok = read('--ok'), warn = read('--warn'), bad = read('--bad');
  const font = getComputedStyle(document.body).fontFamily;
  pg.remove();
  const dark = lum(bg) < .3, k = dark ? .78 : .86;
  const node = mix(bg, a2, k), sec = mix(bg, a1, k), ter = mix(bg, ok, k), note = mix(bg, warn, dark ? .66 : .76), group = mix(bg, ink, dark ? .94 : .965);
  const vars = {
    darkMode: dark, background: bg, fontFamily: font, fontSize: '15px',
    primaryColor: node, primaryTextColor: ink, primaryBorderColor: mix(a2, bg, .7),
    secondaryColor: sec, secondaryTextColor: ink, secondaryBorderColor: mix(a1, bg, .7),
    tertiaryColor: ter, tertiaryTextColor: ink, tertiaryBorderColor: mix(ok, bg, .7),
    mainBkg: node, nodeBorder: mix(a2, bg, .7), nodeTextColor: ink, textColor: ink, titleColor: ink, lineColor: mute, defaultLinkColor: mute,
    clusterBkg: group, clusterBorder: mix(faint, bg, .45), edgeLabelBackground: bg, labelBackground: bg,
    noteBkgColor: note, noteBorderColor: mix(warn, bg, .85), noteTextColor: ink,
    actorBkg: node, actorBorder: mix(a2, bg, .7), actorTextColor: ink, actorLineColor: faint, signalColor: ink, signalTextColor: ink,
    labelBoxBkgColor: node, labelBoxBorderColor: mix(a2, bg, .7), labelTextColor: ink, loopTextColor: ink, activationBkgColor: sec, activationBorderColor: mix(a1, bg, .7), sequenceNumberColor: bg,
    errorBkgColor: mix(bg, bad, .8), errorTextColor: bad,
    pie1: a2, pie2: a1, pie3: ok, pie4: warn, pie5: mix(a2, ink, .55), pie6: mix(a1, ink, .55), pie7: mix(ok, ink, .55), pie8: mix(warn, ink, .55), pieStrokeColor: bg, pieOuterStrokeColor: bg, pieTitleTextColor: ink, pieSectionTextColor: dark ? bg : '#ffffff', pieLegendTextColor: ink,
    git0: a2, git1: a1, git2: ok, git3: warn, git4: mix(a2, ink, .55), git5: mix(a1, ink, .55), git6: mix(ok, ink, .55), git7: mix(warn, ink, .55),
    cScale0: a2, cScale1: a1, cScale2: ok, cScale3: warn, cScale4: mix(a2, ink, .55), cScale5: mix(a1, ink, .55), cScale6: mix(ok, ink, .55), cScale7: mix(warn, ink, .55),
    critBkgColor: mix(bg, bad, .7), critBorderColor: bad, doneTaskBkgColor: mix(bg, faint, .7), doneTaskBorderColor: faint, taskBkgColor: node, taskBorderColor: mix(a2, bg, .7), activeTaskBkgColor: sec, activeTaskBorderColor: a1, todayLineColor: a1, gridColor: mix(faint, bg, .4), sectionBkgColor: group, altSectionBkgColor: bg, sectionBkgColor2: mix(bg, a2, .93),
  };
  themeKey = key; themeVal = { key, bg, ink, dark, font, vars };
  return themeVal;
}

/* ---------- drawing: one at a time (Mermaid is not made for two at once), each result kept ---------- */
const done = new Map();       /* theme key + source -> { svg } | { err } */
const pending = new Map();
let queue = Promise.resolve(), seq = 0;
/* how many drawings are kept: at least every one of the document on screen, or A4 pages (laid out again once the
   diagrams are drawn) would find some of them gone and draw, and lay out, again and again */
let keepMax = 120;
/* what Mermaid drew, cleaned again: no script or foreign document, no on* attribute, links only inside the drawing */
function scrub(svg) {
  const tpl = document.createElement('template'); tpl.innerHTML = svg;
  tpl.content.querySelectorAll('script,iframe,object,embed,link,meta,base,audio,video,form,input,textarea').forEach(n => n.remove());
  for (const el of tpl.content.querySelectorAll('*')) {
    for (const a of [...el.attributes]) {
      const n = a.name.toLowerCase(), v = a.value.replace(/[\u0000- ]/g, '');
      if (n.startsWith('on')) el.removeAttribute(a.name);
      else if ((n === 'href' || n === 'xlink:href' || n === 'src') && !v.startsWith('#') && !/^data:image\/(png|jpe?g|gif|webp);/i.test(v)) el.removeAttribute(a.name);
      else if (n === 'style' && /url\(\s*['"]?(?!#)/i.test(v)) el.setAttribute('style', a.value.replace(/url\([^)]*\)/gi, 'none'));
    }
  }
  const root = tpl.content.querySelector('svg'); if (!root) return '';
  /* its class names get a prefix, in the drawing and in its own styles: Mermaid's "note", "row" or "bar" must not take
     the app's .note or .row (a popover, a list row) */
  for (const el of [root, ...root.querySelectorAll('[class]')]) { const c = el.getAttribute('class'); if (c) el.setAttribute('class', c.trim().split(/\s+/).map(x => `m-${x}`).join(' ')); }
  /* its styles reach nothing outside the drawing either (a classDef's url() to the internet, in the drawing and in the
     SVG it saves) */
  for (const st of root.querySelectorAll('style')) st.textContent = st.textContent.replace(/@import[^;]*;/gi, '').replace(/url\(\s*(?!['"]?#)[^)]*\)/gi, 'none').replace(/\.(-?[_a-zA-Z][\w-]*)/g, '.m-$1');
  /* its own size (a small diagram is not blown up), never wider than the sheet (diagram.css) */
  const vb = (root.getAttribute('viewBox') || '').split(/[\s,]+/).map(Number);
  if (vb.length === 4 && vb[2] > 0) { root.setAttribute('width', Math.ceil(vb[2])); root.removeAttribute('height'); }
  root.style.maxWidth = ''; root.setAttribute('role', 'img');
  return tpl.innerHTML;
}
const errOf = e => String((e && (e.message || e.str)) || e || '').replace(/\r/g, '').trim().slice(0, 800) || t('Unknown error');
function draw(src, th = theme()) {
  const key = `${th.key}\u0000${src}`;
  if (done.has(key)) return Promise.resolve(done.get(key));
  if (pending.has(key)) return pending.get(key);
  const p = queue.then(async () => {
    let m; try { m = await lib(); } catch (e) { const r = { err: errOf(e) }; done.set(key, r); return r; }  /* remembered: A4 pages don't lay out again and again */
    m.initialize({ startOnLoad: false, securityLevel: 'strict', theme: 'base', themeVariables: th.vars, fontFamily: th.font, htmlLabels: false, layout: 'dagre',
      flowchart: { htmlLabels: false, useMaxWidth: true }, sequence: { useMaxWidth: true }, state: { layout: 'dagre' }, suppressErrorRendering: true, maxTextSize: 200000, maxEdges: 2000 });
    const id = `mmd${++seq}`;
    let r;
    try { const out = await m.render(id, src); r = { svg: scrub(out.svg) }; if (!r.svg) r = { err: t('Unknown error') }; }
    catch (e) { r = { err: errOf(e) }; }
    finally { for (const x of [id, `d${id}`, `i${id}`]) { const el = document.getElementById(x); if (el && !el.closest('.mmd')) el.remove(); } }
    done.set(key, r); while (done.size > keepMax) done.delete(done.keys().next().value);
    return r;
  });
  queue = p.catch(() => {});
  pending.set(key, p); p.finally(() => pending.delete(key));
  return p;
}

/* ---------- what kind of diagram, from its first line ---------- */
const KINDS = [[/^(graph|flowchart)\b/, () => t('Flowchart')], [/^sequenceDiagram\b/, () => t('Sequence diagram')], [/^classDiagram/, () => t('Class diagram')],
  [/^stateDiagram/, () => t('State diagram')], [/^erDiagram\b/, () => t('Entity relationship')], [/^gantt\b/, () => t('Gantt chart')], [/^pie\b/, () => t('Pie chart')],
  [/^journey\b/, () => t('User journey')], [/^gitGraph\b/, () => t('Git graph')], [/^mindmap\b/, () => t('Mind map')], [/^timeline\b/, () => t('Timeline')],
  [/^quadrantChart\b/, () => t('Quadrant chart')], [/^xychart/, () => t('XY chart')], [/^sankey/, () => t('Sankey diagram')], [/^requirementDiagram\b/, () => t('Requirements')],
  [/^C4\w+/, () => t('C4 diagram')], [/^block/, () => t('Block diagram')], [/^kanban\b/, () => t('Kanban board')], [/^architecture/, () => t('Architecture')], [/^packet/, () => t('Packet diagram')],
  [/^(radar|treemap|venn|ishikawa|cynefin|wardley|railroad|usecase)/, () => t('Diagram')]];
function kindOf(src) {
  const lines = String(src).replace(/^\s*---\n[\s\S]*?\n---\s*\n/, '').split('\n').map(l => l.trim()).filter(l => l && !l.startsWith('%%'));
  const first = lines[0] || ''; for (const [re, name] of KINDS) if (re.test(first)) return name();
  return t('Diagram');
}

/* ---------- the figure ---------- */
const figHtml = (src, r, o = {}) => `<figure class="mmd${r ? (r.err ? ' err' : '') : ' wait'}${o.file ? ' file' : ''}" data-mmd-fig>
  <div class="mmd-bar"><span class="mmd-kind">${ic('flow')}<span>${esc(kindOf(src))}</span></span>
    <button class="mmd-b" data-mmd="src" title="${t('Show the source')}" aria-label="${t('Show the source')}">${ic('code')}</button>
    <button class="mmd-b" data-mmd="svg" title="${t('Save as SVG')}">SVG</button><button class="mmd-b" data-mmd="png" title="${t('Save as PNG')}">PNG</button></div>
  <div class="mmd-view">${r ? viewHtml(r) : `<span class="mmd-spin"><i></i>${t('Drawing the diagram…')}</span>`}</div>
  <pre class="mmd-code"><code>${esc(src)}</code></pre></figure>`;
function viewHtml(r) {
  if (!r.err) return r.svg;
  if (r.empty) return `<div class="mmd-err mmd-empty">${ic('flow')}<div><b>${esc(r.err)}</b></div></div>`;  /* nothing written yet: not a mistake */
  const [head, ...rest] = r.err.split('\n');
  return `<div class="mmd-err">${ic('warnTri')}<div><b>${t('This diagram has a mistake')}</b><span>${esc(head)}</span>${rest.length ? `<pre>${esc(rest.join('\n'))}</pre>` : ''}</div></div>`;
}
function fill(fig, r) {
  if (!fig.isConnected && !fig.parentNode) return;
  fig.classList.remove('wait', 'stale'); fig.classList.toggle('err', !!r.err);
  fig.querySelector('.mmd-view').innerHTML = viewHtml(r);
  const note = fig.querySelector('.mmd-note'); if (note) note.remove();  /* a mistake shown under the last good drawing goes with it */
}
const srcOf = fig => fig.querySelector('.mmd-code code').textContent;
function failText(e) { return { err: `${t("Couldn't load the diagram engine")}\n${errOf(e)}` }; }

/* ---------- Markdown: ```mermaid blocks (js/markdown.js leaves them as <pre class="mmd-src" data-mmd>) ---------- */
const PRE = /<pre class="mmd-src" data-mmd><span class="cb-lang">[^<]*<\/span><code>([\s\S]*?)<\/code><\/pre>/g;
const unesc = s => s.replace(/&(lt|gt|quot|#39|amp);/g, (m, e) => ({ lt: '<', gt: '>', quot: '"', '#39': "'", amp: '&' })[e]);
/* before the pages are laid out: the diagrams already drawn go in whole, so A4 pages measure them right */
function prep(html) {
  if (!html.includes('data-mmd')) return html;
  const th = theme();
  return html.replace(PRE, (m, code) => { const src = unesc(code), r = done.get(`${th.key}\u0000${src}`); return r ? figHtml(src, r) : m; });
}
/* after: the rest are drawn; relayout() lays the pages out again once they are (A4 pages only) */
function hydrate(root, relayout) {
  const pres = root.querySelectorAll('pre.mmd-src[data-mmd]'); if (!pres.length) return;
  const th = theme(), jobs = [];
  keepMax = Math.max(keepMax, root.querySelectorAll('[data-mmd-fig]').length + pres.length + 8);
  pres.forEach(pre => {
    const src = pre.querySelector('code').textContent;
    const box = document.createElement('div'); box.innerHTML = figHtml(src, null); const fig = box.firstElementChild;
    pre.replaceWith(fig);
    jobs.push(draw(src, th).then(r => fill(fig, r), e => fill(fig, failText(e))));
  });
  if (relayout) Promise.all(jobs).then(() => { if (root.isConnected) relayout(); });
}
/* the sheet or the theme changed: everything on screen is drawn again in the new colours */
function retheme() {
  const body = document.getElementById('mdBody'); if (!body) return;
  const figs = body.querySelectorAll('[data-mmd-fig]'); if (!figs.length) return;
  const th = theme();
  figs.forEach(fig => { if (fig.classList.contains('live')) return; draw(srcOf(fig), th).then(r => fill(fig, r), e => fill(fig, failText(e))); });
  if (live.fig && live.fig.isConnected) liveDraw();
}
if (desk) new MutationObserver(retheme).observe(desk, { attributes: true, attributeFilter: ['data-paper'] });
new MutationObserver(retheme).observe(document.documentElement, { attributes: true, attributeFilter: ['data-mode', 'data-theme'] });

/* ---------- a .mmd file: one diagram on a wide sheet ---------- */
const statsOf = src => { const k = kindOf(src); return [[k, t('diagram'), k], [R.num(String(src).split('\n').length), t('lines')]]; };
function file(body, d) {
  body.className = 'pages';
  body.innerHTML = `<div class="pg wide mmd-pg">${figHtml(d.src, null, { file: 1 })}</div>`;
  const fig = body.querySelector('[data-mmd-fig]');
  live.fig = null;
  if (!String(d.src).trim()) fill(fig, { err: t('The file is empty: write a diagram in Edit.'), empty: true });
  else draw(d.src).then(r => fill(fig, r), e => fill(fig, failText(e)));
  return statsOf(d.src);
}
/* Edit: the text beside the diagram, drawn again as you type; a mistake keeps the last good drawing */
const live = { fig: null, timer: 0, src: '', tok: 0 };
function liveDraw() {
  const fig = live.fig; if (!fig || !fig.isConnected) return;
  const src = live.src, tok = ++live.tok;
  fig.querySelector('.mmd-code code').textContent = src;
  fig.querySelector('.mmd-kind span').textContent = kindOf(src);
  if (!src.trim()) { fill(fig, { err: t('The file is empty: write a diagram in Edit.'), empty: true }); return; }
  draw(src).then(r => {
    if (tok !== live.tok || !fig.isConnected) return;
    const view = fig.querySelector('.mmd-view');
    if (!r.err) { fig.classList.remove('wait', 'err', 'stale'); view.innerHTML = r.svg; const n = fig.querySelector('.mmd-note'); if (n) n.remove(); return; }
    const hasSvg = view.querySelector('svg');
    if (!hasSvg) { fill(fig, r); return; }
    /* the last good drawing stays, dimmed, with the mistake under it */
    fig.classList.add('stale');
    let n = fig.querySelector('.mmd-note'); if (!n) { n = document.createElement('div'); n.className = 'mmd-note'; fig.appendChild(n); }
    n.innerHTML = viewHtml(r);
  }, e => fill(fig, failText(e)));
}
function liveUpdate(body, d) {
  const fig = body.querySelector('[data-mmd-fig]'); if (!fig) return;
  live.fig = fig; live.src = d.src;
  clearTimeout(live.timer); live.timer = setTimeout(liveDraw, 260);
}

/* ---------- the figure's bar: the source, and saving as SVG or PNG ---------- */
function svgFile(fig) {
  const svg = fig.querySelector('.mmd-view svg'); if (!svg) return null;
  const c = svg.cloneNode(true), vb = (svg.getAttribute('viewBox') || '').split(/[\s,]+/).map(Number);
  const w = vb.length === 4 && vb[2] > 0 ? vb[2] : svg.getBoundingClientRect().width, h = vb.length === 4 && vb[3] > 0 ? vb[3] : svg.getBoundingClientRect().height;
  c.setAttribute('xmlns', 'http://www.w3.org/2000/svg'); c.setAttribute('width', Math.ceil(w)); c.setAttribute('height', Math.ceil(h)); c.removeAttribute('style'); c.removeAttribute('role');
  /* the sheet's colour behind it, so light text stays readable wherever the file goes */
  const bg = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
  bg.setAttribute('x', vb.length === 4 ? vb[0] : 0); bg.setAttribute('y', vb.length === 4 ? vb[1] : 0); bg.setAttribute('width', w); bg.setAttribute('height', h); bg.setAttribute('fill', theme().bg);
  c.insertBefore(bg, c.firstChild);
  return { text: `<?xml version="1.0" encoding="UTF-8"?>\n${new XMLSerializer().serializeToString(c)}`, w, h };
}
async function pngOf(s) {
  const k = Math.max(1, Math.min(3, 4096 / Math.max(s.w, s.h), 2));
  const url = URL.createObjectURL(new Blob([s.text], { type: 'image/svg+xml' }));
  try {
    const img = new Image(); img.src = url; await img.decode();
    const c = document.createElement('canvas'); c.width = Math.ceil(s.w * k); c.height = Math.ceil(s.h * k);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    const blob = await new Promise((ok, no) => c.toBlob(b => b ? ok(b) : no(new Error('encode')), 'image/png'));
    return new Uint8Array(await blob.arrayBuffer());
  } finally { URL.revokeObjectURL(url); }
}
const ERR = { not_allowed: () => t('StellarVisor only saves where you choose or in what you opened.'), read_only: () => t('The file is read-only.'), bad_path: () => t('The path is not valid.') };
const errText = e => { const m = (typeof e === 'string' ? e : e && e.message) || t('Unknown error'); return ERR[m] ? ERR[m]() : m; };
async function save(fig, fmt) {
  const s = svgFile(fig); if (!s) { R.toast(t('Nothing to save yet'), { sub: t('The diagram has a mistake: fix it first.'), sound: 'unavailable' }); return; }
  const docName = (document.getElementById('mdName') || {}).textContent || 'diagram';
  const figs = [...document.querySelectorAll('#mdBody [data-mmd-fig]')], n = figs.indexOf(fig) + 1;
  const base = docName.replace(/\.[^.]+$/, '');
  const name = `${fig.classList.contains('file') || figs.length < 2 ? base : t('{name} - diagram {n}', { name: base, n })}.${fmt}`;
  let bytes;
  try { bytes = fmt === 'svg' ? new TextEncoder().encode(s.text) : await pngOf(s); } catch (e) { R.toast(t("Couldn't create the image"), { sub: errText(e), sound: 'error' }); return; }
  if (!NATIVE) {
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([bytes], { type: fmt === 'svg' ? 'image/svg+xml' : 'image/png' })); a.download = name; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000); R.toast(t('Image ready'), { sub: name, sound: 'success' }); return;
  }
  if (R.reader && R.reader.saveCopy) { await R.reader.saveCopy(bytes, name, { name: fmt === 'svg' ? t('SVG image') : t('PNG image'), extensions: [fmt] }, fmt === 'svg' ? 'image/svg+xml' : 'image/png'); return; }  /* never over the source */
  let path; try { path = await N.saveDialog(name, [{ name: fmt === 'svg' ? t('SVG image') : t('PNG image'), extensions: [fmt] }]); } catch (e) { R.toast(t("Couldn't open the dialog"), { sub: errText(e), sound: 'error' }); return; }
  if (!path) return;
  try { await N.writeBytes(path, bytes, true); R.toast(t('Image saved'), { sub: path, sound: 'success' }); } catch (e) { R.toast(t("Couldn't save"), { sub: errText(e), sound: 'error' }); }
}
document.addEventListener('click', e => {
  const b = e.target.closest('[data-mmd]'); if (!b || b.tagName !== 'BUTTON') return;
  const fig = b.closest('[data-mmd-fig]'); if (!fig) return;
  const act = b.dataset.mmd;
  if (act === 'src') { const on = fig.classList.toggle('show-src'); b.classList.toggle('on', on); b.title = on ? t('Show the diagram') : t('Show the source'); b.setAttribute('aria-label', b.title); R.sound('tab_switch'); }
  else save(fig, act);
});

/* ---------- the store's screenshots ---------- */
const box = (x, y, w, h, c = '') => `<rect class="${c}" x="${x}" y="${y}" width="${w}" height="${h}" rx="3"/>`;
const flowSvg = () => `<svg class="mk-flow" viewBox="0 0 150 96"><defs><marker id="mkA" viewBox="0 0 6 6" refX="5" refY="3" markerWidth="5" markerHeight="5" orient="auto"><path d="M0 0 6 3 0 6z"/></marker></defs>
  <path class="ln" d="M75 22v12M75 50 40 64M75 50l35 14M40 78h70" marker-end="url(#mkA)"/>
  ${box(52, 8, 46, 14)}<path class="dm" d="M75 34l16 8-16 8-16-8z"/>${box(16, 64, 48, 14, 'b')}${box(86, 64, 48, 14, 'c')}
  <g class="tx"><rect x="60" y="13.5" width="30" height="3" rx="1.5"/><rect x="25" y="69.5" width="30" height="3" rx="1.5"/><rect x="95" y="69.5" width="30" height="3" rx="1.5"/></g></svg>`;
if (R.MOCK) Object.assign(R.MOCK, {
  flow: () => `<div class="mk-paper mk-flowp">${flowSvg()}</div>`,
  flowEdit: () => `<div class="mk-split"><div class="mk-src"><p><span class="tk-k">flowchart</span> TD</p><p>  A[${R.t('Idea')}] --&gt; B{${R.t('Ready?')}}</p><p>  B --&gt;|${R.t('Yes')}| C[${R.t('Ship')}]</p><p>  B --&gt;|${R.t('No')}| D[${R.t('Polish')}]</p><p>  D --&gt; B</p></div><div class="mk-paper mk-flowp">${flowSvg()}</div></div>`,
});

/* ---------- the preview's samples (the app opens your own files) ---------- */
if (R.DOCS) Object.assign(R.DOCS, {
'release-flow.mmd': `%% How a StellarVisor release travels from a commit to your PC
flowchart TD
    A([Commit on main]) --> B{Checks pass?}
    B -- no --> C[Fix and push again]
    C --> B
    B -- yes --> D[Build Windows and Linux]
    D --> E[Sign the release]
    E --> F[(GitHub Releases)]
    F --> G{Kind of update}
    G -- major --> H[Window with the notes]
    G -- minor --> I[Quiet download]
    G -- patch --> J[Waits in Settings]
    H & I & J --> K([Up to date])
    classDef done fill:#e6f4ea,stroke:#18794e,color:#0b3d24
    class K done
`,
'architecture.md': `# How StellarVisor is built

StellarVisor is a small window around a web view. Every viewer is plain JavaScript; the files are read by a few
lines of Rust. The diagrams below are written in Mermaid and drawn right on the sheet: hover one to see its source or
save it as SVG or PNG.

## Opening a file

\`\`\`mermaid
sequenceDiagram
    autonumber
    actor You
    participant Shell as Window (Tauri)
    participant UI as Interface (JS)
    participant Disk as Rust
    You->>Shell: Double-click notes.md
    Shell->>UI: open(path)
    UI->>Disk: read_text(path)
    Disk-->>UI: text, encoding, line ends
    UI->>UI: Pick the viewer by extension
    UI-->>You: The sheet, in 40 ms
    Note over UI,Disk: Nothing leaves your PC
\`\`\`

## The viewers

\`\`\`mermaid
flowchart LR
    F[File] --> K{Kind}
    K -->|.md| MD[Markdown]
    K -->|.pdf| PDF[PDF]
    K -->|.png .jpg| IMG[Images]
    K -->|.mmd| MMD[Diagrams]
    K -->|.csv| TBL[Tables]
    IMG --> P[Privacy panel]
    MD --> M[Mermaid blocks]
\`\`\`

## Where the time goes

\`\`\`mermaid
pie showData
    title Start-up, in milliseconds
    "Window" : 120
    "Interface" : 95
    "Translations" : 18
    "First paint" : 47
\`\`\`

## A block with a mistake

A diagram that cannot be drawn says where the problem is:

\`\`\`mermaid
flowchart TD
    A --> B
    B -->
\`\`\`
`,
});

/* bytes(fig, 'svg' | 'png'): what Save as writes (also for checks) */
const bytesOf = async (fig, fmt) => { const s = svgFile(fig); return s ? (fmt === 'svg' ? new TextEncoder().encode(s.text) : pngOf(s)) : null; };
R.mmd = { prep, hydrate, file, live: liveUpdate, kindOf, retheme, draw, bytes: bytesOf };
})();
