/* StellarVisor · charts of a table (R.chart): the Tables viewer's Chart button. The columns you choose drawn as a line,
   bars, dots or a histogram on a canvas of our own (no library): axes in the language's numbers and dates, the sheet's
   light or dark, a legend when there is more than one series, a tooltip that follows the pointer, and the chart saved
   as a PNG. The table under it stays the table view of the same data.

   Values: numbers as people write them (1,234.5 · 1.234,5 · 1 234,5 · 12 % · €30 · (40) for −40) and dates (ISO,
   2026/11/29, 29/11/2026 or 11/29/2026 by what the column holds, with a time or not), each column read once and kept.
   A line of a million rows is drawn by its lowest and highest value per pixel; dots are thinned past 60 000.
   app.js calls attach(page, table, { name, save }) each time it draws a table; the rest happens here. */
'use strict';
(() => {
const R = window.R = window.R || {};
const t = (s, v) => (R.t ? R.t(s, v) : s);
const esc = s => (R.esc ? R.esc(s) : String(s));
const ICON = n => (R.ic ? R.ic(n) : '');
if (R.ICONS) Object.assign(R.ICONS, { chart: '<path d="M4 4.5v15h16"/><path d="m7.5 14.5 3.5-4 3 2.5 5-6"/>' });
const loc = () => (R.i18n ? R.i18n.locale : 'en-US');

/* ---------- values ---------- */
/* a number as a person wrote it, or NaN. comma: true when the column writes decimals with a comma, false when with a
   point (so 1,234 and 1.234 are read the same way the rest of the column is), undefined to guess from the value */
function num(raw, comma) {
  /* the number, and what is written around it: a currency or a unit, and its sign wherever it stands (-$1,234.50,
     $-30, (40), $ (40), \u221212 with the minus sign of typesetting, 1.234,56- as some accounting exports write it; but
     12,- is twelve, a whole amount) */
  const m = /^([^\d.,]*?)([\d.,]*\d[\d.,]*)([^\d]*)$/.exec(String(raw ?? '').replace(/[\s\u00a0\u202f']/g, '').replace(/\u2212/g, '-'));
  if (!m) return NaN;
  let s = m[2];
  const signs = `${m[1].replace(/[^+-]/g, '')}${/\d$/.test(s) && m[3][0] === '-' ? '-' : ''}`;
  if (signs.length > 1) return NaN;
  let neg = signs === '-';
  if (m[1].includes('(') && m[3].includes(')')) neg = !neg;
  const dots = (s.match(/\./g) || []).length, commas = (s.match(/,/g) || []).length;
  if (dots && commas) s = s.lastIndexOf(',') > s.lastIndexOf('.') ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
  else if (commas > 1) { if (!/^\d{1,3}(,\d{3})+$/.test(s)) return NaN; s = s.replace(/,/g, ''); }
  else if (dots > 1) { if (!/^\d{1,3}(\.\d{3})+$/.test(s)) return NaN; s = s.replace(/\./g, ''); }
  else if (commas === 1) s = comma === false && /^\d{1,3},\d{3}$/.test(s) ? s.replace(',', '') : s.replace(',', '.');
  else if (dots === 1 && comma === true && /^\d{1,3}\.\d{3}$/.test(s)) s = s.replace('.', '');
  const v = +s; return Number.isFinite(v) ? (neg ? -v : v) : NaN;
}
/* a date (ms since 1970, the wall clock read as UTC so a day never moves), or NaN. dmy: day first in d/m/y */
/* the time after a date: 14:05, 14:05:09.250, and on a 12-hour clock 2:05 PM, 2:05:09 pm, 2:05 p.m., 2:05 p. m. (with
   the narrow space Windows and the browsers write before PM); "11/29/2026, 2:05 PM" as en-US writes it */
const AMPM = /^[\s  ]*([ap])\.?[\s  ]*m\.?$/i;
const ISO_D = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:,?[T\s](\d{1,2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?([\s  ]*[ap]\.?[\s  ]*m\.?)?)?\s*(Z|[+-]\d{2}:?\d{2})?$/i;
const SLASH_D = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})(?:,?[T\s](\d{1,2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?([\s  ]*[ap]\.?[\s  ]*m\.?)?)?$/i;
function date(raw, dmy) {
  const s = String(raw ?? '').trim(); let m;
  if ((m = ISO_D.exec(s))) return mk(+m[1], +m[2], +m[3], m[4], m[5], m[6], m[8], m[7]);
  if ((m = SLASH_D.exec(s))) return dmy ? mk(+m[3], +m[2], +m[1], m[4], m[5], m[6], undefined, m[7]) : mk(+m[3], +m[1], +m[2], m[4], m[5], m[6], undefined, m[7]);
  if ((m = /^(\d{4})-(\d{2})$/.exec(s))) return mk(+m[1], +m[2], 1);
  return NaN;
}
function mk(y, mo, d, h = 0, mi = 0, se = 0, tz, ap) {
  /* 12 AM is midnight, 12 PM noon; a 12-hour clock has no 0 or 13 */
  if (ap) { const pm = AMPM.exec(ap)[1].toLowerCase() === 'p'; if (+h < 1 || +h > 12) return NaN; h = (+h % 12) + (pm ? 12 : 0); }
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || +h > 23 || +mi > 59) return NaN;
  let v = Date.UTC(y, mo - 1, d, +h || 0, +mi || 0, +se || 0);
  if (tz && tz !== 'Z') { const sg = tz[0] === '-' ? 1 : -1, z = tz.replace(':', ''); v += sg * (+z.slice(1, 3) * 60 + +z.slice(3, 5)) * 60000; }
  return new Date(v).getUTCDate() === d || tz ? v : NaN;
}
/* what a column holds: { kind: 'num' | 'date' | 'text', v: Float64Array (NaN where empty or not that kind) } */
function column(rows, j) {
  const n = rows.length, sample = [];
  for (let i = 0; i < n && sample.length < 3000; i += Math.max(1, Math.floor(n / 3000))) { const s = String(rows[i][j] ?? '').trim(); if (s) sample.push(s); }
  if (!sample.length) return { kind: 'text', v: null };
  const ok = f => sample.filter(s => !Number.isNaN(f(s))).length / sample.length;
  /* d/m/y or m/d/y: a first part over 12 says day first, a second over 12 month first, else the language decides */
  const slash = sample.map(s => /^(\d{1,2})[/.-](\d{1,2})[/.-]\d{4}/.exec(s)).filter(Boolean);
  const dmy = slash.some(m => +m[1] > 12) ? true : slash.some(m => +m[2] > 12) ? false : !/^en-US/.test(loc());
  /* decimals with a comma or a point: what the values that can only be one or the other say */
  let dc = 0, dp = 0;
  for (const s of sample) { if (/\d,\d{1,2}$|\d,\d{4,}$|\.\d{3},\d+$/.test(s)) dc++; else if (/\d\.\d{1,2}$|\d\.\d{4,}$|,\d{3}\.\d+$/.test(s)) dp++; }
  const comma = dc > dp ? true : dp > dc ? false : undefined, nn = s => num(s, comma);
  const dv = ok(s => date(s, dmy)), nv = ok(nn);
  const kind = dv >= .8 && dv >= nv ? 'date' : nv >= .8 ? 'num' : 'text';
  if (kind === 'text') return { kind, v: null };
  const f = kind === 'date' ? s => date(s, dmy) : nn, v = new Float64Array(n);
  for (let i = 0; i < n; i++) v[i] = f(rows[i][j]);
  return { kind, v };
}

/* ---------- scales ---------- */
/* nice ticks from lo to hi: about `n` of them on 1, 2, 2.5, 5 × 10^k */
function ticks(lo, hi, n = 6, whole = false) {
  if (!(hi > lo)) { const d = Math.abs(lo) || 1; lo -= d / 2; hi += d / 2; }
  const raw = (hi - lo) / n, p = Math.pow(10, Math.floor(Math.log10(raw)));
  let step = [1, 2, 2.5, 5, 10].map(k => k * p).find(k => k >= raw && !(whole && (k < 1 || k % 1)));
  if (!step) step = whole ? Math.max(1, Math.ceil(raw)) : 10 * p;
  const a = Math.floor(lo / step) * step, b = Math.ceil(hi / step) * step, out = [];
  /* counted, not added up: past 2^53 a step smaller than the gap between two numbers never moves v (1.7e18 + 100) */
  const count = Math.min(1000, Math.round((b - a) / step));
  for (let i = 0; i <= count; i++) { const v = a + i * step; out.push(Math.abs(v) < step * 1e-9 ? 0 : v); }
  return { lo: a, hi: b, step, list: out };
}
const DAY = 864e5, TSTEPS = [1e3, 5e3, 15e3, 3e4, 6e4, 3e5, 9e5, 18e5, 36e5, 108e5, 216e5, 432e5, DAY, 2 * DAY, 7 * DAY, 14 * DAY];
/* date ticks: seconds to weeks by fixed steps, months and years on the calendar */
function timeTicks(lo, hi, n = 6) {
  const span = Math.max(1, hi - lo), raw = span / n, out = [];
  if (raw < 30 * DAY) {
    const step = TSTEPS.find(s => s >= raw) || 14 * DAY;
    for (let v = Math.ceil(lo / step) * step; v <= hi; v += step) out.push(v);
    return { list: out, unit: step < 6e4 ? 's' : step < DAY ? 'm' : 'd', lo, hi };
  }
  const months = [1, 2, 3, 6, 12, 24, 60, 120, 240].find(k => k * 30.4 * DAY >= raw) || 600;
  const d = new Date(lo); let y = d.getUTCFullYear(), m = d.getUTCMonth();
  m = Math.ceil(m / Math.min(months, 12)) * Math.min(months, 12); if (months >= 12) { m = 0; y = Math.ceil(y / (months / 12)) * (months / 12); }
  for (let v = Date.UTC(y, m, 1); v <= hi && out.length < 400; ) { if (v >= lo) out.push(v); m += months; y += Math.floor(m / 12); m %= 12; v = Date.UTC(y, m, 1); }
  return { list: out, unit: months >= 12 ? 'y' : 'mo', lo, hi };
}
/* the formatters, one per language and kind (made once, not for each label and each move of the pointer) */
const FMTS = new Map();
const fmtr = (key, make) => { const k = `${loc()}|${key}`; let f = FMTS.get(k); if (!f) FMTS.set(k, f = make(loc())); return f; };
const DATE_OPTS = { s: { hour: '2-digit', minute: '2-digit', second: '2-digit' }, m: { hour: '2-digit', minute: '2-digit' }, d: { day: 'numeric', month: 'short' }, mo: { month: 'short', year: 'numeric' }, y: { year: 'numeric' } };
/* as many decimals as the step has (2.5: one; 0.25: two) */
const nf = (step, compact) => { if (compact) return fmtr('nc', l => new Intl.NumberFormat(l, { notation: 'compact', maximumFractionDigits: 1 })); let dg = 0; while (dg < 6 && step && Math.abs(Math.round(step * 10 ** dg) - step * 10 ** dg) > 1e-9 * 10 ** dg) dg++; return fmtr(`n${dg}`, l => new Intl.NumberFormat(l, { maximumFractionDigits: dg, minimumFractionDigits: 0 })); };
const fmtNum = (v, step) => (Math.abs(v) >= 1e6 ? nf(step, true) : nf(step)).format(v);
const fmtDate = (v, unit) => fmtr(`d${unit}`, l => new Intl.DateTimeFormat(l, Object.assign({ timeZone: 'UTC' }, DATE_OPTS[unit]))).format(v);
const fmtFull = (v, kind) => kind === 'date' ? (v % DAY ? fmtr('ft', l => new Intl.DateTimeFormat(l, { timeZone: 'UTC', dateStyle: 'medium', timeStyle: 'short' })) : fmtr('fd', l => new Intl.DateTimeFormat(l, { timeZone: 'UTC', dateStyle: 'medium' }))).format(v) : fmtr('f4', l => new Intl.NumberFormat(l, { maximumFractionDigits: 4 })).format(v);

/* ---------- the series, from the table and the choices ---------- */
const PAL = {
  light: ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647'],
  dark: ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23', '#9887ef', '#eb6263'],
};
const MAX = { line: 8, bar: 8, scatter: 3, hist: 1 };
const cols = tb => tb.chartCols || (tb.chartCols = tb.head.map((_, j) => null));
const colOf = (tb, j) => { const c = cols(tb); return c[j] || (c[j] = column(tb.rows, j)); };
/* bars: the sum of each series per category, in the order the categories first appear (at most 60) */
function groups(tb, x, ys) {
  const idx = new Map(), labels = [], sums = ys.map(() => []);
  const xc = colOf(tb, x);
  let more = false;
  for (let i = 0; i < tb.rows.length; i++) {
    const raw = String(tb.rows[i][x] ?? '').trim(), key = xc.kind === 'date' && Number.isFinite(xc.v[i]) ? xc.v[i] : raw;
    let g = idx.get(key);
    /* a 61st category is left out, and the note says so (exactly 60 are all shown) */
    if (g == null) { if (labels.length >= 60) { more = true; continue; } g = labels.length; idx.set(key, g); labels.push(xc.kind === 'date' && Number.isFinite(xc.v[i]) ? fmtFull(xc.v[i], 'date') : raw || '—'); ys.forEach((_, k) => { sums[k][g] = 0; }); }
    ys.forEach((y, k) => { const v = colOf(tb, y).v[i]; if (Number.isFinite(v)) sums[k][g] += v; });
  }
  return { labels, sums, more };
}
function bins(v) {
  const a = []; for (const x of v) if (Number.isFinite(x)) a.push(x);
  if (!a.length) return null;
  a.sort((p, q) => p - q);
  const n = a.length, iqr = a[Math.floor(n * .75)] - a[Math.floor(n * .25)], lo = a[0], hi = a[n - 1];
  let k = iqr > 0 ? Math.ceil((hi - lo) / (2 * iqr / Math.cbrt(n))) : Math.ceil(Math.log2(n) + 1);
  k = Math.round(Math.max(k, Math.log2(n) + 1) * 1.5);   /* the nice steps below are up to twice as wide as asked */
  k = Math.max(5, Math.min(60, k || 5));
  const tk = ticks(lo, hi, k), w = tk.step, start = tk.lo, count = Math.max(1, Math.round((tk.hi - start) / w)), c = new Array(count).fill(0);
  for (const x of a) c[Math.min(count - 1, Math.floor((x - start) / w))]++;
  return { start, w, c, n };
}

/* ---------- drawing ---------- */
const darkOf = el => { const c = getComputedStyle(el).backgroundColor, m = /(\d+(?:\.\d+)?)[ ,]+(\d+(?:\.\d+)?)[ ,]+(\d+(?:\.\d+)?)/.exec(c || ''); return m ? (.2126 * m[1] + .7152 * m[2] + .0722 * m[3]) < 128 : true; };
/* paints the chart on a 2D context of w × h CSS pixels (k: device pixels per CSS pixel); returns what the pointer can find */
function paint(g, w, h, k, S, th) {
  const font = (sz, wt = 400) => `${wt} ${sz * k}px ${th.font}`;
  g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, w * k, h * k);
  if (th.bg) { g.fillStyle = th.bg; g.fillRect(0, 0, w * k, h * k); }
  g.font = font(11.5);
  /* the y scale and how much room its labels take */
  const yt = ticks(S.ylo, S.yhi, Math.max(3, Math.round(h / 60)), S.kind === 'hist');
  if (S.kind !== 'hist' && S.ylo >= 0 && yt.lo < 0) yt.lo = 0;
  const yl = yt.list.filter(v => v >= yt.lo - 1e-9 && v <= yt.hi + 1e-9);
  const lw = Math.max(...yl.map(v => g.measureText(fmtNum(v, yt.step)).width)) / k;
  const top = (S.title ? 30 : 12) + (S.legend.length > 1 ? 24 : 0) + 8, L = Math.ceil(lw) + 18, B = 36, Rm = 16;
  const pw = Math.max(10, w - L - Rm), ph = Math.max(10, h - top - B);
  const Y = v => (top + ph - (v - yt.lo) / (yt.hi - yt.lo) * ph) * k;
  /* title and legend: the inks of the page, a coloured swatch beside each name */
  g.textBaseline = 'middle';
  if (S.title) { g.fillStyle = th.ink; g.font = font(13, 600); g.textAlign = 'left'; g.fillText(S.title, 12 * k, 15 * k); }
  if (S.legend.length > 1) {
    let x = 12; g.font = font(12);
    for (const [name, col] of S.legend) { g.fillStyle = col; g.beginPath(); g.roundRect(x * k, (top - 32 + 5) * k, 10 * k, 10 * k, 2 * k); g.fill(); g.fillStyle = th.ink; g.textAlign = 'left'; g.fillText(name, (x + 15) * k, (top - 22) * k); x += 15 + g.measureText(name).width / k + 18; if (x > w - 60) break; }
  }
  /* the grid (recessive) and the y labels */
  g.font = font(11.5); g.lineWidth = k; g.strokeStyle = th.grid; g.fillStyle = th.mute; g.textAlign = 'right';
  for (const v of yl) { const y = Math.round(Y(v)) + .5; g.beginPath(); g.moveTo(L * k, y); g.lineTo((L + pw) * k, y); g.stroke(); g.fillText(fmtNum(v, yt.step), (L - 8) * k, y); }
  g.strokeStyle = th.axis; g.beginPath(); g.moveTo(L * k, Y(Math.max(yt.lo, Math.min(yt.hi, 0)))); g.lineTo((L + pw) * k, Y(Math.max(yt.lo, Math.min(yt.hi, 0)))); g.stroke();
  const hit = { L, top, pw, ph, k, Y, S };
  g.textAlign = 'center'; g.textBaseline = 'top';
  /* a label under the axis, kept inside the canvas */
  const xlabel = (txt, x) => { const half = g.measureText(txt).width / 2; g.fillStyle = th.mute; g.fillText(txt, Math.max(half, Math.min(w * k - half - 2 * k, x)), (top + ph + 9) * k); };
  if (S.kind === 'bar' || S.kind === 'hist') {
    const n = S.kind === 'bar' ? S.labels.length : S.hist.c.length, slot = pw / Math.max(1, n), series = S.kind === 'bar' ? S.sums.length : 1;
    const gap = S.kind === 'hist' ? 1 : Math.min(8, slot * .22), bw = Math.max(1, (slot - gap * 2) / series - (series > 1 ? 1 : 0));
    hit.bars = [];
    for (let i = 0; i < n; i++) {
      for (let s = 0; s < series; s++) {
        const v = S.kind === 'bar' ? S.sums[s][i] : S.hist.c[i], x = L + i * slot + gap + s * (bw + (series > 1 ? 1 : 0)), y0 = Y(0), y1 = Y(v);
        g.fillStyle = S.colors[s]; g.beginPath(); g.roundRect(x * k, Math.min(y0, y1), bw * k, Math.max(1, Math.abs(y1 - y0)), bw > 8 ? (v >= 0 ? [4 * k, 4 * k, 0, 0] : [0, 0, 4 * k, 4 * k]) : 0); g.fill();
        hit.bars.push({ x, w: bw, i, s, v });
      }
    }
    /* category labels: as many as fit */
    if (S.kind === 'bar') { const every = Math.max(1, Math.ceil(n / Math.max(1, pw / 70))); for (let i = 0; i < n; i += every) { let s = String(S.labels[i]); const room = slot * every - 6; while (s.length > 2 && g.measureText(s).width / k > room) s = s.slice(0, -2) + '…'; const half = g.measureText(s).width / 2; xlabel(s, Math.max(half, Math.min(w * k - half - 2 * k, (L + (i + .5) * slot) * k))); } }
    else { const xt = ticks(S.hist.start, S.hist.start + S.hist.w * n, Math.max(3, Math.round(pw / 90))); for (const v of xt.list) { const x = L + (v - S.hist.start) / (S.hist.w * n) * pw; if (x >= L - .5 && x <= L + pw + .5) xlabel(fmtNum(v, xt.step), x * k); } }
    return hit;
  }
  /* line and dots: the x scale (numbers, dates or the row's place) */
  /* rows by their place (a text column across): half a step of room at each end, one label per row that fits */
  const index = S.xkind === 'index';
  const xs = S.xkind === 'date' ? timeTicks(S.xlo, S.xhi, Math.max(3, Math.round(pw / 110))) : ticks(S.xlo, S.xhi, Math.max(index ? 2 : 3, Math.round(pw / (index ? 110 : 90))), index);
  const pad = S.xkind === 'date' ? (S.xhi - S.xlo) * .015 : 0;
  const xlo = index ? S.xlo - .5 : S.xkind === 'date' ? S.xlo - pad : xs.lo, xhi = index ? S.xhi + .5 : S.xkind === 'date' ? S.xhi + pad : xs.hi, X = v => (L + (v - xlo) / (xhi - xlo || 1) * pw) * k;
  hit.X = X; hit.xlo = xlo; hit.xhi = xhi;
  for (const v of xs.list) { const x = X(v); if (x < L * k - 1 || x > (L + pw) * k + 1) continue; xlabel(S.xkind === 'date' ? fmtDate(v, xs.unit) : index ? (v >= S.xlo && v <= S.xhi ? S.xlabels[Math.round(v)] ?? '' : '') : fmtNum(v, xs.step), x); }
  g.save(); g.beginPath(); g.rect(L * k, top * k, pw * k, ph * k); g.clip();
  S.series.forEach((se, s) => {
    g.strokeStyle = g.fillStyle = S.colors[s];
    if (S.kind === 'line') {
      /* one point per pixel column at most: the column's first, lowest, highest and last values */
      g.lineWidth = 2 * k; g.lineJoin = 'round'; g.lineCap = 'round'; g.beginPath();
      let col = -1, mn = 0, mx = 0, last = NaN, started = false;
      const flush = () => { if (col < 0) return; g.lineTo(col, mn); g.lineTo(col, mx); g.lineTo(col, last); };
      for (let i = 0; i < se.x.length; i++) {
        const x = Math.round(X(se.x[i])), y = Y(se.y[i]);
        if (!started) { g.moveTo(x, y); started = true; col = x; mn = mx = last = y; continue; }
        if (x === col) { if (y < mn) mn = y; if (y > mx) mx = y; last = y; continue; }
        flush(); col = x; mn = mx = last = y; g.lineTo(x, y);
      }
      flush(); g.stroke();
      if (se.x.length <= 60) for (let i = 0; i < se.x.length; i++) { g.beginPath(); g.arc(X(se.x[i]), Y(se.y[i]), 3 * k, 0, Math.PI * 2); g.fill(); }
    } else {
      const step = Math.max(1, Math.ceil(se.x.length / 60000)), r = (se.x.length > 4000 ? 2.5 : 4) * k;
      g.globalAlpha = se.x.length > 4000 ? .55 : .85;
      for (let i = 0; i < se.x.length; i += step) { g.beginPath(); g.arc(X(se.x[i]), Y(se.y[i]), r, 0, Math.PI * 2); g.fill(); }
      g.globalAlpha = 1;
    }
  });
  g.restore();
  return hit;
}

/* ---------- the panel above the table ---------- */
function build(tb, ui) {
  const kinds = tb.head.map((_, j) => colOf(tb, j).kind), nums = kinds.map((k, j) => k === 'num' ? j : -1).filter(j => j >= 0);
  const xcol = ui.x, xc = colOf(tb, xcol), ys = ui.ys.filter(j => kinds[j] === 'num' && j !== xcol).slice(0, MAX[ui.kind]);
  const name = j => tb.head[j] || t('Column {n}', { n: j + 1 });
  const S = { kind: ui.kind, legend: [], colors: [], series: [], title: '' };
  if (!ys.length) return { S: null, nums, kinds };
  if (ui.kind === 'hist') {
    const h = bins(colOf(tb, ys[0]).v); if (!h) return { S: null, nums, kinds };
    Object.assign(S, { hist: h, ylo: 0, yhi: Math.max(...h.c), title: t('Distribution of {name}', { name: name(ys[0]) }) });
    S.legend = [[name(ys[0])]]; return { S, nums, kinds, ys };
  }
  if (ui.kind === 'bar') {
    const G = groups(tb, xcol, ys); const all = G.sums.flat();
    Object.assign(S, { labels: G.labels, sums: G.sums, ylo: Math.min(0, ...all), yhi: Math.max(0, ...all), more: G.more, title: t('{y} by {x}', { y: ys.map(name).join(', '), x: name(xcol) }) });
  } else {
    const xkind = xc.kind === 'num' || xc.kind === 'date' ? xc.kind : 'index';
    let ylo = Infinity, yhi = -Infinity, xlo = Infinity, xhi = -Infinity;
    for (const y of ys) {
      const yv = colOf(tb, y).v, xs = [], vs = [];
      for (let i = 0; i < tb.rows.length; i++) {
        const xv = xkind === 'index' ? i : xc.v[i], v = yv[i];
        if (!Number.isFinite(xv) || !Number.isFinite(v)) continue;
        xs.push(xv); vs.push(v);
      }
      /* a line goes from left to right, whatever the table's order */
      let x = Float64Array.from(xs), yy = Float64Array.from(vs);
      let inOrder = true; for (let i = 1; i < x.length; i++) if (x[i] < x[i - 1]) { inOrder = false; break; }
      if (ui.kind === 'line' && xkind !== 'index' && !inOrder) { const o = [...x.keys()].sort((a, b) => x[a] - x[b]); x = Float64Array.from(o, i => xs[i]); yy = Float64Array.from(o, i => vs[i]); }
      for (const v of yy) { if (v < ylo) ylo = v; if (v > yhi) yhi = v; }
      for (const v of x) { if (v < xlo) xlo = v; if (v > xhi) xhi = v; }
      S.series.push({ x, y: yy });
    }
    if (!Number.isFinite(ylo)) return { S: null, nums, kinds };
    Object.assign(S, { xkind, xlo, xhi, ylo: ui.kind === 'line' || ylo < 0 ? Math.min(ylo, ylo >= 0 && ylo / (yhi || 1) < .5 ? 0 : ylo) : 0, yhi, xlabels: xkind === 'index' ? tb.rows.map(r => String(r[xcol] ?? '')) : null,
      title: ui.kind === 'scatter' ? t('{y} against {x}', { y: ys.map(name).join(', '), x: name(xcol) }) : t('{y} by {x}', { y: ys.map(name).join(', '), x: name(xcol) }) });
    if (ui.kind === 'scatter') S.ylo = ylo;
  }
  S.legend = ys.map(j => [name(j)]);
  return { S, nums, kinds, ys };
}
function attach(page, tb, opts = {}) {
  if (!page || !tb || !tb.head.length) return;
  const ui = tb.chart || (tb.chart = { open: false, kind: 'line', x: 0, ys: null });
  const bar = document.createElement('div'); bar.className = 'ch-bar';
  bar.innerHTML = `<button class="btn sec sm${ui.open ? ' on' : ''}" data-ch="toggle" aria-expanded="${ui.open}">${ICON('chart')}${esc(t('Chart'))}</button>`;
  page.prepend(bar);
  const panel = document.createElement('section'); panel.className = 'ch'; panel.hidden = !ui.open; panel.setAttribute('aria-label', t('Chart'));
  bar.after(panel);
  let hit = null, cv = null, tip = null, ro = null, raf = 0, built = null, builtKey = '';
  /* the series are made again only when the choices change, not at every resize (a million rows sort in a while) */
  const series = () => { const key = `${ui.kind}|${ui.x}|${(ui.ys || []).join(',')}`; if (key !== builtKey) { built = build(tb, ui); builtKey = key; } return built; };
  const draw = () => {
    if (!cv || !cv.isConnected) { if (ro) ro.disconnect(); return; }
    const { S } = series(); if (!S) return;
    const dark = darkOf(page), P = dark ? PAL.dark : PAL.light, cs = getComputedStyle(panel.querySelector('.ch-ink')), ms = getComputedStyle(panel.querySelector('.ch-mute'));
    S.colors = S.legend.map((_, i) => P[i]); S.legend = S.legend.map((l, i) => [l[0], P[i]]);
    const w = cv.clientWidth, h = cv.clientHeight, k = Math.min(2, devicePixelRatio || 1);
    if (!w || !h) return;
    cv.width = Math.round(w * k); cv.height = Math.round(h * k);
    hit = paint(cv.getContext('2d'), w, h, k, S, { ink: cs.color, mute: ms.color, grid: dark ? 'rgba(255,255,255,.08)' : 'rgba(0,0,0,.08)', axis: dark ? 'rgba(255,255,255,.3)' : 'rgba(0,0,0,.3)', font: getComputedStyle(page).fontFamily });
    cv.setAttribute('aria-label', `${S.title}. ${t('The table below has the same data.')}`);
    const note = panel.querySelector('.ch-note'); if (note) note.textContent = S.more ? t('Showing the first 60 categories.') : '';
  };
  const fill = () => {
    /* closed: its canvas and the observer of its size go */
    if (!ui.open) { if (ro) { ro.disconnect(); ro = null; } if (raf) { cancelAnimationFrame(raf); raf = 0; } cv = null; hit = null; panel.innerHTML = ''; return; }
    const kinds = tb.head.map((_, j) => colOf(tb, j).kind), nums = kinds.map((k, j) => k === 'num' ? j : -1).filter(j => j >= 0);
    if (ui.ys == null) {
      /* a first guess: a date or text column across, the first numbers up */
      const across = kinds.findIndex(k => k === 'date'); ui.x = across >= 0 ? across : kinds.findIndex(k => k === 'text') >= 0 && nums.length ? kinds.findIndex(k => k === 'text') : 0;
      /* the first numbers, and the next only if they are of the same size (one axis: a small column would be flat) */
      const up = nums.filter(j => j !== ui.x), top = j => { let m = 0; for (const v of colOf(tb, j).v) if (Number.isFinite(v)) m = Math.max(m, Math.abs(v)); return m; };
      ui.ys = up.slice(0, 1);
      if (up[1] != null) { const a = top(up[0]), b = top(up[1]); if (a && b && Math.max(a, b) / Math.min(a, b) <= 10) ui.ys.push(up[1]); }
      if (across < 0 && kinds[ui.x] === 'text') ui.kind = 'bar';
      if (across < 0 && kinds[ui.x] === 'num' && nums.length === 1) ui.kind = 'hist';
    }
    if (!nums.length) { panel.innerHTML = `<div class="es es-sm"><b>${esc(t('Nothing to chart'))}</b><p>${esc(t('A chart needs at least one column of numbers.'))}</p></div>`; return; }
    const name = j => tb.head[j] || t('Column {n}', { n: j + 1 });
    const types = [['line', t('Line')], ['bar', t('Bars')], ['scatter', t('Dots')], ['hist', t('Histogram')]];
    const max = MAX[ui.kind], picked = ui.ys.filter(j => j !== ui.x || ui.kind === 'hist');
    panel.innerHTML = `<div class="ch-tools">
      <div class="ch-types" role="radiogroup" aria-label="${esc(t('Kind of chart'))}">${types.map(([k, l]) => `<button role="radio" aria-checked="${ui.kind === k}" tabindex="${ui.kind === k ? 0 : -1}" class="${ui.kind === k ? 'on' : ''}" data-chk="${k}">${esc(l)}</button>`).join('')}</div>
      ${ui.kind !== 'hist' ? `<label class="ch-x"><span>${esc(t('Across'))}</span><select data-ch="x">${tb.head.map((_, j) => `<option value="${j}"${j === ui.x ? ' selected' : ''}>${esc(name(j))}</option>`).join('')}</select></label>` : ''}
      <span class="sb-sp"></span>
      <button class="btn sec sm" data-ch="png">${ICON('img')}${esc(t('Save as PNG'))}</button>
    </div>
    <div class="ch-ys" role="group" aria-label="${esc(ui.kind === 'hist' ? t('Column to spread') : t('Columns to draw'))}"><span>${esc(ui.kind === 'hist' ? t('Column') : t('Values'))}</span>${nums.filter(j => ui.kind === 'hist' || j !== ui.x).map(j => { const i = picked.indexOf(j), on = i >= 0 && i < max; return `<button class="ch-y${on ? ' on' : ''}" data-chy="${j}" aria-pressed="${on}">${on ? `<i style="--c:var(--ch-${i})"></i>` : '<i></i>'}${esc(name(j))}</button>`; }).join('')}</div>
    <div class="ch-plot"><canvas role="img"></canvas><div class="ch-tip" hidden></div></div>
    <p class="ch-note" aria-live="polite"></p><span class="ch-ink" hidden></span><span class="ch-mute" hidden></span>`;
    const P = darkOf(page) ? PAL.dark : PAL.light; P.forEach((c, i) => panel.style.setProperty(`--ch-${i}`, c));
    cv = panel.querySelector('canvas'); tip = panel.querySelector('.ch-tip');
    /* one drawing per frame however many sizes the observer reports in it */
    if (ro) ro.disconnect(); ro = new ResizeObserver(() => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; draw(); }); }); ro.observe(cv);
    cv.addEventListener('pointermove', hover); cv.addEventListener('pointerleave', () => { tip.hidden = true; });
    draw();
  };
  const hover = e => {
    if (!hit) return;
    const r = cv.getBoundingClientRect(), px = e.clientX - r.left, py = e.clientY - r.top, S = hit.S, k = hit.k;
    let html = '';
    if (hit.bars) {
      const b = hit.bars.find(b => px >= b.x - 1 && px <= b.x + b.w + 1);
      if (b) html = S.kind === 'hist' ? `<b>${esc(fmtFull(S.hist.start + b.i * S.hist.w, 'num'))} – ${esc(fmtFull(S.hist.start + (b.i + 1) * S.hist.w, 'num'))}</b><span>${esc(t('{n} rows', { n: R.num ? R.num(b.v) : b.v }))}</span>`
        : `<b>${esc(S.labels[b.i])}</b><span><i style="background:${S.colors[b.s]}"></i>${esc(S.legend[b.s][0])}: ${esc(fmtFull(b.v, 'num'))}</span>`;
    } else if (px >= hit.L && px <= hit.L + hit.pw) {
      const xv = hit.xlo + (px - hit.L) / hit.pw * (hit.xhi - hit.xlo);
      const near = S.series.map(se => { let lo = 0, hi = se.x.length - 1; if (hi < 0) return -1; if (S.kind === 'line' || S.xkind === 'index') { while (lo < hi) { const m = (lo + hi) >> 1; if (se.x[m] < xv) lo = m + 1; else hi = m; } if (lo > 0 && Math.abs(se.x[lo - 1] - xv) < Math.abs(se.x[lo] - xv)) lo--; return lo; } let best = -1, bd = 14; for (let i = 0, step = Math.max(1, Math.ceil(se.x.length / 60000)); i < se.x.length; i += step) { const d = Math.hypot(hit.X(se.x[i]) / k - px, hit.Y(se.y[i]) / k - py); if (d < bd) { bd = d; best = i; } } return best; });
      const s0 = near.findIndex(i => i >= 0);
      if (s0 >= 0) {
        const xx = S.series[s0].x[near[s0]];
        html = `<b>${esc(S.xkind === 'index' ? S.xlabels[xx] : fmtFull(xx, S.xkind))}</b>` + S.series.map((se, s) => near[s] >= 0 && (S.kind === 'line' || s === s0) ? `<span><i style="background:${S.colors[s]}"></i>${esc(S.legend[s][0])}: ${esc(fmtFull(se.y[near[s]], 'num'))}</span>` : '').join('');
      }
    }
    if (!html) { tip.hidden = true; return; }
    tip.innerHTML = html; tip.hidden = false;
    const tw = tip.offsetWidth, x = px + 14 + tw > r.width ? px - 14 - tw : px + 14;
    tip.style.transform = `translate(${Math.max(0, x)}px,${Math.max(0, py - 10)}px)`;
  };
  bar.addEventListener('click', e => { if (!e.target.closest('[data-ch=toggle]')) return; ui.open = !ui.open; e.target.closest('button').classList.toggle('on', ui.open); e.target.closest('button').setAttribute('aria-expanded', ui.open); panel.hidden = !ui.open; if (R.sound) R.sound(ui.open ? 'panel_open' : 'panel_close'); fill(); });
  panel.addEventListener('click', async e => {
    const k = e.target.closest('[data-chk]'), y = e.target.closest('[data-chy]');
    if (k) { ui.kind = k.dataset.chk; if (R.sound) R.sound('tab_switch'); fill(); panel.querySelector(`[data-chk=${ui.kind}]`).focus(); return; }
    if (y) {
      const j = +y.dataset.chy, i = ui.ys.indexOf(j);
      if (ui.kind === 'hist') ui.ys = [j, ...ui.ys.filter(v => v !== j)];
      else if (i >= 0 && ui.ys.filter(v => v !== ui.x).length > 1) ui.ys.splice(i, 1);
      else if (i < 0) ui.ys.push(j);
      if (R.sound) R.sound(i >= 0 ? 'toggle_off' : 'toggle_on'); fill(); const nb = panel.querySelector(`[data-chy="${j}"]`); if (nb) nb.focus(); return;
    }
    if (e.target.closest('[data-ch=png]')) {
      const { S } = series(); if (!S || !opts.save) return;
      const P = darkOf(page) ? PAL.dark : PAL.light, w = Math.max(640, cv.clientWidth), h = Math.max(360, cv.clientHeight + 40), c = document.createElement('canvas'); c.width = w * 2; c.height = h * 2;
      S.colors = S.legend.map((_, i) => P[i]); S.legend = S.legend.map((l, i) => [l[0], P[i]]);
      const bg = getComputedStyle(page).backgroundColor, dark = darkOf(page);
      paint(c.getContext('2d'), w, h, 2, S, { bg: bg && !/rgba?\(0, 0, 0, 0\)|transparent/.test(bg) ? bg : dark ? '#0b1222' : '#ffffff', ink: getComputedStyle(panel.querySelector('.ch-ink')).color, mute: getComputedStyle(panel.querySelector('.ch-mute')).color, grid: dark ? 'rgba(255,255,255,.08)' : 'rgba(0,0,0,.08)', axis: dark ? 'rgba(255,255,255,.3)' : 'rgba(0,0,0,.3)', font: getComputedStyle(page).fontFamily });
      const blob = await new Promise(ok => c.toBlob(ok, 'image/png'));
      if (blob) opts.save(new Uint8Array(await blob.arrayBuffer()), t('{name} (chart).png', { name: String(opts.name || 'table').replace(/\.[^.]+$/, '') }));
    }
  });
  /* the kinds of chart are one radio group: Tab reaches the chosen one, the arrows choose another */
  panel.addEventListener('keydown', e => {
    const k = e.target.closest && e.target.closest('[data-chk]'); if (!k || e.ctrlKey || e.altKey || e.metaKey) return;   /* Ctrl+Home and the like are the app's */
    const order = ['line', 'bar', 'scatter', 'hist'], i = order.indexOf(ui.kind);
    const to = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? order[(i + 1) % 4] : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? order[(i + 3) % 4] : e.key === 'Home' ? order[0] : e.key === 'End' ? order[3] : null;
    if (!to) return;
    e.preventDefault(); e.stopPropagation();
    if (to === ui.kind) return;
    ui.kind = to; if (R.sound) R.sound('tab_switch'); fill(); panel.querySelector(`[data-chk=${to}]`).focus();
  });
  panel.addEventListener('change', e => { if (e.target.matches('[data-ch=x]')) { ui.x = +e.target.value; if (R.sound) R.sound('tab_switch'); fill(); } });
  fill();
}

R.chart = { attach, num, date, column, ticks, timeTicks, bins, groups };
})();
