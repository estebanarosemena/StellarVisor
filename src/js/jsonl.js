/* StellarVisor · JSON Lines (.jsonl, .ndjson, .ldjson): one JSON value per line, as logs, exports and datasets write
   them. Shown as a table whose columns are the keys of the records (the first thousand decide), a record's whole
   value as a tree beside it, a search over the lines and the table saved as CSV. Big files stay light: the lines are
   found in the bytes once (no text of the whole file is made), and a record is read only when it is drawn, searched
   or sorted. A line that isn't JSON is shown as it is and counted. Read only (tools/test.mjs runs the reader). */
'use strict';
(() => {
const R = window.R = window.R || {};
const t = (s, v) => R.t(s, v);
const D = () => R.dd;
const MAX_LINES = 5e6, SAMPLE = 1000, MAX_COLS = 60, SORT_MAX = 150000;
const VALUE = '\u0000value';  /* the column of a line whose value isn't an object */

/* the lines of the bytes: where each non-blank one starts and ends (a \r before the \n is left out) and its number */
function open(buf, name = '') {
  let b = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  /* UTF-16 (a rare export): made UTF-8 first */
  if ((b[0] === 0xFF && b[1] === 0xFE) || (b[0] === 0xFE && b[1] === 0xFF)) b = new TextEncoder().encode(new TextDecoder(b[0] === 0xFF ? 'utf-16le' : 'utf-16be').decode(b.subarray(2)));
  let pos = b[0] === 0xEF && b[1] === 0xBB && b[2] === 0xBF ? 3 : 0, cap = 1024, n = 0, line = 0, cut = false;
  let S = new Uint32Array(cap), E = new Uint32Array(cap), N = new Uint32Array(cap);
  while (pos < b.length) {
    let e = b.indexOf(10, pos); if (e < 0) e = b.length;
    line++;
    let s = pos, end = e; if (end > s && b[end - 1] === 13) end--;
    while (s < end && (b[s] === 32 || b[s] === 9)) s++;
    if (s < end) {
      if (n === MAX_LINES) { cut = true; break; }
      if (n === cap) { cap *= 2; const g = (a) => { const x = new Uint32Array(cap); x.set(a); return x; }; S = g(S); E = g(E); N = g(N); }
      S[n] = s; E[n] = end; N[n] = line; n++;
    }
    pos = e + 1;
  }
  const V = { name, b, S, E, N, n, cut, cache: new Map(), bad: new Set(), dec: new TextDecoder() };
  /* the columns: the keys of the first records, in the order they first appear */
  const cols = [], seen = new Set();
  let objs = 0, others = 0;
  for (let i = 0; i < Math.min(n, SAMPLE); i++) {
    const r = rec(V, i);
    if (r.err) continue;
    if (r.v && typeof r.v === 'object' && !Array.isArray(r.v)) { objs++; for (const k of Object.keys(r.v)) if (!seen.has(k)) { seen.add(k); cols.push(k); } }
    else others++;
  }
  V.more = Math.max(0, cols.length - MAX_COLS);
  V.cols = cols.slice(0, MAX_COLS);
  if (others || !objs) V.cols.push(VALUE);
  if (!n) throw new Error(t('This file has no lines of JSON.'));
  return V;
}
/* one record: its value, or the error and its text (kept for the last few thousand read) */
function rec(V, i) {
  let r = V.cache.get(i);
  if (r) return r;
  const raw = V.dec.decode(V.b.subarray(V.S[i], V.E[i]));
  try { r = { v: JSON.parse(raw) }; } catch (e) { r = { err: String(e.message || e), raw }; V.bad.add(i); }
  if (V.cache.size > 4000) V.cache.clear();
  V.cache.set(i, r);
  return r;
}
/* a value in a cell: text as it is, the rest as compact JSON, cut */
function cellText(v) {
  if (v === undefined) return '';
  if (typeof v === 'string') return v.length > 300 ? `${v.slice(0, 300)}…` : v;
  if (v === null || typeof v !== 'object') return String(v);
  let s; try { s = JSON.stringify(v); } catch { s = String(v); }
  return s.length > 160 ? `${s.slice(0, 160)}…` : s;
}
/* a record's value under a key: its own only (a record without "constructor" or "__proto__" has nothing there, not
   what every object inherits) */
const cellOf = (r, k) => (r.err ? undefined : k === VALUE ? (r.v && typeof r.v === 'object' && !Array.isArray(r.v) ? undefined : r.v) : r.v && typeof r.v === 'object' && !Array.isArray(r.v) && Object.hasOwn(r.v, k) ? r.v[k] : undefined);
const typeCls = v => v === null ? 'tk-k' : typeof v === 'string' ? '' : typeof v === 'number' ? 'tk-n' : typeof v === 'boolean' ? 'tk-k' : v === undefined ? '' : 'tk-c';
/* sorting: numbers before text, empty last; text in the reader's order, numbers inside it by value ("file 9" before
   "file 10"). Each record's key is made once (a list or an object as its JSON), and the different texts are put in
   order once by one collator: a column of a few values (a level, a status) costs nothing, and 150 000 different
   texts take seconds, not the minute and a half of a new comparison rule made at every step */
let COLL = null;
function order(idx, k) {
  const kind = new Uint8Array(idx.length), val = new Float64Array(idx.length), texts = new Map(), at = new Map();
  idx.forEach((i, j) => {
    const v = k(i);
    if (v === undefined || v === null) kind[j] = 2;
    else if (typeof v === 'number') val[j] = v;
    else { const s = typeof v === 'object' ? cellText(v) : String(v); kind[j] = 1; texts.set(j, s); at.set(s, 0); }
  });
  const coll = COLL || (COLL = new Intl.Collator(undefined, { numeric: true }));
  [...at.keys()].sort(coll.compare).forEach((s, r) => at.set(s, r));
  for (const [j, s] of texts) val[j] = at.get(s);
  return { kind, val };
}
/* the records shown: the search (over each line's text, case and accents aside) and the order */
async function filter(V, ui, progress) {
  const q = D().fold(ui.q.trim());
  let out;
  if (!q) out = null;
  else {
    out = [];
    /* up to 20 000 lines (and 8 MB) at a time: their bytes decoded and folded at once, then split at the line breaks
       (record i is the physical line N[i], so its piece is N[i] - N[first] of the batch) */
    for (let i0 = 0, i1; i0 < V.n; i0 = i1 + 1) {
      i1 = i0; while (i1 + 1 < V.n && i1 - i0 < 19999 && V.E[i1 + 1] - V.S[i0] < 8e6) i1++;
      const segs = D().fold(V.dec.decode(V.b.subarray(V.S[i0], V.E[i1]))).split('\n');
      for (let i = i0; i <= i1; i++) { const s = segs[V.N[i] - V.N[i0]]; if (s && s.includes(q)) out.push(i); }
      if (i1 < V.n - 1) { if (progress && !progress(i1 / V.n)) return null; await new Promise(r => setTimeout(r, 0)); if (!V.b) return null; /* (closed meanwhile: free) */ }
    }
  }
  if (ui.sort != null && V.n <= SORT_MAX) {
    const idx = out || Array.from({ length: V.n }, (_, i) => i), { kind, val } = order(idx, i => cellOf(rec(V, i), ui.sort)), dir = ui.dir;
    /* positions in idx, sorted (numbers, then text, then empty; all of it turned round going down), then back to
       record numbers */
    const pos = Array.from(idx, (_, j) => j);
    pos.sort((a, b) => dir * (kind[a] - kind[b] || val[a] - val[b]) || idx[a] - idx[b]);
    out = pos.map(j => idx[j]);
  }
  return out;
}

/* ---------- on the sheet ---------- */
function render(d, ctx) {
  const V = d.view, dd = D(), esc = dd.esc, ui = d.ui || (d.ui = { q: '', sort: null, dir: 1, sel: null, rows: null });
  const colName = k => (k === VALUE ? t('Value') : k);
  ctx.body.className = 'pages';
  ctx.body.innerHTML = `<div class="pg md-body wide dd-pg jl-pg">
    <header class="dd-head">
      <div class="dd-bar">
        <label class="lg-q dd-q">${dd.ICON('search')}<input type="search" placeholder="${esc(t('Search the lines'))}" value="${esc(ui.q)}" spellcheck="false" aria-label="${esc(t('Search the lines'))}"></label>
        <span class="dd-count" aria-live="polite"></span><span class="sb-sp"></span>
        <button class="btn sec sm" data-jlcsv title="${esc(t('Save the records shown as a CSV file'))}">${dd.ICON('down')}${esc(t('Export as CSV'))}</button>
      </div>
      <div class="dd-notes"></div>
    </header>
    <div class="dd-body"></div>
  </div>`;
  const root = ctx.body.querySelector('.jl-pg'), count = root.querySelector('.dd-count'), notes = root.querySelector('.dd-notes');
  const cols = [{ k: '#', label: '#', cls: 'dd-n' }, ...V.cols.map(k => ({ k, label: colName(k), sort: V.n <= SORT_MAX }))];
  const L = dd.list(root.querySelector('.dd-body'), {
    ui, label: d.name, cols, cls: 'jl-tbl',
    sortKey: () => ui.sort, sortDir: () => ui.dir,
    onSort: k => { if (ui.sort === k) ui.dir = -ui.dir; else { ui.sort = k; ui.dir = 1; } R.sound && R.sound('tab_switch'); run(true); },
    rows: () => ui.rows || V.all || (V.all = range(V.n)),
    row: i => { const r = rec(V, i); return `<td class="dd-n">${dd.num(V.N[i])}</td>${r.err ? `<td class="jl-bad" colspan="${V.cols.length}" title="${esc(r.err)}">${esc(cellText(r.raw))}</td>` : V.cols.map(k => { const v = cellOf(r, k); return `<td class="${typeCls(v)}">${esc(cellText(v))}</td>`; }).join('')}`; },
    rowCls: i => (V.bad.has(i) ? 'bad' : ''),
    detailTitle: i => esc(t('Line {n}', { n: dd.num(V.N[i]) })),
    detail: i => { const r = rec(V, i); if (r.err) return `<p class="dd-warn">${dd.ICON('x')}<span><b>${esc(t('This line is not valid JSON'))}</b><small>${esc(r.err)}</small></span></p><pre class="dd-pre">${esc(r.raw.slice(0, 20000))}</pre>`; const tr = dd.tree(r.v, { open: 3, index: true }); ui.tw = tr; return `${tr.html}<div class="dd-acts"><button class="btn ghost sm" data-jlcopy>${dd.ICON('copy')}${esc(t('Copy as JSON'))}</button></div>`; },
    wire: box => { if (ui.tw) ui.tw.wire(box); },
    empty: () => `<div class="es es-sm"><b>${esc(t('Nothing found'))}</b><p>${esc(t('No line matches the search.'))}</p></div>`,
  });
  let runTok = 0;
  const paintNotes = () => {
    const m = [];
    if (V.cut) m.push(t('Only the first {n} lines are shown.', { n: dd.num(MAX_LINES) }));
    if (V.more) m.push(t('{n} more keys are shown in each record’s details only.', { n: dd.num(V.more) }));
    if (V.bad.size) m.push(V.bad.size === 1 ? t('A line read so far is not valid JSON.') : t('{n} lines read so far are not valid JSON.', { n: dd.num(V.bad.size) }));
    notes.innerHTML = m.map(s => `<p class="dd-note">${dd.ICON('shield')}<span>${esc(s)}</span></p>`).join('');
  };
  async function run(keep) {
    const tok = ++runTok;
    if (ui.q.trim() || ui.sort != null) count.textContent = t('Searching…');
    const rows = await filter(V, ui, p => { if (tok !== runTok || !root.isConnected) return false; count.textContent = t('Searching… {pct} %', { pct: Math.round(p * 100) }); return true; });
    if (tok !== runTok || !root.isConnected) return;
    if (rows === null && (ui.q.trim() || ui.sort != null)) return;
    ui.rows = rows;
    const n = rows ? rows.length : V.n;
    count.textContent = ui.q.trim() ? (n === 1 ? t('{n} record', { n: 1 }) : t('{n} records', { n: dd.num(n) })) : '';
    root.querySelectorAll('[data-ddsort]').forEach(b => { const on = b.dataset.ddsort === ui.sort; b.classList.toggle('asc', on && ui.dir > 0); b.classList.toggle('desc', on && ui.dir < 0); b.parentElement.setAttribute('aria-sort', on ? (ui.dir > 0 ? 'ascending' : 'descending') : 'none'); });
    L.paint(keep); paintNotes(); ctx.refind();
  }
  dd.typed(root.querySelector('.dd-q input'), v => { ui.q = v; ui.sel = null; run(false); ctx.top(); }, 160);
  root.addEventListener('click', async e => {
    if (e.target.closest('[data-jlcopy]') && ui.sel != null) { const r = rec(V, ui.sel); try { await navigator.clipboard.writeText(JSON.stringify(r.v, null, 2)); if (R.toast) R.toast(t('Copied to the clipboard'), { sound: 'copy' }); } catch { /* no clipboard */ } return; }
    if (e.target.closest('[data-jlcsv]')) {
      const rows = ui.rows || V.all || range(V.n), head = V.cols.map(colName), out = [head];
      for (const i of rows) { const r = rec(V, i); out.push(r.err ? [r.raw] : V.cols.map(k => { const v = cellOf(r, k); return v === undefined ? '' : typeof v === 'object' && v !== null ? JSON.stringify(v) : v; })); }
      ctx.save(new TextEncoder().encode(R.oxml.csv(out)), `${d.name.replace(/\.[^.]+$/, '')}.csv`, { name: 'CSV', extensions: ['csv'] }, 'text/csv');
    }
  });
  L.paint(true); paintNotes();
  if (ui.q.trim() || ui.sort != null) run(true);
  return { stats: stats(V), toc: [] };
}
/* every record's index in order (a typed array: five million of them take 20 MB, not 40 or more) */
const range = n => { const a = new Uint32Array(n); for (let i = 0; i < n; i++) a[i] = i; return a; };
const stats = V => {
  const dd = D(), cols = V.cols.filter(k => k !== VALUE).length;
  return [[dd.num(V.n), V.n === 1 ? t('record') : t('records')], [dd.num(cols + V.more), cols + V.more === 1 ? t('key') : t('keys')], [dd.bytes(V.b.length), t('size')]];
};
function free(d) { if (d.view) { d.view.cache.clear(); d.view.b = null; } }

/* ---------- the preview's sample: a service's log as JSON Lines ---------- */
function sample() {
  const lv = ['info', 'info', 'info', 'warn', 'info', 'error', 'info', 'debug'], paths = ['/api/files', '/api/viewers', '/api/search', '/api/thumbs', '/health'];
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const lines = [];
  for (let i = 0; i < 240; i++) {
    const level = lv[Math.floor(rnd() * lv.length)], ms = Math.round(rnd() * (level === 'warn' ? 1200 : 90));
    const o = { ts: new Date(Date.UTC(2026, 10, 29, 8, 0, i * 7)).toISOString(), level, msg: level === 'error' ? 'Could not open backup.db: file is locked' : level === 'warn' ? 'Slow response' : `GET ${paths[i % paths.length]}`, status: level === 'error' ? 500 : 200, ms };
    if (i % 9 === 0) o.user = { id: 1000 + i, name: ['ana', 'luis', 'marta'][i % 3] };
    if (i % 13 === 0) o.tags = ['cache', 'eu-west'];
    lines.push(JSON.stringify(o));
  }
  lines.splice(37, 0, '{"ts": "2026-11-29T08:04:19Z", "level": "info", "msg": "cut off');
  return new TextEncoder().encode(lines.join('\n') + '\n').buffer;
}

R.jsonl = { open, rec, render, free, sample, filter, cellText, VALUE };
})();
