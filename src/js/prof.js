/* StellarVisor · CPU profiles (.cpuprofile from Chrome, Edge and Node.js; .speedscope.json) as a flame graph.
   A reader of its own: a .cpuprofile's nodes (each with its parent or its children, its call frame) and its samples
   with the time between them (timeDeltas, in µs), also the older form with a nested "head"; a Performance-panel trace
   with the profile in its ProfileChunk events; a speedscope file's shared frames and its profiles, "evented" (a frame
   opened and closed at a time) or "sampled" (stacks with their weights). Every profile becomes one merged call tree
   (the same function called the same way is one node), its children heaviest first, with the time spent in each node
   itself (self) and with what it calls (total). Built in one pass and without recursion: a stack 50 000 calls deep or
   hundreds of MB of samples never overflow; past MAX_NODES the deeper calls are counted in the last node kept.
   On the sheet: a canvas flame graph (one row per depth, a frame as wide as its time, coloured by the script it comes
   from), search, zoom into a call (breadcrumbs back), the keyboard, and a table of the heaviest functions. The
   parsers are pure (tools/test.mjs). */
'use strict';
(() => {
const R = window.R = window.R || {};
const t = (s, v) => R.t(s, v);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const ICON = n => (R.ic ? R.ic(n) : '');
const snd = ev => { if (R.sound) R.sound(ev); };

const MAX_NODES = 600000;   /* nodes of one merged call tree */
const MAX_ROWS = 400;       /* rows drawn below the frame you zoomed into */
const ROW = 19;             /* a row's height, in CSS pixels */

/* ---------- frames and the merged call tree ---------- */
/* the frames V8 names in brackets, in plain words */
const plainName = n => ({
  '(program)': t('The browser’s own work (program)'), '(idle)': t('Idle, waiting (idle)'), '(garbage collector)': t('Freeing memory (garbage collector)'),
  '(root)': t('Everything'),
})[n];
const baseName = u => { const s = String(u || '').split(/[?#]/)[0].replace(/[\\/]+$/, ''); return s.slice(s.search(/[^\\/]*$/)); };
function Tree() {
  this.frames = new Map();
  this.root = { f: null, parent: null, kids: [], kmap: null, self: 0, total: 0, depth: 0 };
  this.count = 1; this.trunc = false; this.maxDepth = 0;
}
Tree.prototype.frame = function (name, file, line, col) {
  name = String(name ?? ''); file = String(file ?? '');
  const key = `${name}\u0000${file}\u0000${line ?? ''}\u0000${col ?? ''}`;
  let f = this.frames.get(key);
  if (!f) {
    const special = /^\((program|idle|garbage collector|root)\)$/.test(name);
    f = { name, file, line: line == null || line < 0 ? null : line, col, label: plainName(name) || name || t('(anonymous function)'),
      src: special ? 'sys' : file ? file.split(/[?#]/)[0] : 'native', special };
    this.frames.set(key, f);
  }
  return f;
};
/* the child of p for frame f, made if it isn't there; past MAX_NODES, p itself */
Tree.prototype.child = function (p, f) {
  let c = p.kmap ? p.kmap.get(f) : null;
  if (!c && !p.kmap) { for (const k of p.kids) if (k.f === f) { c = k; break; } }
  if (c) return c;
  if (this.count >= MAX_NODES) { this.trunc = true; return p; }
  c = { f, parent: p, kids: [], kmap: null, self: 0, total: 0, depth: p.depth + 1 };
  p.kids.push(c); this.count++;
  if (p.kmap) p.kmap.set(f, c);
  else if (p.kids.length > 12) p.kmap = new Map(p.kids.map(k => [k.f, k]));
  if (c.depth > this.maxDepth) this.maxDepth = c.depth;
  return c;
};
/* totals from the leaves up, children heaviest first: iterative, any depth */
Tree.prototype.finish = function () {
  const order = [], stack = [this.root];
  while (stack.length) { const n = stack.pop(); order.push(n); for (const k of n.kids) stack.push(k); }
  for (let i = order.length - 1; i >= 0; i--) {
    const n = order[i]; n.total += n.self; n.kmap = null;
    if (n.parent) n.parent.total += n.total;
    if (n.kids.length > 1) n.kids.sort((a, b) => b.total - a.total);
  }
  return this;
};

/* ---------- Chrome / Edge / Node.js .cpuprofile ---------- */
/* nodes [{ id, callFrame: { functionName, url, lineNumber (0-based), columnNumber }, hitCount, children: [ids] | parent }],
   samples [node id], timeDeltas [µs before each sample], startTime, endTime (µs) */
function fromCpuProfile(P, o = {}) {
  const nodes = Array.isArray(P.nodes) ? P.nodes : null;
  if (!nodes || !nodes.length) throw new Error(t('This profile has no calls in it.'));
  const tree = new Tree(), lineBase = o.lineBase ?? 1;
  const byId = new Map(), parentOf = new Map();
  for (const n of nodes) if (n && n.id != null) byId.set(n.id, n);
  for (const n of nodes) {
    if (!n || n.id == null) continue;
    if (n.parent != null && !parentOf.has(n.id)) parentOf.set(n.id, n.parent);
    if (Array.isArray(n.children)) for (const c of n.children) if (!parentOf.has(c)) parentOf.set(c, n.id);
  }
  const kidsOf = new Map();
  for (const [c, p] of parentOf) { if (!byId.has(p)) continue; let a = kidsOf.get(p); if (!a) kidsOf.set(p, a = []); a.push(c); }
  const mine = new Map(), queue = [];
  for (const n of nodes) if (n && n.id != null && !(parentOf.has(n.id) && byId.has(parentOf.get(n.id)))) queue.push(n.id);
  for (let qi = 0; qi < queue.length; qi++) {
    const id = queue[qi]; if (mine.has(id)) continue;
    const n = byId.get(id), cf = n.callFrame || n, pid = parentOf.get(id);
    const up = pid != null && mine.has(pid) ? mine.get(pid) : tree.root;
    const fn = cf.functionName ?? '';
    const line = typeof cf.lineNumber === 'number' && cf.lineNumber >= 0 ? cf.lineNumber + lineBase : null;
    mine.set(id, fn === '(root)' && up === tree.root ? tree.root : tree.child(up, tree.frame(fn, cf.url, line, typeof cf.columnNumber === 'number' && cf.columnNumber >= 0 ? cf.columnNumber + 1 : null)));
    const ks = kidsOf.get(id); if (ks) for (const k of ks) queue.push(k);
  }
  const samples = Array.isArray(P.samples) ? P.samples : [], deltas = Array.isArray(P.timeDeltas) ? P.timeDeltas : [];
  let count = 0;
  if (samples.length && deltas.length >= samples.length) {
    /* a sample's stack lasts until the next sample; the last one until the profile's end */
    let ts = (+P.startTime || 0), prev = 0;
    const at = new Float64Array(samples.length);
    for (let i = 0; i < samples.length; i++) { ts += +deltas[i] || 0; at[i] = ts; }
    for (let i = 0; i < samples.length; i++) {
      let w = i + 1 < samples.length ? at[i + 1] - at[i] : (P.endTime != null && +P.endTime >= at[i] ? +P.endTime - at[i] : prev);
      if (!(w > 0)) w = 0;
      prev = w;
      const node = mine.get(samples[i]); if (node) node.self += w;
      count++;
    }
  } else if (samples.length && o.interval) {
    for (const s of samples) { const node = mine.get(s); if (node) node.self += o.interval; count++; }
  } else {
    /* no timeline: each node's hits, at the profile's interval */
    let hits = 0; for (const n of nodes) hits += +(n && n.hitCount) || 0;
    const span = (+P.endTime || 0) - (+P.startTime || 0), each = hits ? (span > 0 ? span / hits : 1000) : 0;
    for (const n of nodes) { const node = n && mine.get(n.id), h = +(n && n.hitCount) || 0; if (node && h) node.self += h * each; }
    count = hits;
  }
  tree.finish();
  return { name: o.name || '', kind: 'cpuprofile', unit: 'time', tree, root: tree.root, total: tree.root.total, samples: count, functions: countFns(tree), trunc: tree.trunc };
}
/* the older form: a nested head { functionName, url, lineNumber (1-based), hitCount, children: [...] }, startTime and
   endTime in seconds, samples and timestamps (µs) when it has them */
function fromHead(P, name) {
  const nodes = [], stack = [[P.head, null]];
  let next = 1;
  while (stack.length) {
    const [n, parent] = stack.pop(); if (!n || typeof n !== 'object') continue;
    const id = n.id != null ? n.id : `h${next++}`;
    nodes.push({ id, parent, callFrame: { functionName: n.functionName, url: n.url, lineNumber: typeof n.lineNumber === 'number' ? n.lineNumber - 1 : -1, columnNumber: typeof n.columnNumber === 'number' ? n.columnNumber - 1 : -1 }, hitCount: n.hitCount });
    if (Array.isArray(n.children)) for (let i = n.children.length - 1; i >= 0; i--) stack.push([n.children[i], id]);
  }
  const us = v => (+v || 0) * 1e6, Q = { nodes, startTime: us(P.startTime), endTime: us(P.endTime) };
  if (Array.isArray(P.samples) && P.samples.length) {
    Q.samples = P.samples;
    if (Array.isArray(P.timestamps) && P.timestamps.length === P.samples.length) Q.timeDeltas = P.timestamps.map((x, i) => i ? x - P.timestamps[i - 1] : x - Q.startTime);
  }
  const interval = Q.samples && !Q.timeDeltas && Q.endTime > Q.startTime ? (Q.endTime - Q.startTime) / Q.samples.length : 0;
  return fromCpuProfile(Q, { name, interval });
}
/* a Performance-panel trace: the profile comes in pieces (ProfileChunk), one profile per thread */
function fromTrace(events) {
  const by = new Map(), threads = new Map();
  for (const e of events) {
    if (!e || typeof e !== 'object') continue;
    if (e.ph === 'M' && e.name === 'thread_name' && e.args) threads.set(`${e.pid}:${e.tid}`, e.args.name);
    if (e.name !== 'Profile' && e.name !== 'ProfileChunk') continue;
    const key = `${e.pid}:${e.id}`, data = (e.args && e.args.data) || {};
    let p = by.get(key); if (!p) by.set(key, p = { nodes: [], samples: [], timeDeltas: [], startTime: null, tid: e.tid, pid: e.pid });
    if (e.name === 'Profile') { if (data.startTime != null) p.startTime = data.startTime; continue; }
    const cp = data.cpuProfile || {};
    if (Array.isArray(cp.nodes)) for (const n of cp.nodes) p.nodes.push(n);
    if (Array.isArray(cp.samples)) for (const s of cp.samples) p.samples.push(s);
    if (Array.isArray(data.timeDeltas)) for (const d of data.timeDeltas) p.timeDeltas.push(d);
  }
  const out = [];
  for (const p of by.values()) {
    if (!p.nodes.length) continue;
    const name = threads.get(`${p.pid}:${p.tid}`) || t('Thread {n}', { n: p.tid ?? '?' });
    try { const r = fromCpuProfile({ nodes: p.nodes, samples: p.samples, timeDeltas: p.timeDeltas.length === p.samples.length ? p.timeDeltas : [], startTime: p.startTime || 0 }, { name }); if (r.total > 0) { r.kind = 'trace'; out.push(r); } } catch { /* a thread with nothing in it */ }
  }
  return out.sort((a, b) => b.total - a.total);
}

/* ---------- speedscope ---------- */
const SCALE = { nanoseconds: .001, microseconds: 1, milliseconds: 1000, seconds: 1e6 };
function fromSpeedscope(S) {
  const F = (S.shared && Array.isArray(S.shared.frames)) ? S.shared.frames : [];
  const out = [];
  for (const [pi, P] of (Array.isArray(S.profiles) ? S.profiles : []).entries()) {
    if (!P || typeof P !== 'object') continue;
    const tree = new Tree(), unit = String(P.unit || 'none'), sc = SCALE[unit] || 1;
    const fr = new Map(), frameOf = i => { let f = fr.get(i); if (!f) { const x = F[i] || {}; f = tree.frame(x.name ?? t('Frame {n}', { n: i }), x.file, typeof x.line === 'number' ? x.line : null, typeof x.col === 'number' ? x.col : null); fr.set(i, f); } return f; };
    let count = 0;
    if (P.type === 'evented') {
      /* on: how many times each frame is on the stack, so a close without its open is known at once, without looking
         down a stack that may be thousands deep (a file of such closes took minutes) */
      const ev = Array.isArray(P.events) ? P.events : [], stack = [tree.root], on = new Map();
      let last = +P.startValue || (ev[0] ? +ev[0].at : 0) || 0;
      for (const e of ev) {
        if (!e || typeof e.at !== 'number') continue;
        const dt = (e.at - last) * sc;
        if (dt > 0 && stack.length > 1) stack[stack.length - 1].self += dt;
        if (e.at > last) last = e.at;
        if (e.type === 'O') { const n = tree.child(stack[stack.length - 1], frameOf(e.frame)); stack.push(n); on.set(n.f, (on.get(n.f) || 0) + 1); count++; }
        else if (e.type === 'C') {
          /* closed: down to the frame it names (a close without its open is left alone) */
          const f = frameOf(e.frame);
          if (on.get(f)) for (;;) { const n = stack.pop(); on.set(n.f, on.get(n.f) - 1); if (n.f === f) break; }
        }
      }
      if (P.endValue != null && stack.length > 1 && +P.endValue > last) stack[stack.length - 1].self += (+P.endValue - last) * sc;
    } else if (P.type === 'sampled') {
      const ss = Array.isArray(P.samples) ? P.samples : [], ws = Array.isArray(P.weights) ? P.weights : [];
      for (let i = 0; i < ss.length; i++) {
        const st = ss[i]; if (!Array.isArray(st)) continue;
        let n = tree.root;
        for (const fi of st) n = tree.child(n, frameOf(fi));
        n.self += (ws.length === ss.length ? +ws[i] || 0 : 1) * sc;
        count++;
      }
    } else continue;
    tree.finish();
    out.push({ name: String(P.name || t('Profile {n}', { n: pi + 1 })), kind: P.type, unit: SCALE[unit] ? 'time' : unit === 'bytes' ? 'bytes' : 'none', tree, root: tree.root, total: tree.root.total, samples: count, functions: countFns(tree), trunc: tree.trunc });
  }
  return out;
}
function countFns(tree) { let n = 0; for (const f of tree.frames.values()) if (!f.special) n++; return n; }

/* ---------- any of them ---------- */
function parse(text, name = '') {
  let J;
  try { J = JSON.parse(String(text).replace(/^﻿/, '')); }
  catch { throw new Error(t('The profile is damaged: it isn’t valid JSON.')); }
  if (!J || typeof J !== 'object') throw new Error(t('This file isn’t a CPU profile or a speedscope file.'));
  const stem = String(name).replace(/\.speedscope\.json$/i, '').replace(/\.[^.]+$/, '');
  let profiles = [], active = 0;
  if (!Array.isArray(J) && (/speedscope/.test(String(J.$schema || '')) || (J.shared && Array.isArray(J.profiles)))) {
    profiles = fromSpeedscope(J);
    if (typeof J.activeProfileIndex === 'number') active = J.activeProfileIndex;
  } else if (!Array.isArray(J) && Array.isArray(J.nodes)) profiles = [fromCpuProfile(J, { name: stem })];
  else if (!Array.isArray(J) && J.head && typeof J.head === 'object') profiles = [fromHead(J, stem)];
  else if (!Array.isArray(J) && J.profile && Array.isArray(J.profile.nodes)) profiles = [fromCpuProfile(J.profile, { name: stem })];
  else if (Array.isArray(J) || Array.isArray(J.traceEvents)) {
    profiles = fromTrace(Array.isArray(J) ? J : J.traceEvents);
    if (!profiles.length) throw new Error(t('This is a performance trace with no CPU profile in it. Record it with the JavaScript samples on, or save a .cpuprofile.'));
  } else throw new Error(t('This file isn’t a CPU profile or a speedscope file.'));
  if (!profiles.length) throw new Error(t('This profile has no calls in it.'));
  for (const p of profiles) if (!p.name) p.name = stem || t('Profile');
  return { profiles, active: Math.max(0, Math.min(profiles.length - 1, active)) };
}
function open(buf, name) {
  const u8 = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  return parse(new TextDecoder().decode(u8), name);
}

/* every function once: the time in it (self) and with what it calls (total, each call counted once however deep it
   recurses), heaviest first */
function heaviest(p) {
  if (p.heavy) return p.heavy;
  const rec = new Map(), onPath = new Map(), stack = [[p.root, 0]];
  while (stack.length) {
    const [n, exit] = stack.pop();
    if (exit) { if (n.f) onPath.set(n.f, onPath.get(n.f) - 1); continue; }
    if (n.f) {
      let r = rec.get(n.f); if (!r) rec.set(n.f, r = { f: n.f, self: 0, total: 0 });
      r.self += n.self;
      const on = onPath.get(n.f) || 0; if (!on) r.total += n.total;
      onPath.set(n.f, on + 1);
      stack.push([n, 1]);
    }
    for (const k of n.kids) stack.push([k, 0]);
  }
  return (p.heavy = [...rec.values()].sort((a, b) => b.self - a.self));
}

/* ---------- numbers ---------- */
const fmtTime = us => {
  const v = Math.abs(us);
  if (v >= 1e6) return `${R.num(us / 1e6, v >= 1e8 ? 0 : 2)} s`;
  if (v >= 1000) return `${R.num(us / 1000, v >= 1e5 ? 0 : 1)} ms`;
  return `${R.num(us, 0)} µs`;
};
const fmtOf = p => v => (p.unit === 'time' ? fmtTime(v) : p.unit === 'bytes' && R.bytes ? R.bytes(v) : R.num(v, 0));
const pctOf = (v, all) => (all > 0 ? `${R.num(v / all * 100, v / all >= .1 ? 0 : 1)} %` : '—');
const where = f => (f.file ? `${baseName(f.file) || f.file}${f.line ? `:${f.line}` : ''}` : f.special ? '' : t('built in'));
const fold = s => String(s).toLowerCase();
/* one collator for the table's names and files, made again only when the language changes */
let ORDER = null;
const order = () => { const l = R.i18n ? R.i18n.locale : 'en'; if (!ORDER || ORDER.l !== l) ORDER = { l, c: new Intl.Collator(l) }; return ORDER.c; };

/* ---------- on the sheet ---------- */
let live = null;   /* the observers of the graph on screen */
function render(d, ctx) {
  if (live) { live.stop(); live = null; }
  const V = d.view, ui = d.ui || (d.ui = { p: V.active, zoom: null, sel: null, q: '', sort: 'self', dir: -1 });
  if (!V.profiles[ui.p]) ui.p = 0;
  const P = V.profiles[ui.p], fmt = fmtOf(P);
  if (!ui.zoom || ui.zoomP !== ui.p) { ui.zoom = P.root; ui.zoomP = ui.p; ui.sel = null; }
  ctx.body.className = 'pages';
  ctx.body.innerHTML = `<div class="pg md-body wide prof-pg">
    <header class="pf-head">
      ${V.profiles.length > 1 ? `<select class="pf-sel" aria-label="${t('Profile')}">${V.profiles.map((x, i) => `<option value="${i}"${i === ui.p ? ' selected' : ''}>${esc(x.name)} · ${esc(fmtOf(x)(x.total))}</option>`).join('')}</select>` : `<b class="pf-name" title="${esc(P.name)}">${esc(P.name)}</b>`}
      <span class="pf-total">${esc(t('Total: {time}', { time: fmt(P.total) }))}</span>
      <label class="lg-q pf-q">${ICON('search')}<input type="search" placeholder="${t('Find a function')}" value="${esc(ui.q)}" spellcheck="false" aria-label="${t('Find a function')}"></label>
      <span class="pf-count" aria-live="polite"></span><span class="sb-sp"></span>
      <button class="btn sec sm" data-pfreset>${ICON('refresh')}${t('Reset zoom')}</button>
    </header>
    ${P.trunc ? `<p class="pf-note">${t('This profile is very large: the deepest calls are counted in the last call shown.')}</p>` : ''}
    <section class="pf-graph" id="pf-graph" aria-label="${t('Flame graph')}">
      <nav class="pf-crumbs" aria-label="${t('Zoomed into')}"></nav>
      <div class="pf-wrap"><canvas class="pf-cv" tabindex="0" role="img"></canvas><div class="pf-tip" hidden></div></div>
      <p class="pf-hint">${t('Click a call to zoom into it, double-click to see everything again. Arrow keys move between calls, Enter zooms, Esc goes back.')}</p>
      <p class="pf-more" hidden></p>
      <p class="pf-sr" aria-live="polite"></p>
    </section>
    <section class="pf-heavy" id="pf-heavy"><h3>${t('Heaviest functions')}</h3><div class="pf-tw"></div></section>
  </div>`;
  const root = ctx.body.querySelector('.prof-pg'), cv = root.querySelector('.pf-cv'), wrap = root.querySelector('.pf-wrap'), tip = root.querySelector('.pf-tip');
  const G = { list: [], rows: [], W: 0, col: null, match: null };

  /* colours from the sheet's own tokens, so light, dark, Night, Paper and Sepia all read */
  const colours = () => {
    const probe = document.createElement('i'); probe.style.display = 'none'; wrap.appendChild(probe);
    const get = v => { probe.style.color = ''; probe.style.color = v; return getComputedStyle(probe).color; };
    const c = { hues: ['var(--accent)', 'var(--accent2)', 'var(--ok)', 'var(--warn)', 'color-mix(in oklab,var(--accent) 50%,var(--warn))', 'var(--bad)', 'color-mix(in oklab,var(--accent2) 45%,var(--ok))'].map(get),
      native: get('color-mix(in oklab,var(--accent2) 45%,var(--mute))'), sys: get('var(--faint)'), ink: get('var(--ink)'), line: get('var(--line2)'),
      font: `500 11.5px ${getComputedStyle(probe).getPropertyValue('--text').trim() || 'sans-serif'}` };
    probe.remove(); return c;
  };
  const hueOf = src => { let h = 0; for (let i = 0; i < src.length; i++) h = (h * 31 + src.charCodeAt(i)) >>> 0; return h; };
  const matches = () => {
    const q = fold(ui.q.trim()); if (!q) return null;
    const m = new Set(); for (const f of P.tree.frames.values()) if (fold(f.label).includes(q) || fold(f.name).includes(q) || fold(f.file).includes(q)) m.add(f);
    return m;
  };
  /* the frames that are wide enough to see, row by row, under the zoomed one */
  const layout = () => {
    const Z = ui.zoom, W = G.W, list = [], rows = [], scale = Z.total > 0 ? W / Z.total : 0;
    const stack = [[Z, 0, 0]];
    let deeper = false;
    while (stack.length) {
      const [n, x, row] = stack.pop();
      const w = n.total * scale;
      if (w < .4) continue;
      if (row >= MAX_ROWS) { deeper = true; continue; }
      const it = { n, x, w, row }; list.push(it); (rows[row] || (rows[row] = [])).push(it);
      let cx = x; for (const k of n.kids) { stack.push([k, cx, row + 1]); cx += k.total * scale; }
    }
    for (const r of rows) if (r) r.sort((a, b) => a.x - b.x);
    G.list = list; G.rows = rows; G.deeper = deeper;
  };
  const paint = () => {
    if (!cv.isConnected) return;
    const W = wrap.clientWidth || 600; G.W = W;
    G.col = G.col || colours();
    layout();
    const H = Math.max(1, G.rows.length) * ROW;
    cv.style.height = `${H}px`;
    const r = cv.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
    const bw = Math.max(1, Math.round((r.width || W) * dpr)), bh = Math.max(1, Math.round((r.height || H) * dpr));
    if (cv.width !== bw) cv.width = bw; if (cv.height !== bh) cv.height = bh;
    const g = cv.getContext('2d'); if (!g) return;
    g.setTransform(bw / W, 0, 0, bh / H, 0, 0); g.clearRect(0, 0, W, H);
    g.font = G.col.font; g.textBaseline = 'middle';
    const cw = g.measureText('abcdefghijklmnopqrstuvwxyz0123456789').width / 36 || 6.5;
    const M = G.match;
    for (const it of G.list) {
      const f = it.n.f, x = it.x, y = it.row * ROW, w = it.w;
      const base = !f ? G.col.sys : f.src === 'sys' ? G.col.sys : f.src === 'native' ? G.col.native : G.col.hues[hueOf(f.src) % G.col.hues.length];
      const on = !M || (f && M.has(f));
      g.globalAlpha = on ? (!f || f.special ? .32 : .5 + ((hueOf(f.name) >>> 3) % 4) * .07) : .1;
      g.fillStyle = base; g.fillRect(x + (w > 3 ? .5 : 0), y + 1, Math.max(.4, w - (w > 3 ? 1 : 0)), ROW - 2);
      if (M && on && f) { g.globalAlpha = 1; g.strokeStyle = base; g.lineWidth = 1.5; g.strokeRect(x + 1, y + 1.75, Math.max(0, w - 2), ROW - 3.5); }
      if (w > 30) {
        const label = f ? f.label : t('Everything'), max = Math.floor((w - 10) / cw);
        if (max >= 2) { g.globalAlpha = on ? 1 : .4; g.fillStyle = G.col.ink; g.fillText(label.length > max ? `${label.slice(0, max - 1)}…` : label, x + 5, y + ROW / 2 + .5); }
      }
    }
    g.globalAlpha = 1;
    const sel = ui.sel && G.list.find(it => it.n === ui.sel);
    if (sel) { g.strokeStyle = G.col.ink; g.lineWidth = 2; g.strokeRect(sel.x + 1, sel.row * ROW + 1, Math.max(2, sel.w - 2), ROW - 2); }
    const more = root.querySelector('.pf-more'); more.hidden = !G.deeper; if (G.deeper) more.textContent = t('Deeper calls aren’t drawn: zoom into one to see them.');
    cv.setAttribute('aria-label', t('Flame graph of {name}: {time}. Use the arrow keys to move between calls.', { name: ui.zoom.f ? ui.zoom.f.label : P.name, time: fmt(ui.zoom.total) }));
  };
  const crumbs = () => {
    const nav = root.querySelector('.pf-crumbs'), chain = [];
    for (let n = ui.zoom; n; n = n.parent) chain.unshift(n);
    nav.hidden = chain.length < 2;
    nav.innerHTML = chain.map((n, i) => i === chain.length - 1 ? `<span aria-current="true">${esc(n.f ? n.f.label : t('Everything'))}</span>` : `<button class="pf-cb" data-up="${chain.length - 1 - i}">${esc(n.f ? n.f.label : t('Everything'))}</button>${ICON('chev')}`).join('');
  };
  const count = () => {
    const el = root.querySelector('.pf-count');
    if (!G.match) { el.textContent = ''; return; }
    /* the time of the calls that match, each counted once (not again inside another that matches) */
    let n = 0, time = 0; const stack = [[P.root, false]];
    while (stack.length) { const [x, inside] = stack.pop(); const m = !!(x.f && G.match.has(x.f)); if (m) n++; if (m && !inside) time += x.total; for (const k of x.kids) stack.push([k, inside || m]); }
    el.textContent = n ? (G.match.size === 1 ? t('1 function · {time} ({pct})', { time: fmt(time), pct: pctOf(time, P.total) }) : t('{n} functions · {time} ({pct})', { n: R.num(G.match.size), time: fmt(time), pct: pctOf(time, P.total) })) : t('No function matches');
  };
  const say = n => { root.querySelector('.pf-sr').textContent = n ? `${n.f ? n.f.label : t('Everything')}: ${fmt(n.total)} (${pctOf(n.total, P.total)})` : ''; };
  const zoomTo = n => { if (!n || n === ui.zoom || !(n.total > 0)) return; ui.zoom = n; if (ui.sel && !isUnder(ui.sel, n)) ui.sel = n; tip.hidden = true; crumbs(); paint(); snd('focus_move'); say(n); };
  const isUnder = (n, top) => { for (let x = n; x; x = x.parent) if (x === top) return true; return false; };
  const at = e => {
    const r = cv.getBoundingClientRect(); if (!r.width) return null;
    const x = (e.clientX - r.left) * (G.W / r.width), row = Math.floor((e.clientY - r.top) * ((G.rows.length * ROW) / r.height) / ROW);
    const items = G.rows[row]; if (!items) return null;
    let lo = 0, hi = items.length - 1;
    while (lo <= hi) { const m = (lo + hi) >> 1, it = items[m]; if (x < it.x) hi = m - 1; else if (x > it.x + it.w) lo = m + 1; else return it; }
    return null;
  };
  const showTip = (it, e) => {
    if (!it) { tip.hidden = true; cv.style.cursor = ''; return; }
    const n = it.n, f = n.f; cv.style.cursor = 'pointer';
    tip.innerHTML = `<b>${esc(f ? f.label : t('Everything'))}</b>${f && f.file ? `<small>${esc(f.file)}${f.line ? `:${f.line}` : ''}</small>` : ''}
      <span>${esc(t('Total: {time}', { time: fmt(n.total) }))} · ${pctOf(n.total, P.total)}</span><span>${esc(t('Self: {time}', { time: fmt(n.self) }))}</span>`;
    tip.hidden = false;
    const wr = wrap.getBoundingClientRect(), k = wrap.clientWidth / (wr.width || 1);
    let x = (e.clientX - wr.left) * k + 14, y = (e.clientY - wr.top) * k + 16;
    if (x + tip.offsetWidth > wrap.clientWidth) x = Math.max(0, x - tip.offsetWidth - 24);
    tip.style.left = `${x}px`; tip.style.top = `${y}px`;
  };
  cv.addEventListener('pointermove', e => showTip(at(e), e));
  cv.addEventListener('pointerleave', () => { tip.hidden = true; });
  cv.addEventListener('click', e => { const it = at(e); if (!it) return; ui.sel = it.n; if (it.n === ui.zoom) { paint(); say(it.n); return; } zoomTo(it.n); });
  cv.addEventListener('dblclick', () => { if (ui.zoom !== P.root) { ui.zoom = P.root; crumbs(); paint(); snd('focus_move'); } });
  cv.addEventListener('keydown', e => {
    if (e.ctrlKey || e.altKey || e.metaKey) return;   /* Ctrl+Home, Alt+Left and the like are the app's */
    const s = ui.sel || ui.zoom; let to = null;
    if (e.key === 'ArrowUp') to = s !== ui.zoom ? s.parent : null;
    else if (e.key === 'ArrowDown') to = s.kids.find(k => k.total > 0) || null;
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { const sib = s.parent && s !== ui.zoom ? s.parent.kids : []; const i = sib.indexOf(s); to = sib[i + (e.key === 'ArrowLeft' ? -1 : 1)] || null; }
    else if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); zoomTo(s); return; }
    else if ((e.key === 'Escape' || e.key === 'Backspace') && ui.zoom.parent) { e.preventDefault(); e.stopPropagation(); const was = ui.zoom; zoomTo(ui.zoom.parent); ui.sel = was; paint(); return; }
    else if (e.key === 'Home') { e.preventDefault(); e.stopPropagation(); ui.sel = null; if (ui.zoom !== P.root) { ui.zoom = P.root; crumbs(); } paint(); return; }
    else return;
    e.preventDefault(); e.stopPropagation();
    if (to && to.total > 0) { ui.sel = to; paint(); say(to); snd('focus_move'); const it = G.list.find(x => x.n === to); if (it) { const y = it.row * ROW; const r = cv.getBoundingClientRect(); if (r.top + y * (r.height / (G.rows.length * ROW || 1)) > innerHeight - 60) cv.scrollIntoView({ block: 'nearest' }); } }
  });
  cv.addEventListener('focus', () => { if (!ui.sel) { ui.sel = ui.zoom; paint(); } say(ui.sel); });
  root.querySelector('.pf-crumbs').addEventListener('click', e => { const b = e.target.closest('[data-up]'); if (!b) return; let n = ui.zoom; for (let i = +b.dataset.up; i > 0 && n.parent; i--) n = n.parent; zoomTo(n); cv.focus({ preventScroll: true }); });
  root.querySelector('[data-pfreset]').addEventListener('click', () => { ui.sel = null; if (ui.zoom !== P.root) { ui.zoom = P.root; crumbs(); paint(); snd('focus_move'); } });
  const sel = root.querySelector('.pf-sel');
  if (sel) sel.addEventListener('change', () => { ui.p = +sel.value; ui.zoom = null; ui.sel = null; snd('tab_switch'); ctx.redraw(); const s2 = ctx.body.querySelector('.pf-sel'); if (s2) s2.focus({ preventScroll: true }); });
  const q = root.querySelector('.pf-q input'); let qt = 0;
  const search = v => { ui.q = v; G.match = matches(); paint(); count(); };
  q.addEventListener('input', () => { clearTimeout(qt); qt = setTimeout(() => search(q.value), 90); });

  /* the heaviest functions: a table you can sort; a row finds its function in the graph */
  const tw = root.querySelector('.pf-tw'), LIMIT = 300;
  const table = () => {
    const all = heaviest(P).filter(r => r.self > 0 || r.total > 0), key = ui.sort, dir = ui.dir;
    const C = order(), rows = [...all].sort((a, b) => key === 'name' ? dir * C.compare(a.f.label, b.f.label) : key === 'file' ? dir * C.compare(where(a.f), where(b.f)) : dir * (a[key] - b[key])).slice(0, LIMIT);
    const th = (k, label, num) => `<th data-sk="${k}" tabindex="0" class="${num ? 'num ' : ''}${ui.sort === k ? (ui.dir > 0 ? 'asc' : 'desc') : ''}" aria-sort="${ui.sort === k ? (ui.dir > 0 ? 'ascending' : 'descending') : 'none'}"><span>${label}</span>${R.ic ? R.ic('up', 'so') : ''}</th>`;
    tw.innerHTML = all.length ? `<table class="tv pf-tbl"><thead><tr>${th('name', t('Function'))}${th('file', t('File'))}${th('self', t('Self'), 1)}${th('total', t('Total'), 1)}<th class="num" scope="col">%</th></tr></thead><tbody>${rows.map((r, i) => `<tr data-fi="${i}" tabindex="0"${ui.q && fold(r.f.label) === fold(ui.q.trim()) ? ' class="on"' : ''}><td><b>${esc(r.f.label)}</b></td><td class="pf-file" title="${esc(r.f.file)}">${esc(where(r.f))}</td><td class="num">${esc(fmt(r.self))}</td><td class="num">${esc(fmt(r.total))}</td><td class="num">${pctOf(r.self, P.total)}</td></tr>`).join('')}</tbody></table>${all.length > LIMIT ? `<p class="cv-cut">${t('Showing the first {n} of {total} functions.', { n: R.num(LIMIT), total: R.num(all.length) })}</p>` : ''}`
      : `<div class="es es-sm"><b>${t('No time recorded')}</b><p>${t('This profile has calls but no time spent in them.')}</p></div>`;
    tw.rows = rows;
  };
  const sortBy = k => { if (ui.sort === k) ui.dir = -ui.dir; else { ui.sort = k; ui.dir = k === 'name' || k === 'file' ? 1 : -1; } snd('tab_switch'); table(); const h = tw.querySelector(`[data-sk="${k}"]`); if (h) h.focus({ preventScroll: true }); };
  const pick = tr => { const r = tw.rows[+tr.dataset.fi]; if (!r) return; const same = fold(ui.q.trim()) === fold(r.f.label); q.value = same ? '' : r.f.label; search(q.value); snd(same ? 'toggle_off' : 'toggle_on'); tw.querySelectorAll('tr.on').forEach(x => x.classList.remove('on')); if (!same) tr.classList.add('on'); };
  tw.addEventListener('click', e => { const h = e.target.closest('[data-sk]'); if (h) { sortBy(h.dataset.sk); return; } const tr = e.target.closest('tr[data-fi]'); if (tr) pick(tr); });
  tw.addEventListener('keydown', e => { if (e.key !== 'Enter' && e.key !== ' ') return; const h = e.target.closest('[data-sk]'), tr = e.target.closest('tr[data-fi]'); if (!h && !tr) return; e.preventDefault(); if (h) sortBy(h.dataset.sk); else pick(tr); });

  G.match = matches(); table(); crumbs(); count();
  requestAnimationFrame(() => paint());
  /* drawn again when its width changes or the theme or the sheet's colour does. The page's root changes its class and
     style for other things too (the idle class, the sidebar's width while it is dragged): the colours are worked out
     again only when what they come from (light or dark, the theme, the accents, the sheet's paper) has changed */
  const ro = window.ResizeObserver ? new ResizeObserver(() => { if (!cv.isConnected) { stop(); return; } if (wrap.clientWidth !== G.W) paint(); }) : null;
  if (ro) ro.observe(wrap);
  const html = document.documentElement, desk = root.closest('[data-paper]');
  const look = () => [html.dataset.mode, html.dataset.theme, html.className.split(/\s+/).filter(c => c && c !== 'idle').sort().join(' '),
    html.style.getPropertyValue('--accent'), html.style.getPropertyValue('--accent2'), desk ? desk.dataset.paper : ''].join('|');
  let was = look();
  const re = () => { if (!cv.isConnected) { stop(); return; } const now = look(); if (now === was) return; was = now; G.col = null; paint(); };
  const sys = () => { was = ''; re(); };   /* the system's light or dark: always worked out again */
  const mo = window.MutationObserver ? new MutationObserver(re) : null;
  if (mo) { mo.observe(html, { attributes: true, attributeFilter: ['class', 'data-theme', 'data-mode', 'style'] }); if (desk) mo.observe(desk, { attributes: true, attributeFilter: ['data-paper'] }); }
  const mq = window.matchMedia ? matchMedia('(prefers-color-scheme: dark)') : null; if (mq && mq.addEventListener) mq.addEventListener('change', sys);
  function stop() { if (ro) ro.disconnect(); if (mo) mo.disconnect(); if (mq && mq.removeEventListener) mq.removeEventListener('change', sys); if (live && live.stop === stop) live = null; }
  live = { stop, d };
  ctx.refind();

  const fns = P.functions;
  return {
    stats: [[fmt(P.total), P.unit === 'time' ? t('total time') : t('total'), t('Total: {time}', { time: fmt(P.total) })], [R.num(P.samples), P.kind === 'evented' ? t('calls') : t('samples')], [R.num(fns), fns === 1 ? t('function') : t('functions')]],
    toc: [{ lv: 1, text: t('Flame graph'), id: 'pf-graph' }, { lv: 1, text: t('Heaviest functions'), id: 'pf-heavy' }],
  };
}

/* ---------- the preview's sample: a page load, as Chrome would save it ---------- */
function sample() {
  const U = f => `https://stellar.example/js/${f}`;
  /* [function, file, line, self samples, children] */
  const spec = ['(root)', '', 0, 0, [
    ['(program)', '', 0, 120, []], ['(idle)', '', 0, 260, []], ['(garbage collector)', '', 0, 42, []],
    ['', U('app.js'), 1, 2, [['main', U('app.js'), 12, 3, [
      ['bootstrap', U('app.js'), 40, 4, [['loadConfig', U('config.js'), 8, 12, [['parse', '', 0, 9, []]]], ['readSettings', U('config.js'), 61, 6, []]]],
      ['parseMarkdown', U('markdown.js'), 88, 8, [['tokenize', U('markdown.js'), 20, 70, []], ['inline', U('markdown.js'), 140, 45, [['escapeHtml', U('markdown.js'), 12, 15, []]]]]],
      ['render', U('app.js'), 210, 6, [['layoutPages', U('app.js'), 480, 10, [['measure', U('app.js'), 530, 60, [['getBoundingClientRect', '', 0, 35, []]]], ['splitBlock', U('app.js'), 560, 22, []]]],
        ['highlight', U('markdown.js'), 300, 50, [['highlightLines', U('markdown.js'), 344, 25, []]]], ['paintToc', U('app.js'), 620, 18, []]]],
    ]]]],
    ['onFetch', U('net.js'), 30, 4, [['readJson', U('net.js'), 55, 20, [['decode', '', 0, 10, []]]], ['cacheStore', U('net.js'), 90, 7, []]]],
    ['frame', U('stars.js'), 60, 5, [['drawStars', U('stars.js'), 90, 55, [['arc', '', 0, 14, []]]]]],
    ['', U('update.js'), 120, 1, [['checkUpdate', U('update.js'), 140, 8, []]]],
  ]];
  const nodes = [], pool = [];
  let id = 0;
  const stack = [[spec, null]];
  while (stack.length) {
    const [[fn, url, line, self, kids], parent] = stack.pop();
    const n = { id: ++id, callFrame: { functionName: fn, scriptId: url ? String(1 + (url.length % 7)) : '0', url, lineNumber: line ? line - 1 : -1, columnNumber: line ? 4 : -1 }, hitCount: self, children: [] };
    nodes.push(n); if (parent) parent.children.push(n.id);
    for (let i = 0; i < self; i++) pool.push(n.id);
    for (let i = kids.length - 1; i >= 0; i--) stack.push([kids[i], n]);
  }
  /* the samples in a believable order: runs of the same stack, shuffled by a small fixed generator */
  let seed = 7; const rnd = () => (seed = (seed * 1103515245 + 12345) >>> 0) / 4294967296;
  for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
  const samples = [], timeDeltas = [];
  for (const s of pool) { const run = 1 + Math.floor(rnd() * 3); for (let k = 0; k < run && samples.length < pool.length * 2; k++) { samples.push(s); timeDeltas.push(Math.round(380 + rnd() * 260)); } }
  const startTime = 81234567000, endTime = startTime + timeDeltas.reduce((a, b) => a + b, 0) + 500;
  return new TextEncoder().encode(JSON.stringify({ nodes, startTime, endTime, samples, timeDeltas })).buffer;
}

/* the document closed (js/app.js freeDoc): its graph's observers go with it */
function free(d) { if (live && live.d === d) live.stop(); }
R.prof = { parse, open, render, free, sample, heaviest, fromCpuProfile, fromSpeedscope, fromTrace, fmtTime };
})();
