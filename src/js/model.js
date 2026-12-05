/* StellarVisor · 3D models (.stl, .obj) on a WebGL canvas.
   STL (binary or text) and OBJ are read into one list of triangles; the model is centred, measured (its size along
   each axis, in the file's units) and drawn with soft light in the accent colour. Drag to turn it, scroll to come
   closer, double click to start again; the wire mode shows its triangles. Nothing leaves the PC. */
(() => {
const R = window.R = window.R || {};

/* ---------- reading ---------- */
function parseStl(buf) {
  const b = new Uint8Array(buf), dv = new DataView(buf);
  const n0 = b.length >= 84 ? dv.getUint32(80, true) : 0, head = new TextDecoder().decode(b.subarray(0, 300));
  /* text where the triangles should be (a binary STL's are floats, full of bytes below 32): a text STL, or text of
     another kind renamed .stl, which would otherwise be drawn as triangles of its letters */
  const texty = b.length > 84 && !b.subarray(84, 596).some(x => x < 9 || (x > 13 && x < 32)) && 84 + n0 * 50 !== b.length;
  const ascii = texty || (/^\s*solid\b/i.test(head) && /facet\s+normal/i.test(head));
  const n = !ascii && b.length >= 134 ? Math.min(n0 || Infinity, Math.floor((b.length - 84) / 50)) : 0;
  if (n) {
    const pos = new Float32Array(n * 9);
    for (let i = 0; i < n; i++) { const p = 84 + i * 50 + 12; for (let k = 0; k < 9; k++) pos[i * 9 + k] = dv.getFloat32(p + k * 4, true); }
    return pos;
  }
  const text = new TextDecoder().decode(b), out = [];
  const re = /vertex\s+([-+\d.eE]+)\s+([-+\d.eE]+)\s+([-+\d.eE]+)/g;
  let m; while ((m = re.exec(text))) out.push(+m[1], +m[2], +m[3]);
  if (!out.length) throw new Error('bad_model');
  out.length -= out.length % 9;
  return new Float32Array(out);
}
function parseObj(buf) {
  /* the vertices in one flat list (x, y, z, x, y, z…), not an array each: a model of millions stays light */
  const text = new TextDecoder().decode(buf), v = [], out = [];
  /* "v" and "f" may be indented or followed by a tab, as some exporters write them */
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (/^v\s/.test(line)) { const p = line.split(/\s+/); v.push(+p[1], +p[2], +p[3]); }
    else if (/^f\s/.test(line)) {
      const nv = v.length / 3, w = line.split(/\s+/), idx = new Array(w.length - 1);
      for (let j = 1; j < w.length; j++) { const i = parseInt(w[j], 10); idx[j - 1] = i < 0 ? nv + i : i - 1; }
      for (let k = 1; k + 1 < idx.length; k++) {
        for (let c = 0; c < 3; c++) {
          const i = c === 0 ? idx[0] : c === 1 ? idx[k] : idx[k + 1];
          if (!(i >= 0 && i < nv)) { out.length -= out.length % 9; break; }
          out.push(v[i * 3], v[i * 3 + 1], v[i * 3 + 2]);
        }
      }
    }
  }
  if (!out.length) throw new Error('bad_model');
  out.length -= out.length % 9;
  return new Float32Array(out);
}
/* 3MF (3D printing's own format): a ZIP (R.zip, js/docx.js) whose 3D/3dmodel.model holds each object's vertices and
   triangles; the build's items place them (and components made of other objects, also in other model files of the
   package, as Bambu Studio and OrcaSlicer write them), each with its transform; sizes in the file's unit, read in mm.
   Read asynchronously: open() returns a promise for these. */
const UNIT = { micron: .001, millimeter: 1, centimeter: 10, inch: 25.4, foot: 304.8, meter: 1000 };
async function read3mf(buf) {
  const z = await R.zip.open(buf), attrs = s => { const o = {}; for (const m of s.matchAll(/([\w:]+)\s*=\s*"([^"]*)"/g)) o[m[1].replace(/^\w+:/, '')] = m[2]; return o; };
  let main = '3D/3dmodel.model';
  const rels = await z.text('_rels/.rels'); if (rels) { const m = /Target="\/?([^"]+)"[^>]*Type="[^"]*3dmodel"|Type="[^"]*3dmodel"[^>]*Target="\/?([^"]+)"/.exec(rels); if (m) main = m[1] || m[2]; }
  const files = new Map(), out = [];
  const load = async path => {
    path = path.replace(/^\//, ''); if (files.has(path)) return files.get(path);
    const xml = await z.text(path); if (xml == null) throw new Error('bad_model');
    const unit = UNIT[(/<model\b[^>]*\bunit="(\w+)"/.exec(xml) || [])[1]] || 1, objs = new Map();
    for (const m of xml.matchAll(/<object\b([^>]*)>([\s\S]*?)<\/object>/g)) {
      const a = attrs(m[1]), body = m[2], v = [];
      for (const x of body.matchAll(/<(?:\w+:)?vertex\b([^>]*)\/?>/g)) { const p = attrs(x[1]); v.push(+p.x * unit, +p.y * unit, +p.z * unit); }
      const tri = [];
      for (const x of body.matchAll(/<(?:\w+:)?triangle\b([^>]*)\/?>/g)) { const p = attrs(x[1]); tri.push(+p.v1, +p.v2, +p.v3); }
      const comps = [...body.matchAll(/<(?:\w+:)?component\b([^>]*)\/?>/g)].map(x => attrs(x[1]));
      objs.set(a.id, { v, tri, comps, unit });
    }
    const build = [...xml.matchAll(/<(?:\w+:)?item\b([^>]*)\/?>/g)].map(x => attrs(x[1]));
    const f = { objs, build }; files.set(path, f); return f;
  };
  /* "m00 m01 m02 m10 m11 m12 m20 m21 m22 m30 m31 m32": a row vector times this 4 × 3 matrix */
  const ID = [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0];
  const mat = (s, unit) => { const m = String(s || '').trim().split(/\s+/).map(Number); return m.length === 12 && m.every(Number.isFinite) ? m.map((x, i) => (i >= 9 ? x * unit : x)) : ID; };
  const mulM = (a, b) => [0, 1, 2].flatMap(c => [0, 1, 2].map(k => a[c * 3] * b[k] + a[c * 3 + 1] * b[3 + k] + a[c * 3 + 2] * b[6 + k])).concat([0, 1, 2].map(k => a[9] * b[k] + a[10] * b[3 + k] + a[11] * b[6 + k] + b[9 + k]));
  /* at most 100 000 placements: an object made of 40 copies of itself would otherwise be placed 40^16 times */
  let placed = 0;
  const place = async (path, id, M, depth) => {
    if (++placed > 1e5 || depth > 16 || out.length > 18e6) return;   /* two million triangles at most */
    const f = await load(path), o = f.objs.get(id); if (!o) return;
    const v = o.v, tri = o.tri;
    for (let i = 0; i + 2 < tri.length && out.length <= 18e6; i += 3) for (let k = 0; k < 3; k++) {
      const j = tri[i + k] * 3; if (!(j >= 0 && j + 2 < v.length)) { out.length -= out.length % 9; break; }
      const x = v[j], y = v[j + 1], zz = v[j + 2];
      out.push(x * M[0] + y * M[3] + zz * M[6] + M[9], x * M[1] + y * M[4] + zz * M[7] + M[10], x * M[2] + y * M[5] + zz * M[8] + M[11]);
    }
    for (const c of o.comps) { if (placed > 1e5) break; await place(c.path || path, c.objectid, mulM(mat(c.transform, o.unit), M), depth + 1); }
  };
  const root = await load(main), items = root.build.length ? root.build : [...root.objs.keys()].map(objectid => ({ objectid }));
  const unit = (root.objs.values().next().value || { unit: 1 }).unit;
  for (const it of items) await place(it.path || main, it.objectid, mat(it.transform, unit), 0);
  if (!out.length) throw new Error('bad_model');
  out.length -= out.length % 9;
  return new Float32Array(out);
}
function open(buf, name) {
  if (/\.3mf$/i.test(name)) return read3mf(buf).then(build, e => { throw /^(not_zip|bad_model|zip64)$/.test(e && e.message) ? new Error(R.t ? R.t("It isn't a valid 3MF model.") : "It isn't a valid 3MF model.") : e; });
  return build(/\.obj$/i.test(name) ? parseObj(buf) : parseStl(buf));
}
function build(pos) {
  const tris = pos.length / 9;
  if (!tris) throw new Error('bad_model');
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < pos.length; i += 3) for (let k = 0; k < 3; k++) { const x = pos[i + k]; if (!isFinite(x)) continue; if (x < lo[k]) lo[k] = x; if (x > hi[k]) hi[k] = x; }
  /* no coordinate is a number (a damaged file): nothing to centre, measure or draw */
  if (!(hi[0] >= lo[0] && hi[1] >= lo[1] && hi[2] >= lo[2])) throw new Error('bad_model');
  const size = hi.map((h, k) => h - lo[k]), center = hi.map((h, k) => (h + lo[k]) / 2), radius = Math.hypot(...size) / 2 || 1;
  /* flat normals, one per triangle; centred and scaled to fit a unit sphere */
  const p = new Float32Array(pos.length), nrm = new Float32Array(pos.length);
  for (let t = 0; t < tris; t++) {
    const o = t * 9;
    for (let k = 0; k < 9; k++) p[o + k] = (pos[o + k] - center[k % 3]) / radius;
    const ax = p[o + 3] - p[o], ay = p[o + 4] - p[o + 1], az = p[o + 5] - p[o + 2], bx = p[o + 6] - p[o], by = p[o + 7] - p[o + 1], bz = p[o + 8] - p[o + 2];
    let nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx; const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    for (let k = 0; k < 3; k++) { nrm[o + k * 3] = nx; nrm[o + k * 3 + 1] = ny; nrm[o + k * 3 + 2] = nz; }
  }
  return { pos: p, nrm, tris, size, radius };
}

/* ---------- drawing ---------- */
const VS = `attribute vec3 a_p; attribute vec3 a_n; uniform mat4 u_m; uniform mat4 u_v; varying vec3 v_n; varying vec3 v_p;
void main(){ vec4 w = u_m * vec4(a_p, 1.0); v_n = mat3(u_m) * a_n; v_p = w.xyz; gl_Position = u_v * w; }`;
const FS = `precision mediump float; varying vec3 v_n; varying vec3 v_p; uniform vec3 u_c; uniform float u_wire;
void main(){ if (u_wire > .5) { gl_FragColor = vec4(u_c, 1.0); return; }
  vec3 n = normalize(v_n); if (!gl_FrontFacing) n = -n;
  float key = max(dot(n, normalize(vec3(.5, .8, .9))), 0.0), fill = max(dot(n, normalize(vec3(-.7, -.2, .4))), 0.0) * .35, rim = pow(1.0 - abs(n.z), 2.0) * .25;
  gl_FragColor = vec4(u_c * (.28 + key * .75 + fill) + rim, 1.0); }`;
const mul = (a, b) => { const o = new Float32Array(16); for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + j] * b[i * 4 + k]; o[i * 4 + j] = s; } return o; };
const rotX = a => { const c = Math.cos(a), s = Math.sin(a); return new Float32Array([1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, 0, 0, 0, 1]); };
const rotY = a => { const c = Math.cos(a), s = Math.sin(a); return new Float32Array([c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1]); };
const persp = (fov, asp, n, f) => { const t = 1 / Math.tan(fov / 2); return new Float32Array([t / asp, 0, 0, 0, 0, t, 0, 0, 0, 0, (f + n) / (n - f), -1, 0, 0, 2 * f * n / (n - f), 0]); };
const trans = (x, y, z) => new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1]);
const rgb = css => { const m = /#([0-9a-f]{6})/i.exec(css || ''); const n = m ? parseInt(m[1], 16) : 0xFF7A66; return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]; };

/* mounts the viewer on a canvas; returns { wire(on), reset(), destroy() } */
function mount(canvas, model, color, onLost) {
  /* the drawing isn't kept after it is shown (keeping it costs a copy each frame): png() draws it again and reads it
     in the same moment */
  const gl = canvas.getContext('webgl', { antialias: true });
  if (!gl) throw new Error('no_webgl');
  const sh = (t, s) => { const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o); return o; };
  const prog = gl.createProgram(); gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(prog); gl.useProgram(prog);
  const buf = (data, name) => { const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW); const l = gl.getAttribLocation(prog, name); gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, 3, gl.FLOAT, false, 0, 0); return b; };
  const pb = buf(model.pos, 'a_p'), nb = buf(model.nrm, 'a_n');
  /* the wire: each triangle's three edges */
  let wireBuf = null, wireCount = 0;
  const makeWire = () => {
    if (wireBuf) return;
    const t = model.tris, e = new Float32Array(t * 18), p = model.pos;
    for (let i = 0; i < t; i++) {
      const o = i * 9, w = i * 18;
      for (let j = 0; j < 3; j++) { const a = o + j * 3, b = o + ((j + 1) % 3) * 3, d = w + j * 6; for (let c = 0; c < 3; c++) { e[d + c] = p[a + c]; e[d + 3 + c] = p[b + c]; } }
    }
    wireBuf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, wireBuf); gl.bufferData(gl.ARRAY_BUFFER, e, gl.STATIC_DRAW); wireCount = t * 6;
  };
  const U = n => gl.getUniformLocation(prog, n), uM = U('u_m'), uV = U('u_v'), uC = U('u_c'), uW = U('u_wire');
  const col = rgb(color);
  /* a classic three-quarter view to start */
  const start = { rx: -.55, ry: .7, dist: 2.9 };
  let st = { ...start }, wire = false, raf = 0, drag = null, gone = false;
  const draw = () => {
    raf = 0;
    const w = canvas.clientWidth, h = canvas.clientHeight, dpr = Math.min(2, devicePixelRatio || 1);
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); }
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); gl.enable(gl.DEPTH_TEST);
    const m = mul(rotX(st.rx), rotY(st.ry)), v = mul(persp(.7, w / Math.max(1, h), .05, 50), trans(0, 0, -st.dist));
    gl.uniformMatrix4fv(uM, false, m); gl.uniformMatrix4fv(uV, false, v);
    gl.uniform3fv(uC, wire ? col.map(c => c * .9 + .1) : col);
    if (wire) {
      gl.uniform1f(uW, 1); gl.bindBuffer(gl.ARRAY_BUFFER, wireBuf); const l = gl.getAttribLocation(prog, 'a_p'); gl.vertexAttribPointer(l, 3, gl.FLOAT, false, 0, 0);
      gl.disableVertexAttribArray(gl.getAttribLocation(prog, 'a_n')); gl.drawArrays(gl.LINES, 0, wireCount);
      gl.bindBuffer(gl.ARRAY_BUFFER, pb); gl.vertexAttribPointer(l, 3, gl.FLOAT, false, 0, 0); gl.enableVertexAttribArray(gl.getAttribLocation(prog, 'a_n'));
    } else { gl.uniform1f(uW, 0); gl.drawArrays(gl.TRIANGLES, 0, model.tris * 3); }
  };
  const ask = () => { if (!raf) raf = requestAnimationFrame(draw); };
  const down = e => { if (e.button !== 0) return; drag ={ x: e.clientX, y: e.clientY, rx: st.rx, ry: st.ry }; canvas.setPointerCapture(e.pointerId); canvas.classList.add('grab'); };
  const move = e => { if (!drag) return; st.ry = drag.ry + (e.clientX - drag.x) * .01; st.rx = Math.max(-1.55, Math.min(1.55, drag.rx + (e.clientY - drag.y) * .01)); ask(); };
  const up = () => { drag = null; canvas.classList.remove('grab'); };
  const wheel = e => { e.preventDefault(); st.dist = Math.max(1.2, Math.min(12, st.dist * Math.exp(e.deltaY * .0012))); ask(); };
  const dbl = () => { st = { ...start }; ask(); };
  canvas.addEventListener('pointerdown', down); canvas.addEventListener('pointermove', move); canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', up);
  canvas.addEventListener('wheel', wheel, { passive: false }); canvas.addEventListener('dblclick', dbl);
  /* the keyboard too: the arrows turn it (Shift: faster), + and - come closer or go back, 0 or Home start again */
  const key = e => {
    /* with Ctrl, Alt or Meta held the key is the app's (Ctrl+Home, Ctrl+0, Alt+Left...): leave it alone */
    if (e.ctrlKey || e.altKey || e.metaKey) return;
    const k = e.key, s = e.shiftKey ? .35 : .12;
    if (k === 'ArrowLeft' || k === 'ArrowRight') st.ry += (k === 'ArrowLeft' ? -1 : 1) * s;
    else if (k === 'ArrowUp' || k === 'ArrowDown') st.rx = Math.max(-1.55, Math.min(1.55, st.rx + (k === 'ArrowUp' ? -1 : 1) * s));
    else if (k === '+' || k === '=') st.dist = Math.max(1.2, st.dist / 1.15);
    else if (k === '-') st.dist = Math.min(12, st.dist * 1.15);
    else if (k === '0' || k === 'Home') st = { ...start };
    else return;
    e.preventDefault(); e.stopPropagation(); ask();
  };
  if (!canvas.hasAttribute('tabindex')) canvas.tabIndex = 0;
  canvas.addEventListener('keydown', key);
  const ro = new ResizeObserver(ask); ro.observe(canvas);
  /* a context the system took away is made again (onLost); the one destroy() lets go below is not */
  canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); cancelAnimationFrame(raf); raf = 0; if (onLost && !gone) onLost(); });
  ask();
  return {
    wire: on => { wire = on; if (on) makeWire(); ask(); },
    reset: dbl,
    png: () => { if (raf) cancelAnimationFrame(raf); draw(); return canvas.toDataURL('image/png'); },
    destroy: () => { gone = true; ro.disconnect(); cancelAnimationFrame(raf); const ext = gl.getExtension('WEBGL_lose_context'); [pb, nb, wireBuf].forEach(b => b && gl.deleteBuffer(b)); if (ext) ext.loseContext(); },
  };
}

/* the preview's sample: a gear, made on the spot (an extruded outline with teeth and a hole) */
function sample() {
  const tris = [], T = (a, b, c) => tris.push(a, b, c), teeth = 18, r1 = 20, r2 = 24, hole = 7, h = 8, seg = teeth * 8;
  const rim = i => { const a = i / seg * Math.PI * 2, tooth = (i % 8) < 4 ? r2 : r1; return [Math.cos(a) * tooth, Math.sin(a) * tooth]; };
  const hl = i => { const a = i / seg * Math.PI * 2; return [Math.cos(a) * hole, Math.sin(a) * hole]; };
  for (let i = 0; i < seg; i++) {
    const j = (i + 1) % seg, [ax, ay] = rim(i), [bx, by] = rim(j), [cx, cy] = hl(i), [dx, dy] = hl(j);
    T([ax, ay, h], [bx, by, h], [cx, cy, h]); T([bx, by, h], [dx, dy, h], [cx, cy, h]);
    T([ax, ay, 0], [cx, cy, 0], [bx, by, 0]); T([bx, by, 0], [cx, cy, 0], [dx, dy, 0]);
    T([ax, ay, 0], [bx, by, 0], [bx, by, h]); T([ax, ay, 0], [bx, by, h], [ax, ay, h]);
    T([cx, cy, 0], [dx, dy, h], [dx, dy, 0]); T([cx, cy, 0], [cx, cy, h], [dx, dy, h]);
  }
  const n = tris.length / 3, out = new ArrayBuffer(84 + n * 50), dv = new DataView(out);
  dv.setUint32(80, n, true);
  for (let t = 0; t < n; t++) for (let k = 0; k < 3; k++) for (let c = 0; c < 3; c++) dv.setFloat32(84 + t * 50 + 12 + k * 12 + c * 4, tris[t * 3 + k][c], true);
  return out;
}

R.model = { open, mount, sample, build };
})();
