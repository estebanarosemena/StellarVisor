/* StellarVisor · fonts (.ttf, .otf, .woff, .woff2).
   The font is loaded into the page with the FontFace API (from its bytes, nothing installed), and its tables are read
   for what it says about itself: names, version, designer, license, how many glyphs, its weights and whether it is a
   variable font. WOFF tables are unpacked with the browser's zlib; WOFF2 (Brotli) shows the font without its tables. */
(() => {
const R = window.R = window.R || {};
let fontN = 0;

/* the table directory of an sfnt (TrueType / OpenType), a WOFF, or the first font of a collection */
async function tables(buf) {
  const b = new Uint8Array(buf), dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const tag = String.fromCharCode(b[0], b[1], b[2], b[3]);
  const out = {};
  if (tag === 'wOFF') {
    const n = dv.getUint16(12);
    for (let i = 0; i < n; i++) {
      const p = 44 + i * 20, t = String.fromCharCode(...b.subarray(p, p + 4)), off = dv.getUint32(p + 4), comp = dv.getUint32(p + 8), orig = dv.getUint32(p + 12);
      out[t] = { off, comp, orig, woff: true };
    }
    /* unpacked no further than the size the table says it has (16 MB at most): a few KB that inflate to gigabytes
       never fill the memory */
    const read = async t => {
      const e = out[t]; if (!e) return null;
      const raw = b.subarray(e.off, e.off + e.comp);
      if (e.comp >= e.orig) return new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
      if (e.orig > 16 << 20) return null;
      const rd = new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate')).getReader(), u = new Uint8Array(e.orig);
      let n = 0;
      for (;;) {
        const { done, value } = await rd.read(); if (done) break;
        const k = Math.min(value.length, u.length - n); u.set(value.subarray(0, k), n); n += k;
        if (n >= u.length) { rd.cancel().catch(() => {}); break; }
      }
      return new DataView(u.buffer, 0, n);
    };
    return { kind: 'WOFF', read };
  }
  if (tag === 'wOF2') return { kind: 'WOFF2', read: async () => null };
  let base = 0;
  if (tag === 'ttcf') base = dv.getUint32(12);
  const n = dv.getUint16(base + 4);
  for (let i = 0; i < n; i++) {
    const p = base + 12 + i * 16, t = String.fromCharCode(...b.subarray(p, p + 4));
    out[t] = { off: dv.getUint32(p + 8), len: dv.getUint32(p + 12) };
  }
  const read = async t => { const e = out[t]; return e && e.off + e.len <= b.length ? new DataView(b.buffer, b.byteOffset + e.off, e.len) : null; };
  return { kind: out.CFF || out.CFF2 ? 'OpenType (CFF)' : tag === 'ttcf' ? R.t('TrueType collection') : 'TrueType', read };
}

/* the 'name' table: Windows Unicode names first (English, then any), then Mac Roman */
function names(v) {
  const out = {};
  if (!v) return out;
  const count = v.getUint16(2), strOff = v.getUint16(4), recs = [];
  for (let i = 0; i < count && 6 + (i + 1) * 12 <= v.byteLength; i++) {
    const p = 6 + i * 12;
    recs.push({ plat: v.getUint16(p), enc: v.getUint16(p + 2), lang: v.getUint16(p + 4), id: v.getUint16(p + 6), len: v.getUint16(p + 8), off: v.getUint16(p + 10) });
  }
  const text = r => {
    const s = strOff + r.off; if (s + r.len > v.byteLength) return '';
    if (r.plat === 3 || r.plat === 0) { let t = ''; for (let i = 0; i + 1 < r.len; i += 2) t += String.fromCharCode(v.getUint16(s + i)); return t; }
    let t = ''; for (let i = 0; i < r.len; i++) t += String.fromCharCode(v.getUint8(s + i)); return t;
  };
  const rank = r => (r.plat === 3 ? 0 : r.plat === 0 ? 1 : 2) * 2 + (r.lang === 0x409 || (r.plat === 1 && r.lang === 0) ? 0 : 1);
  for (const r of recs.sort((a, b) => rank(a) - rank(b))) if (!(r.id in out)) { const t = text(r).replace(/\u0000/g, '').trim(); if (t) out[r.id] = t; }
  return out;
}

async function open(buf, fileName) {
  /* what the font says about itself: a damaged table only loses its part, the font still shows */
  let t = { kind: R.t('Font'), read: async () => null }, nm = {}, maxp = null, os2 = null, fvar = null;
  try { t = await tables(buf); } catch {}
  try { nm = names(await t.read('name').catch(() => null)); } catch { nm = {}; }
  maxp = await t.read('maxp').catch(() => null); os2 = await t.read('OS/2').catch(() => null); fvar = await t.read('fvar').catch(() => null);
  const axes = [];
  if (fvar && fvar.byteLength >= 16) try {
    const off = fvar.getUint16(4), n = fvar.getUint16(8), size = fvar.getUint16(10);
    for (let i = 0; i < n && size >= 16 && off + (i + 1) * size <= fvar.byteLength; i++) {
      const p = off + i * size, tag = String.fromCharCode(fvar.getUint8(p), fvar.getUint8(p + 1), fvar.getUint8(p + 2), fvar.getUint8(p + 3));
      axes.push({ tag, min: fvar.getInt32(p + 4) / 65536, def: fvar.getInt32(p + 8) / 65536, max: fvar.getInt32(p + 12) / 65536 });
    }
  } catch {}
  const family = `sr-font-${++fontN}`;
  const face = new FontFace(family, buf);
  await face.load();
  document.fonts.add(face);
  const stem = String(fileName || '').replace(/\.[^.]+$/, '');
  return {
    family, face, kind: t.kind,
    name: nm[16] || nm[1] || stem, style: nm[17] || nm[2] || '', full: nm[4] || '', version: (nm[5] || '').replace(/^Version\s*/i, ''),
    copyright: nm[0] || '', maker: nm[8] || '', designer: nm[9] || '', license: nm[13] || '', url: nm[11] || nm[14] || '',
    glyphs: maxp && maxp.byteLength >= 6 ? maxp.getUint16(4) : 0, weight: os2 && os2.byteLength > 6 ? os2.getUint16(4) : 0, axes,
  };
}

R.font = { open };
})();
