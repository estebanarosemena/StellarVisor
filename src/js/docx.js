/* StellarVisor · Word documents (.docx) as HTML for the sheet.
   A .docx is a ZIP of XML: word/document.xml holds the text, styles.xml the headings, numbering.xml the lists and
   document.xml.rels the images and links. Everything is read here, in the app; nothing leaves the PC. The HTML is built
   from the XML with every text escaped, so nothing in a document can run. */
(() => {
const R = window.R = window.R || {};
const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = s => String(s).replace(/[&<>"']/g, c => ESC[c]);

/* ---------- ZIP ---------- */
/* part names are found however they were written (case, backslashes); a part that would unpack to more than 200 MB is
   refused (a "zip bomb" cannot take the window down) */
const PART_MAX = 200 * 1048576;
const norm = n => n.replace(/\\/g, '/').replace(/^\//, '').toLowerCase();
/* a part unpacked piece by piece, and stopped as soon as it is larger than the archive says it is: the size the archive
   gives is checked before, but only the unpacking itself can tell that it lied */
async function inflate(data, max) {
  const rd = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader(), parts = [];
  let n = 0;
  for (;;) {
    const { done, value } = await rd.read(); if (done) break;
    n += value.length;
    if (n > max) { rd.cancel().catch(() => {}); throw new Error('bad_crc'); }
    parts.push(value);
  }
  const out = new Uint8Array(n); let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}
async function unzip(buf) {
  const b = new Uint8Array(buf), dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  /* the end record is in the last 22 bytes, or before a comment of at most 64 KB: a large file that isn't a ZIP is
     not searched to its first byte */
  let e = b.length - 22; const stop = Math.max(0, e - 65535);
  while (e >= stop && dv.getUint32(e, true) !== 0x06054b50) e--;
  if (e < stop) throw new Error('not_zip');
  /* files: by name however it is written (a document's parts); all: every entry, also two whose names differ only in
     their case (an archive made on Linux can hold README and readme: the archive viewer lists and reads both) */
  const count = dv.getUint16(e + 10, true), files = new Map(), all = [];
  let p = dv.getUint32(e + 16, true);
  if (count === 0xFFFF || p === 0xFFFFFFFF) throw new Error('zip64');
  for (let i = 0; i < count && p + 46 <= b.length; i++) {
    if (dv.getUint32(p, true) !== 0x02014b50) break;
    const flags = dv.getUint16(p + 8, true), method = dv.getUint16(p + 10, true), time = dv.getUint16(p + 12, true), date = dv.getUint16(p + 14, true);
    const size = dv.getUint32(p + 20, true), full = dv.getUint32(p + 24, true), nlen = dv.getUint16(p + 28, true);
    const xlen = dv.getUint16(p + 30, true), clen = dv.getUint16(p + 32, true), off = dv.getUint32(p + 42, true), crc = dv.getUint32(p + 16, true);
    /* names are UTF-8 when the flag says so (bit 11), and most often even when it does not; what is not valid UTF-8
       comes from an old archive in the DOS code page, read here as Latin-1 */
    const nb = b.subarray(p + 46, p + 46 + nlen);
    let name; try { name = new TextDecoder('utf-8', { fatal: !(flags & 0x800) }).decode(nb); } catch { name = new TextDecoder('latin1').decode(nb); }
    const when = !date ? 0 : new Date(1980 + (date >> 9), ((date >> 5) & 15) - 1, date & 31, time >> 11, (time >> 5) & 63, (time & 31) * 2).getTime();
    const f = { name: name.replace(/\\/g, '/'), method, size, full, off, when, crc, locked: !!(flags & 1) };
    files.set(norm(name), f); all.push(f);
    p += 46 + nlen + xlen + clen;
  }
  /* by its name, or by the entry itself (one of all) */
  const read = async name => {
    const f = typeof name === 'object' ? name : files.get(norm(name)); if (!f) return null;
    if (f.full > PART_MAX || f.size === 0xFFFFFFFF) throw new Error('too_big_part');
    if (f.locked) throw new Error('locked');
    const start = f.off + 30 + dv.getUint16(f.off + 26, true) + dv.getUint16(f.off + 28, true), data = b.subarray(start, start + f.size);
    if (f.method !== 0 && f.method !== 8) throw new Error('zip_method');
    const out = f.method === 0 ? data : await inflate(data, f.full);
    /* a damaged archive is caught here instead of giving damaged files */
    if (crc32(out) !== f.crc) throw new Error('bad_crc');
    return out;
  };
  const text = async name => { const d = await read(name); return d ? new TextDecoder().decode(d) : null; };
  return { files, all, read, text };
}
const CRC_T = new Uint32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc32 = b => { let c = 0xFFFFFFFF; for (let i = 0; i < b.length; i++) c = CRC_T[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
const xml = s => s ? new DOMParser().parseFromString(s, 'application/xml') : null;
const kids = (el, name) => el ? [...el.children].filter(c => !name || c.tagName === name) : [];
/* (the children walked as they are: no copy of them is made for every property a run looks up) */
const kid = (el, name) => { if (!el) return null; for (const c of el.children) if (c.tagName === name) return c; return null; };
const val = (el, name, attr = 'w:val') => { const k = kid(el, name); return k ? k.getAttribute(attr) : null; };
const on = (el, name) => { const k = kid(el, name); if (!k) return false; const v = k.getAttribute('w:val'); return v == null || !/^(0|false|none)$/i.test(v); };
/* rows and cells, also the ones wrapped in content controls */
const WRAP = new Set(['w:sdt', 'w:customXml', 'w:ins', 'w:moveTo']);
const deep = (el, name) => { const out = []; for (const c of el ? el.children : []) { if (c.tagName === name) out.push(c); else if (WRAP.has(c.tagName)) for (const x of deep(kid(c, 'w:sdtContent') || c, name)) out.push(x); } return out; };
const unent = t => t.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');

/* ---------- colours: a document's own colours, but never one that disappears on the Night sheet ---------- */
const HL = { yellow: '#FFF176', green: '#B9F6CA', cyan: '#B2EBF2', magenta: '#F8BBD0', blue: '#BBDEFB', red: '#FFCDD2', darkYellow: '#E6D27A', lightGray: '#E0E0E0', darkGray: '#9E9E9E', darkBlue: '#90A4C8', darkRed: '#E0A0A0', darkGreen: '#A5D6A7', darkCyan: '#80CBC4', darkMagenta: '#CE93D8', black: '#BDBDBD', white: '#FFFFFF' };
const lum = hex => { const n = parseInt(hex, 16); return (.299 * (n >> 16) + .587 * ((n >> 8) & 255) + .114 * (n & 255)) / 255; };

const EMU = 9525; /* EMU per CSS pixel */
const MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', bmp: 'image/bmp', webp: 'image/webp', svg: 'image/svg+xml', tif: 'image/tiff', tiff: 'image/tiff' };
const PB = '\u0000PB\u0000';

async function toHtml(buf) {
  const z = await unzip(buf);
  /* the main part is the one the package says it is */
  const pkg = xml(await z.text('_rels/.rels'));
  const mainRel = pkg && [...pkg.getElementsByTagName('Relationship')].find(r => /\/officeDocument$/.test(r.getAttribute('Type') || ''));
  /* (its address from the package's root, also written "/word/..." or "./word/..."; one the package doesn't hold: the
     usual part) */
  const said = mainRel ? (mainRel.getAttribute('Target') || '').split('/').reduce((a, s) => (s === '..' ? a.pop() : s && s !== '.' && a.push(s), a), []).join('/') : '';
  const main = said && z.files.has(said.toLowerCase()) ? said : [...z.files.keys()].find(n => /^word\/document\d*\.xml$/.test(n)) || 'word/document.xml';
  const dir = main.includes('/') ? main.slice(0, main.lastIndexOf('/') + 1) : '';
  const doc = xml(await z.text(main));
  if (!doc || doc.getElementsByTagName('parsererror').length) throw new Error('bad_docx');
  const styles = xml(await z.text(`${dir}styles.xml`)), numbering = xml(await z.text(`${dir}numbering.xml`));
  const rels = xml(await z.text(`${dir}_rels/${main.slice(dir.length)}.rels`)), notesXml = xml(await z.text(`${dir}footnotes.xml`));
  const urls = [], toc = [], ids = {}, notes = [], noteNo = Object.create(null);
  let words = 0;
  const resolve = target => (target.startsWith('/') ? target.slice(1) : dir + target).split('/').reduce((a, s) => (s === '..' ? a.pop() : s && s !== '.' && a.push(s), a), []).join('/');

  /* styles: which paragraph style is a heading (by its name or its outline level), quotes, code, its list. The maps
     keyed by the document's own ids (styles, lists, relationships) have no properties of their own: a list numbered
     "__proto__" made its counter every object's own, and "constructor" wrote onto Object */
  const style = Object.create(null);
  if (styles) for (const s of styles.getElementsByTagName('w:style')) {
    const id = s.getAttribute('w:styleId'), name = (val(s, 'w:name') || '').toLowerCase(), ppr = kid(s, 'w:pPr');
    let lv = 0; const m = /^heading\s*(\d)/.exec(name);
    if (m) lv = +m[1]; else if (name === 'title') lv = 1; else { const o = val(ppr, 'w:outlineLvl'); if (o != null && +o < 6) lv = +o + 1; }
    const snum = kid(ppr, 'w:numPr');
    style[id] = { num: snum ? { id: val(snum, 'w:numId'), lvl: val(snum, 'w:ilvl') } : null, lv, title: name === 'title', subtitle: name === 'subtitle', quote: /quote/.test(name), code: /^(html preformatted|code|source)/.test(name), based: val(s, 'w:basedOn') };
  }
  const styleOf = id => { let s = style[id], n = 0; while (s && !s.lv && s.based && n++ < 8) { const b = style[s.based]; if (!b) break; if (b.lv) return { ...s, lv: b.lv }; s = { ...s, based: b.based }; } return style[id] || {}; };

  /* lists: numId -> each level's format and first number (with the list's own overrides) */
  const nums = Object.create(null);
  if (numbering) {
    const abs = Object.create(null);
    for (const a of numbering.getElementsByTagName('w:abstractNum')) abs[a.getAttribute('w:abstractNumId')] = Object.fromEntries(kids(a, 'w:lvl').map(l => [l.getAttribute('w:ilvl'), { fmt: val(l, 'w:numFmt') || 'bullet', start: +(val(l, 'w:start') || 1) }]));
    for (const n of numbering.getElementsByTagName('w:num')) {
      const lv = Object.assign(Object.create(null), Object.fromEntries(Object.entries(abs[val(n, 'w:abstractNumId')] || {}).map(([k, v]) => [k, { ...v }])));
      for (const o of kids(n, 'w:lvlOverride')) { const k = o.getAttribute('w:ilvl'), so = val(o, 'w:startOverride'); if (so != null) lv[k] = { ...(lv[k] || { fmt: 'decimal' }), start: +so }; }
      nums[n.getAttribute('w:numId')] = lv;
    }
  }
  /* where each numbered list has got to, so a list broken by a paragraph goes on counting, as in Word */
  const counters = Object.create(null);
  /* the relationships (pictures, links) of the part being read: the document's, then the footnotes' and endnotes' own */
  const relsOf = x => { const m = Object.create(null); if (x) for (const r of x.getElementsByTagName('Relationship')) m[r.getAttribute('Id')] = { target: r.getAttribute('Target') || '', external: r.getAttribute('TargetMode') === 'External' }; return m; };
  let relOf = relsOf(rels);

  /* the document is turned into HTML in one go, without waiting on anything; a picture is a mark (<img data-dxp="n">,
     a tag like the picture's own, so a heading or a code block treats it the same) read and put in place at the end */
  const pics = [];
  const picture = (rid, w, h, descr) => {
    const rel = rid && relOf[rid];
    if (!rel) return '';
    if (rel.external) return `<span class="img-off" title="${esc(descr || R.t('Linked image'))}"><span>${esc(descr || R.t('Linked image'))}</span></span>`;
    const path = resolve(rel.target);
    if (!z.files.has(norm(path))) return '';
    const e = (path.split('.').pop() || '').toLowerCase();
    if (!MIME[e]) return `<span class="img-off" title="${esc(path)}"><span>${esc(descr || R.t('Image'))}</span></span>`;
    return `<img data-dxp="${pics.push({ path, type: MIME[e], w, h, descr }) - 1}">`;
  };
  /* a drawing: its picture (DrawingML or the older VML), the text of a text box, or nothing (shapes, lines, charts) */
  const drawing = el => {
    const blip = el.getElementsByTagName('a:blip')[0], ext = el.getElementsByTagName('wp:extent')[0];
    const docPr = el.getElementsByTagName('wp:docPr')[0], descr = (docPr && docPr.getAttribute('descr')) || '';
    if (blip) return picture(blip.getAttribute('r:embed') || blip.getAttribute('r:link'), ext ? Math.round(+ext.getAttribute('cx') / EMU) : 0, ext ? Math.round(+ext.getAttribute('cy') / EMU) : 0, descr);
    const vml = el.getElementsByTagName('v:imagedata')[0];
    if (vml) return picture(vml.getAttribute('r:id'), 0, 0, vml.getAttribute('o:title') || '');
    const box = el.getElementsByTagName('w:txbxContent')[0];
    if (box) { const ps = []; for (const p of box.getElementsByTagName('w:p')) { const t = inline(p); if (t) ps.push(t); } return ps.length ? `<span class="dx-box">${ps.join('<br>')}</span>` : ''; }
    return '';
  };

  /* a run of text with its look */
  const run = (r, link) => {
    const pr = kid(r, 'w:rPr');
    let out = '';
    for (const c of r.children) {
      const t = c.tagName;
      /* (spaces in a row stay as many as Word shows: every second one unbreakable, or the sheet would show one) */
      if (t === 'w:t') { out += esc(c.textContent).replace(/ {2,}/g, m => '  '.repeat(m.length >> 1) + (m.length & 1 ? ' ' : '')); words += (c.textContent.match(/[\p{L}\p{N}]+/gu) || []).length; }
      else if (t === 'w:tab') out += '<span class="dx-tab"></span>';
      else if (t === 'w:br' || t === 'w:cr') out += c.getAttribute('w:type') === 'page' ? PB : '<br>';
      else if (t === 'w:drawing' || t === 'w:pict' || t === 'w:object') out += drawing(c);
      else if (t === 'mc:AlternateContent') out += drawing(kid(c, 'mc:Choice') || c) || drawing(kid(c, 'mc:Fallback') || c);
      else if (t === 'w:sym') { const ch = parseInt(c.getAttribute('w:char') || '', 16); out += ch >= 0xF000 ? '•' : ch ? esc(String.fromCharCode(ch)) : ''; }
      else if (t === 'w:noBreakHyphen') out += '‑';
      else if (t === 'w:footnoteReference' || t === 'w:endnoteReference') {
        const id = c.getAttribute('w:id'), key = `${t}:${id}`;
        if (!noteNo[key]) { noteNo[key] = notes.length + 1; notes.push({ kind: t, id }); }
        out += `<sup class="dx-fn">${noteNo[key]}</sup>`;
      }
    }
    if (!out || !pr) return out;
    const css = [], cls = [];
    const sz = val(pr, 'w:sz'); if (sz && +sz && +sz !== 22 && +sz !== 24) css.push(`font-size:${(+sz / 24).toFixed(3)}em`);
    const color = val(pr, 'w:color');
    if (!link && color && /^[0-9a-f]{6}$/i.test(color)) { const l = lum(color); if (l > .08 && l < .92) { css.push(`--c:#${color}`); cls.push('dx-c'); if (l < .42) cls.push('dx-dk'); } }
    const hl = val(pr, 'w:highlight'), shd = kid(pr, 'w:shd'), fill = shd && shd.getAttribute('w:fill');
    const bg = hl && Object.hasOwn(HL, hl) ? HL[hl] : fill && /^[0-9a-f]{6}$/i.test(fill) && fill.toUpperCase() !== 'FFFFFF' ? `#${fill}` : null;
    if (on(pr, 'w:b')) out = `<b>${out}</b>`;
    if (on(pr, 'w:i')) out = `<i>${out}</i>`;
    const u = val(pr, 'w:u'); if (u && u !== 'none' && !link) out = `<u>${out}</u>`;
    if (on(pr, 'w:strike') || on(pr, 'w:dstrike')) out = `<s>${out}</s>`;
    /* (a note's number is already raised: its run's own superscript would raise it twice) */
    const va = val(pr, 'w:vertAlign'); if (va === 'superscript') { if (!/^<sup class="dx-fn">\d+<\/sup>$/.test(out)) out = `<sup>${out}</sup>`; } else if (va === 'subscript') out = `<sub>${out}</sub>`;
    if (on(pr, 'w:caps')) css.push('text-transform:uppercase'); else if (on(pr, 'w:smallCaps')) css.push('font-variant:small-caps');
    const font = val(pr, 'w:rFonts', 'w:ascii') || val(pr, 'w:rFonts', 'w:hAnsi');
    if (font && /mono|courier|consolas|menlo/i.test(font)) out = `<code>${out}</code>`;
    /* a font chosen on purpose shows (Word's usual body fonts are left to the sheet's own type); only a plain name gets in */
    else if (font && /^[\w .-]{2,40}$/.test(font) && !/^(calibri|aptos|cambria|calibri light)$/i.test(font)) css.push(`font-family:'${font}'`);
    if (bg) out = `<mark style="--hl:${bg}">${out}</mark>`;
    return css.length || cls.length ? `<span${cls.length ? ` class="${cls.join(' ')}"` : ''}${css.length ? ` style="${css.join(';')}"` : ''}>${out}</span>` : out;
  };
  /* what is inside a paragraph: runs, links, tracked insertions and moves, fields, equations */
  const inline = (el, link) => {
    let out = '';
    for (const c of el.children) {
      const t = c.tagName;
      if (t === 'w:r') out += run(c, link);
      else if (t === 'w:hyperlink') {
        const rel = relOf[c.getAttribute('r:id')], href = rel && rel.external ? rel.target : '';
        const ok = /^(https?:|mailto:)/i.test(href);
        const inner = inline(c, true);
        out += ok ? `<a href="${esc(href)}" target="_blank" rel="noopener">${inner}</a>` : `<span class="dx-link">${inner}</span>`;
      }
      else if (t === 'w:ins' || t === 'w:moveTo' || t === 'w:smartTag' || t === 'w:fldSimple' || t === 'w:customXml' || t === 'w:bdo' || t === 'w:dir') out += inline(c, link);
      else if (t === 'w:sdt') out += inline(kid(c, 'w:sdtContent') || c, link);
      else if (t === 'mc:AlternateContent') out += inline(kid(c, 'mc:Fallback') || kid(c, 'mc:Choice') || c, link);
      else if (t === 'm:oMath' || t === 'm:oMathPara') { const s = [...c.getElementsByTagName('m:t')].map(x => x.textContent).join(''); if (s) out += `<span class="dx-math">${esc(s)}</span>`; }
    }
    return out;
  };
  const uid = t => { const b = `h-${R.md ? R.md.slug(t) : 'seccion'}`; let id = b, n = 2; while (ids[id]) id = `${b}-${n++}`; ids[id] = 1; return id; };
  const TYPE = { lowerLetter: 'a', upperLetter: 'A', lowerRoman: 'i', upperRoman: 'I' };

  /* the body: paragraphs (headings, list items) and tables, in order; a page break inside a paragraph splits it where
     it is, so a break typed before a heading moves the heading to the next page */
  const blocks = (parent, inCell) => {
    let out = '', list = [];
    const closeLists = (to = 0) => { while (list.length > to) out += list.pop() === 'ol' ? '</li></ol>' : '</li></ul>'; };
    const pageBreak = () => { if (!inCell) { closeLists(); out += '<hr class="pbreak">'; } };
    for (const c of parent.children) {
      const t = c.tagName;
      if (WRAP.has(t)) { closeLists(); out += blocks(kid(c, 'w:sdtContent') || c, inCell); continue; }
      if (t === 'w:tbl') { closeLists(); out += table(c); continue; }
      if (t !== 'w:p') continue;
      const pr = kid(c, 'w:pPr'), st = styleOf(val(pr, 'w:pStyle')), segs = inline(c).split(PB);
      if (on(pr, 'w:pageBreakBefore')) pageBreak();
      const jc = val(pr, 'w:jc'), align = jc === 'center' ? 'center' : jc === 'right' || jc === 'end' ? 'right' : jc === 'both' || jc === 'distribute' ? 'justify' : '';
      const at = align ? ` style="text-align:${align}"` : '';
      const numPr = kid(pr, 'w:numPr'), sn = st.num || (style[val(pr, 'w:pStyle')] || {}).num, numId = val(numPr, 'w:numId') || (sn && sn.id);
      const first = Math.max(0, segs.findIndex(x => x));
      for (let si = 0; si < segs.length; si++) {
        if (si > 0) pageBreak();
        const html = segs[si];
        /* the empty piece before or after a break is the break itself, not an empty paragraph */
        if (!html && segs.length > 1 && (si === 0 || si === segs.length - 1)) continue;
        if (numId && numId !== '0' && !st.lv && si === first) {
          /* Word's levels are 0 to 8; a damaged one (not a number, or 4000) is held to them */
          const lvl = Math.min(8, Math.max(0, +(val(numPr, 'w:ilvl') || (sn && sn.lvl) || 0) | 0)), def = (nums[numId] || {})[String(lvl)] || { fmt: 'bullet', start: 1 };
          const tag = def.fmt === 'bullet' || def.fmt === 'none' ? 'ul' : 'ol';
          const cnt = counters[numId] || (counters[numId] = Object.create(null));
          cnt[lvl] = cnt[lvl] == null ? def.start : cnt[lvl] + 1;
          for (const k of Object.keys(cnt)) if (+k > lvl) delete cnt[k];
          if (list.length > lvl + 1) closeLists(lvl + 1);
          if (list.length === lvl + 1 && list[lvl] !== tag) closeLists(lvl);
          if (list.length === lvl + 1) out += '</li>';
          while (list.length < lvl + 1) { const top = list.length === lvl; out += `<${top ? tag : 'ul'}${top && TYPE[def.fmt] ? ` type="${TYPE[def.fmt]}"` : ''}>`; list.push(top ? tag : 'ul'); if (!top) out += '<li class="dx-nest">'; }
          out += `<li${tag === 'ol' ? ` value="${cnt[lvl]}"` : ''}${at}>${html || '<br>'}`;
          continue;
        }
        closeLists();
        const text = html.replace(/<[^>]+>/g, '').trim();
        if (st.lv && text && !inCell) {
          const lv = st.title ? 1 : Math.min(6, st.lv + 1), clean = unent(text), id = uid(clean);
          toc.push({ id, lv, text: clean });
          out += `<h${lv} id="${id}"${at}${st.title ? ' class="dx-title"' : ''}>${html}</h${lv}>`;
        } else if (st.subtitle) out += `<p class="dx-sub"${at}>${html}</p>`;
        else if (st.quote) out += `<blockquote><p${at}>${html || '<br>'}</p></blockquote>`;
        else if (st.code) out += `<pre><code>${html.replace(/<(?!\/?(b|i|u|s|span)\b)[^>]+>/g, '')}</code></pre>`;
        else out += html ? `<p${at}>${html}</p>` : '<p class="dx-empty"><br></p>';
      }
    }
    closeLists();
    return out;
  };
  const table = tbl => {
    let rows = '';
    for (const tr of deep(tbl, 'w:tr')) {
      let cells = '';
      const head = on(kid(tr, 'w:trPr'), 'w:tblHeader');
      for (const tc of deep(tr, 'w:tc')) {
        const pr = kid(tc, 'w:tcPr'), span = Math.max(1, Math.min(63, +(val(pr, 'w:gridSpan') || 1) || 1)), vm = kid(pr, 'w:vMerge');
        if (vm && vm.getAttribute('w:val') !== 'restart') { cells += `<td${span > 1 ? ` colspan="${span}"` : ''} class="dx-merged"></td>`; continue; }
        const shd = kid(pr, 'w:shd'), fill = shd && shd.getAttribute('w:fill');
        const bg = fill && /^[0-9a-f]{6}$/i.test(fill) && fill.toUpperCase() !== 'FFFFFF' ? ` style="--hl:#${fill}"` : '';
        const tag = head ? 'th' : 'td';
        cells += `<${tag}${span > 1 ? ` colspan="${span}"` : ''}${bg ? ` class="dx-fill"${bg}` : ''}>${blocks(tc, true)}</${tag}>`;
      }
      rows += head ? `<thead><tr>${cells}</tr></thead>` : `<tr>${cells}</tr>`;
    }
    return `<div class="tbl"><table class="dx-tbl">${rows}</table></div>`;
  };
  const body = doc.getElementsByTagName('w:body')[0];
  let html = body ? blocks(body) : '';
  /* footnotes and endnotes: numbered where they are referred to, and listed at the end */
  if (notes.length) {
    /* each note by its id, found once (not by walking every note for every reference) */
    const endXml = xml(await z.text(`${dir}endnotes.xml`)), byId = (x, tag) => { const m = new Map(); if (x) for (const n of x.getElementsByTagName(tag)) { const id = n.getAttribute('w:id'); if (!m.has(id)) m.set(id, n); } return m; };
    const fns = byId(notesXml, 'w:footnote'), ens = byId(endXml, 'w:endnote');
    const fnRels = relsOf(xml(await z.text(`${dir}_rels/footnotes.xml.rels`))), enRels = relsOf(xml(await z.text(`${dir}_rels/endnotes.xml.rels`)));
    let list = '';
    for (const n of notes) { const fn = n.kind === 'w:footnoteReference', el = (fn ? fns : ens).get(n.id); relOf = fn ? fnRels : enRels; list += `<li>${el ? blocks(el, true) : ''}</li>`; }
    html += `<h6 class="dx-notes-h">${esc(R.t('Notes'))}</h6><ol class="dx-notes">${list}</ol>`;
  }
  /* the pictures the HTML still has (a code block drops its own), in order; a picture the document shows several times
     (a logo in each section) is read once and shares one address. A damaged one fails the document, as before, and the
     addresses already made go with it */
  if (pics.length) {
    const out = new Map(), byPath = new Map();
    try {
      for (const m of html.matchAll(/<img data-dxp="(\d+)">/g)) {
        const i = +m[1], p = pics[i]; if (out.has(i)) continue;
        let url = byPath.get(p.path);
        if (!url) { const data = await z.read(p.path); url = URL.createObjectURL(new Blob([data], { type: p.type })); urls.push(url); byPath.set(p.path, url); }
        out.set(i, `<img src="${url}" alt="${esc(p.descr)}" draggable="false"${p.w && p.h ? ` width="${p.w}" height="${p.h}" style="aspect-ratio:${p.w}/${p.h}"` : ''}>`);
      }
    } catch (e) { urls.forEach(u => URL.revokeObjectURL(u)); throw e; }
    html = html.replace(/<img data-dxp="(\d+)">/g, (_, i) => out.get(+i));
  }
  return { html, toc, words, urls };
}

/* a ZIP with its files stored as they are (the preview's samples): [[name, text or bytes], ...] -> ArrayBuffer */
function makeZip(list) {
  const crc = crc32;
  const files = list.map(([n, d]) => [new TextEncoder().encode(n), typeof d === 'string' ? new TextEncoder().encode(d) : d]);
  const parts = [], central = []; let off = 0;
  const u16 = v => [v & 255, (v >> 8) & 255], u32 = v => [v & 255, (v >> 8) & 255, (v >> 16) & 255, (v >>> 24) & 255];
  for (const [n, d] of files) {
    const c = crc(d), head = [...u32(0x04034b50), ...u16(20), ...u16(0x800), ...u16(0), ...u16(0), ...u16(0), ...u32(c), ...u32(d.length), ...u32(d.length), ...u16(n.length), ...u16(0)];
    parts.push(new Uint8Array(head), n, d);
    central.push(new Uint8Array([...u32(0x02014b50), ...u16(20), ...u16(20), ...u16(0x800), ...u16(0), ...u16(0), ...u16(0), ...u32(c), ...u32(d.length), ...u32(d.length), ...u16(n.length), ...u16(0), ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(off)]), n);
    off += head.length + n.length + d.length;
  }
  const cdSize = central.reduce((s, a) => s + a.length, 0);
  const end = new Uint8Array([...u32(0x06054b50), ...u16(0), ...u16(0), ...u16(files.length), ...u16(files.length), ...u32(cdSize), ...u32(off), ...u16(0)]);
  return new Blob([...parts, ...central, end]).arrayBuffer();
}
/* the preview's sample: a small .docx written on the spot (stored, not compressed), read back by the reader above */
function sampleDocx(name) {
  const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
  const p = (t, o = {}) => `<w:p><w:pPr>${o.style ? `<w:pStyle w:val="${o.style}"/>` : ''}${o.num ? `<w:numPr><w:ilvl w:val="0"/><w:numId w:val="${o.num}"/></w:numPr>` : ''}${o.jc ? `<w:jc w:val="${o.jc}"/>` : ''}</w:pPr>${(Array.isArray(t) ? t : [[t]]).map(([s, pr = '']) => `<w:r>${pr ? `<w:rPr>${pr}</w:rPr>` : ''}<w:t xml:space="preserve">${esc(s)}</w:t></w:r>`).join('')}</w:p>`;
  const title = name.replace(/\.docx$/i, '');
  const cells = r => `<w:tr>${r.map(c => `<w:tc>${p(c)}</w:tc>`).join('')}</w:tr>`;
  const docXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document ${W}><w:body>
${p(title, { style: 'Title' })}
${p('A sample Word document, read by StellarVisor on A4 pages.', { style: 'Subtitle' })}
${p('First. The parties', { style: 'Heading1' })}
${p([['On the one hand '], ['the landlord', '<w:b/>'], [', and on the other '], ['the tenant', '<w:b/>'], [' agree to the rental of the home described in this agreement, on the terms that follow.']], { jc: 'both' })}
${p('Second. Term and rent', { style: 'Heading1' })}
${p([['The agreement runs for '], ['one year', '<w:i/>'], [' and renews each year unless either party ends it. The rent is paid '], ['within the first five days of each month', '<w:highlight w:val="yellow"/>'], ['.']], { jc: 'both' })}
${p('Water and building fees are included.', { num: 1 })}
${p('Electricity and gas are separate.', { num: 1 })}
${p('The deposit is two months of rent.', { num: 1 })}
${p('Third. Payments', { style: 'Heading1' })}
<w:tbl><w:tr><w:trPr><w:tblHeader/></w:trPr><w:tc>${p('Item')}</w:tc><w:tc>${p('Amount')}</w:tc><w:tc>${p('When')}</w:tc></w:tr>
${cells(['Monthly rent', '€850', 'Days 1 to 5'])}${cells(['Deposit', '€1,700', 'On signing'])}${cells(['Building fees', 'Included', '—'])}</w:tbl>
${p('Fourth. Signature', { style: 'Heading1' })}
${p([['In witness whereof, both parties sign this document '], ['at the place and on the date given', '<w:color w:val="2F5496"/>'], ['.']], { jc: 'both' })}
</w:body></w:document>`;
  const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles ${W}>${[['Title', 'Title'], ['Subtitle', 'Subtitle'], ['Heading1', 'heading 1'], ['Heading2', 'heading 2']].map(([id, n]) => `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${n}"/></w:style>`).join('')}</w:styles>`;
  const numXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:numbering ${W}><w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:numFmt w:val="bullet"/></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num></w:numbering>`;
  return makeZip([['word/document.xml', docXml], ['word/styles.xml', stylesXml], ['word/numbering.xml', numXml]]);
}

R.docx = { toHtml, sample: sampleDocx };
R.zip = { open: unzip, make: makeZip };
})();
