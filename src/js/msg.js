/* StellarVisor · Outlook messages (.msg, and .oft templates) and Apple Mail's .emlx, in the e-mail viewer (js/mail.js).
   A .msg is a compound file (js/cfb.js) of MAPI properties: the subject, the sender, the recipients, the body as HTML,
   as compressed RTF (which often carries the HTML inside it) or as plain text, the dates, and each attachment in a
   storage of its own (a message attached to the message is turned into an .eml, so it opens in the viewer too). The
   result has the shape R.mail.open gives, so the viewer shows it the same way: the HTML cleaned by the mail reader's
   own cleaner (no script, style, form or picture from the internet), pictures of its own by their content id.
   R.mail.open is wrapped: a compound file is read as a .msg, an .emlx loses its byte count and Apple's list, and
   everything else is an .eml as before. Bounded: attached messages 4 deep, a compressed body of 64 MB at most. */
'use strict';
(() => {
const R = window.R = window.R || {};
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const MAX_RTF = 64 * 1048576;

/* ---------- compressed RTF (MS-OXRTFCP: "LZFu", or "MELA" when it isn't compressed) ---------- */
const PRE = '{\\rtf1\\ansi\\mac\\deff0\\deftab720{\\fonttbl;}{\\f0\\fnil \\froman \\fswiss \\fmodern \\fscript \\fdecor MS Sans SerifSymbolArialTimes New RomanCourier{\\colortbl\\red0\\green0\\blue0\r\n\\par \\pard\\plain\\f0\\fs20\\b\\i\\u\\tab\\tx';
function lzfu(b) {
  if (!b || b.length < 16) return null;
  /* the size the header gives, never more than the data could make: a control byte and 8 references of 2 bytes give
     8 × 17 bytes at most, so 8 times the input (a lying header would otherwise take 64 MB for a few bytes) */
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength), raw = Math.min(dv.getUint32(4, true), MAX_RTF, (b.length - 16) * 8), type = dv.getUint32(8, true);
  if (type === 0x414C454D) return b.subarray(16, 16 + raw);   /* MELA: stored as it is */
  if (type !== 0x75465A4C) return null;
  const dict = new Uint8Array(4096); for (let i = 0; i < PRE.length; i++) dict[i] = PRE.charCodeAt(i);
  let wp = PRE.length; const out = new Uint8Array(raw); let o = 0, p = 16;
  while (p < b.length && o < raw) {
    const ctl = b[p++];
    for (let bit = 0; bit < 8 && p < b.length && o < raw; bit++) {
      if (!(ctl & (1 << bit))) { const c = b[p++]; out[o++] = c; dict[wp] = c; wp = (wp + 1) & 4095; continue; }
      if (p + 1 >= b.length) { p = b.length; break; }
      const ref = (b[p] << 8) | b[p + 1]; p += 2;
      const off = ref >> 4, len = (ref & 15) + 2;
      if (off === wp) return out.subarray(0, o);
      for (let k = 0; k < len && o < raw; k++) { const c = dict[(off + k) & 4095]; out[o++] = c; dict[wp] = c; wp = (wp + 1) & 4095; }
    }
  }
  return out.subarray(0, o);
}
/* the HTML a "fromhtml" RTF carries: the text of its \*\htmltag groups and what is outside \htmlrtf blocks */
function deHtml(b) {
  const n = b.length; let p = 0, out = '', skipDepth = -1, htmlrtf = false, depth = 0, ucSkip = 0, cp = 1252, star = false;
  const tagDepth = []; const bytes = [];
  let dec = new TextDecoder('windows-1252');
  const flush = () => { if (bytes.length) { out += dec.decode(new Uint8Array(bytes)); bytes.length = 0; } };
  const inTag = () => tagDepth.length > 0;
  while (p < n) {
    const ch = b[p];
    if (ch === 0x7B) { depth++; p++; continue; }
    if (ch === 0x7D) { if (tagDepth.length && tagDepth[tagDepth.length - 1] === depth) tagDepth.pop(); if (skipDepth === depth) skipDepth = -1; depth--; p++; continue; }
    if (ch === 0x5C) {
      const c1 = b[p + 1];
      if (c1 === 0x27) { const v = parseInt(String.fromCharCode(b[p + 2], b[p + 3]), 16); p += 4; if (ucSkip) { ucSkip--; continue; } if (skipDepth < 0 && (inTag() || !htmlrtf) && !isNaN(v)) bytes.push(v); continue; }
      if (!((c1 >= 0x41 && c1 <= 0x5A) || (c1 >= 0x61 && c1 <= 0x7A))) {
        p += 2;
        if (c1 === 0x2A) { star = true; continue; }   /* \*: a destination, kept only if it is \htmltag */
        if (skipDepth < 0 && (inTag() || !htmlrtf)) { flush(); if (c1 === 0x7B || c1 === 0x7D || c1 === 0x5C) out += String.fromCharCode(c1); else if (c1 === 0x7E) out += ' '; }
        continue;
      }
      let q = p + 1; while (q < n && ((b[q] >= 0x41 && b[q] <= 0x5A) || (b[q] >= 0x61 && b[q] <= 0x7A)) && q - p < 34) q++;
      const word = String.fromCharCode(...b.subarray(p + 1, q));
      let r = q; if (b[r] === 0x2D) r++; const ds = r; while (r < n && b[r] >= 0x30 && b[r] <= 0x39 && r - ds < 10) r++;
      const num = r > ds ? +String.fromCharCode(...b.subarray(q, r)) : null;
      p = r; if (b[p] === 0x20) p++;
      if (word === 'htmltag' || word === 'mhtmltag') { star = false; flush(); tagDepth.push(depth); continue; }
      if (star) { star = false; if (skipDepth < 0) skipDepth = depth; continue; }
      if (word === 'htmlrtf') { flush(); htmlrtf = num !== 0; continue; }
      if (word === 'ansicpg' && num) { cp = num; try { dec = new TextDecoder(`windows-${cp}`); } catch { /* keep */ } continue; }
      if (skipDepth >= 0) continue;
      if (/^(fonttbl|colortbl|stylesheet|pntext|listtext|info|generator|bkmkstart|bkmkend)$/.test(word)) { skipDepth = depth; continue; }
      if (word === 'u' && num != null) { if (inTag() || !htmlrtf) { flush(); out += String.fromCharCode(num < 0 ? num + 65536 : num); } ucSkip = 1; continue; }
      if (!(inTag() || !htmlrtf)) continue;
      if (word === 'par' || word === 'line') { flush(); out += '\n'; } else if (word === 'tab') { flush(); out += '\t'; }
      continue;
    }
    if (ch === 0x0D || ch === 0x0A) { p++; continue; }
    if (ucSkip) { ucSkip--; p++; continue; }
    if (skipDepth < 0 && (inTag() || !htmlrtf)) bytes.push(ch);
    p++;
  }
  flush();
  void cp;
  return out;
}

/* ---------- the properties of one object (the message, a recipient, an attachment) ---------- */
const FT_EPOCH = 11644473600000;
function propsOf(C, dir, headLen) {
  const P = new Map();
  const base = dir ? `${dir}/` : '';
  /* variable-size values: one stream each */
  for (const e of C.children(dir)) {
    const m = /^__substg1\.0_([0-9A-Fa-f]{4})([0-9A-Fa-f]{4})$/.exec(e.name); if (!m) continue;
    const id = parseInt(m[1], 16), type = parseInt(m[2], 16);
    if (e.dir) { P.set(id, { type, dir: e.path }); continue; }
    P.set(id, { type, data: () => C.read(e) });
  }
  /* fixed-size values: in the properties stream, 16 bytes each */
  const ps = C.read(`${base}__properties_version1.0`);
  if (ps) {
    const dv = new DataView(ps.buffer, ps.byteOffset, ps.byteLength);
    for (let o = headLen; o + 16 <= ps.length; o += 16) {
      const type = dv.getUint16(o, true), id = dv.getUint16(o + 2, true);
      if (P.has(id)) continue;
      if (type === 0x0003) P.set(id, { type, v: dv.getInt32(o + 8, true) });
      else if (type === 0x000B) P.set(id, { type, v: !!dv.getUint16(o + 8, true) });
      else if (type === 0x0040) { const lo = dv.getUint32(o + 8, true), hi = dv.getUint32(o + 12, true), ms = (hi * 4294967296 + lo) / 1e4 - FT_EPOCH; P.set(id, { type, v: isFinite(ms) && ms > 0 ? new Date(ms) : null }); }
    }
  }
  return P;
}
function strOf(P, id, dec) {
  const p = P.get(id); if (!p || !p.data) return '';
  const d = p.data(); if (!d) return '';
  if (p.type === 0x001F) { let s = ''; for (let i = 0; i + 1 < d.length; i += 2) s += String.fromCharCode(d[i] | (d[i + 1] << 8)); return s.replace(/\u0000+$/, ''); }
  if (p.type === 0x001E) return dec.decode(d).replace(/\u0000+$/, '');
  return '';
}
const binOf = (P, id) => { const p = P.get(id); return p && p.data ? p.data() : null; };
const CPS = { 1250: 'windows-1250', 1251: 'windows-1251', 1252: 'windows-1252', 1253: 'windows-1253', 1254: 'windows-1254', 1255: 'windows-1255', 1256: 'windows-1256', 1257: 'windows-1257', 1258: 'windows-1258', 932: 'shift_jis', 936: 'gbk', 949: 'euc-kr', 950: 'big5', 874: 'windows-874', 20127: 'utf-8', 28591: 'iso-8859-1', 28592: 'iso-8859-2', 28605: 'iso-8859-15', 65001: 'utf-8', 50220: 'iso-2022-jp', 51932: 'euc-jp', 20866: 'koi8-r' };
const decFor = cp => { try { return new TextDecoder(CPS[cp] || 'windows-1252'); } catch { return new TextDecoder('windows-1252'); } };

/* ---------- a message, from its storage ---------- */
function readMessage(C, dir, depth) {
  const P = propsOf(C, dir, dir ? 24 : 32);
  const cpid = (P.get(0x3FDE) || {}).v || (P.get(0x3FFD) || {}).v || 1252, dec = decFor(cpid);
  const s = id => strOf(P, id, dec);
  const headers = s(0x007D);
  const hdr = name => { const m = new RegExp(`^${name}:[ \\t]*(.*(?:\\r?\\n[ \\t].*)*)`, 'im').exec(headers); return m ? m[1].replace(/\r?\n[ \t]+/g, ' ').trim() : ''; };
  const words = R.mail.mime.words;
  const senderMail = s(0x5D01) || s(0x0C1F) || s(0x0065);
  const senderName = s(0x0C1A) || s(0x0042);
  const from = senderName && senderMail && !senderMail.includes('/O=') ? `${senderName} <${senderMail}>` : senderName || (senderMail && !senderMail.startsWith('/') ? senderMail : '') || words(hdr('From'));
  /* the recipients: by kind (to, cc), with their address */
  const to = [], cc = [];
  for (const e of C.children(dir)) {
    if (!e.dir || !/^__recip_version1\.0_/i.test(e.name)) continue;
    const RP = propsOf(C, e.path, 8), rs = id => strOf(RP, id, dec);
    const name = rs(0x3001), mail = rs(0x39FE) || rs(0x3003), kind = (RP.get(0x0C15) || {}).v || 1;
    const who = name && mail && name !== mail && !mail.startsWith('/') ? `${name} <${mail}>` : name || mail;
    if (who) (kind === 2 ? cc : kind === 1 ? to : []).push(who);
    if (to.length + cc.length > 2000) break;
  }
  const date = (P.get(0x0039) || {}).v || (P.get(0x0E06) || {}).v || (() => { const d = hdr('Date'); const x = d ? new Date(d) : null; return x && !isNaN(x) ? x : null; })() || (P.get(0x3007) || {}).v || null;
  /* attachments */
  const files = [];
  for (const e of C.children(dir)) {
    if (!e.dir || !/^__attach_version1\.0_/i.test(e.name)) continue;
    const AP = propsOf(C, e.path, 8), as = id => strOf(AP, id, dec);
    const method = (AP.get(0x3705) || {}).v || 1, hidden = !!(AP.get(0x7FFE) || {}).v;
    const name = as(0x3707) || as(0x3704) || as(0x3001), mime = (as(0x370E) || '').toLowerCase(), cid = as(0x3712).replace(/[<>]/g, '');
    const data = AP.get(0x3701);
    if (method === 5 && data && data.dir && depth < 4) {
      /* a message inside the message: written as an .eml the viewer can open */
      const inner = readMessage(C, data.dir, depth + 1);
      files.push({ name: `${safe(inner.subject || name || R.t('Attached message'))}.eml`, type: 'message/rfc822', data: toEml(inner), cid: '', hidden: false });
      continue;
    }
    const bytes = data && data.data ? data.data() : null;
    if (!bytes) continue;
    files.push({ name: safe(name) || R.t('attachment-{n}', { n: files.length + 1 }), type: mime || 'application/octet-stream', data: bytes, cid, hidden });
  }
  /* the body: HTML, else the HTML inside the RTF, else the RTF itself, else the text */
  let html = '', htmlSrc = '', textSrc = s(0x1000);
  const hp = P.get(0x1013);
  if (hp && hp.data) { const d = hp.data(); if (d) htmlSrc = hp.type === 0x001F ? strOf(P, 0x1013, dec) : decodeHtml(d, cpid); }
  let rtfHtml = null;
  if (!htmlSrc) {
    const rtf = lzfu(binOf(P, 0x1009));
    if (rtf && rtf.length) {
      const head = new TextDecoder('latin1').decode(rtf.subarray(0, 1024));
      if (/\\fromhtml1/.test(head)) htmlSrc = deHtml(rtf);
      else if (!textSrc || /\\fromtext/.test(head) === false) {
        /* in an attached message the RTF's pictures become parts of its .eml, found by their content id (a blob address
           would be refused there as a picture from elsewhere, and never let go) */
        const pic = depth ? (data, type) => { const cid = `rtf-${files.length}@sv`; files.push({ name: `image-${files.length + 1}.${type === 'image/png' ? 'png' : 'jpg'}`, type, data, cid, hidden: true }); return `cid:${cid}`; } : undefined;
        try { rtfHtml = R.odt ? R.odt.rtfToHtml(rtf, pic) : null; } catch { rtfHtml = null; }
      }
    }
  }
  return { subject: s(0x0037) || words(hdr('Subject')), from, to: to.join(', ') || s(0x0E04), cc: cc.join(', ') || s(0x0E03), date, htmlSrc, textSrc, rtfHtml, files, headers };
}
const decodeHtml = (d, cpid) => { const head = new TextDecoder('latin1').decode(d.subarray(0, 2048)), m = /charset\s*=\s*["']?([\w-]+)/i.exec(head); try { return new TextDecoder(m ? m[1].toLowerCase() : CPS[cpid] || 'utf-8').decode(d); } catch { return new TextDecoder('windows-1252').decode(d); } };
const safe = n => String(n || '').split(/[\\/]/).pop().replace(/[\u0000-\u001f‪-‮⁦-⁩‎‏<>:"|?*]/g, '').replace(/[. ]+$/, '').replace(/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i, '_$1$2').slice(0, 180);
/* an attached message as a small .eml: its headers, its body (HTML or text) and its own attachments */
function toEml(m) {
  const enc = s => /[^\x20-\x7e]/.test(s) ? `=?utf-8?B?${b64(new TextEncoder().encode(s))}?=` : s;
  const B = `sv-${Math.random().toString(36).slice(2)}`;
  const lines = [`From: ${enc(m.from || '')}`, `To: ${enc(m.to || '')}`, ...(m.cc ? [`Cc: ${enc(m.cc)}`] : []), `Subject: ${enc(m.subject || '')}`, ...(m.date ? [`Date: ${m.date.toUTCString()}`] : []), 'MIME-Version: 1.0', `Content-Type: multipart/mixed; boundary="${B}"`, ''];
  const body = m.htmlSrc ? ['text/html', m.htmlSrc] : m.rtfHtml ? ['text/html', m.rtfHtml.html] : ['text/plain', m.textSrc || ''];
  lines.push(`--${B}`, `Content-Type: ${body[0]}; charset=utf-8`, 'Content-Transfer-Encoding: base64', '', wrap(b64(new TextEncoder().encode(body[1]))));
  /* the type and the content id come from the file: kept to their own characters, so neither can end its header line */
  for (const f of m.files) {
    const type = /^[\w.+-]+\/[\w.+-]+$/.test(f.type) ? f.type : 'application/octet-stream', cid = String(f.cid || '').replace(/[^\x21-\x7e]|[<>]/g, '');
    lines.push(`--${B}`, `Content-Type: ${type}; name="${f.name.replace(/"/g, '')}"`, `Content-Disposition: ${cid ? 'inline' : 'attachment'}; filename="${f.name.replace(/"/g, '')}"`, ...(cid ? [`Content-ID: <${cid}>`] : []), 'Content-Transfer-Encoding: base64', '', wrap(b64(f.data)));
  }
  lines.push(`--${B}--`, '');
  return new TextEncoder().encode(lines.join('\r\n'));
}
const b64 = u => { let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(s); };
const wrap = s => s.replace(/.{76}/g, '$&\r\n');

/* ---------- the viewer's shape ---------- */
function open(buf) {
  const C = R.cfb.open(buf instanceof Uint8Array ? buf : new Uint8Array(buf));
  if (!C.find('__properties_version1.0') && !C.children('').some(e => /^__substg1\.0_/i.test(e.name))) throw new Error('not_msg');
  const m = readMessage(C, '', 0), urls = [];
  const byCid = new Map(m.files.filter(f => f.cid).map(f => [f.cid, f]));
  const usedCid = new Set(), cidBlob = new Map();
  const cidUrl = id => { let f = byCid.get(id); if (!f) { try { f = byCid.get(decodeURIComponent(id)); } catch { /* as it is */ } } if (!f) return null; const type = /^image\//.test(f.type) ? f.type : sniffImg(f.data); if (!type) return null; usedCid.add(f); if (!cidBlob.has(f)) { const u = URL.createObjectURL(new Blob([f.data], { type })); urls.push(u); cidBlob.set(f, u); } return cidBlob.get(f); };
  let html = '', blocked = 0;
  if (m.htmlSrc) { const c = R.mail.mime.clean(m.htmlSrc, cidUrl); html = c.html; blocked = c.blocked; }
  else if (m.rtfHtml) { html = m.rtfHtml.html; urls.push(...m.rtfHtml.urls); }
  else if (m.textSrc) html = plain(m.textSrc);
  /* the attachments a reader sees: not the pictures shown inside the text, nor the hidden ones */
  const files = m.files.filter(f => !usedCid.has(f) && !(f.hidden && f.cid)).map(f => ({ name: f.name, type: f.type, data: f.data }));
  return { subject: m.subject || R.t('(No subject)'), from: m.from, to: m.to, cc: m.cc, date: m.date, html, blocked, files, urls, words: (html.replace(/<[^>]+>/g, ' ').match(/[\p{L}\p{N}]+/gu) || []).length };
}
const sniffImg = b => b && b.length > 4 ? (b[0] === 0x89 && b[1] === 0x50 ? 'image/png' : b[0] === 0xFF && b[1] === 0xD8 ? 'image/jpeg' : b[0] === 0x47 && b[1] === 0x49 ? 'image/gif' : b[0] === 0x42 && b[1] === 0x4D ? 'image/bmp' : null) : null;
/* plain text as the mail reader writes it: paragraphs, links that can be clicked, quoted lines as a quote */
function plain(text) {
  const link = s => { let out = '', at = 0; for (const m of s.matchAll(/\bhttps?:\/\/[^\s<>"']+[^\s<>"'.,;:)]/g)) { out += `${esc(s.slice(at, m.index))}<a href="${esc(m[0])}" target="_blank" rel="noopener">${esc(m[0])}</a>`; at = m.index + m[0].length; } return out + esc(s.slice(at)); };
  return text.replace(/\r\n?/g, '\n').split(/\n{2,}/).map(p => /^>/.test(p) ? `<blockquote><p>${p.split('\n').map(l => link(l.replace(/^>\s?/, ''))).join('<br>')}</p></blockquote>` : `<p>${p.split('\n').map(link).join('<br>')}</p>`).join('');
}

/* ---------- R.mail.open: a .msg, an .emlx, or an .eml ---------- */
function wrapMail() {
  if (!R.mail || R.mail.open.msgAware) return;
  const eml = R.mail.open;
  const opened = buf => {
    const b = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
    /* (a compound file that is no message, or a damaged one, is said in a sentence, not by the reader's code) */
    if (R.cfb && R.cfb.isCfb(b)) { try { return open(b); } catch (e) { if (e && (/^(bad_cfb|not_cfb|not_msg)$/.test(e.message) || e.name === 'RangeError')) throw new Error(R.t("This Outlook message can't be read (it may be damaged).")); throw e; } }
    /* Apple Mail's .emlx: the message's length on the first line, then the message, then a property list */
    const m = /^(\d{1,12})[ \t]*\r?\n/.exec(new TextDecoder('latin1').decode(b.subarray(0, 16)));
    if (m) { const start = m[0].length, len = Math.min(+m[1], b.length - start); return eml(b.slice(start, start + len).buffer); }
    return eml(buf);
  };
  opened.msgAware = true;
  R.mail.open = opened;
  /* the preview's sample: an Outlook message for a .msg, the e-mail viewer's own otherwise */
  const emlSample = R.mail.sample;
  R.mail.sample = name => /\.(msg|oft)$/i.test(name || '') ? sample() : emlSample();
}
wrapMail();

/* the preview's and the tests' sample: a small Outlook message written as a compound file */
function sample() {
  const u16 = s => { const b = new Uint8Array(s.length * 2 + 2); for (let i = 0; i < s.length; i++) { b[i * 2] = s.charCodeAt(i) & 255; b[i * 2 + 1] = s.charCodeAt(i) >> 8; } return b; };
  const props = (head, list) => { const b = new Uint8Array(head + list.length * 16), dv = new DataView(b.buffer); list.forEach(([type, id, lo, hi], k) => { const o = head + k * 16; dv.setUint16(o, type, true); dv.setUint16(o + 2, id, true); dv.setUint32(o + 4, 6, true); dv.setUint32(o + 8, lo >>> 0, true); dv.setUint32(o + 12, hi >>> 0, true); }); return b; };
  const ft = ms => { const v = (ms + FT_EPOCH) * 1e4; return [v % 4294967296, Math.floor(v / 4294967296)]; };
  const [lo, hi] = ft(Date.UTC(2026, 10, 30, 8, 45));
  const html = '<html><body><p>Hi team,</p><p>Here are the <b>notes from Monday</b>. The new release goes out on <b>Thursday</b>; the checklist is attached.</p><ul><li>Translations: done</li><li>Installer: signed</li><li>Store listing: in review</li></ul><p><img src="cid:chart@sv"></p><p>Thanks,<br>Marta</p><img src="https://tracker.example.com/open.gif" width="1" height="1"></body></html>';
  const png = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='), c => c.charCodeAt(0));
  const list = [
    ['__substg1.0_0037001F', u16('Release notes for Thursday')], ['__substg1.0_0C1A001F', u16('Marta Gil')], ['__substg1.0_5D01001F', u16('marta@example.com')],
    ['__substg1.0_0E04001F', u16('Team')], ['__substg1.0_10130102', new TextEncoder().encode(html)], ['__substg1.0_1000001F', u16('Hi team, here are the notes from Monday.')],
    ['__properties_version1.0', props(32, [[0x0040, 0x0039, lo, hi], [0x0003, 0x3FDE, 65001, 0]])],
    ['__recip_version1.0_#00000000/__substg1.0_3001001F', u16('Luis Pardo')], ['__recip_version1.0_#00000000/__substg1.0_39FE001F', u16('luis@example.com')], ['__recip_version1.0_#00000000/__properties_version1.0', props(8, [[0x0003, 0x0C15, 1, 0]])],
    ['__recip_version1.0_#00000001/__substg1.0_3001001F', u16('Ana Ruiz')], ['__recip_version1.0_#00000001/__substg1.0_39FE001F', u16('ana@example.com')], ['__recip_version1.0_#00000001/__properties_version1.0', props(8, [[0x0003, 0x0C15, 2, 0]])],
    ['__attach_version1.0_#00000000/__substg1.0_3707001F', u16('Release checklist.md')], ['__attach_version1.0_#00000000/__substg1.0_37010102', new TextEncoder().encode('# Release checklist\n\n- [x] Translations\n- [x] Installer signed\n- [ ] Store listing\n')], ['__attach_version1.0_#00000000/__properties_version1.0', props(8, [[0x0003, 0x3705, 1, 0]])],
    ['__attach_version1.0_#00000001/__substg1.0_3707001F', u16('chart.png')], ['__attach_version1.0_#00000001/__substg1.0_37010102', png], ['__attach_version1.0_#00000001/__substg1.0_3712001F', u16('chart@sv')], ['__attach_version1.0_#00000001/__substg1.0_370E001F', u16('image/png')],
  ];
  return R.cfb.make(list).buffer;
}

R.msg = { open, lzfu, deHtml, sample, toEml, wrapMail };
})();
