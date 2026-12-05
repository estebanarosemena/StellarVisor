/* StellarVisor · more 3D models for the 3D viewer (js/model.js): glTF (.gltf and .glb), PLY (text and binary) and OFF.
   Each is read into the viewer's flat list of triangles and drawn, turned and measured as an STL is.
   - glTF 2.0: every mesh of the default scene (else every mesh) placed by its nodes' transforms (matrix or
     translation, rotation, scale); triangles, strips and fans; indices and positions of any component type
     (quantized ones too), sparse accessors. Buffers come from the .glb itself, from data: URIs, or from files beside
     the .gltf in its own folder or below it: never from the internet, never from a folder above. Draco and meshopt
     compression are said, not decoded.
   - PLY: the vertex and face elements (other elements skipped), ASCII, binary little- and big-endian.
   - OFF (also COFF, NOFF, STOFF): vertices and polygons.
   Models are bounded as the others: at most two million triangles. The parsers are pure (tools/test.mjs). */
'use strict';
(() => {
const R = window.R = window.R || {};
const t = (s, v) => (R.t ? R.t(s, v) : s);
const MAX_OUT = 18e6;   /* two million triangles (nine numbers each) */
const extOf = name => { const s = String(name).toLowerCase(), i = s.lastIndexOf('.'); return i >= 0 ? s.slice(i + 1) : ''; };
const bad = () => new Error('bad_model');
const u8 = b => (b instanceof Uint8Array ? b : ArrayBuffer.isView(b) ? new Uint8Array(b.buffer, b.byteOffset, b.byteLength) : new Uint8Array(b));

/* ---------- glTF ---------- */
const COMP = { 5120: [1, 'getInt8', 127], 5121: [1, 'getUint8', 255], 5122: [2, 'getInt16', 32767], 5123: [2, 'getUint16', 65535], 5125: [4, 'getUint32', 0], 5126: [4, 'getFloat32', 0] };
const NUM = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT2: 4, MAT3: 9, MAT4: 16 };
function glb(b) {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (dv.getUint32(0, true) !== 0x46546C67 || dv.getUint32(4, true) !== 2) throw new Error(t('Only glTF 2.0 models can be opened.'));
  let p = 12, json = null, bin = null;
  while (p + 8 <= b.length) {
    const len = dv.getUint32(p, true), type = dv.getUint32(p + 4, true), s = p + 8;
    if (s + len > b.length) break;
    if (type === 0x4E4F534A && !json) json = new TextDecoder().decode(b.subarray(s, s + len));
    else if (type === 0x004E4942 && !bin) bin = b.subarray(s, s + len);
    p = s + ((len + 3) & ~3);
  }
  if (!json) throw bad();
  return { json, bin };
}
/* a buffer's URI made safe: data: URIs decoded here; a relative path inside the model's folder (never "..", never a
   drive, a root or a scheme) read from the disk; anything else refused. Windows also takes ".. " and "..." for names it
   trims to "..", a colon in a name for a drive or a hidden stream, and CON, COM1… for devices (reading COM1 waits for
   a serial port): none of those is a file beside the model */
const DEVICE = /^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³]|conin\$|conout\$)(\.|$)/i;
function safeRel(uri) {
  let s; try { s = decodeURIComponent(String(uri)); } catch { return null; }
  s = s.replace(/\\/g, '/');
  if (/^[a-z][a-z0-9+.-]*:/i.test(s) || s.startsWith('/') || /[\0-\x1f]/.test(s)) return null;
  const parts = s.split('/').filter(p => p && p !== '.');
  if (!parts.length || parts.some(p => /^[.\s]+$/.test(p) || p.includes(':') || DEVICE.test(p))) return null;
  return parts;
}
/* a data: URI's bytes, or null when it is damaged */
function dataUri(uri) {
  const m = /^data:[^,]*?(;base64)?,(.*)$/s.exec(uri); if (!m) return null;
  try {
    if (!m[1]) return new TextEncoder().encode(decodeURIComponent(m[2]));
    const bin = atob(m[2].replace(/\s+/g, '')), out = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  } catch { return null; }
}
async function gltf(buf, name, env = {}) {
  const b = u8(buf);
  let json, bin = null;
  if (b.length >= 12 && b[0] === 0x67 && b[1] === 0x6C && b[2] === 0x54 && b[3] === 0x46) ({ json, bin } = glb(b));
  else json = new TextDecoder().decode(b);
  let G; try { G = JSON.parse(json.replace(/^﻿/, '')); } catch { throw bad(); }
  if (!G || typeof G !== 'object') throw bad();
  const ver = String((G.asset && G.asset.version) || '2.0');
  if (!/^2\./.test(ver)) throw new Error(t('Only glTF 2.0 models can be opened.'));
  const req = (G.extensionsRequired || []).concat(G.extensionsUsed || []).join(' ');
  if (/KHR_draco_mesh_compression|EXT_meshopt_compression|KHR_meshopt_compression/.test(req)) throw new Error(t('This glTF model is compressed (Draco or meshopt), which StellarVisor can’t read yet.'));
  /* the buffers, each read once when a model needs it (and a file named by several buffers read once) */
  const bufs = new Map(), files = new Map();
  const buffer = async i => {
    if (bufs.has(i)) return bufs.get(i);
    const B = (G.buffers || [])[i]; if (!B) throw bad();
    let data = null;
    if (B.uri == null) data = bin;
    else if (/^data:/i.test(B.uri)) data = dataUri(B.uri);
    else {
      const rel = safeRel(B.uri);
      if (!rel) throw new Error(t('This model asks for a file outside its folder ({name}): StellarVisor only reads files beside the model.', { name: String(B.uri).slice(0, 80) }));
      if (!env.readBeside) throw new Error(t('This model keeps its data in another file ({name}): open the .gltf from its folder, or use a .glb.', { name: rel.join('/') }));
      const key = rel.join('/');
      if (!files.has(key)) files.set(key, env.readBeside(rel).then(u8));
      try { data = await files.get(key); } catch { throw new Error(t('The file {name} this model needs is missing.', { name: rel.join('/') })); }
    }
    if (!data) throw bad();
    bufs.set(i, data); return data;
  };
  /* an accessor's values as numbers (normalized ones scaled), sparse values put over them. The numbers are kept as
     exactly as they are written in no more room than that needs: whole numbers (indices) in 32 bits, floats in 32 bits,
     only normalized and signed ones as doubles. Its size is checked against its buffer before anything is made, and
     one without a buffer (zeros, perhaps with sparse values) is bounded: a few lying bytes can't ask for gigabytes */
  const acc = async i => {
    const A = (G.accessors || [])[i]; if (!A) throw bad();
    const c = COMP[A.componentType], n = NUM[A.type], count = A.count | 0; if (!c || !n || count < 0 || count > 5e7) throw bad();
    const Arr = A.componentType === 5126 ? Float32Array : !A.normalized && (A.componentType === 5121 || A.componentType === 5123 || A.componentType === 5125) ? Uint32Array : Float64Array;
    let out;
    if (A.bufferView != null) {
      const V = (G.bufferViews || [])[A.bufferView]; if (!V) throw bad();
      const data = await buffer(V.buffer), base = (V.byteOffset | 0) + (A.byteOffset | 0), stride = V.byteStride || c[0] * n;
      const dv = new DataView(data.buffer, data.byteOffset, data.byteLength);
      if ((count && base + stride * (count - 1) + c[0] * n > data.length) || base < 0 || stride < 0) throw bad();
      out = new Arr(count * n);
      for (let k = 0; k < count; k++) for (let j = 0; j < n; j++) {
        let v = dv[c[1]](base + k * stride + j * c[0], true);
        if (A.normalized && c[2]) v = Math.max(v / c[2], -1);
        out[k * n + j] = v;
      }
    } else if (count * n > 3e7) throw bad();
    else out = new Arr(count * n);
    if (A.sparse && A.sparse.count > 0) {
      const S = A.sparse, ic = COMP[S.indices.componentType], iv = (G.bufferViews || [])[S.indices.bufferView], vv = (G.bufferViews || [])[S.values.bufferView];
      if (!ic || !iv || !vv) throw bad();
      const id = await buffer(iv.buffer), vd = await buffer(vv.buffer), idv = new DataView(id.buffer, id.byteOffset, id.byteLength), vdv = new DataView(vd.buffer, vd.byteOffset, vd.byteLength);
      const io = (iv.byteOffset | 0) + (S.indices.byteOffset | 0), vo = (vv.byteOffset | 0) + (S.values.byteOffset | 0);
      for (let k = 0; k < S.count; k++) {
        if (io + (k + 1) * ic[0] > id.length || vo + (k + 1) * c[0] * n > vd.length) throw bad();
        const at = idv[ic[1]](io + k * ic[0], true); if (at >= count) continue;
        for (let j = 0; j < n; j++) { let v = vdv[c[1]](vo + (k * n + j) * c[0], true); if (A.normalized && c[2]) v = Math.max(v / c[2], -1); out[at * n + j] = v; }
      }
    }
    return out;
  };
  /* node transforms: column-major 4 × 4 */
  const mul = (a, b) => { const o = new Float64Array(16); for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + j] * b[i * 4 + k]; o[i * 4 + j] = s; } return o; };
  const local = N => {
    if (Array.isArray(N.matrix) && N.matrix.length === 16 && N.matrix.every(Number.isFinite)) return Float64Array.from(N.matrix);
    const [x, y, z, w] = Array.isArray(N.rotation) && N.rotation.length === 4 ? N.rotation.map(Number) : [0, 0, 0, 1];
    const [sx, sy, sz] = Array.isArray(N.scale) && N.scale.length === 3 ? N.scale.map(Number) : [1, 1, 1];
    const [tx, ty, tz] = Array.isArray(N.translation) && N.translation.length === 3 ? N.translation.map(Number) : [0, 0, 0];
    const m = Float64Array.of(
      (1 - 2 * (y * y + z * z)) * sx, (2 * (x * y + z * w)) * sx, (2 * (x * z - y * w)) * sx, 0,
      (2 * (x * y - z * w)) * sy, (1 - 2 * (x * x + z * z)) * sy, (2 * (y * z + x * w)) * sy, 0,
      (2 * (x * z + y * w)) * sz, (2 * (y * z - x * w)) * sz, (1 - 2 * (x * x + y * y)) * sz, 0,
      tx, ty, tz, 1);
    return m.every(Number.isFinite) ? m : Float64Array.of(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1);
  };
  const out = [], meshCache = new Map();
  let meshes = 0, placed = 0;
  const drawMesh = async (mi, M) => {
    const mesh = (G.meshes || [])[mi]; if (!mesh) return;
    meshes++;
    const prims = Array.isArray(mesh.primitives) ? mesh.primitives : [];
    for (let pi = 0; pi < prims.length; pi++) {
      const P = prims[pi]; if (!P) continue;
      const mode = P.mode == null ? 4 : P.mode; if (mode < 4 || mode > 6 || !P.attributes || P.attributes.POSITION == null) continue;
      const key = `${mi}:${pi}`;
      let pr = meshCache.get(key);
      if (!pr) { pr = { pos: await acc(P.attributes.POSITION), idx: P.indices != null ? await acc(P.indices) : null }; meshCache.set(key, pr); }
      const pos = pr.pos, nv = pos.length / 3, n = pr.idx ? pr.idx.length : nv, at = k => (pr.idx ? pr.idx[k] : k);
      const put = i => { if (!(i >= 0 && i < nv)) return false; const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2]; out.push(M[0] * x + M[4] * y + M[8] * z + M[12], M[1] * x + M[5] * y + M[9] * z + M[13], M[2] * x + M[6] * y + M[10] * z + M[14]); return true; };
      const tri = (a, b2, c) => { if (out.length >= MAX_OUT) return; const l = out.length; if (!(put(a) && put(b2) && put(c))) out.length = l; };
      if (mode === 4) for (let k = 0; k + 2 < n && out.length < MAX_OUT; k += 3) tri(at(k), at(k + 1), at(k + 2));
      else if (mode === 5) for (let k = 0; k + 2 < n && out.length < MAX_OUT; k++) k % 2 ? tri(at(k + 1), at(k), at(k + 2)) : tri(at(k), at(k + 1), at(k + 2));
      else for (let k = 1; k + 1 < n && out.length < MAX_OUT; k++) tri(at(0), at(k), at(k + 1));
    }
  };
  const nodes = G.nodes || [];
  const walk = async (ni, parent, depth, seen) => {
    const N = nodes[ni]; if (!N || depth > 64 || seen.has(ni) || ++placed > 1e5 || out.length >= MAX_OUT) return;
    const M = mul(parent, local(N));
    if (N.mesh != null) await drawMesh(N.mesh, M);
    seen.add(ni);
    for (const c of Array.isArray(N.children) ? N.children : []) await walk(c, M, depth + 1, seen);
    seen.delete(ni);
  };
  const I = Float64Array.of(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1);
  const scene = (G.scenes || [])[G.scene | 0];
  let roots = scene && Array.isArray(scene.nodes) ? scene.nodes : null;
  if (!roots && nodes.length) { const kids = new Set(nodes.flatMap(n => (n && Array.isArray(n.children) ? n.children : []))); roots = nodes.map((_, i) => i).filter(i => !kids.has(i)); }
  if (roots && roots.length) for (const r of roots) await walk(r, I, 0, new Set());
  if (!out.length && !meshes) for (let i = 0; i < (G.meshes || []).length; i++) await drawMesh(i, I);
  if (!out.length) throw bad();
  return new Float32Array(out);
}

/* ---------- PLY ---------- */
const PLY_T = { char: [1, 'getInt8'], int8: [1, 'getInt8'], uchar: [1, 'getUint8'], uint8: [1, 'getUint8'], short: [2, 'getInt16'], int16: [2, 'getInt16'], ushort: [2, 'getUint16'], uint16: [2, 'getUint16'], int: [4, 'getInt32'], int32: [4, 'getInt32'], uint: [4, 'getUint32'], uint32: [4, 'getUint32'], float: [4, 'getFloat32'], float32: [4, 'getFloat32'], double: [8, 'getFloat64'], float64: [8, 'getFloat64'] };
function ply(buf) {
  const b = u8(buf);
  let p = 0; const line = () => { let s = ''; while (p < b.length && b[p] !== 0x0A && s.length < 4096) s += String.fromCharCode(b[p++]); p++; return s.replace(/\r$/, '').trim(); };
  if (line() !== 'ply') throw bad();
  let fmt = '', els = [], cur = null;
  for (let n = 0; n < 10000; n++) {
    if (p >= b.length) throw bad();
    const w = line().split(/\s+/);
    if (w[0] === 'format') fmt = w[1];
    else if (w[0] === 'element') { cur = { name: w[1], count: +w[2] || 0, props: [] }; els.push(cur); }
    else if (w[0] === 'property' && cur) cur.props.push(w[1] === 'list' ? { name: w[4], list: true, ct: w[2], it: w[3] } : { name: w[2], t: w[1] });
    else if (w[0] === 'end_header') break;
  }
  if (!/^(ascii|binary_little_endian|binary_big_endian)$/.test(fmt)) throw bad();
  const verts = [], out = [];
  const V = els.find(e => e.name === 'vertex'); if (!V || V.count > 5e7) throw bad();
  const xi = V.props.findIndex(q => q.name === 'x'), yi = V.props.findIndex(q => q.name === 'y'), zi = V.props.findIndex(q => q.name === 'z');
  if (xi < 0 || yi < 0 || zi < 0) throw bad();
  /* a face's corners: its vertex_indices (or vertex_index) list, else its first list (a face may also list its
     texture coordinates, before or after them) */
  for (const E of els) { const k = E.props.findIndex(q => q.list && /^vertex_ind(ices|ex)$/.test(q.name)); E.li = k >= 0 ? k : E.props.findIndex(q => q.list); }
  const face = (idx, nv) => {
    for (let k = 1; k + 1 < idx.length && out.length < MAX_OUT; k++) {
      const a = idx[0], b2 = idx[k], c = idx[k + 1];
      if (a >= 0 && a < nv && b2 >= 0 && b2 < nv && c >= 0 && c < nv) out.push(verts[a * 3], verts[a * 3 + 1], verts[a * 3 + 2], verts[b2 * 3], verts[b2 * 3 + 1], verts[b2 * 3 + 2], verts[c * 3], verts[c * 3 + 1], verts[c * 3 + 2]);
    }
  };
  if (fmt === 'ascii') {
    const text = new TextDecoder().decode(b.subarray(p)), tok = text.split(/\s+/).filter(Boolean); let q = 0;
    for (const E of els) for (let i = 0; i < E.count && E.props.length; i++) {
      const vals = [];
      for (const P of E.props) { if (q >= tok.length) break; if (P.list) { const n = Math.min(+tok[q++] || 0, 1000); const l = []; for (let k = 0; k < n; k++) l.push(+tok[q++]); vals.push(l); } else vals.push(+tok[q++]); }
      if (E === V) verts.push(vals[xi], vals[yi], vals[zi]);
      else if (E.name === 'face') { const l = vals[E.li]; if (l) face(l, verts.length / 3); }
      if (q >= tok.length) break;
    }
  } else {
    const le = fmt === 'binary_little_endian', dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
    const rd = ty => { const c = PLY_T[ty]; if (!c || p + c[0] > b.length) { p = b.length + 1; return 0; } const v = dv[c[1]](p, le); p += c[0]; return v; };
    for (const E of els) {
      for (let i = 0; i < E.count && p <= b.length && E.props.length; i++) {
        if (E === V) { const vals = E.props.map(P => P.list ? (() => { const n = rd(P.ct); for (let k = 0; k < n; k++) rd(P.it); return 0; })() : rd(P.t)); verts.push(vals[xi], vals[yi], vals[zi]); }
        else if (E.name === 'face') {
          let l = null;
          for (let j = 0; j < E.props.length; j++) { const P = E.props[j]; if (P.list) { const n = rd(P.ct); if (n > 1000) { p = b.length + 1; break; } const a = new Array(n); for (let k = 0; k < n; k++) a[k] = rd(P.it); if (j === E.li) l = a; } else rd(P.t); }
          if (l && p <= b.length) face(l, verts.length / 3);
        } else for (const P of E.props) { if (P.list) { const n = rd(P.ct); if (n > 1e6) { p = b.length + 1; break; } for (let k = 0; k < n; k++) rd(P.it); } else rd(P.t); }
      }
    }
  }
  /* a point cloud has no faces: nothing to draw as a surface */
  if (!out.length) throw new Error(verts.length ? t('This PLY file is a point cloud (no faces): StellarVisor draws surfaces only.') : 'bad_model');
  return new Float32Array(out);
}

/* ---------- OFF ---------- */
function off(buf) {
  /* line by line: a face may end with its colour, which is not an index */
  const lines = new TextDecoder().decode(u8(buf)).split(/\r?\n/).map(l => l.replace(/#.*/, '').trim()).filter(Boolean);
  let li = 0, head = (lines[li] || '').split(/\s+/);
  if (!/^(ST)?C?N?4?n?OFF$/.test(head[0] || '')) throw bad();
  const kind = head[0].replace(/OFF$/, ''), normal = /N/.test(kind), color = /C/.test(kind), tex = /ST/.test(kind);
  let counts = head.slice(1); li++;
  if (counts.length < 2) counts = (lines[li++] || '').split(/\s+/);
  const nv = +counts[0], nf = +counts[1];
  if (!(nv > 0 && nv <= lines.length - li) || !(nf >= 0)) throw bad();   /* (a vertex a line: a header can't ask for more) */
  const v = new Float64Array(nv * 3);
  for (let i = 0; i < nv; i++) { const w = (lines[li++] || '').split(/\s+/); v[i * 3] = +w[0]; v[i * 3 + 1] = +w[1]; v[i * 3 + 2] = +w[2]; }
  void normal; void color; void tex;
  const out = [];
  for (let f = 0; f < nf && li < lines.length && out.length < MAX_OUT; f++) {
    const w = lines[li++].split(/\s+/).map(Number), n = w[0] | 0; if (n < 3 || n > 1000) continue;
    for (let k = 1; k + 1 < n && out.length < MAX_OUT; k++) {
      const a = w[1] | 0, b2 = w[k + 1] | 0, c = w[k + 2] | 0;
      if (a >= 0 && a < nv && b2 >= 0 && b2 < nv && c >= 0 && c < nv) out.push(v[a * 3], v[a * 3 + 1], v[a * 3 + 2], v[b2 * 3], v[b2 * 3 + 1], v[b2 * 3 + 2], v[c * 3], v[c * 3 + 1], v[c * 3 + 2]);
    }
  }
  if (!out.length) throw bad();
  return new Float32Array(out);
}

/* ---------- into the 3D viewer ---------- */
const OWN = new Set(['gltf', 'glb', 'ply', 'off']);
if (R.model) {
  const base = R.model.open;
  /* path: the model's own path on the disk, for the buffers a .gltf keeps beside it */
  R.model.open = (buf, name, path) => {
    const e = extOf(name);
    if (!OWN.has(e)) return base(buf, name);
    const N = R.native, dir = /[\\/]/.test(path || '') ? String(path).replace(/[\\/][^\\/]*$/, '') : '';
    const sep = String(path || '').includes('\\') ? '\\' : '/';
    const env = { readBeside: dir && N && N.bytes ? rel => N.bytes(dir + sep + rel.join(sep)) : null };
    const run = e === 'gltf' || e === 'glb' ? gltf(buf, name, env) : Promise.resolve().then(() => (e === 'ply' ? ply(buf) : off(buf)));
    /* a damaged file's own errors (a field of the wrong type, a size no buffer can hold) said as a damaged model */
    return run.then(pos => R.model.build(pos)).catch(err => { throw err && (err.message === 'bad_model' || err instanceof TypeError || err instanceof RangeError) ? new Error(t("It isn't a valid {fmt} model, or it's damaged.", { fmt: e === 'glb' || e === 'gltf' ? 'glTF' : e.toUpperCase() })) : err; });
  };
}
R.mesh = { gltf, ply, off, safeRel };
})();
