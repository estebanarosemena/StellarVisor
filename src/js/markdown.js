/* StellarReader · Markdown for the preview: a small CommonMark-ish renderer (headings, paragraphs, emphasis, links, code,
   lists with tasks, quotes, tables, rules) and a tiny highlighter in the Stellar palette. In the app this moves to Rust
   (pulldown-cmark for the document, tree-sitter grammars for the Code module's languages). */
'use strict';
(() => {
const esc = R.esc;
const slug = s => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\w\s-]/g, '').trim().replace(/\s+/g, '-') || 'seccion';
const safeUrl = u => /^\s*(javascript|data|vbscript):/i.test(u) ? '#' : u;

function inline(s) {
  const codes = [];
  s = s.replace(/`([^`]+)`/g, (_, c) => { codes.push(c); return `\u0000${codes.length - 1}\u0000`; });
  s = esc(s)
    .replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, (_, a, u) => `<img alt="${a}" src="${safeUrl(u)}">`)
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
  const uid = t => { const b = slug(t); let id = b, n = 2; while (ids[id]) id = `${b}-${n++}`; ids[id] = 1; return id; };
  let i = 0, m;
  while (i < lines.length) {
    const l = lines[i];
    if (!l.trim()) { i++; continue; }
    if ((m = /^(```|~~~)\s*([\w+#-]*)/.exec(l))) {
      const fence = m[1], lang = m[2].toLowerCase(), buf = []; i++;
      while (i < lines.length && !lines[i].startsWith(fence)) buf.push(lines[i++]);
      i++;
      out.push(`<pre><span class="cb-lang">${esc(LANG_NAME[lang] || lang || 'Texto')}</span><code>${highlight(buf.join('\n'), lang)}</code></pre>`);
      continue;
    }
    if ((m = /^(#{1,6})\s+(.*?)\s*#*\s*$/.exec(l))) {
      const lv = m[1].length, id = uid(m[2]);
      toc.push({ lv, text: m[2].replace(/[*_`~]/g, ''), id });
      out.push(`<h${lv} id="${id}">${inline(m[2])}</h${lv}>`); i++; continue;
    }
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(l)) { out.push('<hr>'); i++; continue; }
    if (/^\s*>/.test(l)) {
      const buf = []; while (i < lines.length && /^\s*>/.test(lines[i])) buf.push(lines[i++].replace(/^\s*>\s?/, ''));
      out.push(`<blockquote>${render(buf.join('\n'), off, ids).html}</blockquote>`); continue;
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

/* ---------- the highlighter: comments, strings, numbers, keywords, calls and types ---------- */
const KW = {
  rust: 'as async await break const continue crate dyn else enum extern false fn for if impl in let loop match mod move mut pub ref return self Self static struct super trait true type unsafe use where while',
  js: 'async await break case catch class const continue default delete do else export extends false finally for from function if import in instanceof let new null of return static super switch this throw true try typeof undefined var void while yield interface type',
  py: 'and as assert async await break class continue def del elif else except False finally for from global if import in is lambda None nonlocal not or pass raise return True try while with yield self',
  toml: 'true false', json: 'true false null',
  sh: 'if then else fi for do done while case esac function in echo export local return cd',
  css: 'important',
};
const ALIAS = { rs: 'rust', javascript: 'js', ts: 'js', typescript: 'js', jsx: 'js', tsx: 'js', python: 'py', bash: 'sh', shell: 'sh', powershell: 'sh', ps1: 'sh', yaml: 'toml', yml: 'toml' };
const LANG_NAME = { rust: 'Rust', rs: 'Rust', js: 'JavaScript', javascript: 'JavaScript', ts: 'TypeScript', typescript: 'TypeScript', py: 'Python', python: 'Python',
  toml: 'TOML', json: 'JSON', sh: 'Bash', bash: 'Bash', css: 'CSS', html: 'HTML', yaml: 'YAML', md: 'Markdown' };
const RE_CACHE = {};
function highlight(code, lang) {
  lang = ALIAS[lang] || lang;
  if (!lang || !(lang in KW)) return esc(code);
  const kw = new Set(KW[lang].split(' ')), hash = ['py', 'sh', 'toml'].includes(lang);
  const re = RE_CACHE[lang] || (RE_CACHE[lang] = new RegExp([
    hash ? '(#.*)' : '(\\/\\/.*|\\/\\*[\\s\\S]*?\\*\\/)',
    '("(?:\\\\.|[^"\\\\\\n])*"|\'(?:\\\\.|[^\'\\\\\\n])*\'|`(?:\\\\.|[^`\\\\])*`)',
    '(\\b\\d[\\d_.]*\\b)', '([A-Za-z_]\\w*)(?=\\s*!?\\()', '([A-Za-z_]\\w*)'].join('|'), 'g'));
  re.lastIndex = 0;
  let out = '', last = 0, m;
  while ((m = re.exec(code))) {
    out += esc(code.slice(last, m.index)); last = re.lastIndex;
    const [, c, s, n, f, w] = m;
    if (c) out += `<span class="tk-c">${esc(c)}</span>`;
    else if (s) out += `<span class="tk-s">${esc(s)}</span>`;
    else if (n) out += `<span class="tk-n">${n}</span>`;
    else if (f) out += kw.has(f) ? `<span class="tk-k">${f}</span>` : `<span class="tk-f">${f}</span>`;
    else if (w) out += kw.has(w) ? `<span class="tk-k">${w}</span>` : /^[A-Z]/.test(w) ? `<span class="tk-t">${w}</span>` : w;
  }
  return out + esc(code.slice(last));
}

R.md = { render, highlight, slug };
})();
