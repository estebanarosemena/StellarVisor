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
  const ascii = /^\s*solid\b/i.test(head) && /facet\s+normal/i.test(head);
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
  return new Float32Array(out.slice(0, out.length - out.length % 9));
}
function parseObj(buf) {
  const text = new TextDecoder().decode(buf), v = [], out = [];
  /* "v" and "f" may be indented or followed by a tab, as some exporters write them */
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (/^v\s/.test(line)) { const p = line.split(/\s+/); v.push([+p[1], +p[2], +p[3]]); }
    else if (/^f\s/.test(line)) {
      const idx = line.split(/\s+/).slice(1).map(t => { const i = parseInt(t, 10); return i < 0 ? v.length + i : i - 1; });
      for (let k = 1; k + 1 < idx.length; k++) for (const i of [idx[0], idx[k], idx[k + 1]]) { const p = v[i]; if (!p) { out.length -= out.length % 9; break; } out.push(p[0], p[1], p[2]); }
    }
  }
  if (!out.length) throw new Error('bad_model');
  return new Float32Array(out.slice(0, out.length - out.length % 9));
}
function open(buf, name) {
  const pos = /\.obj$/i.test(name) ? parseObj(buf) : parseStl(buf);
  const tris = pos.length / 9;
  if (!tris) throw new Error('bad_model');
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < pos.length; i += 3) for (let k = 0; k < 3; k++) { const x = pos[i + k]; if (!isFinite(x)) continue; if (x < lo[k]) lo[k] = x; if (x > hi[k]) hi[k] = x; }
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
  const gl = canvas.getContext('webgl', { antialias: true, preserveDrawingBuffer: true });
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
    for (let i = 0; i < t; i++) { const o = i * 9, w = i * 18; const v = k => [p[o + k * 3], p[o + k * 3 + 1], p[o + k * 3 + 2]]; [[0, 1], [1, 2], [2, 0]].forEach(([a, b], j) => { e.set(v(a), w + j * 6); e.set(v(b), w + j * 6 + 3); }); }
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
  const ro = new ResizeObserver(ask); ro.observe(canvas);
  /* a context the system took away is made again (onLost); the one destroy() lets go below is not */
  canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); cancelAnimationFrame(raf); raf = 0; if (onLost && !gone) onLost(); });
  ask();
  return {
    wire: on => { wire = on; if (on) makeWire(); ask(); },
    reset: dbl,
    png: () => canvas.toDataURL('image/png'),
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

R.model = { open, mount, sample };
})();
