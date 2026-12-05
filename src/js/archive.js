/* StellarVisor · archives other than ZIP in the Archives viewer (R.archive): TAR (also .tar.gz/.tgz, read here),
   a lone .gz (the one file inside), and through libarchive.js (vendor/libarchive, the comic viewer's decoder, loaded
   the first time one opens): 7-Zip, RAR, .tar.bz2/.tbz2, .tar.xz/.txz, CAB, ISO, CPIO, .deb (ar), XAR and LHA.
   The kind is told by the file's first bytes, not its name.
   open() gives what js/app.js's openZip reads from R.zip: { all: [{ name, size, full, when, locked }], read(entry),
   packed } (sizes in bytes; when in ms). Each entry is read on its own when it is opened or saved; a compressed TAR
   of up to 384 MB unpacked is unpacked once in memory, a bigger one goes through libarchive. libarchive's worker holds
   a copy of the archive while it reads and is let go after half a minute without a read; an archive of up to 256 MB
   unpacked is unpacked whole at its third read (extracting everything, one entry after another, would otherwise
   decompress a solid 7-Zip from its start for every file). The TAR reader is pure (tools/test.mjs). */
'use strict';
(() => {
const R = window.R = window.R || {};
const t = (s, v) => (R.t ? R.t(s, v) : s);
const U8 = Uint8Array;
const u8 = b => (b instanceof U8 ? b : ArrayBuffer.isView(b) ? new U8(b.buffer, b.byteOffset, b.byteLength) : new U8(b));
const ascii = (b, a, n) => { let s = ''; for (let i = a; i < a + n && i < b.length; i++) s += String.fromCharCode(b[i]); return s; };
const MAX_ENTRIES = 200000;
const GZ_WHOLE = 384 * 1048576;      /* a .tar.gz unpacked here up to this; past it libarchive reads it entry by entry */
const ONE_MAX = 1024 * 1048576;      /* a lone .gz is unpacked up to this */
const CACHE_MAX = 256 * 1048576;     /* libarchive: unpacked whole (and kept a while) up to this */

/* ---------- what it is ---------- */
function sniff(buf) {
  const b = u8(buf);
  if (b.length < 4) return null;
  if (b[0] === 0x50 && b[1] === 0x4B) return 'zip';
  if (b[0] === 0x1F && b[1] === 0x8B) return 'gz';
  if (ascii(b, 0, 4) === 'Rar!') return 'rar';
  if (b[0] === 0x37 && b[1] === 0x7A && b[2] === 0xBC && b[3] === 0xAF) return '7z';
  if (ascii(b, 0, 3) === 'BZh') return 'bz2';
  if (b[0] === 0xFD && ascii(b, 1, 4) === '7zXZ') return 'xz';
  if (ascii(b, 0, 4) === 'MSCF') return 'cab';
  if (ascii(b, 0, 8) === '!<arch>\n') return 'ar';
  if (ascii(b, 0, 4) === 'xar!') return 'xar';
  if (/^07070[127]$/.test(ascii(b, 0, 6)) || (b[0] === 0xC7 && b[1] === 0x71) || (b[0] === 0x71 && b[1] === 0xC7)) return 'cpio';
  if (b.length > 0x8006 && ascii(b, 0x8001, 5) === 'CD001') return 'iso';
  if (b.length >= 21 && ascii(b, 2, 3) === '-lh' && b[6] === 0x2D) return 'lha';
  if (isTar(b)) return 'tar';
  return null;
}

/* ---------- TAR (ustar, GNU long names, pax headers) ---------- */
const octal = (b, o, n) => {
  /* GNU's base-256 for big numbers: the first byte's high bit set */
  if (b[o] & 0x80) { let v = b[o] & 0x3F; for (let i = 1; i < n; i++) v = v * 256 + b[o + i]; return v; }
  let s = ''; for (let i = o; i < o + n && b[i]; i++) s += String.fromCharCode(b[i]);
  s = s.trim(); return /^[0-7]+$/.test(s) ? parseInt(s, 8) : s ? NaN : 0;
};
function sumOk(b, o) {
  if (o + 512 > b.length) return false;
  const want = octal(b, o + 148, 8); if (!Number.isFinite(want)) return false;
  let s = 0; for (let i = 0; i < 512; i++) s += i >= 148 && i < 156 ? 32 : b[o + i];
  return s === want;
}
const zero = (b, o) => { for (let i = o; i < o + 512 && i < b.length; i++) if (b[i]) return false; return true; };
const isTar = b => b.length >= 512 && !zero(b, 0) && sumOk(b, 0);
const utf8 = new TextDecoder('utf-8', { fatal: false });
const str = (b, o, n) => { let e = o; while (e < o + n && e < b.length && b[e]) e++; return utf8.decode(b.subarray(o, e)); };
/* a pax header: "len key=value\n" records */
function pax(b, o, n) {
  const out = {}; let p = o; const end = Math.min(b.length, o + n);
  while (p < end) {
    /* (the length is a few digits: a header of megabytes without a space is not read whole as one) */
    let sp = p; while (sp < end && sp - p < 24 && b[sp] !== 0x20) sp++;
    const len = parseInt(ascii(b, p, sp - p), 10); if (!(len > 0) || p + len > end) break;
    const rec = utf8.decode(b.subarray(sp + 1, p + len - 1)), eq = rec.indexOf('=');
    if (eq > 0) out[rec.slice(0, eq)] = rec.slice(eq + 1);
    p += len;
  }
  return out;
}
/* every regular file: { name, off, full, when } (links, folders and devices are left out); a damaged header stops the
   list there (what came before is kept). damaged is said when it stopped early */
function tarList(buf) {
  const b = u8(buf), files = [];
  let o = 0, longName = null, ext = null, glob = {}, damaged = false;
  while (o + 512 <= b.length && files.length < MAX_ENTRIES) {
    if (zero(b, o)) break;
    if (!sumOk(b, o)) { damaged = true; break; }
    const type = String.fromCharCode(b[o + 156] || 48), size = octal(b, o + 124, 12);
    if (!Number.isFinite(size) || size < 0) { damaged = true; break; }
    const data = o + 512, next = data + Math.ceil(size / 512) * 512;
    if (type === 'L') longName = str(b, data, size);
    else if (type === 'x') ext = pax(b, data, size);
    else if (type === 'g') glob = Object.assign(glob, pax(b, data, size));
    else if (type === 'K') { /* a long link name: links are left out */ }
    else {
      const ustar = ascii(b, o + 257, 5) === 'ustar', pre = ustar ? str(b, o + 345, 155) : '';
      let name = (ext && ext.path) || longName || (pre ? `${pre}/${str(b, o, 100)}` : str(b, o, 100));
      const full = ext && ext.size && /^\d+$/.test(ext.size) ? +ext.size : size;
      const mt = ext && ext.mtime ? parseFloat(ext.mtime) : glob.mtime ? parseFloat(glob.mtime) : octal(b, o + 136, 12);
      if ((type === '0' || type === '7' || b[o + 156] === 0) && !name.endsWith('/')) {
        if (data + full > b.length) { damaged = true; break; }
        files.push({ name: name.replace(/\\/g, '/').replace(/^\.\//, ''), off: data, full, size: full, when: Number.isFinite(mt) && mt > 0 ? Math.round(mt * 1000) : 0, locked: false });
      }
      longName = null; ext = null;
      o = data + Math.ceil(full / 512) * 512; continue;
    }
    o = next;
  }
  return { files, damaged };
}
function tarOpen(buf) {
  const b = u8(buf), { files } = tarList(b);
  if (!files.length && !isTar(b)) throw new Error(t("The archive is damaged or StellarVisor can't read it."));
  return { kind: 'tar', all: files, packed: b.length, read: async f => b.slice(f.off, f.off + f.full), close() {} };
}

/* ---------- gzip: through the webview's own DecompressionStream, with a ceiling ---------- */
/* the packed bytes go in 64 KB at a time, each when the last has been read: written whole in one go, the webview
   unpacked all of it before the first read could stop it (a small .gz of zeros grew to gigabytes in memory) */
const FEED = 65536;
function unpacker(buf) {
  const ds = new DecompressionStream('gzip'), w = ds.writable.getWriter(), b = u8(buf);
  (async () => { for (let p = 0; p < b.length; p += FEED) { await w.ready; await w.write(b.subarray(p, p + FEED)); } await w.close(); })().catch(() => {});
  return ds.readable.getReader();
}
/* (hint: the size the gzip trailer gives, when it can be believed: what is unpacked goes straight into one buffer of
   that size, instead of pieces copied into a second one at the end, twice the memory) */
async function gunzip(buf, max, hint = 0) {
  const r = unpacker(buf), parts = []; let n = 0, out = hint > 0 && hint <= max && hint <= u8(buf).length * 1100 ? new U8(hint) : null;
  for (;;) {
    let x; try { x = await r.read(); } catch { if (n) break; throw new Error(t('The file is damaged.')); }
    if (x.done) break;
    const v = x.value;
    if (n + v.length > max) { r.cancel().catch(() => {}); const e = new Error('too_big_part'); e.big = true; throw e; }
    if (out && n + v.length <= out.length) out.set(v, n);
    else { if (out) { parts.push(out.subarray(0, n)); out = null; } parts.push(v); }
    n += v.length;
  }
  if (out) return n === out.length ? out : out.slice(0, n);
  const all = new U8(n); let p = 0; for (const x of parts) { all.set(x, p); p += x.length; }
  return all;
}
/* the size a gzip trailer gives (modulo 4 GB) */
const gzSize = b => (b.length >= 18 ? (b[b.length - 4] | (b[b.length - 3] << 8) | (b[b.length - 2] << 16) | (b[b.length - 1] << 24)) >>> 0 : 0);
/* the first bytes unpacked only (is a TAR inside?) */
async function gzHead(buf, want = 1024) {
  const r = unpacker(buf), parts = []; let n = 0;
  try { while (n < want) { const x = await r.read(); if (x.done) break; parts.push(x.value); n += x.value.length; } } catch { /* damaged further on */ }
  r.cancel().catch(() => {});
  const out = new U8(n); let p = 0; for (const x of parts) { out.set(x, p); p += x.length; }
  return out;
}
/* the gzip header's own name of the file inside (FNAME), else the archive's name without .gz */
function gzName(b, name) {
  const base = String(name || 'file').split(/[\\/]/).pop();
  if (b[3] & 8) {
    let p = 10; if (b[3] & 4) p += 2 + (b[10] | (b[11] << 8));
    let e = p; while (e < b.length && e < p + 1024 && b[e]) e++;
    const s = new TextDecoder('latin1').decode(b.subarray(p, e)).split(/[\\/]/).pop().trim();
    if (s && e < b.length) return s;
  }
  return /\.tgz$/i.test(base) ? base.replace(/\.tgz$/i, '.tar') : base.replace(/\.gz$/i, '') || 'file';
}
async function gzOpen(buf, name) {
  const b = u8(buf), head = await gzHead(b);
  /* nothing came out: a damaged file, or the .gz of an empty one (listed, empty, as it is) */
  if (!head.length) await gunzip(b, 1);
  if (isTar(head)) {
    try { const tar = await gunzip(b, GZ_WHOLE, gzSize(b)); const z = tarOpen(tar); z.packed = b.length; z.kind = 'tgz'; return z; }
    catch (e) { if (!e.big) throw e; return libOpen(b, name); }
  }
  /* one file: its size from the trailer (modulo 4 GB), read when it is opened */
  const isize = gzSize(b);
  const mt = (b[4] | (b[5] << 8) | (b[6] << 16) | (b[7] << 24)) >>> 0;
  const f = { name: gzName(b, name), size: b.length, full: isize, when: mt ? mt * 1000 : 0, locked: false };
  return { kind: 'gz', all: [f], packed: b.length, read: () => gunzip(b, ONE_MAX, isize).catch(e => { throw e.big ? new Error(t('The file inside is too large to open (more than 1 GB).')) : e; }), close() {} };
}

/* ---------- everything else: libarchive.js in its worker ---------- */
const V = p => new URL(`vendor/${p}`, document.baseURI).href;
let libP = null;
const lib = () => libP || (libP = import(V('libarchive/libarchive.js')).then(m => { m.Archive.init({ workerUrl: V('libarchive/worker-bundle.js') }); return m.Archive; }, e => { libP = null; throw e; }));
async function libOpen(buf, name) {
  const file = new File([u8(buf)], String(name || 'archive').split(/[\\/]/).pop() || 'archive');
  const Archive = await lib();
  let a = null, idle = 0, cache = null, cacheT = 0, reads = 0, busy = Promise.resolve();
  const bad = () => new Error(t("The archive is damaged or StellarVisor can't read it."));
  const live = async () => { if (!a) a = await Archive.open(file); clearTimeout(idle); idle = setTimeout(close, 30000); return a; };
  function close() { clearTimeout(idle); const x = a; a = null; if (x) { try { x.close(); } catch { /* already let go */ } } }
  let list, locked = false;
  try {
    const arc = await live();
    try { locked = (await arc.hasEncryptedData()) === true; } catch { locked = false; }
    list = await arc.getFilesArray();
  } catch (e) { close(); throw bad(); }
  const all = [];
  for (const { file: f, path } of list) {
    if (!f || typeof f !== 'object' || all.length >= MAX_ENTRIES) continue;
    /* no date: the one libarchive.js gives (lastModified) is only the fraction of a second of it (archive_entry_mtime_nsec),
       and was shown as a day of January 1970 */
    const full = +f.size || 0;
    all.push({ name: `${path || ''}${f.name}`, size: full, full, when: 0, locked, ref: `${path || ''}${f.name}`, f });
  }
  if (!all.length) { close(); throw new Error(t('There are no files in this archive.')); }
  const total = all.reduce((s, f) => s + f.full, 0);
  const dropCache = () => { cache = null; };
  async function readOne(e) {
    if (e.locked) throw new Error('locked');
    reads++;
    if (cache) { clearTimeout(cacheT); cacheT = setTimeout(dropCache, 120000); const blob = cache.get(e.ref); if (blob) return new U8(await blob.arrayBuffer()); }
    if (reads >= 3 && total <= CACHE_MAX && !cache) {
      /* the whole archive once: libarchive lets its worker go after it (extractFiles ends it), so it is opened again later */
      const arc = await live(), tree = await arc.extractFiles(), m = new Map();
      a = null; clearTimeout(idle);
      const walk = (o, pre) => { for (const k of Object.keys(o)) { const v = o[k]; if (v instanceof Blob) m.set(pre + k, v); else if (v && typeof v === 'object') walk(v, `${pre}${k}/`); } };
      walk(tree, '');
      cache = m; cacheT = setTimeout(dropCache, 120000);
      const blob = m.get(e.ref); if (blob) return new U8(await blob.arrayBuffer());
    }
    const arc = await live();
    const out = await arc.extractSingleFile(e.ref);
    if (!out) throw bad();
    return new U8(await out.arrayBuffer());
  }
  /* one read at a time (the worker answers one), each after the last */
  const read = e => { const p = busy.then(() => readOne(e)); busy = p.catch(() => {}); return p.catch(err => { throw err && (err.message === 'locked' || /too large/.test(err.message)) ? err : bad(); }); };
  return { kind: 'lib', all, packed: file.size, read, close: () => { close(); dropCache(); } };
}

/* ---------- open ---------- */
/* what the viewer reads: never a ZIP (the app's own reader opens those) */
async function open(buf, name = '') {
  const b = u8(buf), kind = sniff(b);
  if (kind === 'tar') return tarOpen(b);
  if (kind === 'gz') return gzOpen(b, name);
  if (kind === 'bz2' || kind === 'xz') {
    try { return await libOpen(b, name); }
    catch { throw new Error(t('This compressed file holds one file, not an archive: StellarVisor opens .tar.bz2 and .tar.xz archives, not lone .bz2 or .xz files yet.')); }
  }
  if (kind && kind !== 'zip') return libOpen(b, name);
  throw new Error(t("It isn't an archive StellarVisor can read (ZIP, 7z, RAR, TAR, GZ, BZ2, XZ, CAB or ISO)."));
}
/* the archive's name without its extensions, for the folder everything is extracted into */
const stem = name => String(name || '').replace(/\.(tar\.(gz|bz2|xz|zst|lz|lzma|z)|tgz|tbz2?|txz|zip|7z|rar|tar|gz|bz2|xz|cab|iso|cpio|deb|xar|lzh|lha)$/i, '') || String(name || '');

R.archive = { sniff, open, stem, tarList, isTar, gzName, lib: libOpen };
})();
