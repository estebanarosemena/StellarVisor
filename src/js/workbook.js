/* StellarVisor · spreadsheets: Excel workbooks (.xlsx, .xlsm, .xltx, .xltm, and the old .xls of Excel 97 to 2003, and
   Excel 5/95's) and OpenDocument spreadsheets (.ods, and the flat .fods). Read only: every sheet as a grid with its
   column letters and row numbers, the values as the file last calculated them (a formula is never run, its text is
   shown beside the value), written with the cell's own number format (dates, times, percentages, currencies, decimals,
   thousands), merged cells, column widths, bold, italic, colours and fills, and the sheet tabs. Only the rows in view
   are drawn, so a sheet of a hundred thousand rows scrolls as lightly as a small one; a search keeps the rows that hold
   a text, and the sheet can be saved as CSV. Hard limits keep a hostile file in bounds: two million cells are read at
   most (the rest is said to be cut), 16 384 columns, and the XML is scanned, never expanded (no entity of the file's own
   is ever defined). The readers and the number formats are pure (tools/test.mjs runs them in Node). */
'use strict';
(() => {
const R = window.R = window.R || {};
const t = (s, v) => R.t(s, v);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const MAX_CELLS = 2e6, MAX_COL = 16384, MAX_ROW = 1048576;

/* ---------- cell addresses ---------- */
const colName = c => { let s = ''; for (c++; c > 0; c = Math.floor((c - 1) / 26)) s = String.fromCharCode(65 + (c - 1) % 26) + s; return s; };
const colNum = s => { let n = 0; for (const ch of String(s).toUpperCase()) { const k = ch.charCodeAt(0) - 64; if (k < 1 || k > 26) return -1; n = n * 26 + k; } return n - 1; };
/* "B12" -> [11, 1] (0-based row, column); null when it isn't an address */
/* (read character by character: a sheet has a million addresses) */
const parseRef = s => {
  s = String(s); let i = 0, n = s.length;
  while (i < n && s.charCodeAt(i) <= 32) i++;
  while (n > i && s.charCodeAt(n - 1) <= 32) n--;
  if (s.charCodeAt(i) === 36) i++;
  let c = 0, k = 0;
  for (; i < n && k < 4; i++, k++) { let ch = s.charCodeAt(i); if (ch >= 97 && ch <= 122) ch -= 32; if (ch < 65 || ch > 90) break; c = c * 26 + ch - 64; }
  if (k < 1 || k > 3) return null;
  if (s.charCodeAt(i) === 36) i++;
  let r = 0, d = 0;
  for (; i < n; i++, d++) { const ch = s.charCodeAt(i); if (ch < 48 || ch > 57 || d >= 7) return null; r = r * 10 + ch - 48; }
  if (!d) return null;
  c--; r--;
  return c >= 0 && c < MAX_COL && r >= 0 && r < MAX_ROW ? [r, c] : null;
};
const parseRange = s => { const [a, b] = String(s).split(':'), p = parseRef(a), q = b ? parseRef(b) : p; return p && q ? [Math.min(p[0], q[0]), Math.min(p[1], q[1]), Math.max(p[0], q[0]), Math.max(p[1], q[1])] : null; };

/* ================= number formats (Excel's codes; OpenDocument's are read as text already written) ================= */
const BUILTIN = { 0: 'General', 1: '0', 2: '0.00', 3: '#,##0', 4: '#,##0.00', 5: '"$"#,##0_);("$"#,##0)', 6: '"$"#,##0_);[Red]("$"#,##0)', 7: '"$"#,##0.00_);("$"#,##0.00)', 8: '"$"#,##0.00_);[Red]("$"#,##0.00)',
  9: '0%', 10: '0.00%', 11: '0.00E+00', 12: '# ?/?', 13: '# ??/??', 14: '\u0001D', 15: 'd-mmm-yy', 16: 'd-mmm', 17: 'mmm-yy', 18: 'h:mm AM/PM', 19: 'h:mm:ss AM/PM', 20: 'h:mm', 21: 'h:mm:ss', 22: '\u0001DT',
  37: '#,##0_);(#,##0)', 38: '#,##0_);[Red](#,##0)', 39: '#,##0.00_);(#,##0.00)', 40: '#,##0.00_);[Red](#,##0.00)', 41: '_(* #,##0_);_(* (#,##0);_(* "-"_);_(@_)', 42: '_("$"* #,##0_);_("$"* (#,##0);_("$"* "-"_);_(@_)',
  43: '_(* #,##0.00_);_(* (#,##0.00);_(* "-"??_);_(@_)', 44: '_("$"* #,##0.00_);_("$"* (#,##0.00);_("$"* "-"??_);_(@_)', 45: 'mm:ss', 46: '[h]:mm:ss', 47: 'mm:ss.0', 48: '##0.0E+0', 49: '@' };
/* the East Asian date formats (27 to 36, 50 to 58): the reader's own short date */
for (const i of [27, 28, 29, 30, 31, 34, 35, 36, 50, 51, 52, 53, 54, 57, 58]) BUILTIN[i] = '\u0001D';
for (const i of [32, 33, 55, 56]) BUILTIN[i] = 'h:mm:ss';
const builtinFmt = id => BUILTIN[id] ?? 'General';

/* the reader's separators and names, made once per language */
let LOC = null;
const loc = () => {
  const l = (R.i18n && R.i18n.locale) || 'en-US';
  if (LOC && LOC.l === l) return LOC;
  let dec = '.', grp = ',';
  try { for (const p of new Intl.NumberFormat(l).formatToParts(12345.6)) { if (p.type === 'decimal') dec = p.value; if (p.type === 'group') grp = p.value; } } catch { /* the defaults */ }
  const names = (opt, n, f) => { try { const fm = new Intl.DateTimeFormat(l, { ...opt, timeZone: 'UTC' }); return Array.from({ length: n }, (_, i) => fm.format(f(i))); } catch { return []; } };
  LOC = { l, dec, grp,
    mon: names({ month: 'long' }, 12, i => Date.UTC(2021, i, 15)), mon3: names({ month: 'short' }, 12, i => Date.UTC(2021, i, 15)),
    day: names({ weekday: 'long' }, 7, i => Date.UTC(2021, 0, 3 + i)), day3: names({ weekday: 'short' }, 7, i => Date.UTC(2021, 0, 3 + i)) };
  try { LOC.d = new Intl.DateTimeFormat(l, { year: 'numeric', month: 'numeric', day: 'numeric', timeZone: 'UTC' }); LOC.dt = new Intl.DateTimeFormat(l, { year: 'numeric', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'UTC' }); } catch { LOC.d = LOC.dt = null; }
  return LOC;
};
/* a serial date (days since 1899-12-30, Excel's 1900 system with its leap-year mistake; or since 1904-01-01) as a time
   in milliseconds, UTC (the cell has no time zone) */
const DAY = 86400000;
const serialMs = (v, d1904) => d1904 ? Date.UTC(1904, 0, 1) + v * DAY : v < 60 ? Date.UTC(1899, 11, 31) + v * DAY : Date.UTC(1899, 11, 30) + v * DAY;

/* a format code cut into its sections (positive; negative; zero; text), each compiled once */
const FMT_CACHE = new Map();
function compile(code) {
  if (FMT_CACHE.has(code)) return FMT_CACHE.get(code);
  const secs = [];
  let cur = '', q = false, br = false;
  for (let i = 0; i < code.length; i++) {
    const ch = code[i];
    if (q) { cur += ch; if (ch === '"') q = false; continue; }
    if (ch === '\\' || ch === '_' || ch === '*') { cur += ch + (code[i + 1] ?? ''); i++; continue; }
    if (ch === '"') q = true; else if (ch === '[') br = true; else if (ch === ']') br = false;
    if (ch === ';' && !br) { secs.push(cur); cur = ''; continue; }
    cur += ch;
  }
  secs.push(cur);
  const out = secs.slice(0, 4).map(section);
  if (FMT_CACHE.size > 4000) FMT_CACHE.clear();
  FMT_CACHE.set(code, out);
  return out;
}
const COLORS = { red: 'red', blue: 'blue', green: 'green', magenta: 'magenta', cyan: 'cyan', yellow: 'yellow' };
function section(s) {
  const toks = [], sec = { toks, color: null, cond: null, date: false, num: false, text: false, general: false, elapsed: false };
  for (let i = 0; i < s.length; i++) {
    const ch = s[i], lo = ch.toLowerCase();
    if (ch === '"') { const j = s.indexOf('"', i + 1), e = j < 0 ? s.length : j; toks.push({ t: 'lit', s: s.slice(i + 1, e) }); i = e; continue; }
    if (ch === '\\') { toks.push({ t: 'lit', s: s[i + 1] ?? '' }); i++; continue; }
    if (ch === '_') { toks.push({ t: 'lit', s: ' ' }); i++; continue; }
    if (ch === '*') { i++; continue; }
    if (ch === '[') {
      const j = s.indexOf(']', i), e = j < 0 ? s.length : j, inner = s.slice(i + 1, e); i = e;
      const c = /^([<>=]=?|<>)\s*(-?[\d.]+)$/.exec(inner);
      if (c) { sec.cond = [c[1], +c[2]]; continue; }
      if (/^(h+|m+|s+)$/i.test(inner)) { toks.push({ t: 'el', k: inner[0].toLowerCase(), n: inner.length }); sec.date = sec.elapsed = true; continue; }
      if (inner[0] === '$') { const sym = inner.slice(1).split('-')[0]; if (sym) toks.push({ t: 'lit', s: sym }); continue; }
      const cn = inner.toLowerCase(); if (Object.hasOwn(COLORS, cn)) sec.color = COLORS[cn];   /* ([constructor] is no colour) */
      continue;
    }
    if (/^general/i.test(s.slice(i, i + 7))) { toks.push({ t: 'gen' }); sec.general = true; i += 6; continue; }
    if (ch === '\u0001') { toks.push({ t: s.slice(i + 1) === 'DT' ? 'sdt' : 'sd' }); sec.date = true; break; }
    if (/^(am\/pm|a\/p)/i.test(s.slice(i, i + 5))) { const n = /^am\/pm/i.test(s.slice(i, i + 5)) ? 5 : 3; toks.push({ t: 'ap', n }); sec.date = true; sec.ap = true; i += n - 1; continue; }
    if ('ymdhs'.includes(lo) && !(lo === 'e' )) {
      let j = i; while (j < s.length && s[j].toLowerCase() === lo) j++;
      toks.push({ t: lo, n: j - i }); sec.date = true; i = j - 1; continue;
    }
    if (ch === '0' || ch === '#' || ch === '?') { toks.push({ t: 'ph', c: ch }); sec.num = true; continue; }
    if (ch === '.') {
      /* a point after seconds is their fraction (ss.00) */
      const prev = toks[toks.length - 1];
      if (prev && prev.t === 's') { let j = i + 1; while (s[j] === '0') j++; toks.push({ t: 'fs', n: j - i - 1 }); i = j - 1; continue; }
      toks.push({ t: 'dot' }); continue;
    }
    if (ch === ',') { toks.push({ t: 'com' }); continue; }
    if (ch === '%') { toks.push({ t: 'pct' }); continue; }
    if ((ch === 'E' || ch === 'e') && (s[i + 1] === '+' || s[i + 1] === '-')) { toks.push({ t: 'exp', plus: s[i + 1] === '+' }); i++; continue; }
    if (ch === '/' && sec.num && !sec.date) { toks.push({ t: 'sl' }); continue; }
    if (ch === '@') { toks.push({ t: 'at' }); sec.text = true; continue; }
    toks.push({ t: 'lit', s: ch });
  }
  /* m is minutes after an hour or before seconds */
  if (sec.date) {
    const sig = toks.filter(x => x.t !== 'lit');
    sig.forEach((x, k) => { if (x.t === 'm' && x.n <= 2 && ((sig[k - 1] && (sig[k - 1].t === 'h' || (sig[k - 1].t === 'el' && sig[k - 1].k === 'h'))) || (sig[k + 1] && (sig[k + 1].t === 's' || (sig[k + 1].t === 'el' && sig[k + 1].k === 's'))))) x.t = 'mi'; });
    sec.num = false;
  }
  if (!toks.length) sec.empty = true;
  return sec;
}
/* Excel's General: as many digits as fit in about eleven characters */
function general(v) {
  if (!isFinite(v)) return String(v);
  const L = loc();
  if (Number.isInteger(v) && Math.abs(v) < 1e11) return String(v);
  const a = Math.abs(v);
  let s;
  if (a !== 0 && (a >= 1e11 || a < 1e-9)) { s = v.toExponential(5).replace(/\.?0+e/, 'e').replace('e', 'E').replace(/E([+-])(\d)$/, 'E$10$2'); }
  else { const ip = Math.floor(a).toString().length; s = String(+v.toFixed(Math.max(0, Math.min(10, 10 - ip)))); }
  return s.replace('.', L.dec);
}
const group = (digits, sep) => digits.replace(/\B(?=(\d{3})+(?!\d))/g, sep);
/* the best fraction under a denominator of `max` (or exactly `den`) */
function frac(x, max, den) {
  if (den) return [Math.round(x * den), den];
  /* past four digits ("# ???????/???????"), by continued fractions: trying every denominator took seconds a cell */
  if (max > 9999) {
    let h0 = 0, k0 = 1, h1 = 1, k1 = 0, v = x;
    for (let i = 0; i < 64; i++) {
      const a = Math.floor(v), k2 = a * k1 + k0;
      if (k2 > max) { const s = Math.floor((max - k0) / k1), hs = s * h1 + h0, ks = s * k1 + k0; return ks && Math.abs(x - hs / ks) < Math.abs(x - h1 / k1) ? [hs, ks] : [h1, k1]; }
      const h2 = a * h1 + h0; h0 = h1; k0 = k1; h1 = h2; k1 = k2;
      if (Math.abs(x - h1 / k1) < 1e-12 || v === a) break;
      v = 1 / (v - a);
    }
    return [h1, k1];
  }
  let best = [0, 1], err = Infinity;
  for (let d = 1; d <= max; d++) { const n = Math.round(x * d), e = Math.abs(x - n / d); if (e < err - 1e-12) { err = e; best = [n, d]; if (!e) break; } }
  return best;
}
function fmtNumber(v, sec, neg) {
  const L = loc(), toks = sec.toks;
  let pct = 0, exp = null, dot = -1, sl = -1;
  toks.forEach((x, i) => { if (x.t === 'pct') pct++; else if (x.t === 'exp' && !exp) exp = { i, plus: x.plus }; else if (x.t === 'dot' && dot < 0) dot = i; else if (x.t === 'sl' && sl < 0) sl = i; });
  let a = Math.abs(v) * Math.pow(100, pct);
  const sign = v < 0 && !neg ? '-' : '';
  /* a fraction: "# ?/?", "?/8" */
  if (sl >= 0) {
    const den = toks.slice(sl + 1).filter(x => x.t === 'ph'), fixed = +toks.slice(sl + 1).filter(x => x.t === 'lit' && /^\d$/.test(x.s)).map(x => x.s).join('') || 0;
    const numIdx = []; for (let i = sl - 1; i >= 0 && toks[i].t === 'ph'; i--) numIdx.unshift(i);
    const hasWhole = toks.slice(0, numIdx[0] ?? 0).some(x => x.t === 'ph');
    const whole = hasWhole ? Math.floor(a) : 0, [n, d] = frac(a - whole, Math.pow(10, Math.max(1, den.length)) - 1, fixed);
    const w = whole + (n === d ? 1 : 0), nn = n === d ? 0 : n;
    const ws = hasWhole ? (w || !nn ? String(w) : '') : '';
    return `${sign}${ws}${nn ? `${ws ? ' ' : ''}${hasWhole ? nn : nn + w * d}/${d}` : ''}`.trim() || '0';
  }
  /* the placeholders: integer part (up to the point or the exponent), decimals */
  const end = exp ? exp.i : toks.length;
  const intEnd = dot >= 0 && dot < end ? dot : end;
  const intPh = [], decPh = [];
  toks.forEach((x, i) => { if (x.t !== 'ph') return; if (i < intEnd) intPh.push(i); else if (i < end) decPh.push(i); });
  /* thousands: a comma between integer placeholders; each comma right after the last one divides by 1000 */
  let grouping = false, scale = 0;
  toks.forEach((x, i) => { if (x.t !== 'com') return; const before = intPh.some(k => k < i), after = intPh.some(k => k > i); if (before && after && i < intEnd) grouping = true; else if (before && !after && (i < end)) scale++; });
  a /= Math.pow(1000, scale);
  let e = 0;
  if (exp) {
    if (a) { e = Math.floor(Math.log10(a)); const per = intPh.length > 1 && toks.slice(0, intEnd).some(x => x.t === 'ph' && x.c === '#') ? intPh.length : 1; e = Math.floor(e / per) * per - (per > 1 ? 0 : intPh.length - 1); }
    a /= Math.pow(10, e);
  }
  const fixed = a.toFixed(Math.min(20, decPh.length));
  let [ip, fp = ''] = fixed.split('.');
  if (exp && ip.length > Math.max(1, intPh.length) && a) { a /= 10; e++; [ip, fp = ''] = a.toFixed(Math.min(20, decPh.length)).split('.'); }
  /* the decimals: '#' drops a trailing zero, '?' leaves its room */
  const dec = fp.split('');
  for (let k = decPh.length - 1; k >= 0; k--) { const c = toks[decPh[k]].c; if (dec[k] !== '0') break; if (c === '#') dec[k] = ''; else if (c === '?') dec[k] = ' '; else break; }
  const decStr = dec.join('');
  /* the integer digits fill the placeholders from the right; the first one takes what is left */
  const minInt = intPh.filter(k => toks[k].c === '0').length;
  let digits = ip === '0' && minInt === 0 ? '' : ip;
  if (digits.length < minInt) digits = digits.padStart(minInt, '0');
  const between = intPh.length > 1 && toks.slice(intPh[0], intPh[intPh.length - 1]).some(x => x.t === 'lit');
  let out = '';
  if (!between) {
    const g = grouping ? group(digits, L.grp) : digits;
    toks.forEach((x, i) => {
      if (i === intPh[0]) out += g || (toks[i].c === '?' ? ' ' : '');
      else if (x.t === 'ph') { if (i >= intEnd && i < end) { const k = decPh.indexOf(i); if (k === 0) out += decStr; } else if (exp && i > exp.i) { /* exponent digits: written with the exponent */ } }
      else if (x.t === 'dot') { if (i === dot) out += L.dec; }
      else if (x.t === 'exp') { const ed = toks.slice(i + 1).filter(y => y.t === 'ph').length; out += `E${e < 0 ? '-' : x.plus ? '+' : ''}${String(Math.abs(e)).padStart(ed, '0')}`; }
      else if (x.t === 'lit') out += x.s;
      else if (x.t === 'pct') out += '%';
      else if (x.t === 'gen') out += general(a);
    });
  } else {
    /* digits spread over literals ("(###) ###-####", "00-000") */
    const ds = digits.split(''), map = new Map();
    for (let k = intPh.length - 1; k >= 0; k--) { const c = toks[intPh[k]].c; map.set(intPh[k], k === 0 ? ds.join('') : ds.length ? ds.pop() : c === '0' ? '0' : c === '?' ? ' ' : ''); if (k === 0) ds.length = 0; }
    toks.forEach((x, i) => { if (map.has(i)) out += map.get(i); else if (x.t === 'lit') out += x.s; else if (x.t === 'pct') out += '%'; else if (x.t === 'dot') out += L.dec; else if (x.t === 'ph' && i >= intEnd) { if (decPh.indexOf(i) === 0) out += decStr; } });
  }
  return sign + out;
}
function fmtDate(v, sec, d1904) {
  if (!isFinite(v) || v < 0 || v > 2958466) return null;
  const L = loc(), toks = sec.toks;
  const fs = toks.find(x => x.t === 'fs'), unit = fs ? Math.pow(10, -Math.min(3, fs.n)) : 1;
  /* rounded to the second (or to the fraction the format shows) */
  const ms = Math.round(serialMs(v, d1904) / (1000 * unit)) * 1000 * unit, dt = new Date(ms);
  const Y = dt.getUTCFullYear(), M = dt.getUTCMonth(), D = dt.getUTCDate(), wd = dt.getUTCDay();
  let h = dt.getUTCHours(); const mi = dt.getUTCMinutes(), s = dt.getUTCSeconds(), msec = dt.getUTCMilliseconds();
  const fake29 = !d1904 && v >= 60 && v < 61;   /* Excel's 29 February 1900, a day that never was */
  const ap = sec.ap; let apS = '';
  if (ap) { apS = h < 12 ? 'AM' : 'PM'; h = h % 12 || 12; }
  const p2 = n => String(n).padStart(2, '0');
  let out = '';
  for (const x of toks) {
    switch (x.t) {
      case 'lit': out += x.s; break;
      case 'y': out += x.n <= 2 ? p2(Y % 100) : String(Y); break;
      case 'm': out += fake29 ? (x.n === 1 ? '2' : x.n === 2 ? '02' : x.n === 3 ? L.mon3[1] : L.mon[1]) : x.n === 1 ? String(M + 1) : x.n === 2 ? p2(M + 1) : x.n === 3 ? L.mon3[M] : x.n === 5 ? (L.mon[M] || '')[0] : L.mon[M]; break;
      case 'd': out += x.n === 1 ? String(fake29 ? 29 : D) : x.n === 2 ? p2(fake29 ? 29 : D) : x.n === 3 ? L.day3[wd] : L.day[wd]; break;
      case 'h': out += x.n >= 2 ? p2(h) : String(h); break;
      case 'mi': out += x.n >= 2 ? p2(mi) : String(mi); break;
      case 's': out += x.n >= 2 ? p2(s) : String(s); break;
      case 'fs': out += L.dec + String(msec).padStart(3, '0').slice(0, x.n); break;
      case 'ap': out += x.n === 5 ? apS : apS[0]; break;
      case 'dot': out += '.'; break;
      case 'com': out += ','; break;
      case 'sl': out += '/'; break;
      case 'pct': out += '%'; break;
      case 'ph': out += x.c === '0' ? '0' : ''; break;
      case 'el': { const total = x.k === 'h' ? Math.floor(v * 24 + 1e-9) : x.k === 'm' ? Math.floor(v * 1440 + 1e-9) : Math.round(v * 86400); out += String(total).padStart(x.n, '0'); break; }
      case 'sd': out += L.d ? L.d.format(ms) : `${Y}-${p2(M + 1)}-${p2(D)}`; break;
      case 'sdt': out += L.dt ? L.dt.format(ms) : `${Y}-${p2(M + 1)}-${p2(D)} ${p2(h)}:${p2(mi)}`; break;
      default: break;
    }
  }
  return out;
}
const condOk = (c, v) => { const [op, n] = c; return op === '<' ? v < n : op === '<=' ? v <= n : op === '>' ? v > n : op === '>=' ? v >= n : op === '<>' ? v !== n : v === n; };
/* a value written with its format code: { s: text, color } */
function format(v, code, d1904) {
  if (v == null || v === '') return { s: '' };
  if (typeof v === 'boolean') return { s: v ? 'TRUE' : 'FALSE' };
  if (typeof v === 'string') {
    const secs = compile(code || 'General'), ts = secs[3] || secs.find(x => x.text);
    if (!ts) return { s: v };
    return { s: ts.toks.map(x => x.t === 'at' ? v : x.t === 'lit' ? x.s : '').join(''), color: ts.color };
  }
  if (!isFinite(v)) return { s: String(v) };
  const secs = compile(code || 'General');
  let sec = secs[0], neg = false;
  if (secs.some(x => x.cond)) {
    sec = secs.find(x => x.cond && condOk(x.cond, v)) || secs.find(x => !x.cond && !x.text) || secs[0];
    neg = sec !== secs[0] && v < 0;
  } else if (v < 0 && secs[1] && !secs[1].text) { sec = secs[1]; neg = true; }
  else if (v === 0 && secs[2] && !secs[2].text) sec = secs[2];
  if (!sec || sec.empty) return { s: '' };
  if (sec.general || (!sec.num && !sec.date && !sec.toks.some(x => x.t === 'lit'))) return { s: (neg ? '' : '') + general(neg ? Math.abs(v) : v), color: sec.color };
  if (sec.date) { const s = fmtDate(v, sec, d1904); return s == null ? { s: general(v) } : { s, color: sec.color }; }
  if (!sec.num) return { s: sec.toks.map(x => x.t === 'lit' ? x.s : x.t === 'pct' ? '%' : '').join(''), color: sec.color };
  return { s: fmtNumber(v, sec, neg), color: sec.color };
}
const isDateFmt = code => { const s = compile(code || 'General'); return !!(s[0] && s[0].date); };

/* ================= colours ================= */
/* Excel's 64 indexed colours (the old palette; a workbook may change 8 to 63) */
const INDEXED = ['000000', 'FFFFFF', 'FF0000', '00FF00', '0000FF', 'FFFF00', 'FF00FF', '00FFFF', '000000', 'FFFFFF', 'FF0000', '00FF00', '0000FF', 'FFFF00', 'FF00FF', '00FFFF',
  '800000', '008000', '000080', '808000', '800080', '008080', 'C0C0C0', '808080', '9999FF', '993366', 'FFFFCC', 'CCFFFF', '660066', 'FF8080', '0066CC', 'CCCCFF',
  '000080', 'FF00FF', 'FFFF00', '00FFFF', '800080', '800000', '008080', '0000FF', '00CCFF', 'CCFFFF', 'CCFFCC', 'FFFF99', '99CCFF', 'FF99CC', 'CC99FF', 'FFCC99',
  '3366FF', '33CCCC', '99CC00', 'FFCC00', 'FF9900', 'FF6600', '666699', '969696', '003366', '339966', '003300', '333300', '993300', '993366', '333399', '333333'];
const hex6 = s => /^[0-9a-f]{6}$/i.test(s || '') ? s.toUpperCase() : null;
/* a tint (−1 darker to 1 lighter) applied as Excel does, on the colour's lightness */
function tint(hex, tn) {
  if (!tn) return hex;
  const n = parseInt(hex, 16); let r = (n >> 16) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b); let h = 0, s = 0, l = (mx + mn) / 2;
  if (mx !== mn) { const d = mx - mn; s = l > .5 ? d / (2 - mx - mn) : d / (mx + mn); h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; h /= 6; }
  l = tn < 0 ? l * (1 + tn) : l * (1 - tn) + tn;
  const f = (p, q, x) => { x = (x + 1) % 1; return x < 1 / 6 ? p + (q - p) * 6 * x : x < .5 ? q : x < 2 / 3 ? p + (q - p) * (2 / 3 - x) * 6 : p; };
  if (!s) r = g = b = l; else { const q = l < .5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q; r = f(p, q, h + 1 / 3); g = f(p, q, h); b = f(p, q, h - 1 / 3); }
  return [r, g, b].map(x => Math.round(x * 255).toString(16).padStart(2, '0')).join('').toUpperCase();
}
const lum = hex => { const n = parseInt(hex, 16); return (.299 * (n >> 16) + .587 * ((n >> 8) & 255) + .114 * (n & 255)) / 255; };
const sat = hex => { const n = parseInt(hex, 16), r = n >> 16, g = (n >> 8) & 255, b = n & 255, mx = Math.max(r, g, b), mn = Math.min(r, g, b); return mx ? (mx - mn) / mx : 0; };
/* a cell's look as CSS: a fill keeps the text readable on it; with no fill only a text colour that is a colour (not a
   grey or black that would vanish on the Night sheet) is kept */
function cssOf(st) {
  if (!st) return '';
  let css = '';
  if (st.b) css += 'font-weight:700;';
  if (st.i) css += 'font-style:italic;';
  if (st.u || st.st) css += `text-decoration:${st.u ? 'underline' : ''}${st.st ? ' line-through' : ''};`;
  if (st.fill === 'FFFFFF') st.fill = null;   /* white is the sheet's own colour: not painted as a block */
  if (st.fill) { css += `background:#${st.fill};`; const fc = st.color && Math.abs(lum(st.color) - lum(st.fill)) > .35 ? st.color : lum(st.fill) > .55 ? '1A1A1A' : 'F5F5F5'; css += `color:#${fc};`; }
  else if (st.color && sat(st.color) > .35 && lum(st.color) > .18 && lum(st.color) < .85) css += `color:#${st.color};`;
  if (st.al) css += `text-align:${st.al};`;
  return css;
}

/* ================= XLSX ================= */
const XENT = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };
const unx = s => s.indexOf('&') < 0 ? s : s.replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|lt|gt|amp|quot|apos);/gi, (m, e) => { if (e[0] !== '#') return XENT[e.toLowerCase()]; const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : +e.slice(1); return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : '�'; });
/* OOXML's own escapes for characters XML can't hold: _x000D_ */
const unxo = s => s.indexOf('_x') < 0 ? s : s.replace(/_x([0-9A-Fa-f]{4})_/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
const attrsOf = s => { const a = {}; for (const m of String(s).matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) { const k = m[1], i = k.indexOf(':'); a[i >= 0 && k.slice(0, i) !== 'r' ? k.slice(i + 1) : k] = unx(m[2] ?? m[3]); } return a; };
/* a cell's or a row's attributes in their usual form (name="value", nothing escaped), read without a regular expression */
const fastAttrs = s => {
  if (s.indexOf("'") >= 0 || s.indexOf('&') >= 0) return attrsOf(s);
  const a = {}; let i = 0;
  while ((i = s.indexOf('="', i)) >= 0) {
    let k = i - 1; while (k >= 0 && s.charCodeAt(k) > 32) k--;
    const e = s.indexOf('"', i + 2); if (e < 0) break;
    a[s.slice(k + 1, i)] = s.slice(i + 2, e); i = e + 1;
  }
  return a;
};
const relsMap = xml => { const m = new Map(); if (!xml) return m; for (const x of xml.matchAll(/<(?:\w+:)?Relationship\b([^>]*)>/g)) { const a = attrsOf(x[1]); if (a.Id) m.set(a.Id, { target: a.Target || '', type: a.Type || '', ext: a.TargetMode === 'External' }); } return m; };
const joinPath = (dir, target) => (target.startsWith('/') ? target.slice(1) : dir + target).split('/').reduce((a, s) => (s === '..' ? a.pop() : s && s !== '.' && a.push(s), a), []).join('/');
/* each <name>…</name> of a text (any prefix), found in a straight line: [where the tag starts, where its inside starts,
   where it ends (-1 for <name/>), where the end tag ends]. An expression that looks for the end tag itself tries again to
   the end of the text from every tag that has none (20 000 unclosed <si>: 8 s); a tag with no end is passed over */
const SPAN_RE = new Map();
function spans(xml, name) {
  let re = SPAN_RE.get(name); if (!re) SPAN_RE.set(name, re = new RegExp(`<(?:(\\w+):)?${name}\\b[^>]*?(\\/?)>`, 'g'));
  const out = [], s = xml.slice(0, xml.lastIndexOf('>') + 1), closeAt = new Map();
  let m; re.lastIndex = 0;
  while ((m = re.exec(s))) {
    if (m[2]) { out.push([m.index, re.lastIndex, -1, re.lastIndex]); continue; }
    const tag = m[1] ? `</${m[1]}:${name}>` : `</${name}>`; let at = closeAt.get(tag);
    if (at === undefined || (at >= 0 && at < re.lastIndex)) { at = s.indexOf(tag, re.lastIndex); closeAt.set(tag, at); }
    if (at < 0) continue;
    out.push([m.index, re.lastIndex, at, at + tag.length]); re.lastIndex = at + tag.length;
  }
  return out;
}
/* rich text (<r><t>..</t></r>) and phonetic hints (<rPh>, not shown) */
const siText = s => {
  /* the usual shape, <t>text</t>, read directly */
  if (s.startsWith('<t>') && s.indexOf('<', 3) === s.length - 4 && s.endsWith('</t>')) return unxo(unx(s.slice(3, -4)));
  if (s.indexOf('rPh') >= 0) { let o = '', from = 0; for (const [os, , , ce] of spans(s, 'rPh')) { o += s.slice(from, os); from = ce; } s = o + s.slice(from); }
  let txt = ''; for (const [, a, b] of spans(s, 't')) if (b > a) txt += s.slice(a, b);
  return unxo(unx(txt));
};
function sharedStrings(xml) {
  const out = [];
  if (!xml) return out;
  for (const [, a, b] of spans(xml, 'si')) out.push(b > a ? siText(xml.slice(a, b)) : '');
  return out;
}
/* the theme's twelve colours, in the order Excel numbers them (light 1, dark 1, light 2, dark 2, accents, links) */
function themeColors(xml) {
  const out = []; if (!xml) return out;
  const cs = /<(?:\w+:)?clrScheme\b[\s\S]*?<\/(?:\w+:)?clrScheme>/.exec(xml); if (!cs) return out;
  const get = n => { const m = new RegExp(`<(?:\\w+:)?${n}>([\\s\\S]*?)</(?:\\w+:)?${n}>`).exec(cs[0]); if (!m) return null; const v = /srgbClr\s+val="([0-9A-Fa-f]{6})"/.exec(m[1]) || /lastClr="([0-9A-Fa-f]{6})"/.exec(m[1]); return v ? v[1].toUpperCase() : null; };
  for (const n of ['lt1', 'dk1', 'lt2', 'dk2', 'accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6', 'hlink', 'folHlink']) out.push(get(n));
  return out;
}
function colorOf(a, theme, palette) {
  if (!a) return null;
  let c = null;
  if (a.rgb) c = hex6(a.rgb.slice(-6));
  else if (a.theme != null && theme[+a.theme]) c = theme[+a.theme];
  else if (a.indexed != null) { const i = +a.indexed; c = i === 64 || i === 65 ? null : hex6(palette[i]); }
  if (c && a.tint) c = tint(c, +a.tint || 0);
  return c;
}
function stylesOf(xml, theme) {
  const S = { xf: [], fmt: {} };
  if (!xml) return S;
  const palette = INDEXED.slice();
  const ic = /<(?:\w+:)?indexedColors\b[^>]*>([\s\S]*?)<\/(?:\w+:)?indexedColors>/.exec(xml);
  if (ic) [...ic[1].matchAll(/rgb="([0-9A-Fa-f]{8})"/g)].forEach((m, i) => { if (i < 64) palette[i] = m[1].slice(2).toUpperCase(); });
  for (const m of xml.matchAll(/<(?:\w+:)?numFmt\b([^>]*)\/?>/g)) { const a = attrsOf(m[1]); if (a.numFmtId != null) S.fmt[+a.numFmtId] = a.formatCode || 'General'; }
  const block = n => { const m = new RegExp(`<(?:\\w+:)?${n}\\b[^>]*>([\\s\\S]*?)</(?:\\w+:)?${n}>`).exec(xml); return m ? m[1] : ''; };
  const fonts = [...block('fonts').matchAll(/<(?:\w+:)?font\b[^>]*?(?:\/>|>([\s\S]*?)<\/(?:\w+:)?font>)/g)].map(m => {
    const s = m[1] || '', on = n => { const x = new RegExp(`<(?:\\w+:)?${n}\\b([^>]*)/?>`).exec(s); if (!x) return false; const v = attrsOf(x[1]).val; return v == null || !/^(0|false|none)$/i.test(v); };
    const c = /<(?:\w+:)?color\b([^>]*)\/?>/.exec(s);
    return { b: on('b'), i: on('i'), u: on('u'), st: on('strike'), color: c ? colorOf(attrsOf(c[1]), theme, palette) : null };
  });
  const fills = [...block('fills').matchAll(/<(?:\w+:)?fill\b[^>]*?(?:\/>|>([\s\S]*?)<\/(?:\w+:)?fill>)/g)].map(m => {
    const s = m[1] || '', p = /<(?:\w+:)?patternFill\b([^>]*)(?:\/>|>([\s\S]*?)<\/(?:\w+:)?patternFill>)/.exec(s);
    if (p) { const pa = attrsOf(p[1]); if (!pa.patternType || pa.patternType === 'none') return null; const fg = /<(?:\w+:)?fgColor\b([^>]*)\/?>/.exec(p[2] || ''); return fg ? colorOf(attrsOf(fg[1]), theme, palette) : null; }
    const g = /<(?:\w+:)?stop\b[^>]*>\s*<(?:\w+:)?color\b([^>]*)\/?>/.exec(s);   /* a gradient: its first colour */
    return g ? colorOf(attrsOf(g[1]), theme, palette) : null;
  });
  for (const m of block('cellXfs').matchAll(/<(?:\w+:)?xf\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:\w+:)?xf>)/g)) {
    const a = attrsOf(m[1]), al = /<(?:\w+:)?alignment\b([^>]*)\/?>/.exec(m[2] || ''), aa = al ? attrsOf(al[1]) : {};
    const f = fonts[+a.fontId || 0] || {}, fill = fills[+a.fillId || 0] || null, id = +a.numFmtId || 0;
    const h = aa.horizontal, st = { fmt: S.fmt[id] ?? builtinFmt(id), b: f.b, i: f.i, u: f.u, st: f.st, color: f.color, fill, al: h === 'center' || h === 'centerContinuous' ? 'center' : h === 'right' ? 'right' : h === 'left' ? 'left' : h === 'justify' ? 'justify' : '', wrap: aa.wrapText === '1' || aa.wrapText === 'true' };
    st.css = cssOf(st);
    S.xf.push(st);
  }
  return S;
}
/* a shared formula's text moved to another cell: its relative references shift by the distance */
function shiftFormula(f, dr, dc) {
  if (!dr && !dc) return f;
  let out = '', q = false;
  /* (text in quotes is left alone) */
  const parts = f.split('"');
  for (let k = 0; k < parts.length; k++) {
    if (k % 2) { out += `"${parts[k]}"`; continue; }
    out += parts[k].replace(/(^|[^A-Za-z0-9_.$!'])(\$?)([A-Z]{1,3})(\$?)(\d{1,7})(?![\d(A-Za-z_])/g, (m, pre, ca, col, ra, row) => {
      const c = ca ? colNum(col) : colNum(col) + dc, r = ra ? +row : +row + dr;
      if (c < 0 || r < 1) return `${pre}#REF!`;
      return `${pre}${ca}${colName(c)}${ra}${r}`;
    });
  }
  void q;
  return out;
}
/* one worksheet's XML -> its cells. Scanned with regular expressions over the text (a sheet of a million cells as a
   tree would take gigabytes); `budget` is how many cells may still be read */
function readSheetXml(xml, sst, S, budget) {
  const sh = { rows: [], nr: 0, nc: 0, merges: [], colW: [], hidden: { c: new Set(), r: new Set() }, formulas: 0, cut: false, cells: 0, links: [] };
  const sd = xml.search(/<(?:\w+:)?sheetData\b/), sdEnd = xml.lastIndexOf('sheetData>');
  const head = sd >= 0 ? xml.slice(0, sd) : xml, tail = sdEnd >= 0 ? xml.slice(sdEnd) : '';
  const fpr = /<(?:\w+:)?sheetFormatPr\b([^>]*)/.exec(head), defW = fpr && +attrsOf(fpr[1]).defaultColWidth || 0;
  sh.defW = defW ? Math.round(defW * 8 + 5) : 80;
  for (const m of head.matchAll(/<(?:\w+:)?col\b([^>]*)\/?>/g)) {
    const a = attrsOf(m[1]), lo = Math.max(1, +a.min || 1) - 1, hi = Math.min(MAX_COL, +a.max || lo + 1) - 1;
    if (hi - lo > 4096) continue;
    for (let c = lo; c <= hi; c++) { if (a.width != null) sh.colW[c] = Math.round(+a.width * 8 + 5); if (a.hidden === '1' || a.hidden === 'true') sh.hidden.c.add(c); }
  }
  for (const m of tail.matchAll(/<(?:\w+:)?mergeCell\b([^>]*)\/?>/g)) { const g = parseRange(attrsOf(m[1]).ref || ''); if (g && sh.merges.length < 100000) sh.merges.push(g); }
  for (const m of tail.matchAll(/<(?:\w+:)?hyperlink\b([^>]*)\/?>/g)) { const a = attrsOf(m[1]); if (sh.links.length < 20000) sh.links.push(a); }
  if (sd < 0) return sh;
  /* the opening tags found by the expression, a cell's end by a search: an expression that looks for the end itself
     tries again to the end of the text from every cell that has none, which took minutes on a damaged sheet. The text
     stops at its last ">", so every tag the expression starts on is found */
  let body = xml.slice(sd, sdEnd >= 0 ? sdEnd : xml.length);
  body = body.slice(0, body.lastIndexOf('>') + 1);
  const shared = new Map(), closeAt = new Map();
  const re = /<(?:(\w+):)?(row|c)\b([^>]*?)(\/?)>/g;
  let m, r = -1, c = -1, row = null;
  while ((m = re.exec(body))) {
    if (m[2] === 'row') {
      const a = fastAttrs(m[3] || ''); r = a.r ? +a.r - 1 : r + 1; c = -1;
      if (!(r >= 0 && r < MAX_ROW)) { r = Math.max(0, Math.min(MAX_ROW - 1, r || 0)); }
      row = null;
      if (a.hidden === '1' || a.hidden === 'true') sh.hidden.r.add(r);
      continue;
    }
    let inner = '';
    if (!m[4]) {
      /* where the next "</c>" is, kept: a cell with none (or a text without any) is not searched again */
      const tag = m[1] ? `</${m[1]}:c>` : '</c>'; let at = closeAt.get(tag);
      if (at === undefined || (at >= 0 && at < re.lastIndex)) { at = body.indexOf(tag, re.lastIndex); closeAt.set(tag, at); }
      if (at >= 0) { inner = body.slice(re.lastIndex, at); re.lastIndex = at + tag.length; }
    }
    const a = fastAttrs(m[3] || '');
    const p = a.r ? parseRef(a.r) : null;
    if (p) { if (p[0] !== r) { r = p[0]; row = null; } c = p[1]; } else { c++; if (r < 0) r = 0; }
    if (c >= MAX_COL) continue;
    /* the value: <v>…</v> found directly in the usual case, a prefixed tag by the expression */
    let vText = null;
    if (inner) {
      const vi = inner.indexOf('<v>');
      if (vi >= 0) { const ve = inner.indexOf('</v>', vi); vText = ve >= 0 ? inner.slice(vi + 3, ve) : null; }
      else if (inner.indexOf(':v>') >= 0) { const vm = /<(?:\w+:)?v>([\s\S]*?)<\/(?:\w+:)?v>/.exec(inner); vText = vm ? vm[1] : null; }
    }
    const fm = inner && (inner.indexOf('<f') >= 0 || inner.indexOf(':f') >= 0) ? /<(?:\w+:)?f\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:\w+:)?f>)/.exec(inner) : null;
    let v = vText != null ? unx(vText) : null, type = a.t || 'n', f = null;
    if (fm) {
      const fa = attrsOf(fm[1]);
      f = fm[2] != null ? unxo(unx(fm[2])) : '';
      if (fa.t === 'shared' && fa.si != null) {
        if (f) shared.set(fa.si, { f, r, c });
        else { const base = shared.get(fa.si); f = base ? shiftFormula(base.f, r - base.r, c - base.c) : ''; }
      }
      if (!f && fa.t === 'array' && fm[2]) f = `{${f}}`;
    }
    if (type === 'inlineStr') { const is = /<(?:\w+:)?is>([\s\S]*?)<\/(?:\w+:)?is>/.exec(inner); v = is ? siText(is[1]) : ''; type = 's'; }
    else if (type === 's') { v = v == null ? '' : sst[+v] ?? ''; }
    else if (type === 'str') { v = v == null ? '' : unxo(v); type = 's'; }
    else if (type === 'b') { v = v == null ? null : v === '1' || v === 'true'; }
    else if (type === 'e') { v = v ?? '#N/A'; }
    else if (type === 'd') { const ms = v ? Date.parse(v) : NaN; v = isNaN(ms) ? v : (ms - Date.UTC(1899, 11, 30)) / DAY; type = 'd'; }
    else { v = v == null || v === '' ? null : +v; if (v != null && !isFinite(v)) v = null; type = 'n'; }
    const s = a.s ? +a.s || 0 : 0;
    if (v == null && !f && !s) continue;
    if (v == null && !f) { /* a formatted empty cell: kept only for a fill (it draws a coloured block) */ const st = S.xf[s]; if (!st || !st.fill) continue; }
    if (sh.cells >= budget) { sh.cut = true; break; }
    if (!row) row = sh.rows[r] || (sh.rows[r] = []);
    const cell = { v, t: type, s };
    if (f) { cell.f = f; sh.formulas++; }
    row[c] = cell; sh.cells++;
    if (r + 1 > sh.nr) sh.nr = r + 1;
    if (c + 1 > sh.nc) sh.nc = c + 1;
  }
  for (const g of sh.merges) { if (g[2] + 1 > sh.nr && g[0] < sh.nr) sh.nr = Math.min(MAX_ROW, g[2] + 1); if (g[3] + 1 > sh.nc && g[1] < sh.nc) sh.nc = Math.min(MAX_COL, g[3] + 1); }
  return sh;
}
async function openXlsx(buf) {
  const z = buf && buf.read ? buf : await R.zip.open(buf);
  const text = async p => { const d = await z.read(p); return d ? R.oxml.decodeXml(d) : null; };
  const pkg = relsMap(await text('_rels/.rels'));
  const mainRel = [...pkg.values()].find(x => /\/officeDocument$/.test(x.type));
  const main = mainRel ? mainRel.target.replace(/^\//, '') : 'xl/workbook.xml', dir = main.includes('/') ? main.slice(0, main.lastIndexOf('/') + 1) : '';
  const wbXml = await text(main);
  if (!wbXml) { if (z.files.has('xl/workbook.bin')) throw new Error('xlsb'); throw new Error('bad_xlsx'); }
  const rels = relsMap(await text(`${dir}_rels/${main.slice(dir.length)}.rels`));
  const relOf = type => [...rels.values()].find(x => x.type.endsWith(type));
  const sstRel = relOf('/sharedStrings'), stRel = relOf('/styles'), thRel = relOf('/theme');
  const sst = sharedStrings(sstRel ? await text(joinPath(dir, sstRel.target)) : null);
  const theme = themeColors(thRel ? await text(joinPath(dir, thRel.target)) : null);
  const S = stylesOf(stRel ? await text(joinPath(dir, stRel.target)) : null, theme);
  const pr = /<(?:\w+:)?workbookPr\b([^>]*)/.exec(wbXml), d1904 = !!(pr && /date1904\s*=\s*["'](1|true)["']/.test(pr[1]));
  const sheets = [];
  let budget = MAX_CELLS;
  for (const m of wbXml.matchAll(/<(?:\w+:)?sheet\b([^>]*)\/?>/g)) {
    const a = attrsOf(m[1]), rel = rels.get(a['r:id'] || a.id);
    const sh = { name: a.name || t('Sheet {n}', { n: sheets.length + 1 }), state: a.state || 'visible' };
    if (!rel || /chartsheet|dialogsheet/.test(rel.type)) { Object.assign(sh, { rows: [], nr: 0, nc: 0, merges: [], colW: [], hidden: { c: new Set(), r: new Set() }, formulas: 0, cells: 0, chart: true }); sheets.push(sh); continue; }
    const path = joinPath(dir, rel.target);
    const xml = await text(path);
    Object.assign(sh, xml ? readSheetXml(xml, sst, S, budget) : { rows: [], nr: 0, nc: 0, merges: [], colW: [], hidden: { c: new Set(), r: new Set() }, formulas: 0, cells: 0 });
    budget -= sh.cells;
    /* links: to the web (the file's relationships) or to a place in the workbook */
    if (sh.links && sh.links.length && xml) {
      const srels = relsMap(await text(path.replace(/([^/]+)$/, '_rels/$1.rels')));
      sh.href = new Map();
      for (const l of sh.links) { const g = parseRange(l.ref || ''); if (!g) continue; const rr = l['r:id'] ? srels.get(l['r:id']) : null; const u = rr && rr.ext ? rr.target : null; if (u && /^(https?:|mailto:)/i.test(u)) sh.href.set(`${g[0]},${g[1]}`, u); }
    }
    delete sh.links;
    sheets.push(sh);
  }
  if (!sheets.length) throw new Error('bad_xlsx');
  return { kind: 'xlsx', sheets, xf: S.xf, d1904, cut: budget <= 0 };
}

/* ================= OpenDocument spreadsheets (.ods; .fods is the same XML in one file) ================= */
const lenPx = s => { const m = /^([\d.]+)\s*(cm|mm|in|pt|pc|px)?$/.exec(String(s || '').trim()); if (!m) return 0; const v = +m[1]; return Math.round(v * ({ cm: 37.8, mm: 3.78, in: 96, pt: 4 / 3, pc: 16, px: 1 }[m[2] || 'px'])); };
/* OpenFormula's references written the spreadsheet way: [.A1] -> A1, [Sheet2.A1:.B4] -> Sheet2!A1:B4 */
const odsFormula = f => String(f).replace(/^(?:of|oooc|msoxl):/, '').replace(/\[\$?([^\].]*)\.(\$?[A-Z]+\$?\d+)(?::\$?([^\].]*)\.(\$?[A-Z]+\$?\d+))?\]/g, (m, s1, a, s2, b) => `${s1 ? `${s1.replace(/^'|'$/g, '')}!` : ''}${a}${b ? `:${b}` : ''}`);
function odsText(el) {
  const X = R.oxml; let s = '';
  const walk = e => {
    for (const x of e.c) {
      if (typeof x === 'string') { s += x; continue; }
      const n = X.ln(x);
      if (n === 's') s += ' '.repeat(Math.min(1000, +X.attr(x, 'c') || 1));
      else if (n === 'tab') s += '\t';
      else if (n === 'line-break') s += '\n';
      else if (n === 'annotation' || n === 'note') continue;
      else walk(x);
    }
  };
  walk(el);
  return s;
}
function odsStyles(doc) {
  const X = R.oxml, map = new Map(), colW = new Map();
  for (const st of X.all(doc, 'style')) {
    const name = X.attr(st, 'name'), fam = X.attr(st, 'family'); if (!name) continue;
    if (fam === 'table-column') { const p = X.kid(st, 'table-column-properties'); const w = p && lenPx(X.attr(p, 'column-width')); if (w) colW.set(name, w); continue; }
    if (fam !== 'table-cell') continue;
    const cp = X.kid(st, 'table-cell-properties'), tp = X.kid(st, 'text-properties'), pp = X.kid(st, 'paragraph-properties');
    const bg = cp && X.attr(cp, 'background-color'), fc = tp && X.attr(tp, 'color'), ta = pp && X.attr(pp, 'text-align');
    const o = { b: tp && /^(bold|[6-9]00)$/.test(X.attr(tp, 'font-weight') || ''), i: tp && X.attr(tp, 'font-style') === 'italic', u: tp && /solid|double|dotted|dash|wave/.test(X.attr(tp, 'text-underline-style') || ''), st: tp && /solid|double/.test(X.attr(tp, 'text-line-through-style') || ''),
      fill: bg && /^#[0-9a-f]{6}$/i.test(bg) ? bg.slice(1).toUpperCase() : null, color: fc && /^#[0-9a-f]{6}$/i.test(fc) ? fc.slice(1).toUpperCase() : null,
      al: ta === 'center' ? 'center' : ta === 'end' || ta === 'right' ? 'right' : ta === 'start' || ta === 'left' ? 'left' : ta === 'justify' ? 'justify' : '' };
    o.css = cssOf(o);
    map.set(name, o);
  }
  return { map, colW };
}
function openOdsXml(xml) {
  const X = R.oxml;
  let doc; try { doc = X.parse(xml); } catch (e) { if (e.message === 'too_big') throw new Error('too_big_sheet'); throw e; }
  const sp = X.find(doc, 'spreadsheet');
  if (!sp) throw new Error('bad_ods');
  const { map, colW } = odsStyles(doc);
  const xf = [], xfOf = new Map(), styleIdx = name => { if (!name || !map.has(name)) return 0; if (!xfOf.has(name)) { xfOf.set(name, xf.length); xf.push(map.get(name)); } return xfOf.get(name); };
  xf.push({ css: '' });
  const sheets = [];
  let budget = MAX_CELLS;
  for (const tb of X.kids(sp, 'table')) {
    const sh = { name: X.attr(tb, 'name') || t('Sheet {n}', { n: sheets.length + 1 }), state: 'visible', rows: [], nr: 0, nc: 0, merges: [], colW: [], hidden: { c: new Set(), r: new Set() }, formulas: 0, cells: 0, cut: false, ods: true };
    /* columns (with their repeats; a sheet's last column often repeats to the edge) */
    let ci = 0;
    const colsOf = el => { for (const x of X.kids(el)) { const n = X.ln(x); if (n === 'table-column') { const rep = Math.max(1, +X.attr(x, 'number-columns-repeated') || 1), w = colW.get(X.attr(x, 'style-name')); for (let k = 0; k < rep && ci < MAX_COL; k++, ci++) { if (k > 256 && !w) { ci += rep - k; break; } if (w) sh.colW[ci] = w; if (X.attr(x, 'visibility') === 'collapse') sh.hidden.c.add(ci); } } else if (/^table-(header-)?columns$|^table-column-group$/.test(n)) colsOf(x); } };
    colsOf(tb);
    let r = 0;
    const rowsOf = el => {
      for (const x of X.kids(el)) {
        if (sh.cut) return;
        const n = X.ln(x);
        if (/^table-(header-)?rows$|^table-row-group$/.test(n)) { rowsOf(x); continue; }
        if (n !== 'table-row') continue;
        const rep = Math.max(1, Math.min(MAX_ROW, +X.attr(x, 'number-rows-repeated') || 1));
        const cells = []; let c = 0;
        for (const ce of X.kids(x)) {
          const cn = X.ln(ce); if (cn !== 'table-cell' && cn !== 'covered-table-cell') continue;
          const crep = Math.max(1, Math.min(MAX_COL, +X.attr(ce, 'number-columns-repeated') || 1));
          const ps = X.kids(ce).filter(p => X.ln(p) === 'p' || X.ln(p) === 'h');
          const type = X.attr(ce, 'value-type'), f = X.attr(ce, 'formula'), sname = X.attr(ce, 'style-name');
          const shown = ps.map(odsText).join('\n');
          let v = null, tp = 's';
          if (type === 'float' || type === 'percentage' || type === 'currency') { v = +X.attr(ce, 'value'); tp = 'n'; if (!isFinite(v)) v = null; }
          else if (type === 'boolean') { v = X.attr(ce, 'boolean-value') === 'true'; tp = 'b'; }
          else if (type === 'date') { const ms = Date.parse(X.attr(ce, 'date-value') || ''); v = isNaN(ms) ? null : (ms - Date.UTC(1899, 11, 30)) / DAY; tp = 'd'; }
          else if (type === 'time') { const tm = /^-?PT(?:(\d+)H)?(?:(\d+)M)?(?:([\d.]+)S)?$/.exec(X.attr(ce, 'time-value') || ''); v = tm ? ((+tm[1] || 0) * 3600 + (+tm[2] || 0) * 60 + (+tm[3] || 0)) / 86400 : null; tp = 'd'; }
          else if (shown) v = shown;
          const cs = +X.attr(ce, 'number-columns-spanned') || 1, rs = +X.attr(ce, 'number-rows-spanned') || 1;
          const s = styleIdx(sname);
          const empty = v == null && !shown && !f && !(s && xf[s].fill);
          if (!empty && cn === 'table-cell') {
            const one = { v: v ?? shown, t: v == null ? 's' : tp, s, x: shown };
            if (f) one.f = odsFormula(f);
            for (let k = 0; k < Math.min(crep, 1024) && c + k < MAX_COL; k++) cells.push([c + k, one]);
            if ((cs > 1 || rs > 1) && sh.merges.length < 100000) sh.merges.push([r, c, Math.min(MAX_ROW - 1, r + rs - 1), Math.min(MAX_COL - 1, c + cs - 1)]);
          }
          c += crep;
        }
        if (X.attr(x, 'visibility') === 'collapse') sh.hidden.r.add(r);
        if (cells.length) {
          /* a row repeated with content (rare): written out, at most 1000 times */
          for (let k = 0; k < Math.min(rep, 1000, MAX_ROW - r); k++) {
            if (sh.cells + cells.length > budget) { sh.cut = true; break; }
            const row = sh.rows[r + k] = [];
            for (const [cc, one] of cells) { row[cc] = k ? { ...one } : one; if (one.f && !k) sh.formulas++; sh.nc = Math.max(sh.nc, cc + 1); }
            sh.cells += cells.length; sh.nr = Math.max(sh.nr, r + k + 1);
          }
        }
        r += rep; if (r >= MAX_ROW) return;
      }
    };
    rowsOf(tb);
    for (const g of sh.merges) { if (g[2] + 1 > sh.nr) sh.nr = g[2] + 1; if (g[3] + 1 > sh.nc) sh.nc = g[3] + 1; }
    budget -= sh.cells;
    sheets.push(sh);
  }
  if (!sheets.length) throw new Error('bad_ods');
  return { kind: 'ods', sheets, xf, d1904: false, cut: budget <= 0 };
}
async function openOds(buf) {
  const z = buf && buf.read ? buf : await R.zip.open(buf);
  const d = await z.read('content.xml'); if (!d) throw new Error('bad_ods');
  return openOdsXml(R.oxml.decodeXml(d));
}

/* ================= the old Excel (.xls): BIFF8 (Excel 97 to 2003) and BIFF5 (Excel 5/95) ================= */
const XLS_ERR = { 0: '#NULL!', 7: '#DIV/0!', 15: '#VALUE!', 23: '#REF!', 29: '#NAME?', 36: '#NUM!', 42: '#N/A', 43: '#GETTING_DATA' };
const CP = { 874: 'windows-874', 932: 'shift_jis', 936: 'gbk', 949: 'euc-kr', 950: 'big5', 1250: 'windows-1250', 1251: 'windows-1251', 1252: 'windows-1252', 1253: 'windows-1253', 1254: 'windows-1254', 1255: 'windows-1255', 1256: 'windows-1256', 1257: 'windows-1257', 1258: 'windows-1258', 10000: 'macintosh', 65001: 'utf-8' };
function rk(x) {
  const div = x & 1, int = x & 2;
  let v;
  if (int) v = x >> 2;
  else { const b = new DataView(new ArrayBuffer(8)); b.setUint32(4, x & 0xFFFFFFFC, true); b.setUint32(0, 0, true); v = b.getFloat64(0, true); }
  return div ? v / 100 : v;
}
function openXls(buf) {
  const C = R.cfb.open(buf);
  const ent = C.find('Workbook') || C.find('Book');
  if (!ent) { if (C.find('EncryptedPackage')) throw new Error('locked'); throw new Error('bad_xls'); }
  const W = C.read(ent), dv = new DataView(W.buffer, W.byteOffset, W.byteLength);
  let dec = new TextDecoder('windows-1252');
  /* (a record that says it runs past the stream's end is cut there: the cells before it are still read) */
  const recAt = p => (p + 4 <= W.length ? { type: dv.getUint16(p, true), len: Math.min(dv.getUint16(p + 2, true), W.length - p - 4), at: p + 4 } : null);
  /* the BOF record says which BIFF: 0x0600 is BIFF8 */
  const bof = recAt(0);
  if (!bof || (bof.type & 0xFF) !== 0x09) throw new Error('bad_xls');
  const biff8 = bof.len >= 2 && dv.getUint16(4, true) === 0x0600;
  /* a string in BIFF8: its characters as 8-bit (high bytes all zero) or UTF-16, by a flag */
  const u16s = (p, n) => { let s = ''; for (let i = 0; i < n && p + i * 2 + 1 < W.length; i++) s += String.fromCharCode(dv.getUint16(p + i * 2, true)); return s; };
  const b8s = (p, n) => dec.decode(W.subarray(p, Math.min(W.length, p + n)));
  const lat = (p, n) => { let s = ''; for (let i = 0; i < n && p + i < W.length; i++) s += String.fromCharCode(W[p + i]); return s; };
  /* XLUnicodeString (16-bit length) and ShortXLUnicodeString (8-bit length) */
  const ustr = (p, lenBytes) => {
    const n = lenBytes === 1 ? W[p] : dv.getUint16(p, true); p += lenBytes;
    if (!biff8) return { s: b8s(p, n), end: p + n };
    const fl = W[p++], wide = fl & 1, rich = fl & 8 ? dv.getUint16(p, true) : 0; if (fl & 8) p += 2; const ext = fl & 4 ? dv.getUint32(p, true) : 0; if (fl & 4) p += 4;
    const s = wide ? u16s(p, n) : lat(p, n); p += wide ? n * 2 : n;
    return { s, end: p + rich * 4 + ext };
  };
  const recs = [];
  for (let p = 0; p + 4 <= W.length && recs.length < 5e6;) { const r = recAt(p); if (!r) break; recs.push(r); p = r.at + r.len; }
  const fmts = {}, xfs = [], fonts = [], sheetsMeta = [], palette = INDEXED.slice();
  let sst = [], d1904 = false;
  /* the global records, up to the first EOF */
  let i = 1;
  for (; i < recs.length; i++) {
    const { type, len, at } = recs[i];
    if (type === 0x000A) break;
    if (type === 0x002F) throw new Error('locked');
    if (type === 0x0042 && len >= 2) { const cp = dv.getUint16(at, true); if (CP[cp]) { try { dec = new TextDecoder(CP[cp]); } catch { /* keep 1252 */ } } }
    else if (type === 0x0022 && len >= 2) d1904 = dv.getUint16(at, true) === 1;
    else if ((type === 0x041E || type === 0x001E) && len >= 3) {
      if (biff8) { const id = dv.getUint16(at, true); fmts[id] = ustr(at + 2, 2).s; }
      else if (type === 0x041E) { const id = dv.getUint16(at, true); fmts[id] = b8s(at + 3, W[at + 2]); }
      else fmts[Object.keys(fmts).length + 164] = b8s(at + 1, W[at]);
    }
    else if (type === 0x0031 && len >= 14) { const g = dv.getUint16(at + 2, true), icv = dv.getUint16(at + 4, true), bls = dv.getUint16(at + 6, true), uls = W[at + 10]; fonts.push({ i: !!(g & 2), st: !!(g & 8), b: bls >= 700, u: uls > 0, icv }); }
    else if (type === 0x0092 && len >= 2) { const n = dv.getUint16(at, true); for (let k = 0; k < n && k < 56 && at + 2 + k * 4 + 3 <= W.length; k++) palette[8 + k] = [W[at + 2 + k * 4], W[at + 3 + k * 4], W[at + 4 + k * 4]].map(x => x.toString(16).padStart(2, '0')).join('').toUpperCase(); }
    else if (type === 0x00E0 && len >= 16) {
      const ifnt = dv.getUint16(at, true), ifmt = dv.getUint16(at + 2, true);
      let al = 0, fls = 0, fore = 64;
      if (biff8 && len >= 20) { al = W[at + 6] & 7; fls = (dv.getUint32(at + 14, true) >>> 26) & 63; fore = dv.getUint16(at + 18, true) & 0x7F; }
      else if (!biff8) { al = W[at + 6] & 7; const bg = dv.getUint32(at + 8, true); fore = bg & 0x7F; fls = (bg >>> 16) & 63; }
      xfs.push({ ifnt, ifmt, al, fls, fore });
    }
    else if (type === 0x0085 && len >= 7) {
      const pos = dv.getUint32(at, true), hs = W[at + 4] & 3, dt = W[at + 5];
      const name = biff8 ? ustr(at + 6, 1).s : b8s(at + 7, W[at + 6]);
      sheetsMeta.push({ pos, state: hs === 1 ? 'hidden' : hs === 2 ? 'veryHidden' : 'visible', chart: dt === 2 || dt === 1 || dt === 6, name });
    }
    else if (type === 0x00FC && biff8) {
      /* the shared strings, carried on over CONTINUE records: a string cut between two records starts again with its
         flag byte (whether the rest is 8 or 16 bits) */
      const segs = [[at, at + len]];
      for (let k = i + 1; k < recs.length && recs[k].type === 0x003C; k++) segs.push([recs[k].at, recs[k].at + recs[k].len]);
      sst = readSst(segs);
    }
  }
  const pal = k => (k >= 8 && k < 64 ? hex6(palette[k]) : k < 8 ? hex6(palette[k]) : null);
  const xf = xfs.map(x => {
    const f = fonts[x.ifnt >= 4 ? x.ifnt - 1 : x.ifnt] || {};
    const st = { fmt: fmts[x.ifmt] ?? builtinFmt(x.ifmt), b: f.b, i: f.i, u: f.u, st: f.st, color: f.icv != null && f.icv < 64 ? pal(f.icv) : null, fill: x.fls === 1 && x.fore < 64 ? pal(x.fore) : null, al: x.al === 2 ? 'center' : x.al === 3 ? 'right' : x.al === 1 ? 'left' : x.al === 5 ? 'justify' : '' };
    st.css = cssOf(st);
    return st;
  });
  function readSst(segs) {
    const out = []; let si = 0, p = segs[0][0];
    const segEnd = () => segs[si][1];
    const next = () => { si++; if (si >= segs.length) return false; p = segs[si][0]; return true; };
    const need = n => { while (p + n > segEnd()) { if (p < segEnd()) return false; if (!next()) return false; } return true; };
    if (!need(8)) return out;
    const total = Math.min(dv.getUint32(p + 4, true), 4e6); p += 8;
    for (let k = 0; k < total; k++) {
      if (p >= segEnd() && !next()) break;
      if (!need(3)) break;
      const n = dv.getUint16(p, true); let fl = W[p + 2]; p += 3;
      const rich = fl & 8 ? (need(2) ? dv.getUint16(p, true) : 0) : 0; if (fl & 8) p += 2;
      const ext = fl & 4 ? (need(4) ? dv.getUint32(p, true) : 0) : 0; if (fl & 4) p += 4;
      let s = '', left = n;
      while (left > 0) {
        if (p >= segEnd()) { if (!next()) break; fl = W[p++]; }
        const wide = fl & 1, room = Math.floor((segEnd() - p) / (wide ? 2 : 1)), take = Math.min(left, room);
        if (take <= 0) { if (!next()) break; fl = W[p++]; continue; }
        s += wide ? u16s(p, take) : lat(p, take); p += take * (wide ? 2 : 1); left -= take;
      }
      out.push(s);
      /* the formatting runs and the phonetic block: skipped, across records if they must */
      let skip = rich * 4 + ext;
      while (skip > 0) { const room = segEnd() - p; if (room >= skip) { p += skip; skip = 0; } else { skip -= Math.max(0, room); if (!next()) break; } }
    }
    return out;
  }
  /* each sheet: from its BOF to its EOF */
  const byPos = new Map(recs.map((r, k) => [r.at - 4, k]));
  const sheets = [];
  let budget = MAX_CELLS;
  for (const meta of sheetsMeta) {
    const sh = { name: meta.name || t('Sheet {n}', { n: sheets.length + 1 }), state: meta.state, rows: [], nr: 0, nc: 0, merges: [], colW: [], hidden: { c: new Set(), r: new Set() }, formulas: 0, cells: 0, cut: false, defW: 80 };
    sheets.push(sh);
    if (meta.chart) { sh.chart = true; continue; }
    let k = byPos.get(meta.pos); if (k == null) continue;
    const put = (r, c, cell) => {
      if (r >= MAX_ROW || c >= MAX_COL) return;
      if (sh.cells >= budget) { sh.cut = true; return; }
      (sh.rows[r] || (sh.rows[r] = []))[c] = cell; sh.cells++;
      if (r + 1 > sh.nr) sh.nr = r + 1; if (c + 1 > sh.nc) sh.nc = c + 1;
    };
    let pendingStr = null, depth = 0;
    for (k++; k < recs.length; k++) {
      const { type, len, at } = recs[k];
      /* a chart drawn on the sheet is a substream of its own, from its BOF to its EOF: skipped */
      if (type === 0x0809 || type === 0x0409 || type === 0x0209 || type === 0x0009) { depth++; continue; }
      if (type === 0x000A) { if (depth) { depth--; continue; } break; }
      if (depth) continue;
      if (sh.cut) continue;
      if (len < 4 && type !== 0x0207) continue;
      const r = dv.getUint16(at, true), c = dv.getUint16(at + 2, true), x = len >= 6 ? dv.getUint16(at + 4, true) : 0;
      switch (type) {
        case 0x00FD: if (len >= 10) put(r, c, { v: sst[dv.getUint32(at + 6, true)] ?? '', t: 's', s: x }); break;
        case 0x0203: if (len >= 14) put(r, c, { v: dv.getFloat64(at + 6, true), t: 'n', s: x }); break;
        case 0x027E: if (len >= 10) put(r, c, { v: rk(dv.getInt32(at + 6, true)), t: 'n', s: x }); break;
        case 0x00BD: { const last = dv.getUint16(at + len - 2, true); for (let cc = c, p = at + 4; cc <= last && p + 6 <= at + len - 2; cc++, p += 6) put(r, cc, { v: rk(dv.getInt32(p + 2, true)), t: 'n', s: dv.getUint16(p, true) }); break; }
        case 0x0204: case 0x00D6: if (len >= 8) put(r, c, { v: biff8 ? ustr(at + 6, 2).s : b8s(at + 8, dv.getUint16(at + 6, true)), t: 's', s: x }); break;
        case 0x0205: if (len >= 8) { const e = W[at + 7]; put(r, c, e ? { v: XLS_ERR[W[at + 6]] || '#N/A', t: 'e', s: x } : { v: !!W[at + 6], t: 'b', s: x }); } break;
        case 0x0006: {
          if (len < 20) break;
          const cell = { t: 'n', s: x, f: '' }; sh.formulas++;
          if (dv.getUint16(at + 12, true) === 0xFFFF) {
            const kind = W[at + 6];
            if (kind === 0) { cell.t = 's'; cell.v = ''; pendingStr = cell; }
            else if (kind === 1) { cell.t = 'b'; cell.v = !!W[at + 8]; }
            else if (kind === 2) { cell.t = 'e'; cell.v = XLS_ERR[W[at + 8]] || '#N/A'; }
            else { cell.t = 's'; cell.v = ''; }
          } else cell.v = dv.getFloat64(at + 6, true);
          put(r, c, cell); break;
        }
        case 0x0207: if (pendingStr) { pendingStr.v = biff8 ? ustr(at, 2).s : b8s(at + 2, dv.getUint16(at, true)); pendingStr = null; } break;
        case 0x00E5: { const n = dv.getUint16(at, true); for (let j = 0; j < n && at + 2 + j * 8 + 8 <= at + len && sh.merges.length < 100000; j++) { const p = at + 2 + j * 8; sh.merges.push([dv.getUint16(p, true), dv.getUint16(p + 4, true), dv.getUint16(p + 2, true), dv.getUint16(p + 6, true)]); } break; }
        case 0x007D: if (len >= 10) { const lo = r, hi = Math.min(MAX_COL - 1, c), w = x, hid = dv.getUint16(at + 8, true) & 1; if (hi - lo < 4096) for (let cc = lo; cc <= hi; cc++) { sh.colW[cc] = Math.round(w / 256 * 8 + 5); if (hid) sh.hidden.c.add(cc); } } break;
        case 0x0208: if (len >= 16 && (dv.getUint16(at + 12, true) & 0x20)) sh.hidden.r.add(r); break;
        case 0x0055: if (len >= 2) sh.defW = Math.round(dv.getUint16(at, true) * 8 + 5); break;
        default: break;
      }
    }
    for (const g of sh.merges) { if (g[2] + 1 > sh.nr && g[0] < sh.nr) sh.nr = g[2] + 1; if (g[3] + 1 > sh.nc && g[1] < sh.nc) sh.nc = g[3] + 1; }
    budget -= sh.cells;
  }
  if (!sheets.length) throw new Error('bad_xls');
  return { kind: 'xls', sheets, xf, d1904, cut: budget <= 0, biff: biff8 ? 8 : 5 };
}

/* ================= opening: by what the bytes are, whatever the name says ================= */
/* what went wrong, said to the reader (the readers' own codes stay for the tests) */
const SAY = { xlsb: () => R.t("This is an Excel binary workbook (.xlsb), which StellarVisor doesn't read yet."), locked: () => R.t("It's password protected."),
  too_big_sheet: () => R.t('A sheet of this workbook is too large to open.') };
async function open(buf, name = '') {
  try { return await openAny(await buf, name); }
  catch (e) {
    const code = e && e.message;
    if (Object.hasOwn(SAY, code)) throw new Error(SAY[code]());
    if (/^(bad_\w+|not_zip|not_cfb|zip64|bad_crc|zip_method)$/.test(code) || (e && e.name === 'RangeError')) throw new Error(R.t("It isn't a valid spreadsheet (it may be damaged)."));
    throw e;
  }
}
async function openAny(buf, name) {
  const b = new Uint8Array(buf instanceof ArrayBuffer ? buf : buf.buffer || buf, buf.byteOffset || 0, buf.byteLength);
  let WB;
  if (R.cfb.isCfb(b)) WB = openXls(b);
  else if (b[0] === 0x50 && b[1] === 0x4B) {
    const z = await R.zip.open(buf instanceof ArrayBuffer ? buf : b);
    WB = z.files.has('content.xml') && !z.files.has('[content_types].xml') ? await openOds(z) : await openXlsx(z);
  } else {
    const head = new TextDecoder('latin1').decode(b.subarray(0, 2048));
    if (/<office:document\b/.test(head) || /\.fods$/i.test(name)) WB = openOdsXml(R.oxml.decodeXml(b));
    else if (/^\s*<\?xml/.test(head) && /urn:schemas-microsoft-com:office:spreadsheet/.test(new TextDecoder('latin1').decode(b.subarray(0, 8192)))) WB = openSpreadsheetMl(R.oxml.decodeXml(b));
    else throw new Error('bad_sheet');
  }
  WB.name = name;
  /* the first sheet shown is the first one that isn't hidden */
  WB.first = Math.max(0, WB.sheets.findIndex(s => s.state === 'visible' && !s.chart));
  return WB;
}
/* Excel 2003's XML spreadsheet (SpreadsheetML, often saved as .xml or .xls): Worksheet > Table > Row > Cell > Data */
function openSpreadsheetMl(xml) {
  const X = R.oxml, doc = X.parse(xml), sheets = [];
  let budget = MAX_CELLS;
  for (const ws of X.all(doc, 'Worksheet')) {
    const sh = { name: X.attr(ws, 'Name') || t('Sheet {n}', { n: sheets.length + 1 }), state: 'visible', rows: [], nr: 0, nc: 0, merges: [], colW: [], hidden: { c: new Set(), r: new Set() }, formulas: 0, cells: 0, cut: false };
    const tb = X.kid(ws, 'Table'); let r = -1;
    for (const row of tb ? X.kids(tb, 'Row') : []) {
      const ri = +X.attr(row, 'Index'); r = ri > 0 ? ri - 1 : r + 1; if (r >= MAX_ROW) break;
      let c = -1;
      for (const ce of X.kids(row, 'Cell')) {
        const ci = +X.attr(ce, 'Index'); c = ci > 0 ? ci - 1 : c + 1; if (c >= MAX_COL) break;
        const data = X.kid(ce, 'Data'), type = data && X.attr(data, 'Type'), txt = data ? X.text(data) : '', f = X.attr(ce, 'Formula');
        let v = txt, tp = 's';
        if (type === 'Number') { v = +txt; tp = 'n'; if (!isFinite(v)) { v = txt; tp = 's'; } }
        else if (type === 'Boolean') { v = txt === '1'; tp = 'b'; }
        else if (type === 'DateTime') { const ms = Date.parse(txt.endsWith('Z') ? txt : `${txt}Z`); if (!isNaN(ms)) { v = (ms - Date.UTC(1899, 11, 30)) / DAY; tp = 'd'; } }
        else if (type === 'Error') tp = 'e';
        const across = +X.attr(ce, 'MergeAcross') || 0, down = +X.attr(ce, 'MergeDown') || 0;
        if ((across > 0 || down > 0) && sh.merges.length < 100000) sh.merges.push([r, c, Math.min(MAX_ROW - 1, r + Math.max(0, down)), Math.min(MAX_COL - 1, c + Math.max(0, across))]);
        if (data || f) {
          if (sh.cells >= budget) { sh.cut = true; break; }
          const cell = { v, t: tp, s: 0 }; if (f) { cell.f = f.replace(/^=/, '='); sh.formulas++; }
          (sh.rows[r] || (sh.rows[r] = []))[c] = cell; sh.cells++; sh.nr = Math.max(sh.nr, r + 1); sh.nc = Math.max(sh.nc, c + 1);
        }
        c += Math.max(0, across);
      }
      if (sh.cut) break;
    }
    budget -= sh.cells; sheets.push(sh);
  }
  if (!sheets.length) throw new Error('bad_sheet');
  return { kind: 'xml', sheets, xf: [{ css: '' }], d1904: false, cut: budget <= 0 };
}

/* ================= what a cell shows ================= */
function cellText(WB, cell) {
  if (!cell) return { s: '' };
  if (cell.x != null && cell.x !== '') return { s: cell.x };   /* OpenDocument writes what it shows */
  const st = WB.xf[cell.s] || null, code = st && st.fmt;
  if (cell.t === 's' || cell.t === 'e') return { s: cell.v == null ? '' : String(cell.v) };
  if (cell.t === 'b') return { s: cell.v == null ? '' : cell.v ? 'TRUE' : 'FALSE' };
  if (cell.v == null) return { s: '' };
  if (cell.t === 'd' && (!code || !isDateFmt(code))) return format(cell.v, cell.v % 1 ? '\u0001DT' : '\u0001D', WB.d1904);
  return format(cell.v, code || 'General', WB.d1904);
}
/* the sheet as CSV: what each cell shows, merged cells once */
function toCsv(WB, sh) {
  const out = [];
  for (let r = 0; r < sh.nr; r++) {
    const row = sh.rows[r] || [], line = [];
    for (let c = 0; c < sh.nc; c++) line.push(cellText(WB, row[c]).s);
    while (line.length && line[line.length - 1] === '') line.pop();
    out.push(line);
  }
  while (out.length && !out[out.length - 1].length) out.pop();
  return R.oxml.csv(out);
}

/* ================= on the sheet: a grid that draws only the rows and columns in view ================= */
const RH = 26, RN_MIN = 52, OVER = 24;
const ICON = n => (R.ic ? R.ic(n) : '');
/* a cell's text, kept once written (a search reads every cell) */
const textOf = (WB, cell) => cell.ts ?? (cell.ts = cellText(WB, cell).s);
/* the rows shown: all but the hidden ones, or those holding the text searched for */
function rowList(WB, sh, q) {
  const out = [];
  if (!q) { for (let r = 0; r < sh.nr; r++) if (!sh.hidden.r.has(r)) out.push(r); return Int32Array.from(out); }
  const needle = q.toLocaleLowerCase();
  for (let r = 0; r < sh.nr; r++) {
    const row = sh.rows[r]; if (!row) continue;
    for (const k in row) { const cell = row[k]; if (cell && textOf(WB, cell).toLocaleLowerCase().includes(needle)) { out.push(r); break; } }
  }
  return Int32Array.from(out);
}
/* merged ranges by their cells: the first cell -> its range, every other cell -> the range */
function mergeIndex(sh) {
  if (sh.mi) return sh.mi;
  const anchor = new Map(), covered = new Map();
  let budget = 2e6;
  for (const g of sh.merges) {
    const [r1, c1, r2, c2] = g; anchor.set(r1 * MAX_COL + c1, g);
    for (let r = r1; r <= r2 && budget > 0; r++) for (let c = c1; c <= c2 && budget > 0; c++, budget--) if (r !== r1 || c !== c1) covered.set(r * MAX_COL + c, g);
  }
  return (sh.mi = { anchor, covered });
}
/* the first index of a sorted list at or after x */
const lower = (a, x) => { let lo = 0, hi = a.length; while (lo < hi) { const m = (lo + hi) >> 1; if (a[m] < x) lo = m + 1; else hi = m; } return lo; };
function render(d, ctx) {
  const WB = d.view, ui = d.ui || (d.ui = { sh: WB.first, sel: null, q: '', at: {} });
  if (ui.off) { ui.off(); ui.off = null; }
  const sh = WB.sheets[ui.sh] || WB.sheets[0];
  const visibleSheets = WB.sheets.filter(s => s.state === 'visible');
  ctx.body.className = 'pages';
  const tabs = WB.sheets.map((s, i) => s.state === 'veryHidden' ? '' : `<button role="tab" class="wb-tab${i === ui.sh ? ' on' : ''}${s.state === 'hidden' ? ' hid' : ''}" data-wbsh="${i}" aria-selected="${i === ui.sh}" tabindex="${i === ui.sh ? 0 : -1}" title="${esc(s.name)}${s.state === 'hidden' ? ` · ${esc(t('Hidden sheet'))}` : ''}"><span>${esc(s.name)}</span></button>`).join('');
  const notes = [];
  if (WB.cut) notes.push(t('This workbook is very large: only its first {n} cells were read.', { n: R.num ? R.num(MAX_CELLS) : MAX_CELLS }));
  if (sh.state !== 'visible') notes.push(t('This sheet is hidden in the workbook.'));
  ctx.body.innerHTML = `<div class="pg md-body wide wb-pg">
    <header class="wb-head">
      <div class="wb-row">
        <label class="lg-q wb-q">${ICON('search')}<input type="search" placeholder="${esc(t('Find in this sheet'))}" value="${esc(ui.q)}" spellcheck="false" aria-label="${esc(t('Find in this sheet'))}"></label>
        <span class="wb-count" aria-live="polite"></span><span class="sb-sp"></span>
        <span class="wb-ro">${esc(t('Read only: the values as last saved'))}</span>
        <button class="btn sec sm" data-wbcsv${sh.chart || !sh.cells ? ' disabled' : ''}>${ICON('down')}${esc(t('Save as CSV'))}</button>
      </div>
      <div class="wb-bar" aria-live="polite"><b class="wb-ref">—</b><i class="wb-fx" aria-hidden="true">fx</i><span class="wb-val"></span></div>
    </header>
    ${notes.map(n => `<p class="wb-note">${ICON('shield')}<span>${esc(n)}</span></p>`).join('')}
    <div class="wb-grid" tabindex="0" role="region" aria-label="${esc(sh.name)}">
      ${sh.chart ? `<div class="es es-sm"><b>${esc(t('A chart sheet'))}</b><p>${esc(t('This sheet holds a chart, which StellarVisor doesn’t draw yet. Its data is on the other sheets.'))}</p></div>`
        : !sh.cells ? `<div class="es es-sm"><b>${esc(t('An empty sheet'))}</b><p>${esc(t('This sheet has no cells with values.'))}</p></div>`
        : `<table class="wb-t" aria-rowcount="${sh.nr + 1}" aria-colcount="${Math.min(sh.nc, 4096) + 1}"><colgroup></colgroup><thead></thead><tbody></tbody></table>`}
    </div>
    ${WB.sheets.length > 1 ? `<nav class="wb-tabs" role="tablist" aria-label="${esc(t('Sheets'))}">${tabs}</nav>` : ''}
  </div>`;
  void visibleSheets;
  const root = ctx.body.querySelector('.wb-pg'), grid = root.querySelector('.wb-grid'), table = root.querySelector('.wb-t');
  const bar = root.querySelector('.wb-bar'), count = root.querySelector('.wb-count');
  /* the grid fills the room the reader has, with its own scroll inside */
  const scroller = ctx.body.closest('.md-scroll');
  const size = () => {
    if (!grid.isConnected) return;
    const z = grid.getBoundingClientRect().width / (grid.offsetWidth || 1) || 1;
    const tabsEl = root.querySelector('.wb-tabs'), tabsH = tabsEl ? tabsEl.offsetHeight + 10 : 0;
    let room = 520;
    if (scroller) { const top = grid.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop; room = (scroller.clientHeight - top) / z - tabsH - 34; }
    grid.style.height = `${Math.max(220, Math.floor(room))}px`;
  };
  size();
  const sheetStats = () => [[R.num(WB.sheets.length), WB.sheets.length === 1 ? t('sheet') : t('sheets')], [R.num(sh.nr), sh.nr === 1 ? t('row') : t('rows')], [R.num(sh.nc), sh.nc === 1 ? t('column') : t('columns')], [R.num(sh.formulas), sh.formulas === 1 ? t('formula') : t('formulas')]];
  const switchSheet = i => { if (i === ui.sh || !WB.sheets[i]) return; ui.at[ui.sh] = { top: grid.scrollTop, left: grid.scrollLeft, sel: ui.sel }; ui.sh = i; const back = ui.at[i]; ui.sel = back ? back.sel : null; R.sound && R.sound('tab_switch'); ctx.redraw(); };
  const tabBar = root.querySelector('.wb-tabs');
  if (tabBar) {
    tabBar.addEventListener('click', e => { const b = e.target.closest('[data-wbsh]'); if (b) switchSheet(+b.dataset.wbsh); });
    tabBar.addEventListener('keydown', e => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      const all = [...root.querySelectorAll('[data-wbsh]')], k = all.findIndex(b => b.classList.contains('on')), n = all[Math.max(0, Math.min(all.length - 1, k + (e.key === 'ArrowLeft' ? -1 : 1)))];
      if (n) { e.preventDefault(); switchSheet(+n.dataset.wbsh); requestAnimationFrame(() => ctx.body.querySelector('.wb-tab.on')?.focus()); }
    });
    tabBar.querySelector('.wb-tab.on')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
  root.querySelector('[data-wbcsv]')?.addEventListener('click', () => { const stem = (d.name || 'sheet').replace(/\.[^.]+$/, ''); ctx.save(new TextEncoder().encode(toCsv(WB, sh)), `${stem}${WB.sheets.length > 1 ? ` - ${sh.name.replace(/[\\/:*?"<>|]/g, '_')}` : ''}.csv`, { name: 'CSV', extensions: ['csv'] }, 'text/csv'); });
  if (!table) { bar.hidden = true; return { stats: sheetStats(), toc: [] }; }

  /* the columns: their widths and where each starts; hidden ones left out */
  const SHOW_C = Math.min(sh.nc, 4096), RN_W = Math.max(RN_MIN, String(sh.nr).length * 8 + 18);   /* the row numbers fit their longest */
  const cols = []; for (let c = 0; c < SHOW_C; c++) if (!sh.hidden.c.has(c)) cols.push(c);
  const colsL = Int32Array.from(cols), colX = new Float64Array(colsL.length + 1);
  colsL.forEach((c, k) => { colX[k + 1] = colX[k] + Math.max(24, Math.min(900, sh.colW[c] || sh.defW || 80)); });
  let rowsL = rowList(WB, sh, ui.q);
  const MI = mergeIndex(sh), href = sh.href || null;
  const cellAt = (r, c) => { const row = sh.rows[r]; return row ? row[c] : undefined; };
  let cur = null;   /* the window drawn: rows [r0, r1) and columns [c0, c1) of the lists */
  const paint = force => {
    if (!grid.isConnected) return;
    const st = grid.scrollTop, sl = grid.scrollLeft, h = grid.clientHeight || 600, w = grid.clientWidth || 900;
    const n = rowsL.length, vr0 = Math.max(0, Math.floor((st - RH) / RH)), vr1 = Math.min(n, Math.ceil((st + h) / RH));
    const vc0 = Math.max(0, lower(colX, sl - RN_W) - 1), vc1 = Math.min(colsL.length, lower(colX, sl + w) + 1);
    if (!force && cur && vr0 >= cur.r0 && vr1 <= cur.r1 && vc0 >= cur.c0 && vc1 <= cur.c1) return;
    const r0 = Math.max(0, vr0 - OVER), r1 = Math.min(n, vr1 + OVER), c0 = Math.max(0, vc0 - 4), c1 = Math.min(colsL.length, vc1 + 6);
    cur = { r0, r1, c0, c1 };
    const left = colX[c0], right = colX[colsL.length] - colX[c1];
    table.style.width = `${RN_W + colX[colsL.length]}px`;
    table.querySelector('colgroup').innerHTML = `<col style="width:${RN_W}px">${left ? `<col style="width:${left}px">` : ''}${Array.from(colsL.subarray(c0, c1), (c, k) => `<col style="width:${colX[c0 + k + 1] - colX[c0 + k]}px">`).join('')}${right ? `<col style="width:${right}px">` : ''}`;
    const selR = ui.sel ? ui.sel[0] : -1, selC = ui.sel ? ui.sel[1] : -1;
    table.querySelector('thead').innerHTML = `<tr aria-rowindex="1"><th class="wb-rn wb-corner"></th>${left ? '<th class="wb-gap"></th>' : ''}${Array.from(colsL.subarray(c0, c1), c => `<th class="${c === selC ? 'on' : ''}" scope="col">${colName(c)}</th>`).join('')}${right ? '<th class="wb-gap"></th>' : ''}</tr>`;
    const span = (c1 - c0) + 1 + (left ? 1 : 0) + (right ? 1 : 0);
    const merging = !ui.q && sh.merges.length;
    const q = ui.q ? ui.q.toLocaleLowerCase() : '';
    let html = r0 ? `<tr class="wb-sp" aria-hidden="true" style="height:${r0 * RH}px"><td colspan="${span}"></td></tr>` : '';
    for (let k = r0; k < r1; k++) {
      const r = rowsL[k];
      html += `<tr data-r="${r}" aria-rowindex="${r + 2}"><th class="wb-rn${r === selR ? ' on' : ''}" scope="row">${r + 1}</th>${left ? '<td class="wb-gap"></td>' : ''}`;
      for (let j = c0; j < c1; j++) {
        const c = colsL[j];
        let cell = cellAt(r, c), attrs = '', ar = r, ac = c;
        if (merging) {
          const key = r * MAX_COL + c, g = MI.anchor.get(key) || MI.covered.get(key);
          if (g) {
            /* a merged range is drawn by its first cell in view; the rest of it is covered */
            const fr = Math.max(lower(rowsL, g[0]), r0), fc = Math.max(lower(colsL, g[1]), c0);
            if (k !== fr || j !== fc) continue;
            const rs = Math.min(lower(rowsL, g[2] + 1), r1) - fr, cs = Math.min(lower(colsL, g[3] + 1), c1) - fc;
            if (rs > 1) attrs += ` rowspan="${rs}"`;
            if (cs > 1) attrs += ` colspan="${cs}"`;
            ar = g[0]; ac = g[1]; cell = cellAt(ar, ac);
            attrs += ` data-mr="${ar}" data-mc="${ac}"`;
          }
        }
        const on = ar === selR && ac === selC;
        if (!cell) { html += `<td data-c="${c}"${attrs}${on ? ' class="on"' : ''}></td>`; continue; }
        const st = WB.xf[cell.s], tx = cell.ts != null ? { s: cell.ts } : cellText(WB, cell);
        if (cell.ts == null && !tx.color) cell.ts = tx.s;
        const cls = [cell.t === 'n' || cell.t === 'd' ? 'n' : cell.t === 'b' || cell.t === 'e' ? 'b' : '', cell.t === 'e' ? 'err' : '', tx.color ? `fc-${tx.color}` : '', on ? 'on' : '', q && tx.s.toLocaleLowerCase().includes(q) ? 'hit' : ''];
        /* a text spills over the empty cells to its right, as in Excel */
        if (cell.t === 's' && tx.s && !(st && st.al && st.al !== 'left') && !cellAt(r, colsL[j + 1] ?? -1) && !attrs) cls.push('sp');
        const link = href && href.get(`${ar},${ac}`);
        const inner = esc(tx.s), cl = cls.filter(Boolean).join(' ');
        html += `<td data-c="${c}"${attrs}${cl ? ` class="${cl}"` : ''}${st && st.css ? ` style="${st.css}"` : ''}${tx.s.length > 30 || (st && st.wrap) ? ` title="${esc(tx.s.slice(0, 2000))}"` : ''}>${link ? `<a href="${esc(link)}" target="_blank" rel="noopener">${inner}</a>` : inner}</td>`;
      }
      html += `${right ? '<td class="wb-gap"></td>' : ''}</tr>`;
    }
    if (n - r1 > 0) html += `<tr class="wb-sp" aria-hidden="true" style="height:${(n - r1) * RH}px"><td colspan="${span}"></td></tr>`;
    if (!n) html = `<tr><td colspan="${span}" class="wb-none">${esc(t('No row holds “{q}”.', { q: ui.q }))}</td></tr>`;
    table.querySelector('tbody').innerHTML = html;
  };
  /* the chosen cell in the bar above the grid: its address, and its formula or its whole text */
  const showSel = () => {
    const ref = bar.querySelector('.wb-ref'), val = bar.querySelector('.wb-val'), fx = bar.querySelector('.wb-fx');
    if (!ui.sel) { ref.textContent = '—'; val.textContent = ''; fx.classList.remove('lit'); return; }
    const [r, c] = ui.sel, g = sh.merges.length ? MI.anchor.get(r * MAX_COL + c) : null, cell = cellAt(r, c);
    ref.textContent = g ? `${colName(g[1])}${g[0] + 1}:${colName(g[3])}${g[2] + 1}` : `${colName(c)}${r + 1}`;
    fx.classList.toggle('lit', !!(cell && cell.f != null));
    if (cell && cell.f != null) {
      const shown = textOf(WB, cell);
      val.innerHTML = cell.f ? `<code>=${esc(cell.f.replace(/^=/, ''))}</code>${shown !== '' ? `<span class="wb-res">→ ${esc(shown)}</span>` : ''}` : `<span class="wb-res">${esc(t('Calculated by a formula'))}${shown !== '' ? ` → ${esc(shown)}` : ''}</span>`;
    } else val.textContent = cell ? textOf(WB, cell) : '';
  };
  const select = (r, c, scroll) => {
    /* a cell inside a merged range chooses the range's first cell */
    const g = sh.merges.length ? MI.covered.get(r * MAX_COL + c) : null; if (g) { r = g[0]; c = g[1]; }
    ui.sel = [r, c]; showSel();
    if (scroll) {
      const k = lower(rowsL, r), j = lower(colsL, c), top = k * RH, x = colX[j];
      if (top < grid.scrollTop) grid.scrollTop = top; else if (top + RH * 2 > grid.scrollTop + grid.clientHeight) grid.scrollTop = top + RH * 2 - grid.clientHeight;
      if (x < grid.scrollLeft) grid.scrollLeft = x; else if (colX[j + 1] + RN_W > grid.scrollLeft + grid.clientWidth) grid.scrollLeft = colX[j + 1] + RN_W - grid.clientWidth;
    }
    paint(true);
  };
  const setCount = () => { count.textContent = ui.q ? (rowsL.length === 1 ? t('1 row') : t('{n} rows', { n: R.num(rowsL.length) })) : ''; };
  let raf = 0;
  grid.addEventListener('scroll', () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; paint(false); }); }, { passive: true });
  grid.addEventListener('click', e => {
    const td = e.target.closest('td[data-c]'), tr = td && td.closest('tr[data-r]'); if (!td || !tr) return;
    if (e.target.closest('a')) return;
    select(td.dataset.mr ? +td.dataset.mr : +tr.dataset.r, td.dataset.mc ? +td.dataset.mc : +td.dataset.c, false);
  });
  grid.addEventListener('keydown', e => {
    const K = e.key;
    if ((e.ctrlKey || e.metaKey) && (K === 'c' || K === 'C') && ui.sel) { const cell = cellAt(ui.sel[0], ui.sel[1]); if (cell && navigator.clipboard) { navigator.clipboard.writeText(textOf(WB, cell)).catch(() => {}); e.preventDefault(); } return; }
    if (!/^(Arrow(Up|Down|Left|Right)|PageUp|PageDown|Home|End)$/.test(K) || !rowsL.length || !colsL.length) return;
    e.preventDefault();
    let k = ui.sel ? lower(rowsL, ui.sel[0]) : 0, j = ui.sel ? lower(colsL, ui.sel[1]) : 0;
    if (ui.sel) {
      /* past a merged range, not into it again */
      const g = MI.anchor.get(ui.sel[0] * MAX_COL + ui.sel[1]);
      const page = Math.max(1, Math.floor(grid.clientHeight / RH) - 2);
      if (K === 'ArrowDown') k = g ? lower(rowsL, g[2] + 1) : k + 1; else if (K === 'ArrowUp') k--;
      else if (K === 'ArrowRight') j = g ? lower(colsL, g[3] + 1) : j + 1; else if (K === 'ArrowLeft') j--;
      else if (K === 'PageDown') k += page; else if (K === 'PageUp') k -= page;
      else if (K === 'Home') { j = 0; if (e.ctrlKey) k = 0; } else if (K === 'End') { j = colsL.length - 1; if (e.ctrlKey) k = rowsL.length - 1; }
    }
    k = Math.max(0, Math.min(rowsL.length - 1, k)); j = Math.max(0, Math.min(colsL.length - 1, j));
    select(rowsL[k], colsL[j], true);
  });
  const qIn = root.querySelector('.wb-q input'); let qt = 0;
  qIn.addEventListener('input', () => { clearTimeout(qt); qt = setTimeout(() => { if (!root.isConnected) return; ui.q = qIn.value.trim(); rowsL = rowList(WB, sh, ui.q); grid.scrollTop = 0; setCount(); paint(true); }, 160); });
  qIn.addEventListener('keydown', e => {
    if (e.key !== 'Enter' || !rowsL.length) return;
    e.preventDefault(); grid.focus();
    const r = rowsL[0], row = sh.rows[r] || [], q = ui.q.toLocaleLowerCase(); let c = 0;
    for (const x in row) if (row[x] && textOf(WB, row[x]).toLocaleLowerCase().includes(q)) { c = +x; break; }
    select(r, c, true);
  });
  const onResize = () => { if (!grid.isConnected) { off(); return; } size(); paint(true); };
  const ro = typeof ResizeObserver === 'function' && scroller ? new ResizeObserver(() => requestAnimationFrame(onResize)) : null;
  const off = () => { removeEventListener('resize', onResize); if (ro) ro.disconnect(); };
  addEventListener('resize', onResize); if (ro) ro.observe(scroller);
  ui.off = off;
  const back = ui.at[ui.sh];
  setCount(); paint(true); showSel();
  if (back) { grid.scrollTop = back.top; grid.scrollLeft = back.left; paint(true); }
  return { stats: sheetStats(), toc: [] };
}
function free(d) { if (d && d.ui && d.ui.off) { d.ui.off(); d.ui.off = null; } }

/* ================= the preview's sample: a small budget, written as a real .xlsx ================= */
function sample() {
  const x = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const strs = [], si = s => { let i = strs.indexOf(s); if (i < 0) { i = strs.length; strs.push(s); } return i; };
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun'];
  const cats = [['Rent', [850, 850, 850, 850, 850, 850]], ['Groceries', [312.4, 298.15, 341.9, 305.25, 322.8, 290.6]], ['Transport', [64, 58.5, 71.2, 66, 49.9, 75.3]], ['Utilities', [118.32, 109.8, 97.45, 88.1, 79.6, 84.25]], ['Eating out', [96.5, 142.2, 88, 120.75, 160.4, 131.1]], ['Savings', [400, 400, 450, 450, 500, 500]]];
  const c = (ref, v, s = 0, f) => typeof v === 'string' ? `<c r="${ref}" t="s"${s ? ` s="${s}"` : ''}><v>${si(v)}</v></c>` : `<c r="${ref}"${s ? ` s="${s}"` : ''}>${f ? `<f>${x(f)}</f>` : ''}${v == null ? '' : `<v>${v}</v>`}</c>`;
  const L = n => colName(n);
  let rows = `<row r="1">${c('A1', 'Household budget 2027', 1)}</row><row r="2">${c('A2', 'First half, in euros', 6)}</row>`;
  rows += `<row r="4">${c('A4', 'Category', 2)}${months.map((m, i) => c(`${L(i + 1)}4`, m, 2)).join('')}${c('H4', 'Total', 2)}${c('I4', 'Share', 2)}</row>`;
  const total = cats.reduce((s, [, v]) => s + v.reduce((a, b) => a + b, 0), 0);
  cats.forEach(([name, v], k) => { const r = 5 + k, sum = v.reduce((a, b) => a + b, 0); rows += `<row r="${r}">${c(`A${r}`, name)}${v.map((n, i) => c(`${L(i + 1)}${r}`, n, 3)).join('')}${c(`H${r}`, +sum.toFixed(2), 3, `SUM(B${r}:G${r})`)}${c(`I${r}`, +(sum / total).toFixed(6), 5, `H${r}/$H$11`)}</row>`; });
  rows += `<row r="11">${c('A11', 'Total', 4)}${months.map((m, i) => c(`${L(i + 1)}11`, +cats.reduce((s, [, v]) => s + v[i], 0).toFixed(2), 4, `SUM(${L(i + 1)}5:${L(i + 1)}10)`)).join('')}${c('H11', +total.toFixed(2), 4, 'SUM(H5:H10)')}${c('I11', 1, 8, 'SUM(I5:I10)')}</row>`;
  rows += `<row r="13">${c('A13', 'Updated', 6)}${c('B13', 46371, 7)}</row>`;
  const sheet1 = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><cols><col min="1" max="1" width="18" customWidth="1"/><col min="2" max="7" width="11" customWidth="1"/><col min="8" max="8" width="12" customWidth="1"/><col min="9" max="9" width="9" customWidth="1"/></cols><sheetData>${rows}</sheetData><mergeCells count="1"><mergeCell ref="A1:I1"/></mergeCells></worksheet>`;
  const spend = [['2027-01-03', 'Grocery Market', 'Groceries', 54.2], ['2027-01-05', 'Metro card', 'Transport', 32], ['2027-01-09', 'Restaurant El Faro', 'Eating out', 48.6], ['2027-01-12', 'Electricity', 'Utilities', 61.15], ['2027-01-15', 'Grocery Market', 'Groceries', 73.9], ['2027-01-19', 'Cinema Nova', 'Eating out', 19.8], ['2027-01-24', 'Water', 'Utilities', 22.4], ['2027-01-28', 'Bakery Lune', 'Groceries', 12.35]];
  const serial = iso => (Date.parse(`${iso}T00:00:00Z`) - Date.UTC(1899, 11, 30)) / DAY;
  let rows2 = `<row r="1">${c('A1', 'Date', 2)}${c('B1', 'Where', 2)}${c('C1', 'Category', 2)}${c('D1', 'Amount', 2)}</row>`;
  spend.forEach(([dt, w, cat, a], k) => { const r = k + 2; rows2 += `<row r="${r}">${c(`A${r}`, serial(dt), 7)}${c(`B${r}`, w)}${c(`C${r}`, cat)}${c(`D${r}`, a, 3)}</row>`; });
  rows2 += `<row r="${spend.length + 2}">${c(`C${spend.length + 2}`, 'Total', 4)}${c(`D${spend.length + 2}`, +spend.reduce((s, z) => s + z[3], 0).toFixed(2), 4, `SUM(D2:D${spend.length + 1})`)}</row>`;
  const sheet2 = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><cols><col min="1" max="1" width="13" customWidth="1"/><col min="2" max="2" width="22" customWidth="1"/><col min="3" max="3" width="14" customWidth="1"/><col min="4" max="4" width="11" customWidth="1"/></cols><sheetData>${rows2}</sheetData></worksheet>`;
  const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="2"><numFmt numFmtId="164" formatCode="#,##0.00\\ [$€-1]"/><numFmt numFmtId="165" formatCode="d mmm yyyy"/></numFmts>
<fonts count="4"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="16"/><color rgb="FF2F5496"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font><font><i/><sz val="11"/><color rgb="FF7F7F7F"/><name val="Calibri"/></font></fonts>
<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF2F5496"/></patternFill></fill></fills>
<borders count="1"><border/></borders><cellXfs count="9"><xf numFmtId="0" fontId="0" fillId="0"/><xf numFmtId="0" fontId="1" fillId="0" applyFont="1"/><xf numFmtId="0" fontId="2" fillId="2" applyFont="1" applyFill="1"><alignment horizontal="center"/></xf><xf numFmtId="164" fontId="0" fillId="0" applyNumberFormat="1"/><xf numFmtId="164" fontId="2" fillId="2" applyNumberFormat="1"/><xf numFmtId="10" fontId="0" fillId="0" applyNumberFormat="1"/><xf numFmtId="0" fontId="3" fillId="0"/><xf numFmtId="165" fontId="0" fillId="0" applyNumberFormat="1"><alignment horizontal="left"/></xf><xf numFmtId="9" fontId="2" fillId="2" applyNumberFormat="1"/></cellXfs></styleSheet>`;
  const sst = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="${strs.length}" uniqueCount="${strs.length}">${strs.map(s => `<si><t>${x(s)}</t></si>`).join('')}</sst>`;
  const wb = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Budget" sheetId="1" r:id="rId1"/><sheet name="January spending" sheetId="2" r:id="rId2"/></sheets></workbook>';
  const RT = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const wbRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${RT}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${RT}/worksheet" Target="worksheets/sheet2.xml"/><Relationship Id="rId3" Type="${RT}/styles" Target="styles.xml"/><Relationship Id="rId4" Type="${RT}/sharedStrings" Target="sharedStrings.xml"/></Relationships>`;
  const rels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${RT}/officeDocument" Target="xl/workbook.xml"/></Relationships>`;
  const types = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/></Types>';
  return R.zip.make([['[Content_Types].xml', types], ['_rels/.rels', rels], ['xl/workbook.xml', wb], ['xl/_rels/workbook.xml.rels', wbRels], ['xl/worksheets/sheet1.xml', sheet1], ['xl/worksheets/sheet2.xml', sheet2], ['xl/styles.xml', styles], ['xl/sharedStrings.xml', sst]]);
}

R.workbook = { open, render, free, sample, openXlsx, openOds, openOdsXml, openXls, openSpreadsheetMl, format, general, compile, cellText, toCsv, colName, colNum, parseRef, parseRange, shiftFormula, odsFormula, sharedStrings, rk, tint, serialMs };
})();
