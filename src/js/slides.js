/* StellarVisor · presentations: PowerPoint (.pptx, .ppsx, .potx, .pptm: its macros never run) and OpenDocument (.odp).
   Read only. Each slide on its own sheet at the slide's shape, drawn in HTML and SVG from its parts: the theme's
   colours and fonts, the master and layout behind it (their shapes, backgrounds and placeholders' places and text
   styles), text with its bullets and numbering, preset and drawn shapes, pictures (cropped as on the slide), tables
   with their style, charts drawn from the numbers the file keeps (or the picture it holds for them), SmartArt from its
   drawing, groups and connectors; the speaker notes under each slide, the titles as the outline, a grid of thumbnails
   and a Present mode (F5: the whole window, arrows, Space or a click, Esc). Parts are read with the app's ZIP reader
   (js/docx.js) and XML reader (js/oxml.js); pictures load as each slide comes near. */
'use strict';
(() => {
const R = window.R = window.R || {};
const t = (s, v) => R.t(s, v);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const X = () => R.oxml;
const ln = el => X().ln(el), kid = (el, n) => X().kid(el, n), kids = (el, n) => X().kids(el, n), attr = (el, n) => X().attr(el, n), all = (el, n) => X().all(el, n), find = (el, n) => X().find(el, n);
const path = (el, p) => X().path(el, p);
/* a relationship id (r:id), not the element's own id */
const rid = el => { if (!el) return null; for (const k in el.a) if (/:id$/.test(k)) return el.a[k]; return null; };
const EMU = 9525;                                  /* EMU per CSS pixel (96 per inch) */
const P = v => +(v / EMU).toFixed(2);
const n0 = (v, d = 0) => { const n = parseFloat(v); return isFinite(n) ? n : d; };
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const SLIDES_MAX = 2000;

/* ================= colours ================= */
const PRST = { black: '000000', white: 'FFFFFF', red: 'FF0000', green: '008000', lime: '00FF00', blue: '0000FF', yellow: 'FFFF00', orange: 'FFA500', gray: '808080', grey: '808080', silver: 'C0C0C0',
  navy: '000080', teal: '008080', maroon: '800000', purple: '800080', olive: '808000', aqua: '00FFFF', cyan: '00FFFF', magenta: 'FF00FF', fuchsia: 'FF00FF', ltGray: 'D3D3D3', dkGray: 'A9A9A9', darkGray: 'A9A9A9', lightGray: 'D3D3D3' };
const COLOR = new Set(['srgbClr', 'schemeClr', 'sysClr', 'prstClr', 'hslClr', 'scrgbClr']);
const hexRgb = h => { h = String(h || '000000').replace(/[^0-9a-f]/gi, '').padEnd(6, '0').slice(0, 6); return { r: parseInt(h.slice(0, 2), 16), g: parseInt(h.slice(2, 4), 16), b: parseInt(h.slice(4, 6), 16), a: 1 }; };
function rgb2hsl({ r, g, b }) {
  r /= 255; g /= 255; b /= 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2; let h = 0, s = 0;
  if (mx !== mn) { const d = mx - mn; s = l > .5 ? d / (2 - mx - mn) : d / (mx + mn); h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; h /= 6; }
  return [h, s, l];
}
function hsl2rgb(h, s, l) {
  if (!s) return [l * 255, l * 255, l * 255];
  const q = l < .5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
  const f = x => { x = ((x % 1) + 1) % 1; return 255 * (x < 1 / 6 ? p + (q - p) * 6 * x : x < .5 ? q : x < 2 / 3 ? p + (q - p) * (2 / 3 - x) * 6 : p); };
  return [f(h + 1 / 3), f(h), f(h - 1 / 3)];
}
function mods(c, el) {
  for (const m of kids(el)) {
    const n = ln(m), v = n0(attr(m, 'val'), NaN) / 100000;
    if (n === 'gray') { const y = c.r * .3 + c.g * .59 + c.b * .11; c.r = c.g = c.b = y; continue; }
    if (n === 'inv') { c.r = 255 - c.r; c.g = 255 - c.g; c.b = 255 - c.b; continue; }
    if (!isFinite(v)) continue;
    if (n === 'alpha') c.a = clamp(v); else if (n === 'alphaMod') c.a = clamp(c.a * v); else if (n === 'alphaOff') c.a = clamp(c.a + v);
    else if (n === 'tint') { c.r = 255 - (255 - c.r) * v; c.g = 255 - (255 - c.g) * v; c.b = 255 - (255 - c.b) * v; }
    else if (n === 'shade') { c.r *= v; c.g *= v; c.b *= v; }
    else if (/^(lum|sat|hue)(Mod|Off)$/.test(n)) {
      let [h, s, l] = rgb2hsl(c);
      if (n === 'lumMod') l *= v; else if (n === 'lumOff') l += v; else if (n === 'satMod') s *= v; else if (n === 'satOff') s += v;
      else if (n === 'hueMod') h *= v; else h += n0(attr(m, 'val')) / 60000 / 360;
      [c.r, c.g, c.b] = hsl2rgb(h, clamp(s), clamp(l));
    }
  }
  c.r = clamp(c.r, 0, 255); c.g = clamp(c.g, 0, 255); c.b = clamp(c.b, 0, 255);
  return c;
}
/* the colour an element holds (or is): a scheme colour through the slide's colour map, phClr from a style reference */
function colorOf(el, C, ph) {
  if (!el) return null;
  const c = COLOR.has(ln(el)) ? el : kids(el).find(x => COLOR.has(ln(x)));
  if (!c) return null;
  const v = attr(c, 'val');
  let col;
  switch (ln(c)) {
    case 'srgbClr': col = hexRgb(v); break;
    case 'sysClr': col = hexRgb(attr(c, 'lastClr') || (v === 'window' ? 'FFFFFF' : '000000')); break;
    case 'prstClr': col = hexRgb(PRST[v] || '000000'); break;
    case 'scrgbClr': { const g = k => 255 * Math.pow(clamp(n0(attr(c, k)) / 100000), 1 / 2.2); col = { r: g('r'), g: g('g'), b: g('b'), a: 1 }; break; }
    case 'hslClr': { const [r, g, b] = hsl2rgb(n0(attr(c, 'hue')) / 60000 / 360, n0(attr(c, 'sat')) / 100000, n0(attr(c, 'lum')) / 100000); col = { r, g, b, a: 1 }; break; }
    default:
      if (v === 'phClr') col = ph ? { ...ph } : { r: 0, g: 0, b: 0, a: 1 };
      else { const k = (C.map && C.map[v]) || v; col = hexRgb(C.th.colors[k] || (/^(bg|lt)/.test(k) ? 'FFFFFF' : '000000')); }
  }
  return mods(col, c);
}
const css = c => !c ? 'transparent' : c.a >= .999 ? `rgb(${Math.round(c.r)},${Math.round(c.g)},${Math.round(c.b)})` : `rgba(${Math.round(c.r)},${Math.round(c.g)},${Math.round(c.b)},${+c.a.toFixed(3)})`;
const scheme = (C, k) => colorOf({ n: 'a:schemeClr', a: { val: k }, c: [] }, C);

/* ================= fills, lines, theme styles ================= */
function svgBlip(blip) { const e = blip && all(blip, 'svgBlip')[0]; return e ? attr(e, 'embed') : null; }
function fillOf(spPr, C, ph) {
  if (!spPr) return undefined;
  for (const f of kids(spPr)) {
    switch (ln(f)) {
      case 'noFill': return { k: 'none' };
      case 'solidFill': return { k: 'solid', c: colorOf(f, C, ph) || { r: 0, g: 0, b: 0, a: 1 } };
      case 'gradFill': {
        const stops = all(f, 'gs').map(g => ({ p: n0(attr(g, 'pos')) / 1000, c: colorOf(g, C, ph) })).filter(s => s.c).sort((a, b) => a.p - b.p);
        if (!stops.length) return { k: 'none' };
        const lin = kid(f, 'lin');
        return { k: 'grad', stops, ang: lin ? n0(attr(lin, 'ang')) / 60000 : 90, radial: !!kid(f, 'path') };
      }
      case 'blipFill': { const b = kid(f, 'blip'); return b ? { k: 'img', rid: attr(b, 'embed'), svg: svgBlip(b), alpha: colorAlpha(b) } : { k: 'none' }; }
      case 'pattFill': return { k: 'solid', c: colorOf(kid(f, 'fgClr'), C, ph) || colorOf(kid(f, 'bgClr'), C, ph) || { r: 0, g: 0, b: 0, a: 1 } };
      case 'grpFill': return { k: 'grp' };
    }
  }
  return undefined;
}
const colorAlpha = b => { const m = kid(b, 'alphaModFix'); return m ? n0(attr(m, 'amt'), 100000) / 100000 : 1; };
function lineOf(l, C, ph) {
  if (!l) return undefined;
  const r = {};
  if (attr(l, 'w') != null) r.w = n0(attr(l, 'w'));
  const f = fillOf(l, C, ph); if (f) r.fill = f.k === 'grad' ? { k: 'solid', c: f.stops[0].c } : f;
  const d = kid(l, 'prstDash'); if (d) r.dash = attr(d, 'val');
  for (const [k, n] of [['head', 'headEnd'], ['tail', 'tailEnd']]) { const e = kid(l, n); if (e && attr(e, 'type') && attr(e, 'type') !== 'none') r[k] = attr(e, 'type'); }
  return r;
}
/* a shape's p:style: the theme's line and fill by number, in the colour it names, and its text colour */
function styleOf(sp, C) {
  const st = kid(sp, 'style'); if (!st) return {};
  const out = {}, lr = kid(st, 'lnRef'), fr = kid(st, 'fillRef'), fo = kid(st, 'fontRef');
  if (lr) { const i = n0(attr(lr, 'idx')), src = C.th.lines[i - 1]; if (src) out.line = lineOf(src, C, colorOf(lr, C)); }
  if (fr) {
    const i = n0(attr(fr, 'idx')), ph = colorOf(fr, C);
    if (i === 0) out.fill = { k: 'none' };
    else { const src = i >= 1001 ? C.th.bgFills[i - 1001] : C.th.fills[i - 1]; if (src) { const f = fillOf({ c: [src] }, C, ph); out.fill = f && f.k === 'img' ? { k: 'solid', c: ph } : f; } }
  }
  if (fo) { out.fontColor = colorOf(fo, C); out.font = attr(fo, 'idx') === 'major' ? '+mj-lt' : '+mn-lt'; }
  return out;
}
function theme(doc) {
  const th = { colors: {}, major: 'Calibri Light', minor: 'Calibri', fills: [], lines: [], bgFills: [] };
  if (!doc) return th;
  const cs = find(doc, 'clrScheme');
  for (const c of kids(cs)) { const v = kids(c)[0]; if (v) th.colors[ln(c)] = ln(v) === 'sysClr' ? (attr(v, 'lastClr') || (attr(v, 'val') === 'window' ? 'FFFFFF' : '000000')) : attr(v, 'val') || '000000'; }
  const fs = find(doc, 'fontScheme');
  th.major = attr(path(fs, 'majorFont/latin'), 'typeface') || th.major;
  th.minor = attr(path(fs, 'minorFont/latin'), 'typeface') || th.minor;
  const fm = find(doc, 'fmtScheme');
  th.fills = kids(kid(fm, 'fillStyleLst')); th.lines = kids(kid(fm, 'lnStyleLst')); th.bgFills = kids(kid(fm, 'bgFillStyleLst'));
  return th;
}
const DEF_MAP = { bg1: 'lt1', tx1: 'dk1', bg2: 'lt2', tx2: 'dk2' };
const mapOf = (el, base) => { if (!el) return base; const m = { ...el.a }; return Object.keys(m).length ? m : base; };

/* ================= fonts ================= */
const FALLBACK = { calibri: 'Carlito', 'calibri light': 'Calibri, Carlito', cambria: 'Caladea', arial: "'Liberation Sans', Arimo", 'times new roman': "'Liberation Serif', Tinos", 'courier new': "'Liberation Mono', Cousine",
  aptos: "'Segoe UI'", 'aptos display': "'Segoe UI Semibold', 'Segoe UI'", 'segoe ui light': "'Segoe UI'", 'century gothic': "'URW Gothic', Futura", 'gill sans mt': "'Gill Sans'", tahoma: 'Verdana', helvetica: 'Arial', 'helvetica neue': 'Helvetica, Arial' };
function fontCss(name, th) {
  if (!name || /^\+mn/.test(name)) name = th.minor; else if (/^\+mj/.test(name)) name = th.major;
  name = String(name).replace(/['";\\]/g, '');
  const low = name.toLowerCase(), serif = /times|georgia|garamond|cambria|serif|palatino|book antiqua|minion|baskerville|didot|bodoni|caslon|constantia/.test(low) && !/sans/.test(low), mono = /courier|consolas|mono|cascadia/.test(low);
  return `'${name}', ${FALLBACK[low] ? `${FALLBACK[low]}, ` : ''}${mono ? 'monospace' : serif ? 'serif' : 'sans-serif'}`;
}
/* the symbol fonts' bullets, as the characters they look like */
const WING = { '§': '■', 'Ø': '➢', 'ü': '✓', 'q': '❑', 'v': '❖', 'n': '■', 'l': '●', 'Ÿ': '•', 'w': '⬥', 'o': '□', 'p': '■', 'u': '◆', 'ð': '➔', 'à': '➔', 'è': '➔', 'Þ': '➔', 'ª': '✦' };

/* ================= geometry ================= */
const f2 = v => +(+v).toFixed(2);
const poly = pts => `M${pts.map(p => `${f2(p[0])} ${f2(p[1])}`).join('L')}Z`;
const ellipse = (cx, cy, rx, ry) => `M${f2(cx - rx)} ${f2(cy)}A${f2(rx)} ${f2(ry)} 0 1 0 ${f2(cx + rx)} ${f2(cy)}A${f2(rx)} ${f2(ry)} 0 1 0 ${f2(cx - rx)} ${f2(cy)}Z`;
const rrect = (w, h, r, which = [1, 1, 1, 1]) => {
  r = Math.min(r, w / 2, h / 2); const [a, b, c, d] = which.map(x => x ? r : 0);
  return `M${f2(a)} 0H${f2(w - b)}${b ? `A${f2(b)} ${f2(b)} 0 0 1 ${f2(w)} ${f2(b)}` : ''}V${f2(h - c)}${c ? `A${f2(c)} ${f2(c)} 0 0 1 ${f2(w - c)} ${f2(h)}` : ''}H${f2(d)}${d ? `A${f2(d)} ${f2(d)} 0 0 1 0 ${f2(h - d)}` : ''}V${f2(a)}${a ? `A${f2(a)} ${f2(a)} 0 0 1 ${f2(a)} 0` : ''}Z`;
};
const star = (w, h, n, inner) => { const pts = []; for (let i = 0; i < n * 2; i++) { const r = i % 2 ? inner : 1, an = -Math.PI / 2 + i * Math.PI / n; pts.push([w / 2 + Math.cos(an) * r * w / 2, h / 2 + Math.sin(an) * r * h / 2]); } return poly(pts); };
const regular = (w, h, n) => { const pts = []; for (let i = 0; i < n; i++) { const an = -Math.PI / 2 + i * 2 * Math.PI / n; pts.push([w / 2 + Math.cos(an) * w / 2, h / 2 + Math.sin(an) * h / 2]); } return poly(pts); };
/* a preset shape's outline in pixels: { d, open } (a line or a connector has no inside) */
function preset(prst, w, h, av = {}) {
  const a = (n, d) => (av[n] != null ? av[n] : d) / 100000, ss = Math.min(w, h);
  switch (prst) {
    case 'ellipse': case 'flowChartConnector': case 'cloud': case 'wedgeEllipseCallout': case 'flowChartOr': case 'flowChartSummingJunction': return { d: ellipse(w / 2, h / 2, w / 2, h / 2) };
    case 'roundRect': case 'flowChartAlternateProcess': case 'wedgeRoundRectCallout': return { d: rrect(w, h, ss * a('adj', 16667)) };
    case 'flowChartTerminator': return { d: rrect(w, h, ss / 2) };
    case 'round1Rect': return { d: rrect(w, h, ss * a('adj', 16667), [0, 1, 0, 0]) };
    case 'round2SameRect': return { d: rrect(w, h, ss * a('adj1', 16667), [1, 1, 0, 0]) };
    case 'round2DiagRect': return { d: rrect(w, h, ss * a('adj1', 16667), [1, 0, 1, 0]) };
    case 'triangle': case 'flowChartExtract': { const x = w * a('adj', 50000); return { d: poly([[x, 0], [w, h], [0, h]]) }; }
    case 'flowChartMerge': return { d: poly([[0, 0], [w, 0], [w / 2, h]]) };
    case 'rtTriangle': return { d: poly([[0, 0], [w, h], [0, h]]) };
    case 'diamond': case 'flowChartDecision': return { d: poly([[w / 2, 0], [w, h / 2], [w / 2, h], [0, h / 2]]) };
    case 'parallelogram': case 'flowChartInputOutput': { const x = Math.min(w, ss * a('adj', 25000)); return { d: poly([[x, 0], [w, 0], [w - x, h], [0, h]]) }; }
    case 'trapezoid': case 'flowChartManualOperation': { const x = Math.min(w / 2, ss * a('adj', 25000)); return { d: poly([[0, 0], [w, 0], [w - x, h], [x, h]].map(p => prst === 'trapezoid' ? [p[0], h - p[1]] : p)) }; }
    case 'pentagon': return { d: regular(w, h, 5) };
    case 'hexagon': { const x = Math.min(w / 2, ss * a('adj', 25000)); return { d: poly([[x, 0], [w - x, 0], [w, h / 2], [w - x, h], [x, h], [0, h / 2]]) }; }
    case 'heptagon': return { d: regular(w, h, 7) };
    case 'octagon': { const x = ss * a('adj', 29289); return { d: poly([[x, 0], [w - x, 0], [w, x], [w, h - x], [w - x, h], [x, h], [0, h - x], [0, x]]) }; }
    case 'decagon': return { d: regular(w, h, 10) };
    case 'dodecagon': return { d: regular(w, h, 12) };
    case 'homePlate': { const x = w - Math.min(w, ss * a('adj', 50000)); return { d: poly([[0, 0], [x, 0], [w, h / 2], [x, h], [0, h]]) }; }
    case 'chevron': { const x = Math.min(w, ss * a('adj', 50000)); return { d: poly([[0, 0], [w - x, 0], [w, h / 2], [w - x, h], [0, h], [x, h / 2]]) }; }
    case 'rightArrow': case 'leftArrow': case 'upArrow': case 'downArrow': {
      const vert = prst === 'upArrow' || prst === 'downArrow', W = vert ? h : w, H = vert ? w : h;
      const th = H * a('adj1', 50000), hx = Math.min(W, Math.min(W, H) * a('adj2', 50000)), y1 = (H - th) / 2;
      let pts = [[0, y1], [W - hx, y1], [W - hx, 0], [W, H / 2], [W - hx, H], [W - hx, H - y1], [0, H - y1]];
      if (prst === 'leftArrow' || prst === 'upArrow') pts = pts.map(([x, y]) => [W - x, y]);
      if (vert) pts = pts.map(([x, y]) => [y, x]);
      return { d: poly(pts) };
    }
    case 'leftRightArrow': { const th = h * a('adj1', 50000), hx = Math.min(w / 2, ss * a('adj2', 50000)), y1 = (h - th) / 2; return { d: poly([[0, h / 2], [hx, 0], [hx, y1], [w - hx, y1], [w - hx, 0], [w, h / 2], [w - hx, h], [w - hx, h - y1], [hx, h - y1], [hx, h]]) }; }
    case 'plus': case 'mathPlus': { const x = ss * a('adj', 25000); return { d: poly([[x, 0], [w - x, 0], [w - x, x], [w, x], [w, h - x], [w - x, h - x], [w - x, h], [x, h], [x, h - x], [0, h - x], [0, x], [x, x]]) }; }
    case 'star4': return { d: star(w, h, 4, a('adj', 12500) * 2) };
    case 'star5': return { d: star(w, h, 5, .382) };
    case 'star6': return { d: star(w, h, 6, .577) };
    case 'star7': case 'star8': case 'star10': case 'star12': case 'star16': case 'star24': case 'star32': return { d: star(w, h, +prst.slice(4), .75) };
    case 'donut': { const r = ss * a('adj', 25000); return { d: ellipse(w / 2, h / 2, w / 2, h / 2) + ellipse(w / 2, h / 2, Math.max(0, w / 2 - r), Math.max(0, h / 2 - r)), evenodd: true }; }
    case 'frame': { const r = ss * a('adj1', 12500); return { d: `M0 0H${f2(w)}V${f2(h)}H0Z M${f2(r)} ${f2(r)}V${f2(h - r)}H${f2(w - r)}V${f2(r)}Z`, evenodd: true }; }
    case 'snip1Rect': { const x = ss * a('adj', 16667); return { d: poly([[0, 0], [w - x, 0], [w, x], [w, h], [0, h]]) }; }
    case 'snip2SameRect': { const x = ss * a('adj1', 16667); return { d: poly([[x, 0], [w - x, 0], [w, x], [w, h], [0, h], [0, x]]) }; }
    case 'plaque': case 'bevel': case 'cube': case 'foldedCorner': return { d: `M0 0H${f2(w)}V${f2(h)}H0Z` };
    case 'can': case 'flowChartMagneticDisk': { const ry = Math.min(h / 2, ss * a('adj', 25000) / 2); return { d: `M0 ${f2(ry)}A${f2(w / 2)} ${f2(ry)} 0 0 1 ${f2(w)} ${f2(ry)}V${f2(h - ry)}A${f2(w / 2)} ${f2(ry)} 0 0 1 0 ${f2(h - ry)}Z M0 ${f2(ry)}A${f2(w / 2)} ${f2(ry)} 0 0 0 ${f2(w)} ${f2(ry)}` }; }
    case 'flowChartDocument': case 'wave': return { d: `M0 0H${f2(w)}V${f2(h * .83)}C${f2(w * .75)} ${f2(h * .6)} ${f2(w * .3)} ${f2(h * 1.08)} 0 ${f2(h * .9)}Z` };
    case 'heart': return { d: `M${f2(w / 2)} ${f2(h * .25)}C${f2(w * .5)} ${f2(-h * .05)} ${f2(-w * .1)} ${f2(h * .05)} ${f2(w * .05)} ${f2(h * .4)}C${f2(w * .15)} ${f2(h * .6)} ${f2(w * .4)} ${f2(h * .8)} ${f2(w / 2)} ${f2(h)}C${f2(w * .6)} ${f2(h * .8)} ${f2(w * .85)} ${f2(h * .6)} ${f2(w * .95)} ${f2(h * .4)}C${f2(w * 1.1)} ${f2(h * .05)} ${f2(w * .5)} ${f2(-h * .05)} ${f2(w / 2)} ${f2(h * .25)}Z` };
    case 'line': case 'straightConnector1': return { d: `M0 0L${f2(w)} ${f2(h)}`, open: true };
    case 'bentConnector2': return { d: `M0 0L${f2(w)} 0L${f2(w)} ${f2(h)}`, open: true };
    case 'bentConnector3': case 'bentConnector4': case 'bentConnector5': { const x = w * a('adj1', 50000); return { d: `M0 0L${f2(x)} 0L${f2(x)} ${f2(h)}L${f2(w)} ${f2(h)}`, open: true }; }
    case 'curvedConnector2': case 'curvedConnector3': case 'curvedConnector4': case 'curvedConnector5': return { d: `M0 0C${f2(w / 2)} 0 ${f2(w / 2)} ${f2(h)} ${f2(w)} ${f2(h)}`, open: true };
    case 'arc': { const st = (av.adj1 != null ? av.adj1 : 16200000) / 60000 * Math.PI / 180, en = (av.adj2 != null ? av.adj2 : 0) / 60000 * Math.PI / 180; const sw = ((en - st) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI); const pt = an => [w / 2 + Math.cos(an) * w / 2, h / 2 + Math.sin(an) * h / 2]; const [x1, y1] = pt(st), [x2, y2] = pt(st + sw); return { d: `M${f2(x1)} ${f2(y1)}A${f2(w / 2)} ${f2(h / 2)} 0 ${sw > Math.PI ? 1 : 0} 1 ${f2(x2)} ${f2(y2)}`, open: true }; }
    case 'leftBracket': return { d: `M${f2(w)} 0Q0 0 0 ${f2(h * .1)}V${f2(h * .9)}Q0 ${f2(h)} ${f2(w)} ${f2(h)}`, open: true };
    case 'rightBracket': return { d: `M0 0Q${f2(w)} 0 ${f2(w)} ${f2(h * .1)}V${f2(h * .9)}Q${f2(w)} ${f2(h)} 0 ${f2(h)}`, open: true };
    default: return { d: `M0 0H${f2(w)}V${f2(h)}H0Z` };
  }
}
/* a drawn shape (a:custGeom): its paths in the shape's box */
function custom(cg, wE, hE) {
  const out = [];
  for (const p of all(cg, 'path')) {
    const pw = n0(attr(p, 'w')) || wE, ph = n0(attr(p, 'h')) || hE, sx = wE / EMU / (pw || 1), sy = hE / EMU / (ph || 1);
    let d = '', cx = 0, cy = 0;
    for (const c of kids(p)) {
      const pts = kids(c, 'pt').map(q => [n0(attr(q, 'x')) * sx, n0(attr(q, 'y')) * sy]);
      const n = ln(c);
      if (n === 'moveTo' && pts[0]) { d += `M${f2(pts[0][0])} ${f2(pts[0][1])}`; [cx, cy] = pts[0]; }
      else if (n === 'lnTo' && pts[0]) { d += `L${f2(pts[0][0])} ${f2(pts[0][1])}`; [cx, cy] = pts[0]; }
      else if (n === 'cubicBezTo' && pts.length === 3) { d += `C${pts.map(q => `${f2(q[0])} ${f2(q[1])}`).join(' ')}`; [cx, cy] = pts[2]; }
      else if (n === 'quadBezTo' && pts.length === 2) { d += `Q${pts.map(q => `${f2(q[0])} ${f2(q[1])}`).join(' ')}`; [cx, cy] = pts[1]; }
      else if (n === 'arcTo') {
        const wr = n0(attr(c, 'wR')) * sx, hr = n0(attr(c, 'hR')) * sy, st = n0(attr(c, 'stAng')) / 60000 * Math.PI / 180, sw = n0(attr(c, 'swAng')) / 60000 * Math.PI / 180;
        if (!wr || !hr || !sw) continue;
        const ox = cx - wr * Math.cos(st), oy = cy - hr * Math.sin(st), ex = ox + wr * Math.cos(st + sw), ey = oy + hr * Math.sin(st + sw);
        d += `A${f2(wr)} ${f2(hr)} 0 ${Math.abs(sw) > Math.PI ? 1 : 0} ${sw > 0 ? 1 : 0} ${f2(ex)} ${f2(ey)}`; cx = ex; cy = ey;
      } else if (n === 'close') d += 'Z';
    }
    if (d) out.push({ d, nofill: attr(p, 'fill') === 'none', nostroke: attr(p, 'stroke') === '0' || attr(p, 'stroke') === 'false' });
  }
  return out;
}
const avOf = geom => { const o = {}; for (const g of all(kid(geom, 'avLst'), 'gd')) { const m = /val\s+(-?\d+)/.exec(attr(g, 'fmla') || ''); if (m) o[attr(g, 'name')] = +m[1]; } return o; };
const xfrmOf = x => x && {
  x: n0(attr(kid(x, 'off'), 'x')), y: n0(attr(kid(x, 'off'), 'y')), w: n0(attr(kid(x, 'ext'), 'cx')), h: n0(attr(kid(x, 'ext'), 'cy')),
  rot: n0(attr(x, 'rot')) / 60000, flipH: attr(x, 'flipH') === '1' || attr(x, 'flipH') === 'true', flipV: attr(x, 'flipV') === '1' || attr(x, 'flipV') === 'true',
  chX: n0(attr(kid(x, 'chOff'), 'x')), chY: n0(attr(kid(x, 'chOff'), 'y')), chW: n0(attr(kid(x, 'chExt'), 'cx')), chH: n0(attr(kid(x, 'chExt'), 'cy')),
};

/* ================= the package: parts and their relationships ================= */
function resolve(base, target) {
  if (/^[a-z][a-z0-9+.-]*:/i.test(target)) return target;
  let tg = target; try { tg = decodeURIComponent(target); } catch { /* as written */ }
  if (tg.startsWith('/')) return tg.slice(1);
  const parts = base.split('/'); parts.pop();
  for (const seg of tg.split('/')) { if (seg === '..') parts.pop(); else if (seg && seg !== '.') parts.push(seg); }
  return parts.join('/');
}
const relsPath = p => { const i = p.lastIndexOf('/'); return `${p.slice(0, i + 1)}_rels/${p.slice(i + 1)}.rels`; };
const FATAL = new Set(['locked', 'zip_method']);
async function part(S, p) {
  if (S.parts.has(p)) return S.parts.get(p);
  S.parts.set(p, null);
  let txt = null;
  try { txt = await S.zip.text(p); } catch (e) { if (FATAL.has(e && e.message)) throw e; S.bad.add(p); }
  let doc = null;
  if (txt != null) { try { doc = X().parse(txt); } catch { S.bad.add(p); } }
  S.parts.set(p, doc);
  return doc;
}
async function relsOf(S, p) {
  if (S.rels.has(p)) return S.rels.get(p);
  const doc = await part(S, relsPath(p)), m = new Map();
  for (const r of all(doc, 'Relationship')) {
    const ext = attr(r, 'TargetMode') === 'External', target = attr(r, 'Target') || '';
    m.set(attr(r, 'Id'), { type: String(attr(r, 'Type') || '').split('/').pop(), target: ext ? target : resolve(p, target), ext });
  }
  S.rels.set(p, m);
  return m;
}
const relOfType = (rels, type) => { for (const r of rels.values()) if (r.type === type) return r; return null; };
/* everything a slide needs, read before it is drawn (drawing is not async): its layout, master, theme, notes, charts,
   SmartArt drawings */
const WANT = new Set(['slideLayout', 'slideMaster', 'theme', 'notesSlide', 'chart', 'diagramData', 'diagramDrawing']);
async function walk(S, p, depth = 0) {
  if (S.walked.has(p) || depth > 4) return; S.walked.add(p);
  await part(S, p);
  const rels = await relsOf(S, p);
  for (const r of rels.values()) if (!r.ext && WANT.has(r.type) && /\.xml$/i.test(r.target)) await walk(S, r.target, depth + 1);
}

/* ================= reading a PowerPoint ================= */
async function openPptx(S) {
  const pres = await part(S, 'ppt/presentation.xml');
  if (!pres) throw new Error(S.bad.has('ppt/presentation.xml') ? 'bad_crc' : 'not_pptx');
  const rels = await relsOf(S, 'ppt/presentation.xml'), root = X().rootOf(pres);
  const sz = kid(root, 'sldSz');
  S.W = n0(attr(sz, 'cx'), 12192000) || 12192000; S.H = n0(attr(sz, 'cy'), 6858000) || 6858000;
  if (S.W < 91440 || S.H < 91440 || S.W > 51206400 || S.H > 51206400) { S.W = 12192000; S.H = 6858000; }
  S.defText = kid(root, 'defaultTextStyle');
  await part(S, 'ppt/tableStyles.xml');
  S.tblStyles = new Map(all(S.parts.get('ppt/tableStyles.xml'), 'tblStyle').map(s => [attr(s, 'styleId'), s]));
  S.tblDef = attr(X().rootOf(S.parts.get('ppt/tableStyles.xml') || { c: [] }), 'def');
  let ids = kids(kid(root, 'sldIdLst'), 'sldId').map(s => rels.get(rid(s))).filter(r => r && !r.ext);
  /* a template (.potx) with no slides: its layouts, so it shows what it offers */
  if (!ids.length) {
    const masters = kids(kid(root, 'sldMasterIdLst'), 'sldMasterId').map(s => rels.get(rid(s))).filter(Boolean);
    for (const m of masters) { await walk(S, m.target); for (const r of (await relsOf(S, m.target)).values()) if (r.type === 'slideLayout') ids.push({ target: r.target, layoutOnly: true }); }
  }
  if (ids.length > SLIDES_MAX) { S.cut = ids.length; ids = ids.slice(0, SLIDES_MAX); }
  for (const r of ids) {
    await walk(S, r.target);
    const doc = S.parts.get(r.target), sld = doc && X().rootOf(doc);
    const srels = S.rels.get(r.target) || new Map();
    const notes = relOfType(srels, 'notesSlide');
    S.slides.push({ path: r.target, layoutOnly: !!r.layoutOnly, bad: !doc, hidden: attr(sld, 'show') === '0' || attr(sld, 'show') === 'false', notesPath: notes && notes.target });
  }
  for (const s of S.slides) { s.title = s.bad ? '' : titleOf(S, s); s.notes = s.bad ? '' : notesOf(S, s); }
}
/* the slide's layout and master, their placeholders, the colour map in force */
function envOf(S, s, num) {
  const srels = S.rels.get(s.path) || new Map();
  const sldDoc = S.parts.get(s.path), sld = sldDoc && X().rootOf(sldDoc);
  let layoutPath = s.layoutOnly ? s.path : (relOfType(srels, 'slideLayout') || {}).target;
  const lrels = S.rels.get(layoutPath) || new Map(), masterPath = (relOfType(lrels, 'slideMaster') || {}).target;
  const mrels = S.rels.get(masterPath) || new Map(), themePath = (relOfType(mrels, 'theme') || {}).target;
  const layout = s.layoutOnly ? null : layoutPath && S.parts.get(layoutPath) && X().rootOf(S.parts.get(layoutPath));
  const master = masterPath && S.parts.get(masterPath) && X().rootOf(S.parts.get(masterPath));
  if (s.layoutOnly) layoutPath = null;
  const th = S.themes.get(themePath) || (S.themes.set(themePath, theme(themePath && S.parts.get(themePath))), S.themes.get(themePath));
  let map = mapOf(kid(master, 'clrMap'), DEF_MAP);
  const ovr = el => { const o = path(el, 'clrMapOvr/overrideClrMapping'); if (o) map = mapOf(o, map); };
  ovr(layout); ovr(sld);
  const C = { th, map };
  const phList = el => { const out = []; const tree = path(el, 'cSld/spTree'); for (const x of kids(tree)) { const ph = phOf(x); if (ph) out.push({ type: attr(ph, 'type') || 'obj', idx: attr(ph, 'idx'), el: x }); } return out; };
  return { S, s, num, sld, layout, master, C, rels: srels, lrels, mrels, layoutPath, masterPath, lph: layout ? phList(layout) : [], mph: master ? phList(master) : [] };
}
function phOf(x) { const nv = kids(x).find(k => /^nv/.test(ln(k))); return nv ? path(nv, 'nvPr/ph') : null; }
const PH_BASE = { ctrTitle: 'title', title: 'title', subTitle: 'body', body: 'body', obj: 'body', dt: 'dt', ftr: 'ftr', sldNum: 'sldNum', hdr: 'hdr', pic: 'body', tbl: 'body', chart: 'body', dgm: 'body', media: 'body', clipArt: 'body', sldImg: 'sldImg' };
function findPh(list, type, idx, byIdx) {
  if (byIdx && idx != null) { const m = list.find(p => p.idx === idx); if (m) return m; }
  const base = PH_BASE[type] || 'body';
  return list.find(p => p.type === type) || list.find(p => (PH_BASE[p.type] || 'body') === base) || null;
}
/* the text of a slide's title (the outline), and of its notes */
function titleOf(S, s) {
  if (s.layoutOnly) { const d = S.parts.get(s.path); return attr(path(d && X().rootOf(d), 'cSld'), 'name') || ''; }
  const d = S.parts.get(s.path), tree = path(d && X().rootOf(d), 'cSld/spTree');
  const sps = all(tree, 'sp');
  const ti = sps.find(x => { const ph = phOf(x); return ph && /^(title|ctrTitle)$/.test(attr(ph, 'type') || ''); });
  const txt = el => all(el, 'p').map(p => all(p, 't').map(X().text).join('')).join(' ').replace(/\s+/g, ' ').trim();
  return (ti && txt(ti)) || '';
}
function notesOf(S, s) {
  const d = s.notesPath && S.parts.get(s.notesPath); if (!d) return '';
  const body = all(d, 'sp').find(x => { const ph = phOf(x); return ph && attr(ph, 'type') === 'body'; });
  return body ? all(kid(body, 'txBody'), 'p').map(p => kids(p).map(r => ln(r) === 'br' ? '\n' : ln(r) === 'r' || ln(r) === 'fld' ? X().text(kid(r, 't')) : '').join('')).join('\n').replace(/\n{3,}/g, '\n\n').trim() : '';
}

/* ================= text ================= */
const LVL = L => `lvl${L}pPr`;
function runProps(list, E, base) {
  const o = { sz: base.sz || 1800, color: base.color, font: base.font || '+mn-lt', b: !!base.b, i: false };
  for (const r of list) {
    if (!r) continue;
    const a = n => attr(r, n);
    if (a('sz') != null) o.sz = n0(a('sz'), o.sz);
    if (a('b') != null) o.b = a('b') === '1' || a('b') === 'true';
    if (a('i') != null) o.i = a('i') === '1' || a('i') === 'true';
    if (a('u') != null) o.u = a('u') !== 'none';
    if (a('strike') != null) o.s = a('strike') !== 'noStrike';
    if (a('baseline') != null) o.base = n0(a('baseline'));
    if (a('cap') != null) o.cap = a('cap');
    if (a('spc') != null) o.spc = n0(a('spc'));
    for (const k of kids(r)) {
      const n = ln(k);
      if (n === 'solidFill') o.color = colorOf(k, E.C) || o.color;
      else if (n === 'gradFill') { const g = all(k, 'gs')[0]; if (g) o.color = colorOf(g, E.C) || o.color; }
      else if (n === 'noFill') o.color = { r: 0, g: 0, b: 0, a: 0 };
      else if (n === 'latin' && attr(k, 'typeface')) o.font = attr(k, 'typeface');
      else if (n === 'highlight') o.hl = colorOf(k, E.C);
      else if (n === 'hlinkClick') o.link = true;
    }
  }
  return o;
}
/* the paragraphs of a text body, every property resolved through the chain of text styles behind it */
function paras(txBody, lv, E, base) {
  const out = [], counters = [];
  for (const p of kids(txBody, 'p')) {
    const pPr = kid(p, 'pPr'), L = clamp(n0(attr(pPr, 'lvl')), 0, 8) + 1;
    const chain = [...lv(L), pPr].filter(Boolean);
    const pa = n => { for (let i = chain.length - 1; i >= 0; i--) { const v = attr(chain[i], n); if (v != null) return v; } return null; };
    const pk = n => { for (let i = chain.length - 1; i >= 0; i--) { const v = kid(chain[i], n); if (v) return v; } return null; };
    const pick = re => { for (let i = chain.length - 1; i >= 0; i--) { const b = kids(chain[i]).find(x => re.test(ln(x))); if (b) return b; } return null; };
    const defR = chain.map(c => kid(c, 'defRPr'));
    const runs = [];
    for (const r of kids(p)) {
      const n = ln(r);
      if (n === 'r' || n === 'fld') {
        let tx = X().text(kid(r, 't'));
        if (n === 'fld' && /^slidenum$/i.test(attr(r, 'type') || '')) tx = String(E.num);
        if (tx) runs.push({ text: tx, ...runProps([...defR, kid(r, 'rPr')], E, base) });
      } else if (n === 'br') runs.push({ br: true, ...runProps([...defR, kid(r, 'rPr')], E, base) });
    }
    const end = runProps([...defR, kid(p, 'endParaRPr')], E, base);
    const sz = (runs.find(r => !r.br) || end).sz;
    const bu = pick(/^bu(None|Char|AutoNum|Blip)$/);
    let bullet = null;
    const real = runs.some(r => r.text && r.text.trim());
    if (bu && real && ln(bu) !== 'buNone') {
      const clr = pk('buClr'), szp = pk('buSzPct'), szpt = pk('buSzPts'), fnt = pk('buFont');
      const b = { color: clr ? colorOf(clr, E.C) : (runs[0] || end).color, size: szpt ? n0(attr(szpt, 'val')) : sz * (szp ? n0(attr(szp, 'val'), 100000) / 100000 : 1), font: fnt && attr(fnt, 'typeface') };
      if (ln(bu) === 'buChar') { let ch = attr(bu, 'char') || '•'; if (b.font && /wingdings|symbol|webdings/i.test(b.font)) { ch = WING[ch] || '•'; b.font = null; } b.text = ch; }
      else if (ln(bu) === 'buAutoNum') {
        counters.length = L; const start = n0(attr(bu, 'startAt'), 1), k = (counters[L - 1] = counters[L - 1] != null && counters[L - 1].type === attr(bu, 'type') ? { ...counters[L - 1], n: counters[L - 1].n + 1 } : { type: attr(bu, 'type'), n: start });
        b.text = autonum(k.type || 'arabicPeriod', k.n);
      } else b.text = '•';
      bullet = b;
    }
    if (!bu || ln(bu) !== 'buAutoNum') counters.length = Math.min(counters.length, L - 1);
    const sp = (el, key) => { const s = kid(el, 'spcPts'), pc = kid(el, 'spcPct'); return s ? n0(attr(s, 'val')) / 100 * 4 / 3 : pc ? n0(attr(pc, 'val')) / 100000 * (sz / 100 * 4 / 3) * (key === 'ln' ? 1 : 1.2) : null; };
    const lnS = pk('lnSpc');
    out.push({
      algn: pa('algn') || 'l', marL: n0(pa('marL')), indent: n0(pa('indent')), rtl: pa('rtl') === '1',
      before: pk('spcBef') ? sp(pk('spcBef')) : 0, after: pk('spcAft') ? sp(pk('spcAft')) : 0,
      line: lnS ? (kid(lnS, 'spcPct') ? { pct: n0(attr(kid(lnS, 'spcPct'), 'val'), 100000) / 100000 } : kid(lnS, 'spcPts') ? { px: n0(attr(kid(lnS, 'spcPts'), 'val')) / 100 * 4 / 3 } : null) : null,
      bullet, runs, end,
    });
  }
  return out;
}
function roman(n) { const m = [[1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']]; let s = ''; for (const [v, r] of m) while (n >= v) { s += r; n -= v; } return s; }
function autonum(type, n) {
  const m = /^(arabic|alphaLc|alphaUc|romanLc|romanUc)(.*)$/.exec(type) || ['', 'arabic', 'Period'];
  const v = m[1] === 'arabic' ? String(n) : m[1] === 'alphaLc' ? String.fromCharCode(96 + ((n - 1) % 26) + 1) : m[1] === 'alphaUc' ? String.fromCharCode(64 + ((n - 1) % 26) + 1) : m[1] === 'romanLc' ? roman(n).toLowerCase() : roman(n);
  return /ParenBoth/.test(m[2]) ? `(${v})` : /ParenR/.test(m[2]) ? `${v})` : /Plain/.test(m[2]) ? v : /Minus/.test(m[2]) ? `- ${v} -` : `${v}.`;
}

/* ================= a slide as a list of things to draw ================= */
/* one shape, with what its placeholder inherits from the layout and the master */
function shapeOf(x, E, where) {
  const ph = phOf(x), C = E.C;
  let lph = null, mph = null, cat = 'other';
  if (ph) {
    const type = attr(ph, 'type') || 'obj', idx = attr(ph, 'idx');
    if (where === 'slide') { lph = findPh(E.lph, type, idx, true); mph = findPh(E.mph, lph ? lph.type : type, null, false); }
    else if (where === 'layout') mph = findPh(E.mph, type, null, false);
    const base = PH_BASE[(lph && lph.type) || type] || 'body';
    cat = base === 'title' ? 'title' : base === 'body' ? 'body' : 'other';
    lph = lph && lph.el; mph = mph && mph.el;
  }
  const chainEls = [mph, lph, x].filter(Boolean);
  const spPr = el => kid(el, 'spPr');
  let xf = null; for (let i = chainEls.length - 1; i >= 0 && !xf; i--) { const f = kid(spPr(chainEls[i]), 'xfrm'); if (f && kid(f, 'off')) xf = xfrmOf(f); }
  if (!xf) return null;
  const st = styleOf(x, C);
  let fill, line;
  for (let i = chainEls.length - 1; i >= 0; i--) { if (fill === undefined) fill = fillOf(spPr(chainEls[i]), C); if (line === undefined) line = lineOf(kid(spPr(chainEls[i]), 'ln'), C); }
  if (fill === undefined) fill = st.fill;
  line = line || st.line ? { ...(st.line || {}), ...(line || {}) } : undefined;
  if (line && !line.fill && !st.line) line = undefined;
  let geom = null; for (let i = chainEls.length - 1; i >= 0 && !geom; i--) geom = kid(spPr(chainEls[i]), 'prstGeom') || kid(spPr(chainEls[i]), 'custGeom');
  const node = { t: 'sp', ...xf, fill, line, geom: geom && ln(geom) === 'custGeom' ? { cust: custom(geom, xf.w, xf.h) } : { prst: geom ? attr(geom, 'prst') : 'rect', av: geom ? avOf(geom) : {} } };
  const tx = kid(x, 'txBody');
  if (tx && all(tx, 't').some(e => X().text(e))) {
    const txStyle = E.master ? kid(kid(E.master, 'txStyles'), cat === 'title' ? 'titleStyle' : cat === 'body' ? 'bodyStyle' : 'otherStyle') : null;
    /* the shape's style (its fontRef: white text on an accent fill) sits over the presentation's default text */
    const fr = path(x, 'style/fontRef'), frc = fr && kids(fr).find(k => COLOR.has(ln(k)));
    const styleLvl = fr ? { n: 'a:lvl', a: {}, c: [{ n: 'a:defRPr', a: {}, c: [...(frc ? [{ n: 'a:solidFill', a: {}, c: [frc] }] : []), { n: 'a:latin', a: { typeface: attr(fr, 'idx') === 'major' ? '+mj-lt' : '+mn-lt' }, c: [] }] }] } : null;
    const lvs = ph ? [txStyle, kid(kid(mph, 'txBody'), 'lstStyle'), kid(kid(lph, 'txBody'), 'lstStyle'), kid(tx, 'lstStyle')] : [E.S.defText, kid(tx, 'lstStyle')];
    const lv = L => { const out = lvs.map(s => kid(s, LVL(L))).filter(Boolean); if (styleLvl) out.splice(ph ? 0 : Math.min(1, out.length), 0, styleLvl); return out; };
    const bp = [mph, lph, x].filter(Boolean).map(el => kid(kid(el, 'txBody'), 'bodyPr')).filter(Boolean);
    const ba = n => { for (let i = bp.length - 1; i >= 0; i--) { const v = attr(bp[i], n); if (v != null) return v; } return null; };
    let fit = null; for (let i = bp.length - 1; i >= 0 && !fit; i--) fit = kid(bp[i], 'normAutofit');
    node.text = {
      paras: paras(tx, lv, E, { color: st.fontColor || (ph ? null : scheme(C, 'tx1')) || scheme(C, 'tx1'), font: st.font }),
      anchor: ba('anchor') || (cat === 'title' && !ph ? 't' : 't'), wrap: ba('wrap') !== 'none', vert: ba('vert'),
      ins: ['lIns', 'tIns', 'rIns', 'bIns'].map((k, i) => n0(ba(k), i % 2 ? 45720 : 91440)),
      scale: fit ? n0(attr(fit, 'fontScale'), 100000) / 100000 : 1, lnRed: fit ? n0(attr(fit, 'lnSpcReduction')) / 100000 : 0,
      rot: n0(ba('rot')) / 60000, upright: ba('upright') === '1',
    };
  }
  return node;
}
function picOf(x, E, rels) {
  const sp = kid(x, 'spPr'), xf = xfrmOf(kid(sp, 'xfrm'));
  const ph = phOf(x); let pos = xf;
  if (!pos && ph) { const l = findPh(E.lph, attr(ph, 'type') || 'obj', attr(ph, 'idx'), true); const f = l && kid(kid(l.el, 'spPr'), 'xfrm'); pos = f && xfrmOf(f); }
  if (!pos) return null;
  const bf = kid(x, 'blipFill'), blip = kid(bf, 'blip'), src = kid(bf, 'srcRect');
  const rid = svgBlip(blip) || attr(blip, 'embed') || attr(blip, 'link'), r = rid && rels.get(rid);
  const cNv = path(x, 'nvPicPr/cNvPr');
  const geom = kid(sp, 'prstGeom');
  return { t: 'pic', ...pos, src: r && !r.ext ? r.target : null, alpha: colorAlpha(blip), crop: src ? ['l', 't', 'r', 'b'].map(k => n0(attr(src, k)) / 100000) : null,
    alt: attr(cNv, 'descr') || attr(cNv, 'title') || '', round: geom && attr(geom, 'prst') !== 'rect' ? preset(attr(geom, 'prst'), P(pos.w), P(pos.h), avOf(geom)) : null, line: lineOf(kid(sp, 'ln'), E.C),
    video: !!all(path(x, 'nvPicPr/nvPr'), 'videoFile').length || !!all(path(x, 'nvPicPr/nvPr'), 'audioFile').length };
}
function frameOf(x, E, rels, where) {
  const xf = xfrmOf(kid(x, 'xfrm')); if (!xf) return null;
  const gd = path(x, 'graphic/graphicData'), uri = attr(gd, 'uri') || '';
  if (/\/table$/.test(uri)) { const tb = kid(gd, 'tbl'); return tb ? { t: 'tbl', ...xf, ...tableOf(tb, E) } : null; }
  if (/\/chart$/.test(uri)) {
    const rid = attr(kid(gd, 'chart'), 'id'), r = rid && rels.get(rid);
    const doc = r && E.S.parts.get(r.target);
    const ch = doc && chartOf(doc, E.C);
    if (ch) return { t: 'chart', ...xf, chart: ch };
    return null;
  }
  if (/\/diagram$/.test(uri)) {
    const dm = rels.get(attr(kid(gd, 'relIds'), 'dm'));
    const data = dm && E.S.parts.get(dm.target);
    const ext = data && all(data, 'dataModelExt')[0], draw = ext && rels.get(attr(ext, 'relId'));
    const dd = draw && E.S.parts.get(draw.target);
    if (dd) { const tree = find(dd, 'spTree'); return { t: 'grp', ...xf, chX: 0, chY: 0, chW: xf.w, chH: xf.h, kids: tree ? treeOf(tree, E, rels, where) : [] }; }
    return null;
  }
  /* an embedded object or anything else: the picture it carries for itself */
  const pic = find(gd, 'pic');
  if (pic) { const p = picOf(pic, E, rels); if (p) return { ...p, ...xf }; }
  return null;
}
function treeOf(tree, E, rels, where) {
  const out = [];
  for (const x of kids(tree)) {
    const n = ln(x);
    const cNv = kids(x).find(k => /^nv/.test(ln(k)));
    if (cNv && attr(kid(cNv, 'cNvPr'), 'hidden') === '1') continue;
    if (where !== 'slide' && phOf(x)) continue;          /* the master's and layout's placeholders are places, not shapes */
    let node = null;
    try {
      if (n === 'sp' || n === 'cxnSp') node = shapeOf(x, E, where);
      else if (n === 'pic') node = picOf(x, E, rels);
      else if (n === 'graphicFrame') node = frameOf(x, E, rels, where);
      else if (n === 'grpSp') { const xf = xfrmOf(path(x, 'grpSpPr/xfrm')); if (xf) node = { t: 'grp', ...xf, kids: treeOf(x, E, rels, where), fill: fillOf(kid(x, 'grpSpPr'), E.C) }; }
      else if (n === 'AlternateContent') {
        const ch = kid(x, 'Choice'), fb = kid(x, 'Fallback');
        let got = ch ? treeOf(ch, E, rels, where) : [];
        if (!got.length && fb) got = treeOf(fb, E, rels, where);
        out.push(...got); continue;
      }
    } catch { node = null; }
    if (node) out.push(node);
  }
  return out;
}
/* a group whose children ask for the group's fill */
function grpFill(nodes, fill) { for (const n of nodes) { if (n.fill && n.fill.k === 'grp') n.fill = fill; if (n.t === 'grp') grpFill(n.kids, n.fill && n.fill.k !== 'grp' ? n.fill : fill); } return nodes; }
function bgOf(el, C) {
  const bg = path(el, 'cSld/bg'); if (!bg) return undefined;
  const pr = kid(bg, 'bgPr'); if (pr) return fillOf(pr, C);
  const ref = kid(bg, 'bgRef');
  if (ref) { const i = n0(attr(ref, 'idx')), ph = colorOf(ref, C), src = i >= 1001 ? C.th.bgFills[i - 1001] : C.th.fills[i - 1]; const f = src ? fillOf({ c: [src] }, C, ph) : { k: 'solid', c: ph }; return f && f.k === 'img' ? { k: 'solid', c: ph } : f; }
  return undefined;
}
function modelOf(S, i) {
  const s = S.slides[i];
  if (s.model) return s.model;
  if (s.bad) return (s.model = { bad: true });
  const E = envOf(S, s, i + 1);
  const shows = el => !el || attr(el, 'showMasterSp') !== '0';
  const tree = el => path(el, 'cSld/spTree');
  const nodes = [];
  if (s.layoutOnly) {
    if (E.master && shows(E.sld)) nodes.push(...treeOf(tree(E.master), E, E.mrels, 'master'));
    nodes.push(...treeOf(tree(E.sld), { ...E, lph: [] }, E.rels, 'layout'));
    /* a layout's placeholders, drawn as dashed places with their prompt text */
    for (const x of kids(tree(E.sld))) if (phOf(x) && ln(x) === 'sp') { const sp = shapeOf(x, { ...E, lph: [] }, 'layout'); if (sp) { sp.fill = { k: 'none' }; sp.line = { w: 9525, fill: { k: 'solid', c: { r: 128, g: 128, b: 128, a: .6 } }, dash: 'dash' }; nodes.push(sp); } }
  } else {
    if (E.master && shows(E.layout) && shows(E.sld)) nodes.push(...treeOf(tree(E.master), E, E.mrels, 'master'));
    if (E.layout && shows(E.sld)) nodes.push(...treeOf(tree(E.layout), E, E.lrels, 'layout'));
    nodes.push(...treeOf(tree(E.sld), E, E.rels, 'slide'));
  }
  let bg = bgOf(E.sld, E.C); let bgRels = E.rels;
  if (bg === undefined && E.layout) { bg = bgOf(E.layout, E.C); bgRels = E.lrels; }
  if (bg === undefined && E.master) { bg = bgOf(E.master, E.C); bgRels = E.mrels; }
  if (bg && bg.k === 'img') { const r = bgRels.get(bg.svg || bg.rid); bg.src = r && !r.ext ? r.target : null; }
  resolveImgs(nodes, E);
  return (s.model = { nodes: grpFill(nodes, null), bg: bg || { k: 'solid', c: scheme(E.C, 'bg1') }, C: E.C });
}
/* shapes filled with a picture: the part it comes from */
function resolveImgs(nodes, E) {
  for (const n of nodes) {
    if (n.fill && n.fill.k === 'img' && !n.fill.src) { for (const rels of [E.rels, E.lrels, E.mrels]) { const r = rels && rels.get(n.fill.svg || n.fill.rid); if (r && !r.ext) { n.fill.src = r.target; break; } } }
    if (n.t === 'grp') resolveImgs(n.kids, E);
  }
}

/* ================= tables ================= */
/* the parts of a table style (or the look of PowerPoint's default, Medium Style 2, when the file doesn't hold it) */
function tableStyle(S, id, C) {
  const st = S.tblStyles.get(id) || S.tblStyles.get(S.tblDef);
  const parts = {};
  if (st) {
    for (const p of kids(st)) {
      const tc = kid(p, 'tcStyle'), tx = kid(p, 'tcTxStyle');
      const fl = kid(tc, 'fill'), bd = kid(tc, 'tcBdr');
      const border = {};
      for (const b of kids(bd)) { const l = kid(b, 'ln'); if (l) border[ln(b)] = lineOf(l, C); }
      parts[ln(p)] = { fill: fl ? fillOf(fl, C) : undefined, color: tx ? colorOf(tx, C) : null, b: tx ? attr(tx, 'b') === 'on' : undefined, border };
    }
    return parts;
  }
  if (!id) return null;
  const a1 = scheme(C, 'accent1'), lt = scheme(C, 'lt1') || { r: 255, g: 255, b: 255, a: 1 }, tint = v => ({ r: 255 - (255 - a1.r) * v, g: 255 - (255 - a1.g) * v, b: 255 - (255 - a1.b) * v, a: 1 });
  const white = { w: 12700, fill: { k: 'solid', c: lt } };
  return {
    wholeTbl: { fill: { k: 'solid', c: tint(.2) }, color: scheme(C, 'dk1'), border: { insideH: white, insideV: white, left: white, right: white, top: white, bottom: white } },
    band1H: { fill: { k: 'solid', c: tint(.4) } }, firstRow: { fill: { k: 'solid', c: a1 }, color: lt, b: true }, lastRow: { fill: { k: 'solid', c: a1 }, color: lt, b: true },
    firstCol: { fill: { k: 'solid', c: a1 }, color: lt, b: true }, lastCol: { fill: { k: 'solid', c: a1 }, color: lt, b: true },
  };
}
function tableOf(tb, E) {
  const pr = kid(tb, 'tblPr'), C = E.C, flag = n => attr(pr, n) === '1' || attr(pr, n) === 'true';
  const sid = X().val(pr, 'tableStyleId');
  const TS = tableStyle(E.S, sid, C) || {};
  const cols = kids(kid(tb, 'tblGrid'), 'gridCol').map(c => n0(attr(c, 'w')));
  const trs = kids(tb, 'tr'), nr = trs.length, nc = cols.length;
  const rows = trs.map((tr, ri) => ({
    h: n0(attr(tr, 'h')),
    cells: kids(tr, 'tc').map((tc, ci) => {
      if (attr(tc, 'hMerge') === '1' || attr(tc, 'vMerge') === '1' || attr(tc, 'hMerge') === 'true' || attr(tc, 'vMerge') === 'true') return { skip: true };
      const regs = ['wholeTbl'];
      const bodyRi = ri - (flag('firstRow') ? 1 : 0);
      if (flag('bandRow') && bodyRi >= 0 && !(flag('lastRow') && ri === nr - 1)) regs.push(bodyRi % 2 ? 'band2H' : 'band1H');
      if (flag('bandCol')) regs.push((ci - (flag('firstCol') ? 1 : 0)) % 2 ? 'band2V' : 'band1V');
      if (flag('firstCol') && ci === 0) regs.push('firstCol');
      if (flag('lastCol') && ci === nc - 1) regs.push('lastCol');
      if (flag('lastRow') && ri === nr - 1) regs.push('lastRow');
      if (flag('firstRow') && ri === 0) regs.push('firstRow');
      let fill, color = scheme(C, 'tx1'), b = false; const border = {};
      for (const r of regs) { const p = TS[r]; if (!p) continue; if (p.fill !== undefined) fill = p.fill; if (p.color) color = p.color; if (p.b !== undefined) b = p.b; Object.assign(border, p.border || {}); }
      const tcPr = kid(tc, 'tcPr');
      const own = fillOf(tcPr, C); if (own) fill = own;
      const side = (n, outer, inner) => lineOf(kid(tcPr, n), C) || border[outer] || border[inner];
      const span = n0(attr(tc, 'gridSpan'), 1), rspan = n0(attr(tc, 'rowSpan'), 1);
      const lvs = [E.S.defText, kid(kid(tc, 'txBody'), 'lstStyle')], lv = L => lvs.map(s => kid(s, LVL(L))).filter(Boolean);
      return {
        span, rspan, fill,
        bl: side('lnL', ci === 0 ? 'left' : 'insideV', 'left'), br: side('lnR', ci + span >= nc ? 'right' : 'insideV', 'right'),
        bt: side('lnT', ri === 0 ? 'top' : 'insideH', 'top'), bb: side('lnB', ri + rspan >= nr ? 'bottom' : 'insideH', 'bottom'),
        ins: [n0(attr(tcPr, 'marL'), 91440), n0(attr(tcPr, 'marT'), 45720), n0(attr(tcPr, 'marR'), 91440), n0(attr(tcPr, 'marB'), 45720)], anchor: attr(tcPr, 'anchor') || 't',
        paras: kid(tc, 'txBody') ? paras(kid(tc, 'txBody'), lv, E, { color, b }) : [],
      };
    }),
  }));
  return { cols, rows };
}

/* ================= charts: from the numbers the chart keeps for itself ================= */
const CHART_TYPES = ['barChart', 'bar3DChart', 'lineChart', 'line3DChart', 'areaChart', 'area3DChart', 'pieChart', 'pie3DChart', 'doughnutChart', 'ofPieChart', 'scatterChart', 'radarChart', 'bubbleChart'];
const cache = el => { const c = el && (find(el, 'strCache') || find(el, 'numCache') || find(el, 'lvl')); if (!c) { const v = el && kid(el, 'v'); return v ? [X().text(v)] : []; } const n = n0(X().val(c, 'ptCount'), 0); const out = new Array(n).fill(''); for (const p of kids(c, 'pt')) { const i = n0(attr(p, 'idx')); out[i] = X().val(p, 'v'); } return out; };
function chartOf(doc, C) {
  const ch = find(doc, 'chart'); if (!ch) return null;
  const pa = kid(ch, 'plotArea'); if (!pa) return null;
  const groups = kids(pa).filter(x => CHART_TYPES.includes(ln(x)));
  if (!groups.length) return null;
  const titleEl = kid(ch, 'title');
  const title = titleEl ? all(titleEl, 't').map(X().text).join('') || '' : '';
  const out = { title: attr(kid(ch, 'autoTitleDeleted'), 'val') === '1' ? '' : title, legend: !!kid(ch, 'legend'), legendPos: attr(path(ch, 'legend/legendPos'), 'val') || 'r', groups: [] };
  let k = 0;
  for (const g of groups) {
    const type = ln(g).replace(/3D/, '').replace('Chart', '');
    const grp = { type: type === 'ofPie' ? 'pie' : type, dir: attr(kid(g, 'barDir'), 'val') || 'col', grouping: attr(kid(g, 'grouping'), 'val') || 'clustered', vary: attr(kid(g, 'varyColors'), 'val') === '1', hole: n0(attr(kid(g, 'holeSize'), 'val'), 50), series: [] };
    for (const s of kids(g, 'ser')) {
      const color = colorOf(path(s, 'spPr/solidFill'), C) || colorOf(path(s, 'spPr/ln/solidFill'), C) || seriesColor(C, k);
      const vals = cache(kid(s, 'val') || kid(s, 'yVal')).map(v => (v === '' ? null : n0(v, null)));
      const pts = new Map(kids(s, 'dPt').map(d => [n0(X().val(d, 'idx')), colorOf(path(d, 'spPr/solidFill'), C)]));
      grp.series.push({ name: cache(kid(s, 'tx')).join(' ') || t('Series {n}', { n: k + 1 }), cats: cache(kid(s, 'cat') || kid(s, 'xVal')), vals, color, pts, line: grp.type === 'line' || grp.type === 'scatter' || grp.type === 'radar' });
      k++;
    }
    if (grp.series.length) out.groups.push(grp);
  }
  return out.groups.length ? out : null;
}
function seriesColor(C, k) {
  const base = scheme(C, `accent${(k % 6) + 1}`), round = Math.floor(k / 6);
  if (!round) return base;
  const f = round % 2 ? .6 : 1.4; return { r: clamp(base.r * f, 0, 255), g: clamp(base.g * f, 0, 255), b: clamp(base.b * f, 0, 255), a: 1 };
}
const nice = (mx, mn) => {
  const span = mx - mn || Math.abs(mx) || 1, raw = span / 5, mag = Math.pow(10, Math.floor(Math.log10(raw))), st = [1, 2, 2.5, 5, 10].map(x => x * mag).find(x => span / x <= 6) || raw;
  return { lo: Math.floor(mn / st) * st, hi: Math.ceil(mx / st) * st, step: st };
};
const fmtN = v => { const a = Math.abs(v); return a >= 1e9 ? `${+(v / 1e9).toFixed(1)}B` : a >= 1e6 ? `${+(v / 1e6).toFixed(1)}M` : a >= 1e4 ? `${+(v / 1e3).toFixed(1)}k` : String(+v.toFixed(2)); };
function chartSvg(ch, w, h, C) {
  const ink = css(scheme(C, 'tx1')), faint = css({ ...scheme(C, 'tx1'), a: .55 }), grid = css({ ...scheme(C, 'tx1'), a: .14 });
  const fs = clamp(Math.min(w, h) / 26, 9, 16);
  let top = 8, bottom = 8, right = 10, left = 10;
  let svg = '';
  if (ch.title) { svg += `<text x="${f2(w / 2)}" y="${f2(fs * 1.5)}" text-anchor="middle" font-size="${f2(fs * 1.25)}" font-weight="600" fill="${ink}">${esc(ch.title)}</text>`; top += fs * 2; }
  const pie = ch.groups[0].type === 'pie' || ch.groups[0].type === 'doughnut';
  const legendItems = pie ? ch.groups[0].series[0].cats.map((c, i) => [c, ch.groups[0].series[0].pts.get(i) || seriesColor(C, i)]) : ch.groups.flatMap(g => g.series.map(s => [s.name, s.color]));
  if (ch.legend && legendItems.length) {
    const y = h - fs * .8; let x = 0; const items = legendItems.map(([name, col]) => { const s = `<rect x="${f2(x)}" y="${f2(y - fs * .75)}" width="${f2(fs * .8)}" height="${f2(fs * .8)}" rx="2" fill="${css(col)}"/><text x="${f2(x + fs * 1.1)}" y="${f2(y)}" font-size="${f2(fs)}" fill="${faint}">${esc(String(name).slice(0, 40))}</text>`; x += fs * 1.1 + String(name).slice(0, 40).length * fs * .55 + fs * 1.2; return s; });
    svg += `<g transform="translate(${f2(Math.max(0, (w - x) / 2))} 0)">${items.join('')}</g>`; bottom += fs * 1.8;
  }
  if (pie) {
    const s = ch.groups[0].series[0], vals = s.vals.map(v => Math.max(0, v || 0)), tot = vals.reduce((a, b) => a + b, 0) || 1;
    const cx = w / 2, cy = top + (h - top - bottom) / 2, r = Math.max(4, Math.min(w - 20, h - top - bottom) / 2 - 4), hole = ch.groups[0].type === 'doughnut' ? r * clamp(ch.groups[0].hole, 10, 90) / 100 : 0;
    let an = -Math.PI / 2;
    vals.forEach((v, i) => {
      const sw = v / tot * Math.PI * 2; if (!sw) return;
      const col = css(s.pts.get(i) || (ch.groups[0].vary || true ? seriesColor(C, i) : s.color));
      const p = (rr, a) => `${f2(cx + Math.cos(a) * rr)} ${f2(cy + Math.sin(a) * rr)}`, big = sw > Math.PI ? 1 : 0;
      svg += sw >= Math.PI * 2 - 1e-6 ? `<circle cx="${f2(cx)}" cy="${f2(cy)}" r="${f2(r)}" fill="${col}"/>` : `<path d="M${p(hole, an)}L${p(r, an)}A${f2(r)} ${f2(r)} 0 ${big} 1 ${p(r, an + sw)}L${p(hole, an + sw)}${hole ? `A${f2(hole)} ${f2(hole)} 0 ${big} 0 ${p(hole, an)}` : ''}Z" fill="${col}" stroke="${css(scheme(C, 'bg1'))}" stroke-width="1.5"/>`;
      if (sw > .25) svg += `<text x="${f2(cx + Math.cos(an + sw / 2) * (hole ? (r + hole) / 2 : r * .64))}" y="${f2(cy + Math.sin(an + sw / 2) * (hole ? (r + hole) / 2 : r * .64) + fs * .35)}" text-anchor="middle" font-size="${f2(fs)}" fill="#fff" font-weight="600">${Math.round(v / tot * 100)}%</text>`;
      an += sw;
    });
    if (hole) svg += `<circle cx="${f2(cx)}" cy="${f2(cy)}" r="${f2(hole)}" fill="none"/>`;
    return svg;
  }
  /* bars, columns, lines and areas on one pair of axes */
  const cats = ch.groups[0].series[0].cats.length ? ch.groups[0].series[0].cats : ch.groups[0].series[0].vals.map((_, i) => String(i + 1));
  const n = Math.max(1, ...ch.groups.flatMap(g => g.series.map(s => s.vals.length)));
  let mx = 0, mn = 0;
  for (const g of ch.groups) {
    if (/stacked/i.test(g.grouping) && g.type !== 'line') { for (let i = 0; i < n; i++) { let p = 0, q = 0; for (const s of g.series) { const v = s.vals[i] || 0; if (v >= 0) p += v; else q += v; } if (/percent/i.test(g.grouping)) { mx = Math.max(mx, 100); } else { mx = Math.max(mx, p); mn = Math.min(mn, q); } } }
    else for (const s of g.series) for (const v of s.vals) if (v != null) { mx = Math.max(mx, v); mn = Math.min(mn, v); }
  }
  const ax = nice(mx, mn), horiz = ch.groups[0].type === 'bar' && ch.groups[0].dir === 'bar';
  const labW = horiz ? Math.min(w * .3, Math.max(...cats.map(c => String(c).length)) * fs * .55 + 8) : Math.max(...[ax.lo, ax.hi].map(v => fmtN(v).length)) * fs * .6 + 8;
  left += labW; bottom += horiz ? fs * 1.6 : fs * 1.8;
  const pw = Math.max(10, w - left - right), ph = Math.max(10, h - top - bottom);
  const vpos = v => (v - ax.lo) / ((ax.hi - ax.lo) || 1);
  for (let v = ax.lo; v <= ax.hi + ax.step / 2; v += ax.step) {
    const f = vpos(v);
    if (horiz) svg += `<line x1="${f2(left + f * pw)}" y1="${f2(top)}" x2="${f2(left + f * pw)}" y2="${f2(top + ph)}" stroke="${grid}"/><text x="${f2(left + f * pw)}" y="${f2(top + ph + fs * 1.2)}" text-anchor="middle" font-size="${f2(fs * .9)}" fill="${faint}">${fmtN(v)}</text>`;
    else svg += `<line x1="${f2(left)}" y1="${f2(top + ph - f * ph)}" x2="${f2(left + pw)}" y2="${f2(top + ph - f * ph)}" stroke="${grid}"/><text x="${f2(left - 6)}" y="${f2(top + ph - f * ph + fs * .32)}" text-anchor="end" font-size="${f2(fs * .9)}" fill="${faint}">${fmtN(v)}</text>`;
  }
  const band = (horiz ? ph : pw) / n, every = Math.max(1, Math.ceil(n * fs * 3.2 / (horiz ? ph * 2.2 : pw)));
  cats.slice(0, n).forEach((c, i) => { if (i % every) return; const label = esc(String(c).slice(0, 18)); svg += horiz ? `<text x="${f2(left - 6)}" y="${f2(top + band * (i + .5) + fs * .32)}" text-anchor="end" font-size="${f2(fs * .9)}" fill="${faint}">${label}</text>` : `<text x="${f2(left + band * (i + .5))}" y="${f2(top + ph + fs * 1.3)}" text-anchor="middle" font-size="${f2(fs * .9)}" fill="${faint}">${label}</text>`; });
  const zero = vpos(Math.max(ax.lo, Math.min(0, ax.hi)));
  for (const g of ch.groups) {
    const stacked = /stacked/i.test(g.grouping), pct = /percent/i.test(g.grouping);
    const tot = i => g.series.reduce((a, s) => a + Math.abs(s.vals[i] || 0), 0) || 1;
    if (g.type === 'bar') {
      const ns = stacked ? 1 : g.series.length, bw = band * .7 / ns;
      const pos = new Array(n).fill(0), neg = new Array(n).fill(0);
      g.series.forEach((s, si) => s.vals.forEach((v0, i) => {
        if (v0 == null) return; let v = pct ? v0 / tot(i) * 100 : v0; let a = 0;
        if (stacked) { if (v >= 0) { a = pos[i]; pos[i] += v; } else { a = neg[i]; neg[i] += v; } }
        const f1 = vpos(a), f2_ = vpos(a + v), lo = Math.min(f1, f2_), hi = Math.max(f1, f2_);
        const off = band * .15 + (stacked ? 0 : si * bw), col = css(s.pts.get(i) || (g.vary && g.series.length === 1 ? seriesColor(C, i) : s.color));
        const bl = stacked ? lo : Math.min(zero, f2_), bh = stacked ? hi - lo : Math.abs(f2_ - zero);
        svg += horiz ? `<rect x="${f2(left + bl * pw)}" y="${f2(top + band * i + off)}" width="${f2(Math.max(.5, bh * pw))}" height="${f2(bw)}" fill="${col}"/>`
          : `<rect x="${f2(left + band * i + off)}" y="${f2(top + ph - (bl + bh) * ph)}" width="${f2(bw)}" height="${f2(Math.max(.5, bh * ph))}" fill="${col}"/>`;
      }));
    } else {
      const acc = new Array(n).fill(0);
      for (const s of g.series) {
        const pts = s.vals.map((v0, i) => { if (v0 == null) return null; let v = pct ? v0 / tot(i) * 100 : v0; if (stacked) { acc[i] += v; v = acc[i]; } return [left + band * (i + .5), top + ph - vpos(v) * ph]; });
        const segs = pts.filter(Boolean).map(p => `${f2(p[0])} ${f2(p[1])}`);
        if (!segs.length) continue;
        if (g.type === 'area') svg += `<path d="M${f2(pts.find(Boolean)[0])} ${f2(top + ph - zero * ph)}L${segs.join('L')}L${f2(pts.filter(Boolean).pop()[0])} ${f2(top + ph - zero * ph)}Z" fill="${css({ ...s.color, a: .55 })}" stroke="${css(s.color)}"/>`;
        else { svg += `<path d="M${segs.join('L')}" fill="none" stroke="${css(s.color)}" stroke-width="${f2(Math.max(1.5, fs / 6))}" stroke-linejoin="round"/>`; if (n <= 40) svg += pts.filter(Boolean).map(p => `<circle cx="${f2(p[0])}" cy="${f2(p[1])}" r="${f2(Math.max(2, fs / 5))}" fill="${css(s.color)}"/>`).join(''); }
      }
    }
  }
  svg += horiz ? `<line x1="${f2(left + zero * pw)}" y1="${f2(top)}" x2="${f2(left + zero * pw)}" y2="${f2(top + ph)}" stroke="${faint}"/>` : `<line x1="${f2(left)}" y1="${f2(top + ph - zero * ph)}" x2="${f2(left + pw)}" y2="${f2(top + ph - zero * ph)}" stroke="${faint}"/>`;
  return svg;
}

/* ================= drawing the list as HTML and SVG ================= */
const UNSHOWN = /\.(emf|wmf|emz|wmz|tiff?|wdp|jxr|pict?)$/i;
const MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', jfif: 'image/jpeg', gif: 'image/gif', bmp: 'image/bmp', svg: 'image/svg+xml', webp: 'image/webp', ico: 'image/x-icon', avif: 'image/avif' };
let gid = 0;
function fillSvg(f, defs) {
  if (!f || f.k === 'none' || f.k === 'grp') return 'none';
  if (f.k === 'solid') return css(f.c);
  if (f.k === 'grad') {
    const id = `slg${++gid}`, a = (f.ang || 0) * Math.PI / 180, dx = Math.cos(a) / 2, dy = Math.sin(a) / 2;
    defs.push(f.radial ? `<radialGradient id="${id}">${f.stops.map(s => `<stop offset="${f2(s.p)}%" stop-color="${css(s.c)}"/>`).join('')}</radialGradient>`
      : `<linearGradient id="${id}" x1="${f2(.5 - dx)}" y1="${f2(.5 - dy)}" x2="${f2(.5 + dx)}" y2="${f2(.5 + dy)}">${f.stops.map(s => `<stop offset="${f2(s.p)}%" stop-color="${css(s.c)}"/>`).join('')}</linearGradient>`);
    return `url(#${id})`;
  }
  if (f.k === 'img' && f.src && !UNSHOWN.test(f.src)) { const id = `slp${++gid}`; defs.push(`<pattern id="${id}" patternContentUnits="objectBoundingBox" width="1" height="1"><image data-part="${esc(f.src)}" width="1" height="1" preserveAspectRatio="none"${f.alpha < 1 ? ` opacity="${f2(f.alpha)}"` : ''}/></pattern>`); return `url(#${id})`; }
  return 'none';
}
const fillCss = f => !f || f.k === 'none' || f.k === 'grp' ? '' : f.k === 'solid' ? css(f.c) : f.k === 'grad' ? (f.radial ? `radial-gradient(${f.stops.map(s => `${css(s.c)} ${f2(s.p)}%`).join(',')})` : `linear-gradient(${f2((f.ang || 0) + 90)}deg,${f.stops.map(s => `${css(s.c)} ${f2(s.p)}%`).join(',')})`) : '';
const DASH = { dash: [4, 3], sysDash: [3, 1], sysDot: [1, 1], dot: [1, 2], lgDash: [8, 3], dashDot: [4, 3, 1, 3], lgDashDot: [8, 3, 1, 3], lgDashDotDot: [8, 3, 1, 3, 1, 3], sysDashDot: [3, 1, 1, 1], sysDashDotDot: [3, 1, 1, 1, 1, 1] };
function stroke(l, defs) {
  if (!l || !l.fill || l.fill.k === 'none') return 'stroke="none"';
  const w = Math.max(.5, P(l.w != null ? l.w : 9525));
  let s = `stroke="${l.fill.k === 'solid' ? css(l.fill.c) : 'currentColor'}" stroke-width="${f2(w)}"`;
  if (l.dash && DASH[l.dash]) s += ` stroke-dasharray="${DASH[l.dash].map(x => f2(x * w)).join(' ')}"`;
  for (const [k, end] of [['head', 'start'], ['tail', 'end']]) if (l[k]) {
    const id = `slm${++gid}`, c = l.fill.k === 'solid' ? css(l.fill.c) : 'currentColor';
    const shape = l[k] === 'oval' ? '<circle cx="5" cy="5" r="4"/>' : l[k] === 'diamond' ? '<path d="M5 0L10 5L5 10L0 5Z"/>' : l[k] === 'arrow' ? `<path d="M1 1L9 5L1 9" fill="none" stroke="${c}" stroke-width="1.6"/>` : '<path d="M0 0L10 5L0 10Z"/>';
    defs.push(`<marker id="${id}" viewBox="0 0 10 10" refX="${k === 'head' ? 1 : 9}" refY="5" markerWidth="${w < 2 ? 5 : 3.2}" markerHeight="${w < 2 ? 5 : 3.2}" orient="auto-start-reverse" fill="${c}">${shape}</marker>`);
    s += ` marker-${end}="url(#${id})"`;
  }
  return s;
}
const box = (n, extra = '') => `left:${P(n.x)}px;top:${P(n.y)}px;width:${Math.max(0, P(n.w))}px;height:${Math.max(0, P(n.h))}px;${n.rot ? `transform:rotate(${f2(n.rot)}deg);` : ''}${extra}`;
function textHtml(T, th, C) {
  const s = T.scale || 1;
  const ps = T.paras.map(p => {
    const lh = p.line ? (p.line.pct != null ? `line-height:${f2(Math.max(.6, p.line.pct * (1 - T.lnRed)) * 1.2)}` : `line-height:${f2(p.line.px * s)}px`) : T.lnRed ? `line-height:${f2(1.2 * (1 - T.lnRed))}` : '';
    const st = `text-align:${{ ctr: 'center', r: 'right', just: 'justify', dist: 'justify' }[p.algn] || 'left'};${p.marL || p.indent ? `padding-left:${P(p.marL)}px;text-indent:${P(p.indent)}px;` : ''}${p.before ? `margin-top:${f2(p.before * s)}px;` : ''}${p.after ? `margin-bottom:${f2(p.after * s)}px;` : ''}${lh};${p.rtl ? 'direction:rtl;' : ''}`;
    const run = r => {
      const px = f2(r.sz / 100 * 4 / 3 * s * (r.base ? .67 : 1));
      if (r.br) return '<br>';
      const col = r.link ? css(scheme(C, 'hlink')) : css(r.color || { r: 0, g: 0, b: 0, a: 1 });
      const deco = [r.u || r.link ? 'underline' : '', r.s ? 'line-through' : ''].filter(Boolean).join(' ');
      return `<span style="font-size:${px}px;font-family:${esc(fontCss(r.font, th))};color:${col};${r.b ? 'font-weight:700;' : ''}${r.i ? 'font-style:italic;' : ''}${deco ? `text-decoration:${deco};` : ''}${r.base ? `vertical-align:${r.base > 0 ? 'super' : 'sub'};` : ''}${r.cap === 'all' ? 'text-transform:uppercase;' : r.cap === 'small' ? 'font-variant:small-caps;' : ''}${r.spc ? `letter-spacing:${f2(r.spc / 100 * 4 / 3 * s)}px;` : ''}${r.hl ? `background:${css(r.hl)};` : ''}">${esc(r.text)}</span>`;
    };
    const bu = p.bullet ? `<span class="sl-bu" style="${p.indent < 0 ? `width:${P(-p.indent)}px;` : 'margin-right:.4em;'}font-size:${f2(p.bullet.size / 100 * 4 / 3 * s)}px;color:${css(p.bullet.color)};${p.bullet.font ? `font-family:${esc(fontCss(p.bullet.font, th))};` : ''}">${esc(p.bullet.text)}</span>` : '';
    const body = p.runs.length ? p.runs.map(run).join('') : '';
    const endPx = f2(p.end.sz / 100 * 4 / 3 * s);
    return `<p style="${st}font-size:${endPx}px">${bu}${body || '\u200B'}</p>`;
  }).join('');
  return ps;
}
function nodeHtml(n, M, th) {
  const C = M.C;
  if (n.t === 'grp') {
    const sx = n.chW ? n.w / n.chW : 1, sy = n.chH ? n.h / n.chH : 1;
    return `<div class="sl-o" style="${box(n)}${n.flipH || n.flipV ? '' : ''}"><div class="sl-gi" style="width:${P(n.chW || n.w)}px;height:${P(n.chH || n.h)}px;transform:${n.flipH ? 'scaleX(-1) ' : ''}${n.flipV ? 'scaleY(-1) ' : ''}scale(${f2(sx * 1e4) / 1e4},${f2(sy * 1e4) / 1e4}) translate(${-P(n.chX || 0)}px,${-P(n.chY || 0)}px)">${n.kids.map(k => nodeHtml(k, M, th)).join('')}</div></div>`;
  }
  if (n.t === 'pic') {
    if (!n.src || UNSHOWN.test(n.src)) return `<div class="sl-o sl-ph" style="${box(n)}" title="${esc(n.alt)}"><span>${esc(n.src ? t("A picture in a format StellarVisor can't show ({format})", { format: n.src.split('.').pop().toUpperCase() }) : t('A linked picture'))}</span></div>`;
    const cr = n.crop || [0, 0, 0, 0], fw = 1 - cr[0] - cr[2], fh = 1 - cr[1] - cr[3];
    const img = `<img data-part="${esc(n.src)}" alt="${esc(n.alt)}" draggable="false" style="position:absolute;left:${f2(-cr[0] / (fw || 1) * 100)}%;top:${f2(-cr[1] / (fh || 1) * 100)}%;width:${f2(100 / (fw || 1))}%;height:${f2(100 / (fh || 1))}%;${n.alpha < 1 ? `opacity:${f2(n.alpha)};` : ''}">`;
    const clip = n.round ? `clip-path:path('${n.round.d}');` : '';
    const lineW = n.line && n.line.fill && n.line.fill.k === 'solid' ? `box-shadow:0 0 0 ${f2(Math.max(.5, P(n.line.w != null ? n.line.w : 9525)))}px ${css(n.line.fill.c)};` : '';
    return `<div class="sl-o sl-pic${n.video ? ' sl-vid' : ''}" style="${box(n)}${clip}${n.flipH || n.flipV ? '' : ''}${lineW}"><div style="position:absolute;inset:0;overflow:hidden;${n.flipH ? 'transform:scaleX(-1);' : ''}${n.flipV ? 'transform:scaleY(-1);' : ''}">${img}</div></div>`;
  }
  if (n.t === 'tbl') {
    const cols = n.cols.map(w => `<col style="width:${P(w)}px">`).join('');
    const bd = l => l && l.fill && l.fill.k === 'solid' ? `${f2(Math.max(.5, P(l.w != null ? l.w : 12700)))}px solid ${css(l.fill.c)}` : 'none';
    const rows = n.rows.map(r => `<tr style="height:${P(r.h)}px">${r.cells.map(c => c.skip ? '' : `<td${c.span > 1 ? ` colspan="${c.span}"` : ''}${c.rspan > 1 ? ` rowspan="${c.rspan}"` : ''} style="background:${fillCss(c.fill) || 'transparent'};border-left:${bd(c.bl)};border-right:${bd(c.br)};border-top:${bd(c.bt)};border-bottom:${bd(c.bb)};padding:${P(c.ins[1])}px ${P(c.ins[2])}px ${P(c.ins[3])}px ${P(c.ins[0])}px;vertical-align:${{ ctr: 'middle', b: 'bottom' }[c.anchor] || 'top'}">${textHtml({ paras: c.paras, scale: 1, lnRed: 0 }, th, C)}</td>`).join('')}</tr>`).join('');
    return `<div class="sl-o" style="${box({ ...n, h: n.h })}height:auto"><table class="sl-tbl" style="width:${P(n.cols.reduce((a, b) => a + b, 0))}px"><colgroup>${cols}</colgroup>${rows}</table></div>`;
  }
  if (n.t === 'chart') {
    const w = P(n.w), h = P(n.h);
    return `<div class="sl-o" style="${box(n)}"><svg class="sl-chart" viewBox="0 0 ${f2(w)} ${f2(h)}" width="${f2(w)}" height="${f2(h)}" font-family="${esc(fontCss('+mn-lt', th))}" role="img" aria-label="${esc(n.chart.title || t('Chart'))}">${chartSvg(n.chart, w, h, C)}</svg></div>`;
  }
  /* a shape */
  const w = Math.max(0, P(n.w)), h = Math.max(0, P(n.h)), defs = [];
  let g = '';
  const paths = n.geom.cust ? n.geom.cust : [preset(n.geom.prst, w, h, n.geom.av)];
  const fl = fillSvg(n.fill, defs), sk = stroke(n.line, defs);
  if (fl !== 'none' || !/stroke="none"/.test(sk)) g = paths.map(p => `<path d="${p.d}" fill="${p.open || p.nofill ? 'none' : fl}"${p.evenodd ? ' fill-rule="evenodd"' : ''} ${p.nostroke ? 'stroke="none"' : sk}/>`).join('');
  const flip = n.flipH || n.flipV ? ` transform="translate(${n.flipH ? f2(w) : 0} ${n.flipV ? f2(h) : 0}) scale(${n.flipH ? -1 : 1} ${n.flipV ? -1 : 1})"` : '';
  const svg = g ? `<svg class="sl-g" width="${f2(Math.max(w, 1))}" height="${f2(Math.max(h, 1))}" viewBox="0 0 ${f2(Math.max(w, 1))} ${f2(Math.max(h, 1))}" overflow="visible" aria-hidden="true">${defs.length ? `<defs>${defs.join('')}</defs>` : ''}<g${flip}>${g}</g></svg>` : '';
  let tx = '';
  if (n.text) {
    const T = n.text, ins = T.ins.map(P);
    let [l, tp, r, b] = ins;
    if (n.geom.prst === 'ellipse') { l += w * .146; r += w * .146; tp += h * .146; b += h * .146; }
    const vert = T.vert && T.vert !== 'horz' ? (T.vert === 'vert270' ? 'writing-mode:vertical-rl;transform:rotate(180deg);' : 'writing-mode:vertical-rl;') : '';
    tx = `<div class="sl-tx" style="padding:${f2(tp)}px ${f2(r)}px ${f2(b)}px ${f2(l)}px;justify-content:${{ ctr: 'center', b: 'flex-end', just: 'center', dist: 'center' }[T.anchor] || 'flex-start'};${T.wrap ? '' : 'white-space:pre;'}${vert}${T.rot ? `transform:rotate(${f2(T.rot)}deg);` : ''}${n.flipV && !n.flipH ? 'transform:rotate(180deg);' : ''}">${textHtml(T, th, C)}</div>`;
  }
  return `<div class="sl-o" style="${box(n)}">${svg}${tx}</div>`;
}
function slideHtml(S, i) {
  let M;
  try { M = model(S, i); } catch { M = { bad: true }; }
  if (M.bad) return { html: `<div class="sl-bad">${esc(t('This slide is damaged and could not be read.'))}</div>`, bg: '#fff' };
  const th = M.C.th;
  let html = '';
  for (const n of M.nodes) { try { html += nodeHtml(n, M, th); } catch { /* one shape the reader didn't follow: the others still show */ } }
  const bg = M.bg.k === 'img' && M.bg.src && !UNSHOWN.test(M.bg.src) ? `#fff` : fillCss(M.bg) || '#fff';
  return { html, bg, bgImg: M.bg.k === 'img' && M.bg.src && !UNSHOWN.test(M.bg.src) ? M.bg.src : null };
}
/* a slide's box at its own size in pixels; scaled by the page's --k (or by the one given) */
function slideBox(S, i, cls = '') {
  const r = slideHtml(S, i);
  return `<div class="sl ${cls}" style="width:${P(S.W)}px;height:${P(S.H)}px;background:${r.bg}"${r.bgImg ? ` data-bgpart="${esc(r.bgImg)}"` : ''}>${r.html}</div>`;
}
/* the pictures a slide shows, read from the package as it comes into view (each once, kept as a blob URL until the
   document closes) */
function urlOf(S, p) {
  const gen = S.gen || 0;
  if (!S.urls.has(p)) S.urls.set(p, (async () => {
    const bytes = await S.zip.read(p); if (!bytes || (S.gen || 0) !== gen) return null;  /* let go while it was read: no URL to leak */
    const ext = p.split('.').pop().toLowerCase(), url = URL.createObjectURL(new Blob([bytes], { type: MIME[ext] || 'application/octet-stream' }));
    S.made.push(url); return url;
  })().catch(() => null));
  return S.urls.get(p);
}
function hydrate(S, root) {
  for (const el of root.querySelectorAll('[data-part]')) {
    const p = el.getAttribute('data-part'); el.removeAttribute('data-part');
    const miss = () => el.closest('.sl-pic')?.classList.add('sl-miss');
    if (el.tagName === 'IMG') el.addEventListener('error', miss, { once: true });
    urlOf(S, p).then(u => { if (!u) { miss(); return; } if (el.tagName === 'IMG') el.src = u; else el.setAttribute('href', u); });
  }
  for (const el of root.querySelectorAll('[data-bgpart]')) {
    const p = el.getAttribute('data-bgpart'); el.removeAttribute('data-bgpart');
    urlOf(S, p).then(u => { if (u) { el.style.backgroundImage = `url("${u}")`; el.style.backgroundSize = 'cover'; el.style.backgroundPosition = 'center'; } });
  }
}

/* ================= OpenDocument presentations (.odp): the same list of things to draw ================= */
function len(s) {
  const m = /^\s*(-?[\d.]+)\s*(cm|mm|in|pt|px|pc)?/.exec(String(s || '')); if (!m) return 0;
  return +m[1] * ({ cm: 360000, mm: 36000, in: 914400, pt: 12700, px: 9525, pc: 152400 }[m[2] || 'cm']);
}
const odColor = v => (v && /^#[0-9a-f]{6}$/i.test(v) ? hexRgb(v.slice(1)) : null);
async function openOdp(S) {
  const content = await part(S, 'content.xml');
  if (!content) throw new Error('not_pptx');
  const styles = await part(S, 'styles.xml');
  const idx = new Map();
  const addStyles = doc => { for (const st of [...all(doc, 'style'), ...all(doc, 'page-layout')]) { const nm = attr(st, 'style:name') || attr(st, 'name'); if (nm) idx.set(`${attr(st, 'style:family') || ln(st)}:${nm}`, st); } };
  addStyles(styles); addStyles(content);
  const defaults = new Map(all(styles, 'default-style').map(d => [attr(d, 'style:family'), d]));
  S.od = { idx, defaults };
  const masters = new Map(all(styles, 'master-page').map(m => [attr(m, 'style:name'), m]));
  const first = [...masters.values()][0];
  const pl = first && idx.get(`page-layout:${attr(first, 'style:page-layout-name')}`), plp = kid(pl, 'page-layout-properties');
  S.W = len(attr(plp, 'fo:page-width')) || 10080000; S.H = len(attr(plp, 'fo:page-height')) || 7560000;
  const fonts = new Map(all(content, 'font-face').concat(all(styles, 'font-face')).map(f => [attr(f, 'style:name'), (attr(f, 'svg:font-family') || '').replace(/^['"]|['"]$/g, '')]));
  S.od.fonts = fonts; S.od.masters = masters;
  const pages = all(content, 'page');
  for (const pg of pages.slice(0, SLIDES_MAX)) {
    const sty = idx.get(`drawing-page:${attr(pg, 'draw:style-name')}`), dp = kid(sty, 'drawing-page-properties');
    const titleEl = all(pg, 'frame').find(f => attr(f, 'presentation:class') === 'title');
    const notes = kid(pg, 'notes'), nf = notes && all(notes, 'frame').find(f => attr(f, 'presentation:class') === 'notes');
    S.slides.push({ od: pg, title: titleEl ? X().text(titleEl).replace(/\s+/g, ' ').trim() : attr(pg, 'draw:name') || '', notes: nf ? all(nf, 'p').map(p => X().text(p)).join('\n').trim() : '', hidden: attr(dp, 'presentation:visibility') === 'hidden' });
  }
  if (pages.length > SLIDES_MAX) S.cut = pages.length;
}
/* a property through a style's parents and its family's default */
function odProp(S, family, name, props, key) {
  let st = name ? S.od.idx.get(`${family}:${name}`) : null, guard = 0;
  while (st && guard++ < 20) { const v = attr(kid(st, props), key); if (v != null) return v; const par = attr(st, 'style:parent-style-name'); st = par ? S.od.idx.get(`${family}:${par}`) : null; }
  const d = S.od.defaults.get(family); return d ? attr(kid(d, props), key) : null;
}
function odText(S, el, styleChain) {
  /* styleChain: [[family, name], ...] lowest first; a run's text style and its paragraph's come on top */
  const prop = (chain, props, key) => { for (let i = chain.length - 1; i >= 0; i--) { const v = odProp(S, chain[i][0], chain[i][1], props, key); if (v != null) return v; } return null; };
  const runOf = chain => {
    const size = prop(chain, 'text-properties', 'fo:font-size'), fn = prop(chain, 'text-properties', 'style:font-name') || prop(chain, 'text-properties', 'fo:font-family');
    return { sz: /pt$/.test(size || '') ? parseFloat(size) * 100 : 1800, b: /bold|[6-9]00/.test(prop(chain, 'text-properties', 'fo:font-weight') || ''), i: /italic|oblique/.test(prop(chain, 'text-properties', 'fo:font-style') || ''),
      u: !!(prop(chain, 'text-properties', 'style:text-underline-style') || 'none').replace('none', ''), color: odColor(prop(chain, 'text-properties', 'fo:color')) || { r: 0, g: 0, b: 0, a: 1 }, font: fn ? (S.od.fonts.get(fn) || fn).replace(/['"]/g, '') : 'Liberation Sans' };
  };
  const out = [];
  const walkP = (p, level, inList) => {
    const pch = [...styleChain, ['paragraph', attr(p, 'text:style-name')]];
    const runs = [];
    const take = (node, chain) => {
      for (const c of node.c) {
        if (typeof c === 'string') { if (c) runs.push({ text: c.replace(/\s+/g, ' '), ...runOf(chain) }); continue; }
        const n = ln(c);
        if (n === 'span' || n === 'a') take(c, [...chain, ['text', attr(c, 'text:style-name')]]);
        else if (n === 's') runs.push({ text: ' '.repeat(n0(attr(c, 'text:c'), 1)), ...runOf(chain) });
        else if (n === 'tab') runs.push({ text: '\t', ...runOf(chain) });
        else if (n === 'line-break') runs.push({ br: true, ...runOf(chain) });
      }
    };
    take(p, pch);
    const end = runOf(pch), algn = prop(pch, 'paragraph-properties', 'fo:text-align');
    out.push({ algn: { center: 'ctr', end: 'r', right: 'r', justify: 'just' }[algn] || 'l', marL: len(prop(pch, 'paragraph-properties', 'fo:margin-left')) + (inList ? level * 342900 : 0), indent: inList ? -285750 : len(prop(pch, 'paragraph-properties', 'fo:text-indent')),
      before: len(prop(pch, 'paragraph-properties', 'fo:margin-top')) / EMU, after: len(prop(pch, 'paragraph-properties', 'fo:margin-bottom')) / EMU, line: null,
      bullet: inList && runs.some(r => r.text && r.text.trim()) ? { text: level % 2 ? '–' : '•', color: (runs[0] || end).color, size: (runs[0] || end).sz } : null, runs, end });
  };
  const walkList = (list, level) => { for (const it of kids(list)) for (const c of kids(it)) { if (ln(c) === 'list') walkList(c, level + 1); else if (ln(c) === 'p' || ln(c) === 'h') walkP(c, level, true); } };
  for (const c of kids(el)) { if (ln(c) === 'p' || ln(c) === 'h') walkP(c, 0, false); else if (ln(c) === 'list') walkList(c, 0); }
  return out;
}
const OD_GEOM = { rectangle: 'rect', ellipse: 'ellipse', circle: 'ellipse', 'round-rectangle': 'roundRect', 'round-square': 'roundRect', diamond: 'diamond', 'isosceles-triangle': 'triangle', 'right-triangle': 'rtTriangle', parallelogram: 'parallelogram', trapezoid: 'trapezoid', hexagon: 'hexagon', octagon: 'octagon', pentagon: 'pentagon', 'right-arrow': 'rightArrow', 'left-arrow': 'leftArrow', 'up-arrow': 'upArrow', 'down-arrow': 'downArrow', 'left-right-arrow': 'leftRightArrow', star5: 'star5', star4: 'star4', star8: 'star8', cross: 'plus', can: 'can', heart: 'heart', 'mso-spt100': 'rect', chevron: 'chevron', pentagon_right: 'homePlate', 'flowchart-process': 'rect', 'flowchart-decision': 'diamond', 'flowchart-terminator': 'flowChartTerminator', 'flowchart-alternate-process': 'roundRect', ring: 'donut' };
function odNodes(S, parent, master) {
  const out = [];
  for (const x of kids(parent)) {
    const n = ln(x);
    if (master && attr(x, 'presentation:class')) continue;
    const gs = attr(x, 'draw:style-name'), ps = attr(x, 'presentation:style-name');
    const gp = key => (ps && odProp(S, 'presentation', ps, 'graphic-properties', key)) ?? odProp(S, 'graphic', gs, 'graphic-properties', key);
    let pos = { x: len(attr(x, 'svg:x')), y: len(attr(x, 'svg:y')), w: len(attr(x, 'svg:width')), h: len(attr(x, 'svg:height')), rot: 0 };
    const tf = attr(x, 'draw:transform');
    /* rotate (r) translate (x y): turned about its corner, then moved; here, turned about its centre */
    if (tf) {
      const r = /rotate\s*\(\s*(-?[\d.e-]+)\s*\)/.exec(tf), tr = /translate\s*\(\s*(-?[\d.]+\w*)\s+(-?[\d.]+\w*)\s*\)/.exec(tf);
      const th = r ? -(+r[1]) : 0, tx = tr ? len(tr[1]) : pos.x, ty = tr ? len(tr[2]) : pos.y, cx = pos.w / 2, cy = pos.h / 2;
      pos = { ...pos, rot: th * 180 / Math.PI, x: tx + cx * Math.cos(th) - cy * Math.sin(th) - cx, y: ty + cx * Math.sin(th) + cy * Math.cos(th) - cy };
    }
    const fillK = gp('draw:fill'), fill = fillK === 'none' ? { k: 'none' } : fillK === 'solid' || (fillK == null && n !== 'frame' && n !== 'line') ? { k: 'solid', c: odColor(gp('draw:fill-color')) || hexRgb('729FCF') } : fillK === 'gradient' ? { k: 'solid', c: odColor(gp('draw:fill-color')) || hexRgb('729FCF') } : { k: 'none' };
    const strokeK = gp('draw:stroke'), line = strokeK === 'none' || (strokeK == null && n === 'frame') ? undefined : { w: len(gp('svg:stroke-width')) || 9525, fill: { k: 'solid', c: odColor(gp('svg:stroke-color')) || hexRgb('3465A4') }, dash: strokeK === 'dash' ? 'dash' : null };
    const anchor = { middle: 'ctr', bottom: 'b' }[gp('draw:textarea-vertical-align')] || 't';
    const chain = [['graphic', gs], ...(ps ? [['presentation', ps]] : [])];
    const textOf = el => { const pr = odText(S, el, chain); return pr.some(p => p.runs.length) ? { paras: pr, anchor, wrap: true, ins: [len(gp('fo:padding-left')) || 91440, len(gp('fo:padding-top')) || 45720, len(gp('fo:padding-right')) || 91440, len(gp('fo:padding-bottom')) || 45720], scale: 1, lnRed: 0 } : null; };
    try {
      if (n === 'frame') {
        const tb = kid(x, 'text-box'), im = kid(x, 'image'), tbl = kid(x, 'table');
        if (tb) out.push({ t: 'sp', ...pos, geom: { prst: 'rect', av: {} }, fill: fillK === 'solid' ? fill : { k: 'none' }, line: strokeK && strokeK !== 'none' ? line : undefined, text: textOf(tb) });
        else if (im) { const href = attr(im, 'xlink:href') || ''; out.push({ t: 'pic', ...pos, src: /^[a-z]+:/i.test(href) ? null : href.replace(/^\.\//, ''), alt: X().val(x, 'desc') || X().val(x, 'title') || '' }); }
        else if (tbl) {
          const rows = all(tbl, 'table-row'), nc = Math.max(1, ...rows.map(r => kids(r, 'table-cell').reduce((a, c) => a + n0(attr(c, 'table:number-columns-spanned'), 1), 0) + kids(r, 'covered-table-cell').length));
          out.push({ t: 'tbl', ...pos, cols: new Array(nc).fill(pos.w / nc), rows: rows.map(r => ({ h: pos.h / rows.length, cells: kids(r).filter(c => /table-cell$/.test(ln(c))).map(c => ln(c) === 'covered-table-cell' ? { skip: true } : { span: n0(attr(c, 'table:number-columns-spanned'), 1), rspan: n0(attr(c, 'table:number-rows-spanned'), 1), fill: (() => { const col = odColor(odProp(S, 'table-cell', attr(c, 'table:style-name'), 'graphic-properties', 'draw:fill-color') || odProp(S, 'table-cell', attr(c, 'table:style-name'), 'table-cell-properties', 'fo:background-color')); return col ? { k: 'solid', c: col } : undefined; })(), bl: undefined, br: undefined, bt: { w: 9525, fill: { k: 'solid', c: { r: 0, g: 0, b: 0, a: .25 } } }, bb: { w: 9525, fill: { k: 'solid', c: { r: 0, g: 0, b: 0, a: .25 } } }, ins: [91440, 45720, 91440, 45720], anchor: 't', paras: odText(S, c, []) }) })) });
        }
      } else if (n === 'custom-shape' || n === 'rect' || n === 'ellipse' || n === 'circle') {
        const eg = kid(x, 'enhanced-geometry'), type = n === 'custom-shape' ? attr(eg, 'draw:type') : n === 'rect' ? 'rectangle' : 'ellipse';
        out.push({ t: 'sp', ...pos, geom: { prst: OD_GEOM[type] || (n === 'rect' && attr(x, 'draw:corner-radius') ? 'roundRect' : 'rect'), av: {} }, fill, line, text: textOf(x) });
      } else if (n === 'line') {
        const x1 = len(attr(x, 'svg:x1')), y1 = len(attr(x, 'svg:y1')), x2 = len(attr(x, 'svg:x2')), y2 = len(attr(x, 'svg:y2'));
        out.push({ t: 'sp', x: Math.min(x1, x2), y: Math.min(y1, y2), w: Math.abs(x2 - x1), h: Math.abs(y2 - y1), rot: 0, flipH: x2 < x1, flipV: y2 < y1, geom: { prst: 'line', av: {} }, fill: { k: 'none' }, line: line || { w: 9525, fill: { k: 'solid', c: hexRgb('3465A4') } } });
      } else if (n === 'polygon' || n === 'polyline' || n === 'path') {
        const vb = (attr(x, 'svg:viewBox') || '0 0 1 1').split(/\s+/).map(Number), sx = P(pos.w) / (vb[2] || 1), sy = P(pos.h) / (vb[3] || 1);
        let d = '';
        if (n === 'path') d = (attr(x, 'svg:d') || '').replace(/-?[\d.]+(e-?\d+)?/gi, (() => { let k = 0; return v => f2((k++ % 2 ? (+v - vb[1]) * sy : (+v - vb[0]) * sx)); })());
        else { const pts = (attr(x, 'draw:points') || '').trim().split(/\s+/).map(p => p.split(',').map(Number)); d = `M${pts.map(([a, b]) => `${f2((a - vb[0]) * sx)} ${f2((b - vb[1]) * sy)}`).join('L')}${n === 'polygon' ? 'Z' : ''}`; }
        out.push({ t: 'sp', ...pos, geom: { cust: [{ d, nofill: n === 'polyline' }] }, fill: n === 'polyline' ? { k: 'none' } : fill, line, text: textOf(x) });
      } else if (n === 'g') out.push({ t: 'grp', x: 0, y: 0, w: S.W, h: S.H, chX: 0, chY: 0, chW: S.W, chH: S.H, rot: 0, kids: odNodes(S, x, master) });
    } catch { /* a shape this reader doesn't follow */ }
  }
  return out;
}
function odModel(S, i) {
  const s = S.slides[i];
  if (s.model) return s.model;
  const pg = s.od, master = S.od.masters.get(attr(pg, 'draw:master-page-name'));
  const bgOfStyle = name => { const c = odProp(S, 'drawing-page', name, 'drawing-page-properties', 'draw:fill-color'), f = odProp(S, 'drawing-page', name, 'drawing-page-properties', 'draw:fill'); return f === 'none' ? null : odColor(c); };
  const bg = bgOfStyle(attr(pg, 'draw:style-name')) || (master && bgOfStyle(attr(master, 'draw:style-name'))) || { r: 255, g: 255, b: 255, a: 1 };
  const nodes = [...(master ? odNodes(S, master, true) : []), ...odNodes(S, pg, false)];
  const th = { colors: { dk1: '000000', lt1: 'FFFFFF', hlink: '0563C1' }, major: 'Liberation Sans', minor: 'Liberation Sans', fills: [], lines: [], bgFills: [] };
  return (s.model = { nodes, bg: { k: 'solid', c: bg }, C: { th, map: DEF_MAP } });
}

/* ================= opening ================= */
async function open(buf, name = '') {
  buf = await buf;
  let zip;
  try { zip = await R.zip.open(buf); } catch (e) { if (e && e.message === 'not_zip') throw new Error(/\.ppt$/i.test(name) ? t("This is an old PowerPoint file (.ppt): StellarVisor reads .pptx.") : t("It isn't a valid presentation (it may be damaged, or an old .ppt with another name).")); throw e; }
  const S = { zip, name, parts: new Map(), rels: new Map(), walked: new Set(), bad: new Set(), themes: new Map(), slides: [], urls: new Map(), made: [], tblStyles: new Map() };
  const odp = zip.files.has('content.xml') && !zip.files.has('ppt/presentation.xml');
  try { if (odp) { S.odp = true; await openOdp(S); } else await openPptx(S); }
  catch (e) { if (e && e.message === 'not_pptx') throw new Error(t("It isn't a valid presentation (it may be damaged, or an old .ppt with another name).")); throw e; }
  if (!S.slides.length) throw new Error(t('This presentation has no slides.'));
  return S;
}
const model = (S, i) => (S.odp ? odModel(S, i) : modelOf(S, i));

/* ================= the view ================= */
let live = null, show = null;
function render(d, ctx) {
  const S = d.view, ui = d.ui || (d.ui = { mode: 'slides', notes: true, cur: 0 });
  if (d.obs) d.obs.forEach(o => o.disconnect());
  d.obs = [];
  const n = S.slides.length, W = P(S.W), H = P(S.H), anyNotes = S.slides.some(s => s.notes);
  const title = (s, i) => s.title || t('Slide {n}', { n: i + 1 });
  ctx.body.className = 'pages sl-pages';
  ctx.body.innerHTML = `<div class="sl-wrap${ui.mode === 'grid' ? ' is-grid' : ''}" style="--sw:${W};--sh:${H}">
    <div class="sl-bar" role="toolbar" aria-label="${esc(t('Presentation'))}">
      <div class="seg sl-seg" role="tablist" aria-label="${esc(t('View'))}"><i class="ind"></i><button role="tab" data-slmode="slides" aria-selected="${ui.mode === 'slides'}" class="${ui.mode === 'slides' ? 'on' : ''}">${R.ic ? R.ic('pages') : ''}${t('Slides')}</button><button role="tab" data-slmode="grid" aria-selected="${ui.mode === 'grid'}" class="${ui.mode === 'grid' ? 'on' : ''}">${R.ic ? R.ic('grid') : ''}${t('Grid')}</button></div>
      ${anyNotes && ui.mode === 'slides' ? `<button class="btn ${ui.notes ? 'pri' : 'sec'} sm" data-slnotes aria-pressed="${ui.notes}">${R.ic ? R.ic('list') : ''}${t('Notes')}</button>` : ''}
      <span class="sl-count">${n === 1 ? t('{n} slide', { n: 1 }) : t('{n} slides', { n: R.num(n) })}${S.cut ? ` · ${esc(t('the first {n} of {total}', { n: R.num(n), total: R.num(S.cut) }))}` : ''}</span><span class="sb-sp"></span>
      <button class="btn pri sm" data-slshow title="${esc(t('Present (F5)'))}">${PLAY}${t('Present')}</button>
    </div>
    ${ui.mode === 'grid'
      ? `<div class="sl-grid">${S.slides.map((s, i) => `<button class="sl-th${s.hidden ? ' is-hidden' : ''}" id="sl-${i}" data-slgo="${i}" aria-label="${esc(t('Slide {n}: {title}', { n: i + 1, title: title(s, i) }))}"><span class="sl-tf" data-sli="${i}"></span><small><b>${i + 1}</b>${esc(s.title || '')}${s.hidden ? ` · ${t('hidden')}` : ''}</small></button>`).join('')}</div>`
      : S.slides.map((s, i) => `<section class="sl-item${s.hidden ? ' is-hidden' : ''}" id="sl-${i}" aria-label="${esc(t('Slide {n}: {title}', { n: i + 1, title: title(s, i) }))}">
        <div class="sl-num"><b>${i + 1}</b>${s.hidden ? `<span>${t('Hidden slide')}</span>` : ''}</div>
        <div class="pg sl-sheet" data-sli="${i}"></div>
        ${ui.notes && s.notes ? `<div class="sl-notes"><h4>${t('Notes')}</h4>${esc(s.notes).split(/\n{2,}/).map(x => `<p>${x.replace(/\n/g, '<br>')}</p>`).join('')}</div>` : ''}</section>`).join('')}
  </div>`;
  const root = ctx.body.querySelector('.sl-wrap');
  live = { d, ctx, root };
  requestAnimationFrame(() => X().seg(root.querySelector('.sl-seg'), true));
  /* the scale: the slide's own pixels to the sheet's width */
  const ro = new ResizeObserver(() => {
    const sh = root.querySelector(ui.mode === 'grid' ? '.sl-tf' : '.sl-sheet');
    if (sh && sh.clientWidth) root.style.setProperty('--k', (sh.clientWidth / W).toFixed(5));
  });
  const first = root.querySelector(ui.mode === 'grid' ? '.sl-tf' : '.sl-sheet'); if (first) ro.observe(first);
  d.obs.push(ro);
  /* slides drawn as they come near, and the one most in view is "this slide" (Shift F5, the outline) */
  const io = new IntersectionObserver(es => {
    for (const e of es) if (e.isIntersecting && !e.target.dataset.done) {
      e.target.dataset.done = '1';
      const i = +e.target.dataset.sli;
      e.target.innerHTML = slideBox(S, i); hydrate(S, e.target);
    }
  }, { root: null, rootMargin: '900px 0px' });
  root.querySelectorAll('[data-sli]').forEach(el => io.observe(el));
  d.obs.push(io);
  if (ui.mode === 'slides') {
    const seen = new Map();
    const cur = new IntersectionObserver(es => { for (const e of es) seen.set(e.target, e.intersectionRatio); let best = -1, bi = ui.cur; for (const [el, r] of seen) if (r > best) { best = r; bi = +el.dataset.sli; } ui.cur = bi; }, { threshold: [0, .25, .5, .75, 1] });
    root.querySelectorAll('.sl-sheet').forEach(el => cur.observe(el));
    d.obs.push(cur);
  }
  root.addEventListener('click', e => {
    const m = e.target.closest('[data-slmode]'); if (m) { if (ui.mode !== m.dataset.slmode) { ui.mode = m.dataset.slmode; R.sound && R.sound('tab_switch'); const at = ui.cur; ctx.redraw(); requestAnimationFrame(() => document.getElementById(`sl-${at}`)?.scrollIntoView({ block: 'center' })); } return; }
    if (e.target.closest('[data-slnotes]')) { ui.notes = !ui.notes; R.sound && R.sound(ui.notes ? 'toggle_on' : 'toggle_off'); const at = ui.cur; ctx.redraw(); requestAnimationFrame(() => document.getElementById(`sl-${at}`)?.scrollIntoView({ block: 'start' })); return; }
    if (e.target.closest('[data-slshow]')) { present(d, ui.mode === 'slides' ? ui.cur : 0); return; }
    const g = e.target.closest('[data-slgo]'); if (g) { ui.mode = 'slides'; ui.cur = +g.dataset.slgo; R.sound && R.sound('navigate'); ctx.redraw(); requestAnimationFrame(() => document.getElementById(`sl-${ui.cur}`)?.scrollIntoView({ block: 'start' })); }
  });
  root.addEventListener('dblclick', e => { const sh = e.target.closest('.sl-sheet'); if (sh) present(d, +sh.dataset.sli); });
  const hidden = S.slides.filter(s => s.hidden).length;
  return {
    stats: [[R.num(n), n === 1 ? t('slide') : t('slides'), hidden ? t('{n} hidden', { n: R.num(hidden) }) : ''], [ratio(S.W, S.H), t('shape'), `${f2(S.W / 914400 * 2.54)} × ${f2(S.H / 914400 * 2.54)} cm`], [R.num(S.slides.filter(s => s.notes).length), t('with notes')], [S.odp ? 'ODP' : 'PPTX', t('format')]],
    toc: S.slides.map((s, i) => ({ lv: 1, text: `${i + 1}. ${title(s, i)}`, id: `sl-${i}` })),
  };
}
const ratio = (w, h) => { const r = w / h; for (const [a, b] of [[16, 9], [16, 10], [4, 3], [3, 2], [1, 1], [5, 4], [9, 16], [3, 4], [21, 9]]) if (Math.abs(r - a / b) < .01) return `${a}:${b}`; return `${f2(r)}:1`; };
const PLAY = '<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13l10.5-6.5z" fill="currentColor" stroke="none"/></svg>';

/* ================= Present: the slides one at a time over the whole window ================= */
function present(d, from = 0) {
  if (show) return;
  const S = d.view;
  let order = S.slides.map((_, i) => i).filter(i => !S.slides[i].hidden || i === from);
  if (!order.length) order = S.slides.map((_, i) => i);
  let pos = Math.max(0, order.indexOf(from)), end = false;
  const back = document.activeElement;
  const ov = document.createElement('div');
  ov.className = 'sl-show'; ov.tabIndex = -1;
  ov.setAttribute('role', 'dialog'); ov.setAttribute('aria-modal', 'true'); ov.setAttribute('aria-label', t('Presenting {name}', { name: d.name }));
  ov.innerHTML = `<div class="sl-stage"></div><div class="sl-hud"><button class="sl-hb" data-sh="prev" aria-label="${esc(t('Previous slide'))}">${R.ic ? R.ic('back') : '‹'}</button><span class="sl-hc"></span><button class="sl-hb" data-sh="next" aria-label="${esc(t('Next slide'))}">${R.ic ? R.ic('fwd') : '›'}</button><button class="sl-hb" data-sh="exit" aria-label="${esc(t('End the show (Esc)'))}">${R.ic ? R.ic('x') : '×'}</button></div><p class="sl-sr" aria-live="polite"></p>`;
  document.body.appendChild(ov);
  const stage = ov.querySelector('.sl-stage'), W = P(S.W), H = P(S.H);
  /* a slide drawn to read its next one's pictures ahead is kept for when it comes (the last few) */
  const boxes = new Map(), boxOf = i => { if (!boxes.has(i)) { boxes.set(i, slideBox(S, i)); if (boxes.size > 4) boxes.delete(boxes.keys().next().value); } return boxes.get(i); };
  const fit = () => { const k = Math.min(ov.clientWidth / W, ov.clientHeight / H); stage.style.setProperty('--k', k.toFixed(5)); stage.style.width = `${f2(W * k)}px`; stage.style.height = `${f2(H * k)}px`; };
  const draw = () => {
    if (end) { stage.innerHTML = `<div class="sl-end">${esc(t('End of the slide show. Click or press any key to leave.'))}</div>`; ov.querySelector('.sl-hc').textContent = ''; ov.querySelector('.sl-sr').textContent = t('End of the slide show.'); return; }
    const i = order[pos];
    stage.innerHTML = boxOf(i); hydrate(S, stage);
    ov.querySelector('.sl-hc').textContent = `${pos + 1} / ${order.length}`;
    ov.querySelector('.sl-sr').textContent = t('Slide {n} of {total}: {title}', { n: pos + 1, total: order.length, title: S.slides[i].title || '' });
    /* the next slide's pictures, read ahead */
    if (order[pos + 1] != null) { const tmp = document.createElement('div'); tmp.innerHTML = boxOf(order[pos + 1]); for (const el of tmp.querySelectorAll('[data-part],[data-bgpart]')) urlOf(S, el.getAttribute('data-part') || el.getAttribute('data-bgpart')); }
  };
  const go = step => { if (end) { if (step > 0) return close(); end = false; pos = order.length - 1; draw(); return; } const np = pos + step; if (np >= order.length) { end = true; draw(); return; } if (np < 0) return; pos = np; draw(); };
  let idle = 0;
  const wake = () => { ov.classList.add('awake'); clearTimeout(idle); idle = setTimeout(() => ov.classList.remove('awake'), 2200); };
  const KEYS = new Set(['Escape', 'ArrowRight', 'ArrowDown', 'PageDown', ' ', 'Enter', 'n', 'N', 'ArrowLeft', 'ArrowUp', 'PageUp', 'Backspace', 'p', 'P', 'Home', 'End', 'Tab', 'F5']);
  const key = e => {
    if (!ov.isConnected) return;
    /* the reader's keys rest while the show is on; the ones a show uses are its own */
    e.stopImmediatePropagation();
    const k = e.key;
    if (!KEYS.has(k) || e.ctrlKey || e.altKey || e.metaKey) return;
    e.preventDefault();
    const hb = e.target.closest && e.target.closest('.sl-hb');
    if (hb && (k === 'Enter' || k === ' ')) { hb.click(); return; }
    if (k === 'Tab') { const bs = [...ov.querySelectorAll('.sl-hb')], i = bs.indexOf(hb); bs[(i + (e.shiftKey ? -1 : 1) + bs.length + (i < 0 && e.shiftKey ? 1 : 0)) % bs.length].focus(); wake(); return; }
    if (k === 'F5') return;
    if (end && !['ArrowLeft', 'ArrowUp', 'PageUp', 'Backspace', 'p', 'P'].includes(k)) return close();
    if (k === 'Escape') close();
    else if (['ArrowRight', 'ArrowDown', 'PageDown', ' ', 'Enter', 'n', 'N'].includes(k)) go(1);
    else if (['ArrowLeft', 'ArrowUp', 'PageUp', 'Backspace', 'p', 'P'].includes(k)) go(-1);
    else if (k === 'Home') { pos = 0; end = false; draw(); }
    else if (k === 'End') { pos = order.length - 1; end = false; draw(); }
  };
  const click = e => { const b = e.target.closest('[data-sh]'); if (b) { e.stopPropagation(); const a = b.dataset.sh; if (a === 'exit') close(); else go(a === 'next' ? 1 : -1); return; } if (e.button === 0) go(1); };
  const ctxm = e => { e.preventDefault(); go(-1); };
  const fs = () => { if (wentFull && !document.fullscreenElement) close(); };
  let wentFull = false;
  function close() {
    if (!ov.isConnected) return;
    removeEventListener('keydown', key, true); removeEventListener('resize', fit); document.removeEventListener('fullscreenchange', fs);
    ov.remove(); show = null; clearTimeout(idle);
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    R.sound && R.sound('panel_close');
    const i = order[Math.min(pos, order.length - 1)];
    if (d.ui) d.ui.cur = i;
    const el = document.getElementById(`sl-${i}`); if (el) el.scrollIntoView({ block: d.ui && d.ui.mode === 'grid' ? 'center' : 'start' });
    /* the focus goes back where it was; when nothing had it (a double click on a slide, F5, a press the window took
       for itself), to the Present button of this presentation */
    const own = live && live.d === d && live.root.isConnected ? live.root.querySelector('[data-slshow]') : null;
    const to = back && back.isConnected && back !== document.body && back !== document.documentElement ? back : own;
    if (to) to.focus({ preventScroll: true });
  }
  show = { close, d };
  addEventListener('keydown', key, true); addEventListener('resize', fit);
  ov.addEventListener('click', click); ov.addEventListener('contextmenu', ctxm); ov.addEventListener('mousemove', wake);
  document.addEventListener('fullscreenchange', fs);
  fit(); draw(); wake(); ov.focus({ preventScroll: true });
  R.sound && R.sound('panel_open');
  if (ov.requestFullscreen) ov.requestFullscreen({ navigationUI: 'hide' }).then(() => { wentFull = true; requestAnimationFrame(fit); }).catch(() => {});
}
/* F5 presents from the first slide, Shift F5 from this one: before the reader's own F5 (which refreshes the folder) */
addEventListener('keydown', e => {
  if (e.key !== 'F5' || show || !live || e.ctrlKey || e.altKey || e.metaKey) return;
  const { d, root } = live;
  if (!root.isConnected || !root.getClientRects().length || !document.querySelector('#v-md.is-on')) return;
  if (document.querySelector('.overlay.on, #ctx:not([hidden])') || (R.settingsOpen && R.settingsOpen())) return;
  e.preventDefault(); e.stopImmediatePropagation();
  present(d, e.shiftKey ? (d.ui ? d.ui.cur : 0) : 0);
}, true);
function free(d) {
  const S = d && d.view; if (!S) return;
  if (show && show.d === d) show.close();
  if (d.obs) d.obs.forEach(o => o.disconnect());
  for (const u of S.made) URL.revokeObjectURL(u);
  S.made = []; S.urls.clear(); S.gen = (S.gen || 0) + 1;
  if (live && live.d === d) live = null;
}

/* ================= the preview's sample: a small deck written on the spot ================= */
function sample() {
  const NS = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"';
  const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const rels = list => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${list.map(([id, type, target]) => `<Relationship Id="${id}" Type="${REL}/${type}" Target="${target}"/>`).join('')}</Relationships>`;
  const x = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const xfrm = (l, tp, w, h) => `<a:xfrm><a:off x="${l}" y="${tp}"/><a:ext cx="${w}" cy="${h}"/></a:xfrm>`;
  const ph = (id, name, type, idx, pos, body = '') => `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${name}"/><p:cNvSpPr/><p:nvPr><p:ph${type ? ` type="${type}"` : ''}${idx != null ? ` idx="${idx}"` : ''}/></p:nvPr></p:nvSpPr><p:spPr>${pos || ''}</p:spPr>${body ? `<p:txBody><a:bodyPr/><a:lstStyle/>${body}</p:txBody>` : ''}</p:sp>`;
  const para = (text, o = {}) => `<a:p>${o.lvl || o.algn ? `<a:pPr${o.lvl ? ` lvl="${o.lvl}"` : ''}${o.algn ? ` algn="${o.algn}"` : ''}/>` : ''}${(Array.isArray(text) ? text : [[text]]).map(([s, pr = '']) => `<a:r><a:rPr lang="en-US"${pr}/><a:t>${x(s)}</a:t></a:r>`).join('')}</a:p>`;
  const shape = (id, prst, pos, fill, text, o = {}) => `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="Shape ${id}"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>${pos}<a:prstGeom prst="${prst}"><a:avLst/></a:prstGeom>${fill}${o.ln || ''}</p:spPr>${text ? `<p:txBody><a:bodyPr anchor="ctr"/><a:lstStyle/>${para(text.map ? text : [[text, ` sz="${o.sz || 1600}" b="1"`]], { algn: 'ctr' }).replace('<a:rPr lang="en-US"', `<a:rPr lang="en-US"`)}${''}</p:txBody>` : ''}${o.style ? `<p:style><a:lnRef idx="0"><a:schemeClr val="accent1"/></a:lnRef><a:fillRef idx="1"><a:schemeClr val="accent1"/></a:fillRef><a:effectRef idx="0"><a:schemeClr val="accent1"/></a:effectRef><a:fontRef idx="minor"><a:schemeClr val="lt1"/></a:fontRef></p:style>` : ''}</p:sp>`;
  const solid = c => `<a:solidFill>${c}</a:solidFill>`, sch = (v, m = '') => `<a:schemeClr val="${v}">${m}</a:schemeClr>`;
  const sld = (body, o = {}) => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:sld ${NS}${o.hidden ? ' show="0"' : ''}><p:cSld>${o.bg || ''}<p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>${body}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>`;
  const theme = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><a:theme ${NS} name="Stellar"><a:themeElements><a:clrScheme name="Stellar">${[['dk1', '1D2333'], ['lt1', 'FFFFFF'], ['dk2', '20304F'], ['lt2', 'EEF1F6'], ['accent1', '3667D6'], ['accent2', 'E0663B'], ['accent3', '2E9E78'], ['accent4', 'D9A52E'], ['accent5', '7E57C9'], ['accent6', '3AA8D4'], ['hlink', '2F6FDE'], ['folHlink', '7E57C9']].map(([k, v]) => `<a:${k}><a:srgbClr val="${v}"/></a:${k}>`).join('')}</a:clrScheme>
    <a:fontScheme name="Stellar"><a:majorFont><a:latin typeface="Segoe UI Semibold"/></a:majorFont><a:minorFont><a:latin typeface="Segoe UI"/></a:minorFont></a:fontScheme>
    <a:fmtScheme name="Stellar"><a:fillStyleLst>${solid(sch('phClr'))}${solid(sch('phClr', '<a:tint val="50000"/>'))}${solid(sch('phClr', '<a:shade val="80000"/>'))}</a:fillStyleLst><a:lnStyleLst><a:ln w="12700">${solid(sch('phClr'))}</a:ln><a:ln w="19050">${solid(sch('phClr'))}</a:ln><a:ln w="25400">${solid(sch('phClr'))}</a:ln></a:lnStyleLst><a:effectStyleLst/><a:bgFillStyleLst>${solid(sch('phClr'))}${solid(sch('phClr', '<a:tint val="95000"/>'))}${solid(sch('phClr', '<a:shade val="90000"/>'))}</a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>`;
  const lvl = (n, sz, extra = '', bu = '') => `<a:lvl${n}pPr ${extra}>${bu}<a:defRPr sz="${sz}">${solid(sch('tx1'))}<a:latin typeface="+mn-lt"/></a:defRPr></a:lvl${n}pPr>`;
  const master = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:sldMaster ${NS}><p:cSld><p:bg><p:bgRef idx="1001">${sch('bg1')}</p:bgRef></p:bg><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>
    ${ph(2, 'Title', 'title', null, xfrm(838200, 365125, 10515600, 1325563))}${ph(3, 'Text', 'body', 1, xfrm(838200, 1825625, 10515600, 4351338))}${ph(4, 'Number', 'sldNum', 12, xfrm(8610600, 6356350, 2743200, 365125))}
    <p:sp><p:nvSpPr><p:cNvPr id="5" name="Band"/><p:cNvSpPr/><p:nvPr userDrawn="1"/></p:nvSpPr><p:spPr>${xfrm(0, 6705600, 12192000, 152400)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>${solid(sch('accent1'))}<a:ln><a:noFill/></a:ln></p:spPr></p:sp></p:spTree></p:cSld>
    <p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>
    <p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/><p:sldLayoutId id="2147483650" r:id="rId2"/></p:sldLayoutIdLst>
    <p:txStyles><p:titleStyle><a:lvl1pPr algn="l"><a:defRPr sz="4000">${solid(sch('tx2'))}<a:latin typeface="+mj-lt"/></a:defRPr></a:lvl1pPr></p:titleStyle>
    <p:bodyStyle>${lvl(1, 2400, 'marL="342900" indent="-342900"', `<a:spcBef><a:spcPts val="1000"/></a:spcBef><a:buClr>${sch('accent1')}</a:buClr><a:buFont typeface="Arial"/><a:buChar char="•"/>`)}${lvl(2, 2000, 'marL="800100" indent="-342900"', `<a:spcBef><a:spcPts val="500"/></a:spcBef><a:buFont typeface="Arial"/><a:buChar char="–"/>`)}</p:bodyStyle>
    <p:otherStyle>${lvl(1, 1800)}</p:otherStyle></p:txStyles></p:sldMaster>`;
  const layout = (name, body, type) => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:sldLayout ${NS} type="${type}"><p:cSld name="${name}"><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>${body}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>`;
  const layout1 = layout('Title Slide', `<p:sp><p:nvSpPr><p:cNvPr id="2" name="Title"/><p:cNvSpPr/><p:nvPr><p:ph type="ctrTitle"/></p:nvPr></p:nvSpPr><p:spPr>${xfrm(1524000, 1922463, 9144000, 1655762)}</p:spPr><p:txBody><a:bodyPr anchor="b"/><a:lstStyle><a:lvl1pPr algn="ctr"><a:defRPr sz="5400">${solid(sch('bg1'))}</a:defRPr></a:lvl1pPr></a:lstStyle><a:p><a:endParaRPr/></a:p></p:txBody></p:sp>
    <p:sp><p:nvSpPr><p:cNvPr id="3" name="Subtitle"/><p:cNvSpPr/><p:nvPr><p:ph type="subTitle" idx="1"/></p:nvPr></p:nvSpPr><p:spPr>${xfrm(1524000, 3778250, 9144000, 1006475)}</p:spPr><p:txBody><a:bodyPr/><a:lstStyle><a:lvl1pPr marL="0" indent="0" algn="ctr"><a:buNone/><a:defRPr sz="2400">${solid(sch('bg1', '<a:alpha val="80000"/>'))}</a:defRPr></a:lvl1pPr></a:lstStyle><a:p><a:endParaRPr/></a:p></p:txBody></p:sp>`, 'title');
  const layout2 = layout('Title and Content', `${ph(2, 'Title', 'title', null, '')}${ph(3, 'Content', null, 1, '')}${ph(4, 'Number', 'sldNum', 12, '', '<a:p><a:pPr algn="r"/><a:fld id="{1}" type="slidenum"><a:rPr lang="en-US" sz="1200"/><a:t>‹#›</a:t></a:fld></a:p>')}`, 'obj');
  const num = `<p:sp><p:nvSpPr><p:cNvPr id="9" name="Number"/><p:cNvSpPr/><p:nvPr><p:ph type="sldNum" sz="quarter" idx="12"/></p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:pPr algn="r"/><a:fld id="{1}" type="slidenum"><a:rPr lang="en-US" sz="1200">${solid(sch('tx1', '<a:alpha val="60000"/>'))}</a:rPr><a:t>‹#›</a:t></a:fld></a:p></p:txBody></p:sp>`;
  const titleSp = s => ph(2, 'Title', 'title', null, '', para(s));
  const s1 = sld(`${ph(2, 'Title', 'ctrTitle', null, '', para('Stellar Reading Report'))}${ph(3, 'Subtitle', 'subTitle', 1, '', para('Quarterly review · Q4 2026'))}
    ${shape(4, 'ellipse', xfrm(10287000, 457200, 1219200, 1219200), solid(sch('accent4', '<a:alpha val="85000"/>')), null)}${shape(5, 'ellipse', xfrm(762000, 5029200, 609600, 609600), solid(sch('accent2', '<a:alpha val="70000"/>')), null)}`,
    { bg: `<p:bg><p:bgPr><a:gradFill><a:gsLst><a:gs pos="0"><a:srgbClr val="20304F"/></a:gs><a:gs pos="100000"><a:srgbClr val="3667D6"/></a:gs></a:gsLst><a:lin ang="2700000" scaled="0"/></a:gradFill></p:bgPr></p:bg>` });
  const s2 = sld(`${titleSp('What we learned')}${ph(3, 'Content', null, 1, '', [para('Readers open three kinds of file a day on average'), para('PDF and Word documents lead, notebooks are growing', { lvl: 1 }), para([['Dark mode', ' b="1"'], [' is on for 71% of sessions']]), para('Most files are opened from the folder tree'), para('Search inside documents doubled since the summer', { lvl: 1 }), para([['Next: ', ' b="1"'], ['presentations and bank statements', ' i="1"']])].join(''))}${num}`);
  const cell = (s, o = '') => `<a:tc><a:txBody><a:bodyPr/><a:lstStyle/><a:p>${o ? `<a:pPr algn="${o}"/>` : ''}<a:r><a:rPr lang="en-US" sz="1800"/><a:t>${x(s)}</a:t></a:r></a:p></a:txBody><a:tcPr/></a:tc>`;
  const rowsT = [['Platform', 'Readers', 'Share'], ['Windows 11', '18,420', '62%'], ['Windows 10', '8,310', '28%'], ['Linux', '2,140', '7%'], ['macOS', '890', '3%']];
  const tbl = `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="4" name="Table"/><p:cNvGraphicFramePr><a:graphicFrameLocks noGrp="1"/></p:cNvGraphicFramePr><p:nvPr/></p:nvGraphicFramePr><p:xfrm><a:off x="1524000" y="1828800"/><a:ext cx="9144000" cy="3200400"/></p:xfrm><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table"><a:tbl><a:tblPr firstRow="1" bandRow="1"><a:tableStyleId>{5C22544A-7EE6-4342-B048-85BDC9FD1C3A}</a:tableStyleId></a:tblPr><a:tblGrid><a:gridCol w="4572000"/><a:gridCol w="2286000"/><a:gridCol w="2286000"/></a:tblGrid>${rowsT.map(r => `<a:tr h="640080">${cell(r[0])}${cell(r[1], 'r')}${cell(r[2], 'r')}</a:tr>`).join('')}</a:tbl></a:graphicData></a:graphic></p:graphicFrame>`;
  const s3 = sld(`${titleSp('Readers by platform')}${tbl}${num}`);
  const months = ['Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'], A = [412, 455, 501, 548, 612, 690], B = [120, 160, 190, 260, 300, 355];
  const ser = (i, name, vals, clr) => `<c:ser><c:idx val="${i}"/><c:order val="${i}"/><c:tx><c:strRef><c:f>Sheet1!$${'BC'[i]}$1</c:f><c:strCache><c:ptCount val="1"/><c:pt idx="0"><c:v>${name}</c:v></c:pt></c:strCache></c:strRef></c:tx><c:spPr>${solid(sch(clr))}</c:spPr><c:cat><c:strRef><c:f>Sheet1!$A$2:$A$7</c:f><c:strCache><c:ptCount val="6"/>${months.map((m, k) => `<c:pt idx="${k}"><c:v>${m}</c:v></c:pt>`).join('')}</c:strCache></c:strRef></c:cat><c:val><c:numRef><c:f>Sheet1!$${'BC'[i]}$2:$${'BC'[i]}$7</c:f><c:numCache><c:ptCount val="6"/>${vals.map((v, k) => `<c:pt idx="${k}"><c:v>${v}</c:v></c:pt>`).join('')}</c:numCache></c:numRef></c:val></c:ser>`;
  const chart = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><c:chartSpace xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><c:chart><c:title><c:tx><c:rich><a:p><a:r><a:t>Sessions per month (thousands)</a:t></a:r></a:p></c:rich></c:tx></c:title><c:autoTitleDeleted val="0"/><c:plotArea><c:barChart><c:barDir val="col"/><c:grouping val="clustered"/><c:varyColors val="0"/>${ser(0, 'Desktop', A, 'accent1')}${ser(1, 'Portable', B, 'accent2')}</c:barChart></c:plotArea><c:legend><c:legendPos val="b"/></c:legend></c:chart></c:chartSpace>`;
  const chartFrame = `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="4" name="Chart"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr><p:xfrm><a:off x="1219200" y="1676400"/><a:ext cx="9753600" cy="4572000"/></p:xfrm><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/chart"><c:chart xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" r:id="rId3"/></a:graphicData></a:graphic></p:graphicFrame>`;
  const s4 = sld(`${titleSp('Sessions per month')}${chartFrame}${num}`);
  const steps = [['Open', 'accent1'], ['Read', 'accent3'], ['Find', 'accent4'], ['Share', 'accent2']];
  const flow = steps.map(([s, c], i) => shape(10 + i, i ? 'chevron' : 'homePlate', xfrm(838200 + i * 2667000, 2133600, 2743200, 1143000), solid(sch(c)), [[s, ' sz="2200" b="1"']], { style: true })).join('');
  const pic = `<p:pic><p:nvPicPr><p:cNvPr id="20" name="Logo" descr="A star over an open book"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="rId3"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr>${xfrm(9601200, 4038600, 1752600, 1752600)}<a:prstGeom prst="ellipse"><a:avLst/></a:prstGeom></p:spPr></p:pic>`;
  const note = `<p:sp><p:nvSpPr><p:cNvPr id="21" name="Note"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr>${xfrm(838200, 3962400, 8382000, 1600200)}<a:prstGeom prst="roundRect"><a:avLst/></a:prstGeom>${solid(sch('accent1', '<a:lumMod val="20000"/><a:lumOff val="80000"/>'))}<a:ln w="12700" cap="rnd">${solid(sch('accent1'))}<a:prstDash val="dash"/></a:ln></p:spPr><p:txBody><a:bodyPr anchor="ctr" lIns="182880"/><a:lstStyle/>${para([['Every step happens on this computer: ', ' sz="1800" b="1"'], ['nothing is uploaded, and the original file is never changed.', ' sz="1800"']])}</p:txBody></p:sp>`;
  const arrow = `<p:cxnSp><p:nvCxnSpPr><p:cNvPr id="22" name="Arrow"/><p:cNvCxnSpPr/><p:nvPr/></p:nvCxnSpPr><p:spPr>${xfrm(9220200, 4762500, 381000, 0)}<a:prstGeom prst="straightConnector1"><a:avLst/></a:prstGeom><a:ln w="28575">${solid(sch('accent1'))}<a:tailEnd type="triangle"/></a:ln></p:spPr></p:cxnSp>`;
  const s5 = sld(`${titleSp('How a file travels')}${flow}${note}${arrow}${pic}${num}`);
  const s6 = sld(`${titleSp('Backup numbers')}${ph(3, 'Content', null, 1, '', para('Kept for questions: shown in the list, skipped when presenting.'))}${num}`, { hidden: true });
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200"><rect width="200" height="200" fill="#20304F"/><path d="M40 140 Q100 110 160 140 L160 160 Q100 130 40 160 Z" fill="#EEF1F6"/><path d="M100 118 V150" stroke="#20304F" stroke-width="3"/><path d="M100 40 L110 70 L142 70 L116 88 L126 118 L100 100 L74 118 L84 88 L58 70 L90 70 Z" fill="#D9A52E"/></svg>';
  const notesXml = s => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:notes ${NS}><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>${ph(3, 'Notes', 'body', 1, '', s.split('\n').map(l => para(l)).join(''))}</p:spTree></p:cSld></p:notes>`;
  const slides = [s1, s2, s3, s4, s5, s6];
  const notes = ['Welcome everyone. This review covers October to December.', 'Start with the habits: three files a day.\nAsk the room which viewer they use most.', 'Windows 11 keeps growing; Linux doubled from a small base.', 'Portable sessions are the ones to watch.', 'Stress the privacy point: nothing leaves the computer.', ''];
  const files = [
    ['[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>'],
    ['ppt/presentation.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:presentation ${NS}><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst><p:sldIdLst>${slides.map((_, i) => `<p:sldId id="${256 + i}" r:id="rId${i + 2}"/>`).join('')}</p:sldIdLst><p:sldSz cx="12192000" cy="6858000"/><p:notesSz cx="6858000" cy="9144000"/><p:defaultTextStyle>${lvl(1, 1800)}</p:defaultTextStyle></p:presentation>`],
    ['ppt/_rels/presentation.xml.rels', rels([['rId1', 'slideMaster', 'slideMasters/slideMaster1.xml'], ...slides.map((_, i) => [`rId${i + 2}`, 'slide', `slides/slide${i + 1}.xml`]), ['rId20', 'theme', 'theme/theme1.xml']])],
    ['ppt/theme/theme1.xml', theme], ['ppt/slideMasters/slideMaster1.xml', master],
    ['ppt/slideMasters/_rels/slideMaster1.xml.rels', rels([['rId1', 'slideLayout', '../slideLayouts/slideLayout1.xml'], ['rId2', 'slideLayout', '../slideLayouts/slideLayout2.xml'], ['rId3', 'theme', '../theme/theme1.xml']])],
    ['ppt/slideLayouts/slideLayout1.xml', layout1], ['ppt/slideLayouts/slideLayout2.xml', layout2],
    ['ppt/slideLayouts/_rels/slideLayout1.xml.rels', rels([['rId1', 'slideMaster', '../slideMasters/slideMaster1.xml']])], ['ppt/slideLayouts/_rels/slideLayout2.xml.rels', rels([['rId1', 'slideMaster', '../slideMasters/slideMaster1.xml']])],
    ['ppt/charts/chart1.xml', chart], ['ppt/media/image1.svg', svg],
    ...slides.flatMap((s, i) => [[`ppt/slides/slide${i + 1}.xml`, s], [`ppt/slides/_rels/slide${i + 1}.xml.rels`, rels([['rId1', 'slideLayout', `../slideLayouts/slideLayout${i ? 2 : 1}.xml`], ...(notes[i] ? [['rId2', 'notesSlide', `../notesSlides/notesSlide${i + 1}.xml`]] : []), ...(i === 3 ? [['rId3', 'chart', '../charts/chart1.xml']] : i === 4 ? [['rId3', 'image', '../media/image1.svg']] : [])])],
      ...(notes[i] ? [[`ppt/notesSlides/notesSlide${i + 1}.xml`, notesXml(notes[i])]] : [])]),
  ];
  return R.zip.make(files);
}

R.slides = { open, render, sample, free, present: d => present(d, 0), color: colorOf, preset, autonum, theme, chartOf, tableOf, model: (S, i) => model(S, i), slideHtml: (S, i) => slideHtml(S, i) };
})();
