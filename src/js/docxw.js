/* StellarVisor · writing a Word document (.docx) from the edited sheet.
   The sheet's HTML (what the reader made of the document, then edited) is walked block by block into WordprocessingML:
   paragraphs with their alignment, headings as Word's own Heading styles, bulleted and numbered lists, quotes, tables,
   pictures (embedded), links, and the run formatting the editor can make (bold, italic, underline, strike, colour,
   size, highlight). Page margins go in the section. The result is a new, plain .docx that Word and LibreOffice open. */
(() => {
const R = window.R = window.R || {};
const x = s => String(s).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"';
const hex = c => { if (!c) return null; const m = /^#([0-9a-f]{6})$/i.exec(c.trim()); if (m) return m[1].toUpperCase(); const r = /rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i.exec(c); return r ? [r[1], r[2], r[3]].map(v => (+v).toString(16).padStart(2, '0')).join('').toUpperCase() : null; };
const MARGINS = { normal: 1440, narrow: 720, wide: 2160 };
/* the document's language (Word's spelling and grammar): the one StellarVisor is in */
const langTag = () => { const l = R.i18n && R.i18n.locale; return /^[a-z]{2}-[A-Z]{2}$/.test(l || '') ? l : 'en-US'; };
/* a block aligned as a whole (a centred <div>): each paragraph in it without an alignment of its own takes it, written
   last in its properties, where Word's order puts it (after the style and the list) */
const alignIn = (xml, jc) => xml.replace(/<w:pPr>((?:(?!<\/w:pPr>)[\s\S])*)<\/w:pPr>/g, (all, inner) => inner.includes('<w:jc ') ? all : `<w:pPr>${inner}<w:jc w:val="${jc}"/></w:pPr>`);

async function fromHtml(root, o = {}) {
  const rels = [], noteRels = [], media = [];
  let relN = 0, picN = 0, listN = 2;
  const lists = [];
  /* the relationships of the part being written: the document's, or the footnotes' (a link or a picture in a note) */
  let partRels = rels;
  const rel = (type, target, external) => { const id = `rId${++relN + 10}`; partRels.push(`<Relationship Id="${id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/${type}" Target="${x(target)}"${external ? ' TargetMode="External"' : ''}/>`); return id; };
  /* footnotes and endnotes as the reader shows them (js/docx.js): a number <sup class="dx-fn"> where each is referred
     to, their text in the list after "Notes" at the end. Written back as Word's footnotes (an endnote becomes one too),
     each where its first reference is; the list is not written as text. A number whose note is gone (or a list that
     was deleted) stays a plain superscript number */
  const notesOl = [...root.querySelectorAll('ol.dx-notes')].pop() || null;
  const noteLi = notesOl ? [...notesOl.children].filter(c => c.localName === 'li') : [];
  const noteIds = new Map(), noteXml = [];

  /* a run of text with the formatting gathered on the way down */
  const run = (text, f) => {
    if (!text) return '';
    const fam = f.code ? 'Consolas' : f.font;
    const pr = [fam && `<w:rFonts w:ascii="${x(fam)}" w:hAnsi="${x(fam)}" w:cs="${x(fam)}"/>`, f.b && '<w:b/>', f.i && '<w:i/>', f.s && '<w:strike/>', f.color && `<w:color w:val="${f.color}"/>`, f.size && `<w:sz w:val="${f.size}"/><w:szCs w:val="${f.size}"/>`, f.u && '<w:u w:val="single"/>', f.hl && `<w:shd w:val="clear" w:color="auto" w:fill="${f.hl}"/>`, (f.sup || f.sub) && `<w:vertAlign w:val="${f.sup ? 'superscript' : 'subscript'}"/>`].filter(Boolean).join('');
    return text.split('\n').map((t, i) => `${i ? '<w:r><w:br/></w:r>' : ''}<w:r>${pr ? `<w:rPr>${pr}</w:rPr>` : ''}<w:t xml:space="preserve">${x(t)}</w:t></w:r>`).join('');
  };
  /* a picture the sheet shows several times (a logo in each section, one address) is written into the file once */
  const embedded = new Map();
  let mediaN = 0;
  const embed = async img => {
    const blob = await (await fetch(img.src)).blob(), type = blob.type || 'image/png', ext = { 'image/png': 'png', 'image/jpeg': 'jpeg', 'image/gif': 'gif', 'image/bmp': 'bmp', 'image/svg+xml': 'svg', 'image/webp': 'png' }[type] || 'png';
    let data = new Uint8Array(await blob.arrayBuffer());
    if (type === 'image/webp' || type === 'image/svg+xml') {
      /* Word does not read WebP; an SVG is embedded as a PNG of it */
      const im = new Image(); im.src = img.src; await im.decode().catch(() => null); if (!im.naturalWidth && !im.width) return null;
      const c = document.createElement('canvas'); c.width = im.naturalWidth || img.width || 600; c.height = im.naturalHeight || img.height || 400; c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
      data = new Uint8Array(await (await new Promise(r => c.toBlob(r, 'image/png'))).arrayBuffer());
    }
    const name = `media/image${++mediaN}.${ext === 'svg' ? 'png' : ext}`; media.push([`word/${name}`, data]);
    return name;
  };
  /* (one relationship per picture and part: the document's, or the footnotes') */
  const picRels = new Map();
  const picture = async img => {
    try {
      if (!embedded.has(img.src)) embedded.set(img.src, embed(img).catch(() => null));
      const name = await embedded.get(img.src); if (!name) return '';
      const rk = `${partRels === rels ? 'd' : 'n'}|${name}`;
      if (!picRels.has(rk)) picRels.set(rk, rel('image', name));
      const id = picRels.get(rk);
      /* a picture without a size of its own is measured once it is decoded, never written as 400 × 300 */
      if (!img.getAttribute('width') && !img.naturalWidth && img.decode) await img.decode().catch(() => {});
      ++picN;
      const w = +img.getAttribute('width') || img.naturalWidth || img.width || 400, h = +img.getAttribute('height') || (img.naturalWidth ? Math.round(img.naturalHeight * w / img.naturalWidth) : 0) || img.height || 300, maxW = 6.0 * 914400;
      let cx = Math.round(w * 9525), cy = Math.round(h * 9525); if (cx > maxW) { cy = Math.round(cy * maxW / cx); cx = maxW; }
      return `<w:r><w:drawing><wp:inline><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${picN}" name="${x(R.t('Image {n}', { n: picN }))}" descr="${x(img.alt || '')}"/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="${picN}" name="Picture ${picN}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${id}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`;
    } catch { return ''; }
  };
  /* the inline content of a block */
  const inline = async (node, f = {}) => {
    let out = '';
    for (const n of node.childNodes) {
      /* (only the spaces the sheet itself folds into one: an unbreakable space, an ideographic one stay as they are) */
      if (n.nodeType === 3) { out += run(n.nodeValue.replace(/[ \t\n\r\f]+/g, ' '), f); continue; }
      if (n.nodeType !== 1) continue;
      const t = n.localName, st = n.style || {};
      if (t === 'br') { out += '<w:r><w:br/></w:r>'; continue; }
      if (t === 'img') { out += await picture(n); continue; }
      if (n.classList && (n.classList.contains('dx-tab'))) { out += '<w:r><w:tab/></w:r>'; continue; }
      /* a note's number: the note itself, where it is first referred to (not inside another note) */
      if (t === 'sup' && n.classList.contains('dx-fn') && partRels === rels) {
        const k = parseInt(n.textContent.trim(), 10), li = /^\d+$/.test(n.textContent.trim()) && k > 0 ? noteLi[k - 1] : null;
        if (li && !noteIds.has(k)) { const id = noteIds.size + 1; noteIds.set(k, id); noteXml.push([id, li]); out += `<w:r><w:rPr><w:vertAlign w:val="superscript"/></w:rPr><w:footnoteReference w:id="${id}"/></w:r>`; continue; }
      }
      const g = { ...f };
      if (t === 'b' || t === 'strong' || /^(bold|[6-9]00)$/.test(st.fontWeight || '')) g.b = true;
      if (t === 'i' || t === 'em' || st.fontStyle === 'italic') g.i = true;
      if (t === 'u' || /underline/.test(st.textDecoration || st.textDecorationLine || '')) g.u = true;
      if (t === 's' || t === 'strike' || t === 'del' || /line-through/.test(st.textDecoration || st.textDecorationLine || '')) g.s = true;
      if (t === 'code') g.code = true;
      const ff = (st.fontFamily || (n.getAttribute && n.getAttribute('face')) || '').split(',')[0].replace(/["']/g, '').trim(); if (ff && /^[\w .-]{2,40}$/.test(ff) && !/^(var|inherit|initial)/.test(ff)) g.font = ff;
      if (t === 'sup') g.sup = true; if (t === 'sub') g.sub = true;
      const col = hex(st.color) || hex(n.getAttribute && n.getAttribute('color')) || (n.style && hex(n.style.getPropertyValue('--c')));
      if (col) g.color = col;
      const hl = hex(st.backgroundColor) || (t === 'mark' ? (hex(n.style.getPropertyValue('--hl')) || 'FFF176') : null);
      if (hl) g.hl = hl;
      const fs = st.fontSize; if (fs) { const pt = /pt$/.test(fs) ? parseFloat(fs) : /px$/.test(fs) ? parseFloat(fs) * .75 : /em$/.test(fs) ? parseFloat(fs) * 12 : 0; if (pt) g.size = Math.round(pt * 2); }
      if (t === 'a') {
        const href = n.getAttribute('href') || '', inner = await inline(n, { ...g, u: true, color: '0563C1' });
        out += /^(https?:|mailto:)/i.test(href) ? `<w:hyperlink r:id="${rel('hyperlink', href, true)}">${inner}</w:hyperlink>` : inner;
        continue;
      }
      out += await inline(n, g);
    }
    return out;
  };
  const align = el => { const a = (el.style && el.style.textAlign) || (el.getAttribute && el.getAttribute('align')) || ''; return /center/.test(a) ? 'center' : /right|end/.test(a) ? 'right' : /justify/.test(a) ? 'both' : ''; };
  /* a block's last line break draws no line on the sheet (an empty paragraph is <p><br></p> there, and the editor
     makes them so): in Word it would be one more line, and each empty paragraph would come back twice as tall */
  const para = (content, o2 = {}) => `<w:p><w:pPr>${o2.style ? `<w:pStyle w:val="${o2.style}"/>` : ''}${o2.num ? `<w:numPr><w:ilvl w:val="${o2.lvl || 0}"/><w:numId w:val="${o2.num}"/></w:numPr>` : ''}${o2.jc ? `<w:jc w:val="${o2.jc}"/>` : ''}</w:pPr>${content.replace(/<w:r><w:br\/><\/w:r>$/, '')}</w:p>`;

  /* the blocks, in order */
  const INLINE = /^(a|b|strong|i|em|u|s|strike|del|span|font|code|sup|sub|mark|br|img|small|q|cite|abbr|kbd)$/;
  const blocks = async (node, lvl = 0, quote = '') => {
    let out = '', run_ = [];
    const flush = async () => { if (!run_.length) return; const box = document.createElement('span'); run_.forEach(c => box.appendChild(c.cloneNode(true))); run_ = []; const inner = await inline(box); if (inner.replace(/<[^>]+>/g, '').trim() || /<w:drawing|<w:br/.test(inner)) out += para(inner, { style: quote }); };
    for (const n of node.childNodes) {
      if (n.nodeType === 3 || (n.nodeType === 1 && INLINE.test(n.localName) && !(n.localName === 'span' && n.querySelector('p, div, ul, ol, table, h1, h2, h3, h4, h5, h6')))) { run_.push(n); continue; }
      await flush();
      if (n.nodeType !== 1) continue;
      const t = n.localName;
      /* the list of notes, at the end: the notes referred to are footnotes now; only those no number refers to any more
         stay as text, under their heading. Beside footnotes they are bullets: numbered again from 1 they read as the
         footnotes' own numbers (Word numbers those 1, 2...); with no footnote left they keep the numbers they had */
      if (notesOl && (n === notesOl || (n.classList.contains('dx-notes-h') && n.nextElementSibling === notesOl))) {
        const left = noteLi.filter((_, i) => !noteIds.has(i + 1)); if (!left.length) continue;
        if (n === notesOl) { const rest = noteIds.size ? document.createElement('ul') : n.cloneNode(false); left.forEach(li => rest.appendChild(li.cloneNode(true))); out += await blocks({ childNodes: [rest] }, lvl); continue; }
      }
      if (/^h[1-6]$/.test(t)) { const lv = n.classList.contains('dx-title') ? 0 : Math.max(1, Math.min(6, +t[1] - (o.shift ? 1 : 0))); out += para(await inline(n), { style: lv ? `Heading${lv}` : 'Title', jc: align(n) }); continue; }
      if (t === 'p') { out += para(await inline(n), { style: quote || (n.classList.contains('dx-sub') ? 'Subtitle' : ''), jc: align(n) }); continue; }
      if (t === 'ul' || t === 'ol') {
        /* a numbered list starts where it says, or where its first item says (a Word list that went on counting after a
           paragraph came in as items with their own numbers, js/docx.js) */
        const li0 = [...n.children].find(c => c.localName === 'li' && !c.classList.contains('dx-nest'));
        const olId = t === 'ol' ? (lists.push(+n.getAttribute('start') || (li0 && +li0.getAttribute('value')) || 1), ++listN) : 0;
        for (const li of [...n.children].filter(c => c.localName === 'li')) {
          const nested = [...li.children].filter(c => c.localName === 'ul' || c.localName === 'ol');
          const clone = li.cloneNode(true); clone.querySelectorAll(':scope > ul, :scope > ol').forEach(c => c.remove());
          if (!li.classList.contains('dx-nest')) out += para(await inline(clone), { num: t === 'ol' ? olId : 1, lvl: Math.min(lvl, 8), jc: align(li) });
          for (const sub of nested) out += await blocks({ childNodes: [sub] }, lvl + 1);
        }
        continue;
      }
      if (t === 'blockquote') { out += await blocks(n, lvl, 'Quote'); continue; }
      if (t === 'pre') { for (const line of n.textContent.split('\n')) out += para(run(line, { code: true }), {}); continue; }
      if (t === 'hr') { out += n.classList.contains('pbreak') ? '<w:p><w:r><w:br w:type="page"/></w:r></w:p>' : para('', {}); continue; }
      if (t === 'table' || (t === 'div' && n.querySelector(':scope > table'))) {
        const tbl = t === 'table' ? n : n.querySelector(':scope > table');
        const rows = [...tbl.querySelectorAll('tr')].filter(tr => tr.closest('table') === tbl);
        /* (counted row by row, never spread into one call: a table of 200 000 rows would throw) */
        const cols = rows.reduce((m, tr) => Math.max(m, [...tr.children].filter(c => c.localName === 'td' || c.localName === 'th').reduce((s, c) => s + (+c.getAttribute('colspan') || 1), 0)), 1);
        let xml = '<w:tbl><w:tblPr><w:tblStyle w:val="TableGrid"/><w:tblW w:w="0" w:type="auto"/><w:tblBorders>' + ['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map(s => `<w:${s} w:val="single" w:sz="4" w:space="0" w:color="BFBFBF"/>`).join('') + `</w:tblBorders></w:tblPr><w:tblGrid>${`<w:gridCol w:w="${Math.floor(9000 / cols)}"/>`.repeat(cols)}</w:tblGrid>`;
        for (const tr of rows) {
          const head = tr.closest('thead') || [...tr.children].every(c => c.localName === 'th');
          xml += `<w:tr>${head ? '<w:trPr><w:tblHeader/></w:trPr>' : ''}`;
          for (const c of [...tr.children].filter(c => c.localName === 'td' || c.localName === 'th')) {
            const span = +c.getAttribute('colspan') || 1, gs = span > 1 ? `<w:gridSpan w:val="${span}"/>` : '';
            if (c.classList.contains('dx-merged')) { xml += `<w:tc><w:tcPr>${gs}<w:vMerge/></w:tcPr><w:p/></w:tc>`; continue; }
            const below = tr.nextElementSibling && [...tr.nextElementSibling.children][[...tr.children].indexOf(c)], starts = below && below.classList.contains('dx-merged');
            const inner = await blocks(c, 0);
            /* the cell's own colour (a Word cell's shading, js/docx.js) */
            const fill = c.style ? hex(c.style.getPropertyValue('--hl')) || hex(c.style.backgroundColor) : null, shd = fill ? `<w:shd w:val="clear" w:color="auto" w:fill="${fill}"/>` : '';
            xml += `<w:tc>${gs || starts || shd ? `<w:tcPr>${gs}${starts ? '<w:vMerge w:val="restart"/>' : ''}${shd}</w:tcPr>` : ''}${inner || '<w:p/>'}</w:tc>`;
          }
          xml += '</w:tr>';
        }
        out += xml + '</w:tbl>' + (n.nextElementSibling && /table|div/.test(n.nextElementSibling.localName) && (n.nextElementSibling.localName === 'table' || n.nextElementSibling.querySelector(':scope > table')) ? '<w:p/>' : '');
        continue;
      }
      if (t === 'img') { out += para(await picture(n)); continue; }
      if (t === 'div' || t === 'section' || t === 'header' || t === 'figure' || t === 'span') { const inner = await blocks(n, lvl, quote); out += align(n) ? alignIn(inner, align(n)) : inner; continue; }
      out += para(await inline(n), { style: quote, jc: align(n) });
    }
    await flush();
    return out;
  };

  let body = await blocks(root);
  if (/<\/w:tbl>$/.test(body)) body += '<w:p/>';
  /* the footnotes: Word's two separators, then each note, its number mark first (its links and pictures are the
     footnotes part's own relationships) */
  let notes = '';
  if (noteXml.length) {
    partRels = noteRels;
    for (const [id, li] of noteXml) {
      /* the number, then a space (one: a note read from Word keeps the one written after its number) */
      const mark = `<w:r><w:rPr><w:vertAlign w:val="superscript"/></w:rPr><w:footnoteRef/></w:r>${/^\s/.test(li.textContent) ? '' : '<w:r><w:t xml:space="preserve"> </w:t></w:r>'}`;
      let inner = (await blocks(li)).replace(/<w:pPr>(?!<w:pStyle)/g, '<w:pPr><w:pStyle w:val="FootnoteText"/>');
      inner = /^<w:p><w:pPr>/.test(inner) ? inner.replace('</w:pPr>', `</w:pPr>${mark}`) : `<w:p><w:pPr><w:pStyle w:val="FootnoteText"/></w:pPr>${mark}</w:p>${inner}`;
      notes += `<w:footnote w:id="${id}">${inner}</w:footnote>`;
    }
    partRels = rels;
    const sep = (k, el) => `<w:footnote w:type="${k}" w:id="${k === 'separator' ? -1 : 0}"><w:p><w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr><w:r><w:${el}/></w:r></w:p></w:footnote>`;
    notes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:footnotes ${W}>${sep('separator', 'separator')}${sep('continuationSeparator', 'continuationSeparator')}${notes}</w:footnotes>`;
  }
  const mar = MARGINS[o.margins] || MARGINS.normal, lang = langTag();
  const doc = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document ${W}><w:body>${body || '<w:p/>'}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="${mar}" w:right="${mar}" w:bottom="${mar}" w:left="${mar}" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr></w:body></w:document>`;
  const heading = (id, name, sz, extra = '') => `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${name}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="240" w:after="80"/>${extra}</w:pPr><w:rPr><w:b/><w:sz w:val="${sz}"/></w:rPr></w:style>`;
  const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri"/><w:sz w:val="22"/><w:lang w:val="${lang}"${/^(zh|ja)/.test(lang) ? ` w:eastAsia="${lang}"` : ''}/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="160" w:line="276" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>
<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>
<w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/><w:qFormat/><w:rPr><w:sz w:val="52"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Subtitle"><w:name w:val="Subtitle"/><w:basedOn w:val="Normal"/><w:qFormat/><w:rPr><w:color w:val="595959"/><w:sz w:val="28"/></w:rPr></w:style>
${heading('Heading1', 'heading 1', 36, '<w:outlineLvl w:val="0"/>')}${heading('Heading2', 'heading 2', 30, '<w:outlineLvl w:val="1"/>')}${heading('Heading3', 'heading 3', 26, '<w:outlineLvl w:val="2"/>')}${heading('Heading4', 'heading 4', 24, '<w:outlineLvl w:val="3"/>')}${heading('Heading5', 'heading 5', 22, '<w:outlineLvl w:val="4"/>')}${heading('Heading6', 'heading 6', 22, '<w:outlineLvl w:val="5"/>')}
<w:style w:type="paragraph" w:styleId="Quote"><w:name w:val="Quote"/><w:basedOn w:val="Normal"/><w:qFormat/><w:pPr><w:ind w:left="720"/></w:pPr><w:rPr><w:i/><w:color w:val="404040"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="FootnoteText"><w:name w:val="footnote text"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr><w:rPr><w:sz w:val="20"/></w:rPr></w:style>
<w:style w:type="table" w:styleId="TableGrid"><w:name w:val="Table Grid"/></w:style></w:styles>`;
  const lvls = (fmt, text) => Array.from({ length: 9 }, (_, i) => `<w:lvl w:ilvl="${i}"><w:start w:val="1"/><w:numFmt w:val="${fmt}"/><w:lvlText w:val="${fmt === 'bullet' ? ['•', '◦', '▪'][i % 3] : `%${i + 1}.`}"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="${720 * (i + 1)}" w:hanging="360"/></w:pPr></w:lvl>`).join('');
  const numbering = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:numbering xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:abstractNum w:abstractNumId="0">${lvls('bullet')}</w:abstractNum><w:abstractNum w:abstractNumId="1">${lvls('decimal')}</w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>${lists.map((st, i) => `<w:num w:numId="${i + 3}"><w:abstractNumId w:val="1"/><w:lvlOverride w:ilvl="0"><w:startOverride w:val="${st}"/></w:lvlOverride></w:num>`).join('')}</w:numbering>`;
  const docRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering" Target="numbering.xml"/>${notes ? '<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footnotes" Target="footnotes.xml"/>' : ''}${rels.join('')}</Relationships>`;
  const relsOf = list => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${list.join('')}</Relationships>`;
  const types = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Default Extension="jpeg" ContentType="image/jpeg"/><Default Extension="gif" ContentType="image/gif"/><Default Extension="bmp" ContentType="image/bmp"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/>${notes ? '<Override PartName="/word/footnotes.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footnotes+xml"/>' : ''}</Types>`;
  const pkg = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`;
  return new Uint8Array(await R.zip.make([['[Content_Types].xml', types], ['_rels/.rels', pkg], ['word/document.xml', doc], ['word/styles.xml', styles], ['word/numbering.xml', numbering], ['word/_rels/document.xml.rels', docRels], ...(notes ? [['word/footnotes.xml', notes]] : []), ...(notes && noteRels.length ? [['word/_rels/footnotes.xml.rels', relsOf(noteRels)]] : []), ...media]));
}

R.docxw = { fromHtml, alignIn };
})();
