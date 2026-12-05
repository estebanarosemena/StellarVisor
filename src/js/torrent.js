/* StellarVisor · torrent files (R.torrent): what a .torrent would download, read and never acted on. Its name, size,
   every file in its folders with its size, the trackers and web seeds it names, the piece size and count, whether it
   is private, who made it and when, its comment, and its info hash (v1 SHA-1 and, for v2 torrents, the SHA-256 one)
   with the magnet link made from it, to copy. Nothing contacts a tracker or a peer. The bencode reader is bounded
   (depth, count, string sizes) and pure (tools/test.mjs). */
'use strict';
(() => {
const R = window.R = window.R || {};
const t = (s, v) => R.t(s, v);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const u8 = b => (b instanceof Uint8Array ? b : ArrayBuffer.isView(b) ? new Uint8Array(b.buffer, b.byteOffset, b.byteLength) : new Uint8Array(b));
const bad = () => new Error(t("It isn't a torrent file, or it's damaged."));
const utf8 = new TextDecoder('utf-8');
const MAX_FILES = 100000;

/* ---------- bencode: byte strings stay bytes (Uint8Array); a dict remembers where its raw bytes are (the info hash) ---------- */
function bdecode(buf) {
  const b = u8(buf); let p = 0, items = 0;
  const num = end => { let s = ''; while (p < b.length && b[p] !== end && s.length < 40) s += String.fromCharCode(b[p++]); if (b[p] !== end || !/^-?\d+$/.test(s)) throw bad(); p++; return s; };
  const val = depth => {
    if (depth > 64 || ++items > 2e6 || p >= b.length) throw bad();
    const c = b[p];
    if (c === 0x69) { p++; const s = num(0x65), n = Number(s); return Number.isSafeInteger(n) ? n : BigInt(s); }
    if (c === 0x6C) { p++; const a = []; while (p < b.length && b[p] !== 0x65) a.push(val(depth + 1)); if (b[p] !== 0x65) throw bad(); p++; return a; }
    if (c === 0x64) {
      const start = p; p++; const o = new Map();
      while (p < b.length && b[p] !== 0x65) { const k = val(depth + 1); if (!(k instanceof Uint8Array)) throw bad(); o.set(utf8.decode(k), val(depth + 1)); }
      if (b[p] !== 0x65) throw bad(); p++;
      o.raw = [start, p]; return o;
    }
    if (c >= 0x30 && c <= 0x39) { const n = +num(0x3A); if (n < 0 || p + n > b.length) throw bad(); const s = b.subarray(p, p + n); p += n; return s; }
    throw bad();
  };
  const root = val(0);
  return { root, end: p };
}
const S = v => (v instanceof Uint8Array ? utf8.decode(v) : typeof v === 'number' || typeof v === 'bigint' ? String(v) : '');
const N = v => (typeof v === 'number' ? v : typeof v === 'bigint' ? Number(v) : 0);
const hex = b => [...b].map(x => x.toString(16).padStart(2, '0')).join('');
/* a creation date (seconds) as ms, or 0 when it isn't one a date can hold */
const date = s => (s > 0 && s * 1000 <= 8.64e15 ? s * 1000 : 0);
/* the files: v1 ("files" with "path" lists, or one "length"), else v2's "file tree" */
function parse(buf) {
  const b = u8(buf), { root } = bdecode(b);
  if (!(root instanceof Map)) throw bad();
  const info = root.get('info'); if (!(info instanceof Map)) throw bad();
  const T = { name: S(info.get('name.utf-8') || info.get('name')), pieceLen: N(info.get('piece length')), pieces: info.get('pieces') instanceof Uint8Array ? info.get('pieces').length / 20 : 0,
    private: N(info.get('private')) === 1, version: N(info.get('meta version')) || 1, files: [], trackers: [], seeds: [], comment: S(root.get('comment.utf-8') || root.get('comment')), by: S(root.get('created by')), date: date(N(root.get('creation date'))), raw: info.raw, truncated: false };
  const files = info.get('files');
  if (Array.isArray(files)) {
    for (const f of files) {
      if (T.files.length >= MAX_FILES) { T.truncated = true; break; }
      if (!(f instanceof Map)) continue;
      const pl = f.get('path.utf-8') || f.get('path'), path = (Array.isArray(pl) ? pl : []).map(S).filter(Boolean);
      if (/p/.test(S(f.get('attr')))) continue;   /* padding files (BEP 47) */
      T.files.push({ path: path.join('/'), size: N(f.get('length')) });
    }
  } else if (info.has('length')) T.files.push({ path: T.name, size: N(info.get('length')) });
  else if (info.get('file tree') instanceof Map) {
    const walk = (m, pre, depth) => {
      if (depth > 64) return;
      for (const [k, v] of m) {
        if (T.files.length >= MAX_FILES) { T.truncated = true; return; }
        if (!(v instanceof Map)) continue;
        if (k === '' && v.get('length') != null) { T.files.push({ path: pre, size: N(v.get('length')) }); continue; }
        walk(v, pre ? `${pre}/${k}` : k, depth + 1);
      }
    };
    walk(info.get('file tree'), '', 0);
    if (T.files.length === 1 && T.files[0].path === T.name) { /* one file */ }
  }
  if (Array.isArray(files) || info.get('file tree') instanceof Map) T.folder = true;
  const seen = new Set(), add = u => { const s = S(u).trim(); if (s && !seen.has(s) && seen.size < 500) { seen.add(s); T.trackers.push(s); } };
  if (root.has('announce')) add(root.get('announce'));
  for (const tier of Array.isArray(root.get('announce-list')) ? root.get('announce-list') : []) for (const u of Array.isArray(tier) ? tier : [tier]) add(u);
  const ul = root.get('url-list'); for (const u of Array.isArray(ul) ? ul : ul ? [ul] : []) { const s = S(u).trim(); if (s && T.seeds.length < 200) T.seeds.push(s); }
  T.size = T.files.reduce((s, f) => s + f.size, 0);
  if (root.has('piece layers') && T.version < 2) T.version = 2;
  T.hybrid = T.version === 2 && info.has('pieces');
  return T;
}
async function hashes(buf, T) {
  const b = u8(buf), info = b.subarray(T.raw[0], T.raw[1]), out = {};
  if (!(globalThis.crypto && crypto.subtle)) return out;
  if (T.version === 1 || T.hybrid) out.v1 = hex(new Uint8Array(await crypto.subtle.digest('SHA-1', info)));
  if (T.version === 2) out.v2 = hex(new Uint8Array(await crypto.subtle.digest('SHA-256', info)));
  return out;
}
const magnet = (T, h) => {
  const xt = [h.v1 ? `xt=urn:btih:${h.v1}` : '', h.v2 ? `xt=urn:btmh:1220${h.v2}` : ''].filter(Boolean);
  if (!xt.length) return '';
  return `magnet:?${xt.join('&')}${T.name ? `&dn=${encodeURIComponent(T.name)}` : ''}${T.trackers.slice(0, 10).map(u => `&tr=${encodeURIComponent(u)}`).join('')}`;
};

/* ---------- the view ---------- */
async function open(buf) {
  const T = parse(buf);
  try { T.hash = await hashes(buf, T); } catch { T.hash = {}; }
  T.magnet = magnet(T, T.hash);
  return T;
}
const SHOW = 2000;
function render(d, ctx) {
  const T = d.view, n = T.files.length, loc = R.i18n ? R.i18n.locale : 'en-US';
  const fact = (k, v, mono) => v ? `<div><dt>${esc(k)}</dt><dd${mono ? ' class="kx-mono"' : ''}>${v}</dd></div>` : '';
  /* one collator for every comparison: localeCompare with options builds one each time (20,000 files: 13 s, not 0.4 s) */
  const col = new Intl.Collator(loc, { numeric: true }), files = T.files.slice().sort((a, b) => col.compare(a.path, b.path));
  ctx.body.className = 'pages';
  ctx.body.innerHTML = `<div class="pg md-body wide kx-pg">
    <header class="kx-head"><span class="kx-ic">${R.ic ? R.ic('down') : ''}</span><div><h1>${esc(T.name || d.name)}</h1><p class="kx-sub">${esc([n === 1 ? t('{n} file', { n: 1 }) : t('{n} files', { n: R.num(n) }), R.bytes(T.size), T.private ? t('Private') : ''].filter(Boolean).join(' · '))}</p></div></header>
    <div class="kx-acts">${T.magnet ? `<button class="btn sec sm" data-tr="magnet">${esc(t('Copy the magnet link'))}</button>` : ''}${T.hash.v1 || T.hash.v2 ? `<button class="btn sec sm" data-tr="hash">${esc(t('Copy the info hash'))}</button>` : ''}</div>
    <dl class="kx-facts">
      ${fact(t('Info hash'), esc(T.hash.v1 || ''), true)}${fact(t('Info hash (v2)'), esc(T.hash.v2 || ''), true)}
      ${fact(t('Pieces'), T.pieceLen ? esc(t('{n} of {size}', { n: R.num(T.pieces || Math.ceil(T.size / T.pieceLen)), size: R.bytes(T.pieceLen) })) : '')}
      ${fact(t('Version'), esc(T.hybrid ? t('Hybrid (v1 and v2)') : T.version === 2 ? 'v2' : 'v1'))}
      ${fact(t('Private'), T.private ? esc(t('Yes: only its own trackers find peers')) : '')}
      ${fact(t('Made with'), esc(T.by))}${fact(t('Made on'), T.date ? esc(new Date(T.date).toLocaleString(loc)) : '')}
      ${fact(t('Comment'), esc(T.comment))}
    </dl>
    ${T.trackers.length ? `<h2 class="kx-h">${esc(t('Trackers'))} <small>${R.num(T.trackers.length)}</small></h2><ul class="kx-ul">${T.trackers.map(u => `<li class="kx-mono">${esc(u)}</li>`).join('')}</ul>` : ''}
    ${T.seeds.length ? `<h2 class="kx-h">${esc(t('Web seeds'))} <small>${R.num(T.seeds.length)}</small></h2><ul class="kx-ul">${T.seeds.map(u => `<li class="kx-mono">${esc(u)}</li>`).join('')}</ul>` : ''}
    <h2 class="kx-h">${esc(t('Files'))} <small>${R.num(n)}</small></h2>
    <table class="kx-tbl"><thead><tr><th>${esc(t('Name'))}</th><th class="num">${esc(t('Size'))}</th></tr></thead><tbody>${files.slice(0, SHOW).map(f => `<tr><td class="kx-mono">${esc(f.path)}</td><td class="num">${R.bytes(f.size)}</td></tr>`).join('')}</tbody></table>
    ${n > SHOW || T.truncated ? `<p class="kx-foot">${esc(t('The first {n} files are listed.', { n: R.num(SHOW) }))}</p>` : ''}
    <p class="kx-foot">${esc(t('StellarVisor only reads the torrent: nothing is downloaded and no tracker is contacted.'))}</p>
  </div>`;
  ctx.body.querySelector('.kx-pg').addEventListener('click', e => {
    const a = e.target.closest('[data-tr]'); if (!a) return;
    const v = a.dataset.tr === 'magnet' ? T.magnet : T.hash.v1 || T.hash.v2;
    if (v && navigator.clipboard) navigator.clipboard.writeText(v).then(() => R.toast && R.toast(t('Copied'), { sub: v.length > 80 ? `${v.slice(0, 80)}…` : v, sound: 'copy' }), () => {});
  });
  return { stats: [[R.num(n), n === 1 ? t('file') : t('files')], [R.bytes(T.size), t('size')], [R.num(T.trackers.length), T.trackers.length === 1 ? t('tracker') : t('trackers')]], toc: [] };
}
/* a bencoder, for the preview's sample (and the tests) */
function bencode(v) {
  const parts = [], te = new TextEncoder(), put = x => {
    if (typeof x === 'number') parts.push(te.encode(`i${Math.trunc(x)}e`));
    else if (typeof x === 'string') { const s = te.encode(x); parts.push(te.encode(`${s.length}:`), s); }
    else if (x instanceof Uint8Array) { parts.push(te.encode(`${x.length}:`), x); }
    else if (Array.isArray(x)) { parts.push(te.encode('l')); x.forEach(put); parts.push(te.encode('e')); }
    else { parts.push(te.encode('d')); for (const k of Object.keys(x).sort()) { put(k); put(x[k]); } parts.push(te.encode('e')); }
  };
  put(v);
  const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0)); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}
function sample() {
  const files = [['Harbor timelapse 4K.mp4', 734003200], ['Harbor timelapse 1080p.mp4', 209715200], ['Subtitles/English.srt', 4312], ['Subtitles/Español.srt', 4520], ['README.txt', 1200]];
  const pl = 1048576, total = files.reduce((s, f) => s + f[1], 0), pieces = new Uint8Array(Math.ceil(total / pl) * 20);
  for (let i = 0; i < pieces.length; i++) pieces[i] = (i * 73 + 41) & 255;
  return bencode({ announce: 'udp://tracker.example.org:1337/announce', 'announce-list': [['udp://tracker.example.org:1337/announce'], ['https://tracker.example.net/announce']], comment: 'A sample torrent made by StellarVisor', 'created by': 'StellarVisor', 'creation date': 1764806400,
    info: { name: 'Harbor timelapse', 'piece length': pl, pieces, files: files.map(([p, n]) => ({ length: n, path: p.split('/') })) }, 'url-list': ['https://mirror.example.org/harbor/'] }).buffer;
}
R.torrent = { bdecode, parse, hashes, magnet, open, render, sample, bencode };
})();
