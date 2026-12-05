/* StellarVisor · Privacy in the image viewer (R.privacy): what a photo says about you, read by js/exif.js, shown in a
   glass panel beside the picture (where it was taken, without a map: the coordinates and the nearest large city from
   a list that ships with the app; when; with which camera and its serial numbers; who; what it says; what hides in
   it), and a clean copy, "name (clean).jpg", with all of it removed and the picture's own bytes untouched. Saved
   through the same dialog and guards as the image editor's copies: next to the original, never over it.
   app.js calls attach() each time it draws an image; the rest happens here. */
'use strict';
(() => {
const { esc, ic, t } = R;
const N = R.native, NATIVE = !!N;
const $ = (s, el = document) => el.querySelector(s);

/* icons of the panel (24-unit, stroked like R.ICONS) */
Object.assign(R.ICONS, {
  shieldEye: '<path d="M12 3.5 19 6v5.5c0 4.3-2.9 7.6-7 9-4.1-1.4-7-4.7-7-9V6z"/><path d="M8.6 12.2s1.3-2.4 3.4-2.4 3.4 2.4 3.4 2.4-1.3 2.4-3.4 2.4-3.4-2.4-3.4-2.4z"/><circle cx="12" cy="12.2" r=".9"/>',
  pin: '<path d="M12 21s-6.5-6-6.5-11a6.5 6.5 0 0 1 13 0c0 5-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.4"/>',
  camera: '<path d="M4.5 8.5h3l1.6-2.5h5.8l1.6 2.5h3a1.5 1.5 0 0 1 1.5 1.5v8a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18v-8a1.5 1.5 0 0 1 1.5-1.5z"/><circle cx="12" cy="13.5" r="3.4"/>',
  person: '<circle cx="12" cy="8.5" r="3.5"/><path d="M5 20c.8-3.6 3.6-5.6 7-5.6s6.2 2 7 5.6"/>',
  quote: '<path d="M5 6.5h14M5 11h14M5 15.5h9"/><path d="M16 15.5l3 3v-3"/>',
  eyeOff: '<path d="M4 4l16 16"/><path d="M9.9 6.2A8.7 8.7 0 0 1 12 6c5 0 8.5 6 8.5 6a14 14 0 0 1-2.6 3.2M6.3 8.3C4.5 9.8 3.5 12 3.5 12s3.5 6 8.5 6a8 8 0 0 0 3.4-.8"/><path d="M10.2 10.2a2.5 2.5 0 0 0 3.6 3.6"/>',
  sparkClean: '<path d="M12 3.5 19 6v5.5c0 4.3-2.9 7.6-7 9-4.1-1.4-7-4.7-7-9V6z"/><path d="m8.8 12.2 2.2 2.2 4.4-4.6"/>',
});

const cache = new WeakMap();            /* doc -> { info } (the file's bytes are read again for a clean copy, not kept) */
let cur = null;                         /* { d, h } the image on screen */
let panel = null;                       /* the open panel's element */

/* ---------- the reading, once per document ---------- */
const dataBytes = url => { const b = atob(url.slice(url.indexOf(',') + 1)), out = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) out[i] = b.charCodeAt(i); return out; };
/* a blob: URL (the file's bytes, js/app.js); the preview's painted samples are data: URLs, read here (no fetch) */
const bytesOf = async d => (d.url.startsWith('data:') ? dataBytes(d.url) : new Uint8Array(await (await fetch(d.url)).arrayBuffer()));
/* what the photo says, read once per document; its bytes are let go (a 40 MB photo would otherwise be held twice, here
   and in its blob, for as long as the document is open) */
async function scan(d) {
  const c = cache.get(d); if (c) return c;
  const p = (async () => ({ info: await R.exif.read(await bytesOf(d)) }))();
  cache.set(d, p);
  p.catch(() => { if (cache.get(d) === p) cache.delete(d); });   /* a failed reading is tried again next time */
  return p;
}

/* ---------- formatting ---------- */
const nf = (n, dg = 0) => R.num(n, dg);
/* the formatters, made once per language */
const perLoc = mk => { let l = null, v = null; return () => { const x = R.i18n.locale; if (x !== l) { l = x; try { v = mk(x); } catch { v = null; } } return v; }; };
const dateFmt = perLoc(l => new Intl.DateTimeFormat(l, { dateStyle: 'long', timeStyle: 'short' }));
const regionNames = perLoc(l => new Intl.DisplayNames([l], { type: 'region' }));
function when(dt) {
  if (!dt) return '';
  const date = new Date(dt.y, dt.mo - 1, dt.d, dt.h, dt.mi, dt.s);
  if (Number.isNaN(+date)) return dt.raw;
  let s = dateFmt() ? dateFmt().format(date) : date.toLocaleString();
  if (dt.tz) s += ` (UTC${dt.tz})`;
  return s;
}
const coord = (v, pos, neg) => `${nf(Math.abs(v), 5)}° ${v < 0 ? neg : pos}`;
const country = cc => { try { return regionNames().of(cc) || cc; } catch { return cc; } };
function whereText(g) {
  const n = R.exif.nearest(g.lat, g.lon); if (!n) return { title: t('A place on Earth'), sub: '' };
  const place = `${n.city}, ${country(n.cc)}`, dist = Math.round(n.km);
  if (n.km < 15) return { title: t('In or near {place}', { place }), sub: t('{km} km from the center', { km: nf(Math.max(1, dist)) }) };
  if (n.km < 150) return { title: t('Near {place}', { place }), sub: t('{km} km from the city', { km: nf(dist) }) };
  return { title: t('Far from large cities'), sub: t('The nearest one in the list: {place}, {km} km away', { place, km: nf(dist) }) };
}
const shot = s => s ? [s.exp ? (s.exp < 1 ? `1/${Math.round(1 / s.exp)} s` : `${nf(s.exp, 1)} s`) : '', s.f ? `ƒ/${nf(s.f, 1)}` : '', s.iso ? `ISO ${s.iso}` : '', s.fl ? `${nf(s.fl, 1)} mm` : ''].filter(Boolean).join(' · ') : '';
const row = (label, v, o = {}) => (Array.isArray(v) ? v.length : v) ? `<div class="pv-row${o.risk ? ' risk' : ''}"><dt>${label}</dt><dd${o.mono ? ' class="mono"' : ''}>${esc(Array.isArray(v) ? v.join(', ') : v)}</dd></div>` : '';
const sec = (icon, title, rows) => rows.replace(/\s+/g, '') ? `<section class="pv-sec"><h6>${ic(icon)}<span>${title}</span></h6><dl>${rows}</dl></section>` : '';

/* under the title: what it gives away, as tags (or one sentence when it gives nothing away) */
function headline(I) {
  if (I.level === 'none') return `<small>${t('Nothing about you: no place, date, camera or names.')}</small>`;
  const tags = [];
  if (I.gps || I.place) tags.push(['pin', t('Place'), 1]);
  if (I.taken || I.takenText) tags.push(['clock', t('Date and time')]);
  if (I.camera && (I.camera.make || I.camera.model)) tags.push(['camera', t('Camera')]);
  if (I.camera && (I.camera.serial || I.camera.lensSerial)) tags.push(['eyeOff', t('Serial numbers'), 1]);
  if (I.who) tags.push(['person', t('Names'), 1]);
  if (I.thumb) tags.push(['img', t('Hidden copy')]);
  if (!tags.length) return `<small>${t('A few technical details, nothing personal.')}</small>`;
  return `<span class="pv-tags">${tags.map(([i, l, hot]) => `<span class="${hot ? 'hot' : ''}">${ic(i)}${l}</span>`).join('')}</span>`;
}

function body(d, I) {
  const lvl = I.level, out = [];
  out.push(`<div class="pv-head lv-${lvl}"><span class="pv-shield">${ic(lvl === 'none' ? 'sparkClean' : 'shieldEye')}</span><div><b>${t('What this photo reveals')}</b>${headline(I)}</div>
    <button class="tb" data-pv="close" title="${t('Close (Esc)')}" aria-label="${t('Close')}">${ic('x')}</button></div>`);
  out.push('<div class="pv-scroll sf">');
  if (I.gps) {
    const g = I.gps, w = whereText(g);
    out.push(`<section class="pv-where"><span class="pv-pin">${ic('pin')}</span><div class="pv-wt"><b>${esc(w.title)}</b><small>${esc(w.sub)}</small></div>
      <div class="pv-coords"><span>${coord(g.lat, 'N', 'S')}</span><span>${coord(g.lon, 'E', 'W')}</span></div>
      <div class="pv-dms mono">${esc(R.exif.toDms(g.lat, 'N', 'S'))} · ${esc(R.exif.toDms(g.lon, 'E', 'W'))}</div>
      <dl>${row(t('Altitude'), g.alt != null ? (g.alt < 0 ? t('{n} m below sea level', { n: nf(-g.alt) }) : t('{n} m above sea level', { n: nf(g.alt) })) : '')}
      ${row(t('Facing'), g.dir != null ? `${nf(g.dir)}°` : '')}${row(t('Accuracy'), g.err != null ? t('{n} m', { n: nf(g.err) }) : '')}${row(t('GPS time'), g.time || '')}</dl>
      <div class="pv-acts"><button class="btn sm sec" data-pv="copy">${ic('copy')}${t('Copy the coordinates')}</button></div>
      <p class="pv-note">${t('Anyone you send this photo to can find this place. StellarVisor shows it without a map, so nothing goes online.')}</p></section>`);
  }
  if (I.place) out.push(sec('pin', t('Place written in the photo'), row(t('Spot'), I.place.spot, { risk: 1 }) + row(t('City'), I.place.city, { risk: 1 }) + row(t('Region'), I.place.state) + row(t('Country'), I.place.country)));
  out.push(sec('clock', t('When'), row(t('Taken'), I.taken ? when(I.taken) : I.takenText) + row(t('Changed'), I.modified ? when(I.modified) : I.pngTime || '')));
  if (I.camera) {
    const c = I.camera, dev = [c.make, c.model && c.make && c.model.toLowerCase().startsWith(c.make.toLowerCase()) ? c.model.slice(c.make.length).trim() : c.model].filter(Boolean).join(' ');
    out.push(sec('camera', t('Camera'), row(t('Device'), dev) + row(t('Lens'), [c.lensMake && !(c.lens || '').startsWith(c.lensMake) ? c.lensMake : '', c.lens].filter(Boolean).join(' '))
      + row(t('Serial number'), c.serial, { risk: 1, mono: 1 }) + row(t('Lens serial number'), c.lensSerial, { risk: 1, mono: 1 }) + row(t('Photo ID'), c.uniqueId, { mono: 1 })
      + row(t('Settings'), shot(c.shot)) + row(t('Software'), c.software) + row(t('Computer'), c.host, { risk: 1 })));
  }
  if (I.who) {
    const w = I.who;
    out.push(sec('person', t('People and rights'), row(t('Author'), w.artist, { risk: 1 }) + row(t('Owner'), w.owner, { risk: 1 }) + row(t('People tagged'), w.people, { risk: 1 })
      + row(R.tc('photo', 'Contact'), w.contact, { risk: 1 }) + row(t('Credit'), w.credit) + row(t('Copyright'), w.copyright)));
  }
  if (I.words) {
    const w = I.words;
    out.push(sec('quote', t('Words inside'), row(t('Title'), w.title) + row(t('Description'), w.caption) + row(t('Keywords'), w.keywords) + w.texts.map(([k, v]) => row(esc(k), v)).join('')));
  }
  const x = I.extras || {}, extra = [];
  if (I.thumb) extra.push(`<div class="pv-thumb"><img data-pv-thumb alt="" draggable="false"><span>${t('A small copy of the picture, made by the camera. After a crop or an edit it can still show the original.')}</span></div>`);
  if (I.camera && I.camera.makerNote) extra.push(row(t('Maker notes'), t("The camera's own data ({size}), which may include its serial number", { size: R.bytes(I.camera.makerNote) })));
  if (x.history.length) extra.push(row(t('Edited with'), x.history));
  if (x.trailer) extra.push(row(t('After the picture'), t('{size} of extra data (a second picture or a video)', { size: R.bytes(x.trailer) })));
  if (x.mpf) extra.push(row(t('Other pictures'), t('More pictures are stored inside this one')));
  if (x.psThumb || x.jfifThumb) extra.push(row(t('Thumbnails'), t('Another small copy of the picture')));
  if (x.docId) extra.push(row(t('Document ID'), x.docId, { mono: 1 }));
  if (extra.length) out.push(`<section class="pv-sec"><h6>${ic('eyeOff')}<span>${t('Hidden extras')}</span></h6><dl>${extra.join('')}</dl></section>`);
  if (I.level === 'none') out.push(`<div class="pv-empty">${ic('sparkClean')}<b>${t('This photo is clean')}</b><span>${t('No location, date, camera, names or hidden copies were found.')}</span></div>`);
  out.push('</div>');
  /* the clean copy */
  const can = R.exif.canClean(I.format), any = I.metaBytes > 0;
  out.push(`<div class="pv-foot">${any ? `<p class="pv-sum">${t('{size} of information in this file', { size: R.bytes(I.metaBytes) })}</p>` : ''}
    <button class="btn pri" data-pv="clean"${can && any ? '' : ' disabled'}>${ic('sparkClean')}${t('Save a clean copy')}</button>
    <p class="pv-note">${!can ? t('A clean copy can be made of JPEG, PNG and WebP pictures.') : !any ? t('There is nothing to remove.') : I.orientation > 1 ? t('Removes all of it, pixel for pixel the same picture. Only its rotation stays, so it is not shown sideways.') : t('Removes all of it. The picture stays exactly the same, pixel for pixel.')}</p></div>`);
  return out.join('');
}

/* ---------- the panel ---------- */
function close(quiet) {
  if (!panel) return;
  const p = panel; panel = null; const b = document.querySelector('[data-pvt].pv-btn'); if (b) { b.classList.remove('on'); b.setAttribute('aria-expanded', 'false'); }
  /* the focus was in the panel (its ×, Esc): back to the bar's button instead of lost with the panel */
  if (b && p.contains(document.activeElement) && b.getClientRects().length) b.focus({ preventScroll: true });
  if (p.parentNode) p.parentNode.classList.remove('pv-on');
  if (p._thumb) URL.revokeObjectURL(p._thumb);
  if (!quiet) R.sound('panel_close');
  R.anim(p, [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translate3d(16px,0,0)' }], { d: 200, e: R.EASE.io }).finished.then(() => p.remove(), () => p.remove());
}
/* the panel shows one photo; walking to the next one (arrow keys) with it open shows the next one's */
async function fillPanel(el, d) {
  el._doc = d;
  if (el._thumb) { URL.revokeObjectURL(el._thumb); el._thumb = null; }
  el.innerHTML = `<div class="pv-wait"><i></i><span>${t('Reading the photo…')}</span></div>`;
  let r; try { r = await scan(d); } catch (e) { if (panel === el && el._doc === d) el.innerHTML = `<div class="pv-wait err">${ic('warnTri')}<span>${t("Couldn't read the photo")}</span></div>`; return; }
  if (panel !== el || el._doc !== d) return;
  el.innerHTML = body(d, r.info);
  const img = $('[data-pv-thumb]', el);
  if (img && r.info.thumb) { el._thumb = URL.createObjectURL(new Blob([r.info.thumb], { type: 'image/jpeg' })); img.src = el._thumb; }
  R.assemble(el, 40, 30, '.pv-scroll > *, .pv-foot');
}
function open() {
  if (!cur) return;
  if (panel) { close(); return; }
  const host = $('.md-read'); if (!host) return;
  const el = document.createElement('aside'); el.className = 'pv'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', t('Privacy'));
  host.appendChild(el); host.classList.add('pv-on'); panel = el;
  const btn = $('.pv-btn'); if (btn) { btn.classList.add('on'); btn.setAttribute('aria-expanded', 'true'); }
  R.sound('panel_open');
  R.anim(el, [{ opacity: 0, transform: 'translate3d(24px,0,0) scale(.98)' }, { opacity: 1, transform: 'none' }], { d: 420, e: R.EASE.spring, clear: true });
  fillPanel(el, cur.d);
}

document.addEventListener('click', e => {
  const b = e.target.closest('[data-pv], [data-pvt]'); if (!b) return;
  const act = b.dataset.pv || 'toggle';
  if (act === 'toggle') return open();
  if (act === 'close') return close();
  if (act === 'copy' && panel) {
    const r = cache.get(panel._doc); if (!r) return;
    r.then(({ info }) => {
      const s = `${info.gps.lat.toFixed(6)}, ${info.gps.lon.toFixed(6)}`;
      navigator.clipboard.writeText(s).then(() => R.toast(t('Coordinates copied'), { sub: s, sound: 'copy' }), () => R.toast(t("Couldn't copy"), { sound: 'error' }));
    });
  }
  if (act === 'clean' && panel) saveClean(panel._doc);
});
/* Esc closes the panel while it shows (not while the editor hides it, nor under a dialog, a menu, the palette or
   Settings, which take their own Esc first) */
const above = () => !!document.querySelector('.overlay.on, .su-ov, .ctx:not([hidden]), #ctx:not([hidden]), .fmenu-o.on, #pal.on') || !!(R.settingsOpen && R.settingsOpen());
document.addEventListener('keydown', e => { if (e.key === 'Escape' && panel && !e.defaultPrevented && panel.getClientRects().length && !above()) { e.preventDefault(); e.stopPropagation(); close(); } }, true);

/* ---------- the clean copy ---------- */
const samePath = (a, b) => { const n = p => String(p).replace(/[\\/]+/g, '/').replace(/[. ]+$/, '').toLowerCase(); return n(a) === n(b); };
const ERR = { not_allowed: () => t('StellarVisor only saves where you choose or in what you opened.'), read_only: () => t('The file is read-only.'), bad_path: () => t('The path is not valid.') };
const errText = e => { const m = (typeof e === 'string' ? e : e && e.message) || t('Unknown error'); return ERR[m] ? ERR[m]() : m; };
let saving = false;   /* a second press while the copy is made or its dialog is open does nothing (two dialogs, two files) */
async function saveClean(d) {
  if (saving) return;
  saving = true;
  try { await saveCleanNow(d); } finally { saving = false; }
}
async function saveCleanNow(d) {
  let r, bytes; try { r = await scan(d); bytes = await bytesOf(d); } catch (e) { R.toast(t("Couldn't read the photo"), { sub: errText(e), sound: 'error' }); return; }
  let out; try { out = R.exif.strip(bytes, r.info.orientation); } catch (e) { out = null; }
  bytes = null;
  if (!out) { R.toast(t("Couldn't make a clean copy"), { sub: t('A clean copy can be made of JPEG, PNG and WebP pictures.'), sound: 'error' }); return; }
  /* checked before it is written: read again, nothing personal may be left */
  const check = await R.exif.read(out.bytes);
  if (check.gps || check.place || check.camera || check.who || check.words || check.thumb || check.taken) { R.toast(t("Couldn't make a clean copy"), { sub: t('Something could not be removed.'), sound: 'error' }); return; }
  const ext = (R.photo && R.photo.wants(d.name) ? '' : R.ext(d.name)) || { jpeg: 'jpg', png: 'png', webp: 'webp' }[out.format];
  const name = t('{name} (clean).{ext}', { name: d.name.replace(/\.[^.]+$/, ''), ext });
  const sub = t('{size} removed · the picture is untouched', { size: R.bytes(out.removed) });
  const mime = { jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' }[out.format];
  if (!NATIVE) {
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([out.bytes], { type: mime })); a.download = name; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000); R.toast(t('Clean copy ready'), { sub: `${name} · ${sub}`, sound: 'success' }); return;
  }
  const label = { jpeg: t('JPEG image'), png: t('PNG image'), webp: t('WebP image') }[out.format];
  let path; try { path = await N.saveDialog(d.node && d.node.real ? d.node.path.replace(/[^\\/]+$/, name) : name, [{ name: label, extensions: [ext] }]); } catch (e) { R.toast(t("Couldn't open the dialog"), { sub: errText(e), sound: 'error' }); return; }
  if (!path) return;
  /* the same file however its path is written: never the original */
  if (d.node && d.node.real && samePath(path, d.node.path)) { R.toast(t('Choose another name'), { sub: t("StellarVisor saves the changes in a copy and doesn't replace the original document."), sound: 'warning' }); return; }
  try {
    const e = await N.writeBytes(path, out.bytes, true);
    const opener = cur && cur.h && cur.h.open;
    R.toast(t('Clean copy saved'), { sub: `${path} · ${sub}`, sound: 'success', action: opener ? t('Open the copy') : undefined, onAction: () => opener(e.path || path) });
  } catch (e) { R.toast(t("Couldn't save"), { sub: errText(e), sound: 'error' }); }
}

/* ---------- the preview's made-up metadata ---------- */
const XMP = `<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description rdf:about=""
 xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:photoshop="http://ns.adobe.com/photoshop/1.0/" xmlns:Iptc4xmpCore="http://iptc.org/std/Iptc4xmpCore/1.0/xmlns/"
 xmlns:mwg-rs="http://www.metadataworkinggroup.com/schemas/regions/" photoshop:City="Innsbruck" photoshop:Country="Austria">
 <dc:creator><rdf:Seq><rdf:li>Alex Rivera</rdf:li></rdf:Seq></dc:creator>
 <dc:subject><rdf:Bag><rdf:li>hiking</rdf:li><rdf:li>summer</rdf:li><rdf:li>Nordkette</rdf:li></rdf:Bag></dc:subject>
 <Iptc4xmpCore:CreatorContactInfo Iptc4xmpCore:CiEmailWork="alex.rivera@example.com"/>
 <mwg-rs:Regions><mwg-rs:RegionList><rdf:Bag><rdf:li><rdf:Description mwg-rs:Name="Sam Rivera" mwg-rs:Type="Face"/></rdf:li></rdf:Bag></mwg-rs:RegionList></mwg-rs:Regions>
</rdf:Description></rdf:RDF></x:xmpmeta>`;
const SAMPLE_META = {
  'IMG_20260814_193512.jpg': { make: 'Google', model: 'Pixel 9 Pro', software: 'HDR+ 1.0.641377693zd', date: '2026:08:14 19:35:12', tz: '+02:00', f: 2.8, fl: 6.9, iso: 64, shutter: 640,
    lat: 47.30752, lon: 11.37906, alt: 1905, dir: 196, utc: [17, 35, 12], utcDate: '2026:08:14', xmp: XMP },
  'City at night.jpg': { make: 'SONY', model: 'ILCE-7M4', software: 'ILCE-7M4 v3.01', date: '2026:11:24 22:08:41', tz: '+01:00', f: 4, fl: 35, iso: 1600, shutter: 30,
    serial: '5123874', lensMake: 'Sony', lens: 'FE 24-70mm F2.8 GM II', lensSerial: '1835201', owner: 'Alex Rivera', artist: 'Alex Rivera', copyright: '© 2026 Alex Rivera' },
};
/* the store's screenshot: the panel beside a photo */
if (R.MOCK) R.MOCK.privacy = () => `<div class="mk-split mk-pvs"><i class="mk-ph big" style="--g:linear-gradient(160deg,#b8d8f2,#6c8fb4 46%,#2c3f5c 47%,#1a2638)"></i>
  <div class="mk-pv"><p class="mk-pv-h">${ic('shieldEye')}<b>${R.t('What this photo reveals')}</b></p><div class="mk-pv-where">${ic('pin')}<span>${R.t('Near {place}', { place: 'Innsbruck' })}</span></div>
  <p><i class="ml" style="width:70%"></i></p><p><i class="ml" style="width:54%"></i></p><p><i class="ml" style="width:62%"></i></p><span class="mk-pv-btn">${R.t('Save a clean copy')}</span></div></div>`;

/* ---------- each image drawn: its button and, with a place inside, a badge in the document's line ---------- */
function badge(I) {
  const meta = document.getElementById('mdMeta'); if (!meta) return;
  const old = document.getElementById('pvChip'); if (old) old.remove();
  if (!I || !(I.gps || I.place)) return;
  const b = document.createElement('button'); b.id = 'pvChip'; b.className = 'pv-chip'; b.dataset.pvt = '1';
  b.title = t('This photo says where it was taken'); b.innerHTML = `${ic('pin')}<span>${t('Location')}</span>`;
  meta.after(b);
}
R.privacy = {
  /* the button in the image viewer's bar (app.js puts it beside Fit) */
  button: () => `<button class="tb pv-btn" data-pvt="1" data-k="image" title="${t('Privacy: what this photo reveals')}" aria-label="${t('Privacy')}" aria-expanded="false">${ic('shieldEye')}<i></i></button>`,
  /* the preview's painted photos (js/imgedit.js R.imgedit.sample): two of them carry made-up metadata, as a phone's and
     a camera's would, to show the panel; the people, the place and the numbers are invented */
  sample(name, url, cv) {
    const o = SAMPLE_META[name]; if (!o) return url;
    const th = document.createElement('canvas'); th.width = 160; th.height = Math.round(160 * cv.height / cv.width); th.getContext('2d').drawImage(cv, 0, 0, th.width, th.height);
    const bytes = R.exif.sampleJpeg(dataBytes(url), R.exif.sampleSpec(o), dataBytes(th.toDataURL('image/jpeg', .7)));
    let s = ''; for (let i = 0; i < bytes.length; i += 32768) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 32768));
    return `data:image/jpeg;base64,${btoa(s)}`;
  },
  attach(d, h = {}) {
    cur = { d, h };
    badge(null);
    const btn = $('[data-pvt].pv-btn'); if (btn) { btn.classList.remove('alert'); btn.classList.toggle('on', !!panel); btn.setAttribute('aria-expanded', String(!!panel)); }
    if (panel && panel._doc !== d) { if (d.url) fillPanel(panel, d); else close(true); }
    if (!d.url) return;
    scan(d).then(({ info }) => {
      if (!cur || cur.d !== d) return;
      const bb = $('[data-pvt].pv-btn'); if (bb) bb.classList.toggle('alert', info.level === 'high');
      badge(info);
    }, () => {});
  },
  close,
};
/* the panel and the badge belong to the image on screen: gone when the reader shows something else */
const mdBody = document.getElementById('mdBody');
if (mdBody) new MutationObserver(() => {
  if (mdBody.querySelector('.imgv')) return;
  if (panel) close(true);
  const c = document.getElementById('pvChip'); if (c) c.remove();
  cur = null;
}).observe(mdBody, { childList: true });
})();
