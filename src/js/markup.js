/* StellarVisor · plain-text documents written in a markup of their own, read on the sheet as documents: reStructuredText
   (.rst: Python's and Sphinx's docs), Org (.org: Emacs), AsciiDoc (.adoc, .asciidoc) and LaTeX (.tex, .ltx: a readable
   view of its text and structure, not a typeset page). Each is turned into Markdown and drawn by the app's own renderer
   (js/markdown.js: its HTML cleaned, its headings as the outline, code in colour), with a switch to the source. Two more
   are lists: BibTeX (.bib) as the references it holds, with a search and links to their DOI, and gettext translations
   (.po, .pot) as a table of every text and its translation, with what is missing or fuzzy counted and filtered. Read
   only; pictures the text points to are named, never loaded. The converters are pure (tools/test.mjs). */
'use strict';
(() => {
const R = window.R = window.R || {};
const t = (s, v) => R.t(s, v);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const ICON = n => (R.ic ? R.ic(n) : '');
const KIND = { rst: 'rst', rest: 'rst', org: 'org', adoc: 'adoc', asciidoc: 'adoc', asc: 'adoc', tex: 'tex', ltx: 'tex', latex: 'tex', bib: 'bib', po: 'po', pot: 'po' };
const NAME = { rst: 'reStructuredText', org: 'Org', adoc: 'AsciiDoc', tex: 'LaTeX', bib: 'BibTeX', po: 'gettext' };
/* text kept as text by the Markdown renderer: its own markup characters and HTML escaped */
const mdText = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
/* the largest and smallest of a list, by a loop (Math.max(...list) runs out of stack past about 100 000 values: a
   table or a code block that long is not rare) */
const maxOf = (list, from) => { let m = from; for (const x of list) if (x > m) m = x; return m; };
const minOf = (list, from) => { let m = from; for (const x of list) if (x < m) m = x; return m; };
const fence = (lang, body) => { const longest = maxOf((String(body).match(/`+/g) || []).map(x => x.length), 2); const f = '`'.repeat(longest + 1); return `${f}${lang || ''}\n${String(body).replace(/\n+$/, '')}\n${f}`; };
const mdCell = s => mdText(String(s).trim()).replace(/\|/g, '\\|').replace(/\n+/g, ' ');
/* a converter that calls itself for what is nested (a quote, a definition, a block) goes `max` levels deep at most;
   deeper, the text is kept as plain lines. 3 000 lines each indented one more than the last made 3 000 levels of
   quotes, and four gigabytes of them */
const deep = (fn, max, flat) => { let d = 0; return (...a) => { if (d >= max) return flat(...a); d++; try { return fn(...a); } finally { d--; } }; };
const flatMd = src => String(src).split('\n').map(l => mdText(l.trim())).filter(Boolean).join('\n\n');
const mdTable = (rows, head = true) => {
  const n = Math.min(256, maxOf(rows.map(r => r.length), 1)), fill = r => Array.from({ length: n }, (_, i) => mdCell(r[i] ?? ''));
  if (!rows.length) return '';
  const top = head ? rows[0] : Array(n).fill(''), rest = head ? rows.slice(1) : rows;
  return [`| ${fill(top).join(' | ')} |`, `| ${Array(n).fill('---').join(' | ')} |`, ...rest.map(r => `| ${fill(r).join(' | ')} |`)].join('\n');
};

/* ================= reStructuredText ================= */
const RST_ADMON = /^(note|warning|tip|important|attention|caution|danger|error|hint|seealso|admonition|versionadded|versionchanged|deprecated)$/i;
function rstInline(s) {
  const keep = [], put = h => `\u0001${keep.push(h) - 1}\u0001`;
  s = s.replace(/``([^`]+)``/g, (_, c) => put(`\`${c.replace(/`/g, '')}\``));
  s = s.replace(/:(?:[\w-]+:)?([\w-]+):`([^`]+)`/g, (_, role, c) => put(/^(code|samp|file|kbd|command|program|envvar|option)$/.test(role) ? `\`${c}\`` : mdText(c.replace(/\s*<[^>]*>$/, '').replace(/^~/, ''))));
  s = s.replace(/`([^`<]+?)\s*<([^>`]+)>`__?/g, (_, txt, url) => put(/^(https?:|mailto:)/i.test(url) ? `[${mdText(txt)}](${url})` : mdText(txt)));
  s = s.replace(/`([^`]+)`_{1,2}/g, (_, txt) => put(mdText(txt)));
  s = s.replace(/`([^`]+)`/g, (_, c) => put(`*${mdText(c)}*`));
  s = s.replace(/\[(#[\w-]*|\*|\d+)\]_/g, '').replace(/\|([^|\s][^|]*)\|_?/g, '$1');
  s = mdText(s).replace(/\\(.)/g, '$1');
  return s.replace(/\u0001(\d+)\u0001/g, (_, i) => keep[+i]);
}
const rstToMd = deep(src => rstToMdIn(src), 12, flatMd);
function rstToMdIn(src) {
  const L = src.replace(/\r\n?/g, '\n').replace(/\t/g, '    ').split('\n'), out = [], styles = [];
  const isAdorn = l => /^([=\-~^"'`#*+:._!$%&,;?/\\|<>@])\1{2,}\s*$/.test(l);
  const indentOf = l => (/^ */.exec(l)[0].length);
  /* an indented block after line i: its lines, de-indented */
  const block = (i, min = 1) => { const lines = []; let j = i; while (j < L.length && (!L[j].trim() || indentOf(L[j]) >= min)) { lines.push(L[j]); j++; } while (lines.length && !lines[lines.length - 1].trim()) { lines.pop(); } const cut = minOf(lines.filter(x => x.trim()).map(indentOf), 99); return { lines: lines.map(x => x.slice(Math.min(cut, x.length))), next: i + lines.length }; };
  const level = key => { let k = styles.indexOf(key); if (k < 0) { styles.push(key); k = styles.length - 1; } return Math.min(6, k + 1); };
  let i = 0;
  while (i < L.length) {
    const l = L[i], next = L[i + 1] ?? '';
    /* a title: over- and underlined, or underlined */
    if (isAdorn(l) && L[i + 1] && L[i + 1].trim() && isAdorn(L[i + 2] || '') && L[i + 2].trim()[0] === l.trim()[0]) { out.push(`${'#'.repeat(level(`o${l.trim()[0]}`))} ${rstInline(L[i + 1].trim())}`, ''); i += 3; continue; }
    if (l.trim() && !/^\s/.test(l) && isAdorn(next) && next.trim().length >= Math.min(l.trim().length, 3) && !isAdorn(l)) { out.push(`${'#'.repeat(level(`u${next.trim()[0]}`))} ${rstInline(l.trim())}`, ''); i += 2; continue; }
    if (isAdorn(l) && !L[i - 1]?.trim() && !next.trim() && l.trim().length >= 4) { out.push('---', ''); i++; continue; }
    /* directives and comments */
    const dm = /^\.\.\s+([\w:-]+)::\s*(.*)$/.exec(l);
    if (dm) {
      const name = dm[1].toLowerCase(), arg = dm[2].trim();
      let j = i + 1; const opts = {};
      while (j < L.length && /^\s+:[\w-]+:/.test(L[j])) { const m = /^\s+:([\w-]+):\s*(.*)$/.exec(L[j]); opts[m[1]] = m[2]; j++; }
      const b = block(j);
      if (/^(code-block|code|sourcecode|highlight)$/.test(name) && name !== 'highlight') out.push(fence(arg.split(/\s/)[0], b.lines.join('\n')), '');
      else if (/^(image|figure)$/.test(name)) { out.push(`![${mdText(opts.alt || arg.split('/').pop())}](${arg.replace(/[()\s]/g, '')})`, ''); if (name === 'figure' && b.lines.length) out.push(`*${rstInline(b.lines.join(' ').trim())}*`, ''); }
      else if (RST_ADMON.test(name)) { const title = name === 'admonition' ? arg : name[0].toUpperCase() + name.slice(1); const body = rstToMd(((name !== 'admonition' && arg ? `${arg}\n` : '') + b.lines.join('\n')).trim()); out.push(`> **${mdText(title)}**`, '>', ...body.split('\n').map(x => `> ${x}`.trimEnd()), ''); }
      else if (/^(math)$/.test(name)) out.push(fence('latex', (arg ? `${arg}\n` : '') + b.lines.join('\n')), '');
      else if (/^(topic|sidebar|rubric|container|epigraph|pull-quote|highlights|only)$/.test(name)) { if (arg && name !== 'only') out.push(`**${rstInline(arg)}**`, ''); out.push(rstToMd(b.lines.join('\n')), ''); }
      else if (name === 'list-table') { const rows = []; let cur = null; for (const x of b.lines) { const r = /^\*\s+-\s*(.*)$/.exec(x), c = /^\s+-\s*(.*)$/.exec(x); if (r) { cur = [r[1]]; rows.push(cur); } else if (c && cur) cur.push(c[1]); else if (cur && x.trim()) cur[cur.length - 1] += ` ${x.trim()}`; } if (arg) out.push(`**${rstInline(arg)}**`, ''); out.push(mdTable(rows.map(r => r.map(rstInline)), +opts['header-rows'] > 0), ''); }
      else if (name === 'csv-table') { const rows = b.lines.filter(x => x.trim()).map(x => x.split(/,(?=(?:[^"]*"[^"]*")*[^"]*$)/).map(c => c.trim().replace(/^"|"$/g, ''))); const head = opts.header ? [opts.header.split(',').map(c => c.trim().replace(/^"|"$/g, ''))] : []; if (arg) out.push(`**${rstInline(arg)}**`, ''); out.push(mdTable([...head, ...rows], !!head.length), ''); }
      /* toctree, contents, include, raw, meta, index, autodoc and the rest: not shown */
      i = b.next; continue;
    }
    if (/^\.\.(\s|$)/.test(l)) { const b = block(i + 1); i = b.next; continue; }   /* a comment, a target or a substitution */
    /* a literal block after "::" */
    if (/::\s*$/.test(l) && l.trim()) {
      const text = l.replace(/\s*::\s*$/, l.trim() === '::' ? '' : ':');
      if (text.trim()) out.push(rstInline(text.trim()), '');
      let j = i + 1; while (j < L.length && !L[j].trim()) j++;
      if (j < L.length && indentOf(L[j]) > indentOf(l)) { const b = block(j, indentOf(l) + 1); out.push(fence('', b.lines.join('\n')), ''); i = b.next; continue; }
      i++; continue;
    }
    /* tables: grid (+---+) and simple (=== ===) */
    if (/^\s*\+[-=+]+\+\s*$/.test(l)) {
      const rows = [], cols = [...l.trim().matchAll(/\+/g)].map(m => m.index); let head = false, cur = null, j = i + 1;
      const base = indentOf(l);
      for (; j < L.length && /^\s*[+|]/.test(L[j]); j++) {
        const x = L[j].slice(base);
        if (/^\+[-=+]+\+\s*$/.test(x)) { if (cur) rows.push(cur); if (/=/.test(x) && rows.length === 1) head = true; cur = null; continue; }
        const cells = []; for (let k = 0; k + 1 < cols.length; k++) cells.push(x.slice(cols[k] + 1, cols[k + 1]).trim());
        if (!cur) cur = cells; else cur = cur.map((c, k) => `${c} ${cells[k] || ''}`.trim());
      }
      out.push(mdTable(rows.map(r => r.map(rstInline)), head), ''); i = j; continue;
    }
    if (/^\s*=+(\s+=+)+\s*$/.test(l)) {
      const spans = [...l.matchAll(/=+/g)].map(m => [m.index, m.index + m[0].length]), rows = []; let j = i + 1, seps = 1, head = false;
      for (; j < L.length; j++) {
        const x = L[j];
        if (/^\s*=+(\s+=+)+\s*$/.test(x)) { seps++; if (seps === 2 && j + 1 < L.length && L[j + 1].trim() && !/^\s*=+(\s+=+)+\s*$/.test(L[j + 1])) { head = rows.length > 0; continue; } j++; break; }
        if (/^\s*-+(\s+-+)+\s*$/.test(x)) continue;
        if (!x.trim()) continue;
        rows.push(spans.map(([a, b], k) => x.slice(a, k === spans.length - 1 ? undefined : spans[k + 1][0]).trim()));
      }
      out.push(mdTable(rows.map(r => r.map(rstInline)), head), ''); i = j; continue;
    }
    /* lists, field lists, line blocks */
    let m;
    if ((m = /^(\s*)[-*+•]\s+(.*)$/.exec(l))) { out.push(`${m[1]}- ${rstInline(m[2])}`); i++; continue; }
    if ((m = /^(\s*)(\d+|#|[a-zA-Z])[.)]\s+(.*)$/.exec(l)) || (m = /^(\s*)\((\d+|#|[a-zA-Z])\)\s+(.*)$/.exec(l))) { out.push(`${m[1]}1. ${rstInline(m[3])}`); i++; continue; }
    if ((m = /^:([^:]+):\s*(.*)$/.exec(l))) { out.push(`**${mdText(m[1])}:** ${rstInline(m[2])}  `); i++; continue; }
    if ((m = /^\|\s?(.*)$/.exec(l))) { out.push(`${rstInline(m[1])}  `); i++; continue; }
    /* a definition list: a term, its definition indented under it */
    if (l.trim() && !/^\s/.test(l) && next.trim() && indentOf(next) > 0 && !isAdorn(next)) {
      const b = block(i + 1); out.push(`**${rstInline(l.trim())}**`, '', ...rstToMd(b.lines.join('\n')).split('\n').map(x => `> ${x}`.trimEnd()), ''); i = b.next; continue;
    }
    /* a block quote: indented text */
    if (/^\s+\S/.test(l) && !L[i - 1]?.trim()) { const b = block(i); out.push(...rstToMd(b.lines.join('\n')).split('\n').map(x => `> ${x}`.trimEnd()), ''); i = b.next; continue; }
    out.push(l.trim() ? rstInline(l) : '');
    i++;
  }
  return out.join('\n');
}

/* ================= Org ================= */
function orgInline(s) {
  const keep = [], put = h => `\u0001${keep.push(h) - 1}\u0001`;
  s = s.replace(/(^|[\s(])[=~]([^\s=~](?:[^=~\n]*?[^\s=~])?)[=~](?=$|[\s.,;:!?')])/g, (_, a, c) => a + put(`\`${c}\``));
  s = s.replace(/\[\[([^\]]+)\](?:\[([^\]]+)\])?\]/g, (_, url, txt) => put(/^(https?:|mailto:)/i.test(url) ? `[${mdText(txt || url)}](${url})` : /\.(png|jpe?g|gif|svg|webp)$/i.test(url) && !txt ? `![${mdText(url.split('/').pop())}](${url.replace(/^file:/, '')})` : mdText(txt || url.replace(/^file:/, ''))));
  s = s.replace(/\[fn:([\w-]+)\]/g, (_, k) => put(`[^${k}]`));
  s = mdText(s);
  s = s.replace(/(^|[\s(])\*([^\s*](?:[^*\n]*?[^\s*])?)\*(?=$|[\s.,;:!?')])/g, '$1**$2**');
  s = s.replace(/(^|[\s(])\/([^\s/](?:[^/\n]*?[^\s/])?)\/(?=$|[\s.,;:!?')])/g, '$1*$2*');
  s = s.replace(/(^|[\s(])\+([^\s+](?:[^+\n]*?[^\s+])?)\+(?=$|[\s.,;:!?')])/g, '$1~~$2~~');
  s = s.replace(/(^|[\s(])_([^\s_](?:[^_\n]*?[^\s_])?)_(?=$|[\s.,;:!?')])/g, '$1$2');
  return s.replace(/\u0001(\d+)\u0001/g, (_, i) => keep[+i]);
}
const orgToMd = deep(src => orgToMdIn(src), 12, flatMd);
function orgToMdIn(src) {
  const L = src.replace(/\r\n?/g, '\n').split('\n'), out = [];
  const title = (/^#\+title:\s*(.+)$/im.exec(src) || [])[1], author = (/^#\+author:\s*(.+)$/im.exec(src) || [])[1], date = (/^#\+date:\s*(.+)$/im.exec(src) || [])[1];
  const shift = title ? 1 : 0;
  if (title) out.push(`# ${orgInline(title.trim())}`, '');
  if (author || date) out.push(`*${[author, date].filter(Boolean).map(x => mdText(x.trim())).join(' · ')}*`, '');
  let i = 0, table = null;
  const endTable = () => { if (table) { out.push(mdTable(table.rows.map(r => r.map(orgInline)), true), ''); table = null; } };
  while (i < L.length) {
    const l = L[i];
    const bm = /^\s*#\+begin_(\w+)\s*(.*)$/i.exec(l);
    if (bm) {
      endTable();
      const kind = bm[1].toLowerCase(), body = []; let j = i + 1;
      while (j < L.length && !new RegExp(`^\\s*#\\+end_${kind}\\b`, 'i').test(L[j])) body.push(L[j++]);
      if (kind === 'src' || kind === 'example') out.push(fence(kind === 'src' ? bm[2].split(/\s/)[0] : '', body.join('\n').replace(/^,(\*|#\+)/gm, '$1')), '');
      else if (kind === 'quote' || kind === 'verse') out.push(...orgToMdBody(body, kind === 'verse').split('\n').map(x => `> ${x}`.trimEnd()), '');
      else if (kind !== 'comment') out.push(orgToMdBody(body), '');
      i = j + 1; continue;
    }
    if (/^\s*#\+/.test(l) || /^\s*#(\s|$)/.test(l)) { i++; continue; }
    if (/^\s*:[A-Z_]+:\s*$/.test(l)) { let j = i + 1; while (j < L.length && !/^\s*:END:\s*$/i.test(L[j])) j++; i = j + 1; continue; }   /* a drawer */
    let m;
    if ((m = /^(\*+)\s+(.*)$/.exec(l))) {
      endTable();
      let h = m[2], tags = '';
      const tm = /\s+(:[\w@#%:]+:)\s*$/.exec(h); if (tm) { tags = tm[1].split(':').filter(Boolean).map(x => ` \`${x}\``).join(''); h = h.slice(0, tm.index); }
      const kw = /^(TODO|DONE|NEXT|WAITING|CANCELLED|CANCELED)\s+/.exec(h); if (kw) h = h.slice(kw[0].length);
      out.push('', `${'#'.repeat(Math.min(6, m[1].length + shift))} ${kw ? `${kw[1] === 'DONE' ? '✓' : '○'} ${kw[1]} · ` : ''}${orgInline(h.replace(/^\[#[A-C]\]\s*/, ''))}${tags}`, '');
      i++; continue;
    }
    if (/^\s*\|/.test(l)) {
      if (/^\s*\|[-+]+\|?\s*$/.test(l)) { i++; continue; }
      const cells = l.trim().replace(/^\||\|$/g, '').split('|').map(c => c.trim());
      (table || (table = { rows: [] })).rows.push(cells); i++; continue;
    }
    endTable();
    if (/^\s*(CLOSED|SCHEDULED|DEADLINE):/.test(l)) { out.push(`*${mdText(l.trim())}*`, ''); i++; continue; }
    if ((m = /^(\s*):\s(.*)$/.exec(l)) || /^\s*:$/.test(l)) { const body = []; while (i < L.length && /^\s*:(\s|$)/.test(L[i])) body.push(L[i++].replace(/^\s*:\s?/, '')); out.push(fence('', body.join('\n')), ''); continue; }
    if ((m = /^\[fn:([\w-]+)\]\s*(.*)$/.exec(l))) { out.push(`[^${m[1]}]: ${orgInline(m[2])}`); i++; continue; }
    if ((m = /^(\s*)([-+]|\s\*)\s+(\[[ X-]\]\s+)?(.*)$/.exec(l))) { const box = m[3] ? (m[3][1] === 'X' ? '[x] ' : '[ ] ') : ''; const dl = /^(.*?)\s::\s(.*)$/.exec(m[4]); out.push(`${m[1]}- ${box}${dl ? `**${orgInline(dl[1])}**: ${orgInline(dl[2])}` : orgInline(m[4])}`); i++; continue; }
    if ((m = /^(\s*)\d+[.)]\s+(\[[ X-]\]\s+)?(.*)$/.exec(l))) { out.push(`${m[1]}1. ${m[2] ? (m[2][1] === 'X' ? '[x] ' : '[ ] ') : ''}${orgInline(m[3])}`); i++; continue; }
    if (/^\s*-{5,}\s*$/.test(l)) { out.push('---'); i++; continue; }
    out.push(l.trim() ? orgInline(l.trim()) : '');
    i++;
  }
  endTable();
  return out.join('\n');
}
const orgToMdBody = (lines, verse) => { const md = orgToMd(lines.join('\n')); return verse ? md.split('\n').map(x => (x ? `${x}  ` : x)).join('\n') : md; };

/* ================= AsciiDoc ================= */
function adocInline(s) {
  const keep = [], put = h => `\u0001${keep.push(h) - 1}\u0001`;
  s = s.replace(/`([^`]+)`/g, (_, c) => put(`\`${c}\``)).replace(/\+\+\+(.+?)\+\+\+|\+([^+\s][^+]*)\+/g, (_, a, b) => put(`\`${a || b}\``));
  s = s.replace(/kbd:\[([^\]]+)\]|btn:\[([^\]]+)\]/g, (_, a, b) => put(`\`${a || b}\``));
  s = s.replace(/(?:link:)?((?:https?:\/\/|mailto:)[^\s[\]]+)\[([^\]]*)\]/g, (_, url, txt) => put(`[${mdText(txt.replace(/\^$/, '') || url)}](${url})`));
  s = s.replace(/(^|[\s(])((?:https?:\/\/)[^\s[\]<>]+)/g, (_, a, url) => a + put(`<${url}>`));
  s = s.replace(/link:([^\s[]+)\[([^\]]*)\]|xref:([^\s[]+)\[([^\]]*)\]/g, (_, a, b, c, d) => put(mdText(b || d || a || c)));
  s = s.replace(/<<([^,>]+)(?:,\s*([^>]+))?>>/g, (_, id, txt) => put(mdText(txt || id.replace(/[-_]/g, ' '))));
  s = s.replace(/image:([^\s[]+)\[([^\]]*)\]/g, (_, src, alt) => put(`![${mdText(alt.split(',')[0] || src.split('/').pop())}](${src})`));
  s = s.replace(/footnote:\[([^\]]*)\]/g, (_, n) => put(` (${mdText(n)})`));
  s = s.replace(/\{[\w-]+\}/g, m => ({ '{nbsp}': ' ', '{sp}': ' ', '{amp}': '&', '{lt}': '<', '{gt}': '>', '{plus}': '+', '{empty}': '' })[m] ?? m);
  s = mdText(s);
  s = s.replace(/\*\*([^*]+)\*\*/g, '\u0002$1\u0002').replace(/(^|[\s(])\*([^\s*](?:[^*\n]*?[^\s*])?)\*(?=$|[\s.,;:!?')])/g, '$1\u0002$2\u0002').replace(/\u0002([^\u0002]*)\u0002/g, '**$1**');
  s = s.replace(/__([^_]+)__/g, '*$1*').replace(/(^|[\s(])_([^\s_](?:[^_\n]*?[^\s_])?)_(?=$|[\s.,;:!?')])/g, '$1*$2*');
  s = s.replace(/##([^#]+)##|(^|[\s(])#([^\s#][^#\n]*?)#(?=$|[\s.,;:!?')])/g, (_, a, pre, b) => `${pre || ''}${a || b}`);
  s = s.replace(/\s\+$/, '  ');
  return s.replace(/\u0001(\d+)\u0001/g, (_, i) => keep[+i]);
}
const adocToMd = deep(src => adocToMdIn(src), 12, flatMd);
function adocToMdIn(src) {
  const L = src.replace(/\r\n?/g, '\n').split('\n'), out = [];
  let i = 0, attrs = '', title = '';
  const DELIM = /^(-{4,}|\.{4,}|_{4,}|={4,}|\*{4,}|\+{4,}|\/{4,}|\|===+|```.*)$/;
  while (i < L.length) {
    const l = L[i];
    let m;
    if (/^\/\/(?!\/)/.test(l)) { i++; continue; }
    if ((m = /^\[(.*)\]\s*$/.exec(l)) && !/^\[\[/.test(l)) { attrs = m[1]; i++; continue; }
    if (/^\[\[[^\]]*\]\]\s*$/.test(l)) { i++; continue; }
    if ((m = /^\.([^\s.].*)$/.exec(l))) { title = m[1]; i++; continue; }
    if ((m = /^:([\w-]+!?):\s*(.*)$/.exec(l))) { i++; continue; }
    if ((m = /^(=+|#+)\s+(.+?)\s*=*$/.exec(l))) {
      const lv = Math.min(6, m[1].length); out.push(`${'#'.repeat(lv)} ${adocInline(m[2])}`, '');
      /* the author and revision lines right under the document's title */
      if (lv === 1) { let j = i + 1; const meta = []; while (j < L.length && L[j].trim() && !/^:/.test(L[j]) && meta.length < 2) meta.push(L[j++].trim()); if (meta.length) out.push(`*${meta.map(mdText).join(' · ')}*`, ''); i = j; } else i++;
      attrs = ''; title = ''; continue;
    }
    const dm = DELIM.exec(l.trim());
    if (dm && l === l.trimEnd()) {
      const d = l.trim(), body = []; let j = i + 1;
      const closer = d.startsWith('```') ? '```' : d;
      while (j < L.length && L[j].trim() !== closer) body.push(L[j++]);
      const a = attrs.toLowerCase(), cap = title ? `**${adocInline(title)}**\n\n` : '';
      if (d.startsWith('```')) out.push(cap + fence(d.slice(3).trim(), body.join('\n')), '');
      else if (d[0] === '-' || d[0] === '.') out.push(cap + fence(/source/.test(a) ? (a.split(',')[1] || '').trim() : '', body.join('\n')), '');
      else if (d[0] === '/') { /* a comment block */ }
      else if (d[0] === '+') out.push(cap + fence('html', body.join('\n')), '');
      else if (d.startsWith('|=')) {
        const cells = []; for (const x of body) { if (!x.trim()) { cells.push(null); continue; } for (const c of x.split(/(?<!\\)\|/).slice(x.trim().startsWith('|') ? 1 : 0)) cells.push(c.replace(/^\d*[*+]?[<^>]?[a-z]?\s*/, '').trim()); }
        const firstLine = body.find(x => x.trim()) || '', n = Math.max(1, (/cols\s*=\s*"?(\d+)/.exec(attrs) ? +/cols\s*=\s*"?(\d+)/.exec(attrs)[1] : (/cols\s*=\s*"([^"]*)"/.exec(attrs) || [, ''])[1].split(',').filter(Boolean).length) || firstLine.split(/(?<!\\)\|/).length - 1);
        const rows = []; let row = []; const flat = cells.filter(c => c !== null);
        for (const c of flat) { row.push(adocInline(c)); if (row.length === n) { rows.push(row); row = []; } }
        if (row.length) rows.push(row);
        const head = /header/.test(a) || (body[1] !== undefined && !body[1].trim() && body[0].trim());
        out.push(cap + mdTable(rows, !!head), '');
      }
      else {
        const inner = adocToMd(body.join('\n')), kind = (/^(note|tip|important|warning|caution)/.exec(a) || [])[1];
        if (d[0] === '_' || d[0] === '*' || kind) out.push(...`${kind ? `**${kind[0].toUpperCase()}${kind.slice(1)}**\n\n` : ''}${cap}${inner}`.split('\n').map(x => `> ${x}`.trimEnd()), '');
        else out.push(cap + inner, '');
      }
      attrs = ''; title = ''; i = j + 1; continue;
    }
    if (title) { out.push(`**${adocInline(title)}**`, ''); title = ''; }
    if ((m = /^image::([^\s[]+)\[([^\]]*)\]/.exec(l))) { out.push(`![${mdText(m[2].split(',')[0] || m[1].split('/').pop())}](${m[1]})`, ''); i++; continue; }
    if ((m = /^(NOTE|TIP|IMPORTANT|WARNING|CAUTION):\s+(.*)$/.exec(l))) { out.push(`> **${m[1][0]}${m[1].slice(1).toLowerCase()}:** ${adocInline(m[2])}`, ''); i++; continue; }
    if (/^('{3,}|<<<)\s*$/.test(l)) { out.push('---', ''); i++; continue; }
    if ((m = /^(\*{1,6}|-)\s+(\[[ x*]\]\s+)?(.*)$/.exec(l))) { const lv = m[1] === '-' ? 0 : m[1].length - 1; out.push(`${'  '.repeat(lv)}- ${m[2] ? (m[2][1] === ' ' ? '[ ] ' : '[x] ') : ''}${adocInline(m[3])}`); i++; continue; }
    if ((m = /^(\.{1,6})\s+(.*)$/.exec(l))) { out.push(`${'   '.repeat(m[1].length - 1)}1. ${adocInline(m[2])}`); i++; continue; }
    if ((m = /^(.+?)::\s*(.*)$/.exec(l)) && !/^\s/.test(l)) { out.push(`**${adocInline(m[1])}**${m[2] ? `: ${adocInline(m[2])}` : ''}  `); i++; continue; }
    if (/^ +\S/.test(l) && !L[i - 1]?.trim()) { const body = []; while (i < L.length && /^ +\S|^\s*$/.test(L[i]) && (L[i].trim() || (L[i + 1] && /^ +\S/.test(L[i + 1])))) body.push(L[i++]); out.push(fence('', body.join('\n').replace(/^ +/gm, m2 => m2.slice(Math.min(m2.length, 1)))), ''); continue; }
    out.push(l.trim() ? adocInline(l) : '');
    attrs = '';
    i++;
  }
  return out.join('\n');
}

/* ================= LaTeX: its text and structure ================= */
/* a group in braces from position i (at its "{"): [inside, the position after it] */
const group = (s, i) => { if (s[i] !== '{') return null; let d = 0; for (let j = i; j < s.length && j - i < 200000; j++) { const c = s[j]; if (c === '\\') { j++; continue; } if (c === '{') d++; else if (c === '}' && --d === 0) return [s.slice(i + 1, j), j + 1]; } return [s.slice(i + 1), s.length]; };
const ACC = { "'": { a: 'á', e: 'é', i: 'í', o: 'ó', u: 'ú', y: 'ý', A: 'Á', E: 'É', I: 'Í', O: 'Ó', U: 'Ú', c: 'ć', n: 'ń', s: 'ś', z: 'ź' }, '`': { a: 'à', e: 'è', i: 'ì', o: 'ò', u: 'ù', A: 'À', E: 'È', O: 'Ò' }, '^': { a: 'â', e: 'ê', i: 'î', o: 'ô', u: 'û', A: 'Â', E: 'Ê', O: 'Ô' }, '"': { a: 'ä', e: 'ë', i: 'ï', o: 'ö', u: 'ü', y: 'ÿ', A: 'Ä', E: 'Ë', O: 'Ö', U: 'Ü' }, '~': { a: 'ã', n: 'ñ', o: 'õ', A: 'Ã', N: 'Ñ', O: 'Õ' }, c: { c: 'ç', C: 'Ç', s: 'ş' }, v: { c: 'č', s: 'š', z: 'ž', r: 'ř', e: 'ě', C: 'Č', S: 'Š', Z: 'Ž' }, '=': { a: 'ā', e: 'ē', o: 'ō', u: 'ū' }, '.': { z: 'ż', e: 'ė' }, H: { o: 'ő', u: 'ű' }, r: { a: 'å', A: 'Å', u: 'ů' } };
const LIG = { ss: 'ß', o: 'ø', O: 'Ø', aa: 'å', AA: 'Å', ae: 'æ', AE: 'Æ', oe: 'œ', OE: 'Œ', l: 'ł', L: 'Ł', i: 'ı', ldots: '…', dots: '…', textellipsis: '…', LaTeX: 'LaTeX', TeX: 'TeX', LaTeXe: 'LaTeX2e', textendash: '–', textemdash: '—', S: '§', P: '¶', copyright: '©', textregistered: '®', texttrademark: '™', pounds: '£', euro: '€', textbackslash: '\\', textasciitilde: '~', textbar: '|', quad: ' ', qquad: '  ', newline: '\n', par: '\n\n', noindent: '', centering: '', clearpage: '', newpage: '', today: '', tableofcontents: '', medskip: '', bigskip: '', smallskip: '', hfill: ' ', vfill: '', item: '' };
/* accents written as LaTeX (\'{e}, \"o, {\ss}) as the letters they are */
const texAccents = s => s.replace(/\\([`'^"~=.]|[cvHr](?=[\s{]))\s*(?:\{\\?([A-Za-z])\}|\\?([A-Za-z]))/g, (m, a, b, c) => (ACC[a] && ACC[a][b || c]) || (b || c)).replace(/\{\\(ss|o|O|aa|AA|ae|AE|oe|OE|l|L|i)\}|\\(ss|aa|AA|ae|AE|oe|OE)\b/g, (m, a, b) => LIG[a || b]);
const texInline = deep((s, keep) => texInlineIn(s, keep), 24, s => mdText(texAccents(String(s)).replace(/\\[A-Za-z]+\*?|[{}]/g, ' ')));
function texInlineIn(s, keep) {
  const put = h => `\u0001${keep.push(h) - 1}\u0001`;
  let out = '', i = 0;
  s = texAccents(s);
  while (i < s.length) {
    const c = s[i];
    if (c === '%' && s[i - 1] !== '\\') { const j = s.indexOf('\n', i); i = j < 0 ? s.length : j + 1; continue; }
    if (c === '$') {
      const dbl = s[i + 1] === '$', end = s.indexOf(dbl ? '$$' : '$', i + (dbl ? 2 : 1));
      if (end > 0) { const m = s.slice(i + (dbl ? 2 : 1), end).trim(); out += put(dbl ? `\n\n${fence('latex', m)}\n\n` : `\`${m.replace(/`/g, '')}\``); i = end + (dbl ? 2 : 1); continue; }
    }
    if (c === '\\') {
      const m = /^\\([A-Za-z]+\*?|.)/.exec(s.slice(i, i + 40)); if (!m) { i++; continue; }
      const cmd = m[1]; let j = i + m[0].length;
      if (cmd === '\\') { out += '  \n'; i = j; while (s[i] === '[') { const k = s.indexOf(']', i); i = k < 0 ? i + 1 : k + 1; } continue; }
      if (cmd.length === 1 && !/[A-Za-z]/.test(cmd)) { out += { '%': '%', '&': '&', $: '$', '#': '#', _: '_', '{': '{', '}': '}', ',': ' ', ' ': ' ', '-': '', '/': '', '@': '' }[cmd] ?? cmd; i = j; continue; }
      if (cmd === '(' || cmd === '[') { const close = cmd === '(' ? '\\)' : '\\]', e = s.indexOf(close, j); if (e > 0) { const mth = s.slice(j, e).trim(); out += put(cmd === '(' ? `\`${mth.replace(/`/g, '')}\`` : `\n\n${fence('latex', mth)}\n\n`); i = e + 2; continue; } }
      if (cmd === 'verb' || cmd === 'verb*') { const d = s[j], e = s.indexOf(d, j + 1); if (e > 0) { out += put(`\`${s.slice(j + 1, e)}\``); i = e + 1; continue; } }
      /* optional arguments are skipped; the arguments in braces are read */
      while (s[j] === ' ' && s[j + 1] === '[') j++;
      while (s[j] === '[') { const k = s.indexOf(']', j); j = k < 0 ? j + 1 : k + 1; }
      const arg = () => { while (s[j] === ' ' || s[j] === '\n') { if (s[j] === '\n' && s[j + 1] === '\n') return null; j++; } const g = group(s, j); if (!g) return null; j = g[1]; return g[0]; };
      const name = cmd.replace(/\*$/, '');
      if (/^(textbf|bf|bfseries|mathbf|textsc)$/.test(name)) { const a = arg(); out += a != null ? `**${texInline(a, keep)}**` : ''; }
      else if (/^(textit|emph|it|itshape|textsl|mathit)$/.test(name)) { const a = arg(); out += a != null ? `*${texInline(a, keep)}*` : ''; }
      else if (/^(texttt|code|lstinline|path|mintinline)$/.test(name)) { if (name === 'mintinline') arg(); const a = arg(); out += a != null ? put(`\`${a.replace(/\\([_&%$#{}])/g, '$1')}\``) : ''; }
      else if (name === 'href') { const u = arg(), tx = arg(); out += u && /^(https?:|mailto:)/i.test(u) ? put(`[${texInline(tx || u, keep)}](${u.replace(/[()\s]/g, '')})`) : texInline(tx || '', keep); }
      else if (name === 'url') { const u = arg(); out += u && /^(https?:|mailto:)/i.test(u) ? put(`<${u}>`) : mdText(u || ''); }
      else if (/^(cite|citep|citet|parencite|textcite|autocite|nocite)$/.test(name)) { const k = arg(); if (name !== 'nocite') out += `[${mdText(k || '')}]`; }
      else if (/^(ref|eqref|autoref|cref|Cref|pageref|nameref)$/.test(name)) { const k = arg(); out += `(${mdText(k || '')})`; }
      else if (/^(footnote|footnotetext)$/.test(name)) { const a = arg(); out += a ? ` (${texInline(a, keep)})` : ''; }
      else if (/^(label|index|vspace|hspace|includegraphics|input|include|bibliography|bibliographystyle|usepackage|documentclass|setlength|addtolength|newcommand|renewcommand|providecommand|DeclareMathOperator|pagestyle|thispagestyle|setcounter|addcontentsline|graphicspath|geometry|hypersetup|definecolor|caption|phantom|vphantom|hphantom|color|pagenumbering|linespread|fontsize|selectfont|newtheorem|theoremstyle|numberwithin|lstset|newenvironment|renewenvironment)$/.test(name)) {
        const n = /^(newcommand|renewcommand|providecommand|newenvironment|renewenvironment|definecolor|setlength|addtolength|setcounter|addcontentsline|newtheorem|numberwithin|fontsize|DeclareMathOperator)$/.test(name) ? (name === 'newenvironment' || name === 'renewenvironment' ? 3 : name === 'definecolor' || name === 'addcontentsline' ? 3 : 2) : 1;
        if (name === 'includegraphics') { const a = arg(); out += a ? put(`![${mdText(a.split('/').pop())}](${a})`) : ''; }
        else if (name === 'caption') { const a = arg(); out += a ? `*${texInline(a, keep)}*` : ''; }
        else for (let k = 0; k < n; k++) arg();
      }
      else if (Object.hasOwn(LIG, name)) { out += LIG[name]; if (/^[A-Za-z]/.test(name) && s[j] === '{' && s[j + 1] === '}') j += 2; }
      else { const a = arg(); if (a != null) out += texInline(a, keep); }   /* any other command: its text */
      i = j; continue;
    }
    if (c === '{' || c === '}') { i++; continue; }
    if (c === '~') { out += ' '; i++; continue; }
    if (c === '-' && s[i + 1] === '-') { if (s[i + 2] === '-') { out += '—'; i += 3; } else { out += '–'; i += 2; } continue; }
    if (c === '`' && s[i + 1] === '`') { out += '“'; i += 2; continue; }
    if (c === "'" && s[i + 1] === "'") { out += '”'; i += 2; continue; }
    if (c === '&') { out += ' '; i++; continue; }
    out += c === '<' ? '&lt;' : c === '>' ? '&gt;' : c === '*' ? '\\*' : c === '_' ? '\\_' : c === '#' && (i === 0 || s[i - 1] === '\n') ? '\\#' : c; i++;
  }
  return out;
}
const SECTIONS = { part: 0, chapter: 1, section: 2, subsection: 3, subsubsection: 4, paragraph: 5, subparagraph: 6 };
function texToMd(src) {
  src = src.replace(/\r\n?/g, '\n');
  const meta = {}; for (const k of ['title', 'author', 'date']) { const i = src.search(new RegExp(`\\\\${k}\\s*(\\[[^\\]]*\\])?\\s*\\{`)); if (i >= 0) { const g = group(src, src.indexOf('{', i)); if (g) meta[k] = g[0]; } }
  const b = src.indexOf('\\begin{document}'), e = src.indexOf('\\end{document}');
  let body = b >= 0 ? src.slice(b + 16, e > b ? e : undefined) : src;
  /* comments let go, but not inside code: printf("%d") in a listing is code, not a comment */
  {
    const strip = s => s.replace(/(^|[^\\])%.*$/gm, '$1');
    let o = '', from = 0;
    for (const v of body.matchAll(/\\begin\{(verbatim\*?|lstlisting|minted|Verbatim|code)\}[\s\S]*?\\end\{\1\}/g)) { o += strip(body.slice(from, v.index)) + v[0]; from = v.index + v[0].length; }
    body = o + strip(body.slice(from));
  }
  const used = Object.keys(SECTIONS).filter(k => new RegExp(`\\\\${k}\\*?\\s*[[{]`).test(body)).map(k => SECTIONS[k]), top = used.length ? Math.min(...used) : 2;
  const keep = [], out = [];
  const title = () => { if (meta.title) out.push(`# ${texInline(meta.title, keep).replace(/\s*\n\s*/g, ' ')}`, ''); const by = [meta.author, meta.date].filter(x => x && x.trim() && !/\\today/.test(x)).map(x => texInline(x.replace(/\s*\\and\s*/g, ', '), keep).replace(/\s*\n\s*/g, ' ').trim()); if (by.length) out.push(`*${by.join(' · ')}*`, ''); };
  if (!/\\maketitle/.test(body) && meta.title) title();
  /* environments and sections, in order; the text between them read as paragraphs */
  const re = /\\(begin|end)\{([\w*]+)\}|\\(part|chapter|section|subsection|subsubsection|paragraph|subparagraph)(\*?)\s*(?:\[[^\]]*\])?\s*\{|\\maketitle|\\item\b\s*(\[[^\]]*\])?|\\(?:begin)\{abstract\}/g;
  /* the open environments; each knows how many lists it is in, its innermost list, and whether it is in a quote (asked
     at every piece of text: looking through the whole stack each time grew with its square) */
  const stack = []; let at = 0, m, guard = 0;
  const cur = () => stack[stack.length - 1] || { lists: 0, last: '', quote: false };
  const flushText = txt => {
    const c = cur(), inQuote = c.quote, depth = Math.min(8, Math.max(0, c.lists - 1));   /* (lists drawn 9 deep at most: 3 000 nested lists wrote 13 MB of spaces) */
    const md = texInline(txt, keep);
    const pieces = md.split(/\n\s*\n/).map(x => x.replace(/[ \t]*\n[ \t]*/g, ' ').trim()).filter(Boolean);
    const inList = c.lists > 0;
    pieces.forEach((p, k) => { out.push(`${inQuote ? '> ' : ''}${inList ? '   '.repeat(depth + 1) : ''}${p}`); if (!inList || k < pieces.length - 1) out.push(inQuote ? '>' : ''); });
  };
  while ((m = re.exec(body)) && guard++ < 200000) {
    flushText(body.slice(at, m.index));
    at = re.lastIndex;
    if (m[0] === '\\maketitle') { title(); continue; }
    if (m[3]) { const g = group(body, re.lastIndex - 1); const lv = Math.min(6, Math.max(2, SECTIONS[m[3]] - top + 2)); out.push('', `${'#'.repeat(lv)} ${texInline(g[0], keep).replace(/\s*\n\s*/g, ' ').trim()}`, ''); re.lastIndex = at = g[1]; continue; }
    if (m[0].startsWith('\\item')) {
      const c = cur(), env = c.lists ? c.last : 'itemize', ind = '   '.repeat(Math.min(8, Math.max(0, c.lists - 1)));
      const label = m[5] ? texInline(m[5].slice(1, -1), keep) : '';
      /* the item's text: up to the next \item or the end of its list */
      out.push(`${ind}${env === 'enumerate' ? '1.' : '-'} ${env === 'description' && label ? `**${label}** ` : label ? `${label} ` : ''}\u0003`);
      continue;
    }
    const env = m[2];
    if (m[1] === 'begin') {
      /* a float's placement ([h], [htbp]) is not text */
      { const om = /^\s*\[[a-zA-Z!]{1,6}\]/.exec(body.slice(at, at + 12)); if (om && /^(figure|table|figure\*|table\*|wrapfigure)$/.test(env)) re.lastIndex = at = at + om[0].length; }
      if (/^(verbatim|lstlisting|minted|Verbatim|comment|code)\*?$/.test(env)) {
        let lang = ''; if (env === 'minted') { const g = group(body, at); if (g) { lang = g[0]; at = g[1]; } } else if (env === 'lstlisting') { const lm = /^\s*\[[^\]]*language\s*=\s*\{?(\w+)/i.exec(body.slice(at, at + 200)); if (lm) lang = lm[1].toLowerCase(); }
        const endTag = `\\end{${env}}`, k = body.indexOf(endTag, at);
        const code = body.slice(at, k < 0 ? undefined : k).replace(/^\[[^\]]*\]/, '').replace(/^\n/, '');
        if (env !== 'comment') out.push('', fence(lang, code), '');
        re.lastIndex = at = k < 0 ? body.length : k + endTag.length; continue;
      }
      if (/^(equation|align|gather|multline|eqnarray|displaymath|math|flalign|alignat)\*?$/.test(env)) {
        const endTag = `\\end{${env}}`, k = body.indexOf(endTag, at);
        out.push('', fence('latex', body.slice(at, k < 0 ? undefined : k).replace(/\\label\{[^}]*\}/g, '').trim()), '');
        re.lastIndex = at = k < 0 ? body.length : k + endTag.length; continue;
      }
      if (/^(tabular|tabularx|longtable|tabu|array)\*?$/.test(env)) {
        const endTag = `\\end{${env}}`, k = body.indexOf(endTag, at);
        let tb = body.slice(at, k < 0 ? undefined : k);
        if (env === 'tabularx') { const g = group(tb, tb.indexOf('{')); if (g) tb = tb.slice(g[1]); }
        const g = group(tb.trimStart(), 0); if (g) tb = tb.trimStart().slice(g[1]);
        const rows = tb.replace(/\\(hline|toprule|midrule|bottomrule|cline\{[^}]*\}|endhead|endfirsthead|endfoot|endlastfoot)/g, '').split(/\\\\(?:\[[^\]]*\])?/).map(r => r.trim()).filter(Boolean).map(r => r.split(/(?<!\\)&/).map(c => texInline(c.replace(/\\multicolumn\{\d+\}\{[^}]*\}/g, ''), keep).trim()));
        out.push('', mdTable(rows, true), '');
        re.lastIndex = at = k < 0 ? body.length : k + endTag.length; continue;
      }
      if (env === 'abstract') { out.push(`> **${t('Abstract')}**`, '>'); }
      const c = cur(), isList = /^(itemize|enumerate|description)$/.test(env);
      stack.push({ env, lists: c.lists + (isList ? 1 : 0), last: isList ? env : c.last, quote: c.quote || /^(quote|quotation|abstract|verse)$/.test(env) });
      if (isList) out.push('');
      continue;
    }
    /* \end{...} */
    let k = stack.length - 1; while (k >= 0 && stack[k].env !== env) k--; if (k >= 0) stack.length = k;
    if (/^(itemize|enumerate|description|quote|quotation|abstract|figure|table)$/.test(env)) out.push('');
  }
  flushText(body.slice(at));
  /* an item's text was written after its marker: joined on its line */
  let md = out.join('\n').replace(/\u0003\n+(\s*)/g, '');
  md = md.replace(/\n{3,}/g, '\n\n');
  return md.replace(/\u0001(\d+)\u0001/g, (_, i) => keep[+i]).replace(/\u0001(\d+)\u0001/g, (_, i) => keep[+i]);
}

/* ================= BibTeX ================= */
const bibClean = s => texAccents(String(s)).replace(/\\(textit|emph|textbf|mkbibquote|url|texttt)\s*\{([^{}]*)\}/g, '$2').replace(/\\&/g, '&').replace(/\\%/g, '%').replace(/\\_/g, '_').replace(/--/g, '–').replace(/~/g, ' ').replace(/\\([A-Za-z]+)\s*/g, (m, c) => (Object.hasOwn(LIG, c) ? LIG[c] : '')).replace(/[{}]/g, '').replace(/\s+/g, ' ').trim();
function parseBib(src) {
  /* (the @string names and the field names are the file's own: kept in objects with no prototype, so "constructor"
     is a name like any other) */
  const out = [], strings = { __proto__: null, jan: 'January', feb: 'February', mar: 'March', apr: 'April', may: 'May', jun: 'June', jul: 'July', aug: 'August', sep: 'September', oct: 'October', nov: 'November', dec: 'December' };
  let i = 0; const n = src.length;
  while (i < n && out.length < 50000) {
    const at = src.indexOf('@', i); if (at < 0) break;
    const m = /^@\s*([A-Za-z]+)\s*([{(])/.exec(src.slice(at, at + 64)); if (!m) { i = at + 1; continue; }
    const type = m[1].toLowerCase(), open = at + m[0].length - 1, close = m[2] === '{' ? '}' : ')';
    /* the entry's body, braces balanced */
    let d = 0, j = open; for (; j < n; j++) { const c = src[j]; if (c === '\\') { j++; continue; } if (c === '{' || c === '(' && close === ')') d++; else if (c === '}' || c === ')' && close === ')') { d--; if (d === 0) break; } }
    const body = src.slice(open + 1, j); i = j + 1;
    if (type === 'comment' || type === 'preamble') continue;
    const fields = Object.create(null); let p = 0, key = '';
    if (type !== 'string') { const k = /^\s*([^,\s]*)\s*,/.exec(body); if (k) { key = k[1]; p = k[0].length; } }
    while (p < body.length) {
      const f = /^\s*([\w:.+-]+)\s*=\s*/.exec(body.slice(p)); if (!f) break;
      p += f[0].length; let val = '';
      for (;;) {
        while (body[p] === ' ' || body[p] === '\n' || body[p] === '\t') p++;
        if (body[p] === '{') { const g = group(body, p); val += g[0]; p = g[1]; }
        else if (body[p] === '"') { let q = p + 1, dd = 0; for (; q < body.length; q++) { if (body[q] === '\\') { q++; continue; } if (body[q] === '{') dd++; else if (body[q] === '}') dd--; else if (body[q] === '"' && dd <= 0) break; } val += body.slice(p + 1, q); p = q + 1; }
        else { const w = /^[\w:.+-]+/.exec(body.slice(p)); if (!w) break; val += strings[w[0].toLowerCase()] ?? w[0]; p += w[0].length; }
        while (body[p] === ' ' || body[p] === '\n' || body[p] === '\t') p++;
        if (body[p] === '#') { p++; continue; }
        break;
      }
      fields[f[1].toLowerCase()] = val;
      while (p < body.length && body[p] !== ',') p++; p++;
    }
    if (type === 'string') { for (const [k, v] of Object.entries(fields)) strings[k] = v; continue; }
    out.push({ type, key, fields });
  }
  return out;
}
/* "Knuth, Donald E. and Lamport, Leslie" -> "D. E. Knuth, L. Lamport" */
const authors = s => { if (!s) return ''; const list = bibClean(s).split(/\s+and\s+/i).map(a => { a = a.trim(); if (/^others$/i.test(a)) return 'et al.'; const [last, first] = a.includes(',') ? a.split(/\s*,\s*/) : [a.split(' ').pop(), a.split(' ').slice(0, -1).join(' ')]; const ini = (first || '').split(/[\s-]+/).filter(Boolean).map(x => `${x[0]}.`).join(' '); return `${ini ? `${ini} ` : ''}${last}`.trim(); }); return list.length > 6 ? `${list.slice(0, 6).join(', ')}, et al.` : list.join(', '); };

/* ================= gettext ================= */
const poStr = s => s.replace(/\\(n|t|r|"|\\|a|b|f|v)/g, (_, c) => ({ n: '\n', t: '\t', r: '\r', '"': '"', '\\': '\\', a: '\u0007', b: '\b', f: '\f', v: '\v' })[c]);
function parsePo(src) {
  const L = src.replace(/\r\n?/g, '\n').split('\n'), entries = [];
  let e = null, last = null;
  const flush = () => { if (e && (e.id != null)) entries.push(e); e = null; last = null; };
  const ensure = () => e || (e = { refs: [], flags: [], notes: [], strs: [], obsolete: false });
  for (let raw of L) {
    let obsolete = false;
    if (/^#~/.test(raw)) { obsolete = true; raw = raw.replace(/^#~\s?/, ''); if (/^#\|/.test(raw)) continue; }
    const l = raw.trim();
    if (!l) { if (e && e.id != null) flush(); continue; }
    if (l.startsWith('#')) {
      if (e && e.id != null && last !== 'cmt') flush();
      const x = ensure(); last = 'cmt';
      if (l.startsWith('#:')) x.refs.push(...l.slice(2).trim().split(/\s+/));
      else if (l.startsWith('#,')) x.flags.push(...l.slice(2).split(',').map(f => f.trim()).filter(Boolean));
      else if (l.startsWith('#.')) x.notes.push(l.slice(2).trim());
      else if (l.startsWith('#|')) { /* the previous text */ }
      else x.notes.push(l.slice(1).trim());
      continue;
    }
    const m = /^(msgctxt|msgid_plural|msgid|msgstr(?:\[(\d+)\])?)\s+"(.*)"\s*$/.exec(l);
    if (m) {
      if (m[1] === 'msgctxt' || (m[1] === 'msgid' && e && e.id != null)) { if (e && e.id != null) flush(); }
      const x = ensure(); x.obsolete = x.obsolete || obsolete;
      const v = poStr(m[3]);
      if (m[1] === 'msgctxt') { x.ctx = v; last = 'ctx'; }
      else if (m[1] === 'msgid') { x.id = v; last = 'id'; }
      else if (m[1] === 'msgid_plural') { x.plural = v; last = 'plural'; }
      /* (a plural form's number is at most a few: a msgstr[99999999] would make a list of a hundred million) */
      else { const k = m[2] != null ? +m[2] : 0; if (k > 31) { last = null; continue; } x.strs[k] = v; last = `str${k}`; }
      continue;
    }
    const c = /^"(.*)"\s*$/.exec(l);
    if (c && e && last) {
      const v = poStr(c[1]);
      if (last === 'ctx') e.ctx += v; else if (last === 'id') e.id += v; else if (last === 'plural') e.plural += v; else if (last.startsWith('str')) { const k = +last.slice(3); e.strs[k] = (e.strs[k] || '') + v; }
    }
  }
  flush();
  /* the header: the entry with an empty text */
  const hi = entries.findIndex(x => x.id === '' && !x.ctx), head = Object.create(null);
  if (hi >= 0) { for (const line of (entries[hi].strs[0] || '').split('\n')) { const k = line.indexOf(':'); if (k > 0) head[line.slice(0, k).trim().toLowerCase()] = line.slice(k + 1).trim(); } entries.splice(hi, 1); }
  for (const x of entries) { x.fuzzy = x.flags.includes('fuzzy'); x.done = x.strs.length > 0 && x.strs.every(s => s) && !x.fuzzy; x.empty = !x.strs.some(s => s); }
  return { entries, head };
}

/* ================= opening and drawing ================= */
/* (by the name's extension, looked up as the table's own: "x.constructor" is reStructuredText like any unknown one) */
const kindOf = name => { const e = (String(name).split('.').pop() || '').toLowerCase(); return Object.hasOwn(KIND, e) ? KIND[e] : 'rst'; };
function open(buf, name = '') {
  const e = (String(name).split('.').pop() || '').toLowerCase(), kind = kindOf(name);
  const text = R.oxml ? R.oxml.decode(buf) : new TextDecoder().decode(buf);
  const V = { kind, text: text.replace(/^\uFEFF/, ''), name, template: e === 'pot' };
  if (kind === 'bib') V.bib = parseBib(V.text);
  else if (kind === 'po') V.po = parsePo(V.text);
  return V;
}
const toMd = V => V.kind === 'rst' ? rstToMd(V.text) : V.kind === 'org' ? orgToMd(V.text) : V.kind === 'adoc' ? adocToMd(V.text) : V.kind === 'tex' ? texToMd(V.text) : V.text;
/* the renderer's HTML here: tasks are not ticked from it (nothing is written back), pictures are named, not loaded */
const tidy = html => html.replace(/ data-task="\d+"/g, ' disabled').replace(/<img([^>]*?) data-src="([^"]*)"([^>]*)>/g, (m, a, src, b) => { const alt = (/ alt="([^"]*)"/.exec(a + b) || [])[1] || ''; return `<span class="nb-pic">${ICON('img')}${alt || src}</span>`; });
const LANG = { rst: 'rst', org: 'org', adoc: 'adoc', tex: 'tex', bib: 'bib', po: 'po' };
function render(d, ctx) {
  const V = d.view, ui = d.ui || (d.ui = { src: false, q: '', f: 'all', shown: 300 });
  ctx.body.className = 'pages';
  if (V.kind === 'bib') return renderBib(d, ctx, V, ui);
  if (V.kind === 'po') return renderPo(d, ctx, V, ui);
  const head = `<header class="mu-head"><span class="mu-fmt">${ICON('doc')}${esc(NAME[V.kind])}</span><span class="mu-faint">${esc(t('Read only: shown as a document'))}</span><span class="sb-sp"></span>
    <div class="seg mu-seg" role="tablist" aria-label="${esc(t('View'))}"><i class="ind"></i><button role="tab" data-muv="doc" class="${ui.src ? '' : 'on'}" aria-selected="${!ui.src}">${esc(t('Document'))}</button><button role="tab" data-muv="src" class="${ui.src ? 'on' : ''}" aria-selected="${ui.src}">${esc(t('Source'))}</button></div></header>`;
  let html, toc = [], words = 0;
  if (ui.src) {
    const lines = V.text.length > 4e6 ? V.text.slice(0, 4e6) : V.text;
    html = `<pre class="mu-src"><code>${R.md && R.md.highlight && lines.length < 3e5 ? R.md.highlight(lines, LANG[V.kind]) : esc(lines)}</code></pre>`;
  } else {
    if (!V.md) { try { V.md = toMd(V); } catch { V.md = fence('', V.text); } }
    const r = R.md ? R.md.render(V.md) : { html: `<pre>${esc(V.md)}</pre>`, toc: [], words: 0 };
    html = `<div class="mu-doc">${tidy(r.html)}</div>`; toc = r.toc; words = r.words || 0;
  }
  ctx.body.innerHTML = `<div class="pg md-body mu-pg">${head}${html}</div>`;
  const root = ctx.body.querySelector('.mu-pg');
  requestAnimationFrame(() => R.oxml && R.oxml.seg(root.querySelector('.mu-seg'), true));
  root.querySelector('.mu-seg').addEventListener('click', e => { const b = e.target.closest('[data-muv]'); if (!b || (b.dataset.muv === 'src') === ui.src) return; ui.src = b.dataset.muv === 'src'; R.sound && R.sound('tab_switch'); ctx.redraw(); ctx.top(); });
  /* (counted once, without a list of every line break) */
  if (V.lines == null) { let n = 1; for (let i = V.text.indexOf('\n'); i >= 0; i = V.text.indexOf('\n', i + 1)) n++; V.lines = n; }
  const lines = V.lines;
  return { stats: ui.src ? [[R.num(lines), lines === 1 ? t('line') : t('lines')], [NAME[V.kind], t('format')]] : [[R.num(words), t('words')], [R.num(toc.length), toc.length === 1 ? t('section') : t('sections')], [NAME[V.kind], t('format')]], toc };
}
function renderBib(d, ctx, V, ui) {
  const list = V.bib;
  const yearOf = x => +((/\d{4}/.exec(x.fields.year || x.fields.date || '') || [])[0] || 0);
  const html = x => {
    const f = x.fields, a = authors(f.author || f.editor), y = yearOf(x), title = bibClean(f.title || ''), where = bibClean(f.journal || f.journaltitle || f.booktitle || f.publisher || f.school || f.institution || f.howpublished || '');
    const vol = [f.volume && `${bibClean(f.volume)}${f.number ? `(${bibClean(f.number)})` : ''}`, f.pages && bibClean(f.pages)].filter(Boolean).join(', ');
    const doi = f.doi && bibClean(f.doi).replace(/^https?:\/\/(dx\.)?doi\.org\//i, ''), url = f.url && bibClean(f.url);
    const book = /^(book|inbook|proceedings|phdthesis|mastersthesis|manual)$/.test(x.type);
    return `<li class="bb-it" data-bbk="${esc(x.key)}"><div class="bb-top"><code class="bb-key">${esc(x.key)}</code><span class="bb-type">${esc(x.type)}</span>${y ? `<span class="bb-year">${y}</span>` : ''}</div>
      <p class="bb-ref">${a ? `<span class="bb-au">${esc(a)}</span>${a.endsWith('.') ? '' : '.'} ` : ''}${title ? (book ? `<i>${esc(title)}</i>` : `“${esc(title)}”`) : ''}${where ? `. <span class="bb-in">${esc(where)}</span>` : ''}${vol ? `, ${esc(vol)}` : ''}.</p>
      ${doi || url ? `<p class="bb-links">${doi && /^10\.\S+$/.test(doi) ? `<a href="https://doi.org/${esc(doi)}" target="_blank" rel="noopener">doi:${esc(doi)}</a>` : ''}${url && /^https?:/i.test(url) ? `<a href="${esc(url)}" target="_blank" rel="noopener">${esc(url.replace(/^https?:\/\//, '').slice(0, 80))}</a>` : ''}</p>` : ''}</li>`;
  };
  const sorted = list.slice().sort((a, b) => yearOf(b) - yearOf(a) || String(a.key).localeCompare(String(b.key)));
  ctx.body.innerHTML = `<div class="pg md-body mu-pg bb-pg"><header class="mu-head"><span class="mu-fmt">${ICON('book')}BibTeX</span>
    <label class="lg-q bb-q">${ICON('search')}<input type="search" placeholder="${esc(t('Find an author, title or key'))}" value="${esc(ui.q)}" spellcheck="false" aria-label="${esc(t('Find an author, title or key'))}"></label><span class="mu-faint bb-count" aria-live="polite"></span></header>
    <ol class="bb-list"></ol></div>`;
  const root = ctx.body.querySelector('.bb-pg'), box = root.querySelector('.bb-list'), count = root.querySelector('.bb-count');
  const paint = () => {
    const q = ui.q.toLocaleLowerCase();
    const rows = q ? sorted.filter(x => `${x.key} ${bibClean(x.fields.author || '')} ${bibClean(x.fields.title || '')} ${x.fields.year || ''}`.toLocaleLowerCase().includes(q)) : sorted;
    box.innerHTML = rows.slice(0, 2000).map(html).join('') || `<div class="es es-sm"><b>${esc(list.length ? t('No reference matches the search.') : t('This file has no references.'))}</b></div>`;
    count.textContent = rows.length === 1 ? t('1 reference') : t('{n} references', { n: R.num(rows.length) });
  };
  const q = root.querySelector('.bb-q input'); let qt = 0;
  q.addEventListener('input', () => { clearTimeout(qt); qt = setTimeout(() => { if (!root.isConnected) return; ui.q = q.value.trim(); paint(); }, 120); });
  paint();
  const types = new Set(list.map(x => x.type));
  return { stats: [[R.num(list.length), list.length === 1 ? t('reference') : t('references')], [R.num(types.size), types.size === 1 ? t('type') : t('types')]], toc: [] };
}
function renderPo(d, ctx, V, ui) {
  const { entries, head } = V.po, live = entries.filter(x => !x.obsolete);
  const nDone = live.filter(x => x.done).length, nFuzzy = live.filter(x => x.fuzzy).length, nEmpty = live.filter(x => x.empty).length, nObs = entries.length - live.length;
  const pct = live.length ? Math.round(nDone / live.length * 100) : 0;
  const lang = head.language || head['language-team'] || '';
  const filters = [['all', t('All'), live.length], ['todo', t('Untranslated'), nEmpty], ['fuzzy', t('Fuzzy'), nFuzzy], ...(nObs ? [['old', t('Obsolete'), nObs]] : [])];
  ctx.body.innerHTML = `<div class="pg md-body wide mu-pg po-pg"><header class="mu-head po-head">
      <span class="mu-fmt">${ICON('globe')}${esc(V.template ? t('Translation template') : lang ? t('Translation: {lang}', { lang }) : t('Translation'))}</span>
      ${head['project-id-version'] ? `<span class="mu-faint">${esc(head['project-id-version'])}</span>` : ''}<span class="sb-sp"></span>
      ${V.template ? '' : `<span class="po-bar" title="${esc(t('{pct} % translated', { pct }))}"><i style="width:${pct}%"></i></span><b class="po-pct">${pct} %</b>`}
    </header>
    <div class="po-tools"><div class="po-fs">${filters.map(([k, l, n]) => `<button class="lg-f${ui.f === k ? ' on' : ''}" data-pof="${k}" aria-pressed="${ui.f === k}">${esc(l)}<em>${R.num(n)}</em></button>`).join('')}</div>
      <label class="lg-q po-q">${ICON('search')}<input type="search" placeholder="${esc(t('Find a text'))}" value="${esc(ui.q)}" spellcheck="false" aria-label="${esc(t('Find a text'))}"></label></div>
    <div class="po-tw"><table class="po-t"><thead><tr><th>${esc(t('Source text'))}</th><th>${esc(V.template ? t('Where it is used') : t('Translation'))}</th></tr></thead><tbody></tbody></table></div><div class="po-more"></div></div>`;
  const root = ctx.body.querySelector('.po-pg'), tbody = root.querySelector('tbody'), more = root.querySelector('.po-more');
  const vis = s => esc(s).replace(/\n/g, '<span class="po-nl">↵</span><br>').replace(/\t/g, '<span class="po-nl">→</span>');
  const rowHtml = x => {
    const tr = V.template ? `<span class="po-refs">${esc(x.refs.slice(0, 6).join(' '))}${x.refs.length > 6 ? ' …' : ''}</span>` : x.empty ? `<span class="po-miss">${esc(t('Not translated'))}</span>` : x.plural ? x.strs.map((s, k) => `<div class="po-pl"><small>[${k}]</small> ${vis(s || '')}</div>`).join('') : vis(x.strs[0] || '');
    return `<tr class="${x.fuzzy ? 'fz' : x.empty ? 'miss' : ''}${x.obsolete ? ' old' : ''}"><td>${x.ctx ? `<small class="po-ctx">${esc(x.ctx)}</small>` : ''}${vis(x.id)}${x.plural ? `<div class="po-pl"><small>${esc(t('plural'))}</small> ${vis(x.plural)}</div>` : ''}${x.notes.length ? `<small class="po-note">${esc(x.notes.join(' · ').slice(0, 400))}</small>` : ''}</td>
      <td>${x.fuzzy ? `<span class="po-tag">${esc(t('fuzzy'))}</span>` : ''}${tr}</td></tr>`;
  };
  const paint = () => {
    const q = ui.q.toLocaleLowerCase();
    const base = ui.f === 'old' ? entries.filter(x => x.obsolete) : ui.f === 'todo' ? live.filter(x => x.empty) : ui.f === 'fuzzy' ? live.filter(x => x.fuzzy) : live;
    const rows = q ? base.filter(x => `${x.ctx || ''}\n${x.id}\n${x.plural || ''}\n${x.strs.join('\n')}`.toLocaleLowerCase().includes(q)) : base;
    tbody.innerHTML = rows.slice(0, ui.shown).map(rowHtml).join('') || `<tr><td colspan="2"><div class="es es-sm"><b>${esc(t('Nothing here'))}</b><p>${esc(t('No text matches.'))}</p></div></td></tr>`;
    more.innerHTML = rows.length > ui.shown ? `<button class="btn ghost sm" data-pomore>${esc(t('Show {n} more', { n: R.num(Math.min(300, rows.length - ui.shown)) }))}</button><small>${esc(t('{n} of {total}', { n: R.num(ui.shown), total: R.num(rows.length) }))}</small>` : '';
  };
  root.addEventListener('click', e => {
    const f = e.target.closest('[data-pof]'); if (f) { ui.f = f.dataset.pof; ui.shown = 300; R.sound && R.sound('tab_switch'); root.querySelectorAll('[data-pof]').forEach(b => { const on = b === f; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); }); paint(); return; }
    if (e.target.closest('[data-pomore]')) { ui.shown += 300; paint(); }
  });
  const q = root.querySelector('.po-q input'); let qt = 0;
  q.addEventListener('input', () => { clearTimeout(qt); qt = setTimeout(() => { if (!root.isConnected) return; ui.q = q.value.trim(); ui.shown = 300; paint(); }, 120); });
  paint();
  return { stats: [[R.num(live.length), live.length === 1 ? t('text') : t('texts')], ...(V.template ? [] : [[`${pct} %`, t('translated')], [R.num(nFuzzy), t('fuzzy')]])], toc: [] };
}

/* ================= the preview's samples ================= */
const SAMPLES = {
  rst: `=====================\nStellarVisor in short\n=====================\n\n:Author: The StellarVisor team\n:Version: 2.1\n\nStellarVisor opens your files *instantly*, with **no account** and nothing sent anywhere.\n\nWhat it opens\n=============\n\n- Documents: Markdown, PDF, Word and \`\`.odt\`\`\n- Data: CSV, JSON, SQLite and spreadsheets\n- Media: photos, music and films\n\n.. note::\n\n   Everything is read on your PC. See \`the project page <https://example.com/stellarvisor>\`_.\n\nA small example\n---------------\n\nOpening a file from Python::\n\n    import subprocess\n    subprocess.run(["StellarVisor.exe", "notes.rst"])\n\n.. code-block:: json\n\n   { "theme": "night", "paper": "sepia" }\n\n=========  ========\nViewer     Formats\n=========  ========\nTables     12\nDocuments  9\n=========  ========\n`,
  org: `#+TITLE: Trip planning\n#+AUTHOR: Marta\n\n* TODO Book the train :travel:\n  SCHEDULED: <2026-12-04 Fri>\n- [X] Compare prices\n- [ ] Pay with the card\n* DONE Hotel\n  The hotel is /ten minutes/ from the station, see [[https://example.com/hotel][the map]].\n* Packing list\n| Item     | Who   |\n|----------+-------|\n| Camera   | Luis  |\n| Charger  | Marta |\n\n#+BEGIN_SRC python\ntotal = 84 + 212\nprint(total)\n#+END_SRC\n`,
  adoc: `= Release notes 2.1\nThe StellarVisor team\n:toc:\n\nThis release opens *many* more files.\n\n== What is new\n\n* Spreadsheets: \`.xlsx\`, \`.ods\` and \`.xls\`\n* Outlook messages (\`.msg\`)\n** with their attachments\n\nNOTE: Nothing is sent anywhere.\n\n.Opening from the command line\n[source,powershell]\n----\nStart-Process StellarVisor.exe notes.adoc\n----\n\n|===\n| Format | Viewer\n\n| .xlsx | Tables\n| .msg | Emails\n|===\n`,
  tex: `\\documentclass{article}\n\\title{Reading habits in the beta}\n\\author{Marta Gil \\and Luis Pardo}\n\\begin{document}\n\\maketitle\n\\begin{abstract}\nWe look at a week of reading sessions and find that \\emph{Fridays} are the busiest.\n\\end{abstract}\n\\section{Data}\nSessions were counted per day (see Table~\\ref{tab:days}). The mean is $\\bar{x} = 54.7$ readers.\n\\begin{itemize}\n  \\item Times are in minutes\n  \\item Each session counts once\n\\end{itemize}\n\\begin{table}[h]\n\\begin{tabular}{lr}\n\\hline\nDay & Readers \\\\\n\\hline\nMonday & 42 \\\\\nFriday & 88 \\\\\n\\hline\n\\end{tabular}\n\\caption{Readers per day}\\label{tab:days}\n\\end{table}\n\\section{Results}\nThe growth follows\n\\begin{equation}\n  r(t) = r_0 \\, e^{kt}\n\\end{equation}\nas in \\cite{knuth84}.\n\\end{document}\n`,
  bib: `@string{tug = "TUGboat"}\n@article{knuth84,\n  author = {Knuth, Donald E.},\n  title = {Literate Programming},\n  journal = {The Computer Journal},\n  volume = 27, number = 2, pages = {97--111},\n  year = 1984,\n  doi = {10.1093/comjnl/27.2.97}\n}\n@book{lamport94,\n  author = "Leslie Lamport",\n  title = "{\\LaTeX}: A Document Preparation System",\n  publisher = {Addison-Wesley}, year = {1994}, edition = {2nd}\n}\n@inproceedings{garcia2020,\n  author = {Garc{\\'\\i}a, Ana and M{\\"u}ller, Jonas and others},\n  title = {Reading on Screens},\n  booktitle = {Proceedings of the Readers' Conference},\n  year = {2020}, pages = {12--19}, url = {https://example.com/reading}\n}\n`,
  po: `# Spanish translation of StellarVisor\nmsgid ""\nmsgstr ""\n"Project-Id-Version: StellarVisor 2.1\\n"\n"Language: es\\n"\n"Plural-Forms: nplurals=2; plural=(n != 1);\\n"\n\n#: js/app.js:120\nmsgid "Open a file"\nmsgstr "Abrir un archivo"\n\n#: js/app.js:244\n#, fuzzy\nmsgid "Save a copy"\nmsgstr "Guardar"\n\n#: js/app.js:301\nmsgid "One file"\nmsgid_plural "{n} files"\nmsgstr[0] "Un archivo"\nmsgstr[1] "{n} archivos"\n\n#. The button under the reader\n#: js/reader.js:12\nmsgid "Night, Paper or Sepia"\nmsgstr ""\n\n#~ msgid "Old text"\n#~ msgstr "Texto antiguo"\n`,
};
const sample = name => new TextEncoder().encode(SAMPLES[kindOf(name)]).buffer;

R.markup = { open, render, sample, rstToMd, orgToMd, adocToMd, texToMd, parseBib, parsePo, authors, bibClean, KIND };
})();
