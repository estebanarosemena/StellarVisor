/* StellarVisor · photos the webview can't draw by itself, shown in the Images viewer (R.photo): zoom, the editor (a copy
   saved as PNG, JPEG or WebP) and the privacy panel work on them as on any JPEG.

   - iPhone photos (HEIC, HEIF, HIF): decoded by Windows itself (src-tauri/src/photo.rs: WIC, with Microsoft's own HEIF
     Image Extensions and HEVC Video Extensions; no decoder ships with StellarVisor). The engine gives back a JPEG of
     the picture; the photo's EXIF and XMP, its rotation (irot) and mirroring (imir) are read here from the file, and
     the EXIF goes into the JPEG with the orientation that is still to be applied, so the webview turns it.
     When a codec is missing the viewer says which one and links to its Microsoft Store page; on Linux it says that
     HEIC isn't supported yet.
   - Camera RAW (.cr2, .cr3, .nef, .nrw, .arw, .srf, .sr2, .dng, .orf, .rw2, .raf, .pef, .srw, .x3f): the largest JPEG
     the camera put inside the file (TIFF IFDs and SubIFDs, CR3's ISO boxes and its first track, RAF's header,
     RW2's JpgFromRaw, else a careful scan for embedded JPEGs), with the photo's EXIF (camera, lens, exposure, date,
     place) written into it. It is the camera's own preview, not a developed RAW, and the viewer says so.

   app.js calls open() for these files instead of making a blob URL of their bytes, and decorate() after it draws the
   picture (the note on the picture, or the panel that says why a photo can't be shown). The parsers are pure
   functions, tested in tools/test.mjs on synthetic and damaged files. */
'use strict';
(() => {
const R = window.R = window.R || {};
const U8 = Uint8Array;
const t = (s, v) => (R.t ? R.t(s, v) : s);

const HEIF = new Set(['heic', 'heif', 'hif']);
const RAW = new Set(['cr2', 'cr3', 'nef', 'nrw', 'arw', 'srf', 'sr2', 'dng', 'orf', 'rw2', 'raf', 'pef', 'srw', 'x3f']);
const extOf = name => { const s = String(name).toLowerCase(), i = s.lastIndexOf('.'); return i >= 0 ? s.slice(i + 1) : ''; };
/* 'heic', 'raw' or null: whether this file goes through here */
/* Fujifilm's .hif has no icon in the theme: a picture's */
if (R.FILE_ICONS && !R.FILE_ICONS.ext.hif) R.FILE_ICONS.ext.hif = 'image';
const wants = name => { const e = extOf(name); return HEIF.has(e) ? 'heic' : RAW.has(e) ? 'raw' : null; };

/* ---------- bytes ---------- */
const be16 = (b, o) => (b[o] << 8) | b[o + 1];
const be32 = (b, o) => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
const le32 = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
const ascii = (b, o, n) => { let s = ''; for (let i = 0; i < n && o + i < b.length; i++) s += String.fromCharCode(b[o + i]); return s; };
const latin = new TextDecoder('latin1');
const cat = parts => { const n = parts.reduce((s, p) => s + p.length, 0), out = new U8(n); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; } return out; };

/* ---------- JPEG: is there a picture here the webview can draw, how large, and where it ends ---------- */
/* { w, h, sof, sos, exif } from the segments before the first scan, or null when it isn't a well-formed JPEG */
function jpegInfo(b, o, end = b.length) {
  if (o + 4 > end || b[o] !== 0xFF || b[o + 1] !== 0xD8 || b[o + 2] !== 0xFF) return null;
  let p = o + 2, sof = 0, w = 0, h = 0, n = 0, tables = 0, exif = false;
  while (p + 4 <= end && n++ < 400) {
    if (b[p] !== 0xFF) return null;
    const m = b[p + 1];
    if (m === 0xFF) { p++; continue; }
    if (m === 0x01 || (m >= 0xD0 && m <= 0xD7)) { p += 2; continue; }
    if (m === 0xD8 || m === 0xD9 || m === 0x00) return null;
    const len = be16(b, p + 2); if (len < 2 || p + 2 + len > end) return null;
    if (m >= 0xC0 && m <= 0xCF && m !== 0xC4 && m !== 0xC8 && m !== 0xCC) { if (len < 8) return null; sof = m; h = be16(b, p + 5); w = be16(b, p + 7); }
    else if (m === 0xC4 || m === 0xDB) tables++;
    else if (m === 0xE1 && ascii(b, p + 4, 4) === 'Exif') exif = true;
    else if (m === 0xDA) return sof && tables ? { w, h, sof, sos: p, exif } : null;
    p += 2 + len;
  }
  return null;
}
/* the webview draws baseline and progressive JPEGs; a lossless one (SOF3, a CR2's or DNG's raw data) it can't */
const drawable = j => !!j && (j.sof === 0xC0 || j.sof === 0xC1 || j.sof === 0xC2) && j.w >= 16 && j.h >= 16;
/* where the JPEG that starts a scan at `sos` ends (just past its EOI), or 0 */
function jpegEnd(b, sos, end = b.length) {
  let i = sos;
  while (i + 1 < end) {
    i = b.indexOf(0xFF, i); if (i < 0 || i + 1 >= end) return 0;
    const m = b[i + 1];
    if (m === 0xD9) return i + 2;
    if (m === 0x00 || m === 0xFF || (m >= 0xD0 && m <= 0xD7) || m === 0x01) { i += m === 0xFF ? 1 : 2; continue; }
    /* a segment between scans (progressive JPEGs): its length, then on */
    if (i + 4 > end) return 0;
    i += 2 + be16(b, i + 2);
  }
  return 0;
}

/* ---------- TIFF: the IFDs of a camera's file (also Olympus' "IIRO", Panasonic's 0x55 and Sony's old magic) ---------- */
const SIZE = [0, 1, 1, 2, 4, 8, 1, 1, 2, 4, 8, 4, 8, 4];
function tiff(b, base, end = b.length) {
  if (base < 0 || base + 8 > end) return null;
  const le = b[base] === 0x49 && b[base + 1] === 0x49;
  if (!le && !(b[base] === 0x4D && b[base + 1] === 0x4D)) return null;
  const u16 = o => (le ? b[o] | (b[o + 1] << 8) : (b[o] << 8) | b[o + 1]);
  const u32 = o => (le ? (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) : ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3])) >>> 0;
  const magic = u16(base + 2); if (![42, 0x4F52, 0x5352, 0x55].includes(magic)) return null;
  const read = new Map();
  /* an IFD at `off` (from the TIFF's start): its entries by tag, each { type, count, off, len }, and the next IFD (read
     once, then remembered) */
  const ifd = off => {
    const o = base + off;
    if (!off || o + 2 > end) return null;
    if (read.has(o)) return read.get(o);
    read.set(o, null);
    const n = u16(o); if (!n || n > 1000) return null;
    const tags = new Map();
    for (let i = 0; i < n; i++) {
      const e = o + 2 + i * 12; if (e + 12 > end) break;
      const type = u16(e + 2), count = u32(e + 4), sz = SIZE[type] || 0, total = sz * count;
      if (!sz || total > 1 << 26) continue;
      const vo = total <= 4 ? e + 8 : base + u32(e + 8);
      if (vo < 0 || vo + total > end) continue;
      tags.set(u16(e), { type, count, off: vo, len: total });
    }
    const np = o + 2 + n * 12, d = { tags, next: np + 4 <= end ? u32(np) : 0 };
    read.set(o, d);
    return d;
  };
  const num = (e, i = 0) => {
    if (!e || i >= e.count) return undefined;
    const p = e.off + i * SIZE[e.type];
    switch (e.type) {
      case 1: case 6: case 7: return b[p];
      case 3: return u16(p);
      case 8: { const v = u16(p); return v > 32767 ? v - 65536 : v; }
      case 4: case 13: return u32(p);
      case 9: return u32(p) | 0;
      case 5: { const d = u32(p + 4); return d ? u32(p) / d : 0; }
      case 10: { const d = u32(p + 4) | 0; return d ? (u32(p) | 0) / d : 0; }
    }
    return undefined;
  };
  const nums = e => { const out = []; if (e) for (let i = 0; i < Math.min(e.count, 4096); i++) out.push(num(e, i)); return out; };
  const str = e => (e && e.type === 2 ? latin.decode(b.subarray(e.off, e.off + e.len)).replace(/\0[\s\S]*$/, '').trim() : '');
  return { b, le, base, magic, u16, u32, ifd, num, nums, str, first: u32(base + 4) };
}
/* every IFD of the file: IFD0 and its chain, SubIFDs (0x14A) and the Exif IFD, at most 64 */
function allIfds(T) {
  const out = [], queue = [T.first], seen = new Set();
  while (queue.length && out.length < 64) {
    const off = queue.shift(); if (seen.has(off)) continue; seen.add(off);   /* a chain that loops is read once */
    const d = T.ifd(off); if (!d) continue;
    out.push(d);
    if (d.next) queue.push(d.next);
    const sub = d.tags.get(0x014A); if (sub) for (const v of T.nums(sub)) if (v) queue.push(v);
    const ex = d.tags.get(0x8769); if (ex) queue.push(T.num(ex));
  }
  return out;
}

/* ---------- EXIF for the preview: the tags that say what the photo is, copied as they are ----------
   (to R.exif.writeTiff's entries: a string for ASCII, numbers, [num, den] pairs for rationals, bytes for the rest) */
const KEEP = {
  ifd0: [0x010E, 0x010F, 0x0110, 0x0112, 0x0131, 0x0132, 0x013B, 0x8298],
  exif: [0x829A, 0x829D, 0x8822, 0x8827, 0x9003, 0x9004, 0x9010, 0x9011, 0x9012, 0x9204, 0x9207, 0x9209, 0x920A, 0x9286, 0xA405, 0xA420, 0xA430, 0xA431, 0xA432, 0xA433, 0xA434, 0xA435],
};
function entries(T, d, keep) {
  const out = []; if (!d) return out;
  for (const [tag, e] of d.tags) {
    if (keep && !keep.includes(tag)) continue;
    const b = T.b;
    if (e.type === 2) { const s = T.str(e); if (s) out.push([tag, 2, s]); }
    else if (e.type === 1 || e.type === 7) out.push([tag, e.type, b.slice(e.off, e.off + e.len)]);
    else if (e.type === 3 || e.type === 4 || e.type === 9) { const v = T.nums(e); out.push([tag, e.type, v.length === 1 ? v[0] : v]); }
    else if (e.type === 5 || e.type === 10) {
      const pairs = []; for (let i = 0; i < Math.min(e.count, 64); i++) { const p = e.off + i * 8; let a = T.u32(p), c = T.u32(p + 4); if (e.type === 10) { a |= 0; c |= 0; } pairs.push([a, c]); }
      out.push([tag, e.type, pairs]);
    }
  }
  return out;
}
/* { ifd0, exif, gps } entries from TIFF readers: ifd0 from `main`, the Exif and GPS IFDs it points to (or given apart,
   as CR3 keeps them in boxes of their own) */
function exifSpec(main, exifT, gpsT) {
  const spec = { ifd0: [], exif: [], gps: [] };
  const d0 = main && main.ifd(main.first);
  if (d0) {
    spec.ifd0 = entries(main, d0, KEEP.ifd0);
    const ex = d0.tags.get(0x8769), gp = d0.tags.get(0x8825);
    if (ex && !exifT) spec.exif = entries(main, main.ifd(main.num(ex)), KEEP.exif);
    if (gp && !gpsT) spec.gps = entries(main, main.ifd(main.num(gp)));
  }
  if (exifT) spec.exif = entries(exifT, exifT.ifd(exifT.first), KEEP.exif);
  if (gpsT) spec.gps = entries(gpsT, gpsT.ifd(gpsT.first));
  return spec;
}
const specValue = (spec, tag) => { for (const k of ['ifd0', 'exif']) { const e = spec[k].find(x => x[0] === tag); if (e) return e[2]; } return undefined; };
const setOrientation = (spec, o) => { spec.ifd0 = spec.ifd0.filter(e => e[0] !== 0x0112); if (o && o !== 1) spec.ifd0.push([0x0112, 3, o]); };

/* an APP1 segment (EXIF, from a TIFF; or XMP) put right after the JPEG's SOI and JFIF */
function withSegments(jpeg, tiffBytes, xmp) {
  const segs = [];
  if (tiffBytes && tiffBytes.length && tiffBytes.length + 8 <= 65533) {
    const n = tiffBytes.length + 8, s = new U8(n + 2); s.set([0xFF, 0xE1, n >> 8, n & 255, 0x45, 0x78, 0x69, 0x66, 0, 0]); s.set(tiffBytes, 10); segs.push(s);
  }
  if (xmp) {
    const head = new TextEncoder().encode('http://ns.adobe.com/xap/1.0/\0'), body = new TextEncoder().encode(xmp), n = head.length + body.length + 2;
    if (n <= 65533) { const s = new U8(n + 2); s.set([0xFF, 0xE1, n >> 8, n & 255]); s.set(head, 4); s.set(body, 4 + head.length); segs.push(s); }
  }
  if (!segs.length) return jpeg;
  const at = jpeg[2] === 0xFF && jpeg[3] === 0xE0 ? 4 + be16(jpeg, 4) : 2;
  return cat([jpeg.subarray(0, at), ...segs, jpeg.subarray(at)]);
}
const writeSpec = spec => (R.exif && R.exif.writeTiff && (spec.ifd0.length || spec.exif.length || spec.gps.length) ? R.exif.writeTiff(spec) : null);

/* ---------- ISO boxes (HEIF, CR3) ---------- */
function boxes(b, o, end) {
  const out = [];
  while (o + 8 <= end && out.length < 4096) {
    let size = be32(b, o), h = 8; const type = ascii(b, o + 4, 4);
    if (size === 1) { if (o + 16 > end) break; size = be32(b, o + 8) * 4294967296 + be32(b, o + 12); h = 16; } else if (size === 0) size = end - o;
    if (size < h || o + size > end) break;
    out.push({ type, o, d: o + h, end: o + size }); o += size;
  }
  return out;
}
const child = (b, box, type, skip = 0) => box ? boxes(b, box.d + skip, box.end).find(x => x.type === type) || null : null;

/* ---------- camera RAW: the largest preview inside, and the photo's EXIF ---------- */
/* each candidate: { off, len } of a JPEG (or { rgb } an uncompressed 8-bit RGB preview, a DNG's last resort) */
function rawCandidates(b, fmt) {
  const found = [], rgb = [], exif = { main: null, exifT: null, gpsT: null };
  const add = (off, len) => { if (off > 0 && len > 0 && off + len <= b.length) found.push({ off, len }); };
  if (fmt === 'raf') {
    /* Fujifilm: "FUJIFILMCCD-RAW ", the JPEG's offset and length at 84 and 88 (big-endian); its own EXIF inside */
    add(be32(b, 84), be32(b, 88));
  } else if (fmt === 'cr3') {
    const top = boxes(b, 0, b.length), moov = top.find(x => x.type === 'moov');
    /* Canon's metadata: CMT1 (IFD0), CMT2 (Exif), CMT4 (GPS), each a TIFF of its own, in moov's uuid box */
    for (const u of boxes(b, moov ? moov.d : 0, moov ? moov.end : 0)) {
      if (u.type !== 'uuid') continue;
      for (const c of boxes(b, u.d + 16, u.end)) {
        const T = /^CMT[124]$/.test(c.type) ? tiff(b, c.d, c.end) : null; if (!T) continue;
        if (c.type === 'CMT1') exif.main = T; else if (c.type === 'CMT2') exif.exifT = T; else exif.gpsT = T;
      }
    }
    /* the full-size JPEG: the first track's sample (its offset in stco/co64, its size in stsz) */
    for (const trak of boxes(b, moov ? moov.d : 0, moov ? moov.end : 0).filter(x => x.type === 'trak')) {
      const stbl = child(b, child(b, child(b, trak, 'mdia'), 'minf'), 'stbl'); if (!stbl) continue;
      const sz = child(b, stbl, 'stsz'), co = child(b, stbl, 'co64') || child(b, stbl, 'stco'); if (!sz || !co) continue;
      const size = be32(b, sz.d + 4) || be32(b, sz.d + 12), off = co.type === 'co64' ? be32(b, co.d + 8) * 4294967296 + be32(b, co.d + 12) : be32(b, co.d + 8);
      add(off, size);
    }
    /* PRVW (1620 × 1080) in the uuid box at the top */
    for (const u of top.filter(x => x.type === 'uuid')) for (const c of boxes(b, u.d + 16 + 8, u.end)) if (c.type === 'PRVW') { const s = be32(b, c.d + 12); add(c.d + 16, s); }
  } else {
    const T = tiff(b, 0);
    if (T) {
      exif.main = T;
      for (const d of allIfds(T)) {
        const g = tag => d.tags.get(tag), n = tag => T.num(g(tag));
        if (g(0x0201) && g(0x0202)) add(n(0x0201), n(0x0202));
        if (g(0x002E)) add(g(0x002E).off, g(0x002E).len);                   /* Panasonic's JpgFromRaw */
        const comp = n(0x0103), so = g(0x0111), sc = g(0x0117);
        if (so && sc && so.count === 1 && (comp === 6 || comp === 7 || comp === 99)) add(n(0x0111), n(0x0117));
        /* an uncompressed RGB picture of 8 bits per channel, in strips */
        if (so && sc && comp === 1 && n(0x0106) === 2 && n(0x0115) === 3 && (n(0x011C) || 1) === 1 && T.nums(g(0x0102)).every(v => v === 8)) {
          const w = n(0x0100), h = n(0x0101), offs = T.nums(so), lens = T.nums(sc);
          if (w > 0 && h > 0 && w * h <= 64e6) rgb.push({ w, h, offs, lens });
        }
      }
    }
  }
  return { found, rgb, exif };
}
/* every JPEG the file holds, found by its markers (Olympus, Pentax, Samsung and Sigma keep theirs in maker notes or
   sections of their own); at most `max`, each checked to be a whole, well-formed JPEG.
   The work is bounded: a file made of starts whose scans never end (each one walked to the end of the file) or of long
   chains of tiny segments would otherwise take minutes or hours; a real RAW has a handful of starts. */
function scanJpegs(b, max = 16) {
  const out = []; let i = 0, starts = 0, budget = 3 * b.length + 1048576;
  while (out.length < max && starts < 16384 && budget > 0) {
    i = b.indexOf(0xFF, i); if (i < 0 || i + 4 > b.length) break;
    if (b[i + 1] === 0xD8 && b[i + 2] === 0xFF) {
      starts++;
      const j = jpegInfo(b, i);
      if (drawable(j)) {
        const e = jpegEnd(b, j.sos); budget -= (e || b.length) - j.sos;
        if (e) { out.push({ off: i, len: e - i }); i = e; continue; }
      }
    }
    i++;
  }
  return out;
}
const RAW_FMT = b => {
  if (ascii(b, 0, 16) === 'FUJIFILMCCD-RAW ') return 'raf';
  if (ascii(b, 4, 8) === 'ftypcrx ') return 'cr3';
  if (ascii(b, 0, 4) === 'FOVb') return 'x3f';
  return 'tiff';
};
/* { jpeg, w, h, exif: spec | null, make, model, orientation, from } or throws 'no_preview' / 'bad_raw' */
function raw(input) {
  const b = input instanceof U8 ? input : new U8(input);
  if (b.length < 64) throw new Error('bad_raw');
  const fmt = RAW_FMT(b);
  const { found, rgb, exif } = rawCandidates(b, fmt);
  if (fmt === 'tiff' && !exif.main) throw new Error('bad_raw');
  let best = null;
  const consider = c => {
    const j = jpegInfo(b, c.off, Math.min(b.length, c.off + c.len)); if (!drawable(j)) return;
    if (!best || j.w * j.h > best.w * best.h || (j.w * j.h === best.w * best.h && c.len > best.len)) best = { off: c.off, len: c.len, w: j.w, h: j.h, exif: j.exif };
  };
  found.forEach(consider);
  /* not found in the structure, or only a small one: the markers */
  if (!best || best.w < 1200 || fmt === 'x3f') scanJpegs(b).forEach(consider);
  const spec = exif.main || exif.exifT ? exifSpec(exif.main, exif.exifT, exif.gpsT) : null;
  const orientation = spec ? (+specValue(spec, 0x0112) || 1) : 1;
  const meta = { exif: spec, make: spec ? specValue(spec, 0x010F) || '' : '', model: spec ? specValue(spec, 0x0110) || '' : '', orientation, from: fmt };
  if (best) return Object.assign(meta, { jpeg: b.slice(best.off, best.off + best.len), w: best.w, h: best.h, ownExif: best.exif });
  /* a DNG with no JPEG at all: its uncompressed preview, painted later (rgbToJpeg) */
  const r = rgb.sort((x, y) => y.w * y.h - x.w * x.h)[0];
  if (r) {
    const px = new U8(r.w * r.h * 3); let o = 0;
    for (let i = 0; i < r.offs.length && o < px.length; i++) { const n = Math.min(r.lens[i] || 0, px.length - o, b.length - r.offs[i]); if (n <= 0) continue; px.set(b.subarray(r.offs[i], r.offs[i] + n), o); o += n; }
    if (o >= px.length * .9) return Object.assign(meta, { rgb: px, w: r.w, h: r.h });
  }
  throw new Error('no_preview');
}

/* ---------- HEIF: the primary picture's size, rotation and mirroring, its EXIF and XMP ---------- */
function heif(input) {
  const b = input instanceof U8 ? input : new U8(input);
  const out = { brand: '', w: 0, h: 0, rot: 0, mirror: -1, exif: null, xmp: '' };
  const top = boxes(b, 0, b.length), ftyp = top.find(x => x.type === 'ftyp');
  if (!ftyp) throw new Error('bad_heif');
  out.brand = ascii(b, ftyp.d, 4);
  const meta = top.find(x => x.type === 'meta'); if (!meta) return out;
  const kids = boxes(b, meta.d + 4, meta.end), get = ty => kids.find(x => x.type === ty);
  const pitm = get('pitm'), primary = pitm ? (b[pitm.d] === 0 ? be16(b, pitm.d + 4) : be32(b, pitm.d + 4)) : 0;
  /* the properties (ipco, 1-based) and which belong to the primary item (ipma) */
  const iprp = get('iprp'), ipco = child(b, iprp, 'ipco'), ipma = child(b, iprp, 'ipma');
  if (ipco && ipma) {
    const props = boxes(b, ipco.d, ipco.end), v = b[ipma.d], flags = b[ipma.d + 3];
    let p = ipma.d + 4; const n = be32(b, p); p += 4;
    for (let i = 0; i < n && p < ipma.end; i++) {
      const id = v < 1 ? be16(b, p) : be32(b, p); p += v < 1 ? 2 : 4;
      const cnt = b[p++];
      for (let k = 0; k < cnt && p < ipma.end; k++) {
        const idx = flags & 1 ? be16(b, p) & 0x7FFF : b[p] & 0x7F; p += flags & 1 ? 2 : 1;
        const pr = props[idx - 1]; if (id !== primary || !pr) continue;
        if (pr.type === 'ispe') { out.w = be32(b, pr.d + 4); out.h = be32(b, pr.d + 8); }
        else if (pr.type === 'irot') out.rot = (b[pr.d] & 3) * 90;
        else if (pr.type === 'imir') out.mirror = b[pr.d] & 1;
      }
    }
  }
  /* the Exif and XMP items: their types (iinf) and where their bytes are (iloc; in the file, or in idat) */
  const iinf = get('iinf'), iloc = get('iloc'), idat = get('idat');
  if (!iinf || !iloc) return out;
  const items = new Map();
  for (const e of boxes(b, iinf.d + 4 + (b[iinf.d] === 0 ? 2 : 4), iinf.end)) {
    if (e.type !== 'infe' || b[e.d] < 2) continue;
    let p = e.d + 4; const id = b[e.d] === 2 ? be16(b, p) : be32(b, p); p += (b[e.d] === 2 ? 2 : 4) + 2;
    const type = ascii(b, p, 4); p += 4;
    const z = b.indexOf(0, p); if (z < 0 || z >= e.end) continue;
    let ct = ''; if (type === 'mime') { const z2 = b.indexOf(0, z + 1); ct = latin.decode(b.subarray(z + 1, z2 < 0 || z2 > e.end ? e.end : z2)); }
    items.set(id, { type, ct });
  }
  const lv = b[iloc.d]; let p = iloc.d + 4;
  const os = b[p] >> 4, ls = b[p] & 15, bs = b[p + 1] >> 4, is = lv >= 1 ? b[p + 1] & 15 : 0; p += 2;
  const num = k => { let x = 0; for (let i = 0; i < k; i++) x = x * 256 + b[p + i]; p += k; return x; };
  const count = lv < 2 ? num(2) : num(4);
  for (let i = 0; i < count && p < iloc.end; i++) {
    const id = lv < 2 ? num(2) : num(4); let method = 0;
    if (lv >= 1) method = num(2) & 15;
    num(2); const base = num(bs), n = num(2), ext = [];
    /* only the first extent is used: the others are stepped over at once (thousands of empty extents, whose fields take
       no bytes, would otherwise keep the reader busy for minutes) */
    if (n) { if (lv >= 1 && is) num(is); const off = num(os), len = num(ls); ext.push([base + off, len]); p += (n - 1) * ((lv >= 1 ? is : 0) + os + ls); }
    const it = items.get(id); if (!it || !ext.length || method > 1) continue;
    const start = method === 1 ? (idat ? idat.d : -1) : 0; if (start < 0) continue;
    const [off0, len] = ext[0], off = start + off0; if (!(off + len <= b.length) || len < 8) continue;   /* (NaN: the box ends inside an item) */
    if (it.type === 'Exif') { const skip = be32(b, off); if (off + 4 + skip < off + len) out.exif = b.slice(off + 4 + skip, off + len); }
    else if (it.type === 'mime' && /rdf\+xml|xmp/i.test(it.ct)) out.xmp = new TextDecoder().decode(b.subarray(off, off + len));
  }
  return out;
}

/* ---------- orientation: HEIF's rotation (anticlockwise) then mirroring, as one EXIF orientation ---------- */
/* 2 × 2 matrices on (x right, y down): [a, b, c, d] maps (x, y) to (a x + b y, c x + d y) */
const mm = (A, B) => [A[0] * B[0] + A[1] * B[2], A[0] * B[1] + A[1] * B[3], A[2] * B[0] + A[3] * B[2], A[2] * B[1] + A[3] * B[3]];
const I = [1, 0, 0, 1], R90 = [0, -1, 1, 0], R180 = [-1, 0, 0, -1], R270 = [0, 1, -1, 0], FH = [-1, 0, 0, 1], FV = [1, 0, 0, -1];
const EXIF_M = { 1: I, 2: FH, 3: R180, 4: FV, 5: mm(R270, FH), 6: R90, 7: mm(R90, FH), 8: R270 };
function orientOf(rot, mirror) {
  const r = { 0: I, 90: R270, 180: R180, 270: R90 }[rot] || I;
  const m = mirror === 0 ? mm(FH, r) : mirror === 1 ? mm(FV, r) : r;
  for (const [k, M] of Object.entries(EXIF_M)) if (M.every((x, i) => x === m[i])) return +k;
  return 1;
}
const swaps = o => o >= 5;
/* does this PC's decoder turn the picture by itself? Learnt from a photo whose turn changes its shape (90° or 270°) */
const learnt = () => { try { return localStorage.getItem('sr.heifTurns'); } catch { return null; } };
const learn = v => { try { localStorage.setItem('sr.heifTurns', v ? '1' : '0'); } catch { /* not kept */ } };
/* the orientation still to apply to what the decoder gave (w × h), for a file stored W × H with orientation o */
function residual(o, W, H, w, h) {
  if (o === 1) return 1;
  if (swaps(o) && W && H && W !== H) {
    if (w === H && h === W) { learn(true); return 1; }
    if (w === W && h === H) { learn(false); return o; }
    return (w > h) !== (W > H) ? 1 : o;
  }
  return learnt() === '1' ? 1 : o;
}
/* the EXIF orientation in a TIFF (IFD0, tag 0x112), changed in place; false if it has none */
function patchOrientation(tb, o) {
  const T = tiff(tb, 0); if (!T) return false;
  const d = T.ifd(T.first), e = d && d.tags.get(0x0112); if (!e || e.type !== 3) return false;
  if (T.le) { tb[e.off] = o & 255; tb[e.off + 1] = o >> 8; } else { tb[e.off] = o >> 8; tb[e.off + 1] = o & 255; }
  return true;
}

/* ---------- opening: a blob URL of a JPEG the webview draws, and what to say about it ---------- */
const info = new Map();   /* url -> { kind, note, problem, w, h, camera } (decorate() reads it) */
/* the app revokes a photo's URL when it closes, and never tells this file: the oldest notes go once there are many */
const remember = (url, o) => { info.set(url, o); if (info.size > 200) info.delete(info.keys().next().value); return url; };
const native = () => (window.__TAURI__ && window.__TAURI__.core ? window.__TAURI__.core.invoke : null);
const failed = (kind, problem, detail) => remember(URL.createObjectURL(new Blob([], { type: 'image/jpeg' })), { kind, problem, detail });
const done = (kind, bytes, extra) => remember(URL.createObjectURL(new Blob([bytes], { type: 'image/jpeg' })), Object.assign({ kind }, extra));

async function openHeic(b) {
  const invoke = native();
  if (!invoke) return failed('heic', 'preview');
  let h = null; try { h = heif(b); } catch { h = null; }
  let res;
  try { res = new U8(await invoke('photo_decode', b)); }
  catch (e) { const m = String((e && e.message) || e); return failed('heic', /^no_heif/.test(m) ? 'no_heif' : /^no_codec/.test(m) ? 'no_codec' : m === 'unsupported' ? 'linux' : m === 'too_big' ? 'too_big' : m === 'too_wide' ? 'too_wide' : 'decode', m); }
  if (res.length < 20 || ascii(res, 0, 4) !== 'SVPH') return failed('heic', 'decode', 'bad_answer');
  const w = le32(res, 4), hh = le32(res, 8);
  let jpeg = res.subarray(16);
  /* AVIF in a .heif file, or a HEIC without the boxes: nothing to turn */
  const o = h ? orientOf(h.rot, h.mirror) : 1, rest = h ? residual(o, h.w, h.h, w, hh) : 1;
  let tb = h && h.exif ? h.exif.slice() : null;
  if (tb && !patchOrientation(tb, rest)) {
    /* an EXIF without the tag: written again with it (only the tags that say something) */
    const T = tiff(tb, 0); if (T) { const spec = exifSpec(T); setOrientation(spec, rest); tb = writeSpec(spec); } else tb = null;
  }
  if (!tb && rest !== 1 && R.exif && R.exif.writeTiff) tb = R.exif.writeTiff({ ifd0: [[0x0112, 3, rest]] });
  jpeg = withSegments(jpeg, tb, h && h.xmp);
  const sideways = rest >= 5;
  return done('heic', jpeg, { w: sideways ? hh : w, h: sideways ? w : hh });
}

/* an uncompressed preview (w × h × RGB) as a JPEG, through a canvas */
async function rgbToJpeg(px, w, h) {
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
  const c = cv.getContext('2d'), id = c.createImageData(w, h), d = id.data;
  for (let i = 0, j = 0; i < px.length; i += 3, j += 4) { d[j] = px[i]; d[j + 1] = px[i + 1]; d[j + 2] = px[i + 2]; d[j + 3] = 255; }
  c.putImageData(id, 0, 0);
  const blob = await new Promise(ok => cv.toBlob(ok, 'image/jpeg', .95));
  cv.width = cv.height = 0;   /* up to 256 MB of pixels, let go now */
  if (!blob) throw new Error('encode');
  return new U8(await blob.arrayBuffer());
}
async function openRaw(b) {
  let r;
  try { r = raw(b); } catch (e) { return failed('raw', String((e && e.message) || e) === 'no_preview' ? 'no_preview' : 'bad_raw'); }
  let jpeg = r.jpeg;
  if (!jpeg) { try { jpeg = await rgbToJpeg(r.rgb, r.w, r.h); } catch { return failed('raw', 'draw'); } }   /* a canvas this PC can't make */
  /* the camera's own EXIF if its preview has one (Fujifilm's does), else the RAW's, with its orientation */
  if (!r.ownExif && r.exif) jpeg = withSegments(jpeg, writeSpec(r.exif));
  /* "NIKON Z 6_2" rather than "NIKON CORPORATION NIKON Z 6_2"; "SONY ILCE-7M3" when the model doesn't name the maker */
  const camera = r.model && r.make && r.model.toLowerCase().startsWith(r.make.toLowerCase().split(' ')[0]) ? r.model : [r.make, r.model].filter(Boolean).join(' ');
  return done('raw', jpeg, { w: r.w, h: r.h, camera, from: r.from });
}
/* the blob URL the Images viewer shows for these files (never throws: a photo that can't be shown says why) */
async function open(bytes, name) {
  const b = bytes instanceof U8 ? bytes : new U8(bytes instanceof ArrayBuffer ? bytes : await new Response(bytes).arrayBuffer());
  return wants(name) === 'heic' ? openHeic(b) : openRaw(b);
}

/* ---------- on the sheet: the note on a RAW's preview, the panel for a photo that can't be shown ---------- */
const STORE = { heif: 'https://apps.microsoft.com/detail/9pmmsr1cgpwg', hevc: 'https://apps.microsoft.com/detail/9nmzlz57r3t7' };
function problemHTML(p) {
  const esc = R.esc, link = (k, label) => `<button class="btn ${k === 'heif' && p.problem === 'no_heif' || k === 'hevc' && p.problem === 'no_codec' ? 'pri' : 'sec'} sm" data-ph-url="${STORE[k]}">${esc(label)}</button>`;
  const T = {
    no_heif: [t('This photo needs HEIF Image Extensions'), t("Windows opens iPhone photos (HEIC) with Microsoft's free HEIF Image Extensions, which aren't on this PC. Install them from the Microsoft Store and open the photo again. Most iPhone photos also need HEVC Video Extensions."), true],
    no_codec: [t("Windows couldn't decode this photo"), t('Most iPhone photos (HEIC) also need HEVC Video Extensions from the Microsoft Store. Install them and open the photo again. If they are already installed, the file may be damaged.'), true],
    linux: [t("HEIC photos aren't supported on Linux yet"), t("StellarVisor opens iPhone photos on Windows, with Windows' own decoder. On Linux, convert the photo to JPEG with another app for now.")],
    preview: [t('iPhone photos open in the app'), t("In StellarVisor on Windows, HEIC photos are decoded by Windows itself. This preview in the browser can't decode them.")],
    too_big: [t('This photo is too large'), t('StellarVisor shows photos of up to 300 megapixels.')],
    too_wide: [t('This photo is too large'), t('StellarVisor shows photos of up to {n} pixels on each side.', { n: R.num ? R.num(65535) : '65535' })],
    decode: [t("Windows couldn't decode this photo"), t('The file may be damaged, or made in a way Windows can\'t read.')],
    no_preview: [t('This RAW file has no preview inside'), t("StellarVisor shows the JPEG preview a camera puts inside its RAW files, and this one has none. Developing the RAW itself needs a photo editor.")],
    bad_raw: [t("Couldn't read this RAW file"), t('It may be damaged, or from a camera StellarVisor doesn\'t know yet.')],
  }[p.problem] || [t("Couldn't show the image"), t("It may be damaged, or in a format this PC can't draw.")];
  return `<div class="empty es ph-problem" role="status"><span class="ph-ic">${R.ic ? R.ic('img') : ''}</span><b>${esc(T[0])}</b><p>${esc(T[1])}</p>${T[2] ? `<div class="ph-links">${link('heif', t('HEIF Image Extensions'))}${link('hevc', t('HEVC Video Extensions'))}</div>` : ''}${p.detail && p.problem === 'decode' ? `<small>${esc(p.detail)}</small>` : ''}</div>`;
}
function decorate(d, body) {
  const p = d && d.url && info.get(d.url), box = body && body.querySelector('.imgv');
  if (!box) return false;
  const kind = p ? p.kind : wants(d.name);
  if (!kind) return false;
  if (p && p.problem) {
    box.className = 'imgv iv bad'; box.innerHTML = problemHTML(p);
    box.querySelectorAll('[data-ph-url]').forEach(btn => btn.addEventListener('click', () => {
      const u = btn.dataset.phUrl; if (R.native) R.native.openUrl(u).catch(() => {}); else window.open(u, '_blank', 'noopener');
    }));
    return true;
  }
  if (kind !== 'raw') return false;
  /* a RAW: the camera's preview, said on the picture (with what it is in the tooltip; reached with Tab, the same words
     show over it and are read as its description) */
  const note = document.createElement('div'), why = t("This is the JPEG the camera saved inside the RAW file, not a development of the RAW data. Colors, sharpness and size are the camera's own.");
  note.className = 'ph-note'; note.setAttribute('role', 'note'); note.tabIndex = 0;
  note.title = why; note.setAttribute('aria-describedby', 'ph-why');
  note.innerHTML = `${R.ic ? R.ic('camera') : ''}<span>${R.esc(t("Camera's preview, not a developed RAW"))}</span>${p && p.camera ? `<i>${R.esc(p.camera)}</i>` : ''}<small class="ph-why" id="ph-why" role="tooltip">${R.esc(why)}</small>`;
  box.appendChild(note);
  return false;
}

R.photo = { wants, open, decorate, raw, heif, jpegInfo, jpegEnd, scanJpegs, tiff, orientOf, residual, patchOrientation, withSegments, exts: { heif: [...HEIF], raw: [...RAW] } };
})();
