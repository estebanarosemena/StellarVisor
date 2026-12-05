/* StellarVisor · the shell. One frame on every screen: the left panel (#side), the content on the right (#views), the
   dock below. Views: Home (the explorer), the module store, the reader (a document on a sheet). Focus mode: the window
   a file opens in from the system (right click > Open with StellarVisor): only the document and a minimal rail.
   In the app the files are real (R.native, js/native.js); in a plain browser the preview uses a sample disk. */
'use strict';
(() => {
const { $, $$, esc, ic, fic, anim, assemble, EASE, sound, toast, t } = R;
const N = R.native, NATIVE = !!N;
const norm = s => String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const safeDecode = s => { try { return decodeURIComponent(s); } catch { return s; } };
/* the engine's error codes, said in words (bad_id, incomplete, bad_file: a Community viewer it won't install,
   src-tauri/src/community.rs; they reached the toast as the bare code) */
const ERRS = { not_allowed: t('StellarVisor only saves where you choose or in what you opened.'), read_only: t('The file is read-only.'), too_big: t('The file is too large.'), bad_path: t('The path is not valid.'),
  bad_id: t("The viewer's ID in the catalog isn't valid."), incomplete: t('The viewer is missing some of its files.'), bad_file: t('One of the viewer\'s files isn\'t allowed or is too large.') };
const errText = e => { const m = (typeof e === 'string' ? e : e && e.message) || t('Unknown error'); return Object.hasOwn(ERRS, m) ? ERRS[m] : m; };
/* a part of the page an optional script draws (the PDF's tools, the photo's privacy button...): a script that did not
   load (a request lost on a busy PC) leaves its part out, and the app still starts (its whole page stopped at the first
   missing one, files no longer opened and the window stayed on the start screen) */
const part = (mod, fn, ...a) => { const M = R[mod]; if (!M || typeof M[fn] !== 'function') return ''; try { return M[fn](...a); } catch (e) { console.error(e); return ''; } };
/* the sky's warp (js/stars.js), pushed at each change of view: without the sky, a stand-in nothing reads */
if (!R.warp) R.warp = { t: 0 };

/* the modules that come with this version (the rest of the store is coming) */
const inst = R.BUILTIN;
const includedMB = () => R.MODS.filter(m => inst.has(m.id)).reduce((s, m) => s + m.size, 0);

/* ---------- static icons ---------- */
$('#openBtn').innerHTML = `${ic('open')}${t('Open file')}`;
$('#newBtn').innerHTML = `${ic('plus')}${t('New document')}`;
$('#folderBtn').innerHTML = `${ic('folder')}${t('Open folder')}`;
$('#hmDrop').innerHTML = `<span class="hd-ic">${ic('down')}</span><b>${t('Drop a file here')}</b><small>${t('or click to choose one. Markdown, Word, PDF, EPUB, tables, images, code and more.')}</small>`;
$('#sideBtn').innerHTML = ic('panel');
$('#pinAdd').innerHTML = ic('plus');
[['new', 'plus'], ['pick', 'folder'], ['up', 'up'], ['fold', 'fold']].forEach(([k, i]) => { $(`[data-tr="${k}"]`).innerHTML = ic(i); });
$('#exBack').innerHTML = ic('back'); $('#exFwd').innerHTML = ic('fwd'); $('#exUp').innerHTML = ic('up'); $('#exRe').innerHTML = ic('refresh');
$('#exFind').insertAdjacentHTML('afterbegin', ic('search'));
$('#stQ').parentElement.insertAdjacentHTML('afterbegin', ic('search'));
$('#exView').insertAdjacentHTML('beforeend', `<button data-v="grid" aria-label="${t('Grid')}" title="${t('Grid')}">${ic('grid')}</button><button data-v="list" aria-label="${t('List')}" title="${t('List')}">${ic('list')}</button>`);
$('#mdFocusBtn').innerHTML = ic('expand'); $('#mdClose').innerHTML = ic('x');
$('#dropIc').innerHTML = ic('down');
const paintSound = () => { const b = $('#sndBtn'), tip = R.settings.sounds ? t('Mute sounds') : t('Turn on sounds'); b.innerHTML = ic(R.settings.sounds ? 'soundOn' : 'soundOff'); b.title = tip; b.setAttribute('aria-label', tip); };
paintSound();

/* ---------- segmented controls: the sliding indicator ---------- */
function placeInd(box, instant) {
  if (!box) return;
  const ind = $(':scope > .ind', box), on = $(':scope > button.on', box); if (!ind || !on || !on.offsetWidth) return;
  if (instant) ind.style.transition = 'none';
  ind.style.width = `${on.offsetWidth}px`;
  ind.style.transform = `translateX(${on.offsetLeft - 3}px)`;
  if (instant) { void ind.offsetWidth; ind.style.transition = ''; }
}
const layoutInds = instant => $$('.view.is-on .seg').forEach(b => placeInd(b, instant));
function setOn(box, btn) { $$(':scope > button', box).forEach(b => b.classList.toggle('on', b === btn)); placeInd(box); }
addEventListener('resize', () => { layoutInds(true); markSnav(true); });

/* ================= files: the sample disk in the preview, the real one in the app ================= */
const FS = { map: new Map(), places: null, after: 0 };
const baseName = p => { const t = p.replace(/[\\/]+$/, ''); const i = Math.max(t.lastIndexOf('\\'), t.lastIndexOf('/')); return (i < 0 ? t : t.slice(i + 1)) || t || p; };
const parentPath = p => {
  const t = p.replace(/[\\/]+$/, ''); const i = Math.max(t.lastIndexOf('\\'), t.lastIndexOf('/'));
  if (i < 0) return null;
  let pp = t.slice(0, i); if (/^[A-Za-z]:$/.test(pp)) pp += '\\'; if (!pp) pp = '/';
  return pp === p ? null : pp;
};
/* one node per path; its parent is made (not listed) on the way up, so a file opened directly still has a path */
function fsNode(e) {
  let n = FS.map.get(e.path);
  if (!n) { n = { id: e.path, path: e.path, real: true, children: null }; FS.map.set(e.path, n); }
  const nm = typeof e.name === 'string' ? e.name : '';  /* a saved name that isn't text (a broken recent list) */
  if (nm || !n.name) n.name = nm || baseName(e.path);
  n.dir = !!e.dir;
  if (e.modified && Number.isFinite(+e.modified)) { n.mtime = +e.modified; n.ago = R.ago(n.mtime); }
  if (!n.dir && e.size != null && Number.isFinite(+e.size)) { n.bytes = +e.size; n.size = R.bytes(n.bytes); }
  /* its folder, made again when the one it hung from was let go by trimFS (a file found again later went on pointing
     at the copy let go: two nodes for one folder, the tree rooted in one the map no longer knew) */
  if (n.parent === undefined || (n.parent && FS.map.get(n.parent.path) !== n.parent)) { const pp = parentPath(e.path); n.parent = pp ? fsNode({ path: pp, dir: true }) : null; }
  return n;
}
async function loadDir(n, force) {
  if (!NATIVE || !n.real) return n;
  if (n.children && !force && Date.now() - (n.loaded || 0) < 4000) return n;
  const list = await N.list(n.path);
  n.children = list.map(e => { const c = fsNode(e); c.parent = n; return c; });
  n.loaded = Date.now();
  trimFS(n);
  return n;
}
/* every file of every folder listed since the start stayed known (a morning of browsing big folders kept hundreds of
   thousands): past FS_MAX, the listings of the folders read longest ago are let go, down to three quarters. Never what is
   in use: the folders on screen and in the history, the tree's, the open documents, places, drives, pinned and recent
   files, the search results, with every folder above them (a list on screen finds its files by path when clicked).
   Nor the folder just read (`just`): it is about to be shown, and a big one (tens of thousands of files) was let go by
   its own listing, or the next folder read let it go, and showed as empty */
const FS_MAX = 50000;
function trimFS(just) {
  /* a pass that could not get under the bound (all of it in use) is not run again at every folder read (~30 ms each with
     100 000 files held), only once the map has grown by another tenth of the bound */
  if (FS.map.size <= Math.max(FS_MAX, FS.after + FS_MAX / 10)) return;
  const keep = new Set();
  const hold = n => { for (let x = n; x && !keep.has(x); x = x.parent) keep.add(x); };
  [just, ex.cur, ...ex.back, ...ex.fwd, ...(ex.results || []), tr.root, md.doc && md.doc.node, ...opened.map(e => e.node), ...[...drafts.values()].map(d => d.doc && d.doc.node),
    ...PLACES.map(p => p.n), ...DRIVES.map(d => d.n)].forEach(hold);
  for (const k of tr.open) hold(FS.map.get(k));
  for (const r of recentList()) hold(FS.map.get(r.path));
  const pins = R.load('sr.pins', null); if (Array.isArray(pins)) for (const p of pins) if (p && typeof p.path === 'string') hold(FS.map.get(p.path));
  const old = [...FS.map.values()].filter(d => d.children && !keep.has(d)).sort((a, b) => (a.loaded || 0) - (b.loaded || 0));
  for (const d of old) {
    if (FS.map.size <= FS_MAX * .75) break;
    for (const c of d.children) if (!keep.has(c) && !c.children) FS.map.delete(c.path);
    d.children = null; d.loaded = 0; d.trSorted = d.trOf = null;
  }
  FS.after = FS.map.size;
}
const nodeOf = id => (NATIVE ? FS.map.get(id) : R.nodeById(id));
const isRoot = n => n.real && !n.parent;
const dispName = n => isRoot(n) ? (DRIVES.find(d => d.n === n) || {}).label || n.name : n.name;
const where = n => !n ? '' : n.real ? (n.parent ? n.parent.path : '') : R.pathOf(n).slice(1, -1).map(x => x.name).join(' › ');

/* ---------- recent files ---------- */
function recents() {
  if (!NATIVE) return R.RECENT.map(([name, when]) => ({ n: R.nodeByName(name), when }));
  /* a file already listed keeps what its folder said: the size and date saved when it was opened were written over them
     at every paint of Home (a photo changed by another program since showed its old thumbnail, the explorer its old
     size and date; a path that is a folder now was made a file again) */
  return recentList().map(r => { const k = FS.map.get(r.path); return { n: k && (k.mtime || k.dir) ? k : fsNode({ path: r.path, name: r.name, size: r.size, modified: r.mtime }), when: R.ago(r.at) }; });
}
/* a path as the system compares it: Windows' (a drive letter, a network share) ignore letter case, so a file renamed
   only in its case is one file (it was listed twice in the recent list, and pinned twice) */
const pathKey = p => /^([A-Za-z]:|\\)/.test(p) ? p.toLowerCase() : p;
/* what is saved, as far as it can be read (a list that is not one, or an entry without its path, stopped the start),
   each file once (a list saved before the case was ignored may name one twice) */
const recentList = () => {
  const l = R.load('sr.recent', []), seen = new Set();
  return Array.isArray(l) ? l.filter(r => { if (!r || typeof r.path !== 'string' || !r.path) return false; const k = pathKey(r.path); if (seen.has(k)) return false; seen.add(k); return true; }) : [];
};
function addRecent(n) {
  if (!NATIVE || !n || !n.real) return;
  const k = pathKey(n.path), list = recentList().filter(r => pathKey(r.path) !== k);
  list.unshift({ path: n.path, name: n.name, at: Date.now(), size: n.bytes || 0, mtime: n.mtime || 0 });
  R.save('sr.recent', list.slice(0, 16)); paintRecents();
}
function dropRecent(path) { if (!NATIVE) return; const k = pathKey(path); R.save('sr.recent', recentList().filter(r => pathKey(r.path) !== k)); paintRecents(); }

/* ---------- places and drives ---------- */
let PLACES = [], DRIVES = [];
async function initPlaces() {
  if (!NATIVE) {
    /* key: the place itself (its icon, the start folder); the sample disk keeps its own names */
    PLACES = [['Desktop', 'desktop', t('Desktop')], ['Documents', 'documents', t('Documents')], ['Downloads', 'downloads', t('Downloads')], ['Pictures', 'pictures', t('Pictures')]].map(([nm, key, label]) => ({ n: R.nodeByName(nm), key, label }));
    DRIVES = [{ n: R.TREE, label: t('Local disk ({path})', { path: 'C:' }), sub: t('{free} free of {total}', { free: '412 GB', total: '1 TB' }), used: .59 }, { n: R.nodeByName('Data (D:)'), label: t('Data ({path})', { path: 'D:' }), sub: t('{free} free of {total}', { free: `${R.num(1.2, 1)} TB`, total: '2 TB' }), used: .4 }];
    return;
  }
  const p = FS.places = await N.places();
  const add = (path, key, label) => { if (path) PLACES.push({ n: fsNode({ path, dir: true }), key, label }); };
  add(p.desktop, 'desktop', t('Desktop')); add(p.documents, 'documents', t('Documents')); add(p.downloads, 'downloads', t('Downloads')); add(p.pictures, 'pictures', t('Pictures')); add(p.home, 'home', t('Home folder'));
  DRIVES = p.drives.map(d => { const at = d.path.replace(/[\\/]$/, '') || '/';
    return { n: fsNode({ path: d.path, dir: true }), label: d.label ? `${d.label} (${at})` : d.removable ? t('Removable drive ({path})', { path: at }) : t('Local disk ({path})', { path: at }),
      sub: t('{free} free of {total}', { free: R.bytes(d.free), total: R.bytes(d.total) }), used: d.total ? 1 - d.free / d.total : 0 }; });
}
const placeIcon = key => fic(R.fileIcon(key, true));

/* ================= views ================= */
let view = 'home';
const enter = {};
function go(name, o = {}) {
  if (R.wake) R.wake();
  if (name === view) { enter[name] && enter[name](); return; }
  /* the store's page is drawn the first time it is needed, not while the app starts (storeShow fills it itself) */
  if (name === 'store' && !stPage.childElementCount) storeShow(st.page, { instant: true });
  if (palOpen) closePal(true); closeCtx();
  const from = $(`#v-${view}`), to = $(`#v-${name}`), fromName = view;
  /* a video nobody sees pauses (it goes on when you come back, js/video.js); music may keep playing */
  if (fromName === 'md' && R.video && R.video.hide) { try { R.video.hide(); } catch { /* no player */ } }
  view = name; paintDock(); setSide(name === 'store' ? 'store' : name === 'md' ? 'tree' : 'home', o.instant);
  /* the view you go to may still be fading out from a change a moment ago: that fade stops (it held it invisible) and it
     takes the pointer again (it was let go while it faded) */
  to.getAnimations().forEach(a => a.cancel()); to.style.pointerEvents = '';
  if (o.instant) {
    from.classList.remove('is-on'); from.getAnimations().forEach(a => a.cancel()); from.style.pointerEvents = ''; to.classList.add('is-on');
    requestAnimationFrame(() => { layoutInds(true); enter[name] && enter[name](); });
    return;
  }
  if (!o.silent) sound('navigate');
  to.classList.add('is-on'); from.style.pointerEvents = 'none';
  let out;
  if (fromName === 'home') {
    R.warp.t = 1; setTimeout(() => { R.warp.t = 0; }, 260);
    out = anim(from, [{ opacity: 1, transform: 'scale(1)' }, { opacity: 0, transform: 'scale(1.5)' }], { d: 440, e: EASE.io });
    assemble(to, 180);
  } else if (name === 'home') {
    R.warp.t = -.8; setTimeout(() => { R.warp.t = 0; }, 240);
    out = anim(from, [{ opacity: 1, transform: 'scale(1)' }, { opacity: 0, transform: 'scale(.92)' }], { d: 260, e: EASE.out });
    anim(to, [{ opacity: 0, transform: 'scale(1.5)' }, { opacity: 1, transform: 'scale(1)' }], { d: 540, delay: 40, e: EASE.glide, clear: true });
  } else {
    R.warp.t = .45; setTimeout(() => { R.warp.t = 0; }, 180);
    out = anim(from, [{ opacity: 1, transform: 'scale(1)' }, { opacity: 0, transform: 'scale(1.12)' }], { d: 320, e: EASE.io });
    assemble(to, 120);
  }
  /* finished or cut short (you came back to it): a view you are not on any more goes, even after a quicker change to a
     third one (it stayed on, invisible, over the views below it and took their clicks) */
  const settle = () => {
    from.style.pointerEvents = '';
    if (view !== fromName) { from.classList.remove('is-on'); from.getAnimations().forEach(a => a.cancel()); }
  };
  out.finished.then(settle, settle);
  requestAnimationFrame(() => { layoutInds(true); enter[name] && enter[name](); });
}
$('#brand').addEventListener('click', () => { homeMode('dash'); go('home'); });

/* ---------- the left panel: its top part follows the view (Home: pinned and places; a document: its folder; the
   store: its sections). What is open and the three sections stay below it on every screen ---------- */
const PANES = { home: '#sideHome', tree: '#sideTree', store: '#sideStore' };
let sidePane = 'home';
function setSide(p, instant) {
  $('#sideHint').hidden = p !== 'tree';
  if (p === sidePane) return;
  const hide = $(PANES[sidePane]), show = $(PANES[p]); sidePane = p;
  /* the tree drawn while its pane was still hidden could not bring the document's row into view: it does now */
  const done = () => { if (p === 'store') { markSnav(true); placeInd($('#stOrigin'), true); } if (p === 'tree') { paintTree(); const el = $('.tr.on', tree); if (el) el.scrollIntoView({ block: 'nearest' }); } };
  if (instant) { Object.values(PANES).forEach(k => { $(k).hidden = k !== PANES[p]; }); done(); return; }
  /* the pane shown is always the one asked for last, even when its fade was cut short by another change */
  const swap = () => {
    if (sidePane !== p) return;
    Object.values(PANES).forEach(k => { const el = $(k); el.hidden = k !== PANES[p]; el.getAnimations().forEach(a => a.cancel()); });
    done();
    assemble(show, 0, 22, p === 'store' ? '.sp-head, .snav > button, .sp-foot' : p === 'tree' ? '.tr-head, .tr' : '.sp-sec h5, .sp-list > *');
  };
  anim(hide, [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translate3d(-10px,0,0)' }], { d: 150, e: EASE.io }).finished.then(swap, swap);
}

/* the panel's width: dragged at its edge (up to the width it has by default), hidden with Ctrl B */
const SIDE_MAX = 300, SIDE_MIN = 220;
const sideW = w => { w = Math.round(Math.max(SIDE_MIN, Math.min(SIDE_MAX, +w || SIDE_MAX))); document.documentElement.style.setProperty('--sidew', `${w}px`); return w; };
sideW(R.load('sr.sidew', SIDE_MAX));
let sideHidden = !!R.load('sr.sideOff', false);
const afterSide = () => { R.placeToasts(); layoutInds(true); markSnav(true); if (view === 'md') { fitZoom(); spy(); } };
function setSideHidden(off, quiet) {
  sideHidden = off; R.save('sr.sideOff', off);
  document.body.classList.toggle('side-off', off);
  /* hidden is out of reach: it only slid away, and Tab still went through its search, its tree and its buttons unseen
     (the keyboard on it goes to the button that brings it back) */
  const side = $('#side'), had = side.contains(document.activeElement);
  side.inert = off; if (off && had) $('#sideBtn').focus({ preventScroll: true });
  const b = $('#sideBtn'); b.title = off ? t('Show the panel (Ctrl B)') : t('Hide the panel (Ctrl B)'); b.setAttribute('aria-label', off ? t('Show the panel') : t('Hide the panel')); b.classList.toggle('on', off);
  if (!quiet) sound(off ? 'panel_close' : 'panel_open');
  setTimeout(afterSide, 380);
}
setSideHidden(sideHidden, true);
$('#sideBtn').addEventListener('click', () => setSideHidden(!sideHidden));
{
  const grip = $('#sideGrip');
  grip.addEventListener('pointerdown', e => {
    if (e.button !== 0) return; e.preventDefault(); grip.setPointerCapture(e.pointerId); document.body.classList.add('side-drag');
    const x0 = e.clientX, w0 = $('#side').offsetWidth;
    /* once a frame: a mouse reports moves faster than the screen draws, and each one laid out the page and fitted the
       document again */
    let x = x0, raf = 0;
    const apply = () => { raf = 0; sideW(w0 + x - x0); if (view === 'md') fitZoom(); };
    const move = ev => { x = ev.clientX; if (!raf) raf = requestAnimationFrame(apply); };
    const up = () => { grip.removeEventListener('pointermove', move); grip.removeEventListener('pointerup', up); grip.removeEventListener('pointercancel', up); if (raf) { cancelAnimationFrame(raf); apply(); } document.body.classList.remove('side-drag'); R.save('sr.sidew', $('#side').offsetWidth); afterSide(); };
    grip.addEventListener('pointermove', move); grip.addEventListener('pointerup', up); grip.addEventListener('pointercancel', up);
  });
  grip.addEventListener('dblclick', () => { sideW(SIDE_MAX); R.save('sr.sidew', SIDE_MAX); afterSide(); sound('tab_switch'); });
}

/* ================= the three sections: at the foot of the panel, and in the top bar while the panel is hidden ================= */
const dock = $('#dock'), topNav = $('#topNav');
const DOCK = [{ go: 'home', ic: 'home', t: t('Home') }, { go: 'store', ic: 'store', t: t('Viewers') }, { go: 'md', ic: 'doc', t: t('Document') }];
function buildDock() {
  const html = DOCK.map(it => `<button class="dk" data-go="${it.go}" aria-label="${esc(it.t)}" title="${esc(it.t)}">${ic(it.ic)}</button>`).join('');
  dock.innerHTML = html; topNav.innerHTML = html;
  paintDock(); R.placeToasts();
}
function paintDock() {
  $$('.dk', dock).concat($$('.dk', topNav)).forEach(b => {
    b.classList.toggle('on', b.dataset.go === view);
    if (b.dataset.go === view) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
    if (b.dataset.go === 'md') { const nm = md && md.doc ? md.doc.name : t('Document'); b.title = nm; b.setAttribute('aria-label', nm); }
  });
}
[dock, topNav].forEach(box => box.addEventListener('click', e => {
  const b = e.target.closest('.dk'); if (!b) return;
  if (b.dataset.go === 'md' && !md.doc) return openSomething();
  if (b.dataset.go === 'home' && view === 'home') return homeMode('dash');
  go(b.dataset.go);
}));

/* ================= file icons ================= */
const THUMB = {
  'Beach sunset.jpg': 'linear-gradient(180deg,#26305c,#ff8d6e 58%,#ffcf9a 70%,#1b2b48 71%,#2f5a86)',
  'Nebula.png': 'radial-gradient(circle at 35% 40%,rgba(255,122,102,.9) 0,transparent 42%),radial-gradient(circle at 70% 62%,rgba(158,214,255,.85) 0,transparent 46%),#0b1222',
  'Mountains.heic': 'linear-gradient(160deg,#b8d8f2,#6c8fb4 46%,#2c3f5c 47%,#1a2638)',
  'Portrait.webp': 'radial-gradient(circle at 50% 40%,#e9b49a 0 17%,transparent 18%),radial-gradient(ellipse at 50% 104%,#3d5a80 0 42%,transparent 43%),linear-gradient(#cfd8e3,#9aaabd)',
  'City at night.jpg': 'linear-gradient(180deg,#0b1430,#1d2b55 62%,#f4c26b 63%,#0b1222 66%,#141d36)',
  /* a window: its bar, and a side panel below it (the panel was drawn under the opaque window and never showed) */
  'screenshot-2026-11-28.png': 'linear-gradient(90deg,rgba(158,214,255,.42) 0 30%,transparent 30%) 0 100%/100% 82% no-repeat,linear-gradient(180deg,#18233d 0 18%,#0b1222 18%)',
};
const THUMB_EXT = new Set(['png', 'jpg', 'jpeg', 'webp', 'gif', 'avif', 'bmp', 'svg']);
const sampleArt = n => THUMB[n.name] || 'linear-gradient(135deg,#18233d,#2f5a86)';
/* xl: the explorer's grid; photos show a thumbnail (in the app, loaded when they scroll into view) */
function iconOf(n, cls = '') {
  if (n.dir) return n.ic === 'drive' || isRoot(n) ? `<span class="drv">${ic('drive')}</span>` : fic(R.fileIcon(n.name, true), cls);
  if (cls === 'xl' && THUMB_EXT.has(R.ext(n.name))) {
    if (!n.real) return R.ext(n.name) === 'svg' ? fic(R.fileIcon(n.name), cls) : `<span class="thumb" style="--g:${sampleArt(n)}"></span>`;
    if ((n.bytes || 0) < 12e6) return `<span class="thumb lazy" data-thumb="${esc(n.path)}" data-tk="${n.mtime || 0}">${fic(R.fileIcon(n.name), '')}</span>`;
  }
  return fic(R.fileIcon(n.name), cls);
}
const appIcon = (m, size = 'md') => `<span class="appic a-${size}" style="--tone:${R.TONE[m.tone]}">${ic(m.ic)}</span>`;
const needs = n => { if (!n || n.dir) return null; const m = R.modFor(n.name); return m && !R.kindFor(n.name) ? m : null; };
/* thumbnails of real photos: read when they come into view, at most 4 at a time, made small (a 24 MP photo is not kept
   whole for a 66 px tile) and kept for the next listing (the recents repaint often): at most 120, the oldest let go */
const thumbCache = new Map();
const thumbKeep = (path, url) => {
  thumbCache.set(path, url);
  while (thumbCache.size > 120) { const [k, u] = thumbCache.entries().next().value; thumbCache.delete(k); URL.revokeObjectURL(u); }
};
async function thumbOf(path) {
  const blob = new Blob([await N.bytes(path)], { type: mimeOf(path) });
  /* a GIF stays as it is (it may move), an SVG too (it draws at any size) */
  if (/\.(gif|svg)$/i.test(path) || !window.createImageBitmap || !window.OffscreenCanvas) return URL.createObjectURL(blob);
  try {
    const bmp = await createImageBitmap(blob, { resizeWidth: 320, resizeQuality: 'medium' });
    const cv = new OffscreenCanvas(bmp.width, bmp.height); cv.getContext('2d').drawImage(bmp, 0, 0); bmp.close();
    return URL.createObjectURL(await cv.convertToBlob({ type: 'image/webp', quality: .85 }));
  } catch { return URL.createObjectURL(blob); }
}
const thumbQ = [];
let thumbBusy = 0;
const thumbIO = 'IntersectionObserver' in window ? new IntersectionObserver(es => es.forEach(e => {
  if (!e.isIntersecting) return; thumbIO.unobserve(e.target); thumbSeen.delete(e.target); thumbQ.push(e.target); pumpThumbs();
}), { rootMargin: '200px' }) : null;
function pumpThumbs() {
  while (thumbBusy < 4 && thumbQ.length) {
    const el = thumbQ.shift(), path = el.dataset.thumb; if (!el.isConnected) continue;
    /* kept by path and time of change: a photo saved again (the image editor's Save) showed its old picture */
    const key = `${path}|${el.dataset.tk || 0}`, had = thumbCache.get(key);
    if (had) { thumbCache.delete(key); thumbCache.set(key, had); el.style.setProperty('--g', `center / cover no-repeat url("${had}")`); el.classList.add('ok'); continue; }
    thumbBusy++;
    thumbOf(path).then(url => {
      thumbKeep(key, url);
      el.style.setProperty('--g', `center / cover no-repeat url("${url}")`); el.classList.add('ok');
    }, () => {}).finally(() => { thumbBusy--; pumpThumbs(); });
  }
}
/* a tile that never came into view stayed watched after its list was painted again (the observer kept every old grid
   alive, folder after folder): the ones no longer on the page are let go first */
const thumbSeen = new Set();
function watchThumbs(box) {
  if (!NATIVE || !thumbIO) return;
  for (const el of thumbSeen) if (!el.isConnected) { thumbIO.unobserve(el); thumbSeen.delete(el); }
  $$('.thumb.lazy', box).forEach(el => { thumbIO.observe(el); thumbSeen.add(el); });
}
/* the kinds read as bytes and shown, never edited as text */
/* the kinds whose text can be edited and saved */
const EDITABLE = k => k === 'md' || k === 'code' || k === 'json' || k === 'table' || k === 'diagram';
/* viewers in their own files, read from bytes and drawn by themselves (open, sample, render; save when they edit):
   subtitles (js/subs.js), calendars (js/ical.js), contacts (js/vcard.js) */
/* music and films (js/audio.js, js/video.js) are streamed, never read as bytes: their player gets a URL it can read by
   ranges (R.native.mediaUrl in the app; a blob URL for a dropped file, a file inside an archive or a sample). A player:
   open(url, name, { path, size, dir }) -> its view (doc.view); sample(name) -> a URL; render(d, ctx) -> { stats, toc }
   (ctx: viewCtx); unmount() stops playback (called whenever another document is drawn or this one goes); free(d)
   (optional) lets a document's resources go; editable, and save(d, ctx) for Ctrl S, as VIEWS. Looked up when used, so
   the reader still works while a player is missing. */
const MEDIA = k => k === 'audio' ? R.audio : k === 'video' ? R.video : null;
const isMedia = k => k === 'audio' || k === 'video';
const VIEWS = { subs: R.subs, ical: R.ical, vcard: R.vcard, get audio() { return R.audio; }, get video() { return R.video; } };
const CAN_EDIT = k => EDITABLE(k) || k === 'docx' || k === 'pdf' || k === 'image' || !!(VIEWS[k] && VIEWS[k].editable);
const BIN = k => k === 'community' || k === 'image' || k === 'pdf' || k === 'docx' || k === 'zip' || k === 'epub' || k === 'comic' || k === 'font' || k === 'mail' || k === 'model' || k === 'db' || (k in VIEWS && !isMedia(k));
/* not text: how much of it you have seen ("Viewed", not "Read") */
const SEEN = k => BIN(k) || isMedia(k);
const mimeOf = name => ({ pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', avif: 'image/avif', bmp: 'image/bmp', svg: 'image/svg+xml', ico: 'image/x-icon',
  mp3: 'audio/mpeg', m4a: 'audio/mp4', aac: 'audio/aac', wav: 'audio/wav', flac: 'audio/flac', ogg: 'audio/ogg', oga: 'audio/ogg', opus: 'audio/ogg', weba: 'audio/webm',
  mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm', mkv: 'video/x-matroska', ogv: 'video/ogg' })[R.ext(name)] || 'application/octet-stream';
/* playback stops: another document is drawn, or the one playing goes */
const stopMedia = () => { for (const k of ['audio', 'video']) { const M = MEDIA(k); if (M && M.unmount) { try { M.unmount(); } catch { /* already stopped */ } } } };
/* a song or a film let go: its player frees it, and stops unless it is showing another document of its kind */
function freeMedia(d) {
  const M = MEDIA(d.kind); if (!M) return;
  if (M.free) { try { M.free(d); } catch { /* nothing held */ } }
  if (M.unmount && !(md.doc && md.doc !== d && md.doc.kind === d.kind)) { try { M.unmount(); } catch { /* already stopped */ } }
}
/* a player that is not there (yet): said, and nothing opened */
const noPlayer = kind => { const m = R.modById(kind); toast(t('Coming soon: {name}', { name: m ? m.name : kind }), { sound: 'unavailable' }); };
/* photos the webview can't draw, as a JPEG the Images viewer shows (iPhone HEIC decoded by Windows, a camera RAW's
   own preview: js/photo.js); 3D printing's G-code (js/gcode.js); a table's Chart button (js/chart.js, in renderTable) */
if (R.gcode) VIEWS.gcode = R.gcode;
/* TIFF, Photoshop, TGA, PCX, Netpbm, HDR and QOI: decoded into a PNG by js/raster.js */
const imgUrl = async (data, name) => R.raster && R.raster.wants(name) ? R.raster.open(data, name) : R.photo && R.photo.wants(name) ? R.photo.open(data, name) : URL.createObjectURL(data instanceof Blob ? data : new Blob([data], { type: mimeOf(name) }));

/* ================= Home: the start page (and the explorer, for a folder you pick) ================= */
/* how far you read each file: Home's "where you left off", and the document opens there again */
/* a saved value that is not a map of places (a hand-edited or broken file) counts as none: written into, it threw */
const posSaved = () => { const v = R.load('sr.pos', {}); return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; };
let posMap = posSaved(), posT = 0;
const posMine = new Set();
const posKey = n => n && (n.real ? n.path : `s:${n.name}`);
/* read where it is saved, so a place another window kept shows here too (this window's own, not saved yet, first) */
const posOf = n => { const k = posKey(n); if (posMine.has(k)) return posMap[k] || null; const v = posSaved()[k]; return v && typeof v === 'object' ? v : null; };
/* what is saved, with the places this window changed written over it, the newest `max` kept: every window (each file
   opened from Windows has its own) saved its whole map, read when it started, so the last one to save wiped the places
   the others had kept meanwhile */
const mergePos = (saved, mine, keys, max) => { const out = Object.assign({}, saved && typeof saved === 'object' ? saved : {}); for (const k of keys) if (mine[k]) out[k] = mine[k]; Object.keys(out).filter(k => !out[k] || typeof out[k].at !== 'number').forEach(k => delete out[k]); Object.keys(out).sort((a, b) => out[b].at - out[a].at).slice(max).forEach(k => delete out[k]); return out; };
function savePos(p) {
  const n = md.doc && md.doc.node; if (!n) return;
  const k = posKey(n), old = posMap[k]; if (old && Math.abs(old.p - p) < .002) return;
  posMap[k] = { p: Math.round(p * 1000) / 1000, at: Date.now() }; posMine.add(k);
  clearTimeout(posT); posT = setTimeout(() => { posMap = mergePos(posSaved(), posMap, posMine, 80); posMine.clear(); R.save('sr.pos', posMap); }, 700);
}
/* forgotten (Settings > Clear recent files, the palette's Clear the recent list): a save still waiting must not bring
   them back */
const forgetPos = () => { clearTimeout(posT); posMine.clear(); posMap = {}; R.save('sr.pos', {}); };
/* a small picture of a file: the photo itself, or a page drawn the way the file looks */
function miniOf(n) {
  const k = R.kindFor(n.name) || '';
  if (k === 'image') return `<span class="mini img">${iconOf(n, 'xl')}</span>`;
  const cls = k === 'table' || k === 'db' || k === 'ical' ? 'grid' : k === 'epub' || k === 'comic' ? 'cover' : /^(zip|font|mail|model|vcard|audio|video)$/.test(k) || !k ? 'solo' : 'page';
  const inner = cls === 'solo' ? fic(R.fileIcon(n.name)) : cls === 'grid' ? '<i></i>'.repeat(15) : cls === 'cover' ? '<b></b><i></i><i></i>' : '<b></b><i></i><i></i><i></i><u></u><i></i><i></i>';
  return `<span class="mini ${cls} k-${k || 'x'}"><span class="mp">${inner}</span></span>`;
}
function paintRecents() {
  const list = recents().filter(r => r.n && !r.n.dir).slice(0, 10), box = $('#recents');
  box.innerHTML = list.length ? list.map(({ n, when }) => `<button class="rc${needs(n) ? ' need' : ''}" data-id="${esc(n.id)}" title="${esc(n.real ? n.path : n.name)}">${miniOf(n)}
    <span class="rc-n">${fic(R.fileIcon(n.name))}<b>${esc(n.name)}</b></span><small>${esc(n.real ? baseName(where(n)) : n.parent ? n.parent.name : '')}${when ? ` · ${esc(when)}` : ''}</small></button>`).join('')
    : `<p class="sp-empty">${t('What you open will show up here.')}</p>`;
  watchThumbs(box); paintCont(list[0]);
}
function paintCont(r) {
  const box = $('#hmCont');
  if (!r) {
    box.innerHTML = `<span class="mini page k-md"><span class="mp"><b></b><i></i><i></i><i></i><u></u><i></i><i></i></span></span><div class="hc-t"><small>${t('To get started')}</small><h2><span>${t('The welcome guide')}</span></h2><p>${t('What StellarVisor opens, its shortcuts and how to edit.')}</p><span class="hc-sp"></span><div class="hc-acts"><button class="btn pri sm" data-act="guide">${t('Open the guide')}</button></div></div>`;
    return;
  }
  const { n, when } = r, pos = posOf(n), p = Math.min(1, Math.max(0, (pos && +pos.p) || 0)), kind = R.kindFor(n.name) || '';
  box.innerHTML = `${miniOf(n)}<div class="hc-t"><small>${t('Pick up where you left off')}</small><h2>${fic(R.fileIcon(n.name))}<span>${esc(n.name)}</span></h2><p>${esc(where(n) || '')}${when ? ` · ${esc(when)}` : ''}</p><span class="hc-sp"></span>
    <div class="hc-p"><span>${p > .01 ? (SEEN(kind) ? t('Viewed') : R.tc('progress', 'Read')) : t('Not started')}</span><span>${p > .01 ? `${Math.round(p * 100)} %` : ''}</span></div><i class="bar"><span style="--v:${p.toFixed(3)}"></span></i>
    <div class="hc-acts"><button class="btn pri sm" data-cont="${esc(n.id)}">${p > .01 ? (isMedia(kind) ? t('Continue playing') : t('Continue reading')) : R.tc('action', 'Open')}</button>${CAN_EDIT(kind) ? `<button class="btn ghost sm" data-cont="${esc(n.id)}" data-edit="1">${t('Edit')}</button>` : ''}</div></div>`;
  watchThumbs(box);
}
$('#recents').addEventListener('click', e => { const b = e.target.closest('.rc'); if (b) openNode(nodeOf(b.dataset.id)); });
$('#recents').addEventListener('contextmenu', e => { const b = e.target.closest('.rc'); if (!b) return; const n = nodeOf(b.dataset.id); if (!n) return; e.preventDefault(); openCtx(...ctxPoint(e, b), n); });
$('#hmCont').addEventListener('click', async e => {
  const b = e.target.closest('[data-cont]'); if (!b) return;
  const n = nodeOf(b.dataset.cont); await openNode(n);
  /* Edit only if this file is the one on screen (it may be gone from the disk, or another opened meanwhile: the
     document already open went into Edit instead) */
  if (b.dataset.edit) setTimeout(() => { if (view === 'md' && md.doc && md.doc.node === n) setMode('edit'); }, 420);
});
/* Home shows the start page, or the explorer when you open a folder (a place, a pinned folder, Abrir carpeta) */
let hmMode = 'dash';
function homeMode(m) {
  if (m === hmMode) return; hmMode = m;
  $('#hmDash').hidden = m !== 'dash'; $('#hmEx').hidden = m !== 'folder';
  if (view === 'home') assemble(m === 'dash' ? $('#hmDash') : $('#hmEx'), 0, 30);
  if (m === 'folder') requestAnimationFrame(() => placeInd($('#exView'), true));
  if (m === 'dash') paintRecents();
  sideOn();
}
function openFolder(n) {
  if (!n) return;
  /* the explorer was not on screen: a folder that can't be read goes back to the start page, not to the folder the
     explorer showed last time */
  const shown = view === 'home' && hmMode === 'folder';
  setFocus(false, { instant: true });
  homeMode('folder'); if (view !== 'home') go('home'); exGo(n, true, null, !shown);
}
function pickFolder(then) {
  if (!NATIVE) { toast(t('Choose a folder'), { sub: t("In the app, the system's folder picker opens."), sound: 'unavailable' }); return; }
  N.pickFolder(t('Choose a folder')).then(p => { if (p) then(fsNode({ path: p, dir: true })); }, e => toast(t("Couldn't open the picker"), { sub: errText(e), sound: 'error' }));
}

/* ================= the panel on Home: pinned, places, drives ================= */
function pinsList() {
  const s0 = R.load('sr.pins', null), saved = Array.isArray(s0) ? s0 : null;
  if (!NATIVE) return (saved || ['Projects', 'University', 'Meeting notes.md'].map(x => (R.nodeByName(x) || {}).id)).map(id => R.nodeById(id)).filter(Boolean);
  return (saved || []).filter(p => p && typeof p.path === 'string' && p.path).map(p => fsNode({ path: p.path, name: p.name, dir: !!p.dir }));
}
/* in the app by path: a file listed again may be another node for the same file (it was pinned twice) */
const samePin = (a, b) => a === b || (NATIVE && !!a && !!b && pathKey(a.path) === pathKey(b.path));
const isPinned = n => pinsList().some(x => samePin(x, n));
function setPin(n, on) {
  const list = pinsList().filter(x => !samePin(x, n)); if (on) list.push(n);
  R.save('sr.pins', NATIVE ? list.map(x => ({ path: x.path, name: x.name, dir: !!x.dir })) : list.map(x => x.id));
  paintPins(); sound(on ? 'toggle_on' : 'toggle_off');
  toast(on ? t('Pinned to Home') : t('Removed from Pinned'), { sub: dispName(n), sound: false });
}
function paintPins() {
  const list = pinsList();
  $('#pins').innerHTML = list.length ? list.map(n => `<button class="si" data-id="${esc(n.id)}" title="${esc(n.real ? n.path : n.name)}">${iconOf(n)}<span class="si-t"><b>${esc(dispName(n))}</b></span>${n.dir && n.children ? `<span class="cnt">${n.children.length}</span>` : ''}</button>`).join('')
    : `<p class="sp-empty">${t('Right-click a folder or a file › Pin to Home.')}</p>`;
  sideOn();
}
function paintPlaces() {
  $('#places').innerHTML = PLACES.map(p => `<button class="si" data-id="${esc(p.n.id)}">${placeIcon(p.key)}<span class="si-t"><b>${esc(p.label)}</b></span>${p.n.children ? `<span class="cnt">${p.n.children.length}</span>` : ''}</button>`).join('');
}
function paintDrives() {
  $('#drives').innerHTML = DRIVES.map((d, i) => `<button class="si drv-i" data-id="${esc(d.n.id)}">${ic('drive')}<span class="si-t"><b>${esc(d.label)}</b><small>${esc(d.sub)}</small><i class="bar ${i ? 'acc' : ''}"><span data-v="${d.used.toFixed(3)}"></span></i></span></button>`).join('');
}
function sideOn() {
  let act = null;
  if (view === 'home' && hmMode === 'folder' && !ex.q && ex.cur) {
    const all = [...pinsList().filter(n => n.dir), ...PLACES.map(x => x.n), ...DRIVES.map(x => x.n)];
    if (NATIVE) {
      const p = ex.cur.path.toLowerCase();
      const inside = all.filter(n => { const q = n.path.toLowerCase().replace(/[\\/]+$/, ''); return p === q || p === n.path.toLowerCase() || p.startsWith(`${q}\\`) || p.startsWith(`${q}/`); });
      act = inside.sort((a, b) => b.path.length - a.path.length)[0] || null;
    } else {
      const chain = R.pathOf(ex.cur); act = [...chain].reverse().find(x => all.includes(x)) || null;
    }
  }
  $$('#sideHome .si').forEach(b => b.classList.toggle('on', !!act && b.dataset.id === String(act.id)));
}
$('#sideHome').addEventListener('click', e => {
  if (e.target.closest('#pinAdd')) return pickFolder(n => setPin(n, true));
  const b = e.target.closest('.si'); if (!b) return;
  const n = nodeOf(b.dataset.id); if (!n) return;
  n.dir ? openFolder(n) : openNode(n);
});
$('#sideHome').addEventListener('contextmenu', e => { const b = e.target.closest('.si'); if (!b) return; const n = nodeOf(b.dataset.id); if (!n) return; e.preventDefault(); openCtx(...ctxPoint(e, b), n); });

/* ================= the panel in the reader: the document's folder, as a tree ================= */
const tree = $('#tree');
const tr = { root: null, open: new Set(), cur: -1, rows: [], tok: 0 };
const trKey = n => String(n.id);
/* a folder's children in the tree's order, sorted once per listing (the tree is drawn again at every open, close and
   first change, and sorted its folders again each time) */
const sortTree = n => {
  if (!n.children) return [];
  /* the same listing, and nothing added to it since (a file saved as new joins its folder's list) */
  if (n.trSorted && n.trOf === n.children && n.trSorted.length === n.children.length) return n.trSorted;
  n.trOf = n.children; return (n.trSorted = [...n.children].sort((a, b) => (b.dir - a.dir) || byName(a, b)));
};
const isDirty = n => !!n && ((md.doc && md.doc.node === n && md.dirty) || drafts.has(n.id));
function trRows() {
  const out = [];
  const walk = (n, depth) => {
    for (const c of sortTree(n)) {
      if (out.length >= 3000) return;
      out.push({ n: c, depth });
      if (c.dir && tr.open.has(trKey(c))) { if (c.children) walk(c, depth + 1); else out.push({ loading: true, depth: depth + 1 }); }
    }
  };
  if (tr.root) walk(tr.root, 0);
  return out;
}
function paintTree() {
  /* drawn only while its pane shows (a document closed from Home or the store drew up to 3000 hidden rows); the pane
     draws it when it comes */
  if (sidePane !== 'tree') return;
  const root = tr.root, title = $('#trTitle');
  title.textContent = root ? dispName(root) : t('Folder');
  title.title = root ? (root.real ? root.path : R.pathOf(root).map(x => x.name).join(' › ')) : '';
  $('[data-tr="up"]').disabled = !root || !root.parent; $('[data-tr="fold"]').disabled = !root;
  if (!root) { tr.rows = []; tree.removeAttribute('aria-activedescendant'); tree.innerHTML = `<div class="empty es es-sm"><b>${t('No folder')}</b><p>${t('Open a file from a folder and you will see the folder here.')}</p><button class="btn sec sm" data-tr="pick">${ic('folder')}${t('Open folder')}</button></div>`; return; }
  tr.rows = trRows();
  if (tr.cur >= tr.rows.length) tr.cur = tr.rows.length - 1;
  const curN = md.doc && md.doc.node;
  tree.innerHTML = tr.rows.length ? tr.rows.map((r, i) => {
    if (r.loading) return `<div class="tr ld" style="--d:${r.depth}"><span class="tw"></span><span class="tr-n">${t('Loading…')}</span></div>`;
    const n = r.n, open = n.dir && tr.open.has(trKey(n)), on = n === curN;
    const icon = n.dir ? fic(R.fileIcon(n.name, true) + (open ? '-open' : '')) : fic(R.fileIcon(n.name));
    return `<div class="tr${n.dir ? ' dir' : ''}${open ? ' open' : ''}${on ? ' on' : ''}${i === tr.cur ? ' kb' : ''}${n.name.startsWith('.') ? ' dim' : ''}" role="treeitem" id="tr-${i}" data-i="${i}" aria-level="${r.depth + 1}"${n.dir ? ` aria-expanded="${open}"` : ''}${on ? ' aria-selected="true"' : ''} style="--d:${r.depth}" title="${esc(n.real ? n.path : n.name)}"><span class="tw">${n.dir ? ic('chev') : ''}</span>${icon}<span class="tr-n">${esc(n.name)}</span>${isDirty(n) ? `<i class="op-dot" title="${t('Unsaved changes')}"></i>` : ''}</div>`;
  }).join('') : `<p class="sp-empty">${t('This folder is empty.')}</p>`;
  markActive();
}
/* a screen reader follows the row the keyboard is on (the focus stays on the tree) */
const markActive = () => { if (tr.cur >= 0 && $(`#tr-${tr.cur}`, tree)) tree.setAttribute('aria-activedescendant', `tr-${tr.cur}`); else tree.removeAttribute('aria-activedescendant'); };
/* the folder you are in stays while the document is inside it; another document elsewhere brings its own folder */
async function treeFollow(n) {
  if (!n || !n.parent) { paintTree(); return; }
  let inside = false; if (tr.root) for (let x = n.parent; x; x = x.parent) if (x === tr.root) { inside = true; break; }
  const tok = ++tr.tok;
  if (!inside) { tr.root = n.parent; tr.open.clear(); tr.cur = -1; }
  const chain = []; for (let x = n.parent; x && x !== tr.root; x = x.parent) chain.unshift(x);
  chain.forEach(x => tr.open.add(trKey(x)));
  if (NATIVE) for (const x of [tr.root, ...chain]) { try { await loadDir(x); } catch { /* shown as it is */ } if (tok !== tr.tok) return; }
  paintTree();
  const el = $('.tr.on', tree); if (el) el.scrollIntoView({ block: 'nearest' });
}
async function setTreeRoot(n) {
  if (!n || !n.dir) return;
  /* a folder that can't be read (a pinned one deleted since, a drive taken out) leaves the tree as it was: it became the
     root anyway, and the panel said "This folder is empty." */
  const was = { root: tr.root, open: [...tr.open], cur: tr.cur };
  const tok = ++tr.tok; tr.root = n; tr.open.clear(); tr.cur = -1;
  if (NATIVE) {
    try { await loadDir(n); } catch (e) {
      if (tok !== tr.tok) return;
      tr.root = was.root; was.open.forEach(k => tr.open.add(k)); tr.cur = was.cur; paintTree();
      toast(t("Couldn't open this folder"), { sub: errText(e), sound: 'error' }); return;
    }
  }
  if (tok !== tr.tok) return;
  paintTree(); sound('navigate');
}
async function trToggle(n, force) {
  const k = trKey(n), open = force ?? !tr.open.has(k);
  if (open === tr.open.has(k)) return;
  if (open) tr.open.add(k); else tr.open.delete(k);
  sound('focus_move'); paintTree();
  if (open && NATIVE && n.real && !n.children) {
    try { await loadDir(n); } catch (e) { tr.open.delete(k); toast(t("Couldn't open this folder"), { sub: errText(e), sound: 'error' }); }
    paintTree();
  }
}
function trAct(i) {
  const r = tr.rows[i]; if (!r || !r.n) return;
  tr.cur = i;
  if (r.n.dir) return trToggle(r.n);
  openNode(r.n);
}
function markTreeCur() {
  $$('.tr.kb', tree).forEach(x => x.classList.remove('kb'));
  const el = $(`.tr[data-i="${tr.cur}"]`, tree); if (el) { el.classList.add('kb'); el.scrollIntoView({ block: 'nearest' }); }
  markActive();
}
tree.addEventListener('click', e => { const b = e.target.closest('.tr[data-i]'); if (b) trAct(+b.dataset.i); });
tree.addEventListener('contextmenu', e => {
  /* the menu key on the tree itself: the row the keyboard is on */
  const b = e.target.closest('.tr[data-i]') || (e.target === tree && tr.cur >= 0 ? $(`.tr[data-i="${tr.cur}"]`, tree) : null); if (!b) return;
  const r = tr.rows[+b.dataset.i]; if (!r || !r.n) return; e.preventDefault(); tr.cur = +b.dataset.i; markTreeCur(); openCtx(...ctxPoint(e, b), r.n);
});
tree.addEventListener('focus', () => { if (tr.cur < 0 && tr.rows.length) { const j = tr.rows.findIndex(r => r.n && md.doc && r.n === md.doc.node); tr.cur = j >= 0 ? j : 0; markTreeCur(); } });
tree.addEventListener('keydown', e => {
  if (!tr.rows.length || e.ctrlKey || e.altKey || e.metaKey) return;
  let i = tr.cur < 0 ? 0 : tr.cur; const r = tr.rows[i], n = r && r.n;
  if (e.key === 'ArrowDown') i = Math.min(tr.rows.length - 1, i + 1);
  else if (e.key === 'ArrowUp') i = Math.max(0, i - 1);
  else if (e.key === 'Home') i = 0; else if (e.key === 'End') i = tr.rows.length - 1;
  else if (e.key === 'ArrowRight') { e.preventDefault(); if (!n || !n.dir) return; if (!tr.open.has(trKey(n))) return trToggle(n, true); i = Math.min(tr.rows.length - 1, i + 1); }
  else if (e.key === 'ArrowLeft') {
    e.preventDefault();
    if (n && n.dir && tr.open.has(trKey(n))) return trToggle(n, false);
    const j = n ? tr.rows.findIndex(x => x.n === n.parent) : -1; if (j < 0) return; i = j;
  }
  else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); trAct(i); return; }
  else return;
  e.preventDefault();
  if (i !== tr.cur) { tr.cur = i; markTreeCur(); sound('focus_move'); }
});
$('#sideTree').addEventListener('click', e => {
  const b = e.target.closest('[data-tr]'); if (!b || b.disabled) return;
  const a = b.dataset.tr;
  if (a === 'new') newDoc();
  else if (a === 'pick') pickFolder(setTreeRoot);
  else if (a === 'up' && tr.root && tr.root.parent) setTreeRoot(tr.root.parent);
  else if (a === 'fold') { tr.open.clear(); tr.cur = -1; paintTree(); sound('panel_close'); }
});

/* ================= what is open: every document you opened, until you close it ================= */
const opened = [];
const sameKey = (a, b) => String(a) === String(b);
function trackOpen(doc) {
  const key = docKey(doc); let e = opened.find(x => sameKey(x.key, key));
  if (!e) { e = { key }; opened.push(e); }
  e.name = doc.name; e.node = doc.node || null; e.doc = doc.node ? null : doc;
  while (opened.length > 14) { const k = opened.findIndex(x => !sameKey(x.key, key) && !drafts.has(x.key)); if (k < 0) break; const [gone] = opened.splice(k, 1); if (gone.doc && !inUse(gone.doc)) freeDoc(gone.doc); }
}
function paintOpen() {
  const cur = md.doc ? docKey(md.doc) : null, box = $('#openList');
  /* the keyboard keeps its place: the row it was on (or its ×), or the row that took the place of the one closed (the
     list is drawn again at every change, and the focus fell out of it onto the page) */
  const a = document.activeElement, row = box.contains(a) && a.closest('.op'), fk = row ? row.dataset.k : null, onX = !!(row && a.closest('.op-x')), fi = row ? $$('.op', box).indexOf(row) : -1;
  $('#openN').textContent = opened.length || '';
  /* a row holds two buttons side by side, the document's name (shows it) and its × (closes it): the row itself was a
     button with the × inside it, one control within another, which screen readers announce badly */
  box.innerHTML = opened.length ? opened.map(e => {
    const on = cur != null && sameKey(e.key, cur), dirty = (on && md.dirty) || drafts.has(e.key);
    return `<div class="si op${on ? ' on' : ''}" data-k="${esc(e.key)}"><button class="op-b"${on ? ' aria-current="page"' : ''} title="${esc(e.node && e.node.real ? e.node.path : e.name)}">${fic(R.fileIcon(e.name))}<span class="si-t"><b>${esc(e.name)}</b></span>${dirty ? `<i class="op-dot" title="${t('Unsaved changes')}"></i>` : ''}</button><button class="op-x" data-close="${esc(e.key)}" aria-label="${t('Close {name}', { name: esc(e.name) })}" title="${t('Close')}">${ic('x')}</button></div>`;
  }).join('') : `<p class="sp-empty">${t('What you open will show up here.')}</p>`;
  if (row) {
    const rows = $$('.op', box), same = rows.find(x => x.dataset.k === fk), to = same || rows[Math.min(fi, rows.length - 1)];
    if (to) $(same && onX ? '.op-x' : '.op-b', to).focus({ preventScroll: true });
  }
}
function switchOpen(k) {
  const e = opened.find(x => sameKey(x.key, k)); if (!e) return;
  if (md.doc && sameKey(docKey(md.doc), k)) { setFocus(false, { instant: true }); if (view !== 'md') go('md'); return; }
  if (drafts.has(e.key)) return reopenDraft(e.key);
  if (e.node) return openNode(e.node, { resume: true });  /* a song or a video comes back as you left it */
  if (e.doc) return openMd(e.doc);
}
function closeOpen(k, force) {
  const i = opened.findIndex(x => sameKey(x.key, k)); if (i < 0) return;
  const e = opened[i], cur = !!md.doc && sameKey(docKey(md.doc), k);
  if (!force && ((cur && md.dirty) || drafts.has(e.key))) {
    toast(t('“{name}” has unsaved changes', { name: e.name }), { sub: t('If you close it, the changes are lost.'), sound: 'warning', action: t('Close without saving'), onAction: () => closeOpen(k, true) });
    return;
  }
  opened.splice(i, 1); drafts.delete(e.key); sound('panel_close');
  if (cur) {
    md.dirty = false;
    const next = opened[Math.min(i, opened.length - 1)], was = md.doc;
    /* the next one may not open (its file deleted or renamed since): the document closed does not stay on screen, out
       of the list, as if it were still open */
    if (next) Promise.resolve(switchOpen(next.key)).catch(e => console.error(e)).then(() => { if (md.doc === was) { closeDocView(); paintOpen(); paintTree(); paintDock(); } });
    else closeDocView();
  } else if (e.doc && !inUse(e.doc)) freeDoc(e.doc);
  paintOpen(); paintTree(); paintDock();
}
/* the last document closed: back to Home, nothing left in the reader */
function closeDocView() {
  const d = md.doc; if (!d) return;
  if (d.book) saveBookPos();
  stopMedia();
  setFocus(false, { instant: true });
  /* from the reader; closed from the panel while you are in the store, you stay there */
  if (view === 'md') go('home');
  md.doc = null; md.dirty = false; md.toc = []; md.stats = [];
  setTimeout(() => {
    if (md.doc) return;
    if (view3d) { view3d.destroy(); view3d = null; }
    if (R.pdf && R.pdf.close) R.pdf.close();  /* the PDF's document, observers and work go with it */
    part('imgedit', 'unmount');
    mdBody.innerHTML = ''; freeDoc(d); paintToc(); syncTools();
  }, 500);
  document.title = 'StellarVisor'; if (NATIVE) N.win.title('StellarVisor');
  paintRecents();
}
$('#openList').addEventListener('click', e => {
  const x = e.target.closest('[data-close]'); if (x) { e.stopPropagation(); return closeOpen(x.dataset.close); }
  const r = e.target.closest('.op'); if (r) switchOpen(r.dataset.k);
});
/* Enter or Space on a row's name shows it, on its × closes it (each button's own click); Delete on either closes it */
$('#openList').addEventListener('keydown', e => {
  const r = e.target.closest('.op'); if (!r) return;
  if (e.key === 'Delete') { e.preventDefault(); closeOpen(r.dataset.k); }
});

/* ================= Home: the explorer ================= */
/* the greeting follows the hour each time Home shows (the app may stay open from morning to night) */
const paintHello = () => { const hr = new Date().getHours(); $('#hello').textContent = hr < 6 ? t('Good evening') : hr < 12 ? t('Good morning') : hr < 20 ? t('Good afternoon') : t('Good evening'); };
paintHello();
function paintCaps() {
  const mine = R.MODS.filter(m => inst.has(m.id)), n = mine.length;
  $('#caps').innerHTML = `<span class="hs-ics">${mine.slice(0, 5).map(m => appIcon(m, 'xs')).join('')}</span><span class="hs-t"><b>${n === 1 ? t('{n} viewer installed', { n }) : t('{n} viewers installed', { n })}</b> · ${t('everything works offline')}</span><button class="lnk" data-act="store">${t('See the store')}</button>`;
}
const ex = { cur: null, back: [], fwd: [], view: R.load('sr.exView', 'grid') === 'list' ? 'list' : 'grid', q: '', results: null, searching: false, sort: R.load('sr.sort', 'name') };
if (!['name', 'date', 'size', 'type'].includes(ex.sort)) ex.sort = 'name';  /* a saved way that isn't one: by name, with its check in the menu */
const SORTS = [['name', t('Name')], ['date', t('Date modified')], ['size', t('Size')], ['type', t('Type')]];
/* one collator, made once: localeCompare with options builds one per comparison (sorting a folder of 3000 files took
   over two seconds; ~75 ms with this) */
const NAME_ORDER = new Intl.Collator(R.i18n.locale, { numeric: true, sensitivity: 'base' });
const byName = (a, b) => NAME_ORDER.compare(a.name, b.name);
function sortNodes(list) {
  const k = ex.sort;
  return list.sort((a, b) => (b.dir - a.dir) || (k === 'date' ? (b.mtime || 0) - (a.mtime || 0) : k === 'size' ? (b.bytes || 0) - (a.bytes || 0)
    : k === 'type' ? R.ext(a.name).localeCompare(R.ext(b.name)) : 0) || byName(a, b));
}
const grid = $('#exGrid'), exQ = $('#exQ');
function exItems() {
  if (ex.q) {
    if (NATIVE) return ex.results || [];
    const q = norm(ex.q); return R.nodes.filter(n => n !== R.TREE && norm(n.name).includes(q)).slice(0, 80);
  }
  return sortNodes([...(ex.cur.children || [])]);
}
function card(n) {
  const m = n.dir ? null : R.modFor(n.name), need = needs(n), none = !n.dir && !m;
  const cnt = n.children ? n.children.length : 0;
  const meta = ex.q ? baseName(where(n) || '') : n.dir ? (n.children ? (cnt === 1 ? t('{n} item', { n: cnt }) : t('{n} items', { n: R.num(cnt) })) : t('Folder')) : `${n.size || ''}${n.ago ? ` · ${n.ago}` : ''}`;
  const kind = n.dir ? (isRoot(n) || n.ic === 'drive' ? t('Drive') : t('Folder')) : m ? m.kind : t('File');
  return `<button class="fi${need ? ' need' : ''}${none ? ' none' : ''}" data-id="${esc(n.id)}" title="${esc(n.real ? n.path : n.name)}${need ? ` · ${t('Coming soon: {name}', { name: esc(need.later || need.name) })}` : ''}">
    <span class="tw">${iconOf(n, 'xl')}${need ? `<em class="nb-dl">${ic('clock')}</em>` : ''}</span><b>${esc(dispName(n))}</b><em class="ty">${esc(kind)}</em><span class="mt">${esc(meta)}</span></button>`;
}
const GRID_MAX = 600;
function renderEx(animate, keepScroll) {
  if (!ex.cur) return;
  ex.seen = true;
  const y = grid.scrollTop;
  /* the file the keyboard is on stays focused when the list is drawn again (a folder read again on coming back to the
     window, a change of sort or view) */
  const fa = document.activeElement, fid = grid.contains(fa) && fa.closest('.fi') ? fa.closest('.fi').dataset.id : null;
  thumbQ.length = 0;
  const all = exItems(), items = all.slice(0, GRID_MAX);
  grid.classList.toggle('list', ex.view === 'list');
  grid.innerHTML = items.length ? items.map(card).join('') + (all.length > GRID_MAX ? `<p class="ex-more">${t('And {n} more items. Use search to find them.', { n: R.num(all.length - GRID_MAX) })}</p>` : '')
    : ex.searching ? `<div class="empty es es-sm"><b>${t('Searching…')}</b><p>${t('In your home folder and its subfolders.')}</p></div>`
    : `<div class="empty es es-sm"><b>${t('Nothing here')}</b><p>${ex.q ? t('No file is named “{q}”.', { q: esc(ex.q) }) : t('This folder is empty.')}</p></div>`;
  grid.scrollTop = keepScroll ? y : 0;
  /* gone from the list (a folder opened with Enter): the first file of the new list, so the keyboard stays in it */
  if (fid != null) { const all2 = $$('.fi', grid), el = all2.find(x => x.dataset.id === fid) || all2[0]; (el || grid).focus({ preventScroll: true }); }
  if (animate) assemble(grid, 0, 14, '.fi');
  watchThumbs(grid);
  $('#exBack').disabled = !ex.back.length; $('#exFwd').disabled = !ex.fwd.length; $('#exUp').disabled = !ex.cur.parent || !!ex.q;
  const path = R.pathOf(ex.cur);
  $('#crumbs').innerHTML = ex.q ? `<span class="crumb q">${ex.searching ? t('Searching…') : all.length === 1 ? t('{n} result', { n: 1 }) : t('{n} results', { n: R.num(all.length) })}</span>`
    : `<button class="crumb" data-home>${ic('home')}${t('Home')}</button>` + path.map(n => `${ic('chev', 'sepc')}<button class="crumb" data-id="${esc(n.id)}">${!n.parent ? ic(NATIVE ? 'drive' : 'desk') : iconOf(n)}${esc(dispName(n))}</button>`).join('');
  const cr = $('#crumbs'); cr.scrollLeft = cr.scrollWidth;
  /* the status line: what is in the folder (or the search) */
  const dirs = all.filter(n => n.dir).length, files = all.length - dirs, bytes = all.reduce((s, n) => s + (n.dir ? 0 : n.bytes || 0), 0);
  const foot = [all.length === 1 ? t('{n} item', { n: 1 }) : t('{n} items', { n: R.num(all.length) })];
  if (dirs) foot.push(dirs === 1 ? t('{n} folder', { n: 1 }) : t('{n} folders', { n: R.num(dirs) }));
  if (files) foot.push(files === 1 ? t('{n} file', { n: 1 }) : t('{n} files', { n: R.num(files) }));
  if (bytes) foot.push(R.bytes(bytes));
  $('#exFoot').innerHTML = `<span>${foot.join(' · ')}</span><span class="ef-hint">${ex.q ? t('In your home folder and its subfolders') : t('Right-click a file for more options · drag one here to open it')}</span>`;
  sideOn();
  $$(':scope > button', $('#exView')).forEach(b => { b.classList.toggle('on', b.dataset.v === ex.view); b.setAttribute('aria-pressed', String(b.dataset.v === ex.view)); });
  placeInd($('#exView'), !animate);
}
let exTok = 0;
async function exGo(n, push = true, done, fresh) {
  if (!n || !n.dir) return;
  const tok = ++exTok;
  if (NATIVE) {
    try { await loadDir(n); }
    catch (e) {
      /* a pinned folder that is gone (deleted, or on a drive taken out) can be unpinned from the message itself */
      const why = errText(e), gone = /os error [23]\b/.test(why) && isPinned(n);
      toast(t("Couldn't open this folder"), Object.assign({ sub: why, sound: 'error' }, gone ? { action: t('Unpin'), onAction: () => setPin(n, false) } : {}));
      /* the explorer had nothing to show yet, or was not on screen (a pinned folder that is gone, opened from the start
         page or the reader): back to the start page, not an empty explorer or the last folder it showed */
      if (tok === exTok && (!ex.seen || fresh) && hmMode === 'folder') homeMode('dash');
      return;
    }
  }
  if (tok !== exTok) return;
  if (done) done();
  /* the start folder, read while the app started but never shown, is not a place to go back to (Back from the first
     folder you opened went to Documents) */
  else if (push && ex.cur && ex.seen && n !== ex.cur) { ex.back.push(ex.cur); ex.fwd.length = 0; }
  ex.cur = n; ex.q = ''; ex.results = null; ex.searching = false; exQ.value = ''; renderEx(true);
}
grid.addEventListener('click', e => {
  const b = e.target.closest('.fi'); if (!b) return; const n = nodeOf(b.dataset.id); if (!n) return;
  n.dir ? exGo(n) : openNode(n);
});
grid.addEventListener('contextmenu', e => {
  const b = e.target.closest('.fi'); if (!b) return; e.preventDefault();
  $$('.fi.sel', grid).forEach(x => x.classList.remove('sel')); b.classList.add('sel');
  const n = nodeOf(b.dataset.id); if (n) openCtx(...ctxPoint(e, b), n);
});
$('#crumbs').addEventListener('click', e => { if (e.target.closest('.crumb[data-home]')) return homeMode('dash'); const b = e.target.closest('.crumb[data-id]'); if (b) exGo(nodeOf(b.dataset.id)); });
/* only while the explorer is on screen: on the start page Alt ← and the mouse's back button changed the hidden folder */
const exBack = () => { if (hmMode !== 'folder') return; if (!ex.back.length) { if (view === 'home' && hmMode === 'folder') homeMode('dash'); return; } const from = ex.cur, p = ex.back[ex.back.length - 1]; exGo(p, false, () => { ex.back.pop(); ex.fwd.push(from); }); };
const exFwd = () => { if (hmMode !== 'folder' || !ex.fwd.length) return; const from = ex.cur, p = ex.fwd[ex.fwd.length - 1]; exGo(p, false, () => { ex.fwd.pop(); ex.back.push(from); }); };
const exUp = () => { if (ex.cur && ex.cur.parent && !ex.q) exGo(ex.cur.parent); };
async function exRefresh() {
  if (ex.q) return runSearch();
  if (NATIVE) { try { await loadDir(ex.cur, true); } catch (e) { toast(t("Couldn't read this folder"), { sub: errText(e), sound: 'error' }); return; } }
  sound('refresh'); renderEx(true);
}
$('#exBack').addEventListener('click', exBack); $('#exFwd').addEventListener('click', exFwd); $('#exUp').addEventListener('click', exUp); $('#exRe').addEventListener('click', exRefresh);
let qT = 0, searchTok = 0;
function runSearch() {
  const q = ex.q;
  if (!q) { ex.results = null; ex.searching = false; renderEx(false); return; }
  if (!NATIVE) { renderEx(false); return; }
  const tok = ++searchTok; ex.searching = true; ex.results = null; renderEx(false);
  N.search((FS.places && FS.places.home) || ex.cur.path, q, 300).then(list => {
    if (tok !== searchTok) return;
    ex.results = list.map(fsNode); ex.searching = false; renderEx(false);
  }, e => { if (tok !== searchTok) return; ex.searching = false; ex.results = []; renderEx(false); toast(t('The search failed'), { sub: errText(e), sound: 'error' }); });
}
exQ.addEventListener('input', () => { clearTimeout(qT); qT = setTimeout(() => { ex.q = exQ.value.trim(); runSearch(); }, NATIVE ? 260 : 60); });
exQ.addEventListener('keydown', e => { if (e.key === 'Escape' && exQ.value && !e.isComposing) { e.stopPropagation(); exQ.value = ''; ex.q = ''; searchTok++; ex.searching = false; renderEx(true); } });
$('#exSort').addEventListener('click', e => {
  const r = e.currentTarget.getBoundingClientRect();
  /* the way in use has its check; the others keep its room empty, so the names line up */
  showMenu(r.left - 140, r.bottom + 6, SORTS.map(([k, t]) => [k === ex.sort ? 'check' : null, t, () => { ex.sort = k; R.save('sr.sort', k); sound('tab_switch'); renderEx(true); }, null, k === ex.sort ? 'acc' : '']), e.currentTarget);
});
/* the keyboard in the grid: arrows move, Enter opens, a letter jumps to the next name that starts with it */
grid.addEventListener('keydown', e => {
  if (e.altKey || typeof e.key !== 'string') return;  /* (a keydown without a key: the webview's autofill) */
  const items = $$('.fi', grid), i = items.indexOf(document.activeElement); if (i < 0) return;
  let j = -1;
  if (e.key === 'ArrowRight') j = i + 1; else if (e.key === 'ArrowLeft') j = i - 1;
  else if (e.key === 'Home') j = 0; else if (e.key === 'End') j = items.length - 1;
  else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    /* each card measured once (it was measured again for every comparison: thousands of rects a key in a big folder) */
    const rs = items.map(x => x.getBoundingClientRect()), r = rs[i], down = e.key === 'ArrowDown';
    const row = rs.map((q, k) => k).filter(k => (down ? rs[k].top > r.top + 4 : rs[k].top < r.top - 4));
    const top = row.length ? rs[row[down ? 0 : row.length - 1]].top : 0, target = row.filter(k => rs[k].top === top);
    if (target.length) j = target.reduce((best, k) => (Math.abs(rs[k].left - r.left) < Math.abs(rs[best].left - r.left) ? k : best));
  } else if (e.key.length === 1 && /\S/.test(e.key) && !e.ctrlKey && !e.altKey && !e.metaKey) {
    const ch = norm(e.key), order = [...items.slice(i + 1), ...items.slice(0, i + 1)];
    const hit = order.find(x => norm(x.querySelector('b').textContent).startsWith(ch)); if (hit) j = items.indexOf(hit);
  } else return;
  e.preventDefault();
  if (j >= 0 && j < items.length) { items[j].focus({ preventScroll: true }); items[j].scrollIntoView({ block: 'nearest' }); sound('focus_move'); }
});
$('#exView').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b || b.dataset.v === ex.view) return;
  ex.view = b.dataset.v; R.save('sr.exView', ex.view); sound('tab_switch'); setOn($('#exView'), b); renderEx(true);
});
/* back on Home (or back in the window): a folder listed a while ago is read again, so new files show up */
const listSig = n => (n.children || []).map(c => `${c.name}|${c.mtime || 0}|${c.bytes || 0}`).join('/');
const freshen = () => {
  if (!NATIVE || view !== 'home' || hmMode !== 'folder' || !ex.cur || ex.q || Date.now() - (ex.cur.loaded || 0) < 4000) return;
  const before = listSig(ex.cur), cur = ex.cur;
  loadDir(cur, true).then(() => { if (view === 'home' && !ex.q && ex.cur === cur && listSig(cur) !== before) renderEx(false, true); }, () => {});
};
enter.home = () => { paintHello(); sideOn(); paintRecents(); freshen(); };
addEventListener('focus', freshen);

/* ---------- opening things ---------- */
async function openPath(path, o = {}) {
  let e;
  /* only a file that is gone leaves the recent list: one on a network share or a drive out of reach for now, or that
     can't be read (permissions), stays, and the message says why (every failure was "Can't find the file" and dropped it) */
  try { e = await N.stat(path); } catch (err) {
    const why = errText(err), gone = /os error [23]\b/.test(why);
    toast(gone ? t("Can't find the file") : t("Couldn't open the file"), { sub: gone ? path : `${baseName(path)}: ${why}`, sound: 'error' });
    if (gone) dropRecent(path); return;
  }
  return openNode(fsNode(e), o);
}
function openNode(n, o = {}) {
  if (!n) return;
  if (n.dir) return openFolder(n);
  if (n.file) return openBrowserFile(n.file, o);
  const m = R.modFor(n.name), kind = R.kindFor(n.name);
  if (o.cv || (!m && cvFor(n.name))) return openDoc(n, 'community', Object.assign({}, o, { cv: o.cv || cvFor(n.name) }));
  if (!m) {
    toast(t("StellarVisor doesn't open .{ext} files yet", { ext: R.ext(n.name) || n.name }), { sub: NATIVE ? t("You can open it with the system's app.") : t('Programs open with the system.'), sound: 'unavailable',
      action: NATIVE && n.real ? t('Show in folder') : null, onAction: () => N.reveal(n.path) });
    return;
  }
  if (!kind) { setFocus(false, { instant: true }); openDetail(m, { file: n }); return; }
  return openDoc(n, kind, o);
}
/* the dock's Document and a module's Open with nothing open: the system's dialog in the app, a sample in the preview */
const SAMPLE = { md: 'Welcome.md', code: 'main.rs', json: 'config.json', sheet: 'november-sales.csv', img: 'Nebula.png', pdf: 'Quarterly report.pdf', doc: 'Rental agreement.docx', book: 'Lighthouse tales.epub',
  mail: 'Invoice 0042.eml', zip: 'trip-photos.zip', font: 'Unbounded.woff2', '3d': 'gear.stl', sqlite: 'inventory.sqlite', log: 'server.log', mermaid: 'release-flow.mmd', subs: 'Night train.srt', ical: 'Team calendar.ics', vcard: 'Contacts.vcf',
  audio: 'Night drive.mp3', video: 'Harbor timelapse.mp4', diff: 'fix-login.patch', cert: 'example.org.crt', exe: 'installer.exe', evtx: 'Application.evtx',
  mht: 'Saved article.mht', prof: 'page-load.cpuprofile', gcode: 'Vase.gcode', slides: 'Reading report Q4.pptx', notebook: 'reading-habits.ipynb',
  bank: 'Statement Sep-Nov 2026.ofx', invoice: 'Invoice RE-2026-0412.xml' };
function openSomething(modId) {
  if (md.doc && (!modId || (R.modFor(md.doc.name) || {}).id === modId)) return go('md');
  if (NATIVE) return pickFile();
  /* a viewer without a sample named above: the first file of the sample disk it opens */
  openNode(R.nodeByName(SAMPLE[modId || 'md']) || R.nodes.find(n => !n.dir && (R.modFor(n.name) || {}).id === modId && R.kindFor(n.name)));
}
function pickFile() {
  if (!NATIVE) return $('#picker').click();
  N.openDialog().then(p => { const path = Array.isArray(p) ? p[0] : p && typeof p === 'object' ? p.path : p; if (path) openPath(path, { focus }); },
    e => toast(t("Couldn't open the dialog"), { sub: errText(e), sound: 'error' }));
}

/* ================= the store ================= */
const st = { page: 'mine', nav: 'mine', origin: 'official', mod: null, file: null, back: null, q: '', slide: 0, sort: R.load('sr.storeSort', 'pop') === 'az' ? 'az' : 'pop' };
/* the store's lists: the most popular first (the official chart, R.TOP; a community viewer's stars), or by name */
const TEXT_ORDER = new Intl.Collator(R.i18n.locale, { sensitivity: 'base' });
const byText = (a, b) => TEXT_ORDER.compare(String(a), String(b));
const popOf = id => { const i = R.TOP.indexOf(id); return i < 0 ? 999 : i; };
const sortMods = list => [...list].sort(st.sort === 'az' ? (a, b) => byText(a.name, b.name) : (a, b) => popOf(a.id) - popOf(b.id) || byText(a.name, b.name));
const sortCtl = () => `<label class="st-sort"><span>${t('Sort')}</span><select class="wsel" data-ssort aria-label="${t('Sort')}">
  <option value="pop"${st.sort === 'pop' ? ' selected' : ''}>${t('Most popular')}</option><option value="az"${st.sort === 'az' ? ' selected' : ''}>${t('Name (A–Z)')}</option></select></label>`;
document.addEventListener('change', e => {
  const s = e.target.closest('[data-ssort]'); if (!s) return;
  st.sort = s.value === 'az' ? 'az' : 'pop'; R.save('sr.storeSort', st.sort); R.sound('tab_switch');
  storeShow(st.page, { instant: true, keepScroll: true, mod: st.mod });
});
const stPage = $('#stPage'), stScroll = $('#stScroll'), snav = $('#snav');
const SNAV = [['mine', t('Installed'), 'apps'], ['discover', t('Discover'), 'compass'], t('Categories'), ['cat:docs', t('Documents'), 'doc'], ['cat:media', t('Images and media'), 'img'], ['cat:data', t('Data'), 'sheet'], ['cat:code', t('Code'), 'code']];
const PAGE_NAME = { discover: t('Discover'), 'cat:docs': t('Documents'), 'cat:media': t('Images and media'), 'cat:data': t('Data'), 'cat:code': t('Code'), mine: t('Installed'), community: t('Community'), search: t('Results'), home: t('Home'), md: t('Document') };
function paintSnav() {
  snav.innerHTML = '<i class="ind"></i>' + SNAV.map(it => typeof it === 'string' ? `<span class="sn-lbl">${it}</span>`
    : `<button data-sp="${it[0]}">${ic(it[2])}<span>${it[1]}</span>${it[0] === 'mine' ? `<em class="bd">${inst.size}</em>` : ''}</button>`).join('');
  markSnav(true);
}
function markSnav(instant) {
  const key = st.q || st.origin === 'community' ? null : st.nav;
  $$('button', snav).forEach(b => { b.classList.toggle('on', b.dataset.sp === key); if (b.dataset.sp === key) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
  const on = $('button.on', snav), ind = $('.ind', snav); if (!ind) return;
  /* measured only while the store's panel shows (hidden it measures nothing, and asking laid the page out: at the start
     and at every resize); it is placed again when the panel comes */
  if (!on || sidePane !== 'store' || !on.offsetHeight) { ind.style.opacity = 0; return; }
  if (instant) ind.style.transition = 'none';
  ind.style.opacity = 1; ind.style.height = `${on.offsetHeight}px`; ind.style.transform = `translateY(${on.offsetTop}px)`;
  if (instant) { void ind.offsetWidth; ind.style.transition = ''; }
}
function paintStFoot() {
  $('#stFoot').innerHTML = `<div class="seg orig" id="stOrigin"><i class="ind"></i><button data-origin="official"${st.origin === 'official' ? ' class="on"' : ''}>${t('Official')}</button><button data-origin="community"${st.origin === 'community' ? ' class="on"' : ''}>${t('Community')}</button></div>
    <span>${st.origin === 'official' ? t('{n} viewers · {size} · offline', { n: inst.size, size: R.mb(includedMB()) }) : t('Made by other people')}</span>`;
  requestAnimationFrame(() => placeInd($('#stOrigin'), true));
}
/* Oficiales: what comes with StellarVisor; Comunidad: what others make (its page says what is coming) */
function setOrigin(o) {
  if (o !== st.origin) { st.origin = o; paintStFoot(); }
  /* coming back to a Community that failed tries again (it kept showing the old failure until Try again) */
  if (o === 'community' && comm.error && !comm.loading) comm.error = null;
  storeShow(o === 'community' ? 'community' : st.nav);
}
document.addEventListener('click', e => { const b = e.target.closest('[data-origin]'); if (b) setOrigin(b.dataset.origin); });
snav.addEventListener('click', e => { const b = e.target.closest('button[data-sp]'); if (!b) return; $('#stQ').value = ''; st.q = ''; if (st.origin !== 'official') { st.origin = 'official'; paintStFoot(); } storeShow(b.dataset.sp); });
let sqT = 0;
$('#stQ').addEventListener('input', () => { clearTimeout(sqT); sqT = setTimeout(() => { st.q = $('#stQ').value.trim(); st.q ? storeShow('search', { quick: true }) : storeShow(st.nav, { quick: true }); }, 80); });
/* Esc empties the search, as in the explorer, and the section you were on comes back */
$('#stQ').addEventListener('keydown', e => { if (e.key !== 'Escape' || !e.target.value || e.isComposing) return; e.stopPropagation(); clearTimeout(sqT); e.target.value = ''; if (st.q) { st.q = ''; storeShow(st.nav, { quick: true }); } });

/* the button: Abrir for what is included, Pronto for what is coming (nothing pretends to download) */
const getBtn = (m, size = '') => inst.has(m.id) ? `<button class="get open ${size}" data-openmod="${m.id}">${R.tc('action', 'Open')}</button>` : `<button class="get soon ${size}" data-soon="${m.id}">${t('Soon')}</button>`;
const gb = (m, size = '') => `<span class="gb" data-m="${m.id}">${getBtn(m, size)}</span>`;
const winMock = kind => `<div class="sh-win"><div class="sh-bar"><i></i><i></i><i></i></div><div class="sh-body">${R.mock ? R.mock(kind) : ''}</div></div>`;
const badge = m => inst.has(m.id) ? `<span class="mbadge ok">${t('Included')}</span>` : `<span class="mbadge">${t('Soon')}</span>`;
/* a viewer's card, row or tile opens its page wherever it is clicked; for the keyboard and screen readers its name is the
   button that does it, beside the card's own Open or Soon button (the card itself was a button holding that one, a
   control within a control) */
const cardName = (m, inner) => `<button class="cd-n" data-detail="${m.id}">${inner}</button>`;
const appCard = m => `<div class="acard" data-detail="${m.id}">${appIcon(m, 'lg')}${cardName(m, `<b>${m.name}</b>`)}<small>${R.CAT[m.cat].t}</small>${gb(m)}</div>`;
/* a module as a card: icon, name, what it does, and its button */
const modCard = m => `<div class="mcard" data-asm data-detail="${m.id}">${appIcon(m, 'md')}<span class="mc-t">${cardName(m, `<b>${m.name}</b>`)}<small>${m.blurb}</small><span class="mc-f">${badge(m)}${gb(m)}</span></span></div>`;
const appRow = (m, extra = '') => `<div class="arow" data-asm data-detail="${m.id}">${appIcon(m, 'md')}<span class="ar-t">${cardName(m, `<b>${m.name}${badge(m)}</b>`)}<small>${m.blurb}</small><span class="ar-ext">${m.ext.slice(0, 6).map(e => '.' + e).join('  ')}${m.ext.length > 6 ? '  …' : ''}</span></span>${extra}${gb(m)}</div>`;
function shelf(s) {
  return `<section data-asm><div class="s-head"><div><h2>${s.t}</h2><p>${s.p}</p></div><div class="s-nav"><button class="nb" data-shelf="-1" aria-label="${t('Show previous')}">${ic('back')}</button><button class="nb" data-shelf="1" aria-label="${t('Show next')}">${ic('fwd')}</button></div></div>
    <div class="shelf">${s.ids.map(id => appCard(R.modById(id))).join('')}</div></section>`;
}
/* today's date over Discover: one formatter, made the first time (toLocaleDateString with options built one at every
   paint, and the page is painted again at each sort, install or late star count) */
let TODAY_F = null;
function pgDiscover() {
  const today = (TODAY_F || (TODAY_F = new Intl.DateTimeFormat(R.i18n.locale, { weekday: 'long', day: 'numeric', month: 'long' }))).format(new Date());
  const hero = `<div class="hero-c" data-asm>${R.HERO.map((h, i) => { const m = R.modById(h.mod);
    return `<div class="hs${i === st.slide ? ' on' : ''}" style="--tone:${R.TONE[m.tone]}"><div class="hs-t"><span class="chip ${inst.has(m.id) ? 'ok' : 'acc'}">${h.eyebrow}</span><h2>${h.title}</h2><p>${h.sub}</p>
      <div class="hs-app">${appIcon(m, 'sm')}<span><b>${m.name}</b><small>${R.CAT[m.cat].t}</small></span>${gb(m)}<button class="lnk" data-detail="${m.id}">${t('See more')}</button></div></div>
      <div class="hs-art">${winMock(h.shot)}</div></div>`; }).join('')}
    <div class="hc-dots">${R.HERO.map((_, i) => `<button data-slide="${i}" class="${i === st.slide ? 'on' : ''}"${i === st.slide ? ' aria-current="true"' : ''} aria-label="${t('Featured {n}', { n: i + 1 })}"><i></i></button>`).join('')}</div></div>`;
  const all = R.TOP.map(R.modById).filter(Boolean);
  const chart = `<section data-asm><div class="s-head"><div><h2>${t('All viewers')}</h2><p>${t('All {n} at a glance', { n: all.length })}</p></div>${sortCtl()}</div>
    <div class="mgrid">${sortMods(all).map(modCard).join('')}</div></section>`;
  const editorial = `<section class="edit-card" data-asm data-detail="code"><div><span class="chip acc">${ic('code')}${t('For programmers')}</span><h2>${t('50 languages, one reader')}</h2>
    <p>${t('Python, Rust, TypeScript, Go, C#, SQL and more, each with its own colors and line numbers. Switch to editing with one click and save with Ctrl S.')}</p><button class="btn pri" data-detail="code">${t('See {name}', { name: R.modById('code').name })}</button></div>
    <div class="ec-art">${R.LANGS.slice(0, 12).map((l, i) => `<span class="lgi" style="--i:${i}" title="${esc(l[1])}">${fic(R.fileIcon('x.' + l[4][0]))}</span>`).join('')}</div></section>`;
  return `<div class="st-head" data-asm><div><div class="eyebrow"><i></i>${today[0].toUpperCase() + today.slice(1)}</div><h1>${t('Discover')}</h1></div></div>
    ${hero}${shelf(R.SHELVES[0])}${chart}${editorial}${R.SHELVES.slice(1).map(shelf).join('')}`;
}
function pgCat(c) {
  const C = R.CAT[c], list = sortMods(R.MODS.filter(m => m.cat === c));
  const n = list.filter(m => inst.has(m.id)).length;
  const eyebrow = [n ? (n === 1 ? t('1 included') : t('{n} included', { n })) : '', list.length - n ? t('{n} on the way', { n: list.length - n }) : ''].filter(Boolean).join(', ');
  return `<div class="st-head" data-asm><div><div class="eyebrow"><i></i>${eyebrow}</div><h1>${C.t}</h1><p>${C.p}</p></div>${sortCtl()}</div><div class="rows2">${list.map(m => appRow(m)).join('')}</div>`;
}
function pgMine() {
  const list = sortMods(R.MODS.filter(m => inst.has(m.id)));
  return `<div class="st-head" data-asm><div><h1>${t('Installed')}</h1><p>${t('The {n} official viewers come with StellarVisor {version} ({size}), ready and offline. They update along with the app.', { n: list.length, version: R.VERSION, size: R.mb(includedMB()) })}</p></div>${sortCtl()}</div>
    <div class="mgrid">${list.map(modCard).join('')}</div>${comm.installed.size ? `<section data-asm><div class="s-head"><div><h2>${t('From the Community')}</h2><p>${t('Viewers other people made, installed by you.')}</p></div></div><div class="mgrid">${[...comm.installed].map(([id, man]) => Object.assign({}, man, { id })).sort((a, b) => byText(cvText(a, 'name'), cvText(b, 'name'))).map(v => cvCard(v, true)).join('')}</div></section>` : ''}`;
}
/* ================= Community: viewers other people make (src-tauri/src/community.rs) =================
   The catalog is a public GitHub repository: catalog.json lists each viewer (its files and their SHA-256) and each
   viewer has an issue there, whose 👍 are its stars and whose comments are its comments (read without an account;
   rating and commenting happen on GitHub, in the browser). StellarVisor goes online for this only while Community is
   open. A community viewer runs in a sandboxed frame of its own: it gets the one file you open with it, nothing else. */
const COMMUNITY_REPO = 'estebanarosemena/StellarVisor-Community';
/* another catalog (sr.communityBase, for making viewers): a web address, its last slash added (anything else was fetched as
   a relative path) */
const C_RAW = (b => (typeof b === 'string' && /^https?:\/\/\S+$/.test(b) ? b.replace(/\/?$/, '/') : null))(R.load('sr.communityBase', null)) || `https://raw.githubusercontent.com/${COMMUNITY_REPO}/main/`;
const C_WEB = `https://github.com/${COMMUNITY_REPO}`;
const comm = { catalog: null, issues: {}, at: 0, loading: false, error: null, installed: new Map(), busy: new Set() };
const CV_FILES = /^(viewer\.html|manifest\.json|icon\.svg|icon\.png)$/;
const cvUrl = id => `${/Windows/.test(navigator.userAgent) ? 'http://viewer.localhost' : 'viewer://localhost'}/${encodeURIComponent(id)}/viewer.html`;
const cvText = (v, k) => String((v && v.i18n && v.i18n[R.i18n.lang] && v.i18n[R.i18n.lang][k]) || (v && v[k]) || '');
const cvExts = v => (Array.isArray(v && v.extensions) ? v.extensions : []).map(e => String(e).toLowerCase().replace(/^\./, '')).filter(e => /^([a-z0-9]{1,12}|\*)$/.test(e)).slice(0, 24);
const cvTone = id => { let h = 0; for (const c of String(id)) h = (h * 31 + c.charCodeAt(0)) >>> 0; return Object.values(R.TONE)[h % Object.values(R.TONE).length]; };
const openUrl = u => { if (NATIVE) N.openUrl(u).catch(() => {}); else window.open(u, '_blank', 'noopener'); };
const hex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
/* a request to GitHub that gives up after 15 s (a connection that hangs left the page on "Loading…" for good) */
const fetchSoon = (url, o = {}) => {
  const ac = new AbortController(), tm = setTimeout(() => ac.abort(), 15e3);
  return fetch(url, Object.assign({}, o, { signal: ac.signal })).then(async r => { const body = r.ok ? await r.json() : null; return { r, body }; }).finally(() => clearTimeout(tm));
};
/* comm.error says what went wrong, so the page tells it as it is: no connection (net), GitHub answered without the
   catalog (http, with its code; the page used to blame the connection for a catalog that wasn't there) or a catalog
   it can't read (bad) */
async function commLoad(force) {
  if (comm.loading || (!force && comm.catalog && Date.now() - comm.at < 10 * 60e3)) return;
  comm.loading = true; comm.error = null;
  try {
    let got; try { got = await fetchSoon(`${C_RAW}catalog.json`, { cache: 'no-store' }); } catch (e) { throw { why: e instanceof SyntaxError ? 'bad' : 'net' }; }
    if (!got.r.ok) throw { why: 'http', code: got.r.status };
    const cat = got.body; if (!cat || !Array.isArray(cat.viewers)) throw { why: 'bad' };
    comm.catalog = cat.viewers.filter(v => v && /^[a-z0-9][a-z0-9-]{0,47}$/.test(v.id) && v.files && typeof v.files['viewer.html'] === 'string' && typeof v.files['manifest.json'] === 'string');
    comm.at = Date.now();
  } catch (e) { comm.error = e && e.why ? e : { why: 'net' }; }
  /* the stars and comments: waited for a moment (the list comes sorted by them), never longer (it showed nothing while
     the API hung); late ones redraw the list where it is */
  let late = false;
  const stars = !comm.catalog || comm.error ? null : fetchSoon(`https://api.github.com/repos/${COMMUNITY_REPO}/issues?labels=viewer&state=all&per_page=100`, { headers: { Accept: 'application/vnd.github+json' } })
    .then(({ body }) => {
      if (Array.isArray(body)) for (const i of body) if (i && i.number) comm.issues[i.number] = { stars: (i.reactions && +i.reactions['+1']) || 0, comments: +i.comments || 0, url: /^https:\/\/github\.com\//.test(i.html_url) ? i.html_url : '' };  /* handed to the system to open: a web page on GitHub, nothing else */
      if (late) repaintComm(true);
    }, () => { /* stars and comments come next time */ });
  if (stars) await Promise.race([stars, new Promise(r => setTimeout(r, 2500))]);
  late = true;
  comm.loading = false;
  repaintComm();
}
async function commInstalled() {
  if (!NATIVE) return;
  try { const list = await N.community.list(); comm.installed = new Map(list.map(x => [x.id, x.manifest || {}])); } catch { comm.installed = new Map(); }
}
/* still: drawn again where it is, without assembling (the stars that came late, a button that changed: every card
   flew in again when one viewer was installed or removed) */
const repaintComm = still => { if (view === 'store' && (st.page === 'community' || st.page === 'mine')) storeShow(st.page, still ? { instant: true, keepScroll: true } : { quick: true, keepScroll: true }); };
async function commInstall(v) {
  if (!NATIVE) { toast(t('Community viewers install in the app'), { sub: t('The preview in a browser only shows the catalog.'), sound: 'unavailable' }); return; }
  if (comm.busy.has(v.id)) return;
  comm.busy.add(v.id); repaintComm(true);
  try {
    const files = [];
    for (const [name, sha] of Object.entries(v.files)) {
      if (!CV_FILES.test(name)) continue;
      const base = /^[a-z0-9/-]{1,80}$/.test(v.path || '') ? v.path : `viewers/${v.id}`;
      const r = await fetch(`${C_RAW}${base}/${name}`, { cache: 'no-store' }); if (!r.ok) throw new Error(`${name}: HTTP ${r.status}`);
      const buf = await r.arrayBuffer();
      if (hex(await crypto.subtle.digest('SHA-256', buf)) !== String(sha).toLowerCase()) throw new Error(t("{name} doesn't match the catalog", { name }));
      files.push([name, Array.from(new Uint8Array(buf))]);
    }
    await N.community.install(v.id, files); await commInstalled();
    toast(t('{name} installed', { name: cvText(v, 'name') }), { sub: t('Files it reads open with it, and any file can be opened with it from the right-click menu.'), sound: 'success' });
  } catch (e) { toast(t("Couldn't install {name}", { name: cvText(v, 'name') }), { sub: errText(e), sound: 'error' }); }
  comm.busy.delete(v.id); repaintComm(true);
}
async function commRemove(id) {
  try { await N.community.remove(id); await commInstalled(); toast(t('Viewer removed'), { sound: 'delete' }); }
  catch (e) { toast(t("Couldn't remove it"), { sub: errText(e), sound: 'error' }); }
  repaintComm(true);
}
/* the installed community viewer for a file: one that names its extension (a viewer for every file, "*", only from
   the right-click menu) */
const cvFor = name => { const e = R.ext(name).toLowerCase(); for (const [id, m] of comm.installed) if (cvExts(m).includes(e)) return id; return null; };
const cvAll = name => { const e = R.ext(name).toLowerCase(); return [...comm.installed].filter(([, m]) => { const x = cvExts(m); return x.includes(e) || x.includes('*'); }); };
const cvTile = v => `<span class="appic a-md cv-ic" style="--tone:${cvTone(v.id)}" aria-hidden="true"><b>${esc(cvText(v, 'name').slice(0, 1).toUpperCase() || '?')}</b></span>`;
function cvCard(v, installedOnly) {
  const is = comm.installed.has(v.id), busy = comm.busy.has(v.id), iss = comm.issues[v.issue] || {}, exts = cvExts(v);
  const by = v.author ? t('by {author}', { author: esc(String(v.author).slice(0, 40)) }) : '';
  return `<div class="mcard cmv" data-asm>${cvTile(v)}<span class="mc-t"><b>${esc(cvText(v, 'name').slice(0, 48))}</b><small>${esc(cvText(v, 'description').slice(0, 160))}</small>
    <span class="cv-meta">${[by, exts.map(e => (e === '*' ? t('any file') : `.${esc(e)}`)).slice(0, 5).join(' ')].filter(Boolean).join(' · ')}</span>
    <span class="mc-f">${installedOnly ? '<span class="mbadge">' + t('Community') + '</span>' : `<button class="cv-rate" data-crate="${esc(v.id)}" title="${esc(t('Rate and comment on GitHub'))}">${ic('sparkle')}<span>${R.num(iss.stars || 0)}</span><i></i><span>${iss.comments === 1 ? t('1 comment') : t('{n} comments', { n: R.num(iss.comments || 0) })}</span></button>`}
    <span class="gb">${is ? `<button class="get open" data-cremove="${esc(v.id)}">${t('Remove')}</button>` : `<button class="get" data-cinstall="${esc(v.id)}"${busy ? ' disabled' : ''}>${busy ? t('Installing…') : t('Get')}</button>`}</span></span></span></div>`;
}
function pgCommunity() {
  if (!comm.catalog && !comm.error && !comm.loading) commLoad();
  /* the sort only once there is a list to sort */
  const head = `<div class="st-head" data-asm><div><h1>${t('Community')}</h1><p>${t('Viewers made by other people. Each one runs apart from StellarVisor: it gets the file you open with it, never your disk or the internet.')}</p></div>
    <div class="cm-acts">${comm.catalog && comm.catalog.length > 1 ? sortCtl() : ''}<button class="btn sec" data-cweb="make">${ic('code')}${t('Make your own viewer')}</button></div></div>`;
  if (!comm.catalog) {
    const er = comm.error;
    const [title, text] = !er ? [] : er.why === 'http' ? [t("The Community isn't available right now"), t("GitHub answered, but the Community's catalog isn't there (error {code}). It's not your connection: try again later.", { code: er.code }).replace(` ${er.code}`, `\u00a0${er.code}`)]  /* "error 404" on one line (a no-break space, written as an escape) */
      : er.why === 'bad' ? [t("Couldn't load the Community"), t("The Community's catalog came in a form StellarVisor can't read. Try again later.")]
      : [t("Couldn't load the Community"), t("Couldn't reach GitHub. Check your connection and try again.")];
    return head + (er ? `<div class="empty es" data-asm role="alert"><b>${title}</b><p>${text}</p><div class="es-act"><button class="btn sec sm" data-cretry>${ic('refresh')}${t('Try again')}</button></div></div>`
      : `<div class="empty es" data-asm role="status"><b>${t('Loading the Community…')}</b><p>${t('From GitHub, only while this page is open.')}</p></div>`);
  }
  const stars = v => (comm.issues[v.issue] || {}).stars || 0;
  const list = [...comm.catalog].sort(st.sort === 'az' ? (a, b) => byText(cvText(a, 'name'), cvText(b, 'name')) : (a, b) => stars(b) - stars(a) || byText(cvText(a, 'name'), cvText(b, 'name')));
  return head + (list.length ? `<div class="mgrid">${list.map(v => cvCard(v)).join('')}</div>`
    : `<div class="empty es" data-asm><b>${t('No community viewers yet')}</b><p>${t('Be the first: make one and publish it.')}</p></div>`)
    + `<p class="cv-note" data-asm>${t('Stars are the 👍 on each viewer\'s page on GitHub; rating and commenting happen there.')}</p>`;
}
const cvByIdCat = id => (comm.catalog || []).find(v => v.id === id) || (comm.installed.has(id) ? Object.assign({ id }, comm.installed.get(id)) : null);
function cvClick(d) {
  if (d.cinstall) { const v = cvByIdCat(d.cinstall); if (v) commInstall(v); return true; }
  if (d.cremove) { commRemove(d.cremove); return true; }
  if (d.crate) { const v = cvByIdCat(d.crate); const u = v && ((comm.issues[v.issue] || {}).url || (v.issue ? `${C_WEB}/issues/${+v.issue}` : C_WEB)); if (u) openUrl(u); return true; }
  if (d.cweb) { openUrl(`${C_WEB}#make-your-own-viewer`); return true; }
  if ('cretry' in d) { comm.error = null; commLoad(true); repaintComm(); return true; }
  return false;
}
/* the reader: a community viewer in its sandboxed frame, handed the file once it says it is ready */
let cvFrame = null;
function renderCommunity() {
  const d = md.doc, man = comm.installed.get(d.cv) || {};
  mdBody.innerHTML = `<div class="pg wide cv-pg"><iframe class="cv-frame" sandbox="allow-scripts" referrerpolicy="no-referrer" title="${esc(cvText(man, 'name') || d.cv)}" src="${cvUrl(d.cv)}"></iframe></div>`;
  const fr = $('.cv-frame', mdBody); let sent = false;
  const send = () => {
    if (sent || !fr.contentWindow) return; sent = true;
    const bytes = new Uint8Array(d.cvBuf || new ArrayBuffer(0)).slice().buffer;
    fr.contentWindow.postMessage({ type: 'open', name: d.name, bytes, lang: R.i18n.lang, paper: md.paper, mode: R.ROOT.dataset.mode }, '*', [bytes]);
    /* handed over once: the frame and the file's bytes are not held here after the document goes */
    if (cvFrame && cvFrame.send === send) cvFrame = null;
  };
  cvFrame = { win: fr.contentWindow, send };
  fr.addEventListener('load', () => setTimeout(send, 400));
  md.stats = [[cvText(man, 'name') || d.cv, t('community viewer'), t('Opened with {name}, from the Community', { name: cvText(man, 'name') || d.cv })]];
}
addEventListener('message', e => { if (cvFrame && e.source === cvFrame.win && e.data && e.data.type === 'ready') cvFrame.send(); });

function pgSearch() {
  /* the formats with their dot, so ".epub" finds the viewer as "epub" does (it found nothing) */
  const q = norm(st.q), list = sortMods(R.MODS).filter(m => norm(`${m.name} ${m.blurb} ${m.kind} ${m.ext.map(e => `.${e}`).join(' ')} ${R.CAT[m.cat].t}`).includes(q));
  return `<div class="st-head" data-asm><div><h1>“${esc(st.q)}”</h1><p>${list.length === 1 ? t('{n} viewer', { n: 1 }) : t('{n} viewers', { n: list.length })}</p></div>${list.length > 1 ? sortCtl() : ''}</div>
    ${list.length ? `<div class="rows2">${list.map(m => appRow(m)).join('')}</div>` : `<div class="empty es" data-asm><b>${t('No results')}</b><p>${t('Try a format, like pdf or csv.')}</p></div>`}`;
}
/* the formats a module opens today (an included module may list some that come later) */
const opensExt = m => m.builtin ? m.ext.filter(e => R.kindFor(`x.${e}`)) : m.ext;
function pgDetail(m) {
  const has = inst.has(m.id), f = st.file, C = R.CAT[m.cat];
  const related = R.MODS.filter(x => x.cat === m.cat && x !== m).slice(0, 6);
  return `<button class="st-back" data-back>${ic('back')}${PAGE_NAME[st.back] || t('Discover')}</button>
    ${f ? (opens => `<div class="dt-need${opens ? ' ok' : ''}" data-asm>${iconOf(f)}<span><b>${esc(f.name)}</b><small>${opens ? t('This viewer opens it.') : has ? t('{name} will open .{ext} files in an upcoming version.', { name: esc(m.name), ext: esc(R.ext(f.name)) }) : t('.{ext} files will open with {name}, which arrives in an upcoming version.', { ext: esc(R.ext(f.name)), name: m.name })}</small></span>${f.real && NATIVE ? `<button class="btn sec sm" data-reveal>${ic('open')}${t('Show in folder')}</button>` : ''}</div>`)(has && !!R.kindFor(f.name)) : ''}
    <div class="dt-head" data-asm>${appIcon(m, 'xl')}<div class="dt-t"><h1>${m.name}</h1><p>${m.blurb}</p><div class="by">${ic('shield')}Stellar · ${has ? t('included in StellarVisor {version}', { version: R.VERSION }) : t('on the way')}</div>
      <div class="dt-acts">${gb(m, 'lg')}<small>${has ? t('Comes with the app, no downloads') : t('Arrives in an upcoming version')}</small></div></div></div>
    <div class="dt-strip" data-asm>
      <div><span>${t('Status')}</span><b>${has ? t('Included') : t('Soon')}</b><small>${has ? t('since {version}', { version: m.ver }) : t('on the way')}</small></div>
      <div><span>${t('Formats')}</span><b>${opensExt(m).length}</b><small>${opensExt(m).slice(0, 3).map(e => '.' + e).join(' ')}</small></div>
      <div><span>${t('Category')}</span>${ic(C.ic)}<small>${C.t}</small></div>
      <div><span>${t('Size')}</span><b>${R.mb(m.size).replace(' ', '\u00a0')}</b><small>${has ? t('in the app') : t('approximate')}</small></div>
      <div><span>${t('Connection')}</span>${ic('offline')}<small>${t('Not needed')}</small></div>
      <div><span>${t('Developer')}</span>${ic('shield')}<small>Stellar</small></div>
    </div>
    <section class="dt-sec" data-asm><h3>${t('Preview')}</h3><div class="shots">${m.shots.map(([cap, kind]) => `<figure class="shot" style="--tone:${R.TONE[m.tone]}"><figcaption>${cap}</figcaption>${winMock(kind)}</figure>`).join('')}</div></section>
    <section class="dt-sec dt-cols" data-asm><div><p class="lead">${m.long}</p><div class="feats">${m.feats.map(x => `<div>${ic(has ? 'check' : 'clock')}<span>${x}</span></div>`).join('')}</div></div>
      <div class="dt-new"><h4>${has ? t("What's new") : t('On the way')}</h4><small>${has ? t('Since version {version}', { version: m.ver }) : t('Upcoming version')}</small><p>${has ? t('What it does in this version is in the list.') : t("You'll see it here with a Get button as soon as it's ready.")}</p></div></section>
    ${m.langs ? langsHTML() : ''}
    <section class="dt-sec" data-asm><h3>${t('Formats it opens')}<em>${opensExt(m).length}</em></h3><div class="fmts">${opensExt(m).map(e => `<span class="fmt">${fic(R.fileIcon('x.' + e))}.${e}</span>`).join('')}${m.later && m.builtin ? `<span class="fmt later">${t('Coming soon: {name}', { name: esc(m.later) })}</span>` : ''}</div></section>
    <section class="dt-sec" data-asm><h3>${t('Information')}</h3><dl class="info">
      <div><dt>${t('Developer')}</dt><dd>Stellar</dd></div><div><dt>${t('Status')}</dt><dd>${has ? t('Included since {version}', { version: m.ver }) : t('On the way')}</dd></div><div><dt>${t('Category')}</dt><dd>${C.t}</dd></div>
      <div><dt>${t('Works with')}</dt><dd>${t('Windows and Linux')}</dd></div><div><dt>${t('Connection')}</dt><dd>${t('Works without internet')}</dd></div><div><dt>${t('Price')}</dt><dd>${t('Free')}</dd></div></dl></section>
    ${related.length ? `<section data-asm><div class="s-head"><div><h2>${t('Also in {name}', { name: C.t })}</h2></div></div><div class="shelf">${related.map(appCard).join('')}</div></section>` : ''}`;
}
function langsHTML() {
  return `<section class="dt-sec" data-asm><h3>${t('Languages')}<em>${t('{n} included', { n: R.LANGS.length })}</em></h3>
    <div class="lgs">${R.LANGS.map(([, n, , , ex2]) => `<div class="lg">${fic(R.fileIcon('x.' + ex2[0]))}<span class="lg-t"><b>${n}</b><small>${ex2.map(e => '.' + e).join(' ')}</small></span>${ic('check', 'lg-ok')}</div>`).join('')}</div></section>`;
}
/* a store page: from another view the page is filled first and the view change animates it; inside the store the old
   page fades and the new one assembles */
function storeShow(page, o = {}) {
  if (page === 'detail') { st.mod = o.mod; st.file = o.file || null; if (o.back) st.back = o.back; }
  else if (page !== 'search' && page !== 'community') { st.nav = page; st.file = null; }
  st.page = page;
  const html = page === 'discover' ? pgDiscover() : page.startsWith('cat:') ? pgCat(page.slice(4)) : page === 'mine' ? pgMine()
    : page === 'community' ? pgCommunity() : page === 'search' ? pgSearch() : pgDetail(st.mod);
  /* the last page asked for wins: a page that arrives while the previous one fades out (the Community's catalog) is not
     covered by it afterwards */
  const tok = st.tok = (st.tok || 0) + 1;
  const fill = () => {
    if (tok !== st.tok) return;
    /* the keyboard keeps a place on the page drawn again (it fell onto the page, and the sort lost it at the first
       arrow): the same control if it is still there, a viewer's page its way back, back from it that viewer's card */
    const a = document.activeElement, was = stPage.contains(a) && a.matches(':focus-visible') ? a : null, d = was ? was.dataset : {};
    const id = d.cinstall || d.cremove || d.crate;
    const same = !was ? null : was.matches('[data-ssort]') ? '[data-ssort]' : id ? `[data-cinstall="${CSS.escape(id)}"],[data-cremove="${CSS.escape(id)}"]`
      : d.openmod || d.soon ? `[data-openmod="${CSS.escape(d.openmod || d.soon)}"],[data-soon="${CSS.escape(d.openmod || d.soon)}"]` : 'back' in d && st.mod ? `:is(${st.backSel || 'button,[role=button]'})[data-detail="${CSS.escape(st.mod.id)}"]` : null;
    stPage.innerHTML = html; if (!o.keepScroll) stScroll.scrollTop = 0; requestAnimationFrame(shelfArrows);
    if (was) { const to = (same && $(same, stPage)) || $('.st-back', stPage); if (to) to.focus({ preventScroll: !!o.keepScroll || !('back' in d) }); }
  };
  markSnav();
  if (o.instant) { fill(); return; }
  if (view !== 'store') { fill(); go('store'); return; }
  if (o.quick) { fill(); assemble(stPage, 0, 18); return; }
  sound('tab_switch');
  anim(stPage, [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translate3d(0,6px,0)' }], { d: 130, e: EASE.io }).finished.then(() => {
    stPage.getAnimations().forEach(a => a.cancel()); fill(); assemble(stPage, 0, 34);
  }, () => {});
}
function openDetail(m, o = {}) {
  const back = view === 'store' ? (st.page === 'detail' ? st.back : st.page) : view;
  if (view === 'store' && st.page !== 'detail' && st.page !== 'search') st.nav = st.page;
  if (view !== 'store') st.nav = `cat:${m.cat}`;
  /* which of the viewer's controls the keyboard opened it from (its card's name, a hero's See more): Back returns there,
     not to the first one on the page */
  const a = document.activeElement;
  st.backSel = a && stPage.contains(a) && a.dataset.detail === m.id && a.classList.length ? `.${CSS.escape(a.classList[0])}` : '';
  storeShow('detail', { mod: m, file: o.file, back });
}
function storeBack() {
  /* back to the reader only while it still has a document (it may have been closed from the panel meanwhile) */
  const b = st.back === 'md' && !md.doc ? 'home' : st.back || 'discover';
  if (b === 'home' || b === 'md') { go(b); setTimeout(() => storeShow(st.nav, { instant: true }), 400); return; }
  storeShow(b === 'search' && st.q ? 'search' : b === 'detail' ? st.nav : b);
}
/* a shelf shows its arrows only when it has more than fits, and the arrow toward an end it has reached is off */
function shelfArrows() {
  $$('.shelf', stPage).forEach(s => {
    const nav = s.closest('section') && s.closest('section').querySelector('.s-nav'); if (!nav) return;
    const max = s.scrollWidth - s.clientWidth; nav.hidden = max <= 4;
    const [prev, next] = $$('.nb', nav); if (!prev || !next) return;
    const had = document.activeElement;
    prev.disabled = s.scrollLeft <= 4; next.disabled = s.scrollLeft >= max - 4;
    /* the keyboard stays on the shelf when the arrow it pressed goes off at the end */
    if ((had === prev && prev.disabled) || (had === next && next.disabled)) (had === prev ? next : prev).focus({ preventScroll: true });
  });
}
addEventListener('resize', () => { if (view === 'store') shelfArrows(); });
stPage.addEventListener('scroll', e => { if (e.target.classList && e.target.classList.contains('shelf')) shelfArrows(); }, { capture: true, passive: true });
/* the hero carousel turns when the bar under its dot is full (7 s, reader.css dotfill): the bar waits while the pointer
   is on the hero, and the turn waits with it (a timer of its own turned with the bar half full, or let it sit full) */
function setSlide(i) {
  st.slide = i;
  $$('.hs', stPage).forEach((s, k) => s.classList.toggle('on', k === i));
  $$('.hc-dots button', stPage).forEach((b, k) => { b.classList.toggle('on', k === i); if (k === i) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current'); });
}
stPage.addEventListener('animationend', e => { if (e.animationName === 'dotfill' && view === 'store' && st.page === 'discover' && !focus) setSlide((st.slide + 1) % R.HERO.length); });
/* back in the store: a bar that filled up while you were away turns now */
function heroResume() {
  if (st.page !== 'discover') return;
  const dot = $('.hc-dots button.on', stPage), a = dot && dot.getAnimations({ subtree: true }).find(x => x.animationName === 'dotfill');
  if (a && a.playState === 'finished') setSlide((st.slide + 1) % R.HERO.length);
}
stPage.addEventListener('click', e => {
  { const c = e.target.closest('[data-cinstall],[data-cremove],[data-crate],[data-cweb],[data-cretry]'); if (c && cvClick(c.dataset)) return; }
  const el = e.target.closest('[data-soon],[data-openmod],[data-reveal],[data-shelf],[data-slide],[data-back],[data-detail]'); if (!el) return;
  const d = el.dataset;
  if (d.soon) { const m = R.modById(d.soon); return toast(t('{name} arrives in an upcoming version', { name: m.name }), { sub: t("It will show up here, included in StellarVisor, as soon as it's ready."), sound: 'unavailable' }); }
  if (d.openmod) return openSomething(d.openmod);
  if ('reveal' in d) return st.file && st.file.real && N.reveal(st.file.path);
  if (d.shelf) { const s = el.closest('section').querySelector('.shelf'); s.scrollBy({ left: +d.shelf * s.clientWidth * .8, behavior: 'smooth' }); return; }
  if (d.slide) { setSlide(+d.slide); sound('tab_switch'); return; }
  if ('back' in d) return storeBack();
  if (d.detail) return openDetail(R.modById(d.detail));
});
enter.store = () => { markSnav(true); heroResume(); placeInd($('#stOrigin'), true); };

/* ================= the reader ================= */
/* A document is a sheet on a desk: one endless sheet for Markdown, or A4 pages; code with its lines; JSON as a tree; a
   table; an image. The tools float above; the outline sits outside the sheet. zoom: the reader's; fit: the window's. */
const ZOOMS = [.5, .67, .8, .9, 1, 1.1, 1.25, 1.5, 1.75, 2];
const md = { doc: null, mode: 'read', dirty: false, toc: [], stats: [], words: 0, out: R.load('sr.out2', false),
  zoom: R.load('sr.zoom', 1), paper: R.load('sr.sheet', 'paper'), paged: R.load('sr.paged', false), fit: true, ez: 1 };
const drafts = new Map();  /* unsaved changes of documents you moved away from, by path */
const docKey = d => d && (d.node ? d.node.id : d.key);
const mdBody = $('#mdBody'), mdScroll = $('#mdScroll'), mdSrc = $('#mdSrc'), srcPg = $('#srcPg'), mdDoc = $('#mdDoc'), desk = $('#desk'), dtools = $('#dtools'), fInfo = $('#fInfo');
mdDoc.classList.toggle('out-on', md.out);
desk.dataset.paper = md.paper; mdDoc.dataset.paper = md.paper;
/* data-k: the kinds of document a tool is for */
dtools.innerHTML = `<div class="seg" id="modeSeg" data-k="md code json table docx pdf image diagram subs"><i class="ind"></i><button data-mode="read" class="on">${ic('eye')}${t('Read')}</button><button data-mode="edit">${ic('edit')}${t('Edit')}</button></div>
  <button class="tb" data-t="prev" data-k="image" title="${t('Previous (←)')}" aria-label="${t('Previous image')}">${ic('back')}</button><button class="tb" data-t="next" data-k="image" title="${t('Next (→)')}" aria-label="${t('Next image')}">${ic('fwd')}</button>
  <span class="dt-sep" data-k="image"></span>
  <span class="zoom" data-k="md code json table image docx epub comic font mail db log pdf diagram subs ical vcard"><button class="tb" data-t="zout" title="${t('Zoom out (Ctrl −)')}" aria-label="${t('Zoom out')}">${ic('minus')}</button><button class="tb zv" data-t="zreset" title="${t('Actual size (Ctrl 0)')}" id="zv">100 %</button><button class="tb" data-t="zin" title="${t('Zoom in (Ctrl +)')}" aria-label="${t('Zoom in')}">${ic('plus')}</button></span>
  <button class="tb" data-t="zipall" data-k="zip" title="${t('Extract all to a folder')}" aria-label="${t('Extract all')}">${ic('down')}<span class="tb-l">${t('Extract all')}</span></button>
  <button class="tb" data-t="wire" data-k="model" id="tbWire" title="${t('Wireframe')}" aria-label="${t('Show as wireframe')}">${ic('grid')}</button><button class="tb" data-t="view0" data-k="model" title="${t('Reset view (double-click)')}" aria-label="${t('Reset view')}">${ic('refresh')}</button><button class="tb" data-t="png" data-k="model" title="${t('Save an image')}" aria-label="${t('Save an image')}">${ic('img')}</button>
  <span class="dt-sep" data-k="pdf"></span>${part('pdf', 'bar')}
  <button class="tb" data-t="fit" data-k="image" id="tbFit" title="${t('Fit to window')}" aria-label="${t('Fit to window')}">${ic('expand')}</button>${part('privacy', 'button')}${part('imgedit', 'bar')}${part('comic', 'bar')}
  <span class="dt-sep" data-k="md code json table docx epub font mail db log pdf diagram subs ical vcard"></span>
  <span class="papers" data-k="md code json table docx epub font mail db log pdf diagram subs ical vcard">${[['night', t('Night (Light in light mode)')], ['paper', t('Paper')], ['sepia', t('Sepia')]].map(([k, name]) => `<button class="pp ${k}" data-paper="${k}" title="${t('Sheet: {name}', { name })}" aria-label="${t('Sheet {name}', { name })}"></button>`).join('')}</span>
  <button class="tb" data-t="pages" data-k="md" id="tbPages"></button>
  <span class="fmt-tools" data-k="md">${[['bold', t('Bold (Ctrl B)'), '<b>B</b>'], ['italic', t('Italic (Ctrl I)'), '<i>I</i>'], ['h', t('Heading'), 'H'], ['ul', t('Bulleted list'), ic('list')], ['task', t('Task'), ic('check')], ['link', t('Link'), ic('share')], ['code', t('Code'), ic('code')], ['quote', t('Quote'), '<b>“</b>']]
    .map(([k, label, g]) => `<button class="tb ft" data-fmt="${k}" title="${label}" aria-label="${label}">${g}</button>`).join('')}</span>
  <span class="fmt-tools wfmt" data-k="docx">${[['bold', t('Bold (Ctrl B)'), '<b>B</b>'], ['italic', t('Italic (Ctrl I)'), '<i>I</i>'], ['underline', t('Underline (Ctrl U)'), '<u>U</u>']]
    .map(([k, label, g]) => `<button class="tb ft" data-w="${k}" title="${label}" aria-label="${label}">${g}</button>`).join('')}<select class="wsel" data-wsel="font" title="${t('Font')}" aria-label="${t('Font')}"><option value="">${t('Font')}</option>${['Calibri', 'Arial', 'Times New Roman', 'Georgia', 'Verdana', 'Courier New'].map(f => `<option value="${f}" style="font-family:'${f}'">${f}</option>`).join('')}</select><select class="wsel" data-wsel="size" title="${t('Font size')}" aria-label="${t('Font size')}"><option value="">${R.tc('short', 'Size')}</option>${[9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 36].map(p => `<option value="${p}">${p}</option>`).join('')}</select>
    <span class="wcols">${['#C0392B', '#E67E22', '#1E6FD9', '#1E8E5A', '#7D3C98', '#7F8C8D'].map(c => `<button class="wcol" data-w="color:${c}" style="--s:${c}" title="${t('Text color')}" aria-label="${t('Color {value}', { value: c })}"></button>`).join('')}</span>
    <select class="wsel" data-wsel="block" title="${t('Paragraph style')}" aria-label="${t('Paragraph style')}"><option value="">${t('Style')}</option><option value="p">${R.tc('style', 'Normal')}</option><option value="h2">${t('Heading 1')}</option><option value="h3">${t('Heading 2')}</option><option value="h4">${t('Heading 3')}</option><option value="blockquote">${t('Quote')}</option></select>
    ${[['justifyLeft', t('Align left'), 'al'], ['justifyCenter', t('Center'), 'ac'], ['justifyRight', t('Align right'), 'ar'], ['justifyFull', t('Justify'), 'aj'], ['insertUnorderedList', t('Bulleted list'), 'ul'], ['insertOrderedList', t('Numbered list'), 'ol']]
    .map(([k, label, g]) => `<button class="tb ft" data-w="${k}" title="${label}" aria-label="${label}"><i class="wi wi-${g}"></i></button>`).join('')}
    <select class="wsel" data-wsel="margins" title="${t('Page margins')}" aria-label="${t('Page margins')}"><option value="normal">${R.tc('margins', 'Normal')}</option><option value="narrow">${R.tc('margins', 'Narrow')}</option><option value="wide">${R.tc('margins', 'Wide')}</option></select></span>
  <span class="dt-sep" data-k="md code json table docx epub"></span>
  <button class="tb" data-t="toc" data-k="md json docx epub comic pdf subs ical vcard audio video" id="tbToc" title="${t('Contents')}" aria-label="${t('Contents')}">${ic('toc')}</button>
  <button class="tb" data-t="zipback" id="tbZip" title="${t('Back to the archive')}" aria-label="${t('Back to the archive')}">${ic('zip')}</button>
  <button class="tb" data-t="reveal" id="tbReveal" title="${t('Show in folder')}" aria-label="${t('Show in folder')}">${ic('folder')}</button>
  <button class="tb save" data-t="save" data-k="md code json table docx pdf image diagram subs" id="tbSave" title="${t('Save (Ctrl S)')}" aria-label="${t('Save')}">${ic('save')}<i></i></button>
  <button class="tb" data-t="export" data-k="md" title="${t('Export')}" aria-label="${t('Export')}">${ic('share')}</button>`;
/* developer and system files (js/diff.js, js/cert.js, js/pe.js, js/evtx.js, js/mht.js, js/prof.js): viewers in their
   own files (VIEWS), read as bytes, with the sheet's tools. An OpenAPI or Swagger document in JSON or YAML is drawn as
   its API reference (js/openapi.js), with a switch back to the tree or the text (devApi, from renderDoc) */
Object.defineProperties(VIEWS, Object.fromEntries([['diff', 'diff'], ['cert', 'cert'], ['exe', 'pe'], ['evtx', 'evtx'], ['mht', 'mht'], ['prof', 'prof']].map(([k, m]) => [k, { get: () => R[m], enumerable: true }])));
{
  const add = (sel, kinds) => $$(sel, dtools).forEach(el => { el.dataset.k += ` ${kinds}`; });
  add('.zoom, .papers, .dt-sep[data-k~="vcard"]', 'diff cert exe evtx mht'); add('#tbToc', 'diff cert exe evtx mht prof');
}
function devApi(d, k) {
  if ((k !== 'json' && k !== 'code') || !R.openapi) return false;
  const r = R.openapi.render(d, viewCtx(d), () => { if (k === 'json') renderJson(d.src); else renderCode(d.src, R.md.langOf(d.name)); });
  if (!r) return false;
  if (r.stats) { md.stats = r.stats; md.toc = r.toc || []; }
  return true;
}
/* office, notebooks and money (js/slides.js, js/ipynb.js, js/bank.js, js/invoice.js): viewers in their own files
   (VIEWS), read as bytes, with the sheet's tools; they free what they made (pictures as blob URLs) when the document
   closes. An .xml that is an electronic invoice is drawn as the invoice, with a switch to its text (officeXml, from
   renderDoc) */
Object.defineProperties(VIEWS, Object.fromEntries([['slides', 'slides'], ['notebook', 'ipynb'], ['bank', 'bank'], ['invoice', 'invoice']].map(([k, m]) => [k, { get: () => R[m], enumerable: true }])));
{
  const add = (sel, kinds) => $$(sel, dtools).forEach(el => { el.dataset.k += ` ${kinds}`; });
  add('.zoom, .papers, .dt-sep[data-k~="vcard"]', 'slides notebook bank invoice'); add('#tbToc', 'slides notebook bank invoice');
}
/* MIDI, shortcuts and torrents (js/midi.js, js/shortcut.js, js/torrent.js): viewers in their own files (VIEWS), read
   as bytes; MIDI's player stops when its document goes (free) */
Object.defineProperties(VIEWS, Object.fromEntries([['midi', 'midi'], ['shortcut', 'shortcut'], ['torrent', 'torrent']].map(([k, m]) => [k, { get: () => R[m], enumerable: true }])));
$$('.zoom, .papers, .dt-sep[data-k~="vcard"]', dtools).forEach(el => { el.dataset.k += ' shortcut torrent'; });
/* data, maps, network and games (js/jsonl.js, har.js, plist.js, reg.js, geo.js, pcap.js, pgn.js, with js/datadev.js):
   viewers in their own files (VIEWS), read as bytes, with the sheet's tools */
Object.defineProperties(VIEWS, Object.fromEntries([['jsonl', 'jsonl'], ['har', 'har'], ['plist', 'plist'], ['reg', 'reg'], ['geo', 'geo'], ['pcap', 'pcap'], ['pgn', 'pgn']].map(([k, m]) => [k, { get: () => R[m], enumerable: true }])));
{
  const add = (sel, kinds) => $$(sel, dtools).forEach(el => { el.dataset.k += ` ${kinds}`; });
  add('.zoom, .papers, .dt-sep[data-k~="vcard"]', 'jsonl har plist reg geo pcap pgn'); add('#tbToc', 'plist reg pcap');
}
/* workbooks, mailboxes and markup documents (js/workbook.js, js/mbox.js, js/markup.js): viewers in their own files too */
Object.defineProperties(VIEWS, Object.fromEntries([['workbook', 'workbook'], ['mbox', 'mbox'], ['markup', 'markup']].map(([k, m]) => [k, { get: () => R[m], enumerable: true }])));
{
  const add = (sel, kinds) => $$(sel, dtools).forEach(el => { el.dataset.k += ` ${kinds}`; });
  add('.zoom, .papers, .dt-sep[data-k~="vcard"]', 'markup'); add('.papers', 'workbook mbox'); add('#tbToc', 'markup');
}
function officeXml(d, k) {
  if (k !== 'code' || !R.invoice || !R.invoice.isInvoice(d)) return false;
  if (!d.invXml) { const r = R.invoice.render(d, viewCtx(d)) || {}; md.stats = r.stats || []; md.toc = r.toc || []; return true; }
  renderCode(d.src, R.md.langOf(d.name), R.invoice.backBar(d));
  mdBody.querySelector('[data-invview]')?.addEventListener('click', () => { d.invXml = false; sound('tab_switch'); renderDoc(false); mdScroll.scrollTop = 0; });
  return true;
}
function syncTools() {
  const k = md.doc ? md.doc.kind : 'md';
  dtools.dataset.kind = k; mdDoc.dataset.kind = k; document.body.dataset.kind = k;
  $$('[data-k]', dtools).forEach(el => { el.hidden = !el.dataset.k.split(' ').includes(k); });
  /* a player that edits (tags, a trimmed copy) has Read / Edit and Save; one that only plays has neither */
  if (isMedia(k)) { const ed = CAN_EDIT(k); $('#modeSeg').hidden = !ed; $('#tbSave').hidden = !ed; }
  $('#tbReveal').hidden = !(NATIVE && md.doc && md.doc.node && md.doc.node.real);
  $$('[data-t=prev], [data-t=next]', dtools).forEach(b => { if (md.doc && md.doc.kind === 'image' && !md.doc.node && !md.doc.inZip) b.hidden = true; });
  const parent = md.doc && (md.doc.inZip || md.doc.inMail), zb = $('#tbZip'); zb.hidden = !parent; if (parent) { zb.title = t('Back to {name}', { name: parent.doc.name }); zb.setAttribute('aria-label', zb.title); zb.innerHTML = ic(md.doc.inMail ? 'mail' : 'zip'); }
  /* a Word document's margins: its own, not the last document's */
  if (md.doc && md.doc.docx) $('[data-wsel=margins]', dtools).value = md.doc.docx.margins || 'normal';
  $('#zv').textContent = `${ivOn() ? md.iv.percent : Math.round(md.zoom * 100)} %`;
  $$('.pp', dtools).forEach(b => { b.classList.toggle('on', b.dataset.paper === md.paper); b.setAttribute('aria-pressed', b.dataset.paper === md.paper); });
  const tp = $('#tbPages'); tp.innerHTML = ic(md.paged ? 'pages' : 'scroll'); tp.title = md.paged ? t('A4 pages (switch to one continuous sheet)') : t('One continuous sheet (switch to A4 pages)'); tp.setAttribute('aria-label', tp.title);
  /* the switches say whether they are on, to a screen reader too */
  const pressed = (b, on) => { b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); };
  pressed($('#tbToc'), md.out);
  pressed($('#tbFit'), !!(ivOn() ? md.iv.fitted : md.fit));
  $('#tbSave').classList.toggle('dirty', md.dirty);
  dtools.classList.toggle('editing', md.mode === 'edit');
  $('#mdDirty').hidden = !md.dirty;
  $('#mdSaved').hidden = md.dirty || !md.doc || !md.doc.node || !CAN_EDIT(md.doc.kind);
  lowTools();
  requestAnimationFrame(() => placeInd($('#modeSeg'), true));
}
/* focus mode: the floating tools go down below the window's buttons when a narrow window would put them under them */
function lowTools() {
  const b = document.body; if (!focus) { b.classList.remove('dt-low'); return; }
  b.classList.remove('dt-low'); const r = dtools.getBoundingClientRect();
  b.classList.toggle('dt-low', r.width > 0 && r.right > innerWidth - 176);
}
/* the sheet keeps its A4 width; a narrower window scales it down to fit, on top of the reader's zoom */
function fitZoom() {
  lowTools();
  const w = mdScroll.clientWidth; if (!w) return;
  /* the sheet narrows down to 560 px; below that the whole desk is scaled. The desk's own side padding (wider when the
     focus outline sits beside the sheet) is taken out of the room the sheet has */
  desk.style.paddingLeft = '';
  const cs = getComputedStyle(desk);
  let pad = (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0);
  const fixed = md.doc && (md.doc.kind === 'model' || md.doc.kind === 'gcode' || md.doc.kind === 'comic' || md.doc.kind === 'image' || isMedia(md.doc.kind));  /* a comic sizes its own pages (js/comic.js), a picture zooms by itself (js/imgview.js), a model and a print by their own wheel and keys (js/gcode.js) */
  /* the focus outline floating beside the sheet (--out, reader.css) keeps its room on screen at any scale: the desk's
     padding is scaled back up, so a narrow window scales the sheet instead of sliding it under the outline */
  const out = parseFloat(cs.getPropertyValue('--out')) || 0;
  if (out && !fixed) {
    const padR = parseFloat(cs.paddingRight) || 0;
    md.ez = Math.max(.2, Math.min(md.zoom, (w - out) / (560 + padR))); desk.style.paddingLeft = `${(out / md.ez).toFixed(1)}px`;
    pad = out / md.ez + padR;
  } else md.ez = fixed ? 1 : Math.min(md.zoom, w / (560 + pad));
  desk.style.zoom = md.ez.toFixed(4);
  desk.style.setProperty('--fh', `${mdScroll.clientHeight}px`);
  const avail = w / md.ez - pad;
  desk.style.setProperty('--avail', `${Math.floor(avail)}px`); desk.classList.toggle('narrow', avail < 860);
  if (!mdSrc.hidden) growSrc();
  if (md.doc && md.doc.kind === 'pdf') R.pdf.fit();
  if (md.doc && md.doc.kind === 'comic') R.comic.fit();
  sizeImgBox();
}
/* A4 pages depend on the text's width (the sheet's: A4's, or the room there is at this zoom): laid out again once the
   window or the zoom stops changing, if the sheet they were dealt on had another width; never over another document */
let relayT = 0, relayW = 0;
const pageW = () => Math.min(860, parseFloat(desk.style.getPropertyValue('--avail')) || 0);
function relayPages() {
  const d = md.doc, paged = d && md.mode === 'read' && (d.kind === 'docx' || (d.kind === 'md' && md.paged));
  if (!paged) return;
  clearTimeout(relayT); relayT = setTimeout(() => {
    if (md.doc !== d || md.mode !== 'read' || view !== 'md' || pageW() === relayW) return;
    const r = mdScroll.scrollTop / Math.max(1, mdScroll.scrollHeight - mdScroll.clientHeight);
    renderDoc(false); mdScroll.scrollTop = r * (mdScroll.scrollHeight - mdScroll.clientHeight);
  }, 220);
}
function readerResized() {
  if (view !== 'md') return;
  fitZoom(); spy(); relayPages();
}
addEventListener('resize', readerResized);
/* the reader's own width changes without the window's too (leaving focus mode, the left panel coming back): fitted again,
   in the next frame (fitting changes the layout, which in the observer's own frame makes a "ResizeObserver loop") */
if (window.ResizeObserver) { let rw = 0, rq = 0; new ResizeObserver(() => { const w = mdScroll.clientWidth; if (!w || w === rw) return; rw = w; if (md.doc && !rq) rq = requestAnimationFrame(() => { rq = 0; if (md.doc) readerResized(); }); }).observe(mdScroll); }
/* the picture in the Images viewer has its own zoom (js/imgview.js); the reader's stays at 1 for it */
const ivOn = () => md.iv && md.doc && md.doc.kind === 'image' && md.mode === 'read' && md.iv.box.isConnected ? md.iv : null;
function setZoom(z) {
  if (ivOn() && Math.abs(z - 1) < 1e-3) { md.iv.fit(); sound('focus_move'); return; }
  z = Math.max(ZOOMS[0], Math.min(ZOOMS[ZOOMS.length - 1], z)); if (Math.abs(z - md.zoom) < 1e-3) return;
  const r = mdScroll.scrollTop / Math.max(1, mdScroll.scrollHeight - mdScroll.clientHeight);
  md.zoom = z; R.save('sr.zoom', z); fitZoom(); syncTools(); sound('focus_move');
  mdScroll.scrollTop = r * (mdScroll.scrollHeight - mdScroll.clientHeight); spy(); relayPages();
}
const zoomStep = d => { if (ivOn()) { md.iv.step(d); sound('focus_move'); return; } const i = ZOOMS.findIndex(z => z >= md.zoom - 1e-3); setZoom(ZOOMS[Math.max(0, Math.min(ZOOMS.length - 1, (i < 0 ? ZOOMS.length - 1 : i) + d))]); };

/* ---------- opening a document ---------- */
let openTok = 0;
async function openDoc(n, kind, o = {}) {
  /* the document already open, with changes: shown as it is, never read again over them */
  if (md.doc && md.doc.node === n && md.dirty) { if (o.focus && !focus) setFocus(true, o); else if (view !== 'md') go('md'); return; }
  /* the song or the video already open (its row in the tree, the open list): shown, never started over */
  if (md.doc && isMedia(kind) && md.doc.kind === kind && md.doc.node && (md.doc.node === n || (n.real && md.doc.node.real && md.doc.node.path === n.path))) { if (o.focus && !focus) setFocus(true, o); else if (view !== 'md') go('md'); return; }
  { const dr = drafts.get(n.id); if (dr && (dr.doc.docx || dr.doc.kind === 'pdf' || dr.doc.kind === 'image' || dr.doc.view)) { reopenDraft(n.id); return; } }
  if (isMedia(kind) && !MEDIA(kind)) { noPlayer(kind); return; }
  const tok = ++openTok;
  let src = null, url = null, enc = null, pages = 0, docx = null, zip = null, book = null, comic = null, font = null, mail = null, model = null, db = null, cvBuf = null, view = null;
  const draft = drafts.get(n.id);
  if (n.real) {
    try {
      /* streamed from the disk by the engine (src-tauri/src/media.rs), never read whole; stat first, so a file that is
         gone says so here as the others do */
      if (isMedia(kind)) { await N.mediaReady; const st = await N.stat(n.path); if (tok === openTok) view = await MEDIA(kind).open(N.mediaUrl(n.path), n.name, { path: n.path, size: st.size, dir: n.parent ? n.parent.path : parentPath(n.path), url: N.mediaUrl, resume: !!o.resume }); }
      else if (kind === 'community') cvBuf = await N.bytes(n.path);
      else if (kind === 'docx') docx = await R.docx.toHtml(await N.bytes(n.path));
      else if (kind === 'zip') zip = await openZip(await N.bytes(n.path), n.name);
      else if (kind === 'epub') book = await R.epub.open(await N.bytes(n.path));
      else if (kind === 'comic') comic = await R.comic.open(await N.bytes(n.path), n.name);
      else if (kind === 'font') font = await R.font.open(await N.bytes(n.path), n.name);
      else if (kind === 'mail') mail = R.mail.open(await N.bytes(n.path));
      else if (kind === 'model') model = await R.model.open(await N.bytes(n.path), n.name, n.path);  /* (a .gltf's buffers beside it, js/mesh.js) */
      else if (kind === 'db') db = R.sqlite.open(await N.bytes(n.path));
      else if (VIEWS[kind]) view = await VIEWS[kind].open(await N.bytes(n.path), n.name);
      else if (BIN(kind)) url = await imgUrl(await N.bytes(n.path), n.name);
      else if (draft) { src = draft.src; enc = draft.doc.enc; }
      else { const r = await N.read(n.path); src = r.text; enc = { lossy: r.lossy, bom: r.bom, crlf: r.crlf }; }
    } catch (e) {
      /* the engine's own word (errText makes a sentence of it): too_big, or bad_path for what isn't a regular file. Too
         big says the limit of what was opened (an ISO, a big 7z or a database was told about texts and images) */
      const raw = (typeof e === 'string' ? e : e && e.message) || '', big = raw === 'too_big';
      if (/os error [23]\b/.test(raw)) dropRecent(n.path);
      if (tok === openTok) toast(big ? t('The file is too large') : t("Couldn't open the file"), { sub: big ? (BIN(kind) && kind !== 'image' ? t('StellarVisor opens files of this kind up to 256 MB.') : t('StellarVisor opens texts up to 64 MB and images up to 256 MB.')) : `${n.name}: ${raw === 'bad_path' ? t("It isn't a file: it may be a folder, a device or a pipe.") : kind === 'font' ? fontErr(e) : docxErr(e)}`, sound: 'error' });
      return;
    }
    if (tok !== openTok) { freeDoc({ kind, url, docx, zip, book, comic, mail, font, view }); return; }
    addRecent(n);
  } else if (isMedia(kind)) {
    /* the preview: the player makes its own sample (a URL of something it generated) */
    /* the sample video is recorded here the first time (about ten seconds): a note says so while it is made */
    let wait = null; const slow = setTimeout(() => { if (tok === openTok) wait = toast(kind === 'video' ? t('Preparing the sample video…') : t('Preparing the sample song…'), { sub: t('Only the first time: it is made right here.'), sticky: true, sound: false }); }, 350);
    const done = () => { clearTimeout(slow); if (wait) wait.close(); };
    try { url = await MEDIA(kind).sample(n.name); if (tok === openTok) view = await MEDIA(kind).open(url, n.name, { resume: !!o.resume }); } catch (e) { done(); if (url) URL.revokeObjectURL(url); toast(t("Couldn't open the file"), { sub: `${n.name}: ${errText(e)}`, sound: 'error' }); return; }
    done();
    if (tok !== openTok) { freeDoc({ kind, url, view }); return; }
  } else if (kind === 'mail') { mail = R.mail.open(R.mail.sample(n.name)); }
  else if (VIEWS[kind]) { try { view = await VIEWS[kind].open(VIEWS[kind].sample(n.name), n.name); } catch (e) { toast(t("Couldn't read the file"), { sub: `${n.name}: ${errText(e)}`, sound: 'error' }); return; } if (tok !== openTok) { freeDoc({ kind, view }); return; } }
  else if (kind === 'model') { try { model = await R.model.open(R.model.sample(), n.name); } catch (e) { toast(t("Couldn't read the model"), { sub: `${n.name}: ${docxErr(e)}`, sound: 'error' }); return; } if (tok !== openTok) return; }
  else if (kind === 'db') { db = R.sqlite.open(R.sqlite.sample()); }
  else if (kind === 'font') { try { font = await R.font.open(await (await fetch('fonts/unbounded-latin.woff2')).arrayBuffer(), 'Unbounded.woff2'); } catch (e) { toast(t("Couldn't read the font"), { sub: errText(e), sound: 'error' }); return; } if (tok !== openTok) { freeDoc({ kind, font }); return; } }
  else if (kind === 'epub') { try { book = await R.epub.open(await R.epub.sample()); } catch (e) { toast(t("Couldn't read the book"), { sub: docxErr(e), sound: 'error' }); return; } if (tok !== openTok) { freeDoc({ kind, book }); return; } }
  else if (kind === 'comic') { try { comic = await R.comic.open(await R.comic.sample(), n.name); } catch (e) { toast(t("Couldn't read the comic"), { sub: docxErr(e), sound: 'error' }); return; } if (tok !== openTok) { freeDoc({ kind, comic }); return; } }
  else if (kind === 'zip') { try { zip = await openZip(await sampleZip()); } catch (e) { toast(t("Couldn't read the file"), { sub: errText(e), sound: 'error' }); return; } if (tok !== openTok) return; }
  else if (kind === 'docx') { try { docx = await R.docx.toHtml(await R.docx.sample(n.name)); } catch (e) { toast(t("Couldn't read the document"), { sub: errText(e), sound: 'error' }); return; } if (tok !== openTok) { freeDoc({ kind, docx }); return; } }
  else if (kind === 'pdf') { const buf = R.pdf.sample(n.name); url = URL.createObjectURL(new Blob([buf], { type: 'application/pdf' })); }
  else if (kind !== 'image') src = draft ? draft.src : n.src ?? R.docFor(n.name);
  if (kind === 'community' && !cvBuf) { toast(t('Community viewers open files in the app'), { sound: 'unavailable' }); return; }
  openMd({ name: n.name, node: n, kind, src, url, enc, pages, docx, zip, book, comic, font, mail, model, db, view, cv: o.cv, cvBuf, dirty: !!draft }, o);
  if (enc && enc.lossy) toast(t("This file isn't in UTF-8"), { sub: t("It's shown as well as possible; when you save it, StellarVisor will ask before changing its characters."), sound: 'warning' });
}
async function openBrowserFile(file, o = {}) {
  const kind = R.kindFor(file.name), tok = ++openTok;
  if (!kind) { const m = R.modFor(file.name); if (m) return openDetail(m, { file: { name: file.name } }); toast(t("StellarVisor doesn't open .{ext} files yet", { ext: R.ext(file.name) || '?' }), { sub: file.name, sound: 'unavailable' }); return; }
  const doc = { name: file.name, node: null, kind, real: true, key: `file:${file.name}` };
  if (isMedia(kind)) {
    if (!MEDIA(kind)) { noPlayer(kind); return; }
    /* the file itself, streamed by the webview: a blob URL (let go with the document, freeDoc) */
    doc.url = URL.createObjectURL(file);
    try { doc.view = await MEDIA(kind).open(doc.url, file.name, { size: file.size }); } catch (e) { URL.revokeObjectURL(doc.url); toast(t("Couldn't read the file"), { sub: `${file.name}: ${errText(e)}`, sound: 'error' }); return; }
  }
  else if (kind === 'db') { try { doc.db = R.sqlite.open(await file.arrayBuffer()); } catch (e) { toast(t("Couldn't read the database"), { sub: `${file.name}: ${docxErr(e)}`, sound: 'error' }); return; } }
  else if (kind === 'model') { try { doc.model = await R.model.open(await file.arrayBuffer(), file.name); } catch (e) { toast(t("Couldn't read the model"), { sub: `${file.name}: ${docxErr(e)}`, sound: 'error' }); return; } }
  else if (kind === 'mail') { try { doc.mail = R.mail.open(await file.arrayBuffer()); } catch (e) { toast(t("Couldn't read the email"), { sub: `${file.name}: ${errText(e)}`, sound: 'error' }); return; } }
  else if (VIEWS[kind]) { try { doc.view = await VIEWS[kind].open(await file.arrayBuffer(), file.name); } catch (e) { toast(t("Couldn't read the file"), { sub: `${file.name}: ${errText(e)}`, sound: 'error' }); return; } }
  else if (kind === 'font') { try { doc.font = await R.font.open(await file.arrayBuffer(), file.name); } catch (e) { toast(t("Couldn't read the font"), { sub: `${file.name}: ${fontErr(e)}`, sound: 'error' }); return; } }
  else if (kind === 'epub') { try { doc.book = await R.epub.open(await file.arrayBuffer()); } catch (e) { toast(t("Couldn't read the book"), { sub: `${file.name}: ${docxErr(e)}`, sound: 'error' }); return; } }
  else if (kind === 'comic') { try { doc.comic = await R.comic.open(await file.arrayBuffer(), file.name); } catch (e) { toast(t("Couldn't read the comic"), { sub: `${file.name}: ${docxErr(e)}`, sound: 'error' }); return; } }
  else if (kind === 'zip') { try { doc.zip = await openZip(await file.arrayBuffer(), file.name); } catch (e) { toast(t("Couldn't read the file"), { sub: `${file.name}: ${docxErr(e)}`, sound: 'error' }); return; } }
  else if (kind === 'docx') { try { doc.docx = await R.docx.toHtml(await file.arrayBuffer()); } catch (e) { toast(t("Couldn't read the document"), { sub: `${file.name}: ${docxErr(e)}`, sound: 'error' }); return; } }
  else if (BIN(kind)) doc.url = await imgUrl(file, file.name);
  /* a text past the app's own limit is said so, as the app says it, never read whole into the page */
  else if (file.size > 64 * 1048576) { toast(t('The file is too large'), { sub: t('StellarVisor opens texts up to 64 MB and images up to 256 MB.'), sound: 'error' }); return; }
  else doc.src = await file.text();
  if (tok !== openTok) { freeDoc(doc); return; }
  openMd(doc, o);
}
function openMd(doc, o = {}) {
  if (doc.src != null) doc.src = String(doc.src).replace(/\r\n?/g, '\n');
  /* what you leave with changes is kept as a draft (and the window asks before closing) */
  if (md.doc && md.dirty && docKey(md.doc) !== docKey(doc)) {
    if (md.mode === 'edit') { if (md.doc.kind === 'docx') syncDocx(); else if (!md.doc.view) md.doc.src = mdSrc.value; }
    const left = md.doc; drafts.set(docKey(left), { doc: left, src: left.src });
    if (!left.node || !left.node.real) toast(t('“{name}” has unsaved changes', { name: left.name }), { sub: t("You'll find it in search (Ctrl K), under Unsaved."), sound: false, action: t('Go back'), onAction: () => reopenDraft(docKey(left)) });
  }
  /* a document kept as a draft keeps its picture (an image left in Edit comes back to it); freeDoc lets it go later. A
     picture let go is forgotten too, so nothing draws from an address that no longer exists */
  if (md.doc && md.doc.url && md.doc !== doc && !inUse(md.doc)) { URL.revokeObjectURL(md.doc.url); md.doc.url = null; }
  if (md.doc && md.doc !== doc && !md.dirty && !inUse(md.doc) && !(doc.inMail && doc.inMail.doc === md.doc) && !(doc.inZip && doc.inZip.doc === md.doc)) freeDoc(md.doc);
  if (md.doc && md.doc.book) saveBookPos();
  md.doc = doc; md.dirty = !!doc.dirty; md.mode = 'read'; md.table = null;
  if (doc.dirty) drafts.delete(docKey(doc));
  if (view !== 'md') go('md', o.focus || focus || o.instant ? { instant: true, silent: true } : {});
  else if (!o.focus) sound('navigate');
  srcPg.hidden = true; mdBody.hidden = false; setOn($('#modeSeg'), $('[data-mode="read"]', $('#modeSeg')));
  /* back where you left it (the reading position of each file is kept). Read before the sheet is drawn, and drawn from
     the top: drawing reports where the reader is, and the last document's place is not this one's */
  const pos = doc.node && !doc.dirty && !/^(image|pdf|epub|comic|model|font|zip|audio|video)$/.test(doc.kind) ? posOf(doc.node) : null;
  mdScroll.scrollTop = 0; mdScroll.scrollLeft = 0;
  paintDocBar(); syncTools(); fitZoom(); renderDoc(true); mdScroll.scrollTop = 0; mdScroll.scrollLeft = 0;
  if (pos && pos.p > .01 && pos.p < .995) mdScroll.scrollTop = pos.p * (mdScroll.scrollHeight - mdScroll.clientHeight);
  trackOpen(doc); paintOpen(); treeFollow(doc.node); paintRecents(); paintDock();
  if (o.focus && !focus) setFocus(true, o);
  if (focus) { paintRail(); if (fmOpen) paintFmenu(); }
}
enter.md = () => { placeInd($('#modeSeg'), true); fitZoom(); spy(); paintRecents(); sideOn(); if (view === 'md' && R.video && R.video.show) { try { R.video.show(); } catch { /* no player */ } } };
/* #what-it-is, GitHub's #-what-it-is or the heading's own id: the id of the heading it means */
function tocTarget(h) { const want = safeDecode(h).replace(/^-+/, ''); if (!want) return null; const t = md.toc.find(x => x.id === h || x.id.replace(/^h-/, '').replace(/^-+/, '') === want || x.id === `h-${R.md.slug(want)}`); return t ? t.id : null; }
function reopenDraft(key) { const d = drafts.get(key); if (d) openMd(Object.assign({}, d.doc, { src: d.src, dirty: true }), { focus }); }
const docWhere = d => d.inMail ? t('Attachment of “{subject}”', { subject: d.inMail.doc.mail.subject }) : d.inZip ? t('Inside {name}', { name: `${d.inZip.doc.name}${d.inZip.path.includes('/') ? ` › ${d.inZip.path.split('/').slice(0, -1).join(' › ')}` : ''}` }) : d.node ? where(d.node) : d.real ? t('Opened from your PC') : t('New document, not saved');
function paintDocBar() {
  const d = md.doc;
  $('#mdIc').innerHTML = fic(R.fileIcon(d.name));
  $('#mdName').textContent = d.name;
  $('#mdPath').textContent = docWhere(d);
  document.title = `${d.name} · StellarVisor`;
  if (NATIVE) N.win.title(`${d.name} · StellarVisor`);
}

/* ---------- drawing a document, by kind ---------- */
const refind = () => { if (findOn() && fq.value) requestAnimationFrame(() => runFind(true)); };
function renderDoc(animate) {
  const d = md.doc, k = d.kind;
  if (view3d) { view3d.destroy(); view3d = null; }
  /* (part: a viewer whose script is missing has nothing to let go, and the others still draw) */
  if (k !== 'pdf') part('pdf', 'close');
  if (k !== 'comic') part('comic', 'close');  /* its pages' object URLs and the strip's watcher go at once */
  if (k !== 'md') dropImgCache();      /* a Markdown document's pictures, read from the disk */
  bookStop();                          /* a book's chapters still to come, and the watcher of its pictures */
  part('imgedit', 'unmount');  /* the image editor is drawn again by Edit */
  stopMedia();  /* a player draws itself again (render), from where it was */
  if (md.iv) { md.iv.destroy(); md.iv = null; }
  jsonLazy = null;  /* the folded branches of the last JSON tree (and the values they hold) */
  md.toc = []; md.stats = [];
  if (k === 'md') {
    const r = R.md.render(d.src); md.toc = r.toc; md.words = r.words;
    layoutPages(R.mmd ? R.mmd.prep(r.html) : r.html, md.paged, sizeImages); fixImages();
    part('mmd', 'hydrate', mdBody, md.paged ? () => { if (md.doc === d && md.mode === 'read' && md.paged) renderDoc(false); } : null);  /* Mermaid blocks (js/diagram.js) */
    md.stats = [[R.num(r.words || 0), t('words')], [`${r.words ? Math.max(1, Math.round(r.words / 200)) : 0} min`, t('to read')], [r.toc.length, r.toc.length === 1 ? t('section') : t('sections')]];
  } else if (devApi(d, k)) { /* an OpenAPI document: its API reference, or the tree or text with a switch (js/openapi.js) */ }
  else if (officeXml(d, k)) { /* an electronic invoice in XML: the invoice, or its text with a switch (js/invoice.js) */ }
  else if (k === 'code') renderCode(d.src, R.md.langOf(d.name));
  else if (k === 'json') renderJson(d.src);
  else if (k === 'table') renderTable(d.src);
  else if (k === 'image') renderImage();
  else if (k === 'pdf') renderPdf();
  else if (k === 'docx') renderDocx();
  else if (k === 'zip') renderZip();
  else if (k === 'epub') renderBook();
  else if (k === 'comic') { const r = R.comic.render(d, { body: mdBody, scroll: mdScroll, key: bookKey(d), zoom: () => md.zoom }); md.stats = r.stats; md.toc = r.toc; }
  else if (k === 'font') renderFont();
  else if (k === 'mail') renderMail();
  else if (k === 'model') renderModel();
  else if (k === 'db') renderDb();
  else if (k === 'log') renderLog();
  else if (k === 'diagram') md.stats = R.mmd.file(mdBody, d);
  else if (VIEWS[k]) renderView();
  else if (k === 'community') renderCommunity();
  relayW = pageW();  /* the width these pages were dealt on (relayPages) */
  paintToc(); paintStats(); paintInfo();
  if (findOn() && fq.value) requestAnimationFrame(() => runFind(true));
  if (animate) assemble(mdBody, 160, 26, '.pg:first-child .pg-in > *, .pg.cont > *, .pg.wide, .imgv, .pdfv');
  requestAnimationFrame(spy);
}
/* pages: lay the blocks out in one page, then deal them into A4 pages (a heading never stays alone at a page's foot) */
/* a list or a table that runs past the foot of the page is cut after its last item that fits; the rest goes into a copy
   of it on the next page (a numbered list keeps counting, a table repeats its header), and is cut again there if it is
   still taller than a page. Everything is measured in the one layout the blocks have before any of them moves: the cuts
   are decided first and made at the end (cutting in place made the browser lay the whole document out again at each
   cut: a Word document of 120 long tables took 12 s to deal). A continued piece is placed where its first item was,
   less the header it repeats */
function blockRows(k, box) {
  const isList = /^(UL|OL)$/.test(k.tagName), tbl = k.classList.contains('tbl') ? $('table', k) : null;
  if (!isList && !tbl) return null;
  const items = isList ? [...k.children].filter(c => c.tagName === 'LI') : [...tbl.querySelectorAll(':scope > tbody > tr, :scope > tr')];
  const tops = new Float64Array(items.length), bots = new Float64Array(items.length);
  items.forEach((el, i) => { const r = el.getBoundingClientRect(); tops[i] = r.top - box.top; bots[i] = r.bottom - box.top; });
  let hdr = 0; if (tbl) for (const h of tbl.querySelectorAll(':scope > thead')) hdr += h.getBoundingClientRect().height;
  return { isList, tbl, items, tops, bots, hdr };
}
/* the copies holding a block's items from each cut on (cuts: the items' indexes, in order) */
function cutBlock(k, rw, cuts) {
  return cuts.map((c, j) => {
    const end = j + 1 < cuts.length ? cuts[j + 1] : rw.items.length, rest = k.cloneNode(false); rest.classList.add('cont');
    if (rw.isList) {
      if (k.tagName === 'OL') rest.setAttribute('start', rw.items[c].value || (+(k.getAttribute('start') || 1) + c));
      for (let i = c; i < end; i++) rest.appendChild(rw.items[i]);
    } else {
      const t2 = rw.tbl.cloneNode(false); $$(':scope > thead', rw.tbl).forEach(h => t2.appendChild(h.cloneNode(true)));
      const tb = document.createElement('tbody'); for (let i = c; i < end; i++) tb.appendChild(rw.items[i]); t2.appendChild(tb); rest.appendChild(t2);
    }
    return rest;
  });
}
function layoutPages(html, paged = md.paged, prep = null) {
  mdBody.className = `pages${paged ? ' paged' : ''}`;
  if (!paged) { mdBody.innerHTML = `<div class="pg md-body cont">${html}</div>`; if (prep) prep(mdBody); return; }
  mdBody.innerHTML = `<div class="pg md-body"><div class="pg-in">${html}</div></div>`;
  if (prep) prep(mdBody);
  const inner = $('.pg-in', mdBody), box = inner.getBoundingClientRect(), avail = box.height;
  if (!avail) return;
  const pages = [[]], rows = new Map(), cuts = new Map();
  let start = 0, brk = false;
  for (const k of [...inner.children]) {
    if (k.classList.contains('pbreak')) { brk = true; continue; }
    const r = k.getBoundingClientRect(), bot = r.bottom - box.top;
    let top = r.top - box.top, from = 0, part = 0;
    /* the item a piece (from its item `from`) is cut before, so that it ends above `limit`; -1: it isn't cut */
    const cutAt = limit => {
      let rw = rows.get(k); if (rw === undefined) rows.set(k, rw = blockRows(k, box));
      if (!rw) return -1;
      let c = from; while (c < rw.items.length && rw.bots[c] <= limit) c++;
      return c === from || c >= rw.items.length ? -1 : c;
    };
    for (;;) {
      /* what is cut stays on this page (its first part fits by construction); the rest comes next */
      let cut = -1;
      if (!brk && bot - start > avail && avail - (top - start) > 80) cut = cutAt(start + avail - 6);
      if (cut < 0 && pages[pages.length - 1].length && (brk || bot - start > avail || (!part && /^H[1-6]$/.test(k.tagName) && top - start > avail * .86))) {
        pages.push([]); start = top;
        /* on its new page a long list or table may still be taller than the page: cut it again */
        if (bot - start > avail) cut = cutAt(start + avail - 6);
      }
      brk = false;
      pages[pages.length - 1].push([k, part]);
      if (cut < 0) break;
      (cuts.get(k) || cuts.set(k, []).get(k)).push(cut);
      const rw = rows.get(k); top = rw.tops[cut] - rw.hdr; from = cut; part++;
    }
  }
  const pieces = new Map(); cuts.forEach((cs, k) => pieces.set(k, [k, ...cutBlock(k, rows.get(k), cs)]));
  mdBody.innerHTML = '';
  pages.forEach((ks, i) => {
    const pg = document.createElement('div'); pg.className = 'pg md-body';
    const pin = document.createElement('div'); pin.className = 'pg-in'; ks.forEach(([k, part]) => pin.appendChild(part ? pieces.get(k)[part] : k));
    pg.appendChild(pin); pg.insertAdjacentHTML('beforeend', `<span class="pn">${t('{n} of {total}', { n: i + 1, total: pages.length })}</span>`);
    mdBody.appendChild(pg);
  });
}
/* images in a document: a file next to it is read from the disk; the internet is not reached (no request leaves
   StellarVisor by itself), its images show their description instead. Each picture is read once while its document is
   on screen (by path: its URL and, once drawn, its size); A4 pages are laid out again when pictures they did not know
   the size of arrive, and that time each one takes its room before the pages are measured */
let imgCache = { doc: null, map: new Map() }, imgRelayT = 0;
function dropImgCache() { clearTimeout(imgRelayT); imgCache.map.forEach(e => { if (e.url) URL.revokeObjectURL(e.url); }); imgCache = { doc: null, map: new Map() }; }
function imgPathOf(n, src) {
  if (/^https?:/i.test(src) || !NATIVE || !n || !n.real || !n.parent) return null;
  const sep = n.path.includes('\\') ? '\\' : '/', out = [];
  const parts = (n.parent.path.replace(/[\\/]$/, '') + sep + safeDecode(src.split(/[?#]/)[0]).replace(/[\\/]/g, sep)).split(sep);
  for (const p of parts) { if (p === '..') out.pop(); else if (p !== '.') out.push(p); }
  return out.join(sep);
}
/* before the pages are measured: a picture already read gets its address and its proportions (width and height, so
   it holds its room while it decodes) */
function sizeImages(box) {
  if (imgCache.doc !== md.doc) return;
  const num = v => /^\d+(\.\d+)?$/.test(v || '') ? +v : 0;
  $$('img[data-src]', box).forEach(img => {
    const e = imgCache.map.get(imgPathOf(md.doc.node, img.dataset.src)); if (!e || !e.url || !e.w || !e.h) return;
    img.src = e.url;
    const w = num(img.getAttribute('width')), h = num(img.getAttribute('height'));
    if (!img.hasAttribute('width') && !img.hasAttribute('height')) { img.setAttribute('width', e.w); img.setAttribute('height', e.h); }
    else if (w && !img.hasAttribute('height')) img.setAttribute('height', Math.round(w * e.h / e.w));
    else if (h && !img.hasAttribute('width')) img.setAttribute('width', Math.round(h * e.w / e.h));
  });
}
function fixImages() {
  const d = md.doc, n = d.node;
  if (imgCache.doc !== d) { dropImgCache(); imgCache.doc = d; }
  const relay = () => {
    if (!md.paged) return;
    clearTimeout(imgRelayT); imgRelayT = setTimeout(() => {
      if (md.doc !== d || d.kind !== 'md' || md.mode !== 'read' || !md.paged || view !== 'md') return;
      const r = mdScroll.scrollTop / Math.max(1, mdScroll.scrollHeight - mdScroll.clientHeight);
      renderDoc(false); mdScroll.scrollTop = r * (mdScroll.scrollHeight - mdScroll.clientHeight);
    }, 160);
  };
  $$('img[data-src]', mdBody).forEach(img => {
    const src = img.dataset.src;
    const off = (label, title) => { const c = document.createElement('span'); c.className = 'img-off'; c.title = title; c.innerHTML = `${ic('img')}<span>${esc(label)}</span>`; img.replaceWith(c); };
    if (/^https?:/i.test(src)) return off(img.alt || t('Image from the internet'), t('Not loaded: {src}', { src }));
    const path = imgPathOf(n, src);
    if (!path) return off(img.alt || src, src);
    let e = imgCache.map.get(path);
    if (e && e.done) { if (e.url && !img.getAttribute('src')) img.src = e.url; return; }  /* read and drawn once: already in place */
    if (!e) {
      e = { url: null, w: 0, h: 0 };
      e.p = N.bytes(path).then(buf => { if (imgCache.map.get(path) !== e) return null; e.url = URL.createObjectURL(new Blob([buf], { type: mimeOf(path) })); return e.url; }, () => null);
      imgCache.map.set(path, e);
    }
    e.p.then(url => {
      if (!img.isConnected || md.doc !== d) return;
      if (!url) { off(img.alt || src, path); return; }
      img.addEventListener('load', () => { if (e.done) return; e.done = true; e.w = img.naturalWidth; e.h = img.naturalHeight; if (e.w && e.h) relay(); }, { once: true });
      img.addEventListener('error', () => { e.done = true; }, { once: true });
      img.src = url;
    });
  });
}
/* the bytes a text takes in UTF-8 (its size on the sheet's stats), counted a piece at a time into one small buffer: no
   copy of a 64 MB file is made to measure it. A pair of surrogates is never cut between two pieces */
function utf8Len(s) {
  const enc = new TextEncoder(), buf = new Uint8Array(Math.min(3 * 65536, 3 * s.length));
  let n = 0;
  for (let i = 0; i < s.length;) {
    let e = Math.min(s.length, i + 65536);
    if (e < s.length && (s.charCodeAt(e - 1) & 0xFC00) === 0xD800) e--;
    n += enc.encodeInto(s.slice(i, e), buf).written; i = e;
  }
  return n;
}
/* code and text: numbered lines in the language's colours; very long files show their first 20 000 lines */
const CODE_MAX = 20000;
function renderCode(src, lang, note = '') {
  const all = src.split('\n'), cut = all.length > CODE_MAX, text = cut ? all.slice(0, CODE_MAX).join('\n') : src;
  const lines = lang && text.length < 3e6 ? R.md.highlightLines(text, lang) : text.split('\n').map(esc);
  const nums = Array.from({ length: lines.length }, (_, i) => i + 1).join('\n');
  mdBody.className = 'pages';
  mdBody.innerHTML = `<div class="pg md-body wide code-pg">${note}<div class="cv"><pre class="ln" aria-hidden="true">${nums}</pre><pre class="cc"><code>${lines.join('\n')}</code></pre></div>${cut ? `<p class="cv-cut">${t('Showing the first {n} of {total} lines.', { n: R.num(CODE_MAX), total: R.num(all.length) })}</p>` : ''}</div>`;
  const lname = R.md.langName(lang) || t('Text'), size = R.bytes(utf8Len(src));
  md.stats = [[R.num(all.length), all.length === 1 ? t('line') : t('lines')], [lname, t('language'), lname], [size, t('size'), size]];
}
/* JSON: a tree that folds (two levels open), each type in its colour; not valid, the text with where it fails */
const JSON_MAX = 400;
/* comments and trailing commas (JSONC, VS Code's settings) are taken out, strings left alone; each one becomes as many
   spaces (a comment's line breaks stay), so a mistake is found at the same place. What lies between them is copied in
   one piece, never character by character */
function stripJsonComments(s) {
  const n = s.length, blank = t => t.replace(/[^\n]/g, ' '), ws = /\s*/y;
  let out = '', from = 0, i = 0;
  while (i < n) {
    const c = s.charCodeAt(i);
    if (c === 34) { i++; while (i < n) { const d = s.charCodeAt(i); i += d === 92 ? 2 : 1; if (d === 34) break; } continue; }  /* a string */
    if (c === 47 && (s.charCodeAt(i + 1) === 47 || s.charCodeAt(i + 1) === 42)) {
      const line = s.charCodeAt(i + 1) === 47, e = line ? s.indexOf('\n', i) : s.indexOf('*/', i + 2), end = e < 0 ? n : line ? e : e + 2;
      out += s.slice(from, i) + blank(s.slice(i, end)); i = from = end; continue;
    }
    if (c === 44) { ws.lastIndex = i + 1; ws.test(s); const k = ws.lastIndex; if (s[k] === '}' || s[k] === ']') { out += `${s.slice(from, i)} `; from = ++i; continue; } }
    i++;
  }
  return from ? out + s.slice(from) : s;
}
/* past this many values drawn, a folded branch is drawn when it is opened (a big file's tree stays light) */
const JSON_EAGER = 20000;
let jsonLazy = null;
function renderJson(src) {
  let v;
  /* plain JSON as it is; only what doesn't read is looked at for comments and trailing commas */
  const raw = src.replace(/^\uFEFF/, '');
  /* an empty file: said, as an empty table is, not "not valid" */
  if (!raw.trim()) {
    mdBody.className = 'pages';
    mdBody.innerHTML = `<div class="pg md-body wide json-pg"><div class="empty es es-sm"><b>${t('Empty file')}</b></div></div>`;
    md.stats = [['0', t('values')]];
    return;
  }
  try { v = JSON.parse(raw); } catch { v = undefined; }
  if (v === undefined) try { v = JSON.parse(stripJsonComments(raw)); }
  catch (e) {
    const m = /position (\d+)/.exec(e.message), pos = m ? +m[1] : -1, line = pos >= 0 ? src.slice(0, pos).split('\n').length : 0;
    renderCode(src, 'json', `<div class="jv-err">${ic('x')}<span><b>${t('This JSON is not valid')}</b><small>${esc(e.message)}${line ? ` · ${t('line {n}', { n: line })}` : ''}</small></span></div>`);
    md.stats[1] = [t('Not valid'), 'JSON', t('Invalid JSON')];
    return;
  }
  let count = 0, budget = JSON_EAGER;
  const lazy = [];
  /* the values a branch holds (as many as the tree would draw), without drawing them */
  const tally = x => { if (x === null || typeof x !== 'object') return 1; const arr = Array.isArray(x), ks = arr ? null : Object.keys(x), len = arr ? x.length : ks.length; let c = 1; for (let i = 0; i < len && i < JSON_MAX; i++) c += tally(arr ? x[i] : x[ks[i]]); return c; };
  const val = x => x === null ? '<span class="tk-k">null</span>' : typeof x === 'string' ? `<span class="tk-s">"${esc(x.length > 2000 ? x.slice(0, 2000) + '…' : x)}"</span>`
    : typeof x === 'number' ? `<span class="tk-n">${x}</span>` : `<span class="tk-k">${x}</span>`;
  /* an array's indexes are never listed (a million items would make a million numbers to show 400) */
  const kidsOf = (x, depth) => {
    const arr = Array.isArray(x), ks = arr ? null : Object.keys(x), len = arr ? x.length : ks.length, out = [];
    for (let i = 0; i < len && i < JSON_MAX; i++) out.push(node(arr ? x[i] : x[ks[i]], arr ? null : ks[i], depth + 1, depth === 0 ? `jk-${i}` : null));
    return out.join('') + (len > JSON_MAX ? `<div class="jt-more">${t('and {n} more', { n: R.num(len - JSON_MAX) })}</div>` : '');
  };
  const node = (x, key, depth, id) => {
    const k = key == null ? '' : `<span class="tk-f">${esc(key)}</span><span class="jt-p">:</span> `;
    if (x === null || typeof x !== 'object') { count++; budget--; return `<div class="jt-l"${id ? ` id="${id}"` : ''}>${k}${val(x)}</div>`; }
    const arr = Array.isArray(x), len = arr ? x.length : Object.keys(x).length, open = depth < 2;
    const head = `<summary>${k}<span class="jt-b">${arr ? `[${len}]` : `{${len}}`}</span></summary>`;
    if (!open && budget <= 0) { count += tally(x); return `<details class="jt" data-lz="${lazy.push([x, depth]) - 1}"${id ? ` id="${id}"` : ''}>${head}<div class="jt-c"></div></details>`; }
    count++; budget--;
    return `<details class="jt"${open ? ' open' : ''}${id ? ` id="${id}"` : ''}>${head}<div class="jt-c">${kidsOf(x, depth)}</div></details>`;
  };
  mdBody.className = 'pages';
  mdBody.innerHTML = `<div class="pg md-body wide json-pg"><div class="jt-root">${node(v, null, 0)}</div></div>`;
  /* a branch left folded is drawn when it opens, with a budget of its own */
  const fill = (el, b = JSON_EAGER) => { const i = +el.dataset.lz, it = lazy[i]; el.removeAttribute('data-lz'); if (!it) return 0; lazy[i] = null; budget = b; el.lastElementChild.innerHTML = kidsOf(it[0], it[1]); return 1; };
  /* find (Ctrl F) reaches the branches never drawn: a folded one whose keys or values hold the words (as the tree writes
     them, folded as find folds) is drawn one level at a time, and below it only the branches that hold them too, in
     the page's order, until about as many matches as find marks (3000) are on the sheet. Each branch is looked
     through once per search */
  const textOf = x => x === null ? 'null' : typeof x === 'string' ? `"${x.length > 2000 ? x.slice(0, 2000) + '…' : x}"` : String(x);
  const hit = (s, nq) => (/^[\x00-\x7f]*$/.test(s) ? s.toLowerCase() : fold1(s.normalize('NFC'))).includes(nq);  /* (plain ASCII has nothing to fold but its case) */
  const has = (x, nq, memo) => {
    if (x === null || typeof x !== 'object') return hit(textOf(x), nq);
    if (memo.has(x)) return memo.get(x);
    const arr = Array.isArray(x), ks = arr ? null : Object.keys(x), len = arr ? x.length : ks.length;
    let r = hit(arr ? `[${len}]` : `{${len}}`, nq);
    for (let i = 0; !r && i < len && i < JSON_MAX; i++) r = (!arr && hit(ks[i], nq)) || has(arr ? x[i] : x[ks[i]], nq, memo);
    memo.set(x, r); return r;
  };
  const seek = nq => {
    const memo = new Map(), stack = $$('details[data-lz]', jsonLazy.box).reverse(); let shown = 0, drawn = 0;
    while (stack.length && shown < 3000 && drawn < 200000) {
      const el = stack.pop(), it = lazy[+el.dataset.lz]; if (!it || !has(it[0], nq, memo)) continue;
      const x = it[0], arr = Array.isArray(x), ks = arr ? null : Object.keys(x);
      for (let i = 0; i < (arr ? x.length : ks.length) && i < JSON_MAX; i++) { const c = arr ? x[i] : x[ks[i]]; if ((!arr && hit(ks[i], nq)) || ((c === null || typeof c !== 'object') && hit(textOf(c), nq))) shown++; drawn++; }
      fill(el, 0);
      stack.push(...$$('details[data-lz]', el).reverse());
    }
  };
  jsonLazy = lazy.length ? { box: $('.jt-root', mdBody), fill: el => { if (fill(el)) refind(); }, seek } : null;
  if (v && typeof v === 'object') md.toc = (Array.isArray(v) ? v.slice(0, JSON_MAX).map((_, i) => `[${i}]`) : Object.keys(v).slice(0, JSON_MAX)).map((t, i) => ({ lv: 1, text: String(t), id: `jk-${i}` }));
  const top = v && typeof v === 'object' ? (Array.isArray(v) ? v.length : Object.keys(v).length) : 1;
  md.stats = [[R.num(top), Array.isArray(v) ? (top === 1 ? t('item') : t('items')) : (top === 1 ? t('key') : t('keys'))], [R.num(count), count === 1 ? t('value') : t('values')], [t('Valid'), 'JSON', t('Valid JSON')]];
}
/* (a details' toggle doesn't bubble: caught on the way down) */
mdBody.addEventListener('toggle', e => { const el = e.target; if (jsonLazy && el.open && el.dataset && el.dataset.lz != null && jsonLazy.box.contains(el)) jsonLazy.fill(el); }, true);
/* tables: CSV or TSV (comma, semicolon or tab, found from the first line), the header fixed, sorted by any column */
const TABLE_MAX = 5000;
function parseCsv(src, name = '') {
  const nl = src.indexOf('\n'), first = nl < 0 ? src : src.slice(0, nl), cnt = ch => first.split(ch).length;
  /* a first line with none of them (one column, or an empty file) is a CSV: comma */
  const best = [['\t', cnt('\t')], [';', cnt(';')], [',', cnt(',')]].sort((a, b) => b[1] - a[1])[0];
  const sep = R.ext(name) === 'tsv' ? '\t' : best[1] > 1 ? best[0] : ',';
  /* a cell's text is taken in pieces (from `from` up to the next quote, separator or line end), never a character at a
     time; a quote opens only at the start of a cell, "" inside quotes is one quote, a lone \r outside them goes */
  const rows = [], S = sep.charCodeAt(0), n = src.length; let row = [], cell = '', q = false, from = 0;
  for (let i = 0; i < n; i++) {
    const c = src.charCodeAt(i);
    if (q) { if (c === 34) { cell += src.slice(from, i); if (src.charCodeAt(i + 1) === 34) { cell += '"'; i++; } else q = false; from = i + 1; } continue; }
    if (c === 34) { if (cell === '' && from === i) { q = true; from = i + 1; } }
    else if (c === S) { row.push(cell + src.slice(from, i)); cell = ''; from = i + 1; }
    else if (c === 10) { row.push(cell + src.slice(from, i)); rows.push(row); row = []; cell = ''; from = i + 1; }
    else if (c === 13) { cell += src.slice(from, i); from = i + 1; }
  }
  cell += src.slice(from);
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return { sep, head: rows.shift() || [], rows };
}
function renderTable(src) {
  const tb = md.table = md.table && md.table.src === src ? md.table : Object.assign(parseCsv(src, md.doc.name), { src, col: -1, dir: 1 });
  mdBody.className = 'pages';
  if (!tb.head.length && !tb.rows.length) {
    /* an empty file: said, instead of a table of nothing */
    mdBody.innerHTML = `<div class="pg md-body wide table-pg"><div class="empty es es-sm"><b>${t('Empty file')}</b><p>${t('Write the rows in Edit, with their values separated by commas.')}</p></div></div>`;
    md.stats = [['0', t('rows')], ['0', t('columns')]];
    return;
  }
  mdBody.innerHTML = `<div class="pg md-body wide table-pg"><table class="tv"><thead><tr><th class="rn">#</th>${tb.head.map((h, i) => `<th data-col="${i}" tabindex="0" aria-sort="${tb.col === i ? (tb.dir > 0 ? 'ascending' : 'descending') : 'none'}" class="${tb.col === i ? (tb.dir > 0 ? 'asc' : 'desc') : ''}"><span>${esc(h)}</span>${ic('up', 'so')}</th>`).join('')}</tr></thead><tbody></tbody></table></div>`;
  paintRows();
  if (R.chart) R.chart.attach($('.table-pg', mdBody), tb, { name: md.doc.name, save: (bytes, name) => saveCopy(md.doc, bytes, name, { name: 'PNG', extensions: ['png'] }, 'image/png') });
  const sepName = { ',': t('comma'), ';': t('semicolon'), '\t': t('tab') }[tb.sep];
  md.stats = [[R.num(tb.rows.length), tb.rows.length === 1 ? t('row') : t('rows')], [tb.head.length, tb.head.length === 1 ? t('column') : t('columns')], [sepName, t('separator'), t('separated by {name}', { name: sepName })]];
}
const numOf = s => +String(s).replace(/\s/g, '').replace(',', '.');
function paintRows() {
  const tb = md.table; let rows = tb.rows;
  if (tb.col >= 0) {
    /* each row's key is read once (not twice per comparison), and the words are compared by one collator */
    const c = tb.col, num = rows.every(r => r[c] === undefined || r[c] === '' || !isNaN(numOf(r[c])));
    const keys = rows.map(r => num ? numOf(r[c] ?? '') || 0 : String(r[c] ?? '')), cmp = num ? null : NAME_ORDER.compare;
    const order = keys.map((_, i) => i).sort((a, b) => tb.dir * (num ? keys[a] - keys[b] : cmp(keys[a], keys[b])));
    rows = order.map(i => rows[i]);
  }
  /* the first rows, as many as make about 400 000 cells: a table thousands of columns wide is not drawn as millions */
  const max = Math.max(1, Math.min(TABLE_MAX, Math.floor(400000 / (tb.head.length + 1)))), shown = rows.slice(0, max);
  $('tbody', mdBody).innerHTML = shown.map((r, i) => `<tr><td class="rn">${i + 1}</td>${tb.head.map((_, j) => `<td>${esc(r[j] ?? '')}</td>`).join('')}</tr>`).join('')
    + (rows.length > max ? `<tr class="tv-cut"><td colspan="${tb.head.length + 1}">${t('Showing {n} of {total} rows.', { n: R.num(max), total: R.num(rows.length) })}</td></tr>` : '');
  refind();
}
mdBody.addEventListener('click', e => {
  const th = e.target.closest('.tv th[data-col]'); if (!th || !md.table) return;
  const c = +th.dataset.col, t = md.table;
  t.dir = t.col === c ? -t.dir : 1; t.col = c; sound('tab_switch');
  $$('.tv th[data-col]', mdBody).forEach(h => { h.classList.remove('asc', 'desc'); h.setAttribute('aria-sort', 'none'); }); th.classList.add(t.dir > 0 ? 'asc' : 'desc'); th.setAttribute('aria-sort', t.dir > 0 ? 'ascending' : 'descending');
  paintRows();
});
/* images: fitted to the window or at their own size; the arrows walk the folder */
/* the picture's room: from where it starts to the bottom of the reader, less the desk's margin below it (reader.css),
   so the reader never scrolls under a fitted picture */
function sizeImgBox() {
  const box = $('.imgv.iv', mdBody); if (!box) return;
  const top = box.getBoundingClientRect().top - mdScroll.getBoundingClientRect().top + mdScroll.scrollTop;
  const below = parseFloat(getComputedStyle(desk).paddingBottom) || 0;
  box.style.height = `${Math.max(240, Math.floor(mdScroll.clientHeight - top - below))}px`;
}
/* a picture opened from Windows: the window takes the picture's shape (as large as 90 % of the screen allows, never
   past the picture's own pixels) and is centred; going to the full app gives it back its own size */
let winFit = false;
async function fitWindowTo(iw, ih, chrome) {
  chrome = chrome || (md.iv && md.iv.chrome());               /* a picture's, or a video's (js/video.js) */
  if (!NATIVE || !chrome || !iw || !ih) return;
  const scr = await N.win.screen(); if (!scr) return;
  const z = devicePixelRatio / scr.f;                       /* CSS pixels to the window's logical ones (the app's zoom) */
  const ch = chrome, ox = ch.x * z, oy = ch.y * z;          /* what the window adds around the picture */
  const k = Math.min(1, (scr.w * .9 - ox) / (iw * z), (scr.h * .9 - oy) / (ih * z));
  const w = Math.max(640, Math.round(iw * z * k + ox)), h = Math.max(420, Math.round(ih * z * k + oy));
  await N.win.fitTo(Math.min(w, scr.w), Math.min(h, scr.h));
}
function renderImage() {
  const d = md.doc;
  if (!d.url && !d.real && !(d.node && d.node.real)) d.url = R.imgedit.sample(d.name);  /* the preview's pictures, painted (js/imgedit.js) */
  const src = R.imgedit.view(d) || d.url;  /* edited: the picture as it will be saved */
  mdBody.className = 'pages';
  mdBody.innerHTML = `<div class="imgv${src ? ' iv' : ''}">${src ? `<img src="${src}" alt="${esc(d.name)}" draggable="false">` : `<span class="thumb big" style="--g:${sampleArt(d.node || d)}"></span>`}</div>`;
  const fmt = R.ext(d.name).toUpperCase(), size = (d.node && d.node.size) || d.size || '';
  md.stats = [['…', t('pixels')], [fmt, t('format'), fmt], [size || '—', t('size'), size || null]].filter(s => s[2] !== null);
  const img = $('.imgv img', mdBody);
  if (img) {
    sizeImgBox();
    /* the wheel zooms where the pointer is, a drag moves it (js/imgview.js); the zoom shows in the bar */
    if (md.iv) { md.iv.destroy(); md.iv = null; }
    md.iv = R.imgview.attach($('.imgv', mdBody), img, { change: () => { const z = $('#zv'); if (z) z.textContent = `${md.iv ? md.iv.percent : 100} %`; const f = $('#tbFit'), on = !!(md.iv && md.iv.fitted); f.classList.toggle('on', on); f.setAttribute('aria-pressed', on); } });
    img.addEventListener('load', () => {
      /* a picture left before it was decoded (the arrows, another file) still loads: its size is not the next one's */
      if (md.doc !== d || !img.isConnected) return;
      md.stats[0] = [`${img.naturalWidth} × ${img.naturalHeight}`, t('pixels')]; paintStats(); paintInfo();
      if (winFit && focus && md.doc === d) { winFit = false; fitWindowTo(img.naturalWidth, img.naturalHeight); }
    }, { once: true });
    /* a picture that can't be decoded (damaged, or a format this PC can't draw): said, instead of an empty box */
    img.addEventListener('error', () => {
      if (md.doc !== d || !img.isConnected) return;
      if (md.iv) { md.iv.destroy(); md.iv = null; }
      const box = img.parentElement; box.classList.add('bad');
      box.innerHTML = `<div class="empty es"><b>${t("Couldn't show the image")}</b><p>${t("It may be damaged, or in a format this PC can't draw.")}</p></div>`;
      md.stats[0] = ['—', t('pixels')]; paintStats(); paintInfo(); syncTools();
    }, { once: true });
  }
  else md.stats[0] = ['1920 × 1280', t('pixels')];
  if (R.photo && R.photo.decorate(d, mdBody)) { if (md.iv) { md.iv.destroy(); md.iv = null; } md.stats[0] = ['—', t('pixels')]; }
  part('raster', 'decorate', d, mdBody);  /* a TIFF's pages, a Photoshop file's layers (js/raster.js) */
  R.privacy.attach(d, { open: p => openPath(p, { focus }) });  /* what the photo reveals (js/privacy.js) */
}
/* ---------- archives (.zip): a folder you walk through without extracting; what is inside opens with the other
   modules, one file can be saved, or everything extracted into a new folder ---------- */
async function openZip(buf, name = '') {
  /* 7z, RAR, TAR, GZ and the others are read by js/archive.js, in the same shape. A ZIP by the app's own reader, also
     one that doesn't start with its mark (bytes before it, a self-extracting one: it was refused as no archive at all);
     a ZIP64 one, which that reader doesn't read, through libarchive */
  const k = R.archive ? R.archive.sniff(buf) : 'zip';
  const z = k && k !== 'zip' ? await R.archive.open(buf, name) : await R.zip.open(buf).catch(e => {
    if (R.archive && e && e.message === 'zip64') return R.archive.lib(buf, name);
    if (R.archive && !k) return R.archive.open(buf, name);
    throw e;
  });
  /* each entry is shown by its cleaned path (no '..', no drive letters, no characters Windows refuses) and read as its
     own entry (raw), never by a name another entry may share */
  const files = (z.all || [...z.files.values()]).filter(f => !f.name.endsWith('/') && !/(^|\/)__MACOSX\//.test(f.name)).map(f => ({ ...f, raw: f, name: zipPath(null, f.name) })).filter(f => f.name);
  /* two entries that clean to the same path (or that Windows sees as one: case) are both listed, opened and extracted */
  zipNames(files.map(f => f.name)).forEach((name, i) => { files[i].name = name; });
  return { z, files, cwd: '', total: files.reduce((s, f) => s + f.full, 0), packed: z.packed ?? files.reduce((s, f) => s + f.size, 0) };
}
/* the preview's sample archive, made on the spot */
const sampleSvg = (a, b, t) => `<svg xmlns="http://www.w3.org/2000/svg" width="960" height="640" viewBox="0 0 960 640"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs><rect width="960" height="640" fill="url(#g)"/><circle cx="720" cy="180" r="70" fill="#fff" opacity=".8"/><text x="60" y="580" font-family="sans-serif" font-size="44" fill="#fff">${t}</text></svg>`;
const sampleZip = () => { const ph = t('photos'), no = t('notes'); return R.zip.make([
  [t('Read me.txt'), t('Trip photos and notes.\nThis archive is a sample from the StellarVisor preview.\n')],
  [`${ph}/${t('beach')}.svg`, sampleSvg('#3BA7E0', '#F4C27A', t('Beach'))], [`${ph}/${t('mountain')}.svg`, sampleSvg('#2E5E4E', '#9ED6FF', t('Mountain'))], [`${ph}/${t('city')}.svg`, sampleSvg('#3B2E5A', '#FF7A66', t('City'))],
  [`${no}/${t('itinerary')}.md`, t('# Itinerary\n\n1. **Monday**: arrival and a walk around the harbor.\n2. **Tuesday**: a trip to the mountains.\n3. **Wednesday**: museum and the way back.\n\n- [x] Book the hotel\n- [ ] Buy the train tickets\n')],
  [`${no}/${t('expenses')}.csv`, t('Day,Item,Amount\nMonday,Hotel,180\nMonday,Dinner,42\nTuesday,Train,36\nWednesday,Museum,24\n')],
]); };
const zipDirs = (zv, cwd) => {
  const dirs = new Map(), files = [];
  for (const f of zv.files) {
    if (!f.name.startsWith(cwd)) continue;
    const rest = f.name.slice(cwd.length), i = rest.indexOf('/');
    if (i < 0) files.push(f);
    else { const d = rest.slice(0, i), cur = dirs.get(d) || { name: d, count: 0, full: 0 }; cur.count++; cur.full += f.full; dirs.set(d, cur); }
  }
  return { dirs: [...dirs.values()].sort(byName), files: files.sort(byName) };  /* one collator (byName), not one per comparison */
};
/* an entry's date in the listing: one formatter, made the first time */
let zipDateF = null;
const zipDate = () => zipDateF || (zipDateF = new Intl.DateTimeFormat(R.i18n.locale, { day: 'numeric', month: 'short', year: 'numeric' }));
function renderZip() {
  const d = md.doc, zv = d.zip, { dirs, files } = zipDirs(zv, zv.cwd);
  const base = f => f.name.slice(zv.cwd.length);
  const crumbs = [['', d.name], ...zv.cwd.split('/').filter(Boolean).map((p, i, a) => [a.slice(0, i + 1).join('/') + '/', p])];
  const date = w => w ? zipDate().format(w) : '';
  const nFiles = n => n === 1 ? t('{n} file', { n: 1 }) : t('{n} files', { n: R.num(n) });
  mdBody.className = 'pages';
  mdBody.innerHTML = `<div class="pg md-body wide zip-pg">
    <div class="zp-head"><nav class="zp-crumbs">${crumbs.map(([p, t], i) => `${i ? `<span class="sep">${ic('chev')}</span>` : ''}<button class="zp-cr${i === crumbs.length - 1 ? ' on' : ''}" data-zd="${esc(p)}">${i ? fic(R.fileIcon(t, true)) : fic(R.fileIcon(d.name))}<span>${esc(t)}</span></button>`).join('')}</nav>
      <span class="zp-sum">${nFiles(zv.files.length)} · ${R.bytes(zv.total)}</span></div>
    <div class="zp-list" role="list">
      ${zv.cwd ? `<div class="zp-row up" role="listitem" tabindex="0" data-zd="${esc(zv.cwd.split('/').slice(0, -2).join('/') + (zv.cwd.split('/').length > 2 ? '/' : ''))}">${ic('up')}<b>${t('Up one level')}</b><span></span><span></span><span></span></div>` : ''}
      ${dirs.map(x => `<div class="zp-row" role="listitem" tabindex="0" data-zd="${esc(zv.cwd + x.name + '/')}">${fic(R.fileIcon(x.name, true))}<b>${esc(x.name)}</b><span>${nFiles(x.count)}</span><span>${R.bytes(x.full)}</span><span></span></div>`).join('')}
      ${files.map(f => { const k = R.kindFor(base(f)); return `<div class="zp-row file${k ? '' : ' none'}${f.locked ? ' locked' : NATIVE ? ' sv' : ''}" role="listitem" tabindex="0" data-zp="${esc(f.name)}" title="${esc(f.name)}${k ? '' : ` · ${t("StellarVisor doesn't open this type yet; you can save it")}`}">${fic(R.fileIcon(base(f)))}<b>${esc(base(f))}</b><span>${f.locked ? t('Password protected') : date(f.when)}</span><span>${R.bytes(f.full)}</span><span class="zp-act">${NATIVE && !f.locked ? `<button class="tb" data-zsave="${esc(f.name)}" title="${t('Save this file…')}" aria-label="${t('Save this file')}">${ic('down')}</button>` : ''}</span></div>`; }).join('')}
      ${!dirs.length && !files.length ? `<div class="empty es es-sm"><b>${t('Empty folder')}</b></div>` : ''}
    </div></div>`;
  const saved = zv.total ? Math.max(0, Math.round((1 - zv.packed / zv.total) * 100)) : 0;
  md.stats = [[R.num(zv.files.length), zv.files.length === 1 ? t('file') : t('files')], [R.bytes(zv.total), t('uncompressed')], [`${saved} %`, t('space saved')]];
}
/* a name inside an archive made safe for the disk: no climbing out ('..'), no drive or root, no characters Windows
   refuses, no trailing dots or spaces, and no device names (CON, NUL, COM1...) */
const zipPath = (zv, name) => name.split('/').filter(p => p && p !== '.' && p !== '..').map(p => p.replace(/[<>:"|?*\u0000-\u001f]/g, '_').replace(/[. ]+$/, '')).filter(Boolean)
  .map(p => /^(con|prn|aux|nul|com\d|lpt\d|conin\$|conout\$)(\.|$)/i.test(p) ? `_${p}` : p).join('/');
/* the cleaned paths of an archive's files made unique, the way Windows compares them (case aside): a repeat, or a file
   with the name of a folder another path goes through (a file "a" and "a/b.txt"), gets " (2)", " (3)"... before its
   extension, so "extract all" never writes one over another nor fails on it, and each row opens its own file. The next
   number of each name is kept (thousands of entries with one name are not counted up from 2 each time) */
function zipNames(names) {
  const dirs = new Set(), used = new Set(), next = new Map();
  for (const n of names) { const low = n.toLowerCase(); for (let i = low.indexOf('/'); i >= 0; i = low.indexOf('/', i + 1)) dirs.add(low.slice(0, i)); }
  return names.map(n => {
    const low = n.toLowerCase(), slash = n.lastIndexOf('/'), dot = n.lastIndexOf('.'), cut = dot > slash + 1 ? dot : n.length;
    let name = n, k = next.get(low) || 2;
    while (used.has(name.toLowerCase()) || dirs.has(name.toLowerCase())) name = `${n.slice(0, cut)} (${k++})${n.slice(cut)}`;
    if (name !== n) next.set(low, k);
    used.add(name.toLowerCase());
    return name;
  });
}
/* bytes taken out of something (an archive, an e-mail) made into a document of their kind; false when they cannot be read */
async function fillFromBytes(doc, data) {
  const kind = doc.kind, base = doc.name, buf = () => data.slice().buffer;
  try {
    if (isMedia(kind)) {
      /* a song or a film inside an archive or an e-mail: its bytes as a blob URL the player streams */
      if (!MEDIA(kind)) { noPlayer(kind); return false; }
      doc.url = URL.createObjectURL(new Blob([data], { type: mimeOf(base) }));
      try { doc.view = await MEDIA(kind).open(doc.url, base, { size: data.length }); } catch (e) { URL.revokeObjectURL(doc.url); doc.url = null; throw e; }
    }
    else if (kind === 'docx') doc.docx = await R.docx.toHtml(buf());
    else if (kind === 'font') doc.font = await R.font.open(buf(), base);
    else if (kind === 'epub') doc.book = await R.epub.open(buf());
    else if (kind === 'comic') doc.comic = await R.comic.open(buf(), base);
    else if (kind === 'zip') doc.zip = await openZip(buf(), base);
    else if (kind === 'mail') doc.mail = R.mail.open(buf());
    else if (kind === 'model') doc.model = await R.model.open(buf(), base);
    else if (kind === 'db') doc.db = R.sqlite.open(buf());
    else if (VIEWS[kind]) doc.view = await VIEWS[kind].open(buf(), base);
    else if (BIN(kind)) doc.url = await imgUrl(data, base);
    else doc.src = new TextDecoder().decode(data).replace(/^﻿/, '').replace(/\r\n?/g, '\n');
    return true;
  } catch (e) { toast(t("Couldn't read it"), { sub: `${base}: ${kind === 'font' ? fontErr(e) : docxErr(e)}`, sound: 'error' }); return false; }
}
const freeDoc = d => { if (isMedia(d.kind)) freeMedia(d); if (d.view && !isMedia(d.kind) && VIEWS[d.kind] && VIEWS[d.kind].free) VIEWS[d.kind].free(d); if (d.ie) R.imgedit.free(d); if (d.url) { if (R.raster) R.raster.forget(d.url); URL.revokeObjectURL(d.url); d.url = null; } if (d.zip && d.zip.z.close) d.zip.z.close();  /* (libarchive's worker and the files it unpacked, js/archive.js; a TIFF's pages, js/raster.js) */ [d.docx, d.book, d.comic, d.mail].forEach(x => x && x.urls.forEach(u => URL.revokeObjectURL(u))); if (d.book) d.book.freed = true; /* (a picture still being read is not given an address) */ if (d.font && d.font.face) document.fonts.delete(d.font.face); };
/* a document something can still come back to: a draft, or a draft opened from it (its Back button returns to it) */
const inUse = d => [...drafts.values(), ...opened.filter(e => e.doc)].some(x => { for (let c = x.doc, n = 0; c && n < 32; c = (c.inZip || c.inMail || {}).doc, n++) if (c === d) return true; return false; });
async function openInZip(name, zd = md.doc) {
  const key = `zip:${docKey(zd)}:${zipPath(null, name)}`;
  if (drafts.has(key)) { reopenDraft(key); return; }
  const tok = ++openTok;
  const zv = zd.zip, f = zv.files.find(x => x.name === name); if (!f) return;
  const base = name.split('/').pop(), kind = R.kindFor(base);
  if (f.locked) { toast(t('This file has a password'), { sub: t("StellarVisor doesn't open protected archives yet."), sound: 'unavailable' }); return; }
  if (!kind) { const m = R.modFor(base); toast(m ? t('Coming soon: {name}', { name: m.later || m.name }) : t("StellarVisor doesn't open .{ext} files yet", { ext: R.ext(base) || '?' }), { sub: NATIVE ? t('You can save it with the button on its row.') : base, sound: 'unavailable' }); return; }
  let data;
  try { data = await zv.z.read(f.raw); } catch (e) { if (tok === openTok) toast(t("Couldn't read it"), { sub: `${base}: ${docxErr(e)}`, sound: 'error' }); return; }
  if (tok !== openTok) return;
  const doc = { name: base, node: null, kind, key, inZip: { doc: zd, path: name }, size: R.bytes(f.full) };
  if (!await fillFromBytes(doc, data)) return;
  if (tok !== openTok) { freeDoc(doc); return; }
  openMd(doc, { focus });
}
async function saveFromZip(name) {
  const zv = md.doc.zip, f = zv.files.find(x => x.name === name); if (!f || !NATIVE) return;
  let path; try { path = await N.saveDialog(name.split('/').pop(), [{ name: t('File'), extensions: [R.ext(name) || '*'] }]); } catch (e) { toast(t("Couldn't open the dialog"), { sub: errText(e), sound: 'error' }); return; }
  if (!path) return;
  try {
    const data = await zv.z.read(f.raw);
    /* the save dialog has already asked before replacing a file */
    await N.writeBytes(path, data, true);
    toast(t('Saved'), { sub: path, sound: 'success' });
  } catch (e) { toast(t("Couldn't save"), { sub: errText(e), sound: 'error' }); }
}
async function extractAll() {
  const d = md.doc, zv = d && d.zip; if (!zv) return;
  if (!NATIVE) { toast(t('In the app, it extracts into a new folder'), { sub: t("The preview doesn't write to your disk."), sound: false }); return; }
  let dest; try { dest = await N.pickFolder(t('Extract {name} to…', { name: d.name })); } catch (e) { toast(t("Couldn't open the dialog"), { sub: errText(e), sound: 'error' }); return; }
  if (!dest) return;
  const sep = dest.includes('\\') ? '\\' : '/', stem = R.archive ? R.archive.stem(d.name) : d.name.replace(/\.zip$/i, '');
  /* always a new folder named after the archive: nothing already on the disk is touched */
  let root = `${dest.replace(/[\\/]$/, '')}${sep}${stem}`, n = 2;
  while (await N.stat(root).then(() => true, () => false)) root = `${dest.replace(/[\\/]$/, '')}${sep}${stem} (${n++})`;
  const list = zv.files.filter(f => !f.locked);
  let done = 0, fail = 0;
  const prog = toast(t('Extracting {name}…', { name: d.name }), { sub: t('{n} of {total}', { n: 0, total: list.length }), sound: false, sticky: true });
  for (const f of list) {
    const rel = f.name;
    try { await N.writeBytes(root + sep + rel.split('/').join(sep), await zv.z.read(f.raw)); done++; } catch { fail++; }
    if (prog && prog.sub && (done + fail) % 10 === 0) prog.sub(t('{n} of {total}', { n: done + fail, total: list.length }));
  }
  if (prog && prog.close) prog.close();
  toast(fail ? t('Extracted {n} of {total}', { n: done, total: list.length }) : t('Extracted'), { sub: fail ? t("{n} couldn't be extracted · {path}", { n: fail, path: root }) : root, sound: fail ? 'warning' : 'success', action: t('Open the folder'), onAction: () => { setFocus(false, { instant: true }); go('home'); openPath(root); } });
}
mdBody.addEventListener('click', e => {
  if (!md.doc || md.doc.kind !== 'zip') return;
  const s = e.target.closest('[data-zsave]'); if (s) { e.stopPropagation(); saveFromZip(s.dataset.zsave); return; }
  const dbtn = e.target.closest('[data-zd]'); if (dbtn) { md.doc.zip.cwd = dbtn.dataset.zd; sound('tab_switch'); renderZip(); mdScroll.scrollTop = 0; refind(); assemble(mdBody, 0, 18, '.zp-row'); return; }
  const r = e.target.closest('[data-zp]'); if (r) openInZip(r.dataset.zp);
});
/* logs: each line in its level's colour (lines without a level, like a stack trace, go with the one before), and
   filters by level and by text; the first 20 000 lines that pass are shown */
const LOG_LV = [['e', t('Errors'), /\b(FATAL|CRIT(ICAL)?|ERROR|ERR|SEVERE|PANIC|EXCEPTION)\b|^\s*\[?E\]|Traceback|Exception\b/i], ['w', t('Warnings'), /\b(WARN(ING)?|WRN)\b|^\s*\[?W\]/i], ['i', t('Information'), /\b(INFO|INF|NOTICE)\b|^\s*\[?I\]/i], ['d', t('Debug'), /\b(DEBUG|DBG|TRACE|VERBOSE)\b|^\s*\[?D\]/i]];
const LOG_MAX = 20000;
function logParse(src) {
  const lines = src.split('\n'); if (lines.length && lines[lines.length - 1] === '') lines.pop();
  const lv = new Uint8Array(lines.length), counts = [0, 0, 0, 0, 0];
  let prev = 4;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i].slice(0, 400); let k = 4;
    for (let j = 0; j < 4; j++) if (LOG_LV[j][2].test(l)) { k = j; break; }
    if (k === 4 && prev !== 4 && /^\s+(at |\.\.\.|File |Caused by|\S)|^\s*$/.test(lines[i]) && /^\s/.test(lines[i])) k = prev;
    lv[i] = k; counts[k]++; prev = k === 4 ? prev : k;
  }
  return { lines, lv, counts };
}
function renderLog() {
  const d = md.doc, L = d.log && d.log.src === d.src ? d.log : (d.log = Object.assign(logParse(d.src), { src: d.src, on: [1, 1, 1, 1, 1], q: '' }));
  mdBody.className = 'pages';
  mdBody.innerHTML = `<div class="pg md-body wide log-pg">
    <div class="lg-bar">${LOG_LV.map(([k, label], j) => L.counts[j] ? `<button class="lg-f lv-${k}${L.on[j] ? ' on' : ''}" data-lv="${j}" aria-pressed="${!!L.on[j]}"><i></i>${label}<em>${R.num(L.counts[j])}</em></button>` : '').join('')}${L.counts[4] ? `<button class="lg-f lv-n${L.on[4] ? ' on' : ''}" data-lv="4" aria-pressed="${!!L.on[4]}"><i></i>${t('No level')}<em>${R.num(L.counts[4])}</em></button>` : ''}
      <label class="lg-q">${ic('search')}<input type="search" placeholder="${t('Filter lines')}" value="${esc(L.q)}" spellcheck="false"></label><button class="tb" data-lgend title="${t('Go to the end')}" aria-label="${t('Go to the end')}">${ic('down')}</button></div>
    <div class="lgv"></div></div>`;
  paintLog();
  const q = $('.lg-q input', mdBody); let qt = 0;
  q.addEventListener('input', () => { clearTimeout(qt); qt = setTimeout(() => { if (md.doc !== d) return; L.q = q.value; paintLog(); }, 140); });
  md.stats = [[R.num(L.lines.length), L.lines.length === 1 ? t('line') : t('lines')], [R.num(L.counts[0]), L.counts[0] === 1 ? t('error') : t('errors')], [R.num(L.counts[1]), L.counts[1] === 1 ? t('warning') : t('warnings')]];
}
function paintLog() {
  const L = md.doc && md.doc.log, box = $('.lgv', mdBody); if (!L || !box) return;
  const q = L.q.trim().toLowerCase();
  /* a search without accents: each line lower-cased and folded once, the first time a search needs it */
  const fast = t => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const fq = q && fast(q), hay = q ? (L.fold || (L.fold = L.lines.map(l => fast(l.length > 4000 ? l.slice(0, 4000) : l)))) : null;
  const parts = []; let n = 0;
  for (let i = 0; i < L.lines.length; i++) {
    if (!L.on[L.lv[i]] || (q && !hay[i].includes(fq))) continue;
    n++;
    if (parts.length < LOG_MAX) { const t = L.lines[i]; parts.push(`<div class="lg-l lv-${['e', 'w', 'i', 'd', 'n'][L.lv[i]]}"><i>${i + 1}</i><span>${esc(t.length > 4000 ? `${t.slice(0, 4000)} …` : t) || ' '}</span></div>`); }
  }
  const out = parts.join(''), shown = parts.length;
  box.innerHTML = out || (L.lines.length ? `<div class="empty es es-sm"><b>${t('No lines')}</b><p>${t('No line matches the filter.')}</p></div>`
    : `<div class="empty es es-sm"><b>${t('Empty file')}</b><p>${t('This log has no lines yet.')}</p></div>`);
  refind();
  if (n > shown) box.insertAdjacentHTML('beforeend', `<p class="cv-cut">${t('Showing the first {n} of the {total} lines that match the filter.', { n: R.num(shown), total: R.num(n) })}</p>`);
}
mdBody.addEventListener('click', e => {
  if (!md.doc || md.doc.kind !== 'log') return;
  const f = e.target.closest('[data-lv]'); if (f) { const L = md.doc.log, j = +f.dataset.lv; L.on[j] = L.on[j] ? 0 : 1; if (!L.on.some(Boolean)) L.on[j] = 1; f.classList.toggle('on', !!L.on[j]); f.setAttribute('aria-pressed', !!L.on[j]); sound('tab_switch'); paintLog(); return; }
  if (e.target.closest('[data-lgend]')) mdScroll.scrollTo({ top: mdScroll.scrollHeight, behavior: 'smooth' });
});
/* viewers in their own files (VIEWS): they draw on the sheet with what the reader lends them, and save copies through
   saveCopy (a new file you name, never the original) */
function viewCtx(d) {
  return { body: mdBody, native: N, editing: md.mode === 'edit', refind,
    dirty: () => { if (md.doc === d) markDirty(); }, dirtyNow: () => md.doc === d && md.dirty,
    saved: () => { if (md.doc === d) md.dirty = false; drafts.delete(docKey(d)); syncTools(); paintInfo(); paintOpen(); paintTree(); paintDock(); },
    redraw: () => { if (md.doc === d) { renderDoc(false); } },
    meta: m => { if (md.doc !== d) return; if (m.stats) md.stats = m.stats; if (m.toc) md.toc = m.toc; paintStats(); paintToc(); paintInfo(); },
    jump: id => jumpTo(id), top: () => { mdScroll.scrollTop = 0; },
    /* how far you are (0 to 1) when it is not the scroll: how much of a song or a film was played (Home's "pick up
       where you left off", the bar at the top) */
    progress: p => { if (md.doc !== d) return; d.seen = Math.max(0, Math.min(1, +p || 0)); requestAnimationFrame(spy); },
    save: (bytes, name, filter, mime) => saveCopy(d, bytes, name, filter, mime),
    /* a video opened from Windows: the window takes its shape, once (as a picture does) */
    fitWindow: (w, h) => { if (winFit && focus && md.doc === d && R.video && R.video.chrome) { winFit = false; fitWindowTo(w, h, R.video.chrome()); } } };
}
function renderView() { const d = md.doc, r = VIEWS[d.kind].render(d, viewCtx(d)) || {}; md.stats = r.stats || []; md.toc = r.toc || []; }
/* a file made from the document (a converted copy, an export): in the app the save dialog, next to the original but
   never over it; in the preview a download. Resolves to the path (or the name), or null */
async function saveCopy(d, bytes, name, filter, mime = 'application/octet-stream') {
  if (!NATIVE) {
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([bytes], { type: mime })); a.download = name; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000); toast(t('File ready'), { sub: name, sound: 'success' }); return name;
  }
  let path; try { path = await N.saveDialog(d.node && d.node.real ? d.node.path.replace(/[^\\/]+$/, name) : name, [filter]); } catch (e) { toast(t("Couldn't open the dialog"), { sub: errText(e), sound: 'error' }); return null; }
  if (!path) return null;
  /* the same file however its path is written (slashes, case, a trailing dot): never the original */
  const samePath = (a, b) => { const n = p => String(p).replace(/[\\/]+/g, '/').replace(/[. ]+$/, '').toLowerCase(); return n(a) === n(b); };
  if (d.node && d.node.real && samePath(path, d.node.path)) { toast(t('Choose another name'), { sub: t("StellarVisor saves the changes in a copy and doesn't replace the original document."), sound: 'warning' }); return null; }
  try { const e = await N.writeBytes(path, bytes, true); const p = e && e.path || path; toast(t('Saved'), { sub: p, sound: 'success', action: t('Show in folder'), onAction: () => N.reveal(p).catch(() => {}) }); return p; }
  catch (e) { toast(t("Couldn't save"), { sub: errText(e), sound: 'error' }); return null; }
}
/* SQLite: the tables as tabs, the chosen one as a table you can sort (its first rows), and how it is made */
const dbCell = v => v == null ? '' : typeof v === 'object' && 'blob' in v ? `[BLOB · ${R.bytes(v.blob)}]` : String(v);
function renderDb() {
  const d = md.doc, db = d.db, ti = Math.min(d.dbTable || 0, Math.max(0, db.tables.length - 1)), tbl = db.tables[ti];
  let head = [], rows = [], note = '', count = 0;
  if (tbl) {
    try { const r = db.read(tbl, TABLE_MAX); head = tbl.cols.length ? tbl.cols.map(c => c.name) : (r.rows[0] || []).map((_, i) => t('column {n}', { n: i + 1 })); rows = r.rows.map(v => v.map(dbCell)); count = r.count; }
    catch (e) { note = docxErr(e); }
  } else note = t('This database has no tables.');
  const key = `db:${docKey(d)}:${ti}`, keep = md.table && md.table.src === key ? md.table : null;
  md.table = { head, rows, col: keep ? keep.col : -1, dir: keep ? keep.dir : 1, src: key };
  const tt = md.table;
  mdBody.className = 'pages';
  mdBody.innerHTML = `<div class="db-bar">${db.tables.map((x, i) => `<button class="db-t${i === ti ? ' on' : ''}" data-tb="${i}"${i === ti ? ' aria-current="true"' : ''}>${ic('sheet')}<span>${esc(x.name)}</span></button>`).join('')}${db.views.length ? `<span class="db-more">${db.views.length === 1 ? t('{n} view', { n: 1 }) : t('{n} views', { n: db.views.length })} · ${db.indexes === 1 ? t('{n} index', { n: 1 }) : t('{n} indexes', { n: db.indexes })}</span>` : ''}</div>
    <div class="pg md-body wide table-pg">${note ? `<div class="empty es es-sm"><b>${esc(tbl ? tbl.name : t('No tables'))}</b><p>${esc(note)}</p></div>` : `<table class="tv"><thead><tr><th class="rn">#</th>${head.map((h, i) => `<th data-col="${i}" tabindex="0" aria-sort="${tt.col === i ? (tt.dir > 0 ? 'ascending' : 'descending') : 'none'}" class="${tt.col === i ? (tt.dir > 0 ? 'asc' : 'desc') : ''}"><span>${esc(h)}</span>${tbl.cols[i] && tbl.cols[i].virt ? `<small class="db-virt" title="${t("Computed by the database each time it is read: it isn't stored in the file, so it shows empty here.")}">${t('computed')}</small>` : ''}${ic('up', 'so')}</th>`).join('')}</tr></thead><tbody></tbody></table>${count > rows.length ? `<p class="cv-cut">${t('Showing the first {n} rows of {total}.', { n: R.num(rows.length), total: R.num(count) })}</p>` : ''}`}</div>
    ${tbl && tbl.sql ? `<details class="db-sql"><summary>${t('How “{name}” is made', { name: esc(tbl.name) })}</summary><pre><code>${R.md.highlight(tbl.sql, 'sql')}</code></pre></details>` : ''}`;
  if (!note) paintRows();
  md.stats = [[db.tables.length, db.tables.length === 1 ? t('table') : t('tables')], [R.num(count), count === 1 ? t('row') : t('rows'), !tbl ? null : count === 1 ? t('1 row in “{name}”', { name: tbl.name }) : t('{n} rows in “{name}”', { n: R.num(count), name: tbl.name })], [head.length, head.length === 1 ? t('column') : t('columns')]];
}
mdBody.addEventListener('click', e => {
  if (!md.doc || md.doc.kind !== 'db') return;
  const b = e.target.closest('[data-tb]'); if (!b) return;
  md.doc.dbTable = +b.dataset.tb; sound('tab_switch'); renderDb(); paintStats(); paintInfo(); mdScroll.scrollTop = 0; refind();
});
/* 3D models: a canvas in the desk, the model turned with the mouse */
let view3d = null;
function renderModel() {
  const d = md.doc, m = d.model;
  if (view3d) { view3d.destroy(); view3d = null; }
  mdBody.className = 'pages';
  /* the keys it answers to (js/model.js) are said to a screen reader, as the hint says the mouse's */
  mdBody.innerHTML = `<div class="pdfv mdl-v"><canvas class="mdl" aria-label="${esc(d.name)}" aria-describedby="mdlKeys"></canvas><p class="mdl-hint">${t('Drag to turn · scroll to zoom · double-click to start over')}<span id="mdlKeys" hidden>${t('The arrows turn it, + and − bring it closer or further, 0 starts over.')}</span></p></div>`;
  const fmt = v => readerFmt('dims', () => new Intl.NumberFormat(R.i18n.locale)).format(Math.round(v * 100) / 100);
  md.stats = [[R.num(m.tris), m.tris === 1 ? t('triangle') : t('triangles')], (dims => [dims, t('dimensions'), dims])(m.size.map(fmt).join(' × ')), [R.ext(d.name).toUpperCase(), t('format'), R.ext(d.name).toUpperCase()]];
  try { view3d = R.model.mount($('.mdl', mdBody), m, getComputedStyle(R.ROOT).getPropertyValue('--accent').trim(), () => setTimeout(() => { if (md.doc === d) renderModel(); }, 400)); if (md.wire) view3d.wire(true); }
  catch (e) { mdBody.innerHTML = `<div class="empty es"><b>${t("Can't show it in 3D")}</b><p>${esc(docxErr(e))}</p></div>`; view3d = null; }
  const w = $('#tbWire'); if (w) { w.classList.toggle('on', !!md.wire); w.setAttribute('aria-pressed', !!md.wire); }
}
async function saveModelPng() {
  const name = md.doc.name.replace(/\.[^.]+$/, '') + '.png', url = view3d.png();
  if (!NATIVE) { const a = document.createElement('a'); a.href = url; a.download = name; a.click(); toast(t('Image ready'), { sub: name, sound: 'success' }); return; }
  let path; try { path = await N.saveDialog(name, [{ name: t('PNG image'), extensions: ['png'] }]); } catch (e) { toast(t("Couldn't open the dialog"), { sub: errText(e), sound: 'error' }); return; }
  if (!path) return;
  const bin = atob(url.split(',')[1]), bytes = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  try { await N.writeBytes(path, bytes, true); toast(t('Image saved'), { sub: path, sound: 'success' }); } catch (e) { toast(t("Couldn't save"), { sub: errText(e), sound: 'error' }); }
}
/* e-mails: the message as a letter on the sheet, its attachments as rows that open or save */
/* the reader's date and number formatters, each made once (the language changes only with a reload) */
const READER_FMT = new Map();
const readerFmt = (k, make) => READER_FMT.get(k) || READER_FMT.set(k, make()).get(k);
function renderMail() {
  const d = md.doc, m = d.mail;
  const when = m.date ? readerFmt('mailWhen', () => new Intl.DateTimeFormat(R.i18n.locale, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' })).format(m.date) : '';
  const who = s => esc(s).replace(/&lt;([^&]+)&gt;/g, '<span class="ml-addr">&lt;$1&gt;</span>');
  mdBody.className = 'pages';
  mdBody.innerHTML = `<div class="pg md-body mail-pg">
    <header class="ml-head"><h1 class="ml-subj">${esc(m.subject)}</h1>
      <dl class="ml-meta">${[['from', t('From'), m.from], ['to', t('To'), m.to], ['cc', 'Cc', m.cc], ['date', t('Date'), when]].filter(([, , v]) => v).map(([k, label, v]) => `<dt>${label}</dt><dd>${k === 'date' ? esc(v) : who(v)}</dd>`).join('')}</dl>
      ${m.files.length ? `<div class="ml-files">${m.files.map((f, i) => { const k = R.kindFor(f.name); return `<div class="ml-file${k ? '' : ' none'}" data-mf="${i}" title="${esc(f.name)}${k ? '' : ` · ${t("StellarVisor doesn't open this type yet")}`}"><button class="ml-open" data-mf="${i}">${fic(R.fileIcon(f.name))}<span><b>${esc(f.name)}</b><small>${R.bytes(f.data.length)}</small></span></button>${NATIVE ? `<button class="tb" data-mfsave="${i}" title="${t('Save the attachment…')}" aria-label="${t('Save the attachment')}">${ic('down')}</button>` : ''}</div>`; }).join('')}</div>` : ''}
      ${m.blocked ? `<p class="ml-blocked">${ic('shield')}<span>${m.blocked === 1 ? t("An image from the internet wasn't loaded, so the sender doesn't know you opened it.") : t("{n} images from the internet weren't loaded, so the sender doesn't know you opened it.", { n: m.blocked })}</span></p>` : ''}
    </header>
    <div class="ml-body">${m.html || `<p class="ml-empty">${t('This email has no text.')}</p>`}</div>
  </div>`;
  md.stats = [[R.num(m.words), t('words')], [m.files.length, m.files.length === 1 ? t('attachment') : t('attachments')], (dd => [dd || '—', t('date'), dd ? t('from {date}', { date: dd }) : null])(m.date ? readerFmt('mailDay', () => new Intl.DateTimeFormat(R.i18n.locale, { day: 'numeric', month: 'short' })).format(m.date) : '')].filter(x => x[2] !== null || x[1] !== t('date'));
}
async function openAttachment(i) {
  const md0 = md.doc, f = md0.mail.files[i]; if (!f) return;
  const kind = R.kindFor(f.name);
  if (!kind) { const m = R.modFor(f.name); toast(m ? t('Coming soon: {name}', { name: m.later || m.name }) : t("StellarVisor doesn't open .{ext} files yet", { ext: R.ext(f.name) || '?' }), { sub: NATIVE ? t('You can save it with its button.') : f.name, sound: 'unavailable' }); return; }
  const key = `mail:${docKey(md0)}:${i}`;
  if (drafts.has(key)) { reopenDraft(key); return; }
  const tok = ++openTok;
  const doc = { name: f.name, node: null, kind, key, inMail: { doc: md0, index: i }, size: R.bytes(f.data.length) };
  if (!await fillFromBytes(doc, f.data)) return;
  if (tok !== openTok || md.doc !== md0) { freeDoc(doc); return; }
  openMd(doc, { focus });
}
async function saveAttachment(i) {
  const f = md.doc.mail.files[i]; if (!f || !NATIVE) return;
  let path; try { path = await N.saveDialog(f.name, [{ name: t('File'), extensions: [R.ext(f.name) || '*'] }]); } catch (e) { toast(t("Couldn't open the dialog"), { sub: errText(e), sound: 'error' }); return; }
  if (!path) return;
  try { await N.writeBytes(path, f.data, true); toast(t('Saved'), { sub: path, sound: 'success' }); } catch (e) { toast(t("Couldn't save"), { sub: errText(e), sound: 'error' }); }
}
mdBody.addEventListener('click', e => {
  if (!md.doc || md.doc.kind !== 'mail') return;
  const s = e.target.closest('[data-mfsave]'); if (s) { e.stopPropagation(); saveAttachment(+s.dataset.mfsave); return; }
  const r = e.target.closest('[data-mf]'); if (r) openAttachment(+r.dataset.mf);
});
/* rows that open something (a file or a folder in an archive) and a table's column headers work with Enter or Space too
   (an archive's rows are items of its list, not buttons, as a button can't be a list's item; an attachment is opened
   by its own button, beside the one that saves it, never inside it) */
mdBody.addEventListener('keydown', e => {
  if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('[data-zp], .zp-row[data-zd], .tv th[data-col]')) { e.preventDefault(); e.target.click(); }
});
/* fonts: the font itself on the sheet, with your text at several sizes, its characters, its weights and its names */
const fontErr = e => /font|decode|load|network|bounds|offset/i.test(errText(e)) || (e && /SyntaxError|NetworkError|RangeError/.test(e.name)) ? t("It isn't a valid font or it's damaged.") : errText(e);
const FONT_SAMPLE = t('The quick brown fox jumps over the lazy dog.');
const FONT_CHARS = 'ABCDEFGHIJKLMNÑOPQRSTUVWXYZabcdefghijklmnñopqrstuvwxyz0123456789ÁÉÍÓÚÜáéíóúü¿?¡!.,;:«»“”‘’"\'()[]{}@#$€%&*+-=/\\<>~_|';
function renderFont() {
  const d = md.doc, f = d.font, ff = `'${f.family}',var(--text)`;
  const text = d.fontText || FONT_SAMPLE;
  const wght = f.axes.find(a => a.tag === 'wght');
  const weights = wght ? [100, 200, 300, 400, 500, 600, 700, 800, 900].filter(w => w >= wght.min && w <= wght.max) : [];
  const meta = [[t('Style'), f.style], [t('Full name'), f.full], [t('Version'), f.version], [t('Format'), f.kind], [t('Glyphs'), f.glyphs ? R.num(f.glyphs) : ''], [t('Weight'), f.weight ? String(f.weight) : ''],
    [t('Variable axes'), f.axes.map(a => `${a.tag} ${a.min}–${a.max}`).join(' · ')], [t('Designer'), f.designer], [t('Manufacturer'), f.maker], [t('License'), f.license], [t('Copyright'), f.copyright]].filter(([, v]) => v);
  mdBody.className = 'pages';
  mdBody.innerHTML = `<div class="pg md-body wide font-pg" style="--ff:${esc(ff)}">
    <header class="ft-head"><h1 class="ft-name">${esc(f.name)}</h1><p class="ft-sub">${esc([f.style, f.axes.length ? t('variable') : '', f.glyphs ? t('{n} glyphs', { n: R.num(f.glyphs) }) : ''].filter(Boolean).join(' · '))}</p></header>
    <div class="ft-try" contenteditable="plaintext-only" spellcheck="false" aria-label="${t('Type to try the font')}">${esc(text)}</div>
    <div class="ft-sizes">${[12, 16, 22, 32, 48, 72].map(px => `<div class="ft-sz"><span>${px}</span><p style="font-size:${px}px">${esc(text)}</p></div>`).join('')}</div>
    ${weights.length ? `<h3 class="ft-h">${t('Weights')}</h3><div class="ft-weights">${weights.map(w => `<div class="ft-w"><span>${w}</span><p style="font-weight:${w}">${esc(text)}</p></div>`).join('')}</div>` : ''}
    <h3 class="ft-h">${t('Characters')}</h3><div class="ft-grid">${[...FONT_CHARS].map(c => `<span title="U+${c.codePointAt(0).toString(16).toUpperCase().padStart(4, '0')}">${esc(c)}</span>`).join('')}</div>
    ${meta.length ? `<h3 class="ft-h">${t('About the font')}</h3><dl class="ft-meta">${meta.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v.length > 400 ? `${v.slice(0, 400)}…` : v)}</dd>`).join('')}</dl>` : ''}
  </div>`;
  const known = f.kind !== 'WOFF2', size = (d.node && d.node.size) || d.size || '';
  md.stats = [
    known ? [f.glyphs ? R.num(f.glyphs) : '—', t('glyphs')] : [size || '—', t('size'), size || '—'],
    known ? [f.axes.length ? t('Variable') : t('Static'), t('font'), f.axes.length ? t('variable font') : t('static font')] : null,
    [f.kind.split(' ')[0], t('format'), f.kind.split(' ')[0]],
  ].filter(Boolean);
  const tryEl = $('.ft-try', mdBody);
  tryEl.addEventListener('input', () => { const s = tryEl.textContent.replace(/\s+/g, ' ').trim() || FONT_SAMPLE; d.fontText = s; $$('.ft-sz p, .ft-w p', mdBody).forEach(p => { p.textContent = s; }); refind(); });
}
/* books: one long sheet with a book's type; the place you got to is remembered (per file, on this PC) */
const bookKey = d => d.node && d.node.real ? d.node.path : d.inZip ? `${docKey(d.inZip.doc)}:${d.inZip.path}` : d.name;
/* the place is the block at the top of the screen, not a share of the sheet's height (pictures without a size change
   that height as they arrive, and the place drifted): the id of its nearest ancestor that has one (a chapter, a
   heading), the child indexes down to it from there, and how far into it the top of the screen is (a part of its
   height, so another zoom or width lands on the same line). The share is kept too: older places, and the toast */
const BOOK_LINE = 8;
function bookAnchor() {
  const root = $('.pg', mdBody); if (!root) return null;
  const line = mdScroll.getBoundingClientRect().top + BOOK_LINE, room = mdScroll.clientHeight;
  let el = root, id = '', path = [];
  for (let depth = 0; depth < 24; depth++) {
    const kids = el.children; let pick = -1;
    for (let i = 0; i < kids.length; i++) { if (kids[i].getBoundingClientRect().bottom > line) { pick = i; break; } }
    if (pick < 0) break;
    el = kids[pick]; path.push(pick);
    if (el.id) { id = el.id; path = []; }
    const r = el.getBoundingClientRect();
    if (r.top >= line || !el.firstElementChild || r.height < room / 2) break;
  }
  if (el === root) return null;
  const r = el.getBoundingClientRect();
  return { id, path, f: r.height > 0 ? +Math.max(0, Math.min(1, (line - r.top) / r.height)).toFixed(4) : 0 };
}
/* the block a saved place names, and the scroll that puts its line at the top again; null when the book has changed */
function bookScrollTo(pos) {
  if (!pos || !Array.isArray(pos.path)) return null;
  let el = pos.id ? document.getElementById(pos.id) : $('.pg', mdBody);
  if (!el || !mdBody.contains(el)) return null;
  for (const i of pos.path) { const c = el.children[i]; if (!c) return null; el = c; }
  const r = el.getBoundingClientRect(), line = mdScroll.getBoundingClientRect().top + BOOK_LINE;
  return mdScroll.scrollTop + r.top + (+pos.f || 0) * r.height - line;
}
function saveBookPos() {
  const d = md.doc; if (!d || !d.book) return;
  /* (the chapters not yet on the sheet count with the height they will hold) */
  const max = mdScroll.scrollHeight - mdScroll.clientHeight + (bookFill && bookFill.d === d ? bookFill.rest * md.ez : 0); if (max <= 0) return;
  const all = R.load('sr.books', {}), a = mdScroll.scrollTop > 0 ? bookAnchor() : null;
  all[bookKey(d)] = Object.assign({ p: +(mdScroll.scrollTop / max).toFixed(4), t: Date.now() }, a ? { a } : {});
  const keys = Object.keys(all).sort((a, b) => all[b].t - all[a].t); keys.slice(60).forEach(k => delete all[k]);
  R.save('sr.books', all);
}
let bookT = 0;
mdScroll.addEventListener('scroll', () => { if (md.doc && md.doc.book) { clearTimeout(bookT); bookT = setTimeout(saveBookPos, 600); } }, { passive: true });
addEventListener('pagehide', saveBookPos);
/* a long book is put on the sheet a few chapters at a time: the first ones at once, the others in short tasks after it
   (a book of 60 long chapters made one task of ~12 s before its first frame). Each chapter is laid out and painted only near
   the screen (content-visibility, reader.css), holding until then a height guessed from its length, so the place in
   the book and its share stay about right. What needs the whole book (find, a jump to a chapter or an anchor, the place
   you left, printing) puts the rest on the sheet first (bookAll). An EPUB's pictures are read from it as they come
   near the screen (js/epub.js gives their numbers, not their bytes) */
/* characters of HTML drawn at once (at least one chapter; 150 000 took a long book from read to its first frame in
   ~270-380 ms in the preview, 40 000 in ~180-260 ms); a guess of the height each one makes */
const BOOK_FIRST = 40000, BOOK_PX = .4;
let bookFill = null, bookIO = null;
/* (short tasks one after the other, not idle moments: the app's own frames leave few of those, and waiting for them
   made the book take 8 s to be whole instead of about one) */
const bookIdle = f => setTimeout(f, 0), bookUnidle = h => clearTimeout(h);
const bookGuess = h => Math.max(200, Math.round(h.length * BOOK_PX));
/* a chapter with the height it holds until it is drawn */
const bookPart = h => h.startsWith('<section class="bk-ch"') ? `<section style="contain-intrinsic-size:auto ${bookGuess(h)}px"${h.slice(8)}` : h;
function bookStop() { if (bookFill) { bookUnidle(bookFill.t); bookFill = null; } if (bookIO) { bookIO.disconnect(); bookIO = null; } }
/* the chapters from the next one up to (not including) `to`, put on the sheet in one go; their pictures watched */
function bookAdd(f, to) {
  let h = ''; for (to = Math.min(to, f.parts.length); f.next < to; f.next++) { h += bookPart(f.parts[f.next]); f.rest -= bookGuess(f.parts[f.next]); }
  if (!h) return;
  const last = f.box.lastElementChild;
  f.box.insertAdjacentHTML('beforeend', h);
  if (bookIO) for (let el = last ? last.nextElementSibling : f.box.firstElementChild; el; el = el.nextElementSibling) el.querySelectorAll('img[data-bk]').forEach(i => bookIO.observe(i));
}
function bookMore() {
  const f = bookFill; if (!f) return;
  if (md.doc !== f.d || !f.box.isConnected) { bookFill = null; return; }
  const t0 = performance.now();
  /* about 60 000 characters at a time (a long chapter alone), so the frame that follows stays short too */
  let n = 0;
  do { n += f.parts[f.next].length; bookAdd(f, f.next + 1); } while (f.next < f.parts.length && n + f.parts[f.next].length < 60000 && performance.now() - t0 < 10);
  if (f.next < f.parts.length) f.t = bookIdle(bookMore);
  else { bookFill = null; requestAnimationFrame(spy); }
}
/* the rest of the book on the sheet now (or until `until` says it is there) */
function bookAll(until) {
  const f = bookFill; if (!f) return;
  if (md.doc !== f.d || !f.box.isConnected) { bookStop(); return; }
  while (f.next < f.parts.length && !(until && until())) bookAdd(f, until ? f.next + 1 : f.parts.length);
  if (f.next >= f.parts.length) { bookUnidle(f.t); bookFill = null; }
}
/* a picture of the book, read when it nears the screen; each read once while the book is open (one address however
   many times it is shown), let go with the book (freeDoc) */
function bookPic(b, img) {
  const n = +img.dataset.bk; img.removeAttribute('data-bk');
  const pics = b.pics || (b.pics = new Map());
  let p = pics.get(n);
  if (!p) { p = b.picture(n).then(blob => { if (!blob || b.freed) return null; const u = URL.createObjectURL(blob); b.urls.push(u); return u; }, () => null); pics.set(n, p); }
  /* (resolves once the picture is shown, or has failed) */
  return p.then(u => {
    if (!img.isConnected) return;
    if (u) { img.src = u; return img.decode().catch(() => {}); }
    if (!img.alt) { img.remove(); return; }
    const c = document.createElement('span'); c.className = 'img-off'; c.innerHTML = `<span>${esc(img.alt)}</span>`; img.replaceWith(c);
  });
}
function renderBook() {
  const d = md.doc, b = d.book;
  bookStop();
  const parts = b.parts || (b.parts = b.html.split(/(?=<section class="bk-ch")/).filter(Boolean));
  let first = 0; for (let n = 0; first < parts.length && (!first || n < BOOK_FIRST); first++) n += parts[first].length;
  layoutPages(`${b.title || b.author ? `<header class="bk-title">${b.title ? `<h1 class="bk-t">${esc(b.title)}</h1>` : ''}${b.author ? `<p class="bk-a">${esc(b.author)}</p>` : ''}</header>` : ''}${parts.slice(0, first).map(bookPart).join('')}`, false);
  mdBody.classList.add('book');
  const box = $('.pg', mdBody);
  if (b.picture && window.IntersectionObserver) {
    bookIO = new IntersectionObserver(es => { for (const e of es) if (e.isIntersecting) { bookIO.unobserve(e.target); bookPic(b, e.target); } }, { root: mdScroll, rootMargin: '1500px 0px' });
    $$('img[data-bk]', box).forEach(i => bookIO.observe(i));
  }
  if (first < parts.length) {
    bookFill = { d, parts, box, next: first, rest: 0, t: 0 };
    for (let i = first; i < parts.length; i++) bookFill.rest += bookGuess(parts[i]);
    bookFill.t = bookIdle(bookMore);
  }
  md.toc = b.toc; md.words = b.words;
  const mins = Math.max(1, Math.round(b.words / 230)), time = mins < 60 ? `${mins} min` : `${Math.floor(mins / 60)} h ${mins % 60 ? `${mins % 60} min` : ''}`.trim();
  md.stats = [[R.num(b.words), t('words')], [time, t('to read')], [b.chapters, b.chapters === 1 ? t('chapter') : t('chapters')]];
  /* back where you left it */
  if (d.restored) return; d.restored = true;
  const pos = R.load('sr.books', {})[bookKey(d)];
  if (pos && pos.p > .002) requestAnimationFrame(() => requestAnimationFrame(() => {
    if (md.doc !== d || view !== 'md') return;
    /* the sheet's entrance (each chapter rising, a little smaller) is ended first: a chapter thousands of pixels tall,
       scaled, moves the place being measured by tens of pixels, and it is not seen from the middle of a book anyway */
    mdBody.getAnimations({ subtree: true }).forEach(a => a.finish());
    /* the block it was at (the chapters up to it put on the sheet first); a place saved by an older version, or in a
       book that has changed, by its share of the height of the whole book */
    const a = pos.a && Array.isArray(pos.a.path) ? pos.a : null;
    if (a) bookAll(() => a.id ? document.getElementById(a.id) : box.children.length > (a.path[0] || 0));
    let at = bookScrollTo(a);
    if (at == null) { bookAll(); at = bookScrollTo(a); }
    mdScroll.scrollTop = at != null ? at : pos.p * (mdScroll.scrollHeight - mdScroll.clientHeight);
    /* the pictures above it arrive in the next moments and push it down (the scroll's own anchoring misses those that
       come while the sheet is still animating in): it is put back at each one, until you move or a few seconds pass */
    if (at != null) bookHold = { d, a: pos.a, until: performance.now() + 4000 };
    if (!d.posToast) { d.posToast = true; toast(t("You're where you left off"), { sub: t('{n} % of the book', { n: Math.round(pos.p * 100) }), sound: false, action: t('To the beginning'), onAction: () => { bookHold = null; mdScroll.scrollTo({ top: 0, behavior: 'smooth' }); } }); } }));
}
let bookHold = null;
mdBody.addEventListener('load', e => {
  const h = bookHold; if (!h || e.target.tagName !== 'IMG') return;
  if (md.doc !== h.d || view !== 'md' || performance.now() > h.until) { bookHold = null; return; }
  const at = bookScrollTo(h.a); if (at != null && Math.abs(at - mdScroll.scrollTop) > 1) mdScroll.scrollTop = at;
}, true);
/* (a key or a click anywhere counts: Page Down with the focus outside the book, a chapter chosen in the outline) */
['wheel', 'touchstart'].forEach(ev => mdScroll.addEventListener(ev, () => { bookHold = null; }, { passive: true }));
['keydown', 'pointerdown'].forEach(ev => addEventListener(ev, () => { bookHold = null; }, { capture: true, passive: true }));
/* Word: the document turned into HTML when it opened, laid out on A4 pages (Word documents are always paged) */
function renderDocx() {
  const d = md.doc, x = d.docx, editing = md.mode === 'edit';
  layoutPages(x.html, !editing); mdBody.classList.add('docx'); mdBody.classList.remove('m-narrow', 'm-wide'); if (x.margins && x.margins !== 'normal') mdBody.classList.add(`m-${x.margins}`);
  if (editing) {
    const pg = $('.pg', mdBody); pg.contentEditable = 'true'; pg.spellcheck = true; pg.classList.add('wedit');
    document.execCommand('defaultParagraphSeparator', false, 'p');
    pg.addEventListener('paste', e => { e.preventDefault(); const t = (e.clipboardData && e.clipboardData.getData('text/plain')) || ''; if (t) document.execCommand('insertText', false, t.replace(/\r\n?/g, '\n')); });
    pg.addEventListener('drop', e => { e.preventDefault(); });
    pg.addEventListener('input', () => { markDirty(); clearTimeout(docxT); docxT = setTimeout(syncDocx, 250); });
  }
  /* the outline from the headings that are there now (edits included) */
  const hs = $$('h1, h2, h3, h4, h5, h6', mdBody).filter(h => !h.classList.contains('dx-notes-h')), seen = new Set(); let n = 0;
  x.toc = hs.map(h => { if (!h.id || seen.has(h.id)) { do h.id = `h-w${n++}`; while (document.getElementById(h.id) && document.getElementById(h.id) !== h); } seen.add(h.id); return { id: h.id, lv: +h.tagName[1], text: h.textContent.trim() }; }).filter(t => t.text);
  /* the words on the pages (not their numbers), page by page: no copy of the whole document is made to count them */
  const sheets = $$('.pg-in', mdBody);
  x.words = (sheets.length ? sheets : $$('.pg', mdBody)).reduce((a, el) => a + (el.textContent.match(/[\p{L}\p{N}]+/gu) || []).length, 0);
  md.toc = x.toc; md.words = x.words;
  const pages = $$('.pg', mdBody).length;
  md.stats = [[R.num(x.words), t('words')], [pages, pages === 1 ? t('page') : t('pages')], [x.toc.length, x.toc.length === 1 ? t('section') : t('sections')]];
}
/* Word editing: the sheet itself is edited (one continuous sheet while editing, A4 pages when reading); saving writes
   a new .docx next to the original, never over it, because a document can hold things this editor does not keep */
let docxT = 0;
function syncDocx() {
  const d = md.doc; if (!d || !d.docx || md.mode !== 'edit') return;
  const pg = $('.pg.wedit', mdBody); if (!pg) return;
  $$('font[size]', pg).forEach(f => { const s = document.createElement('span'); s.style.fontSize = `${{ 1: 8, 2: 10, 3: 12, 4: 14, 5: 18, 6: 24, 7: pg.dataset.size || 36 }[f.getAttribute('size')] || 12}pt`; s.append(...f.childNodes); f.replaceWith(s); });
  $$('span[style*="xxx-large"]', pg).forEach(s => { if (s.style.fontSize === 'xxx-large') s.style.fontSize = `${pg.dataset.size || 36}pt`; });
  /* find's marks and page numbers are not the document's: taken out of a copy, made only when there are some (a long
     document is not copied whole at every pause in the typing) */
  if (!pg.querySelector('mark.hit, .pn')) { d.docx.html = pg.innerHTML; return; }
  const c = pg.cloneNode(true); $$('mark.hit', c).forEach(m => m.replaceWith(...m.childNodes)); $$('.pn', c).forEach(p => p.remove());
  d.docx.html = c.innerHTML;
}
function setDocxMode(mode, quiet) {
  setOn($('#modeSeg'), $(`[data-mode="${mode}"]`, $('#modeSeg')));
  if (mode === md.mode) return;
  if (md.mode === 'edit') syncDocx();
  clearHits && clearHits();
  md.mode = mode; if (!quiet) sound('tab_switch');
  renderDoc(false); paintStats(); paintToc();
  if (mode === 'edit') { const pg = $('.pg.wedit', mdBody); if (pg) { pg.focus({ preventScroll: true }); if (!md.doc.editTip) { md.doc.editTip = true; toast(t('Editing the document'), { sub: t("Saving makes a new .docx copy: the original isn't touched."), sound: false }); } } }
  anim(mdBody, [{ opacity: 0, transform: 'translate3d(0,8px,0)' }, { opacity: 1, transform: 'none' }], { d: 340, e: EASE.out, clear: true });
  syncTools(); paintRail(); paintInfo(); requestAnimationFrame(spy);
}
function wcmd(k) {
  const pg = $('.pg.wedit', mdBody); if (!pg) return;
  pg.focus({ preventScroll: true });
  document.execCommand('styleWithCSS', false, true);
  if (k.startsWith('color:')) document.execCommand('foreColor', false, k.slice(6));
  else if (k === 'strike') document.execCommand('strikeThrough');
  else document.execCommand(k);
  syncDocx(); markDirty();
}
function wsel(kind, v) {
  const pg = $('.pg.wedit', mdBody); if (!pg || !v) return;
  if (kind === 'margins') { md.doc.docx.margins = v; mdBody.classList.remove('m-narrow', 'm-wide'); if (v !== 'normal') mdBody.classList.add(`m-${v}`); markDirty(); return; }
  pg.focus({ preventScroll: true });
  if (kind === 'block') document.execCommand('formatBlock', false, v);
  else if (kind === 'font') { document.execCommand('styleWithCSS', false, true); document.execCommand('fontName', false, v); }
  else if (kind === 'size') {
    /* the browser's own sizes are 1 to 7: mark with 7, then give those pieces the size in points */
    pg.dataset.size = v; document.execCommand('styleWithCSS', false, false); document.execCommand('fontSize', false, '7');
    $$('font[size="7"]', pg).forEach(f => { const s = document.createElement('span'); s.style.fontSize = `${v}pt`; s.append(...f.childNodes); f.replaceWith(s); });
    $$('span[style*="xxx-large"]', pg).forEach(s => { if (s.style.fontSize === 'xxx-large') s.style.fontSize = `${v}pt`; });
  }
  syncDocx(); markDirty();
}
dtools.addEventListener('click', e => { const b = e.target.closest('[data-w]'); if (b) { e.preventDefault(); wcmd(b.dataset.w); } });
dtools.addEventListener('mousedown', e => { if (e.target.closest('[data-w]')) e.preventDefault(); });
dtools.addEventListener('change', e => { const s = e.target.closest('[data-wsel]'); if (s) { wsel(s.dataset.wsel, s.value); if (s.dataset.wsel !== 'margins') s.value = ''; } });
mdBody.addEventListener('keydown', e => {
  if (!e.key || !md.doc || md.doc.kind !== 'docx' || md.mode !== 'edit' || !(e.ctrlKey || e.metaKey) || e.altKey) return;
  const k = e.key.toLowerCase(); if (k === 'b' || k === 'i' || k === 'u') { e.preventDefault(); wcmd({ b: 'bold', i: 'italic', u: 'underline' }[k]); }
});
async function saveDocx() {
  const d = md.doc; if (!d || !d.docx) return;
  if (md.mode === 'edit') syncDocx();
  const box = document.createElement('div'); box.innerHTML = d.docx.html;
  let bytes; try { bytes = await R.docxw.fromHtml(box, { margins: d.docx.margins, shift: true }); } catch (e) { toast(t("Couldn't create the document"), { sub: errText(e), sound: 'error' }); return; }
  const stem = d.name.replace(/\.(docx|docm|dotx|dotm|doc|dot|odt|fodt|rtf)$/i, ''), name = d.node || d.inZip || d.inMail || d.real ? t('{name} (edited).docx', { name: stem }) : `${stem}.docx`;
  if (!NATIVE) {
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' })); a.download = name; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000); if (md.doc === d) md.dirty = false; drafts.delete(docKey(d)); syncTools(); paintInfo(); paintOpen(); paintTree(); paintDock(); toast(t('Document ready'), { sub: name, sound: 'success' }); return;
  }
  let path; try { path = await N.saveDialog(d.node && d.node.real ? d.node.path.replace(/[^\\/]+$/, name) : name, [{ name: t('Word document'), extensions: ['docx'] }]); } catch (e) { toast(t("Couldn't open the dialog"), { sub: errText(e), sound: 'error' }); return; }
  if (!path) return;
  /* the same file however its path is written (slashes, case, a trailing dot): never the original */
  const samePath = (a, b) => { const n = p => String(p).replace(/[\\/]+/g, '/').replace(/[. ]+$/, '').toLowerCase(); return n(a) === n(b); };
  if (d.node && d.node.real && samePath(path, d.node.path)) { toast(t('Choose another name'), { sub: t("StellarVisor saves the changes in a copy and doesn't replace the original document."), sound: 'warning' }); return; }
  try { const e = await N.writeBytes(path, bytes, true); if (md.doc === d) md.dirty = false; drafts.delete(docKey(d));  /* another document opened meanwhile keeps its own changes */ syncTools(); paintInfo(); paintOpen(); paintTree(); paintDock(); toast(t('Saved as a copy'), { sub: path, sound: 'success', action: t('Open the copy'), onAction: () => openPath(e.path || path) }); }
  catch (e) { toast(t("Couldn't save"), { sub: errText(e), sound: 'error' }); }
}
let untitledDocx = 0;
function newDocx() {
  untitledDocx++;
  const name = untitledDocx > 1 ? t('Document {n}.docx', { n: untitledDocx }) : t('Document.docx');
  const doc = { name, node: null, kind: 'docx', key: `newdocx:${untitledDocx}`, docx: { html: `<h1 class="dx-title">${t('Untitled')}</h1><p>${t('Write here. Use the bar to format: bold, size, color, headings, lists and alignment.')}</p>`, toc: [], words: 0, urls: [] } };
  openMd(doc, { focus });
  setTimeout(() => { if (md.doc === doc) setMode('edit'); }, 420);
}
const docxErr = e => (e instanceof RangeError ? t('The file is damaged.') : null) || ({ bad_db: t("It isn't an SQLite database or it's damaged."), bad_model: t("It isn't a valid STL or OBJ model."), no_webgl: t("This PC can't draw in 3D (WebGL isn't available)."), bad_crc: t("The archive is damaged (its checksum doesn't match)."), bad_epub: t("The book is damaged or isn't an EPUB."), locked: t("It's password protected."), not_zip: t("It isn't a valid .docx document (it may be an old .doc with another name)."), bad_docx: t('The document is damaged.'), zip64: t('The document is too large (ZIP64).'), too_big_part: t('A part of the document is too large to open.'), zip_method: t("The document uses a compression StellarVisor can't read.") })[e && e.message] || errText(e);
/* PDF: drawn by js/pdf.js on the desk's own sheets (pdf.js is loaded the first time a PDF opens); the page count and
   the outline arrive once the file is read */
function renderPdf() {
  const d = md.doc, size = (d.node && d.node.size) || d.size || '';
  md.stats = [[d.pages ? R.num(d.pages) : '…', d.pages === 1 ? t('page') : t('pages')], ['PDF', t('format'), 'PDF'], [size || '—', t('size'), size || null]].filter(s => s[2] !== null);
  R.pdf.render(d, { body: mdBody, scroll: mdScroll, desk, ez: () => md.ez, editing: () => md.mode === 'edit', refind, fit: fitZoom,
    meta: m => {
      if (md.doc !== d) return;
      if (m.pages) { d.pages = m.pages; md.stats[0] = [R.num(m.pages), m.pages === 1 ? t('page') : t('pages')]; paintStats(); paintInfo(); }
      if (m.toc) { md.toc = m.toc; paintToc(); requestAnimationFrame(spy); }
    },
    change: dirty => { if (md.doc !== d) return; if (dirty) markDirty(); else if (md.dirty) { md.dirty = false; syncTools(); paintInfo(); paintOpen(); paintTree(); } } });  /* the tree's dot too */
}
/* PDF editing: the marks are flattened into a new copy next to the original, never over it (as Word documents are) */
async function savePdf() {
  const d = md.doc; if (!d || d.kind !== 'pdf') return;
  if (!d.marks || !d.marks.length) { toast(t('Nothing to save yet'), { sub: t('Mark the PDF in Edit mode first: highlight, write, draw or sign.'), sound: 'unavailable' }); return; }
  let bytes; try { bytes = await R.pdf.save(d); } catch (e) { toast(t("Couldn't create the PDF"), { sub: e && e.message === 'encrypted' ? t("This PDF is protected and can't be changed.") : errText(e), sound: 'error' }); return; }
  const name = t('{name} (edited).pdf', { name: d.name.replace(/\.pdf$/i, '') });
  const done = () => { R.pdf.saved(d); if (md.doc === d) md.dirty = false; drafts.delete(docKey(d)); syncTools(); paintInfo(); paintOpen(); paintTree(); paintDock(); };
  if (!NATIVE) {
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' })); a.download = name; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000); done(); toast(t('PDF ready'), { sub: name, sound: 'success' }); return;
  }
  let path; try { path = await N.saveDialog(d.node && d.node.real ? d.node.path.replace(/[^\\/]+$/, name) : name, [{ name: 'PDF', extensions: ['pdf'] }]); } catch (e) { toast(t("Couldn't open the dialog"), { sub: errText(e), sound: 'error' }); return; }
  if (!path) return;
  /* the same file however its path is written (slashes, case, a trailing dot): never the original */
  const samePath = (a, b) => { const n = p => String(p).replace(/[\\/]+/g, '/').replace(/[. ]+$/, '').toLowerCase(); return n(a) === n(b); };
  if (d.node && d.node.real && samePath(path, d.node.path)) { toast(t('Choose another name'), { sub: t("StellarVisor saves the changes in a copy and doesn't replace the original document."), sound: 'warning' }); return; }
  try { const e = await N.writeBytes(path, bytes, true); done(); toast(t('Saved as a copy'), { sub: path, sound: 'success', action: t('Open the copy'), onAction: () => openPath(e.path || path) }); }
  catch (e) { toast(t("Couldn't save"), { sub: errText(e), sound: 'error' }); }
}
/* images: the edits (js/imgedit.js) are drawn at full size into a new copy, "name (edited).png", never over the original */
async function saveImage() {
  const d = md.doc; if (!d || d.kind !== 'image') return;
  if (!R.imgedit.edited(d)) { toast(t('Nothing to save yet'), { sub: t('Edit the image first: draw, write, adjust it, add a filter or crop it.'), sound: 'unavailable' }); return; }
  const o = await R.imgedit.ask(d); if (!o || md.doc !== d) return;
  let out; try { out = await R.imgedit.export(d, o); } catch (e) { toast(t("Couldn't create the image"), { sub: errText(e), sound: 'error' }); return; }
  const name = t('{name} (edited).{ext}', { name: d.name.replace(/\.[^.]+$/, ''), ext: out.ext });
  const done = () => { R.imgedit.saved(d); if (md.doc === d) md.dirty = false; drafts.delete(docKey(d)); syncTools(); paintInfo(); paintOpen(); paintTree(); paintDock(); };
  if (!NATIVE) {
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([out.bytes], { type: out.mime })); a.download = name; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000); done(); toast(t('Image ready'), { sub: name, sound: 'success' }); return;
  }
  let path; try { path = await N.saveDialog(d.node && d.node.real ? d.node.path.replace(/[^\\/]+$/, name) : name, [{ name: out.label, extensions: [out.ext] }]); } catch (e) { toast(t("Couldn't open the dialog"), { sub: errText(e), sound: 'error' }); return; }
  if (!path) return;
  /* the same file however its path is written (slashes, case, a trailing dot): never the original */
  const samePath = (a, b) => { const n = p => String(p).replace(/[\\/]+/g, '/').replace(/[. ]+$/, '').toLowerCase(); return n(a) === n(b); };
  if (d.node && d.node.real && samePath(path, d.node.path)) { toast(t('Choose another name'), { sub: t("StellarVisor saves the changes in a copy and doesn't replace the original document."), sound: 'warning' }); return; }
  try { const e = await N.writeBytes(path, out.bytes, true); done(); toast(t('Saved as a copy'), { sub: path, sound: 'success', action: t('Open the copy'), onAction: () => openPath(e.path || path) }); }
  catch (e) { toast(t("Couldn't save"), { sub: errText(e), sound: 'error' }); }
}
/* an image from an archive: the arrows walk the images in the same folder of the archive */
function stepZipImage(dir) {
  const { doc: zd, path } = md.doc.inZip, folder = path.slice(0, path.lastIndexOf('/') + 1);
  const list = zd.zip.files.filter(f => f.name.startsWith(folder) && !f.name.slice(folder.length).includes('/') && R.kindFor(f.name) === 'image').map(f => f.name).sort((a, b) => NAME_ORDER.compare(a, b));
  const i = list.indexOf(path); if (list.length < 2 || i < 0) { toast(t('There are no more images in this folder'), { sound: 'unavailable' }); return; }
  openInZip(list[(i + dir + list.length) % list.length], zd);
}
async function stepImage(dir) {
  if (md.doc && md.doc.inZip) return stepZipImage(dir);
  const n = md.doc && md.doc.node; if (!n || !n.parent) return;
  if (NATIVE) { try { await loadDir(n.parent); } catch { return; } }
  const list = (n.parent.children || []).filter(c => !c.dir && R.kindFor(c.name) === 'image').sort(byName);
  const i = list.indexOf(n); if (list.length < 2 || i < 0) { toast(t('There are no more images in this folder'), { sound: 'unavailable' }); return; }
  openNode(list[(i + dir + list.length) % list.length], { focus });
}
const tocHTML = () => {
  let min = 6; for (const x of md.toc) if (x.lv < min) min = x.lv;  /* (not spread into Math.min: a file of 200 000 headings would throw) */
  return md.toc.length ? '<i class="ind"></i>' + md.toc.map(t => `<a href="#${esc(t.id)}" data-h="${esc(t.id)}" class="l${t.lv - min + 1}" style="--lv:${t.lv - min}" title="${esc(t.text)}">${esc(t.text)}</a>`).join('')
    : `<div class="empty es es-sm"><b>${t('No sections')}</b><p>${md.doc && md.doc.kind === 'md' ? t('Use # to make sections and they will show up here.') : t('This document has no sections.')}</p></div>`;
};
function paintToc() { $('#toc').innerHTML = tocHTML(); }
function paintStats() {
  $('#mdStats').innerHTML = md.stats.map(([v, l]) => `<div><b>${esc(v)}</b><span>${esc(l)}</span></div>`).join('');
  $('#mdMeta').textContent = md.stats.map(([v, l, m]) => m ?? `${v} ${l}`).join(' · ');
}
/* focus mode, right of the sheet: what the document is, how far you are, whether it is saved */
function paintInfo() {
  const d = md.doc; if (!d) return;
  const editable = CAN_EDIT(d.kind);
  fInfo.innerHTML = `<div class="fi-file">${fic(R.fileIcon(d.name))}<span><b>${esc(d.name)}</b><small>${esc(docWhere(d))}</small></span></div>
    <div class="fi-stats">${md.stats.map(([v, l]) => `<div><b>${esc(v)}</b><span>${esc(l)}</span></div>`).join('')}<div><b id="fPct">0 %</b><span>${SEEN(d.kind) ? t('viewed') : t('read')}</span></div></div>
    <i class="bar fi-bar"><span id="fBar"></span></i>
    ${editable ? `<div class="fi-state${md.dirty ? ' dirty' : ''}">${md.dirty ? `${ic('edit')}<span>${t('Unsaved changes')}</span><button class="btn sm pri" data-t="save">${t('Save')}</button>` : `${ic('check')}<span>${d.node ? t('All saved') : t('No changes')}</span>`}</div>` : ''}
    <div class="fi-keys">${d.kind === 'image' ? `<span><kbd>← →</kbd>${t('Another image')}</span>` : d.kind === 'comic' ? `<span><kbd>← →</kbd>${t('Turn the page')}</span>` : d.kind === 'pdf' ? `<span><kbd>Ctrl F</kbd>${t('Find in the PDF')}</span>` : d.kind === 'model' ? `<span><kbd>${t('Double-click')}</kbd>${t('Reset view')}</span>` : editable ? `<span><kbd>Ctrl E</kbd>${t('Edit')}</span>` : `<span><kbd>Ctrl F</kbd>${t('Find in the document')}</span>`}<span><kbd>Ctrl K</kbd>${t('Find files')}</span><span><kbd>Ctrl +</kbd>${t('Zoom in')}</span></div>`;
  spy();
}
/* the outline follows the reading position; the bar at the top shows how far you are */
let spyQ = false, spyLock = null, spyOn = null;
['wheel', 'pointerdown', 'keydown', 'touchstart'].forEach(ev => mdScroll.addEventListener(ev, () => { if (spyLock) { spyLock = null; requestAnimationFrame(spy); } }, { passive: true }));
/* how far below the sheet's top (st0) a heading is. In a book a chapter away from the screen is not laid out
   (content-visibility): one wholly below the line or above the screen stands for its headings, as measuring a heading
   inside it would lay the whole chapter out (asked at every scroll, that took seconds in a long book) */
const headTop = (el, st0) => {
  const ch = el.closest('.bk-ch');
  if (ch) { const r = ch.getBoundingClientRect(); if (r.top - st0 > 120) return r.top - st0; if (r.bottom < st0) return r.bottom - st0; }
  return el.getBoundingClientRect().top - st0;
};
function spy() {
  spyQ = false; if (!md.doc) return;
  const top = mdScroll.scrollTop, max = mdScroll.scrollHeight - mdScroll.clientHeight, p = md.doc.kind === 'comic' ? R.comic.progress() : md.doc.seen != null ? md.doc.seen : max > 0 ? top / max : (BIN(md.doc.kind) ? 1 : 0);
  $('#mdProg').style.setProperty('--p', p.toFixed(4));
  /* in focus mode too: a file opened from Windows opens there again next time */
  if (view === 'md' && md.mode === 'read' && (max > 0 || md.doc.kind === 'comic' || md.doc.seen != null)) savePos(p);
  const pct = $('#fPct'); if (pct) { pct.textContent = `${Math.round(p * 100)} %`; $('#fBar').style.setProperty('--v', p.toFixed(3)); }
  if (md.mode !== 'read' || !md.toc.length) return;
  const st0 = mdScroll.getBoundingClientRect().top, toc = md.toc;
  let cur = toc[0].id, linear = true;
  /* headings come in page order: the first one below the line ends the search. A long outline (a book, a long README)
     is searched by halves, as long as every heading is on the sheet */
  if (toc.length > 48) {
    let lo = 0, hi = toc.length - 1, last = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1, el = document.getElementById(toc[mid].id); if (!el) break;
      if (headTop(el, st0) <= 120) { last = mid; lo = mid + 1; } else hi = mid - 1;
    }
    if (lo > hi) { linear = false; if (last >= 0) cur = toc[last].id; }
  }
  if (linear) for (const t of toc) { const el = document.getElementById(t.id); if (!el) continue; if (headTop(el, st0) <= 120) cur = t.id; else break; }
  if (max > 0 && top >= max - 2) cur = md.toc[md.toc.length - 1].id;
  /* a section chosen in the outline stays chosen, even a short one near the end the page cannot scroll up to */
  if (spyLock && md.toc.some(t => t.id === spyLock)) cur = spyLock;
  if (md.doc.kind === 'comic') cur = R.comic.tocAt() || cur;  /* a comic's bookmarks follow its pages */
  const box = $('#toc'); let on = spyOn && spyOn.isConnected && spyOn.dataset.h === cur && box.contains(spyOn) ? spyOn : null;
  if (!on) { $$('a.on', box).forEach(a => a.classList.remove('on')); on = $$('a', box).find(a => a.dataset.h === cur) || null; if (on) on.classList.add('on'); spyOn = on; }
  const ind = $('.ind', box);
  if (ind && on && on.offsetHeight) { ind.style.height = `${on.offsetHeight}px`; ind.style.transform = `translateY(${on.offsetTop}px)`; ind.style.opacity = 1; }
}
mdScroll.addEventListener('scroll', () => { if (!spyQ) { spyQ = true; requestAnimationFrame(spy); } }, { passive: true });
/* the sheet scrolled so that `el` is `off` pixels below its top. In a book a far place is reached at once, not by a
   smooth scroll: the chapters a smooth scroll passes are drawn on the way and take their real height (they held a
   guessed one, content-visibility), and it ended hundreds of pixels off. Checked again once those near it are drawn */
function scrollToEl(el, off) {
  const dy = () => el.getBoundingClientRect().top - mdScroll.getBoundingClientRect().top - off;
  const d = dy(), far = !!(md.doc && md.doc.book) && Math.abs(d) > mdScroll.clientHeight * 2;
  mdScroll.scrollBy({ top: d, behavior: far ? 'auto' : 'smooth' });
  if (far) requestAnimationFrame(() => requestAnimationFrame(() => { if (!el.isConnected) return; const d2 = dy(); if (Math.abs(d2) > 2) mdScroll.scrollBy({ top: d2 }); }));
}
function jumpTo(id) {
  const st0 = mdScroll.getBoundingClientRect().top;
  if (md.mode === 'edit' && !(md.doc && VIEWS[md.doc.kind])) {
    const t = md.toc.find(x => x.id === id), lines = mdSrc.value.split('\n');
    /* the k-th heading of the outline is the k-th heading line of the source (also inside quotes and lists, and
       === / --- headings; never inside code), so repeated titles land on the right one */
    const heads = []; let fence = null;
    lines.forEach((l, k) => {
      const f = /^\s*(`{3,}|~{3,})/.exec(l); if (f) { fence = fence ? (l.trim().startsWith(fence[0]) ? null : fence) : f[1]; return; }
      if (fence) return;
      const bare = l.replace(/^\s*(?:>\s?)*/, '').replace(/^\s*(?:[-*+]|\d+[.)])\s+/, '');
      if (/^ {0,3}#{1,6}(\s|$)/.test(bare) || (l.trim() && k + 1 < lines.length && /^ {0,3}(=+|-+)\s*$/.test(lines[k + 1]) && !/^\s*$/.test(l) && (!k || !lines[k - 1].trim()))) heads.push(k);
    });
    const ti = t ? md.toc.indexOf(t) : -1;
    const i = md.doc.kind !== 'md' || !t ? -1 : heads.length === md.toc.length ? heads[ti] : lines.findIndex(l => /^#{1,6}\s/.test(l) && l.replace(/^#+\s+/, '').replace(/[*_`~]/g, '').trim() === t.text.trim());
    if (i < 0) return;
    const pos = lines.slice(0, i).join('\n').length + (i ? 1 : 0); mdSrc.focus({ preventScroll: true }); mdSrc.setSelectionRange(pos, pos);
    mdScroll.scrollBy({ top: mdSrc.getBoundingClientRect().top - st0 + i * srcLineH() - 120, behavior: 'smooth' });
    return;
  }
  if (!document.getElementById(id)) bookAll();  /* a chapter of a book not yet on the sheet */
  const el = document.getElementById(id); if (!el) return;
  spyLock = id; requestAnimationFrame(spy);
  if (el.tagName === 'DETAILS') el.open = true;
  scrollToEl(el, 96);
  el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash');
}
$('#toc').addEventListener('click', e => { const a = e.target.closest('a[data-h]'); if (a) { e.preventDefault(); jumpTo(a.dataset.h); } });
/* links in a document: the web in the browser, another file next to this one in StellarVisor, #anchors here */
mdBody.addEventListener('click', e => {
  const a = e.target.closest('a[href]'); if (!a) return;
  e.preventDefault();
  if (md.doc && md.doc.kind === 'docx' && md.mode === 'edit' && !(e.ctrlKey || e.metaKey)) return;
  const href = a.getAttribute('href');
  if (href === '#') return;
  if (href.startsWith('#')) {
    const want = safeDecode(href.slice(1)).replace(/^-+/, ''); if (!want) return;
    if (!document.getElementById(safeDecode(href.slice(1)))) bookAll();  /* a place in a book's chapter not yet on the sheet */
    { const el = document.getElementById(safeDecode(href.slice(1))); if (el && mdBody.contains(el) && !md.toc.some(t => t.id === el.id)) { scrollToEl(el, 24); return; } }
    const t = tocTarget(href.slice(1)); if (t) jumpTo(t); return;
  }
  if (/^(https?:|mailto:)/i.test(href)) { if (NATIVE) N.openUrl(href).catch(() => {}); else window.open(href, '_blank', 'noopener'); return; }
  const n = md.doc.node;
  if (NATIVE && n && n.real && n.parent) {
    const sep = n.path.includes('\\') ? '\\' : '/', rel = safeDecode(href.split('#')[0]).replace(/[\\/]/g, sep);
    const parts = (n.parent.path.replace(/[\\/]$/, '') + sep + rel).split(sep), out = [];
    for (const p of parts) { if (p === '..') out.pop(); else if (p !== '.') out.push(p); }
    openPath(out.join(sep), { focus });
  }
});
/* read / edit: the same sheet, the source in it */
const growSrc = () => { mdSrc.style.height = 'auto'; mdSrc.style.height = `${mdSrc.scrollHeight}px`; };
/* one line of the source on screen: Markdown's text and code's smaller one have their own (reader.css), and the desk's zoom */
const srcLineH = () => (parseFloat(getComputedStyle(mdSrc).lineHeight) || 25.4) * md.ez;
/* a field still being typed in (a subtitle's time) is taken before the sheet changes or is saved: its change event
   comes with the blur */
const commitField = () => { const a = document.activeElement; if (a && a.closest && a.closest('#mdBody') && /^(INPUT|SELECT)$/.test(a.tagName)) a.blur(); };
function setMode(mode, quiet) {
  commitField();
  if (md.doc && md.doc.kind === 'docx') return setDocxMode(mode, quiet);
  if (md.doc && md.doc.kind === 'pdf') {
    setOn($('#modeSeg'), $(`[data-mode="${mode}"]`, $('#modeSeg'))); if (mode === md.mode) return;
    md.mode = mode; if (!quiet) sound('tab_switch'); R.pdf.mode(mode === 'edit'); syncTools(); paintRail(); paintInfo(); return;
  }
  if (md.doc && md.doc.kind === 'image') {
    setOn($('#modeSeg'), $(`[data-mode="${mode}"]`, $('#modeSeg'))); if (mode === md.mode) return;
    const d = md.doc; md.mode = mode; if (!quiet) sound('tab_switch'); syncTools(); paintRail(); paintInfo();
    R.imgedit.mode(d, mode === 'edit', { read: $('.md-read'), body: mdBody, editing: () => md.doc === d && md.mode === 'edit',
      back: () => { if (md.doc === d && md.mode === 'edit') setMode('read', true); },
      redraw: () => { if (md.doc === d && md.mode === 'read') { renderImage(); paintStats(); paintInfo(); } },
      change: dirty => { if (md.doc !== d) return; if (dirty) markDirty(); else if (md.dirty) { md.dirty = false; syncTools(); paintInfo(); paintOpen(); paintTree(); } } });
    return;
  }
  /* a viewer of its own that edits (subtitles): drawn again with its editing tools */
  if (md.doc && VIEWS[md.doc.kind]) {
    if (!CAN_EDIT(md.doc.kind)) return;
    setOn($('#modeSeg'), $(`[data-mode="${mode}"]`, $('#modeSeg'))); if (mode === md.mode) return;
    md.mode = mode; if (!quiet) sound('tab_switch'); clearHits();
    renderDoc(false); anim(mdBody, [{ opacity: 0, transform: 'translate3d(0,8px,0)' }, { opacity: 1, transform: 'none' }], { d: 340, e: EASE.out, clear: true });
    syncTools(); paintRail(); paintInfo(); requestAnimationFrame(spy); return;
  }
  if (!md.doc || !EDITABLE(md.doc.kind)) return;
  setOn($('#modeSeg'), $(`[data-mode="${mode}"]`, $('#modeSeg')));
  if (mode === md.mode) return;
  const ratio = mdScroll.scrollTop / Math.max(1, mdScroll.scrollHeight - mdScroll.clientHeight);
  md.mode = mode;
  if (!quiet) sound('tab_switch');
  srcPg.classList.toggle('mono', md.doc.kind !== 'md');
  if (mode === 'edit') {
    mdSrc.value = md.doc.src; srcPg.hidden = false; mdBody.hidden = md.doc.kind !== 'diagram'; growSrc();  /* a diagram: the text beside it */
    mdScroll.scrollTop = ratio * (mdScroll.scrollHeight - mdScroll.clientHeight);
    mdSrc.focus({ preventScroll: true });
    anim(srcPg, [{ opacity: 0, transform: 'translate3d(0,8px,0)' }, { opacity: 1, transform: 'none' }], { d: 340, e: EASE.out, clear: true });
  } else {
    md.doc.src = mdSrc.value; md.table = null; srcPg.hidden = true; mdBody.hidden = false; renderDoc(false);
    mdScroll.scrollTop = ratio * (mdScroll.scrollHeight - mdScroll.clientHeight);
    anim(mdBody, [{ opacity: 0, transform: 'translate3d(0,8px,0)' }, { opacity: 1, transform: 'none' }], { d: 360, e: EASE.out, clear: true });
  }
  if (findOn() && fq.value) requestAnimationFrame(() => runFind(true));
  syncTools(); paintRail(); requestAnimationFrame(spy);
}
dtools.addEventListener('click', e => { const b = e.target.closest('#modeSeg button'); if (b) setMode(b.dataset.mode); });
const markDirty = () => {
  if (md.dirty) return; md.dirty = true; syncTools(); paintInfo(); paintOpen(); paintTree(); if (fmOpen) paintFmenu();
  anim($('#mdDirty'), [{ opacity: 0, transform: 'scale(.8)' }, { opacity: 1, transform: 'none' }], { d: 380, e: EASE.spring, clear: true });
};
let edT = 0;
mdSrc.addEventListener('input', () => {
  md.doc.src = mdSrc.value; if (md.doc.node && !md.doc.node.real) md.doc.node.src = md.doc.src; markDirty(); growSrc();
  if (md.doc.kind === 'diagram') R.mmd.live(mdBody, md.doc);
  if (md.doc.kind !== 'md') return;
  /* the outline of this document only: another one opened meanwhile keeps its own */
  const d = md.doc; clearTimeout(edT); edT = setTimeout(() => { if (md.doc !== d || md.mode !== 'edit') return; const r = R.md.render(d.src); md.toc = r.toc; md.words = r.words;
    md.stats = [[R.num(r.words || 0), t('words')], [`${r.words ? Math.max(1, Math.round(r.words / 200)) : 0} min`, t('to read')], [r.toc.length, r.toc.length === 1 ? t('section') : t('sections')]];
    paintToc(); paintStats(); paintInfo(); }, 220 + Math.min(1500, d.src.length / 1024));  /* a big file waits longer: its outline costs more */
});
/* typing into the source through the browser's own editing, so Ctrl Z undoes it */
function insertSrc(text, s = mdSrc.selectionStart, e = mdSrc.selectionEnd, selFrom, selTo) {
  mdSrc.focus(); mdSrc.setSelectionRange(s, e);
  if (!document.execCommand || !document.execCommand('insertText', false, text)) { mdSrc.setRangeText(text, s, e, 'end'); mdSrc.dispatchEvent(new Event('input')); }
  if (selFrom != null) mdSrc.setSelectionRange(selFrom, selTo);
}
function wrapSel(before, after, placeholder) {
  const s = mdSrc.selectionStart, e = mdSrc.selectionEnd, sel = mdSrc.value.slice(s, e) || placeholder;
  insertSrc(before + sel + after, s, e, s + before.length, s + before.length + sel.length);
}
function prefixLines(prefix) {
  const v = mdSrc.value, s = v.lastIndexOf('\n', mdSrc.selectionStart - 1) + 1, end = v.indexOf('\n', mdSrc.selectionEnd), e = end < 0 ? v.length : end;
  const lines = v.slice(s, e).split('\n'), off = lines.every(l => l.startsWith(prefix));
  const block = lines.map(l => off ? l.slice(prefix.length) : prefix + l.replace(/^(#{1,6} |[-*] \[[ xX]\] |[-*+] |> )/, '')).join('\n');
  insertSrc(block, s, e, s, s + block.length);
}
function fmt(k) {
  if (md.mode !== 'edit' || !md.doc || md.doc.kind !== 'md') return;
  const sel = mdSrc.value.slice(mdSrc.selectionStart, mdSrc.selectionEnd);
  if (k === 'bold') wrapSel('**', '**', t('text'));
  else if (k === 'italic') wrapSel('*', '*', t('text'));
  else if (k === 'link') wrapSel('[', '](https://)', t('link text'));
  else if (k === 'code') sel.includes('\n') ? wrapSel('```\n', '\n```', '') : wrapSel('`', '`', t('code'));
  else if (k === 'h') prefixLines('## ');
  else if (k === 'ul') prefixLines('- ');
  else if (k === 'task') prefixLines('- [ ] ');
  else if (k === 'quote') prefixLines('> ');
  sound('click');
}
dtools.addEventListener('click', e => { const b = e.target.closest('[data-fmt]'); if (b) fmt(b.dataset.fmt); });
mdSrc.addEventListener('keydown', e => {
  if (!e.key) return;  /* (a key event without a key: autofill) */
  if (e.key === 'Tab' && !e.ctrlKey && !e.altKey && !e.shiftKey) { e.preventDefault(); insertSrc(md.doc.kind === 'md' ? '  ' : '    '); return; }
  const mod = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();  /* with Caps Lock on too */
  if (mod && !e.shiftKey && !e.altKey && md.doc.kind === 'md' && (k === 'b' || k === 'i')) { e.preventDefault(); fmt(k === 'b' ? 'bold' : 'italic'); }
});
/* tasks tick from the reading view and write back to the source */
mdBody.addEventListener('click', e => {
  const c = e.target.closest('[data-task]'); if (!c) return;
  const lines = md.doc.src.split('\n'), i = +c.dataset.task, on = !c.classList.contains('on');
  lines[i] = lines[i].replace(/\[([ xX])\]/, on ? '[x]' : '[ ]');
  md.doc.src = lines.join('\n'); if (md.doc.node && !md.doc.node.real) md.doc.node.src = md.doc.src;
  c.classList.toggle('on', on); c.setAttribute('aria-checked', on);
  sound(on ? 'toggle_on' : 'toggle_off'); markDirty();
});
function toggleOut() {
  md.out = !md.out; R.save('sr.out2', md.out); sound(md.out ? 'panel_open' : 'panel_close');
  mdDoc.classList.toggle('out-on', md.out); syncTools();
  if (md.out && focus) anim($('.md-out'), [{ opacity: 0, transform: 'translate3d(-12px,0,0)' }, { opacity: 1, transform: 'none' }], { d: 420, e: EASE.spring, clear: true });
  setTimeout(() => { fitZoom(); spy(); }, 460);
}
function setPaper(p) {
  if (p === md.paper) return; md.paper = p; R.save('sr.sheet', p); desk.dataset.paper = p; mdDoc.dataset.paper = p; syncTools(); sound('tab_switch');
  anim(mdBody.hidden ? srcPg : mdBody, [{ opacity: .4 }, { opacity: 1 }], { d: 360, e: EASE.out, clear: true });
}
function togglePages() {
  md.paged = !md.paged; R.save('sr.paged', md.paged); syncTools(); sound('tab_switch');
  if (md.mode === 'edit') { toast(md.paged ? t('A4 pages when you go back to reading') : t('One continuous sheet when you go back to reading'), { sound: false }); return; }
  /* only Markdown has the choice; other documents (a model, a database) are not drawn again for it */
  if (!md.doc || md.doc.kind !== 'md') return;
  const r = mdScroll.scrollTop / Math.max(1, mdScroll.scrollHeight - mdScroll.clientHeight);
  renderDoc(false); mdScroll.scrollTop = r * (mdScroll.scrollHeight - mdScroll.clientHeight);
  anim(mdBody, [{ opacity: 0, transform: 'scale(.985)' }, { opacity: 1, transform: 'none' }], { d: 420, e: EASE.out, clear: true });
}
/* fitted, or the picture's own pixels */
function toggleFit() {
  if (ivOn()) { if (md.iv.fitted) md.iv.actual(); else md.iv.fit(); sound('tab_switch'); return; }
  md.fit = !md.fit; syncTools(); sound('tab_switch'); const v = $('.imgv', mdBody); if (v) v.classList.toggle('fit', md.fit);
}
async function saveDoc(o = {}) {
  commitField();
  if (md.doc && md.doc.kind === 'docx') return saveDocx();
  if (md.doc && md.doc.kind === 'pdf') return savePdf();
  if (md.doc && md.doc.kind === 'image') return saveImage();
  if (md.doc && VIEWS[md.doc.kind]) return VIEWS[md.doc.kind].save ? VIEWS[md.doc.kind].save(md.doc, viewCtx(md.doc)) : undefined;
  const d = md.doc; if (!d || !EDITABLE(d.kind)) return;
  if (o.doc && o.doc !== d) return;
  if (md.mode === 'edit') d.src = mdSrc.value;
  if (NATIVE && d.enc && d.enc.lossy && !o.force) {
    toast(t("This file isn't in UTF-8"), { sub: t("Saving it would change the characters that couldn't be read. You can save it as UTF-8 anyway."), sound: 'warning', action: t('Save as UTF-8'), onAction: () => saveDoc({ force: true, doc: d }) });
    return;
  }
  if (!NATIVE) {
    md.dirty = false; drafts.delete(docKey(d)); syncTools(); paintInfo(); paintOpen(); paintTree(); if (fmOpen) paintFmenu();
    toast(t('Saved'), { sub: d.real ? t('In the preview it stays in memory; the app writes to your disk.') : t('{name} · in the app it is written to the disk.', { name: d.name }), sound: 'success' });
    return;
  }
  let path = d.node && d.node.real && !o.as ? d.node.path : null;
  /* the file was moved, renamed or deleted since it was opened (in the explorer, by another program): written to the
     place it had, it came back there as a second file, the moved one left as it was. Its new place is asked instead */
  if (path) {
    let gone = false; try { await N.stat(path); } catch (e) { gone = /os error [23]\b/.test(errText(e)); }
    if (gone) { toast(t('This file has moved or was deleted'), { sub: t("It isn't where you opened it any more. Choose where to save it."), sound: 'warning', action: t('Save as'), onAction: () => saveDoc({ as: true, doc: d, force: o.force }) }); return; }
  }
  if (!path) {
    try { path = await N.saveDialog(d.name); } catch (e) { toast(t("Couldn't open the dialog"), { sub: errText(e), sound: 'error' }); return; }
    if (!path) return;
  }
  try {
    const oldKey = docKey(d), snap = d.src, e = await N.write(path, snap, !!(d.enc && d.enc.bom), !!(d.enc && d.enc.crlf));
    if (d.enc && d.enc.lossy) d.enc = { lossy: false, bom: false, crlf: d.enc.crlf };
    const n = fsNode(e); d.node = n; d.name = n.name; d.real = true; delete d.inZip; delete d.inMail;
    if (n.parent && n.parent.children && !n.parent.children.includes(n)) n.parent.children.push(n);
    if (md.doc === d && d.src === snap) md.dirty = false;
    for (const k of new Set([oldKey, n.id])) { const dr = drafts.get(k); if (!dr) continue; if (dr.src === snap) drafts.delete(k); else if (k !== n.id) { drafts.delete(k); drafts.set(n.id, dr); } }
    { const oe = opened.find(x => sameKey(x.key, oldKey)); if (oe) { oe.key = n.id; oe.node = n; oe.doc = null; oe.name = n.name; } }
    addRecent(n); paintDocBar(); syncTools(); paintInfo(); paintDock(); paintOpen(); treeFollow(n); if (fmOpen) paintFmenu();
    toast(t('Saved'), { sub: n.path, sound: 'success' });
  } catch (e) { toast(t("Couldn't save"), { sub: errText(e), sound: 'error' }); }
}
/* the tools: the floating bar, the focus info panel */
document.addEventListener('click', e => {
  /* the sheet's colour swatches (the reader itself carries data-paper too, so only a button counts), then the tools
     (data-t names a tool; an empty data-t marks a text that is translated, not a tool) */
  const p = e.target.closest('button[data-paper]'); if (p) return setPaper(p.dataset.paper);
  const b = e.target.closest('[data-t]:not([data-t=""])'); if (!b) return;
  const act = b.dataset.t;
  if (act === 'zin') zoomStep(1); else if (act === 'zout') zoomStep(-1); else if (act === 'zreset') setZoom(1);
  else if (act === 'pages') togglePages(); else if (act === 'toc') toggleOut(); else if (act === 'save') saveDoc(); else if (act === 'export') exportMenu(b);
  else if (act === 'zipback' && md.doc && (md.doc.inZip || md.doc.inMail)) openMd((md.doc.inZip || md.doc.inMail).doc, { focus });
  else if (act === 'zipall') extractAll();
  else if (act === 'wire' && view3d) { md.wire = !md.wire; view3d.wire(md.wire); b.classList.toggle('on', md.wire); b.setAttribute('aria-pressed', md.wire); sound(md.wire ? 'toggle_on' : 'toggle_off'); }
  else if (act === 'view0' && view3d) { view3d.reset(); sound('focus_move'); }
  else if (act === 'png' && view3d) saveModelPng();
  else if (act === 'fit') toggleFit(); else if (act === 'prev') stepImage(-1); else if (act === 'next') stepImage(1);
  else if (act === 'reveal' && md.doc && md.doc.node && md.doc.node.real) N.reveal(md.doc.node.path).catch(err => toast(t("Couldn't show it"), { sub: errText(err), sound: 'error' }));
});
let untitled = 0;
function newDoc() {
  untitled++;
  const doc = { name: untitled > 1 ? t('Untitled {n}.md', { n: untitled }) : t('Untitled.md'), node: null, kind: 'md', key: `new:${untitled}`, src: t('# Untitled\n\nWrite here. Use **bold**, *italic*, lists and `code`.\n') };
  openMd(doc, { focus });
  setTimeout(() => { if (md.doc === doc) setMode('edit'); }, 420);
}

/* ---------- find in the document (Ctrl F): every match marked, the current one in the accent; in edit mode the
   matches are selected in the source ---------- */
const fb = $('#findbar'), fq = $('#findQ');
let hits = [], hitI = -1, srcHits = [];
const FOLD = { á: 'a', à: 'a', ä: 'a', â: 'a', ã: 'a', é: 'e', è: 'e', ë: 'e', ê: 'e', í: 'i', ì: 'i', ï: 'i', î: 'i', ó: 'o', ò: 'o', ö: 'o', ô: 'o', õ: 'o', ú: 'u', ù: 'u', ü: 'u', û: 'u', ç: 'c', ñ: 'n' };
/* lower case and without the accents FOLD knows, at the same length (a match's place is the text's place). Folded by the
   engine in one go, unless it has the two letters whose lower case is not their own alone (a dotted capital I grows
   longer; a Greek capital sigma depends on where it is in its word): those texts, character by character */
const FOLD_RE = new RegExp(`[${Object.keys(FOLD).join('')}]`, 'g');
const fold1 = s => { if (!/[\u0130\u03a3]/.test(s)) return s.toLowerCase().replace(FOLD_RE, c => FOLD[c]); let o = ''; for (const ch of s) { const l = ch.toLowerCase(); o += l.length === ch.length ? (FOLD[l] || l) : ch; } return o; };
function clearHits() {
  if (!hits.length) return;
  const parents = new Set();
  /* a mark gives back what it holds, not only its text: in a Word document being edited, what was typed or formatted
     inside a match (bold on part of it) stays */
  hits.forEach(m => { if (m.isConnected) { parents.add(m.parentNode); m.replaceWith(...m.childNodes); } });
  parents.forEach(p => p.normalize());
  hits = []; hitI = -1;
}
const FIND_SKIP = '.cb-lang, .pn, .ln, .tb, .lg-l > i, .rn, svg, style, script, template, .mmd-bar, .mmd:not(.show-src) > .mmd-code, .mmd.show-src > .mmd-view';
/* the source is searched while text is edited; a Word document being edited is searched on its sheet */
const srcFind = () => md.mode === 'edit' && md.doc && md.doc.kind !== 'docx' && md.doc.kind !== 'pdf' && !VIEWS[md.doc.kind];
/* keep: the page was drawn again (a sort, a filter, typing): the same match stays the current one and nothing scrolls */
function runFind(keep) {
  const was = hitI;
  clearHits(); srcHits = [];
  const q = fq.value.normalize('NFC'), nq = fold1(q);
  if (q && md.doc) {
    if (srcFind()) {
      const low = fold1(mdSrc.value); let i = low.indexOf(nq);
      while (i >= 0 && srcHits.length < 5000) { srcHits.push(i); i = low.indexOf(nq, i + nq.length); }
    } else {
      /* what is not the document's text is passed over a whole branch at a time: labels, page and line numbers, buttons,
         and drawings (a diagram's or a chart's SVG: a mark inside its text or its styles would break the drawing), and
         a diagram's hidden side (its source, or the drawing while the source shows) */
      if (jsonLazy && nq && jsonLazy.box.isConnected) jsonLazy.seek(nq);  /* a big JSON tree's branches never drawn */
      if (nq) bookAll();  /* a book's chapters still to come */
      const walker = document.createTreeWalker(mdBody, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, { acceptNode: n => n.nodeType === 3 ? NodeFilter.FILTER_ACCEPT : n.matches(FIND_SKIP) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_SKIP });
      const texts = []; while (walker.nextNode()) texts.push(walker.currentNode);
      for (const t of texts) {
        if (t.nodeValue !== t.nodeValue.normalize('NFC')) t.nodeValue = t.nodeValue.normalize('NFC');
        const txt = t.nodeValue, low = fold1(txt); let i = low.indexOf(nq);
        if (i < 0) continue;
        const frag = document.createDocumentFragment(); let from = 0;
        while (i >= 0 && hits.length < 3000) {
          frag.append(txt.slice(from, i));
          const m = document.createElement('mark'); m.className = 'hit'; m.textContent = txt.slice(i, i + nq.length); frag.append(m); hits.push(m);
          from = i + nq.length; i = low.indexOf(nq, from);
        }
        frag.append(txt.slice(from)); t.replaceWith(frag);
      }
    }
  }
  const n = srcFind() ? srcHits.length : hits.length;
  hitI = n ? Math.min(keep ? Math.max(was, 0) : 0, n - 1) : -1;
  paintFind(!keep);
}
function paintFind(scroll) {
  const n = srcFind() ? srcHits.length : hits.length;
  $('#findN').textContent = n ? t('{n} of {total}', { n: hitI + 1, total: R.num(n) }) : fq.value ? t('No results') : '';
  fb.classList.toggle('none', !!fq.value && !n);
  if (!n) return;
  if (!srcFind()) hits.forEach((m, i) => m.classList.toggle('cur', i === hitI));
  if (!scroll) return;
  const st0 = mdScroll.getBoundingClientRect().top;
  if (srcFind()) {
    const at = srcHits[hitI], line = mdSrc.value.slice(0, at).split('\n').length - 1;
    mdSrc.setSelectionRange(at, at + fq.value.length);
    mdScroll.scrollBy({ top: mdSrc.getBoundingClientRect().top - st0 + line * srcLineH() - mdScroll.clientHeight / 3, behavior: 'smooth' });
    return;
  }
  const el = hits[hitI];
  for (let d = el.parentElement.closest('details'); d; d = d.parentElement.closest('details')) d.open = true;
  scrollToEl(el, mdScroll.clientHeight / 3);
}
function stepFind(d) {
  const n = srcFind() ? srcHits.length : hits.length; if (!n) return;
  hitI = (hitI + d + n) % n; sound('focus_move'); paintFind(true);
}
/* the bar fades out as it came in; the keyboard goes back to where it was before Ctrl F */
let findClosing = false, findFrom = null;
const findOn = () => !fb.hidden && !findClosing;
function openFind() {
  if (!md.doc || md.doc.kind === 'image') return;
  const sel = String(getSelection() || '').trim();
  if (sel && sel.length < 80 && !sel.includes('\n')) fq.value = sel;
  if (fb.hidden || findClosing) {
    findClosing = false; fb.hidden = false; sound('dropdown');
    const a = document.activeElement; findFrom = a && a !== document.body && !fb.contains(a) ? a : null;
    anim(fb, [{ opacity: 0, transform: 'translate3d(-50%,-6px,0) scale(.97)' }, { opacity: 1, transform: 'translate3d(-50%,0,0)' }], { d: 380, e: EASE.spring, clear: true });
  }
  fq.focus(); fq.select(); if (fq.value) runFind();
}
function closeFind() {
  if (!findOn()) return;
  findClosing = true; clearHits(); srcHits = [];
  if (srcFind()) mdSrc.focus({ preventScroll: true });
  else if (fb.contains(document.activeElement)) { if (findFrom && findFrom.isConnected && findFrom.getClientRects().length) findFrom.focus({ preventScroll: true }); else document.activeElement.blur(); }
  findFrom = null;
  const a = anim(fb, [{ opacity: 1, transform: 'translate3d(-50%,0,0)' }, { opacity: 0, transform: 'translate3d(-50%,-4px,0) scale(.98)' }], { d: 160, e: EASE.io });
  const done = () => { if (findClosing) { findClosing = false; fb.hidden = true; } if (a) a.cancel(); };
  if (a) a.finished.then(done, () => {}); else done();
}
let fT = 0;
fq.addEventListener('input', () => { clearTimeout(fT); fT = setTimeout(() => runFind(), 120); });
fq.addEventListener('keydown', e => {
  if (e.key === 'Enter') { e.preventDefault(); stepFind(e.shiftKey ? -1 : 1); }
  else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeFind(); }
});
fb.addEventListener('click', e => { const b = e.target.closest('[data-find]'); if (!b) return; const a = b.dataset.find; if (a === 'close') closeFind(); else stepFind(a === 'next' ? 1 : -1); });

/* ---------- export: the system's print dialog (which also saves a PDF), or a page of HTML ---------- */
const EXPORT_CSS = `body{margin:0;background:#f3f0e8;color:#1d2433;font:16px/1.75 "Onest",system-ui,-apple-system,"Segoe UI",sans-serif}
main{max-width:760px;margin:48px auto;padding:72px 84px;background:#fff;border-radius:6px;box-shadow:0 1px 2px rgba(46,40,30,.06),0 30px 60px -30px rgba(40,42,62,.3)}
h1,h2,h3{line-height:1.2;color:#141a2a}h1{font-size:2.1em;margin:0 0 .6em}h2{font-size:1.45em;margin:1.8em 0 .6em}h3{font-size:1.15em;margin:1.5em 0 .5em}
a{color:#0e71a7}code{font:.88em "Cascadia Mono",Consolas,monospace;background:#f1f2f6;padding:2px 6px;border-radius:6px;color:#be3f2f}
pre{background:#f6f7fa;border:1px solid #e6e8ee;border-radius:12px;padding:16px 18px;overflow:auto}pre code{background:none;padding:0;color:#141a2a}
.cb-lang{float:right;font-size:12px;color:#5a6072}blockquote{margin:0 0 1em;padding:10px 18px;border-left:3px solid #be3f2f;background:#fbf3f1;border-radius:0 8px 8px 0}
table{border-collapse:collapse;width:100%;margin:0 0 1.2em}th,td{text-align:left;padding:8px 12px;border-bottom:1px solid #e3e5ea}th{background:#f6f7fa}
li.task{list-style:none;margin-left:-1.4em;display:flex;gap:.6em;align-items:baseline}li.task input{margin:0}li>p{margin:0 0 .5em}blockquote.alert{border-left-color:#0e71a7;background:#eef5fb}blockquote.alert-tip{border-left-color:#18794e;background:#eef7f1}blockquote.alert-important{border-left-color:#6b4fa8;background:#f3f0fa}blockquote.alert-warning{border-left-color:#8f5c00;background:#fbf5e9}blockquote.alert-caution{border-left-color:#be2d3a;background:#fbeeee}.alert-t{font-weight:650;margin:0 0 .3em}sup.fn a{text-decoration:none;font-weight:650}ol.footnotes{margin-top:2em;padding-top:1em;border-top:1px solid #e3e5ea;font-size:.88em;color:#5a6072}img{max-width:100%}hr{border:0;border-top:1px solid #e3e5ea;margin:2em 0}
.tk-k{color:#be3f2f}.tk-s{color:#18794e}.tk-n{color:#8f5c00}.tk-f{color:#0e71a7}.tk-t{color:#2a5c86}.tk-c{color:#5a6072;font-style:italic}
@media print{body{background:#fff}main{box-shadow:none;margin:0;max-width:none;padding:0}}`;
function exportHtml() {
  const d = md.doc, title = d.name.replace(/\.[^.]+$/, '');
  const body = R.md.render(d.src).html
    .replace(/<button class="check( on)?"[^>]*>[\s\S]*?<\/button>/g, (_, on) => `<input type="checkbox" disabled${on ? ' checked' : ''}>`)
    .replace(/(<img\b[^>]*?) data-src=/g, '$1 src=')
    /* a link to a place in the page stays in the page (the sheet's links all open in a new tab) */
    .replace(/href="#([^"]*)"(?: target="_blank" rel="noopener")?/g, (_, h) => `href="#${tocTarget(h) || h}"`);
  return `<!doctype html>\n<html lang="${R.i18n.lang}">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width,initial-scale=1">\n<title>${esc(title)}</title>\n<meta name="generator" content="StellarVisor ${R.VERSION}">\n<style>\n${EXPORT_CSS}\n</style>\n</head>\n<body>\n<main>\n${body}\n</main>\n</body>\n</html>\n`;
}
async function saveHtml() {
  const d = md.doc, name = d.name.replace(/\.[^.]+$/, '') + '.html', html = exportHtml();
  if (!NATIVE) {
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([html], { type: 'text/html' })); a.download = name; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000); toast(t('HTML ready'), { sub: name, sound: 'success' }); return;
  }
  let path;
  try { path = await N.saveDialog(d.node && d.node.real ? d.node.path.replace(/\.[^.\\/]+$/, '.html') : name, [{ name: t('Web page'), extensions: ['html'] }]); } catch (e) { toast(t("Couldn't open the dialog"), { sub: errText(e), sound: 'error' }); return; }
  if (!path) return;
  try { const e = await N.write(path, html); toast(t('Saved as HTML'), { sub: e.path, sound: 'success', action: t('Show in folder'), onAction: () => N.reveal(e.path).catch(err => toast(t("Couldn't show it"), { sub: errText(err), sound: 'error' })) }); }
  catch (e) { toast(t("Couldn't save"), { sub: errText(e), sound: 'error' }); }
}
async function printDoc() {
  if (md.mode === 'edit') setMode('read', true);
  /* a book: all of it, with its pictures (read now, those not yet near the screen; a few seconds at most) */
  if (md.doc && md.doc.book) {
    const d = md.doc; bookAll();
    const waits = d.book.picture ? $$('img[data-bk]', mdBody).map(i => { if (bookIO) bookIO.unobserve(i); return bookPic(d.book, i); }) : [];
    if (waits.length) await Promise.race([Promise.all(waits), new Promise(r => setTimeout(r, 4000))]);
    if (md.doc !== d || view !== 'md') return;
  }
  document.body.classList.add('printing');
  setTimeout(() => { window.print(); }, 60);
}
addEventListener('afterprint', () => document.body.classList.remove('printing'));
function exportMenu(btn) {
  const r = btn.getBoundingClientRect();
  showMenu(r.left - 150, r.bottom + 8, [
    ['share', t('Print or save as PDF'), printDoc, t("With the system's print dialog")],
    ['code', t('Save as HTML'), saveHtml, t('A page that opens in any browser')],
  ]);
}

/* ================= focus mode ================= */
let focus = false;
const rail = $('#rail'), fmenu = $('#fmenu'), fmenuO = $('#fmenuO');
function paintRail() {
  const ed = md.mode === 'edit', img = md.doc && !CAN_EDIT(md.doc.kind);
  rail.innerHTML = `<button class="rl logo" data-f="menu" aria-label="${t('Menu')}" title="${t('Menu')}">${R.mark('railMark')}</button><span class="rl-sep"></span>
    ${img ? '' : `<button class="rl${ed ? ' on' : ''}" data-f="edit" title="${ed ? t('Back to reading (Ctrl E)') : t('Edit (Ctrl E)')}" aria-label="${ed ? t('Read') : t('Edit')}">${ic(ed ? 'eye' : 'edit')}</button>`}
    <button class="rl" data-f="full" title="${t('Open the full StellarVisor')}" aria-label="${t('Open the full StellarVisor')}">${ic('collapse')}</button>`;
}
/* the menu behind the mark: the file, the recent ones, and the way to the full app */
function paintFmenu() {
  const d = md.doc; if (!d) return;
  fmenu.innerHTML = `<div class="fm-head">${R.mark('menuMark')}<b>StellarVisor</b><button class="iconbtn" data-f="close" aria-label="${t('Close the menu')}">${ic('x')}</button></div>
    <div class="fm-file">${fic(R.fileIcon(d.name))}<span><b>${esc(d.name)}</b><small>${esc(docWhere(d))}</small></span>${md.dirty ? `<span class="chip warn">${t('Unsaved')}</span>` : ''}</div>
    <h5>${t('Recent')}</h5><div class="fm-rec">${recents().filter(r => r.n).slice(0, 7).map(({ n, when }) => { const m = needs(n);
      return `<button class="si${d.node === n ? ' on' : ''}" data-id="${esc(n.id)}">${iconOf(n)}<span class="si-t"><b>${esc(n.name)}</b><small>${esc(when)}</small></span>${m ? `<span class="need-i" title="${t('Coming soon: {name}', { name: esc(m.later || m.name) })}">${ic('clock')}</span>` : ''}</button>`; }).join('') || `<p class="sp-empty">${t('What you open will show up here.')}</p>`}</div>
    <div class="fm-acts">
      <button class="fm-a" data-f="open">${ic('open')}<span>${t('Open another file')}</span><kbd>Ctrl O</kbd></button>
      <button class="fm-a" data-f="search">${ic('search')}<span>${t('Search')}</span><kbd>Ctrl K</kbd></button>
      ${d.kind === 'md' ? `<button class="fm-a" data-f="print">${ic('share')}<span>${t('Print or save as PDF')}</span><kbd>Ctrl P</kbd></button><button class="fm-a" data-f="html">${ic('code')}<span>${t('Save as HTML')}</span></button>` : ''}
      ${d.node && d.node.real && NATIVE ? `<button class="fm-a" data-f="reveal">${ic('folder')}<span>${t('Show in folder')}</span></button>` : ''}
      <button class="fm-a acc" data-f="full">${ic('collapse')}<span>${t('Open the full StellarVisor')}</span></button>
    </div>`;
}
let fmOpen = false;
function openFmenu() {
  if (fmOpen) return; fmOpen = true; paintFmenu(); fmenuO.classList.add('on'); sound('panel_open');
  anim(fmenu, [{ opacity: 0, transform: 'translate3d(-18px,0,0) scale(.98)' }, { opacity: 1, transform: 'none' }], { d: 480, e: EASE.spring });
  assemble(fmenu, 60, 30, ':scope > *, .fm-rec > *');
  const first = $('.fm-rec .si.on', fmenu) || $('.fm-rec .si, .fm-a', fmenu); if (first) first.focus({ preventScroll: true });
}
function closeFmenu(quiet) {
  if (!fmOpen) return; fmOpen = false; if (!quiet) sound('panel_close');
  /* the keyboard goes back to the mark it came from; after the mouse, nowhere (the rail stays faint) */
  const a = document.activeElement;
  if (fmenu.contains(a)) { const m = $('[data-f=menu]', rail); if (m && a.matches(':focus-visible')) m.focus({ preventScroll: true }); else a.blur(); }
  anim(fmenu, [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translate3d(-14px,0,0) scale(.985)' }], { d: 200, e: EASE.io })
    .finished.then(() => { if (!fmOpen) fmenuO.classList.remove('on'); }, () => {});
}
fmenuO.addEventListener('click', e => { if (e.target === fmenuO) closeFmenu(); });
/* the menu is modal: Tab and Shift Tab go round its own buttons, never to the document behind it */
fmenu.setAttribute('aria-modal', 'true');
fmenu.addEventListener('keydown', e => {
  if (e.key !== 'Tab' || !fmOpen) return;
  const all = $$('button', fmenu).filter(b => b.offsetParent); if (!all.length) return;
  const i = all.indexOf(document.activeElement), to = e.shiftKey ? (i <= 0 ? all.length - 1 : i - 1) : (i < 0 || i >= all.length - 1 ? 0 : i + 1);
  e.preventDefault(); all[to].focus();
});
function onFocusAct(f) {
  if (f === 'menu') return fmOpen ? closeFmenu() : openFmenu();
  if (f === 'close') return closeFmenu();
  if (f === 'edit') return setMode(md.mode === 'edit' ? 'read' : 'edit');
  if (f === 'full') return setFocus(false);
  if (f === 'open') { closeFmenu(true); return pickFile(); }
  if (f === 'search') { closeFmenu(true); return openPal(); }
  if (f === 'reveal') { closeFmenu(true); return N.reveal(md.doc.node.path).catch(err => toast(t("Couldn't show it"), { sub: errText(err), sound: 'error' })); }
  if (f === 'print') { closeFmenu(true); return printDoc(); }
  if (f === 'html') { closeFmenu(true); return saveHtml(); }
}
rail.addEventListener('click', e => { const b = e.target.closest('[data-f]'); if (b) onFocusAct(b.dataset.f); });
fmenu.addEventListener('click', e => {
  const r = e.target.closest('.si[data-id]'); if (r) { closeFmenu(true); return openNode(nodeOf(r.dataset.id), { focus: true }); }
  const b = e.target.closest('[data-f]'); if (b) onFocusAct(b.dataset.f);
});
/* the switch between the two windows: the whole page cross-fades (View Transitions), as StellarHub's mode change */
function setFocus(on, o = {}) {
  if (on === focus) return;
  focus = on;
  const apply = () => {
    if (on && view !== 'md') go('md', { instant: true, silent: true });
    document.body.classList.toggle('focus', on);
    if (!on) { closeFmenu(true); if (NATIVE) N.win.unfit(); }
    paintRail(); paintInfo(); fitZoom(); layoutInds(true);
    requestAnimationFrame(() => { fitZoom(); spy(); placeInd($('#modeSeg'), true); });
  };
  if (document.startViewTransition && !o.instant && R.motion() === 1 && !document.hidden) { const vt = document.startViewTransition(apply); vt.ready.catch(() => {}); vt.finished.catch(() => {}); } else apply();
  if (!o.silent && !o.instant) sound(on ? 'panel_open' : 'navigate');
  if (!on && history.replaceState && location.search) history.replaceState(null, '', location.pathname);
}
function openFocusNode(n) {
  if (!R.kindFor(n.name)) return openNode(n);
  openNode(n, { focus: true });
}

/* ================= the context menu (right click on a file) ================= */
const ctx = $('#ctx'); let ctxActs = [];
function openCtx(x, y, n) {
  const m = n.dir ? null : R.modFor(n.name), canOpen = !n.dir && !!R.kindFor(n.name);
  const full = n.real ? n.path : `C:\\${R.pathOf(n).slice(1).map(z => z.name).join('\\')}`;
  ctxActs = [
    ['open', R.tc('action', 'Open'), () => openNode(n)],
    canOpen && ['expand', t('Open in focus mode'), () => openFocusNode(n), t('Just the document, nothing else'), 'acc'],
    ...(!n.dir ? cvAll(n.name).map(([id, man]) => ['store', t('Open with {name}', { name: cvText(man, 'name') || id }), () => openNode(n, { cv: id }), t('Community viewer')]) : []),
    n.dir && ['side', t("Show in the reader's panel"), () => { setTreeRoot(n); if (md.doc) go('md'); }],
    ['pin', isPinned(n) ? t('Unpin') : t('Pin to Home'), () => setPin(n, !isPinned(n))],
    'sep',
    NATIVE && n.real && ['folder', t('Show in folder'), () => N.reveal(n.path).catch(e => toast(t("Couldn't show it"), { sub: errText(e), sound: 'error' }))],
    m && ['store', inst.has(m.id) ? t('See the {name} viewer', { name: m.name }) : t('{name}: coming soon', { name: m.name }), () => openDetail(m, { file: n })],
    ['copy', t('Copy the path'), () => { if (navigator.clipboard) navigator.clipboard.writeText(full).catch(() => {}); sound('copy'); toast(t('Path copied'), { sub: full, sound: false }); }],
  ].filter(Boolean);
  showMenu(x, y, ctxActs);
}
/* a menu asked for from the keyboard (the menu key, Shift F10, Enter on a button): it opens at the element, with its
   first item focused; with the mouse, where the pointer is, and the arrows still reach it */
let keyAt = -1e9, ptrAt = -1e9;
addEventListener('keydown', () => { keyAt = performance.now(); }, true);
addEventListener('pointerdown', () => { ptrAt = performance.now(); }, true);
const byKey = () => keyAt > ptrAt && performance.now() - keyAt < 500;
/* where a menu opens for a right click: the pointer, or under the element when the keyboard asked */
const ctxPoint = (e, el) => { if (!byKey() || !el) return [e.clientX, e.clientY]; const r = el.getBoundingClientRect(); return [r.left + Math.min(24, r.width / 2), r.bottom - 4]; };
/* one menu for every list of actions: [icon, label, run, hint, class] or 'sep' (icon null: its room stays empty) */
let ctxFrom = null;
function showMenu(x, y, acts, opener) {
  ctxActs = acts; ctxFrom = opener || document.activeElement;
  ctx.innerHTML = ctxActs.map((a, i) => a === 'sep' ? '<div class="cx-sep" role="separator"></div>' : `<button class="cx-i ${a[4] || ''}" data-i="${i}" role="menuitem" tabindex="-1">${a[0] ? ic(a[0]) : '<svg class="i" viewBox="0 0 24 24" aria-hidden="true"></svg>'}<span>${esc(a[1])}${a[3] ? `<small>${esc(a[3])}</small>` : ''}</span></button>`).join('');
  ctx.tabIndex = -1; ctx.style.outline = 'none';
  ctx.hidden = false;
  const w = ctx.offsetWidth, h = ctx.offsetHeight;
  ctx.style.left = `${Math.max(8, Math.min(x, innerWidth - w - 8))}px`; ctx.style.top = `${Math.max(8, Math.min(y, innerHeight - h - 8))}px`;
  sound('dropdown');
  anim(ctx, [{ opacity: 0, transform: 'scale(.94)' }, { opacity: 1, transform: 'none' }], { d: 260, e: EASE.spring, clear: true });
  const first = $('.cx-i', ctx);
  (byKey() && first ? first : ctx).focus({ preventScroll: true });
}
/* restore: the focus goes back where it was before the menu (Esc, Tab, an item chosen) */
function closeCtx(restore) {
  if (ctx.hidden) return; const inside = ctx.contains(document.activeElement);
  ctx.hidden = true; $$('.fi.sel').forEach(x => x.classList.remove('sel'));
  if (restore && inside && ctxFrom && ctxFrom.isConnected) ctxFrom.focus({ preventScroll: true });
  ctxFrom = null;
}
ctx.addEventListener('click', e => { const b = e.target.closest('.cx-i'); if (!b) return; const a = ctxActs[+b.dataset.i]; closeCtx(true); a[2](); });
/* the arrows go through the items (round), Home and End to the ends; Tab leaves the menu as Esc does */
ctx.addEventListener('keydown', e => {
  const items = $$('.cx-i', ctx), i = items.indexOf(document.activeElement);
  let j = -1;
  if (e.key === 'ArrowDown') j = (i + 1) % items.length; else if (e.key === 'ArrowUp') j = i < 0 ? items.length - 1 : (i - 1 + items.length) % items.length;
  else if (e.key === 'Home') j = 0; else if (e.key === 'End') j = items.length - 1;
  else if (e.key === 'Tab') { e.preventDefault(); e.stopPropagation(); closeCtx(true); return; }
  else return;
  e.preventDefault(); e.stopPropagation();
  if (items[j]) { items[j].focus({ preventScroll: true }); sound('focus_move'); }
});
addEventListener('pointerdown', e => { if (!ctx.hidden && !e.target.closest('#ctx')) closeCtx(); }, true);
addEventListener('wheel', () => closeCtx(), { passive: true });
addEventListener('blur', () => closeCtx());
/* a menu left where the window was before it changed size could sit half outside it */
addEventListener('resize', () => closeCtx());
/* the webview's own menu (Back, Reload, Inspect) is not StellarVisor's: only text keeps it (copy) */
addEventListener('contextmenu', e => { if (NATIVE && !e.target.closest('input, textarea, .md-body')) e.preventDefault(); });

function openGuide() {
  const k = NATIVE ? 'guide' : (R.nodeByName('Welcome.md') || {}).id || 'guide';
  if (drafts.has(k)) return reopenDraft(k);
  openMd({ name: t('Welcome.md'), node: NATIVE ? null : R.nodeByName('Welcome.md'), kind: 'md', key: 'guide', src: R.guideText() }, { focus });
}
/* ================= the palette (Ctrl K) ================= */
let palOpen = false, palIdx = 0, palList = [], palRecent = false;
const palO = $('#palO'), palQ = $('#palQ'), palRes = $('#palRes');
/* a file's name and place as the palette matches them, folded once (kept while the name and the place stay the same) */
const palText = n => { const w = where(n), k = `${n.name}\u0000${w}`; if (n.palK !== k) { n.palK = k; n.palT = norm(`${n.name} ${w}`); } return n.palT; };
function palItems(q) {
  const nq = norm(q.trim());
  const G_ACTS = t('Actions');
  const acts = [
    { g: G_ACTS, t: t('Go to Home'), ic: 'home', run: () => { setFocus(false, { instant: true }); go('home'); } },
    { g: G_ACTS, t: t('Open a file'), ic: 'open', small: 'Ctrl O', run: pickFile },
    { g: G_ACTS, t: t('New document'), ic: 'plus', small: 'Ctrl N', run: newDoc },
    { g: G_ACTS, t: t('New Word document'), ic: 'doc', small: '.docx', run: newDocx },
    { g: G_ACTS, t: t('Browse the viewers'), ic: 'store', run: () => { setFocus(false, { instant: true }); go('store'); } },
    { g: G_ACTS, t: t('Open the welcome guide'), ic: 'book', run: openGuide },
    !NATIVE && { g: G_ACTS, t: t('Simulate right-click › Open with StellarVisor'), path: t('{name} in focus mode', { name: t('Welcome.md') }), ic: 'expand', run: () => openFocusNode(R.nodeByName('Welcome.md')) },
    { g: G_ACTS, t: t('Settings'), ic: 'gear', small: 'Ctrl ,', run: () => R.openSettings() },
    { g: G_ACTS, t: R.settings.sounds ? t('Mute the sounds') : t('Turn on the sounds'), ic: R.settings.sounds ? 'soundOff' : 'soundOn', run: toggleSound },
    NATIVE && { g: G_ACTS, t: t('Clear the recent list'), ic: 'trash', run: () => { R.save('sr.recent', []); forgetPos(); paintRecents(); toast(t('Recent list cleared'), { sound: 'delete' }); } },
    !NATIVE && { g: G_ACTS, t: t('Reset the preview'), ic: 'refresh', run: () => { ['sr.exView', 'sr.out2', 'sr.zoom', 'sr.sheet', 'sr.paged'].forEach(k => localStorage.removeItem(k)); location.href = location.pathname; } },
  ].filter(Boolean);
  const file = (n, g = t('Files'), when) => { const need = needs(n); return { g, t: n.name, path: where(n), fi: R.fileIcon(n.name), small: need ? t('Coming soon: {name}', { name: need.later || need.name }) : when || n.ago, run: () => openNode(n, { focus }) }; };
  const mods = R.MODS.map(m => ({ g: t('Viewers'), t: m.name, path: m.blurb, ic: m.ic, small: inst.has(m.id) ? t('Included') : t('Soon'), run: () => { setFocus(false, { instant: true }); openDetail(m); } }));
  const rec = recents().filter(r => r.n).map(r => file(r.n, t('Recent'), r.when));
  const unsavedDocs = [...drafts.entries()].map(([k, d]) => ({ g: t('Unsaved'), t: d.doc.name, path: docWhere(d.doc), fi: R.fileIcon(d.doc.name), small: t('Unsaved changes'), run: () => reopenDraft(k) }));
  /* Home's "See all": every recent file (the first five otherwise; it showed fewer than Home itself) */
  if (!nq) return [...unsavedDocs, ...(palRecent ? rec : rec.slice(0, 5)), ...acts.slice(0, 5)];
  /* the first 40 that match, in this order, each once. The folder's files are matched by their name and place before an
     item is made for them, and no further than needed: every key made an item (its viewer, its icon) for each file of
     the folder, and folded every name again (a folder of 10 000 files took ~25 ms a key) */
  const uniq = [], seen = new Set();
  const take = i => { if (uniq.length >= 40) return; const k = `${i.t}|${i.path}`; if (!seen.has(k) && norm(`${i.t} ${i.path || ''}`).includes(nq)) { seen.add(k); uniq.push(i); } };
  [...unsavedDocs, ...rec].forEach(take);
  const files = NATIVE ? ((ex.cur && ex.cur.children) || []) : R.nodes, gHere = NATIVE ? t('In this folder') : t('Files');
  for (const n of files) { if (uniq.length >= 40) break; if (!n.dir && palText(n).includes(nq)) take(file(n, gHere)); }
  [...mods, ...acts].forEach(take);
  if (NATIVE) uniq.push({ g: t('Search'), t: t('Search for “{q}” in your home folder', { q: q.trim() }), ic: 'search', run: () => { setFocus(false, { instant: true }); homeMode('folder'); if (view !== 'home') go('home'); exQ.value = q.trim(); ex.q = q.trim(); runSearch(); } });
  return uniq;
}
function paintPal() {
  palList = palItems(palQ.value); palIdx = Math.min(palIdx, Math.max(0, palList.length - 1));
  let g = '', html = '<i class="hl"></i>';
  palList.forEach((it, i) => {
    if (it.g !== g) { g = it.g; html += `<div class="grp" role="presentation">${g}</div>`; }
    html += `<button class="it" id="pal-${i}" role="option" tabindex="-1" data-i="${i}"><span class="ic">${it.fi ? fic(it.fi) : ic(it.ic)}</span><span>${esc(it.t)}</span>${it.path ? `<span class="path">${esc(it.path)}</span>` : ''}${it.small ? `<small>${esc(it.small)}</small>` : ''}</button>`;
  });
  palRes.innerHTML = palList.length ? html : `<div class="empty"><b>${t('No results')}</b>${t('Try another word.')}</div>`;
  palHL(true);
}
function palHL(instant) {
  const its = $$('.it', palRes), hl = $('.hl', palRes);
  its.forEach((b, i) => { b.classList.toggle('on', i === palIdx); b.setAttribute('aria-selected', String(i === palIdx)); });
  /* a screen reader hears the result the arrows are on (the focus stays in the search box) */
  if (its[palIdx]) palQ.setAttribute('aria-activedescendant', its[palIdx].id); else palQ.removeAttribute('aria-activedescendant');
  const on = its[palIdx]; if (!hl) return;
  if (!on) { hl.style.opacity = 0; return; }
  hl.style.opacity = 1; hl.style.transition = instant ? 'none' : `transform ${260 * R.motion()}ms var(--e-snap)`;
  hl.style.transform = `translateY(${on.offsetTop}px)`;
  const top = on.offsetTop, bot = top + on.offsetHeight;
  if (top < palRes.scrollTop + 30) palRes.scrollTop = top - 30; else if (bot > palRes.scrollTop + palRes.clientHeight) palRes.scrollTop = bot - palRes.clientHeight + 8;
}
let palFrom = null;
function openPal(o = {}) {
  if (palOpen) return; closeCtx(); closeFmenu(true);
  /* Settings would cover it (the palette opened half hidden under the sheet): it closes first */
  if (R.settingsOpen && R.settingsOpen()) R.closeSettings();
  palFrom = document.activeElement;
  palOpen = true; palRecent = !!o.recent; palQ.value = ''; palIdx = 0; palO.classList.add('on'); paintPal(); sound('palette_open');
  anim($('.scrim', palO), [{ opacity: 0 }, { opacity: 1 }], { d: 220 });
  anim($('.pal', palO), [{ opacity: 0, transform: 'translate3d(0,-10px,0) scale(.98)' }, { opacity: 1, transform: 'none' }], { d: 460, e: EASE.spring });
  setTimeout(() => palQ.focus(), 10);
}
function closePal(quiet) {
  if (!palOpen) return; palOpen = false; if (!quiet) sound('panel_close');
  anim($('.scrim', palO), [{ opacity: 1 }, { opacity: 0 }], { d: 180 });
  anim($('.pal', palO), [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translate3d(0,-6px,0) scale(.985)' }], { d: 200, e: EASE.io })
    .finished.then(() => { if (!palOpen) palO.classList.remove('on'); }, () => {});
  /* the focus goes back where it was (Esc, a click outside); an item run takes it wherever it goes */
  const back = palFrom; palFrom = null;
  if (palO.contains(document.activeElement)) { if (back && back.isConnected && back !== document.body && !palO.contains(back)) back.focus({ preventScroll: true }); else palQ.blur(); }
}
function palRun(i) { const it = palList[i]; if (!it) return; closePal(true); it.run(); }
palQ.addEventListener('input', () => { palIdx = 0; paintPal(); });
palQ.addEventListener('keydown', e => {
  if (e.isComposing || e.keyCode === 229) return;  /* the input method's own Enter and arrows (Chinese, Japanese) */
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (!palList.length) return; palIdx = (palIdx + (e.key === 'ArrowDown' ? 1 : -1) + palList.length) % palList.length; sound('focus_move'); palHL(); }
  else if (e.key === 'Enter') { e.preventDefault(); palRun(palIdx); }
  /* Tab stays in the palette: it moves through the results like the arrows (it went on to the page behind the dim) */
  else if (e.key === 'Tab') { e.preventDefault(); if (!palList.length) return; palIdx = (palIdx + (e.shiftKey ? -1 : 1) + palList.length) % palList.length; sound('focus_move'); palHL(); }
  else if ((e.key || '').length === 1 || e.key === 'Backspace') { if (!e.repeat && !e.isComposing) sound('key_type'); }
});
palRes.addEventListener('click', e => { const b = e.target.closest('.it'); if (b) palRun(+b.dataset.i); });
palRes.addEventListener('pointermove', e => { const b = e.target.closest('.it'); if (b && +b.dataset.i !== palIdx) { palIdx = +b.dataset.i; palHL(); } });
$('.scrim', palO).addEventListener('click', () => closePal());
$('#searchBtn').addEventListener('click', () => openPal());

/* ================= files dragged onto the window, the system's dialog ================= */
const dropO = $('#dropO'); let dragN = 0;
const dropShow = () => { if (!dropO.classList.contains('on')) { dropO.classList.add('on'); sound('dropdown'); } };
const dropHide = () => { dragN = 0; dropO.classList.remove('on'); };
if (NATIVE) N.onDrop(dropShow, dropHide, paths => { dropHide(); if (paths[0]) openPath(paths[0], { focus }); });
const hasFiles = e => e.dataTransfer && [...e.dataTransfer.types].includes('Files');
addEventListener('dragenter', e => { if (!hasFiles(e)) return; e.preventDefault(); if (dragN++ === 0) dropShow(); });
addEventListener('dragover', e => { if (hasFiles(e)) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } });
addEventListener('dragleave', e => { if (!hasFiles(e)) return; if (--dragN <= 0) dropHide(); });
addEventListener('drop', e => { if (!hasFiles(e)) return; e.preventDefault(); dropHide(); const f = e.dataTransfer.files[0]; if (f && !NATIVE) openBrowserFile(f, { focus }); });
const picker = $('#picker');
picker.addEventListener('change', () => { const f = picker.files[0]; if (f) openBrowserFile(f, { focus }); picker.value = ''; });

/* ================= the top bar, the window, keys ================= */
function toggleSound() {
  R.settings.sounds = !R.settings.sounds; R.saveSettings(); paintSound();
  if (R.settings.sounds) sound('toggle_on');
  toast(R.settings.sounds ? t('Sounds on') : t('Sounds muted'), { sound: false });
}
$('#sndBtn').addEventListener('click', toggleSound);
/* another window (each file opened from Windows has its own) changed what this one shows: its pinned and recent files
   are drawn again, and the sound button follows the settings it saved (js/settings.js takes the settings themselves).
   They stayed as this window had read them until it was restarted (a pin removed there still showed here) */
addEventListener('storage', e => {
  const all = e.key === null;  /* everything cleared */
  if (all || e.key === 'sr.pins') paintPins();
  if ((all || e.key === 'sr.recent') && view === 'home' && hmMode === 'dash') paintRecents();
  if (all || e.key === 'sr.settings') paintSound();
});
$('#gearBtn').addEventListener('click', () => R.openSettings());
/* what Settings changes here (js/settings.js) */
R.reader = {
  get: () => ({ paper: md.paper, paged: md.paged, out: md.out }),
  set: (k, v) => { if (k === 'paper') setPaper(v); else if (k === 'paged' && v !== md.paged) togglePages(); else if (k === 'out' && v !== md.out) toggleOut(); },
  reset: () => { setPaper('paper'); if (md.paged) togglePages(); if (md.out) toggleOut(); setZoom(1); },
  /* a new file next to the open document, never the document itself (js/diagram.js's image export) */
  saveCopy: (bytes, name, filter, mime) => md.doc ? saveCopy(md.doc, bytes, name, filter, mime) : Promise.resolve(null),
  /* the open document drawn again, if it is still this one (js/raster.js's other pages) */
  redraw: d => { if (md.doc && md.doc === d) renderDoc(false); },
};
R.onSetting = k => { if (k === 'sounds' || k === 'import') paintSound(); if (k === 'recent' || k === 'reset' || k === 'import') { if (k === 'recent') forgetPos(); paintRecents(); paintSound(); } if (k === 'reset') { sideW(SIDE_MAX); if (sideHidden) setSideHidden(false, true); } if (k === 'reset') {
    /* the explorer and the store go back to their first way of listing (the explorer is Home's folder mode) */
    ex.view = 'grid'; ex.sort = 'name'; if (ex.seen) renderEx(false, true);
    st.sort = 'pop'; try { localStorage.removeItem('sr.storeSort'); } catch { /* kept */ }
    if (view === 'store' && st.page !== 'detail') storeShow(st.page, { instant: true, keepScroll: true });
    else if (view !== 'store') stPage.innerHTML = '';  /* drawn again, sorted the first way, when the store next shows */
  }
  if (k === 'corners' || k === 'density' || k === 'reset' || k === 'import' || k === 'zoom' || k === 'theme' || k === 'mode') requestAnimationFrame(() => { layoutInds(true); markSnav(true); }); };
const unsaved = () => md.dirty || drafts.size > 0;
/* Settings asks before a change that reloads the window (the language) */
R.unsaved = unsaved;
R.forgetUnsaved = () => { md.dirty = false; drafts.clear(); };
function askClose() {
  if (!unsaved()) return false;
  toast(t('There are unsaved changes'), { sub: md.dirty ? md.doc.name : drafts.size > 1 ? t('{n} documents', { n: drafts.size }) : t('{n} document', { n: drafts.size }), sound: 'warning', action: t('Close without saving'),
    onAction: () => { md.dirty = false; drafts.clear(); N.win.close(); } });
  return true;
}
$$('[data-win]').forEach(b => b.addEventListener('click', () => {
  if (!NATIVE) return toast(t('Window controls'), { sub: t("They work in the desktop app; in the browser they don't do anything.") });
  const w = b.dataset.win;
  if (w === 'min') N.win.min(); else if (w === 'max') N.win.max(); else if (!askClose()) N.win.close();  /* the closing sound: N.win.guard */
}));
if (NATIVE) N.win.guard(askClose);
addEventListener('beforeunload', e => { if (!NATIVE && unsaved()) { e.preventDefault(); e.returnValue = ''; } });
document.addEventListener('click', e => {
  const b = e.target.closest('[data-act]'); if (!b) return;
  const a = b.dataset.act;
  if (a === 'picker') pickFile();
  else if (a === 'new') newDoc();
  else if (a === 'store') go('store');
  else if (a === 'palette') openPal({ recent: true });
  else if (a === 'focus') setFocus(true);
  else if (a === 'closeDoc') { if (md.doc) closeOpen(docKey(md.doc)); else go('home'); }
  else if (a === 'folder') pickFolder(n => { openFolder(n); setTreeRoot(n); });
  else if (a === 'guide') openGuide();
});
/* a key sent to the page itself (target: document or window, as a key synthesised by a test or a webview's autofill)
   has no closest(): it is not typing (it threw, and the key went nowhere) */
const typing = e => { const el = e.target; return !!(el && el.closest && el.closest('input,textarea,[contenteditable]:not([contenteditable="false"])')); };
/* a window of its own over the page (an update, a PDF signature, an image's Save a copy; Settings is asked apart): the
   keys are its own and nothing moves behind it (Ctrl S behind Save a copy asked again, Ctrl N behind Settings made a
   document, the arrows turned the photo behind it). The focus mode's menu is not one of them: it stays in the page
   (marked modal for Tab) and its Esc, Ctrl K and Ctrl O are these keys (counted, every key of the app was dead) */
const otherModal = () => [...document.querySelectorAll('[aria-modal="true"]')].some(d => { if (d === fmenu) return false; const o = d.closest('.overlay'); return o ? o.classList.contains('on') && o.id !== 'palO' && o.id !== 'setO' : true; });
const settingsOn = () => !!(R.settingsOpen && R.settingsOpen());
addEventListener('keydown', e => {
  /* a word being composed (Chinese, Japanese): its Enter, arrows and Esc belong to the input method */
  if (e.isComposing || e.keyCode === 229) return;
  if (otherModal()) return;
  /* a keydown without a key (the webview's autofill sends one) */
  if (typeof e.key !== 'string') return;
  const k = e.key.toLowerCase(), mod = e.ctrlKey || e.metaKey;
  if (mod && k === 'k') { e.preventDefault(); if (palOpen) closePal(); else openPal(); return; }
  if (mod && e.key === ',') { e.preventDefault(); closeCtx(); if (palOpen) closePal(true); R.openSettings(); return; }
  if (mod && k === 'b' && !e.shiftKey && !typing(e) && !settingsOn() && !(md.doc && md.doc.kind === 'docx' && md.mode === 'edit')) { e.preventDefault(); if (!focus) setSideHidden(!sideHidden); return; }
  if (e.key === 'Escape') {
    if (!ctx.hidden) return closeCtx(true);
    if (R.settingsOpen()) return R.closeSettings();
    if (palOpen) return closePal();
    if (fmOpen) return closeFmenu();
    if (findOn()) return closeFind();
    if (view === 'store' && st.page === 'detail' && !typing(e)) return storeBack();
    if (view === 'home' && hmMode === 'folder' && !typing(e)) return homeMode('dash');
  }
  /* the palette and Settings keep the keys (Settings' own: Tab round it, Esc above) */
  if (palOpen || settingsOn()) return;
  if (mod && k === 'o') { e.preventDefault(); pickFile(); return; }
  if (mod && k === 'n') { e.preventDefault(); newDoc(); return; }
  if (e.key === 'F5' || (NATIVE && mod && k === 'r')) { e.preventDefault(); if (view === 'home' && hmMode === 'folder') exRefresh(); else if (view === 'md' && tr.root) treeFollow(md.doc && md.doc.node); return; }
  if (view === 'md' && md.doc) {
    if (mod && k === 'e') { e.preventDefault(); setMode(md.mode === 'read' ? 'edit' : 'read'); return; }
    if (mod && k === 'f') { e.preventDefault(); openFind(); return; }
    if (mod && k === 'p') { e.preventDefault(); if (md.doc.kind === 'pdf') R.pdf.print(); else if (md.doc.kind === 'model') saveModelPng(); else printDoc(); return; }
    if (mod && k === 's') { e.preventDefault(); saveDoc(); return; }
    if (mod && (k === '+' || k === '=' || k === '-' || k === '0') && (md.doc.kind === 'model' || md.doc.kind === 'gcode')) { e.preventDefault(); return; }
    if (mod && (k === '+' || k === '=')) { e.preventDefault(); zoomStep(1); return; }
    if (mod && k === '-') { e.preventDefault(); zoomStep(-1); return; }
    if (mod && k === '0') { e.preventDefault(); setZoom(1); return; }
    if (md.doc.kind === 'image' && (md.doc.node || md.doc.inZip) && !typing(e) && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) { e.preventDefault(); stepImage(e.key === 'ArrowLeft' ? -1 : 1); return; }
  }
  /* away from a document the webview's own Ctrl P (it printed the window itself) and Ctrl S are not StellarVisor's;
     Ctrl F goes to the search of the page you are on (the explorer's, the store's) or to the palette */
  if (mod && !e.altKey && (k === 'p' || k === 's')) { e.preventDefault(); return; }
  if (mod && !e.altKey && k === 'f') {
    e.preventDefault();
    const q = view === 'home' && hmMode === 'folder' ? exQ : view === 'store' && !sideHidden ? $('#stQ') : null;
    if (q) { q.focus(); q.select(); } else openPal();
    return;
  }
  if (view === 'home' && e.altKey && e.key === 'ArrowLeft') { e.preventDefault(); exBack(); return; }
  if (view === 'home' && e.altKey && e.key === 'ArrowRight') { e.preventDefault(); exFwd(); return; }
  if (view === 'home' && hmMode === 'folder' && e.key === 'Backspace' && !typing(e)) { e.preventDefault(); exUp(); }
});
addEventListener('mouseup', e => { if (view !== 'home' || palOpen || settingsOn() || otherModal()) return; if (e.button === 3) exBack(); if (e.button === 4) exFwd(); });

/* ================= boot ================= */
async function boot() {
  if (NATIVE) { try { await N.win.restore(); } catch { /* the default size */ } N.win.show(); N.win.keep(); }  /* the window appears where you left it, with the start screen already painted */
  const t0 = performance.now();  /* the start screen shows at least half a second, counted from here (not on top of the loading) */
  /* started with a file (a double click, Open with, or ?abrir=name in the preview): it opens in focus mode, only the
     document, and without the start sound (you came for the file, not for the app); the full app is one click away.
     Asked for at once, with the rest */
  const started = NATIVE ? Promise.resolve().then(() => window.__SR_OPEN || N.startup()).catch(() => null) : Promise.resolve(null);
  /* the installed viewers and your folders are read together, then every folder needed at the start at once */
  await Promise.all([commInstalled(), initPlaces().catch(e => toast(t("Couldn't read your folders"), { sub: errText(e), sound: 'error' }))]);
  const startDir = NATIVE ? (PLACES.find(p => p.key === 'documents') || PLACES.find(p => p.key === 'home') || { n: DRIVES[0] && DRIVES[0].n }).n : R.nodeByName('Documents');
  /* the folders only give Home's panel its counts: the start screen waits for them a moment at most (a big Downloads,
     or Documents kept in OneDrive, held it for seconds), and not at all for a file you opened; counts that come later
     are painted when they come */
  let painted = false;
  const lists = Promise.all([...new Set([startDir, ...(NATIVE ? PLACES.map(p => p.n) : [])].filter(Boolean))].map(n => loadDir(n).catch(() => { /* listed when visited */ })))
    .then(() => { if (painted) { paintPlaces(); paintPins(); } });
  ex.cur = startDir || fsNode({ path: '/', dir: true });
  let file = await started;
  await Promise.race([lists, new Promise(r => setTimeout(r, file ? 0 : 300))]);
  painted = true;
  /* the explorer is drawn when a folder is opened, the store's page when it is first shown (both hidden now) */
  /* whatever fails from here on (a part of Home that can't be drawn, a file that can't be opened) is said or left out,
     and the app still shows: the start screen stayed over everything for good */
  const tryIt = f => { try { f(); } catch (e) { console.error(e); } };
  [paintRecents, paintPlaces, paintDrives, paintPins, paintOpen, paintTree, paintCaps, paintSnav, paintStFoot, buildDock, paintRail, syncTools].forEach(tryIt);
  /* a version downloaded in the background installs now, on the start screen (js/update.js); the app comes back updated */
  if (!file && R.update) { let up = false; try { up = await R.update.atStart(); } catch (e) { console.error(e); } if (up) return; }
  try {
    if (typeof file === 'string' && file) { winFit = R.kindFor(file) === 'image' || R.kindFor(file) === 'video'; await openPath(file, { focus: true, instant: true }); }
    /* Settings > General > When the app opens: Where I left off (the last document you had, if it is still there) */
    else if (R.settings.startView === 'last') {
      let last = recents().find(r => r.n && !r.n.dir && R.kindFor(r.n.name));
      /* gone since (deleted, renamed, on a drive taken out): the app starts on Home, without an error about a file you
         removed yourself, and the file leaves the recent list as when it is clicked */
      if (last && NATIVE && last.n.real) { try { await N.stat(last.n.path); } catch (e) { if (/os error [23]\b/.test(errText(e))) { dropRecent(last.n.path); last = null; } } }
      if (last) await openNode(last.n, { instant: true, resume: true });
    }
    else if (!NATIVE) { const s = new URLSearchParams(location.search).get('abrir'), sn = s && R.nodeByName(s); if (sn) { file = s; openNode(sn, { focus: true, instant: true }); } }
  } catch (e) { console.error(e); toast(t("Couldn't open the file"), { sub: errText(e), sound: 'error' }); }
  await Promise.race([document.fonts.ready, new Promise(r => setTimeout(r, 1500))]);
  if (md.doc && md.mode === 'read' && (md.doc.kind === 'docx' || (md.paged && md.doc.kind === 'md'))) tryIt(() => renderDoc(false));  /* pages are measured with the real fonts */
  setTimeout(() => {
    const bootEl = $('#boot'); bootEl.classList.add('out'); setTimeout(() => bootEl.remove(), 500);
    R.warp.t = .7; setTimeout(() => { R.warp.t = 0; }, 320);
    if (!focus) {
      if (view === 'home') assemble($('#v-home'), 80, 70); else assemble(mdBody, 120, 26, '.pg:first-child .pg-in > *, .pg.cont > *, .pg.wide, .imgv, .pdfv');
      anim($('#side'), [{ opacity: 0, transform: 'translate3d(-16px,0,0)' }, { opacity: 1, transform: 'none' }], { d: 640, delay: 40, e: EASE.spring, clear: true });
    } else assemble(mdBody, 120, 26, '.pg:first-child .pg-in > *, .pg.cont > *, .pg.wide, .imgv, .pdfv');
    setTimeout(() => $$('#drives .bar>span').forEach(s => s.style.setProperty('--v', s.dataset.v)), 520);
    layoutInds(true); R.placeToasts();
    /* the start sound: once per version, the first time it opens after an update (opening one photo after another
       stays quiet) */
    let heard = null; try { heard = localStorage.getItem('sr.startSound'); } catch { heard = null; }
    if (heard !== R.VERSION) { sound('app_start'); try { localStorage.setItem('sr.startSound', R.VERSION); } catch { /* next time */ } }
    part('update', 'boot');  /* its own updates: the first check 3.5 s from now, then every 6 hours */
    requestAnimationFrame(() => R.sound.preload(['click', 'hover', 'hover_soft', 'navigate', 'navigate_swoosh_1', 'tab_switch', 'panel_open', 'panel_close', 'toast', 'success', 'toggle_on', 'toggle_off', 'palette_open', 'key_type', 'focus_move', 'dropdown']));
  }, Math.max(0, 500 - (performance.now() - t0)));
}
/* the start runs once the whole page has been read, every script before it run (or failed to load: the parts that need
   one are left out, above). Whatever stops it, the start screen goes and the window shows: it stayed over everything */
const start = () => boot().catch(e => {
  console.error(e);
  const b = $('#boot'); if (b) b.remove();
  if (NATIVE) { try { N.win.show(); } catch { /* shown by the system */ } }
});
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true }); else start();
})();
