/* StellarReader · Markdown for the preview: a small CommonMark-ish renderer (headings, paragraphs, emphasis, links, code,
   lists with tasks, quotes, tables, rules) and a tiny highlighter in the Stellar palette. In the app this moves to Rust
   (pulldown-cmark for the document, tree-sitter grammars for the Code module's languages). */
'use strict';
(() => {
const esc = R.esc;
const slug = s => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\w\s-]/g, '').trim().replace(/\s+/g, '-') || 'seccion';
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
const htmlBlock = s => s.split(/(<\/?[a-zA-Z][^>]*>)/).map((p, i) => i % 2 ? cleanTag(p) : esc(p).replace(/&amp;(#?\w+;)/g, '&$1')).join('');
const HTML_START = /^\s*<\/?([a-zA-Z][\w-]*)(?=[\s>/]|$)/;

function inline(s) {
  const codes = [];
  s = s.replace(/`([^`]+)`/g, (_, c) => { codes.push(c); return `\u0000${codes.length - 1}\u0000`; });
  s = esc(s)
    .replace(/&lt;(\/?)(br|kbd|sub|sup|b|i|u|s|mark|small)\s*\/?&gt;/gi, (_, c, t) => `<${c}${t.toLowerCase()}>`)
    .replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, (_, a, u) => `<img alt="${a}" data-src="${safeUrl(u)}">`)
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, t, u) => `<a href="${safeUrl(u)}" target="_blank" rel="noopener">${t}</a>`)
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/__([^_]+)__/g, '<strong>$1</strong>')
    .replace(/(^|[^*\w])\*([^*\s][^*]*?)\*/g, '$1<em>$2</em>')
    .replace(/(^|[\s(])_([^_\s][^_]*?)_(?=[\s.,;:!?)]|$)/g, '$1<em>$2</em>')
    .replace(/~~([^~]+)~~/g, '<del>$1</del>');
  return s.replace(/\u0000(\d+)\u0000/g, (_, i) => `<code>${esc(codes[+i])}</code>`);
}

const LIST = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/;
const BLOCK = /^(#{1,6}\s|```|~~~|\s*>|\s*([-*+]|\d+[.)])\s+)/;
const TSEP = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/;

function list(items) {
  const base = items[0].ind, ordered = /^\d/.test(items[0].mk);
  let html = ordered ? '<ol>' : '<ul>';
  for (let k = 0; k < items.length;) {
    const it = items[k++]; const kids = [];
    while (k < items.length && items[k].ind > base) kids.push(items[k++]);
    const task = /^\[([ xX])\]\s+(.*)$/.exec(it.text);
    if (task) {
      const on = task[1] !== ' ';
      html += `<li class="task"><button class="check${on ? ' on' : ''}" data-task="${it.line}" role="checkbox" aria-checked="${on}" aria-label="Tarea">${R.ic('check')}</button><span>${inline(task[2])}${kids.length ? list(kids) : ''}</span></li>`;
    } else html += `<li>${inline(it.text)}${kids.length ? list(kids) : ''}</li>`;
  }
  return html + (ordered ? '</ol>' : '</ul>');
}

/* returns { html, toc: [{lv, text, id}], words } */
function render(src, off = 0, ids = {}) {
  const lines = src.replace(/\r\n?/g, '\n').split('\n');
  const out = [], toc = [];
  /* ids start with h- so a heading never takes the id of a piece of the app (#toc, #toasts...) */
  const uid = t => { const b = `h-${slug(t)}`; let id = b, n = 2; while (ids[id]) id = `${b}-${n++}`; ids[id] = 1; return id; };
  let i = 0, m;
  while (i < lines.length) {
    const l = lines[i];
    if (!l.trim()) { i++; continue; }
    /* comments are not shown; an HTML block runs to the next blank line */
    if (/^\s*<!--/.test(l)) { while (i < lines.length && !lines[i].includes('-->')) i++; i++; continue; }
    if ((m = HTML_START.exec(l)) && TAGS.has(m[1].toLowerCase())) {
      const buf = []; while (i < lines.length && lines[i].trim()) buf.push(lines[i++]);
      out.push(htmlBlock(buf.join('\n'))); continue;
    }
    if ((m = /^(```|~~~)\s*([\w+#-]*)/.exec(l))) {
      const fence = m[1], lang = m[2].toLowerCase(), buf = []; i++;
      while (i < lines.length && !lines[i].startsWith(fence)) buf.push(lines[i++]);
      i++;
      out.push(`<pre><span class="cb-lang">${esc(langName(lang) || lang || 'Texto')}</span><code>${highlight(buf.join('\n'), lang)}</code></pre>`);
      continue;
    }
    if ((m = /^(#{1,6})\s+(.*?)\s*#*\s*$/.exec(l))) {
      const lv = m[1].length, id = uid(m[2]);
      toc.push({ lv, text: m[2].replace(/[*_`~]/g, ''), id });
      out.push(`<h${lv} id="${id}">${inline(m[2])}</h${lv}>`); i++; continue;
    }
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(l)) { out.push('<hr>'); i++; continue; }
    if (/^\s*>/.test(l)) {
      const start = i, buf = []; while (i < lines.length && /^\s*>/.test(lines[i])) buf.push(lines[i++].replace(/^\s*>\s?/, ''));
      out.push(`<blockquote>${render(buf.join('\n'), off + start, ids).html}</blockquote>`); continue;
    }
    if (l.includes('|') && i + 1 < lines.length && TSEP.test(lines[i + 1])) {
      const cells = r => r.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map(c => c.trim());
      const head = cells(l), al = cells(lines[i + 1]).map(c => c.endsWith(':') ? (c.startsWith(':') ? 'center' : 'right') : '');
      i += 2; const rows = [];
      while (i < lines.length && lines[i].includes('|') && lines[i].trim()) rows.push(cells(lines[i++]));
      const td = (t, c, k) => `<${t}${al[k] ? ` style="text-align:${al[k]}"` : ''}>${inline(c)}</${t}>`;
      out.push(`<div class="tbl"><table><thead><tr>${head.map((c, k) => td('th', c, k)).join('')}</tr></thead><tbody>${rows.map(r => `<tr>${r.map((c, k) => td('td', c, k)).join('')}</tr>`).join('')}</tbody></table></div>`);
      continue;
    }
    if (LIST.test(l)) {
      const items = [];
      while (i < lines.length && (m = LIST.exec(lines[i]))) {
        items.push({ ind: m[1].length, mk: m[2], text: m[3], line: i + off }); i++;
        while (i < lines.length && lines[i].trim() && !LIST.test(lines[i]) && /^\s{2,}/.test(lines[i])) items[items.length - 1].text += ' ' + lines[i++].trim();
      }
      out.push(list(items)); continue;
    }
    const buf = [];
    while (i < lines.length && lines[i].trim() && !(buf.length && BLOCK.test(lines[i]))) buf.push(lines[i++]);
    out.push(`<p>${inline(buf.join(' '))}</p>`);
  }
  const words = (src.match(/[\p{L}\p{N}]+/gu) || []).length;
  return { html: out.join('\n'), toc, words };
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
};
const ALIAS = { rs: 'rust', javascript: 'js', ts: 'js', typescript: 'js', jsx: 'js', tsx: 'js', mjs: 'js', cjs: 'js', python: 'py', bash: 'sh', shell: 'sh', zsh: 'sh',
  powershell: 'sh', ps1: 'sh', bat: 'sh', cmd: 'sh', yaml: 'toml', yml: 'toml', ini: 'toml', cfg: 'toml', conf: 'toml', env: 'toml', gitignore: 'toml', jsonc: 'json',
  cpp: 'c', cc: 'c', h: 'c', hpp: 'c', csharp: 'cs', kts: 'kt', kotlin: 'kt', ruby: 'rb', scss: 'css', less: 'css', htm: 'html', xml: 'html', svg: 'html', vue: 'html', golang: 'go' };
const LANG_NAME = { rust: 'Rust', js: 'JavaScript', py: 'Python', toml: 'TOML', json: 'JSON', sh: 'Shell', css: 'CSS', c: 'C y C++', cs: 'C#', java: 'Java',
  go: 'Go', sql: 'SQL', lua: 'Lua', php: 'PHP', kt: 'Kotlin', swift: 'Swift', rb: 'Ruby', html: 'HTML', md: 'Markdown', ts: 'TypeScript', yaml: 'YAML', xml: 'XML' };
const COMMENT = { slash: '\\/\\/.*|\\/\\*[\\s\\S]*?\\*\\/', hash: '#.*', dash: '--.*', both: '\\/\\/.*|#.*|\\/\\*[\\s\\S]*?\\*\\/' };
const RE_CACHE = {}, KW_CACHE = {};
function markup(code) {
  const re = /(<!--[\s\S]*?-->)|(<\/?[\w:.-]+)|([\w:.-]+)(?=\s*=)|("[^"]*"|'[^']*')|(\/?>)/g;
  let out = '', last = 0, m;
  while ((m = re.exec(code))) {
    out += esc(code.slice(last, m.index)); last = re.lastIndex;
    const [t, c, tag, attr, s, end] = m;
    out += c ? `<span class="tk-c">${esc(c)}</span>` : tag ? `<span class="tk-k">${esc(tag)}</span>` : attr ? `<span class="tk-f">${esc(attr)}</span>` : s ? `<span class="tk-s">${esc(s)}</span>` : `<span class="tk-k">${esc(end || t)}</span>`;
  }
  return out + esc(code.slice(last));
}
function highlight(code, lang) {
  lang = ALIAS[lang] || lang;
  if (lang === 'html') return markup(code);
  const L = LANGS[lang]; if (!L) return esc(code);
  const kw = KW_CACHE[lang] || (KW_CACHE[lang] = new Set(L[1].split(' '))), ci = lang === 'sql';
  const re = RE_CACHE[lang] || (RE_CACHE[lang] = new RegExp([
    `(${COMMENT[L[0]]})`,
    '("(?:\\\\.|[^"\\\\\\n])*"|\'(?:\\\\.|[^\'\\\\\\n])*\'|`(?:\\\\.|[^`\\\\])*`)',
    '(\\b\\d[\\d_.]*\\b)', '([A-Za-z_]\\w*)(?=\\s*!?\\()', '([A-Za-z_$][\\w$]*)'].join('|'), 'g'));
  re.lastIndex = 0;
  const isKw = w => kw.has(ci ? w.toLowerCase() : w);
  let out = '', last = 0, m;
  while ((m = re.exec(code))) {
    out += esc(code.slice(last, m.index)); last = re.lastIndex;
    const [, c, s, n, f, w] = m;
    if (c) out += `<span class="tk-c">${esc(c)}</span>`;
    else if (s) out += `<span class="tk-s">${esc(s)}</span>`;
    else if (n) out += `<span class="tk-n">${n}</span>`;
    else if (f) out += isKw(f) ? `<span class="tk-k">${f}</span>` : `<span class="tk-f">${f}</span>`;
    else if (w) out += isKw(w) ? `<span class="tk-k">${w}</span>` : /^[A-Z]/.test(w) && !ci ? `<span class="tk-t">${w}</span>` : w;
  }
  return out + esc(code.slice(last));
}
/* one highlighted line per entry: a span cut by a line break is closed at the end of the line and opened again at the
   start of the next one (comments and strings over several lines) */
function highlightLines(code, lang) {
  const lines = highlight(code, lang).split('\n'), out = [];
  let carry = '';
  for (let l of lines) {
    l = carry + l; carry = '';
    const opens = [...l.matchAll(/<span class="([^"]+)">|<\/span>/g)];
    let depth = 0, cls = '';
    for (const o of opens) { if (o[1]) { depth++; cls = o[1]; } else depth--; }
    if (depth > 0) { l += '</span>'; carry = `<span class="${cls}">`; }
    out.push(l);
  }
  return out;
}
const langOf = name => { const e = R.ext(name), b = String(name).toLowerCase(); return ALIAS[e] || (LANGS[e] ? e : e === 'html' ? 'html' : b === 'dockerfile' || b === 'makefile' ? 'sh' : ''); };
const langName = l => LANG_NAME[ALIAS[l] || l] || '';

R.md = { render, highlight, highlightLines, langOf, langName, slug };
})();
