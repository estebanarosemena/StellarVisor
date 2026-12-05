/* StellarVisor · what the music player (js/audio.js) is given besides songs:
   - playlists (R.playlist): .m3u and .m3u8 (with #EXTINF titles and lengths), .pls, .xspf, .wpl (Windows Media
     Player) and .cue sheets (each track a place in one file). Paths are resolved against the playlist's folder
     (relative, absolute, file:// URLs, either slash); addresses on the internet are kept in the list and shown as not
     playable (StellarVisor plays files on this PC only). Bounded to 10 000 entries.
   - AIFF (R.aiff): the webview can't play it, so its samples are copied into a WAV (8 to 32-bit integers, 32 and
     64-bit floats, big- or little-endian AIFF-C), which it plays; nothing is re-encoded.
   Both are pure (tools/test.mjs). */
'use strict';
(() => {
const R = window.R = window.R || {};
const MAX = 10000;
const extOf = n => { const m = /\.([^.\\/]+)$/.exec(n || ''); return m ? m[1].toLowerCase() : ''; };
const LISTS = new Set(['m3u', 'm3u8', 'pls', 'xspf', 'wpl', 'cue']);
const isList = name => LISTS.has(extOf(name));

/* ---------- playlists ---------- */
/* (a number past Unicode's last, &#99999999;, is a replacement character: String.fromCodePoint threw on it) */
const charOf = c => (c <= 0x10FFFF ? String.fromCodePoint(c) : '�');
const decodeXml = s => s.replace(/&(lt|gt|quot|apos|amp|#\d+|#x[0-9a-f]+);/gi, (_, e) => ({ lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' })[e.toLowerCase()] ?? charOf(/^#x/i.test(e) ? parseInt(e.slice(2), 16) : +e.slice(1)));
/* what lies between each <tag ...> and the next </tag>, in one pass: a lazy [\s\S]*? scanned to the end of the text
   from every opening left unclosed (30 000 "<track>" took 10 s) */
function blocks(src, tag, max) {
  const open = new RegExp(`<${tag}\\b[^<>]*>`, 'gi'), close = new RegExp(`</${tag}>`, 'gi'), out = [];
  for (let m; out.length < max && (m = open.exec(src));) {
    close.lastIndex = open.lastIndex; const c = close.exec(src); if (!c) break;
    out.push(src.slice(open.lastIndex, c.index)); open.lastIndex = close.lastIndex;
  }
  return out;
}
const inner = (src, tag) => { const b = blocks(src, tag, 1); return b.length ? b[0] : null; };
/* each entry: { ref (a path or an address as written), title, dur (s), start (s, a cue track) } */
function parse(text, name) {
  const e = extOf(name), src = String(text || '').replace(/^\uFEFF/, ''), out = [];
  if (e === 'pls') {
    const files = {}, titles = {}, lens = {};
    for (const l of src.split(/\r?\n/)) { const m = /^\s*(File|Title|Length)(\d+)\s*=\s*(.*)$/i.exec(l); if (!m) continue; const k = m[1].toLowerCase(), i = +m[2]; (k === 'file' ? files : k === 'title' ? titles : lens)[i] = m[3].trim(); }
    for (const i of Object.keys(files).map(Number).sort((a, b) => a - b).slice(0, MAX)) out.push({ ref: files[i], title: titles[i] || '', dur: +lens[i] > 0 ? +lens[i] : 0 });
  } else if (e === 'xspf') {
    for (const tr of blocks(src, 'track', MAX)) {
      const loc = inner(tr, 'location'), tt = inner(tr, 'title'), du = /<duration>(\d+)<\/duration>/i.exec(tr);
      if (loc == null) continue;
      /* a location is a URI: a relative one is percent-encoded too (My%20Song.mp3) */
      let ref = decodeXml(loc.trim());
      if (!/^[a-z][a-z0-9+.-]*:/i.test(ref)) { try { ref = decodeURIComponent(ref); } catch { /* kept as written */ } }
      out.push({ ref, title: tt != null ? decodeXml(tt.trim()) : '', dur: du ? +du[1] / 1000 : 0 });
    }
  } else if (e === 'wpl') {
    /* (no "<" in the value, as in XML: an unclosed quote ran to the end of the text from every <media, 30 000 took 31 s) */
    for (const m of src.matchAll(/<media\b[^<>]*?\bsrc\s*=\s*"([^"<]*)"/gi)) { if (out.length >= MAX) break; out.push({ ref: decodeXml(m[1]), title: '', dur: 0 }); }
  } else if (e === 'cue') {
    let file = '', cur = null, perf = '';
    const unq = s => { s = s.trim(); const m = /^"(.*)"/.exec(s); return m ? m[1] : s.split(/\s+/)[0] || ''; };
    for (const raw of src.split(/\r?\n/)) {
      const l = raw.trim(), m = /^(\w+)\s+(.*)$/.exec(l); if (!m) continue;
      const k = m[1].toUpperCase(), v = m[2];
      if (k === 'FILE') { const q = /^"(.*)"\s*\w*$/.exec(v.trim()); file = q ? q[1] : v.trim().replace(/\s+\w+$/, ''); }
      else if (k === 'PERFORMER' && !cur) perf = unq(v);
      else if (k === 'TRACK') { cur = { ref: file, title: '', dur: 0, start: 0, performer: perf }; if (out.length < MAX) out.push(cur); }
      else if (k === 'TITLE' && cur) cur.title = unq(v);
      else if (k === 'PERFORMER' && cur) cur.performer = unq(v);
      else if (k === 'INDEX' && cur) { const x = /^0?1\s+(\d+):(\d+):(\d+)/.exec(v.trim()); if (x) cur.start = +x[1] * 60 + +x[2] + +x[3] / 75; }
    }
    for (let i = 0; i < out.length; i++) { const n = out[i + 1]; if (n && n.ref === out[i].ref && n.start > out[i].start) out[i].dur = n.start - out[i].start; if (out[i].performer && out[i].title) out[i].title = `${out[i].performer} – ${out[i].title}`; delete out[i].performer; }
  } else {
    let title = '', dur = 0;
    for (const raw of src.split(/\r?\n/)) {
      const l = raw.trim(); if (!l) continue;
      if (/^#EXTINF:/i.test(l)) { const m = /^#EXTINF:\s*(-?\d+(?:\.\d+)?)[^,]*,(.*)$/i.exec(l); dur = m && +m[1] > 0 ? +m[1] : 0; title = m ? m[2].trim() : ''; continue; }
      if (l[0] === '#') continue;
      if (out.length >= MAX) break;
      out.push({ ref: l, title, dur }); title = ''; dur = 0;
    }
  }
  return out.filter(x => x.ref);
}
/* a reference made a path on this PC (null for an address on the internet): relative to the playlist's folder,
   absolute (C:\..., /home/...), drive-relative (C:music\a.mp3, \Music\a.mp3) or a file: URL. On Windows a network
   share (\\server\share, file://server/share) or a device (\\.\..., \\?\...) is null too: the engine's media scheme
   never serves one, and only looking at it (a stat) would send the person's credentials to that server */
function resolve(ref, dir) {
  let s = String(ref).trim();
  const d = String(dir || '');
  if (/^file:/i.test(s)) {
    /* file:///C:/a, file://localhost/C:/a, file:/C:/a: a path on this PC; file://server/share/a: a share. What follows
       a ? or a # is the URL's own (a # in a name is written %23) */
    s = s.slice(5).replace(/[?#].*$/, '').replace(/^\/\/(localhost)?(?=\/)/i, '');
    try { s = decodeURIComponent(s); } catch { return null; }
    s = s.replace(/^\/([A-Za-z][:|])/, '$1').replace(/^([A-Za-z])\|/, '$1:');
  } else if (/^[a-z][a-z0-9+.-]+:\/\//i.test(s)) return null;
  const win = /\\/.test(d) || /^[A-Za-z]:/.test(d) || (!d && /^([A-Za-z]:|\\)/.test(s)), sep = win ? '\\' : '/';
  if (win) {
    s = s.replace(/^[\\/]{2}[?.][\\/](?=[A-Za-z]:[\\/])/, '');   /* \\?\C:\a and \\.\C:\a are C:\a */
    if (/^[\\/]{2}/.test(s)) return null;
    /* C:music\a.mp3: on the playlist's own drive, from its folder; on another drive, from that drive's top */
    if (/^[A-Za-z]:(?![\\/])/.test(s)) s = s.slice(0, 2).toLowerCase() === d.slice(0, 2).toLowerCase() ? s.slice(2) : `${s.slice(0, 2)}\\${s.slice(2)}`;
  }
  const abs = /^[A-Za-z]:[\\/]/.test(s) || /^[\\/]{2}/.test(s) || (!win && s.startsWith('/'));
  let p = abs ? s : `${d.replace(/[\\/]+$/, '')}${sep}${s.replace(/^[\\/]+/, '')}`;
  if (win && /^[\\/][^\\/]/.test(s)) p = `${d.slice(0, 2)}${s}`;   /* \Music\a.mp3: on the playlist's drive */
  p = win ? p.replace(/\//g, '\\') : p.replace(/\\/g, '/');
  if (win && /^\\\\/.test(p)) return null;   /* (the playlist itself on a share) */
  /* "." and ".." folded */
  const lead = win ? '' : p.startsWith('/') ? '/' : '';
  const parts = [];
  for (const x of p.slice(lead.length).split(sep)) { if (!x || x === '.') continue; if (x === '..') { if (parts.length > 1 || (parts.length && !/^[A-Za-z]:$/.test(parts[0]))) parts.pop(); continue; } parts.push(x); }
  return lead + parts.join(sep);
}

/* ---------- AIFF to WAV ---------- */
/* 80-bit extended float (the sample rate) */
function ext80(b, o) {
  const e = ((b[o] & 0x7F) << 8) | b[o + 1]; let m = 0; for (let i = 0; i < 8; i++) m = m * 256 + b[o + 2 + i];
  return e === 0 && m === 0 ? 0 : m * Math.pow(2, e - 16383 - 63);
}
function toWav(buf) {
  const b = buf instanceof Uint8Array ? buf : new Uint8Array(buf), dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const tag = (o, n = 4) => String.fromCharCode(...b.subarray(o, o + n));
  if (b.length < 12 || tag(0) !== 'FORM' || !/^AIF[FC]$/.test(tag(8))) throw new Error('not_aiff');
  const aifc = tag(8) === 'AIFC';
  let p = 12, ch = 0, frames = 0, bits = 0, rate = 0, comp = 'NONE', data = null;
  while (p + 8 <= b.length) {
    const id = tag(p), n = dv.getUint32(p + 4), s = p + 8;
    if (id === 'COMM' && n >= 18) { ch = dv.getUint16(s); frames = dv.getUint32(s + 2); bits = dv.getUint16(s + 6); rate = ext80(b, s + 8); if (aifc && n >= 22) comp = tag(s + 18); }
    else if (id === 'SSND' && n >= 8) { const off = dv.getUint32(s); data = b.subarray(Math.min(b.length, s + 8 + off), Math.min(b.length, s + n)); }
    p = s + n + (n & 1);
  }
  if (!ch || !data || !(rate > 0)) throw new Error('not_aiff');
  const c = comp.toLowerCase();
  const float = c === 'fl32' || c === 'fl64', little = c === 'sowt', bytes = float ? (c === 'fl64' ? 8 : 4) : Math.ceil(bits / 8);
  if (!float && !/^(none|sowt|twos)$/.test(c)) throw new Error('aiff_codec');
  if (!float && (bits < 1 || bits > 32)) throw new Error('not_aiff');
  const outB = c === 'fl64' ? 4 : bytes, n = Math.min(frames * ch, Math.floor(data.length / bytes)), size = n * outB;
  const out = new Uint8Array(44 + size), o = new DataView(out.buffer), w = (at, s) => { for (let i = 0; i < 4; i++) out[at + i] = s.charCodeAt(i); };
  w(0, 'RIFF'); o.setUint32(4, 36 + size, true); w(8, 'WAVE'); w(12, 'fmt '); o.setUint32(16, 16, true); o.setUint16(20, float ? 3 : 1, true); o.setUint16(22, ch, true);
  o.setUint32(24, Math.round(rate), true); o.setUint32(28, Math.round(rate) * ch * outB, true); o.setUint16(32, ch * outB, true); o.setUint16(34, float ? 32 : outB * 8, true); w(36, 'data'); o.setUint32(40, size, true);
  const src = new DataView(data.buffer, data.byteOffset, data.byteLength);
  /* 16 and 32-bit samples (and 32-bit floats: the same bytes) copied, then turned round in place a whole word at a time
     (44 is a multiple of 4): byte by byte, a 64 MB song took 1.2 s of the page's time, a 512 MB one ten */
  if (c === 'fl64') for (let i = 0; i < n; i++) o.setFloat32(44 + i * 4, src.getFloat64(i * 8, false), true);
  else if (bytes === 1) for (let i = 0; i < n; i++) out[44 + i] = (data[i] + 128) & 255;   /* WAV's 8 bits are unsigned */
  else if (little) out.set(data.subarray(0, size), 44);
  else if (bytes === 2) { out.set(data.subarray(0, size), 44); const u = new Uint16Array(out.buffer, 44, n); for (let i = 0; i < n; i++) { const v = u[i]; u[i] = (v << 8) | (v >> 8); } }
  else if (bytes === 4) { out.set(data.subarray(0, size), 44); const u = new Uint32Array(out.buffer, 44, n); for (let i = 0; i < n; i++) { const v = u[i]; u[i] = (v << 24) | ((v & 0xFF00) << 8) | ((v >>> 8) & 0xFF00) | (v >>> 24); } }
  else if (bytes === 3) for (let i = 0, s = 0, d = 44; i < n; i++, s += 3, d += 3) { out[d] = data[s + 2]; out[d + 1] = data[s + 1]; out[d + 2] = data[s]; }
  else for (let i = 0; i < n; i++) { const s = i * bytes, d = 44 + s; for (let k = 0; k < bytes; k++) out[d + k] = data[s + bytes - 1 - k]; }
  return out;
}

R.playlist = { parse, resolve, isList, exts: [...LISTS] };
R.aiff = { toWav };
})();
