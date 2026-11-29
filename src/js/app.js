/* StellarReader · the shell. One frame on every screen: the left panel (#side), the content on the right (#views), the
   dock below. Views: Home (the explorer), the module store, the Markdown reader. Focus mode: the window a file opens in
   from the system (right click > Open with StellarReader): only the document and a minimal rail.
   Preview build: the disk and the downloads are simulated; in the app they are Rust commands behind the same functions. */
'use strict';
(() => {
const { $, $$, esc, ic, fic, anim, assemble, EASE, sound, toast } = R;
const norm = s => String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const PLANET = '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M1.8 12.6A10.2 3 0 0 1 22.2 12.6" transform="rotate(-20 12 12.6)" style="stroke:var(--brand2)" stroke-opacity=".55" stroke-width="1.6"/><circle cx="12" cy="12.6" r="5.2" style="fill:var(--brand)"/><path d="M22.2 12.6A10.2 3 0 0 1 1.8 12.6" transform="rotate(-20 12 12.6)" style="stroke:var(--brand2)" stroke-width="1.6"/><circle cx="19.6" cy="4.4" r="1.5" style="fill:var(--brand2)"/></svg>';

/* ---------- what is installed ---------- */
const inst = new Set(R.load('sr.inst', ['md', 'json']));
const langs = new Set(R.load('sr.langs', []));
const persist = () => { R.save('sr.inst', [...inst]); R.save('sr.langs', [...langs]); };
const prog = new Map();  /* module id -> { v, cancel } while it downloads */
const totalMB = () => R.MODS.filter(m => inst.has(m.id)).reduce((s, m) => s + m.size, 0) + [...langs].reduce((s, id) => s + ((R.LANGS.find(l => l[0] === id) || [])[3] || 0), 0);

/* ---------- static icons ---------- */
$('#openBtn').innerHTML = `${ic('open')}Abrir archivo…`;
$('#newBtn').innerHTML = `${ic('plus')}Nuevo documento`;
$('#exBack').innerHTML = ic('back'); $('#exFwd').innerHTML = ic('fwd'); $('#exUp').innerHTML = ic('up');
$('#exFind').insertAdjacentHTML('afterbegin', ic('search'));
$('#stQ').parentElement.insertAdjacentHTML('afterbegin', ic('search'));
$('#exView').insertAdjacentHTML('beforeend', `<button data-v="grid" aria-label="Cuadrícula" title="Cuadrícula">${ic('grid')}</button><button data-v="list" aria-label="Lista" title="Lista">${ic('list')}</button>`);
$('#mdFocusBtn').innerHTML = ic('expand'); $('#mdClose').innerHTML = ic('x');
$('#dropIc').innerHTML = ic('down');
const paintSound = () => { $('#sndBtn').innerHTML = ic(R.settings.sounds ? 'soundOn' : 'soundOff'); $('#sndBtn').title = R.settings.sounds ? 'Silenciar sonidos' : 'Activar sonidos'; };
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
const layoutInds = instant => $$('.view.is-on .seg, .fmenu .seg').forEach(b => placeInd(b, instant));
function setOn(box, btn) { $$(':scope > button', box).forEach(b => b.classList.toggle('on', b === btn)); placeInd(box); }
addEventListener('resize', () => { layoutInds(true); markSnav(true); });

/* ================= views ================= */
let view = 'home', navTok = 0;
const enter = {};
function go(name, o = {}) {
  if (name === view) { enter[name] && enter[name](); return; }
  if (palOpen) closePal(true); closeCtx();
  const from = $(`#v-${view}`), to = $(`#v-${name}`), fromName = view, tok = ++navTok;
  view = name; paintDock(); setSide(name === 'store' ? 'store' : 'files', o.instant);
  if (o.instant) {
    from.classList.remove('is-on'); to.classList.add('is-on');
    requestAnimationFrame(() => { layoutInds(true); enter[name] && enter[name](); });
    return;
  }
  if (!o.silent) sound('navigate');
  to.getAnimations().forEach(a => a.cancel()); to.classList.add('is-on'); from.style.pointerEvents = 'none';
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
  out.finished.then(() => {
    from.style.pointerEvents = '';
    if (tok === navTok && view !== fromName) { from.classList.remove('is-on'); from.getAnimations().forEach(a => a.cancel()); }
  }, () => {});
  requestAnimationFrame(() => { layoutInds(true); enter[name] && enter[name](); });
}
$('#brand').addEventListener('click', () => go('home'));

/* ---------- the left panel follows the view: files (Home, documents) or the store's sections ---------- */
let sidePane = 'files';
function setSide(p, instant) {
  if (p === sidePane) return; sidePane = p;
  const show = $(p === 'store' ? '#sideStore' : '#sideFiles'), hide = $(p === 'store' ? '#sideFiles' : '#sideStore');
  if (instant) { hide.hidden = true; show.hidden = false; if (p === 'store') markSnav(true); return; }
  anim(hide, [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translate3d(-10px,0,0)' }], { d: 150, e: EASE.io }).finished.then(() => {
    if (sidePane !== p) return;
    hide.hidden = true; hide.getAnimations().forEach(a => a.cancel()); show.hidden = false;
    if (p === 'store') markSnav(true);
    assemble(show, 0, 26, p === 'store' ? '.sp-head, .snav > button, .sp-foot' : '.sp-sec h5, .sp-list > *');
  }, () => {});
}

/* ================= dock ================= */
const dock = $('#dock');
const dk = { mx: null, idle: false, v: [] };
function buildDock(added) {
  const items = [{ go: 'home', ic: 'home', t: 'Inicio' }, { go: 'store', ic: 'store', t: 'Módulos' }, 'sep',
    ...R.MODS.filter(m => inst.has(m.id)).map(m => ({ mod: m.id, ic: m.ic, t: m.name }))];
  dock.innerHTML = items.map(it => it === 'sep' ? '<span class="sep"></span>'
    : `<button class="dk" ${it.go ? `data-go="${it.go}"` : `data-mod="${it.mod}"`} aria-label="${esc(it.t)}">${ic(it.ic)}<span class="tip">${esc(it.t)}</span></button>`).join('') + '<i class="dot"></i>';
  paintDock();
  if (added) { const el = $(`.dk[data-mod="${added}"]`, dock); if (el) anim(el, [{ opacity: 0, transform: 'scale(.2)' }, { opacity: 1, transform: 'scale(1)' }], { d: 620, e: EASE.spring, clear: true }); }
  R.placeToasts(); dk.idle = false; dk.v = [];
}
function paintDock() {
  const k = view === 'md' ? 'md' : view;
  $$('.dk', dock).forEach(b => b.classList.toggle('on', (b.dataset.go || b.dataset.mod) === k));
  dk.idle = false;
}
dock.addEventListener('click', e => {
  const b = e.target.closest('.dk'); if (!b) return;
  if (b.dataset.go) return go(b.dataset.go);
  openModule(b.dataset.mod);
});
/* magnification (as StellarHub's): transform only, each icon keeps its 52 px layout box */
dock.addEventListener('pointermove', e => { dk.mx = e.clientX; dk.idle = false; }, { passive: true });
dock.addEventListener('pointerleave', () => { dk.mx = null; dk.idle = false; });
R.tickers.add(dt => {
  if (dk.idle) return;
  const els = $$(':scope > .dk, :scope > .sep', dock), r = dock.getBoundingClientRect(), a = 1 - Math.exp(-dt * 16);
  let E = 0, maxV = 1, still = true; const ext = [];
  els.forEach((el, i) => {
    const isDk = el.classList.contains('dk'), c = r.left + el.offsetLeft + el.offsetWidth / 2;
    const t = isDk && dk.mx != null ? 1 + .38 * Math.exp(-(((c - dk.mx) / 64) ** 2)) : 1;
    const v = dk.v[i] = (dk.v[i] ?? 1) + (t - (dk.v[i] ?? 1)) * a;
    if (Math.abs(v - t) > .001) still = false;
    ext[i] = isDk ? 52 * (v - 1) : 0; E += ext[i]; maxV = Math.max(maxV, v);
  });
  let acc = 0;
  els.forEach((el, i) => { el.style.setProperty('--dv', dk.v[i].toFixed(4)); el.style.setProperty('--dx', (acc + ext[i] / 2 - E / 2).toFixed(2)); acc += ext[i]; });
  dock.style.setProperty('--dkw', E.toFixed(2)); dock.style.setProperty('--dkh', (52 * (maxV - 1)).toFixed(2));
  const on = $('.dk.on', dock), dot = $('.dot', dock);
  if (on && dot) { dot.style.transform = `translateX(${on.offsetLeft + on.offsetWidth / 2 - 9 + (+on.style.getPropertyValue('--dx') || 0)}px)`; dot.style.opacity = 1; }
  else if (dot) dot.style.opacity = 0;
  if (still && dk.mx == null) dk.idle = true;
});

/* ================= file icons ================= */
const THUMB = {
  'Atardecer en la playa.jpg': 'linear-gradient(180deg,#26305c,#ff8d6e 58%,#ffcf9a 70%,#1b2b48 71%,#2f5a86)',
  'Nebulosa.png': 'radial-gradient(circle at 35% 40%,rgba(255,122,102,.9) 0,transparent 42%),radial-gradient(circle at 70% 62%,rgba(158,214,255,.85) 0,transparent 46%),#0b1222',
  'Montañas.heic': 'linear-gradient(160deg,#b8d8f2,#6c8fb4 46%,#2c3f5c 47%,#1a2638)',
  'Retrato.webp': 'radial-gradient(circle at 50% 40%,#e9b49a 0 17%,transparent 18%),radial-gradient(ellipse at 50% 104%,#3d5a80 0 42%,transparent 43%),linear-gradient(#cfd8e3,#9aaabd)',
  'Ciudad de noche.jpg': 'linear-gradient(180deg,#0b1430,#1d2b55 62%,#f4c26b 63%,#0b1222 66%,#141d36)',
  'captura-2026-11-28.png': 'linear-gradient(180deg,#18233d 0 18%,#0b1222 18%),linear-gradient(90deg,#9ed6ff 0 30%,transparent 30%)',
};
/* big: the explorer's grid (photos show a thumbnail, as the disk would give one) */
function iconOf(n, cls = '') {
  if (n.dir) return n.ic === 'drive' ? `<span class="drv">${ic('drive')}</span>` : fic(R.fileIcon(n.name, true), cls);
  const m = R.modFor(n.name);
  if (cls === 'xl' && m && m.id === 'img' && R.ext(n.name) !== 'svg') return `<span class="thumb" style="--g:${THUMB[n.name] || 'linear-gradient(135deg,#18233d,#2f5a86)'}"></span>`;
  return fic(R.fileIcon(n.name), cls);
}
const needs = n => { if (!n || n.dir) return null; const m = R.modFor(n.name); return m && !inst.has(m.id) ? m : null; };
const appIcon = (m, size = 'md') => `<span class="appic a-${size}" style="--tone:${R.TONE[m.tone]}">${ic(m.ic)}</span>`;
const pathText = n => n ? R.pathOf(n).slice(1, -1).map(x => x.name).join(' › ') : '';

/* ================= the left panel: files ================= */
const FAV = ['Escritorio', 'Documentos', 'Descargas', 'Imágenes'];
const DRIVE_D = R.nodeByName('Datos (D:)');
function paintRecents() {
  $('#recents').innerHTML = R.RECENT.slice(0, 5).map(([name, when]) => {
    const n = R.nodeByName(name), m = needs(n), on = md.doc && md.doc.node === n && view === 'md';
    return `<button class="si${on ? ' on' : ''}" data-id="${n.id}" title="${esc(name)}">${iconOf(n)}<span class="si-t"><b>${esc(name)}</b><small>${esc(n.parent.name)} · ${esc(when)}</small></span>${m ? `<span class="need-i" title="Necesita el módulo ${esc(m.name)}">${ic('down')}</span>` : ''}</button>`;
  }).join('');
}
function paintPlaces() {
  $('#places').innerHTML = FAV.map(nm => { const n = R.nodeByName(nm); return `<button class="si" data-id="${n.id}">${iconOf(n)}<span class="si-t"><b>${esc(nm)}</b></span><span class="cnt">${n.children.length}</span></button>`; }).join('');
  $('#drives').innerHTML = [[R.TREE, 'Disco local (C:)', '412 GB libres de 1 TB', .59, ''], [DRIVE_D, 'Datos (D:)', '1,2 TB libres de 2 TB', .4, 'acc']]
    .map(([n, t, s, v, c]) => `<button class="si drv-i" data-id="${n.id}">${ic('drive')}<span class="si-t"><b>${t}</b><small>${s}</small><i class="bar ${c}"><span data-v="${v}"></span></i></span></button>`).join('');
}
function sideOn() {
  const top = R.pathOf(ex.cur)[1];
  const act = view !== 'home' || ex.q ? -1 : !top ? R.TREE.id : top === DRIVE_D ? DRIVE_D.id : FAV.includes(top.name) ? top.id : R.TREE.id;
  $$('#places .si, #drives .si').forEach(b => b.classList.toggle('on', +b.dataset.id === act));
}
$('#sideFiles').addEventListener('click', e => {
  const b = e.target.closest('.si'); if (!b) return;
  const n = R.nodeById(b.dataset.id);
  if (n.dir) { if (view !== 'home') go('home'); exGo(n); } else openNode(n);
});
$('#sideFiles').addEventListener('contextmenu', e => { const b = e.target.closest('.si'); if (!b) return; const n = R.nodeById(b.dataset.id); if (n.dir) return; e.preventDefault(); openCtx(e.clientX, e.clientY, n); });

/* ================= Home ================= */
const hr = new Date().getHours();
$('#hello').textContent = hr < 6 ? 'Buenas noches' : hr < 12 ? 'Buenos días' : hr < 20 ? 'Buenas tardes' : 'Buenas noches';
function paintCaps() {
  const mine = R.MODS.filter(m => inst.has(m.id));
  $('#caps').innerHTML = `<span class="caps-l">Puedes abrir</span>${mine.slice(0, 4).map(m => `<span class="chip" style="--tone:${R.TONE[m.tone]}"><i></i>${m.name}</span>`).join('')}${mine.length > 4 ? `<span class="chip">+${mine.length - 4}</span>` : ''}<button class="chip more" data-act="store">${ic('plus')}Más formatos</button>`;
}
const ex = { cur: R.nodeByName('Documentos'), back: [], fwd: [], view: R.load('sr.exView', 'grid'), q: '' };
const grid = $('#exGrid'), exQ = $('#exQ');
function exItems() {
  if (ex.q) { const q = norm(ex.q); return R.nodes.filter(n => n !== R.TREE && norm(n.name).includes(q)).slice(0, 80); }
  return [...ex.cur.children].sort((a, b) => (b.dir - a.dir) || a.name.localeCompare(b.name, 'es'));
}
function card(n) {
  const m = n.dir ? null : R.modFor(n.name), need = needs(n), none = !n.dir && !m;
  const meta = ex.q ? (n.parent ? n.parent.name : '') : n.dir ? `${n.children.length} elementos` : `${n.size} · ${n.ago}`;
  const kind = n.dir ? (n.ic === 'drive' ? 'Disco' : 'Carpeta') : m ? m.kind : 'Programa';
  return `<button class="fi${need ? ' need' : ''}${none ? ' none' : ''}" data-id="${n.id}" title="${esc(n.name)}${need ? ` · necesita el módulo ${esc(need.name)}` : ''}">
    <span class="tw">${iconOf(n, 'xl')}${need ? `<em class="nb-dl">${ic('down')}</em>` : ''}</span><b>${esc(n.name)}</b><em class="ty">${esc(kind)}</em><span class="mt">${esc(meta)}</span></button>`;
}
function renderEx(animate) {
  const items = exItems();
  grid.classList.toggle('list', ex.view === 'list');
  grid.innerHTML = items.length ? items.map(card).join('')
    : `<div class="es es-sm"><b>Nada por aquí</b><p>${ex.q ? `Ningún archivo se llama “${esc(ex.q)}”.` : 'Esta carpeta está vacía.'}</p></div>`;
  grid.scrollTop = 0;
  if (animate) assemble(grid, 0, 14, '.fi');
  $('#exBack').disabled = !ex.back.length; $('#exFwd').disabled = !ex.fwd.length; $('#exUp').disabled = !ex.cur.parent || !!ex.q;
  const path = R.pathOf(ex.cur);
  $('#crumbs').innerHTML = ex.q ? `<span class="crumb q">${items.length} resultados en todo el equipo</span>`
    : path.map((n, i) => `${i ? ic('chev', 'sepc') : ''}<button class="crumb" data-id="${n.id}">${i ? iconOf(n) : ic('desk')}${esc(n.name)}</button>`).join('');
  sideOn();
  $$(':scope > button', $('#exView')).forEach(b => b.classList.toggle('on', b.dataset.v === ex.view));
  placeInd($('#exView'), !animate);
}
function exGo(n, push = true) {
  if (!n || !n.dir) return;
  if (push && n !== ex.cur) { ex.back.push(ex.cur); ex.fwd.length = 0; }
  ex.cur = n; ex.q = ''; exQ.value = ''; renderEx(true);
}
grid.addEventListener('click', e => { const b = e.target.closest('.fi'); if (!b) return; const n = R.nodeById(b.dataset.id); n.dir ? exGo(n) : openNode(n); });
grid.addEventListener('contextmenu', e => {
  const b = e.target.closest('.fi'); if (!b) return; e.preventDefault();
  $$('.fi.sel', grid).forEach(x => x.classList.remove('sel')); b.classList.add('sel');
  openCtx(e.clientX, e.clientY, R.nodeById(b.dataset.id));
});
$('#crumbs').addEventListener('click', e => { const b = e.target.closest('.crumb[data-id]'); if (b) exGo(R.nodeById(b.dataset.id)); });
const exBack = () => { if (!ex.back.length) return; ex.fwd.push(ex.cur); ex.cur = ex.back.pop(); ex.q = ''; exQ.value = ''; renderEx(true); };
const exFwd = () => { if (!ex.fwd.length) return; ex.back.push(ex.cur); ex.cur = ex.fwd.pop(); ex.q = ''; exQ.value = ''; renderEx(true); };
const exUp = () => { if (ex.cur.parent && !ex.q) exGo(ex.cur.parent); };
$('#exBack').addEventListener('click', exBack); $('#exFwd').addEventListener('click', exFwd); $('#exUp').addEventListener('click', exUp);
let qT = 0;
exQ.addEventListener('input', () => { clearTimeout(qT); qT = setTimeout(() => { ex.q = exQ.value.trim(); renderEx(false); }, 60); });
exQ.addEventListener('keydown', e => { if (e.key === 'Escape' && exQ.value) { e.stopPropagation(); exQ.value = ''; ex.q = ''; renderEx(true); } });
$('#exView').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b || b.dataset.v === ex.view) return;
  ex.view = b.dataset.v; R.save('sr.exView', ex.view); sound('tab_switch'); setOn($('#exView'), b); renderEx(true);
});
enter.home = () => { sideOn(); paintRecents(); };

/* ---------- opening things ---------- */
const previewOnly = m => toast(`El módulo ${m.name} está instalado`, { sub: 'En esta vista previa solo está construido el lector de Markdown. Este es de los siguientes.' });
function openModule(id) {
  const m = R.modById(id);
  if (id === 'md') return md.doc ? go('md') : openNode(R.nodeByName('Bienvenida.md'));
  previewOnly(m);
}
function openNode(n, o = {}) {
  if (!n) return;
  if (n.dir) { if (view !== 'home') go('home'); exGo(n); return; }
  if (n.file) return openReal(n.file, o);
  const m = R.modFor(n.name);
  if (!m) { toast(`No hay un módulo para archivos .${R.ext(n.name)}`, { sub: 'Los programas se abren con el sistema, no con StellarReader.', sound: 'unavailable' }); return; }
  if (!inst.has(m.id)) { openDetail(m, { file: n }); return; }
  if (m.id === 'md') { openMd({ name: n.name, node: n, src: n.src ?? R.docFor(n.name) }, o); return; }
  if (m.id === 'code') {
    const e = R.ext(n.name), L = R.LANGS.find(l => l[4].includes(e));
    if (L && !langs.has(L[0])) { toast(`Falta el lenguaje ${L[1]}`, { sub: `El editor está instalado; los colores de ${L[1]} pesan ${R.mb(L[3])}.`, action: 'Activar', onAction: () => { langs.add(L[0]); persist(); sound('toggle_on'); refreshAll(); } }); return; }
  }
  previewOnly(m);
}

/* ================= the store ================= */
const st = { page: 'discover', nav: 'discover', mod: null, file: null, back: null, q: '', slide: 0 };
const stPage = $('#stPage'), stScroll = $('#stScroll'), snav = $('#snav');
const SNAV = [['discover', 'Descubrir', 'compass'], ['cat:docs', 'Documentos', 'doc'], ['cat:media', 'Imágenes y medios', 'img'], ['cat:data', 'Datos', 'sheet'], ['cat:code', 'Código', 'code'],
  'sep', ['mine', 'Tus módulos', 'apps'], ['updates', 'Actualizaciones', 'refresh']];
const PAGE_NAME = { discover: 'Descubrir', 'cat:docs': 'Documentos', 'cat:media': 'Imágenes y medios', 'cat:data': 'Datos', 'cat:code': 'Código', mine: 'Tus módulos', updates: 'Actualizaciones', search: 'Resultados', home: 'Inicio', md: 'Documento' };
function paintSnav() {
  snav.innerHTML = '<i class="ind"></i>' + SNAV.map(it => it === 'sep' ? '<span class="sn-sep"></span>'
    : `<button data-sp="${it[0]}">${ic(it[2])}<span>${it[1]}</span>${it[0] === 'mine' ? `<em class="bd">${inst.size}</em>` : ''}</button>`).join('');
  markSnav(true);
}
function markSnav(instant) {
  const key = st.q ? null : st.nav;
  $$('button', snav).forEach(b => b.classList.toggle('on', b.dataset.sp === key));
  const on = $('button.on', snav), ind = $('.ind', snav); if (!ind) return;
  if (!on || !on.offsetHeight) { ind.style.opacity = 0; return; }
  if (instant) ind.style.transition = 'none';
  ind.style.opacity = 1; ind.style.height = `${on.offsetHeight}px`; ind.style.transform = `translateY(${on.offsetTop}px)`;
  if (instant) { void ind.offsetWidth; ind.style.transition = ''; }
}
function paintStFoot() {
  const n = inst.size, mb = totalMB();
  $('#stFoot').innerHTML = `<b>${n} ${n === 1 ? 'módulo' : 'módulos'} · ${R.mb(mb)}</b><i class="bar"><span style="--v:${Math.min(1, mb / 20).toFixed(3)}"></span></i><span>Todo funciona sin conexión</span>`;
}
snav.addEventListener('click', e => { const b = e.target.closest('button[data-sp]'); if (!b) return; $('#stQ').value = ''; st.q = ''; storeShow(b.dataset.sp); });
let sqT = 0;
$('#stQ').addEventListener('input', () => { clearTimeout(sqT); sqT = setTimeout(() => { st.q = $('#stQ').value.trim(); st.q ? storeShow('search', { quick: true }) : storeShow(st.nav, { quick: true }); }, 80); });

/* the get button: Obtener, a ring with a stop square while it downloads, then Abrir */
function getBtn(m, size = '') {
  const p = prog.get(m.id);
  if (p) return `<button class="get ring ${size}" data-stop="${m.id}" aria-label="Detener la instalación de ${esc(m.name)}" title="Detener" style="--p:${p.v.toFixed(3)}"><svg viewBox="0 0 36 36"><circle class="tr" cx="18" cy="18" r="15"/><circle class="arc" cx="18" cy="18" r="15" pathLength="100"/></svg><i></i></button>`;
  if (inst.has(m.id)) return `<button class="get open ${size}" data-openmod="${m.id}">Abrir</button>`;
  return `<button class="get ${size}" data-get="${m.id}">Obtener</button>`;
}
const gb = (m, size = '') => `<span class="gb" data-m="${m.id}" data-size="${size}">${getBtn(m, size)}</span>`;
const winMock = kind => `<div class="sh-win"><div class="sh-bar"><i></i><i></i><i></i></div><div class="sh-body">${R.mock(kind)}</div></div>`;
const appCard = m => `<div class="acard" data-detail="${m.id}" role="button" tabindex="0">${appIcon(m, 'lg')}<b>${m.name}</b><small>${R.CAT[m.cat].t}</small>${gb(m)}</div>`;
const appRow = (m, extra = '') => `<div class="arow" data-asm data-detail="${m.id}" role="button" tabindex="0">${appIcon(m, 'md')}<span class="ar-t"><b>${m.name}</b><small>${m.blurb}</small><span class="ar-ext">${m.ext.slice(0, 5).map(e => '.' + e).join('  ')}${m.ext.length > 5 ? '  …' : ''}</span></span>${extra}${gb(m)}</div>`;
function shelf(s) {
  return `<section data-asm><div class="s-head"><div><h2>${s.t}</h2><p>${s.p}</p></div><div class="s-nav"><button class="nb" data-shelf="-1" aria-label="Anteriores">${ic('back')}</button><button class="nb" data-shelf="1" aria-label="Siguientes">${ic('fwd')}</button></div></div>
    <div class="shelf">${s.ids.map(id => appCard(R.modById(id))).join('')}</div></section>`;
}
function pgDiscover() {
  const today = new Date().toLocaleDateString('es', { weekday: 'long', day: 'numeric', month: 'long' });
  const hero = `<div class="hero-c" data-asm>${R.HERO.map((h, i) => { const m = R.modById(h.mod);
    return `<div class="hs${i === st.slide ? ' on' : ''}" style="--tone:${R.TONE[m.tone]}"><div class="hs-t"><span class="chip acc">${h.eyebrow}</span><h2>${h.title}</h2><p>${h.sub}</p>
      <div class="hs-app">${appIcon(m, 'sm')}<span><b>${m.name}</b><small>${R.CAT[m.cat].t}</small></span>${gb(m)}<button class="lnk" data-detail="${m.id}">Ver más</button></div></div>
      <div class="hs-art">${winMock(h.shot)}</div></div>`; }).join('')}
    <div class="hc-dots">${R.HERO.map((_, i) => `<button data-slide="${i}" class="${i === st.slide ? 'on' : ''}" aria-label="Destacado ${i + 1}"><i></i></button>`).join('')}</div></div>`;
  const chart = `<section data-asm><div class="s-head"><div><h2>Populares</h2><p>Por donde empieza casi todo el mundo</p></div></div>
    <div class="chart">${R.TOP.map((id, i) => { const m = R.modById(id); return `<div class="crow" data-detail="${id}" role="button" tabindex="0"><span class="rk">${i + 1}</span>${appIcon(m, 'sm')}<span class="cr-t"><b>${m.name}</b><small>${m.blurb}</small></span>${gb(m)}</div>`; }).join('')}</div></section>`;
  const editorial = `<section class="edit-card" data-asm data-detail="code"><div><span class="chip acc">${ic('code')}Para quien programa</span><h2>16 lenguajes, un solo editor</h2>
    <p>Activa Python, Rust, TypeScript o Go como si fueran interruptores. Cada uno trae sus colores y su gramática, y pesa menos que una foto.</p><button class="btn pri" data-detail="code">Ver el módulo Código</button></div>
    <div class="ec-art">${R.LANGS.slice(0, 12).map((l, i) => `<span class="lgi" style="--i:${i}" title="${esc(l[1])}">${fic(R.fileIcon('x.' + l[4][0]))}</span>`).join('')}</div></section>`;
  return `<div class="st-head" data-asm><div><div class="eyebrow"><i></i>${today[0].toUpperCase() + today.slice(1)}</div><h1>Descubrir</h1></div></div>
    ${hero}${shelf(R.SHELVES[0])}${chart}${editorial}${shelf(R.SHELVES[1])}${shelf(R.SHELVES[2])}`;
}
function pgCat(c) {
  const C = R.CAT[c], list = R.MODS.filter(m => m.cat === c);
  return `<div class="st-head" data-asm><div><div class="eyebrow"><i></i>${list.length} módulos</div><h1>${C.t}</h1><p>${C.p}</p></div></div><div class="rows2">${list.map(m => appRow(m)).join('')}</div>`;
}
function pgMine() {
  const list = R.MODS.filter(m => inst.has(m.id));
  return `<div class="st-head" data-asm><div><h1>Tus módulos</h1><p>${list.length} instalados · ${R.mb(totalMB())} en este equipo. Puedes quitarlos cuando quieras.</p></div></div>
    ${list.length ? `<div class="rows2 one">${list.map(m => appRow(m, `<button class="iconbtn" data-uninst="${m.id}" title="Desinstalar" aria-label="Desinstalar ${esc(m.name)}">${ic('trash')}</button>`)).join('')}</div>`
      : '<div class="es" data-asm><b>Nada instalado todavía</b><p>Los módulos que instales aparecen aquí.</p></div>'}`;
}
function pgUpdates() {
  const list = R.MODS.filter(m => inst.has(m.id));
  return `<div class="st-head" data-asm><div><h1>Actualizaciones</h1><p>Los módulos se actualizan solos en segundo plano; aquí puedes comprobarlo cuando quieras.</p></div><button class="btn sec" data-act="updates">${ic('refresh')}Buscar ahora</button></div>
    <div class="upd-ok" data-asm><span class="uo-ic">${ic('check')}</span><span><b>Todo al día</b><small>${list.length} ${list.length === 1 ? 'módulo tiene' : 'módulos tienen'} la última versión.</small></span></div>
    <div class="s-head" data-asm><div><h2>Notas de versión</h2></div></div><div class="rows2 one">${list.map(m => `<div class="arow" data-asm data-detail="${m.id}" role="button" tabindex="0">${appIcon(m, 'sm')}<span class="ar-t"><b>${m.name} ${m.ver}</b><small>Primera versión del módulo.</small></span></div>`).join('')}</div>`;
}
function pgSearch() {
  const q = norm(st.q), list = R.MODS.filter(m => norm(`${m.name} ${m.blurb} ${m.kind} ${m.ext.join(' ')} ${R.CAT[m.cat].t}`).includes(q));
  return `<div class="st-head" data-asm><div><h1>“${esc(st.q)}”</h1><p>${list.length === 1 ? '1 módulo' : `${list.length} módulos`}</p></div></div>
    ${list.length ? `<div class="rows2">${list.map(m => appRow(m)).join('')}</div>` : '<div class="es" data-asm><b>Sin resultados</b><p>Prueba con un formato, como pdf o csv.</p></div>'}`;
}
function pgDetail(m) {
  const has = inst.has(m.id), f = st.file, C = R.CAT[m.cat];
  const related = R.MODS.filter(x => x.cat === m.cat && x !== m).slice(0, 6);
  return `<button class="st-back" data-back>${ic('back')}${PAGE_NAME[st.back] || 'Descubrir'}</button>
    ${f ? `<div class="dt-need${has ? ' ok' : ''}" data-asm>${iconOf(f)}<span><b>${esc(f.name)}</b><small>${has ? 'Listo: ya puedes abrir este archivo.' : `Para abrir este archivo necesitas el módulo ${m.name}.`}</small></span>${has ? `<button class="btn pri sm" data-openfile>Abrir archivo</button>` : ''}</div>` : ''}
    <div class="dt-head" data-asm>${appIcon(m, 'xl')}<div class="dt-t"><h1>${m.name}</h1><p>${m.blurb}</p><div class="by">${ic('shield')}Stellar · firmado y verificado</div>
      <div class="dt-acts">${gb(m, 'lg')}<small>${has ? `Versión ${m.ver} instalada` : `${R.mb(m.size)}${m.langs ? ' + lenguajes' : ''} · gratis`}</small></div></div></div>
    <div class="dt-strip" data-asm>
      <div><span>Tamaño</span><b>${R.mb(m.size).replace(' ', '\u00a0')}</b><small>${m.langs ? '+ lenguajes' : 'en disco'}</small></div>
      <div><span>Formatos</span><b>${m.ext.length}</b><small>${m.ext.slice(0, 3).map(e => '.' + e).join(' ')}</small></div>
      <div><span>Categoría</span>${ic(C.ic)}<small>${C.t}</small></div>
      <div><span>Versión</span><b>${m.ver}</b><small>Primera versión</small></div>
      <div><span>Conexión</span>${ic('offline')}<small>No hace falta</small></div>
      <div><span>Desarrollador</span>${ic('shield')}<small>Stellar</small></div>
    </div>
    <section class="dt-sec" data-asm><h3>Vista previa</h3><div class="shots">${m.shots.map(([cap, kind]) => `<figure class="shot" style="--tone:${R.TONE[m.tone]}"><figcaption>${cap}</figcaption>${winMock(kind)}</figure>`).join('')}</div></section>
    <section class="dt-sec dt-cols" data-asm><div><p class="lead">${m.long}</p><div class="feats">${m.feats.map(x => `<div>${ic('check')}<span>${x}</span></div>`).join('')}</div></div>
      <div class="dt-new"><h4>Novedades</h4><small>Versión ${m.ver}</small><p>Primera versión del módulo, con todo lo de la lista.</p></div></section>
    ${m.langs ? langsHTML() : ''}
    <section class="dt-sec" data-asm><h3>Formatos que abre<em>${m.ext.length}</em></h3><div class="fmts">${m.ext.map(e => `<span class="fmt">${fic(R.fileIcon('x.' + e))}.${e}</span>`).join('')}</div></section>
    <section class="dt-sec" data-asm><h3>Información</h3><dl class="info">
      <div><dt>Desarrollador</dt><dd>Stellar</dd></div><div><dt>Tamaño</dt><dd>${R.mb(m.size)}</dd></div><div><dt>Categoría</dt><dd>${C.t}</dd></div>
      <div><dt>Compatible con</dt><dd>Windows, macOS y Linux</dd></div><div><dt>Firma</dt><dd>ed25519, verificada al instalar</dd></div><div><dt>Precio</dt><dd>Gratis</dd></div></dl>
      ${has ? `<div class="dt-foot"><button class="btn ghost bad-t" data-uninst="${m.id}">${ic('trash')}Desinstalar ${esc(m.name)}</button></div>` : ''}</section>
    ${related.length ? `<section data-asm><div class="s-head"><div><h2>También en ${C.t}</h2></div></div><div class="shelf">${related.map(appCard).join('')}</div></section>` : ''}`;
}
function langsHTML() {
  const base = inst.has('code');
  return `<section class="dt-sec" data-asm><h3>Lenguajes<em id="lgCount">${langs.size} de ${R.LANGS.length} activos</em></h3>
    <p class="hint">${base ? 'Cada lenguaje trae sus colores y su gramática. Actívalos o desactívalos cuando quieras.' : 'Instala primero el editor; después activa los lenguajes que uses.'}</p>
    <div class="lgs${base ? '' : ' off'}">${R.LANGS.map(([id, n, , s, ex2]) => `<div class="lg">${fic(R.fileIcon('x.' + ex2[0]))}<span class="lg-t"><b>${n}</b><small>${R.mb(s)}</small></span><button class="toggle${langs.has(id) ? ' on' : ''}" role="switch" aria-checked="${langs.has(id)}" aria-label="${esc(n)}" data-tl="${id}"${base ? '' : ' tabindex="-1"'}><i></i></button></div>`).join('')}</div></section>`;
}
/* show a store page: from another view the page is filled first and the view change animates it; inside the store the
   old page fades and the new one assembles */
function storeShow(page, o = {}) {
  if (page === 'detail') { st.mod = o.mod; st.file = o.file || null; if (o.back) st.back = o.back; }
  else if (page !== 'search') { st.nav = page; st.file = null; }
  st.page = page;
  const html = page === 'discover' ? pgDiscover() : page.startsWith('cat:') ? pgCat(page.slice(4)) : page === 'mine' ? pgMine()
    : page === 'updates' ? pgUpdates() : page === 'search' ? pgSearch() : pgDetail(st.mod);
  const fill = () => { stPage.innerHTML = html; if (!o.keepScroll) stScroll.scrollTop = 0; heroTimer(); };
  markSnav();
  if (o.instant) { const y = stScroll.scrollTop; fill(); if (o.keepScroll) stScroll.scrollTop = y; return; }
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
  storeShow('detail', { mod: m, file: o.file, back });
}
function storeBack() {
  const b = st.back || 'discover';
  if (b === 'home' || b === 'md') { go(b); setTimeout(() => storeShow(st.nav, { instant: true }), 400); return; }
  storeShow(b === 'search' && st.q ? 'search' : b === 'detail' ? st.nav : b);
}
/* the hero carousel turns every 7 s while it is on screen, and waits while the pointer is on it */
let heroT = 0, heroHover = false;
function setSlide(i) { st.slide = i; $$('.hs', stPage).forEach((s, k) => s.classList.toggle('on', k === i)); $$('.hc-dots button', stPage).forEach((b, k) => b.classList.toggle('on', k === i)); }
function heroTimer() {
  clearInterval(heroT);
  if (st.page !== 'discover') return;
  heroT = setInterval(() => { if (view !== 'store' || st.page !== 'discover' || document.hidden || heroHover || focus) return; setSlide((st.slide + 1) % R.HERO.length); }, 7000);
}
stPage.addEventListener('pointerover', e => { heroHover = !!e.target.closest('.hero-c'); });
stPage.addEventListener('pointerleave', () => { heroHover = false; });
stPage.addEventListener('click', e => {
  const t = e.target.closest('[data-get],[data-stop],[data-openmod],[data-uninst],[data-tl],[data-openfile],[data-shelf],[data-slide],[data-back],[data-detail]'); if (!t) return;
  const d = t.dataset;
  if (d.get) return install(d.get);
  if (d.stop) return cancelInstall(d.stop);
  if (d.openmod) return openModule(d.openmod);
  if (d.uninst) return uninstall(d.uninst);
  if (d.tl) return toggleLang(t);
  if ('openfile' in d) { const f = st.file; return openNode(f); }
  if (d.shelf) { const s = t.closest('section').querySelector('.shelf'); s.scrollBy({ left: +d.shelf * s.clientWidth * .8, behavior: 'smooth' }); return; }
  if (d.slide) { setSlide(+d.slide); heroTimer(); sound('tab_switch'); return; }
  if ('back' in d) return storeBack();
  if (d.detail) return openDetail(R.modById(d.detail));
});
stPage.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.matches('[data-detail][role=button]')) openDetail(R.modById(e.target.dataset.detail)); });
function toggleLang(t) {
  if (!inst.has('code')) return;
  const id = t.dataset.tl, on = !langs.has(id);
  on ? langs.add(id) : langs.delete(id); persist();
  sound(on ? 'toggle_on' : 'toggle_off');
  t.classList.toggle('on', on); t.setAttribute('aria-checked', on);
  const c = $('#lgCount'); if (c) c.textContent = `${langs.size} de ${R.LANGS.length} activos`;
  paintStFoot();
}

/* ---------- installing (simulated: download, signature check, unpack) ---------- */
function refreshGB(id) {
  const m = R.modById(id);
  $$(`.gb[data-m="${id}"]`).forEach(el => { el.innerHTML = getBtn(m, el.dataset.size); });
}
function install(id, o = {}) {
  const m = R.modById(id); if (inst.has(id) || prog.has(id)) return;
  const dur = 1100 + m.size * 520, t0 = performance.now(), p = { v: 0, cancel: false };
  prog.set(id, p); sound('scan_start'); refreshGB(id);
  let lastQ = 0;
  const tick = () => {
    if (p.cancel) { prog.delete(id); refreshGB(id); return; }
    const k = Math.min(1, (performance.now() - t0) / dur);
    p.v = 1 - (1 - k) ** 2;
    $$(`.gb[data-m="${id}"] .ring`).forEach(b => b.style.setProperty('--p', p.v.toFixed(3)));
    const q = Math.floor(k * 4); if (q > lastQ && q < 4) { lastQ = q; sound('progress_tick'); }
    if (k < 1) requestAnimationFrame(tick); else done();
  };
  requestAnimationFrame(tick);
  function done() {
    prog.delete(id); inst.add(id);
    if (id === 'code' && !langs.size) ['rs', 'py', 'js'].forEach(l => langs.add(l));
    persist(); sound('success'); refreshAll(id);
    const file = o.file || (st.page === 'detail' && st.mod === m ? st.file : null);
    toast(`${m.name} instalado`, { sub: id === 'code' ? 'Rust, Python y JavaScript ya vienen activados.' : `Ya puedes abrir ${m.ext.slice(0, 3).map(e => '.' + e).join(', ')}${m.ext.length > 3 ? '…' : ''}`,
      sound: false, action: file ? 'Abrir archivo' : null, onAction: () => openNode(file) });
  }
}
function cancelInstall(id) { const p = prog.get(id); if (p) { p.cancel = true; sound('toggle_off'); } }
function uninstall(id) {
  const m = R.modById(id); if (!inst.has(id)) return;
  inst.delete(id); persist(); sound('delete'); refreshAll();
  if (id === 'md' && view === 'md') { setFocus(false, { instant: true }); go('home'); }
  toast(`${m.name} desinstalado`, { sub: `Se liberaron ${R.mb(m.size)}.`, sound: false, action: 'Deshacer', onAction: () => { inst.add(id); persist(); sound('undo'); refreshAll(id); } });
}
function refreshAll(added) {
  buildDock(added); paintCaps(); paintRecents(); renderEx(false); paintSnav(); paintStFoot();
  R.MODS.forEach(m => refreshGB(m.id));
  if (['mine', 'updates', 'detail'].includes(st.page)) storeShow(st.page, { instant: true, keepScroll: true, mod: st.mod, file: st.file });
}

/* ================= the Markdown reader ================= */
/* The document is a sheet on a desk: one endless sheet for Markdown, or A4 pages (what Word documents will use). The
   tools float above the sheet; the outline sits outside it. zoom: the reader's choice; fit: what the window allows. */
const ZOOMS = [.67, .8, .9, 1, 1.1, 1.25, 1.5, 1.75];
const md = { doc: null, mode: 'read', dirty: false, toc: [], words: 0, out: R.load('sr.out', true),
  zoom: R.load('sr.zoom', 1), paper: R.load('sr.paper', 'night'), paged: R.load('sr.paged', false), ez: 1 };
const mdBody = $('#mdBody'), mdScroll = $('#mdScroll'), mdSrc = $('#mdSrc'), srcPg = $('#srcPg'), mdDoc = $('#mdDoc'), desk = $('#desk'), dtools = $('#dtools'), fInfo = $('#fInfo');
mdDoc.classList.toggle('out-on', md.out);
desk.dataset.paper = md.paper;
dtools.innerHTML = `<div class="seg" id="modeSeg"><i class="ind"></i><button data-mode="read" class="on">${ic('eye')}Leer</button><button data-mode="edit">${ic('edit')}Editar</button></div>
  <span class="dt-sep"></span>
  <button class="tb" data-t="zout" title="Alejar (Ctrl −)" aria-label="Alejar">${ic('minus')}</button><button class="tb zv" data-t="zreset" title="Tamaño normal (Ctrl 0)" id="zv">100 %</button><button class="tb" data-t="zin" title="Acercar (Ctrl +)" aria-label="Acercar">${ic('plus')}</button>
  <span class="dt-sep"></span>
  <span class="papers">${[['night', 'Noche'], ['paper', 'Papel'], ['sepia', 'Sepia']].map(([k, t]) => `<button class="pp ${k}" data-paper="${k}" title="Hoja: ${t}" aria-label="Hoja ${t}"></button>`).join('')}</span>
  <button class="tb" data-t="pages" id="tbPages"></button>
  <span class="dt-sep"></span>
  <button class="tb" data-t="toc" id="tbToc" title="Índice" aria-label="Índice">${ic('toc')}</button>
  <button class="tb save" data-t="save" id="tbSave" title="Guardar (Ctrl S)" aria-label="Guardar">${ic('save')}<i></i></button>
  <button class="tb" data-t="export" title="Exportar" aria-label="Exportar">${ic('share')}</button>`;
function syncTools() {
  $('#zv').textContent = `${Math.round(md.zoom * 100)} %`;
  $$('.pp', dtools).forEach(b => b.classList.toggle('on', b.dataset.paper === md.paper));
  const tp = $('#tbPages'); tp.innerHTML = ic(md.paged ? 'pages' : 'scroll'); tp.title = md.paged ? 'Páginas A4 (cambiar a hoja continua)' : 'Hoja continua (cambiar a páginas A4)'; tp.setAttribute('aria-label', tp.title);
  $('#tbToc').classList.toggle('on', md.out);
  $('#tbSave').classList.toggle('dirty', md.dirty);
  $('#mdDirty').hidden = !md.dirty;
}
/* the sheet keeps its A4 width; when the window is narrower it is scaled down to fit, on top of the reader's zoom */
function fitZoom() {
  const w = mdScroll.clientWidth; if (!w) return;
  const fit = Math.min(1, (w - 40) / (860 * md.zoom));
  md.ez = md.zoom * fit; desk.style.zoom = md.ez.toFixed(4);
  if (!mdSrc.hidden) growSrc();
}
addEventListener('resize', () => { if (view === 'md') { fitZoom(); spy(); } });
function setZoom(z) {
  z = Math.max(ZOOMS[0], Math.min(ZOOMS[ZOOMS.length - 1], z)); if (z === md.zoom) return;
  const r = mdScroll.scrollTop / Math.max(1, mdScroll.scrollHeight - mdScroll.clientHeight);
  md.zoom = z; R.save('sr.zoom', z); fitZoom(); syncTools(); sound('focus_move');
  mdScroll.scrollTop = r * (mdScroll.scrollHeight - mdScroll.clientHeight); spy();
}
const zoomStep = d => { const i = ZOOMS.findIndex(z => z >= md.zoom - 1e-3); setZoom(ZOOMS[Math.max(0, Math.min(ZOOMS.length - 1, (i < 0 ? ZOOMS.length - 1 : i) + d))]); };

function openMd(doc, o = {}) {
  doc.src = String(doc.src).replace(/\r\n?/g, '\n');
  md.doc = doc; md.dirty = false; md.mode = 'read';
  /* the view first: the sheet can only be measured (pages) once it is on screen */
  if (view !== 'md') go('md', o.focus || focus ? { instant: true, silent: true } : {});
  else if (!o.focus) sound('navigate');
  srcPg.hidden = true; mdBody.hidden = false; setOn($('#modeSeg'), $('[data-mode="read"]', $('#modeSeg')));
  paintDocBar(); fitZoom(); renderMd(true); mdScroll.scrollTop = 0; paintRecents(); syncTools(); paintInfo();
  if (o.focus && !focus) setFocus(true, o);
  if (focus) { paintRail(); if (fmOpen) paintFmenu(); }
}
enter.md = () => { placeInd($('#modeSeg'), true); fitZoom(); spy(); paintRecents(); sideOn(); };
function paintDocBar() {
  const d = md.doc;
  $('#mdIc').innerHTML = fic(R.fileIcon(d.name));
  $('#mdName').textContent = d.name;
  $('#mdPath').textContent = docWhere(d);
  document.title = `${d.name} · StellarReader`;
}
const docWhere = d => d.node ? pathText(d.node) : d.real ? 'Abierto desde tu equipo' : 'Nuevo documento';
function renderMd(animate) {
  const r = R.md.render(md.doc.src);
  md.toc = r.toc; md.words = r.words;
  layoutPages(r.html);
  paintToc(); paintStats(); paintInfo();
  if (animate) assemble(mdBody, 160, 26, '.pg:first-child .pg-in > *, .pg.cont > *');
  requestAnimationFrame(spy);
}
/* pages: lay the blocks out in one page, then deal them into A4 pages (a heading never stays alone at a page's foot) */
function layoutPages(html) {
  mdBody.className = `pages${md.paged ? ' paged' : ''}`;
  if (!md.paged) { mdBody.innerHTML = `<div class="pg md-body cont">${html}</div>`; return; }
  mdBody.innerHTML = `<div class="pg md-body"><div class="pg-in">${html}</div></div>`;
  const inner = $('.pg-in', mdBody), box = inner.getBoundingClientRect(), avail = box.height;
  if (!avail) return;
  const pages = [[]]; let start = 0;
  for (const k of [...inner.children]) {
    const r = k.getBoundingClientRect(), top = r.top - box.top, bot = r.bottom - box.top, cur = pages[pages.length - 1];
    if (cur.length && (bot - start > avail || (/^H[1-6]$/.test(k.tagName) && top - start > avail * .86))) { pages.push([]); start = top; }
    pages[pages.length - 1].push(k);
  }
  mdBody.innerHTML = '';
  pages.forEach((ks, i) => {
    const pg = document.createElement('div'); pg.className = 'pg md-body';
    const pin = document.createElement('div'); pin.className = 'pg-in'; ks.forEach(k => pin.appendChild(k));
    pg.appendChild(pin); pg.insertAdjacentHTML('beforeend', `<span class="pn">${i + 1} de ${pages.length}</span>`);
    mdBody.appendChild(pg);
  });
}
const tocHTML = () => {
  const min = Math.min(...md.toc.map(t => t.lv), 6);
  return md.toc.length ? '<i class="ind"></i>' + md.toc.map(t => `<a data-h="${t.id}" class="l${t.lv - min + 1}" style="--lv:${t.lv - min}" title="${esc(t.text)}">${esc(t.text)}</a>`).join('')
    : '<div class="es es-sm"><b>Sin títulos</b><p>Usa # para crear secciones y aparecerán aquí.</p></div>';
};
function paintToc() { $('#toc').innerHTML = tocHTML(); }
const readMins = () => Math.max(1, Math.round((md.words || 0) / 200));
function paintStats() {
  $('#mdStats').innerHTML = `<div><b>${(md.words || 0).toLocaleString('es')}</b><span>palabras</span></div><div><b>${readMins()} min</b><span>de lectura</span></div><div><b>${md.toc.length}</b><span>secciones</span></div>`;
}
/* focus mode, right of the sheet: what the document is, how far you are, whether it is saved */
function paintInfo() {
  const d = md.doc; if (!d) return;
  fInfo.innerHTML = `<div class="fi-file">${fic(R.fileIcon(d.name))}<span><b>${esc(d.name)}</b><small>${esc(docWhere(d))}</small></span></div>
    <div class="fi-stats"><div><b>${(md.words || 0).toLocaleString('es')}</b><span>palabras</span></div><div><b>${readMins()} min</b><span>de lectura</span></div>
      <div><b>${md.toc.length}</b><span>secciones</span></div><div><b id="fPct">0 %</b><span>leído</span></div></div>
    <i class="bar fi-bar"><span id="fBar"></span></i>
    <div class="fi-state${md.dirty ? ' dirty' : ''}">${md.dirty ? `${ic('edit')}<span>Cambios sin guardar</span><button class="btn sm pri" data-t="save">Guardar</button>` : `${ic('check')}<span>Todo guardado</span>`}</div>
    <div class="fi-keys"><span><kbd>Ctrl E</kbd>Editar</span><span><kbd>Ctrl K</kbd>Buscar</span><span><kbd>Ctrl +</kbd>Acercar</span></div>`;
  spy();
}
/* the outline follows the reading position; the bar at the top shows how far you are */
let spyQ = false;
function spy() {
  spyQ = false; if (!md.doc) return;
  const top = mdScroll.scrollTop, max = mdScroll.scrollHeight - mdScroll.clientHeight, p = max > 0 ? top / max : 0;
  $('#mdProg').style.setProperty('--p', p.toFixed(4));
  const pct = $('#fPct'); if (pct) { pct.textContent = `${Math.round(p * 100)} %`; $('#fBar').style.setProperty('--v', p.toFixed(3)); }
  if (md.mode !== 'read') return;
  const st0 = mdScroll.getBoundingClientRect().top;
  let cur = md.toc[0] && md.toc[0].id;
  for (const t of md.toc) { const el = document.getElementById(t.id); if (el && el.getBoundingClientRect().top - st0 <= 120) cur = t.id; }
  if (max > 0 && top >= max - 2 && md.toc.length) cur = md.toc[md.toc.length - 1].id;
  const box = $('#toc'); let on = null;
  $$('a', box).forEach(a => { const y = a.dataset.h === cur; a.classList.toggle('on', y); if (y) on = a; });
  const ind = $('.ind', box);
  if (ind && on && on.offsetHeight) { ind.style.height = `${on.offsetHeight}px`; ind.style.transform = `translateY(${on.offsetTop}px)`; ind.style.opacity = 1; }
}
mdScroll.addEventListener('scroll', () => { if (!spyQ) { spyQ = true; requestAnimationFrame(spy); } }, { passive: true });
function jumpTo(id) {
  const st0 = mdScroll.getBoundingClientRect().top;
  if (md.mode === 'edit') {
    const t = md.toc.find(x => x.id === id), lines = mdSrc.value.split('\n');
    const i = lines.findIndex(l => /^#{1,6}\s/.test(l) && l.replace(/^#+\s+/, '').replace(/[*_`~]/g, '').trim() === t.text.trim());
    if (i < 0) return;
    const pos = lines.slice(0, i).join('\n').length + (i ? 1 : 0); mdSrc.focus({ preventScroll: true }); mdSrc.setSelectionRange(pos, pos);
    mdScroll.scrollBy({ top: mdSrc.getBoundingClientRect().top - st0 + i * 25.4 * md.ez - 120, behavior: 'smooth' });
    return;
  }
  const el = document.getElementById(id); if (el) mdScroll.scrollBy({ top: el.getBoundingClientRect().top - st0 - 96, behavior: 'smooth' });
}
$('#toc').addEventListener('click', e => { const a = e.target.closest('a[data-h]'); if (a) jumpTo(a.dataset.h); });
/* read / edit: the same sheet, the source in it */
const growSrc = () => { mdSrc.style.height = 'auto'; mdSrc.style.height = `${mdSrc.scrollHeight}px`; };
function setMode(mode, quiet) {
  setOn($('#modeSeg'), $(`[data-mode="${mode}"]`, $('#modeSeg')));
  if (mode === md.mode) return;
  const ratio = mdScroll.scrollTop / Math.max(1, mdScroll.scrollHeight - mdScroll.clientHeight);
  md.mode = mode;
  if (!quiet) sound('tab_switch');
  if (mode === 'edit') {
    mdSrc.value = md.doc.src; srcPg.hidden = false; mdBody.hidden = true; growSrc();
    mdScroll.scrollTop = ratio * (mdScroll.scrollHeight - mdScroll.clientHeight);
    mdSrc.focus({ preventScroll: true });
    anim(srcPg, [{ opacity: 0, transform: 'translate3d(0,8px,0)' }, { opacity: 1, transform: 'none' }], { d: 340, e: EASE.out, clear: true });
  } else {
    md.doc.src = mdSrc.value; srcPg.hidden = true; mdBody.hidden = false; renderMd(false);
    mdScroll.scrollTop = ratio * (mdScroll.scrollHeight - mdScroll.clientHeight);
    anim(mdBody, [{ opacity: 0, transform: 'translate3d(0,8px,0)' }, { opacity: 1, transform: 'none' }], { d: 360, e: EASE.out, clear: true });
  }
  paintRail(); requestAnimationFrame(spy);
}
dtools.addEventListener('click', e => { const b = e.target.closest('#modeSeg button'); if (b) setMode(b.dataset.mode); });
const markDirty = () => {
  if (md.dirty) return; md.dirty = true; syncTools(); paintInfo();
  anim($('#mdDirty'), [{ opacity: 0, transform: 'scale(.8)' }, { opacity: 1, transform: 'none' }], { d: 380, e: EASE.spring, clear: true });
};
let edT = 0;
mdSrc.addEventListener('input', () => {
  md.doc.src = mdSrc.value; if (md.doc.node) md.doc.node.src = md.doc.src; markDirty(); growSrc();
  clearTimeout(edT); edT = setTimeout(() => { const r = R.md.render(md.doc.src); md.toc = r.toc; md.words = r.words; paintToc(); paintStats(); paintInfo(); }, 220);
});
mdSrc.addEventListener('keydown', e => {
  if (e.key === 'Tab' && !e.ctrlKey && !e.altKey) { e.preventDefault(); mdSrc.setRangeText('  ', mdSrc.selectionStart, mdSrc.selectionEnd, 'end'); mdSrc.dispatchEvent(new Event('input')); }
});
/* tasks tick from the reading view and write back to the source */
mdBody.addEventListener('click', e => {
  const c = e.target.closest('[data-task]'); if (!c) return;
  const lines = md.doc.src.split('\n'), i = +c.dataset.task, on = !c.classList.contains('on');
  lines[i] = lines[i].replace(/\[([ xX])\]/, on ? '[x]' : '[ ]');
  md.doc.src = lines.join('\n'); if (md.doc.node) md.doc.node.src = md.doc.src;
  c.classList.toggle('on', on); c.setAttribute('aria-checked', on);
  sound(on ? 'toggle_on' : 'toggle_off'); markDirty();
});
function toggleOut() {
  md.out = !md.out; R.save('sr.out', md.out); sound(md.out ? 'panel_open' : 'panel_close');
  mdDoc.classList.toggle('out-on', md.out); syncTools();
  if (md.out && focus) anim($('.md-out'), [{ opacity: 0, transform: 'translate3d(-12px,0,0)' }, { opacity: 1, transform: 'none' }], { d: 420, e: EASE.spring, clear: true });
  setTimeout(() => { fitZoom(); spy(); }, 460);
}
function setPaper(p) {
  if (p === md.paper) return; md.paper = p; R.save('sr.paper', p); desk.dataset.paper = p; syncTools(); sound('tab_switch');
  anim(mdBody.hidden ? srcPg : mdBody, [{ opacity: .4 }, { opacity: 1 }], { d: 360, e: EASE.out, clear: true });
}
function togglePages() {
  md.paged = !md.paged; R.save('sr.paged', md.paged); syncTools(); sound('tab_switch');
  if (md.mode === 'edit') { toast(md.paged ? 'Páginas A4 al volver a leer' : 'Hoja continua al volver a leer', { sound: false }); return; }
  const r = mdScroll.scrollTop / Math.max(1, mdScroll.scrollHeight - mdScroll.clientHeight);
  renderMd(false); mdScroll.scrollTop = r * (mdScroll.scrollHeight - mdScroll.clientHeight);
  anim(mdBody, [{ opacity: 0, transform: 'scale(.985)' }, { opacity: 1, transform: 'none' }], { d: 420, e: EASE.out, clear: true });
}
function saveDoc() {
  if (!md.doc) return;
  if (md.mode === 'edit') md.doc.src = mdSrc.value;
  md.dirty = false; syncTools(); paintInfo();
  toast('Guardado', { sub: md.doc.real ? 'En la vista previa queda en memoria; la app escribe en tu disco desde Rust.' : `${md.doc.name} · en la app se escribe en el disco desde Rust.`, sound: 'success' });
}
const exportSoon = () => toast('Exportar llega con el módulo de conversión', { sub: 'A PDF, HTML y Word, sin salir de la app.' });
/* the tools: the floating bar, the focus info panel */
document.addEventListener('click', e => {
  const p = e.target.closest('[data-paper]'); if (p) return setPaper(p.dataset.paper);
  const b = e.target.closest('[data-t]'); if (!b) return;
  const t = b.dataset.t;
  if (t === 'zin') zoomStep(1); else if (t === 'zout') zoomStep(-1); else if (t === 'zreset') setZoom(1);
  else if (t === 'pages') togglePages(); else if (t === 'toc') toggleOut(); else if (t === 'save') saveDoc(); else if (t === 'export') exportSoon();
});
function newDoc() {
  openMd({ name: 'Sin título.md', node: null, src: '# Sin título\n\nEscribe aquí. Usa **negrita**, *cursiva*, listas y `código`.\n' }, { focus });
  setTimeout(() => setMode('edit'), 420);
}

/* ================= focus mode ================= */
let focus = false;
const rail = $('#rail'), fmenu = $('#fmenu'), fmenuO = $('#fmenuO');
function paintRail() {
  const ed = md.mode === 'edit';
  rail.innerHTML = `<button class="rl logo" data-f="menu" aria-label="Menú" title="Menú">${PLANET}</button><span class="rl-sep"></span>
    <button class="rl${ed ? ' on' : ''}" data-f="edit" title="${ed ? 'Volver a leer' : 'Editar'} (Ctrl E)" aria-label="${ed ? 'Leer' : 'Editar'}">${ic(ed ? 'eye' : 'edit')}</button>
    <button class="rl" data-f="full" title="Abrir StellarReader completo" aria-label="Abrir StellarReader completo">${ic('collapse')}</button>`;
}
/* the menu behind the planet: the file, the recent ones, and the way to the full app */
function paintFmenu() {
  const d = md.doc; if (!d) return;
  fmenu.innerHTML = `<div class="fm-head">${PLANET}<b>StellarReader</b><button class="iconbtn" data-f="close" aria-label="Cerrar el menú">${ic('x')}</button></div>
    <div class="fm-file">${fic(R.fileIcon(d.name))}<span><b>${esc(d.name)}</b><small>${esc(docWhere(d))}</small></span>${md.dirty ? '<span class="chip warn">Sin guardar</span>' : ''}</div>
    <h5>Recientes</h5><div class="fm-rec">${R.RECENT.slice(0, 6).map(([name, when]) => { const n = R.nodeByName(name), m = needs(n);
      return `<button class="si${d.node === n ? ' on' : ''}" data-id="${n.id}">${iconOf(n)}<span class="si-t"><b>${esc(name)}</b><small>${esc(when)}</small></span>${m ? `<span class="need-i" title="Necesita el módulo ${esc(m.name)}">${ic('down')}</span>` : ''}</button>`; }).join('')}</div>
    <div class="fm-acts">
      <button class="fm-a" data-f="open">${ic('open')}<span>Abrir otro archivo</span><kbd>Ctrl O</kbd></button>
      <button class="fm-a" data-f="search">${ic('search')}<span>Buscar archivos</span><kbd>Ctrl K</kbd></button>
      <button class="fm-a" data-f="export">${ic('share')}<span>Exportar</span></button>
      <button class="fm-a acc" data-f="full">${ic('collapse')}<span>Abrir StellarReader completo</span></button>
    </div>`;
}
let fmOpen = false;
function openFmenu() {
  if (fmOpen) return; fmOpen = true; paintFmenu(); fmenuO.classList.add('on'); sound('panel_open');
  anim(fmenu, [{ opacity: 0, transform: 'translate3d(-18px,0,0) scale(.98)' }, { opacity: 1, transform: 'none' }], { d: 480, e: EASE.spring });
  assemble(fmenu, 60, 30, ':scope > *, .fm-rec > *');
}
function closeFmenu(quiet) {
  if (!fmOpen) return; fmOpen = false; if (!quiet) sound('panel_close');
  anim(fmenu, [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translate3d(-14px,0,0) scale(.985)' }], { d: 200, e: EASE.io })
    .finished.then(() => { if (!fmOpen) fmenuO.classList.remove('on'); }, () => {});
}
fmenuO.addEventListener('click', e => { if (e.target === fmenuO) closeFmenu(); });
function onFocusAct(f) {
  if (f === 'menu') return fmOpen ? closeFmenu() : openFmenu();
  if (f === 'close') return closeFmenu();
  if (f === 'edit') return setMode(md.mode === 'edit' ? 'read' : 'edit');
  if (f === 'full') return setFocus(false);
  if (f === 'open') { closeFmenu(true); return $('#picker').click(); }
  if (f === 'search') { closeFmenu(true); return openPal(); }
  if (f === 'export') return exportSoon();
}
rail.addEventListener('click', e => { const b = e.target.closest('[data-f]'); if (b) onFocusAct(b.dataset.f); });
fmenu.addEventListener('click', e => {
  const r = e.target.closest('.si[data-id]'); if (r) { closeFmenu(true); return openNode(R.nodeById(r.dataset.id), { focus: true }); }
  const b = e.target.closest('[data-f]'); if (b) onFocusAct(b.dataset.f);
});
/* the switch between the two windows: the whole page cross-fades (View Transitions), as StellarHub's mode change */
function setFocus(on, o = {}) {
  if (on === focus) return;
  focus = on;
  const apply = () => {
    if (on && view !== 'md') go('md', { instant: true, silent: true });
    document.body.classList.toggle('focus', on);
    if (!on) closeFmenu(true);
    paintRail(); paintInfo(); fitZoom(); layoutInds(true);
    requestAnimationFrame(() => { fitZoom(); spy(); placeInd($('#modeSeg'), true); });
  };
  if (document.startViewTransition && !o.instant && R.motion() === 1) document.startViewTransition(apply); else apply();
  if (!o.silent) sound(on ? 'panel_open' : 'navigate');
  if (!on && history.replaceState) history.replaceState(null, '', location.pathname);
}
function openFocusNode(n) {
  const m = R.modFor(n.name);
  if (!m || m.id !== 'md') return openNode(n);
  if (!inst.has('md')) return openDetail(m, { file: n });
  openNode(n, { focus: true });
}

/* ================= the context menu (right click on a file) ================= */
const ctx = $('#ctx'); let ctxActs = [];
function openCtx(x, y, n) {
  const m = R.modFor(n.name), canFocus = m && m.id === 'md';
  ctxActs = [
    ['open', 'Abrir', () => openNode(n)],
    canFocus && ['expand', 'Abrir en modo enfoque', () => openFocusNode(n), 'Así se abre con clic derecho desde Windows', 'acc'],
    'sep',
    m && ['store', inst.has(m.id) ? `Ver el módulo ${m.name}` : `Obtener el módulo ${m.name}`, () => openDetail(m, { file: n })],
    ['copy', 'Copiar la ruta', () => { const p = R.pathOf(n).slice(1).map(z => z.name).join('\\'); navigator.clipboard && navigator.clipboard.writeText(`C:\\${p}`).catch(() => {}); sound('copy'); toast('Ruta copiada', { sub: `C:\\${p}`, sound: false }); }],
  ].filter(Boolean);
  ctx.innerHTML = ctxActs.map((a, i) => a === 'sep' ? '<div class="cx-sep"></div>' : `<button class="cx-i ${a[4] || ''}" data-i="${i}" role="menuitem">${ic(a[0])}<span>${esc(a[1])}${a[3] ? `<small>${esc(a[3])}</small>` : ''}</span></button>`).join('');
  ctx.hidden = false;
  const w = ctx.offsetWidth, h = ctx.offsetHeight;
  ctx.style.left = `${Math.min(x, innerWidth - w - 8)}px`; ctx.style.top = `${Math.min(y, innerHeight - h - 8)}px`;
  sound('dropdown');
  anim(ctx, [{ opacity: 0, transform: 'scale(.94)' }, { opacity: 1, transform: 'none' }], { d: 260, e: EASE.spring, clear: true });
}
function closeCtx() { if (ctx.hidden) return; ctx.hidden = true; $$('.fi.sel').forEach(x => x.classList.remove('sel')); }
ctx.addEventListener('click', e => { const b = e.target.closest('.cx-i'); if (!b) return; const a = ctxActs[+b.dataset.i]; closeCtx(); a[2](); });
addEventListener('pointerdown', e => { if (!ctx.hidden && !e.target.closest('#ctx')) closeCtx(); }, true);
addEventListener('wheel', closeCtx, { passive: true });
addEventListener('blur', closeCtx);

/* ================= the palette (Ctrl K) ================= */
let palOpen = false, palIdx = 0, palList = [];
const palO = $('#palO'), palQ = $('#palQ'), palRes = $('#palRes');
function palItems(q) {
  const nq = norm(q.trim());
  const acts = [
    { g: 'Acciones', t: 'Ir al inicio', ic: 'home', run: () => { setFocus(false, { instant: true }); go('home'); } },
    { g: 'Acciones', t: 'Explorar los módulos', ic: 'store', run: () => { setFocus(false, { instant: true }); go('store'); } },
    { g: 'Acciones', t: 'Nuevo documento', ic: 'plus', small: 'Ctrl N', run: newDoc },
    { g: 'Acciones', t: 'Abrir con el selector del sistema', ic: 'open', small: 'Ctrl O', run: () => $('#picker').click() },
    { g: 'Acciones', t: 'Simular clic derecho › Abrir con StellarReader', path: 'Bienvenida.md en modo enfoque', ic: 'expand', run: () => openFocusNode(R.nodeByName('Bienvenida.md')) },
    { g: 'Acciones', t: R.settings.sounds ? 'Silenciar los sonidos' : 'Activar los sonidos', ic: R.settings.sounds ? 'soundOff' : 'soundOn', run: toggleSound },
    { g: 'Acciones', t: 'Restablecer la vista previa', ic: 'refresh', run: () => { ['sr.inst', 'sr.langs', 'sr.exView', 'sr.out'].forEach(k => localStorage.removeItem(k)); location.href = location.pathname; } },
  ];
  const file = n => { const need = needs(n); return { g: 'Archivos', t: n.name, path: pathText(n), fi: R.fileIcon(n.name), small: need ? `Necesita ${need.name}` : n.ago, run: () => openNode(n) }; };
  const mods = R.MODS.map(m => ({ g: 'Módulos', t: inst.has(m.id) ? m.name : `Obtener ${m.name}`, path: m.blurb, ic: m.ic, small: inst.has(m.id) ? 'Instalado' : R.mb(m.size), run: () => { setFocus(false, { instant: true }); openDetail(m); } }));
  if (!nq) return [...R.RECENT.slice(0, 5).map(r => ({ ...file(R.nodeByName(r[0])), g: 'Recientes' })), ...acts.slice(0, 5)];
  return [...R.nodes.filter(n => !n.dir).map(file), ...mods, ...acts].filter(i => norm(`${i.t} ${i.path || ''}`).includes(nq)).slice(0, 40);
}
function paintPal() {
  palList = palItems(palQ.value); palIdx = Math.min(palIdx, Math.max(0, palList.length - 1));
  let g = '', html = '<i class="hl"></i>';
  palList.forEach((it, i) => {
    if (it.g !== g) { g = it.g; html += `<div class="grp">${g}</div>`; }
    html += `<button class="it" data-i="${i}"><span class="ic">${it.fi ? fic(it.fi) : ic(it.ic)}</span><span>${esc(it.t)}</span>${it.path ? `<span class="path">${esc(it.path)}</span>` : ''}${it.small ? `<small>${esc(it.small)}</small>` : ''}</button>`;
  });
  palRes.innerHTML = palList.length ? html : '<div class="empty"><b>Sin resultados</b>Prueba con otra palabra.</div>';
  palHL(true);
}
function palHL(instant) {
  const its = $$('.it', palRes), hl = $('.hl', palRes);
  its.forEach((b, i) => b.classList.toggle('on', i === palIdx));
  const on = its[palIdx]; if (!hl) return;
  if (!on) { hl.style.opacity = 0; return; }
  hl.style.opacity = 1; hl.style.transition = instant ? 'none' : `transform ${260 * R.motion()}ms var(--e-snap)`;
  hl.style.transform = `translateY(${on.offsetTop}px)`;
  const top = on.offsetTop, bot = top + on.offsetHeight;
  if (top < palRes.scrollTop + 30) palRes.scrollTop = top - 30; else if (bot > palRes.scrollTop + palRes.clientHeight) palRes.scrollTop = bot - palRes.clientHeight + 8;
}
function openPal() {
  if (palOpen) return; closeCtx(); closeFmenu(true);
  palOpen = true; palQ.value = ''; palIdx = 0; palO.classList.add('on'); paintPal(); sound('palette_open');
  anim($('.scrim', palO), [{ opacity: 0 }, { opacity: 1 }], { d: 220 });
  anim($('.pal', palO), [{ opacity: 0, transform: 'translate3d(0,-10px,0) scale(.98)' }, { opacity: 1, transform: 'none' }], { d: 460, e: EASE.spring });
  setTimeout(() => palQ.focus(), 10);
}
function closePal(quiet) {
  if (!palOpen) return; palOpen = false; if (!quiet) sound('panel_close');
  anim($('.scrim', palO), [{ opacity: 1 }, { opacity: 0 }], { d: 180 });
  anim($('.pal', palO), [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translate3d(0,-6px,0) scale(.985)' }], { d: 200, e: EASE.io })
    .finished.then(() => { if (!palOpen) palO.classList.remove('on'); }, () => {});
  palQ.blur();
}
function palRun(i) { const it = palList[i]; if (!it) return; closePal(true); it.run(); }
palQ.addEventListener('input', () => { palIdx = 0; paintPal(); });
palQ.addEventListener('keydown', e => {
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (!palList.length) return; palIdx = (palIdx + (e.key === 'ArrowDown' ? 1 : -1) + palList.length) % palList.length; sound('focus_move'); palHL(); }
  else if (e.key === 'Enter') { e.preventDefault(); palRun(palIdx); }
  else if (e.key.length === 1 || e.key === 'Backspace') { if (!e.repeat && !e.isComposing) sound('key_type'); }
});
palRes.addEventListener('click', e => { const b = e.target.closest('.it'); if (b) palRun(+b.dataset.i); });
palRes.addEventListener('pointermove', e => { const b = e.target.closest('.it'); if (b && +b.dataset.i !== palIdx) { palIdx = +b.dataset.i; palHL(); } });
$('.scrim', palO).addEventListener('click', () => closePal());
$('#searchBtn').addEventListener('click', openPal);

/* ================= files from the real disk: drag and drop, the system picker ================= */
async function openReal(file, o = {}) {
  const m = R.modFor(file.name);
  const f = { name: file.name, size: R.mb(file.size / 1e6), ago: 'ahora', dir: false, file, real: true };
  if (!m) { toast(`No hay un módulo para archivos .${R.ext(file.name) || 'sin extensión'}`, { sub: file.name, sound: 'unavailable' }); return; }
  if (!inst.has(m.id)) { setFocus(false, { instant: true }); openDetail(m, { file: f }); return; }
  if (m.id === 'md') { openMd({ name: file.name, node: null, real: true, src: await file.text() }, { focus: o.focus || focus }); return; }
  previewOnly(m);
}
const dropO = $('#dropO'); let dragN = 0;
const hasFiles = e => e.dataTransfer && [...e.dataTransfer.types].includes('Files');
addEventListener('dragenter', e => { if (!hasFiles(e)) return; e.preventDefault(); if (dragN++ === 0) { dropO.classList.add('on'); sound('dropdown'); } });
addEventListener('dragover', e => { if (hasFiles(e)) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } });
addEventListener('dragleave', e => { if (!hasFiles(e)) return; if (--dragN <= 0) { dragN = 0; dropO.classList.remove('on'); } });
addEventListener('drop', e => { if (!hasFiles(e)) return; e.preventDefault(); dragN = 0; dropO.classList.remove('on'); const f = e.dataTransfer.files[0]; if (f) openReal(f); });
const picker = $('#picker');
picker.addEventListener('change', () => { const f = picker.files[0]; if (f) openReal(f); picker.value = ''; });

/* ================= buttons with data-act, the top bar, keys ================= */
function toggleSound() {
  R.settings.sounds = !R.settings.sounds; R.saveSettings(); paintSound();
  if (R.settings.sounds) sound('toggle_on');
  toast(R.settings.sounds ? 'Sonidos activados' : 'Sonidos silenciados', { sound: false });
}
$('#sndBtn').addEventListener('click', toggleSound);
$('#gearBtn').addEventListener('click', () => toast('Ajustes', { sub: 'Tema, acentos, idioma y sonidos, como en StellarHub. Llegan en la siguiente vista previa.' }));
$$('[data-win]').forEach(b => b.addEventListener('click', () => toast('Controles de la ventana', { sub: 'Funcionan en la app de escritorio (Tauri); en el navegador no hacen nada.' })));
document.addEventListener('click', e => {
  const b = e.target.closest('[data-act]'); if (!b) return;
  const a = b.dataset.act;
  if (a === 'picker') picker.click();
  else if (a === 'new') newDoc();
  else if (a === 'store') go('store');
  else if (a === 'palette') openPal();
  else if (a === 'toc') toggleOut();
  else if (a === 'focus') setFocus(true);
  else if (a === 'updates') { sound('scan_start'); setTimeout(() => toast('Todo al día', { sub: 'Tus módulos tienen la última versión.', sound: 'success' }), 900); }
  else if (a === 'export') toast('Exportar llega con el módulo de conversión', { sub: 'A PDF, HTML y Word, sin salir de la app.' });
  else if (a === 'closeDoc') go('home');
});
const typing = e => e.target.closest('input,textarea,[contenteditable]');
addEventListener('keydown', e => {
  const k = e.key.toLowerCase(), mod = e.ctrlKey || e.metaKey;
  if (mod && k === 'k') { e.preventDefault(); palOpen ? closePal() : openPal(); return; }
  if (e.key === 'Escape') {
    if (!ctx.hidden) return closeCtx();
    if (palOpen) return closePal();
    if (fmOpen) return closeFmenu();
    if (view === 'store' && st.page === 'detail' && !typing(e)) return storeBack();
  }
  if (palOpen) return;
  if (mod && k === 'o') { e.preventDefault(); picker.click(); return; }
  if (mod && k === 'n') { e.preventDefault(); newDoc(); return; }
  if (view === 'md' && mod && k === 'e') { e.preventDefault(); setMode(md.mode === 'read' ? 'edit' : 'read'); return; }
  if (view === 'md' && mod && k === 's') { e.preventDefault(); saveDoc(); return; }
  if (view === 'md' && mod && (k === '+' || k === '=')) { e.preventDefault(); zoomStep(1); return; }
  if (view === 'md' && mod && k === '-') { e.preventDefault(); zoomStep(-1); return; }
  if (view === 'md' && mod && k === '0') { e.preventDefault(); setZoom(1); return; }
  if (view === 'home' && e.altKey && e.key === 'ArrowLeft') { e.preventDefault(); exBack(); return; }
  if (view === 'home' && e.altKey && e.key === 'ArrowRight') { e.preventDefault(); exFwd(); return; }
  if (view === 'home' && e.key === 'Backspace' && !typing(e)) { e.preventDefault(); exUp(); }
});
addEventListener('mouseup', e => { if (view === 'home' && e.button === 3) exBack(); if (view === 'home' && e.button === 4) exFwd(); });

/* ================= boot ================= */
paintRecents(); paintPlaces(); paintCaps(); renderEx(false); paintSnav(); paintStFoot(); buildDock(); paintRail();
storeShow('discover', { instant: true });
enter.store = () => { markSnav(true); heroTimer(); };
/* the app is started with a file (?abrir=name, as stellarreader.exe "C:\...\file.md" would be): it opens in focus mode */
const startFile = new URLSearchParams(location.search).get('abrir');
const startNode = startFile && R.nodeByName(startFile);
if (startNode) openFocusNode(startNode);
const t0 = performance.now();
Promise.race([document.fonts.ready, new Promise(r => setTimeout(r, 1500))]).then(() => {
  if (md.doc && md.paged && md.mode === 'read') renderMd(false);  /* pages are measured with the real fonts */
  setTimeout(() => {
    const boot = $('#boot'); boot.classList.add('out'); setTimeout(() => boot.remove(), 500);
    R.warp.t = .7; setTimeout(() => { R.warp.t = 0; }, 320);
    if (!focus) {
      assemble($('#v-home'), 80, 70);
      anim($('#side'), [{ opacity: 0, transform: 'translate3d(-16px,0,0)' }, { opacity: 1, transform: 'none' }], { d: 640, delay: 40, e: EASE.spring, clear: true });
      anim(dock, [{ opacity: 0, translate: '0 40px' }, { opacity: 1, translate: '0 0' }], { d: 700, delay: 260, e: EASE.spring, clear: true });
    } else assemble(mdBody, 120, 26, ':scope > *');
    setTimeout(() => $$('#drives .bar>span').forEach(s => s.style.setProperty('--v', s.dataset.v)), 520);
    layoutInds(true); R.placeToasts(); dk.idle = false;
    sound('app_start');
    requestAnimationFrame(() => R.sound.preload(['click', 'hover', 'hover_soft', 'navigate', 'navigate_swoosh_1', 'tab_switch', 'panel_open', 'panel_close', 'toast', 'success', 'toggle_on', 'toggle_off', 'palette_open', 'key_type', 'focus_move', 'scan_start', 'progress_tick', 'dropdown']));
  }, Math.max(0, 650 - (performance.now() - t0)));
});
})();
