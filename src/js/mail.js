/* StellarVisor · saved e-mails (.eml).
   An .eml is the message as it travelled: headers, then a body that may be split into MIME parts (text, HTML,
   pictures shown inside it, attachments), each in base64 or quoted-printable, in its own character set. The HTML
   body is rebuilt with a short list of harmless tags and no attributes of its own: no styles, scripts, forms or
   tracking pixels; pictures from the internet are not fetched (they would tell the sender you opened it). */
(() => {
const R = window.R = window.R || {};
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
/* the bytes as a text of the same length, a character per byte (the MIME reader works on that). Spreading them into
   String.fromCharCode, 8 KB at a time, took 12 s for a 34 MB message. The browser's own decoders do it: Windows-1252
   is that but for 27 bytes from 0x80 to 0x9F, put back after (a message is mostly ASCII: its attachments are base64);
   with many of those bytes, each byte widened to 16 bits and read as UTF-16 */
const W1252 = '€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ';
const C1 = new Map([...W1252].map((c, i) => [c, String.fromCharCode([0x80, 0x82, 0x83, 0x84, 0x85, 0x86, 0x87, 0x88, 0x89, 0x8A, 0x8B, 0x8C, 0x8E, 0x91, 0x92, 0x93, 0x94, 0x95, 0x96, 0x97, 0x98, 0x99, 0x9A, 0x9B, 0x9C, 0x9E, 0x9F][i])]));
const C1_RE = new RegExp(`[${W1252}]`, 'g');
const latin1 = b => {
  let c1 = 0; for (let i = 0; i < b.length; i++) if ((b[i] & 0xE0) === 0x80) c1++;
  if (c1 < 8192) return new TextDecoder('windows-1252').decode(b).replace(C1_RE, c => C1.get(c));
  const d = new TextDecoder('utf-16le'), w = new Uint16Array(Math.min(b.length, 1 << 20)); let s = '';
  for (let i = 0; i < b.length; i += w.length) { const n = Math.min(w.length, b.length - i); w.set(b.subarray(i, i + n)); s += d.decode(w.subarray(0, n)); }
  return s;
};
const bytesOf = s => { const u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i) & 255; return u; };
/* no character set named, or US-ASCII (which can't hold an accent) over 8-bit text: UTF-8 when it is that, otherwise
   Windows-1252, what old mailers on Windows wrote (it came out with a question mark in a diamond for each accent) */
const decodeText = (bytes, cs) => {
  if (!cs || /^\s*(us-ascii|ascii)\s*$/i.test(cs)) { try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { return new TextDecoder('windows-1252').decode(bytes); } }
  return decodeNamed(bytes, cs);
};
const decodeNamed = (bytes, cs) => { try { return new TextDecoder((cs || 'utf-8').trim().toLowerCase().replace(/^(us-ascii|ascii)$/, 'utf-8')).decode(bytes); } catch { return new TextDecoder().decode(bytes); } };
/* base64 as mailers write it, in lines (the browser's decoders skip the line breaks themselves); anything else in it
   (a stray character a relay put there) taken out only when the plain reading fails */
const B64JUNK = /[^A-Za-z0-9+/=]/g;
const b64 = s => {
  if (Uint8Array.fromBase64) { try { return Uint8Array.fromBase64(s, { lastChunkHandling: 'loose' }); } catch { try { return Uint8Array.fromBase64(s.replace(B64JUNK, ''), { lastChunkHandling: 'loose' }); } catch { /* the older way below */ } } }
  try { return bytesOf(atob(s)); } catch { try { return bytesOf(atob(s.replace(B64JUNK, ''))); } catch { return new Uint8Array(0); } }
};
const qp = (s, header) => bytesOf((header ? s.replace(/_/g, ' ') : s).replace(/=\r?\n/g, '').replace(/=([0-9A-Fa-f]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16))));

/* =?utf-8?B?...?= and =?iso-8859-1?Q?...?= in headers */
/* a header written as raw UTF-8 (read here byte by byte) is read again as UTF-8 */
const raw8 = s => { if (!/[\u0080-ÿ]/.test(s)) return s; try { return new TextDecoder('utf-8', { fatal: true }).decode(bytesOf(s)); } catch { return s; } };
/* encoded words side by side in the same character set are one text: their bytes are joined before they are read (a
   mailer may cut a long subject in the middle of a character, and each half alone reads as "\ufffd") */
const ENC_WORD = /=\?([^?]+)\?([BbQq])\?([^?]*)\?=/g;
const words = s => raw8(String(s || '')).replace(/\?=\s+=\?/g, '?==?').replace(/(?:=\?[^?]+\?[BbQq]\?[^?]*\?=)+/g, run => {
  let out = '', cs = null, bytes = [];
  const flush = () => { if (!bytes.length) return; const all = new Uint8Array(bytes.reduce((n, b) => n + b.length, 0)); let at = 0; for (const b of bytes) { all.set(b, at); at += b.length; } out += decodeText(all, cs); bytes = []; };
  for (const [, c, enc, t] of run.matchAll(ENC_WORD)) {
    const set = c.replace(/\*.*/, '').toLowerCase();
    if (set !== cs) { flush(); cs = set; }
    bytes.push(/b/i.test(enc) ? b64(t) : qp(t, true));
  }
  flush();
  return out;
});

/* headers (a header can go on over several lines) and the body, of a whole message or of one part */
function split(raw) {
  const m = /\r?\n\r?\n/.exec(raw), head = m ? raw.slice(0, m.index) : raw, body = m ? raw.slice(m.index + m[0].length) : '';
  const h = Object.create(null);  /* header names come from the message: "constructor" or "__proto__" are just headers */
  for (const line of head.replace(/\r?\n[ \t]+/g, ' ').split(/\r?\n/)) { const i = line.indexOf(':'); if (i > 0) { const k = line.slice(0, i).trim().toLowerCase(); if (!(k in h)) h[k] = line.slice(i + 1).trim(); } }
  return { h, body };
}
/* a parameter of a header (name="a.pdf", name*=utf-8''%C3%B1.pdf); a long one may come in numbered pieces (RFC 2231:
   name*0*=utf-8''%C3%B1; name*1*=.pdf), joined in their order and read in the character set the first one names */
const param = (v, name) => {
  v = v || '';
  const pieces = [...v.matchAll(new RegExp(`(?:^|;)\\s*${name}\\*(\\d{1,3})(\\*?)=\\s*(?:"([^"]*)"|([^;\\s]*))`, 'gi'))].map(m => ({ n: +m[1], ext: !!m[2], t: m[3] ?? m[4] ?? '' })).sort((a, b) => a.n - b.n);
  if (pieces.length) {
    let cs = 'utf-8', raw = '';
    pieces.forEach((p, i) => {
      let t = p.t;
      if (p.ext) { const m = i === 0 && /^([^']*)'[^']*'(.*)$/.exec(t); if (m) { cs = m[1] || cs; t = m[2]; } t = t.replace(/%([0-9A-Fa-f]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16))); }
      raw += t;
    });
    return pieces[0].ext ? decodeText(bytesOf(raw), cs) : words(raw);
  }
  /* name*=iso-8859-1''r%E9sum%E9.txt: the %-escapes are bytes in the character set it names (not always UTF-8) */
  const m = new RegExp(`(?:^|;)\\s*${name}(\\*?)=\\s*(?:"([^"]*)"|([^;\\s]*))`, 'i').exec(v); if (!m) return ''; const t = m[2] ?? m[3] ?? '';
  const ext = m[1] && /^([^']*)'[^']*'(.*)$/.exec(t);
  return ext ? decodeText(bytesOf(ext[2].replace(/%([0-9A-Fa-f]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)))), ext[1] || 'utf-8') : words(t);
};

/* every leaf part of the message, in order */
function parts(raw, out = [], depth = 0) {
  const { h, body } = split(raw), ct = h['content-type'] || 'text/plain', type = ct.split(';')[0].trim().toLowerCase();
  if (type.startsWith('multipart/') && depth < 12) {
    const b = param(ct, 'boundary');
    if (b) {
      /* the parts between the boundaries; the preamble before the first and the epilogue after the closing one (--b--)
         are not parts */
      const re = new RegExp(`^--${b.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(--)?[ \\t]*\\r?$`, 'gm'), pieces = [];
      let from = -1;
      for (const m of body.matchAll(re)) { if (from >= 0) pieces.push(body.slice(from, m.index)); if (m[1]) { from = -1; break; } from = m.index + m[0].length; }
      if (from >= 0) pieces.push(body.slice(from));  /* no closing boundary: the rest is the last part */
      const each = pieces.map(p => p.replace(/^\r?\n/, '')).filter(q => q.trim());
      if (type === 'multipart/alternative') {
        /* versions of the same text (plain, HTML, an Outlook invitation's calendar): the last one with HTML is the one
           shown, or else the last plain one; the others are marked as versions not shown (alt). Only those: a part
           of its own beside the body (a mailing list's footer in text after an HTML message) is shown too */
        const vers = each.map(q => parts(q, [], depth + 1));
        const rank = v => (v.some(x => x.type === 'text/html' && !x.attach) ? 2 : v.some(x => x.type === 'text/plain' && !x.attach) ? 1 : 0);
        let best = 0, top = -1; vers.forEach((v, i) => { const r = rank(v); if (r >= top) { top = r; best = i; } });
        vers.forEach((v, i) => { for (const x of v) { if (i !== best) x.alt = true; out.push(x); } });
        return out;
      }
      for (const q of each) parts(q, out, depth + 1);
      return out;
    }
  }
  if (type === 'message/rfc822' && depth < 12) { const e = (h['content-transfer-encoding'] || '').toLowerCase(); out.push({ type, h, data: e === 'base64' ? b64(body) : e === 'quoted-printable' ? qp(body) : bytesOf(body), name: `${R.t('Attached message')}.eml`, attach: true }); return out; }
  const enc = (h['content-transfer-encoding'] || '').toLowerCase();
  const data = enc === 'base64' ? b64(body) : enc === 'quoted-printable' ? qp(body) : bytesOf(body);
  const disp = h['content-disposition'] || '';
  out.push({ type, h, data, charset: param(ct, 'charset'), name: param(disp, 'filename') || param(ct, 'name'), cid: (h['content-id'] || '').replace(/[<>]/g, ''), attach: /^attachment/i.test(disp), inline: /^inline/i.test(disp),
    flowed: /^flowed$/i.test(param(ct, 'format')), delsp: /^yes$/i.test(param(ct, 'delsp')) });
  return out;
}

const KEEP = new Set(['p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'em', 'i', 'strong', 'b', 'u', 's', 'sub', 'sup', 'br', 'hr', 'blockquote', 'ul', 'ol', 'li', 'pre', 'code', 'table', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td', 'small', 'mark', 'q', 'cite']);
const DROP = new Set(['script', 'style', 'head', 'title', 'meta', 'link', 'iframe', 'object', 'embed', 'form', 'input', 'button', 'select', 'textarea', 'template', 'svg', 'math', 'noscript', 'audio', 'video', 'canvas', 'map', 'area']);
const BLOCKY = /<(p|h\d|ul|ol|blockquote|table|pre|hr|div)\b/;

/* loc (web archives, js/mht.js): a picture's address -> the archive's own copy of it (a data: URL), or null */
function clean(html, cidUrl, loc) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  let blocked = 0;
  const walk = node => {
    let out = '';
    for (const n of node.childNodes) {
      if (n.nodeType === 3) { out += esc(n.nodeValue); continue; }
      if (n.nodeType !== 1) continue;
      const tag = n.localName;
      if (DROP.has(tag)) continue;
      if (tag === 'img') {
        const src = n.getAttribute('src') || (loc && n.getAttribute('data-src')) || '', alt = n.getAttribute('alt') || '';
        const w = +n.getAttribute('width') || 0, h = +n.getAttribute('height') || 0;
        /* the address is escaped too: a data: URL a page wrote itself may hold a quote */
        if (/^cid:/i.test(src)) { const u = cidUrl(src.slice(4)); if (u) { out += `<img src="${esc(u)}" alt="${esc(alt)}" draggable="false">`; continue; } }
        if (loc && src) { const u = loc(src); if (u) { out += `<img src="${esc(u)}" alt="${esc(alt)}" draggable="false">`; continue; } }
        /* a tracking pixel (one side of 1 or 2) goes without a word; any other picture leaves its place */
        if (/^https?:/i.test(src)) { if (!(w && w <= 2) && !(h && h <= 2)) { blocked++; out += `<span class="img-off" title="${esc(src)}"><span>${esc(alt || R.t('Image from the internet'))}</span></span>`; } continue; }
        continue;
      }
      if (tag === 'a') {
        const href = n.getAttribute('href') || '', inner = walk(n);
        out += /^(https?:|mailto:)/i.test(href) ? `<a href="${esc(href)}" target="_blank" rel="noopener">${inner}</a>` : inner;
        continue;
      }
      if (KEEP.has(tag)) {
        if (tag === 'br' || tag === 'hr') { out += `<${tag}>`; continue; }
        const span = (tag === 'td' || tag === 'th') && +n.getAttribute('colspan') > 1 ? ` colspan="${Math.min(63, +n.getAttribute('colspan') | 0)}"` : '';
        out += `<${tag}${span}>${walk(n)}</${tag}>`;
        continue;
      }
      const inner = walk(n);
      out += tag === 'div' || tag === 'center' || tag === 'section' || tag === 'article' ? (BLOCKY.test(inner) ? inner : inner.trim() ? `<p>${inner}</p>` : '') : inner;
    }
    return out;
  };
  return { html: walk(doc.body || doc), blocked };
}
/* format=flowed (RFC 3676, what Thunderbird and others send): a line that ends in a space goes on in the next one with
   the same quote depth (delsp=yes: without that space); a space at a line's start was put there for the mailer and
   goes; "-- " (the signature's line) is not cut. Each paragraph comes out on one line, quoted ones after their ">" */
function unflow(text, delsp) {
  const out = []; let cur = null, depth = 0;
  const end = () => { if (cur !== null) out.push(depth ? `${'>'.repeat(depth)} ${cur}` : cur); cur = null; };
  for (const raw of text.replace(/\r\n?/g, '\n').split('\n')) {
    const q = /^>+/.exec(raw), d = q ? q[0].length : 0;
    let l = raw.slice(d); if (l[0] === ' ') l = l.slice(1);
    if (cur !== null && d !== depth) end();
    const soft = l.endsWith(' ') && l !== '-- ';
    if (soft && delsp) l = l.slice(0, -1);
    cur = cur === null ? l : cur + l; depth = d;
    if (!soft) end();
  }
  end();
  return out.join('\n');
}
/* plain text: paragraphs, links that can be clicked, quoted lines as a quote */
function plain(text, flowed, delsp) {
  /* the addresses found in the text as it is, then each piece escaped: "<https://…>" keeps its link whole */
  const link = s => { let out = '', at = 0; for (const m of s.matchAll(/\bhttps?:\/\/[^\s<>"']+[^\s<>"'.,;:)]/g)) { out += `${esc(s.slice(at, m.index))}<a href="${esc(m[0])}" target="_blank" rel="noopener">${esc(m[0])}</a>`; at = m.index + m[0].length; } return out + esc(s.slice(at)); };
  if (flowed) text = unflow(text, delsp);
  return text.replace(/\r\n?/g, '\n').split(/\n{2,}/).filter(p => p.trim()).map(p => /^>/.test(p) ? `<blockquote><p>${p.split('\n').map(l => link(l.replace(/^>\s?/, ''))).join('<br>')}</p></blockquote>` : `<p>${p.split('\n').map(link).join('<br>')}</p>`).join('');
}

const safeName = n => String(n || '').split(/[\\/]/).pop().replace(/[\u0000-\u001f\u202a-\u202e\u2066-\u2069\u200e\u200f<>:"|?*]/g, '').replace(/[. ]+$/, '').replace(/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i, '_$1$2').slice(0, 180);
function open(buf) {
  const raw = latin1(new Uint8Array(buf));
  const { h } = split(raw), all = parts(raw), urls = [];
  const blob = p => { const u = URL.createObjectURL(new Blob([p.data], { type: p.type })); urls.push(u); return u; };
  const byCid = new Map(all.filter(p => p.cid).map(p => [p.cid, p]));
  const usedCid = new Set();
  /* a picture shown several times (a logo in the header and the footer) is one object URL */
  const cidBlob = new Map();
  const cidUrl = id => { let p = byCid.get(id); if (!p) { try { p = byCid.get(decodeURIComponent(id)); } catch { /* not encoded */ } } if (!p || !/^image\//.test(p.type)) return null; usedCid.add(p); if (!cidBlob.has(p)) cidBlob.set(p, blob(p)); return cidBlob.get(p); };
  /* the body: each text part in its order, of the versions of it the one shown (see parts) */
  const text = p => /^text\/(plain|html)$/.test(p.type) && !p.attach && !p.name;
  let bodies = all.filter(p => text(p) && !p.alt);
  let blocked = 0;
  const said = new Map();
  const html = new Map(bodies.map(p => {
    const s = decodeText(p.data, p.charset); said.set(p, s);
    if (p.type === 'text/plain') return [p, plain(s, p.flowed, p.delsp)];
    const c = clean(s, cidUrl); blocked += c.blocked; return [p, c.html];
  }));
  /* a plain copy of the HTML sent beside it (in multipart/mixed, not as its alternative) is shown once: a text part
     whose words are the HTML's words (addresses left out: the HTML keeps them in its links) goes, like an alt */
  if (bodies.some(p => p.type === 'text/html') && bodies.some(p => p.type === 'text/plain')) {
    const key = s => (s.replace(/\bhttps?:\/\/\S+|\bmailto:\S+/gi, ' ').match(/[\p{L}\p{N}]+/gu) || []).join(' ').toLowerCase();
    const seen = new Set(bodies.filter(p => p.type === 'text/html').map(p => key(html.get(p).replace(/<span class="img-off"[^>]*><span>[^<]*<\/span><\/span>/g, ' ').replace(/<[^>]+>/g, ' ').replace(/&(?:amp|lt|gt|quot|#39);/g, ' '))));
    seen.delete('');
    const twice = bodies.filter(p => p.type === 'text/plain' && seen.has(key(said.get(p))));
    for (const p of twice) html.delete(p);
    if (twice.length) bodies = bodies.filter(p => html.has(p));
  }
  said.clear();
  /* a picture sent "inline" between two pieces of the text (Apple Mail puts one where it was dropped in the message)
     is shown there; one the HTML shows by its cid already isn't shown twice */
  const first = all.indexOf(bodies[0]), last = all.indexOf(bodies[bodies.length - 1]), placed = new Set();
  let body = '';
  all.forEach((p, i) => {
    if (html.has(p)) body += html.get(p);
    else if (i > first && i < last && p.inline && !p.alt && /^image\//.test(p.type) && !usedCid.has(p) && p.data.length) { placed.add(p); body += `<p><img src="${esc(blob(p))}" alt="${esc(p.name || '')}" draggable="false"></p>`; }
  });
  const files = all.filter(p => !html.has(p) && !(p.alt && text(p)) && !usedCid.has(p) && !placed.has(p) && (p.attach || p.name || !/^text\/(plain|html)$/.test(p.type)))
    .map((p, i) => ({ name: safeName(p.name) || `${R.t('attachment-{n}', { n: i + 1 })}.${(p.type.split('/')[1] || 'bin').replace(/[^\w]/g, '')}`, type: p.type, data: p.data }));
  const date = h.date ? new Date(h.date) : null;
  return {
    subject: words(h.subject) || R.t('(No subject)'), from: words(h.from), to: words(h.to), cc: words(h.cc), date: date && !isNaN(date) ? date : null,
    html: body, blocked, files, urls,
    words: (body.replace(/<[^>]+>/g, ' ').match(/[\p{L}\p{N}]+/gu) || []).length,
  };
}

/* the preview's sample message */
function sample() {
  const boundary = 'sr-sample-1', img = btoa('<svg xmlns="http://www.w3.org/2000/svg" width="480" height="120"><rect width="480" height="120" rx="14" fill="#1B2A4A"/><text x="32" y="74" font-family="sans-serif" font-size="34" fill="#FF7A66">Factura 0042</text></svg>');
  const html = '<html><body><p>Hola,</p><p>Te enviamos la <b>factura 0042</b> del mes de noviembre. El importe es de <b>128,40 €</b> y se cargará el día 5.</p><p><img src="cid:logo@sr"></p><ul><li>Plan: Estándar</li><li>Periodo: 1 al 30 de noviembre</li></ul><p>Puedes ver tu cuenta en <a href="https://example.com/cuenta">example.com/cuenta</a>.</p><p>Un saludo,<br>El equipo de facturación</p><img src="https://example.com/pixel.gif" width="1" height="1"></body></html>';
  const csv = 'Concepto;Importe\nPlan Estándar;106,12\nIVA (21 %);22,28\nTotal;128,40\n';
  const raw = [
    'From: =?utf-8?Q?Facturaci=C3=B3n?= <facturas@example.com>', 'To: Tú <tu@example.com>', 'Subject: =?utf-8?B?' + btoa(unescape(encodeURIComponent('Tu factura de noviembre'))) + '?=',
    'Date: Fri, 27 Nov 2026 09:30:00 +0100', 'MIME-Version: 1.0', `Content-Type: multipart/mixed; boundary="${boundary}"`, '',
    `--${boundary}`, 'Content-Type: multipart/related; boundary="rel"', '', '--rel', 'Content-Type: text/html; charset=utf-8', 'Content-Transfer-Encoding: base64', '', btoa(unescape(encodeURIComponent(html))),
    '--rel', 'Content-Type: image/svg+xml', 'Content-ID: <logo@sr>', 'Content-Transfer-Encoding: base64', '', img, '--rel--',
    `--${boundary}`, 'Content-Type: text/csv; charset=utf-8; name="detalle.csv"', 'Content-Disposition: attachment; filename="detalle.csv"', 'Content-Transfer-Encoding: base64', '', btoa(unescape(encodeURIComponent(csv))),
    `--${boundary}--`, ''].join('\r\n');
  return new TextEncoder().encode(raw).buffer;
}

R.mail = { open, sample };
/* the MIME reader and the cleaner, lent to web archives (js/mht.js) */
R.mail.mime = { split, parts, clean, decodeText, words, latin1, param };
})();
