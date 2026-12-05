/* StellarVisor · Markdown for the preview: a small CommonMark-ish renderer (headings, paragraphs, emphasis, links, code,
   lists with tasks, quotes, tables, rules) and a tiny highlighter in the Stellar palette. In the app this moves to Rust
   (pulldown-cmark for the document, tree-sitter grammars for the Code module's languages). */
'use strict';
(() => {
const esc = R.esc;
/* GitHub's anchors: accents off, letters of any script kept (a Russian or Japanese heading has its own anchor) */
const slug = s => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\p{L}\p{M}\p{N}\s_-]/gu, '').normalize('NFC').trim().replace(/\s+/g, '-') || 'seccion';
/* a link or image goes to the web, mail, a file next to the document or a place in it; anything else (javascript:,
   data:, even hidden behind tabs or control characters) goes nowhere */
const okUrl = u => { const c = String(u).replace(/[\u0000-\u0020\u007f-\u009f]/g, ''); return !/^[a-z][a-z0-9+.-]*:/i.test(c) || /^(https?|mailto):/i.test(c); };
const safeUrl = u => okUrl(u) ? u : '#';

/* HTML in a document (READMEs are full of it): a short list of harmless tags and attributes is kept, the rest is shown
   as text. Images keep their address in data-src: the reader decides what loads (a file next to the document does,
   the internet does not, js/app.js fixImages) */
const TAGS = new Set(['div', 'p', 'span', 'a', 'img', 'table', 'thead', 'tbody', 'tr', 'td', 'th', 'br', 'hr', 'b', 'strong', 'i', 'em', 'u', 's', 'del',
  'sub', 'sup', 'kbd', 'code', 'pre', 'details', 'summary', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'ul', 'ol', 'li', 'blockquote', 'picture', 'center', 'small', 'mark', 'figure', 'figcaption']);
const ATTRS = new Set(['align', 'width', 'height', 'src', 'alt', 'title', 'href', 'colspan', 'rowspan', 'open']);
function cleanTag(tag) {
  const m = /^<(\/?)([a-zA-Z][\w-]*)([^>]*)>$/.exec(tag); if (!m) return esc(tag);
  const name = m[2].toLowerCase(); if (!TAGS.has(name)) return esc(tag);
  if (m[1]) return `</${name}>`;
  let attrs = ''; const re = /([\w-]+)(?:\s*=\s*("[^"]*"|'[^']*'|[^\s"'>]+))?/g; let a;
  while ((a = re.exec(m[3]))) {
    const k = a[1].toLowerCase(); if (!ATTRS.has(k)) continue;
    const v = (a[2] || '').replace(/^["']|["']$/g, '');
    if ((k === 'src' || k === 'href') && !okUrl(v)) continue;
    attrs += ` ${name === 'img' && k === 'src' ? 'data-src' : k}="${esc(v)}"`;
  }
  return `<${name}${attrs}${name === 'a' ? ' target="_blank" rel="noopener"' : ''}>`;
}
/* the split is bounded (a '<' with no '>' after it never makes the line be scanned again and again) */
const htmlBlock = s => s.split(/(<\/?[a-zA-Z][^<>]{0,2000}>)/).map((p, i) => i % 2 ? cleanTag(p) : keepEntities(esc(p))).join('');
/* an HTML block starts only with a block-level tag; inline tags (<b>, <kbd>, <img>...) stay in their paragraph */
const BLOCK_TAGS = new Set(['div', 'p', 'table', 'thead', 'tbody', 'tr', 'td', 'th', 'details', 'summary', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'ul', 'ol', 'li', 'blockquote', 'picture', 'center', 'figure', 'figcaption', 'pre', 'hr']);
const HTML_START = /^ {0,3}<\/?([a-zA-Z][\w-]*)(?=[\s>/]|$)/;
/* named and numbered entities stay entities (&nbsp; &copy; &#169;); they can never make a tag */
const keepEntities = s => s.replace(/&amp;(#\d{1,7}|#x[0-9a-f]{1,6}|[a-z][a-z0-9]{1,31});/gi, '&$1;');

/* an inline link's or picture's address ( url "title" ), with balanced parentheses, or <url>; the patterns are made
   once (one this size takes longer to make than to run on a paragraph) */
const URL_RE = '(&lt;[^&]*?&gt;|(?:[^()\\s]|\\([^()\\s]*\\)){0,2000})(?:\\s+(?:&quot;[^&]*?&quot;|&#39;[^&]*?&#39;))?';
const IMG_RE = new RegExp(`!\\[([^\\[\\]]{0,1000})\\]\\(\\s*${URL_RE}\\s*\\)`, 'g'), LINK_RE = new RegExp(`\\[([^\\[\\]]{0,1000})\\]\\(\\s*${URL_RE}\\s*\\)`, 'g');
/* inline content: code spans, escapes, the allowed inline HTML, autolinks, links (inline, reference and bare),
   images, emphasis, strikethrough and hard line breaks. Pieces already made are kept aside as \u0001n\u0001 so later
   passes (emphasis) never reach inside an address. */
function inline(s, refs = {}) {
  const keep = [], put = h => { keep.push(h); return `\u0001${keep.length - 1}\u0001`; };
  s = s.replace(/[\u0000\u0001]/g, '');
  /* comments inside a paragraph say nothing */
  if (s.includes('<!--')) s = s.replace(/<!--[\s\S]*?-->/g, '');
  /* code spans: any run of backticks closed by the same run */
  if (s.includes('`')) s = s.replace(/(`+)([\s\S]*?[^`])\1(?!`)/g, (_, b, c) => put(`<code>${esc(c.replace(/^ (.*) $/s, '$1'))}</code>`));
  /* a backslash before punctuation makes it plain text */
  if (s.includes('\\')) s = s.replace(/\\([!-/:-@[-`{-~])/g, (_, c) => put(esc(c)));
  /* hard line breaks: two spaces or a backslash at the end of a line */
  if (s.includes('\n')) {
    /* line by line: no pattern ever backtracks over a long run of spaces */
    const ls = s.split('\n');
    s = ls.map((x, k) => { if (k === ls.length - 1) return x; const t = x.trimEnd(); return t.endsWith('\\') ? t.slice(0, -1) + put('<br>') : x.length - t.length >= 2 ? t + put('<br>') : x; }).join('\n');
  }
  /* autolinks and the allowed inline tags */
  if (s.includes('<')) s = s.replace(/<((?:https?:\/\/|mailto:)[^\s<>]{1,2000})>/gi, (_, u) => put(`<a href="${esc(u)}" target="_blank" rel="noopener">${esc(u)}</a>`));
  if (s.includes('<')) s = s.replace(/<\/?[a-zA-Z][\w-]*(?:\s[^<>]{0,2000})?\/?>/g, t => { const name = /^<\/?([a-zA-Z][\w-]*)/.exec(t)[1].toLowerCase(); return TAGS.has(name) ? put(cleanTag(t.replace(/\s*\/>$/, '>'))) : t; });
  s = keepEntities(esc(s));
  /* images and links: inline ( url "title" ) with balanced parentheses, or <url>; then references [text][ref], [ref] */
  /* what goes inside an attribute (an address, a picture's description) is text: a piece kept aside there (a tag, code)
     gives only its text, never its markup, whose quotes would end the attribute and start others */
  const flat = v => v.replace(/\u0001(\d+)\u0001/g, (_, i) => keep[+i].replace(/<[^>]*>/g, ''));
  const href = u => safeUrl(flat(u).replace(/^&lt;|&gt;$/g, '').replace(/&(?!amp;|lt;|gt;|quot;|#39;)/g, '&amp;'));
  if (s.includes('](')) s = s.replace(IMG_RE, (_, a, u) => put(`<img alt="${flat(a)}" data-src="${href(u)}">`));
  if (s.includes('](')) s = s.replace(LINK_RE, (_, t, u) => `${put(`<a href="${href(u)}" target="_blank" rel="noopener">`)}${t}${put('</a>')}`);
  const fns = refs.__fn || Object.create(null);
  if (refs.__fn && s.includes('[^')) s = s.replace(/\[\^([^\]\s]{1,100})\]/g, (all, k) => { const f = fns[k.toLowerCase()]; if (!f) return all; if (!f.n) { refs.__fnN = (refs.__fnN || 0) + 1; f.n = refs.__fnN; } f.cites = (f.cites || 0) + 1; return put(`<sup class="fn" id="fnref-${f.id}${f.cites > 1 ? `-${f.cites}` : ''}"><a href="#fn-${f.id}">${f.n}</a></sup>`); });
  const ref = k => refs['l:' + k.toLowerCase().replace(/\s+/g, ' ').trim()];
  if (s.includes('][')) s = s.replace(/!\[([^\[\]]{0,1000})\]\[([^\[\]]{0,300})\]/g, (all, a, k) => { const u = ref(k || a); return u ? put(`<img alt="${flat(a)}" data-src="${safeUrl(esc(u))}">`) : all; });
  if (s.includes(']')) s = s.replace(/\[([^\[\]]{1,1000})\](?:\[([^\[\]]{0,300})\])?(?!\(|\u0001)/g, (all, t, k) => { const u = ref(k || t); return u ? `${put(`<a href="${safeUrl(esc(u))}" target="_blank" rel="noopener">`)}${t}${put('</a>')}` : all; });
  /* bare addresses become links */
  const inLink = []; if (s.includes('\u0001')) { let open = -1; s.replace(/\u0001(\d+)\u0001/g, (t, n, at) => { const h = keep[+n]; if (h.startsWith('<a ') && !h.endsWith('</a>')) open = at; else if (h === '</a>' && open >= 0) { inLink.push([open, at]); open = -1; } return t; }); }
  if (s.includes('http')) s = s.replace(/(^|[\s(])(https?:\/\/[^\s<\u0001]{1,2000}[^\s<\u0001.,;:!?)'"\]])/g, (all, p, u, at) => inLink.some(([a, b]) => at > a && at < b) ? all : `${p}${put(`<a href="${u}" target="_blank" rel="noopener">${u}</a>`)}`);
  /* emphasis: strong first (it may hold an em), then em; underscores never inside a word (snake_case) */
  /* each pass only where its mark is (a paragraph goes through all of them, and most have none of the marks) */
  if (s.includes('**')) s = s.replace(/\*\*\*(?=[^\s*])([^*\n]*?[^\s*])\*\*\*/g, '<strong><em>$1</em></strong>').replace(/\*\*(?=\S)([^\n]*?\S)\*\*/g, '<strong>$1</strong>');
  if (s.includes('__')) s = s.replace(/(^|[^\w])__(?=\S)([^\n]*?\S)__(?!\w)/g, '$1<strong>$2</strong>');
  if (s.includes('*')) s = s.replace(/\*(?=[^\s*])([^*\n]*?[^\s*])\*/g, '<em>$1</em>').replace(/\*(?=[^\s*])([^\s*])\*/g, '<em>$1</em>');
  if (s.includes('_')) s = s.replace(/(^|[^\w])_(?=[^\s_])([^_\n]*?[^\s_])_(?!\w)/g, '$1<em>$2</em>');
  if (s.includes('~~')) s = s.replace(/~~(?=\S)([^~\n]*?\S)~~/g, '<del>$1</del>');
  if (s.includes('\n')) s = s.replace(/\n/g, ' ');
  for (let n = 0; n < 4 && s.includes('\u0001'); n++) s = s.replace(/\u0001(\d+)\u0001/g, (_, i) => keep[+i]);
  return s;
}

const LIST = /^( {0,3})([-*+]|\d{1,9}[.)])( +|$)(.*)$/;
const FENCE = /^( {0,3})(`{3,}|~{3,})\s*([^\s`]*)/;
const HR = /^ {0,3}([-*_])( *\1){2,} *$/;
const ATX = /^ {0,3}(#{1,6})(?:[ \t]+(.*))?$/;
const isSep = l => { const t = l.trim(); if (!t.includes('-') || !/^[|:\-\s]+$/.test(t)) return false; return t.replace(/^\||\|$/g, '').split('|').every(c => /^\s*:?-+:?\s*$/.test(c)); };
/* table cells: split on | but not on \| or a | inside `code` */
function cells(row) {
  const t = row.trim().replace(/^\|/, '').replace(/(^|[^\\])\|$/, '$1'), out = []; let cur = '', tick = 0;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (c === '\\' && t[i + 1] === '|') { cur += '\\|'; i++; continue; }
    if (c === '`') tick ^= 1;
    if (c === '|' && !tick) { out.push(cur.trim()); cur = ''; continue; }
    cur += c;
  }
  out.push(cur.trim());
  return out;
}
const ALERTS = { note: R.t('Note'), tip: R.t('Tip'), important: R.t('Important'), warning: R.t('Warning'), caution: R.t('Caution') };
/* the text of a heading as it reads (no link addresses, no marks), for its id and the outline */
const plainText = s => s.replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/<[^>]+>/g, '').replace(/\\([!-/:-@[-`{-~])/g, '$1').replace(/[*_`~]/g, '').trim();

/* returns { html, toc: [{lv, text, id}], words } */
function render(src, off = 0, ids = {}, depth = 0) {
  const lines = src.replace(/\r\n?/g, '\n').split('\n').map(l => l.replace(/^\t+/, t => '    '.repeat(t.length)));
  const out = [], toc = [], refs = ids.__refs || (ids.__refs = {});
  /* the notes are each document's own: a notebook draws its cells with one ids (js/ipynb.js), and each cell listed the
     notes of the cells before it again. Their ids stay apart (__fnIds) */
  if (depth === 0) { delete refs.__fn; refs.__fnN = 0; }
  /* reference definitions anywhere in the document are known before the text is drawn; a link's as "l:" + its label,
     never one of the notes' own keys nor a property every object has ([constructor] was a link to a function's text,
     and a link named [__fn] stopped the document from drawing) */
  let inFence = null;
  if (depth === 0) for (const l of lines) {
    const fm = FENCE.exec(l); if (fm) { if (!inFence) { inFence = fm[2][0]; continue; } if (l.trim()[0] === inFence) { inFence = null; continue; } }
    if (inFence) continue;
    const f = /^ {0,3}\[\^([^\]\s]{1,100})\]:\s*(.*)$/.exec(l);
    /* (the notes and their ids in maps of their own, with no properties of their own: a note named [^__proto__] or
       [^constructor] gave its number to every object of the page, and every note after it was numbered the same) */
    if (f) { const fn = refs.__fn || (refs.__fn = Object.create(null)), used = refs.__fnIds || (refs.__fnIds = Object.create(null)); let id = slug(f[1]), n = 1; while (used[id]) id = `${slug(f[1])}-${++n}`; used[id] = 1; fn[f[1].toLowerCase()] = { id, text: f[2] }; continue; }
    const d = /^ {0,3}\[([^\]]{1,300})\]:\s*<?([^\s>]+)>?(?:\s+["'(].*["')])?\s*$/.exec(l); if (d) refs['l:' + d[1].toLowerCase().replace(/\s+/g, ' ').trim()] = d[2];
  }
  const DEF = /^ {0,3}\[([^\]]{1,300})\]:\s*\S/;
  /* ids start with h- so a heading never takes the id of a piece of the app (#toc, #toasts...); repeats get -1, -2 as
     on GitHub, counted (never searched one by one) */
  const uid = t => { const b = `h-${slug(t)}`, c = ids.__n || (ids.__n = {}); let n = c[b] || 0, id = n ? `${b}-${n}` : b; while (ids[id]) id = `${b}-${++n}`; c[b] = n + 1; ids[id] = 1; return id; };
  const heading = (lv, text) => { const plain = plainText(text), id = uid(plain); toc.push({ lv, text: plain, id }); out.push(`<h${lv} id="${id}">${inline(text, refs)}</h${lv}>`); };
  /* does this line start a block that ends a paragraph? */
  const starts = (l, next) => FENCE.test(l) || ATX.test(l) || HR.test(l) || /^ {0,3}>/.test(l) || /^ {0,3}([-*+]|1[.)]) +\S/.test(l)
    || (HTML_START.test(l) && BLOCK_TAGS.has(HTML_START.exec(l)[1].toLowerCase())) || (l.includes('|') && next !== undefined && isSep(next)) || /^ {0,3}<!--/.test(l);
  let i = 0, m;
  while (i < lines.length) {
    const l = lines[i];
    if (!l.trim()) { i++; continue; }
    if (depth > 40) { out.push(`<p>${esc(lines.slice(i).join(' '))}</p>`); break; }
    /* comments are not shown (what follows -->, on its line, is) */
    if (/^ {0,3}<!--/.test(l)) {
      let j = i; while (j < lines.length && !lines[j].includes('-->')) j++;
      const rest = j < lines.length ? lines[j].slice(lines[j].indexOf('-->') + 3) : '';
      i = j + 1; if (rest.trim()) { lines[--i] = rest; } continue;
    }
    if ((m = HTML_START.exec(l)) && BLOCK_TAGS.has(m[1].toLowerCase())) {
      const buf = []; while (i < lines.length && lines[i].trim()) buf.push(lines[i++]);
      out.push(htmlBlock(buf.join('\n'))); continue;
    }
    if ((m = FENCE.exec(l))) {
      const ind = m[1].length, mark = m[2], lang = m[3].toLowerCase().replace(/^\{?\.?/, '').replace(/[,}].*$/, ''), buf = []; i++;
      const close = new RegExp(`^ {0,3}${mark[0] === '`' ? '`' : '~'}{${mark.length},}\\s*$`);
      /* the fence's own indent comes off each line (up to that many spaces) */
      const unindent = x => { let k = 0; while (k < ind && x.charCodeAt(k) === 32) k++; return k ? x.slice(k) : x; };
      while (i < lines.length && !close.test(lines[i])) buf.push(unindent(lines[i++]));
      i++;
      /* a Mermaid diagram: drawn by js/diagram.js once the page is on screen; until then (and in an export) its text */
      if (lang === 'mermaid') { out.push(`<pre class="mmd-src" data-mmd><span class="cb-lang">Mermaid</span><code>${esc(buf.join('\n'))}</code></pre>`); continue; }
      out.push(`<pre><span class="cb-lang">${esc(langName(lang) || lang || R.t('Text'))}</span><code>${highlight(buf.join('\n'), lang)}</code></pre>`);
      continue;
    }
    /* indented code: four spaces */
    if (/^ {4}/.test(l)) {
      const buf = []; while (i < lines.length && (/^ {4}/.test(lines[i]) || !lines[i].trim())) buf.push(lines[i++].slice(4));
      while (buf.length && !buf[buf.length - 1].trim()) buf.pop();
      out.push(`<pre><span class="cb-lang">${esc(R.t('Text'))}</span><code>${esc(buf.join('\n'))}</code></pre>`); continue;
    }
    if ((m = ATX.exec(l))) { heading(m[1].length, (m[2] || '').replace(/(^|\s)#+\s*$/, '').trim()); i++; continue; }
    if (HR.test(l)) { out.push('<hr>'); i++; continue; }
    if (/^ {0,3}>/.test(l)) {
      const start = i, buf = [];
      /* a quote goes on while its lines start with > or simply continue its last paragraph */
      while (i < lines.length && (/^ {0,3}>/.test(lines[i]) || (lines[i].trim() && buf.length && buf[buf.length - 1].trim() && !starts(lines[i], lines[i + 1])))) buf.push(lines[i++].replace(/^ {0,3}> ?/, ''));
      const a = /^\s*\[!(note|tip|important|warning|caution)\]\s*$/i.exec(buf[0] || '');
      if (a) buf[0] = '';
      const r = render(buf.join('\n'), off + start, ids, depth + 1); for (const x of r.toc) toc.push(x);  /* (never spread: a quote of 200 000 headings would throw) */
      if (a) { const k = a[1].toLowerCase(); out.push(`<blockquote class="alert alert-${k}"><p class="alert-t">${ALERTS[k]}</p>${r.html}</blockquote>`); }
      else out.push(`<blockquote>${r.html}</blockquote>`);
      continue;
    }
    if (l.includes('|') && i + 1 < lines.length && isSep(lines[i + 1])) {
      const head = cells(l), al = cells(lines[i + 1]).map(c => c.endsWith(':') ? (c.startsWith(':') ? 'center' : 'right') : '');
      i += 2; const rows = [];
      while (i < lines.length && lines[i].trim() && lines[i].includes('|') && !starts(lines[i]) ) rows.push(cells(lines[i++]));
      const fit = r => head.map((_, k) => r[k] ?? '');
      const td = (t, c, k) => `<${t}${al[k] ? ` style="text-align:${al[k]}"` : ''}>${inline(c, refs)}</${t}>`;
      out.push(`<div class="tbl"><table><thead><tr>${head.map((c, k) => td('th', c, k)).join('')}</tr></thead><tbody>${rows.map(r => `<tr>${fit(r).map((c, k) => td('td', c, k)).join('')}</tr>`).join('')}</tbody></table></div>`);
      continue;
    }
    if ((m = LIST.exec(l))) { i = list(lines, i, off, ids, depth, out, refs); continue; }
    if (DEF.test(l) && /^ {0,3}\[[^\]]+\]:\s*\S/.test(l)) { i++; continue; }
    /* a paragraph; a line of === or --- under it makes it a heading */
    const buf = [];
    while (i < lines.length && lines[i].trim()) {
      if (buf.length && /^ {0,3}=+\s*$/.test(lines[i])) { heading(1, buf.join(' ').trim()); buf.length = 0; i++; break; }
      if (buf.length && /^ {0,3}-+\s*$/.test(lines[i])) { heading(2, buf.join(' ').trim()); buf.length = 0; i++; break; }
      if (buf.length && starts(lines[i], lines[i + 1])) break;
      buf.push(lines[i++]);
    }
    if (buf.length) out.push(`<p>${inline(buf.join('\n').replace(/^ +/gm, ''), refs)}</p>`);
  }
  if (depth === 0 && refs.__fn) {
    /* a note cited only inside another note is numbered while that one is drawn: the notes are drawn until no new one
       is cited, then listed (it was cited with a number that led nowhere) */
    const all = Object.values(refs.__fn);
    for (let more = true; more;) { more = false; for (const f of all) if (f.n && f.html == null) { f.html = inline(f.text, refs); more = true; } }
    const used = all.filter(f => f.n).sort((a, b) => a.n - b.n);
    if (used.length) out.push(`<ol class="footnotes">${used.map(f => `<li id="fn-${f.id}">${f.html} <a class="fn-back" href="#fnref-${f.id}" aria-label="${esc(R.t('Back to the text'))}">↩</a></li>`).join('')}</ol>`);
  }
  const words = depth ? 0 : (src.match(/[\p{L}\p{N}]+/gu) || []).length;
  return { html: out.join('\n'), toc, words, blocks: out };

  /* a list: its items hold blocks of their own (paragraphs, code, tables, lists), it goes on across blank lines while
     what follows is indented or another item, and a numbered list keeps its first number */
  function list(lines, i, off, ids, depth, out, refs) {
    const first = LIST.exec(lines[i]), ordered = /\d/.test(first[2]), base = first[1].length;
    const items = []; let loose = false;
    while (i < lines.length) {
      const m = LIST.exec(lines[i]);
      if (!m || m[1].length > base + 3 || /\d/.test(m[2]) !== ordered) break;
      if (HR.test(lines[i])) break;
      const pad = m[3].length > 4 || !m[4] ? 1 : m[3].length, cont = m[1].length + m[2].length + pad;
      const it = { line: i + off, num: parseInt(m[2], 10), body: [m[4]] }; i++;
      let blank = false;
      while (i < lines.length) {
        const x = lines[i];
        if (!x.trim()) { blank = true; it.body.push(''); i++; continue; }
        const ind = x.match(/^ */)[0].length;
        if (ind >= cont) { if (blank) it.loose = true; it.body.push(x.slice(cont)); blank = false; i++; continue; }
        if (blank) break;
        /* a line that is not indented: a new item, another block, or the item's paragraph going on */
        if (LIST.test(x) || starts(x, lines[i + 1])) break;
        it.body.push(x.trim()); i++;
      }
      while (it.body.length > 1 && !it.body[it.body.length - 1].trim()) it.body.pop();
      items.push(it);
      if (blank && i < lines.length && LIST.test(lines[i])) { const n = LIST.exec(lines[i]); if (n[1].length <= base + 3 && /\d/.test(n[2]) === ordered) loose = true; }
      if (blank && !(i < lines.length && LIST.test(lines[i]))) break;
    }
    const tag = ordered ? 'ol' : 'ul', startN = ordered && items[0].num !== 1 ? ` start="${items[0].num}"` : '';
    let html = `<${tag}${startN}>`;
    for (const it of items) {
      const task = /^\[([ xX])\] +(.*)$/.exec(it.body[0]);
      if (task) it.body[0] = task[2];
      const r = render(it.body.join('\n'), it.line, ids, depth + 1);
      for (const x of r.toc) toc.push(x);
      let inner = r.html;
      if (!loose && !it.loose) inner = r.blocks.map(b => b.startsWith('<p>') && b.indexOf('</p>') === b.length - 4 ? b.slice(3, -4) : b).join('\n');
      if (task) {
        const on = task[1] !== ' ';
        html += `<li class="task"><button class="check${on ? ' on' : ''}" data-task="${it.line}" role="checkbox" aria-checked="${on}" aria-label="${esc(R.t('Task'))}">${R.ic('check')}</button><span>${inner}</span></li>`;
      } else html += `<li>${inner}</li>`;
    }
    out.push(html + `</${tag}>`);
    return i;
  }
}

/* ---------- the highlighter: comments, strings, numbers, keywords, calls and types ----------
   One small tokenizer for every language: what changes is the keywords and how a comment starts. Markup (HTML, XML,
   SVG) has its own: tags, attributes, strings and comments. */
const LANGS = {
  rust: ['slash', 'as async await break const continue crate dyn else enum extern false fn for if impl in let loop match mod move mut pub ref return self Self static struct super trait true type unsafe use where while'],
  js: ['slash', 'async await break case catch class const continue debugger default delete do else export extends false finally for from function get if import in instanceof let new null of return set static super switch this throw true try typeof undefined var void while yield interface type enum implements declare readonly as'],
  py: ['hash', 'and as assert async await break class continue def del elif else except False finally for from global if import in is lambda None nonlocal not or pass raise return True try while with yield self print'],
  toml: ['hash', 'true false null yes no on off'],
  json: ['slash', 'true false null'],
  sh: ['hash', 'if then else elif fi for do done while until case esac function in echo export local return cd exit set unset read source alias param foreach'],
  css: ['slash', 'important inherit initial unset none auto'],
  c: ['slash', 'auto break case char const continue default do double else enum extern float for goto if inline int long register return short signed sizeof static struct switch typedef union unsigned void volatile while bool true false nullptr NULL class namespace template typename public private protected virtual override new delete this using constexpr std'],
  cs: ['slash', 'abstract as async await base bool break byte case catch char class const continue decimal default delegate do double else enum event false finally float for foreach get if in int interface internal is lock long namespace new null object out override params private protected public readonly record ref return sealed set short static string struct switch this throw true try typeof uint using var virtual void while'],
  java: ['slash', 'abstract boolean break byte case catch char class const continue default do double else enum extends final finally float for if implements import instanceof int interface long new null package private protected public record return short static super switch this throw throws true false try var void while'],
  go: ['slash', 'break case chan const continue default defer else fallthrough for func go goto if import interface map package range return select struct switch type var true false nil string int int64 float64 bool error byte rune'],
  sql: ['dash', 'select from where and or not insert into values update set delete create table drop alter add index view join left right inner outer full on group by order having limit offset as distinct null is in like between union all case when then else end primary key foreign references default unique constraint asc desc count sum avg min max exists'],
  lua: ['dash', 'and break do else elseif end false for function goto if in local nil not or repeat return then true until while'],
  php: ['both', 'abstract and array as break case catch class const continue declare default do echo else elseif empty extends false final finally fn for foreach function global if implements include interface isset match namespace new null or private protected public require return static switch throw true try use var while'],
  kt: ['slash', 'as break class companion continue data do else enum false for fun if import in interface internal is null object override package private public return sealed super this throw true try typealias val var when while'],
  swift: ['slash', 'as break case catch class continue default defer do else enum extension false fileprivate for func guard if import in init inout internal let nil private protocol public repeat return self static struct super switch throw throws true try var where while'],
  rb: ['hash', 'alias and begin break case class def defined do else elsif end ensure false for if in module next nil not or redo rescue retry return self super then true undef unless until when while yield require attr_accessor puts'],
  /* more languages: [how a comment starts (a name in COMMENT, or a pattern of its own), keywords, { ci: keywords in
     any case, str: what a string is when it isn't the usual "..." '...' `...` }] */
  dart: ['slash', 'abstract as assert async await break case catch class const continue covariant default deferred do dynamic else enum export extends extension external factory false final finally for get if implements import in interface is late library mixin new null on operator part required rethrow return sealed set show static super switch sync this throw true try typedef var void when while with yield int double num bool String List Map Set Future Stream'],
  scala: ['slash', 'abstract case catch class def do else enum export extends false final finally for forSome given if implicit import lazy match new null object override package private protected return sealed super then this throw trait true try type using val var while with yield'],
  r: ['hash', 'if else repeat while function for in next break TRUE FALSE NULL Inf NaN NA NA_integer_ NA_real_ NA_character_ library require return invisible'],
  julia: ['#=[\\s\\S]*?(?:=#|$)|#.*', 'abstract baremodule begin break catch const continue do else elseif end export false finally for function global if import in let local macro module mutable nothing primitive quote return struct true try type using where while'],
  zig: ['\\/\\/.*', 'addrspace align allowzero and anyframe anytype asm async await break callconv catch comptime const continue defer else enum errdefer error export extern fn for if inline linksection noalias noinline nosuspend opaque or orelse packed pub resume return struct suspend switch test threadlocal try union unreachable usingnamespace var volatile while true false null undefined void bool type u8 i32 u32 i64 u64 usize isize f32 f64'],
  haskell: ['\\{-[\\s\\S]*?(?:-\\}|$)|--.*', 'case class data default deriving do else family forall foreign hiding if import in infix infixl infixr instance let module newtype of qualified then type where True False Nothing Just Left Right IO Maybe Either', { str: '"(?:\\\\.|[^"\\\\\\n]){0,2000}"|(?<![\\w\'])\'(?:\\\\.|[^\'\\\\\\n])\'' }],
  elixir: ['hash', 'after alias and case catch cond def defdelegate defexception defguard defimpl defmacro defmodule defp defprotocol defstruct do else end false fn for if import in nil not or quote raise receive require rescue true try unless unquote use when with'],
  erlang: ['%.*', 'after and andalso band begin bnot bor bsl bsr bxor case catch cond div end fun if let not of or orelse receive rem try when xor module export import define record true false undefined ok error'],
  clojure: [';.*', 'def defn defn- defmacro defmulti defmethod defprotocol defrecord deftype fn let letfn loop recur if if-not when when-not cond condp case do doseq dotimes for ns require import use try catch finally throw quote var new nil true false and or not', { str: '"(?:\\\\.|[^"\\\\]){0,8000}"' }],
  perl: ['hash', 'my our local sub package use no require if elsif else unless while until for foreach do last next redo return and or not eq ne lt gt le ge cmp print printf say die warn defined undef wantarray bless ref shift push pop keys values each exists delete qw'],
  objc: ['slash', 'auto break case char const continue default do double else enum extern float for goto if inline int long register return short signed sizeof static struct switch typedef union unsigned void volatile while bool BOOL YES NO nil Nil NULL self super id instancetype SEL IMP Class import interface implementation end protocol property synthesize dynamic optional required class selector encode strong weak nonatomic atomic readonly readwrite copy assign retain nullable nonnull autoreleasepool try catch finally throw'],
  matlab: ['%\\{[\\s\\S]*?(?:%\\}|$)|%.*', 'break case catch classdef continue else elseif end for function global if otherwise parfor persistent return spmd switch try while true false pi Inf NaN disp fprintf zeros ones size length numel', { str: '"(?:\\\\.|[^"\\\\\\n]){0,2000}"|(?<![\\w)\\]}.\'])\'[^\'\\n]{0,2000}\'' }],
  fsharp: ['\\/\\/.*|\\(\\*[\\s\\S]*?(?:\\*\\)|$)', 'abstract and as assert base begin class default delegate do done downcast downto elif else end exception extern false finally fixed for fun function global if in inherit inline interface internal lazy let match member module mutable namespace new not null of open or override private public rec return select sig static struct then to true try type upcast use val void when while with yield async seq printfn', { str: '"(?:\\\\.|[^"\\\\]){0,8000}"' }],
  groovy: ['slash', 'abstract as assert boolean break byte case catch char class const continue def default do double else enum extends false final finally float for goto if implements import in instanceof int interface long native new null package private protected public return short static super switch synchronized this throw throws trait transient true try var void volatile while plugins dependencies repositories implementation testImplementation apply task'],
  vb: ["'.*|\\b[Rr][Ee][Mm]\\b.*", 'addhandler addressof alias and andalso as boolean byref byte byval call case catch cbool cbyte cchar cdate cdbl cdec char cint class clng cobj const continue csbyte cshort csng cstr ctype cuint culng cushort date decimal declare default delegate dim directcast do double each else elseif end endif enum erase error event exit false finally for friend function get gettype global gosub goto handles if implements imports in inherits integer interface is isnot let lib like long loop me mod module mustinherit mustoverride mybase myclass namespace narrowing new next not nothing notinheritable notoverridable object of on operator option optional or orelse overloads overridable overrides paramarray partial private property protected public raiseevent readonly redim removehandler resume return sbyte select set shadows shared short single static step stop string structure sub synclock then throw to true try trycast typeof uinteger ulong ushort using variant wend when while widening with withevents writeonly xor', { ci: true, str: '"(?:""|[^"\\n]){0,2000}"' }],
  fortran: ['!.*', 'program end module use implicit none integer real double precision complex logical character parameter dimension allocatable allocate deallocate intent in out inout function subroutine call return if then else elseif endif do enddo while select case default stop contains type interface print write read open close format go to goto continue cycle exit pure elemental recursive result public private save data common .true. .false.', { ci: true }],
  asm: [';.*|\\/\\/.*|\\/\\*[\\s\\S]*?(?:\\*\\/|$)', 'mov movzx movsx lea push pop call ret jmp je jne jz jnz jg jge jl jle ja jae jb jbe cmp test add sub mul imul div idiv inc dec and or xor not neg shl shr sal sar rol ror nop int syscall leave enter loop rep movs stos lods ldr str ldm stm b bl bx blx beq bne cbz cbnz adr adrp section segment global extern db dw dd dq resb resw resd resq equ times align org bits use16 use32 use64 byte word dword qword ptr offset proc endp macro endm text data bss rax rbx rcx rdx rsi rdi rbp rsp eax ebx ecx edx esi edi ebp esp ax bx cx dx al ah bl bh cl ch dl dh r8 r9 r10 r11 r12 r13 r14 r15 sp lr pc', { ci: true }],
  nim: ['#\\[[\\s\\S]*?(?:\\]#|$)|#.*', 'addr and as asm bind block break case cast concept const continue converter defer discard distinct div do elif else end enum except export finally for from func if import in include interface is isnot iterator let macro method mixin mod nil not notin object of or out proc ptr raise ref return shl shr static template try tuple type using var when while xor yield true false echo result'],
  ocaml: ['\\(\\*[\\s\\S]*?(?:\\*\\)|$)', 'and as assert begin class constraint do done downto else end exception external false for fun function functor if in include inherit initializer lazy let match method module mutable new nonrec object of open or private rec sig struct then to true try type val virtual when while with', { str: '"(?:\\\\.|[^"\\\\]){0,8000}"' }],
  solidity: ['slash', 'abstract address anonymous as assembly bool break bytes bytes32 calldata catch constant constructor continue contract delete do else emit enum error event external fallback false for function if immutable import indexed interface internal is library mapping memory modifier new override payable pragma private public pure receive return returns revert require storage string struct true try type uint uint256 int int256 unchecked using view virtual while msg sender value'],
  ps: ['<#[\\s\\S]*?(?:#>|$)|#.*', 'begin break catch class continue data define do dynamicparam else elseif end enum exit filter finally for foreach from function hidden if in param process return static switch throw trap try until using var while workflow $true $false $null', { ci: true }],
  bat: ['(?<=^|\\n)[ \\t]*@?(?:[Rr][Ee][Mm](?=[\\s:]|$).*|::.*)', 'echo set if else goto call exit for in do not exist defined errorlevel equ neq lss leq gtr geq setlocal endlocal enabledelayedexpansion enableextensions pause shift start cd chdir pushd popd copy move del md mkdir rd rmdir ren type cls title nul off on', { ci: true, str: '"[^"\\n]{0,2000}"' }],
  pascal: ['\\{[\\s\\S]*?(?:\\}|$)|\\(\\*[\\s\\S]*?(?:\\*\\)|$)|\\/\\/.*', 'and array as asm begin case class const constructor destructor div do downto else end except exports file finalization finally for function goto if implementation in inherited initialization inline interface is label library mod nil not object of or out packed procedure program property raise record repeat resourcestring set shl shr string then threadvar to try type unit until uses var while with xor true false integer boolean real char', { ci: true, str: "'(?:''|[^'\\n]){0,2000}'" }],
  gdscript: ['hash', 'and as assert await break breakpoint class class_name const continue elif else enum export extends for func if in is match not null onready or pass preload return self setget signal static super tool var void while yield true false PI TAU INF NAN', { str: '"(?:\\\\.|[^"\\\\\\n]){0,2000}"|\'(?:\\\\.|[^\'\\\\\\n]){0,2000}\'' }],
  verilog: ['slash', 'always always_comb always_ff always_latch and assign automatic begin case casex casez class default defparam disable else end endcase endclass endfunction endgenerate endinterface endmodule endpackage endtask enum for forever fork function generate genvar if initial inout input integer interface join localparam logic module negedge nor not or output package parameter posedge reg repeat return signed task typedef unsigned while wire xor'],
  vhdl: ['--.*', 'abs access after alias all and architecture array assert attribute begin block body buffer bus case component configuration constant downto else elsif end entity exit file for function generate generic group if impure in inout is label library linkage literal loop map mod nand new next nor not null of on open or others out package port postponed procedure process pure range record register reject rem report return rol ror select severity signal shared sla sll sra srl subtype then to transport type unaffected units until use variable wait when while with xnor xor std_logic std_logic_vector integer boolean natural', { ci: true, str: '"(?:""|[^"\\n]){0,2000}"' }],
  ada: ['--.*', 'abort abs abstract accept access aliased all and array at begin body case constant declare delay delta digits do else elsif end entry exception exit for function generic goto if in interface is limited loop mod new not null of or others out overriding package pragma private procedure protected raise range record rem renames requeue return reverse select separate some subtype synchronized tagged task terminate then type until use when while with xor true false integer boolean string float', { ci: true, str: '"(?:""|[^"\\n]){0,2000}"' }],
  /* developer files: the schema, query and build languages */
  proto: ['slash', 'syntax package import option message enum service rpc returns stream repeated optional required oneof map reserved extend extensions to max true false double float int32 int64 uint32 uint64 sint32 sint64 fixed32 fixed64 sfixed32 sfixed64 bool string bytes'],
  graphql: ['hash', 'query mutation subscription fragment on type interface union enum input scalar schema extend implements directive repeatable true false null Int Float String Boolean ID'],
  hcl: ['both', 'resource data variable output module provider locals terraform backend required_providers for_each count depends_on lifecycle dynamic content for in if true false null each self var local path'],
  nix: ['#.*|\\/\\*[\\s\\S]*?(?:\\*\\/|$)', 'let in with rec inherit if then else assert or import builtins true false null throw abort derivation mkDerivation pkgs lib stdenv fetchurl callPackage'],
  docker: ['hash', 'from as run cmd label maintainer expose env add copy entrypoint volume user workdir arg onbuild stopsignal healthcheck shell', { ci: true }],
  make: ['hash', 'ifeq ifneq ifdef ifndef else endif include define endef export unexport override vpath phony all clean install'],
  cmake: ['#\\[\\[[\\s\\S]*?(?:\\]\\]|$)|#.*', 'cmake_minimum_required project add_executable add_library target_link_libraries target_include_directories target_compile_definitions target_compile_options include_directories link_directories find_package set unset option if elseif else endif foreach endforeach while endwhile function endfunction macro endmacro message install add_subdirectory add_custom_command add_custom_target configure_file list string file include return PUBLIC PRIVATE INTERFACE REQUIRED STATUS WARNING FATAL_ERROR ON OFF TRUE FALSE AND OR NOT', { ci: true, str: '"(?:\\\\.|[^"\\\\]){0,8000}"' }],
};
const ALIAS = { rs: 'rust', javascript: 'js', ts: 'js', typescript: 'js', jsx: 'js', tsx: 'js', mjs: 'js', cjs: 'js', python: 'py', bash: 'sh', shell: 'sh', zsh: 'sh',
  powershell: 'sh', ps1: 'sh', bat: 'sh', cmd: 'sh', yaml: 'toml', yml: 'toml', ini: 'toml', cfg: 'toml', conf: 'toml', env: 'toml', gitignore: 'toml', jsonc: 'json',
  cpp: 'c', cc: 'c', h: 'c', hpp: 'c', csharp: 'cs', kts: 'kt', kotlin: 'kt', ruby: 'rb', scss: 'css', less: 'css', htm: 'html', xml: 'html', svg: 'html', vue: 'html', golang: 'go' };
/* the more languages' file extensions and fence names (a .m file is Objective-C or MATLAB: highlight() looks) */
Object.assign(ALIAS, { sc: 'scala', sbt: 'scala', jl: 'julia', zon: 'zig', hs: 'haskell', lhs: 'haskell', ex: 'elixir', exs: 'elixir', erl: 'erlang', hrl: 'erlang',
  clj: 'clojure', cljs: 'clojure', cljc: 'clojure', edn: 'clojure', pl: 'perl', pm: 'perl', mm: 'objc', 'objective-c': 'objc', octave: 'matlab', fs: 'fsharp', fsi: 'fsharp', fsx: 'fsharp',
  'f#': 'fsharp', gradle: 'groovy', gvy: 'groovy', jenkinsfile: 'groovy', vbs: 'vb', bas: 'vb', vba: 'vb', vbnet: 'vb', f: 'fortran', f77: 'fortran', f90: 'fortran', f95: 'fortran',
  f03: 'fortran', f08: 'fortran', for: 'fortran', s: 'asm', nasm: 'asm', assembly: 'asm', nims: 'nim', nimble: 'nim', ml: 'ocaml', mli: 'ocaml', sol: 'solidity', psm1: 'ps',
  psd1: 'ps', pas: 'pascal', dpr: 'pascal', delphi: 'pascal', gd: 'gdscript', v: 'verilog', sv: 'verilog', svh: 'verilog', vhd: 'vhdl', adb: 'ada', ads: 'ada', gql: 'graphql',
  tf: 'hcl', tfvars: 'hcl', terraform: 'hcl', dockerfile: 'docker', containerfile: 'docker', makefile: 'make', mk: 'make', mak: 'make', svelte: 'html', astro: 'html',
  csproj: 'html', vbproj: 'html', fsproj: 'html', vcxproj: 'html', props: 'html', targets: 'html', sln: 'toml', properties: 'toml', editorconfig: 'toml',
  gitattributes: 'toml', dockerignore: 'toml', npmrc: 'toml', tscn: 'toml', tres: 'toml', godot: 'toml', m: 'objc', ps1: 'ps', powershell: 'ps', pwsh: 'ps',
  bat: 'bat', cmd: 'bat', batch: 'bat' });
/* a few names say the language with no extension (or a .txt one): Dockerfile, Makefile, CMakeLists.txt */
const NAMED = { dockerfile: 'dockerfile', containerfile: 'dockerfile', makefile: 'makefile', gnumakefile: 'makefile', 'cmakelists.txt': 'cmake', jenkinsfile: 'jenkinsfile',
  vagrantfile: 'rb', gemfile: 'rb', rakefile: 'rb', podfile: 'rb' };
/* a language is named by its own name first (a .yaml file is YAML, not the TOML it is coloured as), then by the one
   it is coloured as; '' says only "Text" (a .env or a .gitignore is no language) */
const LANG_NAME = { rust: 'Rust', js: 'JavaScript', py: 'Python', toml: 'TOML', json: 'JSON', sh: 'Shell', css: 'CSS', c: R.t('C and C++'), cs: 'C#', java: 'Java',
  go: 'Go', sql: 'SQL', lua: 'Lua', php: 'PHP', kt: 'Kotlin', swift: 'Swift', rb: 'Ruby', html: 'HTML', md: 'Markdown', ts: 'TypeScript', yaml: 'YAML', xml: 'XML',
  yml: 'YAML', tsx: 'TypeScript', svg: 'SVG', ini: 'INI', cfg: 'INI', powershell: 'PowerShell', ps1: 'PowerShell', scss: 'SCSS', less: 'Less', vue: 'Vue',
  conf: '', env: '', gitignore: '' };
Object.assign(LANG_NAME, { dart: 'Dart', scala: 'Scala', r: 'R', julia: 'Julia', zig: 'Zig', haskell: 'Haskell', elixir: 'Elixir', erlang: 'Erlang', clojure: 'Clojure',
  perl: 'Perl', objc: 'Objective-C', matlab: 'MATLAB', m: 'Objective-C · MATLAB', mm: 'Objective-C++', fsharp: 'F#', groovy: 'Groovy', gradle: 'Gradle', vb: 'Visual Basic',
  vbs: 'VBScript', fortran: 'Fortran', asm: R.t('Assembly'), nim: 'Nim', ocaml: 'OCaml', solidity: 'Solidity', ps: 'PowerShell', psm1: 'PowerShell', psd1: 'PowerShell',
  bat: 'Batch', cmd: 'Batch', pascal: 'Pascal', gdscript: 'GDScript', verilog: 'Verilog', sv: 'SystemVerilog', vhdl: 'VHDL', ada: 'Ada', proto: 'Protocol Buffers',
  graphql: 'GraphQL', hcl: 'HCL', tf: 'Terraform', tfvars: 'Terraform', nix: 'Nix', docker: 'Dockerfile', make: 'Makefile', cmake: 'CMake', svelte: 'Svelte',
  astro: 'Astro', csproj: 'MSBuild', vbproj: 'MSBuild', fsproj: 'MSBuild', vcxproj: 'MSBuild', props: 'MSBuild', targets: 'MSBuild', sln: 'Visual Studio',
  properties: '', editorconfig: 'EditorConfig', gitattributes: '', dockerignore: '', npmrc: '', tscn: 'Godot', tres: 'Godot', jenkinsfile: 'Groovy' });
/* (a /* left open runs to the end, as in the languages above: looked for again at every opener it took a second for
   45 KB of them, and minutes for a few hundred) */
const COMMENT = { slash: '\\/\\/.*|\\/\\*[\\s\\S]*?(?:\\*\\/|$)', hash: '#.*', dash: '--.*', both: '\\/\\/.*|#.*|\\/\\*[\\s\\S]*?(?:\\*\\/|$)' };
const RE_CACHE = {}, KW_CACHE = {};
/* the text between two tokens (spaces, brackets, operators) is most often nothing to escape */
const gap = s => /[&<>"']/.test(s) ? esc(s) : s;
/* the highlighter goes one token at a time: tokens() gives a function that returns the HTML of the text up to the next
   token and of the token, then null at the end. highlight() takes them all; lineHighlighter() as many as the lines asked
   for need (js/diff.js colours a long hunk a piece at a time, as its rows come near the screen). Each step starts its
   pattern where the last one stopped, so two highlighters never disturb each other */
const step = (code, re, tok) => {
  let last = 0, done = false;
  return () => {
    if (done) return null;
    re.lastIndex = last; const m = re.exec(code);
    if (!m) { done = true; return gap(code.slice(last)); }
    const out = gap(code.slice(last, m.index)) + tok(m); last = re.lastIndex; return out;
  };
};
const MARKUP = /(<!--[\s\S]*?-->)|(<\/?[\w:.-]+)|([\w:.-]+)(?=\s*=)|("[^"]*"|'[^']*')|(\/?>)/g;
const markupTok = ([t, c, tag, attr, s, end]) => c ? `<span class="tk-c">${esc(c)}</span>` : tag ? `<span class="tk-k">${esc(tag)}</span>` : attr ? `<span class="tk-f">${esc(attr)}</span>` : s ? `<span class="tk-s">${esc(s)}</span>` : `<span class="tk-k">${esc(end || t)}</span>`;
function tokens(code, lang) {
  /* .m: Objective-C when it imports or declares like it, otherwise MATLAB (or Octave) */
  if (lang === 'm') lang = /^[ \t]*(?:#import|#include|@interface|@implementation|@protocol)\b/m.test(code.slice(0, 20000)) ? 'objc' : 'matlab';
  lang = ALIAS[lang] || lang;
  if (lang === 'html') return step(code, MARKUP, markupTok);
  const L = LANGS[lang]; if (!L) { let done = false; return () => (done ? null : (done = true, esc(code))); }
  const o = L[2] || {}, ci = lang === 'sql' || !!o.ci;
  const kw = KW_CACHE[lang] || (KW_CACHE[lang] = new Set((o.ci ? L[1].toLowerCase() : L[1]).split(' ')));
  const re = RE_CACHE[lang] || (RE_CACHE[lang] = new RegExp([
    `(${COMMENT[L[0]] || L[0]})`,
    o.str ? `(${o.str})` : '("(?:\\\\.|[^"\\\\\\n]){0,2000}"|\'(?:\\\\.|[^\'\\\\\\n]){0,2000}\'|`(?:\\\\.|[^`\\\\]){0,8000}`)',
    '(\\b\\d[\\d_.]*\\b)', '([A-Za-z_]\\w*)(?=\\s*!?\\()', '([A-Za-z_$][\\w$]*)'].join('|'), 'g'));
  const isKw = w => kw.has(ci ? w.toLowerCase() : w);
  return step(code, re, ([, c, s, n, f, w]) => c ? `<span class="tk-c">${esc(c)}</span>` : s ? `<span class="tk-s">${esc(s)}</span>` : n ? `<span class="tk-n">${n}</span>`
    : f ? (isKw(f) ? `<span class="tk-k">${f}</span>` : `<span class="tk-f">${f}</span>`) : w ? (isKw(w) ? `<span class="tk-k">${w}</span>` : /^[A-Z]/.test(w) && !ci ? `<span class="tk-t">${w}</span>` : w) : '');
}
function highlight(code, lang) {
  const next = tokens(code, lang); let out = '';
  for (let s = next(); s !== null; s = next()) out += s;
  return out;
}
/* one highlighted line per entry: a span cut by a line break is closed at the end of the line and opened again at the
   start of the next one (comments and strings over several lines). lineHighlighter(code, lang) gives a function that
   returns the next n lines each time it is called (what highlightLines gives, a piece at a time) */
function lineHighlighter(code, lang) {
  const next = tokens(code, lang), ready = [];
  let pend = '', carry = '', fin = false;
  /* the highlighter never puts a span inside another: a line is left inside one when its last span opens after the
     last one closes */
  const line = x => {
    const l = carry + x, o = l.lastIndexOf('<span class="');
    carry = '';
    if (o >= 0 && o > l.lastIndexOf('</span>')) { carry = l.slice(o, l.indexOf('>', o) + 1); return `${l}</span>`; }
    return l;
  };
  return n => {
    while (ready.length < n && !fin) {
      const s = next();
      if (s === null) { ready.push(line(pend)); pend = ''; fin = true; break; }
      if (!s.includes('\n')) { pend += s; continue; }
      const parts = s.split('\n'); ready.push(line(pend + parts[0]));
      for (let i = 1; i < parts.length - 1; i++) ready.push(line(parts[i]));
      pend = parts[parts.length - 1];
    }
    return ready.length <= n ? ready.splice(0) : ready.splice(0, n);
  };
}
const highlightLines = (code, lang) => lineHighlighter(code, lang)(Infinity);
/* the file's own language (highlight() finds the one it is coloured as) */
const langOf = name => {
  const e = R.ext(name), b = String(name).toLowerCase().replace(/^.*[\\/]/, '');
  if (Object.hasOwn(NAMED, b)) return NAMED[b];
  if (/^(?:docker|container)file\./.test(b)) return 'dockerfile';  /* Dockerfile.dev, Containerfile.prod */
  return Object.hasOwn(ALIAS, e) || Object.hasOwn(LANGS, e) || e === 'html' ? e : '';
};
const langName = l => (Object.hasOwn(LANG_NAME, l) ? LANG_NAME[l] : LANG_NAME[ALIAS[l]]) || '';

R.md = { render, highlight, highlightLines, lineHighlighter, langOf, langName, slug };
})();
