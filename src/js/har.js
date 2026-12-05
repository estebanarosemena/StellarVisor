/* StellarVisor · HTTP archives (.har): what a browser's developer tools save from the Network panel (Edge, Chrome,
   Firefox, Safari, Charles, Fiddler). Every request in a table with its status, method, address, type, size, time and
   a waterfall; filters by type and a search; one request's details beside it: its timings, headers, query, cookies,
   what was sent and what came back (text in colour, JSON as a tree, pictures shown). Nothing is fetched: the
   addresses are text, the bodies are the archive's own. A HAR holds whatever the session sent, passwords and
   cookies included: a note says so. Read only (tools/test.mjs runs the reader). */
'use strict';
(() => {
const R = window.R = window.R || {};
const t = (s, v) => R.t(s, v);
const D = () => R.dd;

const num = v => (typeof v === 'number' && isFinite(v) ? v : +v || 0);
const pos = v => (typeof v === 'number' && isFinite(v) && v > 0 ? v : 0);
/* the kind of a response, from its MIME type (and the address when the type says nothing) */
function typeOf(e) {
  const m = String(e.mime || '').toLowerCase(), u = e.path.toLowerCase().replace(/[?#].*$/, '');
  if (e.rtype) { const r = e.rtype.toLowerCase(); if (r === 'xhr' || r === 'fetch') return 'xhr'; if (r === 'document') return 'doc'; if (r === 'stylesheet') return 'css'; if (r === 'script') return 'js'; if (r === 'image') return 'img'; if (r === 'font') return 'font'; if (r === 'media') return 'media'; if (r === 'websocket') return 'ws'; }
  if (/html/.test(m)) return 'doc';
  if (/css/.test(m) || /\.css$/.test(u)) return 'css';
  if (/javascript|ecmascript/.test(m) || /\.m?js$/.test(u)) return 'js';
  if (/json|xml|text\/plain|grpc|protobuf/.test(m)) return 'xhr';
  if (/^image\//.test(m) || /\.(png|jpe?g|gif|webp|svg|avif|ico)$/.test(u)) return 'img';
  if (/font|woff|otf|ttf/.test(m) || /\.(woff2?|ttf|otf)$/.test(u)) return 'font';
  if (/^(audio|video)\//.test(m) || /\.(mp4|webm|mp3|m4a|ogg)$/.test(u)) return 'media';
  return 'other';
}
const TYPES = () => [['all', t('All')], ['doc', t('Documents')], ['xhr', 'Fetch/XHR'], ['js', 'JS'], ['css', 'CSS'], ['img', t('Images')], ['font', t('Fonts')], ['media', t('Media')], ['ws', 'WebSocket'], ['other', t('Other')]];

/* the archive: its entries made plain (missing parts are empty, never a crash) */
function parse(text) {
  let j;
  try { j = JSON.parse(String(text).replace(/^﻿/, '')); } catch (e) { throw new Error(t("This isn't an HTTP archive StellarVisor can read: {why}", { why: String(e.message || e) })); }
  const log = j && j.log;
  if (!log || !Array.isArray(log.entries)) throw new Error(t("This isn't an HTTP archive StellarVisor can read: {why}", { why: t('it has no list of requests') }));
  const arr = x => (Array.isArray(x) ? x : []);
  const nv = x => arr(x).filter(h => h && typeof h === 'object').map(h => [String(h.name ?? ''), String(h.value ?? '')]);
  const entries = [];
  for (const x of log.entries) {
    if (!x || typeof x !== 'object') continue;
    const q = x.request || {}, s = x.response || {}, c = s.content || {}, tm = x.timings || {};
    let url = String(q.url || ''), host = '', path = url;
    try { const u = new URL(url); host = u.host; path = `${u.pathname}${u.search}`; } catch { /* not an absolute address */ }
    const start = Date.parse(x.startedDateTime);
    const e = {
      url, host, path, method: String(q.method || 'GET').toUpperCase(), status: num(s.status), statusText: String(s.statusText || ''), http: String(s.httpVersion || q.httpVersion || ''),
      start: isNaN(start) ? NaN : start, startText: String(x.startedDateTime || ''), time: pos(x.time),
      timings: { blocked: pos(tm.blocked), dns: pos(tm.dns), connect: pos(tm.connect), ssl: pos(tm.ssl), send: pos(tm.send), wait: pos(tm.wait), receive: pos(tm.receive) },
      reqHeaders: nv(q.headers), resHeaders: nv(s.headers), query: nv(q.queryString), reqCookies: nv(q.cookies), resCookies: nv(s.cookies),
      post: q.postData ? { mime: String(q.postData.mimeType || ''), text: typeof q.postData.text === 'string' ? q.postData.text : '', params: nv(q.postData.params) } : null,
      mime: String(c.mimeType || '').split(';')[0].trim(), body: typeof c.text === 'string' ? c.text : null, b64: String(c.encoding || '').toLowerCase() === 'base64', size: num(c.size),
      transfer: num(s._transferSize) > 0 ? num(s._transferSize) : (num(s.headersSize) > 0 ? num(s.headersSize) : 0) + (num(s.bodySize) > 0 ? num(s.bodySize) : 0),
      ip: String(x.serverIPAddress || '').replace(/^\[|\]$/g, ''), redirect: String(s.redirectURL || ''), rtype: String(x._resourceType || ''), page: String(x.pageref || ''),
      init: x._initiator && typeof x._initiator === 'object' ? String(x._initiator.url || x._initiator.type || '') : '',
    };
    if (!e.time) e.time = Object.values(e.timings).reduce((a, b) => a + b, 0);
    e.type = typeOf(e);
    entries.push(e);
  }
  entries.sort((a, b) => (a.start || 0) - (b.start || 0));
  entries.forEach((e, i) => { e.i = i; });
  /* (a loop, not Math.min(...list): an archive of 150 000 requests is more arguments than a call can take) */
  let t0 = Infinity; for (const e of entries) if (e.start < t0) t0 = e.start;
  if (t0 === Infinity) t0 = 0;
  const end = entries.reduce((m, e) => Math.max(m, isNaN(e.start) ? 0 : e.start - t0 + e.time), 0);
  const pages = arr(log.pages).filter(p => p && typeof p === 'object').map(p => ({ id: String(p.id || ''), title: String(p.title || ''), onLoad: pos(p.pageTimings && p.pageTimings.onLoad), dcl: pos(p.pageTimings && p.pageTimings.onContentLoad) }));
  const creator = log.creator ? `${log.creator.name || ''} ${log.creator.version || ''}`.trim() : '';
  const browser = log.browser ? `${log.browser.name || ''} ${log.browser.version || ''}`.trim() : '';
  return { entries, t0, end, pages, creator, browser, version: String(log.version || '') };
}
function open(buf, name = '') { const V = parse(D() ? D().text(buf) : new TextDecoder().decode(buf)); V.name = name; return V; }

/* the entries shown: the type, the search (address, method, status, type) and the order */
function filtered(V, ui) {
  const q = D().fold(ui.q.trim());
  const out = V.entries.filter(e => (ui.type === 'all' || e.type === ui.type) && (!q || D().fold(`${e.url} ${e.method} ${e.status} ${e.mime} ${e.ip}`).includes(q)) && (!ui.errors || e.status >= 400 || e.status === 0));
  const k = ui.sort, dir = ui.dir;
  if (k && k !== 'start') out.sort((a, b) => dir * (k === 'status' ? a.status - b.status : k === 'size' ? (a.transfer || a.size) - (b.transfer || b.size) : k === 'time' ? a.time - b.time : k === 'name' ? a.path.localeCompare(b.path) : k === 'type' ? a.type.localeCompare(b.type) : a.i - b.i) || a.i - b.i);
  else if (dir < 0) out.reverse();
  return out.map(e => e.i);
}
const statusCls = s => (s === 0 ? 'fail' : s >= 500 ? 'fail' : s >= 400 ? 'warn' : s >= 300 ? 'redir' : 'ok');
const lastPart = p => { const s = p.replace(/[?#].*$/, ''); const k = s.replace(/\/+$/, '').lastIndexOf('/'); return s.slice(k + 1) || s || '/'; };
const PHASES = () => [['blocked', t('Waiting to start')], ['dns', t('DNS lookup')], ['connect', t('Connecting')], ['ssl', t('Secure connection')], ['send', t('Sending')], ['wait', t('Waiting for the server')], ['receive', t('Downloading')]];
/* a body: JSON as a tree, text in the colours of its language, a picture as itself, the rest as a hex dump */
function bodyHtml(text, b64, mime, ui) {
  const dd = D(), esc = dd.esc, m = String(mime || '').toLowerCase();
  if (text == null || text === '') return `<p class="dd-faint">${esc(t('The archive has no copy of it.'))}</p>`;
  if (b64 && /^image\/(png|jpe?g|gif|webp|avif|bmp|x-icon|vnd\.microsoft\.icon)$/.test(m) && text.length < 12e6) return `<img class="har-img" alt="" src="data:${esc(m)};base64,${esc(text.replace(/[^A-Za-z0-9+/=]/g, ''))}">`;
  let s = text;
  if (b64) { try { const bin = atob(text.replace(/\s+/g, '')), b = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) b[i] = bin.charCodeAt(i); if (!/^(text\/|application\/(json|xml|javascript))|\+json|\+xml|svg/.test(m)) return `<pre class="dd-pre">${esc(dd.hexDump(b, 4096))}</pre>`; s = new TextDecoder().decode(b); } catch { return `<p class="dd-faint">${esc(t("Its content couldn't be decoded."))}</p>`; } }
  if (/json/.test(m) || /^\s*[[{]/.test(s.slice(0, 50))) { try { const tr = dd.tree(JSON.parse(s), { open: 2 }); (ui.trees || (ui.trees = [])).push(tr); return tr.html; } catch { /* not JSON after all */ } }
  const cut = s.length > 200000, lang = /html/.test(m) ? 'html' : /xml|svg/.test(m) ? 'xml' : /css/.test(m) ? 'css' : /javascript|ecmascript/.test(m) ? 'js' : '';
  const shown = cut ? s.slice(0, 200000) : s;
  return `<pre class="dd-pre">${lang && R.md ? R.md.highlight(shown, lang) : esc(shown)}</pre>${cut ? `<p class="dd-faint">${esc(t('Showing the first {n} characters.', { n: dd.num(200000) }))}</p>` : ''}`;
}
const pairs = (list, empty) => (list.length ? `<dl class="dd-pairs">${list.map(([k, v]) => `<dt>${D().esc(k)}</dt><dd>${D().esc(v)}</dd>`).join('')}</dl>` : `<p class="dd-faint">${D().esc(empty)}</p>`);

function render(d, ctx) {
  const V = d.view, dd = D(), esc = dd.esc, ui = d.ui || (d.ui = { q: '', type: 'all', errors: false, sort: 'start', dir: 1, sel: null, tab: 'headers' });
  const total = V.end || 1;
  const counts = {}; for (const e of V.entries) counts[e.type] = (counts[e.type] || 0) + 1;
  const errs = V.entries.filter(e => e.status >= 400 || e.status === 0).length;
  const transfer = V.entries.reduce((s, e) => s + (e.transfer || 0), 0), size = V.entries.reduce((s, e) => s + (e.size > 0 ? e.size : 0), 0);
  const page = V.pages[0];
  ctx.body.className = 'pages';
  ctx.body.innerHTML = `<div class="pg md-body wide dd-pg har-pg">
    <header class="dd-head">
      <div class="dd-bar">
        <label class="lg-q dd-q">${dd.ICON('search')}<input type="search" placeholder="${esc(t('Filter the addresses'))}" value="${esc(ui.q)}" spellcheck="false" aria-label="${esc(t('Filter the addresses'))}"></label>
        <span class="dd-count" aria-live="polite"></span><span class="sb-sp"></span>
        <button class="btn sec sm" data-harcsv title="${esc(t('Save the requests shown as a CSV file'))}">${dd.ICON('down')}${esc(t('Export as CSV'))}</button>
      </div>
      <div class="dd-chips" role="group" aria-label="${esc(t('Type'))}">${TYPES().filter(([k]) => k === 'all' || counts[k]).map(([k, l]) => `<button class="lg-f${ui.type === k ? ' on' : ''}" data-hartype="${k}" aria-pressed="${ui.type === k}">${esc(l)}<em>${dd.num(k === 'all' ? V.entries.length : counts[k])}</em></button>`).join('')}${errs ? `<button class="lg-f har-err${ui.errors ? ' on' : ''}" data-harerr aria-pressed="${ui.errors}"><i></i>${esc(t('Errors'))}<em>${dd.num(errs)}</em></button>` : ''}</div>
      <p class="dd-note">${dd.ICON('shield')}<span>${esc(t('A HAR file holds everything the page sent and received, cookies and passwords included: share it only with people you trust.'))}</span></p>
    </header>
    ${dd.cards([[t('Requests'), dd.num(V.entries.length)], [t('Transferred'), dd.bytes(transfer)], [t('Resources'), dd.bytes(size)], [t('Total time'), dd.ms(V.end)], page && page.onLoad ? [t('Loaded'), dd.ms(page.onLoad)] : null, errs ? [t('Errors'), dd.num(errs), 'neg'] : null])}
    <div class="dd-body"></div>
  </div>`;
  const root = ctx.body.querySelector('.har-pg'), count = root.querySelector('.dd-count');
  const sorts = { status: t('Status'), method: t('Method'), name: t('Name'), type: t('Type'), size: t('Size'), time: t('Time'), start: t('Waterfall') };
  const L = dd.list(root.querySelector('.dd-body'), {
    ui, label: d.name, cls: 'har-tbl',
    cols: [{ k: 'status', label: sorts.status, cls: 'har-s', sort: 1 }, { k: 'method', label: sorts.method, cls: 'har-m' }, { k: 'name', label: sorts.name, sort: 1 }, { k: 'type', label: sorts.type, cls: 'har-t', sort: 1 }, { k: 'size', label: sorts.size, cls: 'har-z', sort: 1 }, { k: 'time', label: sorts.time, cls: 'har-z', sort: 1 }, { k: 'start', label: sorts.start, cls: 'har-w', sort: 1 }],
    sortKey: () => ui.sort, sortDir: () => ui.dir,
    onSort: k => { if (ui.sort === k) ui.dir = -ui.dir; else { ui.sort = k; ui.dir = k === 'size' || k === 'time' ? -1 : 1; } R.sound && R.sound('tab_switch'); render(d, ctx); },
    rows: () => shown || filtered(V, ui),
    rowCls: i => statusCls(V.entries[i].status),
    row: i => {
      const e = V.entries[i], x = isNaN(e.start) ? 0 : (e.start - V.t0) / total * 100, w = Math.max(.4, e.time / total * 100);
      return `<td class="har-s"><span class="har-st ${statusCls(e.status)}">${e.status || esc(t('Failed'))}</span></td><td class="har-m">${esc(e.method)}</td><td class="har-n" title="${esc(e.url)}"><b>${esc(lastPart(e.path))}</b><small>${esc(e.host)}</small></td><td class="har-t">${esc((TYPES().find(x2 => x2[0] === e.type) || [0, e.type])[1])}</td><td class="har-z">${e.transfer ? dd.bytes(e.transfer) : e.size > 0 ? dd.bytes(e.size) : '—'}</td><td class="har-z">${dd.ms(e.time)}</td><td class="har-w"><i style="left:${Math.min(99.6, x).toFixed(2)}%;width:${Math.min(100 - Math.min(99.6, x), w).toFixed(2)}%"></i></td>`;
    },
    detailTitle: i => `<span class="har-st ${statusCls(V.entries[i].status)}">${V.entries[i].status || esc(t('Failed'))}</span> ${esc(V.entries[i].method)}`,
    detail: i => detail(V, V.entries[i], ui),
    wire: box => { for (const tr of ui.trees || []) tr.wire(box); },
    empty: () => `<div class="es es-sm"><b>${esc(t('Nothing found'))}</b><p>${esc(t('No request matches the filters.'))}</p></div>`,
  });
  /* the requests shown, worked out once for the count and the list */
  let shown = null;
  const paint = keep => { shown = filtered(V, ui); const n = shown.length; count.textContent = n === V.entries.length ? '' : (n === 1 ? t('{n} request', { n: 1 }) : t('{n} requests', { n: dd.num(n) })); L.paint(keep); shown = null; ctx.refind(); };
  dd.typed(root.querySelector('.dd-q input'), v => { ui.q = v; paint(); }, 120);
  root.addEventListener('click', e => {
    const ty = e.target.closest('[data-hartype]'); if (ty) { ui.type = ty.dataset.hartype; R.sound && R.sound('tab_switch'); root.querySelectorAll('[data-hartype]').forEach(b => { const on = b === ty; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); }); paint(); return; }
    const er = e.target.closest('[data-harerr]'); if (er) { ui.errors = !ui.errors; er.classList.toggle('on', ui.errors); er.setAttribute('aria-pressed', ui.errors); R.sound && R.sound('tab_switch'); paint(); return; }
    const tb = e.target.closest('[data-hartab]'); if (tb) { ui.tab = tb.dataset.hartab; R.sound && R.sound('tab_switch'); L.select(ui.sel); return; }
    if (e.target.closest('[data-harcopy]') && ui.sel != null) { const en = V.entries[ui.sel]; if (navigator.clipboard) navigator.clipboard.writeText(en.url).then(() => R.toast && R.toast(t('Copied to the clipboard'), { sound: 'copy' }), () => {}); return; }
    if (e.target.closest('[data-harcsv]')) {
      const rows = filtered(V, ui).map(i => V.entries[i]);
      const out = [[t('Start'), t('Method'), t('Address'), t('Status'), t('Type'), 'MIME', t('Transferred'), t('Size'), t('Time') + ' (ms)', t('Remote address')], ...rows.map(e2 => [e2.startText, e2.method, e2.url, e2.status, e2.type, e2.mime, e2.transfer, e2.size, Math.round(e2.time * 10) / 10, e2.ip])];
      ctx.save(new TextEncoder().encode(R.oxml.csv(out)), `${d.name.replace(/\.[^.]+$/, '')}.csv`, { name: 'CSV', extensions: ['csv'] }, 'text/csv');
    }
  });
  paint(true);
  const stats = [[dd.num(V.entries.length), V.entries.length === 1 ? t('request') : t('requests')], [dd.bytes(transfer), t('transferred')], [dd.ms(V.end), t('in total')]];
  return { stats, toc: [] };
}
function detail(V, e, ui) {
  const dd = D(), esc = dd.esc;
  ui.trees = [];
  const total = Math.max(1, Object.values(e.timings).reduce((a, b) => a + b, 0));
  const tabs = [['headers', t('Headers')], ['payload', e.post || e.query.length ? t('Sent') : ''], ['response', t('Response')], ['cookies', e.reqCookies.length || e.resCookies.length ? t('Cookies') : ''], ['timing', t('Timing')]].filter(x => x[1]);
  const tab = tabs.some(x => x[0] === ui.tab) ? ui.tab : 'headers';
  let body = '';
  if (tab === 'headers') body = `<h4>${esc(t('Response headers'))}</h4>${pairs(e.resHeaders, t('None'))}<h4>${esc(t('Request headers'))}</h4>${pairs(e.reqHeaders, t('None'))}`;
  else if (tab === 'payload') body = `${e.query.length ? `<h4>${esc(t('Query'))}</h4>${pairs(e.query, '')}` : ''}${e.post ? `<h4>${esc(t('Body'))}${e.post.mime ? ` <small>${esc(e.post.mime)}</small>` : ''}</h4>${e.post.params.length ? pairs(e.post.params, '') : bodyHtml(e.post.text, false, e.post.mime, ui)}` : ''}`;
  else if (tab === 'response') body = `<h4>${esc(e.mime || t('Response'))}${e.size > 0 ? ` <small>${dd.bytes(e.size)}</small>` : ''}</h4>${bodyHtml(e.body, e.b64, e.mime, ui)}`;
  else if (tab === 'cookies') body = `${e.reqCookies.length ? `<h4>${esc(t('Sent'))}</h4>${pairs(e.reqCookies, '')}` : ''}${e.resCookies.length ? `<h4>${esc(t('Received'))}</h4>${pairs(e.resCookies, '')}` : ''}`;
  else body = `<div class="har-tm">${PHASES().map(([k, l]) => (e.timings[k] ? `<div class="har-ph"><span>${esc(l)}</span><i><b class="ph-${k}" style="width:${(e.timings[k] / total * 100).toFixed(1)}%"></b></i><em>${dd.ms(e.timings[k])}</em></div>` : '')).join('') || `<p class="dd-faint">${esc(t('The archive has no timings for it.'))}</p>`}</div>`;
  return `<p class="har-url"><span>${esc(e.url)}</span><button class="tb" data-harcopy title="${esc(t('Copy the address'))}" aria-label="${esc(t('Copy the address'))}">${dd.ICON('copy')}</button></p>
    <div class="dd-kvs">${dd.kv(t('Status'), `${e.status || t('Failed')} ${e.statusText}`.trim())}${dd.kv(t('Time'), dd.ms(e.time))}${dd.kv(t('Transferred'), e.transfer ? dd.bytes(e.transfer) : '')}${dd.kv(t('Size'), e.size > 0 ? dd.bytes(e.size) : '')}${dd.kv(t('Remote address'), e.ip, true)}${dd.kv(t('Protocol'), e.http, true)}${dd.kv(t('Started'), isNaN(e.start) ? '' : dd.when(e.start))}${dd.kv(t('Redirects to'), e.redirect, true)}${dd.kv(t('Started by'), e.init, true)}</div>
    <div class="dd-tabs" role="tablist">${tabs.map(([k, l]) => `<button role="tab" class="lg-f${tab === k ? ' on' : ''}" data-hartab="${k}" aria-selected="${tab === k}">${esc(l)}</button>`).join('')}</div>${body}`;
}

/* ---------- the preview's sample: a page load ---------- */
function sample() {
  const t0 = Date.UTC(2026, 10, 29, 9, 30, 0);
  const H = (o) => Object.entries(o).map(([name, value]) => ({ name, value }));
  const mk = (i, at, method, url, status, mime, size, time, body, extra = {}) => ({
    startedDateTime: new Date(t0 + at).toISOString(), time, serverIPAddress: '93.184.216.34', _resourceType: extra.rt,
    request: { method, url, httpVersion: 'h2', headers: H({ ':authority': 'example.org', accept: '*/*', 'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Edg/131.0' }), queryString: extra.q || [], cookies: [], headersSize: -1, bodySize: extra.post ? extra.post.length : 0, ...(extra.post ? { postData: { mimeType: 'application/json', text: extra.post } } : {}) },
    response: { status, statusText: { 200: 'OK', 201: 'Created', 304: 'Not Modified', 404: 'Not Found' }[status] || '', httpVersion: 'h2', headers: H({ 'content-type': mime, 'cache-control': 'max-age=3600', server: 'ECS (dcb/7F3B)' }), cookies: extra.cookies || [], content: { size, mimeType: mime, ...(body != null ? { text: body } : {}) }, redirectURL: '', headersSize: -1, bodySize: size, _transferSize: Math.round(size * .42) + 310 },
    timings: { blocked: 1.2, dns: i ? -1 : 14, connect: i ? -1 : 22, ssl: i ? -1 : 16, send: .3, wait: time * .6, receive: time * .4 - (i ? 0 : 52) },
    pageref: 'page_1',
  });
  const entries = [
    mk(0, 0, 'GET', 'https://example.org/', 200, 'text/html', 5120, 182, '<!doctype html>\n<html lang="en">\n<head>\n  <title>Example</title>\n  <link rel="stylesheet" href="/styles.css">\n</head>\n<body>\n  <h1>Hello</h1>\n  <script src="/app.js"></script>\n</body>\n</html>\n', { rt: 'document' }),
    mk(1, 196, 'GET', 'https://example.org/styles.css', 200, 'text/css', 2310, 38, 'body { margin: 0; font-family: system-ui; }\n.hero { min-height: 80vh; }\n', { rt: 'stylesheet' }),
    mk(2, 198, 'GET', 'https://example.org/app.js', 200, 'application/javascript', 11840, 64, "const hero = document.querySelector('.hero');\nfetch('/api/session').then(r => r.json());\n", { rt: 'script' }),
    mk(3, 270, 'GET', 'https://example.org/logo.svg', 304, 'image/svg+xml', 0, 22, null, { rt: 'image' }),
    mk(4, 300, 'GET', 'https://example.org/api/session?lang=en&v=2', 200, 'application/json', 412, 96, JSON.stringify({ user: { id: 42, name: 'Ana' }, features: ['reader', 'store'], expires: '2026-11-29T10:30:00Z' }), { rt: 'fetch', q: [{ name: 'lang', value: 'en' }, { name: 'v', value: '2' }], cookies: [{ name: 'sid', value: 'f3a9…' }] }),
    mk(5, 420, 'POST', 'https://example.org/api/events', 201, 'application/json', 48, 71, '{"ok":true}', { rt: 'fetch', post: JSON.stringify({ event: 'view', page: '/' }) }),
    mk(6, 460, 'GET', 'https://example.org/fonts/onest.woff2', 200, 'font/woff2', 28400, 54, null, { rt: 'font' }),
    mk(7, 520, 'GET', 'https://example.org/favicon.ico', 404, 'text/html', 310, 18, '<h1>Not found</h1>', { rt: 'other' }),
  ];
  const har = { log: { version: '1.2', creator: { name: 'Microsoft Edge', version: '131.0' }, pages: [{ startedDateTime: new Date(t0).toISOString(), id: 'page_1', title: 'https://example.org/', pageTimings: { onContentLoad: 310, onLoad: 590 } }], entries } };
  return new TextEncoder().encode(JSON.stringify(har, null, 1)).buffer;
}

R.har = { parse, open, render, filtered, typeOf, sample };
})();
