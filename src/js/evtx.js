/* StellarVisor · Windows event logs (.evtx, Windows Vista and later).
   A reader of its own, in JS: the file header (ElfFile), then chunks of 64 KB (ElfChnk), each with its records; a
   record is binary XML: tokens for elements, attributes and values, and template instances whose definitions are
   kept once per chunk (inline the first time, by their offset after that) and filled with each record's substitution
   values (strings, numbers, GUIDs, SIDs, FILETIME and SYSTEMTIME times, hex numbers, arrays, nested binary XML).
   Each record becomes an event: when, how serious, which program (the provider), its ID, task, keywords, channel,
   computer, user and its EventData / UserData values. The chunks are walked by the file's size, not only by the count
   the header gives (a log copied while Windows wrote it has a dirty header); a damaged chunk or record is skipped and
   counted, and a record that can't be read is passed by finding the next one. A big file is read in slices that let
   the window breathe: the table fills as the chunks arrive. The event's own message is not in the file (it lives in
   the program that wrote it); a plain-language note explains the most common events. The parser is pure
   (tools/test.mjs). */
'use strict';
(() => {
const R = window.R = window.R || {};
const t = (s, v) => R.t(s, v);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
const tick = () => new Promise(res => (typeof setTimeout === 'function' ? setTimeout(res, 0) : Promise.resolve().then(res)));

/* ---------- the file and its chunks ---------- */
const HEAD = 4096, CHUNK = 65536;
const sig = (u8, off, s) => { if (off + s.length > u8.length) return false; for (let i = 0; i < s.length; i++) if (u8[off + i] !== s.charCodeAt(i)) return false; return true; };
const zero = (u8, off, n) => { for (let i = off, e = Math.min(u8.length, off + n); i < e; i++) if (u8[i]) return false; return true; };
/* where the chunks are: after the 4 KB header, every 64 KB to the end of the file (a carved chunk on its own, from 0) */
function layout(u8) {
  if (!u8.length) throw new Error(t('The file is empty.'));
  if (sig(u8, 4, 'LfLe')) throw new Error(t('This is an old Windows XP event log (.evt). StellarVisor reads the .evtx logs of Windows Vista and later.'));
  let base;
  if (sig(u8, 0, 'ElfFile\0')) base = HEAD;
  else if (sig(u8, 0, 'ElfChnk\0')) base = 0;
  else throw new Error(t("This isn't a Windows event log (.evtx), or it's too damaged to read."));
  const chunks = [];
  for (let off = base; off < u8.length; off += CHUNK) chunks.push([off, Math.min(CHUNK, u8.length - off)]);
  const rest = (u8.length - base) % CHUNK;
  return { chunks, truncated: !!rest && !zero(u8, u8.length - rest, rest), dirty: base === HEAD && u8.length >= 124 && !!(u8[120] & 1) };
}

/* ---------- binary XML ---------- */
const U8 = (C, p) => C.dv.getUint8(p), U16 = (C, p) => C.dv.getUint16(p, true), U32 = (C, p) => C.dv.getUint32(p, true);
const U16LE = new TextDecoder('utf-16le');
let ANSI; try { ANSI = new TextDecoder('windows-1252'); } catch { ANSI = new TextDecoder(); }
function str16(C, p, n) {
  if (n < 0 || p < 0 || p + n * 2 > C.len) throw new RangeError('string');
  return U16LE.decode(C.b.subarray(C.o + p, C.o + p + n * 2));
}
/* a name: { next, hash, length, UTF-16, NUL }, kept by its offset in the chunk; inline when it starts right here */
function name(C, off, S) {
  if (off + 8 > C.len) throw new RangeError('name');
  let nm = C.names.get(off);
  const n = U16(C, off + 6);
  if (nm === undefined) { nm = str16(C, off + 8, n); C.names.set(off, nm); }
  if (S && off === S.p) S.p = off + 8 + n * 2 + 2;
  return nm;
}
const ENT = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };
const VALUE_TOKENS = new Set([0x05, 0x07, 0x08, 0x09, 0x0d, 0x0e]);
/* a fragment: its nodes until EOF (or the end given) */
function parse(C, p, lim, depth = 0) {
  if (depth > 24) throw new RangeError('too deep');
  const S = { p }, kids = [];
  content(C, S, Math.min(lim, C.len), kids, depth, true);
  return kids;
}
function content(C, S, lim, kids, depth, top) {
  for (;;) {
    if (S.p >= lim) { if (top) return 'eof'; throw new RangeError('unfinished element'); }
    const b = U8(C, S.p) & 0x0f;
    if (b === 0x00) { S.p++; return 'eof'; }
    if (b === 0x04) { S.p++; if (top) continue; return 'close'; }
    if (b === 0x01) kids.push(element(C, S, lim, depth));
    else if (b === 0x0f) S.p += 4;
    else if (b === 0x0a) { S.p++; const off = U32(C, S.p); S.p += 4; name(C, off, S); }   /* a processing instruction: left out */
    else if (b === 0x0b) { S.p++; const n = U16(C, S.p); S.p += 2 + n * 2; }
    else if (b === 0x0c) kids.push(...instance(C, S, lim, depth));
    else if (VALUE_TOKENS.has(b)) kids.push(item(C, S, depth));
    else throw new RangeError(`token ${b}`);
  }
}
/* a value, a CDATA section, a character or entity reference, or a substitution (left as { s, o, ty } to be filled) */
function item(C, S) {
  const b = U8(C, S.p) & 0x0f;
  S.p++;
  if (b === 0x05) { const ty = U8(C, S.p); if (ty !== 0x01) throw new RangeError('value type'); const n = U16(C, S.p + 1); const s = str16(C, S.p + 3, n); S.p += 3 + n * 2; return s; }
  if (b === 0x07) { const n = U16(C, S.p); const s = str16(C, S.p + 2, n); S.p += 2 + n * 2; return s; }
  if (b === 0x08) { const c = U16(C, S.p); S.p += 2; return String.fromCharCode(c); }
  if (b === 0x09) { const off = U32(C, S.p); S.p += 4; const nm = name(C, off, S); return ENT[nm] ?? `&${nm};`; }
  const id = U16(C, S.p), ty = U8(C, S.p + 2); S.p += 3;
  return { s: id, o: b === 0x0e, ty };
}
function element(C, S, lim, depth) {
  const tok = U8(C, S.p);
  S.p += 1 + 2 + 4;   /* the token, its dependency ID, its size */
  const off = U32(C, S.p); S.p += 4;
  const el = { n: name(C, off, S), a: [], c: [] };
  if (tok & 0x40) S.p += 4;   /* the attribute list's size */
  while ((U8(C, S.p) & 0x0f) === 0x06) {
    S.p++;
    const ao = U32(C, S.p); S.p += 4;
    const a = { n: name(C, ao, S), v: [] };
    while (S.p < lim && VALUE_TOKENS.has(U8(C, S.p) & 0x0f)) a.v.push(item(C, S, depth));
    el.a.push(a);
  }
  const c = U8(C, S.p) & 0x0f;
  if (c === 0x03) { S.p++; return el; }
  if (c !== 0x02) throw new RangeError('element');
  S.p++;
  if (content(C, S, lim, el.c, depth, false) !== 'close') throw new RangeError('unclosed element');
  return el;
}
/* a template instance: its definition (inline here, or one met earlier in the chunk), then its values */
function instance(C, S, lim, depth) {
  if (depth > 16) throw new RangeError('too deep');
  S.p += 1 + 1 + 4;   /* the token, a byte, the template's ID */
  const defOff = U32(C, S.p); S.p += 4;
  let def = C.tpls.get(defOff);
  if (defOff === S.p) {
    const size = U32(C, S.p + 20);
    if (!def) def = template(C, defOff, size, depth);
    S.p = defOff + 24 + size;
  } else if (!def) {
    if (defOff < 0x80 || defOff + 24 > C.len) throw new RangeError('template');
    def = template(C, defOff, U32(C, defOff + 20), depth);
  }
  const n = U32(C, S.p); S.p += 4;
  if (n > 8192 || S.p + n * 4 > C.len) throw new RangeError('substitutions');
  const desc = [];
  for (let i = 0; i < n; i++) { desc.push([U16(C, S.p), U8(C, S.p + 2)]); S.p += 4; }
  const vals = desc.map(([size, ty]) => { const v = value(C, S.p, size, ty, depth); S.p += size; return v; });
  return fill(def, vals, C);
}
function template(C, off, size, depth) {
  if (off + 24 + size > C.len) throw new RangeError('template size');
  const nodes = parse(C, off + 24, off + 24 + size, depth + 1);
  C.tpls.set(off, nodes);
  return nodes;
}
/* the template's nodes with this record's values; an attribute made only of an empty optional value goes. Every node
   made is counted against the chunk's budget (C.work): templates that hold other templates many times over would
   otherwise grow to billions of nodes from a few KB */
const WORK = 1 << 21;
function fill(list, vals, C) {
  const out = [];
  if ((C.work -= list.length) < 0) throw new RangeError('too many nodes');
  for (const x of list) {
    if (typeof x === 'string') out.push(x);
    else if (x.s !== undefined) { const v = vals[x.s]; if (v == null) continue; if (Array.isArray(v)) { if ((C.work -= v.length) < 0) throw new RangeError('too many nodes'); for (const y of v) out.push(y); } else out.push(v); }
    else {
      const a = [];
      for (const at of x.a) {
        const v = fill(at.v, vals, C);
        if (!v.length && at.v.length && at.v.every(p => p && p.s !== undefined && p.o)) continue;
        a.push({ n: at.n, v });
      }
      out.push({ n: x.n, a, c: fill(x.c, vals, C) });
    }
  }
  return out;
}
/* ---------- substitution values ---------- */
const hex = (v, n) => `0x${v.toString(16).padStart(n, '0')}`;
function filetime(C, p) {
  const ft = C.dv.getBigUint64(p, true);
  if (!ft) return '';
  const ms = Number(ft / 10000n) - 11644473600000;
  if (!(Math.abs(ms) < 8.64e15)) return '';
  return `${new Date(ms).toISOString().slice(0, 19)}.${(ft % 10000000n).toString().padStart(7, '0')}Z`;
}
function systemtime(C, p) {
  const v = i => U16(C, p + i * 2), [y, mo, , d, h, mi, s, ms] = [0, 1, 2, 3, 4, 5, 6, 7].map(v);
  if (!y) return '';
  const p2 = n => String(n).padStart(2, '0');
  return `${String(y).padStart(4, '0')}-${p2(mo)}-${p2(d)}T${p2(h)}:${p2(mi)}:${p2(s)}.${String(ms).padStart(3, '0')}0000Z`;
}
function guid(C, p) {
  const h = (o, n) => C.b.subarray(C.o + o, C.o + o + n).reduce((s, x) => s + x.toString(16).padStart(2, '0'), '');
  return `{${hex(U32(C, p), 8).slice(2)}-${hex(U16(C, p + 4), 4).slice(2)}-${hex(U16(C, p + 6), 4).slice(2)}-${h(p + 8, 2)}-${h(p + 10, 6)}}`.toUpperCase();
}
function sid(C, p, lim) {
  if (p + 8 > lim) throw new RangeError('sid');
  const rev = U8(C, p), n = U8(C, p + 1);
  if (p + 8 + n * 4 > lim) throw new RangeError('sid');
  let auth = 0; for (let i = 0; i < 6; i++) auth = auth * 256 + U8(C, p + 2 + i);
  let s = `S-${rev}-${auth}`;
  for (let i = 0; i < n; i++) s += `-${U32(C, p + 8 + i * 4)}`;
  return [s, 8 + n * 4];
}
const WIDTH = { 3: 1, 4: 1, 5: 2, 6: 2, 7: 4, 8: 4, 9: 8, 10: 8, 11: 4, 12: 8, 13: 4, 15: 16, 17: 8, 18: 16, 20: 4, 21: 8 };
function one(C, p, b, w) {
  const dv = C.dv;
  switch (b) {
    case 3: return String(dv.getInt8(p));
    case 4: return String(dv.getUint8(p));
    case 5: return String(dv.getInt16(p, true));
    case 6: return String(dv.getUint16(p, true));
    case 7: return String(dv.getInt32(p, true));
    case 8: return String(dv.getUint32(p, true));
    case 9: return String(dv.getBigInt64(p, true));
    case 10: return String(dv.getBigUint64(p, true));
    case 11: return String(dv.getFloat32(p, true));
    case 12: return String(dv.getFloat64(p, true));
    case 13: return dv.getUint32(p, true) ? 'true' : 'false';
    case 15: return guid(C, p);
    case 16: return w === 8 ? hex(dv.getBigUint64(p, true), 16) : hex(dv.getUint32(p, true), 8);
    case 17: return filetime(C, p);
    case 18: return systemtime(C, p);
    case 20: return hex(dv.getUint32(p, true), 8);
    case 21: return hex(dv.getBigUint64(p, true), 16);
  }
  throw new RangeError(`value type ${b}`);
}
function value(C, p, size, ty, depth) {
  if (!size || ty === 0) return null;
  if (p + size > C.len) throw new RangeError('value');
  const arr = !!(ty & 0x80), b = ty & 0x7f, list = s => s.replace(/\0+$/, '').split('\0').join(', ');
  if (b === 0x01) { const s = str16(C, p, size >> 1); return arr ? list(s) : s.replace(/\0+$/, ''); }
  if (b === 0x02) { const s = ANSI.decode(C.b.subarray(C.o + p, C.o + p + size)); return arr ? list(s) : s.replace(/\0+$/, ''); }
  if (b === 0x0e) { let s = ''; for (let i = 0; i < size; i++) s += U8(C, p + i).toString(16).padStart(2, '0'); return s.toUpperCase(); }
  if (b === 0x21) return parse(C, p, p + size, depth + 1);
  if (b === 0x23) return str16(C, p, size >> 1).replace(/\0+$/, '');
  if (b === 0x20) return '';
  if (b === 0x13) { const out = []; for (let q = p; q < p + size;) { const [s, n] = sid(C, q, p + size); out.push(s); q += n; if (!arr) break; } return out.join(', '); }
  if (b === 0x10 && !arr) return one(C, p, b, size === 8 ? 8 : 4);
  const w = b === 0x10 ? 8 : WIDTH[b];
  if (!w) throw new RangeError(`value type ${b}`);
  if (!arr) { if (size < w) throw new RangeError('value size'); return one(C, p, b, w); }
  const out = []; for (let q = p; q + w <= p + size; q += w) out.push(one(C, q, b, w));
  return out.join(', ');
}

/* ---------- records ---------- */
const text = n => typeof n === 'string' ? n : n && n.c ? n.c.map(text).join('') : '';
const kid = (el, nm) => el && el.c.find(c => typeof c === 'object' && c.n === nm);
const attr = (el, nm) => { const a = el && el.a.find(x => x.n === nm); return a ? a.v.map(text).join('') : ''; };
const findEvent = list => { for (const n of list) if (n && typeof n === 'object') { if (n.n === 'Event') return n; const e = findEvent(n.c); if (e) return e; } return null; };
const timeOf = iso => { const m = /^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d)(\.\d+)?/.exec(iso || ''); return m ? Date.parse(`${m[1]}${m[2] ? m[2].slice(0, 4) : ''}Z`) : NaN; };
/* EventData's <Data Name="…">, or UserData's values (one level of names under its element) */
function dataOf(ev) {
  const out = [], ed = kid(ev, 'EventData'), ud = kid(ev, 'UserData');
  if (ed) for (const c of ed.c) { if (typeof c !== 'object') { const s = c.trim(); if (s) out.push(['', s]); continue; } out.push([attr(c, 'Name') || (c.n === 'Data' ? '' : c.n), text(c).trim()]); }
  if (ud) {
    const walk = (el, pre) => { for (const c of el.c) { if (typeof c !== 'object') continue; const sub = c.c.some(x => typeof x === 'object'); if (sub) walk(c, `${pre}${c.n}.`); else out.push([pre + c.n, text(c).trim()]); } };
    for (const c of ud.c) if (typeof c === 'object') walk(c, '');
  }
  return out;
}
function extract(ev, rid, written) {
  const sys = kid(ev, 'System') || { c: [], a: [] }, get = n => kid(sys, n);
  const pv = get('Provider'), eid = get('EventID'), tc = get('TimeCreated'), ex = get('Execution'), ri = kid(ev, 'RenderingInfo');
  const idRaw = text(eid).trim(), q = attr(eid, 'Qualifiers');
  const time = attr(tc, 'SystemTime');
  const o = {
    rid: text(get('EventRecordID')).trim() || String(rid), t: timeOf(time), iso: time,
    lv: +text(get('Level')) || 0, prov: attr(pv, 'Name') || attr(pv, 'EventSourceName'), guid: attr(pv, 'Guid'),
    id: (+idRaw & 0xffff) || 0, q, ver: text(get('Version')).trim(), task: text(get('Task')).trim(), op: text(get('Opcode')).trim(),
    kw: text(get('Keywords')).trim(), ch: text(get('Channel')).trim(), pc: text(get('Computer')).trim(),
    pid: attr(ex, 'ProcessID'), tid: attr(ex, 'ThreadID'), uid: attr(get('Security'), 'UserID'),
    act: attr(get('Correlation'), 'ActivityID'), data: dataOf(ev), msg: ri ? text(kid(ri, 'Message')).trim() : '',
  };
  if (Number.isNaN(o.t)) { o.t = timeOf(written); o.iso = written; }
  return o;
}
/* the next record's start after a damaged one: its signature, a size that fits and the same size again at its end */
function resync(C, from, end) {
  for (let p = (from + 7) & ~7; p + 28 <= end; p += 8) {
    if (U32(C, p) !== 0x2a2a) continue;
    const size = U32(C, p + 4);
    if (size >= 28 && p + size <= C.len && U32(C, p + size - 4) === size) return p;
  }
  return -1;
}
/* one chunk's events, into out (events, damaged chunks, unreadable records) */
function chunk(u8, off, len, out) {
  if (len < 512 || !sig(u8, off, 'ElfChnk\0')) { if (!zero(u8, off, Math.min(len, 512))) out.damaged++; return; }
  const C = { b: u8, o: off, len, dv: new DataView(u8.buffer, u8.byteOffset + off, len), names: new Map(), tpls: new Map(), work: 0, left: WORK };
  const free = U32(C, 48), known = free >= 0x200 && free <= CHUNK, end = known ? Math.min(free, len) : len;
  let p = 0x200;
  while (p + 28 <= end) {
    const size = U32(C, p + 4);
    if (U32(C, p) !== 0x2a2a || size < 28 || p + size > len) {
      if (!known && U32(C, p) !== 0x2a2a) break;   /* no free-space offset to go by: the records end where the signatures do */
      out.bad++;
      const nx = resync(C, p + 8, end); if (nx < 0) break; p = nx; continue;
    }
    /* each record may make up to a quarter of a million nodes, and all of a chunk's records eight times that */
    const allowed = C.work = Math.min(C.left, 1 << 18);
    try {
      const nodes = parse(C, p + 24, p + size - 4), ev = findEvent(nodes);
      if (ev) add(out, extract(ev, Number(C.dv.getBigUint64(p + 8, true)), filetime(C, p + 16))); else out.bad++;
    } catch { out.bad++; }
    C.left -= allowed - Math.max(0, C.work);
    p += size;
  }
}
const lvIdx = e => { if (e.kw) { try { const k = BigInt(e.kw); if (k & 0x10000000000000n) return 6; if (k & 0x20000000000000n) return 5; } catch { /* not a number */ } } return e.lv === 1 ? 0 : e.lv === 2 ? 1 : e.lv === 3 ? 2 : e.lv === 5 ? 4 : 3; };
function add(out, e) {
  e.k = lvIdx(e); out.events.push(e); out.counts[e.k]++;
  out.provs.set(e.prov, (out.provs.get(e.prov) || 0) + 1);
  if (e.ch) out.chans.add(e.ch);
}
const state = () => ({ events: [], counts: [0, 0, 0, 0, 0, 0, 0], provs: new Map(), chans: new Set(), damaged: 0, bad: 0 });
/* the whole file at once (tests; open reads it in slices) */
function parseAll(buf) {
  const u8 = buf instanceof Uint8Array ? buf : new Uint8Array(buf), L = layout(u8), out = state();
  for (const [off, len] of L.chunks) chunk(u8, off, len, out);
  return Object.assign(out, { truncated: L.truncated, dirty: L.dirty, chunks: L.chunks.length });
}
/* the view: the header checked now, the chunks read in slices of about 12 ms; the first ones before the table is drawn */
function open(buf, fileName) {
  const u8 = buf instanceof Uint8Array ? buf : new Uint8Array(buf), L = layout(u8);
  const V = Object.assign(state(), { name: fileName, total: L.chunks.length, done: 0, finished: false, truncated: L.truncated, dirty: L.dirty, notify: null });
  let i = 0;
  const step = budget => { const t0 = now(); while (i < L.chunks.length && now() - t0 < budget) { const [off, len] = L.chunks[i++]; chunk(u8, off, len, V); V.done = i; } };
  step(40);
  V.ready = (async () => {
    while (i < L.chunks.length) { await tick(); if (V.stopped) return V; step(12); if (V.notify) V.notify(); }
    V.finished = true; if (V.notify) V.notify();
    return V;
  })();
  if (i >= L.chunks.length) V.finished = true;
  return V;
}

/* ---------- what the common events mean (by provider and ID) ---------- */
const provKey = p => { const k = String(p || '').toLowerCase().replace(/^microsoft-windows-/, '').replace(/[\s_]+/g, '-'); return { dcom: 'distributedcom', 'security-auditing': 'security', 'eventlog': 'eventlog' }[k] || k; };
let NOTES = null, NOTES_L = null;
/* [title, explanation, the values that make the summary (names, or positions for unnamed values)]; made again when the
   language changes */
const notes = () => (NOTES && NOTES_L === loc() ? NOTES : (NOTES_L = loc(), NOTES = {
  'security:4624': [t('An account signed in'), t('Someone or something signed in to this PC. The logon type says how: 2 at the keyboard, 3 over the network, 5 as a service, 7 unlocking the screen, 10 through Remote Desktop.'), ['TargetUserName', 'LogonType']],
  'security:4625': [t('A sign-in failed'), t('Someone tried to sign in and failed: a wrong password, an unknown account or one that is disabled. Many in a row from the same address can mean someone is guessing passwords.'), ['TargetUserName', 'IpAddress']],
  'security:4634': [t('An account signed out'), t('A sign-in session ended. Windows writes one for every session, also those that services and the network open.'), ['TargetUserName']],
  'security:4647': [t('A user signed out'), t('A person chose to sign out of Windows.'), ['TargetUserName']],
  'security:4648': [t('Sign-in with other credentials'), t('A program signed in with an account given to it explicitly, as Run as a different user or a mapped network drive do.'), ['TargetUserName', 'TargetServerName']],
  'security:4672': [t('Administrator rights given'), t('An account with special, administrator-level privileges signed in. Normal for SYSTEM and for administrators.'), ['SubjectUserName']],
  'security:4688': [t('A program was started'), t('A new process started. The details name the program and, if auditing records it, its command line.'), ['NewProcessName']],
  'security:4720': [t('A user account was created'), t('A new local user account was created on this PC. If nobody here made it, look into it.'), ['TargetUserName']],
  'security:4722': [t('A user account was enabled'), t('An account that was disabled can be used again.'), ['TargetUserName']],
  'security:4724': [t('A password was reset'), t("Someone reset an account's password without knowing the old one."), ['TargetUserName']],
  'security:4725': [t('A user account was disabled'), t('An account can no longer be used to sign in.'), ['TargetUserName']],
  'security:4726': [t('A user account was deleted'), t('A local user account was removed from this PC.'), ['TargetUserName']],
  'security:4732': [t('Added to a security group'), t('An account was added to a local group. Being added to Administrators gives full control of the PC.'), ['TargetUserName']],
  'security:4738': [t('A user account was changed'), t('Something about an account changed, such as its name, its password settings or when it expires.'), ['TargetUserName']],
  'security:4740': [t('An account was locked out'), t('Too many wrong passwords: Windows locked the account for a while. The details say from which computer.'), ['TargetUserName']],
  'security:4767': [t('An account was unlocked'), t('A locked-out account was unlocked by an administrator.'), ['TargetUserName']],
  'security:4798': [t("A user's groups were listed"), t('A program looked up which local groups a user belongs to. Many programs do; it is usually harmless.'), ['TargetUserName']],
  'security:4799': [t("A group's members were listed"), t('A program looked up who belongs to a local group. Usually harmless.'), ['TargetUserName']],
  'security:1102': [t('The audit log was cleared'), t("Someone cleared the Security log, and with it what happened before. Worth a look if you didn't do it."), ['SubjectUserName']],
  'eventlog:1102': [t('The audit log was cleared'), t("Someone cleared the Security log, and with it what happened before. Worth a look if you didn't do it."), ['SubjectUserName']],
  'eventlog:6005': [t('The event log started'), t('The event log service started: the PC was turned on or restarted around this time.')],
  'eventlog:6006': [t('The event log stopped'), t('The event log service stopped cleanly: Windows was shut down or restarted normally.')],
  'eventlog:6008': [t('Unexpected shutdown'), t("The previous shutdown wasn't clean: a crash, a power cut or a hard reset.")],
  'eventlog:6009': [t('Windows version at startup'), t('Written at every start, with the version and build of Windows.')],
  'eventlog:6013': [t('Time since startup'), t('Once a day Windows writes how long the PC has been on, in seconds.')],
  'eventlog:104': [t('A log was cleared'), t('An event log was cleared: its earlier events are gone.'), ['Channel']],
  'kernel-power:41': [t('Restarted without shutting down'), t('The PC restarted without shutting down cleanly first: it stopped responding, crashed or lost power. If it happens often, check the power supply, overheating and drivers.')],
  'kernel-general:12': [t('Windows started'), t('The operating system started; the details give the exact time.')],
  'kernel-general:13': [t('Windows shut down'), t('The operating system shut down.')],
  'kernel-general:1': [t('The system time changed'), t('The clock was changed: by you, by Windows setting it from a time server, or by a program.')],
  'user32:1074': [t('Shutdown or restart requested'), t('A person or a program asked Windows to shut down or restart. The details say which program and why, Windows Update for example.'), ['param5', 'param1']],
  'service-control-manager:7000': [t("A service didn't start"), t('A service failed to start. The details name it and give the error.'), ['param1']],
  'service-control-manager:7001': [t("A service didn't start"), t("A service couldn't start because another service it depends on didn't."), ['param1']],
  'service-control-manager:7009': [t('A service took too long to start'), t('Windows waited for a service to start and gave up after the timeout.'), ['param2']],
  'service-control-manager:7011': [t("A service didn't answer in time"), t('A service took too long to respond to a request. Harmless once in a while.'), ['param2']],
  'service-control-manager:7023': [t('A service stopped with an error'), t('A service ended and reported an error.'), ['param1']],
  'service-control-manager:7024': [t('A service stopped with an error'), t('A service ended with an error of its own.'), ['param1']],
  'service-control-manager:7031': [t('A service ended unexpectedly'), t('A service crashed. Windows may start it again, as its recovery settings say.'), ['param1']],
  'service-control-manager:7034': [t('A service ended unexpectedly'), t('A service crashed. The details say how many times it has happened.'), ['param1']],
  'service-control-manager:7036': [t('A service started or stopped'), t('A service changed state, to running or stopped. Thousands of these are normal.'), ['param1', 'param2']],
  'service-control-manager:7040': [t("A service's start type changed"), t('How a service starts (automatically, manually or not at all) was changed, often by an update or an installer.'), ['param1']],
  'service-control-manager:7045': [t('A service was installed'), t("A new service was installed. Programs and drivers do this when they are installed; if you don't recognize it, look into it."), ['ServiceName']],
  'application-error:1000': [t('A program crashed'), t('A program stopped working and was closed. The details name the program and the module where it failed.'), [0, 3]],
  'application-hang:1002': [t('A program stopped responding'), t('A program stopped responding and was closed.'), [0]],
  'windows-error-reporting:1001': [t('Problem report'), t('Windows Error Reporting gathered information about a crash or another problem; it follows the event that caused it.'), [5, 2]],
  'dns-client:1014': [t("A name couldn't be found"), t("A website or computer name couldn't be looked up in time. Once in a while it is harmless; often, it can mean a network or DNS problem."), ['QueryName']],
  'distributedcom:10016': [t('A component was refused a permission'), t("A Windows component asked for a permission its settings don't give it. Very common and usually harmless.")],
  'winlogon:7001': [t('A user signed in'), t('Recorded by Windows when a user signs in.')],
  'winlogon:7002': [t('A user signed out'), t('Recorded by Windows when a user signs out.')],
  'disk:7': [t('A bad block on a disk'), t("A disk has a damaged area. Back up your files and check the disk's health.")],
  'disk:11': [t('Disk controller error'), t('A disk, its cable or its controller reported an error. Check the connections and back up your files.')],
  'disk:51': [t('An error while paging'), t('An error happened while Windows read from or wrote to a disk. It can be a failing disk or a loose cable.')],
  'disk:153': [t('A disk operation was retried'), t("A disk didn't answer in time and Windows tried again. A few are harmless; many can mean a failing disk.")],
  'ntfs:55': [t('The file system is damaged'), t('NTFS found damage on a drive. Run a disk check (chkdsk) on it.')],
  'ntfs:98': [t('A drive was checked'), t("Windows checked a drive's file system when it connected it; the details say whether it is healthy.")],
  'whea-logger:1': [t('A serious hardware error'), t('The processor, the memory or another part of the PC reported a serious error.')],
  'whea-logger:17': [t('A corrected PCI Express error'), t('A device on the PCI Express bus had an error that was corrected. Often harmless; many can point to a driver or a device.')],
  'whea-logger:18': [t('A fatal processor error'), t("The processor reported an error it couldn't correct, often behind a blue screen. Overheating, overclocking or a faulty part can cause it.")],
  'whea-logger:19': [t('A corrected processor error'), t('The processor corrected an error by itself.')],
  'whea-logger:47': [t('A corrected memory error'), t('The memory corrected an error by itself. Many of them can point to a failing memory module.')],
  'kernel-boot:27': [t('How Windows started'), t('The boot type: 0 is a full start, 1 fast startup, 2 resuming from hibernation.'), ['BootType']],
  'time-service:35': [t('Syncing the clock'), t('The time service is setting the clock from a time source.'), [0]],
  'time-service:37': [t('Receiving the time'), t('The time service is now getting the time from a source.'), [0]],
  'time-service:134': [t('No time server found'), t("The time service couldn't reach a time server. The clock may drift until it can."), [0]],
  'windowsupdateclient:19': [t('An update was installed'), t('Windows Update installed an update.'), ['updateTitle']],
  'windowsupdateclient:20': [t("An update couldn't be installed"), t("Windows Update couldn't install an update. It usually tries again later."), ['updateTitle']],
  'windowsupdateclient:43': [t('An update started installing'), t('Windows Update started installing an update.'), ['updateTitle']],
  'windowsupdateclient:44': [t('An update started downloading'), t('Windows Update started downloading an update.'), ['updateTitle']],
  'msiinstaller:1033': [t('A program was installed'), t('Windows Installer installed a program; the details give its name and whether it worked.'), [0]],
  'msiinstaller:1034': [t('A program was removed'), t('Windows Installer removed a program.'), [0]],
  'msiinstaller:11707': [t('Installed successfully'), t('A program was installed successfully.'), [0]],
  'msiinstaller:11724': [t('Removed successfully'), t('A program was removed successfully.'), [0]],
  'windows-defender:1116': [t('Malware found'), t('Microsoft Defender found malware or other potentially unwanted software.'), ['Threat Name']],
  'windows-defender:1117': [t('Malware dealt with'), t('Microsoft Defender acted on malware: it removed it or put it in quarantine.'), ['Threat Name']],
  'windows-defender:5001': [t('Real-time protection turned off'), t("Microsoft Defender's real-time protection was turned off. Turn it back on unless you did it on purpose.")],
}));
const noteOf = e => notes()[`${provKey(e.prov)}:${e.id}`] || null;
const pick = (e, k) => typeof k === 'number' ? (e.data.filter(([n]) => !n)[k] || e.data[k] || [])[1] : (e.data.find(([n]) => n === k) || [])[1];
const LOGON = () => ({ 2: t('At the keyboard'), 3: t('Over the network'), 4: t('A scheduled task'), 5: t('A service'), 7: t('Unlocking the screen'), 8: t('Network, password in clear text'), 9: t('With other credentials'), 10: t('Remote Desktop'), 11: t('Saved credentials') });
const STATUS = () => ({ '0xc000006a': t('Wrong password'), '0xc0000064': t('The account does not exist'), '0xc0000072': t('The account is disabled'), '0xc0000234': t('The account is locked out'), '0xc0000071': t('The password has expired'), '0xc000006f': t('Outside the allowed hours'), '0xc0000193': t('The account has expired'), '0xc0000224': t('The password must be changed') });
const SIDS = () => ({ 'S-1-5-18': t('Local System'), 'S-1-5-19': t('Local Service'), 'S-1-5-20': t('Network Service'), 'S-1-5-32-544': t('Administrators'), 'S-1-5-32-545': t('Users') });
const CATS = () => ({ 12544: t('Logon'), 12545: t('Logoff'), 12546: t('Account lockout'), 12548: t('Special logon'), 12554: t('Other logon events'), 13312: t('Process creation'), 13313: t('Process termination'), 13824: t('User account management'), 13826: t('Security group management'), 13568: t('Audit policy change') });
/* a value with what it means, where it says it in a code */
function dataText(k, v) {
  const s = String(v ?? '');
  if (k === 'LogonType' && LOGON()[s]) return `${s} · ${LOGON()[s]}`;
  if ((k === 'Status' || k === 'SubStatus' || k === 'FailureReason') && STATUS()[s.toLowerCase()]) return `${s} · ${STATUS()[s.toLowerCase()]}`;
  if (/^S-1-[\d-]+$/.test(s) && SIDS()[s]) return `${s} · ${SIDS()[s]}`;
  return s;
}
/* an event's one line (kept, and made again in another language) */
function summary(e) {
  if (e.sum != null && e.sumL === loc()) return e.sum;
  e.sumL = loc();
  const n = noteOf(e), vals = n && n[2] ? n[2].map(k => { const v = pick(e, k); return k === 'LogonType' && LOGON()[v] ? LOGON()[v] : v; }).filter(v => v && v !== '-') : [];
  const first = e.msg ? e.msg.split('\n')[0] : '';
  e.sum = n ? [n[0], ...vals].join(' · ') : first || e.data.filter(([, v]) => v && v !== '-').slice(0, 3).map(([k, v]) => k ? `${k}: ${v}` : v).join(' · ');
  e.sum = e.sum.replace(/\s+/g, ' ').trim();
  if (e.sum.length > 300) e.sum = `${e.sum.slice(0, 300)}…`;
  return e.sum;
}

/* ---------- on the sheet ---------- */
const PAGE = 300;
const LV = [['c', 'Critical'], ['e', 'Error'], ['w', 'Warning'], ['i', 'Information'], ['v', 'Verbose'], ['as', 'Audit success'], ['af', 'Audit failure']];
const lvName = k => [t('Critical'), t('Error'), t('Warning'), t('Information'), t('Verbose'), t('Audit success'), t('Audit failure')][k];
const fold = s => String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const loc = () => (R.i18n ? R.i18n.locale : 'en-US');
const ICON = n => (R.ic ? R.ic(n) : '');
const shortProv = p => String(p || '').replace(/^Microsoft-Windows-/i, '') || '—';
let FMT = null;
const fmt = () => { if (!FMT || FMT.loc !== loc()) { FMT = { loc: loc(), row: new Intl.DateTimeFormat(loc(), { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }),
    tm: new Intl.DateTimeFormat(loc(), { hour: '2-digit', minute: '2-digit', second: '2-digit' }), day: new Intl.DateTimeFormat(loc(), { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }), full: new Intl.DateTimeFormat(loc(), { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' }) }; } return FMT; };
const when = e => (Number.isNaN(e.t) ? '—' : fmt().row.format(e.t));
const dayKey = ms => { if (Number.isNaN(ms)) return 'x'; const d = new Date(ms); return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`; };
/* "4624, 4625, 7000-7045": the IDs a filter asks for */
const idsOf = s => String(s || '').split(/[\s,;]+/).map(x => /^(\d+)(?:-(\d+))?$/.exec(x)).filter(Boolean).map(m => [+m[1], m[2] ? +m[2] : +m[1]]);
const hay = e => (e.hay && e.hayL === loc() ? e.hay : (e.hayL = loc(), e.hay = fold([e.prov, e.id, e.task, e.pc, e.uid, e.ch, e.msg, summary(e), ...e.data.map(([k, v]) => `${k} ${v}`)].join(' '))));

/* the events in the order shown (newest first, unless asked otherwise), then the filters */
/* while the log is read in the background the list grows: only the new events are sorted, then merged into the order
   already made (the same order as sorting them all again, four times a second, which a log of a million took seconds
   for). Ties keep the file's order, as the sort did */
function sorted(V) {
  const ev = V.events, n = ev.length, o = V.order;
  if (o && o.n === n) return o.list;
  const cmp = (a, b) => (ev[b].t || 0) - (ev[a].t || 0) || (+ev[b].rid || 0) - (+ev[a].rid || 0);
  const from = o && o.n < n ? o.n : 0, add = new Array(n - from);
  for (let i = from; i < n; i++) add[i - from] = i;
  add.sort(cmp);
  let list = add;
  if (from) {
    const old = o.list; list = new Array(n);
    let i = 0, j = 0, k = 0;
    while (i < old.length && j < add.length) list[k++] = cmp(old[i], add[j]) <= 0 ? old[i++] : add[j++];
    while (i < old.length) list[k++] = old[i++];
    while (j < add.length) list[k++] = add[j++];
  }
  V.order = { n, list };
  return list;
}
function filtered(V, ui) {
  const q = fold(ui.q.trim()), ids = idsOf(ui.id), ev = V.events;
  let list = sorted(V).filter(i => { const e = ev[i]; return ui.lv[e.k] && (!ui.src || e.prov === ui.src) && (!ids.length || ids.some(([a, b]) => e.id >= a && e.id <= b)) && (!q || hay(e).includes(q)); });
  if (ui.asc) list = list.slice().reverse();
  return list;
}
function statsOf(V) {
  const n = V.events.length, err = V.counts[0] + V.counts[1], ch = [...V.chans];
  const log = ch.length === 1 ? ch[0] : ch.length ? t('Several logs') : '—';
  return [[R.num(n), n === 1 ? t('event') : t('events')], [R.num(err), err === 1 ? t('error') : t('errors'), err === 1 ? t('{n} error or critical event', { n: 1 }) : t('{n} errors or critical events', { n: R.num(err) })], [log, t('log'), log]];
}
function render(d, ctx) {
  const V = d.view, ui = d.ui || (d.ui = { q: '', lv: [1, 1, 1, 1, 1, 1, 1], src: '', id: '', sel: null, asc: false, shown: PAGE, toc: [] });
  ctx.body.className = 'pages';
  ctx.body.innerHTML = `<div class="pg md-body wide evtx-pg${ui.sel != null ? ' has-sel' : ''}">
    <header class="ev-head">
      <div class="ev-bar">
        <label class="lg-q ev-q">${ICON('search')}<input type="search" placeholder="${t('Search the events')}" value="${esc(ui.q)}" spellcheck="false" aria-label="${t('Search the events')}"></label>
        <select class="wsel ev-src" aria-label="${t('Source')}" title="${t('Source')}"></select>
        <label class="lg-q ev-idq"><span>ID</span><input type="text" inputmode="numeric" placeholder="4624, 7000-7045" value="${esc(ui.id)}" spellcheck="false" aria-label="${t('Event IDs, separated by commas')}" title="${t('Event IDs, separated by commas')}"></label>
        <span class="ev-count" aria-live="polite"></span><span class="sb-sp"></span>
        <button class="btn sec sm" data-evcsv title="${t('Save the events shown as a CSV file')}">${ICON('down')}${t('Export as CSV')}</button>
      </div>
      <div class="ev-lvs" role="group" aria-label="${t('Levels')}"></div>
      <div class="ev-notes"></div>
    </header>
    <div class="ev-body">
      <div class="ev-list">
        <table class="ev-tbl" role="grid" aria-readonly="true" aria-label="${esc(d.name)}"><thead><tr><th class="ev-t" data-evsort aria-sort="${ui.asc ? 'ascending' : 'descending'}" tabindex="0" title="${t('Change the order')}">${t('Date and time')}${ICON('up', 'so')}</th><th class="ev-l">${t('Level')}</th><th class="ev-s">${t('Source')}</th><th class="ev-id">ID</th><th class="ev-m">${t('What happened')}</th></tr></thead><tbody></tbody></table>
        <div class="ev-more"></div>
      </div>
      <aside class="ev-detail" aria-label="${t('Event details')}"${ui.sel == null ? ' hidden' : ''}></aside>
    </div>
  </div>`;
  const root = ctx.body.querySelector('.evtx-pg'), tbody = root.querySelector('tbody'), more = root.querySelector('.ev-more'), aside = root.querySelector('.ev-detail');
  let list = [], io = null;
  const head = () => {
    root.querySelector('.ev-lvs').innerHTML = LV.map(([k], i) => V.counts[i] ? `<button class="lg-f ev-f ev-${k}${ui.lv[i] ? ' on' : ''}" data-evlv="${i}" aria-pressed="${!!ui.lv[i]}"><i></i>${lvName(i)}<em>${R.num(V.counts[i])}</em></button>` : '').join('');
    const sel = root.querySelector('.ev-src'), provs = [...V.provs].sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0])));
    const opts = `<option value="">${t('All sources')}</option>${provs.map(([p, n]) => `<option value="${esc(p)}"${p === ui.src ? ' selected' : ''}>${esc(shortProv(p))} (${R.num(n)})</option>`).join('')}`;
    if (sel.dataset.n !== String(provs.length) || sel.dataset.v !== ui.src) { sel.innerHTML = opts; sel.dataset.n = provs.length; sel.dataset.v = ui.src; }
    const notesBox = root.querySelector('.ev-notes'), pct = V.total ? Math.round(V.done / V.total * 100) : 100, msgs = [];
    if (!V.finished) msgs.push(`<div class="ev-prog" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}" aria-label="${t('Reading the log')}"><span>${t('Reading the log… {pct} %', { pct })}</span><i><b style="width:${pct}%"></b></i></div>`);
    if (V.damaged) msgs.push(`<p class="ev-note">${ICON('shield')}<span>${V.damaged === 1 ? t('A damaged part of the file was skipped.') : t('{n} damaged parts of the file were skipped.', { n: R.num(V.damaged) })}</span></p>`);
    if (V.bad) msgs.push(`<p class="ev-note">${ICON('shield')}<span>${V.bad === 1 ? t("An event couldn't be read and was skipped.") : t("{n} events couldn't be read and were skipped.", { n: R.num(V.bad) })}</span></p>`);
    if (V.truncated) msgs.push(`<p class="ev-note">${ICON('shield')}<span>${t('The file ends early: it may have been cut off while it was copied.')}</span></p>`);
    notesBox.innerHTML = msgs.join('');
  };
  const rowHtml = (i, day) => {
    const e = V.events[i], k = LV[e.k][0];
    return `${day}<tr class="ev-r ev-${k}${ui.sel === i ? ' on' : ''}" data-ev="${i}" tabindex="-1" aria-selected="${ui.sel === i}"><td class="ev-t" title="${esc(when(e))}">${Number.isNaN(e.t) ? '—' : esc(fmt().tm.format(e.t))}</td><td class="ev-l"><i></i>${lvName(e.k)}</td><td class="ev-s" title="${esc(e.prov)}">${esc(shortProv(e.prov))}</td><td class="ev-id">${e.id}</td><td class="ev-m">${esc(summary(e))}</td></tr>`;
  };
  let lastDay = '';
  const dayRow = i => { const e = V.events[i], k = dayKey(e.t); if (k === lastDay) return ''; lastDay = k; const label = Number.isNaN(e.t) ? t('No date') : fmt().day.format(e.t); ui.toc.push({ lv: 1, text: label, id: `ev-d-${k}` }); return `<tr class="ev-day" id="ev-d-${k}"><th colspan="5">${esc(label)}</th></tr>`; };
  const rows = (from, to) => { let h = ''; for (let j = from; j < to; j++) h += rowHtml(list[j], dayRow(list[j])); return h; };
  const moreBox = () => {
    if (io) { io.disconnect(); io = null; }
    const left = list.length - ui.shown;
    more.innerHTML = left > 0 ? `<button class="btn ghost sm" data-evmore>${t('Show {n} more', { n: R.num(Math.min(PAGE, left)) })}</button><small>${t('{n} of {total}', { n: R.num(Math.min(ui.shown, list.length)), total: R.num(list.length) })}</small>` : '';
    const b = more.querySelector('[data-evmore]');
    if (b && typeof IntersectionObserver === 'function') { io = new IntersectionObserver(en => { if (en.some(x => x.isIntersecting)) grow(); }, { rootMargin: '400px' }); io.observe(b); }
  };
  const paint = (keep) => {
    const f = document.activeElement, fi = f && f.closest && f.closest('[data-ev]') && root.contains(f) ? f.dataset.ev : null;
    list = filtered(V, ui);
    if (!keep) ui.shown = PAGE;
    lastDay = ''; ui.toc = [];
    tbody.innerHTML = rows(0, Math.min(ui.shown, list.length)) || `<tr class="ev-none"><td colspan="5"><div class="es es-sm"><b>${t('No events')}</b><p>${V.events.length ? t('No event matches the filters.') : V.finished ? t('This log has no events.') : t('Reading the log…')}</p></div></td></tr>`;
    const first = (fi != null && tbody.querySelector(`[data-ev="${fi}"]`)) || tbody.querySelector(`[data-ev="${ui.sel}"]`) || tbody.querySelector('[data-ev]');
    if (first) first.tabIndex = 0;
    if (fi != null && first && first.dataset.ev === fi) first.focus({ preventScroll: true });
    root.querySelector('.ev-count').textContent = list.length === V.events.length ? '' : (list.length === 1 ? t('{n} event', { n: 1 }) : t('{n} events', { n: R.num(list.length) }));
    moreBox();
    ctx.refind();
  };
  const grow = () => {
    const from = Math.min(ui.shown, list.length); if (from >= list.length) return;
    ui.shown += PAGE; const to = Math.min(ui.shown, list.length);
    tbody.insertAdjacentHTML('beforeend', rows(from, to));
    moreBox(); ctx.meta({ toc: ui.toc.slice(0, 200) }); ctx.refind();
  };
  const detail = () => {
    const e = ui.sel != null ? V.events[ui.sel] : null;
    root.classList.toggle('has-sel', !!e); aside.hidden = !e;
    if (!e) { aside.innerHTML = ''; return; }
    const n = noteOf(e), cat = e.prov && provKey(e.prov) === 'security' && CATS()[e.task];
    let kw = e.kw; if (e.k === 5 || e.k === 6) kw = `${e.kw} · ${lvName(e.k)}`;
    const row = (label, v, mono) => v ? `<div class="ev-kv"><small>${esc(label)}</small><span${mono ? ' class="mono"' : ''}>${esc(v)}</span></div>` : '';
    const full = Number.isNaN(e.t) ? '—' : `${fmt().full.format(e.t)}`;
    aside.innerHTML = `<div class="ev-dh"><span class="ev-badge ev-${LV[e.k][0]}"><i></i>${lvName(e.k)}</span><button class="tb" data-evclose title="${t('Close (Esc)')}" aria-label="${t('Close')}">${ICON('x')}</button></div>
      <h3>${esc(n ? n[0] : t('Event {id}', { id: e.id }))}</h3><p class="ev-sub">${esc(e.prov || '—')} · ${t('Event {id}', { id: e.id })}</p>
      ${n ? `<p class="ev-explain">${ICON('sparkle')}<span>${esc(n[1])}</span></p>` : ''}
      ${e.msg ? `<p class="ev-msg">${esc(e.msg).replace(/\n/g, '<br>')}</p>` : ''}
      <div class="ev-kvs">${row(t('Date and time'), full)}${row('UTC', e.iso, true)}${row(t('Log'), e.ch)}${row(t('Computer'), e.pc)}${row(t('User'), e.uid ? dataText('', e.uid) : '', true)}${row(t('Task category'), cat ? `${cat} (${e.task})` : e.task && e.task !== '0' ? e.task : '')}${row(t('Opcode'), e.op && e.op !== '0' ? e.op : '')}${row(t('Keywords'), kw, true)}${row(t('Record'), e.rid)}${row(t('Process and thread'), e.pid ? `${e.pid} · ${e.tid}` : '', true)}${row('Qualifiers', e.q, true)}${row(t('Version'), e.ver && e.ver !== '0' ? e.ver : '')}</div>
      ${e.data.length ? `<h4>${t('Details')}</h4><dl class="ev-data">${e.data.map(([k, v], i) => `<dt>${esc(k || t('Value {n}', { n: i + 1 }))}</dt><dd>${esc(dataText(k, v)) || '<span class="ev-empty">—</span>'}</dd>`).join('')}</dl>` : ''}
      <p class="ev-honest">${t('The full message of an event is written by the program that logged it and is not stored in the file; these are the values it recorded.')}</p>
      <div class="ev-acts"><button class="btn ghost sm" data-evcopy>${ICON('copy')}${t('Copy the details')}</button></div>`;
  };
  const select = (i, focusRow) => {
    ui.sel = ui.sel === i ? null : i;
    R.sound && R.sound(ui.sel == null ? 'panel_close' : 'panel_open');
    tbody.querySelectorAll('.ev-r.on').forEach(r => { r.classList.remove('on'); r.setAttribute('aria-selected', 'false'); });
    const r = tbody.querySelector(`[data-ev="${i}"]`);
    if (r && ui.sel === i) { r.classList.add('on'); r.setAttribute('aria-selected', 'true'); }
    detail();
    if (focusRow && r) r.focus({ preventScroll: true });
  };
  const close = () => { if (ui.sel == null) return; const was = ui.sel; ui.sel = null; R.sound && R.sound('panel_close'); tbody.querySelectorAll('.ev-r.on').forEach(r => { r.classList.remove('on'); r.setAttribute('aria-selected', 'false'); }); detail(); const r = tbody.querySelector(`[data-ev="${was}"]`); if (r) r.focus({ preventScroll: true }); };
  const copyText = () => {
    const e = V.events[ui.sel]; if (!e) return '';
    const n = noteOf(e);
    return [`${n ? n[0] : t('Event {id}', { id: e.id })}`, `${t('Date and time')}: ${e.iso}`, `${t('Level')}: ${lvName(e.k)}`, `${t('Source')}: ${e.prov}`, `ID: ${e.id}`, e.ch && `${t('Log')}: ${e.ch}`, e.pc && `${t('Computer')}: ${e.pc}`, e.uid && `${t('User')}: ${e.uid}`, ...e.data.map(([k, v], i) => `${k || t('Value {n}', { n: i + 1 })}: ${v}`)].filter(Boolean).join('\r\n');
  };
  head(); paint(true); detail();
  /* the background reading: the header and the rows again, four times a second at most, while this log is on screen */
  let pend = 0;
  V.notify = () => {
    if (pend || typeof setTimeout !== 'function') return;
    pend = setTimeout(() => { pend = 0; if (!root.isConnected || d.view !== V) return; head(); paint(true); ctx.meta({ stats: statsOf(V), toc: ui.toc.slice(0, 200) }); }, 250);
  };
  let qt = 0;
  const q = root.querySelector('.ev-q input'), idq = root.querySelector('.ev-idq input');
  /* the two boxes share one timer: each reads both, so typing in one right after the other loses neither */
  const typed = wait => { clearTimeout(qt); qt = setTimeout(() => { if (!root.isConnected) return; ui.q = q.value; ui.id = idq.value; paint(); ctx.meta({ toc: ui.toc.slice(0, 200) }); ctx.top(); }, wait); };
  q.addEventListener('input', () => typed(120));
  idq.addEventListener('input', () => typed(160));
  root.querySelector('.ev-src').addEventListener('change', e => { ui.src = e.target.value; e.target.dataset.v = ui.src; R.sound && R.sound('tab_switch'); paint(); ctx.meta({ toc: ui.toc.slice(0, 200) }); ctx.top(); });
  const sortBy = () => { ui.asc = !ui.asc; R.sound && R.sound('tab_switch'); const th = root.querySelector('[data-evsort]'); th.setAttribute('aria-sort', ui.asc ? 'ascending' : 'descending'); th.classList.toggle('asc', ui.asc); paint(); ctx.meta({ toc: ui.toc.slice(0, 200) }); };
  root.querySelector('[data-evsort]').classList.toggle('asc', ui.asc);
  root.addEventListener('click', e => {
    const f = e.target.closest('[data-evlv]');
    if (f) { const i = +f.dataset.evlv; ui.lv[i] = ui.lv[i] ? 0 : 1; R.sound && R.sound(ui.lv[i] ? 'toggle_on' : 'toggle_off'); f.classList.toggle('on', !!ui.lv[i]); f.setAttribute('aria-pressed', !!ui.lv[i]); paint(); ctx.meta({ toc: ui.toc.slice(0, 200) }); return; }
    const r = e.target.closest('[data-ev]'); if (r) { tbody.querySelectorAll('[data-ev]').forEach(x => { x.tabIndex = -1; }); r.tabIndex = 0; select(+r.dataset.ev, true); return; }
    if (e.target.closest('[data-evsort]')) { sortBy(); return; }
    if (e.target.closest('[data-evclose]')) { close(); return; }
    if (e.target.closest('[data-evmore]')) { grow(); return; }
    if (e.target.closest('[data-evcopy]')) { const s = copyText(); if (s && navigator.clipboard) navigator.clipboard.writeText(s).then(() => { R.toast ? R.toast(t('Copied to the clipboard'), { sound: 'copy' }) : 0; }, () => {}); return; }
    if (e.target.closest('[data-evcsv]')) { const rowsOut = list.map(i => V.events[i]); ctx.save(new TextEncoder().encode(toCsv(rowsOut)), `${String(d.name).replace(/\.[^.]+$/, '')}.csv`, { name: 'CSV', extensions: ['csv'] }, 'text/csv'); }
  });
  root.addEventListener('keydown', e => {
    if (e.key === 'Escape' && ui.sel != null) { e.preventDefault(); e.stopPropagation(); close(); return; }
    if (e.target.matches && e.target.matches('[data-evsort]') && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); sortBy(); return; }
    const r = e.target.closest && e.target.closest('[data-ev]'); if (!r || e.ctrlKey || e.altKey || e.metaKey) return;   /* Ctrl+Home and the like are the app's */
    const all = [...tbody.querySelectorAll('[data-ev]')], i = all.indexOf(r);
    let to = null;
    if (e.key === 'ArrowDown') to = all[i + 1]; else if (e.key === 'ArrowUp') to = all[i - 1];
    else if (e.key === 'Home') to = all[0]; else if (e.key === 'End') to = all[all.length - 1];
    else if (e.key === 'PageDown') to = all[Math.min(all.length - 1, i + 15)]; else if (e.key === 'PageUp') to = all[Math.max(0, i - 15)];
    else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); select(+r.dataset.ev, true); return; }
    if (!to) { if (e.key === 'ArrowDown' && i === all.length - 1) grow(); return; }
    e.preventDefault(); r.tabIndex = -1; to.tabIndex = 0; to.focus(); R.sound && R.sound('focus_move');
    if (ui.sel != null && ui.sel !== +to.dataset.ev) { ui.sel = null; select(+to.dataset.ev, false); }
  });
  return { stats: statsOf(V), toc: ui.toc.slice(0, 200) };
}
const csvCell = v => R.csvCell(v);
function toCsv(list) {
  const head = [t('Date and time'), t('Level'), t('Source'), 'ID', t('What happened'), t('Log'), t('Computer'), t('User'), t('Record'), t('Details')];
  const rows = list.map(e => [e.iso, lvName(e.k), e.prov, e.id, summary(e), e.ch, e.pc, e.uid, e.rid, e.data.map(([k, v]) => k ? `${k}=${v}` : v).join('; ')]);
  return '\uFEFF' + [head, ...rows].map(r => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

/* ---------- the preview's sample: a real .evtx, written here ---------- */
function crc32(u8, from, to) {
  let c = ~0;
  for (let i = from; i < to; i++) { c ^= u8[i]; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xEDB88320 & -(c & 1)); }
  return ~c >>> 0;
}
/* a chunk being written: names and templates kept by offset, as Windows does */
function chunkWriter() {
  const b = new Uint8Array(CHUNK), dv = new DataView(b.buffer);
  const W = { b, dv, p: 0x200, names: new Map(), tpls: new Map(), first: 0, last: 0, lastOff: 0, count: 0 };
  W.u8 = v => { dv.setUint8(W.p, v); W.p += 1; };
  W.u16 = v => { dv.setUint16(W.p, v, true); W.p += 2; };
  W.u32 = v => { dv.setUint32(W.p, v >>> 0, true); W.p += 4; };
  W.u64 = v => { dv.setBigUint64(W.p, BigInt(v), true); W.p += 8; };
  W.str = s => { for (let i = 0; i < s.length; i++) W.u16(s.charCodeAt(i)); };
  W.name = s => {
    if (W.names.has(s)) { W.u32(W.names.get(s)); return; }
    const off = W.p + 4; W.u32(off); W.names.set(s, off);
    let h = 0; for (let i = 0; i < s.length; i++) h = (h * 65599 + s.charCodeAt(i)) >>> 0;
    W.u32(0); W.u16(h & 0xffff); W.u16(s.length); W.str(s); W.u16(0);
  };
  return W;
}
/* a node: [name, [[attr, part]...], [children...]]; a part is a string or { s: index, o: optional, ty } */
function writeNode(W, n) {
  if (typeof n === 'string') { W.u8(0x05); W.u8(0x01); W.u16(n.length); W.str(n); return; }
  if (n.s !== undefined) { W.u8(n.o ? 0x0e : 0x0d); W.u16(n.s); W.u8(n.ty); return; }
  const [nm, attrs, kids] = n;
  W.u8(attrs.length ? 0x41 : 0x01); W.u16(0xffff);
  const sizeAt = W.p; W.u32(0); W.name(nm);
  let listAt = 0; if (attrs.length) { listAt = W.p; W.u32(0); }
  attrs.forEach(([an, part], i) => { W.u8(i < attrs.length - 1 ? 0x46 : 0x06); W.name(an); writeNode(W, part); });
  if (listAt) W.dv.setUint32(listAt, W.p - listAt - 4, true);
  if (!kids.length) W.u8(0x03); else { W.u8(0x02); kids.forEach(k => writeNode(W, k)); W.u8(0x04); }
  W.dv.setUint32(sizeAt, W.p - sizeAt - 4, true);
}
const S = (s, ty, o) => ({ s, ty, o: !!o });
/* the event's template: System with the provider, channel and computer written in it; EventData's names, or UserData
   as nested binary XML */
function eventTemplate(prov, ch, names, user) {
  const sys = ['System', [], [
    ['Provider', [['Name', prov]], []],
    ['EventID', [['Qualifiers', S(1, 0x06, true)]], [S(2, 0x06)]],
    ['Version', [], [S(3, 0x04)]], ['Level', [], [S(4, 0x04)]], ['Task', [], [S(5, 0x06)]], ['Opcode', [], [S(6, 0x04)]], ['Keywords', [], [S(7, 0x15)]],
    ['TimeCreated', [['SystemTime', S(8, 0x11)]], []], ['EventRecordID', [], [S(9, 0x0a)]],
    ['Execution', [['ProcessID', S(10, 0x08)], ['ThreadID', S(11, 0x08)]], []],
    ['Channel', [], [ch]], ['Computer', [], ['ORION-PC']], ['Security', [['UserID', S(12, 0x13, true)]], []]]];
  const body = user ? ['UserData', [], [S(13, 0x21)]] : ['EventData', [], names.map((n, i) => ['Data', n ? [['Name', n]] : [], [S(13 + i, 0x01, true)]])];
  return ['Event', [['xmlns', 'http://schemas.microsoft.com/win/2004/08/events/event']], [sys, body]];
}
const sidBytes = s => { const p = s.split('-').slice(1).map(Number), out = [p[0], p.length - 2, 0, 0, 0, 0, 0, p[1]]; for (const x of p.slice(2)) out.push(x & 255, x >>> 8 & 255, x >>> 16 & 255, x >>> 24 & 255); return out; };
function writeRecord(W, ev, rid, ms) {
  const start = W.p, ft = (BigInt(ms) + 11644473600000n) * 10000n;
  W.u32(0x2a2a); W.u32(0); W.u64(rid); W.u64(ft);
  W.u8(0x0f); W.u8(1); W.u8(1); W.u8(0);
  const key = `${ev.prov}|${ev.ch}|${(ev.names || []).join(',')}|${ev.user ? 'u' : ''}`;
  W.u8(0x0c); W.u8(1); W.u32(W.tpls.size + 1);
  if (W.tpls.has(key)) W.u32(W.tpls.get(key));
  else {
    const off = W.p + 4; W.u32(off); W.tpls.set(key, off);
    W.u32(0); for (let i = 0; i < 16; i++) W.u8((i * 37 + key.length) & 255);
    const sizeAt = W.p; W.u32(0);
    W.u8(0x0f); W.u8(1); W.u8(1); W.u8(0);
    writeNode(W, eventTemplate(ev.prov, ev.ch, ev.names || [], ev.user));
    W.u8(0x00);
    W.dv.setUint32(sizeAt, W.p - sizeAt - 4, true);
  }
  /* the values: [type, writer] in the template's order */
  const vals = [
    [0, null], [ev.q != null ? 0x06 : 0, ev.q != null ? () => W.u16(ev.q) : null], [0x06, () => W.u16(ev.id)], [0x04, () => W.u8(0)], [0x04, () => W.u8(ev.lv)],
    [0x06, () => W.u16(ev.task || 0)], [0x04, () => W.u8(0)], [0x15, () => W.u64(ev.kw || 0x8000000000000000n)], [0x11, () => W.u64(ft)], [0x0a, () => W.u64(rid)],
    [0x08, () => W.u32(ev.pid || 4)], [0x08, () => W.u32(ev.tid || 8)], [ev.sid ? 0x13 : 0, ev.sid ? () => sidBytes(ev.sid).forEach(W.u8) : null],
  ];
  if (ev.user) vals.push([0x21, () => { W.u8(0x0f); W.u8(1); W.u8(1); W.u8(0); writeNode(W, ev.user); W.u8(0x00); }]);
  else (ev.data || []).forEach(v => vals.push([0x01, () => W.str(String(v))]));
  W.u32(vals.length);
  const descAt = W.p; vals.forEach(([ty]) => { W.u16(0); W.u8(ty); W.u8(0); });
  vals.forEach(([ty, w], i) => { const a = W.p; if (ty && w) w(); W.dv.setUint16(descAt + i * 4, W.p - a, true); });
  W.u8(0x00);
  while ((W.p - start + 4) % 8) W.u8(0);
  const size = W.p - start + 4; W.u32(size); W.dv.setUint32(start + 4, size, true);
}
function finishChunk(W, firstId, lastId, lastOff) {
  const b = W.b, dv = W.dv;
  b.set([...'ElfChnk\0'].map(c => c.charCodeAt(0)), 0);
  dv.setBigUint64(8, BigInt(firstId), true); dv.setBigUint64(16, BigInt(lastId), true);
  dv.setBigUint64(24, BigInt(firstId), true); dv.setBigUint64(32, BigInt(lastId), true);
  dv.setUint32(40, 128, true); dv.setUint32(44, lastOff, true); dv.setUint32(48, W.p, true);
  dv.setUint32(52, crc32(b, 0x200, W.p), true);
  const hc = new Uint8Array(504); hc.set(b.subarray(0, 120), 0); hc.set(b.subarray(128, 512), 120);
  dv.setUint32(124, crc32(hc, 0, 504), true);
  return b;
}
function sample() {
  const day = 864e5, base = Math.floor(Date.now() / day) * day - 2 * day + 8 * 36e5, m = n => base + n * 6e4;
  const SEC = 'Microsoft-Windows-Security-Auditing', SCM = 'Service Control Manager', LOGON = ['SubjectUserSid', 'SubjectUserName', 'SubjectDomainName', 'TargetUserName', 'TargetDomainName', 'LogonType', 'IpAddress', 'WorkstationName'];
  const AUOK = 0x8020000000000000n, AUFAIL = 0x8010000000000000n, CLASSIC = 0x80000000000000n;
  const E = [
    { t: m(0), prov: 'EventLog', ch: 'System', id: 6005, q: 32768, lv: 4, kw: CLASSIC, data: [] },
    { t: m(0), prov: 'EventLog', ch: 'System', id: 6009, q: 32768, lv: 4, kw: CLASSIC, names: ['', '', '', '', ''], data: ['10.00.', '26100', 'Multiprocessor Free', '0', ''] },
    { t: m(0), prov: 'Microsoft-Windows-Kernel-General', ch: 'System', id: 12, lv: 4, task: 1, names: ['MajorVersion', 'MinorVersion', 'BuildVersion', 'StartTime'], data: ['10', '0', '26100', new Date(m(0)).toISOString()] },
    { t: m(1), prov: 'Microsoft-Windows-Kernel-Boot', ch: 'System', id: 27, lv: 4, names: ['BootType', 'LoadOptions'], data: ['1', ''] },
    { t: m(1), prov: SCM, ch: 'System', id: 7036, q: 16384, lv: 4, kw: CLASSIC, names: ['param1', 'param2'], data: ['Windows Update', 'running'] },
    { t: m(2), prov: SEC, ch: 'Security', id: 4624, lv: 0, task: 12544, kw: AUOK, sid: 'S-1-5-18', names: LOGON, data: ['S-1-5-18', 'ORION-PC$', 'WORKGROUP', 'ana', 'ORION-PC', '2', '127.0.0.1', 'ORION-PC'] },
    { t: m(2), prov: SEC, ch: 'Security', id: 4672, lv: 0, task: 12548, kw: AUOK, names: ['SubjectUserSid', 'SubjectUserName', 'SubjectDomainName', 'PrivilegeList'], data: ['S-1-5-21-1004336348-1177238915-682003330-1001', 'ana', 'ORION-PC', 'SeSecurityPrivilege\n\t\t\tSeBackupPrivilege'] },
    { t: m(9), prov: 'Microsoft-Windows-DNS-Client', ch: 'System', id: 1014, lv: 3, task: 1014, names: ['QueryName', 'AddressLength', 'Address'], data: ['updates.example.com', '128', ''] },
    { t: m(14), prov: SCM, ch: 'System', id: 7036, q: 16384, lv: 4, kw: CLASSIC, names: ['param1', 'param2'], data: ['Print Spooler', 'stopped'] },
    { t: m(31), prov: 'Application Error', ch: 'Application', id: 1000, q: 0, lv: 2, task: 100, kw: CLASSIC, names: ['', '', '', '', '', '', ''], data: ['PhotoStudio.exe', '4.2.0.118', '6741c2a0', 'imgcodec.dll', '4.2.0.118', '6741c1f3', 'c0000005'] },
    { t: m(31), prov: 'Windows Error Reporting', ch: 'Application', id: 1001, q: 0, lv: 4, kw: CLASSIC, names: ['', '', '', '', '', ''], data: ['1874361925', '4', 'APPCRASH', 'Not available', '0', 'PhotoStudio.exe'] },
    { t: m(48), prov: SEC, ch: 'Security', id: 4625, lv: 0, task: 12544, kw: AUFAIL, names: [...LOGON, 'Status', 'SubStatus'], data: ['S-1-0-0', '-', '-', 'administrator', 'ORION-PC', '3', '203.0.113.45', '-', '0xc000006d', '0xc0000064'] },
    { t: m(48), prov: SEC, ch: 'Security', id: 4625, lv: 0, task: 12544, kw: AUFAIL, names: [...LOGON, 'Status', 'SubStatus'], data: ['S-1-0-0', '-', '-', 'ana', 'ORION-PC', '3', '203.0.113.45', '-', '0xc000006d', '0xc000006a'] },
    { t: m(49), prov: SEC, ch: 'Security', id: 4625, lv: 0, task: 12544, kw: AUFAIL, names: [...LOGON, 'Status', 'SubStatus'], data: ['S-1-0-0', '-', '-', 'ana', 'ORION-PC', '3', '203.0.113.45', '-', '0xc000006d', '0xc000006a'] },
    { t: m(62), prov: 'Microsoft-Windows-DistributedCOM', ch: 'System', id: 10016, lv: 3, names: ['param1', 'param2', 'param3', 'param4'], data: ['application-specific', 'Local', 'Activation', '{2593F8B9-4EAF-457C-B68A-50F6B8EA6B54}'] },
    { t: m(95), prov: 'Microsoft-Windows-WindowsUpdateClient', ch: 'System', id: 19, lv: 4, task: 1, names: ['updateTitle', 'updateGuid', 'updateRevisionNumber'], data: ['2026-11 Cumulative Update for Windows 11 (KB5050001)', '{0A1B2C3D-0000-4000-8000-000000000001}', '1'] },
    { t: m(97), prov: 'MsiInstaller', ch: 'Application', id: 11707, q: 0, lv: 4, kw: CLASSIC, names: ['', ''], data: ['Product: Stellar Notes -- Installation completed successfully.', '(NULL)'] },
    { t: m(130), prov: 'Microsoft-Windows-Time-Service', ch: 'System', id: 134, lv: 3, names: [''], data: ['time.windows.com,0x9'] },
    { t: m(210), prov: 'Application Hang', ch: 'Application', id: 1002, q: 0, lv: 2, task: 101, kw: CLASSIC, names: ['', '', '', ''], data: ['Notes.exe', '1.4.2.0', '3c20', 'Hang type: Quiesce'] },
    { t: m(240), prov: 'User32', ch: 'System', id: 1074, q: 32768, lv: 4, kw: CLASSIC, names: ['param1', 'param2', 'param3', 'param4', 'param5', 'param6', 'param7'], data: ['C:\\Windows\\System32\\RuntimeBroker.exe (ORION-PC)', 'ORION-PC', 'Other (Unplanned)', '0x0', 'restart', '', 'ORION-PC\\ana'] },
    { t: m(241), prov: 'EventLog', ch: 'System', id: 6006, q: 32768, lv: 4, kw: CLASSIC, data: [] },
    { t: m(241), prov: 'Microsoft-Windows-Kernel-General', ch: 'System', id: 13, lv: 4, task: 2, names: ['StopTime'], data: [new Date(m(241)).toISOString()] },
    { t: m(1440), prov: 'Microsoft-Windows-Kernel-Power', ch: 'System', id: 41, lv: 1, task: 63, kw: 0x8000400000000002n, names: ['BugcheckCode', 'BugcheckParameter1', 'SleepInProgress', 'PowerButtonTimestamp'], data: ['0', '0x0', '0', '0'] },
    { t: m(1440), prov: 'EventLog', ch: 'System', id: 6008, q: 32768, lv: 2, kw: CLASSIC, names: ['', '', ''], data: ['09:14:02', new Date(m(1430)).toISOString().slice(0, 10), ''] },
    { t: m(1442), prov: 'disk', ch: 'System', id: 153, q: 32772, lv: 3, kw: CLASSIC, names: ['', ''], data: ['\\Device\\Harddisk1\\DR1', '0x1f0'] },
    { t: m(1443), prov: SCM, ch: 'System', id: 7031, q: 49152, lv: 2, kw: CLASSIC, names: ['param1', 'param2', 'param3', 'param4', 'param5'], data: ['Stellar Sync Service', '1', '60000', '1', 'Restart the service'] },
    { t: m(1500), prov: SCM, ch: 'System', id: 7045, lv: 4, kw: CLASSIC, names: ['ServiceName', 'ImagePath', 'ServiceType', 'StartType', 'AccountName'], data: ['Stellar Backup Agent', '"C:\\Program Files\\Stellar\\backup-agent.exe"', 'user mode service', 'auto start', 'LocalSystem'] },
    { t: m(1520), prov: SEC, ch: 'Security', id: 4688, lv: 0, task: 13312, kw: AUOK, names: ['SubjectUserName', 'NewProcessName', 'CommandLine', 'ParentProcessName'], data: ['ana', 'C:\\Windows\\System32\\cmd.exe', 'cmd.exe /c whoami', 'C:\\Windows\\explorer.exe'] },
    { t: m(1530), prov: SEC, ch: 'Security', id: 4720, lv: 0, task: 13824, kw: AUOK, names: ['TargetUserName', 'TargetDomainName', 'SubjectUserName'], data: ['helpdesk', 'ORION-PC', 'ana'] },
    { t: m(1531), prov: SEC, ch: 'Security', id: 4732, lv: 0, task: 13826, kw: AUOK, names: ['MemberSid', 'TargetUserName', 'TargetDomainName', 'SubjectUserName'], data: ['S-1-5-21-1004336348-1177238915-682003330-1003', 'Administrators', 'Builtin', 'ana'] },
    { t: m(1600), prov: 'Microsoft-Windows-Windows Defender', ch: 'Microsoft-Windows-Windows Defender/Operational', id: 1116, lv: 3, names: ['Threat Name', 'Severity Name', 'Path', 'Detection User'], data: ['PUA:Win32/Presenoker', 'Low', 'file:_C:\\Users\\ana\\Downloads\\free-converter-setup.exe', 'ORION-PC\\ana'] },
    { t: m(1601), prov: 'Microsoft-Windows-Windows Defender', ch: 'Microsoft-Windows-Windows Defender/Operational', id: 1117, lv: 4, names: ['Threat Name', 'Action Name', 'Path'], data: ['PUA:Win32/Presenoker', 'Quarantine', 'file:_C:\\Users\\ana\\Downloads\\free-converter-setup.exe'] },
    { t: m(2880), prov: 'Microsoft-Windows-Eventlog', ch: 'Security', id: 1102, lv: 4, task: 104, kw: 0x4020000000000000n, sid: 'S-1-5-21-1004336348-1177238915-682003330-1001', user: ['LogFileCleared', [['xmlns', 'http://manifests.microsoft.com/win/2004/08/windows/eventlog']], [['SubjectUserSid', [], ['S-1-5-21-1004336348-1177238915-682003330-1001']], ['SubjectUserName', [], ['ana']], ['SubjectDomainName', [], ['ORION-PC']], ['SubjectLogonId', [], ['0x3e7']]]] },
    { t: m(2881), prov: SEC, ch: 'Security', id: 4624, lv: 0, task: 12544, kw: AUOK, names: LOGON, data: ['S-1-5-18', 'ORION-PC$', 'WORKGROUP', 'ana', 'ORION-PC', '10', '192.168.1.20', 'LAPTOP-7'] },
    { t: m(2890), prov: 'Microsoft-Windows-WHEA-Logger', ch: 'System', id: 47, lv: 3, names: ['ErrorSource', 'ApicId', 'Length'], data: ['2', '0', '1024'] },
    { t: m(2900), prov: 'Microsoft-Windows-Diagnostics-Performance', ch: 'Microsoft-Windows-Diagnostics-Performance/Operational', id: 100, lv: 2, names: ['BootTime', 'MainPathBootTime', 'BootPostBootTime'], data: ['48211', '21904', '26307'] },
    { t: m(2905), prov: 'Microsoft-Windows-Kernel-Processor-Power', ch: 'System', id: 55, lv: 5, names: ['Group', 'Number', 'IdleStateCount', 'PerformanceStateCount'], data: ['0', '3', '3', '1'] },
  ];
  /* two chunks: the templates are written again in the second, as Windows does */
  const chunks = []; let W = chunkWriter(), rid = 2100, first = rid, lastOff = 0;
  E.forEach((ev, i) => {
    if (i === 24) { chunks.push(finishChunk(W, first, rid - 1, lastOff)); W = chunkWriter(); first = rid; }
    lastOff = W.p; writeRecord(W, ev, rid++, ev.t);
  });
  chunks.push(finishChunk(W, first, rid - 1, lastOff));
  const out = new Uint8Array(HEAD + chunks.length * CHUNK), dv = new DataView(out.buffer);
  out.set([...'ElfFile\0'].map(c => c.charCodeAt(0)), 0);
  dv.setBigUint64(8, 0n, true); dv.setBigUint64(16, BigInt(chunks.length - 1), true); dv.setBigUint64(24, BigInt(rid), true);
  dv.setUint32(32, 128, true); dv.setUint16(36, 1, true); dv.setUint16(38, 3, true); dv.setUint16(40, HEAD, true); dv.setUint16(42, chunks.length, true);
  dv.setUint32(124, crc32(out, 0, 120), true);
  chunks.forEach((c, i) => out.set(c, HEAD + i * CHUNK));
  return out.buffer;
}

/* the document closed (js/app.js freeDoc): the reading in the background stops and lets the file's bytes go */
function free(d) { const V = d && d.view; if (V) { V.stopped = true; V.notify = null; } }
R.evtx = { layout, parse: parseAll, parseChunk: chunk, open, render, free, sample, toCsv, summary, noteOf, provKey, idsOf, dataText, sorted };
})();
