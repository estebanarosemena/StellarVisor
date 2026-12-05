/* StellarVisor · maps (.geojson, .topojson, .gpx, .kml, .kmz): places, routes, tracks and areas drawn offline on a
   plain projected map (Web Mercator, as web maps use) with a grid of latitudes and longitudes and a scale, since no
   map tiles are ever fetched. Drag to move, the wheel or + and − to zoom, 0 to fit. Beside it every feature with its
   name and properties; a track's distance, climb, highest and lowest points, time and speed, and its elevation
   profile under the map (hover it to find the place). A GPX or KML can be saved as GeoJSON, and the map as a PNG.
   Coordinates that aren't longitude and latitude (a projected GeoJSON) are drawn as they are, without a scale. Read
   only (tools/test.mjs runs the readers). */
'use strict';
(() => {
const R = window.R = window.R || {};
const t = (s, v) => R.t(s, v);
const D = () => R.dd;
const MAX_POINTS = 2e6, EARTH = 6371008.8;
const rad = x => x * Math.PI / 180;
/* the distance in metres between two [lon, lat] */
const hav = (a, b) => { const dl = rad(b[1] - a[1]), dn = rad(b[0] - a[0]), h = Math.sin(dl / 2) ** 2 + Math.cos(rad(a[1])) * Math.cos(rad(b[1])) * Math.sin(dn / 2) ** 2; return 2 * EARTH * Math.asin(Math.min(1, Math.sqrt(h))); };

/* ---------- reading: every format becomes features { name, props: [[k, v]], points: [p], lines: [[p]], polys: [[ring]] }
   with p = [lon, lat, ele, time(ms)] ---------- */
function collector() {
  const C = { features: [], n: 0, cut: false };
  C.add = f => { f.points = f.points || []; f.lines = (f.lines || []).filter(l => l.length); f.polys = (f.polys || []).filter(p => p.length && p[0].length); f.props = f.props || []; if (f.points.length || f.lines.length || f.polys.length || f.props.length) C.features.push(f); };
  /* a position, if it is one (and while the budget lasts) */
  C.pt = (x, y, z, tm) => { if (!(isFinite(x) && isFinite(y))) return null; if (++C.n > MAX_POINTS) { C.cut = true; return null; } return [+x, +y, isFinite(z) && z !== null && z !== '' ? +z : NaN, tm == null || isNaN(tm) ? NaN : tm]; };
  return C;
}
const propList = o => (o && typeof o === 'object' ? Object.entries(o).slice(0, 400).map(([k, v]) => [k, v === null || typeof v !== 'object' ? String(v ?? '') : JSON.stringify(v).slice(0, 2000)]) : []);
const nameOf = props => { for (const k of ['name', 'Name', 'NAME', 'title', 'Title', 'label', 'id', 'ID']) { const p = props.find(x => x[0] === k && x[1]); if (p) return p[1]; } return ''; };

function geojson(j, C) {
  if (j && j.type === 'Topology') return topojson(j, C);
  const ring = r => (Array.isArray(r) ? r.map(c => (Array.isArray(c) ? C.pt(c[0], c[1], c[2]) : null)).filter(Boolean) : []);
  const geom = (g, f, depth = 0) => {
    if (!g || typeof g !== 'object' || depth > 32) return;
    const c = g.coordinates;
    switch (g.type) {
      case 'Point': { const p = Array.isArray(c) ? C.pt(c[0], c[1], c[2]) : null; if (p) f.points.push(p); break; }
      case 'MultiPoint': for (const p of ring(c)) f.points.push(p); break;  /* (not push(...): 300 000 points are too many arguments) */
      case 'LineString': f.lines.push(ring(c)); break;
      case 'MultiLineString': if (Array.isArray(c)) c.forEach(l => f.lines.push(ring(l))); break;
      case 'Polygon': if (Array.isArray(c)) f.polys.push(c.map(ring)); break;
      case 'MultiPolygon': if (Array.isArray(c)) c.forEach(p => { if (Array.isArray(p)) f.polys.push(p.map(ring)); }); break;
      case 'GeometryCollection': if (Array.isArray(g.geometries)) g.geometries.forEach(x => geom(x, f, depth + 1)); break;
      default:
    }
  };
  const feature = x => { const f = { props: propList(x.properties), points: [], lines: [], polys: [] }; if (x.id != null && !f.props.some(p => p[0] === 'id')) f.props.unshift(['id', String(x.id)]); geom(x.geometry, f); f.name = nameOf(f.props); C.add(f); };
  if (!j || typeof j !== 'object') throw new Error('bad_geo');
  if (j.type === 'FeatureCollection') { if (!Array.isArray(j.features)) throw new Error('bad_geo'); j.features.forEach(x => x && feature(x)); }
  else if (j.type === 'Feature') feature(j);
  else if (typeof j.type === 'string' && (j.coordinates || j.geometries)) feature({ geometry: j });
  else if (Array.isArray(j)) j.forEach(x => x && x.type === 'Feature' && feature(x));
  else throw new Error('bad_geo');
}
function topojson(topo, C) {
  const tr = topo.transform && Array.isArray(topo.transform.scale) && Array.isArray(topo.transform.translate) ? topo.transform : null, sx = tr ? tr.scale[0] : 1, sy = tr ? tr.scale[1] : 1, tx = tr ? tr.translate[0] : 0, ty = tr ? tr.translate[1] : 0;
  const arcs = (Array.isArray(topo.arcs) ? topo.arcs : []).map(a => { let x = 0, y = 0; return (Array.isArray(a) ? a : []).map(p => { if (tr) { x += p[0]; y += p[1]; return [x * sx + tx, y * sy + ty]; } return [p[0], p[1]]; }); });
  const arc = i => (i >= 0 ? arcs[i] || [] : (arcs[~i] || []).slice().reverse());
  const line = ids => { const out = []; (Array.isArray(ids) ? ids : []).forEach((i, k) => { const a = arc(i); for (let m = k ? 1 : 0; m < a.length; m++) { const p = C.pt(a[m][0], a[m][1]); if (p) out.push(p); } }); return out; };
  const A = x => (Array.isArray(x) ? x : []);
  const pos = c => (Array.isArray(c) ? C.pt(tr ? c[0] * sx + tx : c[0], tr ? c[1] * sy + ty : c[1]) : null);
  const geom = (g, f, depth = 0) => {
    if (!g || depth > 32) return;
    switch (g.type) {
      case 'Point': { const p = pos(g.coordinates); if (p) f.points.push(p); break; }
      case 'MultiPoint': A(g.coordinates).forEach(c => { const p = pos(c); if (p) f.points.push(p); }); break;
      case 'LineString': f.lines.push(line(g.arcs)); break;
      case 'MultiLineString': A(g.arcs).forEach(a => f.lines.push(line(a))); break;
      case 'Polygon': f.polys.push(A(g.arcs).map(line)); break;
      case 'MultiPolygon': A(g.arcs).forEach(p => f.polys.push(A(p).map(line))); break;
      case 'GeometryCollection': A(g.geometries).forEach(x => { if (!x) return; if (depth === 0) { const f2 = { props: propList(x.properties), points: [], lines: [], polys: [] }; geom(x, f2, 1); f2.name = nameOf(f2.props); C.add(f2); } else geom(x, f, depth + 1); }); break;
      default:
    }
  };
  for (const [layer, obj] of Object.entries(topo.objects || {})) {
    if (obj && obj.type === 'GeometryCollection') { const from = C.features.length; geom(obj, { props: [], points: [], lines: [], polys: [] }, 0); C.features.slice(from).forEach(x => x.props.unshift([t('Layer'), layer])); }
    else if (obj) { const f = { props: [[t('Layer'), layer], ...propList(obj.properties)], points: [], lines: [], polys: [] }; geom(obj, f, 1); f.name = nameOf(f.props) || layer; C.add(f); }
  }
}
function gpx(text, C) {
  const X = R.oxml, root = X.rootOf(X.parse(text));
  if (!root || X.ln(root) !== 'gpx') throw new Error('bad_geo');
  const pt = el => C.pt(+X.attr(el, 'lon'), +X.attr(el, 'lat'), parseFloat(X.val(el, 'ele')), Date.parse(X.val(el, 'time')));
  const props = el => ['name', 'desc', 'cmt', 'type', 'sym', 'src', 'number'].map(k => [k, X.val(el, k)]).filter(p => p[1]);
  for (const w of X.kids(root, 'wpt')) { const p = pt(w); C.add({ name: X.val(w, 'name'), kind: 'wpt', props: props(w), points: p ? [p] : [] }); }
  for (const r of X.kids(root, 'rte')) C.add({ name: X.val(r, 'name'), kind: 'rte', props: props(r), lines: [X.kids(r, 'rtept').map(pt).filter(Boolean)] });
  for (const k of X.kids(root, 'trk')) C.add({ name: X.val(k, 'name'), kind: 'trk', props: props(k), lines: X.kids(k, 'trkseg').map(s => X.kids(s, 'trkpt').map(pt).filter(Boolean)) });
  const meta = X.kid(root, 'metadata');
  return { title: meta ? X.val(meta, 'name') : '', creator: X.attr(root, 'creator') || '' };
}
function kml(text, C) {
  const X = R.oxml, root = X.rootOf(X.parse(text));
  if (!root || X.ln(root) !== 'kml') throw new Error('bad_geo');
  const coords = s => String(s || '').trim().split(/\s+/).map(c => { const v = c.split(','); return C.pt(+v[0], +v[1], parseFloat(v[2])); }).filter(Boolean);
  const plain = s => String(s || '').replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').replace(/[ \t]+/g, ' ').trim();
  const geom = (el, f, depth = 0) => {
    if (depth > 32) return;
    for (const g of X.kids(el)) {
      const n = X.ln(g);
      if (n === 'Point') { for (const p of coords(X.val(g, 'coordinates'))) f.points.push(p); }
      else if (n === 'LineString' || n === 'LinearRing') f.lines.push(coords(X.val(g, 'coordinates')));
      else if (n === 'Polygon') { const outer = X.path(g, 'outerBoundaryIs/LinearRing'), inner = X.kids(g, 'innerBoundaryIs').map(b => X.kid(b, 'LinearRing')).filter(Boolean); if (outer) f.polys.push([coords(X.val(outer, 'coordinates')), ...inner.map(r => coords(X.val(r, 'coordinates')))]); }
      else if (n === 'MultiGeometry' || n === 'MultiTrack') geom(g, f, depth + 1);
      else if (n === 'Track') { const whens = X.kids(g, 'when').map(w => Date.parse(X.text(w))), cs = X.kids(g, 'coord'); f.lines.push(cs.map((c, i) => { const v = X.text(c).trim().split(/\s+/); return C.pt(+v[0], +v[1], parseFloat(v[2]), whens[i]); }).filter(Boolean)); }
    }
  };
  const walk = (el, folder, depth) => {
    if (depth > 64) return;
    for (const x of X.kids(el)) {
      const n = X.ln(x);
      if (n === 'Placemark') {
        const props = [];
        const desc = plain(X.val(x, 'description')); if (desc) props.push([t('Description'), desc.slice(0, 4000)]);
        if (folder) props.push([t('Folder'), folder]);
        const ext = X.kid(x, 'ExtendedData');
        if (ext) { for (const d of X.all(ext, 'Data')) props.push([X.attr(d, 'name') || '', X.val(d, 'value')]); for (const s of X.all(ext, 'SimpleData')) props.push([X.attr(s, 'name') || '', X.text(s)]); }
        const f = { name: X.val(x, 'name'), props, points: [], lines: [], polys: [] };
        geom(x, f); C.add(f);
      } else if (n === 'Folder' || n === 'Document') walk(x, [folder, X.val(x, 'name')].filter(Boolean).join(' › '), depth + 1);
    }
  };
  walk(root, '', 0);
  const doc = X.kid(root, 'Document');
  return { title: doc ? X.val(doc, 'name') : '' };
}
async function open(buf, name = '') {
  const e = String(name).toLowerCase().replace(/^.*\./, ''), C = collector();
  let b = buf instanceof Uint8Array ? buf : new Uint8Array(buf), fmt = e, meta = {};
  if (e === 'kmz' || (b[0] === 0x50 && b[1] === 0x4B)) {
    const z = await R.zip.open(b), all = z.all.filter(f => /\.kml$/i.test(f.name)).sort((a, x) => (/(^|\/)doc\.kml$/i.test(x.name) ? 1 : 0) - (/(^|\/)doc\.kml$/i.test(a.name) ? 1 : 0) || a.name.length - x.name.length);
    if (!all.length) throw new Error(t('This KMZ has no KML map inside.'));
    b = await z.read(all[0]); fmt = 'kmz';
  }
  const text = R.oxml.decode(b).replace(/^﻿/, '');
  try {
    if (/^\s*[[{]/.test(text)) { geojson(JSON.parse(text), C); fmt = /"type"\s*:\s*"Topology"/.test(text.slice(0, 4096)) ? 'topojson' : 'geojson'; }
    else if (/<gpx[\s>]/.test(text.slice(0, 4096))) { meta = gpx(text, C); fmt = 'gpx'; }
    else if (/<kml[\s>]/.test(text.slice(0, 4096))) { meta = kml(text, C); if (fmt !== 'kmz') fmt = 'kml'; }
    else throw new Error('bad_geo');
  } catch (err) {
    if (err && err.message === 'too_big') throw new Error(t('This map is too large to show.'));
    if (err instanceof SyntaxError || (err && err.message === 'bad_geo')) throw new Error(t("This isn't a map StellarVisor can read (GeoJSON, TopoJSON, GPX, KML or KMZ), or it is damaged."));
    throw err;
  }
  const V = { name, fmt, features: C.features, cut: C.cut, points: C.n, title: meta.title || '', creator: meta.creator || '' };
  finish(V);
  return V;
}
/* bounds, whether the coordinates are longitude and latitude, and each track's figures */
function finish(V) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const each = (f, fn) => { f.points.forEach(fn); f.lines.forEach(l => l.forEach(fn)); f.polys.forEach(p => p.forEach(r => r.forEach(fn))); };
  for (const f of V.features) {
    let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
    each(f, p => { if (p[0] < a) a = p[0]; if (p[0] > c) c = p[0]; if (p[1] < b) b = p[1]; if (p[1] > d) d = p[1]; });
    f.bbox = [a, b, c, d];
    if (a < x0) x0 = a; if (b < y0) y0 = b; if (c > x1) x1 = c; if (d > y1) y1 = d;
    f.track = f.lines.length ? trackOf(f.lines) : null;
  }
  V.bbox = [x0, y0, x1, y1];
  V.geo = !(x0 < -180.5 || x1 > 180.5 || y0 < -90.5 || y1 > 90.5);
  if (!V.geo) for (const f of V.features) if (f.track) f.track = null;
  V.empty = !isFinite(x0);
}
/* a line's figures: length, climb and descent (changes under 3 m are noise), highest and lowest, time and speed */
function trackOf(lines) {
  let dist = 0, up = 0, down = 0, hi = -Infinity, lo = Infinity, t0 = NaN, t1 = NaN, moving = 0, n = 0;
  /* the profile keeps at most 50 000 points, spread over the whole track (a day recorded every second is more), and
     always its last one, so it ends where the track ends */
  const prof = [], total = lines.reduce((s, l) => s + l.length, 0), every = Math.max(1, Math.ceil(total / 50000));
  for (const l of lines) {
    let ref = NaN;
    for (let i = 0; i < l.length; i++) {
      const p = l[i];
      if (i) { const d = hav(l[i - 1], p); dist += d; const dt = (p[3] - l[i - 1][3]) / 1000; if (dt > 0 && d / dt > .5 && d / dt < 100) moving += dt; }
      if (!isNaN(p[2])) { if (p[2] > hi) hi = p[2]; if (p[2] < lo) lo = p[2]; if (isNaN(ref)) ref = p[2]; else if (p[2] - ref >= 3) { up += p[2] - ref; ref = p[2]; } else if (ref - p[2] >= 3) { down += ref - p[2]; ref = p[2]; } }
      if (!isNaN(p[3])) { if (isNaN(t0) || p[3] < t0) t0 = p[3]; if (isNaN(t1) || p[3] > t1) t1 = p[3]; }
      if (n % every === 0 || n === total - 1) prof.push(dist, p[2], p[0], p[1]);
      n++;
    }
  }
  const time = !isNaN(t0) && t1 > t0 ? t1 - t0 : 0;
  return { dist, up, down, hi: isFinite(hi) ? hi : NaN, lo: isFinite(lo) ? lo : NaN, t0, t1, time, moving: moving * 1000, n, prof: Float64Array.from(prof), hasEle: isFinite(hi) };
}

/* ---------- units: metric, or miles and feet ---------- */
const imperialDefault = () => /^en-US$/i.test(R.i18n ? R.i18n.locale : '');
const lenText = (m, imp) => { const dd = D(); if (imp) { const mi = m / 1609.344; return mi < .2 ? `${dd.num(m / .3048)} ft` : `${dd.num(mi, mi < 10 ? 2 : 1)} mi`; } return m < 1000 ? `${dd.num(m)} m` : `${dd.num(m / 1000, m < 10000 ? 2 : 1)} km`; };
const eleText = (m, imp) => (isNaN(m) ? '—' : imp ? `${D().num(m / .3048)} ft` : `${D().num(m)} m`);
const speedText = (mps, imp) => (imp ? `${D().num(mps * 2.236936, 1)} mph` : `${D().num(mps * 3.6, 1)} km/h`);

/* ---------- the projection: Web Mercator in units of the world's width (0 to 1), or the plane as it is ---------- */
const MAXLAT = 85.05112878;
const projX = (V, lon) => (V.geo ? (lon + 180) / 360 : lon);
const projY = (V, lat) => { if (!V.geo) return -lat; const s = Math.sin(rad(Math.max(-MAXLAT, Math.min(MAXLAT, lat)))); return .5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI); };
const unprojY = y => (Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180) / Math.PI;

function render(d, ctx) {
  const V = d.view, dd = D(), esc = dd.esc;
  const ui = d.ui || (d.ui = { sel: V.features.findIndex(f => f.track && f.track.n > 1), imp: imperialDefault(), cam: null, more: 0 });
  if (ui.sel < 0) ui.sel = null;
  const FMTN = { geojson: 'GeoJSON', topojson: 'TopoJSON', gpx: 'GPX', kml: 'KML', kmz: 'KMZ' };
  const kinds = f => [f.points.length ? (f.points.length === 1 ? t('Place') : t('{n} places', { n: dd.num(f.points.length) })) : '', f.lines.length ? (f.kind === 'rte' ? t('Route') : f.kind === 'trk' ? t('Track') : t('Line')) : '', f.polys.length ? t('Area') : ''].filter(Boolean).join(' · ');
  const label = (f, i) => f.name || `${kinds(f) || t('Feature')} ${i + 1}`;
  ctx.body.className = 'pages';
  ctx.body.innerHTML = `<div class="pg md-body wide dd-pg geo-pg">
    <header class="dd-head"><div class="dd-bar">
      <b class="geo-title">${dd.ICON('map')}<span>${esc(V.title || d.name)}</span></b><span class="dd-fmt">${esc(FMTN[V.fmt] || V.fmt)}</span><span class="sb-sp"></span>
      <label class="geo-units">${esc(t('Units'))} <select class="wsel" data-geounits aria-label="${esc(t('Units'))}"><option value="m"${ui.imp ? '' : ' selected'}>${esc(t('Metric'))}</option><option value="i"${ui.imp ? ' selected' : ''}>${esc(t('Imperial'))}</option></select></label>
      ${V.fmt !== 'geojson' ? `<button class="btn sec sm" data-geojson title="${esc(t('Save it as a GeoJSON file'))}">${dd.ICON('down')}${esc(t('Save as GeoJSON'))}</button>` : ''}
      <button class="btn sec sm" data-geopng title="${esc(t('Save the map as a PNG picture'))}">${dd.ICON('img')}PNG</button></div></header>
    ${V.cut ? `<p class="dd-note">${dd.ICON('shield')}<span>${esc(t('Only the first {n} points are shown.', { n: dd.num(MAX_POINTS) }))}</span></p>` : ''}
    ${!V.geo && !V.empty ? `<p class="dd-note">${dd.ICON('shield')}<span>${esc(t("These coordinates aren't longitude and latitude: the map is drawn as they are, without a scale."))}</span></p>` : ''}
    ${V.empty ? `<div class="es es-sm"><b>${esc(t('Nothing to draw'))}</b><p>${esc(t('This file has no places, lines or areas.'))}</p></div>` : `<div class="geo-main">
      <div class="geo-left"><div class="geo-map" tabindex="0" role="application" aria-label="${esc(t('Map: drag to move, the wheel or + and − to zoom, 0 to fit'))}"><canvas></canvas>
        <div class="geo-zoom"><button class="tb" data-geoz="1" title="${esc(t('Zoom in'))}" aria-label="${esc(t('Zoom in'))}">${dd.ICON('plus')}</button><button class="tb" data-geoz="-1" title="${esc(t('Zoom out'))}" aria-label="${esc(t('Zoom out'))}">${dd.ICON('minus')}</button><button class="tb" data-geofit title="${esc(t('Fit to the map (0)'))}" aria-label="${esc(t('Fit to the map'))}">${dd.ICON('expand')}</button></div>
        <span class="geo-tip" hidden></span><span class="geo-ll" aria-hidden="true"></span></div>
        <div class="geo-track"></div></div>
      <aside class="geo-side"><h4>${esc(t('Features'))} <em>${dd.num(V.features.length)}</em></h4><div class="geo-list" role="listbox" aria-label="${esc(t('Features'))}"></div><div class="geo-props"></div></aside></div>`}
  </div>`;
  const root = ctx.body.querySelector('.geo-pg');
  const stats = [[dd.num(V.features.length), V.features.length === 1 ? t('feature') : t('features')], [dd.num(V.points), V.points === 1 ? t('point') : t('points')], [FMTN[V.fmt] || V.fmt, t('format')]];
  root.addEventListener('click', async e => {
    if (e.target.closest('[data-geojson]')) ctx.save(new TextEncoder().encode(toGeoJson(V)), `${d.name.replace(/\.[^.]+$/, '')}.geojson`, { name: 'GeoJSON', extensions: ['geojson'] }, 'application/geo+json');
    if (e.target.closest('[data-geopng]')) { const cv = root.querySelector('canvas'); if (cv) cv.toBlob(async b => { if (b) ctx.save(new Uint8Array(await b.arrayBuffer()), `${d.name.replace(/\.[^.]+$/, '')}.png`, { name: 'PNG', extensions: ['png'] }, 'image/png'); }, 'image/png'); }
  });
  root.querySelector('[data-geounits]').addEventListener('change', e => { ui.imp = e.target.value === 'i'; R.sound && R.sound('tab_switch'); side(); track(); draw(); });
  if (V.empty) return { stats, toc: [] };

  /* ---- the map ---- */
  const box = root.querySelector('.geo-map'), cv = box.querySelector('canvas'), g = cv.getContext('2d'), tip = box.querySelector('.geo-tip'), ll = box.querySelector('.geo-ll');
  const P = V.features.map(f => ({
    pts: f.points.map(p => [projX(V, p[0]), projY(V, p[1])]),
    lines: f.lines.map(l => { const a = new Float64Array(l.length * 2); l.forEach((p, i) => { a[i * 2] = projX(V, p[0]); a[i * 2 + 1] = projY(V, p[1]); }); return a; }),
    polys: f.polys.map(p => p.map(r => { const a = new Float64Array(r.length * 2); r.forEach((q, i) => { a[i * 2] = projX(V, q[0]); a[i * 2 + 1] = projY(V, q[1]); }); return a; })),
    bb: [projX(V, f.bbox[0]), projY(V, f.bbox[3]), projX(V, f.bbox[2]), projY(V, f.bbox[1])],
  }));
  /* the colours of the theme, as the canvas can use them */
  const probe = document.createElement('i'); probe.style.display = 'none'; root.appendChild(probe);
  const col = v => { probe.style.color = `var(${v})`; return getComputedStyle(probe).color; };
  let C = {};
  const colours = () => { C = { line: col('--accent2'), sel: col('--accent'), area: col('--ok'), pt: col('--warn'), grid: col('--line'), text: col('--faint'), ink: col('--ink'), bg: col('--sheet-bg') }; };
  colours();
  let W = 0, H = 0, dpr = 1;
  const cam = ui.cam || (ui.cam = { x: .5, y: .5, s: 256 });
  const fit = bb => {
    const [a, b, c, e] = bb, w = c - a, h = e - b;
    cam.x = (a + c) / 2; cam.y = (b + e) / 2;
    /* a single place: close enough to see its streets (about 1:20 000); otherwise the bounds with a margin */
    cam.s = w < 1e-12 && h < 1e-12 ? (V.geo ? 256 * 2 ** 15 : 1) : Math.min((W - 60) / Math.max(w, 1e-12), (H - 60) / Math.max(h, 1e-12));
    if (!isFinite(cam.s) || cam.s <= 0) cam.s = 256;
    if (V.geo) cam.s = Math.min(cam.s, 256 * 2 ** 21);
  };
  const all = P.reduce((a, p) => [Math.min(a[0], p.bb[0]), Math.min(a[1], p.bb[1]), Math.max(a[2], p.bb[2]), Math.max(a[3], p.bb[3])], [Infinity, Infinity, -Infinity, -Infinity]);
  const sx = x => (x - cam.x) * cam.s + W / 2, sy = y => (y - cam.y) * cam.s + H / 2;
  const ux = px => (px - W / 2) / cam.s + cam.x, uy = py => (py - H / 2) / cam.s + cam.y;
  const size = () => { dpr = Math.min(2, window.devicePixelRatio || 1); W = Math.max(200, Math.round(box.clientWidth)); H = Math.max(200, Math.round(box.clientHeight)); cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); cv.style.width = `${W}px`; cv.style.height = `${H}px`; };
  let hover = null, mark = null, raf = 0;
  const draw = () => { if (raf) return; raf = requestAnimationFrame(() => { raf = 0; paint(); }); };
  const path = (a, close) => { let lx = NaN, ly = NaN; for (let i = 0; i < a.length; i += 2) { const x = sx(a[i]), y = sy(a[i + 1]); if (i && Math.abs(x - lx) < .6 && Math.abs(y - ly) < .6 && i < a.length - 2) continue; if (i) g.lineTo(x, y); else g.moveTo(x, y); lx = x; ly = y; } if (close) g.closePath(); };
  const onScreen = bb => !(sx(bb[2]) < -20 || sx(bb[0]) > W + 20 || sy(bb[3]) < -20 || sy(bb[1]) > H + 20);
  function grid() {
    /* a step that gives four to ten lines across */
    const span = Math.abs(V.geo ? (ux(W) - ux(0)) * 360 : ux(W) - ux(0)), steps = [1e-4, 2e-4, 5e-4, .001, .002, .005, .01, .02, .05, .1, .2, .5, 1, 2, 5, 10, 15, 30, 45, 90, 1e3, 1e4, 1e5, 1e6, 1e7];
    const step = steps.find(s => span / s <= 8) || 1e7;
    g.strokeStyle = C.grid; g.lineWidth = 1; g.fillStyle = C.text; g.font = '11px Onest, system-ui, sans-serif';
    const dec = step >= 1 ? 0 : Math.min(4, Math.ceil(-Math.log10(step)));
    const lon0 = V.geo ? ux(0) * 360 - 180 : ux(0), lon1 = V.geo ? ux(W) * 360 - 180 : ux(W);
    g.beginPath();
    for (let v = Math.ceil(lon0 / step) * step, k = 0; v <= lon1 && k < 60; v += step, k++) { const x = Math.round(sx(projX(V, v))) + .5; g.moveTo(x, 0); g.lineTo(x, H); }
    const la0 = V.geo ? unprojY(Math.min(1, Math.max(0, uy(H)))) : -uy(H), la1 = V.geo ? unprojY(Math.min(1, Math.max(0, uy(0)))) : -uy(0);
    for (let v = Math.ceil(la0 / step) * step, k = 0; v <= la1 && k < 60; v += step, k++) { const y = Math.round(sy(projY(V, v))) + .5; g.moveTo(0, y); g.lineTo(W, y); }
    g.stroke();
    for (let v = Math.ceil(lon0 / step) * step, k = 0; v <= lon1 && k < 60; v += step, k++) g.fillText(`${v.toFixed(dec)}${V.geo ? '°' : ''}`, sx(projX(V, v)) + 3, H - 6);
    for (let v = Math.ceil(la0 / step) * step, k = 0; v <= la1 && k < 60; v += step, k++) g.fillText(`${v.toFixed(dec)}${V.geo ? '°' : ''}`, 4, sy(projY(V, v)) - 3);
  }
  function scale() {
    if (!V.geo) return;
    const lat = unprojY(Math.min(1, Math.max(0, cam.y))), mpp = Math.cos(rad(lat)) * 2 * Math.PI * EARTH / cam.s, wantM = mpp * 110;
    /* a round length in the unit that reads best: feet or miles, metres or kilometres */
    const unit = ui.imp ? (wantM / 1609.344 >= .2 ? 1609.344 : .3048) : (wantM >= 1000 ? 1000 : 1);
    const want = wantM / unit, p = 10 ** Math.floor(Math.log10(want)), nice = [1, 2, 5, 10].map(k => k * p).filter(k => k <= want).pop() || p;
    const px = nice * unit / mpp, x = W - px - 16, y = H - 16;
    g.strokeStyle = C.ink; g.lineWidth = 2; g.beginPath(); g.moveTo(x, y - 5); g.lineTo(x, y); g.lineTo(x + px, y); g.lineTo(x + px, y - 5); g.stroke();
    g.fillStyle = C.ink; g.font = '600 11px Onest, system-ui, sans-serif'; g.textAlign = 'center';
    g.fillText(`${D().num(nice, nice < 1 ? Math.min(4, Math.ceil(-Math.log10(nice))) : 0)} ${{ 1609.344: 'mi', .3048: 'ft', 1000: 'km', 1: 'm' }[unit]}`, x + px / 2, y - 7); g.textAlign = 'left';
  }
  function feature(i, on) {
    const p = P[i]; if (!onScreen(p.bb)) return;
    for (const poly of p.polys) { g.beginPath(); for (const r of poly) path(r, true); g.fillStyle = on ? C.sel : C.area; g.globalAlpha = on ? .32 : .2; g.fill('evenodd'); g.globalAlpha = 1; g.strokeStyle = on ? C.sel : C.area; g.lineWidth = on ? 2.5 : 1.4; g.stroke(); }
    for (const l of p.lines) { g.beginPath(); path(l); g.strokeStyle = on ? C.sel : C.line; g.lineWidth = on ? 3.5 : 2.2; g.lineJoin = 'round'; g.lineCap = 'round'; g.stroke(); }
    for (const q of p.pts) { const x = sx(q[0]), y = sy(q[1]); if (x < -10 || x > W + 10 || y < -10 || y > H + 10) continue; g.beginPath(); g.arc(x, y, on ? 6 : 4.5, 0, Math.PI * 2); g.fillStyle = on ? C.sel : C.pt; g.fill(); g.lineWidth = 1.5; g.strokeStyle = C.bg; g.stroke(); }
  }
  function paint() {
    if (!box.isConnected) return;
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
    grid();
    for (let i = 0; i < P.length; i++) if (i !== ui.sel && i !== hover) feature(i, false);
    if (hover != null && hover !== ui.sel) feature(hover, true);
    if (ui.sel != null) feature(ui.sel, true);
    /* the place the profile points at */
    if (mark) { const x = sx(projX(V, mark[0])), y = sy(projY(V, mark[1])); g.beginPath(); g.arc(x, y, 7, 0, Math.PI * 2); g.fillStyle = C.bg; g.fill(); g.lineWidth = 3; g.strokeStyle = C.sel; g.stroke(); }
    scale();
  }
  /* the feature under the pointer: a place within 8 px, a line within 6, an area that holds it */
  const segDist = (px, py, ax, ay, bx, by) => { const dx = bx - ax, dy = by - ay, l = dx * dx + dy * dy; let k = l ? ((px - ax) * dx + (py - ay) * dy) / l : 0; k = Math.max(0, Math.min(1, k)); const x = ax + k * dx - px, y = ay + k * dy - py; return Math.sqrt(x * x + y * y); };
  const inside = (r, x, y) => { let c = false; for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) { const yi = r[i + 1], yj = r[j + 1]; if ((yi > y) !== (yj > y) && x < (r[j] - r[i]) * (y - yi) / (yj - yi) + r[i]) c = !c; } return c; };
  function hit(mx, my) {
    const x = ux(mx), y = uy(my), tol = 8 / cam.s;
    let best = null, bd = Infinity;
    for (let i = P.length - 1; i >= 0; i--) {
      const p = P[i]; if (x < p.bb[0] - tol || x > p.bb[2] + tol || y < p.bb[1] - tol || y > p.bb[3] + tol) continue;
      for (const q of p.pts) { const dd2 = Math.hypot(sx(q[0]) - mx, sy(q[1]) - my); if (dd2 < 8 && dd2 < bd) { bd = dd2; best = i; } }
      for (const l of p.lines) for (let k = 2; k < l.length && k < 400000; k += 2) { const dd2 = segDist(mx, my, sx(l[k - 2]), sy(l[k - 1]), sx(l[k]), sy(l[k + 1])); if (dd2 < 6 && dd2 + 1 < bd) { bd = dd2 + 1; best = i; } }
      if (best == null) for (const poly of p.polys) { let c = false; for (const r of poly) if (inside(r, x, y)) c = !c; if (c) { best = i; bd = 7; } }
    }
    return best;
  }
  /* moving, zooming */
  const zoomAt = (k, mx = W / 2, my = H / 2) => { const x = ux(mx), y = uy(my); cam.s = Math.max(1e-6, Math.min(V.geo ? 256 * 2 ** 24 : 1e12, cam.s * k)); cam.x = x - (mx - W / 2) / cam.s; cam.y = y - (my - H / 2) / cam.s; draw(); };
  let drag = null;
  box.addEventListener('pointerdown', e => { if (e.button !== 0 || e.target.closest('button')) return; drag = { x: e.clientX, y: e.clientY, cx: cam.x, cy: cam.y, moved: false }; box.setPointerCapture(e.pointerId); });
  box.addEventListener('pointermove', e => {
    const r = cv.getBoundingClientRect(), mx = (e.clientX - r.left) * W / r.width, my = (e.clientY - r.top) * H / r.height;
    if (drag) { const dx = e.clientX - drag.x, dy = e.clientY - drag.y; if (Math.abs(dx) + Math.abs(dy) > 3) drag.moved = true; cam.x = drag.cx - dx * W / r.width / cam.s; cam.y = drag.cy - dy * H / r.height / cam.s; draw(); return; }
    const h = hit(mx, my); if (h !== hover) { hover = h; box.style.cursor = h != null ? 'pointer' : ''; draw(); }
    if (h != null) { tip.hidden = false; tip.textContent = label(V.features[h], h); tip.style.left = `${Math.min(W - 160, mx + 14)}px`; tip.style.top = `${my + 14}px`; } else tip.hidden = true;
    if (V.geo) { const lon = ux(mx) * 360 - 180, lat = unprojY(Math.min(1, Math.max(0, uy(my)))); ll.textContent = `${lat.toFixed(5)}, ${lon.toFixed(5)}`; }
  });
  box.addEventListener('pointerup', e => { const was = drag; drag = null; if (was && !was.moved) { const r = cv.getBoundingClientRect(), h = hit((e.clientX - r.left) * W / r.width, (e.clientY - r.top) * H / r.height); if (h !== ui.sel) select(h, false); } });
  box.addEventListener('pointerleave', () => { if (hover != null) { hover = null; draw(); } tip.hidden = true; });
  box.addEventListener('wheel', e => { e.preventDefault(); const r = cv.getBoundingClientRect(); zoomAt(Math.exp(-e.deltaY * (e.deltaMode ? 40 : 1) * .0015), (e.clientX - r.left) * W / r.width, (e.clientY - r.top) * H / r.height); }, { passive: false });
  box.addEventListener('dblclick', e => { const r = cv.getBoundingClientRect(); zoomAt(2, (e.clientX - r.left) * W / r.width, (e.clientY - r.top) * H / r.height); });
  box.addEventListener('keydown', e => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const step = 60 / cam.s, k = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
    if (k) { e.preventDefault(); cam.x += k[0]; cam.y += k[1]; draw(); return; }
    if (e.key === '+' || e.key === '=') { e.preventDefault(); zoomAt(1.5); } else if (e.key === '-') { e.preventDefault(); zoomAt(1 / 1.5); } else if (e.key === '0') { e.preventDefault(); fit(all); draw(); }
  });
  root.querySelector('.geo-zoom').addEventListener('click', e => { const z = e.target.closest('[data-geoz]'); if (z) { zoomAt(+z.dataset.geoz > 0 ? 1.6 : 1 / 1.6); R.sound && R.sound('focus_move'); } if (e.target.closest('[data-geofit]')) { fit(ui.sel != null ? P[ui.sel].bb : all); draw(); R.sound && R.sound('focus_move'); } });

  /* ---- the side: the features and the chosen one's properties ---- */
  const listBox = root.querySelector('.geo-list'), propsBox = root.querySelector('.geo-props');
  const LIST = 1500;
  function side() {
    const shown = V.features.slice(0, LIST * (ui.more + 1));
    listBox.innerHTML = shown.map((f, i) => `<button class="geo-it${ui.sel === i ? ' on' : ''}" role="option" aria-selected="${ui.sel === i}" data-geoi="${i}"><i class="${f.polys.length ? 'a' : f.lines.length ? 'l' : 'p'}"></i><span><b>${esc(label(f, i))}</b><small>${esc(kinds(f))}${f.track && f.track.dist ? ` · ${esc(lenText(f.track.dist, ui.imp))}` : ''}</small></span></button>`).join('')
      + (V.features.length > shown.length ? `<button class="btn ghost sm" data-geomore>${esc(t('Show {n} more', { n: dd.num(Math.min(LIST, V.features.length - shown.length)) }))}</button>` : '');
    const f = ui.sel != null ? V.features[ui.sel] : null;
    propsBox.innerHTML = f ? `<h4>${esc(label(f, ui.sel))}</h4>${f.props.length ? `<dl class="dd-pairs">${f.props.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl>` : `<p class="dd-faint">${esc(t('No properties.'))}</p>`}
      ${f.points.length === 1 && V.geo ? `<p class="dd-faint mono">${f.points[0][1].toFixed(6)}, ${f.points[0][0].toFixed(6)}${isNaN(f.points[0][2]) ? '' : ` · ${esc(eleText(f.points[0][2], ui.imp))}`}</p>` : ''}` : `<p class="dd-faint">${esc(t('Pick a feature on the map or in the list to see its properties.'))}</p>`;
  }
  listBox.addEventListener('click', e => { if (e.target.closest('[data-geomore]')) { ui.more++; side(); return; } const b = e.target.closest('[data-geoi]'); if (b) select(+b.dataset.geoi, true); });
  listBox.addEventListener('keydown', e => { const b = e.target.closest('[data-geoi]'); if (!b) return; const to = e.key === 'ArrowDown' ? b.nextElementSibling : e.key === 'ArrowUp' ? b.previousElementSibling : null; if (to && to.dataset.geoi != null) { e.preventDefault(); to.focus(); select(+to.dataset.geoi, true, true); } });
  function select(i, zoom, keepFocus) {
    ui.sel = i; R.sound && R.sound(i == null ? 'panel_close' : 'tab_switch');
    if (zoom && i != null) { const bb = P[i].bb, pt = bb[2] - bb[0] < 1e-12 && bb[3] - bb[1] < 1e-12; if (pt) { cam.x = bb[0]; cam.y = bb[1]; cam.s = Math.max(cam.s, V.geo ? 256 * 2 ** 14 : cam.s); } else fit(bb); }
    const f = document.activeElement; side(); track(); draw();
    if (keepFocus && f && f.dataset && f.dataset.geoi != null) { const b = listBox.querySelector(`[data-geoi="${f.dataset.geoi}"]`); if (b) b.focus(); }
  }

  /* ---- a track's figures and its elevation profile ---- */
  const trackBox = root.querySelector('.geo-track');
  function track() {
    const f = ui.sel != null ? V.features[ui.sel] : null, T = f && f.track;
    if (!T || T.n < 2 || !V.geo) { trackBox.innerHTML = ''; return; }
    const avg = T.moving > 0 ? T.dist / (T.moving / 1000) : T.time > 0 ? T.dist / (T.time / 1000) : 0;
    trackBox.innerHTML = `${dd.cards([[t('Distance'), lenText(T.dist, ui.imp)], T.hasEle ? [t('Climb'), eleText(T.up, ui.imp)] : null, T.hasEle ? [t('Descent'), eleText(T.down, ui.imp)] : null, T.hasEle ? [t('Highest'), eleText(T.hi, ui.imp)] : null, T.hasEle ? [t('Lowest'), eleText(T.lo, ui.imp)] : null, T.time ? [t('Duration'), dd.ms(T.time)] : null, T.moving && Math.abs(T.moving - T.time) > 60000 ? [t('Moving'), dd.ms(T.moving)] : null, avg ? [t('Average speed'), speedText(avg, ui.imp)] : null, !isNaN(T.t0) ? [t('Started'), dd.when(T.t0)] : null])}
      ${T.hasEle ? `<div class="geo-prof"><canvas aria-label="${esc(t('Elevation profile'))}" role="img"></canvas><span class="geo-ptip" hidden></span></div>` : ''}`;
    if (!T.hasEle) return;
    const pb = trackBox.querySelector('.geo-prof'), pc = pb.querySelector('canvas'), pg = pc.getContext('2d'), ptip = pb.querySelector('.geo-ptip');
    const pw = Math.max(200, pb.clientWidth), ph = 130, pr = Math.min(2, window.devicePixelRatio || 1);
    pc.width = pw * pr; pc.height = ph * pr; pc.style.width = `${pw}px`; pc.style.height = `${ph}px`;
    const pf = T.prof, n = pf.length / 4, lo = T.lo, hi = Math.max(T.hi, T.lo + 1), dmax = Math.max(1, pf[(n - 1) * 4]);
    const X = dist => 36 + (pw - 46) * dist / dmax, Y = e => 8 + (ph - 26) * (1 - (e - lo) / (hi - lo));
    const drawProf = at => {
      pg.setTransform(pr, 0, 0, pr, 0, 0); pg.clearRect(0, 0, pw, ph);
      pg.beginPath(); let started = false;
      for (let i = 0; i < n; i++) { const e = pf[i * 4 + 1]; if (isNaN(e)) continue; const x = X(pf[i * 4]), y = Y(e); if (!started) { pg.moveTo(x, ph - 18); pg.lineTo(x, y); started = true; } else pg.lineTo(x, y); }
      pg.lineTo(X(dmax), ph - 18); pg.closePath(); pg.fillStyle = C.line; pg.globalAlpha = .22; pg.fill(); pg.globalAlpha = 1;
      pg.beginPath(); started = false;
      for (let i = 0; i < n; i++) { const e = pf[i * 4 + 1]; if (isNaN(e)) continue; const x = X(pf[i * 4]), y = Y(e); if (started) pg.lineTo(x, y); else { pg.moveTo(x, y); started = true; } }
      pg.strokeStyle = C.line; pg.lineWidth = 1.8; pg.stroke();
      pg.fillStyle = C.text; pg.font = '10.5px Onest, system-ui, sans-serif';
      pg.fillText(eleText(hi, ui.imp), 2, 14); pg.fillText(eleText(lo, ui.imp), 2, ph - 20); pg.fillText(lenText(dmax, ui.imp), pw - 60, ph - 4); pg.fillText('0', 36, ph - 4);
      if (at != null) { const x = X(pf[at * 4]); pg.strokeStyle = C.sel; pg.lineWidth = 1; pg.beginPath(); pg.moveTo(x, 4); pg.lineTo(x, ph - 18); pg.stroke(); }
    };
    drawProf(null);
    pc.addEventListener('pointermove', e => {
      const r = pc.getBoundingClientRect(), x = (e.clientX - r.left) * pw / r.width, dist = (x - 36) / (pw - 46) * dmax;
      let lo2 = 0, hi2 = n - 1; while (lo2 < hi2) { const m = (lo2 + hi2) >> 1; if (pf[m * 4] < dist) lo2 = m + 1; else hi2 = m; }
      const i = Math.max(0, Math.min(n - 1, lo2));
      mark = [pf[i * 4 + 2], pf[i * 4 + 3]]; draw(); drawProf(i);
      ptip.hidden = false; ptip.textContent = `${lenText(pf[i * 4], ui.imp)} · ${eleText(pf[i * 4 + 1], ui.imp)}`; ptip.style.left = `${Math.min(pw - 140, x + 10)}px`;
    });
    pc.addEventListener('pointerleave', () => { mark = null; draw(); drawProf(null); ptip.hidden = true; });
  }

  size(); if (!ui.cam.fitted) { fit(all); ui.cam.fitted = true; }
  side(); track(); paint();
  /* the map follows the sheet's width (the window, the outline) and the theme */
  if (window.ResizeObserver) { const ro = new ResizeObserver(() => { if (!box.isConnected) { ro.disconnect(); return; } const w = box.clientWidth; if (w && w !== W) { size(); colours(); paint(); track(); } }); ro.observe(box); }
  return { stats, toc: [] };
}

/* ---------- GeoJSON out (a GPX's or KML's features, with elevations; a track's times as "coordTimes") ---------- */
function toGeoJson(V) {
  const c = p => (isNaN(p[2]) ? [p[0], p[1]] : [p[0], p[1], p[2]]);
  const features = V.features.map(f => {
    const geoms = [];
    if (f.points.length === 1) geoms.push({ type: 'Point', coordinates: c(f.points[0]) }); else if (f.points.length) geoms.push({ type: 'MultiPoint', coordinates: f.points.map(c) });
    if (f.lines.length === 1) geoms.push({ type: 'LineString', coordinates: f.lines[0].map(c) }); else if (f.lines.length) geoms.push({ type: 'MultiLineString', coordinates: f.lines.map(l => l.map(c)) });
    if (f.polys.length === 1) geoms.push({ type: 'Polygon', coordinates: f.polys[0].map(r => r.map(c)) }); else if (f.polys.length) geoms.push({ type: 'MultiPolygon', coordinates: f.polys.map(p => p.map(r => r.map(c))) });
    const props = Object.fromEntries(f.props);
    if (f.name && !props.name) props.name = f.name;
    const times = f.lines.flat().some(p => !isNaN(p[3])) ? f.lines.map(l => l.map(p => (isNaN(p[3]) ? null : new Date(p[3]).toISOString()))) : null;
    if (times) props.coordTimes = times.length === 1 ? times[0] : times;
    return { type: 'Feature', properties: props, geometry: geoms.length === 1 ? geoms[0] : geoms.length ? { type: 'GeometryCollection', geometries: geoms } : null };
  });
  return JSON.stringify({ type: 'FeatureCollection', features }, null, 1);
}

/* ---------- the preview's sample: a day's hike in GPX ---------- */
function sample() {
  const pts = [];
  let lat = 40.8125, lon = -3.9875, ele = 1210, tm = Date.UTC(2026, 9, 18, 8, 30);
  let seed = 5; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 360; i++) {
    const a = i / 360 * Math.PI * 1.6;
    lat += Math.cos(a) * .00042 + (rnd() - .5) * .00008; lon += Math.sin(a) * .00052 + (rnd() - .5) * .00008;
    ele += Math.sin(i / 40) * 6 + (i < 200 ? 2.2 : -2.6) + (rnd() - .5) * 2; tm += 28000 + Math.round(rnd() * 8000);
    pts.push(`<trkpt lat="${lat.toFixed(6)}" lon="${lon.toFixed(6)}"><ele>${ele.toFixed(1)}</ele><time>${new Date(tm).toISOString()}</time></trkpt>`);
  }
  const wpt = (la, lo, n, s) => `<wpt lat="${la}" lon="${lo}"><name>${n}</name><sym>${s}</sym></wpt>`;
  return new TextEncoder().encode(`<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="StellarVisor sample" xmlns="http://www.topografix.com/GPX/1/1">\n<metadata><name>Lakes of Peñalara</name></metadata>\n${wpt('40.8125', '-3.9875', 'Car park', 'Parking Area')}\n${wpt('40.8466', '-3.9561', 'Peñalara lagoon', 'Water Source')}\n${wpt('40.8402', '-3.9330', 'Viewpoint', 'Scenic Area')}\n<trk><name>Peñalara loop</name><type>hiking</type><trkseg>\n${pts.join('\n')}\n</trkseg></trk>\n</gpx>\n`).buffer;
}

R.geo = { open, render, sample, toGeoJson, trackOf, hav, gpx, kml, geojson, collector, finish };
})();
