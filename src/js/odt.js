/* StellarVisor · the other word processors' documents, on the same A4 sheet as Word's: OpenDocument text (.odt, and
   the flat .fodt), Rich Text (.rtf) and the old Word 97-2003 documents (.doc). Each is turned into the HTML the Word
   reader makes (js/docx.js: headings with their outline, paragraphs, lists, tables, pictures, links, notes), so the
   reader shows it the same way, and Edit works on it too (saving makes a .docx copy; the original is never touched).
   R.docx.toHtml is wrapped: what a file is is read from its bytes, not its name (an .rtf saved as .doc, a .docx renamed
   .odt). Everything is escaped as it is written; no style, script or address from the file reaches the page except
   pictures of its own (as blob URLs) and web or mail links. Bounded: groups nested 400 deep at most in RTF, pieces and
   formatting pages counted in .doc, two million elements in OpenDocument's XML. The readers are pure enough for
   tools/test.mjs (they need no DOM). */
'use strict';
(() => {
const R = window.R = window.R || {};
const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = s => String(s).replace(/[&<>"']/g, c => ESC[c]);
const MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', bmp: 'image/bmp', webp: 'image/webp', svg: 'image/svg+xml' };
const words = s => (String(s).match(/[\p{L}\p{N}]+/gu) || []).length;
const okHref = u => /^(https?:|mailto:)/i.test(String(u).trim()) ? String(u).trim() : null;
const lum = hex => { const n = parseInt(hex, 16); return (.299 * (n >> 16) + .587 * ((n >> 8) & 255) + .114 * (n & 255)) / 255; };
/* a document's own text colour, as the Word reader writes it (never one that vanishes on the Night sheet) */
const colorSpan = (hex, inner) => { if (!/^[0-9a-f]{6}$/i.test(hex || '')) return inner; const l = lum(hex); return l > .08 && l < .92 ? `<span class="dx-c${l < .42 ? ' dx-dk' : ''}" style="--c:#${hex}">${inner}</span>` : inner; };
const markSpan = (hex, inner) => /^[0-9a-f]{6}$/i.test(hex || '') && hex.toUpperCase() !== 'FFFFFF' ? `<mark style="--hl:#${hex}">${inner}</mark>` : inner;
/* headings' ids, as the Word reader makes them */
const idMaker = () => { const ids = {}; return t => { const b = `h-${R.md && R.md.slug ? R.md.slug(t) : 'section'}`; let id = b, n = 2; while (ids[id]) id = `${b}-${n++}`; ids[id] = 1; return id; }; };
const unent = t => t.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
/* the empty paragraphs at the end of a document, let go (a loop: a regular expression ending in $ would try again
   from every one of them) */
const EMPTY_P = '<p class="dx-empty"><br></p>';
const trimEmpty = s => { let e = s.length; while (e >= EMPTY_P.length && s.startsWith(EMPTY_P, e - EMPTY_P.length)) e -= EMPTY_P.length; return e < s.length ? s.slice(0, e) : s; };

/* ================= OpenDocument text ================= */
function odtStyles(docs) {
  const X = R.oxml, map = new Map(), lists = new Map();
  for (const doc of docs) {
    if (!doc) continue;
    for (const st of X.all(doc, 'style')) {
      const name = X.attr(st, 'name'); if (!name) continue;
      const tp = X.kid(st, 'text-properties'), pp = X.kid(st, 'paragraph-properties');
      const o = { parent: X.attr(st, 'parent-style-name'), display: (X.attr(st, 'display-name') || name).replace(/_20_/g, ' '), level: +X.attr(st, 'default-outline-level') || 0, list: X.attr(st, 'list-style-name') };
      if (tp) {
        const fw = X.attr(tp, 'font-weight'); if (fw) o.b = /^(bold|[6-9]00)$/.test(fw);
        const fs = X.attr(tp, 'font-style'); if (fs) o.i = fs === 'italic' || fs === 'oblique';
        const u = X.attr(tp, 'text-underline-style'); if (u) o.u = u !== 'none';
        const s = X.attr(tp, 'text-line-through-style'); if (s) o.s = s !== 'none';
        const pos = X.attr(tp, 'text-position'); if (pos) o.pos = /^(super|\d)/.test(pos) && !/^-/.test(pos) ? (/^0%?\s/.test(pos) || pos === '0%' ? '' : 'sup') : /^(sub|-)/.test(pos) ? 'sub' : '';
        const c = X.attr(tp, 'color'); if (c && /^#[0-9a-f]{6}$/i.test(c)) o.color = c.slice(1);
        const bg = X.attr(tp, 'background-color'); if (bg && /^#[0-9a-f]{6}$/i.test(bg)) o.bg = bg.slice(1);
        const fn = X.attr(tp, 'font-name') || X.attr(tp, 'font-family'); if (fn && /mono|courier|consolas|menlo/i.test(fn)) o.code = true;
      }
      if (pp) { const a = X.attr(pp, 'text-align'); if (a) o.al = a === 'center' ? 'center' : a === 'end' || a === 'right' ? 'right' : a === 'justify' ? 'justify' : ''; }
      map.set(name, o);
    }
    for (const ls of X.all(doc, 'list-style')) {
      const name = X.attr(ls, 'name'); if (!name) continue;
      const lv = {};
      for (const k of X.kids(ls)) { const n = X.ln(k), l = +X.attr(k, 'level') || 1; lv[l] = n === 'list-level-style-number' ? { tag: 'ol', fmt: X.attr(k, 'num-format') || '1', start: +X.attr(k, 'start-value') || 1 } : { tag: 'ul' }; }
      lists.set(name, lv);
    }
  }
  /* a property looked up through the parents (at most 12 of them) */
  const get = (name, k) => { for (let n = 0, s = map.get(name); s && n < 12; n++, s = map.get(s.parent)) if (s[k] !== undefined && s[k] !== null && s[k] !== '') return s[k]; return undefined; };
  return { map, lists, get };
}
async function odtToHtml(doc, readPart, stylesDoc) {
  const X = R.oxml, S = odtStyles([stylesDoc, doc]), urls = [], toc = [], notes = [], uid = idMaker();
  let nWords = 0;
  const body = X.find(doc, 'text');
  if (!body || X.ln(body) !== 'text') throw new Error('bad_odt');
  const pics = [];
  const inline = (el, link) => {
    let out = '';
    for (const x of el.c) {
      if (typeof x === 'string') { out += esc(x); nWords += words(x); continue; }
      const n = X.ln(x);
      if (n === 's') out += '&nbsp;'.repeat(Math.min(200, +X.attr(x, 'c') || 1));
      else if (n === 'tab') out += '<span class="dx-tab"></span>';
      else if (n === 'line-break') out += '<br>';
      else if (n === 'span') out += styled(X.attr(x, 'style-name'), inline(x, link), link);
      else if (n === 'a') { const href = okHref(X.attr(x, 'href') || ''), inner = inline(x, true); out += href ? `<a href="${esc(href)}" target="_blank" rel="noopener">${inner}</a>` : inner; }
      else if (n === 'note') {
        const cite = X.kid(x, 'note-citation'), nb = X.kid(x, 'note-body');
        notes.push(nb ? blocks(nb, true) : '');
        out += `<sup class="dx-fn">${esc(cite ? X.text(cite) : notes.length)}</sup>`;
      }
      else if (n === 'frame') out += frame(x);
      else if (n === 'annotation' || n === 'bookmark' || n === 'bookmark-start' || n === 'bookmark-end' || n === 'soft-page-break' || n === 'reference-mark-start' || n === 'reference-mark-end' || n === 'tracked-changes' || n === 'change-start' || n === 'change-end' || n === 'change') continue;
      else out += inline(x, link);   /* fields, sequences, meta: their text */
    }
    return out;
  };
  const frame = f => {
    const X_ = X; let out = '';
    for (const k of X_.kids(f)) {
      const n = X_.ln(k);
      if (n === 'image' && !out) {
        const href = X_.attr(k, 'href') || '', bin = X_.kid(k, 'binary-data'), title = X_.kid(f, 'title') || X_.kid(f, 'desc');
        const w = Math.round(lenPx(X_.attr(f, 'width'))), h = Math.round(lenPx(X_.attr(f, 'height')));
        if (bin) { pics.push({ data: X_.text(bin), type: 'image/png', w, h, alt: title ? X_.text(title) : '' }); out = `<img data-odp="${pics.length - 1}">`; }
        else if (href && !/^[a-z][\w+.-]*:/i.test(href)) { const e = (href.split('.').pop() || '').toLowerCase(); if (Object.hasOwn(MIME, e)) { pics.push({ path: href.replace(/^\.\//, ''), type: MIME[e], w, h, alt: title ? X_.text(title) : '' }); out = `<img data-odp="${pics.length - 1}">`; } }
      } else if (n === 'text-box') { const inner = blocks(k, true); if (inner) out += `<span class="dx-box">${inner.replace(/<\/?(p|h\d)[^>]*>/g, m => (m[1] === '/' ? '<br>' : ''))}</span>`; }
    }
    return out;
  };
  const styled = (name, inner, link) => {
    if (!inner || !name) return inner;
    let out = inner;
    if (S.get(name, 'code')) out = `<code>${out}</code>`;
    if (S.get(name, 'b')) out = `<b>${out}</b>`;
    if (S.get(name, 'i')) out = `<i>${out}</i>`;
    if (S.get(name, 'u') && !link) out = `<u>${out}</u>`;
    if (S.get(name, 's')) out = `<s>${out}</s>`;
    const pos = S.get(name, 'pos'); if (pos === 'sup') out = `<sup>${out}</sup>`; else if (pos === 'sub') out = `<sub>${out}</sub>`;
    const c = S.get(name, 'color'); if (c && !link) out = colorSpan(c, out);
    const bg = S.get(name, 'bg'); if (bg) out = markSpan(bg, out);
    return out;
  };
  const headingLevel = name => {
    const disp = String(S.get(name, 'display') || name || '');
    if (/^title$/i.test(disp)) return -1;
    const m = /^heading\s*(\d)/i.exec(disp); if (m) return +m[1];
    return +S.get(name, 'level') || 0;
  };
  const para = (p, inCell) => {
    const name = X.attr(p, 'style-name'), html = inline(p), al = S.get(name, 'al'), at = al ? ` style="text-align:${al}"` : '';
    const isH = X.ln(p) === 'h', lv0 = isH ? (+X.attr(p, 'outline-level') || headingLevel(name) || 1) : headingLevel(name);
    const text = html.replace(/<[^>]+>/g, '').trim();
    const inner = styled(name, html);
    if ((isH || lv0) && text && !inCell) {
      const title = lv0 === -1, lv = title ? 1 : Math.min(6, lv0 + 1), clean = unent(text), id = uid(clean);
      toc.push({ id, lv, text: clean });
      return `<h${lv} id="${id}"${at}${title ? ' class="dx-title"' : ''}>${html}</h${lv}>`;
    }
    const disp = String(S.get(name, 'display') || '');
    if (/^subtitle$/i.test(disp)) return `<p class="dx-sub"${at}>${inner}</p>`;
    if (/^quotations?$/i.test(disp)) return `<blockquote><p${at}>${inner || '<br>'}</p></blockquote>`;
    if (/preformatted/i.test(disp)) return `<pre><code>${html.replace(/<(?!\/?(b|i|u|s|span)\b)[^>]+>/g, '').replace(/&nbsp;/g, ' ')}</code></pre>`;
    return inner ? `<p${at}>${inner}</p>` : '<p class="dx-empty"><br></p>';
  };
  const list = (l, depth, styleName) => {
    const sn = X.attr(l, 'style-name') || styleName, def = (S.lists.get(sn) || {})[Math.min(10, depth + 1)] || { tag: 'ul' };
    const tag = def.tag, type = /^[aAiI]$/.test(def.fmt || '') ? def.fmt : '';   /* (the file's own word: never looked up in an object) */
    let out = `<${tag}${type ? ` type="${type}"` : ''}${tag === 'ol' && def.start > 1 ? ` start="${def.start}"` : ''}>`;
    for (const it of X.kids(l)) {
      const n = X.ln(it); if (n !== 'list-item' && n !== 'list-header') continue;
      let inner = '';
      for (const k of X.kids(it)) {
        const kn = X.ln(k);
        if (kn === 'list') inner += depth < 12 ? list(k, depth + 1, sn) : '';
        /* (read once: a second reading counted its words again and gave its notes and pictures twice); the item's
           paragraphs one under the other */
        else if (kn === 'p' || kn === 'h') { const h = inline(k); if (h) inner += (inner && !/<\/(ul|ol)>$/.test(inner) ? '<br>' : '') + styled(X.attr(k, 'style-name'), h); }
        else inner += blocks({ c: [k] });
      }
      out += `<li>${inner || '<br>'}</li>`;
    }
    return `${out}</${tag}>`;
  };
  const table = tb => {
    let rows = '';
    const walk = el => {
      for (const x of X.kids(el)) {
        const n = X.ln(x);
        if (/^table-(header-)?rows$|^table-row-group$/.test(n)) { walk(x); continue; }
        if (n !== 'table-row') continue;
        let cells = '';
        const head = X.ln(el) === 'table-header-rows';
        for (const ce of X.kids(x)) {
          const cn = X.ln(ce); if (cn !== 'table-cell') continue;
          const cs = Math.max(1, Math.min(63, +X.attr(ce, 'number-columns-spanned') || 1)), rs = Math.max(1, Math.min(1000, +X.attr(ce, 'number-rows-spanned') || 1));
          const rep = Math.max(1, Math.min(64, +X.attr(ce, 'number-columns-repeated') || 1)), tag = head ? 'th' : 'td';
          const one = `<${tag}${cs > 1 ? ` colspan="${cs}"` : ''}${rs > 1 ? ` rowspan="${rs}"` : ''}>${blocks(ce, true)}</${tag}>`;
          cells += one.repeat(rep);
        }
        const rrep = Math.max(1, Math.min(200, +X.attr(x, 'number-rows-repeated') || 1));
        const tr = head ? `<thead><tr>${cells}</tr></thead>` : `<tr>${cells}</tr>`;
        rows += tr.repeat(rrep);
      }
    };
    walk(tb);
    return `<div class="tbl"><table class="dx-tbl">${rows}</table></div>`;
  };
  let depth = 0;
  const blocks = (el, inCell) => {
    if (++depth > 64) { depth--; return ''; }
    let out = '';
    for (const x of X.kids(el)) {
      const n = X.ln(x);
      if (n === 'p' || n === 'h') out += para(x, inCell);
      else if (n === 'list') out += list(x, 0);
      else if (n === 'table') out += table(x);
      else if (n === 'section' || n === 'index-body' || n === 'deletion' || n === 'illustration-index' || n === 'table-index' || n === 'object-index' || n === 'user-index' || n === 'alphabetical-index' || n === 'bibliography') { if (n !== 'deletion') out += blocks(x, inCell); }
      else if (n === 'table-of-content') { const b = X.kid(x, 'index-body'); if (b) out += `<div class="dx-toc">${blocks(b, true)}</div>`; }
      else if (n === 'frame') out += frame(x);
      else if (n === 'soft-page-break') continue;
    }
    depth--;
    return out;
  };
  let html = blocks(body);
  if (notes.length) html += `<h6 class="dx-notes-h">${esc(R.t('Notes'))}</h6><ol class="dx-notes">${notes.map(n => `<li>${n}</li>`).join('')}</ol>`;
  /* the pictures: from the package (or the flat file's own base64), each once */
  if (pics.length) {
    const made = new Map();
    try {
      for (const m of html.matchAll(/<img data-odp="(\d+)">/g)) {
        const i = +m[1], p = pics[i]; if (made.has(i)) continue;
        let bytes = null;
        if (p.data != null) { try { const bin = atob(p.data.replace(/\s+/g, '')); bytes = new Uint8Array(bin.length); for (let k = 0; k < bin.length; k++) bytes[k] = bin.charCodeAt(k); } catch { bytes = null; } }
        else bytes = readPart ? await readPart(p.path) : null;
        if (!bytes || !bytes.length) { made.set(i, ''); continue; }
        const type = p.data != null ? sniffImg(bytes) || p.type : p.type, url = URL.createObjectURL(new Blob([bytes], { type })); urls.push(url);
        made.set(i, `<img src="${url}" alt="${esc(p.alt)}" draggable="false"${p.w && p.h ? ` width="${p.w}" height="${p.h}" style="aspect-ratio:${p.w}/${p.h}"` : ''}>`);
      }
    } catch (e) { urls.forEach(u => URL.revokeObjectURL(u)); throw e; }
    html = html.replace(/<img data-odp="(\d+)">/g, (_, i) => made.get(+i) || '');
  }
  return { html, toc, words: nWords, urls };
}
const lenPx = s => { const m = /^([\d.]+)\s*(cm|mm|in|pt|pc|px)?$/.exec(String(s || '').trim()); if (!m) return 0; return Math.min(2000, +m[1] * ({ cm: 37.8, mm: 3.78, in: 96, pt: 4 / 3, pc: 16, px: 1 }[m[2] || 'px'])); };
const sniffImg = b => b[0] === 0x89 && b[1] === 0x50 ? 'image/png' : b[0] === 0xFF && b[1] === 0xD8 ? 'image/jpeg' : b[0] === 0x47 && b[1] === 0x49 ? 'image/gif' : b[0] === 0x42 && b[1] === 0x4D ? 'image/bmp' : b[0] === 0x3C ? 'image/svg+xml' : null;
async function openOdt(z) {
  const X = R.oxml;
  const part = async p => { const d = await z.read(p); return d ? X.decodeXml(d) : null; };
  const content = await part('content.xml'); if (!content) throw new Error('bad_odt');
  let doc; try { doc = X.parse(content); } catch (e) { if (e.message === 'too_big') throw new Error('too_big_part'); throw e; }
  const stylesXml = await part('styles.xml');
  return odtToHtml(doc, p => z.read(p), stylesXml ? X.parse(stylesXml) : null);
}
function openFodt(text) {
  const X = R.oxml; let doc;
  try { doc = X.parse(text); } catch (e) { if (e.message === 'too_big') throw new Error('too_big_part'); throw e; }
  return odtToHtml(doc, null, null);
}

/* ================= Rich Text Format ================= */
const RTF_SYM = { emdash: '—', endash: '–', bullet: '•', lquote: '‘', rquote: '’', ldblquote: '“', rdblquote: '”', emspace: ' ', enspace: ' ', qmspace: ' ', zwj: '‍', zwnj: '‌', ltrmark: '', rtlmark: '' };
/* destinations whose text is never shown */
const RTF_SKIP = new Set(['fonttbl', 'stylesheet', 'info', 'header', 'headerl', 'headerr', 'headerf', 'footer', 'footerl', 'footerr', 'footerf', 'listtable', 'listoverridetable', 'revtbl', 'rsidtbl', 'xmlnstbl', 'generator', 'filetbl', 'themedata', 'colorschememapping', 'latentstyles', 'datastore', 'pgdsctbl', 'operator', 'objdata', 'datafield', 'fldinst', 'pntext', 'listtext', 'pntxta', 'pntxtb', 'bkmkstart', 'bkmkend', 'xe', 'tc', 'mmathPr', 'object', 'objclass', 'shpinst', 'nonshppict', 'background', 'template', 'docvar', 'userprops', 'annotation', 'atnid', 'atnauthor', 'comment', 'wgrffmtfilter', 'protusertbl', 'listpicture', 'blipuid', 'passwordhash', 'formfield', 'ftnsep', 'ftnsepc', 'aftnsep', 'aftnsepc']);
const RTF_CP = { 437: 'ibm437', 850: 'ibm850', 852: 'ibm852', 866: 'ibm866', 874: 'windows-874', 932: 'shift_jis', 936: 'gbk', 949: 'euc-kr', 950: 'big5', 1250: 'windows-1250', 1251: 'windows-1251', 1252: 'windows-1252', 1253: 'windows-1253', 1254: 'windows-1254', 1255: 'windows-1255', 1256: 'windows-1256', 1257: 'windows-1257', 1258: 'windows-1258', 10000: 'macintosh' };
const CHARSET_CP = { 0: 1252, 128: 932, 129: 949, 134: 936, 136: 950, 161: 1253, 162: 1254, 163: 1258, 177: 1255, 178: 1256, 186: 1257, 204: 1251, 222: 874, 238: 1250 };
const decoders = new Map();
const decoderFor = cp => { if (!decoders.has(cp)) { let d; try { d = new TextDecoder(RTF_CP[cp] || 'windows-1252'); } catch { d = new TextDecoder('windows-1252'); } decoders.set(cp, d); } return decoders.get(cp); };
/* picSrc (optional): (bytes, type) -> the address a picture is shown from; a blob URL of its own otherwise (js/msg.js
   gives content ids for a message attached to a message) */
function rtfToHtml(buf, picSrc) {
  const b = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  if (!isRtf(b)) throw new Error('bad_rtf');
  const n = b.length, uid = idMaker(), toc = [], urls = [], notes = [];
  let p = 0, nWords = 0;
  /* a group's state: the character look, and what the group is (dest); "own" marks the group a destination began in,
     whose closing ends it (the groups inside it inherit its dest, not its ownership) */
  const fresh = () => ({ b: false, i: false, u: false, s: false, sup: '', cf: 0, hl: 0, f: -1, uc: 1, skip: false, dest: '', own: '', box: null, star: false });
  let st = fresh();
  const stack = [];
  let defCp = 1252;
  const fontCp = {}, styleNames = {}, styleLv = {};
  let colors = [];
  let para = { al: '', s: 0, lv: 0, intbl: false, ls: false };
  let nextOl = false;
  let cur = '', out = '', pending = [];
  let rowCells = [], cellHtml = '', tableRows = [];
  let listOpen = null;
  const fields = [], sinks = [];
  /* the text being gathered, with the look it started with */
  let runText = '', runLook = null, runKey = '';
  const look = () => `${st.b}|${st.i}|${st.u}|${st.s}|${st.sup}|${st.cf}|${st.hl}`;
  const emit = h => { if (sinks.length) sinks[sinks.length - 1].push(h); else cur += h; };
  const flushRun = () => {
    if (!runText) return;
    const L = runLook; let h = esc(runText);
    if (L.b) h = `<b>${h}</b>`; if (L.i) h = `<i>${h}</i>`; if (L.u && !L.link) h = `<u>${h}</u>`; if (L.s) h = `<s>${h}</s>`;
    if (L.sup === 'sup') h = `<sup>${h}</sup>`; else if (L.sup === 'sub') h = `<sub>${h}</sub>`;
    if (L.cf && colors[L.cf] && !L.link) h = colorSpan(colors[L.cf], h);
    if (L.hl && colors[L.hl]) h = markSpan(colors[L.hl], h);
    emit(h); runText = ''; runKey = '';
  };
  const addText = s => {
    if (!s) return;
    const k = look();
    if (k !== runKey) { flushRun(); runKey = k; runLook = { ...st, link: fields.length > 0 && sinks.length > 0 }; }
    runText += s;
  };
  const flushBytes = () => { if (!pending.length) return; const cp = st.f >= 0 && fontCp[st.f] ? fontCp[st.f] : defCp; const s = decoderFor(cp).decode(new Uint8Array(pending)); pending = []; addText(s); };
  const raw = h => { flushBytes(); flushRun(); emit(h); };
  const closeList = () => { if (listOpen) { out += `</${listOpen}>`; listOpen = null; } };
  const flushTable = () => { if (tableRows.length) { closeList(); out += `<div class="tbl"><table class="dx-tbl">${tableRows.join('')}</table></div>`; tableRows = []; } };
  const endPara = kind => {
    flushBytes(); flushRun();
    /* a paragraph inside a footnote is a line of the note */
    const sk = sinks[sinks.length - 1]; if (sk && sk.note) { if (sk.length) emit('<br>'); return; }
    const html = cur; cur = '';
    if (para.intbl) { if (html) cellHtml += (cellHtml ? '<br>' : '') + html; if (kind === 'cell') { rowCells.push(cellHtml); cellHtml = ''; } return; }
    flushTable();
    const at = para.al ? ` style="text-align:${para.al}"` : '';
    const text = unent(html.replace(/<[^>]+>/g, '')).trim();
    nWords += words(text);
    if (para.ls) {
      const tag = nextOl ? 'ol' : 'ul'; nextOl = false;
      if (listOpen && listOpen !== tag) closeList();
      if (!listOpen) { out += `<${tag}>`; listOpen = tag; }
      out += `<li${at}>${html || '<br>'}</li>`; return;
    }
    nextOl = false; closeList();
    const sname = (styleNames[para.s] || '').toLowerCase(), hm = /^heading\s*(\d)/.exec(sname);
    const lv0 = sname === 'title' ? -1 : hm ? +hm[1] : para.lv || styleLv[para.s] || 0;
    if (lv0 && text) {
      const title = lv0 === -1, lv = title ? 1 : Math.min(6, lv0 + 1), id = uid(text);
      toc.push({ id, lv, text });
      out += `<h${lv} id="${id}"${at}${title ? ' class="dx-title"' : ''}>${html}</h${lv}>`; return;
    }
    if (sname === 'subtitle' && html) { out += `<p class="dx-sub"${at}>${html}</p>`; return; }
    if (html) out += `<p${at}>${html}</p>`; else if (kind !== 'page') out += '<p class="dx-empty"><br></p>';
  };
  const endRow = () => { flushBytes(); flushRun(); if (cur) { cellHtml += (cellHtml ? '<br>' : '') + cur; cur = ''; } if (cellHtml) { rowCells.push(cellHtml); cellHtml = ''; } if (rowCells.length) tableRows.push(`<tr>${rowCells.map(c => `<td>${c}</td>`).join('')}</tr>`); rowCells = []; };
  /* the tables at the start of the file, gathered as their groups are read */
  const fontTable = [], styleSheet = [], colorTable = [];
  let ucSkip = 0;
  /* destinations whose text is kept, apart: a link's instruction, a list item's number, a table's entries */
  const KEEP_STAR = new Set(['shppict', 'fldinst']);
  const closeGroup = was => {
    if (was.own === 'pict' && was.box && was.box.type && was.box.n > 4) {
      const pic = was.box, bytes = pic.buf.slice(0, pic.n);
      let url;
      if (picSrc) url = picSrc(bytes, pic.type); else { url = URL.createObjectURL(new Blob([bytes], { type: pic.type })); urls.push(url); }
      const w = pic.w ? Math.round(pic.w / 15) : 0, h = pic.h ? Math.round(pic.h / 15) : 0;
      raw(`<img src="${url}" alt="" draggable="false"${w && h ? ` width="${w}" height="${h}" style="aspect-ratio:${w}/${h}"` : ''}>`);
    }
    if (was.own === 'fontentry' && was.box.f != null) fontTable.push(was.box);
    if (was.own === 'styleentry' && was.box.s != null) styleSheet.push(was.box);
    if (was.own === 'fonttbl') { for (const f of fontTable) { const cp = f.cpg || CHARSET_CP[f.cs]; if (cp) fontCp[f.f] = cp; } }
    if (was.own === 'stylesheet') for (const s of styleSheet) { styleNames[s.s] = s.name.replace(/;\s*$/, '').trim(); if (s.lv) styleLv[s.s] = s.lv; }
    if (was.own === 'colortbl') colors = colorTable.map(c => (c ? c.map(x => Math.max(0, Math.min(255, x | 0)).toString(16).padStart(2, '0')).join('').toUpperCase() : null));
    if (was.own === 'fldinst') { const s = was.box.s, m = /HYPERLINK\s+"([^"]*)"/i.exec(s) || /HYPERLINK\s+(\S+)/i.exec(s); const f = fields[fields.length - 1]; if (f && m) f.href = m[1]; }
    if (was.own === 'fldrslt') { flushRun(); const parts = sinks.pop() || [], inner = parts.join(''), f = fields[fields.length - 1], href = f && f.href && okHref(f.href); emit(href ? `<a href="${esc(href)}" target="_blank" rel="noopener">${inner}</a>` : inner); }
    if (was.own === 'field') fields.pop();
    if (was.own === 'footnote') { flushRun(); const parts = sinks.pop() || []; if (parts.para) para = parts.para; notes.push(parts.join('').replace(/(<br>)+$/, '')); emit(`<sup class="dx-fn">${notes.length}</sup>`); }
    if (was.own === 'listtext' || was.own === 'pntext') nextOl = /^\s*[\dA-Za-z]{1,4}[.)]/.test(was.box.s) || /^\s*\d/.test(was.box.s);
  };
  const begin = (dest, box, skip) => { st.dest = dest; st.own = dest; st.box = box; st.skip = !!skip; };
  while (p < n) {
    const ch = b[p];
    if (ch === 0x7B) {
      flushBytes();
      if (stack.length >= 400) { let d = 1; p++; while (p < n && d) { if (b[p] === 0x5C) p++; else if (b[p] === 0x7B) d++; else if (b[p] === 0x7D) d--; p++; } continue; }
      stack.push(st);
      st = { ...st, own: '', star: false };
      /* an entry of the font or style table is a group of its own */
      if (st.dest === 'fonttbl') begin('fontentry', { name: '' }, true);
      else if (st.dest === 'stylesheet') begin('styleentry', { name: '' }, true);
      p++; continue;
    }
    if (ch === 0x7D) {
      flushBytes();
      const was = st; st = stack.pop() || fresh();
      if (was.own) closeGroup(was);
      if (was.own === 'fldrslt' || was.own === 'footnote') runKey = '';
      p++; continue;
    }
    if (ch === 0x5C) {
      const c1 = b[p + 1];
      if (c1 === undefined) break;
      if (c1 === 0x27) {
        const v = parseInt(String.fromCharCode(b[p + 2] || 48, b[p + 3] || 48), 16); p += 4;
        if (ucSkip > 0) { ucSkip--; continue; }
        if (isNaN(v)) continue;
        if (st.box && 'name' in st.box && (st.dest === 'fontentry' || st.dest === 'styleentry')) { st.box.name += String.fromCharCode(v); continue; }
        if (st.box && 's' in st.box && !st.skip) { st.box.s += String.fromCharCode(v); continue; }
        if (!st.skip) pending.push(v);
        continue;
      }
      if (!((c1 >= 0x41 && c1 <= 0x5A) || (c1 >= 0x61 && c1 <= 0x7A))) {
        p += 2;
        if (c1 === 0x2A) { st.star = true; continue; }
        if (ucSkip > 0) { ucSkip--; continue; }
        if (st.skip) continue;
        flushBytes();
        if (c1 === 0x7E) addText(' '); else if (c1 === 0x5F) addText('‑'); else if (c1 === 0x2D) { /* an optional hyphen */ }
        else if (c1 === 0x5C || c1 === 0x7B || c1 === 0x7D) { if (st.box && 's' in st.box) st.box.s += String.fromCharCode(c1); else addText(String.fromCharCode(c1)); }
        else if (c1 === 0x0A || c1 === 0x0D) endPara();
        continue;
      }
      let q = p + 1; while (q < n && ((b[q] >= 0x41 && b[q] <= 0x5A) || (b[q] >= 0x61 && b[q] <= 0x7A)) && q - p < 34) q++;
      const word = String.fromCharCode(...b.subarray(p + 1, q));
      let num = null, r = q;
      if (b[r] === 0x2D && b[r + 1] >= 0x30 && b[r + 1] <= 0x39) r++;
      const ds = r; while (r < n && b[r] >= 0x30 && b[r] <= 0x39 && r - ds < 10) r++;
      if (r > ds) num = +String.fromCharCode(...b.subarray(q, r));
      p = r; if (b[p] === 0x20) p++;
      if (word !== "u") flushBytes();   /* the text so far keeps the look it was written in */
      const on = num == null || num !== 0;
      /* \*\dest: a destination a reader may not know; skipped unless it is one kept */
      if (st.star) { st.star = false; if (!KEEP_STAR.has(word)) { begin(word, null, true); continue; } }
      if (word === 'bin') { p += Math.max(0, Math.min(n - p, num || 0)); continue; }
      if (st.own === 'fontentry' || (st.dest === 'fontentry')) { if (word === 'f') st.box.f = num; else if (word === 'fcharset') st.box.cs = num; else if (word === 'cpg') st.box.cpg = num; continue; }
      if (st.dest === 'styleentry') { if (word === 's') st.box.s = num; else if (word === 'outlinelevel') st.box.lv = (num || 0) + 1; continue; }
      if (st.dest === 'colortbl') { if (word === 'red') { st.box[0] = num; st.box[3] = true; } else if (word === 'green') { st.box[1] = num; st.box[3] = true; } else if (word === 'blue') { st.box[2] = num; st.box[3] = true; } continue; }
      if (word === 'u' && num != null) {
        const cp = num < 0 ? num + 65536 : num;
        flushBytes();
        if (st.box && 'name' in st.box) st.box.name += String.fromCharCode(cp);
        else if (st.box && 's' in st.box && !st.skip) st.box.s += String.fromCharCode(cp);
        else if (!st.skip) addText(String.fromCharCode(cp));
        ucSkip = st.uc; continue;
      }
      ucSkip = 0;
      if (word === 'fonttbl') { begin('fonttbl', null, true); continue; }
      if (word === 'stylesheet') { begin('stylesheet', null, true); continue; }
      if (word === 'colortbl') { begin('colortbl', [0, 0, 0, false], true); continue; }
      if (word === 'fldinst') { flushBytes(); begin('fldinst', { s: '' }, false); continue; }
      if (word === 'listtext' || word === 'pntext') { begin(word, { s: '' }, false); st.lt = true; continue; }
      if (RTF_SKIP.has(word)) { begin(word, null, true); continue; }
      if (st.skip) continue;
      if (st.lt) continue;   /* a list item's number: its text only */
      switch (word) {
        case 'ansicpg': defCp = num || 1252; break;
        case 'pc': defCp = 437; break; case 'pca': defCp = 850; break; case 'mac': defCp = 10000; break;
        case 'uc': st.uc = Math.max(0, Math.min(8, num || 0)); break;
        case 'pict': flushBytes(); begin('pict', { buf: new Uint8Array(0), n: 0, hi: -1, type: null, w: 0, h: 0 }, false); break;
        case 'pngblip': if (st.dest === 'pict') st.box.type = 'image/png'; break;
        case 'jpegblip': if (st.dest === 'pict') st.box.type = 'image/jpeg'; break;
        case 'picwgoal': if (st.dest === 'pict') st.box.w = num; break;
        case 'pichgoal': if (st.dest === 'pict') st.box.h = num; break;
        case 'field': flushBytes(); fields.push({ href: null }); begin('field', null, false); break;
        case 'fldrslt': flushBytes(); flushRun(); sinks.push([]); begin('fldrslt', null, false); break;
        case 'footnote': { flushBytes(); flushRun(); const sk = []; sk.note = true; sk.para = { ...para }; sinks.push(sk); begin('footnote', null, false); break; }
        case 'par': case 'sect': endPara(); break;
        case 'page': endPara('page'); if (!para.intbl) { flushTable(); closeList(); out += '<hr class="pbreak">'; } break;
        case 'line': raw('<br>'); break;
        case 'tab': raw('<span class="dx-tab"></span>'); break;
        case 'cell': case 'nestcell': endPara('cell'); break;
        case 'row': case 'nestrow': endRow(); break;
        case 'pard': para = { al: '', s: 0, lv: 0, intbl: false, ls: false }; break;
        case 'intbl': para.intbl = true; break;
        case 'ql': para.al = ''; break; case 'qc': para.al = 'center'; break; case 'qr': para.al = 'right'; break; case 'qj': para.al = 'justify'; break;
        case 's': para.s = num || 0; break;
        case 'outlinelevel': para.lv = (num || 0) + 1; break;
        case 'ls': case 'pnlvlblt': case 'pnlvlbody': para.ls = true; break;
        case 'plain': Object.assign(st, { b: false, i: false, u: false, s: false, sup: '', cf: 0, hl: 0 }); break;
        case 'b': st.b = on; break; case 'i': st.i = on; break;
        case 'ul': case 'uld': case 'uldb': case 'ulw': case 'ulth': case 'uldash': case 'ulwave': st.u = on; break;
        case 'ulnone': st.u = false; break;
        case 'strike': case 'striked': st.s = on; break;
        case 'super': st.sup = 'sup'; break; case 'sub': st.sup = 'sub'; break; case 'nosupersub': st.sup = ''; break;
        case 'cf': st.cf = num || 0; break;
        case 'highlight': case 'cb': case 'chcbpat': st.hl = num || 0; break;
        case 'f': flushBytes(); st.f = num ?? -1; break;
        default: if (Object.hasOwn(RTF_SYM, word)) { flushBytes(); addText(RTF_SYM[word]); }   /* (\constructor is no symbol) */
      }
      continue;
    }
    if (ch === 0x0D || ch === 0x0A) { p++; continue; }
    /* text: a picture's hex digits, a table's entries, a kept destination's text, or the document's */
    /* (the hex digits turned into bytes as they are read, up to the next backslash or brace: Word writes a picture of
       megabytes with no backslash or brace in it; a search to its end at every 64 KB, and the digits gathered as text
       and read two by two, took seconds) */
    if (st.dest === 'pict' && st.box) {
      const pic = st.box; let q = p;
      if (pic.type && pic.n < 32e6) {
        for (; q < n && pic.n < 32e6; q++) {
          const c = b[q]; if (c === 0x5C || c === 0x7B || c === 0x7D) break;
          const v = c >= 0x30 && c <= 0x39 ? c - 0x30 : (c | 0x20) >= 0x61 && (c | 0x20) <= 0x66 ? (c | 0x20) - 0x57 : -1; if (v < 0) continue;
          if (pic.hi < 0) { pic.hi = v; continue; }
          if (pic.n === pic.buf.length) { const g = new Uint8Array(Math.max(4096, pic.n * 2)); g.set(pic.buf); pic.buf = g; }
          pic.buf[pic.n++] = (pic.hi << 4) | v; pic.hi = -1;
        }
      } else while (q < n && b[q] !== 0x5C && b[q] !== 0x7B && b[q] !== 0x7D) q++;
      p = q; continue;
    }
    if (st.dest === 'colortbl') { if (ch === 0x3B) { colorTable.push(st.box[3] ? st.box.slice(0, 3) : null); st.box = [0, 0, 0, false]; } p++; continue; }
    if (st.dest === 'fontentry' || st.dest === 'styleentry') { if (st.box && ch !== 0x3B) st.box.name += String.fromCharCode(ch); p++; continue; }
    if (st.dest === 'fonttbl' && st.own === 'fonttbl') { p++; continue; }
    if (ucSkip > 0) { ucSkip--; p++; continue; }
    if (st.skip) { p++; continue; }
    if (st.box && 's' in st.box) { st.box.s += String.fromCharCode(ch); p++; continue; }
    if (ch === 0x09) { raw('<span class="dx-tab"></span>'); p++; continue; }
    pending.push(ch); p++;
  }
  endPara(); if (rowCells.length || cellHtml) endRow();
  flushTable(); closeList();
  out = trimEmpty(out);
  if (notes.length) out += `<h6 class="dx-notes-h">${esc(R.t('Notes'))}</h6><ol class="dx-notes">${notes.map(x => `<li>${x}</li>`).join('')}</ol>`;
  return { html: out, toc, words: nWords, urls };
}

/* ================= Word 97-2003 (.doc): the text, paragraphs, headings and tables ================= */
/* (a table or an offset that points outside its stream is a damaged file, said as such, not as a DataView's message) */
function docToHtml(buf, C) {
  try { return docRead(buf, C); } catch (e) { if (e && e.name === 'RangeError') throw new Error('bad_doc'); throw e; }
}
function docRead(buf, C0) {
  const C = C0 || R.cfb.open(buf), W = C.read('WordDocument');
  if (!W || W.length < 0x200) throw new Error('bad_doc');
  const dv = new DataView(W.buffer, W.byteOffset, W.byteLength);
  if (dv.getUint16(0, true) !== 0xA5EC) throw new Error('bad_doc');
  const flags = dv.getUint16(0x0A, true);
  if (flags & 0x0100) throw new Error('locked');
  const T = C.read(flags & 0x0200 ? '1Table' : '0Table');
  if (!T) throw new Error('bad_doc');
  const tv = new DataView(T.buffer, T.byteOffset, T.byteLength);
  /* the FIB: counts of 16-bit and 32-bit values, then the offsets and lengths of the document's tables */
  let o = 32; const csw = dv.getUint16(o, true); o += 2 + csw * 2;
  const cslw = dv.getUint16(o, true); const lw = o + 2; o += 2 + cslw * 4;
  const cbFc = dv.getUint16(o, true), fc = o + 2;
  const pair = i => (i < cbFc ? [dv.getUint32(fc + i * 8, true), dv.getUint32(fc + i * 8 + 4, true)] : [0, 0]);
  const ccpText = cslw > 3 ? dv.getUint32(lw + 12, true) : 0;
  const [fcClx, lcbClx] = pair(33), [fcBtePapx, lcbBtePapx] = pair(13);
  if (!lcbClx || fcClx + lcbClx > T.length) throw new Error('bad_doc');
  /* the piece table: where each run of characters is in the file, 8-bit (Windows-1252) or 16-bit */
  let q = fcClx; const end = fcClx + lcbClx; let pcd = null;
  for (let guard = 0; q < end && guard < 100000; guard++) {
    if (T[q] === 1) { q += 3 + tv.getUint16(q + 1, true); continue; }
    if (T[q] === 2) { const lcb = tv.getUint32(q + 1, true); pcd = [q + 5, Math.min(lcb, end - q - 5)]; break; }
    break;
  }
  if (!pcd) throw new Error('bad_doc');
  const nP = Math.floor((pcd[1] - 4) / 12), cps = [], pieces = [];
  for (let k = 0; k <= nP; k++) cps.push(tv.getUint32(pcd[0] + k * 4, true));
  for (let k = 0; k < nP; k++) { const at = pcd[0] + (nP + 1) * 4 + k * 8, raw = tv.getUint32(at + 2, true), comp = !!(raw & 0x40000000); pieces.push({ cp: cps[k], cpEnd: cps[k + 1], fc: comp ? (raw & 0x3FFFFFFF) / 2 : raw & 0x3FFFFFFF, comp }); }
  const dec = new TextDecoder('windows-1252'), dec16 = new TextDecoder('utf-16le', { ignoreBOM: true });   /* (a character for each 16 bits: the text's positions stay the pieces') */
  const limit = Math.min(ccpText || Infinity, cps[nP] || 0, 32e6);
  let text = '';
  const fcOf = [];  /* for each piece, a function cp -> fc */
  for (const pc of pieces) {
    if (pc.cp >= limit) break;
    const len = Math.min(pc.cpEnd, limit) - pc.cp; if (len <= 0) continue;
    if (pc.comp) text += dec.decode(W.subarray(pc.fc, Math.min(W.length, pc.fc + len)));
    else { const a = W.subarray(pc.fc, Math.min(W.length, pc.fc + len * 2)); text += dec16.decode(a.subarray(0, a.length & ~1)); }
    fcOf.push(pc);
  }
  /* the paragraphs' properties (style, in a table, end of a row), from the formatting pages (FKPs), by file offset */
  const runs = [];
  if (lcbBtePapx && fcBtePapx + lcbBtePapx <= T.length) {
    const n = Math.floor((lcbBtePapx - 4) / 8);
    for (let k = 0; k < n && k < 20000; k++) {
      const pn = tv.getUint32(fcBtePapx + (n + 1) * 4 + k * 4, true) & 0x3FFFFF, base = pn * 512;
      if (base + 512 > W.length) continue;
      const crun = W[base + 511];
      for (let j = 0; j < crun; j++) {
        const f0 = dv.getUint32(base + j * 4, true), f1 = dv.getUint32(base + (j + 1) * 4, true), bx = W[base + (crun + 1) * 4 + j * 13] * 2;
        if (!bx || base + bx >= base + 511) { runs.push([f0, f1, 0, false, false]); continue; }
        let cb = W[base + bx], at = base + bx + 1;
        if (!cb) { cb = W[at] * 2; at++; } else cb = cb * 2 - 1;
        const istd = at + 2 <= base + 512 ? dv.getUint16(at, true) : 0;
        let inTbl = false, ttp = false;
        /* the properties: sprms of 2 bytes, each followed by its operand (size from its own bits) */
        for (let s = at + 2, stop = Math.min(at + cb, base + 511); s + 2 <= stop;) {
          const sprm = dv.getUint16(s, true), spra = sprm >> 13; s += 2;
          let size = [1, 1, 2, 4, 2, 2, 0, 3][spra];
          if (spra === 6) { size = W[s] + 1; if (sprm === 0xC615) size = dv.getUint16(s, true) + 2; }
          if (sprm === 0x2416) inTbl = !!W[s]; else if (sprm === 0x2417) ttp = !!W[s]; else if (sprm === 0x6649 && W[s]) inTbl = true;
          s += size;
        }
        runs.push([f0, f1, istd, inTbl, ttp]);
      }
    }
    runs.sort((a, b) => a[0] - b[0]);
  }
  /* (the pieces are in the text's order: found by halves, as a quickly saved document has thousands of them) */
  const fcAt = cp => { let lo = 0, hi = fcOf.length - 1; while (lo <= hi) { const m = (lo + hi) >> 1, pc = fcOf[m]; if (cp < pc.cp) hi = m - 1; else if (cp >= pc.cpEnd) lo = m + 1; else return pc.fc + (cp - pc.cp) * (pc.comp ? 1 : 2); } return -1; };
  const propsAt = cp => { const f = fcAt(cp); if (f < 0 || !runs.length) return null; let lo = 0, hi = runs.length - 1; while (lo <= hi) { const m = (lo + hi) >> 1; if (runs[m][1] <= f) lo = m + 1; else if (runs[m][0] > f) hi = m - 1; else return runs[m]; } return null; };
  /* the text: fields show their result, not their instruction; special characters as what they mean */
  const uid = idMaker(), toc = [];
  let out = '', cur = '', nWords = 0, fieldDepth = 0;
  const inst = []; let row = [], rows = [];
  const flushTable = () => { if (rows.length) { out += `<div class="tbl"><table class="dx-tbl">${rows.map(r => `<tr>${r.map(c => `<td>${c}</td>`).join('')}</tr>`).join('')}</table></div>`; rows = []; } };
  let cellParas = [];
  const lastHref = [];
  /* a link still open when its paragraph ends is closed there (a field's result may run over paragraphs, and an <a>
     left open would carry on over the rest of the document) */
  let openA = 0;
  const closeLinks = () => { if (openA) { cur += '</a>'.repeat(openA); openA = 0; } };
  for (let cp = 0; cp < text.length; cp++) {
    const ch = text[cp], code = ch.charCodeAt(0);
    if (code === 0x13) { fieldDepth++; inst.push(''); continue; }
    if (code === 0x14) { if (!inst.length) continue; const ins = inst[inst.length - 1] || ''; const m = /HYPERLINK\s+"([^"]+)"/i.exec(ins); lastHref.push(m ? okHref(m[1]) : null); inst[inst.length - 1] = null; if (m && okHref(m[1])) { cur += `<a href="${esc(okHref(m[1]))}" target="_blank" rel="noopener">`; openA++; } continue; }
    if (code === 0x15) { const was = inst.pop(); if (was === null) { const h = lastHref.pop(); if (h && openA) { cur += '</a>'; openA--; } } fieldDepth = Math.max(0, fieldDepth - 1); continue; }
    if (inst.length && inst[inst.length - 1] !== null) { inst[inst.length - 1] += ch; continue; }
    if (code === 0x0D || code === 0x07 || code === 0x0C) closeLinks();
    if (code === 0x0D || code === 0x07) {
      const pr = propsAt(cp), istd = pr ? pr[2] : 0, inTbl = pr ? pr[3] : false, ttp = pr ? pr[4] : false;
      const html = cur.trim() ? cur : ''; cur = '';
      if (code === 0x07 || inTbl) {
        if (ttp) { if (row.length) rows.push(row); row = []; cellParas = []; continue; }
        cellParas.push(html);
        if (code === 0x07) { row.push(cellParas.filter(Boolean).join('<br>')); cellParas = []; }
        continue;
      }
      flushTable();
      const plain = unent(html.replace(/<[^>]+>/g, '')).trim();
      nWords += words(plain);
      if (istd >= 1 && istd <= 9 && plain) { const lv = Math.min(6, istd + 1), id = uid(plain); toc.push({ id, lv, text: plain }); out += `<h${lv} id="${id}">${html}</h${lv}>`; }
      else out += html ? `<p>${html}</p>` : '<p class="dx-empty"><br></p>';
      continue;
    }
    if (code === 0x0B) { cur += '<br>'; continue; }
    if (code === 0x0C) { if (cur.trim()) { out += `<p>${cur}</p>`; cur = ''; } flushTable(); out += '<hr class="pbreak">'; continue; }
    if (code === 0x09) { cur += '<span class="dx-tab"></span>'; continue; }
    if (code === 0x1E) { cur += '‑'; continue; }
    if (code === 0x1F || code < 0x09 || (code > 0x0D && code < 0x20)) continue;   /* pictures, objects, notes' marks: no text of their own */
    cur += esc(ch);
  }
  closeLinks();
  if (cur.trim()) out += `<p>${cur}</p>`;
  if (row.length) rows.push(row);
  flushTable();
  out = trimEmpty(out);
  return { html: out, toc, words: nWords, urls: [] };
}

/* ================= R.docx.toHtml, by what the bytes are ================= */
const isRtf = b => b[0] === 0x7B && b[1] === 0x5C && b[2] === 0x72 && b[3] === 0x74 && b[4] === 0x66;
async function toHtml(buf) {
  const b = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  if (isRtf(b)) return rtfToHtml(b);
  if (R.cfb && R.cfb.isCfb(b)) { const C = R.cfb.open(b); if (C.find('WordDocument')) return docToHtml(b, C); if (C.find('EncryptedPackage')) throw new Error('locked'); throw new Error('bad_doc'); }
  if (b[0] === 0x50 && b[1] === 0x4B) {
    const z = await R.zip.open(buf instanceof ArrayBuffer ? buf : b);
    if (z.files.has('content.xml') && !z.files.has('word/document.xml') && !z.files.has('[content_types].xml')) return openOdt(z);
    return word(buf);
  }
  const head = new TextDecoder('latin1').decode(b.subarray(0, 4096));
  if (/<office:document\b/.test(head)) return openFodt(R.oxml.decodeXml(b));
  return word(buf);
}
const word = R.docx && R.docx.toHtml;
/* the codes the app doesn't say itself, as sentences */
const SAY = { bad_odt: () => R.t("It isn't a valid OpenDocument text (it may be damaged)."), bad_rtf: () => R.t('The document is damaged.'), bad_doc: () => R.t("This old Word document can't be read (it may be damaged, or from a version before Word 97).") };
/* (a password-protected document and a damaged compound file said too: they showed "locked" and "bad_cfb") */
SAY.locked = () => R.t("It's password protected."); SAY.bad_cfb = SAY.bad_doc;
async function read(buf) { buf = await buf; try { return await toHtml(buf); } catch (e) { const f = e && Object.hasOwn(SAY, e.message) && SAY[e.message]; if (f) throw new Error(f()); throw e; } }

/* the preview's samples of the formats read here: a small .odt and .rtf written on the spot (anything else: Word's) */
function sample(name = '') {
  const title = String(name).replace(/\.[^.]+$/, '') || 'Meeting notes';
  if (/\.rtf$/i.test(name)) {
    const rtf = `{\\rtf1\\ansi\\ansicpg1252\\deff0{\\fonttbl{\\f0\\fswiss Arial;}}{\\colortbl;\\red31\\green78\\blue121;}{\\stylesheet{\\s0 Normal;}{\\s1\\outlinelevel0 heading 1;}}
\\pard\\s1\\b\\fs32 ${title}\\b0\\fs22\\par
\\pard A sample \\i Rich Text\\i0  document, read by StellarVisor on A4 pages. Caf\\'e9 au lait, \\u8364? 12.\\par
\\pard\\s1\\b\\fs28 Agenda\\b0\\fs22\\par
{\\pntext\\'95\\tab}\\pard\\ls1 Budget for the spring\\par
{\\pntext\\'95\\tab}\\pard\\ls1 New \\cf1\\b website\\cf0\\b0  launch\\par
\\pard\\trowd\\cellx3000\\cellx6000\\intbl Item\\cell Owner\\cell\\row
\\trowd\\cellx3000\\cellx6000\\intbl Budget\\cell Marta\\cell\\row
\\pard See {\\field{\\*\\fldinst{HYPERLINK "https://example.com/notes"}}{\\fldrslt{\\ul the shared notes}}}.\\par
}`;
    return Promise.resolve(new TextEncoder().encode(rtf).buffer);
  }
  if (/\.f?odt$/i.test(name)) {
    const NS = 'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0" xmlns:xlink="http://www.w3.org/1999/xlink"';
    const body = `<office:body><office:text>
<text:h text:outline-level="1">${esc(title)}</text:h>
<text:p>A sample <text:span text:style-name="B">OpenDocument</text:span> text, read by StellarVisor on A4 pages.</text:p>
<text:h text:outline-level="2">Decisions</text:h>
<text:list text:style-name="L1"><text:list-item><text:p>Move the launch to Thursday</text:p></text:list-item><text:list-item><text:p>Translate the release notes</text:p></text:list-item></text:list>
<table:table table:name="Owners"><table:table-column table:number-columns-repeated="2"/><table:table-row><table:table-cell><text:p>Task</text:p></table:table-cell><table:table-cell><text:p>Owner</text:p></table:table-cell></table:table-row><table:table-row><table:table-cell><text:p>Release notes</text:p></table:table-cell><table:table-cell><text:p>Luis</text:p></table:table-cell></table:table-row></table:table>
<text:p>Details in <text:a xlink:href="https://example.com/notes">the shared notes</text:a><text:note text:note-class="footnote"><text:note-citation>1</text:note-citation><text:note-body><text:p>Updated every Monday.</text:p></text:note-body></text:note>.</text:p>
</office:text></office:body>`;
    const styles = '<office:automatic-styles><style:style style:name="B" style:family="text"><style:text-properties fo:font-weight="bold"/></style:style><text:list-style style:name="L1"><text:list-level-style-bullet text:level="1" text:bullet-char="•"/></text:list-style></office:automatic-styles>';
    if (/\.fodt$/i.test(name)) return Promise.resolve(new TextEncoder().encode(`<?xml version="1.0" encoding="UTF-8"?><office:document ${NS} office:mimetype="application/vnd.oasis.opendocument.text">${styles}${body}</office:document>`).buffer);
    return R.zip.make([['mimetype', 'application/vnd.oasis.opendocument.text'], ['content.xml', `<?xml version="1.0" encoding="UTF-8"?><office:document-content ${NS}>${styles}${body}</office:document-content>`], ['META-INF/manifest.xml', '<?xml version="1.0" encoding="UTF-8"?><manifest:manifest xmlns:manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0"><manifest:file-entry manifest:full-path="/" manifest:media-type="application/vnd.oasis.opendocument.text"/></manifest:manifest>']]);
  }
  return wordSample(name);
}
const wordSample = R.docx && R.docx.sample;
if (R.docx) { R.docx.toHtml = read; R.docx.sample = sample; }
R.odt = { toHtml, read, sample, odtToHtml, openOdt, openFodt, rtfToHtml, docToHtml, isRtf };
})();
