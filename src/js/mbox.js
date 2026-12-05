/* StellarVisor · mailboxes (.mbox, .mbx: Thunderbird's folders, a Gmail or Apple Mail export): every message in a list,
   newest first, with its sender, subject and date, and the one chosen read beside it the way the e-mail viewer reads
   an .eml (js/mail.js: the HTML cleaned, no picture from the internet, attachments you can save). A search keeps the
   messages whose sender or subject holds a text. The file is split at its "From " lines, each message read only when
   it is chosen (its headers for the list), and ">From " lines in a body lose the mark the mailbox added. Read only.
   Bounded: 200 000 messages at most; the list is drawn 400 at a time. */
'use strict';
(() => {
const R = window.R = window.R || {};
const t = (s, v) => R.t(s, v);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const ICON = n => (R.ic ? R.ic(n) : '');
const MAX_MSGS = 200000, PAGE = 400;

/* where each message starts and ends: a "From " line at the start of the file or after an empty line */
function split(b) {
  const out = [], n = b.length;
  const isFrom = p => b[p] === 0x46 && b[p + 1] === 0x72 && b[p + 2] === 0x6F && b[p + 3] === 0x6D && b[p + 4] === 0x20;
  let start = -1;
  for (let p = 0; p < n && out.length < MAX_MSGS;) {
    const nl = b.indexOf(0x0A, p), end = nl < 0 ? n : nl + 1;
    const prevBlank = p === 0 || (p >= 2 && b[p - 2] === 0x0A) || (p >= 3 && b[p - 2] === 0x0D && b[p - 3] === 0x0A);
    if (isFrom(p) && prevBlank) { if (start >= 0) out.push([start, p]); start = end; }
    p = end;
  }
  if (start >= 0 && out.length < MAX_MSGS) out.push([start, n]);
  return out;
}
/* one message's bytes, ">From " lines given back their "From " */
function messageBytes(b, [s, e]) {
  const raw = b.subarray(s, e);
  let has = false; for (let p = 0; p + 5 < raw.length; p++) if (raw[p] === 0x3E && (p === 0 || raw[p - 1] === 0x0A)) { let q = p; while (raw[q] === 0x3E) q++; if (raw[q] === 0x46 && raw[q + 1] === 0x72 && raw[q + 2] === 0x6F && raw[q + 3] === 0x6D && raw[q + 4] === 0x20) { has = true; break; } }
  if (!has) return raw.slice();
  const out = new Uint8Array(raw.length); let o = 0;
  for (let p = 0; p < raw.length;) {
    if (raw[p] === 0x3E && (p === 0 || raw[p - 1] === 0x0A)) { let q = p; while (raw[q] === 0x3E) q++; if (raw[q] === 0x46 && raw[q + 1] === 0x72 && raw[q + 2] === 0x6F && raw[q + 3] === 0x6D && raw[q + 4] === 0x20) p++; }
    out[o++] = raw[p++];
  }
  return out.subarray(0, o);
}
/* the list: sender, subject and date from each message's headers (the first 64 KB are enough) */
function open(buf, name) {
  const b = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  const spans = split(b);
  if (!spans.length) { const e = new Error(t("This file isn't a mailbox: it has no message.")); e.code = 'not_mbox'; throw e; }
  const M = R.mail.mime, msgs = [];
  for (let i = 0; i < spans.length; i++) {
    /* only the headers are read here: up to the first empty line (64 KB at most) */
    const [s, e] = spans[i], lim = Math.min(e, s + 65536);
    let he = s; while (he < lim) { const nl = b.indexOf(0x0A, he); if (nl < 0 || nl >= lim) { he = lim; break; } if (b[nl + 1] === 0x0A || (b[nl + 1] === 0x0D && b[nl + 2] === 0x0A)) { he = nl + 1; break; } he = nl + 1; }
    const head = M.latin1(b.subarray(s, he));
    const { h } = M.split(head);
    const d = h.date ? new Date(h.date.replace(/\s*\([^)]*\)\s*$/, '')) : null;
    msgs.push({ i, span: spans[i], from: M.words(h.from || ''), to: M.words(h.to || ''), subject: M.words(h.subject || ''), date: d && !isNaN(d) ? d : null, size: e - s, att: /multipart\/(mixed|related)/i.test(h['content-type'] || '') });
  }
  return { b, name, msgs, cut: spans.length >= MAX_MSGS };
}
/* newest first (messages with no date at the end, in their order) */
const ordered = V => V.sorted || (V.sorted = V.msgs.slice().sort((x, y) => (y.date ? +y.date : -Infinity) - (x.date ? +x.date : -Infinity) || x.i - y.i));
function filtered(V, q) {
  const all = ordered(V); if (!q) return all;
  const needle = q.toLocaleLowerCase();
  return all.filter(m => `${m.from}\n${m.subject}\n${m.to}`.toLocaleLowerCase().includes(needle));
}
const FMT = new Map();
const fmt = (k, o) => { const key = `${R.i18n ? R.i18n.locale : 'en-US'}|${k}`; if (!FMT.has(key)) FMT.set(key, new Intl.DateTimeFormat(R.i18n ? R.i18n.locale : 'en-US', o)); return FMT.get(key); };
const shortWhen = d => { if (!d) return ''; const now = new Date(); return d.toDateString() === now.toDateString() ? fmt('t', { hour: '2-digit', minute: '2-digit' }).format(d) : d.getFullYear() === now.getFullYear() ? fmt('dm', { day: 'numeric', month: 'short' }).format(d) : fmt('dmy', { day: 'numeric', month: 'short', year: 'numeric' }).format(d); };
const nameOf = from => { const m = /^\s*"?([^"<]*?)"?\s*<([^>]*)>/.exec(from || ''); return m ? m[1].trim() || m[2] : String(from || '').trim(); };

function render(d, ctx) {
  const V = d.view, ui = d.ui || (d.ui = { q: '', sel: null, shown: PAGE });
  ctx.body.className = 'pages';
  ctx.body.innerHTML = `<div class="pg md-body wide mb-pg">
    <header class="mb-head">
      <b class="mb-name">${ICON('mail')}<span>${esc(V.name || '')}</span></b>
      <label class="lg-q mb-q">${ICON('search')}<input type="search" placeholder="${esc(t('Find a sender or subject'))}" value="${esc(ui.q)}" spellcheck="false" aria-label="${esc(t('Find a sender or subject'))}"></label>
      <span class="mb-count" aria-live="polite"></span>
    </header>
    ${V.cut ? `<p class="mb-note">${ICON('shield')}<span>${esc(t('This mailbox is very large: only its first {n} messages are listed.', { n: R.num(MAX_MSGS) }))}</span></p>` : ''}
    <div class="mb-main">
      <div class="mb-list" role="listbox" aria-label="${esc(t('Messages'))}" tabindex="0"></div>
      <article class="mb-read" aria-label="${esc(t('Message'))}"></article>
    </div>
  </div>`;
  const root = ctx.body.querySelector('.mb-pg'), list = root.querySelector('.mb-list'), read = root.querySelector('.mb-read'), count = root.querySelector('.mb-count');
  let rows = [];
  const row = m => `<div class="mb-it${ui.sel === m.i ? ' on' : ''}" role="option" data-mb="${m.i}" aria-selected="${ui.sel === m.i}" tabindex="-1">
      <span class="mb-from">${esc(nameOf(m.from) || t('(No sender)'))}</span><small class="mb-when">${esc(shortWhen(m.date))}</small>
      <span class="mb-subj">${m.att ? ICON('link') : ''}${esc(m.subject || t('(No subject)'))}</span></div>`;
  const paintList = () => {
    rows = filtered(V, ui.q);
    const shown = rows.slice(0, ui.shown);
    list.innerHTML = shown.map(row).join('') + (rows.length > shown.length ? `<button class="btn ghost sm mb-more" data-mbmore>${esc(t('Show {n} more', { n: R.num(Math.min(PAGE, rows.length - shown.length)) }))}</button>` : '')
      + (!rows.length ? `<div class="es es-sm"><b>${esc(t('No messages'))}</b><p>${esc(t('No message matches the search.'))}</p></div>` : '');
    count.textContent = ui.q ? (rows.length === 1 ? t('1 message') : t('{n} messages', { n: R.num(rows.length) })) : (V.msgs.length === 1 ? t('1 message') : t('{n} messages', { n: R.num(V.msgs.length) }));
    const cur = list.querySelector('.mb-it.on') || list.querySelector('.mb-it'); if (cur) cur.tabIndex = 0;
  };
  /* the chosen message, read now (its pictures' addresses let go when another is chosen) */
  const show = i => {
    freeCur(d);
    const m = V.msgs[i]; if (!m) { read.innerHTML = `<div class="es es-sm mb-pick"><b>${esc(t('Choose a message'))}</b><p>${esc(t('Pick one in the list to read it here.'))}</p></div>`; return; }
    let mail;
    try { mail = R.mail.open(messageBytes(V.b, m.span).buffer); } catch (e) { read.innerHTML = `<div class="es es-sm"><b>${esc(t("Couldn't read this message"))}</b><p>${esc(e.message)}</p></div>`; return; }
    d.mbCur = mail;
    const when = mail.date ? fmt('long', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(mail.date) : '';
    const who = s => esc(s).replace(/&lt;([^&]+)&gt;/g, '<span class="ml-addr">&lt;$1&gt;</span>');
    read.innerHTML = `<header class="ml-head"><h1 class="ml-subj">${esc(mail.subject)}</h1>
      <dl class="ml-meta">${[['from', t('From'), mail.from], ['to', t('To'), mail.to], ['cc', 'Cc', mail.cc], ['date', t('Date'), when]].filter(([, , v]) => v).map(([k, label, v]) => `<dt>${label}</dt><dd>${k === 'date' ? esc(v) : who(v)}</dd>`).join('')}</dl>
      ${mail.files.length ? `<div class="ml-files">${mail.files.map((f, k) => `<div class="ml-file"><button class="ml-open" data-mbsave="${k}" title="${esc(t('Save the attachment…'))}">${R.fileIcon && R.fic ? R.fic(R.fileIcon(f.name)) : ICON('down')}<span><b>${esc(f.name)}</b><small>${R.bytes ? R.bytes(f.data.length) : f.data.length}</small></span></button><button class="tb" data-mbsave="${k}" title="${esc(t('Save the attachment…'))}" aria-label="${esc(t('Save the attachment'))}">${ICON('down')}</button></div>`).join('')}</div>` : ''}
      ${mail.blocked ? `<p class="ml-blocked">${ICON('shield')}<span>${mail.blocked === 1 ? t("An image from the internet wasn't loaded, so the sender doesn't know you opened it.") : t("{n} images from the internet weren't loaded, so the sender doesn't know you opened it.", { n: mail.blocked })}</span></p>` : ''}
    </header>
    <div class="ml-body">${mail.html || `<p class="ml-empty">${t('This email has no text.')}</p>`}</div>`;
    read.scrollTop = 0;
  };
  const choose = (i, focus) => {
    ui.sel = i; R.sound && R.sound('tab_switch');
    list.querySelectorAll('.mb-it').forEach(el => { const on = +el.dataset.mb === i; el.classList.toggle('on', on); el.setAttribute('aria-selected', on); el.tabIndex = on ? 0 : -1; if (on && focus) { el.focus({ preventScroll: true }); el.scrollIntoView({ block: 'nearest' }); } });
    show(i);
  };
  list.addEventListener('click', e => {
    if (e.target.closest('[data-mbmore]')) { ui.shown += PAGE; paintList(); return; }
    const it = e.target.closest('[data-mb]'); if (it) choose(+it.dataset.mb, false);
  });
  list.addEventListener('keydown', e => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp' && e.key !== 'Home' && e.key !== 'End') return;
    e.preventDefault();
    const shown = rows.slice(0, ui.shown); if (!shown.length) return;
    let k = shown.findIndex(m => m.i === ui.sel);
    k = e.key === 'Home' ? 0 : e.key === 'End' ? shown.length - 1 : Math.max(0, Math.min(shown.length - 1, k + (e.key === 'ArrowDown' ? 1 : -1)));
    choose(shown[k].i, true);
  });
  read.addEventListener('click', e => {
    const s = e.target.closest('[data-mbsave]'); if (!s || !d.mbCur) return;
    const f = d.mbCur.files[+s.dataset.mbsave]; if (f) ctx.save(f.data, f.name, { name: t('File'), extensions: [(f.name.split('.').pop() || '*').toLowerCase()] }, f.type || 'application/octet-stream');
  });
  const q = root.querySelector('.mb-q input'); let qt = 0;
  q.addEventListener('input', () => { clearTimeout(qt); qt = setTimeout(() => { if (!root.isConnected) return; ui.q = q.value.trim(); ui.shown = PAGE; paintList(); }, 120); });
  paintList();
  if (ui.sel == null && rows.length) ui.sel = rows[0].i;
  if (ui.sel != null) { list.querySelector(`[data-mb="${ui.sel}"]`)?.classList.add('on'); show(ui.sel); } else show(-1);
  /* the newest message of the whole mailbox (a loop: a spread of 200 000 dates runs out of stack, and the first 50 000
     alone missed the newest of a long one) */
  let newest = -Infinity; for (const m of V.msgs) if (m.date && +m.date > newest) newest = +m.date;
  const span = newest > -Infinity ? [null, new Date(newest)] : null;
  return {
    stats: [[R.num(V.msgs.length), V.msgs.length === 1 ? t('message') : t('messages')], [R.num(V.msgs.filter(m => m.att).length), t('with attachments')], ...(span ? [[shortWhen(span[1]), t('newest'), fmt('dmy', { day: 'numeric', month: 'short', year: 'numeric' }).format(span[1])]] : [])],
    toc: [],
  };
}
function freeCur(d) { if (d.mbCur) { (d.mbCur.urls || []).forEach(u => URL.revokeObjectURL(u)); d.mbCur = null; } }
function free(d) { freeCur(d); }

/* the preview's sample: a small mailbox of four messages */
function sample() {
  const msg = (from, to, subj, date, body, extra = '') => `From ${/<([^>]+)>/.exec(from)[1]} ${date}\nFrom: ${from}\nTo: ${to}\nSubject: ${subj}\nDate: ${date}\nMIME-Version: 1.0\n${extra || 'Content-Type: text/plain; charset=utf-8\n'}\n${body}\n\n`;
  const csv = btoa('Item,Amount\nTickets,84\nHotel,212\n');
  const s = msg('Marta Gil <marta@example.com>', 'you@example.com', 'Train tickets for Friday', 'Mon, 23 Nov 2026 18:04:00 +0100', 'Hi!\n\nI booked the 9:15 train. Seats 41 and 42, coach 6.\n\n>From the station it is a ten-minute walk to the hotel.\n\nMarta')
    + msg('Bookshop Lune <news@lune.example>', 'you@example.com', 'Your order has shipped', 'Thu, 26 Nov 2026 09:30:00 +0100', '<html><body><p>Your order <b>#4182</b> is on its way.</p><ul><li>The Lighthouse Keeper</li><li>Notes on Light</li></ul><p><img src="https://lune.example/track.gif" width="1" height="1"></p></body></html>', 'Content-Type: text/html; charset=utf-8\n')
    + msg('Luis Pardo <luis@example.com>', 'you@example.com', 'Trip costs', 'Sat, 28 Nov 2026 12:12:00 +0100', `--b1\nContent-Type: text/plain; charset=utf-8\n\nHere are the costs so far, in a small table.\n\n--b1\nContent-Type: text/csv; name="costs.csv"\nContent-Disposition: attachment; filename="costs.csv"\nContent-Transfer-Encoding: base64\n\n${csv}\n--b1--`, 'Content-Type: multipart/mixed; boundary="b1"\n')
    + msg('Ana Ruiz <ana@example.com>', 'you@example.com', 'Re: Train tickets for Friday', 'Tue, 01 Dec 2026 08:41:00 +0100', 'Perfect, see you at the station.\n\n> I booked the 9:15 train.');
  return new TextEncoder().encode(s).buffer;
}

R.mbox = { open, render, free, sample, split, messageBytes };
})();
