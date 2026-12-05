/* StellarVisor · SQLite databases, read only.
   The file is read page by page as SQLite lays it out: the schema table on page 1 lists every table, each table is a
   B-tree of rows, each row a record of typed values (overflowing to further pages when it is long). Nothing is
   written, nothing is run: no SQL engine, only the bytes. WITHOUT ROWID tables and a pending -wal file are not read. */
(() => {
const R = window.R = window.R || {};

function open(buf) {
  const b = new Uint8Array(buf), dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (new TextDecoder().decode(b.subarray(0, 15)) !== 'SQLite format 3') throw new Error('bad_db');
  let ps = dv.getUint16(16); if (ps === 1) ps = 65536;
  if (ps < 512 || ps > 65536 || (ps & (ps - 1))) throw new Error('bad_db');
  const usable = ps - b[20], enc = dv.getUint32(56);
  if (usable < 480) throw new Error('bad_db');
  const dec = new TextDecoder(enc === 2 ? 'utf-16le' : enc === 3 ? 'utf-16be' : 'utf-8');
  const pages = Math.floor(b.length / ps);
  const pageAt = n => { if (n < 1 || n > pages) throw new Error('bad_db'); return (n - 1) * ps; };
  const varint = p => { let v = 0; for (let i = 0; i < 9; i++) { const c = b[p + i]; if (i === 8) return [v * 256 + c, p + 9]; v = v * 128 + (c & 127); if (!(c & 128)) return [v, p + i + 1]; } return [v, p + 9]; };

  /* a record's header: its size and its values' serial types */
  const len = t => t >= 1 && t <= 6 ? [0, 1, 2, 3, 4, 6, 8][t] : t === 7 ? 8 : t >= 12 ? Math.floor((t - 12) / 2) : 0;
  const isBlob = t => t >= 12 && t % 2 === 0;
  const header = rec => {
    let hs = 0, p = 0;
    for (; p < 9; p++) { const c = rec[p]; hs = hs * 128 + (c & 127); if (!(c & 128)) break; }
    p++;
    const types = [], end = Math.min(hs, rec.length);
    while (p < end && types.length < 4096) { let v = 0, i = 0; for (; i < 9; i++) { const c = rec[p + i]; v = v * 128 + (c & 127); if (!(c & 128)) break; } types.push(v); p += i + 1; }
    return { hs, types };
  };
  /* a cell's payload, following its overflow pages, as far as its last value that isn't a BLOB (a BLOB is shown by
     its size only, so a table of photos never copies them). `used`: the overflow pages this table has read already; a
     page that two cells claim is a damaged (or hostile) file, which would otherwise copy the same pages again and
     again, for every row: the value that reaches one is cut there (it reads as empty) */
  const payload = (p, size, used) => {
    const X = usable - 35;
    if (size > pages * usable) throw new Error('bad_db');
    if (size <= X) return b.subarray(p, p + size);
    const M = Math.floor((usable - 12) * 32 / 255) - 23, K = M + (size - M) % (usable - 4), local = K <= X ? K : M;
    const head = b.subarray(p, p + local), h = header(head);
    let need = size;
    if (h.hs <= head.length) { let q = h.hs; need = h.hs; for (const t of h.types) { const n = len(t); if (n && !isBlob(t)) need = q + n; q += n; } need = Math.min(size, need); }
    const parts = [head.subarray(0, need)];
    let got = parts[0].length, next = dv.getUint32(p + local), hops = 0;
    const most = Math.ceil((size - local) / (usable - 4));
    while (got < need && next && hops++ < most) {
      if (used.has(next)) break;
      used.add(next);
      const o = pageAt(next), part = b.subarray(o + 4, o + 4 + Math.min(usable - 4, need - got));
      parts.push(part); got += part.length; next = dv.getUint32(o);
    }
    if (parts.length === 1) return parts[0];
    const out = new Uint8Array(got); let at = 0;
    for (const x of parts) { out.set(x, at); at += x.length; }
    return out;
  };
  /* a record's values (size: the whole payload's, where only its start was read) */
  const record = (rec, size = rec.length) => {
    const rv = new DataView(rec.buffer, rec.byteOffset, rec.byteLength);
    const { hs: hs0, types } = header(rec), hs = Math.min(hs0, rec.length);
    let q = hs; const vals = [];
    for (const t of types) {
      if (q + len(t) > (isBlob(t) ? size : rec.length)) { vals.push(null); q = rec.length; continue; }
      if (t === 0) vals.push(null);
      else if (t >= 1 && t <= 5) { const n = [0, 1, 2, 3, 4, 6][t]; let v = 0; for (let i = 0; i < n; i++) v = v * 256 + rec[q + i]; if (rec[q] & 128) v -= 2 ** (n * 8); vals.push(v); q += n; }
      else if (t === 6) { const v = rv.getBigInt64(q); vals.push(v >= BigInt(Number.MIN_SAFE_INTEGER) && v <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(v) : v.toString()); q += 8; }
      else if (t === 7) { vals.push(rv.getFloat64(q)); q += 8; }
      else if (t === 8 || t === 9) vals.push(t - 8);
      else if (t >= 12 && t % 2 === 0) { const n = (t - 12) / 2; vals.push({ blob: n }); q += n; }
      else if (t >= 13) { const n = (t - 13) / 2; vals.push(dec.decode(rec.subarray(q, q + n))); q += n; }
      else vals.push(null);
    }
    return vals;
  };
  /* walks a table B-tree in order; stops after `limit` rows but keeps counting */
  const walk = (root, limit) => {
    const rows = []; let count = 0;
    const stack = [root], seen = new Set(), used = new Set();
    while (stack.length) {
      const n = stack.pop(); if (seen.has(n)) throw new Error('bad_db'); seen.add(n);
      const o = pageAt(n), h = n === 1 ? o + 100 : o, type = b[h], cells = dv.getUint16(h + 3);
      if (h + 8 + cells * 2 > o + ps) throw new Error('bad_db');
      if (type === 0x05) {
        const kids = [];
        for (let i = 0; i < cells; i++) kids.push(dv.getUint32(o + dv.getUint16(h + 12 + i * 2)));
        kids.push(dv.getUint32(h + 8));
        for (let i = kids.length - 1; i >= 0; i--) stack.push(kids[i]);
      } else if (type === 0x0D) {
        count += cells;
        for (let i = 0; i < cells && rows.length < limit; i++) {
          let p = o + dv.getUint16(h + 8 + i * 2); const [size, p1] = varint(p); const [rowid, p2] = varint(p1);
          rows.push({ rowid, vals: record(payload(p2, size, used), size) });
        }
      } else throw new Error('bad_db');
    }
    return { rows, count };
  };
  const master = walk(1, 1e5).rows.map(r => ({ type: r.vals[0], name: r.vals[1], table: r.vals[2], root: r.vals[3], sql: r.vals[4] || '' }));
  const tables = master.filter(m => m.type === 'table' && m.root && !/^sqlite_/.test(m.name));
  return {
    pageSize: ps, pages, encoding: enc === 2 || enc === 3 ? 'UTF-16' : 'UTF-8',
    tables: tables.map(t => ({ name: t.name, sql: t.sql, root: t.root, noRowid: /\)\s*(strict\s*,\s*)?without\s+rowid\b/i.test(t.sql), cols: columns(t.sql) })),
    views: master.filter(m => m.type === 'view').map(v => v.name), indexes: master.filter(m => m.type === 'index' && m.sql).length,
    read: (t, limit = 2000) => {
      if (t.noRowid) throw new Error('no_rowid');
      const { rows, count } = walk(t.root, limit);
      const ipk = t.cols.findIndex(c => c.ipk);
      return { count, rows: rows.map(r => { const v = r.vals.slice(); if (ipk >= 0 && v[ipk] == null) v[ipk] = r.rowid; while (v.length < t.cols.length) v.push(null); return v; }) };
    },
  };
}
/* column names (and the INTEGER PRIMARY KEY, which lives in the row id) from the CREATE TABLE text */
function columns(sql) {
  const a = sql.indexOf('('), z = sql.lastIndexOf(')'); if (a < 0 || z < a) return [];
  const body = sql.slice(a + 1, z), parts = []; let depth = 0, cur = '', q = '';
  for (const ch of body) {
    if (q) { cur += ch; if (ch === q) q = ''; continue; }
    if (ch === '"' || ch === '\'' || ch === '`' || ch === '[') { q = ch === '[' ? ']' : ch; cur += ch; continue; }
    if (ch === '(') depth++; else if (ch === ')') depth--;
    if (ch === ',' && depth === 0) { parts.push(cur.trim()); cur = ''; } else cur += ch;
  }
  if (cur.trim()) parts.push(cur.trim());
  const tablePk = (parts.map(p => /^(?:constraint\s+\S+\s+)?primary\s+key\s*\(\s*["`\[]?([^"`\]\s,)]+)["`\]]?\s*\)/i.exec(p)).find(Boolean) || [])[1];
  const cols = parts.filter(p => !/^(constraint|primary\s+key|unique|check|foreign\s+key)\b/i.test(p)).map(p => {
    const m = /^("([^"]+)"|`([^`]+)`|\[([^\]]+)\]|'([^']+)'|(\S+))\s*(.*)$/s.exec(p) || [];
    const name = m[2] || m[3] || m[4] || m[5] || m[6] || p, rest = m[7] || '';
    return { name, type: (/^([a-z ]+?)(\(|\s+(not|null|primary|default|unique|check|references|collate|generated|constraint)\b|$)/i.exec(rest) || [])[1] || '', ipk: /^integer\b/i.test(rest) && /primary\s+key/i.test(rest) && !/desc/i.test(rest) };
  });
  if (tablePk) { const c = cols.find(x => x.name.toLowerCase() === tablePk.toLowerCase()); if (c && /^integer$/i.test(c.type.trim())) c.ipk = true; }
  return cols;
}

/* the preview's sample: a small database written by hand, one page per table */
function sample() {
  const PS = 1024, enc = new TextEncoder();
  const vint = n => { const out = []; do { out.unshift(n & 127); n = Math.floor(n / 128); } while (n); for (let i = 0; i < out.length - 1; i++) out[i] |= 128; return out; };
  const rec = vals => {
    const types = [], body = [];
    for (const v of vals) {
      if (v == null) types.push(0);
      else if (typeof v === 'number' && Number.isInteger(v)) { if (v === 0) types.push(8); else if (v === 1) types.push(9); else { types.push(4); body.push((v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255); } }
      else if (typeof v === 'number') { types.push(7); const f = new DataView(new ArrayBuffer(8)); f.setFloat64(0, v); for (let i = 0; i < 8; i++) body.push(f.getUint8(i)); }
      else { const t = enc.encode(String(v)); types.push(13 + t.length * 2); body.push(...t); }
    }
    const th = types.flatMap(vint); let hs = th.length + 1; if (hs > 127) hs++;
    return [...vint(hs), ...th, ...body];
  };
  const leaf = (rows, first) => {
    const p = new Uint8Array(PS), dv = new DataView(p.buffer), h = first ? 100 : 0;
    let end = PS; const ptrs = [];
    rows.forEach((vals, i) => { const r = rec(vals), cell = [...vint(r.length), ...vint(i + 1), ...r]; end -= cell.length; p.set(cell, end); ptrs.push(end); });
    p[h] = 0x0D; dv.setUint16(h + 3, rows.length); dv.setUint16(h + 5, end);
    ptrs.forEach((o, i) => dv.setUint16(h + 8 + i * 2, o));
    return p;
  };
  const prod = [['Cuaderno A5', 'Papelería', 3.5, 120], ['Bolígrafo azul', 'Papelería', 0.9, 340], ['Agenda 2027', 'Papelería', 12, 45], ['Carpeta', 'Oficina', 2.4, 80], ['Marcadores', 'Oficina', 1.75, 150], ['Grapadora', 'Oficina', 8.9, 22], ['Archivador', 'Oficina', 4.2, 64]];
  const prov = [['Papeles del Norte', 'Bilbao', 'ventas@papelesnorte.example'], ['Oficina Total', 'Madrid', 'pedidos@oficinatotal.example'], ['Tintas Sur', 'Sevilla', null]];
  const s1 = 'CREATE TABLE productos (id INTEGER PRIMARY KEY, nombre TEXT NOT NULL, categoria TEXT, precio REAL, unidades INTEGER)';
  const s2 = 'CREATE TABLE proveedores (id INTEGER PRIMARY KEY, nombre TEXT, ciudad TEXT, correo TEXT)';
  const p1 = leaf([['table', 'productos', 'productos', 2, s1], ['table', 'proveedores', 'proveedores', 3, s2]], true);
  const head = enc.encode('SQLite format 3\u0000'); p1.set(head, 0);
  const d1 = new DataView(p1.buffer); d1.setUint16(16, PS); p1[18] = 1; p1[19] = 1; p1[21] = 64; p1[22] = 32; p1[23] = 32; d1.setUint32(28, 3); d1.setUint32(44, 4); d1.setUint32(56, 1); d1.setUint32(96, 3045000);
  const p2 = leaf(prod.map(r => [null, ...r])), p3 = leaf(prov.map(r => [null, ...r]));
  const out = new Uint8Array(PS * 3); out.set(p1, 0); out.set(p2, PS); out.set(p3, PS * 2);
  return out.buffer;
}

R.sqlite = { open, sample };
})();
