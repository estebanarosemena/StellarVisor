/* StellarVisor · pictures the webview can't draw, decoded here and shown in the Images viewer (R.raster): zoom, the
   editor and saving a copy work on them as on a PNG.
   - TIFF (.tif, .tiff): every page (a scan of several sheets, a fax), uncompressed, PackBits, LZW, Deflate or JPEG;
     1 to 16 bits (and 32-bit floats), grey, colour, palette, CMYK and YCbCr, strips or tiles, with the predictor.
     A bar over the picture moves from page to page; reduced copies a TIFF keeps of its pages are left out.
   - Photoshop (.psd, .psb): the flattened picture Photoshop saves (8, 16 or 32 bits; RGB, grey, CMYK, bitmap,
     indexed), and the list of layers, with folders, which are hidden, their opacity and blend. A file saved without
     that picture ("Maximize compatibility" off) is put together from its visible layers (normal blend).
   - TGA (Targa, plain or RLE, 8 to 32 bits, colour-mapped), PCX, the Netpbm family (.pbm, .pgm, .ppm, .pnm, .pam),
     Radiance HDR (.hdr, tone-mapped for the screen) and QOI.
   The decoders are pure functions from bytes to RGBA (tools/test.mjs, on made-up and damaged files); open() makes a
   PNG of the picture and gives its blob URL to the viewer; decorate() adds the pages bar or the layers panel. Pictures
   are bounded: at most 150 megapixels and 32 767 pixels a side; a TIFF's first 1000 pages. */
'use strict';
(() => {
const R = window.R = window.R || {};
const t = (s, v) => (R.t ? R.t(s, v) : s);
const U8 = Uint8Array;
const MAX_PX = 150e6, MAX_SIDE = 32767, MAX_PAGES = 1000;
const KIND = { tif: 'tiff', tiff: 'tiff', psd: 'psd', psb: 'psd', tga: 'tga', icb: 'tga', vda: 'tga', vst: 'tga', pcx: 'pcx', pbm: 'pnm', pgm: 'pnm', ppm: 'pnm', pnm: 'pnm', pam: 'pnm', hdr: 'hdr', qoi: 'qoi' };
const extOf = name => { const s = String(name).toLowerCase(), i = s.lastIndexOf('.'); return i >= 0 ? s.slice(i + 1) : ''; };
const wants = name => !!KIND[extOf(name)];
const bad = () => new Error(t("The picture is damaged or StellarVisor can't read it."));
const ascii = (b, o, n) => { let s = ''; for (let i = 0; i < n && o + i < b.length; i++) s += String.fromCharCode(b[o + i]); return s; };
const checkSize = (w, h) => {
  if (!(w > 0 && h > 0)) throw bad();
  if (w > MAX_SIDE || h > MAX_SIDE || w * h > MAX_PX) throw new Error(t('This picture is too large: StellarVisor shows pictures of up to 150 megapixels.'));
};
/* the kind from the first bytes, else from the name */
function sniff(b, name) {
  if ((b[0] === 0x49 && b[1] === 0x49 && b[2] === 42 && b[3] === 0) || (b[0] === 0x4D && b[1] === 0x4D && b[2] === 0 && b[3] === 42)) return 'tiff';
  if ((b[0] === 0x49 && b[1] === 0x49 && b[2] === 43) || (b[0] === 0x4D && b[1] === 0x4D && b[3] === 43)) return 'bigtiff';
  if (ascii(b, 0, 4) === '8BPS') return 'psd';
  if (ascii(b, 0, 4) === 'qoif') return 'qoi';
  if (/^#\?(RADIANCE|RGBE)/.test(ascii(b, 0, 10))) return 'hdr';
  if (b[0] === 0x50 && b[1] >= 0x31 && b[1] <= 0x37 && (b[2] === 0x0A || b[2] === 0x0D || b[2] === 0x20 || b[2] === 0x09)) return 'pnm';
  if (b[0] === 0x0A && b[2] === 1 && b.length > 128 && KIND[extOf(name)] === 'pcx') return 'pcx';
  return KIND[extOf(name)] || null;
}

/* ---------- packed bits ---------- */
function packBits(src, o, end, want) {
  const out = new U8(want); let p = 0, i = o;
  while (i < end && p < want) {
    const n = src[i++];
    if (n < 128) { const c = Math.min(n + 1, want - p, end - i); out.set(src.subarray(i, i + c), p); p += c; i += n + 1; }
    else if (n > 128) { const c = Math.min(257 - n, want - p); out.fill(src[i++], p, p + c); p += c; }
  }
  return out;
}
/* TIFF's LZW (MSB first, codes of 9 to 12 bits, the width growing one code early) */
function lzw(src, want) {
  const out = new U8(want); let p = 0, pos = 0;
  const bits = src.length * 8, pre = new Int32Array(4096), suf = new U8(4096), len = new Int32Array(4096), first = new U8(4096);
  for (let i = 0; i < 256; i++) { pre[i] = -1; suf[i] = i; len[i] = 1; first[i] = i; }
  let next = 258, width = 9, old = -1;
  const emit = c => { const l = len[c]; if (p + l > want) { let k = c, q = p + l - 1; while (k >= 0) { if (q < want) out[q] = suf[k]; q--; k = pre[k]; } p = want; return; } let k = c, q = p + l - 1; while (k >= 0) { out[q--] = suf[k]; k = pre[k]; } p += l; };
  while (pos + width <= bits && p < want) {
    let code = 0; for (let i = 0; i < width; i++, pos++) code = (code << 1) | ((src[pos >> 3] >> (7 - (pos & 7))) & 1);
    if (code === 256) { next = 258; width = 9; old = -1; continue; }
    if (code === 257) break;
    if (old < 0) { if (code > 255) break; emit(code); old = code; continue; }
    if (code < next) { emit(code); if (next < 4096) { pre[next] = old; suf[next] = first[code]; len[next] = len[old] + 1; first[next] = first[old]; next++; } }
    else if (code === next && next < 4096) { pre[next] = old; suf[next] = first[old]; len[next] = len[old] + 1; first[next] = first[old]; next++; emit(code); }
    else break;
    old = code;
    if (next + 1 >= (1 << width) && width < 12) width++;
  }
  return out;
}
async function inflate(src, want, raw = false) {
  const ds = new DecompressionStream(raw ? 'deflate-raw' : 'deflate'), w = ds.writable.getWriter();
  /* 64 KB at a time, each when the last has been read: written whole, the webview unpacked all of a strip before the
     read below could stop at the size the picture needs (a strip of zeros grew to gigabytes) */
  (async () => { for (let p = 0; p < src.length; p += 65536) { await w.ready; await w.write(src.subarray(p, p + 65536)); } await w.close(); })().catch(() => {});
  const r = ds.readable.getReader(), out = new U8(want); let p = 0;
  try { while (p < want) { const x = await r.read(); if (x.done) break; const c = Math.min(x.value.length, want - p); out.set(x.value.subarray(0, c), p); p += c; } } catch { /* damaged: what came out is kept */ }
  r.cancel().catch(() => {});
  return out;
}

/* ---------- TIFF ---------- */
function tiffIfds(b) {
  const le = b[0] === 0x49, dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const u16 = o => dv.getUint16(o, le), u32 = o => dv.getUint32(o, le);
  const SZ = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 6: 1, 7: 1, 8: 2, 9: 4, 10: 8, 11: 4, 12: 8, 16: 8 };
  const val = (type, o) => type === 3 ? u16(o) : type === 4 || type === 9 ? u32(o) : type === 1 || type === 7 ? b[o] : type === 8 ? dv.getInt16(o, le) : type === 11 ? dv.getFloat32(o, le) : type === 5 ? u32(o) / (u32(o + 4) || 1) : type === 16 ? u32(o + (le ? 0 : 4)) : b[o];
  /* a tag's values are read the first time they are asked for: every tag of every page read at once let a small file
     whose thousand pages point at the same ten million numbers make billions of them */
  const read = ({ type, count, at, sz }) => {
    if (type === 7 || (type === 1 && count > 4) || type === 2) return b.subarray(at, at + count);
    const arr = new Array(count); for (let k = 0; k < count; k++) arr[k] = val(type, at + k * sz);
    return arr;
  };
  const page = raw => { const memo = new Map(); return { has: k => raw.has(k), get: k => { if (!raw.has(k)) return undefined; if (!memo.has(k)) memo.set(k, read(raw.get(k))); return memo.get(k); } }; };
  const ifds = [], seen = new Set();
  let off = u32(4);
  while (off && off + 2 <= b.length && !seen.has(off) && ifds.length < MAX_PAGES * 2) {
    seen.add(off);
    const n = u16(off), tags = new Map();
    if (off + 2 + n * 12 > b.length) break;
    for (let i = 0; i < n; i++) {
      const e = off + 2 + i * 12, tag = u16(e), type = u16(e + 2), count = u32(e + 4), sz = SZ[type] || 1;
      if (count > 1e7) continue;
      const at = count * sz <= 4 ? e + 8 : u32(e + 8);
      if (at + count * sz > b.length) continue;
      tags.set(tag, { type, count, at, sz });
    }
    ifds.push(page(tags));
    const nx = off + 2 + n * 12; off = nx + 4 <= b.length ? u32(nx) : 0;
  }
  return { ifds, le };
}
const tag1 = (T, k, d) => { const v = T.get(k); return v && v.length ? v[0] : d; };
/* the pages: the full-size images (a reduced copy, NewSubfileType bit 0, is left out when there is a full one) */
function tiffPages(b) {
  const { ifds, le } = tiffIfds(b);
  const full = ifds.filter(T => T.has(256) && !(tag1(T, 254, 0) & 1));
  return { pages: (full.length ? full : ifds.filter(T => T.has(256))).slice(0, MAX_PAGES), le };
}
async function tiffDecode(b, page = 0, env = {}) {
  const { pages, le } = tiffPages(b);
  if (!pages.length) throw bad();
  const T = pages[Math.max(0, Math.min(page, pages.length - 1))];
  const w = tag1(T, 256, 0), h = tag1(T, 257, 0); checkSize(w, h);
  const bpsA = T.get(258) || [1], bps = bpsA[0], spp = tag1(T, 277, 1), comp = tag1(T, 259, 1), photo = tag1(T, 262, spp >= 3 ? 2 : 1);
  const planar = tag1(T, 284, 1), pred = tag1(T, 317, 1), fmt = tag1(T, 339, 1), extra = T.get(338) || [];
  if (![1, 2, 4, 8, 16, 32].includes(bps) || spp < 1 || spp > 8) throw new Error(t('This TIFF uses a kind of picture StellarVisor can’t read yet.'));
  if (![1, 5, 7, 8, 32773, 32946].includes(comp)) throw new Error(t('This TIFF uses a compression StellarVisor can’t read yet (fax or old JPEG).'));
  const tiled = T.has(322);
  const tw = tiled ? tag1(T, 322, 0) : w, th = tiled ? tag1(T, 323, 0) : Math.min(h, tag1(T, 278, h) || h);
  if (!(tw > 0 && th > 0)) throw bad();
  /* a tile may overhang the picture, not be many times larger than it (each one is unpacked into a block of its size) */
  if (tiled && tw * th > 4 * Math.max(w * h, 65536)) throw bad();
  /* YCbCr shared by 2 × 2 pixels (what the format assumes when it says nothing) is only read inside a JPEG: drawn as
     if each pixel had its own, the picture came out as stripes */
  if (photo === 6 && comp !== 7) { const s = T.get(530) || [2, 2]; if (s[0] !== 1 || s[1] !== 1) throw new Error(t('This TIFF uses a kind of picture StellarVisor can’t read yet.')); }
  const offs = T.get(tiled ? 324 : 273) || [], cnts = T.get(tiled ? 325 : 279) || [];
  const across = Math.ceil(w / tw), down = Math.ceil(h / th), planes = planar === 2 ? spp : 1, sPer = planar === 2 ? 1 : spp;
  const rowB = Math.ceil(tw * sPer * bps / 8), blockB = rowB * th;
  /* JPEG: each strip or tile is a JPEG the webview decodes (with the tables the TIFF keeps apart) */
  if (comp === 7) {
    if (!env.jpeg) throw new Error(t('This TIFF uses a compression StellarVisor can’t read yet (fax or old JPEG).'));
    const tables = T.get(347), rgba = new U8(w * h * 4);
    for (let i = 0; i < offs.length && i < across * down; i++) {
      const o = offs[i], n = cnts[i] || 0; if (!(o + n <= b.length) || !n) continue;
      let jp = b.subarray(o, o + n);
      if (tables && tables.length > 4) { const tb = tables.subarray(0, tables.length - 2), j = new U8(tb.length + jp.length - 2); j.set(tb); j.set(jp.subarray(2), tb.length); jp = j; }
      let px; try { px = await env.jpeg(jp); } catch { continue; }
      const x0 = (i % across) * tw, y0 = Math.floor(i / across) * th;
      for (let y = 0; y < px.h && y0 + y < h; y++) for (let x = 0; x < px.w && x0 + x < w; x++) { const s = (y * px.w + x) * 4, d = ((y0 + y) * w + x0 + x) * 4; rgba[d] = px.rgba[s]; rgba[d + 1] = px.rgba[s + 1]; rgba[d + 2] = px.rgba[s + 2]; rgba[d + 3] = 255; }
    }
    return { w, h, rgba, pages: pages.length, page };
  }
  /* the samples of the whole picture, plane by plane, rows of rowW bytes */
  const rowW = Math.ceil(w * sPer * bps / 8), img = new U8(rowW * h * planes);
  for (let pl = 0; pl < planes; pl++) for (let by = 0; by < down; by++) for (let bx = 0; bx < across; bx++) {
    const i = pl * across * down + by * across + bx, o = offs[i], n = cnts[i] || (offs.length === 1 ? b.length - o : 0);
    if (!(o >= 0 && o < b.length) || !n) continue;
    const src = b.subarray(o, Math.min(b.length, o + n));
    let blk;
    if (comp === 1) blk = pred === 2 ? src.slice() : src;
    else if (comp === 32773) blk = packBits(src, 0, src.length, blockB);
    else if (comp === 5) blk = lzw(src, blockB);
    else blk = await inflate(src, blockB);
    if (pred === 2) predict(blk, rowB, th, sPer, bps, le);
    const x0 = bx * tw, y0 = by * th;
    for (let y = 0; y < th && y0 + y < h; y++) {
      const s = y * rowB; if (s >= blk.length) break;
      if (!tiled) { img.set(blk.subarray(s, Math.min(blk.length, s + rowW)), pl * rowW * h + (y0 + y) * rowW); continue; }
      /* a tile's row into the picture's row (whole bytes: tiles are multiples of 16 pixels wide) */
      const dx = Math.ceil(x0 * sPer * bps / 8), c = Math.min(rowB, rowW - dx);
      if (c > 0) img.set(blk.subarray(s, Math.min(blk.length, s + c)), pl * rowW * h + (y0 + y) * rowW + dx);
    }
  }
  return { w, h, rgba: toRgba(img, { w, h, bps, spp, planes, rowW, photo, le, fmt, extra, map: T.get(320), sub: T.get(530) }), pages: pages.length, page };
}
/* the horizontal predictor: each sample was stored as its difference from the one before */
function predict(blk, rowB, rows, spp, bps, le) {
  if (bps === 8) { for (let y = 0; y < rows; y++) { const s = y * rowB; for (let i = s + spp; i < s + rowB && i < blk.length; i++) blk[i] = (blk[i] + blk[i - spp]) & 255; } }
  else if (bps === 16) {
    const dv = new DataView(blk.buffer, blk.byteOffset, blk.byteLength);
    for (let y = 0; y < rows; y++) { const s = y * rowB; for (let i = s + spp * 2; i + 1 < s + rowB && i + 1 < blk.length; i += 2) dv.setUint16(i, (dv.getUint16(i, le) + dv.getUint16(i - spp * 2, le)) & 0xFFFF, le); }
  }
}
function toRgba(img, o) {
  const { w, h, bps, spp, planes, rowW, photo, le, fmt, extra } = o, out = new U8(w * h * 4), dv = new DataView(img.buffer, img.byteOffset, img.byteLength);
  const palette = photo === 3;
  /* one sample as 0-255 (an index stays as it is) */
  let fmax = 1;
  if (bps === 32 && fmt === 3) { for (let i = 0; i + 3 < img.length; i += 4) { const v = dv.getFloat32(i, le); if (v > fmax && v < 1e30) fmax = v; } }
  const get = (plane, y, k) => {
    const base = plane * rowW * h + y * rowW;
    if (bps === 8) return img[base + k];
    if (bps === 16) { const v = dv.getUint16(base + k * 2, le); return palette ? v : v >> 8; }
    if (bps === 32) { if (fmt === 3) { const v = dv.getFloat32(base + k * 4, le) / fmax; return v > 0 ? Math.min(255, Math.round(v * 255)) : 0; } return dv.getUint32(base + k * 4, le) >>> 24; }
    const bit = k * bps, v = (img[base + (bit >> 3)] >> (8 - bps - (bit & 7))) & ((1 << bps) - 1);
    return palette ? v : Math.round(v * 255 / ((1 << bps) - 1));
  };
  const S = (y, x, c) => planes > 1 ? get(c, y, x) : get(0, y, x * spp + c);
  /* an alpha sample after the colour ones, when ExtraSamples says it is one (associated or not) */
  const colours = photo === 2 || photo === 6 ? 3 : photo === 5 ? 4 : 1;
  const alphaAt = spp > colours && (extra[0] === 1 || extra[0] === 2) ? colours : -1;
  const map = o.map, mn = palette && map ? map.length / 3 : 0;
  if (palette && !mn) throw bad();
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const d = (y * w + x) * 4; let r, g, bl;
    if (photo === 0 || photo === 1 || (photo !== 3 && spp < 3)) { const v = S(y, x, 0); r = g = bl = photo === 0 ? 255 - v : v; }
    else if (palette) { const i = Math.min(S(y, x, 0), mn - 1); r = map[i] >> 8; g = map[mn + i] >> 8; bl = map[2 * mn + i] >> 8; }
    else if (photo === 5) { const c = S(y, x, 0), m = S(y, x, 1), yy = S(y, x, 2), k = 255 - S(y, x, 3); r = (255 - c) * k / 255; g = (255 - m) * k / 255; bl = (255 - yy) * k / 255; }
    else if (photo === 6) { const Y = S(y, x, 0), cb = S(y, x, 1) - 128, cr = S(y, x, 2) - 128; r = Y + 1.402 * cr; g = Y - .344136 * cb - .714136 * cr; bl = Y + 1.772 * cb; }
    else { r = S(y, x, 0); g = S(y, x, 1); bl = S(y, x, 2); }
    out[d] = r; out[d + 1] = g; out[d + 2] = bl; out[d + 3] = alphaAt >= 0 ? S(y, x, alphaAt) : 255;
  }
  return out;
}

/* ---------- Photoshop ---------- */
const BLEND = { norm: 'Normal', dark: 'Darken', mul: 'Multiply', idiv: 'Color burn', lbrn: 'Linear burn', dkCl: 'Darker color', lite: 'Lighten', scrn: 'Screen', 'div ': 'Color dodge', lddg: 'Linear dodge', lgCl: 'Lighter color', over: 'Overlay', sLit: 'Soft light', hLit: 'Hard light', vLit: 'Vivid light', lLit: 'Linear light', pLit: 'Pin light', hMix: 'Hard mix', diff: 'Difference', smud: 'Exclusion', fsub: 'Subtract', fdiv: 'Divide', 'hue ': 'Hue', 'sat ': 'Saturation', colr: 'Color', 'lum ': 'Luminosity', pass: 'Pass through', diss: 'Dissolve' };
function psdDecode(b) {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (ascii(b, 0, 4) !== '8BPS' || b.length < 30) throw bad();
  const ver = dv.getUint16(4), big = ver === 2, ch = dv.getUint16(12), h = dv.getUint32(14), w = dv.getUint32(18), depth = dv.getUint16(22), mode = dv.getUint16(24);
  checkSize(w, h);
  if (![1, 8, 16, 32].includes(depth) || ![0, 1, 2, 3, 4, 7, 8].includes(mode)) throw new Error(t('This Photoshop file uses a colour mode StellarVisor can’t show yet (Lab).'));
  let p = 26;
  const need = n => { if (p + n > b.length) throw bad(); };
  need(4); const cmLen = dv.getUint32(p); p += 4; need(cmLen); const cmap = b.subarray(p, p + cmLen); p += cmLen;
  need(4); const resLen = dv.getUint32(p); p += 4 + resLen; need(big ? 8 : 4);
  const len = o => big ? dv.getUint32(o) * 4294967296 + dv.getUint32(o + 4) : dv.getUint32(o);
  const lmLen = len(p); p += big ? 8 : 4; const lmEnd = p + lmLen; need(lmLen);
  const layers = []; let merged = false, layerData = null;
  try { const r = psdLayers(b, dv, p, lmEnd, big, depth); layers.push(...r.layers); merged = r.merged; layerData = r; } catch { /* the list is left out; the picture stays */ }
  p = lmEnd; need(2);
  const comp = dv.getUint16(p); p += 2;
  const bpc = depth === 1 ? 0 : depth / 8, rowB = depth === 1 ? Math.ceil(w / 8) : w * bpc;
  const planes = [];
  /* only the channels the picture is drawn from (colours and one alpha): a file saying it has 56 channels of 150
     megapixels each was unpacked whole, channel after channel */
  const use = Math.min(ch, mode === 4 ? 5 : mode === 3 || mode === 7 ? 4 : 2);
  if (comp === 0) { for (let c = 0; c < use; c++) { planes.push(b.subarray(p, Math.min(b.length, p + rowB * h))); p += rowB * h; } }
  else if (comp === 1) {
    const cw = big ? 4 : 2, counts = p; need(ch * h * cw); p += ch * h * cw;
    for (let c = 0; c < use; c++) {
      const out = new U8(rowB * h);
      for (let y = 0; y < h; y++) { const n = big ? dv.getUint32(counts + (c * h + y) * 4) : dv.getUint16(counts + (c * h + y) * 2); if (p + n > b.length) break; out.set(packBits(b, p, p + n, rowB), y * rowB); p += n; }
      planes.push(out);
    }
  } else throw new Error(t('This Photoshop file keeps its picture in a way StellarVisor can’t read yet.'));
  const rgba = planesToRgba(planes, { w, h, depth, mode, cmap, alpha: merged });
  /* saved without "Maximize compatibility": the stored picture is blank; made again from the visible layers */
  let rebuilt = false;
  if (layerData && layers.length && blank(rgba)) { const m = composite(b, dv, layerData, { w, h, depth, mode }); if (m) { rgba.set(m); rebuilt = true; } }
  return { w, h, rgba, layers, rebuilt, depth, mode };
}
/* the picture Photoshop leaves in its place: one colour all over, or white and see-through only (a drawing in black
   and white was taken for it, and made again from its layers, losing its effects) */
const blank = px => {
  let same = true; for (let i = 4; i < px.length && same; i += 4) if (px[i] !== px[0] || px[i + 1] !== px[1] || px[i + 2] !== px[2] || px[i + 3] !== px[3]) same = false;
  if (same) return true;
  for (let i = 0; i < px.length; i += 4) if (px[i + 3] && (px[i] !== 255 || px[i + 1] !== 255 || px[i + 2] !== 255)) return false;
  return true;
};
function planesToRgba(planes, o) {
  const { w, h, depth, mode, cmap } = o, out = new U8(w * h * 4), bpc = depth / 8;
  const fl = depth === 32 ? planes.map(pl => new DataView(pl.buffer, pl.byteOffset, pl.byteLength)) : null;
  const v8 = (c, i) => {
    const pl = planes[c]; if (!pl) return 0;
    if (depth === 8) return pl[i] || 0;
    if (depth === 16) return pl[i * 2] || 0;
    if (depth === 32) { if (i * 4 + 4 > pl.length) return 0; const v = fl[c].getFloat32(i * 4); return v > 0 ? Math.min(255, Math.round(Math.pow(Math.min(v, 1), 1 / 2.2) * 255)) : 0; }
    return 0;
  };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, d = i * 4; let r, g, bl, a = 255;
    if (depth === 1) { const v = (planes[0][y * Math.ceil(w / 8) + (x >> 3)] >> (7 - (x & 7))) & 1; r = g = bl = v ? 0 : 255; }
    else if (mode === 3 || (mode === 7 && planes.length >= 3)) { r = v8(0, i); g = v8(1, i); bl = v8(2, i); if (o.alpha && planes.length > 3) a = v8(3, i); }
    else if (mode === 4) { const k = v8(3, i) / 255; r = v8(0, i) * k; g = v8(1, i) * k; bl = v8(2, i) * k; if (o.alpha && planes.length > 4) a = v8(4, i); }
    else if (mode === 2) { const k = planes[0][i] || 0; r = cmap[k] || 0; g = cmap[256 + k] || 0; bl = cmap[512 + k] || 0; }
    else { r = g = bl = v8(0, i); if (o.alpha && planes.length > 1) a = v8(1, i); }
    out[d] = r; out[d + 1] = g; out[d + 2] = bl; out[d + 3] = a;
  }
  void bpc;
  return out;
}
/* the layers' records: names (the Unicode one when there is one), folders (section dividers), visibility, opacity,
   blend; where each one's channels are, for the picture made again */
function psdLayers(b, dv, p, end, big, depth) {
  const len = o => big ? dv.getUint32(o) * 4294967296 + dv.getUint32(o + 4) : dv.getUint32(o);
  const infoLen = len(p); p += big ? 8 : 4; if (!infoLen) return { layers: [], merged: false, recs: [] };
  let count = dv.getInt16(p); p += 2; const merged = count < 0; count = Math.abs(count);
  const recs = [];
  for (let i = 0; i < count && i < 10000; i++) {
    const top = dv.getInt32(p), left = dv.getInt32(p + 4), bottom = dv.getInt32(p + 8), right = dv.getInt32(p + 12), nch = dv.getUint16(p + 16); p += 18;
    /* (channels the list has no room for: a damaged record, not tens of thousands of them made for each layer) */
    if (p + nch * (big ? 10 : 6) > end) throw bad();
    const chans = []; for (let c = 0; c < nch; c++) { chans.push({ id: dv.getInt16(p), len: len(p + 2) }); p += big ? 10 : 6; }
    if (ascii(b, p, 4) !== '8BIM') throw bad();
    const blend = ascii(b, p + 4, 4), opacity = b[p + 8], flags = b[p + 10]; p += 12;
    const exLen = dv.getUint32(p); p += 4; const exEnd = p + exLen; if (exEnd > end) throw bad();
    let q = p; q += 4 + dv.getUint32(q); q += 4 + dv.getUint32(q);
    const nl = b[q]; let name = new TextDecoder('latin1').decode(b.subarray(q + 1, q + 1 + nl)); q += Math.ceil((nl + 1) / 4) * 4;
    let section = 0;
    while (q + 12 <= exEnd) {
      const sig = ascii(b, q, 4), key = ascii(b, q + 4, 4); if (sig !== '8BIM' && sig !== '8B64') break;
      const l8 = big && /^(LMsk|Lr16|Lr32|Layr|Mt16|Mt32|Mtrn|Alph|FMsk|lnk2|FEid|FXid|PxSD)$/.test(key);
      const n = l8 ? dv.getUint32(q + 8) * 4294967296 + dv.getUint32(q + 12) : dv.getUint32(q + 8), d = q + (l8 ? 16 : 12);
      if (key === 'luni' && n >= 4) { const cnt = Math.min(dv.getUint32(d), (n - 4) >> 1); let s = ''; for (let k = 0; k < cnt; k++) s += String.fromCharCode(dv.getUint16(d + 4 + k * 2)); name = s.replace(/\0+$/, ''); }
      if ((key === 'lsct' || key === 'lsdk') && n >= 4) section = dv.getUint32(d);
      /* the next block: some writers pad a block to an even or a four-byte length */
      q = d + n; for (let k = 0; k < 4 && q + 4 <= exEnd; k++, q++) { const s2 = ascii(b, q, 4); if (s2 === '8BIM' || s2 === '8B64') break; }
    }
    p = exEnd;
    recs.push({ name, top, left, bottom, right, chans, blend, opacity, hidden: !!(flags & 2), section });
  }
  /* the channels' data, in the same order, after all the records */
  for (const r of recs) for (const c of r.chans) { c.at = p; p += c.len; }
  /* bottom to top in the file; listed top to bottom with folders around what they hold */
  const layers = []; let depthN = 0;
  for (let i = recs.length - 1; i >= 0; i--) {
    const r = recs[i];
    if (r.section === 3) { depthN = Math.max(0, depthN - 1); continue; }          /* the end of a folder */
    layers.push({ name: r.name.slice(0, 200) || '—', hidden: r.hidden, opacity: Math.round(r.opacity / 2.55), blend: BLEND[r.blend] || r.blend.trim(), folder: r.section === 1 || r.section === 2, depth: depthN, w: Math.max(0, r.right - r.left), h: Math.max(0, r.bottom - r.top) });
    if (r.section === 1 || r.section === 2) depthN++;
  }
  /* each layer hidden by itself or by a folder around it (read top to bottom: a folder's record comes before what it holds) */
  const stack = [];
  for (let i = recs.length - 1; i >= 0; i--) {
    const r = recs[i], up = stack.length ? stack[stack.length - 1] : false;
    if (r.section === 3) { stack.pop(); continue; }
    if (r.section === 1 || r.section === 2) { stack.push(up || r.hidden); continue; }
    r.off = up || r.hidden;
  }
  return { layers, merged, recs, depth, big };
}
/* the visible layers drawn over one another (normal blend with their opacity; a hidden folder hides what it holds) */
function composite(b, dv, L, o) {
  const { w, h, depth, mode } = o; if (depth !== 8 || (mode !== 3 && mode !== 1) || L.big) return null;
  /* drawn straight into the 8-bit picture, each layer over what is below it (16 bytes a pixel in floating point were
     2.4 GB for a picture of 150 megapixels) */
  const px = new U8(w * h * 4); let any = false;
  for (const r of L.recs) {
    if (r.section || r.off) continue;
    const lw = r.right - r.left, lh = r.bottom - r.top; if (lw <= 0 || lh <= 0 || lw * lh > MAX_PX) continue;
    const plane = id => { const c = r.chans.find(x => x.id === id); if (!c || c.at + 2 > b.length) return null; const comp = dv.getUint16(c.at), n = lw * lh;
      if (comp === 0) return b.subarray(c.at + 2, c.at + 2 + n);
      if (comp === 1) { const out = new U8(n); let q = c.at + 2 + lh * 2; for (let y = 0; y < lh; y++) { const m = dv.getUint16(c.at + 2 + y * 2); if (q + m > b.length) break; out.set(packBits(b, q, q + m, lw), y * lw); q += m; } return out; }
      return null; };
    const R0 = plane(0), G0 = mode === 3 ? plane(1) : R0, B0 = mode === 3 ? plane(2) : R0, A0 = plane(-1);
    if (!R0 || !G0 || !B0) continue;
    const op = r.opacity / 255;
    for (let y = 0; y < lh; y++) { const yy = r.top + y; if (yy < 0 || yy >= h) continue;
      for (let x = 0; x < lw; x++) { const xx = r.left + x; if (xx < 0 || xx >= w) continue;
        const s = y * lw + x, a = (A0 ? A0[s] / 255 : 1) * op; if (!a) continue; const d = (yy * w + xx) * 4;
        /* (over: the colour below weighs by its own alpha and what this layer leaves of it) */
        const below = px[d + 3] / 255 * (1 - a), sum = a + below;
        px[d] = Math.round((R0[s] * a + px[d] * below) / sum); px[d + 1] = Math.round((G0[s] * a + px[d + 1] * below) / sum); px[d + 2] = Math.round((B0[s] * a + px[d + 2] * below) / sum); px[d + 3] = Math.round(sum * 255); any = true; } }
  }
  if (!any) return null;
  return px;
}

/* ---------- TGA ---------- */
function tgaDecode(b) {
  if (b.length < 18) throw bad();
  const idLen = b[0], cmType = b[1], type = b[2], cmFirst = b[3] | (b[4] << 8), cmLen = b[5] | (b[6] << 8), cmBits = b[7];
  const w = b[12] | (b[13] << 8), h = b[14] | (b[15] << 8), bpp = b[16], desc = b[17];
  if (![1, 2, 3, 9, 10, 11].includes(type) || ![8, 15, 16, 24, 32].includes(bpp)) throw bad();
  checkSize(w, h);
  let p = 18 + idLen;
  const cmB = Math.ceil(cmBits / 8), pal = [];
  if (cmType === 1) { for (let i = 0; i < cmLen; i++) { pal.push(color(b, p + i * cmB, cmBits)); } p += cmLen * cmB; }
  const pxB = Math.ceil(bpp / 8), n = w * h, raw = new U8(n * pxB);
  if (type >= 9) {
    let i = 0;
    while (i < n && p < b.length) {
      const c = b[p++], k = (c & 127) + 1;
      if (c & 128) { for (let j = 0; j < k && i < n; j++, i++) raw.set(b.subarray(p, p + pxB), i * pxB); p += pxB; }
      else { const m = Math.min(k, n - i); raw.set(b.subarray(p, p + m * pxB), i * pxB); p += k * pxB; i += m; }
    }
  } else raw.set(b.subarray(p, p + n * pxB));
  const out = new U8(n * 4), bottom = !(desc & 0x20), right = !!(desc & 0x10), mapped = type === 1 || type === 9, grey = type === 3 || type === 11;
  let anyA = false;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const sy = bottom ? h - 1 - y : y, sx = right ? w - 1 - x : x, s = (sy * w + sx) * pxB, d = (y * w + x) * 4;
    let c;
    if (mapped) { const k = pxB === 2 ? raw[s] | (raw[s + 1] << 8) : raw[s]; c = pal[k - cmFirst] || [0, 0, 0, 255]; }
    else if (grey) { const v = raw[s]; c = [v, v, v, pxB === 2 ? raw[s + 1] : 255]; }
    else c = color(raw, s, bpp);
    out[d] = c[0]; out[d + 1] = c[1]; out[d + 2] = c[2]; out[d + 3] = c[3]; if (c[3]) anyA = true;
  }
  /* 32 bits whose alpha is all zero: an old writer's empty alpha, not a picture you can see through */
  if (!anyA) for (let i = 3; i < out.length; i += 4) out[i] = 255;
  return { w, h, rgba: out };
}
function color(b, o, bits) {
  if (bits === 24) return [b[o + 2], b[o + 1], b[o], 255];
  if (bits === 32) return [b[o + 2], b[o + 1], b[o], b[o + 3]];
  if (bits === 15 || bits === 16) { const v = b[o] | (b[o + 1] << 8); return [((v >> 10) & 31) * 255 / 31 | 0, ((v >> 5) & 31) * 255 / 31 | 0, (v & 31) * 255 / 31 | 0, 255]; }
  return [b[o], b[o], b[o], 255];
}

/* ---------- PCX ---------- */
function pcxDecode(b) {
  if (b.length < 128 || b[0] !== 0x0A) throw bad();
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength), bpp = b[3];
  const w = dv.getUint16(8, true) - dv.getUint16(4, true) + 1, h = dv.getUint16(10, true) - dv.getUint16(6, true) + 1;
  const planes = b[65], bpl = dv.getUint16(66, true);
  checkSize(w, h);
  /* (a line is the picture's width in bytes, plus a little padding: one said to be 64 KB long made gigabytes) */
  if (!bpl || !planes || planes > 4 || bpl * planes > 8 * w + 64) throw bad();
  const line = bpl * planes, data = new U8(line * h);
  let p = 128, i = 0;
  if (b[2] === 1) while (i < data.length && p < b.length) { const c = b[p++]; if ((c & 0xC0) === 0xC0) { const k = c & 63, v = b[p++]; data.fill(v, i, Math.min(data.length, i + k)); i += k; } else data[i++] = c; }
  else data.set(b.subarray(128, 128 + data.length));
  const out = new U8(w * h * 4);
  const vga = bpp === 8 && planes === 1 && b.length >= 769 && b[b.length - 769] === 0x0C ? b.subarray(b.length - 768) : null;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const d = (y * w + x) * 4, r0 = y * line;
    let r, g, bl;
    if (bpp === 8 && planes >= 3) { r = data[r0 + x]; g = data[r0 + bpl + x]; bl = data[r0 + 2 * bpl + x]; }
    else if (bpp === 8) { const k = data[r0 + x]; if (vga) { r = vga[k * 3]; g = vga[k * 3 + 1]; bl = vga[k * 3 + 2]; } else r = g = bl = k; }
    else if (bpp === 1) {
      let k = 0; for (let pl = 0; pl < planes; pl++) k |= ((data[r0 + pl * bpl + (x >> 3)] >> (7 - (x & 7))) & 1) << pl;
      if (planes === 1) r = g = bl = k ? 255 : 0; else { r = b[16 + k * 3]; g = b[17 + k * 3]; bl = b[18 + k * 3]; }
    } else if (bpp === 4 || bpp === 2) { const k = (data[r0 + ((x * bpp) >> 3)] >> (8 - bpp - ((x * bpp) & 7))) & ((1 << bpp) - 1); r = b[16 + k * 3]; g = b[17 + k * 3]; bl = b[18 + k * 3]; }
    else throw bad();
    out[d] = r; out[d + 1] = g; out[d + 2] = bl; out[d + 3] = 255;
  }
  return { w, h, rgba: out };
}

/* ---------- Netpbm: P1 to P7 ---------- */
function pnmDecode(b) {
  const kind = b[1] - 48; let p = 2;
  if (b[0] !== 0x50 || kind < 1 || kind > 7) throw bad();
  /* (the bytes a pattern's \s matches, compared as numbers: a pattern run on each character of a text file of numbers
     was most of its time) */
  const ws = c => c === 32 || (c >= 9 && c <= 13) || c === 160;
  const tok = () => {
    for (;;) { while (p < b.length && ws(b[p])) p++; if (b[p] === 0x23) { while (p < b.length && b[p] !== 0x0A && b[p] !== 0x0D) p++; } else break; }
    let s = ''; while (p < b.length && !ws(b[p]) && s.length < 20) s += String.fromCharCode(b[p++]);
    return s;
  };
  let w, h, max = 1, depth = 1, tuple = '';
  if (kind === 7) {
    for (let n = 0; n < 40; n++) { const k = tok(); if (k === 'ENDHDR') break; const v = tok(); if (k === 'WIDTH') w = +v; else if (k === 'HEIGHT') h = +v; else if (k === 'DEPTH') depth = +v; else if (k === 'MAXVAL') max = +v; else if (k === 'TUPLTYPE') tuple = v; }
    p++;
  } else { w = +tok(); h = +tok(); if (kind !== 1 && kind !== 4) max = +tok(); depth = kind === 3 || kind === 6 ? 3 : 1; p++; }
  checkSize(w, h);
  if (!(max >= 1 && max <= 65535) || depth < 1 || depth > 4) throw bad();
  const out = new U8(w * h * 4), wide = max > 255, n = w * h;
  const sc = v => (max === 255 ? v : Math.round(v * 255 / max));
  let i = 0;
  const put = (k, c, v) => { const d = k * 4; if (depth >= 3) { if (c < 3) out[d + c] = v; else out[d + 3] = v; } else if (c === 0) { out[d] = out[d + 1] = out[d + 2] = v; } else out[d + 3] = v; };
  for (let k = 0; k < n; k++) out[k * 4 + 3] = 255;
  if (kind === 1 || kind === 2 || kind === 3) {
    for (let k = 0; k < n; k++) for (let c = 0; c < depth; c++) {
      let v;
      if (kind === 1) { while (p < b.length && b[p] !== 0x30 && b[p] !== 0x31) { if (b[p] === 0x23) while (p < b.length && b[p] !== 0x0A) p++; else p++; } v = b[p++] === 0x31 ? 0 : 255; }
      else { const s = tok(); if (!s) return { w, h, rgba: out }; v = sc(Math.min(max, +s || 0)); }
      put(k, c, v);
    }
  } else if (kind === 4) {
    const row = Math.ceil(w / 8);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const v = (b[p + y * row + (x >> 3)] >> (7 - (x & 7))) & 1; put(y * w + x, 0, v ? 0 : 255); }
  } else {
    const bw = /BLACKANDWHITE/.test(tuple);
    for (let k = 0; k < n; k++) for (let c = 0; c < depth; c++, i++) {
      const o = p + (wide ? i * 2 : i); if (o >= b.length) return { w, h, rgba: out };
      const raw = wide ? (b[o] << 8) | b[o + 1] : b[o];
      put(k, c, bw ? (raw ? 255 : 0) : sc(raw));
    }
    if (depth === 2 || depth === 4) { /* the alpha was put */ }
  }
  return { w, h, rgba: out };
}

/* ---------- Radiance HDR: RGBE, tone-mapped (Reinhard, at the picture's own exposure) ---------- */
function hdrDecode(b) {
  let p = 0, line = '', w = 0, h = 0, flipY = false, flipX = false;
  for (let n = 0; n < 200 && p < b.length; n++) {
    line = ''; while (p < b.length && b[p] !== 0x0A && line.length < 300) line += String.fromCharCode(b[p++]); p++;
    if (n > 0 && line === '') {
      let r = ''; while (p < b.length && b[p] !== 0x0A && r.length < 60) r += String.fromCharCode(b[p++]); p++;
      const m = /^([-+])Y\s+(\d+)\s+([-+])X\s+(\d+)/.exec(r.trim()); if (!m) throw bad();
      h = +m[2]; w = +m[4]; flipY = m[1] === '+'; flipX = m[3] === '-'; break;
    }
    if (/^FORMAT=/.test(line) && !/32-bit_rle_rgbe/.test(line)) throw new Error(t('This HDR picture uses a colour format StellarVisor can’t show yet (XYZ).'));
  }
  checkSize(w, h);
  const rgbe = new U8(w * h * 4);
  for (let y = 0; y < h && p < b.length; y++) {
    const row = rgbe.subarray(y * w * 4, (y + 1) * w * 4);
    if (w >= 8 && w < 32768 && b[p] === 2 && b[p + 1] === 2 && ((b[p + 2] << 8) | b[p + 3]) === w) {
      p += 4;
      for (let c = 0; c < 4; c++) for (let x = 0; x < w && p < b.length;) {
        let n = b[p++];
        if (n > 128) { n -= 128; const v = b[p++]; for (let k = 0; k < n && x < w; k++) row[(x++) * 4 + c] = v; }
        else for (let k = 0; k < n && x < w; k++) row[(x++) * 4 + c] = b[p++];
      }
    } else { row.set(b.subarray(p, p + w * 4)); p += w * 4; }
  }
  /* the light of each pixel read from its four bytes twice (for the exposure, then to draw it), not kept as floating
     point numbers: 12 bytes a pixel more, 1.8 GB for a picture of 150 megapixels. Math.fround keeps the values the
     32-bit floats held, so the picture is the same to the last byte */
  const K = new Float64Array(256); for (let e = 1; e < 256; e++) K[e] = Math.pow(2, e - 136);
  let sum = 0, cnt = 0;
  for (let i = 0; i < rgbe.length; i += 4) {
    const e = rgbe[i + 3]; if (!e) continue;
    const k = K[e], L = .2126 * Math.fround(rgbe[i] * k) + .7152 * Math.fround(rgbe[i + 1] * k) + .0722 * Math.fround(rgbe[i + 2] * k); if (L > 0) { sum += Math.log(L + 1e-6); cnt++; }
  }
  const key = .18 / (cnt ? Math.exp(sum / cnt) : 1), out = new U8(w * h * 4);
  const g = v => { v *= key; v = v / (1 + v); return Math.round(Math.pow(Math.max(0, v), 1 / 2.2) * 255); };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const sy = flipY ? h - 1 - y : y, sx = flipX ? w - 1 - x : x, i = (sy * w + sx) * 4, d = (y * w + x) * 4, e = rgbe[i + 3], k = K[e];
    out[d] = e ? g(Math.fround(rgbe[i] * k)) : 0; out[d + 1] = e ? g(Math.fround(rgbe[i + 1] * k)) : 0; out[d + 2] = e ? g(Math.fround(rgbe[i + 2] * k)) : 0; out[d + 3] = 255;
  }
  return { w, h, rgba: out, hdr: true };
}

/* ---------- QOI ---------- */
function qoiDecode(b) {
  if (ascii(b, 0, 4) !== 'qoif' || b.length < 22) throw bad();
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength), w = dv.getUint32(4), h = dv.getUint32(8);
  checkSize(w, h);
  const out = new U8(w * h * 4), idx = new U8(256);
  let r = 0, g = 0, bl = 0, a = 255, p = 14, run = 0;
  for (let d = 0; d < out.length; d += 4) {
    if (run) run--;
    else if (p < b.length - 8) {
      const c = b[p++];
      if (c === 0xFE) { r = b[p++]; g = b[p++]; bl = b[p++]; }
      else if (c === 0xFF) { r = b[p++]; g = b[p++]; bl = b[p++]; a = b[p++]; }
      else if ((c & 0xC0) === 0x00) { const k = c * 4; r = idx[k]; g = idx[k + 1]; bl = idx[k + 2]; a = idx[k + 3]; }
      else if ((c & 0xC0) === 0x40) { r = (r + ((c >> 4) & 3) - 2) & 255; g = (g + ((c >> 2) & 3) - 2) & 255; bl = (bl + (c & 3) - 2) & 255; }
      else if ((c & 0xC0) === 0x80) { const c2 = b[p++], dg = (c & 63) - 32; r = (r + dg - 8 + ((c2 >> 4) & 15)) & 255; g = (g + dg) & 255; bl = (bl + dg - 8 + (c2 & 15)) & 255; }
      else run = c & 63;
      const k = ((r * 3 + g * 5 + bl * 7 + a * 11) % 64) * 4; idx[k] = r; idx[k + 1] = g; idx[k + 2] = bl; idx[k + 3] = a;
    }
    out[d] = r; out[d + 1] = g; out[d + 2] = bl; out[d + 3] = a;
  }
  return { w, h, rgba: out };
}

/* ---------- any of them ---------- */
async function decodeAny(b, name, page, env) {
  const k = sniff(b, name);
  if (k === 'bigtiff') throw new Error(t('This TIFF is a BigTIFF, which StellarVisor can’t read yet.'));
  if (k === 'tiff') return tiffDecode(b, page, env);
  if (k === 'psd') return psdDecode(b);
  if (k === 'tga') return tgaDecode(b);
  if (k === 'pcx') return pcxDecode(b);
  if (k === 'pnm') return pnmDecode(b);
  if (k === 'hdr') return hdrDecode(b);
  if (k === 'qoi') return qoiDecode(b);
  throw bad();
}
/* a file cut short or lying about where its parts are ends in the engine's own words ("Offset is outside the bounds
   of the DataView"), and memory refused in "Array buffer allocation failed": said as the viewer says them */
async function decode(bytes, name, page = 0, env = {}) {
  const b = bytes instanceof U8 ? bytes : new U8(bytes);
  try { return await decodeAny(b, name, page, env); }
  catch (e) {
    if (e instanceof RangeError && /alloc|typed array length|array buffer length|memory/i.test(e.message)) throw new Error(t('This picture is too large: StellarVisor shows pictures of up to 150 megapixels.'));
    throw e instanceof RangeError || e instanceof TypeError ? bad() : e;
  }
}

/* ---------- in the viewer ---------- */
/* a JPEG inside a TIFF, through the webview */
async function jpegPixels(bytes) {
  const bmp = await createImageBitmap(new Blob([bytes], { type: 'image/jpeg' }));
  const cv = document.createElement('canvas'); cv.width = bmp.width; cv.height = bmp.height;
  const c = cv.getContext('2d'); c.drawImage(bmp, 0, 0); bmp.close && bmp.close();
  const px = c.getImageData(0, 0, cv.width, cv.height); cv.width = cv.height = 0;
  return { w: px.width, h: px.height, rgba: px.data };
}
async function toPng(px) {
  const cv = document.createElement('canvas'); cv.width = px.w; cv.height = px.h;
  const c = cv.getContext('2d'); if (!c) throw new Error(t('This picture is too large: StellarVisor shows pictures of up to 150 megapixels.'));
  c.putImageData(new ImageData(new Uint8ClampedArray(px.rgba.buffer, px.rgba.byteOffset, px.w * px.h * 4), px.w, px.h), 0, 0);
  const blob = await new Promise(ok => cv.toBlob(ok, 'image/png'));
  cv.width = cv.height = 0;
  if (!blob) throw new Error(t('This picture is too large: StellarVisor shows pictures of up to 150 megapixels.'));
  return blob;
}
/* what each picture's URL came from (its bytes, for another page) */
const info = new Map();
async function open(bytes, name) {
  const b = bytes instanceof U8 ? bytes : new U8(bytes instanceof ArrayBuffer ? bytes : await new Response(bytes).arrayBuffer());
  const px = await decode(b, name, 0, { jpeg: jpegPixels });
  const url = URL.createObjectURL(await toPng(px));
  info.set(url, { b: px.pages > 1 ? b : null, name, page: px.page || 0, pages: px.pages || 1, layers: px.layers || null, rebuilt: !!px.rebuilt, hdr: !!px.hdr });
  /* a URL let go elsewhere (the document closed) is forgotten at the next one opened */
  if (info.size > 24) for (const k of [...info.keys()].slice(0, info.size - 24)) info.delete(k);
  return url;
}
const esc = s => (R.esc ? R.esc(s) : String(s));
const ic = n => (R.ic ? R.ic(n) : '');
let turning = false;
async function turn(d, to) {
  const e = info.get(d.url); if (!e || !e.b || turning || d.ie) return;
  const page = Math.max(0, Math.min(e.pages - 1, to)); if (page === e.page) return;
  turning = true;
  const old = d.url;
  try {
    const px = await decode(e.b, e.name, page, { jpeg: jpegPixels });
    const url = URL.createObjectURL(await toPng(px));
    /* the document closed (or edited) while the page was made: its picture is not given back to it */
    if (d.url !== old || d.ie) { URL.revokeObjectURL(url); return; }
    info.set(url, Object.assign({}, e, { page })); info.delete(old);
    d.url = url; URL.revokeObjectURL(old);
    if (R.reader && R.reader.redraw) R.reader.redraw(d);
  } catch (err) { if (R.toast) R.toast(t("Couldn't show this page"), { sub: String((err && err.message) || err), sound: 'error' }); }
  finally { turning = false; }
}
function decorate(d, body) {
  const e = d && d.url && info.get(d.url), box = body && body.querySelector('.imgv');
  if (!e || !box) return;
  if (e.pages > 1) {
    const bar = document.createElement('div');
    bar.className = 'rs-pages'; bar.setAttribute('role', 'group'); bar.setAttribute('aria-label', t('Pages'));
    bar.innerHTML = `<button class="tb" data-rs="-1" ${e.page ? '' : 'disabled'} title="${esc(t('Previous page'))}" aria-label="${esc(t('Previous page'))}"><span class="rs-prev">${ic('chev')}</span></button><span>${esc(t('Page {n} of {total}', { n: R.num ? R.num(e.page + 1) : e.page + 1, total: R.num ? R.num(e.pages) : e.pages }))}</span><button class="tb" data-rs="1" ${e.page < e.pages - 1 ? '' : 'disabled'} title="${esc(t('Next page'))}" aria-label="${esc(t('Next page'))}">${ic('chev')}</button>`;
    bar.addEventListener('click', ev => { const btn = ev.target.closest('[data-rs]'); if (btn) { ev.stopPropagation(); turn(d, e.page + +btn.dataset.rs); } });
    bar.addEventListener('pointerdown', ev => ev.stopPropagation());
    box.appendChild(bar);
  }
  if (e.layers && e.layers.length) {
    const pane = document.createElement('details');
    pane.className = 'rs-layers'; pane.open = false;
    pane.innerHTML = `<summary>${ic('pages')}<b>${esc(e.layers.length === 1 ? t('{n} layer', { n: 1 }) : t('{n} layers', { n: R.num ? R.num(e.layers.length) : e.layers.length }))}</b></summary>
      ${e.rebuilt ? `<p class="rs-note">${esc(t('This file was saved without its flattened picture: what you see is made from its visible layers, without their effects.'))}</p>` : ''}
      <ol>${e.layers.map(l => `<li class="${l.hidden ? 'off' : ''}${l.folder ? ' dir' : ''}" style="--dp:${Math.min(l.depth, 8)}" title="${esc(l.name)}"><i aria-hidden="true">${l.folder ? '▾' : l.hidden ? '○' : '●'}</i><span>${esc(l.name)}</span><small>${l.hidden ? esc(t('Hidden')) : `${esc(t(l.blend))}${l.opacity < 100 ? ` · ${l.opacity} %` : ''}`}</small></li>`).join('')}</ol>`;
    pane.addEventListener('pointerdown', ev => ev.stopPropagation());
    pane.addEventListener('wheel', ev => ev.stopPropagation());
    box.appendChild(pane);
  }
  if (e.hdr) {
    const note = document.createElement('div');
    note.className = 'ph-note'; note.setAttribute('role', 'note');
    note.innerHTML = `<span>${esc(t('High dynamic range, tone-mapped for the screen'))}</span>`;
    box.appendChild(note);
  }
}
/* the blend modes' names, for the translations (shown as t(name)) */
void [t('Normal'), t('Darken'), t('Multiply'), t('Color burn'), t('Linear burn'), t('Darker color'), t('Lighten'), t('Screen'), t('Color dodge'), t('Linear dodge'), t('Lighter color'), t('Overlay'), t('Soft light'), t('Hard light'), t('Vivid light'), t('Linear light'), t('Pin light'), t('Hard mix'), t('Difference'), t('Exclusion'), t('Subtract'), t('Divide'), t('Hue'), t('Saturation'), t('Color'), t('Luminosity'), t('Pass through'), t('Dissolve')];

/* a picture let go (its document closed, js/app.js's freeDoc): the file a TIFF's other pages are made from goes with it */
const forget = url => { info.delete(url); };
R.raster = { wants, open, decorate, decode, sniff, packBits, lzw, forget, exts: Object.keys(KIND) };
})();
