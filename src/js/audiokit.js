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
const decodeXml = s => s.replace(/&(lt|gt|quot|apos|amp|#\d+|#x[0-9a-f]+);/gi, (_, e) => ({ lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' })[e.toLowerCase()] ?? String.fromCodePoint(/^#x/i.test(e) ? parseInt(e.slice(2), 16) : +e.slice(1)));
/* each entry: { ref (a path or an address as written), title, dur (s), start (s, a cue track) } */
function parse(text, name) {
  const e = extOf(name), src = String(text || '').replace(/^\uFEFF/, ''), out = [];
  if (e === 'pls') {
    const files = {}, titles = {}, lens = {};
    for (const l of src.split(/\r?\n/)) { const m = /^\s*(File|Title|Length)(\d+)\s*=\s*(.*)$/i.exec(l); if (!m) continue; const k = m[1].toLowerCase(), i = +m[2]; (k === 'file' ? files : k === 'title' ? titles : lens)[i] = m[3].trim(); }
    for (const i of Object.keys(files).map(Number).sort((a, b) => a - b).slice(0, MAX)) out.push({ ref: files[i], title: titles[i] || '', dur: +lens[i] > 0 ? +lens[i] : 0 });
  } else if (e === 'xspf') {
    for (const m of src.matchAll(/<track\b[^>]*>([\s\S]*?)<\/track>/gi)) {
      if (out.length >= MAX) break;
      const loc = /<location>([\s\S]*?)<\/location>/i.exec(m[1]), tt = /<title>([\s\S]*?)<\/title>/i.exec(m[1]), du = /<duration>(\d+)<\/duration>/i.exec(m[1]);
      if (loc) out.push({ ref: decodeXml(loc[1].trim()), title: tt ? decodeXml(tt[1].trim()) : '', dur: du ? +du[1] / 1000 : 0 });
    }
  } else if (e === 'wpl') {
    for (const m of src.matchAll(/<media\b[^>]*\bsrc\s*=\s*"([^"]*)"/gi)) { if (out.length >= MAX) break; out.push({ ref: decodeXml(m[1]), title: '', dur: 0 }); }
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
   absolute (C:\..., \\server\share, /home/...) or a file:// URL */
function resolve(ref, dir) {
  let s = String(ref).trim();
  if (/^file:/i.test(s)) { try { s = decodeURIComponent(s.replace(/^file:\/\/(localhost)?/i, '')); } catch { return null; } s = s.replace(/^\/([A-Za-z]:)/, '$1'); }
  else if (/^[a-z][a-z0-9+.-]+:\/\//i.test(s)) return null;
  const win = /\\/.test(dir || '') || /^[A-Za-z]:/.test(dir || ''), sep = win ? '\\' : '/';
  const abs = /^[A-Za-z]:[\\/]/.test(s) || /^[\\/]{2}/.test(s) || (!win && s.startsWith('/'));
  let p = abs ? s : `${String(dir || '').replace(/[\\/]+$/, '')}${sep}${s.replace(/^[\\/]+/, win ? '' : '')}`;
  if (win && /^[\\/][^\\/]/.test(s)) p = `${String(dir || '').slice(0, 2)}${s}`;   /* \Music\a.mp3: on the playlist's drive */
  p = win ? p.replace(/\//g, '\\') : p.replace(/\\/g, '/');
  /* "." and ".." folded */
  const lead = win && p.startsWith('\\\\') ? '\\\\' : win ? '' : p.startsWith('/') ? '/' : '';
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
  if (c === 'fl64') for (let i = 0; i < n; i++) o.setFloat32(44 + i * 4, src.getFloat64(i * 8, false), true);
  else if (float) for (let i = 0; i < n; i++) o.setFloat32(44 + i * 4, src.getFloat32(i * 4, false), true);
  else if (bytes === 1) for (let i = 0; i < n; i++) out[44 + i] = (data[i] + 128) & 255;   /* WAV's 8 bits are unsigned */
  else if (little) out.set(data.subarray(0, size), 44);
  else for (let i = 0; i < n; i++) { const s = i * bytes, d = 44 + s; for (let k = 0; k < bytes; k++) out[d + k] = data[s + bytes - 1 - k]; }
  return out;
}

R.playlist = { parse, resolve, isList, exts: [...LISTS] };
R.aiff = { toWav };
})();
