/* StellarVisor · data, maps, network and games: what their viewers share. JSON Lines (js/jsonl.js), HTTP archives
   (js/har.js), property lists (js/plist.js), registry files (js/reg.js), maps (js/geo.js), network captures
   (js/pcap.js) and chess games (js/pgn.js) are each in their own file; this one, loaded before them, lends them R.dd:
   escaping, sizes and times in the reader's language, a typed tree of values (the JSON viewer's look), and a list of
   rows with a details panel beside it (drawn a page at a time as you scroll, moved with the keyboard). It also has
   their store glyphs, the file icons the theme lacks and the store's screenshots. Their strings are in
   i18n/<lang>/datadev.json. */
'use strict';
(() => {
const R = window.R = window.R || {};
const t = (s, v) => R.t(s, v);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const ICON = (n, c) => (R.ic ? R.ic(n, c) : '');
const num = (n, d = 0) => (R.num ? R.num(n, d) : (+n || 0).toFixed(d));
const loc = () => (R.i18n ? R.i18n.locale : 'en-US');
/* a size in bytes: 812 B, 14.2 KB, 3.1 MB */
const bytes = n => { n = +n || 0; if (n < 1024) return `${num(n)} B`; const u = ['KB', 'MB', 'GB', 'TB']; let i = -1; do { n /= 1024; i++; } while (n >= 1024 && i < u.length - 1); return `${num(n, n < 10 ? 1 : 0)} ${u[i]}`; };
/* a time in milliseconds: 0.4 ms, 86 ms, 1.24 s, 3 min 12 s, 2 h 5 min */
const ms = v => {
  v = +v; if (!isFinite(v) || v < 0) return '—';
  if (v < 1) return `${num(v, 2)} ms`; if (v < 1000) return `${num(v, v < 10 ? 1 : 0)} ms`;
  const s = v / 1000; if (s < 60) return `${num(s, s < 10 ? 2 : 1)} s`;
  const m = Math.floor(s / 60); if (m < 60) return `${num(m)} min ${num(Math.floor(s % 60))} s`;
  return `${num(Math.floor(m / 60))} h ${num(m % 60)} min`;
};
/* formatters are kept per language: making one costs far more than using it */
const FMT = new Map();
const fmt = (key, o) => { const k = `${loc()}|${key}`; let f = FMT.get(k); if (!f) { f = new Intl.DateTimeFormat(loc(), o); FMT.set(k, f); } return f; };
const when = (d, utc) => { const x = d instanceof Date ? d : new Date(d); return isNaN(x) ? '—' : fmt(utc ? 'wu' : 'w', { dateStyle: 'medium', timeStyle: 'medium', ...(utc ? { timeZone: 'UTC' } : {}) }).format(x); };
/* bytes to text: a BOM decides, then UTF-8 if it is valid, else Windows-1252 */
const text = buf => (R.oxml ? R.oxml.decode(buf) : new TextDecoder().decode(buf));
/* a hex dump: offset, 16 bytes, their characters; at most `max` bytes */
const hexDump = (b, max = 4096) => {
  const n = Math.min(b.length, max), out = [];
  for (let i = 0; i < n; i += 16) {
    const row = b.subarray(i, Math.min(i + 16, n));
    out.push(`${i.toString(16).padStart(6, '0')}  ${[...row].map(x => x.toString(16).padStart(2, '0')).join(' ').padEnd(47)}  ${[...row].map(x => (x >= 32 && x < 127 ? String.fromCharCode(x) : '·')).join('')}`);
  }
  return out.join('\n');
};

/* ---------- a typed tree of values (the JSON viewer's look: js/app.js renderJson, reader.css .jt) ----------
   A value: null, boolean, number, string, array, plain object; or a typed one, tv('date' | 'data' | 'int' | 'real' |
   'uid', v, s), for the types a property list has beside them (s: how it is written). A typed value carries a mark no
   file can write (a symbol), so a JSON record { "$t": "data", "v": 1 } stays a plain object. Two levels open; a branch
   holds at most 400 children drawn, then "and N more"; past a budget, or 100 levels below where drawing began, the
   branches stay folded and draw when opened (a value of 400 × 400 × 400 or a million levels deep never hangs). */
const TREE_MAX = 400, TREE_DEEP = 100;
const TV = Symbol('dd.typed');
const tv = (type, v, s) => ({ $t: type, v, s, [TV]: true });
const isTv = x => x !== null && typeof x === 'object' && x[TV] === true;
function tree(v, o = {}) {
  let budget = o.budget || 6000, base = 0;
  const lazy = [];
  const typed = isTv;
  const leaf = x => {
    if (x === null || x === undefined) return '<span class="tk-k">null</span>';
    if (typed(x)) return `<span class="${x.$t === 'date' ? 'tk-f' : x.$t === 'data' ? 'tk-c' : 'tk-n'}">${esc(x.s ?? String(x.v))}</span>${x.$t === 'date' || x.$t === 'data' || x.$t === 'uid' ? ` <span class="jt-b">${esc(x.$t === 'date' ? t('date') : x.$t === 'data' ? t('data') : 'UID')}</span>` : ''}`;
    if (typeof x === 'string') return `<span class="tk-s">"${esc(x.length > 4000 ? `${x.slice(0, 4000)}…` : x)}"</span>`;
    if (typeof x === 'number' || typeof x === 'bigint') return `<span class="tk-n">${esc(String(x))}</span>`;
    return `<span class="tk-k">${esc(String(x))}</span>`;
  };
  const isBranch = x => x && typeof x === 'object' && !typed(x);
  const kids = (x, depth) => {
    const arr = Array.isArray(x), ks = arr ? null : Object.keys(x), len = arr ? x.length : ks.length, out = [];
    for (let i = 0; i < len && i < TREE_MAX; i++) out.push(node(arr ? x[i] : x[ks[i]], arr ? (o.index ? String(i) : null) : ks[i], depth + 1));
    return out.join('') + (len > TREE_MAX ? `<div class="jt-more">${esc(t('and {n} more', { n: num(len - TREE_MAX) }))}</div>` : '');
  };
  const node = (x, key, depth) => {
    const k = key == null ? '' : `<span class="tk-f">${esc(key)}</span><span class="jt-p">:</span> `;
    budget--;
    if (!isBranch(x)) return `<div class="jt-l">${k}${leaf(x)}</div>`;
    const arr = Array.isArray(x), len = arr ? x.length : Object.keys(x).length, open = depth < (o.open ?? 2) && budget > 0;
    const head = `<summary>${k}<span class="jt-b">${arr ? `[${num(len)}]` : `{${num(len)}}`}</span></summary>`;
    if (!open && (budget <= 0 || depth - base >= TREE_DEEP)) return `<details class="jt" data-ddlz="${lazy.push([x, depth]) - 1}">${head}<div class="jt-c"></div></details>`;
    return `<details class="jt"${open ? ' open' : ''}>${head}<div class="jt-c">${kids(x, depth)}</div></details>`;
  };
  const html = `<div class="jt-root dd-tree">${node(v, o.key ?? null, 0)}</div>`;
  /* the folded branches past the budget draw when they open (wire(box) once the html is on the page) */
  const wire = box => box.addEventListener('toggle', e => {
    const el = e.target; if (!el.open || !el.dataset || el.dataset.ddlz == null) return;
    const it = lazy[+el.dataset.ddlz]; el.removeAttribute('data-ddlz'); if (!it) return; budget = 4000; base = it[1];
    el.lastElementChild.innerHTML = kids(it[0], it[1]);
  }, true);
  return { html, wire };
}

/* ---------- a list of rows with a details panel ----------
   list(box, o) draws into box (a .dd-body): a table of o.cols ([{ k, label, cls, sort }]); o.rows() gives the indexes
   to show, in order; o.row(i) the cells of one (<td>s); o.detail(i) the panel's inside (null: no panel); o.empty() the
   message when there is nothing. Rows come PAGE at a time as the end comes into view. Arrow keys, Home, End, Page Up
   and Page Down move between rows, Enter or a click opens one, Escape closes it. o.sort: the column key sorted by
   (o.onSort(k) when a sortable heading is pressed). Returns { paint(keepShown), select(i), close() }. */
const PAGE = 400;
function list(box, o) {
  const ui = o.ui || {};
  if (ui.shown == null) ui.shown = PAGE;
  box.innerHTML = `<div class="dd-list"><table class="dd-tbl${o.cls ? ` ${o.cls}` : ''}" aria-label="${esc(o.label || '')}"><thead><tr>${o.cols.map(c => `<th scope="col" class="${esc(c.cls || '')}"${c.sort ? ` aria-sort="${o.sortKey && o.sortKey() === c.k ? (o.sortDir() > 0 ? 'ascending' : 'descending') : 'none'}"` : ''}>${c.sort ? `<button class="dd-sort${o.sortKey && o.sortKey() === c.k ? (o.sortDir() > 0 ? ' asc' : ' desc') : ''}" data-ddsort="${esc(c.k)}">${esc(c.label)}</button>` : esc(c.label)}</th>`).join('')}</tr></thead><tbody></tbody></table><div class="dd-more"></div></div>
    <aside class="dd-detail" aria-label="${esc(t('Details'))}" hidden></aside>`;
  const page = box.closest('.dd-pg') || box, tbody = box.querySelector('tbody'), more = box.querySelector('.dd-more'), aside = box.querySelector('.dd-detail');
  let rows = [], io = null;
  const rowHtml = i => `<tr class="dd-r${ui.sel === i ? ' on' : ''}${o.rowCls ? ` ${o.rowCls(i)}` : ''}" data-dd="${i}" tabindex="-1" aria-selected="${ui.sel === i}">${o.row(i)}</tr>`;
  const html = (from, to) => { let h = ''; for (let j = from; j < to; j++) h += rowHtml(rows[j]); return h; };
  const moreBox = () => {
    if (io) { io.disconnect(); io = null; }
    const left = rows.length - ui.shown;
    more.innerHTML = left > 0 ? `<button class="btn ghost sm" data-ddmore>${esc(t('Show {n} more', { n: num(Math.min(PAGE, left)) }))}</button><small>${esc(t('{n} of {total}', { n: num(Math.min(ui.shown, rows.length)), total: num(rows.length) }))}</small>` : '';
    const b = more.querySelector('[data-ddmore]');
    if (b && typeof IntersectionObserver === 'function') { io = new IntersectionObserver(en => { if (en.some(x => x.isIntersecting)) grow(); }, { rootMargin: '500px' }); io.observe(b); }
  };
  const grow = () => {
    const from = Math.min(ui.shown, rows.length); if (from >= rows.length) return;
    ui.shown += PAGE; tbody.insertAdjacentHTML('beforeend', html(from, Math.min(ui.shown, rows.length)));
    moreBox(); if (o.grew) o.grew();
  };
  const detail = () => {
    const d = ui.sel != null && o.detail ? o.detail(ui.sel) : null;
    page.classList.toggle('has-sel', !!d); aside.hidden = !d;
    aside.innerHTML = d ? `<div class="dd-dh"><span class="dd-dt">${o.detailTitle ? o.detailTitle(ui.sel) : ''}</span><button class="tb" data-ddclose title="${esc(t('Close (Esc)'))}" aria-label="${esc(t('Close'))}">${ICON('x')}</button></div>${d}` : '';
    if (d && o.wire) o.wire(aside, ui.sel);
  };
  const paint = keep => {
    rows = o.rows();
    if (!keep) ui.shown = PAGE;
    while (keep && ui.sel != null && rows.indexOf(ui.sel) >= ui.shown && ui.shown < rows.length) ui.shown += PAGE;
    tbody.innerHTML = html(0, Math.min(ui.shown, rows.length)) || `<tr class="dd-none"><td colspan="${o.cols.length}">${o.empty()}</td></tr>`;
    const first = tbody.querySelector(`[data-dd="${ui.sel}"]`) || tbody.querySelector('[data-dd]');
    if (first) first.tabIndex = 0;
    moreBox(); detail();
  };
  const rowEl = i => tbody.querySelector(`[data-dd="${i}"]`);
  const select = (i, focus) => {
    ui.sel = i; R.sound && R.sound('panel_open');
    tbody.querySelectorAll('.dd-r.on').forEach(r => { r.classList.remove('on'); r.setAttribute('aria-selected', 'false'); r.tabIndex = -1; });
    const r = rowEl(i); if (r) { r.classList.add('on'); r.setAttribute('aria-selected', 'true'); r.tabIndex = 0; if (focus) r.focus({ preventScroll: true }); }
    detail(); if (o.onSelect) o.onSelect(i);
  };
  const close = () => { if (ui.sel == null) return; const was = ui.sel; ui.sel = null; R.sound && R.sound('panel_close'); tbody.querySelectorAll('.dd-r.on').forEach(r => { r.classList.remove('on'); r.setAttribute('aria-selected', 'false'); }); detail(); const r = rowEl(was); if (r) r.focus({ preventScroll: true }); if (o.onSelect) o.onSelect(null); };
  box.addEventListener('click', e => {
    if (e.target.closest('[data-ddmore]')) { grow(); return; }
    if (e.target.closest('[data-ddclose]')) { close(); return; }
    const s = e.target.closest('[data-ddsort]'); if (s && o.onSort) { o.onSort(s.dataset.ddsort); return; }
    const r = e.target.closest('[data-dd]'); if (r && tbody.contains(r) && !e.target.closest('a,button,input,select,summary')) { const i = +r.dataset.dd; if (ui.sel === i) close(); else select(i, true); }
  });
  box.addEventListener('keydown', e => {
    if (e.key === 'Escape' && ui.sel != null && !e.target.closest('input,select,textarea')) { e.preventDefault(); e.stopPropagation(); close(); return; }
    const r = e.target.closest && e.target.closest('[data-dd]'); if (!r || !tbody.contains(r)) return;
    const all = [...tbody.querySelectorAll('[data-dd]')], at = all.indexOf(r);
    const to = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: all.length - 1, PageDown: at + 15, PageUp: at - 15 }[e.key];
    if (to != null) {
      e.preventDefault();
      if (to >= all.length - 1 && ui.shown < rows.length) { grow(); }
      const list2 = [...tbody.querySelectorAll('[data-dd]')], x = list2[Math.max(0, Math.min(list2.length - 1, to))];
      if (x) { r.tabIndex = -1; x.tabIndex = 0; x.focus(); x.scrollIntoView({ block: 'nearest' }); if (ui.sel != null) select(+x.dataset.dd); }
      return;
    }
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); const i = +r.dataset.dd; if (ui.sel === i) close(); else select(i, true); }
  });
  return { paint, select, close, rows: () => rows };
}

/* small pieces: a key and its value in the panel; a figure in a card */
const kv = (label, v, mono) => (v == null || v === '' ? '' : `<div class="dd-kv"><small>${esc(label)}</small><span${mono ? ' class="mono"' : ''}>${esc(v)}</span></div>`);
const cards = items => `<div class="dd-cards">${items.filter(Boolean).map(([l, v, cls]) => `<div class="dd-card"><small>${esc(l)}</small><b class="${cls || ''}">${esc(v)}</b></div>`).join('')}</div>`;
/* a segmented control (as the reader's own), and its indicator placed once it is on the page */
const seg = (items, on, key, label) => `<div class="seg dd-seg" role="tablist" aria-label="${esc(label)}"><i class="ind"></i>${items.map(([k, l]) => `<button role="tab" data-${key}="${k}" aria-selected="${on === k}" class="${on === k ? 'on' : ''}">${esc(l)}</button>`).join('')}</div>`;
const segFix = (root, instant) => { const s = root.querySelector('.dd-seg'); if (s && R.oxml) R.oxml.seg(s, instant); };
const segTo = (btn) => { const box = btn.parentElement; box.querySelectorAll('button').forEach(b => { const on = b === btn; b.classList.toggle('on', on); b.setAttribute('aria-selected', on); }); if (R.oxml) R.oxml.seg(box); };
/* a text box that calls back after typing stops */
const typed = (input, fn, wait = 140) => { let tm = 0; input.addEventListener('input', () => { clearTimeout(tm); tm = setTimeout(() => { if (input.isConnected) fn(input.value); }, wait); }); };
/* text folded for searching: case and accents off */
const fold = s => { const x = String(s ?? '').toLowerCase(); return /[^\x00-\x7f]/.test(x) ? x.normalize('NFD').replace(/[\u0300-\u036f]/g, '') : x; };

R.dd = { esc, ICON, num, bytes, ms, when, fmt, text, hexDump, tree, tv, isTv, list, kv, cards, seg, segFix, segTo, typed, fold, PAGE };

/* ---------- the store's glyphs (24 × 24, drawn with the stroke of the others) ---------- */
if (R.ICONS) Object.assign(R.ICONS, {
  map: '<path d="M3.5 6.5 9 4.5l6 2 5.5-2v13L15 19.5l-6-2-5.5 2z"/><path d="M9 4.5v13M15 6.5v13"/>',
  lines: '<path d="M7 5.5h12M7 10h12M7 14.5h12M7 19h12"/><path d="M4 5.5h.01M4 10h.01M4 14.5h.01M4 19h.01"/>',
  har: '<circle cx="12" cy="12" r="8"/><path d="M4 12h16M12 4c2.2 2.3 3.2 5 3.2 8s-1 5.7-3.2 8M12 4c-2.2 2.3-3.2 5-3.2 8s1 5.7 3.2 8"/><path d="M16.5 17.5h4M18.5 15.5l2 2-2 2"/>',
  plist: '<rect x="4" y="3.5" width="16" height="17" rx="2.5"/><path d="M8 8h3M8 12h3M8 16h3M13 8h3M13 12h3M13 16h3"/>',
  reg: '<rect x="3.5" y="3.5" width="7" height="7" rx="1.4"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.4"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.4"/><path d="M17 13.5v7M13.5 17h7"/>',
  packet: '<rect x="3.5" y="5" width="17" height="14" rx="2.5"/><path d="M3.5 9.5h17M8 9.5V19M12.5 13h5M12.5 16h3.5"/>',
  chess: '<path d="M8 20h8M8.5 17.5h7l-1-5.5h-5zM9.5 12c-1-1.2-1-3 .4-4.1L12 6.5l2.1 1.4c1.4 1.1 1.4 2.9.4 4.1M12 3.5v3M10.8 4.6h2.4"/>',
  ddFirst: '<path d="M7 6v12M17 6l-6 6 6 6"/>',
  ddLast: '<path d="M17 6v12M7 6l6 6-6 6"/>',
  ddNote: '<path d="M5 5.5h14a1.5 1.5 0 0 1 1.5 1.5v8a1.5 1.5 0 0 1-1.5 1.5h-7l-4 3v-3H5A1.5 1.5 0 0 1 3.5 15V7A1.5 1.5 0 0 1 5 5.5z"/>',
});
/* file icons the theme has none for (its own ones stay) */
{
  const FI = R.FILE_ICONS && R.FILE_ICONS.ext;
  if (FI) for (const [e, id] of Object.entries({ gpx: 'sv-map', kml: 'sv-map', kmz: 'sv-map', topojson: 'sv-map', geojson: 'sv-map', pcap: 'sv-pcap', pcapng: 'sv-pcap', ldjson: 'json', jsonlines: 'json', mobileconfig: 'xml' })) if (!FI[e] || e === 'geojson') FI[e] = id;
}

/* ---------- the store's screenshots ---------- */
const L = (w, c = '') => `<i class="ml ${c}" style="width:${w}%"></i>`;
const cell = s => `<i>${esc(s)}</i>`;
Object.assign(R.MOCK || (R.MOCK = {}), {
  jsonl: () => `<div class="mk-dd">${[['#', 'level', 'msg', 'ms'], ['1', 'info', 'GET /api/files', '12'], ['2', 'warn', 'slow query', '840'], ['3', 'info', 'GET /api/viewers', '4'], ['4', 'error', 'backup.db locked', '—'], ['5', 'info', 'task done', '31']].map((r, i) => `<span class="${i ? '' : 'th'}${i === 2 ? ' sel' : ''}">${r.map(cell).join('')}</span>`).join('')}</div>`,
  har: () => `<div class="mk-dd har">${[['200', 'GET', 'index.html', 18, 30], ['200', 'GET', 'app.js', 24, 52], ['200', 'GET', 'styles.css', 26, 20], ['304', 'GET', 'logo.svg', 30, 12], ['201', 'POST', 'api/login', 60, 38], ['404', 'GET', 'favicon.ico', 72, 8]].map(([s, m, n, x, w]) => `<span class="${s >= '400' ? 'bad' : ''}"><i>${s}</i><i>${m}</i><i>${n}</i><i class="wf"><b style="margin-left:${x}%;width:${w}%"></b></i></span>`).join('')}</div>`,
  harDetail: () => `<div class="mk-facts">${[[t('Status'), '201 Created'], [t('Time'), '182 ms'], [t('Size'), '1.2 KB'], [t('Remote address'), '93.184.216.34']].map(([k, v]) => `<p><small>${esc(k)}</small><span>${esc(v)}</span></p>`).join('')}</div>${L(90)}${L(70)}${L(80)}`,
  plist: () => `<div class="mk-tree">${[['{', 0], ['CFBundleName: "Stellar"', 1, 's'], ['CFBundleVersion: "2.1.0"', 1, 's'], ['LSMinimumSystemVersion: "12.0"', 1, 's'], ['NSHighResolutionCapable: true', 1, 'k'], ['}', 0]].map(([s, d, c]) => `<p style="--d:${d}">${d ? `<span class="tk-f">${esc(s.split(':')[0])}</span>:<span class="tk-${c}">${esc(s.split(':').slice(1).join(':'))}</span>` : esc(s)}</p>`).join('')}</div>`,
  reg: () => `<p class="mk-inv-ok bad">${R.ic ? R.ic('shield') : ''}<span>${esc(t('Starts a program with Windows'))}</span></p><div class="mk-dd">${[[t('Name'), t('Type'), t('Data')], ['Updater', 'REG_SZ', 'C:\\Tools\\upd.exe'], ['Theme', 'REG_DWORD', '1'], ['Path', 'REG_EXPAND_SZ', '%LOCALAPPDATA%']].map((r, i) => `<span class="${i ? '' : 'th'}">${r.map(cell).join('')}</span>`).join('')}</div>`,
  geo: () => `<svg class="mk-geo" viewBox="0 0 200 110"><path class="g" d="M0 27H200M0 55H200M0 83H200M50 0V110M100 0V110M150 0V110"/><path class="p" d="M20 80 48 60 70 66 96 40 120 48 150 24 182 30"/><path class="a" d="M60 92 84 86 92 98 66 104Z"/><circle cx="20" cy="80" r="3.5"/><circle cx="182" cy="30" r="3.5"/><path class="s" d="M150 100H190M150 97v6M190 97v6"/></svg>`,
  geoTrack: () => `<div class="mk-facts">${[[t('Distance'), '18.4 km'], [t('Climb'), '642 m'], [t('Duration'), '3 h 12 min']].map(([k, v]) => `<p><small>${esc(k)}</small><span>${esc(v)}</span></p>`).join('')}</div><svg class="mk-geo prof" viewBox="0 0 200 60"><path class="e" d="M0 50 20 44 40 46 60 30 80 22 100 26 120 12 140 18 160 30 180 36 200 40V60H0Z"/></svg>`,
  pcap: () => `<div class="mk-dd pk">${[['TCP', '10.0.0.12', '93.184.216.34', '443 → 52144 [ACK]'], ['DNS', '10.0.0.12', '10.0.0.1', 'A example.org'], ['TLS', '10.0.0.12', '93.184.216.34', 'Client Hello · example.org'], ['HTTP', '10.0.0.12', '10.0.0.40', 'GET /status'], ['UDP', '10.0.0.5', '239.255.255.250', '1900 → 1900']].map(([p, a, b, i], k) => `<span class="${k === 2 ? 'sel' : ''}"><i class="pr">${p}</i><i>${a}</i><i>${b}</i><i>${esc(i)}</i></span>`).join('')}</div>`,
  pgn: () => `<div class="mk-chess">${Array.from({ length: 64 }, (_, i) => { const p = { 4: '♚', 3: '♛', 0: '♜', 7: '♜', 12: '', 28: '♟', 36: '♙', 60: '♔', 59: '♕', 56: '♖', 63: '♖', 21: '♞', 42: '♘' }[i] || (i >= 8 && i < 16 && i !== 12 ? '♟' : i >= 48 && i < 56 && i !== 52 ? '♙' : ''); return `<i class="${(i + (i >> 3)) % 2 ? 'dk' : ''}${i === 28 || i === 12 ? ' hl' : ''}">${p}</i>`; }).join('')}</div>`,
});
})();
