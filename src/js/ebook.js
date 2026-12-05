/* StellarVisor · the other e-books, drawn on the Books viewer's sheet (js/epub.js) with its tags, its links and its
   table of contents (R.ebook). js/epub.js sends here what is not an EPUB:
   - Kindle books (.mobi, .azw, .azw3; MOBI 6 and KF8, and the files that carry both): read by foliate-js's mobi.js
     (vendor/foliate, MIT), loaded the first time one opens. A book locked by DRM is named as such, never guessed at;
     KFX and Topaz (Amazon's newer and older formats) are not read.
   - FictionBook (.fb2, and .fbz, a zipped one): its XML turned into the sheet's tags here, its pictures from the book
     itself (base64 <binary>), its notes at the end where its links lead. */
'use strict';
(() => {
const { t } = R;
const V = p => new URL(`vendor/${p}`, document.baseURI).href;
const u8 = b => ArrayBuffer.isView(b) ? new Uint8Array(b.buffer, b.byteOffset, b.byteLength) : new Uint8Array(b);
const ascii = (b, a, z) => String.fromCharCode(...b.subarray(a, Math.min(z, b.length)));
const damaged = () => new Error(t("The book is damaged or StellarVisor can't read its format."));
const drm = () => new Error(t("This book is protected by DRM, StellarVisor can't open it."));
/* the kind of picture from its first bytes (a Kindle book's resources carry no type) */
const imgType = b => b[0] === 0xFF && b[1] === 0xD8 ? 'image/jpeg' : b[0] === 0x89 && b[1] === 0x50 ? 'image/png' : b[0] === 0x47 && b[1] === 0x49 ? 'image/gif'
  : ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 12) === 'WEBP' ? 'image/webp' : b[0] === 0x42 && b[1] === 0x4D ? 'image/bmp' : /<svg[\s>]/i.test(ascii(b, 0, 300)) ? 'image/svg+xml' : null;

async function open(buf) {
  const b = u8(buf);
  if (b.length < 4) throw damaged();
  /* KFX: a container ("CONT"), or one wrapped in DRM; Topaz: "TPZ" */
  if (ascii(b, 0, 8) === '\xeaDRMION\xee') throw drm();
  if (ascii(b, 0, 4) === 'CONT' || ascii(b, 0, 3) === 'TPZ') throw new Error(t("This Kindle format (KFX or Topaz) can't be opened yet. MOBI and AZW3 books can."));
  if (b.length > 68 && ascii(b, 60, 68) === 'BOOKMOBI') return mobi(b);
  const head = new TextDecoder('latin1').decode(b.subarray(0, 2048));
  if (/<FictionBook[\s>]/.test(head)) return fb2(b);
  throw damaged();
}

/* ---------- Kindle: MOBI 6 and KF8 ---------- */
let mobiP = null;
const mobiLib = () => mobiP || (mobiP = import(V('foliate/mobi.js')).catch(e => { mobiP = null; throw e; }));
async function mobi(b) {
  /* the PalmDOC header (record 0) says whether the text is encrypted: 1 and 2 are Mobipocket's DRM */
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength), rec0 = b.length > 82 ? dv.getUint32(78) : 0;
  if (!rec0 || rec0 + 16 > b.length) throw damaged();
  if (dv.getUint16(rec0 + 12)) throw drm();
  const { MOBI } = await mobiLib();
  let book;
  try { book = await new MOBI({ unzlib: () => { throw new Error('font'); } }).open(new Blob([b])); } catch { throw damaged(); }
  const urls = [], imgs = new Map();
  try {
    /* a picture of the book by its resource number (0-based), as our own blob URL */
    const res = async i => {
      if (!(i >= 0)) return null;
      if (imgs.has(i)) return imgs.get(i);
      let url = null;
      try { const raw = new Uint8Array(await book.mobi.loadResource(i)), type = imgType(raw); if (type) { url = URL.createObjectURL(new Blob([raw], { type })); urls.push(url); } } catch { url = null; }
      imgs.set(i, url);
      return url;
    };
    /* the parts in reading order; a KF8 part that is not valid XHTML is read again as HTML */
    const docs = [];
    for (const [i, s] of book.sections.entries()) {
      if (!s.createDocument || s.linear === 'no') continue;
      let doc = null;
      try { doc = await s.createDocument(); } catch { doc = null; }
      if (doc && doc.getElementsByTagName('parsererror').length) {
        let url = null;
        try { url = await s.load(); doc = new DOMParser().parseFromString(await (await fetch(url)).text(), 'text/html'); } catch { doc = null; }
      }
      if (doc && (doc.body || doc.getElementsByTagName('body')[0])) docs.push({ i, doc });
    }
    if (!docs.length) throw damaged();
    /* links inside the book (filepos: in MOBI 6, kindle:pos: in KF8) point at an element of a part: it gets an id */
    const at = new Map(docs.map(d => [d.i, d]));
    let n = 0;
    const where = new Map();
    const resolve = async href => {
      if (where.has(href)) return where.get(href);
      let out = null;
      try {
        const r = await book.resolveHref(href), d = r && at.get(r.index);
        if (d) {
          let el = null; try { el = r.anchor(d.doc); } catch { el = null; }
          if (el && el.nodeType === 1) { if (!el.getAttribute('id')) el.setAttribute('id', `sv-${n++}`); out = `c${d.i}-${R.epub.safeId(el.getAttribute('id'))}`; }
          else out = `c${d.i}`;
        }
      } catch { out = null; }
      where.set(href, out);
      return out;
    };
    const hrefOf = a => a.getAttribute('filepos') ? `filepos:${a.getAttribute('filepos')}` : a.getAttribute('href') || '';
    const inside = h => /^(filepos:|kindle:pos:)/.test(h);
    for (const d of docs) for (const a of d.doc.querySelectorAll('a')) { const h = hrefOf(a); if (inside(h)) await resolve(h); }
    const sh = R.epub.sheet({
      image: el => {
        const rec = el.getAttribute('recindex');
        if (rec) return res(Number(rec) - 1);
        const src = el.getAttribute('src') || el.getAttribute('xlink:href') || el.getAttributeNS('http://www.w3.org/1999/xlink', 'href') || '';
        const m = /kindle:embed:(\w+)/.exec(src);
        if (m) return res(parseInt(m[1], 32) - 1);
        if (/^blob:/.test(src)) return fetch(src).then(r => r.blob()).then(bl => { const u = URL.createObjectURL(bl); urls.push(u); return u; }, () => null);
        return null;
      },
      link: el => {
        const h = hrefOf(el);
        if (/^(https?:|mailto:)/i.test(h)) return { ext: h };
        return inside(h) && where.get(h) ? { id: where.get(h) } : null;
      },
    });
    let html = '';
    for (const { i, doc } of docs) html += `<section class="bk-ch" id="c${i}">${await sh.walk(doc.body || doc.getElementsByTagName('body')[0], '', `c${i}`)}</section>`;
    const toc = [];
    const flat = async (items, lv) => { for (const it of items || []) { const id = it.href && inside(it.href) ? await resolve(it.href) : null; if (id) toc.push({ id, lv, text: String(it.label || '').replace(/\s+/g, ' ').trim() }); await flat(it.subitems, lv + 1); } };
    await flat(book.toc, 1);
    const md = book.metadata || {};
    const author = Array.isArray(md.author) ? md.author.filter(Boolean).join(', ') : md.author || '';
    return R.epub.result({ title: md.title || '', author, html, toc, sh, urls, chapters: docs.length });
  } catch { urls.forEach(u => URL.revokeObjectURL(u)); throw damaged(); }
  finally { try { book.destroy(); } catch { /* nothing to let go */ } }
}

/* ---------- FictionBook ---------- */
const FB_XLINK = 'http://www.w3.org/1999/xlink';
const kids = (el, name) => el ? [...el.children].filter(c => !name || c.localName === name) : [];
const kid = (el, name) => kids(el, name)[0] || null;
const txt = el => el ? el.textContent.replace(/\s+/g, ' ').trim() : '';
/* a named character HTML knows is written as its number; one nobody knows, and a "&" that starts none, as "&amp;" */
const XML_ENT = new Set(['amp', 'lt', 'gt', 'quot', 'apos']);
let entDoc = null;
const ENTS = new Map();
const htmlChar = name => {
  if (ENTS.has(name)) return ENTS.get(name);
  entDoc = entDoc || document.implementation.createHTMLDocument('');
  const d = entDoc.createElement('div'); d.innerHTML = `&${name};`; const s = d.textContent, c = s && s !== `&${name};` ? s : null;
  ENTS.set(name, c); return c;
};
const mendXml = s => s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').replace(/&(?:([A-Za-z][A-Za-z0-9]{0,31});|(#\d{1,7};|#x[0-9A-Fa-f]{1,6};))?/g, (m, name, num) => {
  if (num) return m;
  if (!name) return '&amp;';
  if (XML_ENT.has(name)) return m;
  const c = htmlChar(name);
  return c ? [...c].map(ch => `&#${ch.codePointAt(0)};`).join('') : `&amp;${name};`;
});
async function fb2(bytes) {
  const b = u8(bytes);
  /* the encoding its XML declaration names (windows-1251 is common), UTF-8 otherwise */
  const decl = /<\?xml[^>]*encoding=["']([\w-]+)["']/i.exec(new TextDecoder('latin1').decode(b.subarray(0, 200)));
  let src; try { src = new TextDecoder(decl ? decl[1] : 'utf-8').decode(b); } catch { src = new TextDecoder().decode(b); }
  let x = new DOMParser().parseFromString(src, 'application/xml');
  /* XML refuses some books made by converters: HTML's named characters (&nbsp; &mdash; &laquo;), a bare "&", or a
     control character. Read again with those mended (only then: a well-made book is read as it is) */
  if (x.getElementsByTagName('parsererror').length) x = new DOMParser().parseFromString(mendXml(src), 'application/xml');
  if (x.getElementsByTagName('parsererror').length || !x.documentElement || x.documentElement.localName !== 'FictionBook') throw damaged();
  const fb = x.documentElement, info = kid(kid(fb, 'description'), 'title-info');
  const title = txt(kid(info, 'book-title'));
  const author = kids(info, 'author').map(a => txt(kid(a, 'nickname')) && !txt(kid(a, 'last-name')) ? txt(kid(a, 'nickname')) : [txt(kid(a, 'first-name')), txt(kid(a, 'middle-name')), txt(kid(a, 'last-name'))].filter(Boolean).join(' ')).filter(Boolean).join(', ');
  /* its pictures: <binary id content-type>, decoded the first time a page shows them */
  const bins = new Map(kids(fb, 'binary').map(el => [el.getAttribute('id'), el]));
  const urls = [], imgs = new Map();
  const image = id => {
    if (imgs.has(id)) return imgs.get(id);
    const el = bins.get(id); let url = null;
    if (el) {
      try {
        const bin = atob(el.textContent.replace(/\s+/g, '')), data = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) data[i] = bin.charCodeAt(i);
        const type = imgType(data) || (/^image\/(png|jpeg|gif|webp)$/.test(el.getAttribute('content-type') || '') ? el.getAttribute('content-type') : null);
        if (type) { url = URL.createObjectURL(new Blob([data], { type })); urls.push(url); }
      } catch { url = null; }
    }
    imgs.set(id, url);
    return url;
  };
  const hrefOf = el => el.getAttributeNS(FB_XLINK, 'href') || el.getAttribute('l:href') || el.getAttribute('xlink:href') || el.getAttribute('href') || '';
  /* each <body> is a part of the sheet (the second is usually the notes): which part an id is in */
  const bodies = kids(fb, 'body'), partOf = new Map();
  bodies.forEach((bd, i) => { for (const el of bd.querySelectorAll('[id]')) if (!partOf.has(el.getAttribute('id'))) partOf.set(el.getAttribute('id'), `c${i}`); });
  /* FB2's tags turned into the ones the sheet keeps, in an HTML document of its own */
  const doc = document.implementation.createHTMLDocument('');
  const el = (tag, from) => { const e = doc.createElement(tag); const id = from && from.getAttribute('id'); if (id) e.setAttribute('id', id); return e; };
  const conv = (node, depth, into) => {
    for (const n of node.childNodes) {
      if (n.nodeType === 3) { into.appendChild(doc.createTextNode(n.nodeValue)); continue; }
      if (n.nodeType !== 1) continue;
      const tag = n.localName;
      let e = null;
      if (tag === 'section') { e = el('section', n); conv(n, depth + 1, e); }
      else if (tag === 'title') { e = el(`h${Math.min(depth, 4)}`, n); kids(n, 'p').forEach((p, i) => { if (i) { e.appendChild(doc.createTextNode(' ')); e.appendChild(doc.createElement('br')); } conv(p, depth, e); }); if (!kids(n, 'p').length) conv(n, depth, e); }
      else if (tag === 'subtitle') { e = el('p', n); const s = doc.createElement('strong'); conv(n, depth, s); e.appendChild(s); }
      else if (tag === 'p' || tag === 'text-author' || tag === 'date') { e = el('p', n); if (tag === 'p') conv(n, depth, e); else { const i = doc.createElement('em'); conv(n, depth, i); e.appendChild(i); } }
      else if (tag === 'empty-line') e = doc.createElement('br');
      else if (tag === 'epigraph' || tag === 'cite' || tag === 'annotation' || tag === 'poem') { e = el('blockquote', n); conv(n, depth, e); }
      else if (tag === 'stanza') { e = el('p', n); kids(n, 'v').forEach((v, i) => { if (i) e.appendChild(doc.createElement('br')); conv(v, depth, e); }); }
      else if (tag === 'emphasis') { e = el('em', n); conv(n, depth, e); }
      else if (tag === 'strikethrough') { e = el('s', n); conv(n, depth, e); }
      else if (/^(strong|sub|sup|code|table|tr|td|th)$/.test(tag)) { e = el(tag, n); conv(n, depth, e); if (/^t[dh]$/.test(tag) && n.getAttribute('colspan')) e.setAttribute('colspan', n.getAttribute('colspan')); }
      else if (tag === 'image') { e = el('img', n); e.setAttribute('data-fb', hrefOf(n).replace(/^#/, '')); e.setAttribute('alt', n.getAttribute('alt') || ''); if (node.localName === 'section' || node.localName === 'body') { const f = doc.createElement('figure'); f.appendChild(e); e = f; } }
      else if (tag === 'a') { e = el('a', n); e.setAttribute('data-fb', hrefOf(n)); conv(n, depth, e); }
      else { e = el('span', n); conv(n, depth, e); }
      into.appendChild(e);
    }
  };
  const sh = R.epub.sheet({
    image: e => { const id = e.getAttribute('data-fb'); return id ? image(id) : null; },
    link: e => {
      const h = e.getAttribute('data-fb') || '';
      if (/^(https?:|mailto:)/i.test(h)) return { ext: h };
      const id = h.startsWith('#') ? h.slice(1) : '', c = id && partOf.get(id);
      return c ? { id: `${c}-${R.epub.safeId(id)}` } : null;
    },
  });
  let html = '';
  /* the cover first, as the book shows it */
  const cover = kid(kid(info, 'coverpage'), 'image');
  if (cover) { const url = image(hrefOf(cover).replace(/^#/, '')); if (url) html += `<figure class="bk-cover"><img src="${url}" alt="" draggable="false"></figure>`; }
  for (const [i, bd] of bodies.entries()) {
    const wrap = doc.createElement('div'); conv(bd, 1, wrap);
    html += `<section class="bk-ch" id="c${i}">${await sh.walk(wrap, '', `c${i}`)}</section>`;
  }
  if (!html) throw damaged();
  return R.epub.result({ title, author, html, toc: [], sh, urls, chapters: Math.max(1, kids(bodies[0], 'section').length) });
}

R.ebook = { open, fb2 };
})();
