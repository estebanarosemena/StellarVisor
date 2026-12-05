/* StellarVisor · comics (.cbz, .cbr, .cb7, .cbt) on the desk (R.comic), part of the Books viewer.
   A comic is an archive of pictures, one per page: a .cbz is a ZIP (read by the app's own ZIP reader, js/docx.js);
   .cbr (RAR), .cb7 (7-Zip) and .cbt (TAR) are opened by libarchive.js (vendor/libarchive: libarchive in WebAssembly,
   in a worker; loaded the first time one opens, never at start). The kind is told by the file's first bytes, not
   its name. Pages are the pictures in natural order (page2 before page10), folders included; anything else, the
   __MACOSX folder and hidden files are left out. ComicInfo.xml, when there is one, gives the title, series, number,
   writer and bookmarks (the outline), and says whether it reads right to left.
   The reader: one page or two side by side (the cover alone, a double page wide on its own), fitted to the width or
   to the height, the reader's zoom on top, manga order (right to left), the keyboard, a page slider and a strip of
   thumbnails. Only the pages around the one you read are decoded: each gets an object URL while it is near and has
   it revoked when it is not. The page you got to is kept per file with the books' places (sr.books). */
'use strict';
(() => {
const { t, esc } = R;
const V = p => new URL(`vendor/${p}`, document.baseURI).href;
const IMG = { jpg: 'image/jpeg', jpeg: 'image/jpeg', jpe: 'image/jpeg', jfif: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', bmp: 'image/bmp', svg: 'image/svg+xml' };
const u8 = b => ArrayBuffer.isView(b) ? new Uint8Array(b.buffer, b.byteOffset, b.byteLength) : new Uint8Array(b);
const ascii = (b, a, z) => String.fromCharCode(...b.subarray(a, Math.min(z, b.length)));
const extOf = p => { const m = /\.([^./]+)$/.exec(p); return m ? m[1].toLowerCase() : ''; };
const baseOf = p => p.split('/').pop();
/* a page: a picture, not in __MACOSX, not hidden (".x", AppleDouble "._x") */
const isPage = p => !!IMG[extOf(p)] && !p.split('/').some(s => s === '__MACOSX' || s.startsWith('.'));
/* one collator for every comparison (localeCompare with options builds a new one per call: a comic of a thousand pages
   sorts with some ten thousand of them) */
const NATURAL = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
const natural = (a, b) => NATURAL.compare(a, b);
const DEF_AR = .68;   /* a page not decoded yet is taken for a portrait one */
const KEEP_AROUND = [2, 3];   /* slots kept decoded before and after the one shown */

/* ---------- opening ---------- */
const sniff = b => b[0] === 0x50 && b[1] === 0x4B ? 'zip' : ascii(b, 0, 4) === 'Rar!' ? 'rar' : b[0] === 0x37 && b[1] === 0x7A && b[2] === 0xBC && b[3] === 0xAF ? '7z' : ascii(b, 257, 262) === 'ustar' ? 'tar' : null;
const LABEL = { zip: 'CBZ', rar: 'CBR', '7z': 'CB7', tar: 'CBT' };
let libP = null;
const lib = () => libP || (libP = import(V('libarchive/libarchive.js')).then(m => { m.Archive.init({ workerUrl: V('libarchive/worker-bundle.js') }); return m.Archive; }, e => { libP = null; throw e; }));
/* RAR, 7-Zip and TAR: unpacked once in libarchive's worker (a solid archive cannot be read page by page), the worker
   then let go; the pages stay as the files it gave back */
async function unpack(b, name) {
  const Archive = await lib();
  const a = await Archive.open(new File([b], name || 'comic'));
  try {
    if (await a.hasEncryptedData()) throw new Error('locked');
    const tree = await a.extractFiles(), out = new Map();
    const walk = (o, pre) => { for (const k of Object.keys(o)) { const v = o[k]; if (v instanceof Blob) out.set(pre + k, v); else if (v && typeof v === 'object') walk(v, `${pre}${k}/`); } };
    walk(tree, '');
    return out;
  } catch (e) { throw e && e.message === 'locked' ? e : new Error(t("The archive is damaged or StellarVisor can't read it.")); }
  finally { try { a.close(); } catch { /* already let go */ } }
}
const xmlText = (root, name) => { const e = root ? [...root.children].find(c => c.localName.toLowerCase() === name.toLowerCase()) : null; return e ? e.textContent.replace(/\s+/g, ' ').trim() : ''; };
function comicInfo(src) {
  const info = { title: '', series: '', number: '', writer: '', year: '', summary: '', manga: false }, marks = [];
  if (!src) return { info, marks };
  const d = new DOMParser().parseFromString(src.replace(/^\uFEFF/, ''), 'application/xml');
  const root = d.documentElement;
  if (!root || d.getElementsByTagName('parsererror').length || root.localName.toLowerCase() !== 'comicinfo') return { info, marks };
  for (const k of ['Title', 'Series', 'Number', 'Writer', 'Year', 'Summary']) info[k.toLowerCase()] = xmlText(root, k).slice(0, 300);
  info.manga = /^yesandrighttoleft$/i.test(xmlText(root, 'Manga'));
  const pages = [...root.children].find(c => c.localName.toLowerCase() === 'pages');
  for (const p of pages ? pages.children : []) {
    const i = parseInt(p.getAttribute('Image'), 10), text = (p.getAttribute('Bookmark') || '').trim();
    if (i >= 0 && text) marks.push({ i, text: text.slice(0, 120) });
  }
  return { info, marks };
}
async function open(buf, name = '') {
  const b = u8(buf), fmt = sniff(b);
  if (!fmt) throw new Error(t("It isn't a comic StellarVisor can read (CBZ, CBR, CB7 or CBT)."));
  let entries, read;
  if (fmt === 'zip') {
    const z = await R.zip.open(buf);
    entries = [...z.files.values()].filter(f => !f.name.endsWith('/')).map(f => ({ path: f.name, size: f.full, locked: f.locked }));
    read = async p => { const data = await z.read(p); return new Blob([data], { type: IMG[extOf(p)] || '' }); };
  } else {
    const files = await unpack(b, name);
    entries = [...files].map(([path, f]) => ({ path, size: f.size }));
    read = async p => { const f = files.get(p); return f.slice(0, f.size, IMG[extOf(p)] || ''); };
  }
  const pages = entries.filter(e => isPage(e.path)).sort((x, y) => natural(x.path, y.path));
  if (!pages.length) throw new Error(t('There are no pictures in this archive.'));
  if (pages.every(p => p.locked)) throw new Error('locked');
  /* ComicInfo.xml: the one at the top of the archive, or the first anywhere */
  const ci = entries.filter(e => baseOf(e.path).toLowerCase() === 'comicinfo.xml').sort((x, y) => x.path.split('/').length - y.path.split('/').length)[0];
  let ciSrc = null; if (ci) { try { ciSrc = await (await read(ci.path)).text(); } catch { ciSrc = null; } }
  const { info, marks } = comicInfo(ciSrc);
  const c = {
    fmt: LABEL[fmt], info, urls: [], url: new Map(), at: null, rtl: null,
    pages: pages.map(p => ({ path: p.path, name: baseOf(p.path), size: p.size, w: 0, h: 0 })),
    toc: marks.filter(m => m.i < pages.length).map(m => ({ id: `cmx-p${m.i}`, lv: 1, text: m.text })),
    read: i => read(pages[i].path),
  };
  return c;
}

/* ---------- the reader ---------- */
const pref = Object.assign({ spread: false, cover: true, fit: 'height', strip: false }, R.load('sr.comic', {}));
const keepPref = () => R.save('sr.comic', { spread: pref.spread, cover: pref.cover, fit: pref.fit, strip: pref.strip });
let S = null;   /* the comic on the desk: { d, c, env, root, ... } */
/* on the desk and in sight; a comic whose page was replaced by another document lets its pages go */
const live = () => { if (S && !S.root.isConnected) leave(); return !!(S && S.root.getClientRects().length && document.querySelector('#v-md.is-on')); };  /* Home and the store are hidden, not gone: their keys stay theirs */
const svg = d => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
const ICO = {
  spread: svg('<path d="M3.5 5.5h7.2a1.3 1.3 0 0 1 1.3 1.3v12.7a1.3 1.3 0 0 0-1.3-1.3H3.5zM20.5 5.5h-7.2A1.3 1.3 0 0 0 12 6.8v12.7a1.3 1.3 0 0 1 1.3-1.3h7.2z"/>'),
  cover: svg('<rect x="7" y="3.5" width="10" height="17" rx="1.4"/><path d="M10 8h4M10 11h4"/>'),
  fitW: svg('<rect x="3.5" y="5.5" width="17" height="13" rx="2"/><path d="M7 12h10M9 9.8 6.8 12 9 14.2M15 9.8l2.2 2.2-2.2 2.2"/>'),
  fitH: svg('<rect x="6.5" y="3.5" width="11" height="17" rx="2"/><path d="M12 7v10M9.8 9 12 6.8 14.2 9M9.8 15l2.2 2.2 2.2-2.2"/>'),
  rtl: svg('<path d="M20 7.5H6.5M9.8 4.2 6.5 7.5l3.3 3.3"/><rect x="4" y="13" width="7" height="7" rx="1.2"/><rect x="13" y="13" width="7" height="7" rx="1.2"/>'),
  strip: svg('<rect x="3.5" y="5" width="17" height="9" rx="1.6"/><path d="M8.5 5v9M15.5 5v9"/><path d="M4 18.5h16"/>'),
  first: svg('<path d="m13.5 6-6 6 6 6M17.5 6l-6 6 6 6"/>'),
  last: svg('<path d="m10.5 6 6 6-6 6M6.5 6l6 6-6 6"/>'),
};
/* the comic's part of the reader's floating tools (app.js puts it in the bar; data-k shows it for comics only) */
const bar = () => `<span class="dt-sep" data-k="comic"></span><span class="cmx-tools" data-k="comic">
  <button class="tb" data-cmxt="spread" title="${t('Two pages side by side')}" aria-label="${t('Two pages side by side')}">${ICO.spread}</button>
  <button class="tb" data-cmxt="cover" title="${t('Cover on its own (two pages)')}" aria-label="${t('Cover on its own')}">${ICO.cover}</button>
  <span class="dt-sep"></span>
  <button class="tb" data-cmxt="fit:width" title="${t('Fit to width')}" aria-label="${t('Fit to width')}">${ICO.fitW}</button>
  <button class="tb" data-cmxt="fit:height" title="${t('Fit to height')}" aria-label="${t('Fit to height')}">${ICO.fitH}</button>
  <span class="dt-sep"></span>
  <button class="tb" data-cmxt="rtl" title="${t('Manga: right to left')}" aria-label="${t('Manga: right to left')}">${ICO.rtl}</button>
  <button class="tb" data-cmxt="strip" title="${t('Thumbnails')}" aria-label="${t('Thumbnails')}">${ICO.strip}</button></span>`;
function paintTools() {
  if (!S) return;
  const on = (k, v) => document.querySelectorAll(`[data-cmxt="${k}"]`).forEach(b => { b.classList.toggle('on', !!v); b.setAttribute('aria-pressed', v ? 'true' : 'false'); });
  on('spread', pref.spread); on('cover', pref.spread && pref.cover); on('fit:width', pref.fit === 'width'); on('fit:height', pref.fit !== 'width'); on('rtl', S.c.rtl); on('strip', pref.strip);
  document.querySelectorAll('[data-cmxt="cover"]').forEach(b => { b.disabled = !pref.spread; });
}

/* what is shown at a time: a slot, one page or two. With two pages the cover is alone if asked, a double page (wider
   than tall) is alone, and a page left without a partner before one is alone */
const arOf = i => { const p = S.c.pages[i]; return p && p.w && p.h ? p.w / p.h : DEF_AR; };
const wide = i => arOf(i) > 1.05;
function slotsOf() {
  const n = S.c.pages.length, out = [];
  if (!pref.spread) { for (let i = 0; i < n; i++) out.push([i]); return out; }
  let i = 0;
  if (pref.cover && n) { out.push([0]); i = 1; }
  while (i < n) {
    if (wide(i) || i === n - 1 || wide(i + 1)) { out.push([i]); i++; } else { out.push([i, i + 1]); i += 2; }
  }
  return out;
}
const slotOf = page => { const k = S.slots.findIndex(s => s.includes(page)); return k < 0 ? 0 : k; };
const cur = () => S.slots[S.si] || [0];

/* object URLs: made when a page comes near, revoked when it goes away */
function urlOf(i) {
  const c = S.c;
  if (!c.url.has(i)) c.url.set(i, c.read(i).then(blob => { const u = URL.createObjectURL(blob); c.urls.push(u); return u; }));
  return c.url.get(i);
}
function prune() {
  const c = S.c, keep = new Set();
  for (let k = Math.max(0, S.si - KEEP_AROUND[0]); k <= Math.min(S.slots.length - 1, S.si + KEEP_AROUND[1]); k++) S.slots[k].forEach(i => keep.add(i));
  for (const [i, p] of [...c.url]) {
    if (keep.has(i)) continue;
    c.url.delete(i);
    p.then(u => { URL.revokeObjectURL(u); const at = c.urls.indexOf(u); if (at >= 0) c.urls.splice(at, 1); }, () => {});
  }
}
/* the pages after (and one before) are read and decoded ahead, so turning is instant; their sizes are learnt too */
function preload() {
  const c = S.c, mine = S;
  for (const k of [S.si + 1, S.si + 2, S.si - 1]) {
    for (const i of S.slots[k] || []) {
      urlOf(i).then(u => { if (S !== mine || c.pages[i].w) return; const im = new Image(); im.src = u; return im.decode().then(() => { if (S && S.c === c) learn(i, im.naturalWidth, im.naturalHeight); }); }).catch(() => {});  /* another comic may have come while it decoded: its page i is not this one */
    }
  }
}
/* a page's size, once known: a page found to be a double one changes the slots (the page you are on stays) */
function learn(i, w, h) {
  const p = S.c.pages[i]; if (!w || !h || (p.w === w && p.h === h)) return;
  const was = wide(i); p.w = w; p.h = h;
  if (pref.spread && was !== wide(i)) { const page = cur()[0]; S.slots = slotsOf(); S.si = slotOf(page); show(false); return; }
  fit();
}

function render(d, env) {
  const c = d.comic;
  if (S && S.c !== c) leave();
  else if (S && S.io) S.io.disconnect();  /* the same comic drawn again: the old strip's watcher goes */
  const saved = env.key ? (R.load('sr.books', {})[env.key] || null) : null;
  let back = false;
  if (c.at == null) { c.at = saved && saved.pg > 0 && saved.pg < c.pages.length ? saved.pg : 0; back = c.at > 0; }
  if (c.rtl == null) c.rtl = saved && typeof saved.rtl === 'boolean' ? saved.rtl : c.info.manga;
  const n = c.pages.length, i = c.info;
  const head = [i.series ? (i.number ? t('{series} #{number}', { series: i.series, number: i.number }) : i.series) : '', i.title].filter(Boolean).join(' · ');
  env.body.className = 'pages';
  env.body.innerHTML = `<div class="cmx${c.rtl ? ' rtl' : ''}">
    <div class="cmx-stage"><div class="cmx-row"></div>
      <div class="cmx-hit l" aria-hidden="true"></div><div class="cmx-hit r" aria-hidden="true"></div></div>
    <div class="cmx-strip"${pref.strip ? '' : ' hidden'}><div class="cmx-strip-in" role="list"></div></div>
    <div class="cmx-bar">
      <button class="tb" data-cmx="first" title="${t('First page (Home)')}" aria-label="${t('First page')}">${ICO.first}</button>
      <button class="tb" data-cmx="prev" title="${t('Previous page')}" aria-label="${t('Previous page')}">${R.ic('back')}</button>
      ${head || i.writer ? `<span class="cmx-ttl" title="${esc([head, i.writer].filter(Boolean).join(' · '))}">${head ? `<b>${esc(head)}</b>` : ''}${i.writer ? `<small>${esc(i.writer)}</small>` : ''}</span>` : ''}
      <input class="cmx-sl" type="range" min="1" max="${n}" step="1" value="1" aria-label="${t('Page')}"${n < 2 ? ' disabled' : ''}>
      <span class="cmx-n"></span>
      <button class="tb" data-cmx="next" title="${t('Next page')}" aria-label="${t('Next page')}">${R.ic('fwd')}</button>
      <button class="tb" data-cmx="last" title="${t('Last page (End)')}" aria-label="${t('Last page')}">${ICO.last}</button>
    </div></div>`;
  const root = env.body.firstElementChild;
  S = { d, c, env, root, stage: root.querySelector('.cmx-stage'), row: root.querySelector('.cmx-row'), strip: root.querySelector('.cmx-strip'), sl: root.querySelector('.cmx-sl'), num: root.querySelector('.cmx-n'), si: 0, slots: [], tok: 0, io: null };
  S.slots = slotsOf(); S.si = slotOf(c.at);
  wire();
  show(false);
  if (pref.strip) paintStrip();
  paintTools();
  if (back && !c.toasted) { c.toasted = true; R.toast(t("You're where you left off"), { sub: t('Page {n} of {total}', { n: R.num(c.at + 1), total: R.num(n) }), sound: false, action: t('To the beginning'), onAction: () => { if (S && S.c === c) go(0); } }); }
  const stats = [[R.num(n), n === 1 ? t('page') : t('pages')], [c.fmt, t('format'), c.fmt]];
  if (i.year && /^\d{4}$/.test(i.year)) stats.push([i.year, t('year'), i.year]);
  return { stats, toc: c.toc };
}
/* the comic leaves the desk (another one comes, or the reader closes): its pages let go */
function leave() {
  if (!S) return;
  if (S.io) S.io.disconnect();
  const c = S.c, all = [...c.url.values()]; c.url.clear();
  all.forEach(p => p.then(u => { URL.revokeObjectURL(u); const at = c.urls.indexOf(u); if (at >= 0) c.urls.splice(at, 1); }, () => {}));
  S = null;
}
function wire() {
  const { root, sl } = S;
  root.addEventListener('click', e => {
    const b = e.target.closest('[data-cmx]');
    if (b) { const a = b.dataset.cmx; if (a === 'first') go(0); else if (a === 'last') go(S.c.pages.length - 1); else step(a === 'next' ? 1 : -1); return; }
    const h = e.target.closest('.cmx-hit');
    if (h) { const left = h.classList.contains('l'); step(left !== S.c.rtl ? -1 : 1); return; }
    const th = e.target.closest('[data-cmxp]'); if (th) go(+th.dataset.cmxp);
  });
  /* the slider shows where it would land while dragged; letting go turns there */
  sl.addEventListener('input', () => { S.num.textContent = label(+sl.value - 1); });
  sl.addEventListener('change', () => go(+sl.value - 1));
}
const label = page => { const s = S.slots[slotOf(page)] || [page], n = S.c.pages.length; return s.length > 1 ? t('{from}–{to} of {total}', { from: R.num(s[0] + 1), to: R.num(s[1] + 1), total: R.num(n) }) : t('{n} of {total}', { n: R.num(s[0] + 1), total: R.num(n) }); };

/* the slot on the desk: its pages sized by the fit and the zoom; the next ones read ahead */
function show(animate, dir = 0) {
  const c = S.c, s = cur(), tok = ++S.tok, mine = S;
  c.at = s[0];
  const order = c.rtl ? [...s].reverse() : s;
  S.row.innerHTML = order.map((i, k) => `<figure class="cmx-pg${s.length > 1 ? (k ? ' gr' : ' gl') : ''}" data-i="${i}"><img alt="${esc(t('Page {n}', { n: i + 1 }))}" draggable="false" decoding="async"></figure>`).join('');
  fit();
  for (const fig of S.row.children) {
    const i = +fig.dataset.i, img = fig.firstElementChild;
    urlOf(i).then(u => {
      if (S !== mine || tok !== S.tok) return;
      img.addEventListener('load', () => { fig.classList.add('ok'); if (S === mine) learn(i, img.naturalWidth, img.naturalHeight); }, { once: true });
      img.addEventListener('error', () => fig.classList.add('bad'), { once: true });
      img.src = u;
    }, () => fig.classList.add('bad'));
  }
  if (animate && dir) R.anim(S.row, [{ opacity: .3, transform: `translate3d(${dir * (c.rtl ? -22 : 22)}px,0,0)` }, { opacity: 1, transform: 'none' }], { d: 300, e: R.EASE.out, clear: true });
  S.sl.value = String(s[0] + 1); S.sl.dir = c.rtl ? 'rtl' : 'ltr';
  S.num.textContent = label(s[0]);
  S.root.querySelector('[data-cmx="prev"]').disabled = S.root.querySelector('[data-cmx="first"]').disabled = S.si === 0;
  S.root.querySelector('[data-cmx="next"]').disabled = S.root.querySelector('[data-cmx="last"]').disabled = S.si === S.slots.length - 1;
  markStrip();
  prune(); preload(); savePlace();
  /* the reader's progress bar and outline follow (app.js asks progress() and tocAt() when the sheet "scrolls") */
  S.env.scroll.scrollTop = 0;
  S.env.scroll.dispatchEvent(new Event('scroll'));
}
function go(page, animate = true) {
  if (!S) return;
  const n = S.c.pages.length; page = Math.max(0, Math.min(n - 1, page | 0));
  const k = slotOf(page);
  if (k === S.si) { S.num.textContent = label(cur()[0]); S.sl.value = String(cur()[0] + 1); return; }
  const dir = Math.sign(k - S.si); S.si = k;
  R.sound('focus_move'); show(animate, dir);
}
function step(d) {
  if (!S) return;
  const k = S.si + d;
  if (k < 0 || k >= S.slots.length) { R.sound('unavailable'); return; }
  S.si = k; R.sound('focus_move'); show(true, d);
}
/* sizes: the room on the desk (inside its padding, above the page bar); fit to the height keeps the slot whole in
   the window (never wider than it), fit to the width fills the width and scrolls; the zoom multiplies either */
function fit() {
  if (!S) return;
  const { scroll } = S.env, desk = scroll.firstElementChild, cs = getComputedStyle(desk);
  const padX = (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0), padY = (parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.paddingBottom) || 0);
  const barH = S.root.querySelector('.cmx-bar').offsetHeight + 14;
  const W = Math.max(200, scroll.clientWidth - padX), H = Math.max(200, scroll.clientHeight - padY - barH);
  const s = cur(), sum = s.reduce((a, i) => a + arOf(i), 0), z = S.env.zoom ? S.env.zoom() : 1;
  const h = Math.max(80, (pref.fit === 'width' ? W / sum : Math.min(H, W / sum)) * z);
  for (const fig of S.row.children) { const i = +fig.dataset.i; fig.style.width = `${Math.round(h * arOf(i))}px`; fig.style.height = `${Math.round(h)}px`; }
  S.root.style.setProperty('--cw', `${W}px`); S.root.style.setProperty('--ch', `${H}px`);
}
/* where you are, kept with the books' places (the newest 60) */
let saveT = 0;
function savePlace() {
  const { env, c } = S; if (!env.key) return;
  clearTimeout(saveT);
  saveT = setTimeout(() => {
    const all = R.load('sr.books', {}); all[env.key] = { p: +progressOf(c).toFixed(4), pg: c.at, rtl: c.rtl, t: Date.now() };
    Object.keys(all).sort((a, b) => all[b].t - all[a].t).slice(60).forEach(k => delete all[k]);
    R.save('sr.books', all);
  }, 300);
}
const progressOf = c => c.pages.length < 2 ? 1 : Math.min(1, (S && S.c === c ? cur()[cur().length - 1] : c.at) / (c.pages.length - 1));

/* ---------- the strip of thumbnails: drawn small as they scroll into view, two at a time ---------- */
function paintStrip() {
  const box = S.strip.firstElementChild, c = S.c;
  box.innerHTML = c.pages.map((p, i) => `<button class="cmx-th" data-cmxp="${i}" role="listitem" title="${esc(t('Page {n}', { n: i + 1 }))} · ${esc(p.name)}"><canvas width="1" height="1"></canvas><small>${i + 1}</small></button>`).join('');
  box.dir = c.rtl ? 'rtl' : 'ltr';
  if (S.io) S.io.disconnect();
  /* a thumbnail is drawn when it comes near and let go when it is far (a long comic would otherwise keep every one it
     was scrolled past); one asked for and passed by before its turn is not drawn */
  const queue = [], near = new Set(), within = new Set(), mine = S; let busy = 0;
  /* it keeps the width it had, so the strip doesn't move under you */
  const release = el => { const cv = el.firstElementChild; cv.style.width = `${cv.offsetWidth}px`; cv.width = cv.height = 1; delete el.dataset.st; };
  const pump = () => {
    while (busy < 2 && queue.length) {
      const el = queue.shift();
      if (!near.has(el)) { delete el.dataset.st; continue; }
      busy++;
      /* (scrolled far off while it was drawn: let go at once, as no later notice would come for it) */
      thumb(+el.dataset.cmxp, el.firstElementChild).finally(() => { if (el.dataset.st === 'q') { el.dataset.st = 'ok'; if (S === mine && !within.has(el)) release(el); } busy--; if (S === mine) pump(); });
    }
  };
  const io = new IntersectionObserver(es => {
    for (const e of es) { if (e.isIntersecting) { near.add(e.target); if (!e.target.dataset.st) { e.target.dataset.st = 'q'; queue.push(e.target); } } else near.delete(e.target); }
    pump();
  }, { root: S.strip, rootMargin: '0px 300px' });
  const far = new IntersectionObserver(es => {
    for (const e of es) { if (e.isIntersecting) within.add(e.target); else { within.delete(e.target); if (e.target.dataset.st === 'ok') release(e.target); } }
  }, { root: S.strip, rootMargin: '0px 3000px' });
  box.querySelectorAll('.cmx-th').forEach(el => { io.observe(el); far.observe(el); });
  S.io = { disconnect: () => { io.disconnect(); far.disconnect(); near.clear(); within.clear(); queue.length = 0; } };
  markStrip(true);
}
async function thumb(i, cv) {
  if (!S) return;
  const c = S.c; let blob; try { blob = await c.read(i); } catch { return; }
  let img = null;
  try { img = await createImageBitmap(blob, { resizeHeight: 168, resizeQuality: 'medium' }); }
  catch {
    /* SVG pages: drawn from an <img> instead */
    const u = URL.createObjectURL(blob);
    try { const im = new Image(); im.src = u; await im.decode(); const k = 168 / (im.naturalHeight || 168); const cv2 = new OffscreenCanvas(Math.max(1, Math.round((im.naturalWidth || 112) * k)), 168); cv2.getContext('2d').drawImage(im, 0, 0, cv2.width, cv2.height); img = cv2.transferToImageBitmap(); }
    catch { img = null; } finally { URL.revokeObjectURL(u); }
  }
  if (!img) return;
  if (!cv.parentElement) { img.close(); return; }  /* the strip was drawn again (or closed) while it was decoded */
  cv.width = img.width; cv.height = img.height; cv.style.width = ''; cv.getContext('2d').drawImage(img, 0, 0); img.close();
  cv.parentElement.classList.add('ok');
}
function markStrip(jump) {
  if (!S || S.strip.hidden) return;
  const s = cur();
  let first = null;
  S.strip.querySelectorAll('.cmx-th').forEach(b => { const y = s.includes(+b.dataset.cmxp); b.classList.toggle('on', y); if (y) { b.setAttribute('aria-current', 'page'); if (!first) first = b; } else b.removeAttribute('aria-current'); });
  if (first) first.scrollIntoView({ block: 'nearest', inline: 'center', behavior: jump ? 'auto' : 'smooth' });
}

/* ---------- the tools, the keyboard and the outline ---------- */
document.addEventListener('click', e => {
  const b = e.target.closest('[data-cmxt]'); if (!b || !S) return;
  const a = b.dataset.cmxt, page = cur()[0];
  if (a === 'spread') { pref.spread = !pref.spread; R.sound(pref.spread ? 'toggle_on' : 'toggle_off'); }
  else if (a === 'cover') { if (!pref.spread) return; pref.cover = !pref.cover; R.sound(pref.cover ? 'toggle_on' : 'toggle_off'); }
  else if (a.startsWith('fit:')) { pref.fit = a.slice(4); R.sound('tab_switch'); }
  else if (a === 'rtl') { S.c.rtl = !S.c.rtl; S.root.classList.toggle('rtl', S.c.rtl); if (!S.strip.hidden) S.strip.firstElementChild.dir = S.c.rtl ? 'rtl' : 'ltr'; R.sound(S.c.rtl ? 'toggle_on' : 'toggle_off'); }
  else if (a === 'strip') { pref.strip = !pref.strip; S.strip.hidden = !pref.strip; if (pref.strip) paintStrip(); else if (S.io) S.io.disconnect(); R.sound(pref.strip ? 'panel_open' : 'panel_close'); }
  keepPref();
  S.slots = slotsOf(); S.si = slotOf(page);
  show(false); paintTools();
});
const typing = e => e.target.closest && e.target.closest('input:not(.cmx-sl),textarea,select,[contenteditable]');
addEventListener('keydown', e => {
  if (!live() || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || typing(e)) return;
  if (document.querySelector('.overlay.on, #ctx:not([hidden]), .fmenu-o.on') || (R.settingsOpen && R.settingsOpen())) return;
  const k = e.key, rtl = S.c.rtl, sc = S.env.scroll;
  if ((k === ' ' || k === 'Enter') && e.target.closest('button, a, [role=button]')) return;   /* Space presses a focused button */
  const more = sc.scrollHeight - sc.clientHeight - sc.scrollTop > 2, less = sc.scrollTop > 2;
  if (k === 'ArrowRight') step(rtl ? -1 : 1);
  else if (k === 'ArrowLeft') step(rtl ? 1 : -1);
  else if (k === 'PageDown') step(1);
  else if (k === 'PageUp') step(-1);
  else if (k === 'Home') go(0);
  else if (k === 'End') go(S.c.pages.length - 1);
  else if (k === ' ') {
    /* Space reads on: down the page while there is more of it (fit to width), then the next one */
    if (!e.shiftKey && more) sc.scrollBy({ top: sc.clientHeight * .85, behavior: 'smooth' });
    else if (e.shiftKey && less) sc.scrollBy({ top: -sc.clientHeight * .85, behavior: 'smooth' });
    else step(e.shiftKey ? -1 : 1);
  } else return;
  e.preventDefault();
});
/* a bookmark of ComicInfo.xml in the outline turns to its page */
document.addEventListener('click', e => {
  const a = e.target.closest('#toc a[data-h^="cmx-p"]'); if (!a || !S) return;
  go(+a.dataset.h.slice(5));
});
const tocAt = () => { if (!S) return null; const last = cur()[cur().length - 1]; let id = null; for (const m of S.c.toc) if (+m.id.slice(5) <= last) id = m.id; return id; };

/* ---------- the preview's sample: a short comic without words, painted here (SVG pages) ---------- */
function sample() {
  const W = 800, H = 1200;
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const stars = (w, h, n, top = 1) => Array.from({ length: n }, () => `<circle cx="${(rnd() * w).toFixed(1)}" cy="${(rnd() * h * top).toFixed(1)}" r="${(rnd() * 2.2 + .6).toFixed(1)}" fill="#fff" opacity="${(rnd() * .6 + .35).toFixed(2)}"/>`).join('');
  const star = (x, y, r, fill = '#FFE9A8') => { const p = Array.from({ length: 10 }, (_, k) => { const a = -Math.PI / 2 + k * Math.PI / 5, rr = k % 2 ? r * .42 : r; return `${(x + rr * Math.cos(a)).toFixed(1)},${(y + rr * Math.sin(a)).toFixed(1)}`; }).join(' '); return `<circle cx="${x}" cy="${y}" r="${r * 2.4}" fill="url(#glow)"/><polygon points="${p}" fill="${fill}" stroke="#1A1424" stroke-width="${Math.max(2, r / 9)}" stroke-linejoin="round"/>`; };
  const sea = (w, y, h, a = '#173A63', b = '#0B1A33') => `<rect y="${y}" width="${w}" height="${h - y}" fill="url(#sea)"/>${Array.from({ length: 7 }, (_, k) => `<path d="M${-40 + (k % 2) * 60} ${y + 18 + k * 26} q 40 -10 80 0 t 80 0 t 80 0 t 80 0 t 80 0 t 80 0 t 80 0 t 80 0 t 80 0 t 80 0 t 80 0 t 80 0 t 80 0 t 80 0 t 80 0 t 80 0 t 80 0 t 80 0 t 80 0 t 80 0 t 80 0" fill="none" stroke="#9ED6FF" stroke-opacity="${(.28 - k * .03).toFixed(2)}" stroke-width="3"/>`).join('')}<defs><linearGradient id="sea" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs>`;
  const tower = (x, base, s, lit = true) => `<g transform="translate(${x} ${base}) scale(${s})" stroke="#1A1424" stroke-width="5" stroke-linejoin="round">
    ${lit ? '<polygon points="0,-300 900,-420 900,-180" fill="#FFE9A8" opacity=".32" stroke="none"/>' : ''}
    <polygon points="-44,0 44,0 30,-240 -30,-240" fill="#F3EEE6"/><polygon points="-40,-60 40,-60 37,-110 -37,-110" fill="#FF7A66"/><polygon points="-35,-160 35,-160 32,-205 -32,-205" fill="#FF7A66"/>
    <rect x="-42" y="-252" width="84" height="14" rx="3" fill="#2B2340"/><rect x="-26" y="-300" width="52" height="48" rx="6" fill="${lit ? '#FFE9A8' : '#3C4A6E'}"/><path d="M-34 -300 L0 -334 L34 -300Z" fill="#2B2340"/>
    <rect x="-10" y="-40" width="20" height="40" rx="9" fill="#2B2340"/></g>`;
  const boat = (x, y, s) => `<g transform="translate(${x} ${y}) scale(${s})" stroke="#1A1424" stroke-width="5" stroke-linejoin="round"><path d="M-70 0 H70 L50 28 H-50Z" fill="#2B2340"/><path d="M0 -6 V-120 L58 -14Z" fill="#F3EEE6"/><path d="M-6 -10 V-90 L-46 -14Z" fill="#FF7A66"/></g>`;
  const person = (x, y, s, c = '#2B2340') => `<g transform="translate(${x} ${y}) scale(${s})" stroke="#1A1424" stroke-width="5"><circle cx="0" cy="-118" r="24" fill="${c}"/><path d="M-30 0 V-62 q0 -32 30 -32 q30 0 30 32 V0Z" fill="${c}"/></g>`;
  const bubble = (x, y, w, h, text, tx, ty, size = 64) => `<g stroke="#1A1424" stroke-width="5" stroke-linejoin="round"><path d="M${x + w * .35} ${y + h * .45} L${tx} ${ty} L${x + w * .62} ${y + h * .5}Z" fill="#fff"/><ellipse cx="${x + w / 2}" cy="${y + h / 2}" rx="${w / 2}" ry="${h / 2}" fill="#fff"/><path d="M${x + w * .38} ${y + h * .62} L${x + w * .62} ${y + h * .62}" stroke="#fff" stroke-width="12"/></g><text x="${x + w / 2}" y="${y + h / 2 + size * .36}" text-anchor="middle" font-family="'Segoe UI Black','Arial Black',Impact,sans-serif" font-size="${size}" fill="#1A1424">${text}</text>`;
  const sky = (id, a, b, c) => `<defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${a}"/><stop offset=".62" stop-color="${b}"/><stop offset="1" stop-color="${c}"/></linearGradient></defs>`;
  const panel = (x, y, w, h, inner, bg = '#0B1430') => `<svg x="${x}" y="${y}" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><rect width="${w}" height="${h}" fill="${bg}"/>${inner}</svg><rect x="${x}" y="${y}" width="${w}" height="${h}" fill="none" stroke="#1A1424" stroke-width="7"/>`;
  const page = (w, h, inner) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><defs><radialGradient id="glow"><stop offset="0" stop-color="#FFE9A8" stop-opacity=".75"/><stop offset="1" stop-color="#FFE9A8" stop-opacity="0"/></radialGradient></defs><rect width="${w}" height="${h}" fill="#FBF7F0"/>${inner}</svg>`;
  const G = 26;   /* the gutter */
  const cover = page(W, H, `${sky('s0', '#0B1430', '#283A78', '#FF8D6E')}<rect width="${W}" height="${H}" fill="url(#s0)"/>${stars(W, H, 110, .7)}${star(590, 330, 92)}${sea(W, 930, H)}${tower(210, 940, 1.45)}${boat(620, 1010, .9)}
    <rect x="0" y="0" width="${W}" height="190" fill="#0B1430" opacity=".55"/><text x="${W / 2}" y="132" text-anchor="middle" font-family="'Segoe UI Black','Arial Black',Impact,sans-serif" font-size="96" textLength="700" lengthAdjust="spacingAndGlyphs" fill="#FBF7F0" stroke="#1A1424" stroke-width="5" paint-order="stroke">STAR HARBOR</text>
    <circle cx="700" cy="250" r="56" fill="#FF7A66" stroke="#1A1424" stroke-width="6"/><text x="700" y="274" text-anchor="middle" font-family="'Segoe UI Black','Arial Black',Impact,sans-serif" font-size="62" fill="#FBF7F0">1</text>
    <text x="${W / 2}" y="${H - 34}" text-anchor="middle" font-family="'Segoe UI',sans-serif" font-weight="700" font-size="26" letter-spacing="8" fill="#FBF7F0" opacity=".8">STELLARVISOR</text>`);
  const p2 = page(W, H, `${sky('s1', '#3B2E5A', '#FF7A66', '#F4C26B')}
    ${panel(G, G, W - 2 * G, 470, `<rect width="800" height="470" fill="url(#s1)"/>${sea(800, 330, 470, '#2F4E7E', '#152B4E')}${tower(600, 340, .62, false)}${boat(200, 360, .55)}${boat(330, 372, .38)}<circle cx="140" cy="120" r="62" fill="#FFE2B0" opacity=".9"/>`)}
    ${panel(G, 470 + 2 * G, (W - 3 * G) / 2, H - 470 - 3 * G, `<rect width="400" height="700" fill="#2B2340"/><rect x="70" y="120" width="230" height="330" rx="20" fill="#FFE9A8" stroke="#1A1424" stroke-width="6"/><path d="M185 120 V450 M70 285 H300" stroke="#1A1424" stroke-width="8"/>${person(150, 450, 1.05, '#3C4A6E')}<circle cx="250" cy="210" r="26" fill="#fff" opacity=".9"/>`)}
    ${panel((W + G) / 2, 470 + 2 * G, (W - 3 * G) / 2, H - 470 - 3 * G, `<rect width="400" height="700" fill="#0B1430"/>${stars(400, 700, 40)}${star(250, 300, 34)}${bubble(30, 470, 200, 150, '?', -10, 640)}`)}`);
  const quad = (k, on) => `<rect width="400" height="560" fill="${on ? '#16224A' : '#0B1020'}"/>${stars(400, 560, 26)}${tower(110, 560, .9, on)}${star(300, 150, on ? 40 : 26, on ? '#FFE9A8' : '#5B6A8E')}${k === 2 ? bubble(190, 250, 170, 130, '!', 140, 420, 80) : ''}`;
  const p3 = page(W, H, `${panel(G, G, (W - 3 * G) / 2, (H - 3 * G) / 2, quad(0, true))}${panel((W + G) / 2, G, (W - 3 * G) / 2, (H - 3 * G) / 2, quad(1, false))}
    ${panel(G, (H + G) / 2, (W - 3 * G) / 2, (H - 3 * G) / 2, quad(2, true))}${panel((W + G) / 2, (H + G) / 2, (W - 3 * G) / 2, (H - 3 * G) / 2, `<rect width="400" height="560" fill="#2B2340"/><rect x="70" y="150" width="250" height="300" rx="10" fill="#FBF7F0" stroke="#1A1424" stroke-width="6" transform="rotate(-6 195 300)"/>${Array.from({ length: 6 }, (_, k) => `<path d="M${105 + (k % 2) * 10} ${210 + k * 38} h${150 - (k % 3) * 30}" stroke="#3C4A6E" stroke-width="10" stroke-linecap="round" stroke-dasharray="${k % 2 ? '30 16' : '60 14 10 14'}" transform="rotate(-6 195 300)"/>`).join('')}${star(300, 120, 22)}`)}`);
  const SW = 1600;
  const spread = page(SW, H, `${sky('s2', '#050A1C', '#1D2B55', '#3B2E5A')}${panel(G, G, SW - 2 * G, H - 2 * G, `<rect width="1600" height="1200" fill="url(#s2)"/>${stars(1600, 1200, 260, .75)}<path d="M330 640 L1600 120 L1600 420Z" fill="#FFE9A8" opacity=".18"/>${star(1150, 330, 140)}${sea(1600, 860, 1200, '#1D3560', '#0B1A33')}${tower(330, 880, 1.25)}${boat(1180, 960, .8)}
    <rect x="1220" y="1040" width="300" height="90" rx="8" fill="#FBF7F0" stroke="#1A1424" stroke-width="6"/><text x="1370" y="1102" text-anchor="middle" font-family="'Segoe UI Black','Arial Black',Impact,sans-serif" font-size="52" fill="#1A1424">★ ★ ★</text>`)}`);
  const p6 = page(W, H, `${panel(G, G, W - 2 * G, 360, `<rect width="800" height="360" fill="#8D9AB5"/>${boat(400, 250, 1)}<rect width="800" height="360" fill="#DDE3EE" opacity=".55"/>${sea(800, 280, 360, '#56688F', '#3C4A6E')}`)}
    ${panel(G, 360 + 2 * G, W - 2 * G, 380, `<rect width="800" height="380" fill="#FFE2B0"/><rect y="300" width="800" height="80" fill="#6B4E3D"/>${person(270, 310, 1.2, '#3C4A6E')}${person(520, 310, 1.2, '#FF7A66')}${bubble(60, 30, 190, 130, '★', 230, 170)}${bubble(560, 30, 190, 130, '★', 540, 170)}`)}
    ${panel(G, 740 + 3 * G, W - 2 * G, H - 740 - 4 * G, `<rect width="800" height="380" fill="#2B2340"/>${Array.from({ length: 7 }, (_, k) => `<rect x="${130 + k * 80}" y="${300 - k * 40}" width="90" height="16" rx="4" fill="#F3EEE6" stroke="#1A1424" stroke-width="4"/>`).join('')}${person(300, 228, .7, '#3C4A6E')}${person(390, 188, .7, '#FF7A66')}<circle cx="700" cy="60" r="40" fill="#FFE9A8" opacity=".8"/>`)}`);
  const p7 = page(W, H, `${sky('s3', '#0B1430', '#283A78', '#3B2E5A')}${panel(G, G, W - 2 * G, H - 2 * G, `<rect width="800" height="1200" fill="url(#s3)"/>${stars(800, 1200, 120, .7)}<path d="M400 560 L-40 220 L-40 420Z M400 560 L840 260 L840 470Z" fill="#FFE9A8" opacity=".25"/>${star(400, 250, 120)}${sea(800, 940, 1200)}${tower(400, 960, 1.35)}${person(372, 545, .32, '#3C4A6E')}${person(428, 545, .32, '#FF7A66')}`)}`);
  const info = '<?xml version="1.0" encoding="utf-8"?><ComicInfo><Title>The Keeper and the Star</Title><Series>Star Harbor</Series><Number>1</Number><Writer>StellarVisor</Writer><Year>2026</Year><Manga>No</Manga><Pages><Page Image="0" Type="FrontCover" Bookmark="Star Harbor #1"/><Page Image="1" Bookmark="Dusk"/><Page Image="3" Bookmark="The star"/><Page Image="4" Bookmark="Morning"/></Pages></ComicInfo>';
  return R.zip.make([['ComicInfo.xml', info], ['Star Harbor 01/page1.svg', cover], ['Star Harbor 01/page2.svg', p2], ['Star Harbor 01/page3.svg', p3], ['Star Harbor 01/page4-5.svg', spread], ['Star Harbor 01/page10.svg', p7], ['Star Harbor 01/page6.svg', p6], ['__MACOSX/Star Harbor 01/._page1.svg', 'x']]);
}

R.comic = { open, render, bar, fit: () => { if (live()) fit(); }, close: leave, progress: () => (S ? progressOf(S.c) : 0), tocAt, sample, natural, isPage };
})();
