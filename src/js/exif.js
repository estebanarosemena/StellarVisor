/* StellarVisor · what a photo says about you (R.exif): a reader of the metadata a picture carries and a cleaner that
   takes it all out without touching a single pixel. No library and no network: everything is read here, byte by byte.

   Read: JPEG (APP1 Exif and XMP, APP13 Photoshop with IPTC, COM, the JFIF and EXIF thumbnails, data after the end of
   the picture), TIFF IFDs (IFD0, Exif, GPS, Interop, IFD1), PNG (eXIf, tEXt, zTXt, iTXt with XMP or ImageMagick's raw
   EXIF, tIME), WebP (EXIF and XMP chunks) and HEIC/AVIF (the Exif and XMP items of the ISO box structure).

   Clean: a new file with every piece of metadata removed and the picture's own bytes copied as they are:
   - JPEG: the segments before the first scan keep only the tables (DQT, DHT, SOF, DRI...), JFIF (without a thumbnail),
     the colour profile (APP2 ICC_PROFILE) and Adobe's colour transform (APP14, which CMYK pictures need to look right);
     from the first SOS to EOI the bytes are copied untouched; whatever follows EOI (a second picture, a video) goes.
   - PNG: the critical chunks, colour (iCCP, sRGB, gAMA, cHRM, cICP, sBIT, HDR) and animation (acTL, fcTL, fdAT)
     stay; text, eXIf, tIME and private chunks go.
   - WebP: the EXIF and XMP chunks (and unknown ones) go; VP8X's flags and the RIFF size are fixed.
   Orientation: a camera often stores the picture sideways and says "turn it" in EXIF. Dropping that would turn the
   photo. Turning the pixels instead would mean decoding and encoding the picture again (JPEG loses quality, and the
   bytes are no longer the original ones). So the clean copy keeps a minimal EXIF (36 bytes in all) that holds the
   Orientation tag only, and only when the photo needs it (a value other than 1); it says nothing about you. */
'use strict';
(() => {
const R = window.R = window.R || {};
const U8 = Uint8Array;
const utf8 = new TextDecoder('utf-8', { fatal: true }), latin = new TextDecoder('latin1');
const text = b => { try { return utf8.decode(b); } catch { return latin.decode(b); } };
/* the zeros at the end cut off by a loop: /\u0000+$/ is tried from every zero of a long run (80 000 zeros followed by
   one letter took 18 s) */
const trimNul = s => { let e = s.length; while (e && s.charCodeAt(e - 1) === 0) e--; return e === s.length ? s : s.slice(0, e); };
const clean = s => trimNul(String(s)).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim();
const ascii = (b, o, n) => String.fromCharCode(...b.subarray(o, o + n));
const be16 = (b, o) => (b[o] << 8) | b[o + 1];
const be32 = (b, o) => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
const le32 = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
const cat = parts => { const n = parts.reduce((s, p) => s + p.length, 0), out = new U8(n); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; } return out; };
const same = (a, b) => { if (a.length !== b.length) return false; for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false; return true; };

/* ---------- the format, from its first bytes ---------- */
function formatOf(b) {
  if (b.length > 3 && b[0] === 0xFF && b[1] === 0xD8 && b[2] === 0xFF) return 'jpeg';
  if (b.length > 8 && be32(b, 0) === 0x89504E47 && be32(b, 4) === 0x0D0A1A0A) return 'png';
  if (b.length > 12 && ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 4) === 'WEBP') return 'webp';
  if (b.length > 12 && ascii(b, 4, 4) === 'ftyp') { const brand = ascii(b, 8, 4); return /avi[fs]/.test(brand) ? 'avif' : 'heic'; }
  if (b.length > 8 && (ascii(b, 0, 4) === 'II*\0' || ascii(b, 0, 4) === 'MM\0*')) return 'tiff';
  if (b.length > 6 && ascii(b, 0, 3) === 'GIF') return 'gif';
  return '';
}

/* ---------- TIFF: the IFDs, their tags and values ---------- */
const SIZE = [0, 1, 1, 2, 4, 8, 1, 1, 2, 4, 8, 4, 8, 4];
function readTiff(b, base, end = b.length) {
  if (base < 0 || base + 8 > end) return null;
  const le = b[base] === 0x49 && b[base + 1] === 0x49;
  if (!le && !(b[base] === 0x4D && b[base + 1] === 0x4D)) return null;
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const u16 = o => dv.getUint16(o, le), u32 = o => dv.getUint32(o, le);
  if (u16(base + 2) !== 42) return null;
  const seen = new Set();
  const value = (type, count, o) => {
    if (type === 2) return clean(text(b.subarray(o, o + count)));
    if (type === 1 || type === 7 || type === 6) return b.subarray(o, o + count);
    const one = i => {
      const p = o + i * SIZE[type];
      switch (type) {
        case 3: return u16(p); case 4: case 13: return u32(p); case 8: return dv.getInt16(p, le); case 9: return dv.getInt32(p, le);
        case 5: { const d = u32(p + 4); return d ? u32(p) / d : 0; }
        case 10: { const d = dv.getInt32(p + 4, le); return d ? dv.getInt32(p, le) / d : 0; }
        case 11: return dv.getFloat32(p, le); case 12: return dv.getFloat64(p, le);
      }
      return 0;
    };
    if (count === 1) return one(0);
    const out = []; for (let i = 0; i < Math.min(count, 4096); i++) out.push(one(i)); return out;
  };
  const ifd = off => {
    const o = base + off;
    if (!off || off < 8 || o + 2 > end || seen.has(off)) return null;
    seen.add(off);
    const n = u16(o), tags = new Map();
    for (let i = 0; i < Math.min(n, 1024); i++) {
      const e = o + 2 + i * 12; if (e + 12 > end) break;
      const tag = u16(e), type = u16(e + 2), count = u32(e + 4), size = SIZE[type] || 0, total = size * count;
      if (!size || total > 1 << 24) continue;
      const vo = total <= 4 ? e + 8 : base + u32(e + 8);
      if (vo < base || vo + total > end) continue;
      tags.set(tag, { type, count, off: vo, len: total, v: value(type, count, vo) });
    }
    const np = o + 2 + n * 12, next = np + 4 <= end ? u32(np) : 0;
    return { tags, next };
  };
  const t = { le, base };
  const i0 = ifd(u32(base + 4)); t.ifd0 = i0 ? i0.tags : new Map();
  const sub = (tags, tag) => { const e = tags.get(tag); const r = e && typeof e.v === 'number' ? ifd(e.v) : null; return r ? r.tags : new Map(); };
  t.exif = sub(t.ifd0, 0x8769); t.gps = sub(t.ifd0, 0x8825); t.interop = sub(t.exif, 0xA005);
  const i1 = i0 && i0.next ? ifd(i0.next) : null; t.ifd1 = i1 ? i1.tags : new Map();
  const to = t.ifd1.get(0x0201), tl = t.ifd1.get(0x0202);
  if (to && tl && typeof to.v === 'number' && typeof tl.v === 'number' && base + to.v + tl.v <= end && tl.v > 0) t.thumb = b.slice(base + to.v, base + to.v + tl.v);
  return t;
}

/* ---------- TIFF writer: the sample photos' EXIF and the clean copy's minimal one ----------
   entries: [tag, type, value] (value: a string for ASCII, a number or an array for numbers, [num, den] pairs for
   RATIONAL, a Uint8Array for BYTE/UNDEFINED). Little-endian, the IFDs one after the other, then the thumbnail. */
function writeTiff({ ifd0 = [], exif = [], gps = [], ifd1 = [], thumb = null }) {
  const enc = new TextEncoder();
  const norm = ([tag, type, v]) => {
    let raw;
    if (type === 2) { const s = enc.encode(String(v)); raw = new U8(s.length + 1); raw.set(s); }
    else if (type === 1 || type === 7) raw = v instanceof U8 ? v : new U8([].concat(v));
    else {
      const vs = type === 5 || type === 10 ? (Array.isArray(v[0]) ? v : [v]) : [].concat(v), n = vs.length, size = SIZE[type];
      raw = new U8(n * size); const dv = new DataView(raw.buffer);
      vs.forEach((x, i) => {
        const p = i * size;
        if (type === 3) dv.setUint16(p, x, true); else if (type === 4) dv.setUint32(p, x, true); else if (type === 9) dv.setInt32(p, x, true);
        else if (type === 5) { dv.setUint32(p, x[0], true); dv.setUint32(p + 4, x[1], true); } else if (type === 10) { dv.setInt32(p, x[0], true); dv.setInt32(p + 4, x[1], true); }
      });
    }
    const count = type === 2 || type === 1 || type === 7 ? raw.length : raw.length / SIZE[type];
    return { tag, type, count, raw };
  };
  const sets = { ifd0: ifd0.map(norm), exif: exif.map(norm), gps: gps.map(norm), ifd1: ifd1.map(norm) };
  /* the pointers are entries too: their values are filled in once the offsets are known */
  if (sets.exif.length) sets.ifd0.push({ tag: 0x8769, type: 4, count: 1, raw: new U8(4), ptr: 'exif' });
  if (sets.gps.length) sets.ifd0.push({ tag: 0x8825, type: 4, count: 1, raw: new U8(4), ptr: 'gps' });
  if (thumb) sets.ifd1.push({ tag: 0x0201, type: 4, count: 1, raw: new U8(4), ptr: 'thumb' }, { tag: 0x0202, type: 4, count: 1, raw: new U8(new Uint32Array([thumb.length]).buffer) });
  const order = ['ifd0', 'exif', 'gps', 'ifd1'].filter(k => sets[k].length);
  const sizeOf = es => 2 + es.length * 12 + 4 + es.reduce((s, e) => s + (e.raw.length > 4 ? e.raw.length + (e.raw.length & 1) : 0), 0);
  const at = {}; let o = 8;
  for (const k of order) { sets[k].sort((a, b) => a.tag - b.tag); at[k] = o; o += sizeOf(sets[k]); }
  at.thumb = o; if (thumb) o += thumb.length;
  const out = new U8(o), dv = new DataView(out.buffer);
  out.set([0x49, 0x49, 42, 0]); dv.setUint32(4, 8, true);
  order.forEach((k, idx) => {
    const es = sets[k], start = at[k]; let data = start + 2 + es.length * 12 + 4;
    dv.setUint16(start, es.length, true);
    es.forEach((e, i) => {
      const p = start + 2 + i * 12;
      dv.setUint16(p, e.tag, true); dv.setUint16(p + 2, e.type, true); dv.setUint32(p + 4, e.count, true);
      if (e.ptr) dv.setUint32(p + 8, at[e.ptr], true);
      else if (e.raw.length <= 4) out.set(e.raw, p + 8);
      else { dv.setUint32(p + 8, data, true); out.set(e.raw, data); data += e.raw.length + (e.raw.length & 1); }
    });
    /* IFD0 points to IFD1 (the thumbnail's); the others end the chain */
    dv.setUint32(start + 2 + es.length * 12, k === 'ifd0' && at.ifd1 ? at.ifd1 : 0, true);
    void idx;
  });
  if (thumb) out.set(thumb, at.thumb);
  return out;
}
const EXIF_HEAD = new U8([0x45, 0x78, 0x69, 0x66, 0, 0]);   /* "Exif\0\0" */
/* the clean copy's EXIF: the orientation, nothing else (26 bytes of TIFF) */
const orientationTiff = o => writeTiff({ ifd0: [[0x0112, 3, o]] });
const app1 = tiff => { const n = tiff.length + 8, seg = new U8(n + 2); seg.set([0xFF, 0xE1, n >> 8, n & 255]); seg.set(EXIF_HEAD, 4); seg.set(tiff, 10); return seg; };

/* ---------- XMP: the fields that can say who, where and with what ---------- */
/* a numeric reference past Unicode's last code point is the replacement character (String.fromCodePoint would throw) */
const cp = n => (n >= 0 && n <= 0x10FFFF ? String.fromCodePoint(n) : '�');
const unent = s => s.replace(/&(lt|gt|amp|quot|apos|#\d+|#x[0-9a-f]+);/gi, (m, e) => ({ lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" })[e.toLowerCase()] ?? (e[1] === 'x' || e[1] === 'X' ? cp(parseInt(e.slice(2), 16)) : cp(+e.slice(1))));
const reEsc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/* what each <name ...>…</name> holds (up to the first closing tag after it), in one pass over the text: a lazy regular
   expression went on to the end of the text for every opening tag left without its closing one, so an XMP made of them
   froze the reader (256 KB: 12 s, 1 MB: minutes), each time the picture was shown */
function inner(s, name) {
  const out = [], open = new RegExp(`<${reEsc(name)}(?:\\s[^<>]*)?>`, 'g'), close = `</${name}>`;
  for (let m; (m = open.exec(s));) {
    if (m[0].endsWith('/>')) continue;   /* <name .../> holds nothing (its attributes are read by xmpGet) */
    const a = m.index + m[0].length, b = s.indexOf(close, a); if (b < 0) break;   /* none after this one: none after a later one */
    out.push(s.slice(a, b)); open.lastIndex = b + close.length;
  }
  return out;
}
function xmpGet(x, name) {
  const out = [], n = reEsc(name);
  for (const m of x.matchAll(new RegExp(`[\\s<]${n}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'g'))) out.push(m[1] ?? m[2]);
  for (const body of inner(x, name)) {
    const lis = inner(body, 'rdf:li');
    (lis.length ? lis : [body]).forEach(v => out.push(v.replace(/<[^<>]*>/g, ' ')));
  }
  return [...new Set(out.map(v => unent(v).replace(/\s+/g, ' ').trim()).filter(Boolean))];
}
const XMP_FIELDS = {
  creator: 'dc:creator', rights: 'dc:rights', title: 'dc:title', description: 'dc:description', subject: 'dc:subject',
  city: 'photoshop:City', state: 'photoshop:State', country: 'photoshop:Country', location: 'Iptc4xmpCore:Location', credit: 'photoshop:Credit',
  authorTitle: 'photoshop:AuthorsPosition', owner: 'xmpRights:Owner', dateCreated: 'photoshop:DateCreated', createDate: 'xmp:CreateDate',
  tool: 'xmp:CreatorTool', email: 'Iptc4xmpCore:CiEmailWork', phone: 'Iptc4xmpCore:CiTelWork', url: 'Iptc4xmpCore:CiUrlWork',
  address: 'Iptc4xmpCore:CiAdrExtadr', addrCity: 'Iptc4xmpCore:CiAdrCity', addrCountry: 'Iptc4xmpCore:CiAdrCtry',
  person: 'Iptc4xmpExt:PersonInImage', faces: 'mwg-rs:Name', faces2: 'MPReg:PersonDisplayName', ownerName: 'aux:OwnerName',
  serial: 'aux:SerialNumber', bodySerial: 'exifEX:BodySerialNumber', lensSerial: 'aux:LensSerialNumber', lens: 'aux:Lens', lensModel: 'exifEX:LensModel',
  make: 'tiff:Make', model: 'tiff:Model', lat: 'exif:GPSLatitude', lon: 'exif:GPSLongitude', alt: 'exif:GPSAltitude', altRef: 'exif:GPSAltitudeRef',
  history: 'stEvt:softwareAgent', label: 'xmp:Label', rating: 'xmp:Rating', docId: 'xmpMM:OriginalDocumentID',
};
function readXmp(x) {
  const f = {};
  for (const [k, n] of Object.entries(XMP_FIELDS)) { const v = xmpGet(x, n); if (v.length) f[k] = v; }
  return f;
}
/* "41,24.2028N" or "41,24,12.17N" */
function xmpCoord(s) {
  const m = /^\s*(\d+(?:\.\d+)?),(\d+(?:\.\d+)?)(?:,(\d+(?:\.\d+)?))?\s*([NSEW])\s*$/i.exec(s || ''); if (!m) return null;
  const v = +m[1] + +m[2] / 60 + (m[3] ? +m[3] / 3600 : 0); return /[SW]/i.test(m[4]) ? -v : v;
}

/* ---------- IPTC (in Photoshop's APP13 resources) ---------- */
const IPTC = { 5: 'title', 25: 'keywords', 40: 'instructions', 55: 'date', 60: 'time', 80: 'byline', 85: 'bylineTitle', 90: 'city', 92: 'sublocation',
  95: 'state', 100: 'countryCode', 101: 'country', 103: 'reference', 110: 'credit', 115: 'source', 116: 'copyright', 118: 'contact', 120: 'caption', 122: 'writer' };
function readIrb(b, o, end) {
  const res = { iptc: {}, thumb: false, other: 0 };
  while (o + 12 <= end && ascii(b, o, 4) === '8BIM') {
    const id = be16(b, o + 4), nl = b[o + 6], no = o + 6 + ((nl + 2) & ~1), size = be32(b, no), d = no + 4;
    if (d + size > end) break;
    if (id === 0x0404) {
      let p = d; const stop = d + size;
      while (p + 5 <= stop && b[p] === 0x1C) {
        const rec = b[p + 1], ds = b[p + 2]; let len = be16(b, p + 3), q = p + 5;
        if (len & 0x8000) { const k = len & 0x7FFF; len = 0; for (let i = 0; i < k; i++) len = len * 256 + b[q + i]; q += k; }
        if (q + len > stop) break;
        if (rec === 2 && IPTC[ds]) { const v = clean(text(b.subarray(q, q + len))); if (v) (res.iptc[IPTC[ds]] = res.iptc[IPTC[ds]] || []).push(v); }
        p = q + len;
      }
    } else if (id === 0x0409 || id === 0x040C) res.thumb = true;
    else res.other++;
    o = d + size + (size & 1);
  }
  return res;
}

/* ---------- JPEG: its segments ---------- */
/* the segments before the first scan, and where the picture ends (EOI, found by walking the scans).
   later: the APPn and COM segments between the scans (a progressive JPEG has tables there, and a writer may put
   metadata there too), at most LATER_MAX of them; laterMore: there were more */
const LATER_MAX = 65536;
function jpegSegments(b) {
  const segs = []; let o = 2, sos = -1;
  while (o + 4 <= b.length) {
    if (b[o] !== 0xFF) return null;
    while (b[o + 1] === 0xFF && o + 2 < b.length) o++;   /* fill bytes */
    const m = b[o + 1];
    if (m === 0xD9) break;
    if (m === 0x01 || (m >= 0xD0 && m <= 0xD7)) { o += 2; continue; }
    const len = be16(b, o + 2); if (len < 2 || o + 2 + len > b.length) return null;
    if (m === 0xDA) { sos = o; break; }
    segs.push({ m, o, len, d: o + 4, end: o + 2 + len });
    o += 2 + len;
  }
  if (sos < 0) return { segs, sos: -1, eoi: b.length, later: [] };
  /* from SOS: entropy-coded data (0xFF00 stuffing, restart markers), then more tables and scans, until EOI */
  let p = sos; const later = [], res = eoi => ({ segs, sos, eoi, later, laterMore: later.length >= LATER_MAX });
  for (;;) {
    while (b[p + 1] === 0xFF && p + 2 < b.length) p++;   /* fill bytes before a marker */
    if (p + 4 > b.length) return res(b.length);
    const m = b[p + 1], len = be16(b, p + 2);
    if (((m >= 0xE0 && m <= 0xEF) || m === 0xFE) && later.length < LATER_MAX && len >= 2 && p + 2 + len <= b.length) later.push({ m, o: p, len, d: p + 4, end: p + 2 + len });
    p += 2 + len;
    if (m === 0xDA) {
      while (p + 1 < b.length) {
        if (b[p] !== 0xFF) { p++; continue; }
        const n = b[p + 1];
        if (n === 0x00 || (n >= 0xD0 && n <= 0xD7) || n === 0xFF) { p += n === 0xFF ? 1 : 2; continue; }
        break;
      }
    }
    if (p + 1 >= b.length) return res(b.length);
    if (b[p + 1] === 0xD9) return res(p + 2);
    if (b[p] !== 0xFF) return res(b.length);
  }
}
const segName = (b, s) => ascii(b, s.d, Math.min(s.len - 2, 32));

function readJpeg(b, info) {
  const J = jpegSegments(b); if (!J) return;
  for (const s of J.later.length ? J.segs.concat(J.later) : J.segs) {
    const name = segName(b, s);
    if (s.m === 0xE1 && name.startsWith('Exif\0')) { info.exif = readTiff(b, s.d + 6, s.end); info.parts.push(['exif', s.len + 2]); }
    else if (s.m === 0xE1 && name.startsWith('http://ns.adobe.com/xap/1.0/')) { const z = b.indexOf(0, s.d); info.xmp.push(text(b.subarray(z + 1, s.end))); info.parts.push(['xmp', s.len + 2]); }
    else if (s.m === 0xE1 && name.startsWith('http://ns.adobe.com/xmp/extension/')) { info.xmpExt = true; info.parts.push(['xmp', s.len + 2]); }
    else if (s.m === 0xED && name.startsWith('Photoshop 3.0')) { const irb = readIrb(b, s.d + 14, s.end); Object.assign(info.iptc, irb.iptc); if (irb.thumb) info.psThumb = true; info.parts.push(['iptc', s.len + 2]); }
    else if (s.m === 0xFE) { const c = clean(text(b.subarray(s.d, s.end))); if (c) info.comments.push(c); info.parts.push(['comment', s.len + 2]); }
    else if (s.m === 0xE2 && name.startsWith('ICC_PROFILE')) { info.icc = true; }
    else if (s.m === 0xE2 && name.startsWith('MPF')) { info.mpf = true; info.parts.push(['mpf', s.len + 2]); }
    else if (s.m === 0xE0 && name.startsWith('JFIF')) { if (b[s.d + 12] && b[s.d + 13]) { info.jfifThumb = true; if (s.len > 16) info.parts.push(['thumb', s.len - 16]); } }
    else if (s.m >= 0xE0 && s.m <= 0xEF && s.m !== 0xEE) info.parts.push(['app', s.len + 2]);
  }
  if (J.eoi < b.length) info.trailer = b.length - J.eoi;
}

/* ---------- PNG ---------- */
function pngChunks(b) {
  const out = []; let o = 8;
  while (o + 12 <= b.length) {
    const len = be32(b, o), type = ascii(b, o + 4, 4); if (o + 12 + len > b.length) break;
    out.push({ type, o, len, d: o + 8, end: o + 12 + len });
    o += 12 + len; if (type === 'IEND') break;
  }
  return out;
}
/* a compressed text chunk, unpacked up to 4 MB: a small chunk that unpacks to gigabytes (a zip bomb in a PNG) is let go
   instead of filling the memory. budget: { n } bytes left for the whole file, so a picture made of thousands of such
   chunks doesn't keep the reader unpacking for seconds */
async function inflate(bytes, max = 4 * 1048576, budget = null) {
  if (typeof DecompressionStream === 'undefined' || (budget && budget.n <= 0)) return null;
  let rd = null;
  try {
    rd = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate')).getReader();
    const parts = []; let n = 0;
    for (;;) {
      const { done, value } = await rd.read(); if (done) break;
      n += value.length; if (budget) budget.n -= value.length;
      if (n > max || (budget && budget.n < 0)) { rd.cancel().catch(() => {}); return null; }
      parts.push(value);
    }
    return cat(parts);
  } catch { if (rd) rd.cancel().catch(() => {}); return null; }
}
/* ImageMagick's "Raw profile type exif/APP1": a hex dump after a short header */
/* (read in two linear steps: one regular expression with \s+ before [0-9a-f\s]+$ backtracked for every split of a long
   run of spaces, 12 s for 40 KB of them) */
function rawProfile(s) {
  const m = /^\s*\S+\s+(\d+)\s/.exec(s); if (!m) return null;
  const rest = s.slice(m[0].length); if (!rest || /[^0-9a-f\s]/i.test(rest)) return null;
  const hex = rest.replace(/\s+/g, ''), out = new U8(Math.min(+m[1], hex.length >> 1));
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.substr(i * 2, 2), 16);
  return out;
}
async function readPng(b, info) {
  const budget = { n: 16 * 1048576 };   /* what all its compressed texts may unpack to, together */
  for (const c of pngChunks(b)) {
    const d = b.subarray(c.d, c.d + c.len);
    if (c.type === 'eXIf') { info.exif = readTiff(b, c.d, c.d + c.len); info.parts.push(['exif', c.len + 12]); }
    else if (c.type === 'tIME' && c.len >= 7) { info.pngTime = `${be16(d, 0)}-${String(d[2]).padStart(2, '0')}-${String(d[3]).padStart(2, '0')} ${String(d[4]).padStart(2, '0')}:${String(d[5]).padStart(2, '0')}:${String(d[6]).padStart(2, '0')}`; info.parts.push(['time', c.len + 12]); }
    else if (c.type === 'iCCP') info.icc = true;
    else if (c.type === 'tEXt' || c.type === 'zTXt' || c.type === 'iTXt') {
      const z = d.indexOf(0); if (z < 1) continue;
      const key = latin.decode(d.subarray(0, z)); let val = null;
      if (c.type === 'tEXt') val = latin.decode(d.subarray(z + 1));
      else if (c.type === 'zTXt') { const raw = await inflate(d.subarray(z + 2), undefined, budget); val = raw ? latin.decode(raw) : null; }
      else {
        const comp = d[z + 1], l1 = d.indexOf(0, z + 3), l2 = l1 < 0 ? -1 : d.indexOf(0, l1 + 1); if (l2 < 0) continue;
        const body = d.subarray(l2 + 1); const raw = comp ? await inflate(body, undefined, budget) : body; val = raw ? text(raw) : null;
      }
      info.parts.push(['text', c.len + 12]);
      if (val == null) continue;
      if (key === 'XML:com.adobe.xmp') info.xmp.push(val);
      else if (/^Raw profile type (exif|APP1)$/i.test(key)) { const raw = rawProfile(val); if (raw) { const off = same(raw.subarray(0, 6), EXIF_HEAD) ? 6 : 0; info.exif = info.exif || readTiff(raw, off); } }
      else if (/^Raw profile type (xmp)$/i.test(key)) { const raw = rawProfile(val); if (raw) info.xmp.push(text(raw)); }
      else if (/^Raw profile type (iptc|8bim)$/i.test(key)) { const raw = rawProfile(val); if (raw) Object.assign(info.iptc, readIrb(raw, 0, raw.length).iptc); }
      else { const v = clean(val); if (v) info.texts.push([key, v.length > 600 ? `${v.slice(0, 600)}…` : v]); }
    }
    else if (!/^(IHDR|PLTE|IDAT|IEND|tRNS|sRGB|gAMA|cHRM|sBIT|pHYs|bKGD|hIST|sPLT|acTL|fcTL|fdAT|cICP|mDCv|cLLi|mDCV|cLLI)$/.test(c.type)) info.parts.push(['app', c.len + 12]);
  }
}

/* ---------- WebP ---------- */
function webpChunks(b) {
  const out = [], end = Math.min(b.length, 8 + le32(b, 4)); let o = 12;
  while (o + 8 <= end) { const type = ascii(b, o, 4), len = le32(b, o + 4); if (o + 8 + len > b.length) break; out.push({ type, o, len, d: o + 8, end: o + 8 + len + (len & 1) }); o += 8 + len + (len & 1); }
  return out;
}
function readWebp(b, info) {
  for (const c of webpChunks(b)) {
    if (c.type === 'EXIF') { const off = same(b.subarray(c.d, c.d + 6), EXIF_HEAD) ? 6 : 0; info.exif = readTiff(b, c.d + off, c.d + c.len); info.parts.push(['exif', c.len + 8]); }
    else if (c.type === 'XMP ') { info.xmp.push(text(b.subarray(c.d, c.d + c.len))); info.parts.push(['xmp', c.len + 8]); }
    else if (c.type === 'ICCP') info.icc = true;
  }
}

/* ---------- HEIC / AVIF: the Exif and XMP items ---------- */
function boxes(b, o, end) {
  const out = [];
  while (o + 8 <= end) {
    let size = be32(b, o), h = 8; const type = ascii(b, o + 4, 4);
    if (size === 1) { size = be32(b, o + 8) * 4294967296 + be32(b, o + 12); h = 16; } else if (size === 0) size = end - o;
    if (size < h || o + size > end) break;
    out.push({ type, o, d: o + h, end: o + size }); o += size;
  }
  return out;
}
function readIsoBmff(b, info) {
  const meta = boxes(b, 0, b.length).find(x => x.type === 'meta'); if (!meta) return;
  const kids = boxes(b, meta.d + 4, meta.end), items = new Map();
  const iinf = kids.find(x => x.type === 'iinf'), iloc = kids.find(x => x.type === 'iloc');
  if (!iinf || !iloc) return;
  const iv = b[iinf.d], first = iinf.d + 4 + (iv === 0 ? 2 : 4);
  for (const e of boxes(b, first, iinf.end)) {
    if (e.type !== 'infe') continue;
    const v = b[e.d]; if (v < 2) continue;
    let p = e.d + 4; const id = v === 2 ? be16(b, p) : be32(b, p); p += v === 2 ? 2 : 4; p += 2;
    const type = ascii(b, p, 4); p += 4;
    /* the item's name, then (mime) its content type, both inside its own box: a damaged one without its zero is not read
       on into the rest of the file */
    const z = b.indexOf(0, p); p = z + 1;
    let ct = ''; if (type === 'mime' && z >= 0 && z < e.end) { const z2 = b.indexOf(0, p); ct = latin.decode(b.subarray(p, z2 < 0 || z2 > e.end ? e.end : z2)); }
    items.set(id, { type, ct });
  }
  const lv = b[iloc.d]; let p = iloc.d + 4;
  const os = b[p] >> 4, ls = b[p] & 15, bs = b[p + 1] >> 4, is = lv >= 1 ? b[p + 1] & 15 : 0; p += 2;
  const num = n => { let v = 0; for (let i = 0; i < n; i++) v = v * 256 + b[p + i]; p += n; return v; };
  const count = lv < 2 ? num(2) : num(4);
  for (let i = 0; i < count && p < iloc.end; i++) {
    const id = lv < 2 ? num(2) : num(4); let method = 0;
    if (lv >= 1) method = num(2) & 15;
    num(2); const base = num(bs), n = num(2), ext = [];
    /* only the first extent is used: the others are stepped over at once (a file listing thousands of empty extents,
       whose fields take no bytes, would otherwise keep the reader busy for minutes) */
    if (n) { if (lv >= 1 && is) num(is); const off = num(os), len = num(ls); ext.push([base + off, len]); p += (n - 1) * ((lv >= 1 ? is : 0) + os + ls); }
    const it = items.get(id); if (!it || method !== 0 || !ext.length) continue;
    const [off, len] = ext[0]; if (!(off + len <= b.length)) continue;   /* (NaN: the box ends inside an item) */
    if (it.type === 'Exif' && len > 4) { const skip = be32(b, off); info.exif = readTiff(b, off + 4 + skip, off + len); info.parts.push(['exif', len]); }
    else if (it.type === 'mime' && /rdf\+xml|xmp/i.test(it.ct)) { info.xmp.push(text(b.subarray(off, off + len))); info.parts.push(['xmp', len]); }
  }
}

/* ---------- reading: everything, then what it means ---------- */
const rat = v => Array.isArray(v) ? v : [v];
function dms(v, ref) {
  const a = rat(v); if (!a.length || a.some(x => !Number.isFinite(x))) return null;
  const d = a[0] + (a[1] || 0) / 60 + (a[2] || 0) / 3600; return /[SW]/i.test(ref || '') ? -d : d;
}
const str = e => e == null ? '' : typeof e.v === 'string' ? e.v : '';
/* Windows' XP tags: UCS-2 little-endian in BYTE */
const ucs2 = e => { if (!e || !(e.v instanceof U8)) return ''; let s = ''; for (let i = 0; i + 1 < e.v.length; i += 2) { const c = e.v[i] | (e.v[i + 1] << 8); if (!c) break; s += String.fromCharCode(c); } return s.trim(); };
/* UserComment: an 8-byte charset code, then the text */
function userComment(e) {
  if (!e || !(e.v instanceof U8) || e.v.length <= 8) return '';
  const code = ascii(e.v, 0, 8), body = e.v.subarray(8);
  if (/^UNICODE/.test(code)) { let s = ''; const le = body[0] !== 0; for (let i = 0; i + 1 < body.length; i += 2) { const c = le ? body[i] | (body[i + 1] << 8) : (body[i] << 8) | body[i + 1]; if (!c) break; s += String.fromCharCode(c); } return s.trim(); }
  return clean(text(body)).trim();
}
/* a camera without a clock writes "0000:00:00 00:00:00" (or blanks): no date, not the 30th of November 1899 */
const exifDate = s => {
  const m = /^(\d{4}):(\d\d):(\d\d)[ T](\d\d):(\d\d)(?::(\d\d))?/.exec(s || ''); if (!m) return null;
  const o = { y: +m[1], mo: +m[2], d: +m[3], h: +m[4], mi: +m[5], s: +(m[6] || 0), raw: s };
  return o.y >= 1000 && o.mo >= 1 && o.mo <= 12 && o.d >= 1 && o.d <= 31 && o.h < 24 && o.mi < 60 && o.s < 61 ? o : null;
};

async function read(input) {
  const b = input instanceof U8 ? input : new U8(input);
  const info = { format: formatOf(b), size: b.length, exif: null, xmp: [], iptc: {}, comments: [], texts: [], parts: [] };
  try {
    if (info.format === 'jpeg') readJpeg(b, info);
    else if (info.format === 'png') await readPng(b, info);
    else if (info.format === 'webp') readWebp(b, info);
    else if (info.format === 'heic' || info.format === 'avif') readIsoBmff(b, info);
    else if (info.format === 'tiff') info.exif = readTiff(b, 0);
  } catch (e) { info.error = String(e && e.message || e); }
  return summarize(info);
}

function summarize(info) {
  const t = info.exif || { ifd0: new Map(), exif: new Map(), gps: new Map(), interop: new Map(), ifd1: new Map() };
  const i0 = t.ifd0, ex = t.exif, g = t.gps;
  const x = readXmp(info.xmp.join('\n')), ip = info.iptc;
  const first = (...vs) => vs.find(v => v != null && v !== '' && !(Array.isArray(v) && !v.length));
  const list = (...vs) => [...new Set(vs.flat().filter(Boolean))];
  const out = { format: info.format, size: info.size, error: info.error || null };

  /* where */
  let lat = dms(g.get(2) && g.get(2).v, str(g.get(1))), lon = dms(g.get(4) && g.get(4).v, str(g.get(3)));
  if ((lat == null || lon == null) && x.lat && x.lon) { lat = xmpCoord(x.lat[0]); lon = xmpCoord(x.lon[0]); }
  if (lat != null && lon != null && Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180 && !(lat === 0 && lon === 0)) {
    const gp = { lat, lon };
    const alt = g.get(6); if (alt && Number.isFinite(rat(alt.v)[0])) { const ref = g.get(5), below = ref && (ref.v instanceof U8 ? ref.v[0] : ref.v) === 1; gp.alt = below ? -rat(alt.v)[0] : rat(alt.v)[0]; }
    else if (x.alt) { const m = /^(\d+)\/(\d+)$/.exec(x.alt[0]); if (m && +m[2]) gp.alt = (+m[1] / +m[2]) * (x.altRef && x.altRef[0] === '1' ? -1 : 1); }
    const dir = g.get(0x11); if (dir && Number.isFinite(rat(dir.v)[0])) gp.dir = rat(dir.v)[0];
    const sp = g.get(0x0D); if (sp && Number.isFinite(rat(sp.v)[0]) && rat(sp.v)[0] > 0) gp.speed = { v: rat(sp.v)[0], unit: str(g.get(0x0C)) || 'K' };
    const ds = str(g.get(0x1D)), ts = g.get(7); if (ds && ts) { const h = rat(ts.v); gp.time = `${ds.replace(/:/g, '-')} ${h.map(n => String(Math.floor(n)).padStart(2, '0')).join(':')} UTC`; }
    const err = g.get(0x1F); if (err && Number.isFinite(rat(err.v)[0])) gp.err = rat(err.v)[0];
    out.gps = gp;
  }
  const place = { city: first(x.city && x.city[0], ip.city && ip.city[0]), state: first(x.state && x.state[0], ip.state && ip.state[0]),
    country: first(x.country && x.country[0], ip.country && ip.country[0]), spot: first(x.location && x.location[0], ip.sublocation && ip.sublocation[0]) };
  if (Object.values(place).some(Boolean)) out.place = place;

  /* when */
  const taken = exifDate(str(ex.get(0x9003))) || exifDate(str(ex.get(0x9004))) || exifDate(str(i0.get(0x0132)));
  if (taken) { out.taken = taken; taken.tz = str(ex.get(0x9011)) || str(ex.get(0x9010)) || ''; }
  else { const xd = first(x.dateCreated && x.dateCreated[0], x.createDate && x.createDate[0]); if (xd) out.takenText = xd; else if (ip.date) out.takenText = `${ip.date[0].replace(/^(\d{4})(\d\d)(\d\d)$/, '$1-$2-$3')}${ip.time ? ` ${ip.time[0].slice(0, 2)}:${ip.time[0].slice(2, 4)}` : ''}`; }
  const modified = exifDate(str(i0.get(0x0132))); if (modified && taken && modified.raw !== taken.raw) out.modified = modified;
  if (info.pngTime) out.pngTime = info.pngTime;

  /* the device */
  const cam = {
    make: first(str(i0.get(0x010F)), x.make && x.make[0]), model: first(str(i0.get(0x0110)), x.model && x.model[0]),
    serial: first(str(ex.get(0xA431)), x.bodySerial && x.bodySerial[0], x.serial && x.serial[0]),
    lens: first(str(ex.get(0xA434)), x.lensModel && x.lensModel[0], x.lens && x.lens[0]), lensMake: str(ex.get(0xA433)),
    lensSerial: first(str(ex.get(0xA435)), x.lensSerial && x.lensSerial[0]),
    software: first(str(i0.get(0x0131)), x.tool && x.tool[0]), host: str(i0.get(0x013C)), uniqueId: str(ex.get(0xA420)),
    makerNote: ex.get(0x927C) ? ex.get(0x927C).len : 0,
  };
  const exp = ex.get(0x829A), fn = ex.get(0x829D), iso = ex.get(0x8827), fl = ex.get(0x920A);
  if (exp || fn || iso || fl) cam.shot = { exp: exp && rat(exp.v)[0], f: fn && rat(fn.v)[0], iso: iso && rat(iso.v)[0], fl: fl && rat(fl.v)[0] };
  if (Object.values(cam).some(Boolean)) out.camera = cam;

  /* who */
  const who = {
    artist: list(str(i0.get(0x013B)), ucs2(i0.get(0x9C9D)), x.creator || [], ip.byline || []),
    owner: list(str(ex.get(0xA430)), x.ownerName || [], x.owner || []),
    copyright: list(str(i0.get(0x8298)), x.rights || [], ip.copyright || []),
    people: list(x.person || [], x.faces || [], x.faces2 || []),
    contact: list(x.email || [], x.phone || [], x.url || [], x.address || [], x.addrCity || [], x.addrCountry || [], ip.contact || []),
    credit: list(x.credit || [], ip.credit || [], ip.source || [], ip.writer || [], x.authorTitle || [], ip.bylineTitle || []),
  };
  if (Object.values(who).some(v => v.length)) out.who = who;

  /* what it says */
  const words = {
    title: list(str(i0.get(0x010E)), ucs2(i0.get(0x9C9B)), x.title || [], ip.title || []),
    caption: list(x.description || [], ip.caption || [], userComment(ex.get(0x9286)), ucs2(i0.get(0x9C9C)), ucs2(i0.get(0x9C9F)), info.comments),
    keywords: list(x.subject || [], ip.keywords || [], ucs2(i0.get(0x9C9E))),
    texts: info.texts,
  };
  if (Object.values(words).some(v => v.length)) out.words = words;

  /* hidden extras */
  const orient = i0.get(0x0112); out.orientation = orient && typeof orient.v === 'number' ? orient.v : 1;
  if (t.thumb && t.thumb.length > 100) out.thumb = t.thumb;
  out.extras = { jfifThumb: !!info.jfifThumb, psThumb: !!info.psThumb, mpf: !!info.mpf, trailer: info.trailer || 0, xmpExt: !!info.xmpExt,
    history: x.history || [], docId: (x.docId || [])[0] || '', icc: !!info.icc };
  out.parts = info.parts;
  out.metaBytes = info.parts.reduce((s, p) => s + p[1], 0) + (info.trailer || 0);
  out.hasAny = out.metaBytes > 0;
  /* what reveals the most: a place, people, a serial number, a name */
  out.level = out.gps || out.place || (who.people.length || who.contact.length) ? 'high' : (cam.serial || cam.lensSerial || who.artist.length || who.owner.length || out.thumb) ? 'mid' : out.hasAny ? 'low' : 'none';
  return out;
}

/* ---------- cleaning ---------- */
function cleanJpeg(b, orient) {
  const J = jpegSegments(b); if (!J || J.sos < 0) throw new Error('bad_jpeg');
  const keep = [b.subarray(0, 2)];
  let jfif = false;
  for (const s of J.segs) {
    const name = segName(b, s), seg = b.subarray(s.o, s.end);
    if (s.m === 0xE0 && name.startsWith('JFIF\0') && !jfif) {
      jfif = true;
      /* JFIF without its thumbnail: 16 bytes, the density kept */
      if (s.len > 16) { const j = new U8(18); j.set(b.subarray(s.o, s.o + 18)); j[2] = 0; j[3] = 16; j[16] = 0; j[17] = 0; keep.push(j); } else keep.push(seg);
      if (orient > 1 && orient <= 8) keep.push(app1(orientationTiff(orient)));
      continue;
    }
    if (s.m === 0xE2 && name.startsWith('ICC_PROFILE\0')) { keep.push(seg); continue; }
    if (s.m === 0xEE && name.startsWith('Adobe')) { keep.push(seg); continue; }
    if ((s.m >= 0xE0 && s.m <= 0xEF) || s.m === 0xFE) continue;
    keep.push(seg);
  }
  if (!jfif && orient > 1 && orient <= 8) keep.splice(1, 0, app1(orientationTiff(orient)));
  /* from the first scan to EOI the bytes as they are, but for the APPn and COM segments between the scans (the same
     rule as above: the colour profile and Adobe's segment stay) */
  if (J.laterMore) throw new Error('bad_jpeg');   /* tens of thousands of them: not a photo, and not surely cleaned */
  let at = J.sos;
  for (const s of J.later) {
    const name = segName(b, s);
    if ((s.m === 0xE2 && name.startsWith('ICC_PROFILE\0')) || (s.m === 0xEE && name.startsWith('Adobe'))) continue;
    keep.push(b.subarray(at, s.o)); at = s.end;
  }
  keep.push(b.subarray(at, J.eoi));
  /* the copy must still be a JPEG this reader can walk (a broken one would also read as "nothing left") */
  const out = cat(keep), C = jpegSegments(out); if (!C || C.sos < 0) throw new Error('bad_jpeg');
  return out;
}
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = (b, c = 0xFFFFFFFF) => { for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
function pngChunk(type, data) {
  const out = new U8(12 + data.length), dv = new DataView(out.buffer);
  dv.setUint32(0, data.length); for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8); dv.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}
const PNG_KEEP = /^(IHDR|PLTE|IDAT|IEND|tRNS|sRGB|gAMA|cHRM|iCCP|sBIT|pHYs|bKGD|hIST|sPLT|acTL|fcTL|fdAT|cICP|mDCv|cLLi|mDCV|cLLI)$/;
function cleanPng(b, orient) {
  const keep = [b.subarray(0, 8)];
  let wroteExif = false;
  for (const c of pngChunks(b)) {
    if (!PNG_KEEP.test(c.type)) continue;
    /* eXIf must come before the first IDAT */
    if ((c.type === 'IDAT' || c.type === 'fdAT' || c.type === 'acTL') && !wroteExif && orient > 1 && orient <= 8) { keep.push(pngChunk('eXIf', orientationTiff(orient))); wroteExif = true; }
    keep.push(b.subarray(c.o, c.end));
  }
  return cat(keep);
}
const WEBP_KEEP = /^(VP8X|VP8 |VP8L|ALPH|ANIM|ANMF|ICCP)$/;
function cleanWebp(b, orient) {
  const parts = []; let vp8x = null;
  for (const c of webpChunks(b)) {
    if (!WEBP_KEEP.test(c.type)) continue;
    const ch = b.slice(c.o, c.end);
    if (c.type === 'VP8X') vp8x = ch;
    parts.push(ch);
  }
  const ex = orient > 1 && orient <= 8 && vp8x ? orientationTiff(orient) : null;
  if (vp8x) vp8x[8] = (vp8x[8] & ~0x0C) | (ex ? 0x08 : 0);   /* EXIF and XMP flags: only the orientation's EXIF, if any */
  if (ex) { const h = new U8(8 + ex.length + (ex.length & 1)); h.set([0x45, 0x58, 0x49, 0x46]); new DataView(h.buffer).setUint32(4, ex.length, true); h.set(ex, 8); parts.push(h); }
  const body = cat(parts), out = new U8(12 + body.length);
  out.set(b.subarray(0, 12)); new DataView(out.buffer).setUint32(4, 4 + body.length, true); out.set(body, 12);
  return out;
}
/* the clean copy: { bytes, removed } (bytes removed), or null when the format cannot be cleaned here */
function strip(input, orient = 1) {
  const b = input instanceof U8 ? input : new U8(input), f = formatOf(b);
  const out = f === 'jpeg' ? cleanJpeg(b, orient) : f === 'png' ? cleanPng(b, orient) : f === 'webp' ? cleanWebp(b, orient) : null;
  return out ? { bytes: out, removed: b.length - out.length, format: f } : null;
}
const canClean = f => f === 'jpeg' || f === 'png' || f === 'webp';

/* ---------- the preview's sample photos: a fake but complete set of metadata ---------- */
function sampleJpeg(jpeg, spec, thumb) {
  const b = jpeg instanceof U8 ? jpeg : new U8(jpeg);
  const J = jpegSegments(b); if (!J) return b;
  const at = J.segs.length && J.segs[0].m === 0xE0 ? J.segs[0].end : 2;
  const parts = [b.subarray(0, at), app1(writeTiff(Object.assign({}, spec, { thumb })))];
  if (spec.xmp) {
    const head = new TextEncoder().encode('http://ns.adobe.com/xap/1.0/\0'), body = new TextEncoder().encode(spec.xmp), n = head.length + body.length + 2;
    const seg = new U8(n + 2); seg.set([0xFF, 0xE1, n >> 8, n & 255]); seg.set(head, 4); seg.set(body, 4 + head.length); parts.push(seg);
  }
  parts.push(b.subarray(at));
  return cat(parts);
}
const deg = v => { const a = Math.abs(v), d = Math.floor(a), m = Math.floor((a - d) * 60), s = Math.round(((a - d) * 60 - m) * 60 * 100); return [[d, 1], [m, 1], [s, 100]]; };
/* the specification of a fake photo's metadata from plain values */
function sampleSpec(o) {
  const ifd0 = [[0x010F, 2, o.make], [0x0110, 2, o.model], [0x0112, 3, 1], [0x0131, 2, o.software], [0x0132, 2, o.date]];
  if (o.artist) ifd0.push([0x013B, 2, o.artist]);
  if (o.copyright) ifd0.push([0x8298, 2, o.copyright]);
  const exif = [[0x829A, 5, [1, o.shutter || 250]], [0x829D, 5, [o.f * 10, 10]], [0x8827, 3, o.iso || 100], [0x9003, 2, o.date], [0x9004, 2, o.date],
    [0x9011, 2, o.tz || '+00:00'], [0x920A, 5, [o.fl * 10, 10]]];
  if (o.owner) exif.push([0xA430, 2, o.owner]);
  if (o.serial) exif.push([0xA431, 2, o.serial]);
  if (o.lensMake) exif.push([0xA433, 2, o.lensMake]);
  if (o.lens) exif.push([0xA434, 2, o.lens]);
  if (o.lensSerial) exif.push([0xA435, 2, o.lensSerial]);
  const gps = o.lat == null ? [] : [[0x0000, 1, new U8([2, 3, 0, 0])], [0x0001, 2, o.lat < 0 ? 'S' : 'N'], [0x0002, 5, deg(o.lat)], [0x0003, 2, o.lon < 0 ? 'W' : 'E'], [0x0004, 5, deg(o.lon)],
    [0x0005, 1, new U8([0])], [0x0006, 5, [Math.round(o.alt * 10), 10]], [0x0007, 5, o.utc.map(n => [n, 1])], [0x0011, 5, [Math.round((o.dir || 0) * 100), 100]], [0x0010, 2, 'T'], [0x001D, 2, o.utcDate]];
  return { ifd0, exif, gps, ifd1: [[0x0103, 3, 6]], xmp: o.xmp };
}

/* ---------- where, without a map: the nearest large city, from a small list that ships with StellarVisor ---------- */
/* name|ISO country|lat|lon; the country's name comes from the system in the reader's language (Intl.DisplayNames) */
const CITIES = 'Lisbon|PT|38.72|-9.14;Porto|PT|41.15|-8.61;Madrid|ES|40.42|-3.70;Barcelona|ES|41.39|2.17;Valencia|ES|39.47|-0.38;Seville|ES|37.39|-5.98;Málaga|ES|36.72|-4.42;Bilbao|ES|43.26|-2.93;Palma|ES|39.57|2.65;Las Palmas|ES|28.12|-15.43;Santa Cruz de Tenerife|ES|28.46|-16.25;'
  + 'Paris|FR|48.86|2.35;Marseille|FR|43.30|5.37;Lyon|FR|45.76|4.84;Toulouse|FR|43.60|1.44;Nice|FR|43.70|7.27;Bordeaux|FR|44.84|-0.58;Nantes|FR|47.22|-1.55;Strasbourg|FR|48.57|7.75;Lille|FR|50.63|3.06;'
  + 'London|GB|51.51|-0.13;Manchester|GB|53.48|-2.24;Birmingham|GB|52.49|-1.89;Edinburgh|GB|55.95|-3.19;Glasgow|GB|55.86|-4.25;Dublin|IE|53.35|-6.26;Cardiff|GB|51.48|-3.18;Belfast|GB|54.60|-5.93;'
  + 'Amsterdam|NL|52.37|4.90;Rotterdam|NL|51.92|4.48;Brussels|BE|50.85|4.35;Antwerp|BE|51.22|4.40;Luxembourg|LU|49.61|6.13;'
  + 'Berlin|DE|52.52|13.40;Hamburg|DE|53.55|9.99;Munich|DE|48.14|11.58;Cologne|DE|50.94|6.96;Frankfurt|DE|50.11|8.68;Stuttgart|DE|48.78|9.18;Düsseldorf|DE|51.23|6.77;Leipzig|DE|51.34|12.37;Dresden|DE|51.05|13.74;Hanover|DE|52.38|9.73;Nuremberg|DE|49.45|11.08;'
  + 'Zurich|CH|47.38|8.54;Geneva|CH|46.20|6.14;Bern|CH|46.95|7.45;Basel|CH|47.56|7.59;Lausanne|CH|46.52|6.63;Vienna|AT|48.21|16.37;Salzburg|AT|47.81|13.04;Innsbruck|AT|47.27|11.40;Graz|AT|47.07|15.44;'
  + 'Rome|IT|41.90|12.50;Milan|IT|45.46|9.19;Naples|IT|40.85|14.27;Turin|IT|45.07|7.69;Florence|IT|43.77|11.26;Venice|IT|45.44|12.33;Bologna|IT|44.49|11.34;Genoa|IT|44.41|8.93;Palermo|IT|38.12|13.36;Bari|IT|41.12|16.87;Catania|IT|37.50|15.09;Cagliari|IT|39.22|9.11;Valletta|MT|35.90|14.51;'
  + 'Copenhagen|DK|55.68|12.57;Aarhus|DK|56.16|10.20;Oslo|NO|59.91|10.75;Bergen|NO|60.39|5.32;Tromsø|NO|69.65|18.96;Stockholm|SE|59.33|18.07;Gothenburg|SE|57.71|11.97;Malmö|SE|55.60|13.00;Helsinki|FI|60.17|24.94;Reykjavík|IS|64.15|-21.94;Tallinn|EE|59.44|24.75;Riga|LV|56.95|24.11;Vilnius|LT|54.69|25.28;'
  + 'Warsaw|PL|52.23|21.01;Kraków|PL|50.06|19.94;Gdańsk|PL|54.35|18.65;Wrocław|PL|51.11|17.03;Prague|CZ|50.08|14.44;Brno|CZ|49.20|16.61;Bratislava|SK|48.15|17.11;Budapest|HU|47.50|19.04;Ljubljana|SI|46.06|14.51;Zagreb|HR|45.81|15.98;Split|HR|43.51|16.44;Dubrovnik|HR|42.65|18.09;'
  + 'Belgrade|RS|44.79|20.45;Sarajevo|BA|43.86|18.41;Podgorica|ME|42.44|19.26;Skopje|MK|42.00|21.43;Tirana|AL|41.33|19.82;Sofia|BG|42.70|23.32;Varna|BG|43.21|27.91;Bucharest|RO|44.43|26.10;Cluj-Napoca|RO|46.77|23.59;Chișinău|MD|47.01|28.86;'
  + 'Athens|GR|37.98|23.73;Thessaloniki|GR|40.64|22.94;Heraklion|GR|35.34|25.13;Nicosia|CY|35.17|33.36;Istanbul|TR|41.01|28.98;Ankara|TR|39.93|32.86;Izmir|TR|38.42|27.14;Antalya|TR|36.90|30.70;'
  + 'Kyiv|UA|50.45|30.52;Lviv|UA|49.84|24.03;Odesa|UA|46.48|30.72;Kharkiv|UA|49.99|36.23;Minsk|BY|53.90|27.56;Moscow|RU|55.76|37.62;Saint Petersburg|RU|59.94|30.31;Novosibirsk|RU|55.01|82.93;Yekaterinburg|RU|56.84|60.61;Kazan|RU|55.79|49.12;Sochi|RU|43.60|39.73;Vladivostok|RU|43.12|131.89;Irkutsk|RU|52.29|104.28;'
  + 'Tbilisi|GE|41.72|44.79;Yerevan|AM|40.18|44.51;Baku|AZ|40.41|49.87;Almaty|KZ|43.24|76.89;Astana|KZ|51.17|71.45;Tashkent|UZ|41.30|69.24;'
  + 'Tel Aviv|IL|32.09|34.78;Jerusalem|IL|31.77|35.21;Amman|JO|31.95|35.93;Beirut|LB|33.89|35.50;Damascus|SY|33.51|36.29;Baghdad|IQ|33.31|44.36;Tehran|IR|35.69|51.39;Riyadh|SA|24.71|46.68;Jeddah|SA|21.49|39.19;Dubai|AE|25.20|55.27;Abu Dhabi|AE|24.45|54.38;Doha|QA|25.29|51.53;Kuwait City|KW|29.38|47.99;Muscat|OM|23.59|58.41;Manama|BH|26.23|50.59;'
  + 'Cairo|EG|30.04|31.24;Alexandria|EG|31.20|29.92;Luxor|EG|25.69|32.64;Casablanca|MA|33.57|-7.59;Marrakesh|MA|31.63|-7.99;Rabat|MA|34.02|-6.84;Tangier|MA|35.76|-5.83;Algiers|DZ|36.75|3.06;Tunis|TN|36.81|10.18;Tripoli|LY|32.89|13.19;'
  + 'Lagos|NG|6.52|3.38;Abuja|NG|9.08|7.40;Accra|GH|5.60|-0.19;Dakar|SN|14.72|-17.47;Abidjan|CI|5.36|-4.01;Addis Ababa|ET|9.03|38.74;Nairobi|KE|-1.29|36.82;Mombasa|KE|-4.04|39.67;Dar es Salaam|TZ|-6.79|39.21;Zanzibar City|TZ|-6.17|39.20;Kampala|UG|0.35|32.58;Kigali|RW|-1.95|30.06;Kinshasa|CD|-4.44|15.27;Luanda|AO|-8.84|13.23;'
  + 'Johannesburg|ZA|-26.20|28.05;Cape Town|ZA|-33.92|18.42;Durban|ZA|-29.86|31.02;Pretoria|ZA|-25.75|28.19;Windhoek|NA|-22.56|17.08;Harare|ZW|-17.83|31.05;Lusaka|ZM|-15.39|28.32;Maputo|MZ|-25.97|32.57;Antananarivo|MG|-18.88|47.51;Port Louis|MU|-20.16|57.50;'
  + 'Delhi|IN|28.61|77.21;Mumbai|IN|19.08|72.88;Bengaluru|IN|12.97|77.59;Chennai|IN|13.08|80.27;Kolkata|IN|22.57|88.36;Hyderabad|IN|17.39|78.49;Pune|IN|18.52|73.86;Ahmedabad|IN|23.02|72.57;Jaipur|IN|26.91|75.79;Goa|IN|15.50|73.83;Kathmandu|NP|27.72|85.32;Dhaka|BD|23.81|90.41;Karachi|PK|24.86|67.01;Lahore|PK|31.55|74.34;Islamabad|PK|33.68|73.05;Colombo|LK|6.93|79.86;Malé|MV|4.18|73.51;Kabul|AF|34.53|69.17;'
  + 'Beijing|CN|39.90|116.41;Shanghai|CN|31.23|121.47;Guangzhou|CN|23.13|113.26;Shenzhen|CN|22.54|114.06;Chengdu|CN|30.57|104.07;Chongqing|CN|29.56|106.55;Wuhan|CN|30.59|114.31;Xi\'an|CN|34.34|108.94;Hangzhou|CN|30.27|120.16;Nanjing|CN|32.06|118.80;Tianjin|CN|39.34|117.36;Harbin|CN|45.80|126.53;Kunming|CN|25.04|102.71;Lhasa|CN|29.65|91.17;Urumqi|CN|43.83|87.62;Hong Kong|HK|22.32|114.17;Macau|MO|22.20|113.54;Taipei|TW|25.03|121.57;Kaohsiung|TW|22.63|120.30;'
  + 'Tokyo|JP|35.68|139.69;Osaka|JP|34.69|135.50;Kyoto|JP|35.01|135.77;Yokohama|JP|35.44|139.64;Nagoya|JP|35.18|136.91;Sapporo|JP|43.06|141.35;Fukuoka|JP|33.59|130.40;Hiroshima|JP|34.39|132.46;Sendai|JP|38.27|140.87;Naha|JP|26.21|127.68;Seoul|KR|37.57|126.98;Busan|KR|35.18|129.08;Jeju|KR|33.50|126.53;Pyongyang|KP|39.04|125.76;Ulaanbaatar|MN|47.89|106.91;'
  + 'Bangkok|TH|13.76|100.50;Chiang Mai|TH|18.79|98.98;Phuket|TH|7.88|98.39;Hanoi|VN|21.03|105.85;Ho Chi Minh City|VN|10.82|106.63;Da Nang|VN|16.05|108.21;Phnom Penh|KH|11.56|104.92;Siem Reap|KH|13.36|103.86;Vientiane|LA|17.97|102.63;Yangon|MM|16.87|96.20;Kuala Lumpur|MY|3.14|101.69;Penang|MY|5.41|100.33;Singapore|SG|1.35|103.82;Jakarta|ID|-6.21|106.85;Denpasar|ID|-8.65|115.22;Surabaya|ID|-7.25|112.75;Manila|PH|14.60|120.98;Cebu|PH|10.32|123.89;'
  + 'Sydney|AU|-33.87|151.21;Melbourne|AU|-37.81|144.96;Brisbane|AU|-27.47|153.03;Perth|AU|-31.95|115.86;Adelaide|AU|-34.93|138.60;Cairns|AU|-16.92|145.77;Darwin|AU|-12.46|130.84;Hobart|AU|-42.88|147.33;Canberra|AU|-35.28|149.13;Auckland|NZ|-36.85|174.76;Wellington|NZ|-41.29|174.78;Christchurch|NZ|-43.53|172.64;Queenstown|NZ|-45.03|168.66;Suva|FJ|-18.14|178.44;Papeete|PF|-17.54|-149.57;Nouméa|NC|-22.28|166.46;Honolulu|US|21.31|-157.86;'
  + 'New York|US|40.71|-74.01;Los Angeles|US|34.05|-118.24;Chicago|US|41.88|-87.63;Houston|US|29.76|-95.37;Phoenix|US|33.45|-112.07;Philadelphia|US|39.95|-75.17;San Antonio|US|29.42|-98.49;San Diego|US|32.72|-117.16;Dallas|US|32.78|-96.80;San Francisco|US|37.77|-122.42;Seattle|US|47.61|-122.33;Portland|US|45.52|-122.68;Denver|US|39.74|-104.99;Las Vegas|US|36.17|-115.14;Salt Lake City|US|40.76|-111.89;Boston|US|42.36|-71.06;Washington|US|38.91|-77.04;Miami|US|25.76|-80.19;Orlando|US|28.54|-81.38;Atlanta|US|33.75|-84.39;New Orleans|US|29.95|-90.07;Nashville|US|36.16|-86.78;Detroit|US|42.33|-83.05;Minneapolis|US|44.98|-93.27;St. Louis|US|38.63|-90.20;Kansas City|US|39.10|-94.58;Austin|US|30.27|-97.74;Albuquerque|US|35.08|-106.65;Anchorage|US|61.22|-149.90;Charlotte|US|35.23|-80.84;Pittsburgh|US|40.44|-80.00;Buffalo|US|42.89|-78.88;'
  + 'Toronto|CA|43.65|-79.38;Montreal|CA|45.50|-73.57;Vancouver|CA|49.28|-123.12;Calgary|CA|51.05|-114.07;Ottawa|CA|45.42|-75.70;Edmonton|CA|53.55|-113.49;Quebec City|CA|46.81|-71.21;Winnipeg|CA|49.90|-97.14;Halifax|CA|44.65|-63.57;'
  + 'Mexico City|MX|19.43|-99.13;Guadalajara|MX|20.66|-103.35;Monterrey|MX|25.69|-100.32;Cancún|MX|21.16|-86.85;Tijuana|MX|32.51|-117.04;Oaxaca|MX|17.07|-96.73;Mérida|MX|20.97|-89.62;Guatemala City|GT|14.63|-90.51;San Salvador|SV|13.69|-89.22;Tegucigalpa|HN|14.07|-87.19;Managua|NI|12.11|-86.24;San José|CR|9.93|-84.08;Panama City|PA|8.98|-79.52;'
  + 'Havana|CU|23.11|-82.37;Santo Domingo|DO|18.49|-69.93;San Juan|PR|18.47|-66.11;Kingston|JM|18.02|-76.80;Port-au-Prince|HT|18.59|-72.31;Nassau|BS|25.05|-77.35;Bridgetown|BB|13.10|-59.61;Port of Spain|TT|10.66|-61.51;Willemstad|CW|12.11|-68.93;'
  + 'Bogotá|CO|4.71|-74.07;Medellín|CO|6.24|-75.58;Cartagena|CO|10.39|-75.48;Cali|CO|3.45|-76.53;Caracas|VE|10.48|-66.90;Maracaibo|VE|10.65|-71.64;Quito|EC|-0.18|-78.47;Guayaquil|EC|-2.17|-79.92;Lima|PE|-12.05|-77.04;Cusco|PE|-13.53|-71.97;Arequipa|PE|-16.41|-71.54;La Paz|BO|-16.49|-68.12;Santa Cruz de la Sierra|BO|-17.81|-63.16;'
  + 'São Paulo|BR|-23.55|-46.63;Rio de Janeiro|BR|-22.91|-43.17;Brasília|BR|-15.79|-47.88;Salvador|BR|-12.97|-38.50;Fortaleza|BR|-3.73|-38.53;Belo Horizonte|BR|-19.92|-43.94;Manaus|BR|-3.12|-60.02;Recife|BR|-8.05|-34.88;Porto Alegre|BR|-30.03|-51.23;Curitiba|BR|-25.43|-49.27;Belém|BR|-1.46|-48.49;Florianópolis|BR|-27.60|-48.55;'
  + 'Santiago|CL|-33.45|-70.67;Valparaíso|CL|-33.05|-71.62;Punta Arenas|CL|-53.16|-70.91;Buenos Aires|AR|-34.60|-58.38;Córdoba|AR|-31.42|-64.18;Rosario|AR|-32.95|-60.64;Mendoza|AR|-32.89|-68.83;Bariloche|AR|-41.13|-71.31;Ushuaia|AR|-54.80|-68.30;Montevideo|UY|-34.90|-56.16;Asunción|PY|-25.26|-57.58';
let cities = null;
const cityList = () => cities || (cities = CITIES.split(';').map(s => { const [n, c, a, o] = s.split('|'); return [n, c, +a, +o]; }));
const km = (a1, o1, a2, o2) => { const r = Math.PI / 180, x = Math.sin((a2 - a1) * r / 2) ** 2 + Math.cos(a1 * r) * Math.cos(a2 * r) * Math.sin((o2 - o1) * r / 2) ** 2; return 12742 * Math.asin(Math.min(1, Math.sqrt(x))); };
function nearest(lat, lon) {
  let best = null;
  for (const c of cityList()) { const d = km(lat, lon, c[2], c[3]); if (!best || d < best.km) best = { city: c[0], cc: c[1], km: d }; }
  return best;
}
/* rounded to a tenth of a second first, so 59.96″ carries over (never 60.0″) */
const toDms = (v, pos, neg) => { const ts = Math.round(Math.abs(v) * 36000), d = Math.floor(ts / 36000), m = Math.floor(ts / 600) % 60, s = (ts % 600) / 10; return `${d}° ${String(m).padStart(2, '0')}′ ${s.toFixed(1).padStart(4, '0')}″ ${v < 0 ? neg : pos}`; };

R.exif = { read, strip, canClean, formatOf, readTiff, writeTiff, jpegSegments, pngChunks, webpChunks, crc32, sampleJpeg, sampleSpec, nearest, km, toDms, xmpCoord };
})();
