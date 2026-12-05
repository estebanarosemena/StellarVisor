/* StellarVisor · OpenAPI and Swagger documents (.json, .yaml, .yml) as an API reference.
   The JSON and data viewer draws these files as a tree or as coloured text; when one is an OpenAPI 3.x or Swagger 2.0
   document (a quick look at its first few KB, then a full read), it is drawn instead as the reference people know:
   the API's title, version and servers, its endpoints grouped by tag (method, path, summary), and inside each one its
   parameters, request body, responses, examples and security, with every schema as a tree whose local $ref are
   followed (cycles and depth guarded; a reference to another file is named, never fetched). A switch goes back to the
   tree or the text (app.js, devApi). YAML is read here, by a reader of the YAML 1.2 subset these documents use:
   block and flow collections, every scalar style, anchors and aliases (an alias "bomb" is refused) and merge keys.
   Nothing on the page is fetched or run. The readers are pure (tools/test.mjs). */
'use strict';
(() => {
const R = window.R = window.R || {};
const t = (s, v) => R.t(s, v);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const ICON = n => (R.ic ? R.ic(n) : '');
const fold = s => String(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

/* ====================================================================================================================
   YAML (the 1.2 subset OpenAPI documents use). yaml(text) -> the first document's value; a mistake throws an Error
   whose message ends with its line ("… (line 12)") and whose .line says it too.
   ==================================================================================================================== */
const MAX_WEIGHT = 2e6;  /* how big a document may grow once its aliases are expanded (an alias bomb goes past it) */
function yaml(text) {
  const s = String(text ?? '').replace(/^﻿/, '').replace(/\r\n?/g, '\n');
  let i = 0;
  const anchors = new Map(), W = new WeakMap();
  const lineAt = p => { let n = 1; for (let k = 0; k < p && k < s.length; k++) if (s.charCodeAt(k) === 10) n++; return n; };
  const fail = (msg, at = i) => { const line = lineAt(at), e = new Error(`${msg} (line ${line})`); e.line = line; throw e; };
  /* a key named __proto__ is a key like any other, never the object's prototype */
  const put = (o, k, v) => { if (k === '__proto__') Object.defineProperty(o, k, { value: v, enumerable: true, writable: true, configurable: true }); else o[k] = v; };
  const wt = v => (v && typeof v === 'object' ? W.get(v) || 1 : 1);
  const weigh = (o, kids) => { let w = 1; for (const k of kids) w += wt(k); if (w > MAX_WEIGHT) fail('The document expands too much (too many aliases)'); W.set(o, w); return o; };
  const colOf = p => p - (s.lastIndexOf('\n', p - 1) + 1);
  const eol = p => p >= s.length || s[p] === '\n';
  const blankAt = p => p >= s.length || s[p] === ' ' || s[p] === '\t' || s[p] === '\n';
  /* the start of a line that ends the document: --- or ... */
  const docMark = p => colOf(p) === 0 && (s.startsWith('---', p) || s.startsWith('...', p)) && blankAt(p + 3);
  /* spaces, tabs, comments and line ends up to the next content; false at the end of the document */
  function skip() {
    for (;;) {
      while (i < s.length && (s[i] === ' ' || s[i] === '\t' || s[i] === '\n')) i++;
      if (i < s.length && s[i] === '#' && (i === 0 || /[ \t\n]/.test(s[i - 1]))) { while (i < s.length && s[i] !== '\n') i++; continue; }
      break;
    }
    return i < s.length && !docMark(i);
  }
  /* spaces and a comment on this line only */
  function skipInline() {
    while (i < s.length && (s[i] === ' ' || s[i] === '\t')) i++;
    if (s[i] === '#' && (i === 0 || /[ \t]/.test(s[i - 1]))) while (i < s.length && s[i] !== '\n') i++;
  }
  /* &anchor, !tag (in any order); the tag only matters when it is !!str */
  function props() {
    let anchor = null, str = false;
    for (;;) {
      if (s[i] === '&') { const m = /^&([^\s,[\]{}]+)/.exec(s.slice(i, i + 256)); if (!m) fail('An anchor without a name'); anchor = m[1]; i += m[0].length; }
      else if (s[i] === '!') { const m = /^!\S*/.exec(s.slice(i, i + 256)); str = m[0] === '!!str' || m[0] === '!str'; i += m[0].length; }
      else break;
      while (s[i] === ' ' || s[i] === '\t') i++;
    }
    return { anchor, str };
  }
  const keep = (p, v) => { if (p.anchor) anchors.set(p.anchor, v); return v; };
  function alias() {
    const m = /^\*([^\s,[\]{}]+)/.exec(s.slice(i, i + 256)); if (!m) fail('An alias without a name');
    i += m[0].length;
    if (!anchors.has(m[1])) fail(`Unknown alias *${m[1]}`);
    return anchors.get(m[1]);
  }
  /* plain scalars: null, booleans, numbers (the core schema); anything else, like 3.0.3, stays text */
  function resolve(v) {
    if (/^(?:~|null|Null|NULL)$/.test(v) || v === '') return null;
    if (/^(?:true|True|TRUE)$/.test(v)) return true;
    if (/^(?:false|False|FALSE)$/.test(v)) return false;
    if (/^[-+]?[0-9]+$/.test(v)) return Number(v);
    if (/^0x[0-9a-fA-F]+$/.test(v)) return parseInt(v.slice(2), 16);
    if (/^0o[0-7]+$/.test(v)) return parseInt(v.slice(2), 8);
    if (/^[-+]?(?:\.[0-9]+|[0-9]+(?:\.[0-9]*)?)(?:[eE][-+]?[0-9]+)?$/.test(v)) return Number(v);
    if (/^[-+]?\.(?:inf|Inf|INF)$/.test(v)) return v[0] === '-' ? -Infinity : Infinity;
    if (/^\.(?:nan|NaN|NAN)$/.test(v)) return NaN;
    return v;
  }
  /* ---- quoted scalars (they may run over several lines: a line break folds into a space, a blank line into \n) */
  const ESC = { 0: '\0', a: '\x07', b: '\b', t: '\t', '\t': '\t', n: '\n', v: '\v', f: '\f', r: '\r', e: '\x1b', ' ': ' ', '"': '"', '/': '/', '\\': '\\', N: '\x85', _: '\xa0', L: ' ', P: ' ' };
  function foldBreak(out) {
    /* at a line break inside quotes: the spaces before it go, blank lines count */
    out = out.replace(/[ \t]+$/, ''); let blanks = 0;
    i++;
    for (;;) { while (s[i] === ' ' || s[i] === '\t') i++; if (s[i] === '\n') { blanks++; i++; continue; } break; }
    return out + (blanks ? '\n'.repeat(blanks) : ' ');
  }
  function dquoted() {
    const start = i; i++; let out = '';
    for (;;) {
      if (i >= s.length) fail('A quoted text that never ends', start);
      const c = s[i];
      if (c === '"') { i++; return out; }
      if (c === '\\') {
        const n = s[i + 1];
        if (n === '\n') { i += 2; while (s[i] === ' ' || s[i] === '\t') i++; continue; }
        if (n === 'x' || n === 'u' || n === 'U') {
          const len = n === 'x' ? 2 : n === 'u' ? 4 : 8, h = s.slice(i + 2, i + 2 + len);
          if (!new RegExp(`^[0-9a-fA-F]{${len}}$`).test(h)) fail('A bad escape in a quoted text');
          const cp = parseInt(h, 16); if (cp > 0x10FFFF) fail('A bad escape in a quoted text');
          out += String.fromCodePoint(cp); i += 2 + len; continue;
        }
        if (!(n in ESC)) fail('A bad escape in a quoted text');
        out += ESC[n]; i += 2; continue;
      }
      if (c === '\n') { out = foldBreak(out); continue; }
      out += c; i++;
    }
  }
  function squoted() {
    const start = i; i++; let out = '';
    for (;;) {
      if (i >= s.length) fail('A quoted text that never ends', start);
      const c = s[i];
      if (c === "'") { if (s[i + 1] === "'") { out += "'"; i += 2; continue; } i++; return out; }
      if (c === '\n') { out = foldBreak(out); continue; }
      out += c; i++;
    }
  }
  /* ---- block scalars: | keeps the lines, > folds them; +/- keep or strip the last line breaks; a digit sets the
     indentation */
  function blockScalar(indent) {
    const literal = s[i] === '|'; i++;
    let chomp = 'clip', explicit = 0;
    for (let k = 0; k < 2; k++) {
      if (s[i] === '+' || s[i] === '-') { chomp = s[i] === '+' ? 'keep' : 'strip'; i++; }
      else if (/[1-9]/.test(s[i] || '')) { explicit = +s[i]; i++; }
    }
    skipInline();
    if (!eol(i)) fail('Text after a block scalar indicator');
    if (i < s.length) i++;
    let ind = explicit ? Math.max(indent, 0) + explicit : 0;
    const lines = [];
    for (;;) {
      if (i >= s.length) break;
      const ls = i; let sp = 0; while (s[i + sp] === ' ') sp++;
      const e = s.indexOf('\n', ls), le = e < 0 ? s.length : e;
      const rest = s.slice(ls + sp, le);
      if (docMark(ls)) break;
      if (!rest.trim() && !(ind && sp > ind)) { lines.push(sp > ind && ind ? s.slice(ls + ind, le) : ''); i = e < 0 ? s.length : e + 1; continue; }
      if (!ind) { if (sp <= indent) break; ind = sp; }
      if (sp < ind) break;
      lines.push(s.slice(ls + ind, le)); i = e < 0 ? s.length : e + 1;
    }
    /* the blank lines at the end belong to chomping; the cursor goes back before them so the parent sees its next line */
    let last = lines.length; while (last > 0 && lines[last - 1] === '') last--;
    const body = lines.slice(0, last), trail = lines.length - last;
    let text;
    if (literal) text = body.join('\n');
    else {
      text = ''; let prevMore = true;
      for (let k = 0; k < body.length; k++) {
        const l = body[k], more = l === '' || /^[ \t]/.test(l);
        if (k === 0) { text = l; prevMore = more; continue; }
        if (l === '') { text += '\n'; continue; }
        const prevBlank = body[k - 1] === '';
        if (prevBlank) text += (more || prevMore) ? '\n' : '';
        else text += (more || prevMore) ? '\n' : ' ';
        text += l; prevMore = more;
      }
    }
    if (!body.length) return chomp === 'keep' ? '\n'.repeat(trail) : '';
    if (chomp === 'strip') return text;
    if (chomp === 'keep') return `${text}\n${'\n'.repeat(trail)}`;
    return `${text}\n`;
  }
  /* ---- plain scalars in a block: to the end of the line (a comment cut off), and the lines after it indented deeper
     than `indent` (a blank line between them is a line break) */
  function plainBlock(indent) {
    let out = readPlainLine(false);
    while (s[i] === '\n') {
      let k = i, blanks = 0, found = -1;
      while (s[k] === '\n') {
        k++; let sp = 0; while (s[k + sp] === ' ' || s[k + sp] === '\t') sp++;
        if (s[k + sp] === '\n') { blanks++; k += sp; continue; }
        if (k + sp < s.length && sp > indent && s[k + sp] !== '#' && !docMark(k)) found = k + sp;
        break;
      }
      if (found < 0) break;
      i = found;
      out += (blanks ? '\n'.repeat(blanks) : ' ') + readPlainLine(false);
    }
    return out;
  }
  function readPlainLine(isKey) {
    let out = '';
    while (i < s.length && s[i] !== '\n') {
      const c = s[i];
      if (c === '#' && (out === '' || /[ \t]$/.test(out))) break;
      if (c === ':' && blankAt(i + 1)) { if (isKey) break; }
      out += c; i++;
    }
    if (!isKey) { /* a comment cut the line: skip to its end */ while (i < s.length && s[i] !== '\n') i++; }
    return out.trim();
  }
  /* ---- flow collections: [a, b] and {a: 1}, nested, over several lines */
  function flowSkip() {
    for (;;) {
      while (i < s.length && /[ \t\n]/.test(s[i])) i++;
      if (s[i] === '#' && /[ \t\n]/.test(s[i - 1] || '\n')) { while (i < s.length && s[i] !== '\n') i++; continue; }
      break;
    }
    if (i >= s.length) fail('A [ or { that is never closed');
  }
  function flowPlain() {
    let out = '';
    while (i < s.length) {
      const c = s[i];
      if (c === ',' || c === ']' || c === '}' || c === '[' || c === '{') break;
      if (c === ':' && (blankAt(i + 1) || /[,\]}]/.test(s[i + 1] || ''))) break;
      if (c === '#' && /[ \t\n]$/.test(out)) break;
      if (c === '\n') { out = out.replace(/[ \t]+$/, '') + ' '; i++; while (s[i] === ' ' || s[i] === '\t') i++; continue; }
      out += c; i++;
    }
    return out.trim();
  }
  function flowNode() {
    flowSkip();
    const p = props(); if (p.anchor || p.str) flowSkip();
    let v;
    if (s[i] === '*') v = alias();
    else if (s[i] === '[') v = flowSeq();
    else if (s[i] === '{') v = flowMap();
    else if (s[i] === '"') v = dquoted();
    else if (s[i] === "'") v = squoted();
    else { const raw = flowPlain(); v = p.str ? raw : resolve(raw); }
    return keep(p, v);
  }
  function flowSeq() {
    const start = i; i++; const out = [];
    for (let guard = 0; ; guard++) {
      if (guard > 1e6) fail('A [ that never closes', start);
      flowSkip();
      if (s[i] === ']') { i++; return weigh(out, out); }
      const at = i, v = flowNode(); flowSkip();
      /* [a: 1] is a list with one small mapping */
      if (s[i] === ':') { i++; flowSkip(); const val = s[i] === ',' || s[i] === ']' ? null : flowNode(); const m = {}; put(m, v === null ? 'null' : String(v), val); out.push(weigh(m, [val])); flowSkip(); }
      else out.push(v);
      if (s[i] === ',') { i++; continue; }
      if (s[i] === ']') { i++; return weigh(out, out); }
      if (i === at) i++;
      fail('A , or ] is missing in a [ list');
    }
  }
  function flowMap() {
    const start = i; i++; const out = {}, kids = [], own = new Set();
    for (let guard = 0; ; guard++) {
      if (guard > 1e6) fail('A { that never closes', start);
      flowSkip();
      if (s[i] === '}') { i++; mergeInto(out, own, kids); return weigh(out, kids); }
      if (s[i] === '?') { i++; flowSkip(); }
      const k = flowNode(); flowSkip();
      let v = null;
      if (s[i] === ':') { i++; flowSkip(); v = (s[i] === ',' || s[i] === '}') ? null : flowNode(); flowSkip(); }
      const key = k === null ? 'null' : typeof k === 'object' ? JSON.stringify(k) : String(k);
      if (key === '<<' && v !== null) merge(out, v); else { put(out, key, v); own.add(key); }
      kids.push(v);
      if (s[i] === ',') { i++; continue; }
      if (s[i] === '}') { i++; mergeInto(out, own, kids); return weigh(out, kids); }
      fail('A , or } is missing in a { mapping');
    }
  }
  /* << : one mapping or a list of them; the keys written in the mapping itself win */
  const merges = new WeakMap();
  function merge(target, v) {
    const list = Array.isArray(v) ? v : [v];
    for (const m of list) { if (!m || typeof m !== 'object' || Array.isArray(m)) fail('<< takes a mapping or a list of mappings'); }
    (merges.get(target) || merges.set(target, []).get(target)).push(...list);
  }
  /* the merged mappings' keys that the mapping doesn't write itself (the first mapping named wins) */
  function mergeInto(out, own, kids) {
    const list = merges.get(out); if (!list) return;
    for (const m of list) { for (const k of Object.keys(m)) if (!own.has(k) && !Object.prototype.hasOwnProperty.call(out, k)) put(out, k, m[k]); kids.push(m); }
  }
  /* ---- a key on this line? (text, then ":" and a space or the line's end) */
  function keyAhead() {
    const c = s[i];
    if (c === '"' || c === "'") {
      const save = i;
      try { if (c === '"') dquoted(); else squoted(); } catch { i = save; return false; }
      let k = i; while (s[k] === ' ' || s[k] === '\t') k++;
      const yes = s[k] === ':' && blankAt(k + 1); i = save; return yes;
    }
    if (c === '[' || c === '{' || (c === '-' && blankAt(i + 1)) || c === '#' || c === '|' || c === '>' || c === '*') return false;
    for (let k = i; k < s.length && s[k] !== '\n'; k++) {
      if (s[k] === '#' && /[ \t]/.test(s[k - 1] || '')) return false;
      if (s[k] === ':' && blankAt(k + 1)) return true;
    }
    return false;
  }
  function readKey() {
    let k;
    if (s[i] === '"') k = dquoted(); else if (s[i] === "'") k = squoted();
    else { const raw = readPlainLine(true); k = raw === '' ? 'null' : raw; }
    while (s[i] === ' ' || s[i] === '\t') i++;
    if (s[i] !== ':') fail('A key without its ":"');
    i++;
    return String(k);
  }
  /* ---- a node in a block, at the cursor (its line's other text, if any, already read); indent: its parent's
     column. inline: it follows "key: " on the same line, so it can't start a mapping there */
  function blockNode(indent, inline) {
    const p = props();
    if (p.anchor || p.str) {
      skipInline();
      if (eol(i)) {
        /* the anchor stands alone: the node is on the lines below */
        if (!skip() || colOf(i) <= indent && !(colOf(i) === indent && s[i] === '-' && blankAt(i + 1))) return keep(p, null);
        return keep(p, blockNode(indent, false));
      }
    }
    const c = s[i];
    let v;
    if (c === '*') { v = alias(); skipInline(); if (!eol(i) && !inline && s[i] === ':') fail('An alias can not be a key here'); }
    else if (c === '-' && blankAt(i + 1) && !inline) v = blockSeq(colOf(i));
    else if (c === '|' || c === '>') v = blockScalar(indent);
    else if (!inline && keyAhead()) v = blockMap(colOf(i));
    else if (c === '[' || c === '{') { v = c === '[' ? flowSeq() : flowMap(); skipInline(); if (!eol(i)) fail('Text after a [ ] or { } value'); }
    else if (c === '"' || c === "'") {
      v = c === '"' ? dquoted() : squoted(); skipInline();
      if (!eol(i)) fail('Text after a quoted value');
    }
    else if (c === '?' && blankAt(i + 1)) fail('Complex keys (?) are not supported');
    else { const raw = plainBlock(indent); v = p.str ? raw : resolve(raw); }
    return keep(p, v);
  }
  function blockSeq(col) {
    const out = [];
    for (let guard = 0; ; guard++) {
      if (guard > 5e6) fail('Too many items');
      if (s[i] !== '-' || !blankAt(i + 1)) fail('A list item (-) was expected');
      const at = i; i++;
      skipInline();
      let v = null;
      if (eol(i)) { if (skip() && colOf(i) > col) v = blockNode(col, false); }
      else v = blockNode(col, false);
      out.push(v);
      if (!skip()) break;
      const c2 = colOf(i);
      if (c2 < col) break;
      if (c2 > col) fail('This line is indented more than the list it is in');
      if (!(s[i] === '-' && blankAt(i + 1))) break;
      if (i === at) fail('The reader is stuck');
    }
    return weigh(out, out);
  }
  function blockMap(col) {
    const out = {}, own = new Set(), kids = [];
    for (let guard = 0; ; guard++) {
      if (guard > 5e6) fail('Too many keys');
      const at = i;
      if (s[i] === '?' && blankAt(i + 1)) fail('Complex keys (?) are not supported');
      if (!keyAhead()) fail('A "key: value" line was expected');
      const key = readKey();
      skipInline();
      let v = null;
      if (eol(i)) {
        if (skip()) {
          const c2 = colOf(i);
          if (c2 > col || (c2 === col && s[i] === '-' && blankAt(i + 1))) v = blockNode(col, false);
        }
      } else v = blockNode(col, true);
      if (key === '<<' && v !== null) merge(out, v);
      else { put(out, key, v); own.add(key); }
      kids.push(v);
      if (!skip()) break;
      const c2 = colOf(i);
      if (c2 < col) break;
      if (c2 > col) fail('This line is indented more than the mapping it is in');
      if (s[i] === '-' && blankAt(i + 1)) break;  /* the list after "key:" at the key's column has ended */
      if (i === at) fail('The reader is stuck');
    }
    mergeInto(out, own, kids);
    return weigh(out, kids);
  }
  /* ---- the document: directives (%YAML) and a first --- are skipped; only the first document is read */
  for (;;) {
    if (!skip()) {
      if (i < s.length && docMark(i) && s.startsWith('---', i)) { i += 3; continue; }
      if (i < s.length && s[i] === '%' && colOf(i) === 0) { while (i < s.length && s[i] !== '\n') i++; continue; }
      return null;
    }
    if (s[i] === '%' && colOf(i) === 0) { while (i < s.length && s[i] !== '\n') i++; continue; }
    break;
  }
  const v = blockNode(-1, false);
  if (skip()) fail('Unexpected text after the document');
  return v;
}

/* ====================================================================================================================
   OpenAPI: is it one, read it, follow its references, and the model the page is drawn from
   ==================================================================================================================== */
const EXTS = /^(json|yaml|yml)$/;
/* a quick look at the start of the text: 'openapi' (3.x) or 'swagger' (2.0), or null */
function detect(src, name) {
  if (typeof src !== 'string' || !src) return null;
  const e = R.ext ? R.ext(name) : String(name).toLowerCase().replace(/^.*\./, '');
  if (!EXTS.test(e)) return null;
  const head = src.slice(0, 4096).replace(/^﻿/, '');
  if (e === 'json') {
    if (/"openapi"\s*:\s*"3\.\d/.test(head)) return 'openapi';
    if (/"swagger"\s*:\s*"2\.0"/.test(head)) return 'swagger';
    return null;
  }
  if (/^openapi[ \t]*:[ \t]*["']?3\.\d/m.test(head)) return 'openapi';
  if (/^swagger[ \t]*:[ \t]*["']?2(?:\.0)?["']?[ \t]*(?:#.*)?$/m.test(head)) return 'swagger';
  if (/^["']openapi["'][ \t]*:[ \t]*["']?3\.\d/m.test(head)) return 'openapi';
  return null;
}
/* the whole document, or null when it isn't one after all (a nested "openapi" key, say) */
function parse(src, name) {
  const kind = detect(src, name); if (!kind) return null;
  const text = src.replace(/^﻿/, '');
  let doc;
  if (R.ext ? R.ext(name) === 'json' : /\.json$/i.test(name)) { try { doc = JSON.parse(text); } catch { doc = yaml(text); } }
  else doc = yaml(text);
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) return null;
  if (kind === 'openapi' && /^3\./.test(String(doc.openapi))) return doc;
  if (kind === 'swagger' && /^2(\.0)?$/.test(String(doc.swagger))) return doc;
  return null;
}
/* a local reference: #/components/schemas/Pet (JSON Pointer, ~1 is /, ~0 is ~); undefined when it isn't there */
function resolve(doc, ref) {
  if (typeof ref !== 'string' || !ref.startsWith('#')) return undefined;
  let path = ref.slice(1); try { path = decodeURIComponent(path); } catch { /* as written */ }
  if (path === '' || path === '/') return doc;
  let cur = doc;
  for (const raw of path.replace(/^\//, '').split('/')) {
    const k = raw.replace(/~1/g, '/').replace(/~0/g, '~');
    if (cur == null || typeof cur !== 'object' || !Object.prototype.hasOwnProperty.call(cur, k)) return undefined;
    cur = cur[k];
  }
  return cur;
}
const isRef = o => o && typeof o === 'object' && typeof o.$ref === 'string';
const refName = ref => { const p = String(ref).split('/'); return (p[p.length - 1] || ref).replace(/~1/g, '/').replace(/~0/g, '~'); };
/* a parameter, a response or a body that is only a reference: followed (up to 20 steps) */
function deref(doc, o) {
  for (let n = 0; n < 20 && isRef(o); n++) { const r = resolve(doc, o.$ref); if (r === undefined) return Object.assign({ missing: o.$ref }, o); o = r; }
  return o && typeof o === 'object' ? o : {};
}
const METHODS = ['get', 'put', 'post', 'delete', 'options', 'head', 'patch', 'trace'];
const obj = v => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
const arr = v => (Array.isArray(v) ? v : []);
/* a property named __proto__ (a schema may have one) is kept as a key: plain assignment and Object.assign would make it the object's prototype */
const setKey = (o, k, v) => { if (k === '__proto__') Object.defineProperty(o, k, { value: v, enumerable: true, writable: true, configurable: true }); else o[k] = v; return o; };
const copy = (to, from) => { for (const k of Object.keys(from)) setKey(to, k, from[k]); return to; };
const str = v => (v == null ? '' : typeof v === 'object' ? '' : String(v));
function model(doc) {
  const v3 = !!doc.openapi, info = obj(doc.info);
  const m = {
    v3, doc, title: str(info.title) || t('API'), version: str(info.version), spec: v3 ? `OpenAPI ${doc.openapi}` : `Swagger ${String(doc.swagger).replace(/^2$/, '2.0')}`,
    description: str(info.description), contact: obj(info.contact), license: obj(info.license), terms: str(info.termsOfService),
    servers: [], tags: [], ops: [], schemas: [], schemes: [], security: arr(doc.security),
  };
  if (v3) m.servers = arr(doc.servers).map(x => obj(x)).filter(x => x.url).map(x => ({ url: str(x.url), description: str(x.description) }));
  else if (doc.host || doc.basePath) { const sch = arr(doc.schemes).length ? arr(doc.schemes) : ['https']; m.servers = sch.map(p => ({ url: `${p}://${str(doc.host) || 'localhost'}${str(doc.basePath)}`, description: '' })); }
  const schemes = v3 ? obj(obj(doc.components).securitySchemes) : obj(doc.securityDefinitions);
  m.schemes = Object.entries(schemes).map(([k, x]) => [k, deref(doc, x)]);
  /* the tags in the document's order, then those only the operations name, then the untagged */
  const tagMap = new Map();
  for (const tg of arr(doc.tags)) { const x = obj(tg); if (x.name != null && !tagMap.has(String(x.name))) tagMap.set(String(x.name), { name: String(x.name), description: str(x.description), ops: [] }); }
  const untagged = { name: '', description: '', ops: [] };
  /* OpenAPI 3.1's webhooks (the calls the API makes to you), written like paths but named, not placed at a URL: a
     group of their own after the endpoints; a document may hold only these */
  const hooks = { name: t('Webhooks'), description: '', ops: [] };
  for (const [path, raw, hook] of [...Object.entries(obj(doc.paths)), ...(v3 ? Object.entries(obj(doc.webhooks)).map(([k, x]) => [k, x, true]) : [])]) {
    const item = deref(doc, raw), common = arr(item.parameters);
    for (const method of METHODS) {
      const op = item[method]; if (!op || typeof op !== 'object') continue;
      /* the path's parameters, with the operation's own of the same name and place over them */
      const params = new Map();
      for (const p of [...common, ...arr(op.parameters)]) { const d = deref(doc, p); params.set(`${d.in}|${d.name}`, d); }
      const o = { method, path, summary: str(op.summary), description: str(op.description), operationId: str(op.operationId), deprecated: !!op.deprecated,
        tags: arr(op.tags).map(String), params: [...params.values()], body: null, responses: [], security: Array.isArray(op.security) ? op.security : m.security, i: m.ops.length };
      if (v3) {
        if (op.requestBody) { const b = deref(doc, op.requestBody); o.body = { description: str(b.description), required: !!b.required, content: Object.entries(obj(b.content)) }; }
      } else {
        const body = o.params.find(p => p.in === 'body'), form = o.params.filter(p => p.in === 'formData');
        const consumes = arr(op.consumes).length ? arr(op.consumes) : arr(doc.consumes).length ? arr(doc.consumes) : [form.length ? 'application/x-www-form-urlencoded' : 'application/json'];
        if (body) o.body = { description: str(body.description), required: !!body.required, content: consumes.map(ct => [ct, { schema: body.schema }]) };
        else if (form.length) {
          const props = {}; for (const p of form) setKey(props, String(p.name), Object.assign({}, p, { in: undefined, name: undefined, required: undefined }));
          o.body = { description: '', required: form.some(p => p.required), content: consumes.map(ct => [ct, { schema: { type: 'object', properties: props, required: form.filter(p => p.required).map(p => p.name) } }]) };
        }
        o.params = o.params.filter(p => p.in !== 'body' && p.in !== 'formData');
      }
      const produces = arr(op.produces).length ? arr(op.produces) : arr(doc.produces).length ? arr(doc.produces) : ['application/json'];
      for (const [code, rr] of Object.entries(obj(op.responses))) {
        const r = deref(doc, rr);
        const content = v3 ? Object.entries(obj(r.content)) : (r.schema || r.examples ? produces.map(ct => [ct, { schema: r.schema, example: obj(r.examples)[ct] }]) : []);
        o.responses.push({ code: String(code), description: str(r.description), headers: Object.entries(obj(r.headers)).map(([k, h]) => [k, deref(doc, h)]), content, missing: r.missing });
      }
      o.hay = fold([method, path, o.summary, o.operationId, o.tags.join(' '), o.description.slice(0, 400)].join(' '));
      o.noAuth = Array.isArray(op.security) && !op.security.length && m.security.length > 0;
      m.ops.push(o);
      if (hook) { hooks.ops.push(o); continue; }
      if (!o.tags.length) untagged.ops.push(o);
      for (const tg of new Set(o.tags)) { if (!tagMap.has(tg)) tagMap.set(tg, { name: tg, description: '', ops: [] }); tagMap.get(tg).ops.push(o); }
    }
  }
  m.tags = [...tagMap.values()].filter(x => x.ops.length);
  if (untagged.ops.length) m.tags.push(untagged);
  if (hooks.ops.length) m.tags.push(hooks);
  m.schemas = Object.entries(v3 ? obj(obj(doc.components).schemas) : obj(doc.definitions));
  m.schemaBase = v3 ? '#/components/schemas/' : '#/definitions/';
  return m;
}

/* ---------- schemas: merged (allOf), followed ($ref), an example made from one ---------- */
/* allOf as one schema: properties together, required together, the rest from the first part that has it. At most a
   thousand schemas looked at per call (budget): an allOf of eight copies of one that is itself eight copies of another,
   seven deep, is millions of merges from a few hundred bytes; past it a $ref is left as a reference. budget.max lowers
   the thousand */
function flat(doc, sc, seen = new Set(), depth = 0, budget = { n: 0 }) {
  if (!sc || typeof sc !== 'object') return {};
  if (++budget.n > (budget.max || 1000)) return isRef(sc) ? { circular: sc.$ref } : sc;
  if (isRef(sc)) {
    if (seen.has(sc.$ref) || depth > 24) return { circular: sc.$ref };
    const r = resolve(doc, sc.$ref); if (r === undefined) return { external: sc.$ref };
    return Object.assign({ refName: refName(sc.$ref) }, flat(doc, r, new Set(seen).add(sc.$ref), depth + 1, budget));
  }
  if (!Array.isArray(sc.allOf)) return sc;
  const out = Object.assign({}, sc); delete out.allOf;
  const props = copy({}, obj(sc.properties)), req = new Set(arr(sc.required));
  for (const part of sc.allOf) {
    const f = flat(doc, part, seen, depth + 1, budget);
    if (f.circular || f.external) { (out.alsoRefs = out.alsoRefs || []).push(f.circular || f.external); continue; }
    copy(props, obj(f.properties)); arr(f.required).forEach(x => req.add(x));
    for (const k of Object.keys(f)) if (!['properties', 'required', 'refName'].includes(k) && out[k] === undefined) out[k] = f[k];
  }
  if (Object.keys(props).length) out.properties = props;
  if (req.size) out.required = [...req];
  if (!out.type && out.properties) out.type = 'object';
  return out;
}
/* flat() for one of many (the rows of a schema tree, the schemas' list, an example's parts): at most `each` steps of
   its own, taken from an allowance the many share, so a document that merges the same big schema again and again,
   thousands of times, stops at the allowance instead of freezing the window */
const flatIn = (doc, sc, seen, all, each = 1000) => { const b = { n: 0, max: Math.max(1, Math.min(each, all.max - all.n)) }; const f = flat(doc, sc, seen, 0, b); all.n += b.n; return f; };
const FORMAT_EX = { 'date-time': '2026-12-02T10:30:00Z', date: '2026-12-02', time: '10:30:00', email: 'user@example.com', uuid: '3f2a6c1e-8b4d-4f0a-9c7e-1d2b3a4c5d6e', uri: 'https://example.com', url: 'https://example.com', hostname: 'example.com', ipv4: '192.0.2.10', ipv6: '2001:db8::1', byte: 'U3RlbGxhcg==', password: '********' };
function exampleOf(doc, sc, depth = 0, seen = new Set(), budget = { n: 0 }) {
  if (++budget.n > 2000 || depth > 10 || !sc || typeof sc !== 'object') return null;
  if (isRef(sc)) { if (seen.has(sc.$ref)) return null; const r = resolve(doc, sc.$ref); return r === undefined ? null : exampleOf(doc, r, depth + 1, new Set(seen).add(sc.$ref), budget); }
  if (sc.example !== undefined) return sc.example;
  if (Array.isArray(sc.examples) && sc.examples.length) return sc.examples[0];
  if (sc.default !== undefined) return sc.default;
  if (sc.const !== undefined) return sc.const;
  if (Array.isArray(sc.enum) && sc.enum.length) return sc.enum[0];
  if (Array.isArray(sc.allOf)) return exampleOf(doc, flatIn(doc, sc, undefined, budget.flat || (budget.flat = { n: 0, max: 20000 })), depth + 1, seen, budget);
  const alt = sc.oneOf || sc.anyOf; if (Array.isArray(alt) && alt.length) return exampleOf(doc, alt[0], depth + 1, seen, budget);
  const type = Array.isArray(sc.type) ? sc.type.find(x => x !== 'null') : sc.type;
  if (type === 'object' || sc.properties) {
    const o = {}; for (const [k, p] of Object.entries(obj(sc.properties)).slice(0, 60)) { if (p && p.writeOnly === true && depth > 99) continue; setKey(o, k, exampleOf(doc, p, depth + 1, seen, budget)); }
    if (!sc.properties && sc.additionalProperties && typeof sc.additionalProperties === 'object') o.key = exampleOf(doc, sc.additionalProperties, depth + 1, seen, budget);
    return o;
  }
  if (type === 'array' || sc.items) { const x = exampleOf(doc, sc.items, depth + 1, seen, budget); return x === null && !sc.items ? [] : [x]; }
  if (type === 'integer') return typeof sc.minimum === 'number' ? Math.ceil(sc.minimum) : 0;
  if (type === 'number') return typeof sc.minimum === 'number' ? sc.minimum : 0;
  if (type === 'boolean') return true;
  if (type === 'string') return FORMAT_EX[sc.format] || 'string';
  if (type === 'null') return null;
  return null;
}
const typeText = sc => {
  const ty = Array.isArray(sc.type) ? sc.type.join(' | ') : sc.type || (sc.properties ? 'object' : sc.items ? 'array' : '');
  return ty || (sc.oneOf ? 'oneOf' : sc.anyOf ? 'anyOf' : sc.enum ? 'enum' : 'any');
};

/* ====================================================================================================================
   On the sheet
   ==================================================================================================================== */
const OP_MAX = 400;      /* operations drawn at once (more come with a button) */
const SC_BUDGET = 3000;  /* rows one schema tree may draw */
const mdHtml = s => (s && R.md ? R.md.render(String(s)).html : '');
const pretty = (v, max = 20000) => { let j; try { j = JSON.stringify(v, (k, x) => (typeof x === 'number' && !isFinite(x) ? String(x) : x), 2); } catch { j = String(v); } if (j === undefined) j = 'null'; return j.length > max ? `${j.slice(0, max)}\n…` : j; };
const code = (text, lang = 'json') => `<pre class="api-code"><code>${R.md ? R.md.highlight(text, lang) : esc(text)}</code></pre>`;
const statusClass = c => (/^1/.test(c) ? 'i' : /^2/.test(c) ? 'ok' : /^3/.test(c) ? 'rd' : /^4/.test(c) ? 'warn' : /^5/.test(c) ? 'bad' : 'def');
const pathHtml = p => esc(p).replace(/\{([^}]+)\}/g, '<em class="api-pp">{$1}</em>');
const badge = method => `<span class="api-m m-${esc(method)}">${esc(method.toUpperCase())}</span>`;

/* a schema as a tree: one row per property, objects and lists open below their row */
function schemaHtml(doc, sc, o = {}) {
  /* rows: SC_BUDGET at most; merges (flat): 30 000 steps for the whole tree */
  const budget = o.budget || { n: 0 }, merges = { n: 0, max: 30000 };
  const row = (name, s0, required, depth, seen) => {
    if (++budget.n > SC_BUDGET || merges.n >= merges.max) { if (budget.over) return ''; budget.over = true; return `<div class="api-sr api-more">${t('The rest of this schema is too large to show.')}</div>`; }
    const raw = s0 && typeof s0 === 'object' ? s0 : {};
    let ref = isRef(raw) ? raw.$ref : null;
    if (ref && seen.has(ref)) return `<div class="api-sr" style="--d:${depth}">${name != null ? `<b class="api-pn">${esc(name)}</b>` : ''}<span class="api-ty ref">${esc(refName(ref))}</span><span class="api-cyc">${t('(circular)')}</span></div>`;
    const sc2 = flatIn(doc, raw, seen, merges);
    if (sc2.external) return `<div class="api-sr" style="--d:${depth}">${name != null ? `<b class="api-pn">${esc(name)}</b>` : ''}<span class="api-ty ref" title="${esc(sc2.external)}">${esc(sc2.external)}</span><span class="api-cyc">${t('(in another file, not opened)')}</span></div>`;
    if (sc2.circular) return `<div class="api-sr" style="--d:${depth}">${name != null ? `<b class="api-pn">${esc(name)}</b>` : ''}<span class="api-ty ref">${esc(refName(sc2.circular))}</span><span class="api-cyc">${t('(circular)')}</span></div>`;
    const seen2 = ref ? new Set(seen).add(ref) : seen;
    const ty = typeText(sc2), chips = [];
    if (sc2.format) chips.push(`<span class="api-ch">${esc(sc2.format)}</span>`);
    if (sc2.nullable || (Array.isArray(sc2.type) && sc2.type.includes('null'))) chips.push(`<span class="api-ch">${t('nullable')}</span>`);
    if (sc2.readOnly) chips.push(`<span class="api-ch">${t('read-only')}</span>`);
    if (sc2.writeOnly) chips.push(`<span class="api-ch">${t('write-only')}</span>`);
    if (sc2.deprecated) chips.push(`<span class="api-ch bad">${t('deprecated')}</span>`);
    const lim = [];
    const n = (k, label) => { if (typeof sc2[k] === 'number') lim.push(`${label} ${R.num ? R.num(sc2[k], Number.isInteger(sc2[k]) ? 0 : 2) : sc2[k]}`); };
    n('minimum', sc2.exclusiveMinimum === true ? '>' : '≥'); n('exclusiveMinimum', '>'); n('maximum', sc2.exclusiveMaximum === true ? '<' : '≤'); n('exclusiveMaximum', '<');
    if (typeof sc2.minLength === 'number') lim.push(t('{n}+ characters', { n: sc2.minLength }));
    if (typeof sc2.maxLength === 'number') lim.push(t('up to {n} characters', { n: sc2.maxLength }));
    if (typeof sc2.minItems === 'number') lim.push(t('{n}+ items', { n: sc2.minItems }));
    if (typeof sc2.maxItems === 'number') lim.push(t('up to {n} items', { n: sc2.maxItems }));
    if (sc2.uniqueItems) lim.push(t('unique items'));
    if (sc2.pattern) lim.push(`<code>${esc(sc2.pattern)}</code>`);
    if (sc2.default !== undefined) lim.push(t('default: {value}', { value: `<code>${esc(pretty(sc2.default, 200))}</code>` }));
    const enumHtml = Array.isArray(sc2.enum) ? `<span class="api-enum">${sc2.enum.slice(0, 60).map(x => `<code>${esc(x === null ? 'null' : typeof x === 'object' ? pretty(x, 80) : String(x))}</code>`).join('')}${sc2.enum.length > 60 ? `<span>${t('and {n} more', { n: sc2.enum.length - 60 })}</span>` : ''}</span>` : '';
    const nameHtml = name != null ? `<b class="api-pn">${esc(name)}${required ? `<i class="api-req" title="${t('Required')}" aria-label="${t('Required')}">*</i>` : ''}</b>` : '';
    const refHtml = sc2.refName ? `<span class="api-ty ref">${esc(sc2.refName)}</span>` : '';
    const desc = sc2.description ? `<div class="api-sd">${esc(sc2.description).replace(/\n/g, '<br>')}</div>` : '';
    let kids = '';
    if (depth < 14) {
      const props = Object.entries(obj(sc2.properties)), req = new Set(arr(sc2.required));
      for (const [k, p] of props.slice(0, 300)) kids += row(k, p, req.has(k), depth + 1, seen2);
      if (props.length > 300) kids += `<div class="api-sr api-more" style="--d:${depth + 1}">${t('and {n} more', { n: props.length - 300 })}</div>`;
      if (sc2.items) kids += row(t('each item'), sc2.items, false, depth + 1, seen2);
      if (sc2.additionalProperties && typeof sc2.additionalProperties === 'object') kids += row(t('any other key'), sc2.additionalProperties, false, depth + 1, seen2);
      for (const key of ['oneOf', 'anyOf']) {
        if (!Array.isArray(sc2[key])) continue;
        kids += `<div class="api-sr api-alt" style="--d:${depth + 1}">${key === 'oneOf' ? t('One of:') : t('Any of:')}</div>`;
        sc2[key].slice(0, 40).forEach((alt, k) => { kids += row(`${k + 1}`, alt, false, depth + 2, seen2); });
      }
      if (sc2.not) kids += row(t('must not be'), sc2.not, false, depth + 1, seen2);
    } else kids = `<div class="api-sr api-more" style="--d:${depth + 1}">…</div>`;
    const tyHtml = refHtml && /^(object|any)$/.test(ty) ? refHtml : `${refHtml}<span class="api-ty">${esc(ty)}</span>`;
    return `<div class="api-sr" style="--d:${depth}">${nameHtml}${tyHtml}${chips.join('')}${lim.length ? `<span class="api-lim">${lim.join(' · ')}</span>` : ''}${enumHtml}${desc}</div>${kids}`;
  };
  return `<div class="api-schema">${row(o.name ?? null, sc, false, 0, new Set())}</div>`;
}
/* the examples of a body or a response: its own, or one made from its schema */
function examplesHtml(doc, media) {
  const out = [];
  if (media.example !== undefined) out.push(['', media.example]);
  for (const [k, ex] of Object.entries(obj(media.examples))) { const e = deref(doc, ex); out.push([str(e.summary) || k, e.value !== undefined ? e.value : e.externalValue ? t('In another file: {name}', { name: String(e.externalValue) }) : e]); }
  if (!out.length && media.schema) { const x = exampleOf(doc, media.schema); if (x !== null && x !== undefined) out.push([t('Made from the schema'), x]); }
  return out.slice(0, 8).map(([label, v]) => `<div class="api-ex">${label ? `<small>${esc(label)}</small>` : ''}${code(typeof v === 'string' ? v : pretty(v), typeof v === 'string' ? '' : 'json')}</div>`).join('');
}
function contentHtml(doc, content) {
  return content.slice(0, 12).map(([ct, media0]) => {
    const media = obj(media0);
    return `<div class="api-ct"><span class="api-mt">${esc(ct)}</span>${media.schema ? schemaHtml(doc, media.schema) : ''}${examplesHtml(doc, media)}</div>`;
  }).join('');
}
const schemeText = (m, name) => {
  const s0 = (m.schemes.find(([k]) => k === name) || [])[1]; if (!s0) return name;
  if (s0.type === 'http') return `${name} · ${/^bearer$/i.test(s0.scheme) ? t('bearer token') : str(s0.scheme)}`;
  if (s0.type === 'apiKey') return `${name} · ${t('key in {place} “{name}”', { place: str(s0.in), name: str(s0.name) })}`;
  if (s0.type === 'oauth2') return `${name} · OAuth 2`;
  if (s0.type === 'openIdConnect') return `${name} · OpenID Connect`;
  if (s0.type === 'basic') return `${name} · ${t('user and password')}`;
  return `${name} · ${str(s0.type)}`;
};
function securityHtml(m, sec, noAuth) {
  if (!Array.isArray(sec)) return '';
  if (!sec.length || sec.every(x => !Object.keys(obj(x)).length)) return sec.length || noAuth ? `<p class="api-sec">${ICON('shield')}<span>${t('No authentication needed')}</span></p>` : '';
  return `<p class="api-sec">${ICON('shield')}<span>${sec.map(req => Object.entries(obj(req)).map(([k, scopes]) => `${esc(schemeText(m, k))}${arr(scopes).length ? ` <small>(${arr(scopes).map(esc).join(', ')})</small>` : ''}`).join(' + ')).join(` <i>${t('or')}</i> `)}</span></p>`;
}
/* inside an operation: drawn the first time it opens */
function opBody(m, o) {
  const doc = m.doc, h = [];
  if (o.description) h.push(`<div class="api-desc">${mdHtml(o.description)}</div>`);
  h.push(securityHtml(m, o.security, o.noAuth));
  if (o.params.length) {
    h.push(`<h4>${t('Parameters')}</h4><div class="api-tw"><table class="api-pt"><thead><tr><th>${t('Name')}</th><th>${t('In')}</th><th>${t('Type')}</th><th>${t('Description')}</th></tr></thead><tbody>${o.params.map(p => {
      const sc = flat(doc, p.schema || p), base = typeText(sc) + (sc.format ? ` (${sc.format})` : ''), ty = sc.items ? t('{type} of {items}', { type: base, items: typeText(flat(doc, sc.items)) }) : base;
      const extra = [Array.isArray(sc.enum) ? t('one of: {values}', { values: sc.enum.slice(0, 30).map(x => `<code>${esc(String(x))}</code>`).join(' ') }) : '', sc.default !== undefined ? t('default: {value}', { value: `<code>${esc(pretty(sc.default, 120))}</code>` }) : '', p.example !== undefined ? t('example: {value}', { value: `<code>${esc(pretty(p.example, 120))}</code>` }) : ''].filter(Boolean).join(' · ');
      return `<tr><td><b class="api-pn">${esc(str(p.name) || p.missing || '?')}${p.required ? `<i class="api-req" title="${t('Required')}" aria-label="${t('Required')}">*</i>` : ''}</b>${p.deprecated ? ` <span class="api-ch bad">${t('deprecated')}</span>` : ''}</td><td><span class="api-in">${esc(str(p.in))}</span></td><td><code>${esc(ty)}</code></td><td>${p.description ? esc(p.description).replace(/\n/g, '<br>') : ''}${extra ? `<div class="api-pe">${extra}</div>` : ''}</td></tr>`;
    }).join('')}</tbody></table></div>`);
  }
  if (o.body) h.push(`<h4>${t('Request body')}${o.body.required ? ` <span class="api-ch">${t('required')}</span>` : ''}</h4>${o.body.description ? `<p class="api-p">${esc(o.body.description)}</p>` : ''}${contentHtml(doc, o.body.content)}`);
  if (o.responses.length) {
    h.push(`<h4>${t('Responses')}</h4>${o.responses.map(r => `<details class="api-resp"${/^2/.test(r.code) ? ' open' : ''}><summary><span class="api-st s-${statusClass(r.code)}">${esc(r.code === 'default' ? t('Any other') : r.code)}</span><span>${esc(r.description)}</span></summary><div class="api-rb">
      ${r.headers.length ? `<div class="api-hd"><small>${t('Headers')}</small>${r.headers.map(([k, hd]) => `<p><code>${esc(k)}</code> ${esc(typeText(flat(doc, hd.schema || hd)))}${hd.description ? ` · ${esc(hd.description)}` : ''}</p>`).join('')}</div>` : ''}
      ${r.content.length ? contentHtml(doc, r.content) : `<p class="api-p api-none">${t('No body')}</p>`}</div></details>`).join('')}`);
  }
  return h.join('');
}
function opRow(o, id) {
  return `<details class="api-op${o.deprecated ? ' dep' : ''}" data-op="${o.i}"${id ? ` id="${id}"` : ''}><summary>${badge(o.method)}<span class="api-path">${pathHtml(o.path)}</span><span class="api-sum">${esc(o.summary)}</span>${o.deprecated ? `<span class="api-ch bad">${t('deprecated')}</span>` : ''}${o.operationId ? `<code class="api-oid">${esc(o.operationId)}</code>` : ''}</summary><div class="api-ob"></div></details>`;
}

function render(d, ctx, plain) {
  if (!d || typeof d.src !== 'string' || !detect(d.src, d.name)) return null;
  let A = d.api && d.api.src === d.src ? d.api : null;
  if (!A) {
    A = { src: d.src };
    try { const doc = parse(d.src, d.name); A.m = doc ? model(doc) : null; } catch (e) { A.err = e; }
    d.api = A;
  }
  if (!A.m && !A.err) return null;
  const yamlFile = R.ext(d.name) !== 'json';
  if (d.apiOff || A.err) {
    plain();
    const pg = ctx.body.querySelector('.pg');
    if (pg) {
      const bar = document.createElement('div'); bar.className = 'api-off';
      bar.innerHTML = A.err ? `${ICON('x')}<span>${esc(t('It looks like an OpenAPI document, but StellarVisor couldn’t read it ({where}).', { where: A.err.line ? t('line {n}', { n: A.err.line }) : A.err.message }))}</span>`
        : `${ICON('link')}<span>${t('An OpenAPI document')}</span><button class="btn sec sm" data-apion>${ICON('eye')}${t('Show the API reference')}</button>`;
      pg.prepend(bar);
      const b = bar.querySelector('[data-apion]');
      if (b) b.addEventListener('click', () => { d.apiOff = false; R.sound && R.sound('tab_switch'); ctx.redraw(); requestAnimationFrame(() => { const nb = ctx.body.querySelector('[data-apioff]'); if (nb) nb.focus({ preventScroll: true }); }); });
    }
    return {};
  }
  const m = A.m, ui = d.apiUi || (d.apiUi = { q: '', shown: OP_MAX });
  const many = m.ops.length > OP_MAX;
  /* past OP_MAX endpoints only some are drawn: a search then draws the ones it finds (not only those already drawn) */
  const q0 = many ? fold(ui.q.trim()) : '', hit = o => !q0 || o.hay.includes(q0), pool = q0 ? m.ops.filter(hit).length : m.ops.length;
  let n = 0;
  /* each schema's one-line summary (its title or type) from a few merges of its own, out of a shared allowance; the
     merged schemas are kept, so a search (which draws the page again) doesn't merge them all again at every key */
  const sums = { n: 0, max: 60000 }, flats = m.sumFlat || (m.sumFlat = []);
  const sumOf = (sc, si) => { const f = flats[si] || (flats[si] = flatIn(m.doc, sc, undefined, sums, 40)); return f.title || typeText(f); };
  const tagsHtml = m.tags.map((tg, ti) => {
    const ops = tg.ops.map(o => { if (n >= ui.shown || !hit(o)) return ''; n++; return opRow(o, m.ops.length <= 300 ? `api-o-${o.i}-${ti}` : ''); }).join('');
    if (!ops) return '';
    return `<section class="api-tag" id="api-t-${ti}" data-tag="${ti}"><h2>${esc(tg.name || t('Other endpoints'))}<span class="api-cnt">${R.num ? R.num(tg.ops.length) : tg.ops.length}</span></h2>${tg.description ? `<div class="api-td">${mdHtml(tg.description)}</div>` : ''}<div class="api-ops">${ops}</div></section>`;
  }).join('');
  const info = [m.version ? `<span class="api-ch v">${esc(t('version {v}', { v: m.version }))}</span>` : '', `<span class="api-ch">${esc(m.spec)}</span>`,
    m.license.name ? `<span class="api-ch">${esc(m.license.name)}</span>` : '', m.contact.email ? `<a class="api-ch" href="mailto:${esc(m.contact.email)}">${esc(m.contact.email)}</a>` : m.contact.url && /^https?:/i.test(m.contact.url) ? `<a class="api-ch" href="${esc(m.contact.url)}" target="_blank" rel="noopener">${esc(m.contact.name || m.contact.url)}</a>` : ''].join('');
  ctx.body.className = 'pages';
  ctx.body.innerHTML = `<div class="pg md-body wide api-pg">
    <header class="api-head">
      <div class="api-ht"><h1>${esc(m.title)}</h1><div class="api-info">${info}</div></div>
      <button class="btn sec sm" data-apioff>${ICON(yamlFile ? 'code' : 'json')}${yamlFile ? t('Show as text') : t('Show as tree')}</button>
    </header>
    ${m.description ? `<div class="api-desc">${mdHtml(m.description)}</div>` : ''}
    ${m.servers.length ? `<div class="api-srv"><small>${m.servers.length === 1 ? t('Server') : t('Servers')}</small>${m.servers.slice(0, 20).map(x => `<p><code>${esc(x.url)}</code>${x.description ? ` <span>${esc(x.description)}</span>` : ''}</p>`).join('')}</div>` : ''}
    ${m.schemes.length ? `<div class="api-srv"><small>${t('Authentication')}</small>${m.schemes.slice(0, 20).map(([k]) => `<p>${ICON('shield')}<span>${esc(schemeText(m, k))}</span></p>`).join('')}</div>` : ''}
    <div class="api-bar"><label class="lg-q api-q">${ICON('search')}<input type="search" placeholder="${t('Find an endpoint')}" value="${esc(ui.q)}" spellcheck="false" aria-label="${t('Find an endpoint')}"></label><span class="api-found" aria-live="polite"></span></div>
    <div class="api-list">${tagsHtml || (q0 ? '' : `<div class="es es-sm"><b>${t('No endpoints')}</b><p>${t('This document describes no endpoints.')}</p></div>`)}
    ${many && ui.shown < pool ? `<p class="api-moreops"><button class="btn sec sm" data-apimore>${t('Show {n} more endpoints', { n: R.num ? R.num(Math.min(OP_MAX, pool - ui.shown)) : Math.min(OP_MAX, pool - ui.shown) })}</button></p>` : ''}</div>
    ${m.schemas.length ? `<section class="api-tag api-schemas" id="api-schemas"><h2>${t('Schemas')}<span class="api-cnt">${R.num ? R.num(m.schemas.length) : m.schemas.length}</span></h2>${m.schemas.slice(0, 2000).map(([k, sc], si) => `<details class="api-sch" data-sch="${si}" id="api-s-${si}"><summary><span class="api-ty ref">${esc(k)}</span><span class="api-sum">${esc(sumOf(sc, si))}</span></summary><div class="api-ob"></div></details>`).join('')}${m.schemas.length > 2000 ? `<p class="api-p api-none">${esc(t('and {n} more', { n: R.num ? R.num(m.schemas.length - 2000) : m.schemas.length - 2000 }))}</p>` : ''}</section>` : ''}
  </div>`;
  const root = ctx.body.querySelector('.api-pg');
  /* an operation or a schema is drawn the first time it opens */
  root.addEventListener('toggle', e => {
    const el = e.target; if (!el || el.tagName !== 'DETAILS') return;
    R.sound && R.sound(el.open ? 'toggle_on' : 'toggle_off');
    if (!el.matches('.api-op, .api-sch')) return;
    const body = el.querySelector(':scope > .api-ob');
    if (el.open && body && !body.childElementCount) {
      try {
        if (el.dataset.op != null) body.innerHTML = opBody(m, m.ops[+el.dataset.op]) || `<p class="api-p api-none">${t('Nothing more is said about this endpoint.')}</p>`;
        else { const [k] = m.schemas[+el.dataset.sch]; body.innerHTML = schemaHtml(m.doc, { $ref: m.schemaBase + k.replace(/~/g, '~0').replace(/\//g, '~1') }); }
      } catch (err) { body.innerHTML = `<p class="api-p api-none">${esc(t('This part can’t be shown: {why}', { why: String(err && err.message || err) }))}</p>`; }
      ctx.refind();
    }

  }, true);
  root.querySelector('[data-apioff]').addEventListener('click', () => { d.apiOff = true; R.sound && R.sound('tab_switch'); ctx.redraw(); requestAnimationFrame(() => { const nb = ctx.body.querySelector('[data-apion]'); if (nb) nb.focus({ preventScroll: true }); }); });
  const more = root.querySelector('[data-apimore]');
  if (more) more.addEventListener('click', () => { ui.shown += OP_MAX; R.sound && R.sound('click'); ctx.redraw(); });
  const q = root.querySelector('.api-q input'); let qt = 0;
  const filter = () => {
    const f = fold(ui.q.trim()); let hits = 0;
    root.querySelectorAll('.api-op').forEach(el => { const o = m.ops[+el.dataset.op], on = !f || o.hay.includes(f); el.hidden = !on; if (on) hits++; });
    if (many) hits = pool;   /* those drawn are the first of them */
    root.querySelectorAll('.api-list .api-tag').forEach(sec => { sec.hidden = !sec.querySelector('.api-op:not([hidden])'); });
    root.querySelector('.api-found').textContent = f ? (hits === 1 ? t('{n} endpoint', { n: 1 }) : t('{n} endpoints', { n: R.num ? R.num(hits) : hits })) : '';
    if (f && !hits && !root.querySelector('.api-list .api-nohit')) root.querySelector('.api-list').insertAdjacentHTML('afterbegin', `<div class="es es-sm api-nohit"><b>${t('No endpoints')}</b><p>${t('No endpoint matches the search.')}</p></div>`);
    const nh = root.querySelector('.api-nohit'); if (nh && (hits || !f)) nh.remove();
    ctx.refind();
  };
  /* while a word is being composed (Chinese, Japanese, Korean input) nothing is searched: drawing the page again would
     throw the composition away; its end searches */
  const search = e => {
    if (e.isComposing) return;
    clearTimeout(qt);
    qt = setTimeout(() => {
      if (!root.isConnected) return;
      ui.q = q.value;
      if (!many) { filter(); return; }
      /* the page drawn again with what the search finds; the box keeps the focus and the caret */
      const at = q.selectionStart; ui.shown = OP_MAX; ctx.redraw();
      const nq = ctx.body.querySelector('.api-q input'); if (nq) { nq.focus({ preventScroll: true }); try { nq.setSelectionRange(at, at); } catch { /* a search box without a caret */ } }
    }, many ? 150 : 90);
  };
  q.addEventListener('input', search);
  q.addEventListener('compositionend', search);
  if (ui.q) filter();
  /* the tags drawn (a long document draws its first endpoints, or those a search finds) */
  const toc = m.tags.map((tg, ti) => !root.querySelector(`#api-t-${ti}`) ? [] : [{ lv: 1, text: tg.name || t('Other endpoints'), id: `api-t-${ti}` }, ...(m.ops.length <= 300 ? tg.ops.map(o => ({ lv: 2, text: `${o.method.toUpperCase()} ${o.path}`, id: `api-o-${o.i}-${ti}` })) : [])]).flat();
  if (m.schemas.length) toc.push({ lv: 1, text: t('Schemas'), id: 'api-schemas' });
  const N = x => (R.num ? R.num(x) : String(x));
  return {
    stats: [[N(m.ops.length), m.ops.length === 1 ? t('endpoint') : t('endpoints')], [N(m.schemas.length), m.schemas.length === 1 ? t('schema') : t('schemas')], [m.spec.replace(/^(OpenAPI|Swagger) /, ''), m.v3 ? 'OpenAPI' : 'Swagger', m.spec]],
    toc,
  };
}

/* ---------- the preview's sample (Documents › Projects › StellarVisor › petstore.yaml) ---------- */
const SAMPLE = `openapi: 3.0.3
info:
  title: Stellar Pet Store
  version: 1.4.0
  description: |
    A small pet store to show how **StellarVisor** reads an OpenAPI document.

    Every endpoint lists its parameters, what it takes and what it answers.
  license:
    name: MIT
  contact:
    email: api@example.com
servers:
  - url: https://api.example.com/v1
    description: Production
  - url: http://localhost:8080/v1
    description: On your PC
tags:
  - name: pets
    description: Everything about the pets in the store
  - name: orders
    description: Buying a pet
  - name: users
    description: People who buy pets
security:
  - bearerAuth: []
paths:
  /pets:
    get:
      tags: [pets]
      summary: List the pets
      operationId: listPets
      parameters:
        - $ref: '#/components/parameters/Limit'
        - name: status
          in: query
          description: Only pets with this status
          schema:
            type: string
            enum: [available, pending, sold]
            default: available
      responses:
        '200':
          description: A page of pets
          headers:
            X-Next-Page:
              description: Where the next page starts
              schema:
                type: string
          content:
            application/json:
              schema:
                type: array
                items:
                  $ref: '#/components/schemas/Pet'
        default:
          $ref: '#/components/responses/Error'
    post:
      tags: [pets]
      summary: Add a pet
      operationId: addPet
      requestBody:
        required: true
        content:
          application/json:
            schema:
              $ref: '#/components/schemas/NewPet'
            examples:
              cat:
                summary: A cat
                value: { name: Luna, kind: cat, tags: [indoor, calm] }
      responses:
        '201':
          description: The pet, as saved
          content:
            application/json:
              schema:
                $ref: '#/components/schemas/Pet'
        '422':
          $ref: '#/components/responses/Error'
  /pets/{petId}:
    parameters:
      - name: petId
        in: path
        required: true
        description: The pet's number
        schema: { type: integer, format: int64, minimum: 1 }
    get:
      tags: [pets]
      summary: One pet
      operationId: getPet
      responses:
        '200':
          description: The pet
          content:
            application/json:
              schema:
                $ref: '#/components/schemas/Pet'
        '404':
          $ref: '#/components/responses/Error'
    delete:
      tags: [pets]
      summary: Remove a pet
      operationId: deletePet
      deprecated: true
      responses:
        '204':
          description: Removed
  /orders:
    post:
      tags: [orders]
      summary: Place an order
      operationId: placeOrder
      requestBody:
        content:
          application/json:
            schema:
              $ref: '#/components/schemas/Order'
      responses:
        '201':
          description: The order
          content:
            application/json:
              schema:
                $ref: '#/components/schemas/Order'
  /users/me:
    get:
      tags: [users]
      summary: Who you are
      operationId: me
      responses:
        '200':
          description: Your account
          content:
            application/json:
              schema:
                $ref: '#/components/schemas/User'
  /health:
    get:
      summary: Is the service up?
      security: []
      responses:
        '200':
          description: It is
          content:
            text/plain:
              example: ok
components:
  securitySchemes:
    bearerAuth:
      type: http
      scheme: bearer
  parameters:
    Limit:
      name: limit
      in: query
      description: How many to return
      schema: { type: integer, minimum: 1, maximum: 100, default: 20 }
  responses:
    Error:
      description: Something went wrong
      content:
        application/json:
          schema:
            $ref: '#/components/schemas/Error'
  schemas:
    NewPet:
      type: object
      required: [name, kind]
      properties:
        name: { type: string, maxLength: 60, example: Luna }
        kind: { type: string, enum: [cat, dog, bird, fish] }
        tags:
          type: array
          items: { type: string }
    Pet:
      allOf:
        - $ref: '#/components/schemas/NewPet'
        - type: object
          required: [id]
          properties:
            id: { type: integer, format: int64, readOnly: true, example: 42 }
            status: { type: string, enum: [available, pending, sold] }
            born: { type: string, format: date, nullable: true }
    Order:
      type: object
      properties:
        id: { type: integer, readOnly: true }
        pet: { $ref: '#/components/schemas/Pet' }
        buyer: { $ref: '#/components/schemas/User' }
        placed: { type: string, format: date-time }
    User:
      type: object
      properties:
        name: { type: string, example: Ana Ruiz }
        email: { type: string, format: email }
        orders:
          type: array
          items: { $ref: '#/components/schemas/Order' }
    Error:
      type: object
      required: [code, message]
      properties:
        code: { type: integer, example: 404 }
        message: { type: string, example: Not found }
`;
if (R.DOCS) R.DOCS['petstore.yaml'] = SAMPLE;

R.openapi = { yaml, detect, parse, resolve, deref, model, flat, exampleOf, schemaHtml, opBody, render, SAMPLE };
})();
