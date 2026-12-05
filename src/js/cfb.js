/* StellarVisor · the Compound File reader (Microsoft's "structured storage", the container of the old Office files):
   legacy Excel workbooks (.xls, js/workbook.js), Word documents (.doc, js/odt.js) and Outlook messages (.msg,
   js/msg.js). A compound file is a small file system inside one file: sectors of 512 or 4096 bytes chained by a table
   (the FAT), a directory of storages (folders) and streams (files), and small streams kept apart in 64-byte pieces (the
   mini stream). Every chain is followed at most as many steps as the file has sectors, a directory that loops is walked
   once, and a stream never claims more bytes than the file holds: a damaged file fails with a message, never hangs. */
'use strict';
(() => {
const R = window.R = window.R || {};
const SIG = [0xD0, 0xCF, 0x11, 0xE0, 0xA1, 0xB1, 0x1A, 0xE1];
const END = 0xFFFFFFFE, FREE = 0xFFFFFFFF;
const isCfb = buf => { const b = buf instanceof Uint8Array ? buf : new Uint8Array(buf); return b.length >= 512 && SIG.every((x, i) => b[i] === x); };
const bad = () => new Error('bad_cfb');

function open(buf) {
  const b = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  if (!isCfb(b)) throw new Error('not_cfb');
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const u32 = o => (o + 4 <= b.length ? dv.getUint32(o, true) : END);
  const shift = dv.getUint16(30, true), mshift = dv.getUint16(32, true);
  if (shift !== 9 && shift !== 12) throw bad();
  const SS = 1 << shift, MS = 1 << (mshift > 0 && mshift < shift ? mshift : 6), cutoff = u32(56);
  const nSect = Math.ceil(Math.max(0, b.length - SS) / SS);
  const off = s => (s + 1) * SS;
  /* the FAT's own sectors: 109 in the header, the rest in a chain of DIFAT sectors */
  const fatSecs = [];
  for (let i = 0; i < 109; i++) { const s = u32(76 + i * 4); if (s < nSect) fatSecs.push(s); }
  for (let s = u32(68), n = 0; s < nSect && n < nSect; n++) {
    const per = SS / 4 - 1;
    for (let i = 0; i < per; i++) { const x = u32(off(s) + i * 4); if (x < nSect) fatSecs.push(x); }
    s = u32(off(s) + per * 4);
  }
  const fat = new Uint32Array(fatSecs.length * (SS / 4));
  fatSecs.forEach((s, k) => { for (let i = 0; i < SS / 4; i++) fat[k * (SS / 4) + i] = u32(off(s) + i * 4); });
  /* a chain of sectors, in order: stops at its end, at a sector outside the file, or when it comes back on itself */
  const chain = (start, table, limit) => {
    const out = [], seen = new Set();
    for (let s = start; s !== END && s !== FREE && s < limit && !seen.has(s) && out.length < limit; s = s < table.length ? table[s] : END) { seen.add(s); out.push(s); }
    return out;
  };
  const readChain = (start, size) => {
    const secs = chain(start, fat, nSect), want = Math.min(size, secs.length * SS), out = new Uint8Array(want);
    let o = 0;
    for (const s of secs) { if (o >= want) break; const from = off(s), n = Math.min(SS, want - o, Math.max(0, b.length - from)); if (n <= 0) break; out.set(b.subarray(from, from + n), o); o += n; }
    return o < want ? out.subarray(0, o) : out;
  };
  /* the directory: 128 bytes an entry */
  const dir = readChain(u32(48), nSect * SS), dd = new DataView(dir.buffer, dir.byteOffset, dir.byteLength), raw = [];
  for (let p = 0; p + 128 <= dir.length; p += 128) {
    const nl = Math.min(64, dd.getUint16(p + 64, true)), type = dir[p + 66];
    let name = ''; for (let i = 0; i + 1 < nl - 1; i += 2) name += String.fromCharCode(dd.getUint16(p + i, true));
    raw.push({ name, type, left: dd.getUint32(p + 68, true), right: dd.getUint32(p + 72, true), child: dd.getUint32(p + 76, true), start: dd.getUint32(p + 116, true), size: dd.getUint32(p + 120, true) });
  }
  const root = raw[0]; if (!root || root.type !== 5) throw bad();
  /* the mini stream (the root's own stream) and its table */
  const mfatBytes = readChain(u32(60), u32(64) * SS), mfat = new Uint32Array(mfatBytes.length >> 2), mv = new DataView(mfatBytes.buffer, mfatBytes.byteOffset, mfatBytes.byteLength);
  for (let i = 0; i < mfat.length; i++) mfat[i] = mv.getUint32(i * 4, true);
  let mini = null;
  const miniStream = () => mini || (mini = readChain(root.start, Math.min(root.size, b.length)));
  /* the tree: every storage's children (a red-black tree by its left and right siblings), walked once each */
  const entries = [], seen = new Set(), kids = new Map();   /* each storage's path (lower case) -> its entries */
  const walk = (idx, path, depth) => {
    const stack = [idx];
    while (stack.length) {
      const i = stack.pop(); if (i >= raw.length || seen.has(i)) continue; seen.add(i);
      const e = raw[i]; if (e.type !== 1 && e.type !== 2) { stack.push(e.left, e.right); continue; }
      const full = path ? `${path}/${e.name}` : e.name;
      const ent = { name: e.name, path: full, dir: e.type === 1, size: e.type === 2 ? e.size : 0, start: e.start };
      entries.push(ent);
      const pk = path.toLowerCase(); (kids.get(pk) || kids.set(pk, []).get(pk)).push(ent);
      if (e.type === 1 && depth < 32) walk(e.child, full, depth + 1);
      stack.push(e.left, e.right);
    }
  };
  seen.add(0); walk(root.child, '', 0);
  const byPath = new Map(entries.map(e => [e.path.toLowerCase(), e]));
  const read = which => {
    const e = typeof which === 'string' ? byPath.get(which.toLowerCase()) : which;
    if (!e || e.dir) return null;
    const size = Math.min(e.size, b.length);
    if (e.size < cutoff) {
      const ms = miniStream(), secs = chain(e.start, mfat, Math.ceil(ms.length / MS) + 1), out = new Uint8Array(Math.min(size, secs.length * MS));
      let o = 0;
      for (const s of secs) { if (o >= out.length) break; const from = s * MS, n = Math.min(MS, out.length - o, Math.max(0, ms.length - from)); if (n <= 0) break; out.set(ms.subarray(from, from + n), o); o += n; }
      return o < out.length ? out.subarray(0, o) : out;
    }
    return readChain(e.start, size);
  };
  /* the streams and storages right inside a storage ('' for the root): from the index made while walking (an Outlook
     message asks once per recipient and attachment, so a filter of every entry each time grew with their square) */
  const children = path => (kids.get(String(path || '').toLowerCase()) || []).slice();
  return { entries, read, children, has: p => byPath.has(String(p).toLowerCase()), find: p => byPath.get(String(p).toLowerCase()) || null };
}

/* a small compound file with the given streams ([[path, bytes]], storages made for the folders): the tests' and the
   preview's samples. Version 3 (512-byte sectors), every stream in the big sectors' FAT (no mini stream: the cutoff is
   set to 0, which readers accept) */
function make(list) {
  const SS = 512, enc = new TextEncoder();
  const files = list.map(([p, d]) => [p, typeof d === 'string' ? enc.encode(d) : d]);
  /* the directory entries: root, then storages and streams */
  const ents = [{ name: 'Root Entry', type: 5, kids: [] }], byPath = new Map([['', 0]]);
  const ensure = path => {
    if (byPath.has(path)) return byPath.get(path);
    const i = path.lastIndexOf('/'), parent = ensure(i < 0 ? '' : path.slice(0, i));
    const idx = ents.length; ents.push({ name: path.slice(i + 1), type: 1, kids: [] }); ents[parent].kids.push(idx); byPath.set(path, idx); return idx;
  };
  for (const [p, d] of files) { const i = p.lastIndexOf('/'), parent = ensure(i < 0 ? '' : p.slice(0, i)); const idx = ents.length; ents.push({ name: p.slice(i + 1), type: 2, kids: [], data: d }); ents[parent].kids.push(idx); }
  /* each storage's children as a chain of right siblings (a valid, if unbalanced, tree) */
  for (const e of ents) { e.child = e.kids.length ? e.kids[0] : FREE; e.kids.forEach((k, j) => { ents[k].right = j + 1 < e.kids.length ? e.kids[j + 1] : FREE; ents[k].left = FREE; }); }
  ents[0].left = ents[0].right = FREE;
  /* sectors: the streams, then the directory, then the FAT */
  const secs = [], fatList = [];
  const put = data => { const n = Math.max(1, Math.ceil(data.length / SS)), start = secs.length; for (let i = 0; i < n; i++) { const s = new Uint8Array(SS); s.set(data.subarray(i * SS, (i + 1) * SS)); secs.push(s); fatList.push(i + 1 < n ? start + i + 1 : END); } return start; };
  for (const e of ents) if (e.type === 2) e.start = e.data.length ? put(e.data) : END;
  const dirBytes = new Uint8Array(Math.ceil(ents.length / 4) * 512), dv = new DataView(dirBytes.buffer);
  ents.forEach((e, i) => {
    const p = i * 128, nm = e.name.slice(0, 31);
    for (let k = 0; k < nm.length; k++) dv.setUint16(p + k * 2, nm.charCodeAt(k), true);
    dv.setUint16(p + 64, (nm.length + 1) * 2, true); dirBytes[p + 66] = e.type; dirBytes[p + 67] = 1;
    dv.setUint32(p + 68, e.left ?? FREE, true); dv.setUint32(p + 72, e.right ?? FREE, true); dv.setUint32(p + 76, e.child ?? FREE, true);
    dv.setUint32(p + 116, e.type === 2 ? e.start : e.type === 5 ? END : 0, true); dv.setUint32(p + 120, e.type === 2 ? e.data.length : 0, true);
  });
  for (let i = ents.length; i < dirBytes.length / 128; i++) { dv.setUint32(i * 128 + 68, FREE, true); dv.setUint32(i * 128 + 72, FREE, true); dv.setUint32(i * 128 + 76, FREE, true); }
  const dirStart = put(dirBytes);
  /* the FAT: enough sectors for every sector, its own included */
  let nFat = 1; while ((secs.length + nFat) > nFat * 128) nFat++;
  const fatStart = secs.length; for (let i = 0; i < nFat; i++) { fatList.push(0xFFFFFFFD); secs.push(new Uint8Array(SS)); }
  const fat = new Uint32Array(nFat * 128).fill(FREE); fatList.forEach((v, i) => { fat[i] = v; });
  for (let i = 0; i < nFat; i++) secs[fatStart + i].set(new Uint8Array(fat.buffer, i * 512, 512));
  const head = new Uint8Array(SS), hv = new DataView(head.buffer);
  head.set(SIG); hv.setUint16(24, 0x3E, true); hv.setUint16(26, 3, true); hv.setUint16(28, 0xFFFE, true); hv.setUint16(30, 9, true); hv.setUint16(32, 6, true);
  hv.setUint32(44, nFat, true); hv.setUint32(48, dirStart, true); hv.setUint32(56, 0, true); hv.setUint32(60, END, true); hv.setUint32(64, 0, true); hv.setUint32(68, END, true); hv.setUint32(72, 0, true);
  for (let i = 0; i < 109; i++) hv.setUint32(76 + i * 4, i < nFat ? fatStart + i : FREE, true);
  const out = new Uint8Array(SS * (secs.length + 1)); out.set(head); secs.forEach((s, i) => out.set(s, (i + 1) * SS));
  return out;
}

R.cfb = { open, isCfb, make };
})();
