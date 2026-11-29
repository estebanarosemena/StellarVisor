/* StellarReader · SQLite databases, read only.
   The file is read page by page as SQLite lays it out: the schema table on page 1 lists every table, each table is a
   B-tree of rows, each row a record of typed values (overflowing to further pages when it is long). Nothing is
   written, nothing is run: no SQL engine, only the bytes. WITHOUT ROWID tables and a pending -wal file are not read. */
(() => {
const R = window.R = window.R || {};

function open(buf) {
  const b = new Uint8Array(buf), dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (new TextDecoder().decode(b.subarray(0, 15)) !== 'SQLite format 3') throw new Error('bad_db');
  let ps = dv.getUint16(16); if (ps === 1) ps = 65536;
  const usable = ps - b[20], enc = dv.getUint32(56);
  const dec = new TextDecoder(enc === 2 ? 'utf-16le' : enc === 3 ? 'utf-16be' : 'utf-8');
  const pages = Math.floor(b.length / ps);
  const pageAt = n => { if (n < 1 || n > pages) throw new Error('bad_db'); return (n - 1) * ps; };
  const varint = p => { let v = 0; for (let i = 0; i < 9; i++) { const c = b[p + i]; if (i === 8) return [v * 256 + c, p + 9]; v = v * 128 + (c & 127); if (!(c & 128)) return [v, p + i + 1]; } return [v, p + 9]; };

  /* a cell's whole payload, following its overflow pages */
  const payload = (p, size) => {
    const X = usable - 35;
    if (size <= X) return b.subarray(p, p + size);
    const M = Math.floor((usable - 12) * 32 / 255) - 23, K = M + (size - M) % (usable - 4), local = K <= X ? K : M;
    const out = new Uint8Array(size); out.set(b.subarray(p, p + local));
    let got = local, next = dv.getUint32(p + local), guard = 0;
    while (got < size && next && guard++ < 1e6) { const o = pageAt(next), n = Math.min(usable - 4, size - got); out.set(b.subarray(o + 4, o + 4 + n), got); got += n; next = dv.getUint32(o); }
    return out;
  };
  /* a record's values */
  const record = rec => {
    const rv = new DataView(rec.buffer, rec.byteOffset, rec.byteLength);
    let [hs, p] = (() => { let v = 0, i = 0; for (; i < 9; i++) { const c = rec[i]; v = v * 128 + (c & 127); if (!(c & 128)) break; } return [v, i + 1]; })();
    const types = [];
    while (p < hs) { let v = 0, i = 0; for (; i < 9; i++) { const c = rec[p + i]; v = v * 128 + (c & 127); if (!(c & 128)) break; } types.push(v); p += i + 1; }
    let q = hs; const vals = [];
    for (const t of types) {
      if (t === 0) vals.push(null);
      else if (t >= 1 && t <= 6) { const n = [0, 1, 2, 3, 4, 6, 8][t]; let v = 0n; for (let i = 0; i < n; i++) v = (v << 8n) | BigInt(rec[q + i]); if (rec[q] & 128) v -= 1n << BigInt(n * 8); vals.push(v >= BigInt(Number.MIN_SAFE_INTEGER) && v <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(v) : v.toString()); q += n; }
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
    const rows = []; let count = 0, guard = 0;
    const stack = [root];
    while (stack.length && guard++ < 2e6) {
      const n = stack.pop(), o = pageAt(n), h = n === 1 ? o + 100 : o, type = b[h], cells = dv.getUint16(h + 3);
      if (type === 0x05) {
        const kids = [];
        for (let i = 0; i < cells; i++) kids.push(dv.getUint32(o + dv.getUint16(h + 12 + i * 2)));
        kids.push(dv.getUint32(h + 8));
        for (let i = kids.length - 1; i >= 0; i--) stack.push(kids[i]);
      } else if (type === 0x0D) {
        count += cells;
        for (let i = 0; i < cells && rows.length < limit; i++) {
          let p = o + dv.getUint16(h + 8 + i * 2); const [size, p1] = varint(p); const [rowid, p2] = varint(p1);
          rows.push({ rowid, vals: record(payload(p2, size)) });
        }
      } else throw new Error('bad_db');
    }
    return { rows, count };
  };
  const master = walk(1, 1e5).rows.map(r => ({ type: r.vals[0], name: r.vals[1], table: r.vals[2], root: r.vals[3], sql: r.vals[4] || '' }));
  const tables = master.filter(m => m.type === 'table' && m.root && !/^sqlite_/.test(m.name));
  return {
    pageSize: ps, pages, encoding: enc === 2 || enc === 3 ? 'UTF-16' : 'UTF-8',
    tables: tables.map(t => ({ name: t.name, sql: t.sql, root: t.root, noRowid: /\)\s*without\s+rowid\s*;?\s*$/i.test(t.sql), cols: columns(t.sql) })),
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
  return parts.filter(p => !/^(constraint|primary\s+key|unique|check|foreign\s+key)\b/i.test(p)).map(p => {
    const m = /^("([^"]+)"|`([^`]+)`|\[([^\]]+)\]|'([^']+)'|(\S+))\s*(.*)$/s.exec(p) || [];
    const name = m[2] || m[3] || m[4] || m[5] || m[6] || p, rest = m[7] || '';
    return { name, type: (/^([a-z ]+?)(\(|\s+(not|null|primary|default|unique|check|references|collate|generated|constraint)\b|$)/i.exec(rest) || [])[1] || '', ipk: /^integer\b/i.test(rest) && /primary\s+key/i.test(rest) && !/desc/i.test(rest) };
  });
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
