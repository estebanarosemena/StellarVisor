/* StellarVisor · Windows programs and libraries (.exe, .dll, .sys, .ocx, .scr, .cpl), looked into and never run.
   A reader of its own for the PE format: the DOS and PE headers, 32 or 64 bits, the kind of program, when it was
   built, its protections (ASLR, DEP, CFG…) in plain words, its sections with how random their bytes are (packed or
   compressed code is close to 8 bits a byte), the libraries and functions it uses (delay-loaded too) and the ones it
   offers, .NET's header, its resources (the version strings, the manifest and what it asks Windows for, the icon),
   the debug information's PDB path and any data after its end. The Authenticode signature (js/cert.js reads its
   PKCS #7) says who signed it; the file's digest is worked out here with Web Crypto and compared with the signed one,
   and the signature itself is checked against the signer's certificate. Whether Windows trusts that certificate (its
   root, revocation) isn't checked here, and the page says so. Every offset and count is checked: a damaged file
   shows what could be read. The parser is pure (tools/test.mjs). */
'use strict';
(() => {
const R = window.R = window.R || {};
const t = (s, v) => R.t(s, v);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const loc = () => (R.i18n ? R.i18n.locale : 'en-US');
const ICON = n => (R.ic ? R.ic(n) : '');
const size = b => (R.bytes ? R.bytes(b) : `${b} B`);
const hx = (v, w = 8) => `0x${(typeof v === 'bigint' ? v.toString(16) : (v >>> 0).toString(16)).toUpperCase().padStart(w, '0')}`;

/* ---------- reading, every offset checked ---------- */
function reader(u8) {
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength), n = u8.length;
  const oob = o => { throw new RangeError(`pe: offset ${o} past the end`); };
  return {
    n, u8,
    b: o => (o >= 0 && o < n ? u8[o] : oob(o)),
    u16: o => (o >= 0 && o + 2 <= n ? dv.getUint16(o, true) : oob(o)),
    u32: o => (o >= 0 && o + 4 <= n ? dv.getUint32(o, true) : oob(o)),
    u64: o => (o >= 0 && o + 8 <= n ? dv.getBigUint64(o, true) : oob(o)),
    ascii: (o, max = 512) => { if (o < 0 || o >= n) oob(o); let s = ''; for (let i = o; i < n && i < o + max && u8[i]; i++) s += String.fromCharCode(u8[i]); return s; },
    utf16: (o, end, max = 4096) => { let s = ''; for (let i = o; i + 1 < Math.min(end, n) && s.length < max; i += 2) { const c = dv.getUint16(i, true); if (!c) break; s += String.fromCharCode(c); } return s; },
  };
}
const MACHINE = { 0x14c: 'x86', 0x8664: 'x64', 0xaa64: 'ARM64', 0x1c0: 'ARM', 0x1c4: 'ARM Thumb-2', 0x200: 'Itanium', 0xa641: 'ARM64EC', 0xa64e: 'ARM64X', 0x5064: 'RISC-V 64', 0x5032: 'RISC-V 32', 0xebc: 'EFI Byte Code', 0x6264: 'LoongArch 64', 0: '—' };
const SUBSYS = () => ({ 1: t('Native (driver or system)'), 2: t('Windows, with windows'), 3: t('Console'), 5: 'OS/2', 7: 'POSIX', 9: 'Windows CE', 10: t('EFI application'), 11: t('EFI boot driver'), 12: t('EFI runtime driver'), 13: 'EFI ROM', 14: 'Xbox', 16: t('Boot application') });
const DIRS = ['export', 'import', 'resource', 'exception', 'security', 'reloc', 'debug', 'arch', 'globalptr', 'tls', 'loadconfig', 'boundimport', 'iat', 'delayimport', 'clr', 'reserved'];

/* ---------- the file ---------- */
function parse(buf) {
  const u8 = buf instanceof Uint8Array ? buf : new Uint8Array(buf), r = reader(u8);
  if (u8.length < 64 || u8[0] !== 0x4d || u8[1] !== 0x5a) throw new Error(t('It isn’t a Windows program: it has no MZ header.'));
  const lfanew = r.u32(0x3c);
  if (lfanew < 4 || lfanew + 24 > u8.length || r.u32(lfanew) !== 0x4550) throw new Error(t('It’s an old DOS program, or it’s damaged: it has no PE header.'));
  const P = { size: u8.length, warn: [], lfanew };
  const coff = lfanew + 4;
  P.machine = r.u16(coff); P.machineName = MACHINE[P.machine] || hx(P.machine, 4);
  const nsec = r.u16(coff + 2); P.timestamp = r.u32(coff + 4);
  const optSize = r.u16(coff + 16); P.chars = r.u16(coff + 18);
  const opt = coff + 20; P.magic = optSize >= 2 ? r.u16(opt) : 0;
  P.bits = P.magic === 0x20b ? 64 : P.magic === 0x10b ? 32 : 0;
  P.dll = !!(P.chars & 0x2000); P.system = !!(P.chars & 0x1000);
  const plus = P.bits === 64;
  P.dirs = [];
  if (P.bits && optSize >= (plus ? 112 : 96)) {
    P.linker = `${r.b(opt + 2)}.${String(r.b(opt + 3)).padStart(2, '0')}`;
    P.entry = r.u32(opt + 16);
    P.imageBase = plus ? r.u64(opt + 24) : BigInt(r.u32(opt + 28));
    P.sectionAlign = r.u32(opt + 32); P.fileAlign = r.u32(opt + 36);
    P.os = `${r.u16(opt + 40)}.${r.u16(opt + 42)}`; P.subsysVer = `${r.u16(opt + 48)}.${r.u16(opt + 50)}`;
    P.sizeOfImage = r.u32(opt + 56); P.sizeOfHeaders = r.u32(opt + 60);
    P.checksumOff = opt + 64; P.checksum = r.u32(opt + 64);
    P.subsystem = r.u16(opt + 68); P.dllChars = r.u16(opt + 70);
    const nRva = Math.min(r.u32(opt + (plus ? 108 : 92)), 16), dirsAt = opt + (plus ? 112 : 96);
    for (let i = 0; i < nRva && dirsAt + i * 8 + 8 <= opt + optSize; i++) P.dirs.push({ rva: r.u32(dirsAt + i * 8), size: r.u32(dirsAt + i * 8 + 4), at: dirsAt + i * 8 });
  } else P.warn.push(t('Its optional header is missing or damaged.'));
  /* sections */
  P.sections = [];
  const st = opt + optSize;
  if (nsec > 96) P.warn.push(t('It says it has {n} sections, more than Windows allows: only the first 96 are read.', { n: nsec }));
  for (let i = 0; i < Math.min(nsec, 96); i++) {
    const o = st + i * 40; if (o + 40 > u8.length) { P.warn.push(t('The section table runs past the end of the file.')); break; }
    let nm = ''; for (let k = 0; k < 8 && u8[o + k]; k++) nm += String.fromCharCode(u8[o + k]);
    P.sections.push({ name: nm, vsize: r.u32(o + 8), va: r.u32(o + 12), rawSize: r.u32(o + 16), raw: r.u32(o + 20), flags: r.u32(o + 36), entropy: null });
  }
  const dir = k => { const i = DIRS.indexOf(k), d = P.dirs[i]; return d && d.rva && d.size ? d : null; };
  P.rvaOff = rva => {
    if (P.sizeOfHeaders && rva < P.sizeOfHeaders) return rva < u8.length ? rva : -1;
    for (const s of P.sections) { const span = Math.max(s.vsize, s.rawSize); if (rva >= s.va && rva < s.va + span) { const off = s.raw + (rva - s.va); return rva - s.va < s.rawSize && off < u8.length ? off : -1; } }
    return -1;
  };
  const off = rva => { const o = P.rvaOff(rva); if (o < 0) throw new RangeError('pe: rva outside the file'); return o; };
  const part = (what, fn) => { try { fn(); } catch (e) { if (!(e instanceof RangeError)) throw e; P.warn.push(what); } };
  /* imports (and delay-loaded ones) */
  P.imports = []; let fnBudget = 30000;
  const thunks = (at, base) => {
    const out = [];
    for (let i = 0, o = off(at); i < 8192 && fnBudget > 0; i++, o += plus ? 8 : 4) {
      const v = plus ? r.u64(o) : BigInt(r.u32(o)); if (!v) break;
      fnBudget--;
      const ordinal = plus ? v >> 63n : v >> 31n;
      if (ordinal) out.push({ ord: Number(v & 0xffffn) });
      else { let rva = Number(v & 0x7fffffffn); if (base) rva -= base; out.push({ name: r.ascii(off(rva) + 2, 256) }); }
    }
    return out;
  };
  part(t('The list of imports is damaged.'), () => {
    const d = dir('import'); if (!d) return;
    for (let i = 0, o = off(d.rva); i < 2000; i++, o += 20) {
      const oft = r.u32(o), nameRva = r.u32(o + 12), ft = r.u32(o + 16);
      if (!oft && !nameRva && !ft) break;
      const dll = { dll: nameRva ? r.ascii(off(nameRva), 256) : '?', fns: [], delay: false };
      try { dll.fns = thunks(oft || ft, 0); } catch (e) { if (!(e instanceof RangeError)) throw e; dll.bad = true; }
      P.imports.push(dll);
    }
  });
  part(t('The list of delay-loaded imports is damaged.'), () => {
    const d = dir('delayimport'); if (!d) return;
    for (let i = 0, o = off(d.rva); i < 2000; i++, o += 32) {
      const attrs = r.u32(o), nameRva = r.u32(o + 4), int = r.u32(o + 16); if (!nameRva) break;
      /* old (Visual C++ 6) tables hold addresses, not RVAs */
      const base = attrs & 1 ? 0 : Number(P.imageBase || 0n);
      const dll = { dll: r.ascii(off(nameRva - base), 256), fns: [], delay: true };
      try { dll.fns = int ? thunks(int - base, base) : []; } catch (e) { if (!(e instanceof RangeError)) throw e; dll.bad = true; }
      P.imports.push(dll);
    }
  });
  /* exports */
  P.exports = []; P.exportName = '';
  part(t('The list of exports is damaged.'), () => {
    const d = dir('export'); if (!d) return;
    const o = off(d.rva); P.exportName = r.u32(o + 12) ? r.ascii(off(r.u32(o + 12)), 256) : '';
    const base = r.u32(o + 16), nf = Math.min(r.u32(o + 20), 65536), nn = Math.min(r.u32(o + 24), 65536);
    const fa = r.u32(o + 28) ? off(r.u32(o + 28)) : -1, na = r.u32(o + 32) ? off(r.u32(o + 32)) : -1, oa = r.u32(o + 36) ? off(r.u32(o + 36)) : -1;
    const names = new Map();
    if (na >= 0 && oa >= 0) for (let i = 0; i < nn; i++) names.set(r.u16(oa + i * 2), r.ascii(off(r.u32(na + i * 4)), 512));
    if (fa >= 0) for (let i = 0; i < nf && P.exports.length < 50000; i++) {
      const rva = r.u32(fa + i * 4); if (!rva) continue;
      const fwd = rva >= d.rva && rva < d.rva + d.size ? r.ascii(off(rva), 512) : '';
      P.exports.push({ ord: base + i, name: names.get(i) || '', rva, fwd });
    }
  });
  /* .NET */
  part(t('The .NET header is damaged.'), () => {
    const d = dir('clr'); if (!d) return;
    const o = off(d.rva); P.net = { flags: r.u32(o + 16), version: '' };
    const md = r.u32(o + 8); if (md) { const m = off(md); if (r.u32(m) === 0x424a5342) { const len = Math.min(r.u32(m + 12), 255); P.net.version = r.ascii(m + 16, len); } }
  });
  /* debug: the PDB, and whether the build is reproducible (then its time stamp is a hash, not a date) */
  part(t('The debug information is damaged.'), () => {
    const d = dir('debug'); if (!d) return;
    const o = off(d.rva);
    for (let i = 0; i < Math.min(d.size / 28, 32); i++) {
      const e = o + i * 28, type = r.u32(e + 12), len = r.u32(e + 16), ptr = r.u32(e + 24);
      if (type === 16) P.repro = true;
      if (type === 20 && len >= 4 && ptr) P.cet = !!(r.u32(ptr) & 1);
      if (type === 2 && ptr && len > 24 && r.u32(ptr) === 0x53445352) { const raw = u8.subarray(ptr + 24, Math.min(ptr + len, u8.length)), z = raw.indexOf(0); P.pdb = new TextDecoder().decode(z >= 0 ? raw.subarray(0, z) : raw); }
    }
  });
  /* resources: the version strings, the manifest, the icon */
  P.res = [];
  part(t('The resources are damaged.'), () => {
    const d = dir('resource'); if (!d) return;
    /* directories and entries both counted: overlapping directories of 4000 entries each would otherwise list
       millions of resources from a file of a few KB */
    const base = off(d.rva), seen = new Set(); let budget = 20000, entries = 300000;
    const resName = o => { const at = base + o, n = r.u16(at); return r.utf16(at + 2, at + 2 + Math.min(n, 256) * 2); };
    const walk = (o, level, path) => {
      if (seen.has(o) || level > 2 || --budget < 0) return; seen.add(o);
      const at = base + o, n = Math.min(r.u16(at + 12) + r.u16(at + 14), 4000);
      for (let i = 0; i < n && budget > 0 && --entries >= 0; i++) {
        const e = at + 16 + i * 8, nm = r.u32(e), data = r.u32(e + 4), id = nm & 0x80000000 ? resName(nm & 0x7fffffff) : nm;
        if (data & 0x80000000) walk(data & 0x7fffffff, level + 1, [...path, id]);
        else { const de = base + data; P.res.push({ type: path[0] ?? id, name: path[1] ?? id, lang: level >= 2 ? id : 0, rva: r.u32(de), size: r.u32(de + 4) }); }
      }
    };
    walk(0, 0, []);
  });
  const resData = (x, max) => { const o = P.rvaOff(x.rva); return o < 0 || x.size > max ? null : u8.subarray(o, Math.min(o + x.size, u8.length)); };
  part(t('The version information is damaged.'), () => { const x = P.res.find(e => e.type === 16); const b = x && resData(x, 1 << 20); if (b) P.version = versionInfo(b); });
  part(t('The manifest is damaged.'), () => { const x = P.res.find(e => e.type === 24); const b = x && resData(x, 1 << 20); if (b) P.manifest = manifest(new TextDecoder().decode(b).replace(/^\uFEFF/, '')); });
  part(t('The icon is damaged.'), () => { P.icon = icon(P, resData); });
  P.resCount = P.res.length;
  /* the signature, and any data after the last section (an installer's payload lives there) */
  const sec = P.dirs[4];
  if (sec && sec.rva && sec.size) {
    if (sec.rva + sec.size > u8.length || sec.rva < (P.sizeOfHeaders || 0)) P.warn.push(t('The signature’s place in the file is damaged.'));
    else { P.certTable = { off: sec.rva, size: sec.size, at: sec.at }; try { P.sig = signature(u8.subarray(sec.rva, sec.rva + sec.size)); } catch { P.warn.push(t('The signature is damaged.')); } }
  }
  const lastEnd = P.sections.reduce((m, s) => Math.max(m, Math.min(s.raw + s.rawSize, u8.length)), P.sizeOfHeaders || 0);
  P.overlay = Math.max(0, (P.certTable && P.certTable.off >= lastEnd ? P.certTable.off : u8.length) - lastEnd) + (P.certTable && P.certTable.off >= lastEnd ? Math.max(0, u8.length - P.certTable.off - P.certTable.size) : 0);
  P.secEntryAt = P.dirs[4] ? P.dirs[4].at : -1;
  return P;
}

/* VS_VERSIONINFO: the numbers, and every string of its first table */
function versionInfo(b) {
  const r = reader(b), out = { strings: {}, file: '', product: '' };
  const block = (o, end, depth) => {
    if (depth > 6 || o + 6 > end) return null;
    const len = r.u16(o), vlen = r.u16(o + 2), type = r.u16(o + 4), stop = Math.min(o + (len || 6), end);
    let p = o + 6; const key = r.utf16(p, stop, 64); p += (key.length + 1) * 2; p = (p + 3) & ~3;
    const val = { at: p, len: type === 1 ? vlen * 2 : vlen };
    let c = (p + val.len + 3) & ~3; const kids = [];
    while (c + 6 <= stop && kids.length < 400) { const k = block(c, stop, depth + 1); if (!k || k.len < 6) break; kids.push(k); c = (c + k.len + 3) & ~3; }
    return { key, type, len, val, stop, kids };
  };
  const root = block(0, b.length, 0); if (!root) return out;
  if (root.val.len >= 52 && r.u32(root.val.at) === 0xfeef04bd) {
    const v = o => `${r.u16(root.val.at + o + 2)}.${r.u16(root.val.at + o)}.${r.u16(root.val.at + o + 6)}.${r.u16(root.val.at + o + 4)}`;
    out.file = v(8); out.product = v(16);
  }
  const sfi = root.kids.find(k => k.key === 'StringFileInfo');
  const table = sfi && sfi.kids[0];
  for (const s of (table && table.kids) || []) out.strings[s.key] = r.utf16(s.val.at, s.stop, 2048).trim();
  return out;
}
/* the manifest: what it asks Windows for, read from its text */
const OS_IDS = { 'e2011457-1546-43c5-a5fe-008deee3d3f0': 'Windows Vista', '35138b9a-5d96-4fbd-8e2d-a2440225f93a': 'Windows 7', '4a2f28e3-53b9-4441-ba9c-d69d4a4a6e38': 'Windows 8', '1f676c76-80e1-4239-95bb-83d0f6d0da78': 'Windows 8.1', '8e0f7a12-bfb3-4fe8-b9a5-48fd50a15a9a': 'Windows 10 / 11' };
function manifest(xml) {
  const attr = (tag, a) => { const m = new RegExp(`<(?:\\w+:)?${tag}\\b[^>]*\\b${a}\\s*=\\s*["']([^"']*)["']`, 'i').exec(xml); return m ? m[1] : ''; };
  const text = tag => { const m = new RegExp(`<(?:\\w+:)?${tag}\\b[^>]*>([^<]*)<`, 'i').exec(xml); return m ? m[1].trim() : ''; };
  return {
    xml: xml.length > 200000 ? xml.slice(0, 200000) : xml,
    level: attr('requestedExecutionLevel', 'level'), uiAccess: /^true$/i.test(attr('requestedExecutionLevel', 'uiAccess')),
    dpi: text('dpiAwareness') || text('dpiAware'), longPath: /^true$/i.test(text('longPathAware')),
    os: [...new Set([...xml.matchAll(/<(?:\w+:)?supportedOS\b[^>]*\bId\s*=\s*["']\{?([0-9a-f-]{36})\}?["']/gi)].map(m => OS_IDS[m[1].toLowerCase()] || m[1]))],
    name: attr('assemblyIdentity', 'name'),
  };
}
/* the biggest picture of the first icon group, as a data: URL (a PNG as it is; a bitmap rebuilt as a one-picture .ico) */
function icon(P, resData) {
  const group = P.res.find(e => e.type === 14); if (!group) return null;
  const g = resData(group, 1 << 16); if (!g || g.length < 6) return null;
  const r = reader(g), n = Math.min(r.u16(4), 64);
  let best = null;
  for (let i = 0; i < n && 6 + i * 14 + 14 <= g.length; i++) {
    const o = 6 + i * 14, e = { w: r.b(o) || 256, h: r.b(o + 1) || 256, bits: r.u16(o + 6), id: r.u16(o + 12), o };
    if (!best || e.w > best.w || (e.w === best.w && e.bits > best.bits)) best = e;
  }
  if (!best) return null;
  const x = P.res.find(e => e.type === 3 && e.name === best.id); if (!x) return null;
  const data = resData(x, 16 << 20); if (!data || data.length < 8) return null;
  const b64 = R.cert ? R.cert.b64of : (u => btoa(String.fromCharCode(...u)));
  if (data[0] === 0x89 && data[1] === 0x50 && data[2] === 0x4e && data[3] === 0x47) return { url: `data:image/png;base64,${b64(data)}`, w: best.w, h: best.h };
  const ico = new Uint8Array(22 + data.length), dv = new DataView(ico.buffer);
  dv.setUint16(2, 1, true); dv.setUint16(4, 1, true); ico.set(g.subarray(best.o, best.o + 8), 6);
  dv.setUint32(14, data.length, true); dv.setUint32(18, 22, true); ico.set(data, 22);
  return { url: `data:image/x-icon;base64,${b64(ico)}`, w: best.w, h: best.h };
}
/* the WIN_CERTIFICATE entries: the first PKCS #7 signature, read by js/cert.js */
function signature(table) {
  const r = reader(table), C = R.cert;
  for (let o = 0; o + 8 <= table.length;) {
    const len = r.u32(o), type = r.u16(o + 6); if (len < 8 || o + len > table.length) break;
    if (type === 2 && C) {
      const der = table.slice(o + 8, o + len), p = C.pkcs7(der), s = p.signers[0];
      const out = { der, p7: p, signer: s || null, cert: s ? C.signerCert(p, s) : null, nested: [], digestAlg: '', digest: null, program: '', url: '', time: null, tsa: '' };
      /* SpcIndirectDataContent: the file's digest the signer signed */
      const c = p.content;
      if (c && c.kids && c.kids[1]) { const di = c.kids[1]; out.digestAlg = C.algName(C.oid(di.kids[0].kids[0])); out.digest = C.bytes(di.kids[1]).slice(); out.spcContent = C.bytes(c).slice(); }
      for (const a of (s && s.signedAttrs) || []) {
        if (a.oid === '1.3.6.1.4.1.311.2.1.12') for (const k of (a.values[0] && a.values[0].kids) || []) {
          const inner = k.kids && k.kids[0]; if (!inner) continue;
          const b = C.bytes(inner); const txt = inner.tag === 0 && k.tag === 0 ? (() => { let x = ''; for (let i = 0; i + 1 < b.length; i += 2) x += String.fromCharCode(b[i] << 8 | b[i + 1]); return x; })() : new TextDecoder().decode(b);
          if (k.tag === 0) out.program = txt; else if (k.tag === 1) out.url = txt;
        }
        else if (a.oid === '1.2.840.113549.1.9.4') out.messageDigest = C.bytes(a.values[0]).slice();
        else if (a.oid === '1.2.840.113549.1.9.5') out.time = C.time(a.values[0]);
      }
      for (const a of (s && s.unsignedAttrs) || []) {
        try {
          if (a.oid === '1.2.840.113549.1.9.6') {
            const info = C.signerInfo(a.values[0]), cert = C.signerCert(p, info), st = info.signedAttrs.find(x => x.oid === '1.2.840.113549.1.9.5');
            if (st) out.time = C.time(st.values[0]); if (cert) out.tsa = cert.title;
          } else if (a.oid === '1.3.6.1.4.1.311.3.3.1') {
            const tp = C.pkcs7(derOfNode(a.values[0]));
            const tst = tp.content, gt = tst && tst.kids ? tst.kids.find(k => k.cls === 0 && k.tag === 24) : null;
            if (gt) out.time = C.time(gt); const ts = tp && tp.signers[0] && C.signerCert(tp, tp.signers[0]); if (ts) out.tsa = ts.title;
          } else if (a.oid === '1.3.6.1.4.1.311.2.4.1') {
            for (const v of a.values) { const np = C.pkcs7(derOfNode(v)), ns = np.signers[0], nc = ns && C.signerCert(np, ns); out.nested.push({ by: nc ? nc.title : '', digest: ns ? ns.digestName : '' }); }
          }
        } catch { /* a part of the signature we can't read: the rest stands */ }
      }
      return out;
    }
    o += (len + 7) & ~7;
  }
  return null;
}
const derOfNode = n => n.b.slice(n.start, n.end);

/* ---------- checks (async: Web Crypto) ---------- */
const HASH = { 'SHA-1': 'SHA-1', 'SHA-256': 'SHA-256', 'SHA-384': 'SHA-384', 'SHA-512': 'SHA-512' };
/* the Authenticode digest: the whole file but the checksum, the signature's directory entry and the signature itself.
   Web Crypto hashes one run of bytes, and takes its own copy of them when it is called: the two small gaps (4 and 8
   bytes) are closed in place, the bytes handed over, and the file put back as it was before anything else can run.
   Joining the three pieces in a Blob first held two more copies of the whole program (a 200 MB one: 400 MB more) */
async function digest(u8, P, alg) {
  const end = Math.min(P.certTable ? P.certTable.off : u8.length, u8.length), cs = P.checksumOff, se = P.secEntryAt;
  if (!(cs > 0 && se > cs + 4 && end > se + 8)) return null;
  const gap1 = u8.slice(cs, cs + 4), gap2 = u8.slice(se, se + 8);
  let pending;
  u8.copyWithin(cs, cs + 4, se); u8.copyWithin(se - 4, se + 8, end);
  try { pending = crypto.subtle.digest(alg, u8.subarray(0, end - 12)); } finally {
    u8.copyWithin(se + 8, se - 4, end - 12); u8.copyWithin(cs + 4, cs, se - 4); u8.set(gap1, cs); u8.set(gap2, se);
  }
  return new Uint8Array(await pending);
}
const same = (a, b) => !!a && !!b && a.length === b.length && a.every((x, i) => x === b[i]);
/* ECDSA's DER signature (SEQUENCE of r and s) → the raw r‖s Web Crypto wants */
function rawEcdsa(sig, n) {
  const C = R.cert, s = C.asn1(sig), out = new Uint8Array(n * 2);
  [0, 1].forEach(i => { let b = C.bytes(s.kids[i]); while (b.length > n && b[0] === 0) b = b.subarray(1); out.set(b.subarray(Math.max(0, b.length - n)), i * n + Math.max(0, n - b.length)); });
  return out;
}
/* { file: 'same' | 'changed' | 'unknown', signature: 'ok' | 'bad' | 'unknown' } */
async function check(P, u8) {
  const S = P.sig, out = { file: 'unknown', signature: 'unknown' };
  if (!S || !crypto || !crypto.subtle) return out;
  const alg = HASH[S.digestAlg];
  if (alg && S.digest) { const d = await digest(u8, P, alg); if (d) out.file = same(d, S.digest) ? 'same' : 'changed'; }
  try {
    const s = S.signer, c = S.cert, h = HASH[s && s.digestName];
    if (s && c && h && s.signedDer && S.spcContent && S.messageDigest) {
      const md = new Uint8Array(await crypto.subtle.digest(h, S.spcContent));
      if (!same(md, S.messageDigest)) { out.signature = 'bad'; return out; }
      const k = c.key; let algo, params, sig = s.signature;
      if (k.type === 'RSA' && k.oid === '1.2.840.113549.1.1.1') { algo = { name: 'RSASSA-PKCS1-v1_5', hash: h }; params = { name: 'RSASSA-PKCS1-v1_5' }; }
      else if (k.type === 'EC' && /^P-(256|384|521)$/.test(k.curve)) { algo = { name: 'ECDSA', namedCurve: k.curve }; params = { name: 'ECDSA', hash: h }; sig = rawEcdsa(sig, { 'P-256': 32, 'P-384': 48, 'P-521': 66 }[k.curve]); }
      if (algo) { const key = await crypto.subtle.importKey('spki', k.der.slice(), algo, false, ['verify']); out.signature = await crypto.subtle.verify(params, key, sig, s.signedDer) ? 'ok' : 'bad'; }
    }
  } catch { out.signature = 'unknown'; }
  return out;
}
/* how random a section's bytes are, 0 to 8 bits a byte */
function entropy(b) {
  if (!b.length) return 0;
  const f = new Uint32Array(256); for (let i = 0; i < b.length; i++) f[b[i]]++;
  let e = 0; for (let i = 0; i < 256; i++) if (f[i]) { const p = f[i] / b.length; e -= p * Math.log2(p); }
  return e;
}
const tick = () => new Promise(res => setTimeout(res, 0));
async function open(buf, name) {
  const u8 = new Uint8Array(buf instanceof ArrayBuffer || buf instanceof Uint8Array ? buf : await buf);
  const P = parse(u8); P.name = name || '';
  /* the sections' entropy, a few MB at a time so the window keeps answering */
  let since = 0;
  for (const s of P.sections) {
    const b = u8.subarray(Math.min(s.raw, u8.length), Math.min(s.raw + s.rawSize, u8.length));
    s.entropy = b.length ? entropy(b) : null; since += b.length;
    if (since > 8 << 20) { since = 0; await tick(); }
  }
  P.bytes = u8;  /* kept until the signature is checked (render), then let go */
  return P;
}

/* ---------- on the sheet ---------- */
const kindOf = P => {
  const e = R.ext(P.name || '');
  if (P.subsystem >= 10 && P.subsystem <= 13) return t('EFI program');
  if (P.subsystem === 1 || e === 'sys') return t('Driver');
  if (e === 'scr') return t('Screen saver');
  if (e === 'cpl') return t('Control Panel item');
  if (e === 'ocx') return t('ActiveX control');
  return P.dll ? t('Library (DLL)') : t('Program');
};
/* one formatter for the page's dates (when it was built, when it was signed), made again only when the language changes */
let WHEN = null;
const whenText = d => { if (!WHEN || WHEN.l !== loc()) WHEN = { l: loc(), f: new Intl.DateTimeFormat(loc(), { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' }) }; return WHEN.f.format(d); };
const whenBuilt = P => {
  if (P.repro) return { text: t('Not a date (reproducible build)'), real: false };
  const d = new Date(P.timestamp * 1000);
  if (!P.timestamp || P.timestamp < 631152000 || d > Date.now() + 86400000) return { text: t('Not a real date ({n})', { n: hx(P.timestamp) }), real: false };
  return { text: whenText(d), real: true };
};
const PROT = () => [
  [0x40, t('ASLR'), t('Loaded at a different address each time, which makes attacks harder.')],
  [0x100, t('DEP'), t('Its data can’t be run as code.')],
  [0x4000, t('Control Flow Guard'), t('Windows checks where its code jumps.')],
  [0x20, t('High-entropy ASLR'), t('ASLR across the whole 64-bit address space.')],
];
const secFlags = f => [f & 0x20 ? t('code') : '', f & 0x40 ? t('data') : '', f & 0x80 ? t('empty data') : '', f & 0x40000000 ? t('readable') : '', f & 0x80000000 ? t('writable') : '', f & 0x20000000 ? t('runnable') : '', f & 0x10000000 ? t('shared') : ''].filter(Boolean).join(' · ');
const VKEYS = () => [['FileDescription', t('Description')], ['CompanyName', t('Company')], ['ProductName', t('Product')], ['FileVersion', t('File version')], ['ProductVersion', t('Product version')], ['OriginalFilename', t('Original name')], ['InternalName', t('Internal name')], ['LegalCopyright', t('Copyright')], ['LegalTrademarks', t('Trademarks')], ['Comments', t('Comments')]];
const row = (label, inner) => inner ? `<div class="ce-row"><dt>${esc(label)}</dt><dd>${inner}</dd></div>` : '';
const fold = s => String(s).toLowerCase();
function sigHtml(P) {
  const S = P.sig, C = R.cert, ck = P.checked;
  if (!S) return `<div class="pe-sig none"><div class="pe-sig-h">${ICON('shield')}<div><b>${t('Not signed')}</b><p>${t('There is no signature inside the file. Many files of Windows itself are signed in a catalog instead; this viewer only reads signatures inside the file.')}</p></div></div></div>`;
  const by = S.cert ? S.cert.title : S.signer && S.signer.issuer ? C.nameTitle(S.signer.issuer) : t('an unknown signer');
  const fileLine = !ck ? [t('Checking whether it changed since it was signed…'), 'wait'] : ck.file === 'same' ? [t('Unchanged since it was signed.'), 'ok'] : ck.file === 'changed' ? [t('Changed after it was signed: it isn’t the file that was signed.'), 'bad'] : [t('Whether it changed since it was signed couldn’t be checked ({alg}).', { alg: S.digestAlg || '?' }), 'warn'];
  const sigLine = !ck ? null : ck.signature === 'ok' ? [t('The signature matches the certificate shown.'), 'ok'] : ck.signature === 'bad' ? [t('The signature doesn’t match the certificate shown.'), 'bad'] : [t('The signature itself wasn’t checked (its kind of key isn’t supported here).'), 'warn'];
  const line = ([txt, k]) => `<p class="pe-ck ${k}">${ICON(k === 'ok' ? 'check' : k === 'bad' ? 'x' : 'clock')}<span>${esc(txt)}</span></p>`;
  return `<div class="pe-sig${ck && (ck.file === 'changed' || ck.signature === 'bad') ? ' bad' : ''}">
    <div class="pe-sig-h">${ICON('shield')}<div><b>${t('Signed by {name}', { name: esc(by) })}</b><p>${esc([S.program, S.time ? t('signed on {date}', { date: whenText(S.time) }) : '', S.tsa ? t('time stamp by {name}', { name: S.tsa }) : ''].filter(Boolean).join(' · '))}</p></div></div>
    <div class="pe-cks" aria-live="polite">${line(fileLine)}${sigLine ? line(sigLine) : ''}</div>
    ${S.cert ? C.card(S.cert, { compact: true, role: false, h: 'h4' }) : ''}
    ${S.nested.length ? `<p class="pe-mute">${S.nested.map(n => esc(t('Also signed with {alg} by {name}', { alg: n.digest || '?', name: n.by || '?' }))).join('<br>')}</p>` : ''}
    <p class="pe-mute">${ICON('shield')}<span>${t('StellarVisor doesn’t check whether Windows trusts this certificate (its root, or whether it was revoked).')}</span></p>
  </div>`;
}
function render(d, ctx) {
  const P = d.view, ui = d.ui || (d.ui = { q: '' });
  const V = P.version || { strings: {} }, S = V.strings, M = P.manifest, built = whenBuilt(P), sub = SUBSYS();
  const title = S.FileDescription || S.ProductName || d.name;
  const net = P.net ? t('.NET program{v}', { v: P.net.version ? ` · ${P.net.version}` : '' }) : '';
  const chips = [P.bits ? (P.bits === 64 ? t('64-bit') : t('32-bit')) : '', P.machineName, kindOf(P), net].filter(Boolean);
  const admin = M && (M.level === 'requireAdministrator' ? t('Asks for administrator rights when it starts.') : M.level === 'highestAvailable' ? t('Asks for the highest rights the user has.') : M.level === 'asInvoker' ? t('Runs with the rights of whoever starts it.') : '');
  const imp = P.imports, nFns = imp.reduce((s, x) => s + x.fns.length, 0);
  const prot = PROT().filter(([bit]) => bit !== 0x20 || P.bits === 64);
  ctx.body.className = 'pages';
  ctx.body.innerHTML = `<div class="pg md-body wide pe-pg">
    <header class="pe-head" id="pe-sum">${P.icon ? `<img class="pe-icon" src="${esc(P.icon.url)}" alt="" draggable="false">` : `<span class="pe-icon none">${ICON('app')}</span>`}
      <div class="pe-tt"><h1>${esc(title)}</h1><p class="pe-sub">${esc([S.CompanyName, V.file || S.FileVersion].filter(Boolean).join(' · '))}</p><p class="pe-chips">${chips.map(c => `<span class="ce-chip">${esc(c)}</span>`).join('')}</p></div></header>
    <p class="pe-safe">${ICON('shield')}<span>${t('StellarVisor only reads this file: nothing in it is run.')}</span></p>
    ${P.warn.length ? `<p class="ce-note">${ICON('x')}<span>${P.warn.map(esc).join(' ')}</span></p>` : ''}
    <section id="pe-sig"><h2>${t('Signature')}</h2><div class="pe-sigbox">${sigHtml(P)}</div></section>
    <section id="pe-about"><h2>${t('About it')}</h2><dl class="ce-facts">
      ${VKEYS().map(([k, l]) => row(l, S[k] ? esc(S[k]) : '')).join('')}
      ${row(t('Built'), esc(built.text))}${row(t('Processor'), esc(P.machineName))}${row(t('Runs as'), esc(sub[P.subsystem] || (P.subsystem != null ? String(P.subsystem) : '')))}
      ${row(t('Minimum Windows version'), P.subsysVer ? esc(P.subsysVer) : '')}${row(t('Linker'), P.linker ? esc(P.linker) : '')}
      ${row(t('Entry point'), P.entry != null ? `<code>${hx(P.entry)}</code>` : '')}${row(t('Image base'), P.imageBase != null ? `<code>${hx(P.imageBase, P.bits === 64 ? 16 : 8)}</code>` : '')}
      ${row(t('Debug file'), P.pdb ? `<code>${esc(P.pdb)}</code>` : '')}${row(t('Size'), esc(size(P.size)))}
      ${P.overlay ? row(t('Data after its end'), esc(t('{size}: installers and self-extracting archives keep what they unpack there.', { size: size(P.overlay) }))) : ''}
    </dl></section>
    <section id="pe-prot"><h2>${t('Protections')}</h2><ul class="pe-prot">${prot.map(([bit, n, why]) => { const on = !!(P.dllChars & bit); return `<li class="${on ? 'on' : 'off'}">${ICON(on ? 'check' : 'x')}<span><b>${esc(n)}</b><small>${on ? esc(why) : t('Turned off')}</small></span></li>`; }).join('')}${P.cet != null ? `<li class="${P.cet ? 'on' : 'off'}">${ICON(P.cet ? 'check' : 'x')}<span><b>${t('CET shadow stack')}</b><small>${P.cet ? t('Return addresses are checked by the processor.') : t('Turned off')}</small></span></li>` : ''}</ul></section>
    ${M ? `<section id="pe-man"><h2>${t('What it asks Windows for')}</h2><dl class="ce-facts">${row(t('Rights'), admin ? esc(admin) + (M.uiAccess ? ` ${esc(t('It may also drive other windows (uiAccess).'))}` : '') : '')}${row(t('Screen scaling'), M.dpi ? esc(M.dpi) : '')}${row(t('Made for'), M.os.length ? esc(M.os.join(', ')) : '')}${row(t('Long paths'), M.longPath ? esc(t('Yes')) : '')}</dl>
      <details class="ce-more"><summary>${t('The whole manifest')}</summary><pre class="pe-xml"><code>${R.md && R.md.highlight ? R.md.highlight(M.xml, 'html') : esc(M.xml)}</code></pre></details></section>` : ''}
    <section id="pe-sec"><h2>${t('Sections')}</h2><div class="pe-tbl" role="table" aria-label="${t('Sections')}"><div class="pe-tr th" role="row"><span role="columnheader">${t('Name')}</span><span role="columnheader">${t('In memory')}</span><span role="columnheader">${t('In the file')}</span><span role="columnheader">${t('What it is')}</span><span role="columnheader">${t('Entropy')}</span></div>
      ${P.sections.map(s => `<div class="pe-tr" role="row"><span role="cell"><code>${esc(s.name || '—')}</code></span><span role="cell">${esc(size(s.vsize))}</span><span role="cell">${esc(size(s.rawSize))}</span><span role="cell">${esc(secFlags(s.flags))}${(s.flags & 0xa0000000) === 0xa0000000 ? ` <b class="pe-warn">${t('writable and runnable')}</b>` : ''}</span><span role="cell">${s.entropy == null ? '—' : `<span class="pe-ent${s.entropy > 7.2 ? ' hi' : ''}" title="${s.entropy > 7.2 ? t('Close to random: packed or compressed?') : ''}"><i style="--v:${(s.entropy / 8).toFixed(3)}"></i>${R.num ? R.num(s.entropy, 2) : s.entropy.toFixed(2)}</span>`}</span></div>`).join('')}</div>
      ${P.sections.some(s => s.entropy > 7.2) ? `<p class="pe-mute">${t('A section close to 8 bits a byte is packed or compressed: its code can’t be read as it is.')}</p>` : ''}</section>
    <section id="pe-imp"><h2>${t('What it uses')}</h2><label class="lg-q pe-q">${ICON('search')}<input type="search" placeholder="${t('Find a function or library')}" value="${esc(ui.q)}" spellcheck="false" aria-label="${t('Find a function or library')}"></label><div class="pe-imps"></div></section>
    ${P.exports.length ? `<section id="pe-exp"><h2>${t('What it offers')}${P.exportName ? ` <small>${esc(P.exportName)}</small>` : ''}</h2><div class="pe-exps"></div></section>` : ''}
  </div>`;
  const root = ctx.body.querySelector('.pe-pg');
  const paint = () => {
    const q = fold(ui.q.trim());
    const list = imp.map(x => ({ x, fns: q && !fold(x.dll).includes(q) ? x.fns.filter(f => fold(f.name || `#${f.ord}`).includes(q)) : x.fns })).filter(e => !q || e.fns.length || fold(e.x.dll).includes(q));
    root.querySelector('.pe-imps').innerHTML = list.length ? list.map(({ x, fns }) => `<details class="pe-dll"${q || imp.length <= 3 ? ' open' : ''}><summary><code>${esc(x.dll)}</code><small>${fns.length === 1 ? t('{n} function', { n: 1 }) : t('{n} functions', { n: R.num(fns.length) })}${x.delay ? ` · ${t('loaded when needed')}` : ''}</small></summary><ul class="pe-fns">${fns.slice(0, 3000).map(f => `<li><code>${f.name ? esc(f.name) : `#${f.ord}`}</code></li>`).join('')}${fns.length > 3000 ? `<li class="pe-mute">${t('and {n} more', { n: R.num(fns.length - 3000) })}</li>` : ''}</ul></details>`).join('')
      : `<p class="pe-mute">${imp.length ? t('Nothing matches the search.') : P.net ? t('It imports nothing directly: .NET loads what it needs.') : t('It imports nothing.')}</p>`;
    const ex = root.querySelector('.pe-exps');
    if (ex) { const el = P.exports.filter(e => !q || fold(e.name || `#${e.ord}`).includes(q) || fold(e.fwd).includes(q)); ex.innerHTML = el.length ? `<ul class="pe-fns cols">${el.slice(0, 5000).map(e => `<li><code>${e.name ? esc(e.name) : `#${e.ord}`}</code><small>${e.fwd ? `→ ${esc(e.fwd)}` : `#${e.ord}`}</small></li>`).join('')}</ul>${el.length > 5000 ? `<p class="pe-mute">${t('and {n} more', { n: R.num(el.length - 5000) })}</p>` : ''}` : `<p class="pe-mute">${t('Nothing matches the search.')}</p>`; }
    ctx.refind();
  };
  paint();
  const q = root.querySelector('.pe-q input'); let qt = 0;
  q.addEventListener('input', () => { clearTimeout(qt); qt = setTimeout(() => { ui.q = q.value; paint(); }, 90); });
  root.addEventListener('toggle', e => { if (e.target.matches && e.target.matches('details') && R.sound) R.sound(e.target.open ? 'panel_open' : 'panel_close'); }, true);
  /* the signature's checks arrive when Web Crypto is done; the bytes are let go after them */
  if (P.sig && !P.checked && P.bytes && !P.checking) {
    P.checking = check(P, P.bytes).then(r => { P.checked = r; }, () => { P.checked = { file: 'unknown', signature: 'unknown' }; }).then(() => {
      P.bytes = null; const box = root.isConnected && root.querySelector('.pe-sigbox'); if (box) box.innerHTML = sigHtml(P);
      if (R.sound && root.isConnected) R.sound(P.checked.file === 'changed' || P.checked.signature === 'bad' ? 'warning' : 'toggle_on');
    });
  } else if (!P.sig) P.bytes = null;
  const toc = [['pe-sum', t('Summary')], ['pe-sig', t('Signature')], ['pe-about', t('About it')], ['pe-prot', t('Protections')], M ? ['pe-man', t('What it asks Windows for')] : null, ['pe-sec', t('Sections')], ['pe-imp', t('What it uses')], P.exports.length ? ['pe-exp', t('What it offers')] : null].filter(Boolean);
  return {
    stats: [[P.bits ? (P.bits === 64 ? t('64-bit') : t('32-bit')) : '—', t('architecture'), kindOf(P)], [R.num(imp.length), imp.length === 1 ? t('library') : t('libraries'), t('{n} functions from {k} libraries', { n: R.num(nFns), k: R.num(imp.length) })], [P.sig ? t('Signed') : t('Not signed'), t('signature'), P.sig ? t('Signed') : t('Not signed')]],
    toc: toc.map(([id, text]) => ({ lv: 1, text, id })),
  };
}

/* ---------- the preview's sample: a small, valid 64-bit program, signed ---------- */
class Buf {
  constructor(rva) { this.a = []; this.rva = rva; }
  get pos() { return this.a.length; }
  put(b) { const p = this.a.length; for (const x of b) this.a.push(x); return p; }
  zero(n) { return this.put(new Uint8Array(n)); }
  align(n) { while (this.a.length % n) this.a.push(0); }
  s16(p, v) { this.a[p] = v & 255; this.a[p + 1] = (v >> 8) & 255; }
  s32(p, v) { for (let i = 0; i < 4; i++) this.a[p + i] = Math.floor(v / 2 ** (8 * i)) & 255; }
  s64(p, v) { this.s32(p, v % 2 ** 32); this.s32(p + 4, Math.floor(v / 2 ** 32)); }
  str(s) { return this.put([...new TextEncoder().encode(s), 0]); }
  r(p) { return this.rva + p; }
  bytes() { return new Uint8Array(this.a); }
}
const u16z = s => { const b = new Uint8Array((s.length + 1) * 2); for (let i = 0; i < s.length; i++) { b[i * 2] = s.charCodeAt(i) & 255; b[i * 2 + 1] = s.charCodeAt(i) >> 8; } return b; };
/* a VS_VERSIONINFO block (and its children, each on a 4-byte boundary) */
function vblock(key, value, type, kids = []) {
  const b = new Buf(0); b.zero(6); b.put(u16z(key)); b.align(4);
  if (value) b.put(value); for (const k of kids) { b.align(4); b.put(k); }
  b.s16(0, b.pos); b.s16(2, value ? (type === 1 ? value.length / 2 : value.length) : 0); b.s16(4, type);
  return b.bytes();
}
/* a 32-bit bitmap icon of the given size: StellarVisor's coral sheet on a rounded square */
function dib(n) {
  const b = new Buf(0); b.zero(40); b.s32(0, 40); b.s32(4, n); b.s32(8, n * 2); b.s16(12, 1); b.s16(14, 32); b.s32(20, n * n * 4);
  const k = n / 32;
  for (let y = n - 1; y >= 0; y--) for (let x = 0; x < n; x++) {
    const cx = Math.min(x, n - 1 - x), cy = Math.min(y, n - 1 - y), rr = 7 * k, inside = !(cx < rr && cy < rr && (rr - cx) ** 2 + (rr - cy) ** 2 > rr * rr);
    const sheet = x >= 10 * k && x < 22 * k && y >= 7 * k && y < 25 * k, line = sheet && x >= 12 * k && x < 20 * k && (Math.floor(y / k) === 11 || Math.floor(y / k) === 14 || Math.floor(y / k) === 17);
    const c = !inside ? [0, 0, 0, 0] : line ? [0x66, 0x7a, 0xff, 255] : sheet ? [255, 255, 255, 255] : [0x4a, 0x2a, 0x1b, 255];
    b.put(c);
  }
  b.zero(n * Math.ceil(n / 32) * 4);
  return b.bytes();
}
const MANIFEST = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<assembly xmlns="urn:schemas-microsoft-com:asm.v1" manifestVersion="1.0">
  <assemblyIdentity type="win32" name="Stellar.Sample.Installer" version="2.0.0.0" processorArchitecture="amd64"/>
  <trustInfo xmlns="urn:schemas-microsoft-com:asm.v3">
    <security><requestedPrivileges><requestedExecutionLevel level="requireAdministrator" uiAccess="false"/></requestedPrivileges></security>
  </trustInfo>
  <compatibility xmlns="urn:schemas-microsoft-com:compatibility.v1">
    <application><supportedOS Id="{8e0f7a12-bfb3-4fe8-b9a5-48fd50a15a9a}"/><supportedOS Id="{1f676c76-80e1-4239-95bb-83d0f6d0da78}"/></application>
  </compatibility>
  <application xmlns="urn:schemas-microsoft-com:asm.v3">
    <windowsSettings>
      <dpiAwareness xmlns="http://schemas.microsoft.com/SMI/2016/WindowsSettings">PerMonitorV2</dpiAwareness>
      <longPathAware xmlns="http://schemas.microsoft.com/SMI/2016/WindowsSettings">true</longPathAware>
    </windowsSettings>
  </application>
</assembly>
`;
/* the image (unsigned); `payload` bytes after the sections, as an installer has */
function sampleImage() {
  const ts = Math.floor(Date.UTC(2026, 10, 20, 9, 30) / 1000);
  /* .text: a little code (never run), then int3 padding */
  const text = new Uint8Array(0x200).fill(0xcc); text.set([0x48, 0x83, 0xec, 0x28, 0x33, 0xc9, 0xff, 0x15, 0xf2, 0x0f, 0, 0, 0x8b, 0xc8, 0xff, 0x15, 0xe2, 0x0f, 0, 0, 0x48, 0x83, 0xc4, 0x28, 0xc3]);
  text.set([0xb8, 1, 0, 0, 0, 0xc3], 0x100); text.set([0xb8, 2, 0, 2, 0, 0xc3], 0x180);
  /* .rdata: imports, exports, debug */
  const rd = new Buf(0x2000);
  const IMPORTS = [['KERNEL32.dll', ['GetModuleHandleW', 'GetCommandLineW', 'CreateFileW', 'ReadFile', 'WriteFile', 'CloseHandle', 'ExitProcess']], ['USER32.dll', ['MessageBoxW', 'CreateWindowExW', 'ShowWindow']], ['ADVAPI32.dll', ['RegOpenKeyExW', 'RegQueryValueExW', 'RegCloseKey']]];
  const desc = rd.zero(20 * (IMPORTS.length + 1)), arrays = IMPORTS.map(([, f]) => [rd.zero(8 * (f.length + 1)), rd.zero(8 * (f.length + 1))]);
  IMPORTS.forEach(([dll, fns], i) => {
    const nm = rd.str(dll);
    fns.forEach((fn, j) => { rd.align(2); const hn = rd.zero(2); rd.s16(hn, j * 3); rd.str(fn); rd.s64(arrays[i][0] + 8 * j, rd.r(hn)); rd.s64(arrays[i][1] + 8 * j, rd.r(hn)); });
    rd.s32(desc + 20 * i, rd.r(arrays[i][0])); rd.s32(desc + 20 * i + 12, rd.r(nm)); rd.s32(desc + 20 * i + 16, rd.r(arrays[i][1]));
  });
  rd.align(4);
  const exp = rd.zero(40), EXPS = ['NvOptimusEnablement', 'StellarSampleVersion'], fa = rd.zero(8), na = rd.zero(8), oa = rd.zero(4), mod = rd.str('installer.exe');
  EXPS.forEach((n, i) => { rd.s32(fa + 4 * i, 0x1100 + 0x80 * i); rd.s32(na + 4 * i, rd.r(rd.str(n))); rd.s16(oa + 2 * i, i); });
  rd.s32(exp + 4, ts); rd.s32(exp + 12, rd.r(mod)); rd.s32(exp + 16, 1); rd.s32(exp + 20, 2); rd.s32(exp + 24, 2); rd.s32(exp + 28, rd.r(fa)); rd.s32(exp + 32, rd.r(na)); rd.s32(exp + 36, rd.r(oa));
  const expSize = rd.pos - exp;
  rd.align(4);
  const dbg = rd.zero(28), cv = rd.put([...new TextEncoder().encode('RSDS'), ...Array.from({ length: 16 }, (_, i) => (i * 29 + 5) & 255), 1, 0, 0, 0, ...new TextEncoder().encode('C:\\build\\stellar-sample\\x64\\Release\\installer.pdb'), 0]);
  rd.s32(dbg + 4, ts); rd.s32(dbg + 12, 2); rd.s32(dbg + 16, rd.pos - cv); rd.s32(dbg + 20, rd.r(cv));
  /* .rsrc: two icons, their group, the version and the manifest */
  const fixed = new Buf(0); fixed.zero(52); fixed.s32(0, 0xfeef04bd); fixed.s32(4, 0x10000); fixed.s32(8, 2 << 16); fixed.s32(12, 0); fixed.s32(16, 2 << 16); fixed.s32(20, 0); fixed.s32(24, 0x3f); fixed.s32(32, 0x40004); fixed.s32(36, 1);
  const STR = [['CompanyName', 'Stellar Sample Software'], ['FileDescription', 'Stellar Sample installer'], ['FileVersion', '2.0.0.0'], ['InternalName', 'installer'], ['LegalCopyright', '© 2026 Stellar Sample Software'], ['OriginalFilename', 'installer.exe'], ['ProductName', 'Stellar Sample'], ['ProductVersion', '2.0.0']];
  const version = vblock('VS_VERSION_INFO', fixed.bytes(), 0, [vblock('StringFileInfo', null, 1, [vblock('040904b0', null, 1, STR.map(([k, v]) => vblock(k, u16z(v), 1)))]), vblock('VarFileInfo', null, 1, [vblock('Translation', new Uint8Array([9, 4, 0xb0, 4]), 0)])]);
  const ic32 = dib(32), ic16 = dib(16), grp = new Buf(0); grp.zero(6); grp.s16(2, 1); grp.s16(4, 2);
  [[32, ic32, 1], [16, ic16, 2]].forEach(([n, data, id]) => { const e = grp.zero(14); grp.a[e] = n; grp.a[e + 1] = n; grp.s16(e + 4, 1); grp.s16(e + 6, 32); grp.s32(e + 8, data.length); grp.s16(e + 12, id); });
  const TYPES = [[3, [[1, ic32], [2, ic16]]], [14, [[1, grp.bytes()]]], [16, [[1, version]]], [24, [[1, new TextEncoder().encode(MANIFEST)]]]];
  const rs = new Buf(0x3000), leaves = [];
  const rootDir = rs.zero(16 + 8 * TYPES.length); rs.s16(rootDir + 14, TYPES.length);
  TYPES.forEach(([type, names], i) => {
    const td = rs.zero(16 + 8 * names.length); rs.s16(td + 14, names.length); rs.s32(rootDir + 16 + i * 8, type); rs.s32(rootDir + 20 + i * 8, (td | 0x80000000) >>> 0);
    names.forEach(([id, data], j) => { const ld = rs.zero(24); rs.s16(ld + 14, 1); rs.s32(td + 16 + j * 8, id); rs.s32(td + 20 + j * 8, (ld | 0x80000000) >>> 0); leaves.push({ ld, data }); });
  });
  for (const L of leaves) { L.de = rs.zero(16); rs.s32(L.ld + 16, 1033); rs.s32(L.ld + 20, L.de); }
  for (const L of leaves) { rs.align(8); const p = rs.put(L.data); rs.s32(L.de, rs.r(p)); rs.s32(L.de + 4, L.data.length); }
  /* the file: headers, then the three sections on 0x200 boundaries */
  const up = (v, a) => Math.ceil(v / a) * a, rdata = rd.bytes(), rsrc = rs.bytes();
  const SECS = [['.text', 0x1000, text, 0x60000020], ['.rdata', 0x2000, rdata, 0x40000040], ['.rsrc', 0x3000, rsrc, 0x40000040]];
  let raw = 0x400; SECS.forEach(s => { s.push(raw); raw += up(s[2].length, 0x200); });
  const payload = new Uint8Array(4096); let x = 2463534242; for (let i = 0; i < payload.length; i++) { x ^= x << 13; x ^= x >>> 17; x ^= x << 5; payload[i] = x & 255; }
  const total = up(raw + payload.length, 8), f = new Buf(0); f.zero(total);
  const w = (o, b) => { for (let i = 0; i < b.length; i++) f.a[o + i] = b[i]; };
  w(0, [0x4d, 0x5a, 0x90, 0, 3, 0, 0, 0, 4, 0, 0, 0, 0xff, 0xff]); f.s32(0x3c, 0x80);
  w(0x40, new TextEncoder().encode('This program cannot be run in DOS mode.\r\r\n$'));
  w(0x80, [0x50, 0x45, 0, 0]); f.s16(0x84, 0x8664); f.s16(0x86, SECS.length); f.s32(0x88, ts); f.s16(0x94, 240); f.s16(0x96, 0x22);
  const o = 0x98; f.s16(o, 0x20b); f.a[o + 2] = 14; f.a[o + 3] = 40; f.s32(o + 4, 0x200); f.s32(o + 8, rdata.length + rsrc.length); f.s32(o + 16, 0x1000); f.s32(o + 20, 0x1000);
  f.s64(o + 24, 0x140000000); f.s32(o + 32, 0x1000); f.s32(o + 36, 0x200); f.s16(o + 40, 6); f.s16(o + 48, 6);
  f.s32(o + 56, up(0x3000 + rsrc.length, 0x1000)); f.s32(o + 60, 0x400); f.s16(o + 68, 2); f.s16(o + 70, 0xc160);
  f.s64(o + 72, 0x100000); f.s64(o + 80, 0x1000); f.s64(o + 88, 0x100000); f.s64(o + 96, 0x1000); f.s32(o + 108, 16);
  const dirAt = i => o + 112 + i * 8, setDir = (i, rva, sz) => { f.s32(dirAt(i), rva); f.s32(dirAt(i) + 4, sz); };
  setDir(0, rd.r(exp), expSize); setDir(1, rd.r(desc), 20 * (IMPORTS.length + 1)); setDir(2, 0x3000, rsrc.length); setDir(6, rd.r(dbg), 28);
  SECS.forEach(([name, va, data, flags, at], i) => {
    const h = 0x188 + i * 40; w(h, new TextEncoder().encode(name)); f.s32(h + 8, data.length); f.s32(h + 12, va); f.s32(h + 16, up(data.length, 0x200)); f.s32(h + 20, at); f.s32(h + 36, flags >>> 0);
    w(at, data);
  });
  f.s32(SECS[1][4] + dbg + 24, SECS[1][4] + cv);  /* the CodeView record's file offset */
  w(raw, payload);
  return { img: f.bytes(), secEntry: dirAt(4), checksum: o + 64 };
}
async function sample() {
  const C = R.cert, W = C.der, S = crypto.subtle;
  const { img, secEntry, checksum } = sampleImage();
  const blob = new Blob([img.subarray(0, checksum), img.subarray(checksum + 4, secEntry), img.subarray(secEntry + 8)]);
  const fileDigest = new Uint8Array(await S.digest('SHA-256', await blob.arrayBuffer()));
  const SHA256 = () => W.seq(W.oid('2.16.840.1.101.3.4.2.1'), W.null());
  const bmpRaw = s => W.bmp(s).subarray(s.length * 2 < 128 ? 2 : 3);
  const spc = W.seq(W.seq(W.oid('1.3.6.1.4.1.311.2.1.15'), W.seq(W.bits(new Uint8Array(0)), W.ctx(0, W.ctx(2, W.ctxp(0, bmpRaw('<<<Obsolete>>>')))))), W.seq(SHA256(), W.octet(fileDigest)));
  const md = new Uint8Array(await S.digest('SHA-256', C.bytes(C.asn1(spc))));
  const keys = await S.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const spki = new Uint8Array(await S.exportKey('spki', keys.publicKey));
  const now = Date.now(), D = n => new Date(now + n * 86400000);
  const caName = [['2.5.4.6', 'US'], ['2.5.4.10', 'Stellar Sample Trust'], ['2.5.4.3', 'Stellar Sample Code Signing CA']];
  const subj = [['2.5.4.6', 'ES'], ['2.5.4.7', 'Madrid'], ['2.5.4.10', 'Stellar Sample Software'], ['2.5.4.3', 'Stellar Sample Software']];
  const serial = new Uint8Array([0x3a, 0x51, 0x7c, 0x09, 0x22, 0xe4, 0x18, 0x6b, 0x5d, 0x90, 0x11, 0x2f]);
  const signer = C.makeCert({ serial, issuer: caName, subject: subj, from: D(-120), to: D(610), spki, eku: ['1.3.6.1.5.5.7.3.3'], ski: new Uint8Array(20).fill(7), aki: new Uint8Array(20).fill(9), sigAlg: '1.2.840.113549.1.1.11', crl: 'http://crl.stellar-sample.example/codesign.crl' });
  const ca = C.makeCert({ serial: new Uint8Array([1, 2, 3, 4]), issuer: caName, subject: caName, from: D(-2000), to: D(3000), spki: C.fakeRsa(4096), ca: true, ski: new Uint8Array(20).fill(9), sigLen: 512 });
  const attrs = W.set(
    W.seq(W.oid('1.2.840.113549.1.9.3'), W.set(W.oid('1.3.6.1.4.1.311.2.1.4'))),
    W.seq(W.oid('1.3.6.1.4.1.311.2.1.12'), W.set(W.seq(W.ctx(0, W.ctxp(0, bmpRaw('Stellar Sample installer'))), W.ctx(1, W.ctxp(0, new TextEncoder().encode('https://example.com/stellar-sample')))))),
    W.seq(W.oid('1.2.840.113549.1.9.4'), W.set(W.octet(md))));
  const raw = new Uint8Array(await S.sign({ name: 'ECDSA', hash: 'SHA-256' }, keys.privateKey, attrs));
  const trim = b => { let i = 0; while (i < b.length - 1 && b[i] === 0) i++; return b.subarray(i); };
  const sigDer = W.seq(W.int(trim(raw.subarray(0, 32))), W.int(trim(raw.subarray(32))));
  /* the time stamp (RFC 3161): its own small SignedData, signed by a sample time-stamping authority */
  const tsaName = [['2.5.4.10', 'Stellar Sample Trust'], ['2.5.4.3', 'Stellar Sample Timestamping']];
  const tsa = C.makeCert({ serial: new Uint8Array([7, 7, 7]), issuer: caName, subject: tsaName, from: D(-900), to: D(2000), spki: C.fakeRsa(2048), eku: ['1.3.6.1.5.5.7.3.8'] });
  const tst = W.seq(W.int(1), W.oid('1.3.6.1.4.1.601.10.3.1'), W.seq(SHA256(), W.octet(new Uint8Array(await S.digest('SHA-256', sigDer)))), W.int(424242), W.gen(D(-3)));
  const filler = new Uint8Array(256).fill(0x5a);
  const tsp = W.seq(W.oid('1.2.840.113549.1.7.2'), W.ctx(0, W.seq(W.int(3), W.set(SHA256()), W.seq(W.oid('1.2.840.113549.1.9.16.1.4'), W.ctx(0, W.octet(tst))), W.ctx(0, tsa),
    W.set(W.seq(W.int(1), W.seq(W.name(caName), W.int(new Uint8Array([7, 7, 7]))), SHA256(), W.seq(W.oid('1.2.840.113549.1.1.1'), W.null()), W.octet(filler))))));
  const unsigned = W.tlv(0xa1, W.seq(W.oid('1.3.6.1.4.1.311.3.3.1'), W.set(tsp)));
  const signed = attrs.slice(); signed[0] = 0xa0;
  const si = W.seq(W.int(1), W.seq(W.name(caName), W.int(serial)), SHA256(), signed, W.seq(W.oid('1.2.840.10045.4.3.2')), W.octet(sigDer), unsigned);
  const ci = W.seq(W.oid('1.2.840.113549.1.7.2'), W.ctx(0, W.seq(W.int(1), W.set(SHA256()), W.seq(W.oid('1.3.6.1.4.1.311.2.1.4'), W.ctx(0, spc)), W.ctx(0, signer, ca), W.set(si))));
  const len = Math.ceil((8 + ci.length) / 8) * 8, out = new Uint8Array(img.length + len), dv = new DataView(out.buffer);
  out.set(img); dv.setUint32(img.length, len, true); dv.setUint16(img.length + 4, 0x200, true); dv.setUint16(img.length + 6, 2, true); out.set(ci, img.length + 8);
  dv.setUint32(secEntry, img.length, true); dv.setUint32(secEntry + 4, len, true);
  return out.buffer;
}

R.pe = { parse, open, render, check, digest, entropy, versionInfo, manifest, sample, sampleImage };
})();
