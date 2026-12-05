/* StellarVisor · a small XML reader for the office viewers (presentations, electronic invoices, bank statements).
   The same tree in the app and in the tests (tools/test.mjs runs it in Node, where there is no DOMParser): elements
   { n: 'p:sp', a: { attributes }, c: [ children: elements and text ] }. Tolerant like a browser's HTML parser, never
   like an XML one: a tag left open is closed by its parent's end, an end tag nothing opened is ignored, entities are
   decoded, CDATA kept, comments, processing instructions and the DOCTYPE skipped (so no entity is ever defined by the
   file: nothing can expand). Names are matched by their local part ("cbc:ID" and "ID" are both ID), since the prefix
   a file uses is its own choice. A part with more than two million elements is refused (too_big). */
'use strict';
(() => {
const R = window.R = window.R || {};
const MAX_NODES = 2e6;
const ENT = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'", nbsp: ' ' };
const unent = s => s.indexOf('&') < 0 ? s : s.replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z]{2,6});/gi, (m, e) => {
  if (e[0] !== '#') return ENT[e.toLowerCase()] ?? m;
  const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : +e.slice(1);
  return n > 0 && n < 0x110000 && !(n >= 0xD800 && n < 0xE000) ? String.fromCodePoint(n) : '�';
});
const ATTR = /([^\s=/>]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
function parse(s) {
  s = String(s).replace(/^﻿/, '');
  const root = { n: '#doc', a: {}, c: [] }, stack = [root];
  const re = /<!\[CDATA\[([\s\S]*?)\]\]>|<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!DOCTYPE(?:[^[>]|\[[\s\S]*?\])*>|<(\/?)([A-Za-z_][\w:.·À-￯-]*)((?:\s+[^\s=/>]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)|</g;
  let m, count = 0;
  while ((m = re.exec(s))) {
    const top = stack[stack.length - 1];
    if (m[1] != null) { top.c.push(m[1]); continue; }
    if (m[6] != null) { top.c.push(unent(m[6])); continue; }
    if (!m[3]) { if (m[0] === '<') top.c.push('<'); continue; }
    if (m[2]) {
      /* an end tag: back to the element it closes (the ones it skips were left open); one nothing opened is ignored */
      for (let i = stack.length - 1; i > 0; i--) if (stack[i].n === m[3]) { stack.length = i; break; }
      continue;
    }
    if (++count > MAX_NODES) throw new Error('too_big');
    const a = Object.create(null);  /* (no properties of its own: an attribute named __proto__ or constructor is an attribute) */
    if (m[4]) { ATTR.lastIndex = 0; let x; while ((x = ATTR.exec(m[4]))) a[x[1]] = unent(x[2] ?? x[3]); }
    const el = { n: m[3], a, c: [] };
    top.c.push(el);
    if (!m[5]) stack.push(el);
  }
  return root;
}
/* the local name: "cbc:ID" -> "ID" */
const ln = el => { const n = el.n, i = n.indexOf(':'); return i < 0 ? n : n.slice(i + 1); };
const isEl = x => x && typeof x === 'object';
/* the root element of a parsed document */
const rootOf = doc => doc.c.find(isEl) || null;
/* the children with this local name (any name: every element child) */
const kids = (el, name) => el ? el.c.filter(x => isEl(x) && (!name || ln(x) === name)) : [];
const kid = (el, name) => { if (!el) return null; for (const x of el.c) if (isEl(x) && ln(x) === name) return x; return null; };
/* a path of local names, "Party/PartyName/Name": the first match at each step */
const path = (el, p) => { for (const n of p.split('/')) { if (!el) return null; el = kid(el, n); } return el; };
/* every descendant with this local name, in document order */
function all(el, name, out = []) { if (!el) return out; for (const x of el.c) if (isEl(x)) { if (ln(x) === name) out.push(x); all(x, name, out); } return out; }
/* the first descendant with this local name */
function find(el, name) { if (!el) return null; for (const x of el.c) if (isEl(x)) { if (ln(x) === name) return x; const f = find(x, name); if (f) return f; } return null; }
const text = el => !el ? '' : typeof el === 'string' ? el : el.c.map(text).join('');
/* the text at a path, trimmed */
const val = (el, p) => { const x = p ? path(el, p) : el; return x ? text(x).trim() : ''; };
/* an attribute by its full or its local name ("r:embed" or "embed") */
const attr = (el, name) => {
  if (!el) return null;
  if (Object.hasOwn(el.a, name)) return el.a[name];
  for (const k in el.a) { const i = k.indexOf(':'); if (i >= 0 && k.slice(i + 1) === name) return el.a[k]; }
  return null;
};

/* bytes to text: a BOM decides; otherwise UTF-8 if it is valid, else the encoding the caller names (OFX's CHARSET), else
   Windows-1252 (what an old export in Western Europe or the Americas most likely is) */
function decode(buf, hint) {
  const b = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  if (b[0] === 0xEF && b[1] === 0xBB && b[2] === 0xBF) return new TextDecoder('utf-8').decode(b.subarray(3));
  if (b[0] === 0xFF && b[1] === 0xFE) return new TextDecoder('utf-16le').decode(b.subarray(2));
  if (b[0] === 0xFE && b[1] === 0xFF) return new TextDecoder('utf-16be').decode(b.subarray(2));
  try { return new TextDecoder('utf-8', { fatal: true }).decode(b); } catch { /* not UTF-8 */ }
  try { return new TextDecoder(hint || 'windows-1252').decode(b); } catch { return new TextDecoder('windows-1252').decode(b); }
}
/* the encoding an XML declaration names (<?xml version="1.0" encoding="ISO-8859-1"?>), read from its first bytes */
const xmlEncoding = buf => { const head = new TextDecoder('latin1').decode(new Uint8Array(buf instanceof Uint8Array ? buf.buffer : buf, buf.byteOffset || 0, Math.min(200, buf.byteLength))); const m = /<\?xml[^>]*encoding\s*=\s*["']([\w.:-]+)["']/i.exec(head); return m ? m[1].toLowerCase() : ''; };
const decodeXml = buf => decode(buf, xmlEncoding(buf) || undefined);

/* a CSV cell (comma separated, quoted when it must be), with a BOM so Excel reads the accents */
const csvCell = v => R.csvCell(v);
const csv = rows => '﻿' + rows.map(r => r.map(csvCell).join(',')).join('\r\n') + '\r\n';

/* an amount in its currency, in the reader's language (an unknown code: the number and the code). One formatter per
   language, currency and digits, made the first time (a statement of thousands of lines asks thousands of times);
   a code the system doesn't know is remembered as such */
const MONEY = new Map();
const moneyFmt = (loc, cur, digits) => {
  const k = `${loc}|${cur || ''}|${digits ?? ''}`;
  if (MONEY.has(k)) return MONEY.get(k);
  let f = null;
  if (cur) { try { f = new Intl.NumberFormat(loc, { style: 'currency', currency: cur, ...(digits != null ? { minimumFractionDigits: digits, maximumFractionDigits: digits } : {}) }); } catch { /* not a currency the system knows */ } }
  else f = new Intl.NumberFormat(loc, { minimumFractionDigits: digits ?? 2, maximumFractionDigits: Math.max(digits ?? 2, 2) });
  MONEY.set(k, f); return f;
};
function money(n, cur, digits) {
  if (n == null || !isFinite(n)) return '—';
  const loc = R.i18n ? R.i18n.locale : 'en-US';
  if (cur && /^[A-Z]{3}$/.test(cur)) { const f = moneyFmt(loc, cur, digits); if (f) return f.format(n); }
  const s = moneyFmt(loc, '', digits).format(n);
  return cur ? `${s} ${cur}` : s;
}

/* a segmented control's sliding indicator under its lit button (as the reader's own, js/app.js placeInd) */
function seg(box, instant) {
  const ind = box && box.querySelector(':scope > .ind'), on = box && box.querySelector(':scope > button.on'); if (!ind || !on || !on.offsetWidth) return;
  if (instant) ind.style.transition = 'none';
  ind.style.width = `${on.offsetWidth}px`; ind.style.transform = `translateX(${on.offsetLeft - 3}px)`;
  if (instant) { void ind.offsetWidth; ind.style.transition = ''; }
}

R.oxml = { seg, parse, ln, rootOf, kids, kid, path, all, find, text, val, attr, decode, decodeXml, xmlEncoding, csv, money };
})();
