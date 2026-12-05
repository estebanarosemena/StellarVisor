/* StellarVisor · the video player (R.video).
   The video fills the reader (letterboxed on a dark stage, in focus mode the whole window) under its own controls, a
   glass bar that fades after 2.5 s without the mouse while it plays: play, the timeline (what is loaded, the chapters,
   the A-B loop, a preview of the frame under the pointer), ±5 s and ±10 s, volume, speed from 0.25x to 2x, a frame at
   a time while paused, A-B and whole-video loops, picture in picture and full screen, all with the keys most players
   use. Subtitles beside the file (same name, .srt .vtt .ass .ssa .sbv, with a language: name.es.srt) are read with
   js/subs.js and drawn over the picture by the player; another can be loaded from a file and moved earlier or later.
   A frame can be saved as PNG, the place you stopped is remembered per file and offered when it opens again, and the
   facts (size, length, frame rate, format) and an MP4's chapters (Nero 'chpl' or a QuickTime chapter track, read with
   HTTP ranges, so a big file is never read whole) go to the reader's header and outline. Matroska chapters are not read.
   The video streams from disk (the app's media scheme, R.native.mediaUrl; a blob in the preview); the preview's sample is drawn and
   recorded here. The pure parts (times, sidecar names, cues, frame rate, MP4 chapters, WebM duration) are tested in
   tools/test.mjs. */
'use strict';
(() => {
const R = window.R = window.R || {};
const t = (s, v) => R.t(s, v);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const extOf = n => { const m = /\.([^.]+)$/.exec(n || ''); return m ? m[1].toLowerCase() : ''; };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const HAS_DOM = typeof document !== 'undefined';

const SUB_EXT = ['srt', 'vtt', 'ass', 'ssa', 'sbv'];
const SPEEDS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];
const FORMATS = { mp4: 'MP4', m4v: 'MP4', mkv: 'Matroska', webm: 'WebM', mov: 'QuickTime', avi: 'AVI', ogv: 'Ogg', ogg: 'Ogg', wmv: 'WMV', asf: 'ASF', ts: 'MPEG-TS', mts: 'MPEG-TS', m2ts: 'MPEG-TS', mpg: 'MPEG', mpeg: 'MPEG', '3gp': '3GP', flv: 'FLV' };

/* ================= pure parts ================= */
/* seconds as people read them: 1:02:03, 4:07 (never negative; an unknown length is --:--) */
function clock(s) {
  if (!Number.isFinite(+s)) return '--:--';
  s = Math.max(0, Math.floor(+s)); const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, x = s % 60, p = n => String(n).padStart(2, '0');
  return h ? `${h}:${p(m)}:${p(x)}` : `${m}:${p(x)}`;
}
/* the time in a file name (Windows takes no colons): 12m34s, 1h02m03s */
function fileClock(s) {
  s = Math.max(0, Math.floor(+s || 0)); const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, x = s % 60, p = n => String(n).padStart(2, '0');
  return h ? `${h}h${p(m)}m${p(x)}s` : `${m}m${p(x)}s`;
}
/* the subtitles beside a video: same base name, a subtitle extension, optionally language and flags between them
   (film.srt, film.es.srt, film.en.forced.ass, film.pt-BR.vtt). Sorted: the plain one first, then by name */
const FLAGS = ['forced', 'sdh', 'cc', 'hi', 'default'];
function sidecars(video, entries) {
  const base = String(video).replace(/\.[^.]+$/, '').toLowerCase(), out = [];
  for (const e of entries || []) {
    if (!e || e.dir) continue;
    const n = String(e.name), low = n.toLowerCase(), ext = extOf(n);
    if (!SUB_EXT.includes(ext) || !low.startsWith(base)) continue;
    const mid = low.slice(base.length, low.length - ext.length - 1);
    if (mid && mid[0] !== '.' && mid[0] !== '_') continue;
    const parts = mid.split(/[._]/).filter(Boolean);
    if (parts.length > 3) continue;
    const lang = parts.find(p => /^[a-z]{2,3}(-[a-z0-9]{2,4})?$/.test(p) && !FLAGS.includes(p)) || '';
    const flags = parts.filter(p => FLAGS.includes(p));
    if (parts.some(p => p !== lang && !FLAGS.includes(p))) continue;
    out.push({ name: n, path: e.path, ext, lang, flags });
  }
  return out.sort((a, b) => (a.lang ? 1 : 0) - (b.lang ? 1 : 0) || a.lang.localeCompare(b.lang) || a.flags.length - b.flags.length || a.name.localeCompare(b.name));
}
/* the cues showing at ms (cues sorted by start; long cues that started earlier are found too) */
function cuesAt(cues, ms) {
  let lo = 0, hi = cues.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (cues[m].start <= ms) lo = m + 1; else hi = m; }
  const out = [];
  for (let i = lo - 1, n = 0; i >= 0 && n < 400; i--, n++) { const c = cues[i]; if (c.end > ms) out.push(c); }
  return out.reverse();
}
/* a frame rate from the times between frames (seconds): the usual one it is closest to, or the measure rounded */
const RATES = [23.976, 24, 25, 29.97, 30, 48, 50, 59.94, 60, 100, 119.88, 120];
function fpsFrom(deltas) {
  const d = (deltas || []).filter(x => x > 0.002 && x < 0.5).sort((a, b) => a - b);
  if (d.length < 6) return 0;
  const med = d[Math.floor(d.length / 2)], f = 1 / med;
  const near = RATES.reduce((b, r) => (Math.abs(r - f) < Math.abs(b - f) ? r : b), RATES[0]);
  return Math.abs(near - f) / near < 0.02 ? near : Math.round(f * 100) / 100;
}
/* a frame forward or back (dir ±1) while paused: where to seek, and the start of the frame that will be on screen.
   at: the start of the frame on screen (requestVideoFrameCallback's mediaTime), when known. A step of 1/fps from
   wherever the clock stands can land inside the same frame (the clock sits near a frame's end after a pause, or the
   rate is a guess); from the frame's own start, the middle of the next or the previous one is always another frame. */
function frameStep(cur, at, fps, dir, dur) {
  const f = 1 / (fps || 30), end = Number.isFinite(dur) && dur > 0 ? dur : Infinity;
  if (at == null || !Number.isFinite(at) || cur < at - f / 2 || cur - at > 10) { const to = clamp(cur + dir * f, 0, end); return { to, at: null }; }
  /* the clock well inside the frame on screen: a frame longer than the rate says (a variable frame rate). Back: just
     before its start (the previous frame, wherever that one starts); on: from the clock, as before */
  if (cur - at >= f * 1.5) return dir < 0 ? (at - f / 2 < 0 ? { to: 0, at: 0 } : { to: at - f / 2, at: null }) : { to: clamp(cur + f, 0, end), at: null };
  const next = at + dir * f, to = next + f / 2;
  /* before the first frame: the first one stays; past the end: the end, the last frame (a frame starting before it) */
  if (next < -1e-6) return { to: 0, at: 0 };
  if (to > end) return { to: end, at: next < end - 1e-3 ? next : at };
  return { to, at: next };
}
const rateText = r => R.num(r, r % 1 ? 2 : 0).replace(/(\d)0$/, '$1');
const fpsText = f => (Number.isInteger(f) ? String(f) : R.num(f, 3).replace(/0+$/, '').replace(/[.,]$/, ''));
/* a language tag as a name in the interface's language (es -> Spanish / español) */
function langName(tag) {
  if (!tag) return '';
  try { const n = new Intl.DisplayNames([(R.i18n && R.i18n.locale) || 'en'], { type: 'language' }).of(tag); if (n && n.toLowerCase() !== tag.toLowerCase()) return n[0].toLocaleUpperCase() + n.slice(1); } catch { /* not a tag Intl knows */ }
  return tag.toUpperCase();
}
/* a cue's text as HTML: italics, bold and underline kept, every other tag out, VTT's entities read */
function cueHTML(s) {
  const raw = String(s).replace(/\{\\[^}]*\}/g, '').replace(/<v(?:\.[^\s>]*)?\s+[^>]*>/gi, '').replace(/<\d[\d:.]*>/g, '');
  return raw.split(/(<\/?[a-z][^>]*>)/gi).map(p => {
    const m = /^<(\/?)(i|b|u)(?:\.[^>]*)?>$/i.exec(p); if (m) return `<${m[1]}${m[2].toLowerCase()}>`;
    if (/^<\/?[a-z][^>]*>$/i.test(p)) return '';
    return esc(p.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ').replace(/&lrm;|&rlm;/g, '').replace(/&amp;/g, '&'));
  }).join('').replace(/\n/g, '<br>');
}

/* ---------- MP4 chapters ---------- */
const u32 = (b, o) => ((b[o] << 24) >>> 0) + (b[o + 1] << 16) + (b[o + 2] << 8) + b[o + 3];
const u64 = (b, o) => u32(b, o) * 4294967296 + u32(b, o + 4);
const type4 = (b, o) => String.fromCharCode(b[o], b[o + 1], b[o + 2], b[o + 3]);
/* the boxes in b[from, to): { type, o (its start), s (where its content starts), e (its end) } */
function boxes(b, from = 0, to = b.length) {
  const out = [];
  for (let o = from; o + 8 <= to;) {
    let size = u32(b, o), s = o + 8; const type = type4(b, o + 4);
    if (size === 1) { if (o + 16 > to) break; size = u64(b, o + 8); s = o + 16; } else if (size === 0) size = to - o;
    if (size < s - o || o + size > to) { out.push({ type, o, s, e: to, cut: true }); break; }
    out.push({ type, o, s, e: o + size }); o += size;
  }
  return out;
}
const child = (b, box, type) => box && boxes(b, box.s, box.e).find(x => x.type === type);
const path = (b, box, ...types) => types.reduce((x, ty) => child(b, x, ty), box);
/* moov's chapters: Nero's chpl list ([{ start, title }], seconds), or where a QuickTime chapter track's samples are
   ({ qt: { times, offsets, sizes } }); null when it has neither */
function parseMoov(b) {
  const moov = b.length >= 8 && type4(b, 4) === 'moov' ? boxes(b, 0, b.length)[0] : { s: 0, e: b.length };
  const chpl = path(b, moov, 'udta', 'chpl');
  if (chpl) {
    const v = b[chpl.s]; let o = chpl.s + 4 + (v ? 4 : 0); const n = b[o++], out = [], dec = new TextDecoder();
    for (let i = 0; i < n && o + 9 <= chpl.e; i++) { const start = u64(b, o) / 1e7, len = b[o + 8]; out.push({ start, title: dec.decode(b.subarray(o + 9, Math.min(chpl.e, o + 9 + len))).trim() }); o += 9 + len; }
    if (out.length) return out;
  }
  const traks = boxes(b, moov.s, moov.e).filter(x => x.type === 'trak'), idOf = tk => { const h = child(b, tk, 'tkhd'); return h ? u32(b, h.s + (b[h.s] === 1 ? 20 : 12)) : -1; };
  let chapId = -1;
  for (const tk of traks) { const c = path(b, tk, 'tref', 'chap'); if (c && c.e - c.s >= 4) { chapId = u32(b, c.s); break; } }
  const tk = traks.find(x => idOf(x) === chapId); if (!tk) return null;
  const mdhd = path(b, tk, 'mdia', 'mdhd'), stbl = path(b, tk, 'mdia', 'minf', 'stbl'); if (!mdhd || !stbl) return null;
  const scale = u32(b, mdhd.s + (b[mdhd.s] === 1 ? 20 : 12)) || 1;
  const stts = child(b, stbl, 'stts'), stsz = child(b, stbl, 'stsz'), stsc = child(b, stbl, 'stsc'), stco = child(b, stbl, 'stco') || child(b, stbl, 'co64');
  if (!stts || !stsz || !stsc || !stco) return null;
  /* a table's entry count, never more than its box holds (a damaged file saying four billion would hang the player) */
  const entries = (x, per) => Math.min(u32(b, x.s + 4), Math.max(0, Math.floor((x.e - x.s - 8) / per)));
  const times = []; let at = 0;
  for (let i = 0, n = entries(stts, 8); i < n && times.length < 1000; i++) { const c = u32(b, stts.s + 8 + i * 8), dl = u32(b, stts.s + 12 + i * 8); for (let k = 0; k < c && times.length < 1000; k++) { times.push(at / scale); at += dl; } }
  const fixed = u32(b, stsz.s + 4), count = Math.min(u32(b, stsz.s + 8), times.length), sizes = [];
  for (let i = 0; i < count; i++) sizes.push(fixed || u32(b, stsz.s + 12 + i * 4));
  const big = stco.type === 'co64', chunks = []; for (let i = 0, n = entries(stco, big ? 8 : 4); i < n; i++) chunks.push(big ? u64(b, stco.s + 8 + i * 8) : u32(b, stco.s + 8 + i * 4));
  const runs = []; for (let i = 0, n = entries(stsc, 12); i < n; i++) runs.push([u32(b, stsc.s + 8 + i * 12), u32(b, stsc.s + 12 + i * 12)]);
  /* each chunk's run: the last one starting at or before it (the runs come in order of their first chunk) */
  const offsets = []; let si = 0, ri = -1;
  for (let c = 0; c < chunks.length && si < count; c++) {
    while (ri + 1 < runs.length && runs[ri + 1][0] <= c + 1) ri++;
    const r = runs[ri]; if (!r) break;
    let off = chunks[c]; for (let k = 0; k < r[1] && si < count; k++) { offsets.push(off); off += sizes[si++]; }
  }
  return { qt: { times: times.slice(0, offsets.length), offsets, sizes: sizes.slice(0, offsets.length) } };
}
/* a QuickTime text sample: a 16-bit length, then the text (UTF-8, or UTF-16 after its BOM) */
function qtText(b) {
  if (!b || b.length < 2) return '';
  const n = Math.min((b[0] << 8) | b[1], b.length - 2), s = b.subarray(2, 2 + n);
  if (s[0] === 0xFE && s[1] === 0xFF) return new TextDecoder('utf-16be').decode(s.subarray(2)).trim();
  if (s[0] === 0xFF && s[1] === 0xFE) return new TextDecoder('utf-16le').decode(s.subarray(2)).trim();
  return new TextDecoder().decode(s).trim();
}

/* ---------- WebM: a recording (MediaRecorder) has no length in its header, so it can't be sought; this writes one ---------- */
function vint(b, o) {
  const f = b[o]; let len = 1; while (len <= 8 && !(f & (0x80 >> (len - 1)))) len++;
  if (len > 8) return null;
  let v = f & (0xFF >> len), unknown = v === (0xFF >> len);
  for (let i = 1; i < len; i++) { v = v * 256 + b[o + i]; if (b[o + i] !== 0xFF) unknown = false; }
  return { v, len, unknown };
}
function ebmlId(b, o) { const f = b[o]; let len = 1; while (len <= 4 && !(f & (0x80 >> (len - 1)))) len++; let v = 0; for (let i = 0; i < len; i++) v = v * 256 + b[o + i]; return { v, len }; }
function webmDuration(bytes, ms) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let o = 0;
  const head = ebmlId(b, 0); if (head.v !== 0x1A45DFA3) return b;
  const hs = vint(b, head.len); o = head.len + hs.len + hs.v;
  const seg = ebmlId(b, o); if (seg.v !== 0x18538067) return b;
  const ss = vint(b, o + seg.len); const segData = o + seg.len + ss.len, segEnd = ss.unknown ? b.length : Math.min(b.length, segData + ss.v);
  for (let p = segData; p < segEnd;) {
    const id = ebmlId(b, p), sz = vint(b, p + id.len); if (!sz) return b;
    const data = p + id.len + sz.len, end = data + sz.v;
    if (id.v === 0x1549A966) {  /* Info */
      let scale = 1000000;
      for (let q = data; q < end;) {
        const ci = ebmlId(b, q), cs = vint(b, q + ci.len), cd = q + ci.len + cs.len;
        if (ci.v === 0x4489) return b;  /* it has one */
        if (ci.v === 0x2AD7B1) { scale = 0; for (let k = 0; k < cs.v; k++) scale = scale * 256 + b[cd + k]; }
        q = cd + cs.v;
      }
      const dur = new Uint8Array(11); dur.set([0x44, 0x89, 0x88]); new DataView(dur.buffer).setFloat64(3, ms * 1e6 / (scale || 1000000));
      const size = sz.v + dur.length, sizeV = new Uint8Array(8); sizeV[0] = 0x01; let x = size; for (let k = 7; k > 0; k--) { sizeV[k] = x % 256; x = Math.floor(x / 256); }
      const out = new Uint8Array(b.length - sz.len + 8 + dur.length);
      out.set(b.subarray(0, p + id.len), 0); let w = p + id.len;
      out.set(sizeV, w); w += 8; out.set(b.subarray(data, end), w); w += end - data; out.set(dur, w); w += dur.length; out.set(b.subarray(end), w);
      return out;
    }
    if (sz.unknown) return b;
    p = end;
  }
  return b;
}

/* ================= reading ranges of the file ================= */
/* bytes [start, start+len) of the video: with an HTTP range; a server that sends the whole file is read only as far as
   needed (and not at all past 64 MB) */
/* a piece of the file, asked for in pieces of at most 32 MB (what the engine answers per range, media.rs) */
async function range(src, start, len) {
  if (len <= 32 * 1048576) return range1(src, start, len);
  const parts = []; let got = 0;
  while (got < len) { const b = await range1(src, start + got, Math.min(32 * 1048576, len - got)); if (!b.length) break; parts.push(b); got += b.length; }
  const out = new Uint8Array(got); let p = 0; for (const b of parts) { out.set(b, p); p += b.length; }
  return out;
}
async function range1(src, start, len) {
  const res = await fetch(src, { headers: { Range: `bytes=${start}-${start + len - 1}` } });
  if (res.status === 416) return new Uint8Array(0);  /* past the end */
  if (!res.ok && res.status !== 206) throw new Error(`HTTP ${res.status}`);
  const whole = res.status !== 206; if (whole && start > 64 * 1048576) { try { res.body && res.body.cancel(); } catch { /* gone */ } throw new Error('no ranges'); }
  const skip = whole ? start : 0, want = skip + len, parts = []; let got = 0;
  const rd = res.body.getReader();
  while (got < want) { const { done, value } = await rd.read(); if (done) break; parts.push(value); got += value.length; }
  try { rd.cancel(); } catch { /* done */ }
  const all = new Uint8Array(got); let o = 0; for (const p of parts) { all.set(p, o); o += p.length; }
  return all.subarray(skip, Math.min(got, want));
}
async function mp4Chapters(src) {
  let off = 0;
  for (let i = 0; i < 40; i++) {
    const h = await range(src, off, 16); if (h.length < 8) return [];
    let size = u32(h, 0); const type = type4(h, 4);
    if (size === 1) size = u64(h, 8); else if (size === 0) return [];
    if (size < 8) return [];
    if (type === 'moov') {
      if (size > 48 * 1048576) return [];
      const m = parseMoov(await range(src, off, size)); if (!m) return [];
      if (Array.isArray(m)) return m;
      const { times, offsets, sizes } = m.qt, out = [];
      for (let k = 0; k < offsets.length && k < 200; k++) { const title = qtText(await range(src, offsets[k], Math.min(sizes[k], 1024))); out.push({ start: times[k], title }); }
      return out;
    }
    off += size;
  }
  return [];
}

/* ================= the preview's sample: a short film of the StellarVisor sky, drawn and recorded here ================= */
const SAMPLES = new Map();  /* blob URL -> { chapters, vtt } */
let samplePromise = null;
const SAMPLE_CHAPTERS = [{ start: 0, title: 'Deep space' }, { start: 3.4, title: 'The ice ring' }, { start: 6.8, title: 'Arrival' }];
const SAMPLE_VTT = 'WEBVTT\n\n00:00.600 --> 00:03.000\nThree stars to the left of the ring.\n\n00:03.400 --> 00:05.900\n<i>There it is.</i> The page that floats.\n\n00:06.200 --> 00:08.400\nEvery file has a sky of its own.\n\n00:08.700 --> 00:10.000\n[soft chime]\n';
/* recorded once; each call gets a URL of its own (the app lets each one go with its document) */
function sample() {
  if (!samplePromise) samplePromise = record().catch(e => { samplePromise = null; throw e; });
  return samplePromise.then(url => fetch(url).then(r => r.blob())).then(b => { const u = URL.createObjectURL(b); SAMPLES.set(u, SAMPLES.get(sampleUrl0) || { chapters: SAMPLE_CHAPTERS, vtt: SAMPLE_VTT }); return u; });
}
let sampleUrl0 = null;
async function record() {
  const W = 1280, H = 720, DUR = 10, cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const g = cv.getContext('2d');
  try { await document.fonts.load('500 64px Unbounded'); } catch { /* the system's */ }
  let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const stars = Array.from({ length: 320 }, () => ({ x: rnd() * W * 1.4, y: rnd() * H, z: .2 + rnd() * .8, r: .4 + rnd() * 1.3, p: rnd() * 6.28 }));
  const shoots = [[2.1, .15, .12], [5.5, .62, .08], [8.2, .3, .2]];
  const sheet = (k) => { g.beginPath(); g.moveTo(-26 * k, -33 * k); g.lineTo(16 * k, -33 * k); g.lineTo(26 * k, -21 * k); g.lineTo(26 * k, 31 * k); g.quadraticCurveTo(26 * k, 33 * k, 24 * k, 33 * k); g.lineTo(-24 * k, 33 * k); g.quadraticCurveTo(-26 * k, 33 * k, -26 * k, 31 * k); g.closePath(); };
  const draw = s => {
    const zoom = .86 + s * .03, cx = W / 2, cy = H / 2 + Math.sin(s * .7) * 6;
    g.fillStyle = '#060A14'; g.fillRect(0, 0, W, H);
    const neb = (x, y, r, c) => { const gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, c); gr.addColorStop(1, 'rgba(6,10,20,0)'); g.fillStyle = gr; g.fillRect(0, 0, W, H); };
    neb(W * .22 + s * 8, H * .3, 520, 'rgba(255,122,102,.16)'); neb(W * .8 - s * 6, H * .72, 560, 'rgba(158,214,255,.14)'); neb(W * .55, H * .1, 380, 'rgba(120,110,255,.08)');
    for (const st of stars) {
      const x = ((st.x - s * 22 * st.z) % (W * 1.4) + W * 1.4) % (W * 1.4) - W * .2, a = .35 + .65 * Math.abs(Math.sin(st.p + s * (1 + st.z)));
      g.globalAlpha = a * st.z; g.fillStyle = st.z > .8 ? '#FFE6DF' : '#DDEBFF'; g.beginPath(); g.arc(x, st.y, st.r * st.z * 1.3, 0, 6.29); g.fill();
    }
    g.globalAlpha = 1;
    for (const [at, y, ang] of shoots) {
      const k = (s - at) / .9; if (k < 0 || k > 1) continue;
      const x0 = W * (1.05 - k * 1.1), y0 = H * (y + k * ang * 2), len = 220 * Math.sin(k * Math.PI);
      const gr = g.createLinearGradient(x0, y0, x0 + len, y0 - len * ang); gr.addColorStop(0, 'rgba(255,255,255,.95)'); gr.addColorStop(1, 'rgba(158,214,255,0)');
      g.strokeStyle = gr; g.lineWidth = 2.2; g.lineCap = 'round'; g.beginPath(); g.moveTo(x0, y0); g.lineTo(x0 + len, y0 - len * ang); g.stroke();
    }
    /* the mark: an ice ring around a coral sheet, coming closer */
    const k = (3.4 + clamp((s - 2.5) / 5, 0, 1) * 2.2) * zoom, rot = -20 * Math.PI / 180;
    g.save(); g.translate(cx, cy);
    const glow = g.createRadialGradient(0, 0, 0, 0, 0, 150 * k); glow.addColorStop(0, `rgba(255,122,102,${.18 + .1 * Math.sin(s * 2)})`); glow.addColorStop(1, 'rgba(255,122,102,0)');
    g.fillStyle = glow; g.fillRect(-W, -H, W * 2, H * 2);
    const ring = (front) => { g.save(); g.rotate(rot); g.beginPath(); g.ellipse(0, 6 * k, 102 * k, 30 * k, 0, front ? 0 : Math.PI, front ? Math.PI : Math.PI * 2); g.strokeStyle = front ? '#9ED6FF' : 'rgba(158,214,255,.55)'; g.lineWidth = 16 * k / 10; g.stroke(); g.restore(); };
    ring(false);
    g.save(); g.translate(0, Math.sin(s * 1.3) * 4 * k / 3); g.rotate(Math.sin(s * .5) * .05);
    sheet(k / 1.15); const sg = g.createLinearGradient(-30 * k, -34 * k, 30 * k, 34 * k); sg.addColorStop(0, '#FF9A88'); sg.addColorStop(.6, '#FF7A66'); sg.addColorStop(1, '#C9503F'); g.fillStyle = sg; g.fill();
    g.fillStyle = '#FFD3C4'; g.beginPath(); g.moveTo(16 * k / 1.15, -33 * k / 1.15); g.lineTo(26 * k / 1.15, -21 * k / 1.15); g.lineTo(18 * k / 1.15, -21 * k / 1.15); g.quadraticCurveTo(16 * k / 1.15, -21 * k / 1.15, 16 * k / 1.15, -23 * k / 1.15); g.closePath(); g.fill();
    g.strokeStyle = 'rgba(255,224,214,.9)'; g.lineWidth = 2.6 * k / 3; g.lineCap = 'round';
    for (const [y, w] of [[-12, 22], [0, 34], [12, 28]]) { g.beginPath(); g.moveTo(-16 * k / 1.15, y * k / 1.15); g.lineTo((-16 + w) * k / 1.15, y * k / 1.15); g.stroke(); }
    g.restore();
    ring(true);
    /* a light running along the ring */
    g.save(); g.rotate(rot); const a0 = (s * 1.6) % (Math.PI * 2); g.beginPath(); g.ellipse(0, 6 * k, 102 * k, 30 * k, 0, a0, a0 + .35); g.strokeStyle = 'rgba(255,255,255,.85)'; g.lineWidth = 16 * k / 10; g.lineCap = 'round'; g.stroke(); g.restore();
    g.restore();
    /* the name, at the end */
    const nm = clamp((s - 7.6) / 1.2, 0, 1);
    if (nm > 0) { g.globalAlpha = nm; g.fillStyle = '#E9EEF7'; g.font = '500 54px Unbounded, system-ui, sans-serif'; g.textAlign = 'center'; g.fillText('StellarVisor', W / 2, H - 92 + (1 - nm) * 16); g.globalAlpha = 1; }
    /* fade in and out */
    const f = Math.min(1, s / .5, (DUR - s) / .4); if (f < 1) { g.fillStyle = `rgba(6,10,20,${1 - clamp(f, 0, 1)})`; g.fillRect(0, 0, W, H); }
  };
  draw(0);
  const stream = cv.captureStream(30);
  /* the sound: a slow pad and a chime for each shooting star (only into the recording, never to the speakers) */
  let ac = null;
  try {
    ac = new (window.AudioContext || window.webkitAudioContext)(); await Promise.race([ac.resume(), new Promise(r => setTimeout(r, 300))]);
    if (ac.state === 'running') {
      const dest = ac.createMediaStreamDestination(), master = ac.createGain(), t0 = ac.currentTime + .05; master.gain.value = .0001; master.connect(dest);
      master.gain.exponentialRampToValueAtTime(.32, t0 + 1.2); master.gain.setValueAtTime(.32, t0 + DUR - 1.2); master.gain.exponentialRampToValueAtTime(.0001, t0 + DUR);
      const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 900; lp.Q.value = .7; lp.connect(master);
      const lfo = ac.createOscillator(), lg = ac.createGain(); lfo.frequency.value = .18; lg.gain.value = 500; lfo.connect(lg); lg.connect(lp.frequency); lfo.start(t0); lfo.stop(t0 + DUR);
      for (const [f, ty, v] of [[110, 'sine', .3], [164.81, 'triangle', .14], [220, 'sine', .16], [277.18, 'triangle', .08], [329.63, 'sine', .07]]) for (const det of [-6, 6]) {
        const o = ac.createOscillator(), og = ac.createGain(); o.type = ty; o.frequency.value = f; o.detune.value = det; og.gain.value = v / 2; o.connect(og); og.connect(lp); o.start(t0); o.stop(t0 + DUR);
      }
      for (const [at] of shoots) for (const [f, v] of [[1318.5, .16], [1975.5, .08]]) {
        const o = ac.createOscillator(), og = ac.createGain(); o.frequency.value = f; og.gain.setValueAtTime(.0001, t0 + at); og.gain.exponentialRampToValueAtTime(v, t0 + at + .02); og.gain.exponentialRampToValueAtTime(.0001, t0 + at + 1.6);
        o.connect(og); og.connect(master); o.start(t0 + at); o.stop(t0 + at + 1.7);
      }
      stream.addTrack(dest.stream.getAudioTracks()[0]);
    }
  } catch { ac = null; }
  const audio = stream.getAudioTracks().length > 0;
  const mime = [audio ? 'video/webm;codecs=vp9,opus' : 'video/webm;codecs=vp9', audio ? 'video/webm;codecs=vp8,opus' : 'video/webm;codecs=vp8', 'video/webm'].find(m => window.MediaRecorder && MediaRecorder.isTypeSupported(m));
  if (!mime) throw new Error('MediaRecorder');
  const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 5e6 }), chunks = [];
  rec.ondataavailable = e => { if (e.data && e.data.size) chunks.push(e.data); };
  const done = new Promise(r => { rec.onstop = r; });
  rec.start(500);
  const t0 = performance.now();
  await new Promise(res => { const step = () => { const s = (performance.now() - t0) / 1000; draw(Math.min(s, DUR)); if (s >= DUR) res(); else requestAnimationFrame(step); }; requestAnimationFrame(step); });
  rec.stop(); await done;
  stream.getTracks().forEach(tr => tr.stop()); if (ac) ac.close().catch(() => {});
  const fixed = webmDuration(new Uint8Array(await new Blob(chunks).arrayBuffer()), (performance.now() - t0));
  const url = URL.createObjectURL(new Blob([fixed], { type: 'video/webm' }));
  SAMPLES.set(url, { chapters: SAMPLE_CHAPTERS, vtt: SAMPLE_VTT }); sampleUrl0 = url;
  return url;
}

/* ================= opening ================= */
const POS_KEY = 'sr.video';
const posKey = S => (S.info && S.info.path) || `s:${S.name}`;
async function open(src, name, info = {}) {
  const S = { src, name, info: info || {}, ext: extOf(name), chapters: [], tracks: [], track: -1, delay: 0, w: 0, h: 0, dur: 0, fps: 0, rate: 1, loop: false, a: null, b: null, at: null, playing: null };
  const samp = SAMPLES.get(src);
  /* an MP4's chapters are read (by range) while the subtitles beside it are */
  const chap = !samp && /^(mp4|m4v|mov)$/.test(S.ext) ? Promise.race([mp4Chapters(src), new Promise(r => setTimeout(() => r([]), 4000))]).catch(() => []) : null;
  /* subtitles beside the file, read at the same time, kept in their order */
  if (R.native && S.info.dir) {
    try {
      const list = sidecars(name, await R.native.list(S.info.dir)).slice(0, 16);
      const read = await Promise.all(list.map(async f => {
        try { const r = await R.native.read(f.path), p = R.subs.parse(r.text || '', f.name); return p.cues.length ? { label: f.lang ? langName(f.lang) : t('Subtitles'), lang: f.lang, flags: f.flags, file: f.name, fmt: p.fmt, cues: p.cues } : null; } catch { return null; /* unreadable: left out */ }
      }));
      for (const x of read) if (x) S.tracks.push(x);
    } catch { /* the folder can't be read */ }
  }
  if (!R.native) { const p = R.subs.parse(samp ? samp.vtt : SAMPLE_VTT, 'sample.vtt'); S.tracks.push({ label: t('Sample subtitles'), lang: 'en', flags: [], file: 'sample.vtt', fmt: 'vtt', cues: p.cues, sample: true }); }
  /* which one shows at first: the interface's language, else the plain one, else none (a sample only for the sample) */
  const ui = (R.i18n && R.i18n.lang) || 'en', real = S.tracks.filter(x => !x.sample && !x.flags.includes('forced'));
  const pick = real.find(x => x.lang && x.lang.split('-')[0] === ui) || real.find(x => !x.lang) || real[0];
  S.track = pick ? S.tracks.indexOf(pick) : samp ? 0 : -1;
  /* chapters */
  if (samp) S.chapters = samp.chapters.map(c => ({ ...c }));
  else if (chap) S.chapters = ((await chap) || []).filter(c => Number.isFinite(c.start));
  /* where it was: opened by you it plays (or offers its place, past the first 10 s); brought back (the open list, "where
     I left off" at the start) it goes on from there, playing only if it was when you left it, less than ten minutes ago */
  const pos = (R.load ? R.load(POS_KEY, {}) : {})[posKey(S)], at = pos && Number.isFinite(+pos.t) ? Math.max(0, +pos.t) : 0;
  S.auto = !info.resume; S.resume = 0;
  if (!info.resume) S.resume = at > 10 ? at : 0;
  else if (pos && pos.pl && Date.now() - (pos.at || 0) < RESUME_MS) { S.at = at; S.playing = true; }
  else if (at > 10) S.resume = at;
  else { S.at = at; S.playing = false; }
  return S;
}
const RESUME_MS = 10 * 60e3;

/* ================= the player ================= */
let P = null;  /* the player on screen: { d, S, ctx, root, v, ... } */
const store = { vol: () => (R.load ? R.load('sr.vol', { v: 1, m: false }) : { v: 1, m: false }), subSize: () => (R.load ? R.load('sr.subsize', 'm') : 'm') };
const ICON = {
  play: '<path class="fl" d="M8 5.8v12.4a.9.9 0 0 0 1.4.8l9.6-6.2a.9.9 0 0 0 0-1.6L9.4 5a.9.9 0 0 0-1.4.8z"/>',
  pause: '<rect class="fl" x="6.5" y="5" width="3.6" height="14" rx="1.1"/><rect class="fl" x="13.9" y="5" width="3.6" height="14" rx="1.1"/>',
  replay: '<path d="M5.2 12a6.8 6.8 0 1 0 2-4.8"/><path d="M5 4.5v3.6h3.6"/>',
  back: '<path d="M6.3 8.2A7 7 0 1 1 5 12.5"/><path d="M6.6 4.4 6.3 8.2l3.8.3"/><text x="12.6" y="15.3" text-anchor="middle" font-size="7.2" font-weight="700" stroke="none" fill="currentColor" font-family="Onest,system-ui,sans-serif">5</text>',
  fwd: '<path d="M17.7 8.2A7 7 0 1 0 19 12.5"/><path d="m17.4 4.4.3 3.8-3.8.3"/><text x="11.4" y="15.3" text-anchor="middle" font-size="7.2" font-weight="700" stroke="none" fill="currentColor" font-family="Onest,system-ui,sans-serif">5</text>',
  vol: '<path d="M4.5 9.5h3l4.5-4v13l-4.5-4h-3z"/><path d="M15.5 9a4 4 0 0 1 0 6"/>',
  volHi: '<path d="M4.5 9.5h3l4.5-4v13l-4.5-4h-3z"/><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11"/>',
  volOff: '<path d="M4.5 9.5h3l4.5-4v13l-4.5-4h-3z"/><path d="m16 9.5 5 5M21 9.5l-5 5"/>',
  cc: '<rect x="3" y="5.5" width="18" height="13" rx="3"/><path d="M10.6 10.3a2.2 2.2 0 1 0 0 3.4M17 10.3a2.2 2.2 0 1 0 0 3.4"/>',
  speed: '<path d="M4.6 16.5a7.5 7.5 0 1 1 14.8 0"/><path d="m12 15 3.6-4.4"/><circle cx="12" cy="15.3" r="1.2"/>',
  shot: '<path d="M4 8.7a2 2 0 0 1 2-2h2.1l1.5-2h4.8l1.5 2H18a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z"/><circle cx="12" cy="12.6" r="3.3"/>',
  pip: '<rect x="3.5" y="5" width="17" height="14" rx="2.5"/><rect class="fl" x="12" y="11.5" width="6" height="5" rx="1"/>',
  loop: '<path d="M16.8 3.8 19.5 6.5l-2.7 2.7"/><path d="M19.5 6.5H8.5A4 4 0 0 0 4.5 10.5v.5M7.2 20.2 4.5 17.5l2.7-2.7"/><path d="M4.5 17.5h11a4 4 0 0 0 4-4V13"/>',
  full: '<path d="M4.5 9V4.5H9M15 4.5h4.5V9M19.5 15v4.5H15M9 19.5H4.5V15"/>',
  unfull: '<path d="M9 4.5V9H4.5M19.5 9H15V4.5M15 19.5V15h4.5M4.5 15H9v4.5"/>',
  folder: '<path d="M3.5 7.5a2 2 0 0 1 2-2h4l2 2.2h7a2 2 0 0 1 2 2v8.8a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z"/>',
  warn: '<path d="M12 4.5 20.5 19h-17z"/><path d="M12 10v4.2M12 16.8h.01"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  x: '<path d="M7 7l10 10M17 7 7 17"/>',
  minus: '<path d="M6 12h12"/>', plus: '<path d="M12 6v12M6 12h12"/>',
  file: '<path d="M14 3.5H7.5a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h9a2 2 0 0 0 2-2V8z"/><path d="M14 3.5V8h4.5"/>',
};
const ic = (n, cls = '') => `<svg class="i ${cls}" viewBox="0 0 24 24" aria-hidden="true">${ICON[n] || ''}</svg>`;
const fmtName = f => ({ srt: 'SRT', vtt: 'WebVTT', ass: 'ASS', ssa: 'SSA', sbv: 'SBV', lrc: 'LRC' })[f] || String(f || '').toUpperCase();
const isWin = () => HAS_DOM && /Windows/i.test(navigator.userAgent), isLinux = () => HAS_DOM && /Linux/i.test(navigator.userAgent) && !/Android/i.test(navigator.userAgent);

function stats(S) {
  const f = FORMATS[S.ext] || (S.ext ? S.ext.toUpperCase() : '—'), out = [];
  out.push([S.w ? `${S.w} × ${S.h}` : '…', t('pixels'), S.w ? `${S.w} × ${S.h}` : null]);
  out.push([S.dur ? clock(S.dur) : '…', t('length'), S.dur ? clock(S.dur) : null]);
  out.push([f, t('format'), S.fps ? `${f} · ${fpsText(S.fps)} fps` : f]);
  if (S.info && S.info.size) out.push([R.bytes(S.info.size), t('size'), R.bytes(S.info.size)]);
  return out.map(x => (x[2] === null ? [x[0], x[1]] : x));
}
const toc = S => S.chapters.map((c, i) => ({ lv: 1, id: `vch-${i}`, text: `${clock(c.start)} · ${c.title || t('Chapter {n}', { n: i + 1 })}` }));

function render(d, ctx) {
  const S = d.view;
  unmount();
  ctx.body.className = 'pages vp-host';
  ctx.body.innerHTML = `<div class="vp paused" role="region" tabindex="-1" data-sub="${store.subSize()}" aria-label="${esc(t('Video player'))}">
    <video class="vp-v" preload="auto" playsinline></video>
    <div class="vp-subs" aria-live="off"></div>
    <div class="vp-osd" aria-live="polite"></div>
    <div class="vp-pop"></div>
    <i class="vp-spin" hidden></i>
    <button class="vp-big" aria-label="${esc(t('Play'))}">${ic('play')}</button>
    <div class="vp-card vp-resume" hidden></div>
    <div class="vp-card vp-err" hidden></div>
    <div class="vp-ctl">
      <div class="vp-seek" role="slider" tabindex="0" aria-label="${esc(t('Position'))}" aria-valuemin="0">
        <div class="vp-track"><div class="vp-buf"></div><i class="vp-ab" hidden></i><i class="vp-played"></i><div class="vp-chs"></div><i class="vp-hov"></i></div>
        <span class="vp-knob"></span>
        <div class="vp-tip" hidden><div class="vp-thumb"></div><b class="vp-tt"></b><small class="vp-tc"></small></div>
      </div>
      <div class="vp-row">
        <button class="vp-b vp-play" data-v="play">${ic('play')}</button>
        <button class="vp-b" data-v="back" title="${esc(t('Back 5 seconds'))} (←)" aria-label="${esc(t('Back 5 seconds'))}">${ic('back')}</button>
        <button class="vp-b" data-v="fwd" title="${esc(t('Forward 5 seconds'))} (→)" aria-label="${esc(t('Forward 5 seconds'))}">${ic('fwd')}</button>
        <div class="vp-vol"><button class="vp-b" data-v="mute">${ic('volHi')}</button><div class="vp-vs" role="slider" tabindex="0" aria-label="${esc(t('Volume'))}" aria-valuemin="0" aria-valuemax="100"><i class="vp-vt"><i class="vp-vf"></i></i><span class="vp-vk"></span></div></div>
        <span class="vp-time"><b class="vp-cur">0:00</b><span> / </span><span class="vp-dur">--:--</span></span>
        <span class="vp-chn"></span>
        <span class="vp-sp"></span>
        <button class="vp-b vp-txt vp-abb" data-v="ab" title="${esc(t('Repeat a part: set A, then B'))}" aria-label="${esc(t('Repeat a part: set A, then B'))}">A·B</button>
        <button class="vp-b" data-v="loop" title="${esc(t('Repeat the video'))}" aria-label="${esc(t('Repeat the video'))}" aria-pressed="false">${ic('loop')}</button>
        <button class="vp-b vp-txt" data-v="speed" title="${esc(t('Speed'))} (&lt; &gt;)" aria-label="${esc(t('Speed'))}" aria-haspopup="menu" aria-expanded="false">1×</button>
        <button class="vp-b" data-v="cc" title="${esc(t('Subtitles'))} (C)" aria-label="${esc(t('Subtitles'))}" aria-haspopup="menu" aria-expanded="false">${ic('cc')}</button>
        <button class="vp-b" data-v="shot" title="${esc(t('Save this frame as PNG'))}" aria-label="${esc(t('Save this frame as PNG'))}">${ic('shot')}</button>
        <button class="vp-b" data-v="pip" title="${esc(t('Picture in picture'))}" aria-label="${esc(t('Picture in picture'))}">${ic('pip')}</button>
        <button class="vp-b" data-v="full" title="${esc(t('Full screen'))} (F)" aria-label="${esc(t('Full screen'))}">${ic('full')}</button>
      </div>
    </div>
    <div class="vp-menu" role="menu" hidden></div>
    <input type="file" class="vp-file" accept=".srt,.vtt,.ass,.ssa,.sbv,.lrc" hidden>
  </div>`;
  const root = ctx.body.querySelector('.vp'), v = root.querySelector('.vp-v'), $ = s => root.querySelector(s);
  const p = P = { d, S, ctx, root, v, $, offs: [], raf: 0, hideT: 0, saveT: 0, lastSub: '', started: false, deltas: [], frameCb: 0, thumb: null, menu: null, drag: null, gone: false };
  const on = (el, ev, fn, o) => { el.addEventListener(ev, fn, o); p.offs.push(() => el.removeEventListener(ev, fn, o)); };
  p.on = on;
  /* volume and its memory */
  const vol = store.vol(); v.volume = clamp(+vol.v, 0, 1); v.muted = !!vol.m;
  v.playbackRate = S.rate || 1; v.loop = !!S.loop;
  if (!(HAS_DOM && document.pictureInPictureEnabled)) $('[data-v=pip]').hidden = true;
  /* the chapters on the timeline (their ids are the outline's: a click there seeks) */
  paintChapters(p);
  /* the video */
  on(v, 'loadedmetadata', () => {
    S.w = v.videoWidth; S.h = v.videoHeight; S.dur = Number.isFinite(v.duration) ? v.duration : 0;
    root.classList.toggle('novid', !S.w);
    $('.vp-dur').textContent = clock(S.dur); $('.vp-seek').setAttribute('aria-valuemax', String(Math.round(S.dur)));
    paintChapters(p); ctx.meta({ stats: stats(S) });
    if (S.w && ctx.fitWindow && !d.fitted) { d.fitted = true; ctx.fitWindow(S.w, S.h); }
    /* where it was: the same document drawn again goes on as it was; a file opened again offers its place */
    if (S.at != null) { p.started = true; v.currentTime = S.at; if (S.playing) playNow(p); S.at = null; }
    else if (S.resume && S.resume < S.dur - Math.min(10, S.dur / 10) && !p.started) offerResume(p);
    else if (S.auto !== false) playNow(p);
    paint(p);
  });
  on(v, 'durationchange', () => { if (Number.isFinite(v.duration) && v.duration && Math.abs(v.duration - S.dur) > .5) { S.dur = v.duration; $('.vp-dur').textContent = clock(S.dur); paintChapters(p); ctx.meta({ stats: stats(S) }); } });
  on(v, 'play', () => { if (p.stepTo) { clearTimeout(p.stepTo.t); p.stepTo = null; } if (p.probe) { clearTimeout(p.probe.t); p.probe = null; } p.started = true; p.hid = 0; root.classList.remove('paused', 'ended', 'ask'); root.classList.add('playing'); hideCard(p, '.vp-resume'); paintPlay(p); loop(p); watchFrames(p); wake(p); });
  on(v, 'pause', () => { root.classList.add('paused'); root.classList.remove('playing'); paintPlay(p); keepPos(p, true); wake(p); });
  on(v, 'ended', () => { root.classList.add('ended'); paintPlay(p); if (p.ctx.progress) p.ctx.progress(1); forget(p); wake(p); });
  on(v, 'waiting', () => { $('.vp-spin').hidden = false; });
  ['playing', 'canplay', 'seeked', 'pause'].forEach(ev => on(v, ev, () => { $('.vp-spin').hidden = true; }));
  on(v, 'progress', () => paintBuf(p));
  on(v, 'timeupdate', () => { if (v.paused) paint(p); keepPos(p); });
  on(v, 'seeked', () => {
    paint(p);
    /* paused: the frame a seek shows is noted (where it starts, for a step of a frame). Frames shown from now on answer
       a step's seek; none within 1.5 s (a webview that tells of none): the step ends there, as it was asked */
    if (!v.paused || v.seeking) return;
    watchFrames(p);
    const w = p.stepTo; if (w) { w.since = performance.now(); clearTimeout(w.t); w.t = setTimeout(() => { if (p.stepTo === w) p.stepTo = null; }, 1500); }
  });
  on(v, 'loadeddata', () => { if (v.paused) watchFrames(p); });
  /* an ended video taken back on the timeline is no longer ended: Play goes on from there, not from the start */
  on(v, 'seeking', () => { if (root.classList.contains('ended') && !v.ended) { root.classList.remove('ended'); paintPlay(p); } });
  on(v, 'ratechange', () => { S.rate = v.playbackRate; $('[data-v=speed]').textContent = `${rateText(v.playbackRate)}×`; });
  on(v, 'volumechange', () => { paintVol(p); R.save && R.save('sr.vol', { v: +v.volume.toFixed(2), m: v.muted }); });
  on(v, 'error', () => showError(p));
  on(v, 'enterpictureinpicture', () => root.classList.add('pip'));
  on(v, 'leavepictureinpicture', () => root.classList.remove('pip'));
  /* clicks: the picture plays and pauses, a double click is full screen */
  on(v, 'click', () => { if (p.justClosed) { p.justClosed = false; return; } toggle(p); });
  on(v, 'dblclick', () => full(p));
  /* pressed from the keyboard, the focus goes to the player: the button hides as it plays (out of the Tab order), and
     the focus would be lost with it */
  on($('.vp-big'), 'click', e => { if (e.detail) e.currentTarget.blur(); else root.focus({ preventScroll: true }); if (root.classList.contains('ended')) v.currentTime = 0; playNow(p); });
  on(root, 'click', e => {
    const b = e.target.closest('[data-v]'); if (!b || !root.contains(b)) return;
    const a = b.dataset.v;
    if (e.detail) b.blur();
    if (a === 'play') toggle(p);
    else if (a === 'back') skip(p, -5);
    else if (a === 'fwd') skip(p, 5);
    else if (a === 'mute') { v.muted = !v.muted; if (!v.muted && !v.volume) v.volume = .5; }
    else if (a === 'ab') ab(p);
    else if (a === 'loop') { v.loop = S.loop = !v.loop; paintLoop(p); osd(p, v.loop ? t('Repeat on') : t('Repeat off')); R.sound && R.sound(v.loop ? 'toggle_on' : 'toggle_off'); }
    else if (a === 'speed') menu(p, 'speed', b, !e.detail);
    else if (a === 'cc') menu(p, 'cc', b, !e.detail);
    else if (a === 'shot') snapshot(p);
    else if (a === 'pip') pip(p);
    else if (a === 'full') full(p);
  });
  /* the menus */
  on($('.vp-menu'), 'click', e => menuClick(p, e));
  on($('.vp-file'), 'change', e => loadFile(p, e.target));
  /* the controls show with the mouse and go after 2.5 s while it plays */
  on(document, 'pointermove', e => { if (e.movementX || e.movementY || e.pointerType !== 'mouse') wake(p); }, { passive: true });
  on(root, 'pointerdown', () => wake(p), { passive: true });
  on(root, 'focusin', e => { if (e.target.closest('.vp-ctl')) wake(p); });   /* reached with Tab while the bar is hidden */
  on(root, 'pointerleave', () => { if (!v.paused && !p.menu && !p.drag) { clearTimeout(p.hideT); p.hideT = setTimeout(() => idle(p, true), 700); } });
  on(document, 'fullscreenchange', () => { const f = document.fullscreenElement === root; root.classList.toggle('full', f); const b = $('[data-v=full]'); b.innerHTML = ic(f ? 'unfull' : 'full'); b.title = `${f ? t('Exit full screen') : t('Full screen')} (F)`; b.setAttribute('aria-label', f ? t('Exit full screen') : t('Full screen')); });
  on(document, 'pointerdown', e => { p.justClosed = false; if (p.menu && !e.target.closest('.vp-menu, [data-v=speed], [data-v=cc]')) { closeMenu(p); p.justClosed = true; } }, { capture: true });
  /* the outline's chapters */
  on(document, 'click', e => { const a = e.target.closest && e.target.closest('#toc a[data-h^="vch-"]'); if (a) { const c = S.chapters[+a.dataset.h.slice(4)]; if (c) { v.currentTime = c.start; wake(p); } } });
  seekBar(p); volBar(p);
  addEventListener('pagehide', p.onHide = () => keepPos(p, true));
  paintPlay(p); paintVol(p); paintLoop(p); paintAB(p); paintCC(p);
  $('[data-v=speed]').textContent = `${rateText(v.playbackRate)}×`;
  v.crossOrigin = 'anonymous';  /* the media scheme answers CORS: the frame can be read for a PNG */
  v.src = S.src;
  return { stats: stats(S), toc: toc(S) };
}

/* ---------- playing ---------- */
function playNow(p) {
  const r = p.v.play(); if (r && r.catch) r.catch(() => { if (p.gone || !p.v.paused) return; p.root.classList.add('paused', 'ask'); paintPlay(p); });
}
function toggle(p) {
  const v = p.v; if (p.root.classList.contains('err')) return;
  if (!p.$('.vp-resume').hidden) { hideCard(p, '.vp-resume'); playNow(p); return; }
  if (v.paused || v.ended) { if (v.ended) v.currentTime = 0; playNow(p); pop(p, 'play'); } else { v.pause(); pop(p, 'pause'); }
}
function skip(p, s) {
  const v = p.v; if (!Number.isFinite(v.duration)) return;
  v.currentTime = clamp(v.currentTime + s, 0, v.duration - .05); paint(p);
  osd(p, s > 0 ? t('+{n} s', { n: s }) : t('−{n} s', { n: -s }));
}
function step(p, dir) {
  const v = p.v; if (!v.paused) v.pause();
  if (p.probe) return;   /* the frame on screen is being learnt: the step comes once it is */
  /* no frame told of since the video loaded (or its first frame was shown before it was asked for): the step couldn't
     check that the frame it brings is another one. A seek to where it stands shows the same frame again and says where
     it starts (watchFrames, then the step); none within 400 ms, the step goes on as before */
  if (p.frameT == null && v.requestVideoFrameCallback && !v.seeking) {
    const q = p.probe = { dir, t: setTimeout(() => { if (p.probe === q) { p.probe = null; if (!p.gone && v.paused) stepNow(p, dir); } }, 400) };
    v.currentTime = v.currentTime; watchFrames(p);
    return;
  }
  stepNow(p, dir);
}
function stepNow(p, dir) {
  const v = p.v;
  const from = p.frameT, s = frameStep(v.currentTime, p.frameT, p.S.fps, dir, v.duration);
  v.currentTime = s.to; p.frameT = s.at;   /* until the frame shown says where it really starts (watchFrames) */
  /* the frame the seek brings is checked to be another one (stepAgain), when the one on screen is known */
  if (p.stepTo) clearTimeout(p.stepTo.t);
  p.stepTo = v.requestVideoFrameCallback && from != null ? { dir, from, n: 0, t: 0, since: Infinity, pf: p.pf } : null;
  watchFrames(p);
  osd(p, dir > 0 ? t('Next frame') : t('Previous frame'));
}
/* the seek of a step showed the frame starting at `at`. The same picture as before means
   the frame on screen lasts longer than the rate says (a variable frame rate, a guessed rate): the step goes on, a
   frame's length at a time, then (past 8 tries) in growing strides, at most STEP_TRIES seeks in all */
const STEP_TRIES = 16;
function stepAgain(p, at) {
  const w = p.stepTo, v = p.v; if (!w) return;
  clearTimeout(w.t);
  if (p.gone || !v.paused || (at != null && Math.abs(at - w.from) > 1e-4)) { p.stepTo = null; return; }   /* another frame: done */
  p.frameT = w.from;   /* still the same frame, whose start is known */
  const f = 1 / (p.S.fps || 30), end = Number.isFinite(v.duration) && v.duration > 0 ? v.duration : Infinity;
  const to = clamp(v.currentTime + w.dir * f * 2 ** Math.max(0, w.n - 8), 0, end);
  if (++w.n > STEP_TRIES || Math.abs(to - v.currentTime) < 1e-6) { p.stepTo = null; return; }   /* the first or the last frame */
  w.since = Infinity; w.pf = p.pf; v.currentTime = to; watchFrames(p);
}
function speed(p, dir) {
  const v = p.v, i = SPEEDS.findIndex(x => x >= v.playbackRate - 1e-3), j = clamp((i < 0 ? 3 : i) + dir, 0, SPEEDS.length - 1);
  v.playbackRate = SPEEDS[j]; osd(p, t('Speed {n}×', { n: rateText(SPEEDS[j]) }));
  if (p.menu === 'speed') repaintMenu(p, null);
}
function volume(p, dv) {
  const v = p.v; v.muted = false; v.volume = clamp(Math.round((v.volume + dv) * 100) / 100, 0, 1);
  osd(p, t('Volume {n} %', { n: Math.round(v.volume * 100) }));
}
function ab(p) {
  const S = p.S, v = p.v;
  if (S.a == null) { S.a = v.currentTime; osd(p, t('A set at {time}: now choose B', { time: clock(S.a) })); }
  else if (S.b == null) {
    let b = v.currentTime; if (Math.abs(b - S.a) < .3) { osd(p, t('B must be later than A')); R.sound && R.sound('unavailable'); return; }
    if (b < S.a) [S.a, b] = [b, S.a]; S.b = b; osd(p, t('Repeating {a} to {b}', { a: clock(S.a), b: clock(S.b) })); R.sound && R.sound('toggle_on');
    if (v.currentTime > S.b || v.currentTime < S.a) v.currentTime = S.a;
  } else { S.a = S.b = null; osd(p, t('Repeat off')); R.sound && R.sound('toggle_off'); }
  paintAB(p);
}
async function full(p) {
  try { if (document.fullscreenElement) await document.exitFullscreen(); else await p.root.requestFullscreen({ navigationUI: 'hide' }); } catch { osd(p, t("Full screen isn't available here")); }
}
async function pip(p) {
  try { if (document.pictureInPictureElement) await document.exitPictureInPicture(); else await p.v.requestPictureInPicture(); } catch { osd(p, t("Picture in picture isn't available here")); }
}
/* the frame on screen as a PNG, saved as a copy beside the video */
async function snapshot(p) {
  const v = p.v, S = p.S; if (!v.videoWidth) { R.toast(t('There is no frame to save yet'), { sound: 'unavailable' }); return; }
  const cv = document.createElement('canvas'); cv.width = v.videoWidth; cv.height = v.videoHeight;
  let blob = null;
  try { cv.getContext('2d').drawImage(v, 0, 0); blob = await new Promise((res, rej) => { try { cv.toBlob(b => (b ? res(b) : rej(new Error('empty'))), 'image/png'); } catch (e) { rej(e); } }); }
  catch { R.toast(t("This frame can't be saved"), { sub: t("The system's video engine doesn't let StellarVisor read this video's pictures."), sound: 'error' }); return; }
  finally { cv.width = cv.height = 0; }   /* a 4K frame is 33 MB of pixels: let go once it is a PNG */
  const base = S.name.replace(/\.[^.]+$/, '');
  await p.ctx.save(new Uint8Array(await blob.arrayBuffer()), `${base} ${fileClock(v.currentTime)}.png`, { name: 'PNG', extensions: ['png'] }, 'image/png');
}

/* ---------- where you stopped, per file ---------- */
function keepPos(p, now) {
  if (!now) { if (p.saveT) return; p.saveT = setTimeout(() => { p.saveT = 0; keepPos(p, true); }, 4000); return; }
  const v = p.v, S = p.S, d = v.duration; if (!Number.isFinite(d) || !d || !p.started) return;
  if (p.ctx.progress) p.ctx.progress(v.ended ? 1 : clamp(v.currentTime / d, 0, 1));  /* Home's "Continue watching" */
  if (!R.load) return;
  const all = R.load(POS_KEY, {}), k = posKey(S);
  /* pl: playing (or paused only because you left the reader), so bringing it back goes on playing */
  if (v.ended) delete all[k];
  else all[k] = { t: Math.round(v.currentTime * 10) / 10, d: Math.round(d), at: Date.now(), pl: (!v.paused && !v.ended) || !!p.hid };
  Object.keys(all).sort((a, b) => all[b].at - all[a].at).slice(200).forEach(x => delete all[x]);
  R.save(POS_KEY, all);
}
function forget(p) { if (!R.load) return; const all = R.load(POS_KEY, {}); delete all[posKey(p.S)]; R.save(POS_KEY, all); }
function offerResume(p) {
  const S = p.S, c = p.$('.vp-resume'), at = S.resume;
  p.v.currentTime = at;  /* the frame where you stopped stays behind the offer */
  c.innerHTML = `<small>${esc(t('You stopped here last time'))}</small><div class="vp-cb"><button class="btn pri" data-r="go">${ic('play')}${esc(t('Resume from {time}', { time: clock(at) }))}</button><button class="btn sec" data-r="start">${ic('replay')}${esc(t('Start over'))}</button></div>`;
  c.hidden = false; p.root.classList.add('offer');
  c.onclick = e => { const b = e.target.closest('[data-r]'); if (!b) return; if (b.dataset.r === 'start') p.v.currentTime = 0; hideCard(p, '.vp-resume'); playNow(p); };
  requestAnimationFrame(() => { const b = c.querySelector('[data-r=go]'); if (b) b.focus({ preventScroll: true }); });
}
function hideCard(p, sel) { const c = p.$(sel); if (c && !c.hidden) { c.hidden = true; if (sel === '.vp-resume') p.root.classList.remove('offer'); } }

/* ---------- a video that can't play ---------- */
function showError(p) {
  const v = p.v, e = v.error; if (!e || p.gone) return;
  const c = p.$('.vp-err'), code = e.code;
  const title = code === 4 ? t("This video's format or codec can't be played here") : code === 2 ? t('The video stopped loading') : code === 3 ? t("This video is damaged or can't be decoded") : t("This video can't be played");
  const hint = code === 4 || code === 3 ? (isWin() ? t("Videos in HEVC (H.265) need Microsoft's HEVC Video Extensions, from the Microsoft Store. Other formats may need the system's own player.") : isLinux() ? t('StellarVisor plays video through GStreamer: installing its plugins (good, bad, ugly and libav) adds most formats.') : t("Try opening it with the system's own player.")) : t('Check that the file is still there and try again.');
  const path = p.S.info && p.S.info.path;
  c.innerHTML = `<span class="vp-ei">${ic('warn')}</span><b>${esc(title)}</b><p>${esc(hint)}</p>${R.native && path ? `<div class="vp-cb"><button class="btn sec" data-e="reveal">${ic('folder')}${esc(t('Show in folder'))}</button></div><small>${esc(t("From there, open it with the system's player."))}</small>` : ''}`;
  c.hidden = false; p.root.classList.add('err'); p.$('.vp-spin').hidden = true; p.$('.vp-big').hidden = true;
  /* an error while it plays leaves the element unpaused: the bar would keep showing Pause */
  if (!v.paused) { try { v.pause(); } catch { /* gone */ } } else paintPlay(p);
  c.onclick = ev => { if (ev.target.closest('[data-e=reveal]')) R.native.reveal(path).catch(() => {}); };
}

/* ---------- drawing the state ---------- */
function paintPlay(p) {
  const b = p.$('.vp-play'), on = !p.v.paused && !p.v.ended, ended = p.v.ended;
  b.innerHTML = ic(on ? 'pause' : ended ? 'replay' : 'play');
  const l = on ? t('Pause') : ended ? t('Play again') : t('Play'); b.title = `${l} (K)`; b.setAttribute('aria-label', l);
  const big = p.$('.vp-big'); big.innerHTML = ic(ended ? 'replay' : 'play'); big.setAttribute('aria-label', ended ? t('Play again') : t('Play'));
}
function paintVol(p) {
  const v = p.v, lv = v.muted ? 0 : v.volume, b = p.$('[data-v=mute]');
  b.innerHTML = ic(lv === 0 ? 'volOff' : lv < .5 ? 'vol' : 'volHi');
  const l = v.muted ? t('Unmute') : t('Mute'); b.title = `${l} (M)`; b.setAttribute('aria-label', l);
  const vs = p.$('.vp-vs'); vs.style.setProperty('--v', lv); vs.setAttribute('aria-valuenow', String(Math.round(lv * 100))); vs.setAttribute('aria-valuetext', `${Math.round(lv * 100)} %`);
}
function paintLoop(p) { const b = p.$('[data-v=loop]'); b.classList.toggle('on', p.v.loop); b.setAttribute('aria-pressed', String(p.v.loop)); }
function paintAB(p) {
  const S = p.S, b = p.$('[data-v=ab]'), band = p.$('.vp-ab'), d = p.v.duration;
  b.classList.toggle('on', S.b != null); b.classList.toggle('half', S.a != null && S.b == null);
  b.textContent = S.a != null && S.b == null ? 'A·…' : 'A·B';
  if (S.a == null || !Number.isFinite(d) || !d) { band.hidden = true; return; }
  band.hidden = false; band.style.left = `${S.a / d * 100}%`; band.style.width = S.b == null ? '2px' : `${(S.b - S.a) / d * 100}%`;
}
function paintCC(p) { const b = p.$('[data-v=cc]'); b.classList.toggle('on', p.S.track >= 0); }
function paintBuf(p) {
  const v = p.v, d = v.duration, box = p.$('.vp-buf'); if (!Number.isFinite(d) || !d) return;
  let h = ''; for (let i = 0; i < v.buffered.length; i++) h += `<i style="left:${(v.buffered.start(i) / d * 100).toFixed(2)}%;width:${((v.buffered.end(i) - v.buffered.start(i)) / d * 100).toFixed(2)}%"></i>`;
  if (h !== p.lastBuf) { p.lastBuf = h; box.innerHTML = h; }
}
function paintChapters(p) {
  const S = p.S, d = S.dur || p.v.duration, box = p.$('.vp-chs');
  box.innerHTML = S.chapters.map((c, i) => (i && Number.isFinite(d) && d ? `<i id="vch-${i}" style="left:${(c.start / d * 100).toFixed(3)}%"></i>` : `<i id="vch-${i}" hidden></i>`)).join('');
}
/* a cue's HTML, made once (paint runs every frame while the video plays) */
const cueHtml = new WeakMap();
const cueHtmlOf = c => { let h = cueHtml.get(c); if (h == null) { h = cueHTML(c.text); cueHtml.set(c, h); } return h; };
const chapterAt = (S, s) => { let c = null; for (const x of S.chapters) if (x.start <= s + .01) c = x; return c; };
/* the timeline, the time and the subtitles (every frame while it plays) */
function paint(p) {
  const v = p.v, S = p.S, d = v.duration, now = v.currentTime;
  if (!p.drag) {
    const k = Number.isFinite(d) && d ? clamp(now / d, 0, 1) : 0;
    p.$('.vp-seek').style.setProperty('--p', k);
    const c = clock(now); if (c !== p.lastClock) { p.lastClock = c; p.$('.vp-cur').textContent = c; p.$('.vp-seek').setAttribute('aria-valuenow', String(Math.round(now))); p.$('.vp-seek').setAttribute('aria-valuetext', `${c} / ${clock(d)}`); }
  }
  const ch = S.chapters.length > 1 ? chapterAt(S, now) : null, cn = ch ? ch.title : '';
  if (cn !== p.lastCh) { p.lastCh = cn; p.$('.vp-chn').textContent = cn; }
  /* A-B: back to A at B */
  if (S.a != null && S.b != null && now >= S.b && !v.paused) v.currentTime = S.a;
  /* subtitles */
  const tr = S.tracks[S.track], html = tr ? cuesAt(tr.cues, now * 1000 - S.delay).map(c => `<span class="vp-cue">${cueHtmlOf(c)}</span>`).join('<br>') : '';
  if (html !== p.lastSub) { p.lastSub = html; p.$('.vp-subs').innerHTML = html; }
}
function loop(p) {
  cancelAnimationFrame(p.raf);
  const f = () => { if (p.gone) return; paint(p); if (!p.v.paused) p.raf = requestAnimationFrame(f); };
  p.raf = requestAnimationFrame(f);
}
/* the frames shown (requestVideoFrameCallback): the start of the one on screen (p.frameT, for a step of a frame), and
   the frame rate from the times between them while it plays at 1x. Asked again for each frame while it plays; paused,
   once (a step), for the frame the seek brings */
function watchFrames(p) {
  const v = p.v, S = p.S; if (!v.requestVideoFrameCallback || p.frameCb || p.gone) return;
  if (!p.onFrame) {
    let last = -1;
    p.onFrame = (now, m) => {
      p.frameCb = 0; if (p.gone) return;
      /* only a frame handed to the screen after the step's seek was asked for says what it shows: one told of while the
         seek is on its way, or one already seen, may still be an earlier one (judged the same, it made the step go on
         past the next frame); the next one is awaited. Which is newer is told by the count of frames shown
         (presentedFrames): judged by the time of the seeked event, as it was, the seek's own frame (handed to the
         screen a few ms before that event) never counted, so no step was ever checked and a long frame stopped every
         step. Without the count, the time is still used */
      const pf = m.presentedFrames, seen = p.pf; if (pf > (p.pf || 0)) p.pf = pf;
      if (p.stepTo && v.paused && (v.seeking || (pf != null && p.stepTo.pf != null ? pf <= p.stepTo.pf || pf <= seen : m.presentationTime < p.stepTo.since))) { p.frameCb = v.requestVideoFrameCallback(p.onFrame); return; }
      p.frameT = m.mediaTime;
      if (p.probe) { const q = p.probe; p.probe = null; clearTimeout(q.t); if (v.paused) { stepNow(p, q.dir); return; } }   /* learnt: the step asked for */
      if (p.stepTo) stepAgain(p, m.mediaTime);
      if (!S.fps && !v.paused) {
        if (last >= 0 && v.playbackRate === 1) p.deltas.push(m.mediaTime - last);
        last = m.mediaTime;
        if (p.deltas.length >= 40) { S.fps = fpsFrom(p.deltas); if (S.fps) p.ctx.meta({ stats: stats(S) }); else p.deltas = []; }
      } else last = -1;
      if (!v.paused) p.frameCb = v.requestVideoFrameCallback(p.onFrame);
    };
  }
  p.frameCb = v.requestVideoFrameCallback(p.onFrame);
}

/* ---------- the controls come and go ---------- */
function wake(p) {
  if (p.gone) return;
  idle(p, false); clearTimeout(p.hideT);
  p.hideT = setTimeout(() => { if (p.v.paused || p.menu || p.drag) return; const c = p.$('.vp-ctl'); if (c.matches(':hover') || c.querySelector(':focus-visible')) wake(p); else idle(p, true); }, 2500);
}
function idle(p, on) {
  if (on && (p.v.paused || p.menu || p.drag)) on = false;
  p.root.classList.toggle('idle', on); document.body.classList.toggle('vp-idle', on);
}
/* a word in the middle (+5 s, Volume 40 %, Speed 1.5×), and the play / pause sign that grows and goes */
function osd(p, text) {
  const o = p.$('.vp-osd'); o.textContent = text; o.classList.remove('on'); void o.offsetWidth; o.classList.add('on');
  clearTimeout(p.osdT); p.osdT = setTimeout(() => o.classList.remove('on'), 900); wake(p);
}
function pop(p, icon) {
  const o = p.$('.vp-pop'); o.innerHTML = ic(icon); o.classList.remove('on'); void o.offsetWidth; o.classList.add('on');
}

/* ---------- the timeline: click or drag to go there; the pointer over it shows the time, the chapter and the frame ---------- */
function seekBar(p) {
  const bar = p.$('.vp-seek'), tip = p.$('.vp-tip'), v = p.v, S = p.S;
  const at = e => { const r = p.$('.vp-track').getBoundingClientRect(); return clamp((e.clientX - r.left) / r.width, 0, 1); };
  const show = (k, x) => {
    const d = v.duration; if (!Number.isFinite(d) || !d) { tip.hidden = true; return; }
    const s = k * d, ch = S.chapters.length > 1 ? chapterAt(S, s) : null;
    tip.hidden = false; p.$('.vp-tt').textContent = clock(s); p.$('.vp-tc').textContent = ch ? ch.title : '';
    bar.style.setProperty('--h', k);
    const r = bar.getBoundingClientRect(), w = tip.offsetWidth || 170; tip.style.left = `${clamp(x - r.left, w / 2 + 2, r.width - w / 2 - 2)}px`;
    thumbAt(p, s);
  };
  p.on(bar, 'pointermove', e => { if (!p.drag) show(at(e), e.clientX); });
  p.on(bar, 'pointerleave', () => { if (!p.drag) { tip.hidden = true; bar.style.removeProperty('--h'); } });
  p.on(bar, 'pointerdown', e => {
    if (e.button !== 0 || !Number.isFinite(v.duration)) return;
    e.preventDefault(); bar.setPointerCapture(e.pointerId);
    p.drag = { id: e.pointerId, was: !v.paused }; bar.classList.add('drag');
    const go = ev => { const k = at(ev); bar.style.setProperty('--p', k); p.$('.vp-cur').textContent = clock(k * v.duration); show(k, ev.clientX); if (v.fastSeek && p.drag && p.drag.moved) v.fastSeek(k * v.duration); else v.currentTime = k * v.duration; };
    go(e);
    const mv = ev => { if (ev.pointerId !== e.pointerId) return; p.drag.moved = true; go(ev); };
    const up = ev => {
      if (ev.pointerId !== e.pointerId) return;
      bar.removeEventListener('pointermove', mv); bar.removeEventListener('pointerup', up); bar.removeEventListener('pointercancel', up);
      v.currentTime = at(ev) * v.duration; p.drag = null; bar.classList.remove('drag'); tip.hidden = true; bar.style.removeProperty('--h'); paint(p); wake(p);
    };
    bar.addEventListener('pointermove', mv); bar.addEventListener('pointerup', up); bar.addEventListener('pointercancel', up);
  });
}
/* the small frame over the timeline: a second, muted video that seeks to the time under the pointer, one seek at a time */
function thumbAt(p, s) {
  const box = p.$('.vp-thumb'); if (!p.S.w || p.root.classList.contains('err')) { box.hidden = true; return; }
  let th = p.thumb;
  if (!th) {
    th = p.thumb = { v: document.createElement('video'), busy: false, want: null };
    th.v.crossOrigin = 'anonymous'; th.v.muted = true; th.v.preload = 'metadata'; th.v.playsInline = true; th.v.disablePictureInPicture = true; th.v.src = p.S.src;  /* only the frames it seeks to are loaded */
    th.v.addEventListener('seeked', () => { th.busy = false; if (th.want != null) { const w = th.want; th.want = null; seekThumb(th, w); } });
    th.v.addEventListener('loadedmetadata', () => { if (th.want != null) { const w = th.want; th.want = null; seekThumb(th, w); } });
    th.v.addEventListener('error', () => { box.hidden = true; });
    box.appendChild(th.v);
  }
  box.hidden = false; box.style.aspectRatio = `${p.S.w} / ${p.S.h}`;
  if (th.busy || th.v.readyState < 1) th.want = s; else seekThumb(th, s);
}
function seekThumb(th, s) { if (Math.abs(th.v.currentTime - s) < .25) return; th.busy = true; th.v.currentTime = s; }
/* the volume: a slider that opens beside the button */
function volBar(p) {
  const bar = p.$('.vp-vs'), v = p.v;
  const at = e => { const r = bar.querySelector('.vp-vt').getBoundingClientRect(); return clamp((e.clientX - r.left) / r.width, 0, 1); };
  p.on(bar, 'pointerdown', e => {
    if (e.button !== 0) return; e.preventDefault(); bar.setPointerCapture(e.pointerId); p.drag = { vol: true };
    const set = ev => { v.muted = false; v.volume = Math.round(at(ev) * 100) / 100; };
    set(e);
    const mv = ev => set(ev), up = () => { bar.removeEventListener('pointermove', mv); bar.removeEventListener('pointerup', up); bar.removeEventListener('pointercancel', up); p.drag = null; wake(p); };
    bar.addEventListener('pointermove', mv); bar.addEventListener('pointerup', up); bar.addEventListener('pointercancel', up);
  });
  p.on(p.$('.vp-vol'), 'wheel', e => { e.preventDefault(); volume(p, e.deltaY < 0 ? .05 : -.05); }, { passive: false });
}

/* ---------- menus: speed, and subtitles (the tracks, a file, the delay and the size) ---------- */
function menu(p, kind, btn, keys) {
  if (p.menu === kind) { closeMenu(p); return; }
  if (p.menuBtn && p.menuBtn !== btn) p.menuBtn.setAttribute('aria-expanded', 'false');  /* the other menu's button */
  p.menu = kind; p.menuBtn = btn; paintMenu(p);
  const m = p.$('.vp-menu'); m.hidden = false;
  const r = btn.getBoundingClientRect(), box = p.root.getBoundingClientRect(), right = clamp(box.right - r.right - 6, 8, Math.max(8, box.width - m.offsetWidth - 8));
  m.style.right = `${right}px`;
  R.anim && R.anim(m, [{ opacity: 0, transform: 'translate3d(0,8px,0) scale(.97)' }, { opacity: 1, transform: 'none' }], { d: 260, e: R.EASE && R.EASE.out, clear: true });
  btn.setAttribute('aria-expanded', 'true');
  /* opened from the keyboard: the focus goes in, on the choice that is on (the arrows walk the menu, Esc comes back) */
  if (keys) { const on = m.querySelector('[aria-checked=true]') || menuItems(p)[0]; if (on) on.focus({ preventScroll: true }); }
  R.sound && R.sound('dropdown'); wake(p);
}
const menuItems = p => [...p.$('.vp-menu').querySelectorAll('button:not([disabled])')];
function closeMenu(p) {
  if (!p.menu) return false;
  const m = p.$('.vp-menu'), inside = m.contains(document.activeElement);
  p.menu = null; m.hidden = true; if (p.menuBtn) p.menuBtn.setAttribute('aria-expanded', 'false'); wake(p);
  if (inside && p.menuBtn && p.menuBtn.isConnected) p.menuBtn.focus({ preventScroll: true });   /* not lost with the menu */
  return true;
}
/* the menu drawn again (a delay, a size) keeps the focus on the button that was pressed */
function repaintMenu(p, b) {
  const m = p.$('.vp-menu'), had = m.contains(document.activeElement), k = b && b.dataset.m, x = b && b.dataset.x;
  paintMenu(p);
  if (!had) return;
  const same = [...m.querySelectorAll('[data-m]')].find(e => e.dataset.m === k && e.dataset.x === x && !e.disabled);
  const to = same || (k ? menuItems(p).find(e => e.dataset.m === k) : m.querySelector('[aria-checked=true]')) || menuItems(p)[0]; if (to) to.focus({ preventScroll: true });
}
function paintMenu(p) {
  const S = p.S, m = p.$('.vp-menu');
  if (p.menu === 'speed') {
    m.innerHTML = `<h6>${esc(t('Speed'))}</h6>${SPEEDS.map(s => `<button role="menuitemradio" aria-checked="${Math.abs(p.v.playbackRate - s) < 1e-3}" data-m="rate" data-x="${s}"><span>${s === 1 ? esc(R.tc('speed', 'Normal')) : `${rateText(s)}×`}</span>${Math.abs(p.v.playbackRate - s) < 1e-3 ? ic('check') : ''}</button>`).join('')}`;
    return;
  }
  const item = (i, label, sub) => `<button role="menuitemradio" aria-checked="${S.track === i}" data-m="track" data-x="${i}"><span><b>${esc(label)}</b>${sub ? `<small>${esc(sub)}</small>` : ''}</span>${S.track === i ? ic('check') : ''}</button>`;
  const size = store.subSize(), dl = S.delay / 1000;
  m.innerHTML = `<h6>${esc(t('Subtitles'))}</h6>${item(-1, t('Off'))}
    ${S.tracks.map((x, i) => item(i, x.label + (x.flags && x.flags.includes('forced') ? ` · ${t('forced')}` : ''), `${x.file} · ${fmtName(x.fmt)}`)).join('')}
    ${S.tracks.length ? '' : `<p class="vp-mn">${esc(t('No subtitles were found beside the video.'))}</p>`}
    <button role="menuitem" data-m="load">${ic('file')}<span>${esc(t('Load subtitles…'))}</span></button>
    <div class="vp-msep"></div>
    <div class="vp-mrow"><span>${esc(t('Delay'))}</span><button class="vp-mb" data-m="delay" data-x="-100" aria-label="${esc(t('Earlier'))}" title="${esc(t('Earlier'))}">${ic('minus')}</button><b class="vp-dl">${dl > 0 ? '+' : ''}${R.num(dl, 1)} s</b><button class="vp-mb" data-m="delay" data-x="100" aria-label="${esc(t('Later'))}" title="${esc(t('Later'))}">${ic('plus')}</button><button class="vp-mb vp-mr" data-m="delay" data-x="0"${S.delay ? '' : ' disabled'}>${esc(t('Reset'))}</button></div>
    <div class="vp-mrow"><span>${esc(t('Size'))}</span><div class="vp-seg">${['s', 'm', 'l'].map(z => `<button data-m="size" data-x="${z}" class="${size === z ? 'on' : ''}" aria-pressed="${size === z}" aria-label="${esc(z === 's' ? t('Small') : z === 'm' ? t('Medium') : t('Large'))}" title="${esc(z === 's' ? t('Small') : z === 'm' ? t('Medium') : t('Large'))}"><i style="font-size:${z === 's' ? 11 : z === 'm' ? 14 : 17}px">A</i></button>`).join('')}</div></div>`;
}
function menuClick(p, e) {
  const b = e.target.closest('[data-m]'); if (!b || b.disabled) return;
  const S = p.S, k = b.dataset.m, x = b.dataset.x;
  /* a choice that closes the menu, made with the mouse: the focus isn't handed back to the menu's button (Space would
     open the menu again instead of playing or pausing) */
  if (e.detail && (k === 'rate' || k === 'track' || k === 'load')) b.blur();
  if (k === 'rate') { p.v.playbackRate = +x; closeMenu(p); return; }
  if (k === 'track') { S.track = +x; p.lastSub = null; paint(p); paintCC(p); closeMenu(p); return; }
  if (k === 'load') { closeMenu(p); p.$('.vp-file').click(); return; }
  if (k === 'delay') { S.delay = +x ? S.delay + +x : 0; p.lastSub = null; paint(p); repaintMenu(p, b); osd(p, t('Subtitle delay {n} s', { n: `${S.delay > 0 ? '+' : ''}${R.num(S.delay / 1000, 1)}` })); return; }
  if (k === 'size') { R.save && R.save('sr.subsize', x); p.root.dataset.sub = x; repaintMenu(p, b); }
}
async function loadFile(p, input) {
  const f = input.files && input.files[0]; input.value = ''; if (!f) return;
  try {
    const s = R.subs.open(await f.arrayBuffer(), f.name);
    if (!s.cues.length) { R.toast(t('No subtitles in this file'), { sub: f.name, sound: 'unavailable' }); return; }
    const lang = (sidecars(p.S.name, [{ name: f.name }])[0] || {}).lang || '';
    p.S.tracks.push({ label: lang ? langName(lang) : f.name.replace(/\.[^.]+$/, ''), lang, flags: [], file: f.name, fmt: s.fmt, cues: s.cues });
    p.S.track = p.S.tracks.length - 1; p.lastSub = null; paint(p); paintCC(p);
    R.toast(t('Subtitles loaded'), { sub: f.name, sound: 'success' });
  } catch { R.toast(t("Couldn't read the subtitles"), { sub: f.name, sound: 'error' }); }
}

/* ---------- the keys, while the video is the document on screen (no dialog, menu or palette over it) ---------- */
function onKey(e) {
  const p = P; if (!p || p.gone || !p.root.isConnected || e.defaultPrevented) return;
  if (!document.querySelector('#v-md.is-on') || document.querySelector('.overlay.on, .ctx:not([hidden]), #ctx:not([hidden]), .fmenu-o.on, #pal.on') || (R.settingsOpen && R.settingsOpen())) return;
  const at = sel => !!(e.target.closest && e.target.closest(sel));
  /* a field, the folder tree or the left panel keep their keys */
  if (at('input, textarea, select, [contenteditable]:not([contenteditable="false"]), #side, .tr, [role=tree]')) return;
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const v = p.v, k = e.key || '', low = k.length === 1 ? k.toLowerCase() : k;
  if (k === 'Escape') { if (closeMenu(p)) { e.preventDefault(); e.stopPropagation(); } return; }
  /* in a menu: the arrows go from choice to choice, Tab leaves it (closed, from its button) */
  if (p.menu && at('.vp-menu')) {
    if (k === 'Tab') { closeMenu(p); return; }
    if (k === 'ArrowDown' || k === 'ArrowUp' || k === 'Home' || k === 'End') {
      const it = menuItems(p), i = it.indexOf(document.activeElement), j = k === 'Home' ? 0 : k === 'End' ? it.length - 1 : (i + (k === 'ArrowDown' ? 1 : -1) + it.length) % it.length;
      if (it[j]) it[j].focus({ preventScroll: true });
      e.preventDefault(); e.stopPropagation(); wake(p); return;
    }
  }
  /* Space and Enter press the button that has the focus: the player's own (reached with Tab: a click lets go of the
     focus), its menus and cards, or one outside the player */
  if ((k === 'Enter' || k === ' ') && at('.vp-menu, .vp-card, button, a, [role=button]')) return;
  /* the timeline and the volume, reached with Tab: every arrow (and Page Up / Down) moves them, as any slider; the
     other keys stay the player's */
  const sl = at('.vp-seek') ? 'seek' : at('.vp-vs') ? 'vol' : '';
  let ok = true;
  if (sl && /^(ArrowLeft|ArrowRight|ArrowUp|ArrowDown|PageUp|PageDown)$/.test(k)) {
    const sg = k === 'ArrowRight' || k === 'ArrowUp' || k === 'PageUp' ? 1 : -1, big = k.startsWith('Page');
    if (sl === 'vol') volume(p, sg * (big ? .2 : .05)); else skip(p, sg * (big ? 30 : 5));
  } else if (sl === 'vol' && (k === 'Home' || k === 'End')) volume(p, k === 'End' ? 1 : -1);
  else if (low === ' ' || low === 'k') toggle(p);
  else if (k === 'ArrowLeft') skip(p, -5);
  else if (k === 'ArrowRight') skip(p, 5);
  else if (low === 'j') skip(p, -10);
  else if (low === 'l') skip(p, 10);
  else if (k === 'ArrowUp') volume(p, .05);
  else if (k === 'ArrowDown') volume(p, -.05);
  else if (low === 'm') { v.muted = !v.muted; osd(p, v.muted ? t('Muted') : t('Volume {n} %', { n: Math.round(v.volume * 100) })); }
  else if (low === 'f') full(p);
  else if (k === '<') speed(p, -1);
  else if (k === '>') speed(p, 1);
  else if (k === ',' && v.paused) step(p, -1);
  else if (k === '.' && v.paused) step(p, 1);
  else if (low === 'c') { const S = p.S; if (!S.tracks.length) { osd(p, t('No subtitles')); } else { S.track = S.track >= 0 ? -1 : Math.max(0, S.lastTrack ?? 0); if (S.track >= 0) S.lastTrack = S.track; p.lastSub = null; paint(p); paintCC(p); osd(p, S.track >= 0 ? S.tracks[S.track].label : t('Subtitles off')); R.sound && R.sound(S.track >= 0 ? 'toggle_on' : 'toggle_off'); } }
  else if (k === 'Home') { v.currentTime = 0; paint(p); }
  else if (k === 'End' && Number.isFinite(v.duration)) { v.currentTime = Math.max(0, v.duration - .05); paint(p); }
  else if (/^[0-9]$/.test(k) && Number.isFinite(v.duration)) { v.currentTime = v.duration * (+k / 10); paint(p); }
  else ok = false;
  if (ok) { e.preventDefault(); e.stopPropagation(); wake(p); }
}
if (HAS_DOM) document.addEventListener('keydown', onKey);

/* ---------- leaving: everything let go ---------- */
function unmount() {
  const p = P; if (!p) return;
  const v = p.v;
  keepPos(p, true); clearTimeout(p.saveT);
  /* the reader lets go of the player before every drawing (js/app.js renderDoc): shown again, it goes on where it was,
     playing if it was */
  if (v.readyState >= 1 && (p.started || v.currentTime > 0)) { p.S.at = v.currentTime; p.S.playing = !v.paused && !v.ended; }
  p.gone = true; P = null;
  cancelAnimationFrame(p.raf); clearTimeout(p.hideT); clearTimeout(p.osdT); if (p.stepTo) clearTimeout(p.stepTo.t); if (p.probe) clearTimeout(p.probe.t);
  if (p.frameCb && v.cancelVideoFrameCallback) v.cancelVideoFrameCallback(p.frameCb);
  p.offs.forEach(f => f()); removeEventListener('pagehide', p.onHide);
  if (HAS_DOM) {
    document.body.classList.remove('vp-idle');
    if (document.pictureInPictureElement === v) document.exitPictureInPicture().catch(() => {});
    if (document.fullscreenElement && p.root.contains(document.fullscreenElement) || document.fullscreenElement === p.root) document.exitFullscreen().catch(() => {});
  }
  try { v.pause(); } catch { /* gone */ }
  v.removeAttribute('src'); try { v.load(); } catch { /* released */ }
  if (p.thumb) { p.thumb.v.removeAttribute('src'); try { p.thumb.v.load(); } catch { /* released */ } }
}

/* the space the window adds around the video: what a window of the video's shape needs on top of it */
function chrome() {
  const p = P; if (!p) return { x: 0, y: 0, top: 0 };
  const b = p.root.getBoundingClientRect();
  return { x: innerWidth - b.width, y: innerHeight - b.height, top: b.top };
}
const size = d => (d && d.view && d.view.w ? [d.view.w, d.view.h] : null);

/* the document is closed: the player goes if it is on screen; the place you stopped stays in sr.video */
function free(d) { if (P && P.d === d) unmount(); if (d && d.view) { d.view.at = null; d.view.playing = null; } }

/* leaving the reader (Home, the store): a video nobody sees pauses (not one in picture in picture), and goes on when
   you come back to it within ten minutes */
function hide() { const p = P; if (!p || p.gone || p.v.paused || p.v.ended || (HAS_DOM && document.pictureInPictureElement === p.v)) return; p.hid = Date.now(); p.v.pause(); }
function show() { const p = P; if (!p || p.gone || !p.hid) return; const fresh = Date.now() - p.hid < RESUME_MS; p.hid = 0; if (fresh && p.v.paused) playNow(p); }
const playing = () => !!(P && !P.gone && !P.v.paused && !P.v.ended);

R.video = { open, render, unmount, free, sample, size, chrome, hide, show, playing, editable: false,
  /* the pure parts, for tools/test.mjs */
  clock, fileClock, sidecars, cuesAt, fpsFrom, frameStep, cueHTML, langName, boxes, parseMoov, qtText, webmDuration };
})();
