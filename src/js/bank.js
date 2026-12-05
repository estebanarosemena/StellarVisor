/* StellarVisor · bank statements: OFX and QFX (OFX 1.x in SGML, whose values are never closed, and OFX 2.x in XML;
   bank and credit card statements, and the cash part of an investment one) and QIF (Quicken's, with its accounts,
   splits and the date orders different exporters use). Every account's transactions in a table (date, payee, memo,
   category, amount and the balance: back from the statement's closing balance when it has one, otherwise a running
   total), search, money in and out per month, where it went (by category, or by payee when the file has none), and
   the list as CSV. Read only: the statement is never written; the CSV is a new file. The readers are pure
   (tools/test.mjs). */
'use strict';
(() => {
const R = window.R = window.R || {};
const t = (s, v) => R.t(s, v);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
/* an amount rounded to a number of decimals (the nudge keeps 1.005 from becoming 1.00) */
const round = (n, dp = 2) => { const k = 10 ** dp; return Math.round((n + Math.sign(n) * 1e-9) * k) / k; };
const r2 = n => round(n, 2);
/* ISO dates (2024-01-31) and months (2024-01) sort as plain text: no language's rules needed */
const byIso = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
/* the decimals a currency's amounts have (yen 0, euro 2, Kuwaiti dinar 3), from the system's own currency data and
   kept; a missing or unknown code: 2. Sums and balances are rounded to them, so mills are not lost to cents */
const DIGITS = new Map();
function digitsOf(cur) {
  const c = String(cur || '').toUpperCase();
  let d = DIGITS.get(c);
  if (d == null) {
    d = 2;
    if (/^[A-Z]{3}$/.test(c)) { try { d = new Intl.NumberFormat('en-US', { style: 'currency', currency: c }).resolvedOptions().maximumFractionDigits; } catch { /* not a currency the system knows */ } }
    DIGITS.set(c, d);
  }
  return d;
}

/* an amount as banks write it: 1,234.56 or 1.234,56 or (12.50) or -12,5 (a missing or odd one: null) */
/* (most are written plainly, -1234.56: those are read at once, as the long way below reads them; a statement of 50 000
   lines spent half a second here) */
const PLAIN = /^[+-]?\d+(?:\.\d+)?$/;
function amount(s) {
  if (typeof s === 'string' && PLAIN.test(s)) { const n = parseFloat(s); return isFinite(n) ? n : null; }
  let v = String(s ?? '').trim().replace(/[\s '’]/g, '').replace(/^[^\d.,()+-]+|[^\d.,)-]+$/g, '');
  if (!v) return null;
  let neg = false;
  if (/^\(.*\)$/.test(v)) { neg = true; v = v.slice(1, -1); }
  if (/-$/.test(v)) { neg = true; v = v.slice(0, -1); }
  if (/^[-+]/.test(v)) { neg = neg !== (v[0] === '-'); v = v.slice(1); }
  const lc = v.lastIndexOf(','), ld = v.lastIndexOf('.');
  if (lc > ld) v = /^\d{1,3}(,\d{3})+$/.test(v) && ld < 0 && !/,\d{1,2}$/.test(v) ? v.replace(/,/g, '') : v.replace(/\./g, '').replace(',', '.');
  /* 1.234.567: dots that can only be thousands (two or more, each before three digits) */
  else v = /^\d{1,3}(\.\d{3}){2,}$/.test(v) ? v.replace(/\./g, '') : v.replace(/,/g, '');
  if (!/^\d*\.?\d+$|^\d+\.$/.test(v)) return null;
  const n = parseFloat(v);
  return isFinite(n) ? (neg ? -n : n) : null;
}

/* ---------- OFX: one reader for both flavours ---------- */
/* &amp; &#233; &#xE9; (a number past Unicode's last is left as written) */
const unent = s => !s.includes('&') ? s : s.replace(/&(lt|gt|amp|quot|apos|nbsp|#\d{1,7}|#x[0-9a-f]{1,6});/gi, (m, e) => {
  const named = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'", nbsp: ' ' }[e.toLowerCase()];
  if (named != null) return named;
  const n = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : +e.slice(1);
  return n > 0 && n <= 0x10FFFF ? String.fromCodePoint(n) : m;
});
/* the tree: an element holding text is a value; one closed somewhere in the file is a group (in SGML the values are
   never closed, the groups always are). Some banks close a value now and then (<MEMO>a</MEMO>) and leave an empty
   one open elsewhere (<MEMO> and the next line): the values OFX defines are never taken for groups, or the rest of
   that transaction would go inside the empty one and be lost */
const LEAF = new Set(['TRNTYPE', 'DTPOSTED', 'DTUSER', 'DTAVAIL', 'TRNAMT', 'FITID', 'CORRECTFITID', 'CORRECTACTION', 'SRVRTID', 'CHECKNUM', 'REFNUM', 'SIC', 'PAYEEID', 'NAME', 'EXTDNAME', 'MEMO',
  'INV401KSOURCE', 'CURRATE', 'CURSYM', 'CURDEF', 'BANKID', 'BRANCHID', 'BROKERID', 'ACCTID', 'ACCTTYPE', 'ACCTKEY', 'BALAMT', 'DTASOF', 'DTSTART', 'DTEND', 'CODE', 'SEVERITY', 'MESSAGE',
  'TRNUID', 'DTSERVER', 'LANGUAGE', 'ORG', 'FID', 'ADDR1', 'ADDR2', 'ADDR3', 'CITY', 'STATE', 'POSTALCODE', 'COUNTRY', 'PHONE']);
const NONE = [];
function ofxTree(body) {
  const closed = new Set([...body.matchAll(/<\/([A-Za-z0-9_.]+)\s*>/g)].map(m => m[1].toUpperCase()));
  const root = { n: '#', c: [] }, stack = [root];
  const re = /<(\/?)([A-Za-z0-9_.]+)[^>]*>([^<]*)/g;
  let m, count = 0;
  while ((m = re.exec(body))) {
    const name = m[2].toUpperCase(), txt = m[3].trim();
    if (m[1]) { for (let i = stack.length - 1; i > 0; i--) if (stack[i].n === name) { stack.length = i; break; } continue; }
    if (++count > 3e6) throw new Error('too_big');
    /* a value has no children: they all share one empty list until one turns out to be a group (a list of its own for
       each of hundreds of thousands of values kept the memory busy) */
    const el = { n: name, c: NONE, v: unent(txt) };
    stack[stack.length - 1].c.push(el);
    if (!txt && closed.has(name) && !LEAF.has(name)) { el.c = []; stack.push(el); }
  }
  return root;
}
const oKid = (el, n) => el && el.c.find(x => x.n === n) || null;
const PATHS = new Map();
const oVal = (el, p) => { let ps = PATHS.get(p); if (!ps) PATHS.set(p, ps = p.split('/')); for (const n of ps) el = oKid(el, n); return el ? el.v : ''; };
function oAll(el, n, out = []) { if (!el || !el.c.length) return out; for (const x of el.c) { if (x.n === n) out.push(x); else oAll(x, n, out); } return out; }
/* 20240115120000.000[-5:EST] -> 2024-01-15 */
const ofxDate = s => { const m = /^(\d{4})(\d{2})(\d{2})/.exec(String(s || '').trim()); return m ? `${m[1]}-${m[2]}-${m[3]}` : ''; };
const TYPE_ACCT = { CHECKING: 'checking', SAVINGS: 'savings', MONEYMRKT: 'savings', CREDITLINE: 'credit', CD: 'savings' };
function parseOfx(text) {
  const start = text.search(/<OFX[\s>]/i);
  if (start < 0) throw new Error('not_ofx');
  const xml = /^\s*<\?xml/i.test(text) || /<\?OFX/i.test(text.slice(0, start));
  const tree = ofxTree(text.slice(start));
  const accounts = [];
  const stmts = [...oAll(tree, 'STMTRS'), ...oAll(tree, 'CCSTMTRS'), ...oAll(tree, 'INVSTMTRS')];
  for (const s of stmts) {
    const from = oKid(s, 'BANKACCTFROM') || oKid(s, 'CCACCTFROM') || oKid(s, 'INVACCTFROM');
    const id = oVal(from, 'ACCTID'), bank = oVal(from, 'BANKID') || oVal(from, 'BROKERID'), cc = s.n === 'CCSTMTRS', inv = s.n === 'INVSTMTRS';
    const cur = (oVal(s, 'CURDEF') || '').toUpperCase();
    const list = oKid(s, 'BANKTRANLIST') || oKid(s, 'INVTRANLIST');
    const rows = inv ? oAll(list, 'INVBANKTRAN').map(x => oKid(x, 'STMTTRN')).filter(Boolean) : oAll(list, 'STMTTRN');
    const txs = [];
    rows.forEach((x, i) => {
      const a = amount(oVal(x, 'TRNAMT'));
      if (a == null) return;
      const payee = oVal(x, 'NAME') || oVal(x, 'PAYEE/NAME') || oVal(x, 'EXTDNAME'), memo = oVal(x, 'MEMO');
      txs.push({ date: ofxDate(oVal(x, 'DTPOSTED') || oVal(x, 'DTUSER')), amount: a, payee: payee || memo, memo: payee ? memo : '', cat: '', type: oVal(x, 'TRNTYPE').toUpperCase(),
        num: oVal(x, 'CHECKNUM') || oVal(x, 'REFNUM'), id: oVal(x, 'FITID'), cur: (oVal(x, 'CURRENCY/CURSYM') || oVal(x, 'ORIGCURRENCY/CURSYM') || '').toUpperCase(), i });
    });
    const lb = oKid(s, 'LEDGERBAL'), ab = oKid(s, 'AVAILBAL');
    accounts.push({
      id, bank, type: cc ? 'card' : inv ? 'investment' : TYPE_ACCT[oVal(from, 'ACCTTYPE').toUpperCase()] || 'account', currency: cur,
      ledger: lb && amount(oVal(lb, 'BALAMT')) != null ? { amount: amount(oVal(lb, 'BALAMT')), date: ofxDate(oVal(lb, 'DTASOF')) } : null,
      avail: ab && amount(oVal(ab, 'BALAMT')) != null ? { amount: amount(oVal(ab, 'BALAMT')), date: ofxDate(oVal(ab, 'DTASOF')) } : null,
      from: ofxDate(oVal(list, 'DTSTART')), to: ofxDate(oVal(list, 'DTEND')), txs,
    });
  }
  if (!accounts.length && !oAll(tree, 'OFX').length && !tree.c.length) throw new Error('not_ofx');
  const bankName = oVal(oAll(tree, 'SONRS')[0], 'FI/ORG');
  for (const a of accounts) a.org = bankName;
  return { fmt: xml ? 'OFX 2 (XML)' : 'OFX 1 (SGML)', accounts };
}

/* ---------- QIF ---------- */
/* a date's three numbers and how the year was written; the order (month or day first) is decided over the whole file */
function qifDateParts(s) {
  s = String(s || '').trim();
  let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/.exec(s);
  if (m) return { y: +m[1], a: +m[2], b: +m[3], iso: true };
  m = /^(\d{1,2})\s*[-/.]\s*(\d{1,2})\s*(['/.-])\s*(\d{1,4})/.exec(s);
  if (!m) { m = /^(\d{2})(\d{2})(\d{4})$/.exec(s); if (!m) return null; return { a: +m[1], b: +m[2], y: +m[3] }; }
  let y = +m[4];
  /* Quicken's 1/31'05 (and 1/31' 5) is 2005; a two-digit year after a slash is this century up to 50 */
  if (m[4].length <= 2) y = m[3] === "'" ? 2000 + y : y < 50 ? 2000 + y : 1900 + y;
  return { a: +m[1], b: +m[2], y, dot: m[3] === '.' || /\d\.\d/.test(s) };
}
const pad = n => String(n).padStart(2, '0');
const validDay = (y, mo, d) => mo >= 1 && mo <= 12 && d >= 1 && d <= new Date(Date.UTC(y, mo, 0)).getUTCDate();
function qifOrder(parts) {
  let dmy = 0, mdy = 0, dots = 0, other = 0;
  for (const p of parts) { if (!p || p.iso) continue; other++; if (p.a > 12) dmy++; if (p.b > 12) mdy++; if (p.dot) dots++; }
  /* every date written year first (2024-03-01): there is nothing to choose, and no choice is offered */
  if (!other && parts.some(p => p && p.iso)) return { order: 'mdy', sure: true };
  if (dmy && !mdy) return { order: 'dmy', sure: true };
  if (mdy && !dmy) return { order: 'mdy', sure: true };
  return { order: dots ? 'dmy' : 'mdy', sure: false };
}
const qifIso = (p, order) => { if (!p) return ''; const [mo, d] = p.iso || order === 'mdy' ? [p.a, p.b] : [p.b, p.a]; return validDay(p.y, mo, d) ? `${p.y}-${pad(mo)}-${pad(d)}` : ''; };
const QIF_TYPE = { bank: 'checking', cash: 'cash', ccard: 'card', 'oth a': 'account', 'oth l': 'credit', invst: 'investment', 'port': 'investment' };
function parseQif(text, order) {
  const lines = text.replace(/^\uFEFF/, '').split(/\r\n|\r|\n/);
  const accounts = [], acctByName = new Map();
  let section = '', inAccount = false, autoswitch = false, cur = null, rec = null, defaultAcct = null;
  const acct = (name, type) => {
    const key = name || '';
    if (!acctByName.has(key)) { const a = { id: name || '', bank: '', type: type || 'account', currency: '', ledger: null, avail: null, txs: [] }; acctByName.set(key, a); accounts.push(a); }
    const a = acctByName.get(key); if (type && a.type === 'account') a.type = type; return a;
  };
  const isTx = () => /^(bank|cash|ccard|oth a|oth l|invst)$/.test(section);
  const flush = () => {
    if (!rec) return;
    if (inAccount) { if (rec.N != null) cur = acct(rec.N, QIF_TYPE[(rec.T || '').toLowerCase()] || null); }
    else if (isTx() && (rec.T != null || rec.U != null || rec.D != null)) {
      const a = cur || defaultAcct || (defaultAcct = acct('', QIF_TYPE[section] || 'account'));
      const amt = amount(rec.T ?? rec.U ?? (rec.$ && rec.$.length ? rec.$.reduce((s, x) => s + (amount(x) || 0), 0) : null));
      const inv = section === 'invst';
      a.txs.push({ rawDate: rec.D || '', amount: amt ?? 0, payee: inv ? [rec.N, rec.Y].filter(Boolean).join(' · ') || rec.P || '' : rec.P || '', memo: rec.M || '', cat: rec.L || '', num: inv ? '' : rec.N || '',
        type: '', id: '', cleared: rec.C || '', splits: (rec.S || []).map((c, k) => ({ cat: c, memo: (rec.E || [])[k] || '', amount: amount((rec.$ || [])[k]) ?? 0 })), i: a.txs.length });
    }
    rec = null;
  };
  for (const raw of lines) {
    const l = raw.replace(/\s+$/, '');
    if (!l) continue;
    if (l[0] === '!') {
      flush();
      const cmd = l.slice(1).trim().toLowerCase();
      if (cmd === 'account') { inAccount = true; continue; }
      if (cmd === 'option:autoswitch') { autoswitch = true; continue; }
      if (cmd === 'clear:autoswitch') { autoswitch = false; continue; }
      if (cmd.startsWith('type:')) { section = cmd.slice(5).trim(); if (inAccount && !autoswitch) inAccount = false; else if (inAccount) inAccount = false; continue; }
      continue;
    }
    if (l[0] === '^') { flush(); continue; }
    if (!rec) rec = {};
    const k = l[0], v = l.slice(1).trim();
    if (k === 'S' || k === 'E' || k === '$') { (rec[k] || (rec[k] = [])).push(v); if (k === 'S' && rec.E && rec.E.length < rec.S.length - 1) rec.E.push(''); continue; }
    if (k === 'A') { rec.A = rec.A ? `${rec.A}, ${v}` : v; continue; }
    if (!(k in rec)) rec[k] = v;
  }
  flush();
  const parts = accounts.flatMap(a => a.txs.map(x => (x.dp = qifDateParts(x.rawDate))));
  const ord = qifOrder(parts), use = order || ord.order;
  for (const a of accounts) for (const x of a.txs) x.date = qifIso(x.dp, use);
  const real = accounts.filter(a => a.txs.length);
  if (!real.length && !/^!(type|account)/im.test(text)) throw new Error('not_qif');
  return { fmt: 'QIF', accounts: real, order: use, orderSure: ord.sure };
}

/* ---------- a statement: the balance of each transaction, newest first in the table ---------- */
function finish(S) {
  for (const a of S.accounts) {
    const txs = a.txs;
    /* by date, the file's own order inside a day */
    const chrono = txs.slice().sort((x, y) => byIso(x.date || '9999', y.date || '9999') || x.i - y.i), dp = digitsOf(a.currency);
    const anchor = a.ledger && (!a.ledger.date || !chrono.length || a.ledger.date >= chrono[chrono.length - 1].date);
    const opening = !anchor && chrono.length && /opening balance|saldo inicial|solde initial|saldo iniziale|anfangssaldo/i.test(chrono[0].payee);
    if (anchor) { let b = a.ledger.amount; for (let i = chrono.length - 1; i >= 0; i--) { chrono[i].bal = round(b, dp); b -= chrono[i].amount; } a.open = round(b, dp); }
    else { let b = 0; for (const x of chrono) { b += x.amount; x.bal = round(b, dp); } a.open = 0; }
    a.balKind = anchor || opening ? 'balance' : 'running';
    a.chrono = chrono;
    if (!a.from && chrono.length) a.from = chrono[0].date;
    if (!a.to && chrono.length) a.to = chrono[chrono.length - 1].date;
  }
  return S;
}
function parse(text, name = '', order) {
  const e = String(name).toLowerCase().split('.').pop();
  const looksOfx = /<OFX[\s>]/i.test(text.slice(0, 65536)) || /^\s*OFXHEADER\s*:/i.test(text);
  const S = e === 'qif' && !looksOfx ? parseQif(text, order) : looksOfx ? parseOfx(text) : parseQif(text, order);
  return finish(S);
}
function open(buf, name) {
  const b = new Uint8Array(buf);
  /* OFX 1's header names its character set (CHARSET:1252, ENCODING:UTF-8); otherwise UTF-8 if it is, else Windows-1252 */
  const head = new TextDecoder('latin1').decode(b.subarray(0, 600));
  const enc = /ENCODING:\s*UTF-?8/i.test(head) || /encoding=["']utf-8/i.test(head) ? 'utf-8' : (/CHARSET:\s*(\d{3,4})/i.exec(head) || [])[1] ? `windows-${/CHARSET:\s*(\d{3,4})/i.exec(head)[1]}` : /CHARSET:\s*ISO-?8859-?1/i.test(head) ? 'iso-8859-1' : '';
  let text;
  if (enc === 'utf-8') { try { text = new TextDecoder('utf-8', { fatal: true }).decode(b); } catch { text = R.oxml.decode(b, 'windows-1252'); } }
  else text = R.oxml.decode(b, enc || 'windows-1252');
  let S;
  try { S = parse(text, name); } catch (e) { throw /^not_(ofx|qif)$/.test(e && e.message) ? new Error(t("This isn't a bank statement StellarVisor can read (OFX, QFX or QIF).")) : e; }
  S.text = text; S.name = name;
  if (!S.accounts.length) throw new Error(t('This statement has no transactions.'));
  return S;
}

/* ---------- what the table, the months and the breakdown show ---------- */
const fold = s => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
/* a payee as a bank writes it: "CARD 1234 COFFEE ORBIT 12/03" and "COFFEE ORBIT*88" are the same place */
const payeeKey = s => fold(s).replace(/\b(card|tarjeta|carte|compra|purchase|pos|cb|debit|achat)\b/g, ' ').replace(/[*#].*$/, '').replace(/\b\d[\d/.:-]*\b/g, ' ').replace(/[^\p{L}\p{N}&]+/gu, ' ').trim() || fold(s).trim();
function months(txs, dp = 2) {
  const m = new Map();
  for (const x of txs) {
    const k = (x.date || '').slice(0, 7) || '—';
    const o = m.get(k) || { key: k, in: 0, out: 0, n: 0 };
    if (x.amount >= 0) o.in += x.amount; else o.out -= x.amount;
    o.n++; m.set(k, o);
  }
  return [...m.values()].sort((a, b) => byIso(a.key, b.key)).map(o => ({ ...o, in: round(o.in, dp), out: round(o.out, dp), net: round(o.in - o.out, dp) }));
}
/* where the money went and came from: by category when the file has them (QIF), by payee otherwise; splits count apart */
function breakdown(txs, by, dp = 2) {
  const out = new Map(), inc = new Map();
  const add = (label, key, amt) => { const m = amt < 0 ? out : inc, o = m.get(key) || { label, sum: 0, n: 0 }; o.sum += Math.abs(amt); o.n++; m.set(key, o); };
  for (const x of txs) {
    if (by === 'cat') {
      if (x.splits && x.splits.length) for (const s of x.splits) add(s.cat || t('No category'), fold(s.cat) || '\u0000', s.amount);
      else add(x.cat || t('No category'), fold(x.cat) || '\u0000', x.amount);
    } else add(x.payee || t('No payee'), payeeKey(x.payee) || '\u0000', x.amount);
  }
  const list = m => [...m.values()].map(o => ({ ...o, sum: round(o.sum, dp) })).sort((a, b) => b.sum - a.sum);
  return { out: list(out), in: list(inc) };
}
function toCsv(rows, S) {
  const head = [t('Date'), t('Account'), t('Payee'), t('Memo'), t('Category'), t('Amount'), t('Currency'), t('Balance'), t('Type'), t('Number'), t('Transaction ID')];
  return R.oxml.csv([head, ...rows.map(({ x, a }) => [x.date, acctName(a, S), x.payee, x.memo, x.cat || (x.splits || []).map(s => s.cat).join(' | '), x.amount.toFixed(digitsOf(x.cur || a.currency)), x.cur || a.currency, x.bal != null ? x.bal.toFixed(digitsOf(a.currency)) : '', x.type, x.num, x.id])]);
}

/* ---------- on the sheet ---------- */
const loc = () => (R.i18n ? R.i18n.locale : 'en-US');
const ICON = n => (R.ic ? R.ic(n) : '');
/* an amount in its currency, as js/oxml.js writes it, with each language's and currency's formatter kept: making one
   costs about a hundred times what using it does, and a statement shows thousands of amounts (and a search for an
   amount writes every one of them) */
const fmts = new Map();
function money(n, cur) {
  if (n == null || !isFinite(n)) return '—';
  const key = `${loc()}|${cur || ''}`;
  let f = fmts.get(key);
  if (!f) {
    if (cur && /^[A-Z]{3}$/.test(cur)) { try { const nf = new Intl.NumberFormat(loc(), { style: 'currency', currency: cur }); f = v => nf.format(v); } catch { /* not a currency the system knows */ } }
    if (!f) { const nf = new Intl.NumberFormat(loc(), { minimumFractionDigits: 2, maximumFractionDigits: 2 }); f = cur ? v => `${nf.format(v)} ${cur}` : v => nf.format(v); }
    fmts.set(key, f);
  }
  return f(n);
}
/* dates the same way (toLocaleDateString makes a formatter on every call too) */
/* payees sorted with one collator per language (localeCompare with options makes one at every comparison) */
const payees = () => { const k = `${loc()}|#coll`; let c = fmts.get(k); if (!c) { c = new Intl.Collator(loc(), { sensitivity: 'base' }); fmts.set(k, c); } return c; };
const dateFmt = (key, o) => { const k = `${loc()}|${key}`; let f = fmts.get(k); if (!f) { f = new Intl.DateTimeFormat(loc(), o); fmts.set(k, f); } return f; };
const dayText = iso => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || ''); return m ? dateFmt('D|day', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], 12))) : iso || '—'; };
const monthText = k => { const m = /^(\d{4})-(\d{2})$/.exec(k); return m ? dateFmt('D|month', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(Date.UTC(+m[1], +m[2] - 1, 15))) : k; };
const TYPES = () => ({ checking: t('Current account'), savings: t('Savings account'), card: t('Credit card'), credit: t('Credit line'), investment: t('Investment account'), cash: t('Cash'), account: t('Account') });
/* an account by its kind and the end of its number ("Current account •••• 1332"), or by its own name (QIF's) */
const acctName = (a, S) => {
  const kind = TYPES()[a.type] || t('Account'), id = String(a.id || '');
  if (id && !/^[\dA-Z\s-]{6,}$/.test(id)) return id;
  return [kind, id ? (id.replace(/\s/g, '').length > 8 ? `•••• ${id.replace(/\s/g, '').slice(-4)}` : id) : ''].filter(Boolean).join(' ') || (S && S.name) || '';
};
const ROWS = 1500;
function render(d, ctx) {
  const S = d.view, ui = d.ui || (d.ui = { acct: S.accounts.length > 1 ? -1 : 0, q: '', tab: 'tx', by: S.accounts.some(a => a.txs.some(x => x.cat || (x.splits && x.splits.length))) ? 'cat' : 'payee', sort: 'date', dir: -1, more: 0 });
  const accts = ui.acct < 0 ? S.accounts : [S.accounts[ui.acct]];
  const curs = [...new Set(accts.map(a => a.currency).filter(Boolean))];
  ctx.body.className = 'pages';
  ctx.body.innerHTML = `<div class="pg md-body wide bank-pg">
    <header class="bk-head">
      <div class="bk-row">
        ${S.accounts.length > 1 ? `<select class="wsel bk-acct" aria-label="${esc(t('Account'))}"><option value="-1"${ui.acct < 0 ? ' selected' : ''}>${esc(t('All accounts ({n})', { n: S.accounts.length }))}</option>${S.accounts.map((a, i) => `<option value="${i}"${ui.acct === i ? ' selected' : ''}>${esc(acctName(a, S))}</option>`).join('')}</select>`
          : `<b class="bk-name">${ICON('db')}${esc(acctName(S.accounts[0], S))}</b>`}
        <label class="lg-q bk-q">${ICON('search')}<input type="search" placeholder="${esc(t('Find a payee, memo or amount'))}" value="${esc(ui.q)}" spellcheck="false" aria-label="${esc(t('Find a payee, memo or amount'))}"></label>
        <span class="bk-count" aria-live="polite"></span><span class="sb-sp"></span>
        ${S.fmt === 'QIF' && !S.orderSure ? `<label class="bk-ord">${t('Dates')} <select class="wsel" data-bkord aria-label="${esc(t('How the dates are written'))}"><option value="mdy"${S.order === 'mdy' ? ' selected' : ''}>${t('month/day/year')}</option><option value="dmy"${S.order === 'dmy' ? ' selected' : ''}>${t('day/month/year')}</option></select></label>` : ''}
        <button class="btn sec sm" data-bkcsv>${ICON('down')}${t('Export as CSV')}</button>
      </div>
      <div class="bk-row"><div class="seg bk-seg" role="tablist" aria-label="${esc(t('View'))}"><i class="ind"></i>${[['tx', t('Transactions')], ['months', t('Months')], ['where', t('Breakdown')]].map(([k, l]) => `<button role="tab" data-bktab="${k}" aria-selected="${ui.tab === k}" class="${ui.tab === k ? 'on' : ''}">${l}</button>`).join('')}</div>
        <span class="bk-fmt">${esc(S.fmt)}${curs.length === 1 ? ` · ${esc(curs[0])}` : ''}${S.accounts[0] && S.accounts[0].org ? ` · ${esc(S.accounts[0].org)}` : ''}</span></div>
    </header>
    <div class="bk-sum"></div>
    <div class="bk-main"></div>
  </div>`;
  const root = ctx.body.querySelector('.bank-pg');
  requestAnimationFrame(() => { const s = root.querySelector('.bk-seg'); R.oxml.seg(s, true); });
  const sel = root.querySelector('.bk-acct');
  if (sel) sel.addEventListener('change', () => { ui.acct = +sel.value; ui.more = 0; R.sound && R.sound('tab_switch'); ctx.redraw(); });
  const ord = root.querySelector('[data-bkord]');
  if (ord) ord.addEventListener('change', () => { try { const N = parse(S.text, S.name, ord.value); N.text = S.text; N.name = S.name; d.view = N; } catch { /* the same file: it read before */ } R.sound && R.sound('tab_switch'); ctx.redraw(); });
  const q = root.querySelector('.bk-q input'); let qt = 0;
  q.addEventListener('input', () => { clearTimeout(qt); qt = setTimeout(() => { if (!root.isConnected) return; ui.q = q.value; ui.more = 0; paint(d, ctx, root); }, 90); });
  root.addEventListener('click', e => {
    const tb = e.target.closest('[data-bktab]'); if (tb) { if (ui.tab === tb.dataset.bktab) return; ui.tab = tb.dataset.bktab; R.sound && R.sound('tab_switch'); root.querySelectorAll('[data-bktab]').forEach(b => { const on = b === tb; b.classList.toggle('on', on); b.setAttribute('aria-selected', on); }); R.oxml.seg(tb.parentElement); paint(d, ctx, root); ctx.top(); return; }
    const so = e.target.closest('[data-bksort]'); if (so) { const k = so.dataset.bksort; ui.dir = ui.sort === k ? -ui.dir : k === 'payee' ? 1 : -1; ui.sort = k; R.sound && R.sound('tab_switch'); paint(d, ctx, root); root.querySelector(`[data-bksort="${k}"]`)?.focus({ preventScroll: true }); return; }
    const by = e.target.closest('[data-bkby]'); if (by) { ui.by = by.dataset.bkby; R.sound && R.sound('tab_switch'); paint(d, ctx, root); return; }
    if (e.target.closest('[data-bkmore]')) { ui.more++; R.sound && R.sound('click'); paint(d, ctx, root); return; }
    const mo = e.target.closest('[data-bkmonth]'); if (mo) { ui.tab = 'tx'; ui.q = ''; q.value = ''; ui.jump = mo.dataset.bkmonth; R.sound && R.sound('navigate'); root.querySelectorAll('[data-bktab]').forEach(b => { const on = b.dataset.bktab === 'tx'; b.classList.toggle('on', on); b.setAttribute('aria-selected', on); }); R.oxml.seg(root.querySelector('.bk-seg')); paint(d, ctx, root); return; }
    if (e.target.closest('[data-bkcsv]')) { const rows = filtered(S, ui); ctx.save(new TextEncoder().encode(toCsv(rows, S)), `${d.name.replace(/\.[^.]+$/, '')}.csv`, { name: 'CSV', extensions: ['csv'] }, 'text/csv'); }
  });
  return paint(d, ctx, root);
}
/* the transactions of the account(s) on screen that match the search */
function filtered(S, ui) {
  const accts = ui.acct < 0 ? S.accounts.map((a, i) => [a, i]) : [[S.accounts[ui.acct], ui.acct]];
  const fq = fold(ui.q.trim()), digits = fq.replace(/[^\d.,-]/g, '');
  const hit = (x, a) => !fq || fold(`${x.payee} ${x.memo} ${x.cat} ${(x.splits || []).map(s => `${s.cat} ${s.memo}`).join(' ')} ${x.num} ${x.date}`).includes(fq) || (digits.length > 1 && /\d/.test(digits) && (Math.abs(x.amount).toFixed(digitsOf(x.cur || a.currency)).includes(digits.replace(',', '.').replace(/^-/, '')) || money(x.amount, a.currency).includes(ui.q.trim())));
  const out = [];
  for (const [a] of accts) for (const x of a.chrono) if (hit(x, a)) out.push({ x, a });
  return out;
}
function paint(d, ctx, root) {
  const S = d.view, ui = d.ui, rows = filtered(S, ui), accts = ui.acct < 0 ? S.accounts : [S.accounts[ui.acct]];
  const curs = [...new Set(accts.map(a => a.currency))], cur = curs.length === 1 ? curs[0] : '', M = n => esc(money(n, cur));
  /* sums in the currency's decimals (several currencies: the most any of them has, so nothing is cut) */
  const dp = Math.max(0, ...curs.map(digitsOf)), rd = n => round(n, dp);
  const inSum = rd(rows.reduce((s, r) => s + Math.max(0, r.x.amount), 0)), outSum = rd(rows.reduce((s, r) => s + Math.min(0, r.x.amount), 0));
  const dates = rows.map(r => r.x.date).filter(Boolean).sort();
  const one = accts.length === 1 ? accts[0] : null;
  const bal = one ? (one.ledger ? one.ledger.amount : one.chrono.length && one.balKind === 'balance' ? one.chrono[one.chrono.length - 1].bal : null) : null;
  root.querySelector('.bk-count').textContent = ui.q ? (rows.length === 1 ? t('{n} transaction', { n: 1 }) : t('{n} transactions', { n: R.num(rows.length) })) : '';
  root.querySelector('.bk-sum').innerHTML = `
    ${bal != null ? `<div class="bk-card"><small>${one.ledger ? (one.ledger.date ? t('Balance on {date}', { date: esc(dayText(one.ledger.date)) }) : t('Balance')) : t('Balance')}</small><b class="${bal < 0 ? 'neg' : ''}">${M(bal)}</b></div>` : ''}
    <div class="bk-card"><small>${t('Money in')}</small><b class="pos">${M(inSum)}</b></div>
    <div class="bk-card"><small>${t('Money out')}</small><b class="neg">${M(-outSum)}</b></div>
    <div class="bk-card"><small>${t('Net')}</small><b class="${inSum + outSum < 0 ? 'neg' : 'pos'}">${M(rd(inSum + outSum))}</b></div>
    <div class="bk-card"><small>${t('Period')}</small><b class="sm">${dates.length ? `${esc(dayText(dates[0]))} – ${esc(dayText(dates[dates.length - 1]))}` : '—'}</b></div>`;
  const main = root.querySelector('.bk-main');
  let toc = [];
  if (!rows.length) main.innerHTML = `<div class="es es-sm"><b>${ui.q ? t('Nothing found') : t('No transactions')}</b><p>${ui.q ? t('No transaction matches the search.') : t('This statement has no transactions.')}</p></div>`;
  else if (ui.tab === 'months') {
    const ms = months(rows.map(r => r.x), dp), max = Math.max(1, ...ms.map(m => Math.max(m.in, m.out)));
    main.innerHTML = `<div class="bk-chart" role="img" aria-label="${esc(t('Money in and out per month'))}">${ms.map(m => `<div class="bk-col" title="${esc(monthText(m.key))}"><span class="bk-bars"><i class="in" style="height:${(m.in / max * 100).toFixed(1)}%"></i><i class="out" style="height:${(m.out / max * 100).toFixed(1)}%"></i></span><small>${esc(monthText(m.key).replace(/\s+\d{4}$/, '').slice(0, 3))}</small></div>`).join('')}</div>
      <p class="bk-legend"><i class="in"></i>${t('Money in')}<i class="out"></i>${t('Money out')}</p>
      <table class="bk-t bk-months"><thead><tr><th scope="col">${t('Month')}</th><th scope="col" class="r">${t('Money in')}</th><th scope="col" class="r">${t('Money out')}</th><th scope="col" class="r">${t('Net')}</th><th scope="col" class="r">${t('Transactions')}</th></tr></thead>
      <tbody>${ms.slice().reverse().map(m => `<tr id="bk-m-${m.key}"><th scope="row"><button class="bk-link" data-bkmonth="${m.key}">${esc(monthText(m.key))}</button></th><td class="r pos">${M(m.in)}</td><td class="r neg">${M(-m.out)}</td><td class="r ${m.net < 0 ? 'neg' : 'pos'}">${M(m.net)}</td><td class="r">${R.num(m.n)}</td></tr>`).join('')}</tbody></table>`;
    toc = ms.slice().reverse().map(m => ({ lv: 1, text: monthText(m.key), id: `bk-m-${m.key}` }));
  } else if (ui.tab === 'where') {
    const hasCat = rows.some(r => r.x.cat || (r.x.splits && r.x.splits.length));
    const by = hasCat ? ui.by : 'payee', B = breakdown(rows.map(r => r.x), by, dp);
    const list = (items, total, cls) => { const top = items.slice(0, 14), rest = items.slice(14), max = Math.max(1, ...top.map(o => o.sum)); return `<ol class="bk-where">${top.map(o => `<li><span class="bk-wl"><b>${esc(o.label)}</b><small>${o.n === 1 ? t('{n} transaction', { n: 1 }) : t('{n} transactions', { n: R.num(o.n) })}</small></span><span class="bk-wb"><i class="${cls}" style="width:${(o.sum / max * 100).toFixed(1)}%"></i></span><span class="bk-wv">${M(o.sum)}<small>${total ? `${R.num(o.sum / total * 100, 0)} %` : ''}</small></span></li>`).join('')}${rest.length ? `<li class="bk-rest"><span class="bk-wl"><b>${t('{n} more', { n: R.num(rest.length) })}</b></span><span></span><span class="bk-wv">${M(rd(rest.reduce((s, o) => s + o.sum, 0)))}</span></li>` : ''}</ol>`; };
    main.innerHTML = `${hasCat ? `<div class="bk-by" role="group" aria-label="${esc(t('Group by'))}"><button class="btn ${by === 'cat' ? 'pri' : 'sec'} sm" data-bkby="cat" aria-pressed="${by === 'cat'}">${t('By category')}</button><button class="btn ${by === 'payee' ? 'pri' : 'sec'} sm" data-bkby="payee" aria-pressed="${by === 'payee'}">${t('By payee')}</button></div>` : ''}
      <div class="bk-two"><section id="bk-out"><h3>${t('Where the money went')}</h3>${B.out.length ? list(B.out, -outSum, 'out') : `<p class="bk-faint">${t('Nothing went out.')}</p>`}</section>
      <section id="bk-in"><h3>${t('Where it came from')}</h3>${B.in.length ? list(B.in, inSum, 'in') : `<p class="bk-faint">${t('Nothing came in.')}</p>`}</section></div>`;
    toc = [{ lv: 1, text: t('Where the money went'), id: 'bk-out' }, { lv: 1, text: t('Where it came from'), id: 'bk-in' }];
  } else {
    const k = ui.sort, dir = ui.dir;
    const sorted = rows.slice().sort((a, b) => dir * (k === 'amount' ? a.x.amount - b.x.amount : k === 'payee' ? payees().compare(String(a.x.payee), String(b.x.payee)) : byIso(a.x.date || '', b.x.date || '') || a.x.i - b.x.i));
    const shown = sorted.slice(0, ROWS * (ui.more + 1)), multi = accts.length > 1, cats = rows.some(r => r.x.cat || (r.x.splits && r.x.splits.length));
    const balHead = one ? (one.balKind === 'balance' ? t('Balance') : t('Running total')) : '';
    const th = (key, label, cls = '') => `<th scope="col" class="${cls}" aria-sort="${k === key ? (dir > 0 ? 'ascending' : 'descending') : 'none'}"><button class="bk-sort${k === key ? (dir > 0 ? ' asc' : ' desc') : ''}" data-bksort="${key}">${label}</button></th>`;
    let lastMonth = '', html = '';
    for (const { x, a } of shown) {
      const mk = (x.date || '').slice(0, 7), id = k === 'date' && mk !== lastMonth ? ` id="bk-t-${mk}"` : ''; lastMonth = mk;
      const c = a.currency, cat = x.cat || (x.splits && x.splits.length ? x.splits.map(s => s.cat).filter(Boolean).join(', ') : '');
      html += `<tr${id}><td class="dt">${esc(dayText(x.date))}</td><td class="py"><b>${esc(x.payee || '—')}</b>${x.memo ? `<small>${esc(x.memo)}</small>` : ''}${multi ? `<small class="bk-faint">${esc(acctName(a, S))}</small>` : ''}</td>${cats ? `<td class="ct">${cat ? `<span class="bk-chip">${esc(cat)}</span>` : ''}</td>` : ''}<td class="r ${x.amount < 0 ? 'neg' : 'pos'}">${esc(money(x.amount, x.cur || c))}</td>${one ? `<td class="r bl">${x.bal != null ? esc(money(x.bal, c)) : ''}</td>` : ''}</tr>`;
    }
    main.innerHTML = `<div class="bk-tw"><table class="bk-t bk-tx"><thead><tr>${th('date', t('Date'))}${th('payee', t('Payee and memo'))}${cats ? `<th scope="col">${t('Category')}</th>` : ''}${th('amount', t('Amount'), 'r')}${one ? `<th scope="col" class="r">${balHead}</th>` : ''}</tr></thead><tbody>${html}</tbody></table></div>
      ${sorted.length > shown.length ? `<p class="bk-more"><span>${t('Showing {n} of {total} transactions.', { n: R.num(shown.length), total: R.num(sorted.length) })}</span><button class="btn sec sm" data-bkmore>${t('Show more')}</button></p>` : ''}`;
    if (k === 'date') toc = [...new Set(shown.map(r => (r.x.date || '').slice(0, 7)))].filter(Boolean).map(mk => ({ lv: 1, text: monthText(mk), id: `bk-t-${mk}` }));
    if (ui.jump) { const el = main.querySelector(`#bk-t-${ui.jump}`); ui.jump = null; if (el) requestAnimationFrame(() => el.scrollIntoView({ block: 'start' })); }
  }
  const n = S.accounts.reduce((s, a) => s + a.txs.length, 0);
  const stats = [[R.num(n), n === 1 ? t('transaction') : t('transactions')], [R.num(S.accounts.length), S.accounts.length === 1 ? t('account') : t('accounts')], [S.fmt.split(' ')[0], t('format'), S.fmt]];
  ctx.meta({ stats, toc });
  ctx.refind();
  return { stats, toc };
}

/* ---------- the preview's samples: three months of a current account, as OFX 1 (SGML) or QIF ---------- */
function sampleTxs() {
  const out = [], P = [['Salary · Stellar Studio', 2850, 'Salary'], ['Rent · Calle Mayor 12', -950, 'Housing'], ['Electricity · Luz Verde', -62.4, 'Utilities'], ['Phone · Orbit Mobile', -19.99, 'Utilities'],
    ['Grocery Market', -84.35, 'Food'], ['Coffee Orbit', -3.6, 'Eating out'], ['Train tickets · Renfe', -27.8, 'Transport'], ['Bookshop Lighthouse', -21.9, 'Leisure'], ['Grocery Market', -46.1, 'Food'],
    ['Cinema Nova', -18, 'Leisure'], ['Gym Polaris', -34.9, 'Health'], ['Transfer from Marta Gil', 45, 'Transfers'], ['Pharmacy Sol', -12.75, 'Health'], ['Restaurant El Faro', -58.2, 'Eating out'], ['Coffee Orbit', -4.1, 'Eating out']];
  let seed = 11; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (const [y, m] of [[2026, 9], [2026, 10], [2026, 11]]) {
    P.forEach(([payee, a, cat], i) => {
      const d = Math.min(28, 1 + Math.round(i * 1.9 + rnd() * 2)), amt = Math.abs(a) > 500 ? a : r2(a * (0.8 + rnd() * 0.5));
      out.push({ date: `${y}-${pad(m)}-${pad(d)}`, amount: amt, payee, cat, memo: i === 0 ? `Payroll ${y}/${pad(m)}` : i === 1 ? 'Monthly rent' : '' });
    });
  }
  return out.sort((a, b) => byIso(a.date, b.date));
}
function sample(name = '') {
  const txs = sampleTxs(), qif = /\.qif$/i.test(name);
  if (qif) {
    const d = s => { const [y, m, dd] = s.split('-'); return `${+m}/${+dd}'${y.slice(2)}`; };
    return new TextEncoder().encode(`!Type:Bank\nD${d('2026-09-01')}\nT1,520.00\nPOpening Balance\nL[Current account]\n^\n${txs.map(x => `D${d(x.date)}\nT${x.amount.toFixed(2)}\nP${x.payee}\n${x.memo ? `M${x.memo}\n` : ''}L${x.cat}\n^\n`).join('')}`).buffer;
  }
  const ofxDt = s => `${s.replace(/-/g, '')}120000`;
  const total = r2(1520 + txs.reduce((s, x) => s + x.amount, 0));
  const body = txs.map((x, i) => `<STMTTRN>\n<TRNTYPE>${x.amount < 0 ? 'DEBIT' : 'CREDIT'}\n<DTPOSTED>${ofxDt(x.date)}\n<TRNAMT>${x.amount.toFixed(2)}\n<FITID>2026${String(i + 1).padStart(5, '0')}\n<NAME>${x.payee.replace(/&/g, '&amp;')}\n${x.memo ? `<MEMO>${x.memo}\n` : ''}</STMTTRN>`).join('\n');
  return new TextEncoder().encode(`OFXHEADER:100\nDATA:OFXSGML\nVERSION:102\nSECURITY:NONE\nENCODING:USASCII\nCHARSET:1252\nCOMPRESSION:NONE\nOLDFILEUID:NONE\nNEWFILEUID:NONE\n\n<OFX>\n<SIGNONMSGSRSV1>\n<SONRS>\n<STATUS>\n<CODE>0\n<SEVERITY>INFO\n</STATUS>\n<DTSERVER>20261201080000\n<LANGUAGE>ENG\n<FI>\n<ORG>Stellar Bank\n<FID>1234\n</FI>\n</SONRS>\n</SIGNONMSGSRSV1>\n<BANKMSGSRSV1>\n<STMTTRNRS>\n<TRNUID>1\n<STATUS>\n<CODE>0\n<SEVERITY>INFO\n</STATUS>\n<STMTRS>\n<CURDEF>EUR\n<BANKACCTFROM>\n<BANKID>STELLARB\n<ACCTID>ES7621000418450200051332\n<ACCTTYPE>CHECKING\n</BANKACCTFROM>\n<BANKTRANLIST>\n<DTSTART>20260901\n<DTEND>20261130\n${body}\n</BANKTRANLIST>\n<LEDGERBAL>\n<BALAMT>${total.toFixed(2)}\n<DTASOF>20261130120000\n</LEDGERBAL>\n</STMTRS>\n</STMTTRNRS>\n</BANKMSGSRSV1>\n</OFX>\n`).buffer;
}

R.bank = { amount, digitsOf, parse, parseOfx, parseQif, open, months, breakdown, toCsv, payeeKey, render, sample };
})();
