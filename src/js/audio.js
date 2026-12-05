/* StellarVisor · music (.mp3, .m4a, .aac, .flac, .ogg, .opus, .wav and what else the system's web engine plays).
   The song streams from disk (the app's media scheme, which answers HTTP Range requests; a blob: URL in the preview)
   into one <audio> element that lives outside the page, so drawing the sheet again (Edit, a resize) never stops it.
   A card on the desk: the cover from the tags (or art drawn from the title), title, artist and album, and the waveform
   as the seek bar. The peaks are worked out in the background: a file under 60 MB is decoded whole, a bigger one in
   1 MB pieces read by range (WAV straight from its samples), so nothing waits for them. Play, ±5 s, speed, volume,
   loop, an A-B loop with markers you drag, the keys, and Windows' media keys and overlay (navigator.mediaSession).
   The tags are read from the bytes they need (the head, the tail for ID3v1, the atoms of an MP4 wherever they are):
   ID3v2.2/2.3/2.4 and ID3v1, Vorbis comments and FLAC pictures (FLAC, Ogg Vorbis, Opus), MP4 'ilst' atoms, RIFF INFO
   and a WAV's id3 chunk. Synced lyrics from a .lrc beside the song or from the tags (SYLT, or LRC text in the lyrics)
   scroll as it plays; a line is a seek. The other songs in its folder are the playlist (natural order, N and P).
   Edit changes the tags (MP3 and WAV: a new ID3v2.4 tag, the audio bytes untouched) and trims: drag across the
   waveform and the part you keep is saved as a WAV copy. The parsers and writers are pure (tools/test.mjs). */
'use strict';
(() => {
const R = window.R = window.R || {};
const t = (s, v) => R.t(s, v);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const extOf = n => { const m = /\.([^.\\/]+)$/.exec(n || ''); return m ? m[1].toLowerCase() : ''; };
const stemOf = n => String(n || '').replace(/\.[^.\\/]+$/, '');
const loc = () => (R.i18n ? R.i18n.locale : 'en-US');
const num = (n, d = 0) => (R.num ? R.num(n, d) : (+n || 0).toFixed(d));
const pad2 = n => String(n).padStart(2, '0');
/* 3:07, 1:02:03; with tenths for the trim (0:12.4) */
const clock = s => { s = Math.max(0, Math.floor(+s || 0)); const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, x = s % 60; return h ? `${h}:${pad2(m)}:${pad2(x)}` : `${m}:${pad2(x)}`; };
/* the locale's formatters, made once per language (not on every call: the A-B times are written on every drag) */
const perLoc = mk => { let l = null, v = null; return () => { const x = loc(); if (x !== l) { l = x; v = mk(x); } return v; }; };
const decimalSep = perLoc(l => (0.5).toLocaleString(l)[1] || '.');
const rateFmt = perLoc(l => new Intl.NumberFormat(l, { maximumFractionDigits: 2 }));
const nameOrder = perLoc(l => new Intl.Collator(l, { numeric: true, sensitivity: 'base' }));
const clockT = s => { s = Math.max(0, +s || 0); const w = Math.floor(s), d = Math.floor((s - w) * 10); return `${clock(w)}${decimalSep()}${d}`; };
const rateTxt = r => rateFmt().format(+r || 1);
const LIMIT_WHOLE = 60 * 1048576, CHUNK = 1048576, NP = 2000;
/* the biggest song saved with new tags: it is read whole, rewritten and handed whole to the engine */
const LIMIT_TAGS = 1024 * 1048576;
/* a lossy song decodes to some twenty times its size (50 minutes of MP3 at 128 kbps: 48 MB on disk, 1 GB of samples
   and 3.5 GB while the engine decodes it whole; in pieces it stays near 1 GB):
   past 16 MB its peaks are read in pieces too */
const LOSSY_WHOLE = 16 * 1048576, LOSSY = /^(MP[123]|AAC|Ogg Vorbis|Opus)$/;

/* ================= bytes ================= */
const u8 = x => (x instanceof Uint8Array ? x : new Uint8Array(x || 0));
const str = (b, a, n) => { let s = ''; for (let i = a; i < a + n && i < b.length; i++) s += String.fromCharCode(b[i]); return s; };
const be16 = (b, i) => (i + 2 <= b.length ? (b[i] << 8) | b[i + 1] : 0);
const be24 = (b, i) => (i + 3 <= b.length ? (b[i] << 16) | (b[i + 1] << 8) | b[i + 2] : 0);
const be32 = (b, i) => (i + 4 <= b.length ? b[i] * 16777216 + ((b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) : 0);
const le16 = (b, i) => (i + 2 <= b.length ? b[i] | (b[i + 1] << 8) : 0);
const le32 = (b, i) => (i + 4 <= b.length ? b[i] + ((b[i + 1] << 8) | (b[i + 2] << 16)) + b[i + 3] * 16777216 : 0);
const ss32 = (b, i) => (i + 4 <= b.length ? ((b[i] & 127) << 21) | ((b[i + 1] & 127) << 14) | ((b[i + 2] & 127) << 7) | (b[i + 3] & 127) : 0);
const decoders = {};
const dec = (enc, b) => { try { return (decoders[enc] || (decoders[enc] = new TextDecoder(enc))).decode(b); } catch { return ''; } };
const utf8 = b => dec('utf-8', b);
const latin1 = b => dec('windows-1252', b);
/* UTF-8 when it is, Windows-1252 otherwise (RIFF INFO and ID3v1 have no stated encoding) */
const guess = b => { try { return new TextDecoder('utf-8', { fatal: true }).decode(b); } catch { return latin1(b); } };
/* the zeros at the end cut off by a loop: /\0+$/ is tried from every zero of a long run (80 000 zeros followed by one
   letter took 18 s) */
const trimNul = s => { let e = s.length; while (e && s.charCodeAt(e - 1) === 0) e--; return e === s.length ? s : s.slice(0, e); };
/* (a byte-order mark goes too: each string of a UTF-16 frame with several values starts with its own) */
const clean = s => trimNul(String(s || '')).replace(/\0/g, ' / ').replace(/[\u0001-\u0008\u000B\u000C\u000E-\u001F﻿]/g, '').trim();
const concat = parts => { const n = parts.reduce((a, p) => a + p.length, 0), out = new Uint8Array(n); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; } return out; };
const enc8 = s => new TextEncoder().encode(String(s));
const ascii = s => Uint8Array.from(String(s), c => c.charCodeAt(0) & 255);
const W32 = (v, le) => { const b = new Uint8Array(4); new DataView(b.buffer).setUint32(0, v >>> 0, !!le); return b; };
const W16 = (v, le) => { const b = new Uint8Array(2); new DataView(b.buffer).setUint16(0, v & 65535, !!le); return b; };
const SS = v => Uint8Array.of((v >>> 21) & 127, (v >>> 14) & 127, (v >>> 7) & 127, v & 127);
const b64 = s => { try { const bin = atob(String(s).replace(/\s+/g, '')); const o = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) o[i] = bin.charCodeAt(i); return o; } catch { return null; } };
const mimeOf = (b, m) => (b && b[0] === 0x89 && b[1] === 0x50 ? 'image/png' : b && b[0] === 0xFF && b[1] === 0xD8 ? 'image/jpeg' : b && str(b, 0, 4) === 'RIFF' ? 'image/webp' : b && str(b, 0, 3) === 'GIF' ? 'image/gif' : /^image\//.test(m || '') ? m : /^(jpe?g)$/i.test(m || '') ? 'image/jpeg' : /^png$/i.test(m || '') ? 'image/png' : 'image/jpeg');

/* ID3v1's genres (and Winamp's), for "(17)" and the number in ID3v1 */
const GENRES = 'Blues|Classic Rock|Country|Dance|Disco|Funk|Grunge|Hip-Hop|Jazz|Metal|New Age|Oldies|Other|Pop|R&B|Rap|Reggae|Rock|Techno|Industrial|Alternative|Ska|Death Metal|Pranks|Soundtrack|Euro-Techno|Ambient|Trip-Hop|Vocal|Jazz+Funk|Fusion|Trance|Classical|Instrumental|Acid|House|Game|Sound Clip|Gospel|Noise|Alternative Rock|Bass|Soul|Punk|Space|Meditative|Instrumental Pop|Instrumental Rock|Ethnic|Gothic|Darkwave|Techno-Industrial|Electronic|Pop-Folk|Eurodance|Dream|Southern Rock|Comedy|Cult|Gangsta|Top 40|Christian Rap|Pop/Funk|Jungle|Native American|Cabaret|New Wave|Psychedelic|Rave|Showtunes|Trailer|Lo-Fi|Tribal|Acid Punk|Acid Jazz|Polka|Retro|Musical|Rock & Roll|Hard Rock|Folk|Folk-Rock|National Folk|Swing|Fast Fusion|Bebop|Latin|Revival|Celtic|Bluegrass|Avantgarde|Gothic Rock|Progressive Rock|Psychedelic Rock|Symphonic Rock|Slow Rock|Big Band|Chorus|Easy Listening|Acoustic|Humour|Speech|Chanson|Opera|Chamber Music|Sonata|Symphony|Booty Bass|Primus|Groove|Satire|Slow Jam|Club|Tango|Samba|Folklore|Ballad|Power Ballad|Rhythmic Soul|Freestyle|Duet|Punk Rock|Drum Solo|A Cappella|Euro-House|Dance Hall|Goa|Drum & Bass|Club-House|Hardcore|Terror|Indie|Britpop|Afro-Punk|Polsk Punk|Beat|Christian Gangsta Rap|Heavy Metal|Black Metal|Crossover|Contemporary Christian|Christian Rock|Merengue|Salsa|Thrash Metal|Anime|J-Pop|Synthpop'.split('|');
/* ID3v2.3 writes "(17)", several as "(17)(6)", a refinement as "(4)Eurodisco" (the words win) and "((" for a "(" */
function genreOf(s) {
  s = clean(s); if (!s) return '';
  const refs = []; let m;
  while ((m = /^\((\d+|RX|CR)\)/.exec(s))) { refs.push(m[1] === 'RX' ? 'Remix' : m[1] === 'CR' ? 'Cover' : GENRES[+m[1]] || m[1]); s = s.slice(m[0].length); }
  if (s.startsWith('((')) s = s.slice(1);
  if (refs.length) return clean(s) || [...new Set(refs)].join(' / ');
  if (/^\d+$/.test(s)) return GENRES[+s] || s;
  if (s === 'RX') return 'Remix'; if (s === 'CR') return 'Cover';
  return s;
}

/* ================= tags =================
   Every reader fills the same object: { title, artist, album, year, track, genre, comment, lyrics, sylt, pic } and the
   facts of the stream it can see (fmt, rate, ch, bits). None of them throws: a damaged tag gives what it could read. */
const blank = () => ({ title: '', artist: '', album: '', year: '', track: '', genre: '', comment: '', lyrics: '', sylt: null, pic: null });
const put = (T, k, v) => { v = clean(v); if (v && !T[k]) T[k] = v; };

/* ---------- ID3v2 (2.2, 2.3, 2.4) ---------- */
const unsync = b => { const o = new Uint8Array(b.length); let n = 0; for (let i = 0; i < b.length; i++) { o[n++] = b[i]; if (b[i] === 0xFF && b[i + 1] === 0) i++; } return o.subarray(0, n); };
/* where a string in encoding `e` ends, and where what follows starts */
function term(b, i, e) {
  if (e === 1 || e === 2) { for (let j = i; j + 1 < b.length; j += 2) if (!b[j] && !b[j + 1]) return [j, j + 2]; return [b.length, b.length]; }
  for (let j = i; j < b.length; j++) if (!b[j]) return [j, j + 1];
  return [b.length, b.length];
}
function id3text(b, e) {
  if (e === 0) return latin1(b);
  if (e === 3) return utf8(b);
  if (e === 2) return dec('utf-16be', b);
  if (b[0] === 0xFE && b[1] === 0xFF) return dec('utf-16be', b.subarray(2));
  if (b[0] === 0xFF && b[1] === 0xFE) return dec('utf-16le', b.subarray(2));
  return dec('utf-16le', b);
}
/* the size of the tag at the start of b (header, frames, padding and footer), or 0 */
const id3size = b => (b.length >= 10 && b[0] === 0x49 && b[1] === 0x44 && b[2] === 0x33 && b[3] >= 2 && b[3] <= 4 ? 10 + ss32(b, 6) + (b[5] & 0x10 ? 10 : 0) : 0);
const ID22 = { TT2: 'TIT2', TP1: 'TPE1', TP2: 'TPE2', TAL: 'TALB', TYE: 'TYER', TRK: 'TRCK', TCO: 'TCON', COM: 'COMM', PIC: 'APIC', ULT: 'USLT', SLT: 'SYLT', TXX: 'TXXX' };
const validId = (b, i, n) => { for (let k = 0; k < n; k++) { const c = b[i + k]; if (!((c >= 0x41 && c <= 0x5A) || (c >= 0x30 && c <= 0x39))) return false; } return i + n <= b.length; };
function id3(b, T = blank()) {
  b = u8(b);
  const out = { tags: T, ver: 0, size: 0, frames: [] };
  if (!id3size(b)) return out;
  const ver = b[3], flags = b[5], size = ss32(b, 6);
  out.ver = ver; out.size = id3size(b);
  let body = b.subarray(10, Math.min(b.length, 10 + size));
  if (ver < 4 && flags & 0x80) body = unsync(body);
  let i = 0;
  try { if (flags & 0x40) i = ver === 3 ? 4 + be32(body, 0) : ver === 4 ? ss32(body, 0) : 0; } catch { i = 0; }
  const hl = ver === 2 ? 6 : 10, idn = ver === 2 ? 3 : 4;
  for (let guard = 0; i + hl <= body.length && guard < 5000; guard++) {
    if (!validId(body, i, idn)) break;   /* the padding, or junk */
    const id = str(body, i, idn);
    let len = ver === 2 ? be24(body, i + 3) : ver === 4 ? ss32(body, i + 4) : be32(body, i + 4);
    /* some writers put plain sizes in a 2.4 tag: take the one after which another frame (or the end) follows */
    if (ver === 4) { const alt = be32(body, i + 4); if (alt !== len) { const ok = n => i + hl + n === body.length || validId(body, i + hl + n, 4) || (i + hl + n < body.length && !body[i + hl + n]); if (!ok(len) && ok(alt)) len = alt; } }
    const fl = ver === 2 ? 0 : body[i + 9];
    let d = body.subarray(i + hl, Math.min(body.length, i + hl + len));
    const cut = i + hl + len > body.length;
    i += hl + len;
    if (cut && (id === 'APIC' || id === 'PIC')) { out.cutPic = true; continue; }   /* a cover cut short (a tag too big to read whole) would show broken: read again when the tags are saved */
    if (ver === 3 && fl & 0xC0) continue;            /* compressed or encrypted */
    if (ver === 3 && fl & 0x20) d = d.subarray(1);   /* grouped: its group's number comes first (read as the text's encoding, kept on a retag) */
    if (ver === 4) {
      if (fl & 0x0C) continue;
      if (fl & 0x40) d = d.subarray(1);
      if (fl & 0x01) d = d.subarray(4);
      if (fl & 0x02) d = unsync(d);
    }
    out.frames.push({ id, data: d });
    try { id3frame(ver === 2 ? (ID22[id] || id) : id, d, T, ver); } catch { /* one bad frame: the others still count */ }
  }
  return out;
}
function id3frame(id, d, T, ver = 4) {
  const e = d[0];
  if (id === 'TXXX') {
    const [a, n] = term(d, 1, e), desc = clean(id3text(d.subarray(1, a), e)).toUpperCase();
    if (/^(UNSYNCED ?|UNSYNC ?)?LYRICS$/.test(desc)) put(T, 'lyrics', id3text(d.subarray(n), e));
    return;
  }
  if (id[0] === 'T') {
    const v = id3text(d.subarray(1), e);
    if (id === 'TIT2') put(T, 'title', v); else if (id === 'TPE1') put(T, 'artist', v); else if (id === 'TALB') put(T, 'album', v);
    else if (id === 'TYER' || id === 'TDRC' || id === 'TDOR' || id === 'TORY') put(T, 'year', v);
    else if (id === 'TRCK') put(T, 'track', v);
    else if (id === 'TCON') put(T, 'genre', [...new Set(trimNul(v).split('\0').map(genreOf).filter(Boolean))].join(' / '));   /* 2.4: several, each maybe a number */
    else if (id === 'TPE2' && !T.artist) put(T, 'artist', v);
    return;
  }
  if (id === 'COMM' || id === 'USLT') {
    const [a, n] = term(d, 4, e), desc = clean(id3text(d.subarray(4, a), e)), v = id3text(d.subarray(n), e);
    if (id === 'USLT') put(T, 'lyrics', trimNul(v));
    else if (!/^iTun|^ID3v1|^Songs-DB|^MusicMatch/i.test(desc)) put(T, 'comment', v);
    return;
  }
  if (id === 'SYLT') {
    const fmt = d[4];
    let [, n] = term(d, 6, e);
    const lines = [];
    for (let guard = 0; n < d.length && guard < 20000; guard++) {
      const [a, nx] = term(d, n, e); const text = clean(id3text(d.subarray(n, a), e)); n = nx;
      if (n + 4 > d.length) break;
      const at = be32(d, n); n += 4;
      /* format 1 counts MPEG frames: taken as MP3's 1152 samples at 44.1 kHz until the stream is known (probe) */
      lines.push({ start: fmt === 1 ? Math.round(at * 1152 / 44.1) : at, text: text.replace(/^[\r\n]+/, ''), ...(fmt === 1 ? { frame: at } : {}) });
    }
    if (lines.length && !T.sylt) T.sylt = lines;
    return;
  }
  if (id === 'APIC' || id === 'PIC') {
    let j, mime;
    if (ver === 2) { mime = str(d, 1, 3); j = 4; } else { const [a, n] = term(d, 1, 0); mime = latin1(d.subarray(1, a)); j = n; }
    const type = d[j]; const [, n] = term(d, j + 1, e); const data = d.slice(n);
    if (data.length > 16 && (!T.pic || (type === 3 && T.pic.type !== 3))) T.pic = { mime: mimeOf(data, mime), data, type };
  }
}
/* ---------- ID3v1 (the last 128 bytes) ---------- */
function id3v1(b, T = blank()) {
  b = u8(b);
  if (b.length < 128 || str(b, b.length - 128, 3) !== 'TAG') return false;
  const o = b.length - 128, f = (a, n) => clean(guess(b.subarray(o + a, o + a + n)).replace(/\0.*$/s, ''));
  put(T, 'title', f(3, 30)); put(T, 'artist', f(33, 30)); put(T, 'album', f(63, 30)); put(T, 'year', f(93, 4));
  const v11 = b[o + 125] === 0 && b[o + 126] !== 0;
  put(T, 'comment', f(97, v11 ? 28 : 30));
  if (v11) put(T, 'track', String(b[o + 126]));
  if (b[o + 127] < GENRES.length) put(T, 'genre', GENRES[b[o + 127]]);
  return true;
}
/* ---------- Vorbis comments (FLAC, Ogg Vorbis, Opus) and FLAC's picture block ---------- */
function flacPic(d) {
  d = u8(d); let i = 4;
  const ml = be32(d, i); const mime = latin1(d.subarray(i + 4, i + 4 + ml)); i += 4 + ml;
  const dl = be32(d, i); i += 4 + dl + 16;
  const n = be32(d, i); i += 4;
  if (!n || i + n > d.length) return null;
  const data = d.slice(i, i + n);
  return { mime: mimeOf(data, mime), data, type: be32(d, 0) };
}
function vorbis(d, T = blank()) {
  d = u8(d);
  let i = 4 + le32(d, 0);
  const n = le32(d, i); i += 4;
  const many = {};
  let total = '';
  for (let k = 0; k < n && k < 5000 && i + 4 <= d.length; k++) {
    const l = le32(d, i); i += 4; if (i + l > d.length) break;
    const s = utf8(d.subarray(i, i + l)); i += l;
    const eq = s.indexOf('='); if (eq < 1) continue;
    const key = s.slice(0, eq).toUpperCase(), v = s.slice(eq + 1);
    try {
      if (key === 'METADATA_BLOCK_PICTURE') { const p = flacPic(b64(v) || []); if (p && (!T.pic || (p.type === 3 && T.pic.type !== 3))) T.pic = p; continue; }
      if (key === 'COVERART') { const data = b64(v); if (data && data.length > 16 && !T.pic) T.pic = { mime: mimeOf(data), data, type: 3 }; continue; }
    } catch { continue; }
    (many[key] || (many[key] = [])).push(clean(v));
    if (key === 'TRACKTOTAL' || key === 'TOTALTRACKS') total = clean(v);
  }
  const one = (...ks) => { for (const k of ks) if (many[k] && many[k].length) return many[k].filter(Boolean).join(' / '); return ''; };
  put(T, 'title', one('TITLE')); put(T, 'artist', one('ARTIST', 'ALBUMARTIST', 'ALBUM ARTIST')); put(T, 'album', one('ALBUM'));
  put(T, 'year', one('DATE', 'YEAR', 'ORIGINALDATE')); put(T, 'genre', genreOf(one('GENRE')));
  put(T, 'comment', one('COMMENT', 'DESCRIPTION'));
  const tr = one('TRACKNUMBER'); put(T, 'track', tr && total && !tr.includes('/') ? `${tr}/${total}` : tr);
  const ly = (many.LYRICS || many.UNSYNCEDLYRICS || many['UNSYNCED LYRICS'] || many.SYNCEDLYRICS || [])[0]; if (ly) put(T, 'lyrics', ly);
  return T;
}
/* the blocks of a FLAC stream from b[at] ("fLaC"); need: how many bytes it takes to read them all */
function flac(b, at, I) {
  b = u8(b); let i = at + 4;
  I.fmt = 'FLAC';
  for (let guard = 0; guard < 400 && i + 4 <= b.length; guard++) {
    const h = b[i], type = h & 127, len = be24(b, i + 1); i += 4;
    if (i + len > b.length) { I.need = i + len; return; }
    const d = b.subarray(i, i + len);
    try {
      if (type === 0) { I.rate = (d[10] << 12) | (d[11] << 4) | (d[12] >> 4); I.ch = ((d[12] >> 1) & 7) + 1; I.bits = (((d[12] & 1) << 4) | (d[13] >> 4)) + 1; I.info = b.slice(i - 4, i + len); }
      else if (type === 4) vorbis(d, I.tags);
      else if (type === 6) { const p = flacPic(d); if (p && (!I.tags.pic || (p.type === 3 && I.tags.pic.type !== 3))) I.tags.pic = p; }
    } catch { /* the next block */ }
    i += len;
    if (h & 128) { I.audioAt = i; return; }
  }
  I.audioAt = i;
}
/* Ogg: the first stream's packets, until its comment header is whole */
function ogg(b, at, I) {
  b = u8(b);
  const packets = []; let cur = [], serial = -1, i = at, done = false, wantHeaders = 3;
  for (let guard = 0; guard < 4000 && i + 27 <= b.length && str(b, i, 4) === 'OggS'; guard++) {
    const segs = b[i + 26], sn = le32(b, i + 14); let p = i + 27 + segs;
    if (p > b.length) break;
    if (serial < 0) serial = sn;
    const mine = sn === serial;
    for (let k = 0; k < segs; k++) {
      const l = b[i + 27 + k]; if (p + l > b.length) { I.need = p + l + 65536; return; }
      if (mine) { cur.push(b.subarray(p, p + l)); if (l < 255) { packets.push(concat(cur)); cur = []; } }
      p += l;
    }
    i = p;
    if (packets.length >= 1 && wantHeaders === 3) { const h = packets[0]; if (str(h, 0, 8) === 'OpusHead') wantHeaders = 2; else if (h[0] === 0x7F && str(h, 1, 4) === 'FLAC') wantHeaders = 1 + be16(h, 7); }
    if (packets.length >= Math.max(2, wantHeaders)) { I.headEnd = i; done = true; break; }
  }
  if (!done && packets.length < 2) { I.need = Math.max(b.length * 2, 131072); return; }
  const h = packets[0], c = packets[1];
  if (h[0] === 1 && str(h, 1, 6) === 'vorbis') { I.fmt = 'Ogg Vorbis'; I.ch = h[11]; I.rate = le32(h, 12); if (c[0] === 3 && str(c, 1, 6) === 'vorbis') vorbis(c.subarray(7), I.tags); }
  else if (str(h, 0, 8) === 'OpusHead') { I.fmt = 'Opus'; I.ch = h[9]; I.rate = 48000; if (str(c, 0, 8) === 'OpusTags') vorbis(c.subarray(8), I.tags); }
  else if (h[0] === 0x7F && str(h, 1, 4) === 'FLAC') {
    I.fmt = 'Ogg FLAC'; const si = h.subarray(13); if (si.length >= 18 + 4) { const d = si.subarray(4); I.rate = (d[10] << 12) | (d[11] << 4) | (d[12] >> 4); I.ch = ((d[12] >> 1) & 7) + 1; }
    for (const p of packets.slice(1)) { const type = p[0] & 127; if (type === 4) vorbis(p.subarray(4), I.tags); else if (type === 6) { const pic = flacPic(p.subarray(4)); if (pic) I.tags.pic = I.tags.pic || pic; } }
  } else I.fmt = 'Ogg';
}
/* ---------- MP4 (m4a, m4b, ALAC): the atoms ---------- */
function* atoms(b, s, e) {
  for (let i = s, guard = 0; i + 8 <= e && guard < 10000; guard++) {
    let len = be32(b, i), hl = 8; const type = str(b, i + 4, 4);
    if (len === 1) { len = be32(b, i + 8) * 4294967296 + be32(b, i + 12); hl = 16; } else if (len === 0) len = e - i;
    if (len < hl) return;
    yield { type, s: i + hl, e: Math.min(e, i + len) };
    i += len;
  }
}
const child = (b, a, type) => { for (const x of atoms(b, a.s, a.e)) if (x.type === type) return x; return null; };
function mp4(moov, I) {
  const b = u8(moov), root = { s: be32(b, 0) === 1 ? 16 : 8, e: b.length };
  I.fmt = 'M4A';
  try {
    for (const tr of atoms(b, root.s, root.e)) {
      if (tr.type !== 'trak') continue;
      const stbl = ['mdia', 'minf', 'stbl'].reduce((a, k) => a && child(b, a, k), tr), stsd = stbl && child(b, stbl, 'stsd');
      if (!stsd) continue;
      const en = stsd.s + 8, code = str(b, en + 4, 4);
      if (/^(mp4a|alac|Opus|fLaC|ac-3|ec-3)$/.test(code)) {
        I.fmt = { mp4a: 'M4A (AAC)', alac: 'ALAC', Opus: 'M4A (Opus)', fLaC: 'M4A (FLAC)', 'ac-3': 'AC-3', 'ec-3': 'E-AC-3' }[code];
        I.ch = be16(b, en + 24); I.bits = be16(b, en + 26); I.rate = be16(b, en + 32);
        /* the entry's rate is 16 bits (96 kHz doesn't fit) and its size often says 16: ALAC's and FLAC's own boxes say
           what the stream is (after the entry's 36 bytes, 16 or 36 more in QuickTime's versions 1 and 2) */
        if (code === 'alac' || code === 'fLaC') {
          const v = be16(b, en + 16), kids = { s: en + 36 + (v === 1 ? 16 : v === 2 ? 36 : 0), e: Math.min(stsd.e, en + be32(b, en)) };
          const own = child(b, kids, code === 'alac' ? 'alac' : 'dfLa');
          if (own && code === 'alac' && own.e - own.s >= 28) { const r = be32(b, own.s + 24); if (r) { I.rate = r; I.bits = b[own.s + 9] || I.bits; I.ch = b[own.s + 13] || I.ch; } }
          else if (own && own.e - own.s >= 8 + 18) { const d = b.subarray(own.s + 8, own.e), r = (d[10] << 12) | (d[11] << 4) | (d[12] >> 4); if (r) { I.rate = r; I.ch = ((d[12] >> 1) & 7) + 1; I.bits = (((d[12] & 1) << 4) | (d[13] >> 4)) + 1; } }
        }
        break;
      }
    }
  } catch { /* no stream facts */ }
  const udta = child(b, root, 'udta'), meta = udta && child(b, udta, 'meta');
  if (!meta) return;
  /* 'meta' is a full box in MP4 (4 bytes of version and flags) and a plain one in QuickTime */
  const m = str(b, meta.s + 4, 4) === 'hdlr' ? meta : { s: meta.s + 4, e: meta.e };
  const ilst = child(b, m, 'ilst'); if (!ilst) return;
  const T = I.tags;
  for (const it of atoms(b, ilst.s, ilst.e)) {
    try {
      const data = child(b, it, 'data'); if (!data) continue;
      const kind = be32(b, data.s) & 0xFFFFFF, v = b.subarray(data.s + 8, data.e), s = () => utf8(v);
      switch (it.type) {
        case '©nam': put(T, 'title', s()); break;
        case '©ART': put(T, 'artist', s()); break;
        case 'aART': if (!T.artist) put(T, 'artist', s()); break;
        case '©alb': put(T, 'album', s()); break;
        case '©day': put(T, 'year', s()); break;
        case '©gen': put(T, 'genre', s()); break;
        case 'gnre': put(T, 'genre', GENRES[be16(v, 0) - 1] || ''); break;
        case '©cmt': put(T, 'comment', s()); break;
        case '©lyr': put(T, 'lyrics', s()); break;
        case 'trkn': { const n = be16(v, 2), of = be16(v, 4); if (n) put(T, 'track', of ? `${n}/${of}` : String(n)); break; }
        case 'covr': if (!T.pic && v.length > 16) T.pic = { mime: kind === 14 ? 'image/png' : mimeOf(v), data: v.slice(), type: 3 }; break;
        default: break;
      }
    } catch { /* the next item */ }
  }
}
/* ---------- RIFF INFO (WAV) ---------- */
const INFO = { INAM: 'title', IART: 'artist', IPRD: 'album', ICRD: 'year', ITRK: 'track', IPRT: 'track', IGNR: 'genre', ICMT: 'comment' };
function riffInfo(d, T = blank()) {
  d = u8(d); if (str(d, 0, 4) !== 'INFO') return T;
  for (let i = 4, guard = 0; i + 8 <= d.length && guard < 500; guard++) {
    const id = str(d, i, 4), len = le32(d, i + 4); i += 8;
    if (INFO[id]) put(T, INFO[id], id === 'IGNR' ? genreOf(guess(d.subarray(i, Math.min(d.length, i + len)))) : guess(d.subarray(i, Math.min(d.length, i + len))));
    i += len + (len & 1);
  }
  return T;
}
/* ---------- MP3 and ADTS AAC: the first frame header ---------- */
function frameInfo(b, at, I) {
  b = u8(b);
  for (let i = at; i + 4 <= b.length && i < at + 65536; i++) {
    if (b[i] !== 0xFF || (b[i + 1] & 0xE0) !== 0xE0) continue;
    const v = (b[i + 1] >> 3) & 3, layer = (b[i + 1] >> 1) & 3, br = b[i + 2] >> 4, ri = (b[i + 2] >> 2) & 3;
    if (layer === 0 && (b[i + 1] & 0xF6) === 0xF0) {   /* ADTS */
      const r = [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350][(b[i + 2] >> 2) & 15];
      if (!r) continue;
      I.fmt = 'AAC'; I.rate = r; I.ch = ((b[i + 2] & 1) << 2) | (b[i + 3] >> 6); I.audioAt = i; return true;
    }
    if (v === 1 || layer === 0 || br === 15 || br === 0 || ri === 3) continue;
    I.fmt = layer === 1 ? 'MP3' : layer === 2 ? 'MP2' : 'MP1';
    I.rate = [44100, 48000, 32000][ri] / (v === 3 ? 1 : v === 2 ? 2 : 4); I.ch = (b[i + 3] >> 6) === 3 ? 1 : 2; I.audioAt = i;
    return true;
  }
  return false;
}
/* the whole reading: `read(start, length)` gives bytes (fewer at the end of the file), `size` the file's length if known */
async function probe(read, sz = 0) {
  const I = { fmt: '', tags: blank(), rate: 0, ch: 0, bits: 0, id3: null, v1: false, audioAt: 0 };
  let size = typeof sz === 'function' ? 0 : +sz || 0;
  try {
    let head = u8(await read(0, 262144));
    if (typeof sz === 'function') size = +sz() || 0;
    let at = 0, far = null;
    const tsz = id3size(head);
    if (tsz) {
      if (tsz > head.length && tsz < 48 * 1048576) head = u8(await read(0, tsz + 65536));
      I.id3 = id3(head.subarray(0, tsz), I.tags); at = tsz;
      /* more than one tag in a row (a tagger that added one in front) */
      for (let k = 0; k < 3 && id3size(head.subarray(at)); k++) { const n = id3size(head.subarray(at)); if (at + n > head.length) break; id3(head.subarray(at, at + n), I.tags); at += n; }
      /* what follows the tag; past what was read (a tag too big to hold, a giant cover) it is read on its own */
      if (at + 4096 > head.length) { const more = u8(await read(at, 65536)); if (at > head.length) far = more; else head = concat([head.subarray(0, at), more]); }
    }
    const m4 = str(head, at, 4), m8 = str(head, at + 8, 4);
    if (far) { if (frameInfo(far, 0, I)) I.audioAt += at; }   /* an MP3 or AAC stream, mostly */
    else if (m4 === 'fLaC') {
      flac(head, at, I);
      if (I.need && I.need < 48 * 1048576) { head = u8(await read(0, I.need + 4096)); I.need = 0; I.tags.pic = null; flac(head, at, I); }
    } else if (m4 === 'OggS') {
      ogg(head, at, I);
      for (let k = 0; k < 6 && I.need && I.need < 24 * 1048576; k++) { head = u8(await read(0, I.need)); const need = I.need; I.need = 0; I.tags = blank(); ogg(head, at, I); if (I.need && I.need <= need) I.need = need * 2; }
    } else if ((m4 === 'RIFF' || m4 === 'RF64' || m4 === 'BW64') && m8 === 'WAVE') {
      /* RF64 and BW64 (broadcast WAVs over 4 GB): the real sizes are in the ds64 chunk that comes first */
      I.fmt = 'WAV'; if (m4 !== 'RIFF') I.rf64 = m4;
      const total = Math.min(size || (8 + le32(head, at + 4)), 8 + le32(head, at + 4) || Infinity);
      let ds64 = 0;
      for (let i = 12, guard = 0; guard < 500; guard++) {
        const h = i + 8 <= head.length ? head.subarray(i, i + 8) : u8(await read(i, 8)); if (h.length < 8) break;
        const id = str(h, 0, 4); let len = le32(h, 4);
        if (id === 'data' && len === 0xFFFFFFFF && ds64) len = ds64;
        if (id === 'data' && (len === 0 || len === 0xFFFFFFFF || (size && i + 8 + len > size))) len = Math.max(0, (size || total) - i - 8);
        /* a plain RIFF over 4 GB (written anyway by some programs): its data's size went round past 2^32 */
        if (id === 'data' && size && size - i - 8 - len >= 4294967296) len += Math.floor((size - i - 8 - len) / 4294967296) * 4294967296;
        if (id === 'data') { I.dataAt = i + 8; I.dataLen = len; }
        else if (id === 'ds64' && len >= 16 && i + 8 + len <= head.length) ds64 = le32(head, i + 16) + le32(head, i + 20) * 4294967296;
        else if (len < 48 * 1048576 && (id === 'fmt ' || id === 'LIST' || id === 'id3 ' || id === 'ID3 ')) {
          const d = i + 8 + len <= head.length ? head.subarray(i + 8, i + 8 + len) : u8(await read(i + 8, len));
          if (id === 'fmt ') { I.wfmt = le16(d, 0); I.ch = le16(d, 2); I.rate = le32(d, 4); I.bits = le16(d, 14); if (I.wfmt === 0xFFFE) I.wfmt = le16(d, 24); }
          else if (id === 'LIST') riffInfo(d, I.tags);
          else if (!I.id3) I.id3 = id3(d, I.tags);
        }
        i += 8 + len + (len & 1);
        if (size && i >= size) break;
        if (!size && I.dataAt && i > head.length + 1048576 * 1024) break;
      }
    } else if (m4 === 'FORM' && /^AIF[FC]$/.test(m8)) {
      I.fmt = 'AIFF';
      for (let i = at + 12, guard = 0; i + 8 <= head.length && guard < 200; guard++) {
        const id = str(head, i, 4), len = be32(head, i + 4);
        if (id === 'NAME') put(I.tags, 'title', guess(head.subarray(i + 8, i + 8 + len))); else if (id === 'AUTH') put(I.tags, 'artist', guess(head.subarray(i + 8, i + 8 + len)));
        else if (id === 'ID3 ' && i + 8 + len <= head.length) I.id3 = id3(head.subarray(i + 8, i + 8 + len), I.tags);
        else if (id === 'COMM') {
          I.ch = be16(head, i + 8); I.bits = be16(head, i + 14);
          /* the rate: an 80-bit extended float (sign and exponent, then a 64-bit mantissa whose top 32 bits are enough) */
          const ex = (be16(head, i + 16) & 0x7FFF) - 16383, r = be32(head, i + 18) * 2 ** (ex - 31);
          if (r >= 1000 && r <= 1e6) I.rate = Math.round(r);
        }
        i += 8 + len + (len & 1);
      }
    } else if (str(head, at + 4, 4) === 'ftyp') {
      I.fmt = 'M4A';
      let i = at, moov = null;
      const top = size || Infinity;
      for (let guard = 0; guard < 200 && i < top; guard++) {
        const h = i + 16 <= head.length ? head.subarray(i, i + 16) : u8(await read(i, 16)); if (h.length < 8) break;
        let len = be32(h, 0); const type = str(h, 4, 4);
        if (len === 1) len = be32(h, 8) * 4294967296 + be32(h, 12); else if (len === 0) len = (size || i + 8) - i;
        if (len < 8 || !/^[\x20-\x7E\xA9]{4}$/.test(type)) break;
        if (type === 'moov') { if (len < 64 * 1048576) moov = i + len <= head.length ? head.subarray(i, i + len) : u8(await read(i, len)); break; }
        i += len;
      }
      if (moov) mp4(moov, I);
    } else if (head[at] === 0x30 && head[at + 1] === 0x26 && head[at + 2] === 0xB2 && head[at + 3] === 0x75) I.fmt = 'WMA';
    else if (head[at] === 0x1A && head[at + 1] === 0x45 && head[at + 2] === 0xDF && head[at + 3] === 0xA3) I.fmt = 'WebM';
    else if (str(head, at, 4) === '#!AM') I.fmt = 'AMR';
    else frameInfo(head, at, I);
    if (!I.fmt && I.id3 && I.id3.ver) I.fmt = 'MP3';
    /* ID3v1 at the very end (MP3 and AAC mostly) */
    if (size && size > 128 && (!I.fmt || /^(MP[123]|AAC)$/.test(I.fmt))) {
      const tail = u8(await read(size - 128, 128));
      if (tail.length === 128) I.v1 = id3v1(tail, I.tags);
    }
  } catch (e) { I.err = String(e && e.message || e); }
  syltFrames(I);
  return I;
}
/* synchronised lyrics timed in MPEG frames (SYLT format 1), in milliseconds now that the stream's rate is known:
   a frame is 384 samples (Layer I), 576 (Layer III at under 32 kHz), 1024 (AAC) or 1152 */
function syltFrames(I) {
  const ls = I.tags && I.tags.sylt; if (!ls || !I.rate || !ls.some(l => l.frame != null)) return;
  const spf = I.fmt === 'MP1' ? 384 : I.fmt === 'MP3' && I.rate < 32000 ? 576 : I.fmt === 'AAC' ? 1024 : 1152;
  for (const l of ls) if (l.frame != null) l.start = Math.round(l.frame * spf * 1000 / I.rate);
}

/* ================= writing tags ================= */
/* an ID3v2.4 tag: our frames, then the ones we don't edit kept from the old tag (2.3 and 2.4 only) */
const ID3_OWN = new Set(['TIT2', 'TPE1', 'TALB', 'TDRC', 'TYER', 'TDAT', 'TIME', 'TRDA', 'TSIZ', 'TORY', 'TRCK', 'TCON', 'COMM', 'APIC', 'EQUA', 'RVAD', 'IPLS']);
function id3frameBytes(id, data) { return concat([ascii(id), SS(data.length), Uint8Array.of(0, 0), data]); }
function id3build(T, o = {}) {
  const fr = [];
  const text = (id, v) => { v = String(v || '').trim(); if (v) fr.push(id3frameBytes(id, concat([Uint8Array.of(3), enc8(v)]))); };
  text('TIT2', T.title); text('TPE1', T.artist); text('TALB', T.album); text('TDRC', T.year); text('TRCK', T.track); text('TCON', T.genre);
  if (String(T.comment || '').trim()) fr.push(id3frameBytes('COMM', concat([Uint8Array.of(3), ascii('eng'), Uint8Array.of(0), enc8(String(T.comment).trim())])));
  if (T.pic && T.pic.data && T.pic.data.length) fr.push(id3frameBytes('APIC', concat([Uint8Array.of(3), ascii(T.pic.mime || mimeOf(T.pic.data)), Uint8Array.of(0, 3, 0), T.pic.data])));
  if (o.sylt && o.sylt.length) fr.push(id3frameBytes('SYLT', concat([Uint8Array.of(3), ascii('eng'), Uint8Array.of(2, 1, 0), ...o.sylt.map(l => concat([enc8(l.text), Uint8Array.of(0), W32(Math.max(0, Math.round(l.start)))]))])));
  if (o.lyrics) fr.push(id3frameBytes('USLT', concat([Uint8Array.of(3), ascii('eng'), Uint8Array.of(0), enc8(o.lyrics)])));
  /* a field left empty stays empty: the frames read in its place when it is missing (the album artist for the artist,
     the original release date for the year) go with it, or the cleared value would come back from them */
  const empty = v => !String(v || '').trim(), stand = { TPE2: empty(T.artist), TDOR: empty(T.year) };
  for (const f of o.keep || []) if (/^[A-Z0-9]{4}$/.test(f.id) && !ID3_OWN.has(f.id) && !stand[f.id] && !(o.sylt && f.id === 'SYLT') && !(o.lyrics && f.id === 'USLT')) fr.push(id3frameBytes(f.id, f.data));
  const body = concat([...fr, new Uint8Array(o.padding ?? 512)]);
  return concat([ascii('ID3'), Uint8Array.of(4, 0, 0), SS(body.length), body]);
}
const latinOf = (s, n) => { const o = new Uint8Array(n); const v = String(s || ''); for (let i = 0; i < n && i < v.length; i++) { const c = v.charCodeAt(i); o[i] = c < 256 ? c : 63; } return o; };
function id3v1build(T) {
  const g = GENRES.findIndex(x => x.toLowerCase() === String(T.genre || '').toLowerCase()), tr = parseInt(T.track, 10);
  return concat([ascii('TAG'), latinOf(T.title, 30), latinOf(T.artist, 30), latinOf(T.album, 30), latinOf(String(T.year || '').slice(0, 4), 4), latinOf(T.comment, 28), Uint8Array.of(0, tr > 0 && tr < 256 ? tr : 0, g >= 0 ? g : 255)]);
}
/* an MP3 with a new tag: the old ID3v2 tag(s) out, the audio bytes as they were, an ID3v1 rewritten if there was one */
function mp3Retag(bytes, T, I = {}) {
  const b = u8(bytes); let s = 0;
  for (let k = 0; k < 4 && id3size(b.subarray(s)); k++) s += id3size(b.subarray(s));
  const v1 = b.length >= 128 && str(b, b.length - 128, 3) === 'TAG';
  const e = v1 ? b.length - 128 : b.length;
  return concat([id3build(T, { keep: I.id3 && I.id3.ver >= 3 ? I.id3.frames : [] }), b.subarray(s, e), v1 ? id3v1build(T) : new Uint8Array(0)]);
}
/* RIFF INFO, and a WAV made of chunks */
function infoChunk(T) {
  const sub = [['INAM', T.title], ['IART', T.artist], ['IPRD', T.album], ['ICRD', T.year], ['ITRK', T.track], ['IGNR', T.genre], ['ICMT', T.comment], ['ISFT', 'StellarVisor']]
    .filter(([, v]) => String(v || '').trim()).map(([id, v]) => { const d = concat([enc8(String(v).trim()), Uint8Array.of(0)]); return concat([ascii(id), W32(d.length, true), d, d.length & 1 ? Uint8Array.of(0) : new Uint8Array(0)]); });
  return { id: 'LIST', data: concat([ascii('INFO'), ...sub]) };
}
function riff(chunks) {
  const parts = chunks.map(c => concat([ascii(c.id), W32(c.data.length, true), c.data, c.data.length & 1 ? Uint8Array.of(0) : new Uint8Array(0)]));
  const body = concat(parts);
  return concat([ascii('RIFF'), W32(4 + body.length, true), ascii('WAVE'), body]);
}
/* PCM 16-bit from float channels, with 4 ms fades at the cut so it doesn't click */
function pcm16(chs, a = 0, b = chs[0].length, fade = 0) {
  const C = chs.length, n = Math.max(0, b - a), out = new Uint8Array(n * C * 2), v = new DataView(out.buffer);
  for (let i = 0; i < n; i++) {
    const g = fade ? Math.min(1, i / fade, (n - 1 - i) / fade) : 1;
    for (let c = 0; c < C; c++) { const x = Math.max(-1, Math.min(1, chs[c][a + i] * g)); v.setInt16((i * C + c) * 2, x < 0 ? x * 32768 : x * 32767, true); }
  }
  return out;
}
function fmtChunk(C, rate, bits = 16, tag = 1) { const ba = C * bits / 8; return { id: 'fmt ', data: concat([W16(tag, true), W16(C, true), W32(rate, true), W32(rate * ba, true), W16(ba, true), W16(bits, true)]) }; }
function wav(chs, rate, T, o = {}) {
  const fade = o.fade ? Math.round(rate * 0.004) : 0;
  const chunks = [fmtChunk(chs.length, rate), { id: 'data', data: pcm16(chs, o.a || 0, o.b ?? chs[0].length, fade) }];
  if (T) { chunks.push(infoChunk(T)); chunks.push({ id: 'id3 ', data: id3build(T, { sylt: o.sylt, padding: 0 }) }); }
  return riff(chunks);
}
/* a WAV with new tags: the same chunks, the old LIST INFO and id3 out, the new ones after; its samples untouched */
function wavRetag(bytes, T, keep = []) {
  const b = u8(bytes); if (str(b, 0, 4) !== 'RIFF' || str(b, 8, 4) !== 'WAVE') return null;
  const chunks = [];
  for (let i = 12, guard = 0; i + 8 <= b.length && guard < 2000; guard++) {
    const id = str(b, i, 4); let len = le32(b, i + 4);
    if (i + 8 + len > b.length) len = b.length - i - 8;
    const isInfo = id === 'LIST' && str(b, i + 8, 4) === 'INFO';
    if (!isInfo && id !== 'id3 ' && id !== 'ID3 ') chunks.push({ id, data: b.subarray(i + 8, i + 8 + len) });
    i += 8 + len + (len & 1);
  }
  return riff([...chunks, infoChunk(T), { id: 'id3 ', data: id3build(T, { padding: 0, keep }) }]);
}
/* a piece of a WAV's own samples, byte for byte (a big WAV is trimmed without decoding it) */
function wavSlice(fmtBytes, data, T) { return riff([{ id: 'fmt ', data: fmtBytes }, { id: 'data', data }, infoChunk(T), { id: 'id3 ', data: id3build(T, { padding: 0 }) }]); }

/* ================= lyrics ================= */
function lyricsOf(I, lrcText) {
  const cuesOf = text => (R.subs && R.subs.parse ? R.subs.parse(String(text), 'lyrics.lrc').cues : []);
  try {
    if (lrcText) { const c = cuesOf(lrcText); if (c.length) return { cues: c, src: 'lrc' }; }
    if (I.tags.sylt && I.tags.sylt.length) {
      const c = I.tags.sylt.filter(l => l.text).sort((a, b) => a.start - b.start);
      c.forEach((l, i) => { l.end = c[i + 1] ? c[i + 1].start : l.start + 4000; });
      if (c.length) return { cues: c, src: 'tags' };
    }
    const ly = I.tags.lyrics;
    if (ly && /\[\d{1,3}:\d{1,2}(?:[.:]\d+)?\]/.test(ly)) { const c = cuesOf(ly); if (c.length) return { cues: c, src: 'tags' }; }
    if (ly && ly.trim()) return { plain: ly.trim(), src: 'tags' };
  } catch { /* no lyrics */ }
  return null;
}

/* ================= reading the file ================= */
/* Range requests on the song's URL; a server that answers 200 gives the whole file, kept for what follows */
/* (the app's media scheme answers CORS, closed ranges of up to 32 MB, and a whole file to a plain GET) */
const MAX_RANGE = 32 * 1048576;
function reader(url, size, signal) {
  let whole = null, total = size || 0;
  const one = async (start, len) => {
    const r = await fetch(url, { headers: { Range: `bytes=${start}-${start + len - 1}` }, mode: 'cors', signal });
    if (r.status === 416) return new Uint8Array(0);
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const cr = r.headers.get('content-range'), m = cr && /\/(\d+)\s*$/.exec(cr);
    if (m) total = +m[1];
    const b = new Uint8Array(await r.arrayBuffer());
    if (r.status !== 206) { whole = b; total = b.length; return null; }
    return b;
  };
  const read = async (start, len) => {
    if (len <= 0) return new Uint8Array(0);
    if (whole) return whole.subarray(start, start + len);
    if (total && start >= total) return new Uint8Array(0);
    /* a long read whose end is known goes straight into one buffer: its pieces and then their copy held a song saved
       with new tags, or an AIFF made a WAV, twice over */
    const parts = []; let got = 0, into = total && len > MAX_RANGE ? new Uint8Array(Math.min(len, total - start)) : null;
    for (let guard = 0; got < len && guard < 64; guard++) {
      const b = await one(start + got, Math.min(MAX_RANGE, len - got));
      if (b === null) return whole.subarray(start, start + len);
      if (!b.length) break;
      if (into && got + b.length <= into.length) into.set(b, got);
      else { if (into) { parts.push(into.subarray(0, got)); into = null; } parts.push(b); }   /* (a file that grew meanwhile) */
      got += b.length;
      if (total && start + got >= total) break;
    }
    if (into) return got === into.length ? into : into.subarray(0, got);
    return parts.length === 1 ? parts[0] : concat(parts);
  };
  return {
    read, get size() { return total; },
    /* the whole file (saving tags): read in ranges, as the engine sends no file over 64 MB whole */
    all: async () => { if (!whole && !total) await read(0, 1); if (!whole && total) { const b = await read(0, total); if (b.length === total) { whole = b; return whole; } } if (!whole) { const r = await fetch(url, { mode: 'cors', signal }); if (!r.ok) throw new Error(`HTTP ${r.status}`); whole = new Uint8Array(await r.arrayBuffer()); total = whole.length; } return whole; },
    drop: () => { whole = null; },
    held: () => whole,
  };
}

/* ================= the view ================= */
const AUDIO = /^(mp3|mp2|m4a|m4b|aac|adts|flac|ogg|oga|opus|spx|wav|wave|weba|wma|aif|aiff|aifc|mka|amr|ac3|alac|caf)$/;
/* (a playlist is in the Music viewer too, js/audiokit.js, but it is not a song of the folder) */
const isAudio = name => { if (R.playlist && R.playlist.isList(name)) return false; const k = R.kindFor && R.kindFor(name); return k ? k === 'audio' : AUDIO.test(extOf(name)); };
const byName = (a, b) => nameOrder().compare(a.name, b.name);
const ENCS = [encodeURIComponent, p => p.split(/[\\/]/).map(encodeURIComponent).join('/'), p => encodeURI(p.replace(/\\/g, '/')), p => encodeURI(p), p => p];
/* the URL of another song in the folder: the app's own way if it lends one, else the first song's URL with its path
   swapped, else the media scheme's (with this run's token: a bare media.localhost URL is refused); '' when none */
function urlFor(V, path) {
  if (V.info && typeof V.info.url === 'function') return V.info.url(path);
  const f = V.first;
  if (f.path) for (const e of ENCS) { const s = e(f.path); if (s && f.src.endsWith(s)) return f.src.slice(0, f.src.length - s.length) + e(path); }
  return R.native && R.native.mediaUrl ? R.native.mediaUrl(path) : '';
}
function track(name, src, path, size) { return { name, src, path: path || '', size: size || 0, I: null, lyr: null, pk: null, job: null, dur: 0, err: '', edit: null, sel: null }; }
async function load(V, T) {
  T.rd = reader(T.src, T.size);
  T.I = await probe(T.rd.read, () => T.size || T.rd.size);
  if (!T.size) T.size = T.rd.size;
  /* AIFF, which the webview doesn't play: its samples copied into a WAV it plays (js/audiokit.js), up to 512 MB */
  if (T.I && T.I.fmt === 'AIFF' && R.aiff && !T.play && (T.size || 0) <= 512 * 1048576 && !(typeof Audio === 'function' && new Audio().canPlayType('audio/aiff'))) {
    /* (the AIFF's bytes let go before the WAV is copied into its Blob: two copies of a big song at a time, not three) */
    try { const w = R.aiff.toWav(await T.rd.all()); T.rd.drop(); T.play = URL.createObjectURL(new Blob([w], { type: 'audio/wav' })); } catch { T.play = null; }
    T.rd.drop();
  }
  let lrc = '';
  const N = R.native;
  if (N && T.path && V.dirList) {
    const want = `${stemOf(T.name)}.lrc`.toLowerCase(), f = V.dirList.find(e => !e.dir && e.name.toLowerCase() === want);
    if (f) { try { const r = await N.read(f.path); lrc = r && (r.text ?? r); T.lrcName = f.name; } catch { lrc = ''; } }
  }
  T.lyr = lyricsOf(T.I, lrc);
  if (T.lyr && T.lyr.src === 'lrc') T.lyr.file = T.lrcName;
}
async function siblings(V) {
  const N = R.native, dir = V.info && V.info.dir;
  if (!N || !dir || V.playlist) return;
  try {
    const list = await N.list(dir);
    V.dirList = Array.isArray(list) ? list : [];
    const songs = V.dirList.filter(e => !e.dir && isAudio(e.name));
    if (V.first.path && !songs.some(s => s.path === V.first.path)) songs.push({ name: V.first.name, path: V.first.path, size: V.first.size });
    V.list = songs.sort(byName);
    V.idx = Math.max(0, V.list.findIndex(s => s.path === V.first.path));
  } catch { V.dirList = []; }
}
/* a playlist (.m3u, .pls, .xspf, .wpl, .cue; js/audiokit.js): its songs are the list, each looked for on the disk;
   one not found, on the internet or not a song stays in the list, marked, and is skipped */
async function openList(src, name, info) {
  const N = R.native, PL = R.playlist;
  let text = '';
  if (N && info.path) {
    const r = await N.read(info.path); text = r && (r.text ?? r);
    /* not UTF-8 (a .m3u or .pls of Winamp's or Windows Media Player's days is in the system's code page): read as
       Windows-1252, or every accented name would be a "?" and not found */
    if (r && r.lossy && N.bytes && !/\.m3u8$/i.test(name)) {
      try { const b = new Uint8Array(await N.bytes(info.path)); if (!(b[0] === 0xFF && b[1] === 0xFE) && !(b[0] === 0xFE && b[1] === 0xFF) && !(b[0] === 0xEF && b[1] === 0xBB)) text = new TextDecoder('windows-1252').decode(b); } catch { /* kept as read */ }
    }
  } else { const r = await fetch(src); text = await r.text(); }
  const dir = info.dir || (info.path ? String(info.path).replace(/[\\/][^\\/]*$/, '') : '');
  const items = PL.parse(text, name);
  if (!items.length) throw new Error(t('This playlist is empty.'));
  const list = items.map(x => {
    const path = dir || /^([a-z]:|[\\/]|file:)/i.test(x.ref) ? PL.resolve(x.ref, dir) : null, base = String(path || x.ref).split(/[\\/]/).pop().split('?')[0] || x.ref;
    /* (no path: an address on the internet, or a network share, a device or a broken file: URL, never looked at) */
    const why = !path ? (/^(?!file:)[a-z][a-z0-9+.-]+:\/\//i.test(x.ref) ? 'web' : 'gone') : !isAudio(base) ? 'kind' : '';
    return { name: base, path: path || '', size: 0, label: x.title || '', start: x.start, dur: x.dur || 0, missing: why };
  });
  /* each file looked for (the first 3000), sixteen at a time */
  if (N && N.stat) {
    const todo = list.filter(s => !s.missing).slice(0, 3000), seen = new Map();
    for (let i = 0; i < todo.length; i += 16) await Promise.all(todo.slice(i, i + 16).map(async s => {
      if (!seen.has(s.path)) seen.set(s.path, N.stat(s.path).then(st => (st && st.dir ? null : st), () => null));
      const st = await seen.get(s.path); if (!st) s.missing = 'gone'; else s.size = st.size || 0;
    }));
  } else for (const s of list) if (!s.missing) s.missing = 'gone';
  const i0 = list.findIndex(s => !s.missing);
  if (i0 < 0) throw new Error(t('None of the songs in this playlist were found on this PC.'));
  const s0 = list[i0], url = p => (info.url ? info.url(p) : N && N.mediaUrl ? N.mediaUrl(p) : '');
  const T = track(s0.name, url(s0.path), s0.path, s0.size);
  const V = { info: Object.assign({}, info, { url }), first: T, track: T, list, idx: i0, loop: 'off', ab: null, rate: 1, pos: 0, playlist: name };
  await load(V, T);
  const rec = placeOf(T);
  V.pos = rec ? rec.pos : s0.start || 0;
  V.playing = info.resume ? !!(rec && rec.playing && Date.now() - (rec.at || 0) < RESUME_MS) : true;
  return V;
}
async function open(src, name, info = {}) {
  if (R.playlist && R.playlist.isList(name)) return openList(src, name, info);
  const T = track(name, src, info.path, info.size);
  const V = { info: info || {}, first: T, track: T, list: [], idx: 0, loop: 'off', ab: null, rate: 1, pos: 0 };
  await siblings(V);
  await load(V, T);
  /* where it was (sr.audio): opened by you it plays from there; brought back (the open list, "where I left off" at
     the start) it plays only if it was playing when you left it, less than ten minutes ago */
  const rec = placeOf(T);
  V.pos = rec ? rec.pos : 0;
  V.playing = info.resume ? !!(rec && rec.playing && Date.now() - (rec.at || 0) < RESUME_MS) : true;
  return V;
}
/* where each song was: { pos, playing, at } by its path (a sample by its name), the last 200 */
const RESUME_MS = 10 * 60e3;
const placeKey = T => T.path || `s:${T.name}`;
const allPrefs = () => { const s = R.load ? R.load('sr.audio', {}) : {}; return s && typeof s === 'object' ? s : {}; };
function placeOf(T) { const r = (allPrefs().at || {})[placeKey(T)]; return r && Number.isFinite(+r.pos) && r.pos >= 0 ? r : null; }
function keepPlace(p, ended) {
  if (!R.save || !p || !p.d.view) return;
  const T = p.d.view.track, a = p.a; if (!T || T.err || !a.getAttribute('src')) return;
  const s = allPrefs(), all = s.at && typeof s.at === 'object' ? s.at : {}, k = placeKey(T);
  if (ended || a.ended) delete all[k];
  else all[k] = { pos: Math.round((a.currentTime || 0) * 10) / 10, playing: !a.paused && !a.ended, at: Date.now() };
  Object.keys(all).sort((x, y) => (all[y].at || 0) - (all[x].at || 0)).slice(200).forEach(x => delete all[x]);
  s.at = all; R.save('sr.audio', s);
}

/* ---------- icons: StellarHub's line (24 units); play and pause filled ---------- */
const svg = (d, cls = '') => `<svg class="i ${cls}" viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
const IC = {
  play: svg('<path d="M8 5.6v12.8a1 1 0 0 0 1.5.86l10.2-6.4a1 1 0 0 0 0-1.72L9.5 4.74A1 1 0 0 0 8 5.6z"/>', 'fill'),
  pause: svg('<rect x="6.5" y="5" width="4" height="14" rx="1.2"/><rect x="13.5" y="5" width="4" height="14" rx="1.2"/>', 'fill'),
  prev: svg('<path d="M6.5 5.5v13M18 6.2v11.6a.8.8 0 0 1-1.25.66L9 13a1.2 1.2 0 0 1 0-2l7.75-5.46A.8.8 0 0 1 18 6.2z"/>'),
  next: svg('<path d="M17.5 5.5v13M6 6.2v11.6a.8.8 0 0 0 1.25.66L15 13a1.2 1.2 0 0 0 0-2L7.25 5.54A.8.8 0 0 0 6 6.2z"/>'),
  back: svg('<path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3M4.5 4.5v4h4"/><text x="12.2" y="15.1" text-anchor="middle" font-size="7.4" font-weight="700" stroke="none" fill="currentColor" font-family="Onest,system-ui,sans-serif">5</text>'),
  fwd: svg('<path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3M19.5 4.5v4h-4"/><text x="11.8" y="15.1" text-anchor="middle" font-size="7.4" font-weight="700" stroke="none" fill="currentColor" font-family="Onest,system-ui,sans-serif">5</text>'),
  loop: svg('<path d="M17 4.5l2.5 2.5L17 9.5M19.5 7H8a3.5 3.5 0 0 0-3.5 3.5V11M7 19.5 4.5 17 7 14.5M4.5 17H16a3.5 3.5 0 0 0 3.5-3.5V13"/>'),
  loop1: svg('<path d="M17 4.5l2.5 2.5L17 9.5M19.5 7H8a3.5 3.5 0 0 0-3.5 3.5V11M7 19.5 4.5 17 7 14.5M4.5 17H16a3.5 3.5 0 0 0 3.5-3.5V13"/><path d="M11 10.8l1.4-.9v4.4"/>'),
  vol: svg('<path d="M4.5 9.5h3l4.5-4v13l-4.5-4h-3z"/><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11"/>'),
  vol1: svg('<path d="M4.5 9.5h3l4.5-4v13l-4.5-4h-3z"/><path d="M15.5 9a4 4 0 0 1 0 6"/>'),
  mute: svg('<path d="M4.5 9.5h3l4.5-4v13l-4.5-4h-3z"/><path d="m16 9.5 5 5M21 9.5l-5 5"/>'),
  note: svg('<path d="M9 17.5V6.2l10-2v11.3"/><circle cx="6.8" cy="17.5" r="2.3"/><circle cx="16.8" cy="15.5" r="2.3"/>'),
  lyr: svg('<path d="M4.5 6.5h9M4.5 10.5h9M4.5 14.5h5"/><path d="M16.5 18.5V9l3.5-.8"/><circle cx="14.8" cy="18.5" r="1.8"/>'),
  list: svg('<path d="M4.5 6.5h11M4.5 11h11M4.5 15.5h6"/><path d="M17 19V12.5l3-.7"/><circle cx="15.5" cy="19" r="1.6"/>'),
  cut: svg('<circle cx="6.5" cy="7" r="2.5"/><circle cx="6.5" cy="17" r="2.5"/><path d="M8.6 8.4 19.5 17M8.6 15.6 19.5 7"/>'),
  ab: svg('<path d="M3.5 17.5 6.6 7h.8l3.1 10.5M4.5 14.2h5"/><path d="M13.5 7v10.5h3.7a2.7 2.7 0 0 0 0-5.4h-3.7M13.5 12.1h3.2a2.55 2.55 0 0 0 0-5.1h-3.2"/>'),
  img: svg('<rect x="3.5" y="4.5" width="17" height="15" rx="2.5"/><circle cx="9" cy="10" r="1.8"/><path d="m4 17.5 4.5-4.5 3.5 3.5 2.5-2.5 5.5 5"/>'),
  speed: svg('<path d="M5 17.5a8 8 0 1 1 14 0"/><path d="m12 13.5 3.5-4"/><circle cx="12" cy="13.8" r="1.2"/>'),
  warn: svg('<path d="M12 4.5 21 19.5H3z"/><path d="M12 10v4.2M12 16.8h.01"/>'),
};
const ICON = n => (R.ic ? R.ic(n) : '');

/* the art when a song has no cover: a gradient and orbits in hues drawn from its title */
const hash = s => { let h = 2166136261; for (const c of String(s)) { h ^= c.codePointAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };
function artSvg(seed) {
  const h = hash(seed), a = h % 360, b = (a + 40 + (h >> 9) % 80) % 360, r = 18 + (h >> 4) % 20, rot = (h >> 12) % 60 - 30;
  return `<svg class="au-gen" viewBox="0 0 100 100" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><defs>
    <linearGradient id="ag${h}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="hsl(${a} 62% 34%)"/><stop offset="1" stop-color="hsl(${b} 70% 58%)"/></linearGradient>
    <radialGradient id="ar${h}" cx=".68" cy=".3" r=".7"><stop offset="0" stop-color="hsl(${b} 90% 80%)" stop-opacity=".55"/><stop offset="1" stop-color="hsl(${b} 90% 80%)" stop-opacity="0"/></radialGradient></defs>
    <rect width="100" height="100" fill="url(#ag${h})"/><rect width="100" height="100" fill="url(#ar${h})"/>
    <g fill="none" stroke="#fff" stroke-opacity=".22" transform="rotate(${rot} 50 50)"><ellipse cx="50" cy="52" rx="44" ry="${r / 2.2}"/><ellipse cx="50" cy="52" rx="32" ry="${r / 3}" stroke-opacity=".14"/></g>
    <circle cx="50" cy="52" r="${r}" fill="hsl(${b} 80% 72%)" fill-opacity=".9"/><circle cx="50" cy="52" r="${r}" fill="url(#ag${h})" fill-opacity=".35"/>
    <path d="M45 61V44.5l14-3V58" fill="none" stroke="#fff" stroke-opacity=".92" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/><circle cx="42" cy="61" r="3.4" fill="#fff" fill-opacity=".92"/><circle cx="56" cy="58" r="3.4" fill="#fff" fill-opacity=".92"/></svg>`;
}

/* ================= the player (one at a time; its <audio> is not on the page, so a redraw never stops it) ================= */
let P = null;
const playing = () => !!(P && !P.a.paused && !P.a.ended);
const snd = ev => { if (!playing() && R.sound) R.sound(ev); };          /* the interface's sounds, never over the music */
const toast = (m, o = {}) => (R.toast ? R.toast(m, playing() ? Object.assign({}, o, { sound: false }) : o) : null);
const live = () => !!(P && P.root && P.root.isConnected && P.root.getClientRects().length && (!document.getElementById('v-md') || document.querySelector('#v-md.is-on')));
const prefs = () => allPrefs();
const keepPrefs = () => { if (P && R.save) { const s = allPrefs(); s.vol = P.a.volume; s.muted = P.a.muted; R.save('sr.audio', s); } };
function player(d) {
  if (P && P.d === d) { if (P.dying) { clearTimeout(P.dying); P.dying = 0; } return P; }
  if (P) teardown();
  const a = new Audio(), p = { fresh: true, d, a, urls: new Map(), root: null, ctx: null, raf: 0, ro: null, hoverX: -1, drag: null, lyrHold: 0, lyrAt: -2, drawn: '', colors: null, colorKey: '' };
  a.preload = 'auto'; a.crossOrigin = 'anonymous';   /* the media scheme answers CORS: Web Audio may read what it plays */
  const pr = prefs(); a.volume = pr.vol ?? 1; a.muted = !!pr.muted;
  P = p;
  const mine = f => (...x) => { if (P === p) f(...x); };
  a.addEventListener('play', mine(() => { paintPlay(); loop(); session(); }));
  a.addEventListener('pause', mine(() => { paintPlay(); session(); tick(true); report(true); keepPlace(p); }));
  a.addEventListener('durationchange', mine(() => { const T = p.d.view.track; if (isFinite(a.duration) && a.duration > 0) { T.dur = a.duration; paintTimes(); const f = $('.au-facts'); if (f) f.innerHTML = factsHtml(T); paintAB(); paintSel(); p.ctx && p.ctx.meta({ stats: stats(T) }); session(); draw(true); } }));
  a.addEventListener('timeupdate', mine(() => { if (a.paused) tick(true); }));
  a.addEventListener('ratechange', mine(session));
  a.addEventListener('volumechange', mine(() => { paintVol(); keepPrefs(); }));
  a.addEventListener('waiting', mine(() => p.root && p.root.classList.add('wait')));
  a.addEventListener('playing', mine(() => p.root && p.root.classList.remove('wait')));
  a.addEventListener('canplay', mine(() => p.root && p.root.classList.remove('wait')));
  a.addEventListener('ended', mine(() => { report(true, 1); keepPlace(p, true); ended(); }));
  a.addEventListener('error', mine(() => {
    const T = p.d.view.track; if (!a.getAttribute('src')) return;
    T.err = cantPlay(T, a.error);
    /* an error leaves the element "playing" (not paused): the button would show Pause over a ring that never stops */
    if (!a.paused) a.pause();
    if (p.root) p.root.classList.remove('wait');
    paintErr();
  }));
  return p;
}
function cantPlay(T, err) {
  const f = (T.I && T.I.fmt) || extOf(T.name).toUpperCase();
  if (err && err.code === 2) return t("The song couldn't be read from the disk.");
  if (/^(WMA|AIFF|AMR|AC-3|E-AC-3|ALAC|MP1)$/.test(f)) return t("This system can't play {fmt} files. Convert it to MP3, AAC, FLAC or Opus to listen to it here.", { fmt: f });
  if (/Linux/i.test(navigator.userAgent)) return t("This system can't play this file. On Linux, install the GStreamer plugins (gst-plugins-good, -bad and -ugly, or gst-libav) and open it again.");
  return t("This system can't play this file. It may be damaged, or its codec isn't installed.");
}
function setSrc(T, auto, at = 0) {
  const a = P.a; T.err = '';
  const f = T.I && T.I.fmt;
  if (!T.src) { T.err = cantPlay(T, { code: 2 }); a.removeAttribute('src'); a.load(); return; }   /* no URL for it (urlFor) */
  if (/^(WMA|AMR)$/.test(f || '') || (f === 'AIFF' && !T.play && !a.canPlayType('audio/aiff'))) { T.err = cantPlay(T); a.removeAttribute('src'); a.load(); return; }
  if (a.getAttribute('src') !== (T.play || T.src)) { a.src = T.play || T.src; }
  a.playbackRate = P.d.view.rate || 1; a.defaultPlaybackRate = a.playbackRate;
  a.loop = P.d.view.loop === 'one';
  if (at) { const go = () => { try { a.currentTime = at; } catch { /* not seekable yet */ } }; if (a.readyState >= 1) go(); else a.addEventListener('loadedmetadata', go, { once: true }); }
  if (auto) a.play().catch(() => {});
}
function ended() {
  const V = P.d.view;
  if (P.ctx && P.ctx.editing) return;
  if (V.list.length > 1 && (V.idx < V.list.length - 1 || V.loop === 'all')) step(1, true);
  else if (V.loop === 'all') { P.a.currentTime = 0; P.a.play().catch(() => {}); }
}
function toggle() {
  const a = P.a, T = P.d.view.track; if (T.err) { toast(T.err, { sound: 'unavailable' }); return; }
  if (!a.getAttribute('src')) setSrc(T, false);
  if (a.paused || a.ended) { if (a.ended) a.currentTime = 0; a.play().catch(e => { if (e && e.name !== 'AbortError') toast(t("Couldn't play it"), { sub: String(e.message || e), sound: 'error' }); }); }
  else a.pause();
}
function seek(s, rel) {
  const a = P.a, T = P.d.view.track, dur = T.dur || a.duration || 0; if (!dur || !isFinite(dur)) return;
  const v = Math.max(0, Math.min(dur - 0.05, rel ? a.currentTime + s : s));
  try { a.currentTime = v; } catch { /* not seekable */ }
  tick(true);
}
/* another song from the folder */
async function step(dir, auto) {
  const V = P.d.view; if (V.list.length < 2) { if (!auto) toast(t('No other songs in this folder'), { sound: 'unavailable' }); return; }
  /* (a playlist's songs that aren't on this PC are skipped) */
  let i = V.idx; for (let k = 0; k < V.list.length; k++) { i = (i + dir + V.list.length) % V.list.length; if (!V.list[i].missing) break; }
  if (V.list[i].missing || i === V.idx || (auto && V.playlist && V.loop !== 'all' && (dir > 0 ? i < V.idx : i > V.idx))) return;
  /* N pressed again while the next song is still being read: it was playing, so this one plays too */
  goTo(i, auto || playing() || !!P.wantPlay);
}
async function goTo(i, play) {
  const p = P, V = p.d.view, ctx = p.ctx;
  if (i === V.idx && V.track) { if (play && p.a.paused) toggle(); return; }
  if (ctx && ctx.dirtyNow && ctx.dirtyNow()) {
    toast(t('This song has changes that are not saved'), { sub: t('Save a copy first, or switch and lose them.'), sound: 'warning', action: t('Switch anyway'), onAction: () => { V.track.edit = null; V.track.sel = null; ctx.saved(); goTo(i, play); } });
    return;
  }
  const s = V.list[i]; if (!s) return;
  if (s.missing) { toast(s.missing === 'web' ? t('StellarVisor plays songs on this PC only, not from the internet') : s.missing === 'kind' ? t("This isn't a song StellarVisor plays") : t("This song isn't on this PC"), { sub: s.path || s.name, sound: 'unavailable' }); return; }
  /* a track of a cue sheet in the file already playing: a jump */
  if (s.start != null && V.track && s.path === V.track.path) { V.idx = i; seek(s.start); if (play && p.a.paused) toggle(); build(); return; }
  stopJob(V.track); V.track.buf = null; if (V.track.rd) V.track.rd.drop();
  if (V.track.play) { URL.revokeObjectURL(V.track.play); V.track.play = null; }
  const T = track(s.name, s.path === V.first.path ? V.first.src : urlFor(V, s.path), s.path, s.size);
  V.idx = i; V.track = T; V.ab = null; p.wantPlay = !!play;
  p.a.pause(); p.a.removeAttribute('src'); p.a.load();
  build();
  try { if (T.src) await load(V, T); } catch { /* shown without tags */ }
  if (P !== p || V.track !== T) return;
  p.wantPlay = false;
  setSrc(T, play, s.start || 0);
  build();
}

/* ---------- the waveform: peaks in the background ---------- */
const idle = () => new Promise(r => setTimeout(r, 0));
function stopJob(T) { if (T && T.job) { T.job.stop = true; T.job = null; if (T.pk && T.pk.some(v => v < 0)) T.pk = null; } }
function startWave(T) {
  if (T.pk && !T.pk.some(v => v < 0)) return;
  if (T.job) return;
  const job = T.job = { stop: false }, alive = () => !job.stop && P && P.d.view.track === T;
  T.pk = new Float32Array(NP).fill(-1); T.waveErr = '';
  (async () => {
    try {
      const size = T.size || T.rd.size;
      if (size && (size >= LIMIT_WHOLE || (size >= LOSSY_WHOLE && LOSSY.test((T.I && T.I.fmt) || '')))) await chunked(T, alive);
      else {
        const buf = await decodeAll(T); if (!alive()) return;
        T.buf = buf; if (!T.dur) T.dur = buf.duration;
        await peaksOf(buf, T.pk, 0, NP, alive);
        if (!(P && P.ctx && P.ctx.editing)) T.buf = null;
      }
    } catch (e) { if (alive()) T.waveErr = String(e && e.message || e); }
    if (job === T.job) T.job = null;
    if (alive() || (P && P.d.view.track === T)) { if (T.pk.every(v => v < 0)) { T.pk = null; T.waveErr = T.waveErr || 'none'; } paintWave(); }
  })();
}
/* the whole file, decoded. Read by a reader of its own, its bytes go to the decoder (which takes them over) without a
   copy, and nothing else can be holding them (saving the tags reads the file through T.rd); a file T.rd already holds
   whole (a server that ignored the ranges) is copied, as other readings may share it */
async function decodeAll(T) {
  /* an AIFF: the WAV made of it (js/audiokit.js) */
  if (T.play) return decode((await (await fetch(T.play)).arrayBuffer()), T.I && T.I.rate);
  const held = T.rd.held(), bytes = held || await reader(T.src, T.size).all();
  T.rd.drop();
  const own = !held && bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength;
  return decode(own ? bytes.buffer : bytes.slice().buffer, T.I && T.I.rate);
}
async function decode(ab, rate) {
  const C = window.OfflineAudioContext || window.webkitOfflineAudioContext; if (!C) throw new Error('no Web Audio');
  const r = Math.max(8000, Math.min(192000, rate || 44100));
  const ac = new C(1, 1, r);
  return await new Promise((ok, no) => { const p = ac.decodeAudioData(ab, ok, no); if (p && p.then) p.then(ok, no); });
}
async function peaksOf(buf, pk, from, to, alive) {
  const chs = []; for (let c = 0; c < buf.numberOfChannels; c++) chs.push(buf.getChannelData(c));
  const n = buf.length, span = to - from, per = n / span, stride = per > 6000 ? 3 : 1;
  for (let k = 0; k < span; k++) {
    const a = Math.floor(k * per), e = Math.min(n, Math.floor((k + 1) * per)); let m = 0;
    for (const ch of chs) for (let i = a; i < e; i += stride) { const v = ch[i] < 0 ? -ch[i] : ch[i]; if (v > m) m = v; }
    pk[from + k] = m;
    if (k % 160 === 159) { paintWave(); await idle(); if (alive && !alive()) return; }
  }
}
/* a big file: pieces read by range and decoded one at a time (at most 320 of them, spread over the file); a WAV's
   samples read as they are. FLAC and Ogg pieces get the stream's headers in front so the decoder knows them. */
async function chunked(T, alive) {
  let I = T.I || {}, size = T.size || T.rd.size, f = I.fmt || '', rd = T.rd;
  /* an AIFF (most songs are over 60 MB in it): the WAV made of it, a Blob, read by ranges as a WAV is */
  if (f === 'AIFF' && T.play) {
    rd = reader(T.play, 0); const h = await rd.read(0, 44); if (h.length < 44 || str(h, 36, 4) !== 'data') throw new Error('too big');
    I = { fmt: 'WAV', wfmt: le16(h, 20), ch: le16(h, 22), rate: le32(h, 24), bits: le16(h, 34), dataAt: 44, dataLen: le32(h, 40) }; f = 'WAV'; size = rd.size || 44 + I.dataLen;
  }
  const start = I.dataAt || I.headEnd || I.audioAt || 0, end = I.dataAt ? I.dataAt + I.dataLen : size - (I.v1 ? 128 : 0), len = end - start;
  if (!(len > 0)) throw new Error('no audio');
  const isWav = f === 'WAV' && (I.wfmt === 1 || I.wfmt === 3) && I.bits, mpeg = /^(MP[123]|AAC)$/.test(f);
  if (!isWav && !mpeg && f !== 'FLAC' && !/^Ogg|^Opus/.test(f)) throw new Error('too big');
  let prefix = null;
  if (f === 'FLAC' && I.info) { prefix = concat([ascii('fLaC'), I.info]); prefix[4] |= 0x80; for (let k = 4 + 4 + 13; k < 4 + 4 + 34; k++) prefix[k] = k < 4 + 4 + 18 ? prefix[k] & (k === 4 + 4 + 13 ? 0xF0 : 0) : 0; }
  else if (/^Ogg|^Opus/.test(f)) prefix = await rd.read(0, I.headEnd || 0);
  const N = Math.min(320, Math.ceil(len / CHUNK)), piece = Math.min(CHUNK, Math.floor(len / N));
  /* a WAV's piece starts on a whole frame, or its samples would be read from the middle of one (noise) */
  const frame = isWav ? Math.max(1, (I.ch || 1) * I.bits / 8) : 1;
  let fails = 0;
  for (let k = 0; k < N; k++) {
    if (!alive()) return;
    const off = start + Math.floor(Math.floor(k * len / N) / frame) * frame, from = Math.floor(k * NP / N), to = Math.max(from + 1, Math.floor((k + 1) * NP / N));
    let b = await rd.read(off, piece); if (!alive()) return;
    if (isWav) { wavPeaks(b, I, T.pk, from, to); if (k % 4 === 3) { paintWave(); await idle(); } continue; }
    try {
      const ab = (prefix ? concat([prefix, b]) : b.slice()).buffer; b = null;
      const buf = await decode(ab, I.rate); if (!alive()) return;
      await peaksOf(buf, T.pk, from, to, null);
    } catch { if (++fails > 6 && fails > k / 2) throw new Error('undecodable'); }
    paintWave(); await idle();
  }
}
function wavPeaks(b, I, pk, from, to) {
  const C = I.ch || 1, by = I.bits / 8, frame = C * by, n = Math.floor(b.length / frame), dv = new DataView(b.buffer, b.byteOffset, b.byteLength), span = to - from, per = n / span;
  const at = i => (I.wfmt === 3 ? (by === 8 ? dv.getFloat64(i, true) : dv.getFloat32(i, true)) : by === 2 ? dv.getInt16(i, true) / 32768 : by === 3 ? (((b[i + 2] << 24) | (b[i + 1] << 16) | (b[i] << 8)) >> 8) / 8388608 : by === 4 ? dv.getInt32(i, true) / 2147483648 : (b[i] - 128) / 128);
  for (let k = 0; k < span; k++) {
    let m = 0; const a = Math.floor(k * per), e = Math.min(n, Math.floor((k + 1) * per)), st = Math.max(1, Math.floor((e - a) / 3000));
    for (let i = a; i < e; i += st) for (let c = 0; c < C; c++) { const v = Math.abs(at(i * frame + c * by)); if (v > m) m = v; }
    pk[from + k] = Math.min(1, m);
  }
}

/* ================= on the desk ================= */
const facts = T => {
  const I = T.I || {}, f = I.fmt || extOf(T.name).toUpperCase(), out = [f];
  if (I.rate) out.push(`${num(I.rate / 1000, I.rate % 1000 ? 1 : 0)} kHz`);
  if (I.bits && /WAV|FLAC|AIFF|ALAC/.test(f)) out.push(`${I.bits}-bit`);
  if (I.ch) out.push(I.ch === 1 ? t('mono') : I.ch === 2 ? t('stereo') : t('{n} channels', { n: I.ch }));
  if (T.dur && T.size) { const kb = Math.round(T.size * 8 / T.dur / 1000); if (kb > 4 && kb < 10000) out.push(`${num(kb)} kbps`); }
  return out;
};
const factsHtml = T => `${facts(T).map((f, i) => `<span class="${i ? '' : 'fmt'}">${esc(f)}</span>`).join('')}${T.lyr && T.lyr.cues ? `<span class="lyr">${IC.lyr}${t('Synced lyrics')}</span>` : ''}`;
function stats(T) {
  const f = (T.I && T.I.fmt) || extOf(T.name).toUpperCase();
  return [[T.dur ? clock(T.dur) : '…', t('length')], [f, t('format'), facts(T).join(' · ')], [T.size ? R.bytes(T.size) : '—', t('size')]];
}
const tagsOf = T => (T.edit ? T.edit : (T.I ? T.I.tags : blank()));
/* (an RF64 / BW64 WAV is read, not rewritten: its tags would need its 64-bit sizes kept) */
const canTag = T => !!(T.I && /^(MP3|WAV)$/.test(T.I.fmt) && !T.I.rf64);
const titleOf = T => tagsOf(T).title || stemOf(T.name);
/* the cover on screen as a URL; only the current one is kept (a folder played through, or covers tried one after another
   while editing, would otherwise keep every picture) */
function coverUrl(T) {
  const pic = tagsOf(T).pic; if (!pic || !pic.data) return '';
  const have = P.urls.get(pic); if (have) return have;
  for (const u of P.urls.values()) URL.revokeObjectURL(u);
  P.urls.clear();
  const u = URL.createObjectURL(new Blob([pic.data], { type: pic.mime || 'image/jpeg' })); P.urls.set(pic, u); return u;
}

function render(d, ctx) {
  const p = player(d), V = d.view, T = V.track;
  p.ctx = ctx;
  /* drawn again after the player was let go (another document, then this one): where it was, playing if it was */
  if (p.fresh) { p.fresh = false; if (!p.a.getAttribute('src') && !T.err && T.I) setSrc(T, !!V.playing, V.pos || 0); V.playing = false; }
  build();
  return { stats: stats(T), toc: [] };
}
/* the whole view, drawn again (a song changes, Edit, a resize); the player goes on */
function build() {
  const p = P, ctx = p.ctx, d = p.d, V = d.view, T = V.track, ed = !!ctx.editing, tg = tagsOf(T);
  const dirty = !!(ctx.dirtyNow && ctx.dirtyNow());
  if (ed && !T.edit && T.I) T.edit = Object.assign(blank(), T.I.tags);
  if (!ed && !dirty) { T.edit = null; T.sel = null; }
  if (p.ro) { p.ro.disconnect(); p.ro = null; }
  const cov = coverUrl(T), art = cov ? `<img src="${cov}" alt="" draggable="false">` : artSvg(`${tg.title || T.name}|${tg.artist}`);
  const by = [tg.album, tg.year && String(tg.year).slice(0, 10)].filter(Boolean);
  const trk = tg.track ? (/\//.test(tg.track) ? t('Track {n} of {total}', { n: tg.track.split('/')[0], total: tg.track.split('/')[1] }) : t('Track {n}', { n: tg.track })) : '';
  const extra = [trk, tg.genre].filter(Boolean);
  const many = V.list.length > 1, lyr = T.lyr;
  ctx.body.className = 'pages';
  ctx.body.innerHTML = `<div class="au${ed ? ' editing' : ''}${T.err ? ' err' : ''}">
    <div class="au-card">
      <div class="au-amb" aria-hidden="true">${cov ? `<img src="${cov}" alt="">` : artSvg(`${tg.title || T.name}|${tg.artist}`)}</div>
      <div class="au-top">
        <div class="au-art${ed ? ' ed' : ''}">${art}${ed ? `<div class="au-art-ed">${canTag(T) ? `<button class="au-artb" data-au="cover" title="${tg.pic ? t('Change cover') : t('Add a cover')}" aria-label="${tg.pic ? t('Change cover') : t('Add a cover')}">${IC.img}</button>${tg.pic ? `<button class="au-artb" data-au="uncover" title="${t('Remove')}" aria-label="${t('Remove')}">${ICON('trash')}</button>` : ''}` : ''}</div><input type="file" accept="image/jpeg,image/png" hidden data-au-file>` : ''}</div>
        <div class="au-id">
          <div class="au-facts">${factsHtml(T)}</div>
          <h1 class="au-title" title="${esc(titleOf(T))}">${esc(titleOf(T))}</h1>
          ${tg.artist ? `<p class="au-artist">${esc(tg.artist)}</p>` : `<p class="au-artist none">${t('Unknown artist')}</p>`}
          ${by.length ? `<p class="au-album">${by.map(esc).join('<i>·</i>')}</p>` : ''}
          ${extra.length ? `<p class="au-extra">${extra.map(esc).join('<i>·</i>')}</p>` : ''}
          ${tg.comment && !ed ? `<p class="au-cmt" title="${esc(tg.comment)}">${esc(tg.comment)}</p>` : ''}
        </div>
      </div>
      <div class="au-errbox"${T.err ? '' : ' hidden'}>${IC.warn}<span>${esc(T.err)}</span></div>
      <div class="au-wave" role="slider" tabindex="0" aria-label="${t('Position')}" aria-valuemin="0" aria-valuemax="${Math.round(T.dur || 0)}" aria-valuenow="0" aria-valuetext="0:00">
        <canvas></canvas>
        <div class="au-ld" aria-hidden="true"><i></i></div>
        <div class="au-sel" hidden><b class="au-hd" data-hd="a"></b><b class="au-hd" data-hd="b"></b></div>
        <div class="au-abr" hidden></div>
        <b class="au-mk a" data-mk="a" hidden title="${t('Drag to move A')}">A</b><b class="au-mk b" data-mk="b" hidden title="${t('Drag to move B')}">B</b>
        <i class="au-ph"></i>
        <div class="au-hov" hidden><span></span></div>
        <p class="au-wn" hidden></p>
      </div>
      <div class="au-times"><span class="au-cur">0:00</span><span class="au-mid"></span><span class="au-dur">${T.dur ? clock(T.dur) : '–:––'}</span></div>
      ${ed ? `<div class="au-trim">${IC.cut}<span class="au-trim-t"></span><span class="sp"></span>
        <button class="btn ghost sm" data-au="selplay" disabled>${IC.play}${t('Play the part')}</button>
        <button class="btn ghost sm" data-au="selclear" disabled>${t('Clear the selection')}</button>
        <button class="btn pri sm" data-au="savetrim" disabled>${ICON('down')}${t('Save the part as WAV')}</button></div>` : ''}
      <div class="au-ctl">
        <div class="au-side l">
          <button class="tb au-loop" data-au="loop"></button>
          <button class="tb au-abb" data-au="ab"></button>
        </div>
        <div class="au-mid-c">
          <button class="tb" data-au="prev"${many ? '' : ' disabled'} title="${t('Previous song (P)')}" aria-label="${t('Previous song')}">${IC.prev}</button>
          <button class="tb" data-au="back" title="${t('Back 5 seconds (←)')}" aria-label="${t('Back 5 seconds')}">${IC.back}</button>
          <button class="au-play" data-au="play"></button>
          <button class="tb" data-au="fwd" title="${t('Forward 5 seconds (→)')}" aria-label="${t('Forward 5 seconds')}">${IC.fwd}</button>
          <button class="tb" data-au="next"${many ? '' : ' disabled'} title="${t('Next song (N)')}" aria-label="${t('Next song')}">${IC.next}</button>
        </div>
        <div class="au-side r">
          <div class="au-spd"><button class="tb au-rate" data-au="rate" aria-haspopup="menu" aria-expanded="false" title="${t('Speed')}"></button><div class="au-pop" role="menu" hidden>${[0.5, 0.75, 1, 1.25, 1.5, 1.75, 2].map(r => `<button role="menuitemradio" data-rate="${r}">${rateTxt(r)}×</button>`).join('')}</div></div>
          <button class="tb" data-au="mute"></button>
          <input type="range" class="au-vol" min="0" max="1" step="0.01" aria-label="${t('Volume')}">
        </div>
      </div>
    </div>
    ${lyr || many || ed ? `<div class="au-cols${lyr && many ? ' two' : ''}">
      ${lyr ? `<section class="au-pane au-lyr"><header>${IC.lyr}<b>${t('Lyrics')}</b><span class="sp"></span><small>${lyr.src === 'lrc' ? esc(lyr.file || '.lrc') : t('From the tags')}</small></header>
        <div class="au-lines${lyr.cues ? '' : ' plain'}">${lyr.cues ? lyr.cues.map((c, i) => `<p class="au-ln" data-ln="${i}">${esc(c.text)}</p>`).join('') : `<p>${esc(lyr.plain).replace(/\n/g, '<br>')}</p>`}</div></section>` : ''}
      ${many ? `<section class="au-pane au-list"><header>${IC.list}<b>${V.playlist ? t('In the playlist') : t('In this folder')}</b><span class="sp"></span><small>${V.list.length === 1 ? t('{n} song', { n: 1 }) : t('{n} songs', { n: num(V.list.length) })}</small></header>
        <ol class="au-songs">${V.list.map((s, i) => `<li><button class="au-song${i === V.idx ? ' on' : ''}${s.missing ? ' miss' : ''}" data-song="${i}"${i === V.idx ? ' aria-current="true"' : ''}${s.missing ? ` title="${esc(s.missing === 'web' ? t('On the internet') : s.missing === 'kind' ? t('Not a song') : t('Not found on this PC'))}"` : ''}><span class="n">${i === V.idx ? '<i class="eq"><b></b><b></b><b></b></i>' : i + 1}</span><span class="nm">${esc(s.label || stemOf(s.name))}</span><span class="sz">${s.missing ? esc(s.missing === 'web' ? t('On the internet') : s.missing === 'kind' ? t('Not a song') : t('Not found')) : s.size ? R.bytes(s.size) : s.dur ? clock(s.dur) : ''}</span></button></li>`).join('')}</ol></section>` : ''}
      ${ed ? tagForm(T) : ''}
    </div>` : ''}
  </div>`;
  const root = p.root = ctx.body.querySelector('.au');
  p.cv = root.querySelector('.au-wave canvas');
  p.wave = root.querySelector('.au-wave');
  p.lyrAt = -2; p.drawn = '';
  bindView(root);
  paintPlay(); paintVol(); paintRate(); paintLoop(); paintAB(); paintSel(); paintWave(); paintTimes(); tick(true);
  if (T.I) startWave(T);
  p.ro = new ResizeObserver(() => draw(true)); p.ro.observe(p.wave);
  if (lyr && lyr.cues) requestAnimationFrame(() => lyrics(true));
  const on = root.querySelector('.au-song.on'); if (on) { const box = on.closest('.au-songs'); box.scrollTop = Math.max(0, on.offsetTop - box.clientHeight / 2 + on.offsetHeight / 2); }
}
function tagForm(T) {
  const tg = tagsOf(T), ok = canTag(T), f = (k, label, wide, ph = '') => `<label class="au-f${wide ? ' wide' : ''}"><span>${label}</span><input data-tag="${k}" value="${esc(tg[k])}" placeholder="${esc(ph)}" spellcheck="false"${ok ? '' : ' disabled'}${k === 'genre' ? ' list="au-genres"' : ''}></label>`;
  return `<section class="au-pane au-tags"><header>${ICON('edit')}<b>${t('Tags')}</b><span class="sp"></span>${ok ? `<button class="btn sec sm" data-au="savetags">${ICON('save')}${t('Save a copy with these tags')}</button>` : ''}</header>
    ${ok ? '' : `<p class="au-note">${ICON('clock')}<span>${t('Tag editing for {fmt} files is coming. You can still trim the song and save the part you keep as a WAV.', { fmt: esc((T.I && T.I.fmt) || extOf(T.name).toUpperCase()) })}</span></p>`}
    <div class="au-form">
      ${f('title', t('Title'), true)}${f('artist', t('Artist'))}${f('album', t('Album'))}${f('year', t('Year'), false, '2024')}${f('track', t('Track'), false, '1/12')}${f('genre', t('Genre'))}
      <label class="au-f wide"><span>${t('Comment')}</span><textarea data-tag="comment" rows="2" spellcheck="true"${ok ? '' : ' disabled'}>${esc(tg.comment)}</textarea></label>
    </div><datalist id="au-genres">${GENRES.map(g => `<option value="${esc(g)}">`).join('')}</datalist>
    ${ok ? `<p class="au-hint">${T.I.fmt === 'MP3' ? t('The copy gets a new ID3v2.4 tag; the sound stays byte for byte the same.') : t('The copy gets new RIFF INFO and ID3 tags; the sound stays byte for byte the same.')}</p>` : ''}</section>`;
}

/* ---------- painting the live parts ---------- */
const $ = s => (P && P.root ? P.root.querySelector(s) : null);
function paintPlay() {
  const b = $('.au-play'); if (!b) return; const on = playing();
  b.innerHTML = on ? IC.pause : IC.play; b.classList.toggle('on', on);
  b.title = on ? t('Pause (Space)') : t('Play (Space)'); b.setAttribute('aria-label', on ? t('Pause') : t('Play'));
  P.root.classList.toggle('playing', on);
  const eq = P.root.querySelector('.au-song.on .eq'); if (eq) eq.classList.toggle('run', on);
}
function paintVol() {
  const a = P.a, b = $('[data-au=mute]'), r = $('.au-vol'); if (!b || !r) return;
  const v = a.muted ? 0 : a.volume;
  b.innerHTML = v === 0 ? IC.mute : v < 0.5 ? IC.vol1 : IC.vol;
  b.title = a.muted ? t('Unmute (M)') : t('Mute (M)'); b.setAttribute('aria-label', a.muted ? t('Unmute') : t('Mute'));
  r.value = String(v); r.style.setProperty('--v', `${v * 100}%`);
}
function paintRate() {
  const r = P.d.view.rate || 1, b = $('.au-rate'); if (!b) return;
  b.textContent = `${rateTxt(r)}×`; b.classList.toggle('on', r !== 1);
  b.title = t('Speed: {n}× ([ and ])', { n: rateTxt(r) });
  P.root.querySelectorAll('.au-pop [data-rate]').forEach(x => x.setAttribute('aria-checked', String(+x.dataset.rate === r)));
}
function paintLoop() {
  const V = P.d.view, b = $('.au-loop'); if (!b) return;
  b.innerHTML = V.loop === 'one' ? IC.loop1 : IC.loop; b.classList.toggle('on', V.loop !== 'off');
  const label = V.loop === 'one' ? t('Repeat this song') : V.loop === 'all' ? t('Repeat the folder') : t('Repeat: off');
  b.title = `${label} (L)`; b.setAttribute('aria-label', label);
}
function paintAB() {
  const V = P.d.view, T = V.track, b = $('.au-abb'); if (!b) return;
  const ab = V.ab, dur = T.dur;
  b.innerHTML = `${IC.ab}`; b.classList.toggle('on', !!(ab && ab.b != null)); b.classList.toggle('half', !!(ab && ab.b == null));
  const label = !ab ? t('Set A: the loop starts here') : ab.b == null ? t('Set B: the loop ends here') : t('Clear the A-B loop');
  b.title = `${label} (A, B)`; b.setAttribute('aria-label', label);
  const ma = $('.au-mk.a'), mb = $('.au-mk.b'), r = $('.au-abr');
  const at = s => `${(s / dur * 100).toFixed(3)}%`;
  ma.hidden = !(ab && dur); mb.hidden = !(ab && ab.b != null && dur); r.hidden = mb.hidden;
  if (ab && dur) { ma.style.left = at(ab.a); if (ab.b != null) { mb.style.left = at(ab.b); r.style.left = at(ab.a); r.style.width = `${((ab.b - ab.a) / dur * 100).toFixed(3)}%`; } }
  const mid = $('.au-mid'); if (mid) mid.innerHTML = ab && ab.b != null ? `<span class="au-abt">${IC.loop}${clockT(ab.a)} – ${clockT(ab.b)}</span>` : ab ? `<span class="au-abt">A ${clockT(ab.a)}</span>` : '';
}
function paintSel() {
  const T = P.d.view.track, el = $('.au-sel'), dur = T.dur; if (!el) return;
  const s = T.sel, on = !!(s && dur && s.b - s.a > 0.05);
  el.hidden = !on;
  if (on) { el.style.left = `${(s.a / dur * 100).toFixed(3)}%`; el.style.width = `${((s.b - s.a) / dur * 100).toFixed(3)}%`; }
  const tt = $('.au-trim-t');
  if (tt) tt.innerHTML = on ? t('Keep {from} – {to} <b>({len})</b>', { from: clockT(s.a), to: clockT(s.b), len: clockT(s.b - s.a) }) : t('Drag across the waveform to choose the part to keep');
  P.root.querySelectorAll('[data-au=selplay],[data-au=selclear],[data-au=savetrim]').forEach(b => { b.disabled = !on; });
}
function paintTimes() {
  const T = P.d.view.track, el = $('.au-dur'); if (el) el.textContent = T.dur ? clock(T.dur) : '–:––';
  if (P.wave) P.wave.setAttribute('aria-valuemax', String(Math.round(T.dur || 0)));
}
function paintErr() {
  const T = P.d.view.track, box = $('.au-errbox'); if (!box) return;
  box.hidden = !T.err; box.querySelector('span').textContent = T.err || '';
  P.root.classList.toggle('err', !!T.err);
  if (T.err) { paintWave(); paintPlay(); }
}
function paintWave() {
  if (!P || !P.root) return;
  const T = P.d.view.track, ld = $('.au-ld'), wn = $('.au-wn');
  const known = T.pk && T.pk.some(v => v >= 0);
  if (ld) ld.hidden = !!known || !!T.waveErr || !!T.err;
  if (wn) { const msg = T.err ? '' : T.waveErr ? (T.waveErr === 'too big' ? t('No waveform for a file this big in this format') : t('No waveform for this file')) : ''; wn.hidden = !msg; wn.textContent = msg; }
  draw(true);
}
/* the bars: what has played in the accent, the rest faint; their reflection below; a piece not read yet as a dot */
function colors() {
  const key = `${R.ROOT && R.ROOT.dataset.mode}${R.ROOT && R.ROOT.dataset.theme}`;
  if (P.colors && P.colorKey === key) return P.colors;
  const cs = getComputedStyle(P.root);
  P.colorKey = key;
  return (P.colors = { acc: cs.getPropertyValue('--accent').trim() || '#FF7A66', ice: cs.getPropertyValue('--accent2').trim() || '#9ED6FF', ink: cs.getPropertyValue('--ink').trim() || '#E9EEF7', faint: cs.getPropertyValue('--faint').trim() || '#7683A0' });
}
function draw(force) {
  const p = P; if (!p || !p.cv || !p.cv.isConnected) return;
  const T = p.d.view.track, cv = p.cv, w = cv.clientWidth, h = cv.clientHeight; if (!w || !h) return;
  const dpr = Math.min(3, devicePixelRatio || 1), STEP = 4, BW = 2.5, n = Math.max(10, Math.floor(w / STEP));
  const dur = T.dur || 0, cur = p.a.currentTime || 0, prog = dur ? Math.floor(cur / dur * n) : -1, hov = p.hoverX >= 0 ? Math.floor(p.hoverX * n) : -1;
  const key = `${w}|${h}|${prog}|${hov}|${p.colorKey}`;
  if (!force && key === p.drawn) return;
  if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
  const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, h);
  const C = colors(), pk = T.pk, base = Math.round(h * 0.68);
  let top = 0; if (pk) for (let i = 0; i < pk.length; i++) if (pk[i] > top) top = pk[i];
  top = top > 0.02 ? top : 1;
  const x0 = (w - n * STEP + (STEP - BW)) / 2;
  const rr = (x, y, ww, hh) => { if (g.roundRect) { g.beginPath(); g.roundRect(x, y, ww, hh, Math.min(1.25, hh / 2)); g.fill(); } else g.fillRect(x, y, ww, hh); };
  for (let j = 0; j < n; j++) {
    const x = x0 + j * STEP;
    let m = -1;
    if (pk) { const a = Math.floor(j / n * NP), e = Math.max(a + 1, Math.floor((j + 1) / n * NP)); for (let k = a; k < e; k++) if (pk[k] > m) m = pk[k]; }
    const played = j < prog || (prog >= 0 && j === prog), hovered = hov >= 0 && j <= hov && !played;
    g.fillStyle = played ? C.acc : hovered ? C.ink : C.faint;
    if (m < 0) { g.globalAlpha = played ? 0.9 : hovered ? 0.4 : 0.32; rr(x, base - 1.5, BW, 2.5); continue; }
    const v = Math.max(0.03, Math.pow(m / top, 0.8)), up = Math.max(1.5, v * (base - 4)), dn = Math.max(1, v * (h - base - 4));
    g.globalAlpha = played ? 1 : hovered ? 0.55 : 0.42; rr(x, base - up, BW, up);
    g.globalAlpha = played ? 0.32 : hovered ? 0.2 : 0.16; rr(x, base + 2, BW, dn);
  }
  g.globalAlpha = 1;
  p.drawn = key;
}
/* every frame while it plays: the bars, the times, the playhead, the A-B loop and the lyrics */
function tick(force) {
  const p = P; if (!p || !p.root) return;
  const a = p.a, T = p.d.view.track, V = p.d.view, cur = a.currentTime || 0, dur = T.dur;
  if (V.ab && V.ab.b != null && !a.paused && (cur >= V.ab.b || cur < V.ab.a - 0.25)) { try { a.currentTime = V.ab.a; } catch { /* */ } }
  if (p.selEnd != null && !a.paused && cur >= p.selEnd) { a.pause(); p.selEnd = null; }
  const ce = p.root.querySelector('.au-cur'); if (ce) { const s = clock(cur); if (ce.textContent !== s) ce.textContent = s; }
  const ph = p.root.querySelector('.au-ph'); if (ph) { ph.style.left = dur ? `${Math.min(100, cur / dur * 100).toFixed(3)}%` : '0%'; ph.hidden = !dur; }
  if (p.wave && (force || (p.lastAria | 0) !== (cur | 0))) { p.lastAria = cur; p.wave.setAttribute('aria-valuenow', String(Math.round(cur))); p.wave.setAttribute('aria-valuetext', `${clock(cur)} / ${clock(dur)}`); }
  draw(force);
  lyrics(false);
  if (V.playlist && V.list[V.idx] && V.list[V.idx].start != null) cueAt(p, V, cur);
  V.pos = cur;
  if (force) posState();
  report(false);
  const now = performance.now(); if (!a.paused && now - (p.keptAt || 0) > 4000) { p.keptAt = now; keepPlace(p); }
}
/* a cue sheet's tracks in one file: the one playing follows the position (it stayed on the first, so at the file's end
   "next" jumped back to the second track's start and played the album again from there) */
function cueAt(p, V, cur) {
  const L = V.list, path = V.track.path; let i = V.idx;
  while (i + 1 < L.length && L[i + 1].path === path && L[i + 1].start != null && L[i + 1].start <= cur + 0.05) i++;
  while (i > 0 && L[i].start > cur + 0.05 && L[i - 1].path === path && L[i - 1].start != null) i--;
  if (i === V.idx) return;
  const box = p.root.querySelector('.au-songs'), was = box && box.querySelector(`[data-song="${V.idx}"]`), now = box && box.querySelector(`[data-song="${i}"]`);
  if (was) { was.classList.remove('on'); was.removeAttribute('aria-current'); was.querySelector('.n').textContent = String(V.idx + 1); }
  if (now) { now.classList.add('on'); now.setAttribute('aria-current', 'true'); now.querySelector('.n').innerHTML = '<i class="eq"><b></b><b></b><b></b></i>'; }
  V.idx = i;
}
function report(now, v) {
  const p = P; if (!p || !p.ctx || !p.ctx.progress) return;
  const T = p.d.view.track, t0 = performance.now();
  if (!now && t0 - (p.repAt || 0) < 5000) return;
  p.repAt = t0;
  const f = v != null ? v : T.dur ? (p.a.currentTime || 0) / T.dur : 0;
  try { p.ctx.progress(Math.max(0, Math.min(1, f))); } catch { /* */ }
}
function loop() {
  if (!P || P.raf) return;
  const p = P;
  const f = () => { if (P !== p) return; p.raf = 0; tick(false); if (!p.a.paused) p.raf = requestAnimationFrame(f); };
  p.raf = requestAnimationFrame(f);
}
/* karaoke: the line being sung lit, the panel following it (unless you scrolled it a moment ago) */
function lyrics(force) {
  const p = P, T = p.d.view.track, L = T.lyr; if (!L || !L.cues || !p.root) return;
  const ms = (p.a.currentTime || 0) * 1000, c = L.cues;
  let lo = 0, hi = c.length - 1, at = -1;
  while (lo <= hi) { const m = (lo + hi) >> 1; if (c[m].start <= ms + 120) { at = m; lo = m + 1; } else hi = m - 1; }
  if (at === p.lyrAt && !force) return;
  p.lyrAt = at;
  const box = p.root.querySelector('.au-lines'); if (!box) return;
  box.querySelectorAll('.au-ln.on,.au-ln.past').forEach(e => e.classList.remove('on', 'past'));
  const lines = box.children;
  for (let i = 0; i < at && i < lines.length; i++) lines[i].classList.add('past');
  const el = at >= 0 ? lines[at] : null; if (el) el.classList.add('on');
  if (performance.now() - p.lyrHold < 3500) return;
  const target = el ? el.offsetTop - box.clientHeight * 0.38 + el.offsetHeight / 2 : 0;
  box.scrollTo({ top: Math.max(0, target), behavior: force ? 'auto' : 'smooth' });
}

/* ---------- Windows' media keys and overlay ---------- */
/* one press of the play/pause key: the webview may hand it to the page (a keydown) and to the media session (its play
   or pause action) both, in either order; the first one plays or pauses, the other, a moment later, is the same press */
let mediaAt = -1e9;
const mediaKey = () => { const now = performance.now(); if (now - mediaAt < 400) return false; mediaAt = now; return true; };
function session() {
  const ms = navigator.mediaSession, p = P; if (!ms || !p) return;
  const T = p.d.view.track, tg = tagsOf(T), V = p.d.view;
  try {
    const cov = coverUrl(T);
    ms.metadata = new window.MediaMetadata({ title: titleOf(T), artist: tg.artist || '', album: tg.album || '', artwork: cov ? [{ src: cov, sizes: '512x512', type: (tg.pic && tg.pic.mime) || 'image/jpeg' }] : [] });
    ms.playbackState = playing() ? 'playing' : 'paused';
    const set = (k, f) => { try { ms.setActionHandler(k, f); } catch { /* not supported */ } };
    set('play', () => { if (P === p && p.a.paused && mediaKey()) toggle(); });
    set('pause', () => { if (P === p && !p.a.paused && mediaKey()) toggle(); });
    set('stop', () => { if (P === p) p.a.pause(); });
    set('seekbackward', e => { if (P === p) seek(-(e && e.seekOffset || 5), true); });
    set('seekforward', e => { if (P === p) seek(e && e.seekOffset || 5, true); });
    set('seekto', e => { if (P === p && e && e.seekTime != null) seek(e.seekTime); });
    set('previoustrack', V.list.length > 1 ? () => { if (P === p) { if (p.a.currentTime > 3) seek(0); else step(-1, true); } } : null);
    set('nexttrack', V.list.length > 1 ? () => { if (P === p) step(1, true); } : null);
    posState();
  } catch { /* the overlay is a bonus */ }
}
function posState() {
  const ms = navigator.mediaSession; if (!ms || !ms.setPositionState || !P) return;
  const a = P.a, d = P.d.view.track.dur;
  try { if (d && isFinite(d)) ms.setPositionState({ duration: d, playbackRate: a.playbackRate || 1, position: Math.min(d, a.currentTime || 0) }); } catch { /* */ }
}

/* ---------- what the view does ---------- */
function setRate(r) { const V = P.d.view; V.rate = Math.max(0.5, Math.min(2, Math.round(r * 100) / 100)); P.a.playbackRate = V.rate; P.a.defaultPlaybackRate = V.rate; paintRate(); }
function cycleLoop() {
  const V = P.d.view, order = V.list.length > 1 ? ['off', 'all', 'one'] : ['off', 'one'];
  V.loop = order[(order.indexOf(V.loop) + 1) % order.length]; P.a.loop = V.loop === 'one';
  paintLoop(); snd(V.loop === 'off' ? 'toggle_off' : 'toggle_on'); session();
}
function abPress(which) {
  const V = P.d.view, T = V.track, cur = P.a.currentTime || 0; if (!T.dur) return;
  if (which === 'a' || (!which && !V.ab)) { V.ab = { a: cur, b: V.ab && V.ab.b != null && V.ab.b > cur + 0.2 ? V.ab.b : null }; snd('toggle_on'); }
  else if (which === 'b' || (!which && V.ab && V.ab.b == null)) { if (!V.ab) V.ab = { a: 0, b: null }; if (cur <= V.ab.a + 0.2) { toast(t('B has to come after A'), { sound: 'unavailable' }); return; } V.ab.b = cur; snd('toggle_on'); }
  else { V.ab = null; snd('toggle_off'); }
  paintAB();
}
/* the speed menu: closed by a choice, a click elsewhere or Esc; its button says whether it is open */
function closePop(quiet) {
  const pop = $('.au-pop'); if (!pop || pop.hidden) return false;
  const inside = pop.contains(document.activeElement);
  pop.hidden = true; const b = $('.au-rate'); if (b) b.setAttribute('aria-expanded', 'false');
  if (inside && b) b.focus({ preventScroll: true });   /* the focus was on a speed: back to its button, not lost */
  if (!quiet) snd('panel_close');
  return true;
}
if (typeof addEventListener === 'function') addEventListener('pointerdown', e => { if (P && P.root && !(e.target.closest && e.target.closest('.au-spd'))) closePop(true); }, true);
function vol(v) { const a = P.a; a.volume = Math.max(0, Math.min(1, v)); if (a.volume > 0) a.muted = false; }
function act(k, el, kb) {
  const a = P.a, V = P.d.view, T = V.track;
  if (k === 'play') toggle();
  else if (k === 'back') seek(-5, true);
  else if (k === 'fwd') seek(5, true);
  else if (k === 'prev') { if (a.currentTime > 3 && !a.paused) seek(0); else step(-1); }
  else if (k === 'next') step(1);
  else if (k === 'loop') cycleLoop();
  else if (k === 'ab') abPress();
  else if (k === 'mute') { a.muted = !a.muted; if (!a.muted && a.volume === 0) a.volume = 0.6; snd(a.muted ? 'toggle_off' : 'toggle_on'); }
  else if (k === 'rate') {
    const pop = $('.au-pop'); if (!pop.hidden) { closePop(); return; }
    pop.hidden = false; el.setAttribute('aria-expanded', 'true'); snd('panel_open');
    /* opened from the keyboard: the focus goes to the speed that is on (the arrows walk the menu, Esc comes back) */
    if (kb) { const on = pop.querySelector('[aria-checked=true]') || pop.querySelector('button'); if (on) on.focus({ preventScroll: true }); }
  }
  else if (k === 'selplay' && T.sel) { seek(T.sel.a); P.selEnd = T.sel.b; if (a.paused) toggle(); }
  else if (k === 'selclear') { T.sel = null; paintSel(); snd('toggle_off'); }
  else if (k === 'savetrim') saveTrim(P.d, P.ctx);
  else if (k === 'savetags') saveTags(P.d, P.ctx);
  else if (k === 'cover') { const f = $('[data-au-file]'); if (f) f.click(); }
  else if (k === 'uncover') { if (T.edit) { T.edit.pic = null; P.ctx.dirty(); snd('delete'); build(); } }
}
function bindView(root) {
  root.addEventListener('click', e => {
    const b = e.target.closest('[data-au]');
    if (b && root.contains(b) && b.matches('button')) { if (!b.disabled) act(b.dataset.au, b, !e.detail); }
    const r = e.target.closest('[data-rate]'); if (r) { setRate(+r.dataset.rate); closePop(true); snd('tab_switch'); }
    const s = e.target.closest('[data-song]'); if (s) goTo(+s.dataset.song, true);
    const ln = e.target.closest('.au-ln'); if (ln) { const c = P.d.view.track.lyr.cues[+ln.dataset.ln]; if (c) { seek(c.start / 1000); P.lyrHold = 0; if (P.a.paused) toggle(); } }
    if (!e.target.closest('.au-spd')) closePop(true);
    /* while the music plays, the interface keeps quiet: no click sound on top of it */
    if (playing()) e.stopPropagation();
  });
  root.addEventListener('pointerover', e => { if (playing()) e.stopPropagation(); });
  const vr = root.querySelector('.au-vol');
  vr.addEventListener('input', () => vol(+vr.value));
  vr.addEventListener('wheel', e => { e.preventDefault(); vol(P.a.volume + (e.deltaY < 0 ? 0.05 : -0.05)); }, { passive: false });
  root.querySelector('.au-rate').addEventListener('wheel', e => { e.preventDefault(); setRate((P.d.view.rate || 1) + (e.deltaY < 0 ? 0.25 : -0.25)); }, { passive: false });
  const lines = root.querySelector('.au-lines');
  if (lines) ['wheel', 'pointerdown', 'touchstart'].forEach(ev => lines.addEventListener(ev, () => { P.lyrHold = performance.now(); }, { passive: true }));
  /* the tags being edited */
  root.addEventListener('input', e => {
    const k = e.target.dataset && e.target.dataset.tag; if (!k) return;
    const T = P.d.view.track; if (!T.edit) return;
    T.edit[k] = e.target.value; P.ctx.dirty();
    if (k === 'title') { const h = $('.au-title'); if (h) h.textContent = e.target.value || stemOf(T.name); }
    if (k === 'artist') { const h = $('.au-artist'); if (h) { h.textContent = e.target.value || t('Unknown artist'); h.classList.toggle('none', !e.target.value); } }
  });
  const file = root.querySelector('[data-au-file]');
  if (file) file.addEventListener('change', async () => {
    const f = file.files && file.files[0]; if (!f) return;
    const T = P.d.view.track; if (!T.edit) return;
    if (f.size > 16 * 1048576) { toast(t('That picture is too big for a cover'), { sub: t('Choose one under 16 MB.'), sound: 'unavailable' }); return; }
    const data = new Uint8Array(await f.arrayBuffer());
    T.edit.pic = { mime: mimeOf(data, f.type), data, type: 3 }; P.ctx.dirty(); snd('success'); build();
  });
  bindWave(root.querySelector('.au-wave'));
}
function bindWave(w) {
  const frac = e => { const r = w.getBoundingClientRect(); return Math.max(0, Math.min(1, (e.clientX - r.left) / (r.width || 1))); };
  const hov = w.querySelector('.au-hov');
  const showHover = e => { const T = P.d.view.track; if (!T.dur) { hov.hidden = true; return; } const f = frac(e); P.hoverX = f; hov.hidden = false; hov.style.left = `${(f * 100).toFixed(3)}%`; hov.firstChild.textContent = clock(f * T.dur); draw(false); };
  w.addEventListener('pointermove', e => { showHover(e); if (P.drag) dragMove(e, frac(e)); });
  w.addEventListener('pointerleave', () => { if (P.drag) return; P.hoverX = -1; hov.hidden = true; draw(false); });
  w.addEventListener('pointerdown', e => {
    if (e.button !== 0) return; const T = P.d.view.track; if (!T.dur) return;
    e.preventDefault(); w.focus({ preventScroll: true });
    const mk = e.target.closest('[data-mk]'), hd = e.target.closest('[data-hd]'), f = frac(e);
    P.drag = mk ? { kind: 'mk', which: mk.dataset.mk } : hd ? { kind: 'hd', which: hd.dataset.hd } : P.ctx.editing ? { kind: 'sel', from: f * T.dur, x: e.clientX, moved: false } : { kind: 'seek' };
    w.setPointerCapture(e.pointerId);
    if (P.drag.kind === 'seek') seek(f * T.dur);
  });
  const end = e => {
    const D = P && P.drag; if (!D) return; P.drag = null;
    try { w.releasePointerCapture(e.pointerId); } catch { /* */ }
    const T = P.d.view.track;
    if (D.kind === 'sel') { if (!D.moved) seek(frac(e) * T.dur); else { P.ctx.dirty(); snd('toggle_on'); } }
    if (e.type === 'pointerup' && !w.matches(':hover')) { P.hoverX = -1; hov.hidden = true; draw(false); }
  };
  w.addEventListener('pointerup', end); w.addEventListener('pointercancel', end);
  w.addEventListener('keydown', e => { if (e.key === 'Home') { e.preventDefault(); seek(0); } else if (e.key === 'End') { e.preventDefault(); seek(1e9); } });
}
function dragMove(e, f) {
  const D = P.drag, V = P.d.view, T = V.track, s = f * T.dur;
  if (D.kind === 'seek') seek(s);
  else if (D.kind === 'mk' && V.ab) { if (D.which === 'a') V.ab.a = Math.max(0, Math.min(s, (V.ab.b ?? T.dur) - 0.2)); else V.ab.b = Math.min(T.dur, Math.max(s, V.ab.a + 0.2)); paintAB(); }
  else if (D.kind === 'hd' && T.sel) { if (D.which === 'a') T.sel.a = Math.max(0, Math.min(s, T.sel.b - 0.1)); else T.sel.b = Math.min(T.dur, Math.max(s, T.sel.a + 0.1)); paintSel(); P.ctx.dirty(); }
  else if (D.kind === 'sel') { if (!D.moved && Math.abs(e.clientX - D.x) < 4) return; D.moved = true; T.sel = { a: Math.min(D.from, s), b: Math.max(D.from, s) }; paintSel(); }
}
/* the keys: only while this song is on screen and nothing else (a field, the folder tree, a menu, a dialog) has them */
/* (a key whose target is the document itself, not an element, counts as the page's) */
const elOf = e => (e.target && e.target.closest ? e.target : document.body || document.documentElement);
const typing = e => elOf(e).closest('input,textarea,select,[contenteditable]');
const elsewhere = e => !!elOf(e).closest('#side, .tr, [role=tree]');
if (typeof addEventListener === 'function') addEventListener('keydown', e => {
  if (!live() || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || typing(e) || elsewhere(e)) return;
  if (document.querySelector('.overlay.on, .ctx:not([hidden]), #ctx:not([hidden]), .fmenu-o.on, #pal.on') || (R.settingsOpen && R.settingsOpen())) return;
  const k = e.key, a = P.a;
  if ((k === ' ' || k === 'Enter') && elOf(e).closest('button, a, [role=button]')) return;
  /* in the speed menu: the arrows go from speed to speed, Tab leaves it (closed, from its button) */
  const pop = elOf(e).closest('.au-pop');
  if (pop && k === 'Tab') { closePop(true); return; }
  if (pop && /^(ArrowUp|ArrowDown|Home|End)$/.test(k)) {
    const it = [...pop.querySelectorAll('button')], i = it.indexOf(e.target), j = k === 'Home' ? 0 : k === 'End' ? it.length - 1 : (i + (k === 'ArrowDown' ? 1 : -1) + it.length) % it.length;
    if (it[j]) it[j].focus({ preventScroll: true }); e.preventDefault(); return;
  }
  if (k === 'MediaPlayPause') { if (mediaKey()) toggle(); }
  else if (k === ' ' || k === 'k' || k === 'K') toggle();
  else if (k === 'ArrowLeft' || k === 'j' || k === 'J') seek(e.shiftKey ? -15 : -5, true);
  else if (k === 'ArrowRight') seek(e.shiftKey ? 15 : 5, true);
  else if (k === 'ArrowUp') vol(a.volume + 0.05);
  else if (k === 'ArrowDown') vol(a.volume - 0.05);
  else if (k === 'm' || k === 'M') act('mute');
  else if (k === 'n' || k === 'N') step(1);
  else if (k === 'p' || k === 'P') act('prev');
  else if (k === 'l' || k === 'L') cycleLoop();
  else if (k === 'a' || k === 'A') abPress('a');
  else if (k === 'b' || k === 'B') abPress('b');
  else if (k === 'Escape' && closePop()) { /* the speed menu first */ }
  else if (k === 'Escape' && P.d.view.ab) abPress('x');
  else if (k === '[' || k === ']') { setRate((P.d.view.rate || 1) + (k === ']' ? 0.25 : -0.25)); snd('tab_switch'); }
  else if (k === 'Home') seek(0);
  else if (/^[0-9]$/.test(k)) { const T = P.d.view.track; if (T.dur) seek(T.dur * +k / 10); }
  else return;
  e.preventDefault();
});

if (typeof addEventListener === 'function') addEventListener('pagehide', () => keepPlace(P));

/* ================= saving copies ================= */
async function saveTrim(d, ctx) {
  const T = d.view.track, s = T.sel; if (!s || !T.dur) return null;
  const I = T.I || {}, tg = tagsOf(T), name = t('{name} (trimmed).{ext}', { name: stemOf(T.name), ext: 'wav' });
  const tagsCopy = Object.assign({}, tg);
  let bytes;
  const wait = toast(t('Preparing the part…'), { sticky: true, sound: false });
  try {
    if ((T.size || 0) >= LIMIT_WHOLE) {
      if (!(I.fmt === 'WAV' && I.dataAt && (I.wfmt === 1 || I.wfmt === 3))) { wait && wait.close(); toast(t('Files over 60 MB can only be trimmed when they are WAV'), { sound: 'unavailable' }); return null; }
      const frame = I.ch * I.bits / 8, from = Math.floor(s.a * I.rate) * frame, to = Math.floor(s.b * I.rate) * frame;
      const fmt = await T.rd.read(0, I.dataAt), data = await T.rd.read(I.dataAt + from, Math.min(I.dataLen, to) - from);
      const at = (() => { for (let i = 12; i + 8 <= fmt.length;) { const id = str(fmt, i, 4), len = le32(fmt, i + 4); if (id === 'fmt ') return fmt.slice(i + 8, i + 8 + len); i += 8 + len + (len & 1); } return null; })();
      if (!at) throw new Error('fmt');
      bytes = wavSlice(at, data, tagsCopy);
    } else {
      if (!T.buf) { const nb = await decodeAll(T); T.buf = nb; }
      const buf = T.buf, r = buf.sampleRate, chs = []; for (let c = 0; c < buf.numberOfChannels; c++) chs.push(buf.getChannelData(c));
      const lyr = T.lyr && T.lyr.cues ? T.lyr.cues.filter(c => c.start >= s.a * 1000 && c.start < s.b * 1000).map(c => ({ start: c.start - s.a * 1000, text: c.text })) : null;
      bytes = wav(chs, r, tagsCopy, { a: Math.floor(s.a * r), b: Math.min(buf.length, Math.ceil(s.b * r)), fade: true, sylt: lyr });
    }
  } catch (e) { wait && wait.close(); toast(t("Couldn't trim it"), { sub: String(e && e.message || e), sound: 'error' }); return null; }
  wait && wait.close();
  const done = await ctx.save(bytes, name, { name: 'WAV', extensions: ['wav'] }, 'audio/wav');
  if (done) ctx.saved();
  return done;
}
async function saveTags(d, ctx) {
  const T = d.view.track, I = T.I || {};
  if (!canTag(T)) { toast(t('Tag editing for {fmt} files is coming', { fmt: I.rf64 || I.fmt || extOf(T.name).toUpperCase() }), { sub: t('You can still trim the song and save the part you keep as a WAV.'), sound: 'unavailable' }); return null; }
  /* the copy is the whole song rewritten in memory (and handed whole to the engine): a WAV of hours, past 2 GB, read
     every byte before it failed with the engine's "HTTP 413" */
  if ((T.size || T.rd.size || 0) > LIMIT_TAGS) { toast(t('This song is too big to save with new tags'), { sub: t('Tags can be saved on songs of up to {size}.', { size: R.bytes(LIMIT_TAGS) }), sound: 'unavailable' }); return null; }
  const tg = Object.assign({}, tagsOf(T));
  let bytes;
  try {
    const whole = await T.rd.all();
    /* a cover too big to be read when the song opened (a tag over 48 MB): read now from the whole file, so the copy keeps it */
    if (I.fmt === 'MP3' && I.id3 && I.id3.cutPic && !tg.pic && !I.tags.pic) { const n = id3size(whole); if (n) tg.pic = id3(whole.subarray(0, n)).tags.pic; }
    bytes = I.fmt === 'MP3' ? mp3Retag(whole, tg, I) : wavRetag(whole, tg, I.id3 && I.id3.ver >= 3 ? I.id3.frames : []);
    if ((T.size || 0) >= LIMIT_WHOLE) T.rd.drop();
    if (!bytes) throw new Error('not a WAV');
  } catch (e) { toast(t("Couldn't write the tags"), { sub: String(e && e.message || e), sound: 'error' }); return null; }
  const x = extOf(T.name), e = I.fmt === 'MP3' ? (/^mp[23]$/.test(x) ? x : 'mp3') : (/^wave?$/.test(x) ? x : 'wav');
  const done = await ctx.save(bytes, t('{name} (edited).{ext}', { name: stemOf(T.name), ext: e }), I.fmt === 'MP3' ? { name: 'MP3', extensions: ['mp3'] } : { name: 'WAV', extensions: ['wav'] }, I.fmt === 'MP3' ? 'audio/mpeg' : 'audio/wav');
  if (done) ctx.saved();
  return done;
}
/* Ctrl S: the part you chose as a WAV, otherwise the song with its new tags */
function save(d, ctx) {
  const T = d.view.track;
  if (T.sel && T.sel.b - T.sel.a > 0.05) return saveTrim(d, ctx);
  if (T.edit && T.I) {
    const a = T.I.tags, b = T.edit, changed = ['title', 'artist', 'album', 'year', 'track', 'genre', 'comment'].some(k => String(a[k] || '') !== String(b[k] || '')) || a.pic !== b.pic;
    if (changed) return saveTags(d, ctx);
  }
  toast(t('Nothing to save yet'), { sub: t('Change the tags, or drag across the waveform to choose a part to keep.'), sound: 'unavailable' });
  return Promise.resolve(null);
}

/* ================= letting go =================
   The app calls unmount at the start of every drawing, this song's own too (Edit, a resize): the player waits a moment,
   and if the same song is drawn again it simply goes on; otherwise it stops, keeping where it was and whether it
   played in d.view, so drawing it later picks up there. */
function unmount() { const p = P; if (!p || p.dying) return; p.dying = setTimeout(() => { if (P === p) teardown(); }, 0); }
function free(d) {
  if (P && P.d === d) teardown();
  const V = d && d.view; if (!V || !V.track) return;
  V.playing = false; stopJob(V.track); V.track.buf = null; if (V.track.rd) V.track.rd.drop();
  if (V.track.play) { URL.revokeObjectURL(V.track.play); V.track.play = null; }
}
function teardown() {
  const p = P; if (!p) return;
  if (p.dying) clearTimeout(p.dying);
  report(true);
  keepPlace(p);
  P = null;
  const T = p.d.view && p.d.view.track;
  if (p.d.view) p.d.view.playing = !p.a.paused && !p.a.ended;
  if (T) { p.d.view.pos = p.a.currentTime || p.d.view.pos || 0; stopJob(T); if (!(p.ctx && p.ctx.editing)) T.buf = null; if (T.rd) T.rd.drop(); }
  try { p.a.pause(); p.a.removeAttribute('src'); p.a.load(); } catch { /* */ }
  if (p.raf) cancelAnimationFrame(p.raf);
  if (p.ro) p.ro.disconnect();
  for (const u of p.urls.values()) URL.revokeObjectURL(u);
  p.urls.clear();
  const ms = navigator.mediaSession;
  if (ms) { try { ms.metadata = null; ms.playbackState = 'none'; for (const k of ['play', 'pause', 'stop', 'seekbackward', 'seekforward', 'seekto', 'previoustrack', 'nexttrack']) ms.setActionHandler(k, null); } catch { /* */ } }
}

/* ================= the preview's song: 25 seconds made here, as a WAV with its tags, cover and synced lyrics ================= */
const LYRICS = [[5000, 'Headlights on an empty road'], [7500, 'the radio plays a song I know'], [10000, 'the city sleeps behind the hill'], [12500, 'and we keep driving, slow'],
  [15000, 'Count the lamps along the bay'], [17500, 'the harbor lights are calling'], [20000, 'if the road goes on forever'], [22500, "we'll be home by morning"]];
let sampleP = null;
async function sample() { const b = await (sampleP || (sampleP = makeSample().catch(e => { sampleP = null; throw e; }))); return URL.createObjectURL(b); }
async function makeSample() {
  const rate = 44100, dur = 25, C = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  const ac = new C(2, rate * dur, rate), beat = 0.625, bar = beat * 4;
  const mtof = m => 440 * Math.pow(2, (m - 69) / 12);
  const comp = ac.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 3; comp.connect(ac.destination);
  const master = ac.createGain(); master.connect(comp);
  master.gain.setValueAtTime(0, 0); master.gain.linearRampToValueAtTime(0.85, 1.4); master.gain.setValueAtTime(0.85, dur - 2.6); master.gain.linearRampToValueAtTime(0, dur - 0.05);
  /* a room: a decaying noise impulse */
  const ir = ac.createBuffer(2, rate * 2.2, rate);
  for (let c = 0; c < 2; c++) { const d = ir.getChannelData(c); let s = 1 + c * 7; for (let i = 0; i < d.length; i++) { s = (s * 16807) % 2147483647; d[i] = ((s / 2147483647) * 2 - 1) * Math.pow(1 - i / d.length, 3.2); } }
  const verb = ac.createConvolver(); verb.buffer = ir; const wet = ac.createGain(); wet.gain.value = 0.34; wet.connect(verb); verb.connect(master);
  const echo = ac.createDelay(1); echo.delayTime.value = beat * 0.75; const fb = ac.createGain(); fb.gain.value = 0.32; const eo = ac.createGain(); eo.gain.value = 0.28;
  echo.connect(fb); fb.connect(echo); echo.connect(eo); eo.connect(master); eo.connect(wet);
  const noise = ac.createBuffer(1, rate, rate); { const d = noise.getChannelData(0); let s = 99; for (let i = 0; i < d.length; i++) { s = (s * 16807) % 2147483647; d[i] = (s / 2147483647) * 2 - 1; } }
  const env = (g, t0, a, peak, d, hold = 0) => { g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(peak, t0 + a); if (hold) g.gain.setValueAtTime(peak, t0 + a + hold); g.gain.exponentialRampToValueAtTime(0.0001, t0 + a + hold + d); };
  const CH = [[60, 64, 67, 71], [55, 59, 62, 67], [57, 60, 64, 69], [53, 57, 60, 64]], ROOT = [36, 31, 33, 29];
  const bars = Math.ceil(dur / bar);
  for (let k = 0; k < bars; k++) {
    const t0 = k * bar, ch = CH[k % 4];
    /* the pad */
    const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.setValueAtTime(500, t0); lp.frequency.linearRampToValueAtTime(1300, t0 + bar * 0.6); lp.Q.value = 0.6;
    const pg = ac.createGain(); env(pg, t0, 0.5, 0.05, 0.9, bar - 0.6); lp.connect(pg); pg.connect(master); pg.connect(wet);
    for (const m of ch) for (const det of [-7, 7]) { const o = ac.createOscillator(); o.type = 'sawtooth'; o.frequency.value = mtof(m - 12); o.detune.value = det; o.connect(lp); o.start(t0); o.stop(t0 + bar + 1); }
    /* the arpeggio */
    const pat = [0, 1, 2, 3, 2, 1, 2, 3];
    for (let s = 0; s < 8; s++) {
      const ts = t0 + s * beat / 2, o = ac.createOscillator(), g = ac.createGain(), pn = ac.createStereoPanner();
      o.type = 'triangle'; o.frequency.value = mtof(ch[pat[s]] + 12); env(g, ts, 0.006, k < 1 ? 0.06 : 0.11, 0.3);
      pn.pan.value = s % 2 ? 0.35 : -0.35; o.connect(g); g.connect(pn); pn.connect(master); pn.connect(echo); o.start(ts); o.stop(ts + 0.4);
    }
    /* the bass */
    if (k >= 1) for (const [b, l] of [[0, 1.4], [2.5, 1.1]]) { const ts = t0 + b * beat, o = ac.createOscillator(), g = ac.createGain(), f = ac.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 380; o.type = 'triangle'; o.frequency.value = mtof(ROOT[k % 4] + 12); env(g, ts, 0.01, 0.34, l * 0.6, l * 0.3); o.connect(f); f.connect(g); g.connect(master); o.start(ts); o.stop(ts + l + 0.2); }
    /* the drums, from the second bar */
    if (k >= 1 && t0 < dur - 1.5) for (let b = 0; b < 4; b++) {
      const tb = t0 + b * beat;
      if (b === 0 || b === 2) { const o = ac.createOscillator(), g = ac.createGain(); o.frequency.setValueAtTime(140, tb); o.frequency.exponentialRampToValueAtTime(44, tb + 0.13); env(g, tb, 0.003, 0.85, 0.38); o.connect(g); g.connect(master); o.start(tb); o.stop(tb + 0.45); }
      if (k >= 2 && (b === 1 || b === 3)) { const n = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain(); n.buffer = noise; f.type = 'bandpass'; f.frequency.value = 1900; f.Q.value = 0.7; env(g, tb, 0.002, 0.32, 0.17); n.connect(f); f.connect(g); g.connect(master); g.connect(wet); n.start(tb, 0.2); n.stop(tb + 0.22); }
      for (const off of [0.5]) { const th = tb + off * beat, n = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain(); n.buffer = noise; f.type = 'highpass'; f.frequency.value = 7600; env(g, th, 0.001, 0.07, b === 3 ? 0.12 : 0.045); n.connect(f); f.connect(g); g.connect(master); n.start(th, 0.5); n.stop(th + 0.15); }
    }
  }
  /* a tune over bars 5 to 9 */
  const MEL = [[4, 0, 76, 1.5], [4, 1.5, 74, 0.5], [4, 2, 72, 2], [5, 0, 74, 1.5], [5, 1.5, 71, 0.5], [5, 2, 67, 2], [6, 0, 72, 1], [6, 1, 76, 1], [6, 2, 79, 2], [7, 0, 81, 1.5], [7, 1.5, 79, 0.5], [7, 2, 76, 2], [8, 0, 76, 1], [8, 1, 74, 1], [8, 2, 72, 2]];
  for (const [b, at, m, l] of MEL) {
    const ts = b * bar + at * beat, o = ac.createOscillator(), g = ac.createGain(), lfo = ac.createOscillator(), lg = ac.createGain();
    o.type = 'sine'; o.frequency.value = mtof(m); lfo.frequency.value = 5.2; lg.gain.value = 6; lfo.connect(lg); lg.connect(o.detune);
    env(g, ts, 0.04, 0.13, l * beat * 0.7, l * beat * 0.25); o.connect(g); g.connect(master); g.connect(echo); g.connect(wet);
    o.start(ts); lfo.start(ts); o.stop(ts + l * beat + 0.3); lfo.stop(ts + l * beat + 0.3);
  }
  const buf = await ac.startRendering();
  let pic = null; try { pic = await sampleCover(); } catch { pic = null; }
  const tags = { title: 'Night drive', artist: 'Harbor Lights', album: 'Coastline', year: '2026', track: '1/8', genre: 'Lo-Fi', comment: "Made in StellarVisor's preview", pic: pic && { mime: 'image/jpeg', data: pic, type: 3 } };
  const bytes = wav([buf.getChannelData(0), buf.getChannelData(1)], rate, tags, { sylt: LYRICS.map(([start, text]) => ({ start, text })) });
  return new Blob([bytes], { type: 'audio/wav' });
}
/* its cover: a night sky over the hills, a ringed planet, a lit train on the coast road */
async function sampleCover() {
  const S = 600, c = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(S, S) : Object.assign(document.createElement('canvas'), { width: S, height: S });
  const g = c.getContext('2d');
  const sky = g.createLinearGradient(0, 0, 0, S); sky.addColorStop(0, '#0A1030'); sky.addColorStop(0.55, '#3A2A6E'); sky.addColorStop(0.82, '#C45A7A'); sky.addColorStop(1, '#FF9A7A');
  g.fillStyle = sky; g.fillRect(0, 0, S, S);
  let s = 7; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 140; i++) { const y = rnd() * S * 0.62; g.globalAlpha = 0.3 + rnd() * 0.7 * (1 - y / (S * 0.7)); g.fillStyle = '#FFFFFF'; g.beginPath(); g.arc(rnd() * S, y, rnd() * 1.6 + 0.3, 0, 7); g.fill(); }
  g.globalAlpha = 1;
  const px = 380, py = 230, pr = 92;
  const pl = g.createLinearGradient(px - pr, py - pr, px + pr, py + pr); pl.addColorStop(0, '#FFE0D4'); pl.addColorStop(0.6, '#FF7A66'); pl.addColorStop(1, '#8E2E5A');
  g.save(); g.translate(px, py); g.rotate(-0.35); g.strokeStyle = 'rgba(158,214,255,.55)'; g.lineWidth = 7; g.beginPath(); g.ellipse(0, 0, pr * 1.75, pr * 0.42, 0, Math.PI, 2 * Math.PI); g.stroke(); g.restore();
  g.fillStyle = pl; g.beginPath(); g.arc(px, py, pr, 0, 7); g.fill();
  g.save(); g.translate(px, py); g.rotate(-0.35); g.strokeStyle = '#9ED6FF'; g.lineWidth = 7; g.beginPath(); g.ellipse(0, 0, pr * 1.75, pr * 0.42, 0, 0, Math.PI); g.stroke(); g.restore();
  g.fillStyle = '#1B1840'; g.beginPath(); g.moveTo(0, 470); for (let x = 0; x <= S; x += 30) g.lineTo(x, 455 - Math.sin(x / 70) * 22 - Math.sin(x / 23) * 6); g.lineTo(S, S); g.lineTo(0, S); g.fill();
  g.fillStyle = '#0E0C26'; g.fillRect(0, 512, S, 88);
  g.fillStyle = '#0E0C26'; for (let k = 0; k < 4; k++) { const x = 70 + k * 122; g.beginPath(); if (g.roundRect) g.roundRect(x, 470, 112, 44, 8); else g.rect(x, 470, 112, 44); g.fill(); }
  g.fillStyle = '#FFD27A'; for (let k = 0; k < 4; k++) for (let w = 0; w < 4; w++) { g.globalAlpha = 0.75 + ((k + w) % 3) * 0.08; g.fillRect(82 + k * 122 + w * 25, 480, 16, 13); }
  g.globalAlpha = 1;
  const blob = c.convertToBlob ? await c.convertToBlob({ type: 'image/jpeg', quality: 0.88 }) : await new Promise(r => c.toBlob(r, 'image/jpeg', 0.88));
  return new Uint8Array(await blob.arrayBuffer());
}

R.audio = { open, render, unmount, free, save, sample, playing, editable: true,
  /* pure, for tools/test.mjs */
  probe, id3, id3v1, vorbis, flac, ogg, mp4, riffInfo, frameInfo, id3build, id3v1build, mp3Retag, wavRetag, wav, infoChunk, riff, lyricsOf, genreOf, clock, chunked, urlFor };
})();
