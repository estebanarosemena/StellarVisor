/* StellarVisor · web archives (.mht, .mhtml): a web page saved as one file by Edge, Chrome or Internet Explorer (or
   Word's "single file web page"). It is a MIME message, as an e-mail is: the page's HTML and each of its pictures,
   styles and scripts as parts, named by the address they came from (Content-Location) or an id (cid:). It is shown
   the way e-mails are (js/mail.js lends its MIME reader and its cleaner): the HTML rebuilt with a short list of
   harmless tags and no attributes of its own, so no script, style, frame or form survives; a picture comes from the
   archive itself (as a data: URL, so nothing is left to free), and one that would come from the internet is not
   fetched. The archive's other files are only counted. The reader is pure apart from the browser's HTML parser. */
'use strict';
(() => {
const R = window.R = window.R || {};
const t = (s, v) => R.t(s, v);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const ICON = n => (R.ic ? R.ic(n) : '');

/* a picture's bytes as base64: the browser's own when it has it, else the e-mail reader's byte text (spreading 8 KB at a
   time into String.fromCharCode took seconds for a big picture) */
const b64 = u => (u.toBase64 ? u.toBase64() : btoa(R.mail.mime.latin1(u)));
/* an address as the archive names it: no fragment, entities and %-escapes as the page wrote them */
const norm = u => { let s = String(u || '').trim().replace(/&amp;/g, '&').replace(/#.*$/, ''); try { s = decodeURI(s); } catch { /* keep it */ } return s; };
/* the page's own character set when its part doesn't name one: <meta charset> or http-equiv */
const metaCharset = bytes => { const head = new TextDecoder('latin1').decode(bytes.subarray(0, 4096)); const m = /<meta[^>]+charset\s*=\s*["']?\s*([\w-]+)/i.exec(head); return m ? m[1] : ''; };
const IMG = /^image\/(png|jpe?g|gif|webp|bmp|avif|svg\+xml|x-icon|vnd\.microsoft\.icon)$/;
const IMG_MAX = 16 * 1024 * 1024;  /* a picture larger than this stays out (a data: URL of it would weigh three times as much) */

function open(buf) {
  const M = R.mail && R.mail.mime;
  if (!M) throw new Error(t("Web archives can't be read without the e-mail reader."));
  const raw = M.latin1(new Uint8Array(buf));
  const { h } = M.split(raw);
  if (!h['content-type'] && !/^\s*</.test(raw)) throw new Error(t("It isn't a web archive (.mht): it has no MIME headers."));
  const all = M.parts(raw);
  const html = all.find(p => p.type === 'text/html') || all.find(p => /^(application\/xhtml\+xml|text\/plain)$/.test(p.type));
  if (!html) throw new Error(t('This web archive has no page in it.'));
  const base = (html.h['content-location'] || h['snapshot-content-location'] || h['content-location'] || '').trim();
  /* the archive's files by address and by id; a picture becomes a data: URL the first time the page asks for it */
  const byLoc = new Map(), byCid = new Map();
  for (const p of all) {
    if (p === html) continue;
    const loc = (p.h['content-location'] || '').trim();
    if (loc) { byLoc.set(norm(loc), p); try { byLoc.set(norm(new URL(loc, base || undefined).href), p); } catch { /* not an address */ } }
    if (p.cid) byCid.set(p.cid, p);
  }
  const urls = new Map();
  let shown = 0;
  const dataUrl = p => {
    if (!p || !IMG.test(p.type) || p.data.length > IMG_MAX || !p.data.length) return null;
    if (!urls.has(p)) { urls.set(p, `data:${p.type === 'image/jpg' ? 'image/jpeg' : p.type};base64,${b64(p.data)}`); shown++; }
    return urls.get(p);
  };
  const find = src => {
    /* already inside the page: kept only when it is a picture in base64 and nothing else */
    if (/^data:image\/(png|jpe?g|gif|webp|bmp|avif);base64,/i.test(src)) { const s = src.replace(/\s+/g, ''); return /^data:image\/[a-z]+;base64,[A-Za-z0-9+/]+=*$/i.test(s) ? s : null; }
    let p = byLoc.get(norm(src));
    if (!p && base) { try { p = byLoc.get(norm(new URL(src, base).href)); } catch { /* not an address */ } }
    return dataUrl(p);
  };
  const cid = id => { let p = byCid.get(id); if (!p) { try { p = byCid.get(decodeURIComponent(id)); } catch { /* not encoded */ } } return dataUrl(p); };
  const decoded = p => M.decodeText(p.data, p.charset || metaCharset(p.data) || 'utf-8');
  const text = decoded(html);
  let body, blocked = 0, title = '';
  /* a page made of frames (<frameset>, or one whose text is all in iframes): the archive keeps each frame's page as a
     part of its own, named by its address or a cid:; they are shown after one another, in the page's order (frames
     inside frames too, a few levels down; each page once) */
  const shownFrames = new Set([html]);
  const partOf = (src, from) => {
    src = String(src || '').trim();
    if (/^cid:/i.test(src)) { const id = src.slice(4); let p = byCid.get(id); if (!p) { try { p = byCid.get(decodeURIComponent(id)); } catch { /* not encoded */ } } return p || null; }
    let p = byLoc.get(norm(src));
    if (!p && from) { try { p = byLoc.get(norm(new URL(src, from).href)); } catch { /* not an address */ } }
    return p || null;
  };
  const framesOf = (src, from, iframes, depth) => {
    let out = '';
    for (const m of src.matchAll(/<(i?frame)\b[^>]*?\ssrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi)) {
      if (m[1].toLowerCase() === 'iframe' && !iframes) continue;
      const p = partOf(m[2] ?? m[3] ?? m[4], from);
      if (!p || p.type !== 'text/html' || shownFrames.has(p) || shownFrames.size > 32) continue;
      shownFrames.add(p);
      const ft = decoded(p), c = M.clean(ft, cid, find), at = (p.h['content-location'] || '').trim() || from;
      blocked += c.blocked; out += c.html;
      if (depth < 4) out += framesOf(ft, at, iframes, depth + 1);
    }
    return out;
  };
  if (html.type === 'text/plain') body = `<pre>${esc(text)}</pre>`;
  else {
    const c = M.clean(text, cid, find); body = c.html; blocked = c.blocked;
    const tm = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(text); if (tm) title = new DOMParser().parseFromString(tm[1], 'text/html').documentElement.textContent.trim();
    /* the frames of a frameset always; iframes only when the page has no text of its own (an article's iframes are
       mostly advertising and players) */
    if (/<i?frame\b/i.test(text)) {
      const empty = !/[\p{L}\p{N}]/u.test(body.replace(/<[^>]+>/g, ''));
      const fr = framesOf(text, base, empty, 0);
      if (fr) body = /<frameset\b/i.test(text) || empty ? fr : body + fr;
    }
  }
  /* headings get ids for the outline */
  const toc = []; let k = 0;
  body = body.replace(/<h([1-3])>([\s\S]*?)<\/h\1>/g, (all0, lv, inner) => { const id = `mh-${k++}`, txt = inner.replace(/<[^>]+>/g, '').replace(/&(amp|lt|gt|quot|#39);/g, m => ({ '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'" })[m]).trim(); if (txt) toc.push({ lv: +lv, text: txt.slice(0, 120), id }); return `<h${lv} id="${id}">${inner}</h${lv}>`; });
  const kinds = { img: 0, css: 0, js: 0, font: 0, frame: 0, other: 0 };
  for (const p of all) {
    if (shownFrames.has(p)) continue;  /* the page, and the frames shown with it */
    const ty = p.type;
    kinds[IMG.test(ty) ? 'img' : ty === 'text/css' ? 'css' : /javascript|ecmascript/.test(ty) ? 'js' : /^font\/|woff|opentype|truetype/.test(ty) ? 'font' : ty === 'text/html' ? 'frame' : 'other']++;
  }
  const date = h.date ? new Date(h.date) : null;
  const saver = M.words(h.from || '').replace(/^<|>$/g, '').replace(/^Saved by\s*/i, '');
  return {
    title: title || M.words(h.subject || '') || '', url: base, date: date && !isNaN(date) ? date : null, saver,
    html: body, blocked, shown, kinds, parts: all.length, toc,
    words: (body.replace(/<[^>]+>/g, ' ').match(/[\p{L}\p{N}]+/gu) || []).length,
  };
}

/* ---------- on the sheet: the page as a letter, its header above it ---------- */
function render(d, ctx) {
  const V = d.view, loc = R.i18n ? R.i18n.locale : 'en-US';
  const when = V.date ? V.date.toLocaleString(loc, { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
  const k = V.kinds, left = [k.js && (k.js === 1 ? t('{n} script', { n: 1 }) : t('{n} scripts', { n: k.js })), k.css && (k.css === 1 ? t('{n} style sheet', { n: 1 }) : t('{n} style sheets', { n: k.css })), k.frame && (k.frame === 1 ? t('{n} frame', { n: 1 }) : t('{n} frames', { n: k.frame }))].filter(Boolean);
  const link = /^https?:\/\//i.test(V.url) ? `<a href="${esc(V.url)}" target="_blank" rel="noopener">${esc(V.url)}</a>` : esc(V.url);
  ctx.body.className = 'pages';
  ctx.body.innerHTML = `<div class="pg md-body mail-pg mht-pg">
    <header class="ml-head"><h1 class="ml-subj">${esc(V.title || d.name.replace(/\.[^.]+$/, ''))}</h1>
      <dl class="ml-meta mh-meta">${[[t('Address'), V.url ? link : ''], [t('Saved'), esc(when)], [t('Saved by'), esc(V.saver)]].filter(([, v]) => v).map(([label, v]) => `<dt>${label}</dt><dd>${v}</dd>`).join('')}</dl>
      <p class="ml-blocked mh-note">${ICON('shield')}<span>${left.length ? t('Left out so nothing runs: {list}.', { list: left.join(', ') }) : t('Nothing on this page can run.')}${V.blocked ? ` ${V.blocked === 1 ? t("An image from the internet wasn't loaded.") : t("{n} images from the internet weren't loaded.", { n: V.blocked })}` : ''}</span></p>
    </header>
    <div class="ml-body mh-body">${V.html || `<p class="ml-empty">${t('This page has no text.')}</p>`}</div>
  </div>`;
  const n = x => (R.num ? R.num(x) : String(x));
  return {
    stats: [[n(V.words), t('words')], [n(V.shown), V.shown === 1 ? t('picture') : t('pictures')], (dd => [dd || '—', t('saved'), dd ? t('Saved on {date}', { date: dd }) : null])(V.date ? V.date.toLocaleDateString(loc, { day: 'numeric', month: 'short', year: 'numeric' }) : '')],
    toc: V.toc,
  };
}

/* ---------- the preview's sample: an article saved by Edge ---------- */
function sample() {
  const B = '----MultipartBoundary--StellarSample7f3a----';
  const pic = (w, h, a, b, label) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs><rect width="${w}" height="${h}" fill="url(#g)"/><circle cx="${w * .72}" cy="${h * .34}" r="${h * .12}" fill="#FFE8C2"/><path d="M0 ${h * .78} L${w * .3} ${h * .5} L${w * .52} ${h * .72} L${w * .7} ${h * .56} L${w} ${h * .8} V${h} H0Z" fill="#1B2A4A" opacity=".85"/><text x="24" y="${h - 22}" font-family="sans-serif" font-size="20" fill="#FFFFFF">${label}</text></svg>`;
  const qp = s => unescape(encodeURIComponent(s)).replace(/[=\u0080-ÿ]/g, c => `=${c.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0')}`).replace(/.{70}(?=.)/g, m => `${m}=\r\n`);
  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Night trains are back: a slow way across Europe</title>
<link rel="stylesheet" href="https://news.example.com/assets/site.css"><script src="https://news.example.com/assets/app.js"></script>
<script>fetch('https://tracker.example.com/hit?page=1')</script></head><body>
<nav><a href="https://news.example.com/">Home</a> · <a href="https://news.example.com/travel">Travel</a></nav>
<article><h1>Night trains are back: a slow way across Europe</h1>
<p><em>By Marta Gil · 28 November 2026</em></p>
<p><img src="https://news.example.com/img/cover.svg" alt="A train crossing the mountains at dusk" width="760" height="380"></p>
<p>For years the sleeper trains disappeared one by one. Now new lines connect Brussels with Prague, Vienna with Rome and Barcelona with Zurich, and travellers are discovering that <strong>going to sleep in one country and waking up in another</strong> is still one of the best ways to travel.</p>
<h2>What a ticket includes</h2>
<ul><li>A seat, a couchette in a compartment for four or six, or a private sleeper cabin</li><li>Breakfast in the cabin on most lines</li><li>Free changes up to a day before departure</li></ul>
<h2>How long it takes</h2>
<table><thead><tr><th>Route</th><th>Departs</th><th>Arrives</th></tr></thead><tbody><tr><td>Brussels – Prague</td><td>19:22</td><td>09:55</td></tr><tr><td>Vienna – Rome</td><td>19:27</td><td>10:20</td></tr><tr><td>Barcelona – Zurich</td><td>20:05</td><td>08:40</td></tr></tbody></table>
<p><img src="img/station.svg" alt="The night train at the platform"></p>
<h2>Tips for the first night</h2>
<blockquote><p>Bring earplugs and a light jacket: the carriages are quiet, but the stops in the middle of the night are not.</p></blockquote>
<p>Read more on <a href="https://news.example.com/travel/trains">our travel pages</a>.</p>
<img src="https://ads.example.net/pixel.gif" width="1" height="1"><img src="https://ads.example.net/banner.png" alt="Advertisement">
</article></body></html>`;
  const parts = [
    ['text/html', 'https://news.example.com/travel/night-trains', 'quoted-printable', qp(html)],
    ['image/svg+xml', 'https://news.example.com/img/cover.svg', 'base64', btoa(pic(760, 380, '#26305C', '#FF8D6E', 'Somewhere in the Alps'))],
    ['image/svg+xml', 'https://news.example.com/travel/img/station.svg', 'base64', btoa(pic(760, 300, '#0B1430', '#2F5A86', 'Platform 4, 19:22'))],
    ['text/css', 'https://news.example.com/assets/site.css', 'quoted-printable', 'body{font-family:Georgia,serif}'],
    ['application/javascript', 'https://news.example.com/assets/app.js', 'quoted-printable', "console.log('this never runs')"],
  ];
  const raw = ['From: <Saved by Blink>', 'Snapshot-Content-Location: https://news.example.com/travel/night-trains', 'Subject: Night trains are back: a slow way across Europe',
    'Date: Sat, 28 Nov 2026 21:14:05 +0100', 'MIME-Version: 1.0', `Content-Type: multipart/related;\r\n\ttype="text/html";\r\n\tboundary="${B}"`, '',
    ...parts.flatMap(([type, loc, enc, body]) => [`--${B}`, `Content-Type: ${type}${type === 'text/html' ? '; charset="utf-8"' : ''}`, `Content-Transfer-Encoding: ${enc}`, `Content-Location: ${loc}`, '', enc === 'base64' ? body.replace(/.{76}(?=.)/g, m => `${m}\r\n`) : body, '']),
    `--${B}--`, ''].join('\r\n');
  return new TextEncoder().encode(raw).buffer;
}

R.mht = { open, render, sample, norm };
})();
