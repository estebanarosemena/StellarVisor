/* StellarVisor · books (.epub) as one long sheet (and the sheet the other e-book formats are drawn on, js/ebook.js).
   An EPUB is a ZIP: META-INF/container.xml points to the package (.opf), whose spine lists the chapters (XHTML) in
   reading order and whose navigation (nav.xhtml or the older toc.ncx) is the table of contents. Each chapter is
   rebuilt from its DOM with a short list of harmless tags and no attributes of its own (no styles, no scripts, no
   events); images are read from the book itself, links inside the book become jumps on the sheet. */
(() => {
const R = window.R = window.R || {};
const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = s => String(s).replace(/[&<>"']/g, c => ESC[c]);
const xml = (s, type = 'application/xml') => { if (!s) return null; const d = new DOMParser().parseFromString(s, type); return d.getElementsByTagName('parsererror').length ? null : d; };
const byLocal = (root, name) => root ? [...root.getElementsByTagName('*')].filter(e => e.localName === name) : [];
const MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml', bmp: 'image/bmp' };

/* "OEBPS/text/ch1.xhtml" + "../images/a.png" -> "OEBPS/images/a.png" */
const join = (from, href) => {
  const base = from.includes('/') ? from.slice(0, from.lastIndexOf('/') + 1) : '';
  return (base + href).split('/').reduce((a, s) => (s === '..' ? a.pop() : s && s !== '.' && a.push(s), a), []).join('/');
};
const dec = s => { try { return decodeURIComponent(s); } catch { return s; } };
const safeId = s => String(s).replace(/[^\w-]/g, '_').slice(0, 80);

/* the tags kept, as they are; blocks the reader knows and the inline marks of a book */
const KEEP = new Set(['p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'em', 'i', 'strong', 'b', 'u', 's', 'sub', 'sup', 'br', 'hr', 'blockquote', 'ul', 'ol', 'li',
  'dl', 'dt', 'dd', 'pre', 'code', 'table', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td', 'caption', 'figure', 'figcaption', 'small', 'mark', 'cite', 'q', 'abbr', 'kbd']);
/* the ones whose content stays and whose tag goes */
const UNWRAP = new Set(['div', 'span', 'section', 'article', 'aside', 'header', 'footer', 'main', 'nav', 'body', 'html', 'font', 'center', 'big', 'tt', 'var', 'dfn', 'ins', 'bdi', 'bdo', 'label', 'a', 'picture', 'hgroup', 'address', 'time', 'samp', 'ruby', 'rb', 'rt', 'rp']);
const VOID = new Set(['br', 'hr']);

/* the sheet of a book, built from its documents (EPUB chapters, MOBI and FB2 parts: js/ebook.js): each DOM rebuilt
   with the kept tags; hooks.image(el, from) gives an image's URL (or a promise of it), or the number of a picture read
   only when it nears the screen (<img data-bk="n">: an EPUB's, js/app.js), hooks.link(el, from) where a
   link goes ({ ext } or { id }; at once, never a promise), both read from the book itself. sheet.words and sheet.heads
   grow as the parts are walked. A part's pictures are read first, one after the other; the walk then runs straight
   through (an await at every element cost a promise each: a long book has hundreds of thousands). hooks.now: image()
   answers at once (an EPUB's numbers), so it is asked during the walk itself, in the same order, and the part is walked
   once instead of twice */
const SKIP = new Set(['script', 'style', 'head', 'title', 'link', 'meta', 'iframe', 'object', 'embed', 'form', 'input', 'button', 'template']);
const img = (url, alt) => typeof url === 'number' ? `<img data-bk="${url}" alt="${esc(alt)}" draggable="false">` : `<img src="${url}" alt="${esc(alt)}" draggable="false" loading="lazy">`;
function sheet(hooks) {
  const sh = { words: 0, heads: [], ids: new Set() };
  /* the pictures the walk will show, in the order it meets them: img and image, and the images inside an svg */
  const pictures = async (root, from) => {
    const found = [];
    const look = node => {
      for (const n of node.childNodes) {
        if (n.nodeType !== 1) continue;
        const tag = n.localName.toLowerCase();
        if (SKIP.has(tag)) continue;
        if (tag === 'img' || tag === 'image') found.push(n);
        else if (tag === 'svg') found.push(...byLocal(n, 'image'));
        else look(n);
      }
    };
    look(root);
    const urls = new Map();
    for (const n of found) urls.set(n, await hooks.image(n, from));
    return urls;
  };
  const walk = (node, from, cid, pic) => {
    let out = '';
    for (let n = node.firstChild; n; n = n.nextSibling) {
      if (n.nodeType === 3) { const t = n.nodeValue; out += esc(t); sh.words += (t.match(/[\p{L}\p{N}]+/gu) || []).length; continue; }
      if (n.nodeType !== 1) continue;
      const tag = n.localName.toLowerCase();
      if (SKIP.has(tag)) continue;
      const own = n.getAttribute('id');
      const aid = own ? `${cid}-${safeId(own)}` : '', anchor = own ? `<span id="${aid}"></span>` : '';
      if (own && tag !== 'svg') sh.ids.add(aid);  /* (the anchors the sheet will have: an svg shows only its pictures) */
      if (tag === 'img' || tag === 'image') {
        const url = pic ? pic.get(n) : hooks.image(n, from);
        const alt = n.getAttribute('alt') || '';
        out += anchor + (url != null && url !== '' ? img(url, alt) : alt ? `<span class="img-off"><span>${esc(alt)}</span></span>` : '');
        continue;
      }
      if (tag === 'svg') { for (const im of byLocal(n, 'image')) { const url = pic ? pic.get(im) : hooks.image(im, from); if (url != null && url !== '') out += img(url, ''); } continue; }
      if (tag === 'a') {
        const t = hooks.link(n, from), inner = walk(n, from, cid, pic);
        if (t && t.ext) out += `${anchor}<a href="${esc(t.ext)}" target="_blank" rel="noopener">${inner}</a>`;
        else if (t && t.id) out += `${anchor}<a href="#${esc(t.id)}">${inner}</a>`;
        else out += anchor + inner;
        continue;
      }
      if (KEEP.has(tag)) {
        if (VOID.has(tag)) { out += `${anchor}<${tag}>`; continue; }
        const inner = walk(n, from, cid, pic);
        if (/^h[1-6]$/.test(tag)) {
          const text = n.textContent.replace(/\s+/g, ' ').trim();
          if (text) { const id = own ? aid : `${cid}-h${sh.heads.length}`; sh.ids.add(id); sh.heads.push({ id, lv: +tag[1], text }); out += `<${tag} id="${esc(id)}">${inner}</${tag}>`; continue; }
        }
        const span = (tag === 'td' || tag === 'th') && +n.getAttribute('colspan') > 1 ? ` colspan="${Math.min(63, +n.getAttribute('colspan') | 0)}"` : '';
        out += `${anchor}<${tag}${span}>${inner}</${tag}>`;
        continue;
      }
      if (UNWRAP.has(tag) || !KEEP.has(tag)) { const inner = walk(n, from, cid, pic); out += anchor + (tag === 'div' || tag === 'section' || tag === 'article' ? (/<(p|h\d|ul|ol|blockquote|table|figure|pre|dl|hr|div)\b/.test(inner) ? inner : inner.trim() ? `<p>${inner}</p>` : '') : inner); }
    }
    return out;
  };
  sh.walk = async (node, from, cid) => walk(node, from, cid, hooks.now ? null : await pictures(node, from));
  return sh;
}
/* a chapter's DOM. The browser's XML parser is about three times slower than its HTML one (a long book: a second and
   more), so a chapter that is plain XHTML goes to the HTML parser, its self-closed tags written open and closed first
   (<a id="x"/>, <div/>, <title/>: the HTML parser would leave them open; </br> would be read as a second line break),
   and the blank after </body> left out (the HTML parser would put it inside the body).
   One with XML of its own (prefixed tags like <svg:svg>, an inline DTD, CDATA in its body: in the head it only wraps a
   style, which is not shown) keeps the XML parser, and one the XML parser refuses is read as HTML, as before */
const VOIDS = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr']);
const openTags = src => src.replace(/<\/body\s*>\s*(?:<\/html\s*>\s*)?$/i, '').replace(/<\/br\s*>/gi, '').replace(/<([A-Za-z][^\s/>]*)((?:[^>"']|"[^"]*"|'[^']*')*?)\/>/g, (m, tag, at) => VOIDS.has(tag.toLowerCase()) ? m : `<${tag}${at}></${tag}>`);
const plain = src => !/<\/?[A-Za-z][\w.-]*:|<!DOCTYPE[^>]*\[/i.test(src) && !src.includes('<![CDATA[', Math.max(0, src.search(/<body[\s>]/i)));
const chapter = src => plain(src) ? new DOMParser().parseFromString(openTags(src), 'text/html')
  : xml(src, 'application/xhtml+xml') || new DOMParser().parseFromString(src, 'text/html');

/* a part's text: a BOM says its encoding; otherwise UTF-8 when it is valid UTF-8, else the encoding its XML declaration
   or <meta charset> names (an older book written in ISO-8859-1 or Windows-1252 showed its accents as �); a damaged
   UTF-8 one as before (only its bad bytes as �) */
const decode = b => {
  if (b[0] === 0xFF && b[1] === 0xFE) return new TextDecoder('utf-16le').decode(b);
  if (b[0] === 0xFE && b[1] === 0xFF) return new TextDecoder('utf-16be').decode(b);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(b); } catch { /* not UTF-8 */ }
  const head = new TextDecoder('latin1').decode(b.subarray(0, 1024)), m = /<\?xml[^>]*?encoding\s*=\s*["']([\w.:-]+)["']/i.exec(head) || /<meta[^>]+charset\s*=\s*["']?([\w.:-]+)/i.exec(head);
  try { return new TextDecoder(m ? m[1] : 'utf-8').decode(b); } catch { return new TextDecoder().decode(b); }
};

/* what the reader gets: the TOC keeps the entries that point at an anchor on the sheet; without one, the headings */
function result({ title = '', author = '', html, toc = [], sh, urls, chapters }) {
  /* the anchors: the ones the walk wrote (sh.ids) and the parts' own; the whole sheet is not searched for every id */
  const anchors = new Set(sh.ids);
  for (const m of html.matchAll(/<section class="bk-ch" id="([^"]+)"/g)) anchors.add(m[1]);
  toc = toc.filter(t => t.text && anchors.has(t.id));
  if (!toc.length) toc = sh.heads.map(h => ({ ...h, lv: Math.min(h.lv, 3) }));
  return { title, author, html, toc: toc.slice(0, 400), words: sh.words, urls, chapters };
}

async function open(buf) {
  /* not a ZIP: a Kindle book (MOBI, AZW, AZW3) or a FictionBook (.fb2), read by js/ebook.js */
  const head = ArrayBuffer.isView(buf) ? new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength) : new Uint8Array(buf);
  if (!(head[0] === 0x50 && head[1] === 0x4B) && R.ebook) return R.ebook.open(buf);
  const z = await R.zip.open(buf), text = async p => { const b = await z.read(p); return b ? decode(b) : null; };
  const container = xml(await text('META-INF/container.xml').catch(() => null));  /* damaged or missing: the .opf is looked for */
  const rootfile = byLocal(container, 'rootfile')[0];
  const opfPath = rootfile ? dec(rootfile.getAttribute('full-path') || '') : [...z.files.values()].map(f => f.name).find(n => /\.opf$/i.test(n));
  let opf = xml(await text(opfPath || '').catch(() => null));
  let opfP = opfPath;
  if (!opf) { opfP = [...z.files.values()].map(f => f.name).find(n => /\.opf$/i.test(n)); opf = opfP ? xml(await text(opfP).catch(() => null)) : null; }
  if (!opf) {
    /* a zipped FictionBook (.fbz) */
    const fb2 = [...z.files.values()].map(f => f.name).find(n => /\.fb2$/i.test(n));
    if (fb2 && R.ebook) return R.ebook.fb2(await z.read(fb2));
    throw new Error('bad_epub');
  }
  const meta = n => { const e = byLocal(opf, n)[0]; return e ? e.textContent.trim() : ''; };
  const title = meta('title'), author = meta('creator');
  const items = Object.create(null), urls = [], imgs = new Map(), pics = [];  /* keyed by the book's own item ids: never __proto__ onto every object */
  for (const it of byLocal(opf, 'item')) items[it.getAttribute('id')] = { href: join(opfP, dec(it.getAttribute('href') || '')), type: it.getAttribute('media-type') || '', props: it.getAttribute('properties') || '' };
  const spineEl = byLocal(opf, 'spine')[0];
  const spine = byLocal(spineEl, 'itemref').filter(r => r.getAttribute('linear') !== 'no').map(r => items[r.getAttribute('idref')]).filter(it => it && /x?html/i.test(it.type || it.href));
  if (!spine.length) throw new Error('bad_epub');
  /* each chapter file gets an anchor; a link to "file#frag" becomes "#c3-frag" */
  const chapterOf = new Map(spine.map((it, i) => [it.href, `c${i}`]));
  const paths = new Map();  /* "from\nfile" -> path: a book's many links to the same notes file are joined once */
  const target = (from, href) => {
    if (/^(https?:|mailto:)/i.test(href)) return { ext: href };
    const [file, frag] = href.split('#'), k = file ? `${from}\n${file}` : '';
    let path = from;
    if (k) { path = paths.get(k); if (path === undefined) paths.set(k, path = join(from, dec(file))); }
    const c = chapterOf.get(path);
    if (!c) return null;
    return { id: frag ? `${c}-${safeId(dec(frag))}` : c };
  };
  /* a picture is not read now: its number in the book (one for every place that shows it), read by picture(n) when it
     comes near the screen (js/app.js). One the book doesn't hold shows its description, as before */
  const has = p => z.files.has(p.replace(/\\/g, '/').replace(/^\//, '').toLowerCase());
  const image = (from, src) => {
    const path = join(from, dec(src)), e = (path.split('.').pop() || '').toLowerCase();
    if (!MIME[e]) return null;
    if (!imgs.has(path)) imgs.set(path, has(path) ? pics.push({ path, type: MIME[e] }) - 1 : null);
    return imgs.get(path);
  };
  /* a picture's bytes, as a Blob of its type (null: missing or damaged) */
  const picture = async n => { const p = pics[n]; if (!p) return null; try { const data = await z.read(p.path); return data ? new Blob([data], { type: p.type }) : null; } catch { return null; } };
  const xlink = el => el.getAttribute('xlink:href') || el.getAttributeNS('http://www.w3.org/1999/xlink', 'href');
  const sh = sheet({
    now: true,
    image: (el, from) => { const src = el.localName.toLowerCase() === 'img' ? el.getAttribute('src') || el.getAttribute('href') || xlink(el) : xlink(el) || el.getAttribute('href'); return src ? image(from, src) : null; },
    link: (el, from) => { const href = el.getAttribute('href') || el.getAttributeNS('http://www.w3.org/1999/xlink', 'href'); return href ? target(from, href) : null; },
  });
  let html = '', t0 = performance.now();
  for (let i = 0; i < spine.length; i++) {
    /* a long book read in pieces of about 40 ms: the window keeps answering (stored chapters are read without waiting) */
    if (performance.now() - t0 > 40) { await new Promise(r => setTimeout(r, 0)); t0 = performance.now(); }
    const it = spine[i]; let src = null; try { src = await text(it.href); } catch { src = null; } if (!src) continue;
    const doc = chapter(src);
    const body = doc.body || byLocal(doc, 'body')[0]; if (!body) continue;
    html += `<section class="bk-ch" id="c${i}">${await sh.walk(body, it.href, `c${i}`)}</section>`;
  }
  /* the table of contents: the book's own (EPUB 3 nav, or the EPUB 2 NCX), else the headings */
  const toc = [];
  const navItem = Object.values(items).find(it => /\bnav\b/.test(it.props));
  if (navItem) {
    const nav = xml(await text(navItem.href).catch(() => null), 'application/xhtml+xml');  /* a damaged one: the headings instead */
    const tocNav = byLocal(nav, 'nav').find(n => /toc/.test(n.getAttribute('epub:type') || n.getAttributeNS('http://www.idpf.org/2007/ops', 'type') || '')) || byLocal(nav, 'nav')[0];
    const lis = (ol, lv) => { for (const li of [...(ol ? ol.children : [])].filter(c => c.localName === 'li')) { const a = [...li.children].find(c => c.localName === 'a' || c.localName === 'span'); const href = a && a.getAttribute('href'); const t = href && target(navItem.href, href); if (a && t && t.id) toc.push({ id: t.id, lv, text: a.textContent.replace(/\s+/g, ' ').trim() }); lis([...li.children].find(c => c.localName === 'ol'), lv + 1); } };
    lis(tocNav && [...tocNav.children].find(c => c.localName === 'ol'), 1);
  }
  if (!toc.length) {
    const ncxItem = Object.values(items).find(it => /ncx/.test(it.type)), ncx = ncxItem && xml(await text(ncxItem.href).catch(() => null));
    const pts = (el, lv) => { for (const p of [...(el ? el.children : [])].filter(c => c.localName === 'navPoint')) { const label = byLocal(p, 'text')[0], content = byLocal(p, 'content')[0], t = content && target(ncxItem.href, content.getAttribute('src') || ''); if (label && t && t.id) toc.push({ id: t.id, lv, text: label.textContent.replace(/\s+/g, ' ').trim() }); pts(p, lv + 1); } };
    if (ncx) pts(byLocal(ncx, 'navMap')[0], 1);
  }
  return Object.assign(result({ title, author, html, toc, sh, urls, chapters: spine.length }), pics.length ? { picture } : {});
}

/* the preview's sample book: three short chapters written for StellarVisor */
function sample() {
  const ch = (t, ps) => `<?xml version="1.0" encoding="utf-8"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title>${t}</title></head><body><h1>${t}</h1>${ps.map(p => `<p>${p}</p>`).join('')}</body></html>`;
  const chapters = [
    ['El faro', ['En la punta del cabo había un faro que nadie recordaba haber visto apagado. Lo cuidaba Irene, que subía cada tarde los ciento doce escalones con una taza de té y un cuaderno.', 'En el cuaderno anotaba los barcos que pasaban, el color del mar y, a veces, una estrella que no estaba en los mapas.', 'Aquella noche la estrella volvió a aparecer, un poco más cerca del horizonte que la vez anterior.']],
    ['La estrella', ['Irene abrió la ventana de la linterna y el viento le trajo olor a sal y a lluvia lejana. La estrella parpadeaba al ritmo del faro, como si respondiera.', '—¿Me estás contestando? —preguntó en voz alta, y se rio de sí misma.', 'Apagó la luz un instante, la volvió a encender, y la estrella hizo lo mismo.']],
    ['La respuesta', ['Durante semanas se escribieron así: destellos largos y cortos, pausas, silencios. Irene llenó tres cuadernos con lo que creía entender.', 'Una mañana de niebla llegó al puerto un barco pequeño, sin nombre en el casco. Su capitana llevaba un cuaderno igual al suyo.', 'No hizo falta decir nada. Subieron juntas los ciento doce escalones, y esa noche el faro brilló más que nunca.']],
  ];
  const opf = `<?xml version="1.0" encoding="utf-8"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">stellarvisor-sample</dc:identifier><dc:title>Cuentos del faro</dc:title><dc:creator>StellarVisor</dc:creator><dc:language>es</dc:language></metadata><manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>${chapters.map((_, i) => `<item id="c${i}" href="c${i}.xhtml" media-type="application/xhtml+xml"/>`).join('')}</manifest><spine>${chapters.map((_, i) => `<itemref idref="c${i}"/>`).join('')}</spine></package>`;
  const nav = `<?xml version="1.0" encoding="utf-8"?><html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><body><nav epub:type="toc"><ol>${chapters.map(([t], i) => `<li><a href="c${i}.xhtml">${t}</a></li>`).join('')}</ol></nav></body></html>`;
  return R.zip.make([['mimetype', 'application/epub+zip'], ['META-INF/container.xml', '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>'],
    ['OEBPS/content.opf', opf], ['OEBPS/nav.xhtml', nav], ...chapters.map(([t, ps], i) => [`OEBPS/c${i}.xhtml`, ch(t, ps)])]);
}

R.epub = { open, sample, sheet, result, safeId, chapter, openTags, decode };
})();
