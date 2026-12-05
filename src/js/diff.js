/* StellarVisor · diffs and patches (.diff, .patch). Read-only.
   A reader of its own for unified diffs: what git diff, git format-patch (one commit or a series, with its author,
   date and message), git log -p and diff -u write. Each file with its status (added, deleted, renamed, copied, its
   mode changed, binary), git's quoted paths (octal bytes of a name in UTF-8), /dev/null, hunks counted line by line
   (a line that starts with "---" inside a hunk stays a line) with a fallback when the counts lie, "\ No newline at end
   of file", combined merge diffs (--cc). On the sheet: side by side or unified, each side in the colours of its
   language (R.md.highlightLines over the whole hunk, so a comment over several lines keeps its colour), the words that
   changed inside a changed line marked (a diff of the line's words, when the two lines are alike enough), files that
   fold, and the outline to go from one file to the next. A big patch draws a file's lines as it comes near the screen
   (and the rest little by little), so it never freezes. The parser is pure (tools/test.mjs). */
'use strict';
(() => {
const R = window.R = window.R || {};
const t = (s, v) => R.t(s, v);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const ICON = n => (R.ic ? R.ic(n) : '');

/* ---------- reading a patch ---------- */
/* git writes a path with unusual bytes in quotes, C escapes and octal bytes: "caf\303\251.txt" */
const enc8 = new TextEncoder();
function unquote(s) {
  s = String(s);
  if (!s.startsWith('"')) return s;
  const bytes = [];
  for (let i = 1; i < s.length; i++) {
    const c = s[i];
    if (c === '"') break;
    if (c === '\\' && i + 1 < s.length) {
      const n = s[++i];
      if (/[0-7]/.test(n)) { let o = n; while (o.length < 3 && /[0-7]/.test(s[i + 1] || '')) o += s[++i]; bytes.push(parseInt(o, 8) & 255); }
      else bytes.push(({ n: 10, t: 9, r: 13, a: 7, b: 8, f: 12, v: 11 })[n] ?? n.charCodeAt(0) & 255);
      continue;
    }
    const cp = s.codePointAt(i); if (cp > 0xffff) i++;
    for (const x of enc8.encode(String.fromCodePoint(cp))) bytes.push(x);
  }
  return new TextDecoder().decode(new Uint8Array(bytes));
}
/* the path of a ---/+++ line: quoted, or up to the tab before diff -u's time stamp */
const pathOf = s => { s = String(s).replace(/^\s+/, ''); return s.startsWith('"') ? unquote(s) : s.split('\t')[0].replace(/\s+$/, ''); };
/* "a/x b/y" of a diff --git line (quoted or not; unquoted names with spaces are split where the two halves agree) */
function gitPaths(rest) {
  rest = rest.trim();
  if (rest.startsWith('"')) { let e = 1; while (e < rest.length && rest[e] !== '"') e += rest[e] === '\\' ? 2 : 1; return [unquote(rest.slice(0, e + 1)), pathOf(rest.slice(e + 1))]; }
  /* each space in turn; the halves are compared only where their lengths agree, so a line of many spaces stays quick */
  const preA = rest.startsWith('a/') ? 2 : 0;
  for (let sp = rest.indexOf(' '); sp >= 0; sp = rest.indexOf(' ', sp + 1)) {
    const la = sp - (sp >= 2 ? preA : 0), lb = rest.length - sp - 1 - (rest.startsWith('b/', sp + 1) ? 2 : 0);
    if (la !== lb) continue;
    const a = rest.slice(0, sp), b = rest.slice(sp + 1); if (a.replace(/^a\//, '') === b.replace(/^b\//, '')) return [a, b];
  }
  const k = rest.indexOf(' b/'); if (k > 0) return [rest.slice(0, k), rest.slice(k + 1)];
  const m = /^(\S+) (.+)$/.exec(rest); return m ? [m[1], m[2]] : [rest, rest];
}
const strip = (p, pre) => (p === '/dev/null' ? '' : pre && p.startsWith(pre) ? p.slice(pre.length) : p);
/* =?utf-8?q?...?= in a format-patch's Subject or From */
const words = s => String(s || '').replace(/\?=\s+=\?/g, '?==?').replace(/=\?([^?]+)\?([BbQq])\?([^?]*)\?=/g, (_, cs, enc, x) => {
  let b;
  if (/b/i.test(enc)) { try { b = Uint8Array.from(atob(x), c => c.charCodeAt(0)); } catch { return x; } }
  else b = Uint8Array.from(x.replace(/_/g, ' ').replace(/=([0-9A-Fa-f]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16))), c => c.charCodeAt(0) & 255);
  try { return new TextDecoder(cs.trim().toLowerCase()).decode(b); } catch { return new TextDecoder().decode(b); }
});
const HUNK = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@(.*)$/;
const MAX_LINES = 2e6;

function parse(text) {
  const L = String(text).replace(/^﻿/, '').split(/\r?\n/);
  if (L.length > MAX_LINES) throw new Error(t('This patch is too long to show ({n} lines).', { n: L.length }));
  const files = [], commits = [];
  let cur = null, i = 0;
  const file = (o = {}) => { cur = Object.assign({ old: '', new: '', status: 'modified', hunks: [], adds: 0, dels: 0, binary: false, combined: false, mode: null, sim: null, git: false, commit: commits.length - 1 }, o); files.push(cur); return cur; };
  /* a commit: format-patch's mail headers, or git log's "commit <sha>" */
  function commit() {
    const c = { sha: '', author: '', date: '', subject: '', body: [], files: 0 };
    const first = L[i++];
    if (first.startsWith('commit ')) {
      c.sha = first.slice(7).trim().split(' ')[0];
      while (i < L.length && /^[A-Z][\w-]*:/.test(L[i])) { const m = /^([\w-]+):\s*(.*)$/.exec(L[i++]); if (m[1] === 'Author') c.author = m[2]; else if (m[1] === 'Date' || m[1] === 'AuthorDate') c.date = m[2]; }
      if (L[i] === '') i++;
      while (i < L.length && (L[i].startsWith('    ') || L[i] === '')) { if (L[i] === '' && L[i + 1] !== undefined && !L[i + 1].startsWith('    ')) { i++; break; } c.body.push(L[i++].slice(4)); }
    } else {
      c.sha = first.slice(5).trim().split(' ')[0];
      const h = {};
      while (i < L.length && L[i] !== '') { let line = L[i++]; while (i < L.length && /^[ \t]/.test(L[i])) line += ` ${L[i++].trim()}`; const m = /^([\w-]+):\s*(.*)$/.exec(line); if (m) h[m[1].toLowerCase()] = m[2]; }
      c.author = words(h.from); c.date = h.date || '';
      c.subject = words(h.subject || '').replace(/^\s*\[[^\]]*PATCH[^\]]*\]\s*/i, '');
      i++;
      while (i < L.length && L[i] !== '---' && !L[i].startsWith('diff ') && !/^From [0-9a-f]{7,40} /.test(L[i])) c.body.push(L[i++]);
      /* the diffstat after "---" is skipped: the files say it themselves */
      if (L[i] === '---') { i++; while (i < L.length && !L[i].startsWith('diff ') && !L[i].startsWith('--- ') && !/^From [0-9a-f]{7,40} /.test(L[i])) i++; }
    }
    while (c.body.length && !c.body[c.body.length - 1].trim()) c.body.pop();
    while (c.body.length && !c.body[0].trim()) c.body.shift();
    if (!c.subject && c.body.length) c.subject = c.body.shift().trim();
    while (c.body.length && !c.body[0].trim()) c.body.shift();
    commits.push(c);
    cur = null;
  }
  function hunk(m) {
    const h = { os: +m[1], ol: m[2] == null ? 1 : +m[2], ns: +m[3], nl: m[4] == null ? 1 : +m[4], head: m[5].trim(), lines: [] };
    let o = h.os, n = h.ns, needO = h.ol, needN = h.nl;
    i++;
    while (i < L.length && (needO > 0 || needN > 0)) {
      const l = L[i], c = l[0];
      if (c === '\\') { if (h.lines.length) h.lines[h.lines.length - 1].noeol = true; i++; continue; }
      if (c === '+') { h.lines.push({ t: '+', s: l.slice(1), o: null, n: n++ }); needN--; cur.adds++; }
      else if (c === '-') { h.lines.push({ t: '-', s: l.slice(1), o: o++, n: null }); needO--; cur.dels++; }
      else if (c === ' ' || (l === '' && i < L.length - 1)) { h.lines.push({ t: ' ', s: l.slice(1), o: o++, n: n++ }); needO--; needN--; }
      else break;  /* the counts said more lines than there are: the hunk ends here */
      i++;
    }
    if (i < L.length && L[i][0] === '\\') { if (h.lines.length) h.lines[h.lines.length - 1].noeol = true; i++; }
    cur.hunks.push(h);
  }
  /* a merge's combined diff (@@@ -a,b -c,d +e,f @@@): a line is added if one of its columns says +, removed if one says - */
  function combined(head) {
    const cols = (head.match(/^@+/) || ['@@@'])[0].length - 1;
    const m = /\+(\d+)/.exec(head.replace(/^@+/, '')), h = { os: 0, ol: 0, ns: m ? +m[1] : 1, nl: 0, head: head.replace(/^@+[^@]*@+/, '').trim(), lines: [], cc: true };
    let n = h.ns; i++;
    while (i < L.length && L[i].length >= cols && /^[ +-]+$/.test(L[i].slice(0, cols))) {
      const mk = L[i].slice(0, cols), s = L[i].slice(cols);
      if (mk.includes('-')) { h.lines.push({ t: '-', s, o: null, n: null }); cur.dels++; }
      else { h.lines.push({ t: mk.includes('+') ? '+' : ' ', s, o: null, n: n++ }); if (mk.includes('+')) cur.adds++; }
      i++;
    }
    cur.hunks.push(h);
  }
  while (i < L.length) {
    const l = L[i];
    if (/^From [0-9a-f]{7,40} /.test(l) || /^commit [0-9a-f]{7,40}\b/.test(l)) { commit(); continue; }
    if (l.startsWith('diff --git ') || l.startsWith('diff --cc ') || l.startsWith('diff --combined ')) {
      const git = l.startsWith('diff --git '), [a, b] = git ? gitPaths(l.slice(11)) : [l.replace(/^diff --\w+ /, ''), l.replace(/^diff --\w+ /, '')];
      file({ old: strip(pathOf(a), 'a/'), new: strip(pathOf(b), 'b/'), git: true, combined: !git });
      i++;
      while (i < L.length && !L[i].startsWith('@@') && !L[i].startsWith('diff ') && !/^From [0-9a-f]{7,40} /.test(L[i])) {
        const x = L[i];
        if (x.startsWith('--- ')) { const p = pathOf(x.slice(4)); if (p === '/dev/null') cur.status = 'added'; else cur.old = strip(p, 'a/'); }
        else if (x.startsWith('+++ ')) { const p = pathOf(x.slice(4)); if (p === '/dev/null') cur.status = 'deleted'; else cur.new = strip(p, 'b/'); }
        else if (x.startsWith('new file mode ')) { cur.status = 'added'; cur.mode = [null, x.slice(14).trim()]; }
        else if (x.startsWith('deleted file mode ')) { cur.status = 'deleted'; cur.mode = [x.slice(18).trim(), null]; }
        else if (x.startsWith('old mode ')) cur.mode = [x.slice(9).trim(), (cur.mode || [])[1] || null];
        else if (x.startsWith('new mode ')) cur.mode = [(cur.mode || [])[0] || null, x.slice(9).trim()];
        else if (x.startsWith('rename from ')) { cur.status = 'renamed'; cur.old = unquote(x.slice(12)); }
        else if (x.startsWith('rename to ')) { cur.status = 'renamed'; cur.new = unquote(x.slice(10)); }
        else if (x.startsWith('copy from ')) { cur.status = 'copied'; cur.old = unquote(x.slice(10)); }
        else if (x.startsWith('copy to ')) { cur.status = 'copied'; cur.new = unquote(x.slice(8)); }
        else if (/^(similarity|dissimilarity) index /.test(x)) cur.sim = parseInt(x.replace(/^\w+ index /, ''), 10);
        else if (/^Binary files .* differ$/.test(x) || x === 'GIT binary patch') { cur.binary = true; if (x === 'GIT binary patch') { i++; while (i < L.length && L[i] !== '' && !L[i].startsWith('diff ')) i++; continue; } }
        else if (x.trim() === '' && L[i + 1] !== undefined && L[i + 1].startsWith('diff ')) { i++; break; }
        i++;
      }
      continue;
    }
    /* diff -u, svn and anything else without git's header: a ---/+++ pair starts a file */
    if (l.startsWith('--- ') && i + 1 < L.length && L[i + 1].startsWith('+++ ')) {
      const a = pathOf(l.slice(4)), b = pathOf(L[i + 1].slice(4));
      const ab = a.startsWith('a/') && b.startsWith('b/');
      if (!(cur && cur.git && !cur.hunks.length && !cur.binary)) file();
      if (a === '/dev/null') cur.status = 'added'; else cur.old = ab ? a.slice(2) : a;
      if (b === '/dev/null') cur.status = 'deleted'; else cur.new = ab ? b.slice(2) : b;
      if (!cur.old) cur.old = cur.new; if (!cur.new) cur.new = cur.old;
      i += 2; continue;
    }
    if (l.startsWith('@@@')) { if (!cur) file(); cur.combined = true; combined(l); continue; }
    const m = HUNK.exec(l);
    if (m) { if (!cur) file(); hunk(m); continue; }
    if (/^Binary files (.+) and (.+) differ$/.test(l) && !cur) { const bm = /^Binary files (.+) and (.+) differ$/.exec(l); file({ old: strip(bm[1], 'a/'), new: strip(bm[2], 'b/'), binary: true }); i++; continue; }
    i++;
  }
  for (const f of files) { if (!f.new) f.new = f.old; if (!f.old) f.old = f.new; if (f.commit >= 0) commits[f.commit].files++; }
  return { files, commits, adds: files.reduce((s, f) => s + f.adds, 0), dels: files.reduce((s, f) => s + f.dels, 0) };
}

/* ---------- the words that changed inside a line ---------- */
const TOKEN = /[\p{L}\p{N}_]+|\s+|[^\p{L}\p{N}_\s]/gu;
/* [ranges in a, ranges in b] of the characters that differ (by words), or null when the lines are too different (or
   too long) for it to help. room: { cells } shared by a hunk's pairs, so a hunk of thousands of long changed lines
   stops comparing words (after under a second) instead of freezing the window */
let LCS = new Uint16Array(0);   /* the table of wordDiff, kept between calls (at most 401 × 401) */
function wordDiff(a, b, room) {
  if (a === b || a.length > 1500 || b.length > 1500) return null;
  const A = a.match(TOKEN) || [], B = b.match(TOKEN) || [];
  if (A.length > 400 || B.length > 400 || !A.length || !B.length) return null;
  if (room && (room.cells -= A.length * B.length) < 0) return null;
  const n = A.length, m = B.length;
  /* the words both lines start with (p) and end with (s) need no table: only the middle is compared word by word. The
     table's numbers are the same a full table would hold (in the middle, the middle's own plus the s words of the
     end; past it, what is left of those s words), so the marks are too */
  let p = 0; while (p < n && p < m && A[p] === B[p]) p++;
  let s = 0; while (s < n - p && s < m - p && A[n - 1 - s] === B[m - 1 - s]) s++;
  const ne = n - s, me = m - s, W = me - p + 1, H = ne - p + 1;
  if (LCS.length < H * W) LCS = new Uint16Array(Math.max(H * W, 4096));
  const T = LCS;
  T.fill(0, (H - 1) * W, H * W); for (let x = 0; x < H; x++) T[x * W + W - 1] = 0;
  for (let x = ne - 1; x >= p; x--) {
    const ax = A[x], r = (x - p) * W;
    for (let y = me - 1; y >= p; y--) { const i = r + y - p; T[i] = ax === B[y] ? T[i + W + 1] + 1 : Math.max(T[i + W], T[i + 1]); }
  }
  const at = (x, y) => (x < ne && y < me ? T[(x - p) * W + y - p] + s : s - Math.max(x - ne, y - me, 0));
  const ra = [], rb = []; let x = 0, y = 0, pa = 0, pb = 0, same = 0;
  const add = (r, s, e) => { if (e <= s) return; const last = r[r.length - 1]; if (last && last[1] === s) last[1] = e; else r.push([s, e]); };
  while (x < n && y < m) {
    if (A[x] === B[y]) { pa += A[x].length; pb += B[y].length; if (/\S/.test(A[x])) same += A[x].length; x++; y++; }
    else if (at(x + 1, y) >= at(x, y + 1)) { add(ra, pa, pa + A[x].length); pa += A[x++].length; }
    else { add(rb, pb, pb + B[y].length); pb += B[y++].length; }
  }
  while (x < n) { add(ra, pa, pa + A[x].length); pa += A[x++].length; }
  while (y < m) { add(rb, pb, pb + B[y].length); pb += B[y++].length; }
  /* alike enough: what stays is at least a third of the shorter line (spaces aside) */
  const short = Math.min(a.replace(/\s/g, '').length, b.replace(/\s/g, '').length);
  if (!short || same / short < .34) return null;
  return [ra, rb];
}
/* the ranges (characters of the line's text) marked inside its highlighted HTML: a mark is closed before each tag and
   opened again after it, so it never crosses a span */
function overlay(html, ranges) {
  if (!ranges || !ranges.length) return html;
  let out = '', pos = 0, ri = 0, open = false;
  for (let j = 0; j < html.length; j++) {
    if (html[j] === '<') { const e = html.indexOf('>', j); const tag = html.slice(j, e + 1); out += open ? `</mark>${tag}<mark class="dw">` : tag; j = e; continue; }
    let ch = html[j];
    if (ch === '&') { const e = html.indexOf(';', j); if (e > j && e - j < 10) { ch = html.slice(j, e + 1); j = e; } }
    while (ri < ranges.length && pos >= ranges[ri][1]) ri++;
    const inR = ri < ranges.length && pos >= ranges[ri][0];
    if (inR && !open) { out += '<mark class="dw">'; open = true; } else if (!inR && open) { out += '</mark>'; open = false; }
    out += ch; pos++;
  }
  return open ? `${out}</mark>` : out;
}

/* ---------- a hunk's rows, highlighted ---------- */
const HL_MAX = 4000;   /* lines per hunk side coloured; past it, plain text */
const HL_PIECE = 200;  /* lines of a side coloured at a time, as the rows come to them (R.md.lineHighlighter) */
function prepare(f, h) {
  if (h.html) return;
  const lang = R.md && R.md.langOf ? R.md.langOf(f.new || f.old) : '';
  const side = keep => { const idx = [], txt = []; h.lines.forEach((l, k) => { if (l.t === keep || l.t === ' ') { idx.push(k); txt.push(l.s); } }); return { idx, txt }; };
  const html = new Array(h.lines.length), hl = [];
  for (const keep of ['-', '+']) {
    const { idx, txt } = side(keep);
    /* each side coloured a piece at a time as the rows come to it (upTo): a hunk of thousands of lines coloured whole
       before its first row was most of the time its first piece took; the colours are the same */
    if (lang && txt.length < HL_MAX && R.md.lineHighlighter) { hl.push({ keep, idx, j: 0, next: R.md.lineHighlighter(txt.join('\n'), lang) }); continue; }
    const lines = lang && txt.length < HL_MAX && R.md.highlightLines ? R.md.highlightLines(txt.join('\n'), lang) : txt.map(esc);
    idx.forEach((k, j) => { if (h.lines[k].t === keep || keep === '+') html[k] = lines[j] ?? esc(h.lines[k].s); });
  }
  /* the changed lines in pairs (a run of removed lines, then the added ones): their changed words, found when the rows
     come to them (words), so a hunk of thousands of changed lines spreads that work over its pieces. The pairs are
     always compared in order, so the room they share runs out where it did when they were all compared at once */
  const pairs = [], of = new Int32Array(h.lines.length).fill(-1);
  for (let k = 0; k < h.lines.length;) {
    if (h.lines[k].t !== '-') { k++; continue; }
    let d = k; while (d < h.lines.length && h.lines[d].t === '-') d++;
    let a = d; while (a < h.lines.length && h.lines[a].t === '+') a++;
    for (let p = 0; p < Math.min(d - k, a - d); p++) { of[k + p] = of[d + p] = pairs.length >> 1; pairs.push(k + p, d + p); }
    k = a;
  }
  h.html = html;
  h.hl = hl.length ? hl : null;
  h.wd = pairs.length ? { pairs, of, next: 0, room: { cells: 8e6 } } : null;
}
/* the coloured lines of hunk h up to line k (the rows are drawn in order, and so are they) */
function upTo(h, k) {
  if (!h.hl) return;
  for (const s of h.hl) {
    while (s.j < s.idx.length && s.idx[s.j] <= k) {
      const got = s.next(HL_PIECE);
      for (const x of got) { const i = s.idx[s.j++]; if (h.lines[i].t === s.keep || s.keep === '+') h.html[i] = x; if (s.j >= s.idx.length) break; }
      /* (never fewer lines than the side has; if it were, the rest plain) */
      if (!got.length) for (; s.j < s.idx.length; s.j++) { const i = s.idx[s.j]; if (h.lines[i].t === s.keep || s.keep === '+') h.html[i] = esc(h.lines[i].s); }
    }
  }
  if (h.hl.every(s => s.j >= s.idx.length)) h.hl = null;
}
/* line k of hunk h with its changed words marked (and those of every pair before it) */
function marks(h, k) {
  const w = h.wd; if (!w || w.of[k] < w.next) return;
  for (const end = w.of[k]; w.next <= end; w.next++) {
    const x = w.pairs[2 * w.next], y = w.pairs[2 * w.next + 1];
    upTo(h, y);
    const r = wordDiff(h.lines[x].s, h.lines[y].s, w.room);
    if (r) { h.html[x] = overlay(h.html[x], r[0]); h.html[y] = overlay(h.html[y], r[1]); }
  }
  if (w.next * 2 >= w.pairs.length) h.wd = null;
}
const num = n => (n == null ? '' : ` data-n="${n}"`);
const SIGN = { '+': '+', '-': '−', ' ': '' };
const eol = () => `<span class="df-eol" title="${t('No newline at end of file')}">⏎̸</span>`;
/* one side of a side-by-side row: its number (the old one on the left, the new one on the right) and its text; cls
   "del" or "add" on a changed line */
const cell = (l, html, n, cls) => { const c = cls ? ` ${cls}` : ''; return `<td class="ln${c}"${num(n)}></td><td class="sg${c}" data-s="${SIGN[l.t]}"></td><td class="cd${c}">${html || '<br>'}${l.noeol ? eol() : ''}</td>`; };
const blank = '<td class="ln none"></td><td class="sg none"></td><td class="cd none"></td>';
/* a file's rows from the cursor c ({ h: its hunk, k: its line, p: how far into a run of changed lines, s: the hunk's
   head drawn }) on, at most `max` lines; c moves on (c.n: the lines drawn so far), and is done when h passes the last
   hunk. A file of a million lines is drawn this way a piece at a time, never as one table of a million rows */
function rows(f, split, c = { h: 0, k: 0, p: 0, s: false, n: 0 }, max = Infinity) {
  let out = '', n = 0;
  while (c.h < f.hunks.length && n < max) {
    const h = f.hunks[c.h], last = c.h ? f.hunks[c.h - 1] : null;
    prepare(f, h);
    if (!c.s) {
      const gap = last ? h.os - (last.os + last.ol) : h.os - 1;
      const head = `<span class="df-hr">@@ ${h.cc ? '' : `-${h.os},${h.ol} `}+${h.ns},${h.nl} @@</span>${h.head ? ` <span class="df-hs">${esc(h.head)}</span>` : ''}${gap > 0 && !h.cc ? `<span class="df-gap">${gap === 1 ? t('{n} unchanged line', { n: 1 }) : t('{n} unchanged lines', { n: R.num ? R.num(gap) : gap })}</span>` : ''}`;
      out += `<tr class="df-hh"><td colspan="${split ? 6 : 4}">${head}</td></tr>`;
      c.s = true; n++;
    }
    const L = h.lines, H = h.html;
    if (!split) {
      for (; c.k < L.length && n < max; c.k++, n++) { const l = L[c.k]; upTo(h, c.k); marks(h, c.k); out += `<tr class="${l.t === '+' ? 'add' : l.t === '-' ? 'del' : 'df-eq'}"><td class="ln"${num(l.o)}></td><td class="ln"${num(l.n)}></td><td class="sg" data-s="${SIGN[l.t]}"></td><td class="cd">${H[c.k] || '<br>'}${l.noeol ? eol() : ''}</td></tr>`; }
    } else {
      while (c.k < L.length && n < max) {
        const k = c.k, l = L[k];
        if (l.t === ' ') { upTo(h, k); out += `<tr class="df-eq">${cell(l, H[k], l.o)}${cell(l, H[k], l.n)}</tr>`; c.k++; n++; continue; }
        let d = k; while (d < L.length && L[d].t === '-') d++;
        let a = d; while (a < L.length && L[a].t === '+') a++;
        const nd = d - k, na = a - d, run = Math.max(nd, na);
        for (; c.p < run && n < max; c.p++, n++) {
          const p = c.p, x = p < nd ? k + p : -1, y = p < na ? d + p : -1;
          upTo(h, Math.max(x, y)); if (x >= 0) marks(h, x); if (y >= 0) marks(h, y);
          out += `<tr class="chg">${x >= 0 ? cell(L[x], H[x], L[x].o, 'del') : blank}${y >= 0 ? cell(L[y], H[y], L[y].n, 'add') : blank}</tr>`;
        }
        if (c.p >= run) { c.k = a === k ? k + 1 : a; c.p = 0; }
      }
    }
    if (c.k >= L.length) { c.h++; c.k = 0; c.p = 0; c.s = false; }
  }
  c.n += n;
  return out;
}
const lineCount = f => f.hunks.reduce((s, h) => s + h.lines.length + 1, 0);

/* ---------- on the sheet ---------- */
const STATUS = () => ({ added: t('Added'), deleted: t('Deleted'), renamed: t('Renamed'), copied: t('Copied'), modified: '' });
const modeText = m => {
  if (!m || !m[0] || !m[1] || m[0] === m[1]) return '';
  const x = s => /7[0-7][0-7]$/.test(s) || /[1357]$/.test(s.slice(-3, -2));
  return x(m[1]) && !x(m[0]) ? t('Now executable') : !x(m[1]) && x(m[0]) ? t('No longer executable') : t('Mode {from} → {to}', { from: m[0], to: m[1] });
};
const pathHtml = p => { const k = p.lastIndexOf('/'); return k < 0 ? `<strong>${esc(p)}</strong>` : `<span class="df-dir">${esc(p.slice(0, k + 1))}</span><strong>${esc(p.slice(k + 1))}</strong>`; };
const bar = f => { const tot = f.adds + f.dels; if (!tot) return ''; const g = Math.round(5 * f.adds / tot); return `<span class="df-bar" aria-hidden="true">${'<i class="add"></i>'.repeat(g)}${'<i class="del"></i>'.repeat(5 - g)}</span>`; };
const counts = f => `<span class="df-n"><i class="add">+${R.num ? R.num(f.adds) : f.adds}</i><i class="del">−${R.num ? R.num(f.dels) : f.dels}</i></span>`;
let WHEN = null;   /* one formatter for the commits' dates, made again only when the language changes */
const when = s => {
  const d = new Date(s); if (!s || isNaN(d)) return s;
  const l = R.i18n ? R.i18n.locale : 'en-US';
  if (!WHEN || WHEN.l !== l) WHEN = { l, f: new Intl.DateTimeFormat(l, { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' }) };
  return WHEN.f.format(d);
};
/* a commit message: plain paragraphs flow with the width; lists, indented lines and trailers stay as written */
const bodyHtml = lines => lines.join('\n').split(/\n[ \t]*\n/).filter(p => p.trim())
  .map(p => /^([ \t]|[-*•] |\d+[.)] |[\w-]+: )/m.test(p) ? `<p class="pre">${esc(p)}</p>` : `<p>${esc(p.replace(/\s*\n\s*/g, ' '))}</p>`).join('');
function commitCard(c, ci) {
  return `<section class="df-commit" id="dc-${ci}"><div class="df-ch">${ICON('edit')}<div><h2>${esc(c.subject || t('(No message)'))}</h2>
    <p class="df-cm">${c.author ? `<span>${esc(c.author.replace(/\s*<[^>]*>\s*$/, ''))}</span>` : ''}${c.date ? `<span>${esc(when(c.date))}</span>` : ''}${c.sha ? `<code title="${esc(c.sha)}">${esc(c.sha.slice(0, 10))}</code>` : ''}</p></div></div>
    ${c.body.length ? `<div class="df-cb">${bodyHtml(c.body)}</div>` : ''}</section>`;
}
function fileHead(f, i, ui) {
  const st = STATUS()[f.status], open = !ui.fold.has(i);
  const name = f.status === 'deleted' ? f.old : f.new;
  const notes = [st && `<span class="df-st ${f.status}">${st}${f.status === 'renamed' || f.status === 'copied' ? (f.sim != null ? ` · ${f.sim} %` : '') : ''}</span>`, f.binary && `<span class="df-st bin">${t('Binary')}</span>`, modeText(f.mode) && `<span class="df-st">${modeText(f.mode)}</span>`].filter(Boolean).join('');
  return `<header class="df-fh"><button class="tb df-fold" data-dfold="${i}" aria-expanded="${open}" aria-controls="df-b-${i}" title="${open ? t('Fold this file') : t('Unfold this file')}" aria-label="${open ? t('Fold {name}', { name: esc(name) }) : t('Unfold {name}', { name: esc(name) })}">${ICON('chev')}</button>
    ${R.fic ? R.fic(R.fileIcon(name)) : ''}<span class="df-path" title="${esc(name)}">${(f.status === 'renamed' || f.status === 'copied') && f.old !== f.new ? `<span class="df-from">${esc(f.old)} → </span>` : ''}${pathHtml(name)}</span>${notes}<span class="sb-sp"></span>${counts(f)}${bar(f)}</header>`;
}
const CHUNK = 1500;       /* lines of a file drawn at a time */
/* the room the lines not drawn yet take (each about 21 px high), so the scroll bar is about right */
const pend = (f, c) => c.h < f.hunks.length ? `<div class="df-wait df-pend" style="height:${Math.min(40000, Math.max(1, lineCount(f) - c.n) * 21)}px"></div>` : '';
/* each piece a table of its own (same columns): a piece added to one long table would make the browser lay the whole table out again */
const table = (split, rowsHtml) => `<table class="df-t ${split ? 'split' : 'uni'}"><colgroup>${split ? '<col class="c-ln"><col class="c-sg"><col><col class="c-ln"><col class="c-sg"><col>' : '<col class="c-ln"><col class="c-ln"><col class="c-sg"><col>'}</colgroup><tbody>${rowsHtml}</tbody></table>`;
/* a file's body with its first CHUNK lines (c: its cursor, see rows) */
function body(f, i, split, c) {
  if (f.binary && !f.hunks.length) return `<p class="df-empty">${t("A binary file: its bytes aren't shown.")}</p>`;
  if (!f.hunks.length) return `<p class="df-empty">${f.status === 'renamed' || f.status === 'copied' ? t('Only its name changed.') : f.mode ? t('Only its mode changed.') : t('No lines changed.')}</p>`;
  return table(split, rows(f, split, c, CHUNK)) + pend(f, c);
}
const LAZY_ROWS = 30000;  /* lines drawn little by little after the first screen; past it, only as they come near */
function render(d, ctx) {
  const V = d.view, ui = d.ui || (d.ui = { split: R.load ? R.load('sr.diffView', innerWidth >= 1180) : true, fold: new Set(), q: '' });
  const many = V.commits.length > 1;
  ctx.body.className = 'pages';
  let html = '', ci = -1;
  V.files.forEach((f, i) => {
    if (f.commit !== ci && f.commit >= 0) { ci = f.commit; html += commitCard(V.commits[ci], ci); }
    html += `<section class="df-file${ui.fold.has(i) ? ' folded' : ''}" id="df-${i}" data-df="${i}">${fileHead(f, i, ui)}<div class="df-body" id="df-b-${i}"${ui.fold.has(i) ? ' hidden' : ''}><div class="df-wait" style="height:${Math.min(40000, lineCount(f) * 21 + 4)}px"></div></div></section>`;
  });
  /* commits without files (an empty commit in a series) */
  const orphan = V.commits.map((c, k) => (c.files ? '' : commitCard(c, k))).join('');
  ctx.body.innerHTML = `<div class="pg md-body wide diff-pg">
    <header class="df-head">
      <div class="seg df-seg" role="group" aria-label="${t('How to show the changes')}"><i class="ind"></i><button data-dview="split" class="${ui.split ? 'on' : ''}" aria-pressed="${!!ui.split}">${t('Side by side')}</button><button data-dview="uni" class="${ui.split ? '' : 'on'}" aria-pressed="${!ui.split}">${t('Unified')}</button></div>
      <span class="df-sum">${V.files.length === 1 ? t('{n} file changed', { n: 1 }) : t('{n} files changed', { n: R.num ? R.num(V.files.length) : V.files.length })}</span>${counts(V)}
      <span class="sb-sp"></span>
      ${V.files.length > 1 ? `<button class="btn ghost sm" data-dfall="${ui.fold.size === V.files.length ? 'open' : 'fold'}">${ICON(ui.fold.size === V.files.length ? 'expand' : 'collapse')}${ui.fold.size === V.files.length ? t('Unfold all') : t('Fold all')}</button>` : ''}
    </header>
    ${orphan}${html || `<div class="es es-sm"><b>${t('No changes')}</b><p>${t('This patch has a message but no changed files.')}</p></div>`}
  </div>`;
  const root = ctx.body.querySelector('.diff-pg');
  requestAnimationFrame(() => { const seg = root.querySelector('.df-seg'), on = seg && seg.querySelector('button.on'), ind = seg && seg.querySelector('.ind'); if (on && ind && on.offsetWidth) { ind.style.width = `${on.offsetWidth}px`; ind.style.transform = `translateX(${on.offsetLeft - 3}px)`; } });
  /* each file's lines are drawn when it comes near the screen, and the rest little by little (Ctrl F then finds them);
     a long file a CHUNK of lines at a time, the next when the room left for them comes near */
  const drawn = new Set(), cur = new Map();
  let total = 0;
  const draw = i => {
    if (drawn.has(i) || ui.fold.has(i)) return; drawn.add(i);
    const box = root.querySelector(`#df-b-${i}`); if (!box) return;
    const c = { h: 0, k: 0, p: 0, s: false, n: 0 };
    box.innerHTML = body(V.files[i], i, ui.split, c); total += c.n;
    const p = box.querySelector('.df-pend'); if (p) { cur.set(i, c); if (io) io.observe(p); }
  };
  /* the next lines of file i, before the room kept for them */
  const more = i => {
    const c = cur.get(i), p = root.querySelector(`#df-b-${i} .df-pend`); if (!c || !p) return false;
    const f = V.files[i], n0 = c.n;
    p.insertAdjacentHTML('beforebegin', table(ui.split, rows(f, ui.split, c, CHUNK))); total += c.n - n0;
    if (c.h < f.hunks.length) { p.style.height = `${Math.min(40000, Math.max(1, lineCount(f) - c.n) * 21)}px`; return true; }
    if (io) io.unobserve(p); p.remove(); cur.delete(i); return false;
  };
  const scroller = (() => { for (let e = ctx.body.parentElement; e; e = e.parentElement) { const o = getComputedStyle(e).overflowY; if (o === 'auto' || o === 'scroll') return e; } return null; })();
  const io = typeof IntersectionObserver === 'function' ? new IntersectionObserver(es => {
    if (!root.isConnected) { io.disconnect(); return; }
    let any = false;
    for (const e of es) {
      if (!e.isIntersecting) continue;
      any = true;
      if (e.target.classList.contains('df-pend')) {
        const i = +e.target.closest('.df-file').dataset.df;
        /* still near after these lines: looked at again (observing anew reports where it is now) */
        if (more(i)) { io.unobserve(e.target); io.observe(e.target); }
      } else { draw(+e.target.dataset.df); io.unobserve(e.target); }
    }
    if (any) ctx.refind();
  }, { root: scroller, rootMargin: '1500px 0px' }) : null;
  root.querySelectorAll('.df-file').forEach(s => (io ? io.observe(s) : draw(+s.dataset.df)));
  if (!io) for (const i of [...cur.keys()]) while (more(i));
  let next = 0;
  const idle = () => {
    if (!root.isConnected) { if (io) io.disconnect(); return; }
    const t0 = performance.now();
    while (next < V.files.length && total < LAZY_ROWS && performance.now() - t0 < 12) {
      draw(next);
      if (cur.has(next) && more(next)) continue;   /* the same file again, till it is drawn or the time is up */
      next++;
    }
    if (next < V.files.length && total < LAZY_ROWS) setTimeout(idle, 30); else ctx.refind();
  };
  setTimeout(idle, 60);
  root.addEventListener('click', e => {
    const v = e.target.closest('[data-dview]');
    if (v) { const split = v.dataset.dview === 'split'; if (split !== ui.split) { ui.split = split; if (R.save) R.save('sr.diffView', split); R.sound && R.sound('tab_switch'); const f = document.activeElement === v; ctx.redraw(); if (f) { const b = ctx.body.querySelector(`[data-dview="${v.dataset.dview}"]`); if (b) b.focus({ preventScroll: true }); } } return; }
    const fb = e.target.closest('[data-dfold]');
    if (fb) {
      const i = +fb.dataset.dfold, sec = fb.closest('.df-file'), box = sec.querySelector('.df-body'), fold = !ui.fold.has(i);
      if (fold) ui.fold.add(i); else ui.fold.delete(i);
      sec.classList.toggle('folded', fold); box.hidden = fold; fb.setAttribute('aria-expanded', !fold);
      const name = sec.querySelector('.df-path').title;
      fb.title = fold ? t('Unfold this file') : t('Fold this file'); fb.setAttribute('aria-label', fold ? t('Unfold {name}', { name }) : t('Fold {name}', { name }));
      if (!fold) draw(i);
      R.sound && R.sound(fold ? 'toggle_off' : 'toggle_on');
      return;
    }
    const all = e.target.closest('[data-dfall]');
    if (all) { if (all.dataset.dfall === 'fold') V.files.forEach((_, i) => ui.fold.add(i)); else ui.fold.clear(); R.sound && R.sound(all.dataset.dfall === 'fold' ? 'toggle_off' : 'toggle_on'); ctx.redraw(); const b = ctx.body.querySelector('[data-dfall]'); if (b) b.focus({ preventScroll: true }); }
  });
  /* the outline: the commits of a series, then their files */
  const toc = [];
  let cc = -1;
  V.files.forEach((f, i) => {
    if (many && f.commit !== cc && f.commit >= 0) { cc = f.commit; toc.push({ lv: 1, text: V.commits[cc].subject || t('Commit {n}', { n: cc + 1 }), id: `dc-${cc}` }); }
    toc.push({ lv: many ? 2 : 1, text: (f.status === 'deleted' ? f.old : f.new) || t('(No name)'), id: `df-${i}` });
  });
  const n = x => (R.num ? R.num(x) : String(x));
  return {
    stats: [[n(V.files.length), V.files.length === 1 ? t('file changed') : t('files changed')], [`+${n(V.adds)}`, t('lines added'), V.adds === 1 ? t('{n} line added', { n: 1 }) : t('{n} lines added', { n: n(V.adds) })], [`−${n(V.dels)}`, t('lines removed'), V.dels === 1 ? t('{n} line removed', { n: 1 }) : t('{n} lines removed', { n: n(V.dels) })]],
    toc,
  };
}
function open(buf) {
  const dec = R.decodeText ? R.decodeText(buf) : { text: new TextDecoder().decode(buf) };
  const v = parse(dec.text);
  if (!v.files.length && !v.commits.length) throw new Error(t("It doesn't hold a diff StellarVisor can read."));
  v.enc = dec.enc;
  return v;
}

/* ---------- the preview's sample: a commit from git format-patch ---------- */
function sample() {
  const P = [
    'From 5b1e0c7d2a9f4e3b8c6d1a0f9e8d7c6b5a4f3e2d Mon Sep 17 00:00:00 2001',
    'From: Ana Ruiz <ana@example.com>',
    'Date: Tue, 1 Dec 2026 18:42:10 +0100',
    'Subject: [PATCH] Login: remember the last user and explain a locked account',
    '',
    'The login form now keeps the last user name, so signing in again takes one',
    'field instead of two. A locked account gets its own message instead of the',
    'generic "wrong password", and the session check moves to its own module.',
    '---',
    ' src/auth/login.js   | 21 +++++++++++++--------',
    ' src/auth/session.py | 12 ++++++++++++',
    ' styles/login.css    |  6 ++++--',
    ' 5 files changed, 34 insertions(+), 10 deletions(-)',
    '',
    'diff --git a/src/auth/login.js b/src/auth/login.js',
    'index 3c4f1a2..9e8b7d6 100644',
    '--- a/src/auth/login.js',
    '+++ b/src/auth/login.js',
    '@@ -1,9 +1,10 @@',
    " import { checkSession } from './session.js';",
    "+import { remember, recall } from './memory.js';",
    ' ',
    ' const MAX_TRIES = 5;',
    ' ',
    ' export function showLogin(form) {',
    "-  form.user.value = '';",
    '+  form.user.value = recall(\'last-user\') || \'\';',
    '   form.password.value = \'\';',
    '-  form.user.focus();',
    '+  (form.user.value ? form.password : form.user).focus();',
    ' }',
    '@@ -24,14 +25,20 @@ export async function signIn(form) {',
    '   const user = form.user.value.trim();',
    '   const reply = await fetch(\'/api/login\', {',
    "     method: 'POST',",
    '-    body: JSON.stringify({ user, password: form.password.value }),',
    '+    body: JSON.stringify({ user, password: form.password.value, remember: true }),',
    '   });',
    '   if (reply.ok) {',
    '+    remember(\'last-user\', user);',
    '     return checkSession();',
    '   }',
    '-  /* any failure is a wrong password */',
    "-  showError('Wrong user name or password');",
    '-  return null;',
    '+  /* a locked account says so; anything else is a wrong password */',
    '+  const { reason, minutes } = await reply.json();',
    "+  if (reason === 'locked') {",
    '+    showError(`Too many tries: try again in ${minutes} minutes`);',
    '+  } else {',
    "+    showError('Wrong user name or password');",
    '+  }',
    '+  return null;',
    ' }',
    ' ',
    ' function showError(text) {',
    'diff --git a/src/auth/session.py b/src/auth/session.py',
    'new file mode 100644',
    'index 0000000..4d2c1b0',
    '--- /dev/null',
    '+++ b/src/auth/session.py',
    '@@ -0,0 +1,12 @@',
    '+from datetime import datetime, timedelta',
    '+',
    '+SESSION_HOURS = 12',
    '+',
    '+',
    '+def is_valid(session):',
    '+    """A session lasts twelve hours from its last use."""',
    '+    if session is None:',
    '+        return False',
    '+    age = datetime.now() - session.last_used',
    '+    return age < timedelta(hours=SESSION_HOURS)',
    '+',
    'diff --git a/styles/login.css b/styles/login.css',
    'index 77a1c02..b1f9e44 100644',
    '--- a/styles/login.css',
    '+++ b/styles/login.css',
    '@@ -8,7 +8,9 @@ .login {',
    '   padding: 24px;',
    '   border-radius: 12px;',
    '-  background: #1b2a4a;',
    '+  background: #14203a;',
    '+  box-shadow: 0 8px 30px rgba(0, 0, 0, .35);',
    ' }',
    ' .login .error {',
    '-  color: #ff5c5c;',
    '+  color: #ff7a66;',
    '   font-weight: 600;',
    'diff --git a/docs/old-login.md b/docs/login.md',
    'similarity index 92%',
    'rename from docs/old-login.md',
    'rename to docs/login.md',
    'index 1a2b3c4..5d6e7f8 100644',
    '--- a/docs/old-login.md',
    '+++ b/docs/login.md',
    '@@ -1,4 +1,4 @@',
    '-# Signing in',
    '+# Signing in and staying signed in',
    ' ',
    ' Type your user name and your password, then press Enter.',
    ' After five wrong tries the account waits fifteen minutes.',
    'diff --git a/assets/lock.png b/assets/lock.png',
    'new file mode 100644',
    'index 0000000..e69de29',
    'Binary files /dev/null and b/assets/lock.png differ',
    '-- ',
    '2.47.1',
    ''];
  return new TextEncoder().encode(P.join('\n')).buffer;
}

R.diff = { parse, open, render, sample, wordDiff, overlay, unquote, rows };
})();
