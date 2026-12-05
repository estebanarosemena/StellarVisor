/* StellarVisor · contacts (.vcf, vCard 2.1, 3.0 and 4.0).
   A reader of its own: folded lines joined (a space or tab at the start of a line, or a quoted-printable line ending
   in =), groups (item1.TEL with its item1.X-ABLabel), parameters old and new (;WORK;VOICE or ;TYPE=work,voice),
   quoted-printable and base64 values in their CHARSET, escaped text (\n \, \;). Each contact becomes a card with its
   photo (an embedded one; a photo on the internet is not fetched) or its initials; a card opens its details. All of
   them can be saved as CSV, split into one .vcf per contact in a folder you pick (a ZIP in the preview), and each one
   shown as a QR code (js/qr.js) a phone can scan. The parser is pure (tools/test.mjs). */
'use strict';
(() => {
const R = window.R = window.R || {};
const t = (s, v) => R.t(s, v);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/* ---------- lines ---------- */
const QP_LINE = /^[^:]*;(?:ENCODING=)?QUOTED-PRINTABLE[;:]/i;
/* a logical line is kept as its pieces and joined once at its end: testing the line joined so far at each piece (a
   photo is thousands of them) copied it again every time, and a 6 MB file of photos took over half a minute. Whether it
   is quoted-printable is known from its start, up to its first ":" */
function unfold(text) {
  const out = [];
  let parts = null, head = '', qpl = false;
  const add = s => {
    parts.push(s);
    if (head === null) return;
    const c = s.indexOf(':');
    head += c < 0 ? s : s.slice(0, c + 1);
    qpl = QP_LINE.test(head);
    if (c >= 0 || head.length > 8192) head = null;
  };
  /* the last piece with text ends in "=": a quoted-printable soft break */
  const soft = () => { for (let k = parts.length - 1; k >= 0; k--) if (parts[k]) return parts[k].endsWith('=') ? k : -1; return -1; };
  for (const l of String(text).replace(/^\uFEFF/, '').split(/\r\n|\r|\n/)) {
    const k = parts && qpl ? soft() : -1;
    if (k >= 0) { parts[k] = parts[k].slice(0, -1); add(l.replace(/^[ \t]/, '')); }
    else if (parts && /^[ \t]/.test(l)) add(l.slice(1));
    else { if (parts) out.push(parts.join('')); parts = []; head = ''; qpl = false; add(l); }
  }
  if (parts) out.push(parts.join(''));
  return out;
}
/* group.NAME;params:value; a parameter without "=" (vCard 2.1's ;WORK;VOICE) is a TYPE */
function line(l) {
  const m = /^(?:([A-Za-z0-9-]+)\.)?([A-Za-z0-9-]+)/.exec(l); if (!m) return null;
  const p = { group: (m[1] || '').toLowerCase(), name: m[2].toUpperCase(), params: {}, types: [] };
  let i = m[0].length;
  while (l[i] === ';') {
    i++; let k = '';
    while (i < l.length && !'=;:'.includes(l[i])) k += l[i++];
    k = k.trim().toUpperCase();
    if (l[i] !== '=') { if (k) p.types.push(k.toLowerCase()); continue; }
    i++; const vals = [];
    for (;;) {
      let v = '';
      if (l[i] === '"') { const e = l.indexOf('"', i + 1); v = l.slice(i + 1, e < 0 ? l.length : e); i = e < 0 ? l.length : e + 1; }
      else while (i < l.length && l[i] !== ';' && l[i] !== ':' && l[i] !== ',') v += l[i++];
      vals.push(v); if (l[i] === ',') { i++; continue; } break;
    }
    if (k === 'TYPE') p.types.push(...vals.flatMap(v => v.split(',')).map(v => v.trim().toLowerCase()).filter(Boolean));
    else p.params[k] = vals.join(',');
  }
  p.value = l[i] === ':' ? l.slice(i + 1) : '';
  return p;
}
const bytesOf = s => { const u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i) & 255; return u; };
const decodeIn = (bytes, cs) => { try { return new TextDecoder((cs || 'utf-8').trim().toLowerCase()).decode(bytes); } catch { return new TextDecoder().decode(bytes); } };
/* quoted-printable in its charset: the text is first taken back to bytes (it was read as UTF-8; =XX are bytes) */
const qp = (s, cs) => { const raw = unescape(encodeURIComponent(s)); return decodeIn(bytesOf(raw.replace(/=\r?\n/g, '').replace(/=([0-9A-Fa-f]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)))), cs); };
/* the value split at unescaped ; (N, ADR, ORG), each piece unescaped */
const unesc = s => String(s).replace(/\\([nN]|[,;:\\])/g, (_, c) => (c === 'n' || c === 'N' ? '\n' : c));
const parts = s => { const out = []; let cur = ''; for (let i = 0; i < s.length; i++) { if (s[i] === '\\' && i + 1 < s.length) { cur += s[i] + s[i + 1]; i++; } else if (s[i] === ';') { out.push(cur); cur = ''; } else cur += s[i]; } out.push(cur); return out.map(unesc); };
function valueOf(p) {
  const enc = (p.params.ENCODING || (p.types.includes('quoted-printable') ? 'QUOTED-PRINTABLE' : '')).toUpperCase();
  if (enc === 'QUOTED-PRINTABLE') return qp(p.value, p.params.CHARSET);
  return p.value;
}

/* ---------- contacts ---------- */
const LABEL = { cell: 'Mobile', mobile: 'Mobile', iphone: 'Mobile', home: 'Home', work: 'Work', fax: 'Fax', pager: 'Pager', main: 'Main', other: 'Other', internet: '', pref: '', voice: '', x400: '', text: '', msg: '', video: '' };
const label = (p, labels) => {
  if (p.group && labels[p.group]) return labels[p.group];
  const kinds = p.types.map(x => x.replace(/^x-/, '')).filter(x => LABEL[x] !== '').map(x => LABEL[x] || x);
  const fax = kinds.includes('Fax'), first = kinds.find(k => k !== 'Fax');
  return fax ? (first ? `${first} fax` : 'Fax') : first || '';
};
/* "_$!<Mobile>!$_" (Apple's own labels) -> "Mobile"; its fax numbers' as the ones vCard's types give ("Home fax") */
const AB = { HomeFAX: 'Home fax', WorkFAX: 'Work fax', OtherFAX: 'Fax' };
const abLabel = s => s.replace(/^_\$!<(.*)>!\$_$/, (m, k) => AB[k] || k);
function photoOf(p) {
  const v = p.value.trim(), enc = (p.params.ENCODING || '').toUpperCase();
  let type = (p.types.find(x => /^(image\/)?(jpe?g|png|gif|webp|bmp|svg(\+xml)?)$/.test(x)) || (p.params.MEDIATYPE || '') || 'jpeg').replace(/^image\//, '').replace(/^jpg$/, 'jpeg').replace(/^svg$/, 'svg+xml');
  if (!/^(jpeg|png|gif|webp|bmp|svg\+xml)$/.test(type)) type = 'jpeg';
  /* a data: address with a picture (an SVG in an <img> runs nothing) */
  if (/^data:image\/(png|jpe?g|gif|webp|bmp|svg\+xml);base64,/i.test(v)) { const [head, b] = v.split(','); return `${head.toLowerCase()},${b.replace(/[^A-Za-z0-9+/=]/g, '')}`; }
  if (enc === 'B' || enc === 'BASE64' || p.types.includes('base64')) { const b = v.replace(/[^A-Za-z0-9+/=]/g, ''); return b ? `data:image/${type};base64,${b}` : null; }
  return null;
}
const remote = p => /^https?:/i.test(p.value.trim());
function parse(text) {
  const all = [], lines = unfold(text);
  let cur = null;
  for (const l of lines) {
    if (/^BEGIN:VCARD\s*$/i.test(l)) { cur = { raw: [l], props: [] }; continue; }
    if (!cur) continue;
    cur.raw.push(l);
    if (/^END:VCARD\s*$/i.test(l)) { all.push(contact(cur)); cur = null; continue; }
    const p = line(l); if (p) cur.props.push(p);
  }
  return { contacts: all, version: all.length ? all[0].version : '' };
}
function contact(c) {
  const P = c.props, labels = {};
  for (const p of P) if (p.name === 'X-ABLABEL' && p.group) labels[p.group] = abLabel(valueOf(p));
  const one = n => P.find(p => p.name === n), txt = n => { const p = one(n); return p ? unesc(valueOf(p)).trim() : ''; };
  const n = one('N') ? parts(valueOf(one('N'))).map(x => x.trim()) : [];
  const org = one('ORG') ? parts(valueOf(one('ORG'))).map(x => x.trim()).filter(Boolean) : [];
  const fn = txt('FN') || [n[3], n[1], n[2], n[0], n[4]].filter(Boolean).join(' ');
  /* a date as written; an iPhone writes one without a year as the year 1604 and says so (X-APPLE-OMIT-YEAR=1604):
     it is read as vCard 4 writes it, "--04-12", not as a birthday four centuries ago */
  const dateTxt = p => { if (!p) return ''; const v = unesc(valueOf(p)).trim(), y = String(p.params['X-APPLE-OMIT-YEAR'] || '').trim(); return /^\d{4}$/.test(y) && v.startsWith(y) ? `--${v.slice(4).replace(/^-/, '')}` : v; };
  /* an iPhone keeps an anniversary as a date with Apple's label for it */
  const abDate = () => P.find(p => p.name === 'X-ABDATE' && p.group && /^anniversary$/i.test(labels[p.group] || '')) || null;
  const list = name => P.filter(p => p.name === name);
  const ph = list('PHOTO'), photo = ph.map(photoOf).find(Boolean) || null;
  const o = {
    version: txt('VERSION'), fn, n, nick: txt('NICKNAME'), org: org.join(' · '), title: txt('TITLE') || txt('ROLE'),
    tels: list('TEL').map(p => ({ v: unesc(valueOf(p)).replace(/^tel:/i, '').trim(), label: label(p, labels) })).filter(x => x.v),
    emails: list('EMAIL').map(p => ({ v: unesc(valueOf(p)).trim(), label: label(p, labels) })).filter(x => x.v),
    adrs: list('ADR').map(p => ({ parts: parts(valueOf(p)).map(x => x.trim()), label: label(p, labels) })).filter(x => x.parts.some(Boolean)),
    urls: list('URL').map(p => unesc(valueOf(p)).trim()).filter(Boolean),
    bday: dateTxt(one('BDAY')), anniversary: dateTxt(one('ANNIVERSARY') || one('X-ANNIVERSARY') || abDate()), note: txt('NOTE'), cats: txt('CATEGORIES'),
    photo, photoRemote: !photo && ph.some(remote), raw: c.raw.join('\r\n') + '\r\n',
  };
  o.name = o.fn || o.org || (o.emails[0] && o.emails[0].v) || (o.tels[0] && o.tels[0].v) || '';
  /* sorted and shown by the name without its prefix ("Dr. Elena Novak": E, EN) */
  o.key = n[3] && o.name.startsWith(n[3]) ? o.name.slice(n[3].length).trim() : o.name;
  return o;
}
/* an address on its lines: street, then postcode and town, region, country (vCard's order is PO box; extended; street;
   locality; region; postcode; country) */
const adrLines = a => { const [box, ext, street, city, region, code, country] = a.parts; return [[box, ext, street].filter(Boolean).join(', '), [code, city].filter(Boolean).join(' '), region, country].filter(Boolean); };
/* 1985-04-12, 19850412, --0412 (no year), 1985-04-12T... -> { y, m, d } */
const dateOf = s => { const m = /^(?:(\d{4})|--)-?(\d{2})-?(\d{2})/.exec(String(s || '').trim()); return m ? { y: m[1] ? +m[1] : null, m: +m[2], d: +m[3] } : null; };
const initials = s => { const w = String(s || '').replace(/[^\p{L}\p{N}\s]/gu, ' ').trim().split(/\s+/).filter(Boolean); if (!w.length) return '?'; if (/[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/.test(w[0])) return w[0][0]; return (w[0][0] + (w.length > 1 ? w[w.length - 1][0] : '')).toUpperCase(); };
const hue = s => { let h = 0; for (const ch of String(s)) h = (h * 31 + ch.codePointAt(0)) >>> 0; return h % 6; };
/* a vCard 3.0 small enough for a QR code (no photo): name, organization, title, phones, e-mails, a web, an address */
function qrCard(c, full = true) {
  const e = s => String(s).replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/[,;]/g, m => `\\${m}`);
  const L = ['BEGIN:VCARD', 'VERSION:3.0', `N:${(c.n.length ? c.n : ['', c.name]).slice(0, 5).map(e).join(';')}`, `FN:${e(c.name)}`];
  if (c.org) L.push(`ORG:${e(c.org)}`); if (c.title) L.push(`TITLE:${e(c.title)}`);
  const TT = { Mobile: 'CELL', Home: 'HOME', Work: 'WORK', Fax: 'FAX', Pager: 'PAGER', 'Home fax': 'HOME,FAX', 'Work fax': 'WORK,FAX' };
  for (const x of c.tels.slice(0, 4)) L.push(`TEL${TT[x.label] ? `;TYPE=${TT[x.label]}` : ''}:${x.v}`);
  for (const x of c.emails.slice(0, 3)) L.push(`EMAIL:${x.v}`);
  if (c.urls[0]) L.push(`URL:${c.urls[0]}`);
  if (full && c.adrs[0]) L.push(`ADR:${c.adrs[0].parts.map(e).join(';')}`);
  if (full && c.bday) L.push(`BDAY:${c.bday}`);
  L.push('END:VCARD');
  return L.join('\n');
}
const csvCell = v => R.csvCell(v);
function toCsv(list) {
  const head = [t('Name'), t('Given name'), t('Family name'), t('Organization'), t('Job title'), t('Phones'), t('Emails'), t('Address'), t('Birthday'), t('Website'), t('Notes')];
  const rows = list.map(c => [c.name, c.n[1] || '', c.n[0] || '', c.org, c.title, c.tels.map(x => x.v).join(' / '), c.emails.map(x => x.v).join(' / '), c.adrs[0] ? adrLines(c.adrs[0]).join(', ') : '', c.bday, c.urls.join(' '), c.note]);
  return '\uFEFF' + [head, ...rows].map(r => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}
const fileName = s => String(s || '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '').replace(/\s+/g, ' ').trim().slice(0, 80).replace(/[. ]+$/, '').replace(/^(con|prn|aux|nul|com\d|lpt\d)$/i, '_$1');
/* one file per contact: unique names ("Ana Ruiz.vcf", "Ana Ruiz (2).vcf") */
function split(list) {
  const used = new Set();
  return list.map((c, i) => {
    const base = fileName(c.name) || t('Contact {n}', { n: i + 1 }); let name = `${base}.vcf`, k = 2;
    while (used.has(name.toLowerCase())) name = `${base} (${k++}).vcf`;
    used.add(name.toLowerCase()); return [name, c.raw];
  });
}

/* ---------- on the sheet ---------- */
const fold = s => String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const loc = () => (R.i18n ? R.i18n.locale : 'en-US');
const ICON = n => (R.ic ? R.ic(n) : '');
const avatar = (c, cls = '') => c.photo ? `<span class="vc-av ${cls}"><img src="${esc(c.photo)}" alt="" draggable="false"></span>` : `<span class="vc-av ${cls} h${hue(c.name)}" aria-hidden="true">${esc(initials(c.key))}</span>`;
/* a contact's letter in the outline, worked out once per contact (the sort asks for it at every comparison) */
const letterOf = c => { if (c.letter) return c.letter; const ch = fold(c.key).replace(/[^\p{L}\p{N}]/gu, '')[0] || '#'; return (c.letter = /\p{L}/u.test(ch) ? ch.toUpperCase() : '#'); };
/* one collator per language for the sort (localeCompare with options builds a new one at every comparison: 5,000
   contacts took seconds) */
const COLL = new Map();
const collator = () => { let c = COLL.get(loc()); if (!c) COLL.set(loc(), c = new Intl.Collator(loc(), { sensitivity: 'base', numeric: true })); return c; };
const typeLabel = l => (l ? ({ Mobile: t('Mobile'), Home: R.tc('contact', 'Home'), Work: t('Work'), Fax: t('Fax'), Pager: t('Pager'), Main: t('Main'), Other: t('Other'), 'Home fax': t('Home fax'), 'Work fax': t('Work fax') }[l] || l) : '');
function render(d, ctx) {
  const V = d.view, ui = d.ui || (d.ui = { q: '', sel: null, qr: false });
  const C = collator(), sorted = V.sorted || (V.sorted = V.contacts.map((c, i) => Object.assign(c, { i })).sort((a, b) => (letterOf(a) === '#') - (letterOf(b) === '#') || C.compare(a.key, b.key)));
  const sel = ui.sel != null ? V.contacts[ui.sel] : null;
  ctx.body.className = 'pages';
  ctx.body.innerHTML = `<div class="pg md-body wide vcard-pg${sel ? ' has-sel' : ''}">
    <header class="vc-head">
      <label class="lg-q vc-q">${ICON('search')}<input type="search" placeholder="${t('Find a contact')}" value="${esc(ui.q)}" spellcheck="false" aria-label="${t('Find a contact')}"></label>
      <span class="vc-count"></span><span class="sb-sp"></span>
      <button class="btn sec sm" data-vccsv>${ICON('down')}${t('Export as CSV')}</button>
      ${V.contacts.length > 1 ? `<button class="btn sec sm" data-vcsplit title="${t('Save each contact as its own .vcf file')}">${ICON('folder')}${t('One file per contact')}</button>` : ''}
    </header>
    <div class="vc-body"><div class="vc-grid"></div>${sel ? `<aside class="vc-detail" aria-label="${t('Contact details')}">${detail(sel, ui)}</aside>` : ''}</div>
  </div>`;
  const root = ctx.body.querySelector('.vcard-pg');
  paint(d, ctx, root);
  const q = root.querySelector('.vc-q input'); let qt = 0;
  q.addEventListener('input', () => { clearTimeout(qt); qt = setTimeout(() => { if (!root.isConnected) return; ui.q = q.value; paint(d, ctx, root); ctx.top(); }, 80); });
  /* a card or the close button shows or hides the details in place (drawing the page again laid out thousands of cards:
     about a second for 3,000); the focus stays on the card, or goes back to it from the close button */
  const focusCard = i => { const el = ctx.body.querySelector(`[data-vc="${i}"]`); if (el) el.focus({ preventScroll: true }); };
  const cur = () => (ui.sel != null ? V.contacts[ui.sel] || null : null);
  const showSel = () => {
    const c = cur();
    root.classList.toggle('has-sel', !!c);
    for (const el of root.querySelectorAll('.vc-card.on')) { el.classList.remove('on'); el.setAttribute('aria-pressed', 'false'); }
    const on = c && root.querySelector(`[data-vc="${ui.sel}"]`); if (on) { on.classList.add('on'); on.setAttribute('aria-pressed', 'true'); }
    let box = root.querySelector('.vc-detail');
    if (!c) { if (box) box.remove(); return; }
    if (!box) { box = document.createElement('aside'); box.className = 'vc-detail'; box.setAttribute('aria-label', t('Contact details')); root.querySelector('.vc-body').append(box); }
    box.innerHTML = detail(c, ui);
  };
  root.addEventListener('click', e => {
    const card = e.target.closest('[data-vc]');
    if (card) { const i = +card.dataset.vc; ui.sel = ui.sel === i ? null : i; ui.qr = false; R.sound && R.sound(ui.sel == null ? 'panel_close' : 'panel_open'); showSel(); return; }
    const x = e.target.closest('[data-vcclose]'); if (x) { const f = document.activeElement === x, was = ui.sel; ui.sel = null; R.sound && R.sound('panel_close'); showSel(); if (f && was != null) focusCard(was); return; }
    /* the details are drawn again with the code (or without it): the button keeps the focus */
    const qb = e.target.closest('[data-vcqr]');
    if (qb) { const f = document.activeElement === qb, c = cur(); ui.qr = !ui.qr; R.sound && R.sound(ui.qr ? 'toggle_on' : 'toggle_off'); const box = root.querySelector('.vc-detail'); if (box && c) { box.innerHTML = detail(c, ui); const nb = f && box.querySelector('[data-vcqr]'); if (nb) nb.focus({ preventScroll: true }); } return; }
    if (e.target.closest('[data-vcone]')) { const c = cur(); if (c) ctx.save(new TextEncoder().encode(c.raw), `${fileName(c.name) || t('Contact')}.vcf`, { name: 'vCard', extensions: ['vcf'] }, 'text/vcard'); return; }
    if (e.target.closest('[data-vccsv]')) { ctx.save(new TextEncoder().encode(toCsv(sorted)), `${d.name.replace(/\.[^.]+$/, '')}.csv`, { name: 'CSV', extensions: ['csv'] }, 'text/csv'); return; }
    if (e.target.closest('[data-vcsplit]')) splitAll(d, ctx, sorted);
  });
  const letters = [...new Set(sorted.map(letterOf))];
  const nPhones = V.contacts.filter(c => c.tels.length).length;
  const ver = V.version ? `vCard ${V.version}` : 'vCard';
  return {
    stats: [[R.num(V.contacts.length), V.contacts.length === 1 ? t('contact') : t('contacts')], [R.num(nPhones), t('with a phone'), nPhones === 1 ? t('{n} with a phone', { n: 1 }) : t('{n} with a phone', { n: R.num(nPhones) })], [V.version || '—', 'vCard', ver]],
    toc: letters.length > 1 ? letters.map(l => ({ lv: 1, text: l, id: `vc-l-${l === '#' ? 'num' : l}` })) : [],
  };
}
function paint(d, ctx, root) {
  const V = d.view, ui = d.ui, fq = fold(ui.q.trim());
  const hay = c => c.hay || (c.hay = fold([c.name, c.nick, c.org, c.title, c.note, ...c.tels.map(x => x.v), ...c.emails.map(x => x.v), ...c.adrs.map(a => a.parts.join(' '))].join(' ')));
  const list = V.sorted.filter(c => !fq || hay(c).includes(fq) || (fq.replace(/\D/g, '').length > 2 && c.tels.some(x => x.v.replace(/\D/g, '').includes(fq.replace(/\D/g, '')))));
  let last = '', html = '';
  for (const c of list) {
    /* the first card of each letter is where the outline's letter leads */
    const l = letterOf(c), id = l !== last && !fq ? ` id="vc-l-${l === '#' ? 'num' : l}"` : ''; last = l;
    const sub = [c.title, c.org].filter(Boolean).join(' · ');
    html += `<button class="vc-card${ui.sel === c.i ? ' on' : ''}"${id} data-vc="${c.i}" aria-pressed="${ui.sel === c.i}">${avatar(c)}<span class="vc-t"><b>${esc(c.name || t('(No name)'))}</b>${sub ? `<small>${esc(sub)}</small>` : ''}
      ${c.tels[0] ? `<span class="vc-line">${ICON('phone')}${esc(c.tels[0].v)}</span>` : ''}${c.emails[0] ? `<span class="vc-line">${ICON('mail')}${esc(c.emails[0].v)}</span>` : ''}</span></button>`;
  }
  const grid = root.querySelector('.vc-grid');
  grid.innerHTML = html || (V.contacts.length ? `<div class="es es-sm"><b>${t('No contacts')}</b><p>${t('No contact matches the search.')}</p></div>` : `<div class="es es-sm"><b>${t('No contacts')}</b><p>${t('This file has no contacts StellarVisor can read.')}</p></div>`);
  root.querySelector('.vc-count').textContent = fq ? (list.length === 1 ? t('{n} contact', { n: 1 }) : t('{n} contacts', { n: R.num(list.length) })) : '';
  ctx.refind();
  requestAnimationFrame(() => guessSize(grid));
}
/* the cards out of sight are not laid out (vcard.css) and are taken for a size until they come near: the size of the
   rows drawn on screen, so a jump to a far letter of the outline lands on it (with a fixed guess the cards on the way
   came in taller or shorter than thought and moved it hundreds of pixels off) */
function guessSize(grid, tries = 0) {
  if (!grid.isConnected) return;
  const cards = [...grid.children].filter(c => c.classList.contains('vc-card')).slice(0, 80);
  if (!cards.length) return;
  const cs = getComputedStyle(cards[0]), edge = ['paddingTop', 'paddingBottom', 'borderTopWidth', 'borderBottomWidth'].reduce((s, k) => s + (parseFloat(cs[k]) || 0), 0);
  const rows = new Map(), H = innerHeight;
  /* (in the sheet's own pixels: offsetHeight, not the screen's, which the desk's zoom scales) */
  for (const c of cards) { const b = c.getBoundingClientRect(); if (b.bottom < 0 || b.top > H) continue; const k = c.offsetTop; rows.set(k, Math.max(rows.get(k) || 0, c.offsetHeight)); }
  /* not on screen yet (the sheet is shown after it is drawn): a few frames later */
  if (!rows.size) { if (tries < 20) requestAnimationFrame(() => guessSize(grid, tries + 1)); return; }
  const avg = [...rows.values()].reduce((s, h) => s + h, 0) / rows.size - edge;
  if (avg > 8) grid.style.setProperty('--vc-h', `${Math.round(avg)}px`);
}
function detail(c, ui) {
  const bd = dateOf(c.bday), an = dateOf(c.anniversary);
  const day = x => x && new Intl.DateTimeFormat(loc(), { day: 'numeric', month: 'long', ...(x.y ? { year: 'numeric' } : {}), timeZone: 'UTC' }).format(new Date(Date.UTC(x.y || 2000, x.m - 1, x.d, 12)));
  const age = bd && bd.y ? (() => { const n = new Date(); let a = n.getFullYear() - bd.y; if (n.getMonth() + 1 < bd.m || (n.getMonth() + 1 === bd.m && n.getDate() < bd.d)) a--; return a >= 0 && a < 130 ? a : null; })() : null;
  const row = (ic, label, inner) => `<div class="vc-row">${ICON(ic)}<div>${label ? `<small>${esc(label)}</small>` : ''}${inner}</div></div>`;
  let qr = '';
  if (ui.qr) { const s = R.qr && (R.qr.svg(qrCard(c), { label: c.name }) || R.qr.svg(qrCard(c, false), { label: c.name })); qr = s ? `<div class="vc-qr">${s}<p>${t('Scan it with a phone to add the contact.')}</p></div>` : `<p class="vc-note">${t('This contact has too much to fit in a QR code.')}</p>`; }
  return `<div class="vc-dh">${avatar(c, 'big')}<div><h3>${esc(c.name || t('(No name)'))}</h3>${c.nick ? `<p class="vc-sub">“${esc(c.nick)}”</p>` : ''}${c.title || c.org ? `<p class="vc-sub">${esc([c.title, c.org].filter(Boolean).join(' · '))}</p>` : ''}</div><button class="tb" data-vcclose title="${t('Close')}" aria-label="${t('Close')}">${ICON('x')}</button></div>
    <div class="vc-acts"><button class="btn ${ui.qr ? 'pri' : 'sec'} sm" data-vcqr aria-pressed="${!!ui.qr}">${ICON('qr')}${t('QR code')}</button><button class="btn ghost sm" data-vcone>${ICON('down')}${t('Save as .vcf')}</button></div>
    ${qr}
    <div class="vc-rows">
      ${c.tels.map(x => row('phone', typeLabel(x.label) || t('Phone'), `<span class="vc-v">${esc(x.v)}</span>`)).join('')}
      ${c.emails.map(x => row('mail', typeLabel(x.label) || t('Email'), `<a href="mailto:${esc(x.v)}" target="_blank" rel="noopener">${esc(x.v)}</a>`)).join('')}
      ${c.adrs.map(a => row('place', typeLabel(a.label) || t('Address'), `<span class="vc-v">${adrLines(a).map(esc).join('<br>')}</span>`)).join('')}
      ${c.urls.map(u => row('link', t('Website'), /^https?:\/\//i.test(u) ? `<a href="${esc(u)}" target="_blank" rel="noopener">${esc(u.replace(/^https?:\/\//i, ''))}</a>` : `<span class="vc-v">${esc(u)}</span>`)).join('')}
      ${bd ? row('cake', t('Birthday'), `<span class="vc-v">${esc(day(bd))}${age != null ? ` <small>${age === 1 ? t('{n} year', { n: 1 }) : t('{n} years', { n: R.num(age) })}</small>` : ''}</span>`) : ''}
      ${an ? row('cake', t('Anniversary'), `<span class="vc-v">${esc(day(an))}</span>`) : ''}
      ${c.cats ? row('toc', t('Groups'), `<span class="vc-v">${esc(c.cats)}</span>`) : ''}
      ${c.note ? row('doc', t('Notes'), `<span class="vc-v vc-notes">${esc(c.note).replace(/\n/g, '<br>')}</span>`) : ''}
    </div>
    ${c.photoRemote ? `<p class="vc-note">${ICON('shield')}<span>${t("Its photo is on the internet and wasn't loaded.")}</span></p>` : ''}`;
}
/* one .vcf per contact: in the app, a new folder inside the one you pick; in the preview, a ZIP */
async function splitAll(d, ctx, list) {
  const files = split(list), stem = d.name.replace(/\.[^.]+$/, '');
  const N = ctx.native;
  if (!N) { const zip = await R.zip.make(files); await ctx.save(new Uint8Array(zip), t('{name} (contacts).zip', { name: stem }), { name: 'ZIP', extensions: ['zip'] }, 'application/zip'); return; }
  let dest; try { dest = await N.pickFolder(t('Save the contacts in…')); } catch (e) { R.toast(t("Couldn't open the dialog"), { sub: String(e && e.message || e), sound: 'error' }); return; }
  if (!dest) return;
  const sep = dest.includes('\\') ? '\\' : '/', base = `${dest.replace(/[\\/]$/, '')}${sep}${t('{name} (contacts)', { name: fileName(stem) || 'contacts' })}`;
  let root = base, k = 2;
  while (await N.stat(root).then(() => true, () => false)) root = `${base} (${k++})`;
  let fail = 0;
  for (const [name, text] of files) { try { await N.writeBytes(root + sep + name, new TextEncoder().encode(text)); } catch { fail++; } }
  R.toast(fail ? t('{n} of {total} saved', { n: files.length - fail, total: files.length }) : (files.length === 1 ? t('{n} contact saved', { n: 1 }) : t('{n} contacts saved', { n: R.num(files.length) })), { sub: root, sound: fail ? 'warning' : 'success', action: t('Show in folder'), onAction: () => N.reveal(root).catch(() => {}) });
}
function open(buf) { const dec = R.decodeText ? R.decodeText(buf, true) : { text: new TextDecoder().decode(buf) }; const v = parse(dec.text); v.enc = dec.enc; return v; }

/* ---------- the preview's sample ---------- */
function sample() {
  const face = (bg, fg, txt) => btoa(`<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96"><rect width="96" height="96" fill="${bg}"/><circle cx="48" cy="38" r="17" fill="${fg}"/><path d="M14 96c4-22 18-32 34-32s30 10 34 32z" fill="${fg}"/></svg>`).replace(/.{1,72}/g, m => `${m}\r\n `).trim();
  const v = [
    ['BEGIN:VCARD', 'VERSION:3.0', 'N:Ruiz;Ana;;;', 'FN:Ana Ruiz', 'ORG:Stellar Studio', 'TITLE:Product designer', 'TEL;TYPE=CELL:+34 600 123 456', 'TEL;TYPE=WORK,VOICE:+34 910 555 010', 'EMAIL;TYPE=INTERNET,HOME:ana@example.com', 'EMAIL;TYPE=WORK:ana.ruiz@stellar.example',
      'ADR;TYPE=HOME:;;Calle Mayor 12, 3º B;Madrid;;28013;Spain', 'BDAY:1990-04-12', 'URL:https://ana.example.com', 'NOTE:Met at the design conference.\\nLikes coffee\\, not tea.', `PHOTO;ENCODING=b;TYPE=SVG:${face('#FF7A66', '#FFE3DC', 'A')}`, 'END:VCARD'],
    ['BEGIN:VCARD', 'VERSION:2.1', 'N;CHARSET=UTF-8;ENCODING=QUOTED-PRINTABLE:P=C3=A9rez;Luis;;;', 'FN;CHARSET=UTF-8;ENCODING=QUOTED-PRINTABLE:Luis P=C3=A9rez', 'TEL;CELL;VOICE:+34 600 987 654', 'EMAIL;INTERNET:luis@example.com',
      'ADR;WORK;CHARSET=UTF-8;ENCODING=QUOTED-PRINTABLE:;;Avenida de la Constituci=C3=B3n 4;Sevilla;;41001;Espa=C3=B1a', 'NOTE;ENCODING=QUOTED-PRINTABLE:Bring the =\r\nprinted contract.', 'END:VCARD'],
    ['BEGIN:VCARD', 'VERSION:4.0', 'FN:Marta Gil', 'N:Gil;Marta;;;', 'ORG:Northbridge Library', 'TEL;TYPE="cell,voice";VALUE=uri:tel:+34-600-555-333', 'EMAIL:marta@example.com', 'BDAY:--0923', 'item1.URL:https://library.example.org', 'item1.X-ABLabel:_$!<HomePage>!$_', 'END:VCARD'],
    ['BEGIN:VCARD', 'VERSION:3.0', 'FN:Sam Lee', 'N:Lee;Sam;;;', 'ORG:Orbit Labs;Engineering', 'TITLE:Lead engineer', 'TEL;TYPE=WORK:+1 212 555 0199', 'EMAIL:sam@example.com', 'ADR;TYPE=WORK:;;350 Fifth Avenue;New York;NY;10118;USA', `PHOTO;ENCODING=b;TYPE=SVG:${face('#9ED6FF', '#E6F5FF', 'S')}`, 'END:VCARD'],
    ['BEGIN:VCARD', 'VERSION:3.0', 'FN:Chiara Rossi', 'N:Rossi;Chiara;;;', 'TEL;TYPE=CELL:+39 333 123 4567', 'EMAIL:chiara@example.it', 'CATEGORIES:Family', 'END:VCARD'],
    ['BEGIN:VCARD', 'VERSION:3.0', 'FN:田中 花子', 'N:田中;花子;;;', 'TEL;TYPE=CELL:+81 90 1234 5678', 'EMAIL:hanako@example.jp', 'END:VCARD'],
    ['BEGIN:VCARD', 'VERSION:3.0', 'FN:Olivier Martin', 'N:Martin;Olivier;;;', 'ORG:Café Estrella', 'TEL;TYPE=WORK:+33 1 23 45 67 89', 'item2.TEL:+33 6 12 34 56 78', 'item2.X-ABLabel:Shop', 'END:VCARD'],
    ['BEGIN:VCARD', 'VERSION:3.0', 'FN:Dr. Elena Novak', 'N:Novak;Elena;;Dr.;', 'TITLE:Family doctor', 'TEL;TYPE=WORK:+34 915 000 222', 'URL:https://clinic.example.com', 'END:VCARD'],
  ];
  return new TextEncoder().encode(v.map(c => c.join('\r\n')).join('\r\n') + '\r\n').buffer;
}

/* a letter of the outline: the reader scrolls there smoothly, to where the letter's card was thought to be; the cards
   on the way come in at their own size (taller or shorter than the guess) and move it, so once the scroll stops the
   card is set where the jump meant it to land (96 px below the top, as app.js jumpTo puts a heading). A wheel, a key
   or a press of your own ends it at once */
if (typeof document !== 'undefined') document.addEventListener('click', e => {
  const a = e.target.closest && e.target.closest('#toc a[data-h^="vc-l-"]'); if (!a) return;
  const el = document.getElementById(a.dataset.h); if (!el || !el.closest('.vc-grid')) return;
  let sc = el.parentElement;
  while (sc && !(sc.scrollHeight > sc.clientHeight && /auto|scroll/.test(getComputedStyle(sc).overflowY))) sc = sc.parentElement;
  if (!sc) return;
  let n = 0, timer = 0;
  const done = () => { clearTimeout(timer); clearTimeout(end); sc.removeEventListener('scroll', later); for (const k of ['wheel', 'keydown', 'pointerdown']) sc.removeEventListener(k, done); };
  const later = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (!el.isConnected) return done();
      const off = el.getBoundingClientRect().top - sc.getBoundingClientRect().top - 96;
      if (Math.abs(off) > 4 && n++ < 6) sc.scrollBy({ top: off, behavior: 'instant' }); else done();
    }, 150);
  };
  const end = setTimeout(done, 8000);
  sc.addEventListener('scroll', later);
  for (const k of ['wheel', 'keydown', 'pointerdown']) sc.addEventListener(k, done, { passive: true });
});

R.vcard = { parse, open, toCsv, split, qrCard, adrLines, render, sample };
})();
