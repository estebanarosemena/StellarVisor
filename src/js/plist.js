/* StellarVisor · property lists (.plist, and the .mobileconfig, .entitlements, .xcprivacy and .webloc files that are
   one): Apple's settings and app descriptions, in any of their three forms: XML, binary (bplist00) and the old
   OpenStep text. Shown as a tree with each type in its colour (dates in your time zone, data as its size and first
   bytes), searchable, and saved as JSON. A signed profile (.mobileconfig) is read from the XML inside its signature.
   A binary list is read with every offset checked: a damaged one says where, a loop of references is cut, and no list
   is followed deeper than 512 levels. Read only (tools/test.mjs runs the readers). */
'use strict';
(() => {
const R = window.R = window.R || {};
const t = (s, v) => R.t(s, v);
const D = () => R.dd;
const MAX_OBJECTS = 2e6, MAX_DEPTH = 512;
const APPLE_EPOCH = Date.UTC(2001, 0, 1);
const hexOf = (b, max = 32) => [...b.subarray(0, max)].map(x => x.toString(16).padStart(2, '0')).join(' ') + (b.length > max ? ' …' : '');
/* a typed value (js/datadev.js: a date, data, a big integer, a real, a reference), told apart from a dictionary that
   happens to have the keys "$t" and "v" */
const TV = (type, v, s) => D().tv(type, v, s), isTv = x => D().isTv(x);
const dataVal = b => TV('data', b, `${b.length} B · ${hexOf(b)}`);
const dateVal = ms => { const d = new Date(ms); return TV('date', d, isNaN(d) ? String(ms) : `${D().when(d)} · ${d.toISOString()}`); };
/* a dictionary's key set as it is written, "__proto__" too (as its own key, not the object's prototype) */
const put = (o, k, v) => { if (k === '__proto__') Object.defineProperty(o, k, { value: v, enumerable: true, writable: true, configurable: true }); else o[k] = v; };

/* ---------- binary: bplist00 ---------- */
function binary(b) {
  if (b.length < 40) throw new Error('bad_plist');
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength), T = b.length - 32;
  const offSize = b[T + 6], refSize = b[T + 7];
  const n = Number(dv.getBigUint64(T + 8)), top = Number(dv.getBigUint64(T + 16)), table = Number(dv.getBigUint64(T + 24));
  if (!(offSize >= 1 && offSize <= 8 && refSize >= 1 && refSize <= 8) || n < 1 || n > MAX_OBJECTS || top >= n || table < 8 || table + n * offSize > T) throw new Error('bad_plist');
  const uint = (at, size) => { if (at < 0 || at + size > b.length) throw new Error('bad_plist'); let v = 0; for (let i = 0; i < size; i++) v = v * 256 + b[at + i]; return v; };
  const offsets = new Float64Array(n);
  for (let i = 0; i < n; i++) { const o = uint(table + i * offSize, offSize); if (o < 8 || o >= table) throw new Error('bad_plist'); offsets[i] = o; }
  const onPath = new Uint8Array(n);
  /* objects shared by many lists are read again for each: a few small ones nested can stand for billions, so the
     values made are counted */
  let made = 0;
  /* a count: the low nibble, or (0xF) an integer object after the marker */
  const count = (at, low) => {
    if (low !== 15) return [low, at + 1];
    const m = b[at + 1]; if (m >> 4 !== 1) throw new Error('bad_plist');
    const size = 1 << (m & 15); if (size > 8) throw new Error('bad_plist');
    return [uint(at + 2, size), at + 2 + size];
  };
  /* a value that holds no others: read once, however many lists share it (a 10 MB string referred to a million times
     is one string, not ten terabytes) */
  const memo = new Map();
  const leaf = (at, hi, lo) => {
    switch (hi) {
      case 0: return lo === 8 ? false : lo === 9 ? true : null;
      case 1: {
        const size = 1 << lo; if (size > 16 || at + 1 + size > b.length) throw new Error('bad_plist');
        if (size === 8) { const v = dv.getBigInt64(at + 1); return v >= -9007199254740991n && v <= 9007199254740991n ? Number(v) : TV('int', v, String(v)); }
        if (size === 16) { const v = (dv.getBigUint64(at + 1) << 64n) | dv.getBigUint64(at + 9); return TV('int', v, String(v)); }
        return uint(at + 1, size);
      }
      case 2: { if (lo === 2) { if (at + 5 > b.length) throw new Error('bad_plist'); return TV('real', dv.getFloat32(at + 1), String(dv.getFloat32(at + 1))); } if (lo === 3) { if (at + 9 > b.length) throw new Error('bad_plist'); const v = dv.getFloat64(at + 1); return TV('real', v, String(v)); } throw new Error('bad_plist'); }
      case 3: { if (at + 9 > b.length) throw new Error('bad_plist'); return dateVal(APPLE_EPOCH + dv.getFloat64(at + 1) * 1000); }
      case 4: { const [len, s] = count(at, lo); if (s + len > b.length) throw new Error('bad_plist'); return dataVal(b.slice(s, s + len)); }
      case 5: { const [len, s] = count(at, lo); if (s + len > b.length) throw new Error('bad_plist'); return new TextDecoder('latin1').decode(b.subarray(s, s + len)); }
      case 6: { const [len, s] = count(at, lo); if (s + len * 2 > b.length) throw new Error('bad_plist'); return new TextDecoder('utf-16be').decode(b.subarray(s, s + len * 2)); }
      case 7: { const [len, s] = count(at, lo); if (s + len > b.length) throw new Error('bad_plist'); return new TextDecoder().decode(b.subarray(s, s + len)); }
      case 8: { const v = uint(at + 1, lo + 1); return TV('uid', v, `UID ${v}`); }
      default: throw new Error('bad_plist');
    }
  };
  const read = (ref, depth) => {
    if (ref >= n) throw new Error('bad_plist');
    if (depth > MAX_DEPTH || onPath[ref]) return TV('uid', ref, t('(a reference to itself)'));
    if (++made > MAX_OBJECTS * 2) throw new Error('too_big');
    const at = offsets[ref], m = b[at], hi = m >> 4, lo = m & 15;
    if (hi < 10) { let v = memo.get(ref); if (v === undefined) { v = leaf(at, hi, lo); memo.set(ref, v); } return v; }
    switch (hi) {
      case 10: case 11: case 12: {
        const [len, s] = count(at, lo); if (s + len * refSize > b.length || len > MAX_OBJECTS) throw new Error('bad_plist');
        onPath[ref] = 1; const out = [];
        for (let i = 0; i < len; i++) out.push(read(uint(s + i * refSize, refSize), depth + 1));
        onPath[ref] = 0; return out;
      }
      case 13: {
        const [len, s] = count(at, lo); if (s + len * 2 * refSize > b.length || len > MAX_OBJECTS) throw new Error('bad_plist');
        onPath[ref] = 1; const out = {};
        for (let i = 0; i < len; i++) { const k = read(uint(s + i * refSize, refSize), depth + 1); put(out, typeof k === 'string' ? k : JSON.stringify(k && k.s != null ? k.s : k), read(uint(s + (len + i) * refSize, refSize), depth + 1)); }
        onPath[ref] = 0; return out;
      }
      default: throw new Error('bad_plist');
    }
  };
  return read(top, 0);
}

/* ---------- XML (Apple's DTD) ---------- */
function xml(text) {
  const X = R.oxml, doc = X.parse(text), root = X.rootOf(doc);
  if (!root || X.ln(root) !== 'plist') throw new Error('bad_plist');
  let depth = 0;
  const val = el => {
    if (++depth > MAX_DEPTH) { depth--; return null; }
    /* (a dict's or an array's text is never used, so it isn't gathered) */
    const n = X.ln(el), s = n === 'dict' || n === 'array' ? '' : X.text(el);
    let v;
    switch (n) {
      case 'dict': { v = {}; const kids = X.kids(el); for (let i = 0; i < kids.length; i++) { if (X.ln(kids[i]) !== 'key') continue; const k = X.text(kids[i]); const next = kids[i + 1]; if (next && X.ln(next) !== 'key') { put(v, k, val(next)); i++; } else put(v, k, ''); } break; }
      case 'array': v = X.kids(el).map(val); break;
      case 'string': v = s; break;
      case 'integer': { const x = s.trim(); v = /^[-+]?\d{1,15}$/.test(x) ? +x : /^[-+]?\d+$/.test(x) ? TV('int', BigInt(x), x) : /^0x[\da-f]+$/i.test(x) ? parseInt(x, 16) : x; break; }
      case 'real': v = TV('real', +s, s.trim()); break;
      case 'true': v = true; break;
      case 'false': v = false; break;
      case 'date': v = dateVal(Date.parse(s.trim())); break;
      case 'data': { try { const bin = atob(s.replace(/[^A-Za-z0-9+/=]/g, '')), b = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) b[i] = bin.charCodeAt(i); v = dataVal(b); } catch { v = dataVal(new Uint8Array(0)); } break; }
      default: v = s;
    }
    depth--; return v;
  };
  const first = X.kids(root)[0];
  return first ? val(first) : null;
}

/* ---------- OpenStep text: { key = value; } ( a, b ) <0fbd 7777> "strings" ---------- */
function openStep(s) {
  let i = 0, depth = 0;
  const ws = () => { for (;;) { while (i < s.length && /\s/.test(s[i])) i++; if (s.startsWith('//', i)) { const e = s.indexOf('\n', i); i = e < 0 ? s.length : e + 1; } else if (s.startsWith('/*', i)) { const e = s.indexOf('*/', i + 2); i = e < 0 ? s.length : e + 2; } else return; } };
  const fail = () => { throw new Error('bad_plist'); };
  const value = () => {
    ws(); const c = s[i];
    if (++depth > MAX_DEPTH) fail();
    let v;
    if (c === '{') { i++; v = {}; for (;;) { ws(); if (s[i] === '}') { i++; break; } if (i >= s.length) fail(); const k = value(); ws(); if (s[i] !== '=') fail(); i++; put(v, typeof k === 'string' ? k : String(k), value()); ws(); if (s[i] === ';') i++; } }
    else if (c === '(') { i++; v = []; for (;;) { ws(); if (s[i] === ')') { i++; break; } if (i >= s.length) fail(); v.push(value()); ws(); if (s[i] === ',') i++; } }
    else if (c === '<') { const e = s.indexOf('>', i); if (e < 0) fail(); const h = s.slice(i + 1, e).replace(/\s+/g, ''); if (!/^([\da-f]{2})*$/i.test(h)) fail(); const b = new Uint8Array(h.length / 2); for (let k = 0; k < b.length; k++) b[k] = parseInt(h.substr(k * 2, 2), 16); i = e + 1; v = dataVal(b); }
    else if (c === '"' || c === "'") { i++; let out = ''; while (i < s.length && s[i] !== c) { if (s[i] === '\\' && i + 1 < s.length) { const n = s[++i]; out += n === 'n' ? '\n' : n === 't' ? '\t' : n; i++; } else out += s[i++]; } if (i >= s.length) fail(); i++; v = out; }
    else { const m = /^[\w.$:/+-]+/.exec(s.slice(i, i + 4096)); if (!m) fail(); i += m[0].length; v = m[0]; }
    depth--; return v;
  };
  const v = value(); ws(); if (i < s.length) fail(); return v;
}

/* bytes to a value: binary, XML (also inside a signed .mobileconfig) or OpenStep */
function parse(buf) {
  const b = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  const head = new TextDecoder('latin1').decode(b.subarray(0, 8));
  if (head === 'bplist00') return { fmt: 'binary', v: binary(b) };
  if (/^bplist/.test(head)) throw new Error(t('This binary property list ({v}) is a newer kind StellarVisor can’t read yet.', { v: head.slice(6) }));
  let text = R.oxml.decodeXml(b);
  if (b[0] === 0x30 && !/^\s*</.test(text)) {
    /* a signed profile (CMS): the XML it signs is inside, whole */
    const lat = new TextDecoder('latin1').decode(b), s = lat.indexOf('<?xml'), e = lat.indexOf('</plist>', s);
    if (s < 0 || e < 0) throw new Error('bad_plist');
    text = new TextDecoder().decode(b.subarray(s, e + 8));
    return { fmt: 'signed', v: xml(text) };
  }
  text = text.replace(/^﻿/, '');
  if (/^\s*<(\?xml|!DOCTYPE|plist)/.test(text)) return { fmt: 'xml', v: xml(text) };
  return { fmt: 'openstep', v: openStep(text) };
}
function open(buf, name = '') {
  let r;
  try { r = parse(buf); } catch (e) {
    if (e && e.message === 'too_big') throw new Error(t('This property list is too large to show.'));
    if (e && e.message !== 'bad_plist') throw e;
    throw new Error(t("This isn't a property list StellarVisor can read, or it is damaged."));
  }
  return { name, fmt: r.fmt, v: r.v, size: buf.byteLength ?? buf.length };
}
/* a value as JSON: dates as ISO text, data as Base64, big integers as text */
function toJson(v) {
  const b64 = new Map();  /* data shared by many keys is encoded once */
  const conv = x => {
    if (isTv(x)) {
      if (x.$t === 'date') return isNaN(x.v) ? null : x.v.toISOString();
      if (x.$t === 'data') { let s = b64.get(x.v); if (s == null) { s = ''; for (let i = 0; i < x.v.length; i += 0x8000) s += String.fromCharCode.apply(null, x.v.subarray(i, i + 0x8000)); s = btoa(s); b64.set(x.v, s); } return s; }
      if (x.$t === 'int') return typeof x.v === 'bigint' ? String(x.v) : x.v;
      if (x.$t === 'real') return isFinite(x.v) ? x.v : String(x.v);
      return x.s;
    }
    if (Array.isArray(x)) return x.map(conv);
    if (x && typeof x === 'object') { const o = {}; for (const k of Object.keys(x)) put(o, k, conv(x[k])); return o; }
    return x;
  };
  return JSON.stringify(conv(v), null, 2);
}
const count = v => { let n = 0; const walk = (x, d) => { n++; if (n > 5e6 || d > MAX_DEPTH) return; if (Array.isArray(x)) x.forEach(y => walk(y, d + 1)); else if (x && typeof x === 'object' && !isTv(x)) Object.values(x).forEach(y => walk(y, d + 1)); }; walk(v, 0); return n; };
const FMT = () => ({ binary: t('Binary'), xml: 'XML', openstep: 'OpenStep', signed: t('Signed XML') });

function render(d, ctx) {
  const V = d.view, dd = D(), esc = dd.esc;
  const tr = dd.tree(V.v, { open: 2, budget: 8000 });
  /* the top keys of a dictionary are the outline */
  const top = V.v && typeof V.v === 'object' && !Array.isArray(V.v) && !isTv(V.v) ? Object.keys(V.v) : [];
  ctx.body.className = 'pages';
  ctx.body.innerHTML = `<div class="pg md-body wide dd-pg pl-pg">
    <header class="dd-head"><div class="dd-bar"><span class="dd-fmt">${esc(t('Property list'))} · ${esc(FMT()[V.fmt] || V.fmt)}</span><span class="sb-sp"></span>
      <button class="btn sec sm" data-pljson title="${esc(t('Save it as a JSON file'))}">${dd.ICON('down')}${esc(t('Save as JSON'))}</button></div></header>
    ${V.fmt === 'signed' ? `<p class="dd-note">${dd.ICON('shield')}<span>${esc(t('A signed profile: its contents are shown; the signature is not checked.'))}</span></p>` : ''}
    ${tr.html}
  </div>`;
  const root = ctx.body.querySelector('.pl-pg');
  tr.wire(root);
  /* each top key gets an id for the outline */
  const first = root.querySelector('.dd-tree > details > .jt-c');
  if (first) [...first.children].forEach((el, i) => { if (i < top.length) el.id = `pl-k-${i}`; });
  root.addEventListener('click', e => {
    if (e.target.closest('[data-pljson]')) ctx.save(new TextEncoder().encode(toJson(V.v)), `${d.name.replace(/\.[^.]+$/, '')}.json`, { name: 'JSON', extensions: ['json'] }, 'application/json');
  });
  const n = count(V.v);
  return { stats: [[dd.num(n), n === 1 ? t('value') : t('values')], [FMT()[V.fmt] || V.fmt, t('format')], [dd.bytes(V.size), t('size')]], toc: top.slice(0, 400).map((k, i) => ({ lv: 1, text: k, id: `pl-k-${i}` })) };
}

/* ---------- the preview's sample: an app's Info.plist, in binary ---------- */
function writeBinary(v) {
  const objs = [], refs = [];
  const add = x => {
    const i = objs.length; objs.push(null);
    if (Array.isArray(x)) { const r = x.map(add); objs[i] = { a: r }; }
    else if (x && typeof x === 'object' && !(x instanceof Date)) { const ks = Object.keys(x).map(add), vs = Object.values(x).map(add); objs[i] = { k: ks, v: vs }; }
    else objs[i] = { x };
    return i;
  };
  add(v);
  const out = [...new TextEncoder().encode('bplist00')], offs = [];
  const len = (hi, n) => (n < 15 ? out.push((hi << 4) | n) : (out.push((hi << 4) | 15, 0x11, n >> 8, n & 255)));
  for (const o of objs) {
    offs.push(out.length);
    if (o.a) { len(10, o.a.length); out.push(...o.a); }
    else if (o.k) { len(13, o.k.length); out.push(...o.k, ...o.v); }
    else if (o.x === true || o.x === false) out.push(o.x ? 9 : 8);
    else if (typeof o.x === 'number' && Number.isInteger(o.x)) { out.push(0x13); const dv = new DataView(new ArrayBuffer(8)); dv.setBigInt64(0, BigInt(o.x)); out.push(...new Uint8Array(dv.buffer)); }
    else if (typeof o.x === 'number') { out.push(0x23); const dv = new DataView(new ArrayBuffer(8)); dv.setFloat64(0, o.x); out.push(...new Uint8Array(dv.buffer)); }
    else if (o.x instanceof Date) { out.push(0x33); const dv = new DataView(new ArrayBuffer(8)); dv.setFloat64(0, (o.x - APPLE_EPOCH) / 1000); out.push(...new Uint8Array(dv.buffer)); }
    else { const s = String(o.x); if (/^[\x00-\x7f]*$/.test(s)) { len(5, s.length); out.push(...new TextEncoder().encode(s)); } else { len(6, s.length); for (let i = 0; i < s.length; i++) out.push(s.charCodeAt(i) >> 8, s.charCodeAt(i) & 255); } }
  }
  const table = out.length;
  for (const o of offs) out.push((o >> 16) & 255, (o >> 8) & 255, o & 255);
  const tail = new Uint8Array(32), dv = new DataView(tail.buffer);
  tail[6] = 3; tail[7] = 1; dv.setBigUint64(8, BigInt(objs.length)); dv.setBigUint64(16, 0n); dv.setBigUint64(24, BigInt(table));
  if (objs.length > 255) throw new Error('sample too big');
  return new Uint8Array([...out, ...tail]);
}
function sample() {
  return writeBinary({
    CFBundleDevelopmentRegion: 'en', CFBundleDisplayName: 'Stellar Notes', CFBundleExecutable: 'StellarNotes', CFBundleIdentifier: 'org.example.stellarnotes',
    CFBundleShortVersionString: '2.1.0', CFBundleVersion: '412', LSMinimumSystemVersion: '12.0', NSHighResolutionCapable: true, LSApplicationCategoryType: 'public.app-category.productivity',
    CFBundleDocumentTypes: [{ CFBundleTypeName: 'Markdown document', CFBundleTypeRole: 'Editor', LSItemContentTypes: ['net.daringfireball.markdown'] }, { CFBundleTypeName: 'Plain text', CFBundleTypeRole: 'Viewer', LSItemContentTypes: ['public.plain-text'] }],
    NSHumanReadableCopyright: '© 2026 Example Studio', UIScale: 1.25, BuildDate: new Date(Date.UTC(2026, 10, 28, 17, 4, 0)), SUEnableAutomaticChecks: false, Localizations: ['en', 'es', 'fr', 'ja'],
  }).buffer;
}

R.plist = { parse, open, binary, xml, openStep, toJson, render, sample, writeBinary };
})();
