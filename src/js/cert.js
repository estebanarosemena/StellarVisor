/* StellarVisor · certificates and keys (.cer, .crt, .der, .pem, .p7b, .p7c, .csr, .pub, .key).
   A reader of its own: ASN.1 DER (and BER's indefinite lengths, as some .p7b files have them) with every length and
   every level checked, so a damaged file says so instead of hanging. It reads X.509 certificates (who it belongs to,
   who issued it, when it is valid, its key, the names it covers, its usages and extensions, fingerprints), chains in
   PEM or PKCS#7 (put in order from the certificate to its root), signing requests (PKCS#10), revocation lists (a
   summary), public keys (SubjectPublicKeyInfo, PKCS#1, OpenSSH and RFC 4716). A private key is never shown, kept or
   exported: only enough of it is read to say what kind of key it is, and those bytes are wiped at once.
   js/pe.js lends this reader the signatures of Windows programs (R.cert.pkcs7, R.cert.card). The parsers are pure
   (tools/test.mjs); a small DER writer (R.cert.der) makes the preview's sample chain and pe.js's signed sample. */
'use strict';
(() => {
const R = window.R = window.R || {};
const t = (s, v) => R.t(s, v);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const loc = () => (R.i18n ? R.i18n.locale : 'en-US');
const ICON = n => (R.ic ? R.ic(n) : '');

/* ---------- ASN.1 (DER, and BER's indefinite lengths) ---------- */
const MAX_NODES = 200000, MAX_DEPTH = 40;
/* one element at `at` (and everything inside it): { tag, cls (0 universal, 1 application, 2 context, 3 private), cons,
   start, cs..ce (its content), end, kids, b (the bytes) }. A length past its parent, a tag too long or a structure too
   deep is a RangeError: the file is damaged */
function asn1(u8, at = 0, limit = u8.length) {
  let count = 0;
  const node = (pos, lim, depth) => {
    if (depth > MAX_DEPTH) throw new RangeError('asn1: too deep');
    if (++count > MAX_NODES) throw new RangeError('asn1: too many elements');
    if (pos + 2 > lim) throw new RangeError('asn1: truncated');
    const start = pos; let b = u8[pos++];
    const cls = b >> 6, cons = !!(b & 0x20); let tag = b & 0x1f;
    if (tag === 0x1f) { tag = 0; let k = 0; do { if (pos >= lim || ++k > 4) throw new RangeError('asn1: bad tag'); b = u8[pos++]; tag = tag * 128 + (b & 0x7f); } while (b & 0x80); }
    if (pos >= lim) throw new RangeError('asn1: truncated');
    let len = u8[pos++], indef = false;
    if (len === 0x80) { if (!cons) throw new RangeError('asn1: indefinite primitive'); indef = true; }
    else if (len & 0x80) { const n = len & 0x7f; if (n > 4 || pos + n > lim) throw new RangeError('asn1: bad length'); len = 0; for (let i = 0; i < n; i++) len = len * 256 + u8[pos++]; }
    const n = { tag, cls, cons, start, cs: pos, ce: 0, end: 0, kids: null, b: u8 };
    if (indef) {
      n.kids = []; let p = pos;
      for (;;) {
        if (p + 2 > lim) throw new RangeError('asn1: truncated');
        if (u8[p] === 0 && u8[p + 1] === 0) { n.ce = p; n.end = p + 2; break; }
        const k = node(p, lim, depth + 1); n.kids.push(k); p = k.end;
      }
    } else {
      if (pos + len > lim) throw new RangeError('asn1: length past the end');
      n.ce = pos + len; n.end = n.ce;
      if (cons) { n.kids = []; let p = pos; while (p < n.ce) { const k = node(p, n.ce, depth + 1); n.kids.push(k); p = k.end; } }
    }
    return n;
  };
  return node(at, limit, 0);
}
const isSeq = n => !!n && n.cls === 0 && n.tag === 16 && n.cons;
const isSet = n => !!n && n.cls === 0 && n.tag === 17 && n.cons;
const isCtx = (n, k) => !!n && n.cls === 2 && n.tag === k;
const kid = (n, i) => (n && n.kids ? n.kids[i] : undefined);
/* the content's bytes (a constructed string, as BER allows, is its pieces joined) */
function bytes(n) {
  if (!n) return new Uint8Array(0);
  if (n.cons && n.cls === 0 && (n.tag === 4 || n.tag === 3) && n.kids) { const p = n.kids.map(bytes), o = new Uint8Array(p.reduce((s, x) => s + x.length, 0)); let i = 0; for (const x of p) { o.set(x, i); i += x.length; } return o; }
  return n.b.subarray(n.cs, n.ce);
}
const derOf = n => n.b.subarray(n.start, n.end);
/* the bytes as a text of one character each. Short ones (names, a key's type) at once; long ones widened to 16 bits a
   megabyte at a time and read by the browser's UTF-16 decoder (no byte can make a surrogate or a BOM of it). Spreading
   them 8 KB at a time into String.fromCharCode was 10 to 17 times slower (30 MB: 4.4 s, now 0.27 s) */
const U16 = new TextDecoder('utf-16le');
const latin1 = b => {
  if (b.length <= 1024) return String.fromCharCode.apply(null, b);
  const w = new Uint16Array(Math.min(b.length, 1 << 20)); let s = '';
  for (let i = 0; i < b.length; i += w.length) { const n = Math.min(w.length, b.length - i); w.set(b.subarray(i, i + n)); s += U16.decode(w.subarray(0, n)); }
  return s;
};
const hex = (b, sep = '') => Array.from(b, x => x.toString(16).padStart(2, '0').toUpperCase()).join(sep);
function oid(n) {
  const b = n && n.cls === 0 && n.tag === 6 ? bytes(n) : null; if (!b || !b.length) return '';
  const arcs = []; let v = 0n;
  for (let i = 0; i < b.length; i++) {
    v = (v << 7n) | BigInt(b[i] & 0x7f);
    if (!(b[i] & 0x80)) { if (!arcs.length) { const f = v < 40n ? 0n : v < 80n ? 1n : 2n; arcs.push(f, v - f * 40n); } else arcs.push(v); v = 0n; }
  }
  return arcs.join('.');
}
function str(n) {
  if (!n) return '';
  const b = bytes(n);
  if (n.cls !== 0) return latin1(b);
  if (n.tag === 12) return new TextDecoder().decode(b);
  if (n.tag === 30) { let s = ''; for (let i = 0; i + 1 < b.length; i += 2) s += String.fromCharCode(b[i] << 8 | b[i + 1]); return s; }
  if (n.tag === 28) { let s = ''; for (let i = 0; i + 3 < b.length; i += 4) { const c = (b[i] << 24 | b[i + 1] << 16 | b[i + 2] << 8 | b[i + 3]) >>> 0; s += c < 0x110000 ? String.fromCodePoint(c) : '?'; } return s; }
  /* PrintableString, IA5String, T61String…: one byte a character; raw UTF-8 in them (it happens) is read as UTF-8 */
  try { return new TextDecoder('utf-8', { fatal: true }).decode(b); } catch { return latin1(b); }
}
/* UTCTime (YYMMDDHHMM[SS]Z, years 1950 to 2049) and GeneralizedTime (YYYYMMDDHHMM[SS][.fff]Z, or with an offset) */
function time(n) {
  if (!n || n.cls !== 0 || (n.tag !== 23 && n.tag !== 24)) return null;
  const s = latin1(bytes(n)).trim();
  const m = (n.tag === 23 ? /^(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})?(?:\.\d+)?(Z|[+-]\d{4})?$/ : /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})?(\d{2})?(?:[.,]\d+)?(Z|[+-]\d{4})?$/).exec(s);
  if (!m) return null;
  let y = +m[1]; if (n.tag === 23) y += y < 50 ? 2000 : 1900;
  let ms = Date.UTC(y, +m[2] - 1, +m[3], +m[4], +(m[5] || 0), +(m[6] || 0));
  if (m[7] && m[7] !== 'Z') { const sign = m[7][0] === '-' ? -1 : 1; ms -= sign * (+m[7].slice(1, 3) * 60 + +m[7].slice(3)) * 60000; }
  const d = new Date(ms); return isNaN(d) ? null : d;
}
/* an INTEGER: its bytes without the sign's leading zero, and how many bits it has */
const intBytes = n => { let b = bytes(n); while (b.length > 1 && b[0] === 0) b = b.subarray(1); return b; };
const bitLen = b => { let i = 0; while (i < b.length && b[i] === 0) i++; if (i >= b.length) return 0; return (b.length - i - 1) * 8 + (32 - Math.clz32(b[i])); };
const intNum = n => { const b = bytes(n); if (!b.length || b.length > 6) return null; let v = b[0] & 0x80 ? -1 : 0; for (const x of b) v = v * 256 + x; return v; };
const sameBytes = (a, b) => { if (!a || !b || a.length !== b.length) return false; for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false; return true; };

/* ---------- names of object identifiers ---------- */
const ATTR = {
  '2.5.4.3': 'CN', '2.5.4.6': 'C', '2.5.4.7': 'L', '2.5.4.8': 'ST', '2.5.4.9': 'STREET', '2.5.4.10': 'O', '2.5.4.11': 'OU', '2.5.4.5': 'SERIALNUMBER',
  '2.5.4.12': 'T', '2.5.4.42': 'GN', '2.5.4.4': 'SN', '2.5.4.15': 'businessCategory', '2.5.4.17': 'postalCode', '2.5.4.97': 'organizationIdentifier', '2.5.4.43': 'initials',
  '2.5.4.65': 'pseudonym', '1.2.840.113549.1.9.1': 'E', '0.9.2342.19200300.100.1.25': 'DC', '0.9.2342.19200300.100.1.1': 'UID',
  '1.3.6.1.4.1.311.60.2.1.3': 'jurisdictionC', '1.3.6.1.4.1.311.60.2.1.2': 'jurisdictionST', '1.3.6.1.4.1.311.60.2.1.1': 'jurisdictionL',
};
const ATTR_LABEL = () => ({ CN: t('Common name'), O: t('Organization'), OU: t('Organizational unit'), C: t('Country'), ST: t('State or province'), L: t('Locality'), E: t('Email'), SERIALNUMBER: t('Serial number'), STREET: t('Street') });
const ALG = {
  '1.2.840.113549.1.1.1': 'RSA', '1.2.840.113549.1.1.4': 'MD5 with RSA', '1.2.840.113549.1.1.5': 'SHA-1 with RSA', '1.2.840.113549.1.1.10': 'RSA-PSS',
  '1.2.840.113549.1.1.11': 'SHA-256 with RSA', '1.2.840.113549.1.1.12': 'SHA-384 with RSA', '1.2.840.113549.1.1.13': 'SHA-512 with RSA', '1.2.840.113549.1.1.14': 'SHA-224 with RSA',
  '1.2.840.10045.2.1': 'EC', '1.2.840.10045.4.1': 'ECDSA with SHA-1', '1.2.840.10045.4.3.2': 'ECDSA with SHA-256', '1.2.840.10045.4.3.3': 'ECDSA with SHA-384', '1.2.840.10045.4.3.4': 'ECDSA with SHA-512',
  '1.3.101.110': 'X25519', '1.3.101.111': 'X448', '1.3.101.112': 'Ed25519', '1.3.101.113': 'Ed448',
  '1.2.840.10040.4.1': 'DSA', '1.2.840.10040.4.3': 'DSA with SHA-1', '2.16.840.1.101.3.4.3.2': 'DSA with SHA-256',
  '2.16.840.1.101.3.4.3.17': 'ML-DSA-44', '2.16.840.1.101.3.4.3.18': 'ML-DSA-65', '2.16.840.1.101.3.4.3.19': 'ML-DSA-87',
  '1.2.643.7.1.1.1.1': 'GOST R 34.10-2012 (256)', '1.2.643.7.1.1.1.2': 'GOST R 34.10-2012 (512)', '1.2.156.10197.1.301': 'SM2',
  '1.3.14.3.2.26': 'SHA-1', '2.16.840.1.101.3.4.2.1': 'SHA-256', '2.16.840.1.101.3.4.2.2': 'SHA-384', '2.16.840.1.101.3.4.2.3': 'SHA-512', '2.16.840.1.101.3.4.2.4': 'SHA-224', '1.2.840.113549.2.5': 'MD5',
};
const CURVE = { '1.2.840.10045.3.1.7': ['P-256', 256], '1.3.132.0.34': ['P-384', 384], '1.3.132.0.35': ['P-521', 521], '1.3.132.0.10': ['secp256k1', 256], '1.2.840.10045.3.1.1': ['P-192', 192], '1.3.132.0.33': ['P-224', 224],
  '1.3.36.3.3.2.8.1.1.7': ['brainpoolP256r1', 256], '1.3.36.3.3.2.8.1.1.11': ['brainpoolP384r1', 384], '1.3.36.3.3.2.8.1.1.13': ['brainpoolP512r1', 512], '1.2.156.10197.1.301': ['SM2', 256] };
const EXT = () => ({
  '2.5.29.14': t('Subject key ID'), '2.5.29.15': t('Key usage'), '2.5.29.17': t('Alternative names'), '2.5.29.18': t('Issuer alternative names'), '2.5.29.19': t('Basic constraints'),
  '2.5.29.31': t('CRL distribution points'), '2.5.29.32': t('Certificate policies'), '2.5.29.35': t('Authority key ID'), '2.5.29.37': t('Extended key usage'), '2.5.29.30': t('Name constraints'),
  '2.5.29.36': t('Policy constraints'), '2.5.29.54': t('Inhibit any policy'), '2.5.29.16': t('Private key usage period'), '2.5.29.9': t('Subject directory attributes'),
  '1.3.6.1.5.5.7.1.1': t('Authority information access'), '1.3.6.1.5.5.7.1.11': t('Subject information access'), '1.3.6.1.4.1.11129.2.4.2': t('Certificate Transparency timestamps'), '1.3.6.1.4.1.11129.2.4.3': t('Certificate Transparency poison'),
  '1.3.6.1.5.5.7.1.24': t('TLS feature (OCSP must-staple)'), '1.3.6.1.5.5.7.1.3': t('Qualified certificate statements'), '1.3.6.1.4.1.311.21.7': t('Certificate template'), '1.3.6.1.4.1.311.20.2': t('Certificate template name'),
  '1.3.6.1.4.1.311.21.10': t('Application policies'), '1.3.6.1.4.1.311.21.1': t('CA version'), '1.3.6.1.4.1.311.21.2': t('Previous CA certificate hash'), '2.16.840.1.113730.1.1': t('Netscape certificate type'), '2.16.840.1.113730.1.13': t('Netscape comment'),
  '1.3.6.1.5.5.7.48.1.5': t('OCSP no check'), '1.3.6.1.4.1.311.25.2': t('Security identifier (SID)'),
});
const EKU = () => ({
  '1.3.6.1.5.5.7.3.1': t('Server authentication (TLS)'), '1.3.6.1.5.5.7.3.2': t('Client authentication'), '1.3.6.1.5.5.7.3.3': t('Code signing'), '1.3.6.1.5.5.7.3.4': t('Email protection'),
  '1.3.6.1.5.5.7.3.8': t('Time stamping'), '1.3.6.1.5.5.7.3.9': t('OCSP signing'), '1.3.6.1.5.5.7.3.5': 'IPsec', '1.3.6.1.5.5.7.3.6': 'IPsec', '1.3.6.1.5.5.7.3.7': 'IPsec', '1.3.6.1.5.5.7.3.17': 'IPsec IKE',
  '2.5.29.37.0': t('Any purpose'), '1.3.6.1.4.1.311.10.3.12': t('Document signing'), '1.3.6.1.4.1.311.10.3.4': t('Encrypting files (EFS)'), '1.3.6.1.4.1.311.20.2.2': t('Smart card sign-in'),
  '1.3.6.1.4.1.311.61.1.1': t('Kernel mode code signing'), '1.3.6.1.4.1.311.10.3.6': t('Windows system component'), '1.3.6.1.4.1.311.10.3.13': t('Lifetime signing'), '1.3.6.1.4.1.311.10.3.1': t('Microsoft trust list signing'),
  '1.3.6.1.5.2.3.5': t('Kerberos authentication'), '1.3.6.1.4.1.311.10.3.3': 'Server Gated Crypto', '2.16.840.1.113730.4.1': 'Server Gated Crypto',
});
const KU = () => [t('Digital signature'), t('Non-repudiation'), t('Key encipherment'), t('Data encipherment'), t('Key agreement'), t('Certificate signing'), t('CRL signing'), t('Encipher only'), t('Decipher only')];
const POLICY = { '2.23.140.1.1': 'EV', '2.23.140.1.2.1': 'DV', '2.23.140.1.2.2': 'OV', '2.23.140.1.2.3': 'IV', '2.5.29.32.0': 'anyPolicy', '2.23.140.1.3': 'EV code signing', '2.23.140.1.4.1': 'Code signing (CA/B Forum)', '2.23.140.1.4.2': 'Time stamping (CA/B Forum)' };
const algName = o => ALG[o] || o;

/* ---------- X.509 pieces ---------- */
/* a Name: its attributes in order ({ k, v, oid }); the text "CN=…, O=…" */
function name(n) {
  const out = [];
  for (const rdn of (n && n.kids) || []) for (const atv of rdn.kids || []) { const o = oid(kid(atv, 0)); out.push({ oid: o, k: ATTR[o] || o, v: str(kid(atv, 1)) }); }
  return out;
}
const nameText = list => list.map(a => `${a.k}=${a.v}`).join(', ');
const pick = (list, k) => { const a = list.find(x => x.k === k); return a ? a.v : ''; };
const nameTitle = list => pick(list, 'CN') || pick(list, 'O') || pick(list, 'OU') || pick(list, 'E') || (list[0] ? list[0].v : '');
/* SubjectPublicKeyInfo: its type and size */
function spki(n) {
  const alg = kid(n, 0), o = oid(kid(alg, 0)), params = kid(alg, 1), bits = kid(n, 1);
  const key = { oid: o, type: ALG[o] || o, bits: 0, curve: '', der: derOf(n) };
  try {
    const raw = bits ? bytes(bits).subarray(1) : new Uint8Array(0);
    if (o === '1.2.840.113549.1.1.1' || o === '1.2.840.113549.1.1.10') { const rsa = asn1(raw); key.bits = bitLen(intBytes(kid(rsa, 0))); const e = intNum(kid(rsa, 1)); if (e) key.exp = e; key.type = 'RSA'; }
    else if (o === '1.2.840.10045.2.1') { const c = CURVE[oid(params)]; key.curve = c ? c[0] : oid(params) || t('explicit curve'); key.bits = c ? c[1] : 0; key.type = 'EC'; }
    else if (o === '1.3.101.112' || o === '1.3.101.110') key.bits = 256;
    else if (o === '1.3.101.113' || o === '1.3.101.111') key.bits = 456;
    else if (o === '1.2.840.10040.4.1' && params && params.kids) key.bits = bitLen(intBytes(kid(params, 0)));
  } catch { /* a key we can't size: its type is enough */ }
  return key;
}
const keyText = k => !k ? '' : k.type === 'EC' ? `EC ${k.curve}` : k.bits && !/^(Ed|X)(25519|448)$/.test(k.type) ? t('{type}, {n} bits', { type: k.type, n: k.bits }) : k.type;
/* GeneralName: [0] otherName, [1] email, [2] DNS, [4] directoryName, [6] URI, [7] IP address */
function general(g) {
  if (g.cls !== 2) return null;
  if (g.tag === 2) return { type: 'DNS', v: latin1(bytes(g)) };
  if (g.tag === 1) return { type: 'Email', v: latin1(bytes(g)) };
  if (g.tag === 6) return { type: 'URI', v: latin1(bytes(g)) };
  if (g.tag === 7) { const b = bytes(g); if (b.length === 4) return { type: 'IP', v: Array.from(b).join('.') }; if (b.length === 16) { const w = []; for (let i = 0; i < 16; i += 2) w.push((b[i] << 8 | b[i + 1]).toString(16)); return { type: 'IP', v: w.join(':').replace(/(^|:)0(:0)+(:|$)/, '::').replace(/:{3,}/, '::') }; } return { type: 'IP', v: hex(b, ':') }; }
  if (g.tag === 4 && g.kids) return { type: 'Name', v: nameText(name(kid(g, 0))) };
  if (g.tag === 0 && g.kids) { const o = oid(kid(g, 0)); const inner = kid(kid(g, 1), 0); return { type: o === '1.3.6.1.4.1.311.20.2.3' ? 'UPN' : o, v: inner ? str(inner) : '' }; }
  return null;
}
/* every URI anywhere inside (CRL distribution points nest them deep) */
const uris = (n, out = []) => { if (!n) return out; if (n.cls === 2 && n.tag === 6 && !n.cons) out.push(latin1(bytes(n))); else if (n.kids) for (const k of n.kids) uris(k, out); return out; };
/* one extension, read into the certificate */
function extension(c, e) {
  const o = oid(kid(e, 0)); let crit = false, vn = kid(e, 1);
  if (vn && vn.cls === 0 && vn.tag === 1) { crit = bytes(vn)[0] !== 0; vn = kid(e, 2); }
  const x = { oid: o, name: EXT()[o] || o, critical: crit, text: '' };
  try {
    const v = asn1(bytes(vn));
    if (o === '2.5.29.17') { c.sans = (v.kids || []).map(general).filter(Boolean); x.text = c.sans.map(s => `${s.type}: ${s.v}`).join(', '); }
    else if (o === '2.5.29.15') { const b = bytes(v), unused = b[0] || 0, on = []; const names = KU(); for (let i = 0; i < 9; i++) { const byte = 1 + (i >> 3); if (byte < b.length && (byte < b.length - 1 || (7 - (i & 7)) >= unused) && (b[byte] >> (7 - (i & 7))) & 1) on.push(names[i]); } c.ku = on; x.text = on.join(', '); }
    else if (o === '2.5.29.37') { const names = EKU(); c.eku = (v.kids || []).map(k => names[oid(k)] || oid(k)); x.text = c.eku.join(', '); }
    else if (o === '2.5.29.19') { const a = kid(v, 0), ca = !!(a && a.tag === 1 && bytes(a)[0]); const pl = (v.kids || []).find(k => k.tag === 2); c.ca = ca; c.pathLen = pl ? intNum(pl) : null; x.text = ca ? (c.pathLen != null ? t('Certificate authority, up to {n} below it', { n: c.pathLen }) : t('Certificate authority')) : t('Not a certificate authority'); }
    else if (o === '2.5.29.14') { c.ski = hex(bytes(v), ':'); x.text = c.ski; }
    else if (o === '2.5.29.35') { const k0 = (v.kids || []).find(k => isCtx(k, 0)); if (k0) c.aki = hex(bytes(k0), ':'); x.text = c.aki || ''; }
    else if (o === '2.5.29.31') { c.crl = uris(v); x.text = c.crl.join(', '); }
    else if (o === '1.3.6.1.5.5.7.1.1') { for (const ad of v.kids || []) { const m = oid(kid(ad, 0)), g = general(kid(ad, 1)); if (!g) continue; if (m === '1.3.6.1.5.5.7.48.1') c.ocsp.push(g.v); else if (m === '1.3.6.1.5.5.7.48.2') c.caIssuers.push(g.v); } x.text = [...c.ocsp.map(u => `OCSP: ${u}`), ...c.caIssuers.map(u => `${t('Issuer')}: ${u}`)].join(', '); }
    else if (o === '2.5.29.32') { c.policies = (v.kids || []).map(p => { const id = oid(kid(p, 0)); return POLICY[id] ? `${POLICY[id]} (${id})` : id; }); x.text = c.policies.join(', '); }
    else if (o === '1.3.6.1.4.1.11129.2.4.2') { const inner = v.tag === 4 ? bytes(v) : null; const n = inner && inner.length > 2 ? (() => { let k = 0, p = 2; while (p + 2 <= inner.length && k < 100) { p += 2 + (inner[p] << 8 | inner[p + 1]); k++; } return k; })() : 0; x.text = n ? (n === 1 ? t('{n} timestamp', { n }) : t('{n} timestamps', { n })) : ''; }
    else if (o === '1.3.6.1.4.1.311.20.2') x.text = str(v);
    else if (o === '1.3.6.1.4.1.311.21.7') x.text = oid(kid(v, 0));
    else if (o === '2.16.840.1.113730.1.13') x.text = str(v);
    else x.text = hex(bytes(vn).subarray(0, 48), ' ') + (bytes(vn).length > 48 ? ' …' : '');
  } catch { x.text = t('Damaged'); }
  return x;
}
/* a certificate (DER): everything shown, and what links it to the others of its chain */
function x509(u8) {
  const der = u8 instanceof Uint8Array ? u8 : new Uint8Array(u8);
  const root = asn1(der, 0), tbs = kid(root, 0);
  if (!isSeq(root) || !isSeq(tbs)) throw new Error(t("It isn't a certificate."));
  let i = 0, version = 1;
  if (isCtx(tbs.kids[0], 0)) { version = (intNum(kid(tbs.kids[0], 0)) || 0) + 1; i = 1; }
  const serialN = tbs.kids[i], sigN = tbs.kids[i + 1], issN = tbs.kids[i + 2], valN = tbs.kids[i + 3], subN = tbs.kids[i + 4], keyN = tbs.kids[i + 5];
  if (!serialN || !isSeq(issN) || !isSeq(valN) || !isSeq(subN) || !isSeq(keyN)) throw new Error(t("It isn't a certificate."));
  const c = {
    kind: 'cert', der, version, serial: hex(bytes(serialN), ':'), sigAlg: algName(oid(kid(kid(root, 1), 0)) || oid(kid(sigN, 0))),
    issuer: name(issN), subject: name(subN), issuerDer: derOf(issN), subjectDer: derOf(subN),
    notBefore: time(kid(valN, 0)), notAfter: time(kid(valN, 1)), key: spki(keyN),
    sans: [], ku: [], eku: [], ca: null, pathLen: null, ski: '', aki: '', crl: [], ocsp: [], caIssuers: [], policies: [], exts: [],
  };
  const extN = tbs.kids.slice(i + 6).find(k => isCtx(k, 3));
  if (extN) for (const e of (kid(extN, 0) && kid(extN, 0).kids) || []) c.exts.push(extension(c, e));
  c.selfSigned = sameBytes(c.issuerDer, c.subjectDer) && (!c.aki || !c.ski || c.aki === c.ski);
  c.title = nameTitle(c.subject) || t('(No name)');
  return c;
}
/* a signing request (PKCS#10) */
function csr(u8) {
  const root = asn1(u8, 0), info = kid(root, 0);
  const subN = kid(info, 1), keyN = kid(info, 2);
  if (!isSeq(info) || !isSeq(subN) || !isSeq(keyN)) throw new Error(t("It isn't a signing request."));
  const c = { kind: 'csr', der: u8, subject: name(subN), key: spki(keyN), sigAlg: algName(oid(kid(kid(root, 1), 0))), sans: [], ku: [], eku: [], ca: null, ski: '', aki: '', crl: [], ocsp: [], caIssuers: [], policies: [], exts: [], challenge: false };
  const attrs = (info.kids || []).find(k => isCtx(k, 0));
  for (const a of (attrs && attrs.kids) || []) {
    const o = oid(kid(a, 0));
    if (o === '1.2.840.113549.1.9.14') for (const e of (kid(kid(kid(a, 1), 0), 0) ? kid(kid(a, 1), 0).kids : [])) c.exts.push(extension(c, e));
    else if (o === '1.2.840.113549.1.9.7') c.challenge = true;
  }
  c.title = nameTitle(c.subject) || t('(No name)');
  return c;
}
/* a revocation list: a summary */
function crl(u8) {
  const root = asn1(u8, 0), tbs = kid(root, 0); let i = 0;
  if (tbs && tbs.kids && tbs.kids[0] && tbs.kids[0].tag === 2 && tbs.kids[0].cls === 0) i = 1;
  const issN = kid(tbs, i + 1); if (!isSeq(issN)) throw new Error(t("It isn't a revocation list."));
  const k = tbs.kids.slice(i + 2), times = k.filter(x => x.cls === 0 && (x.tag === 23 || x.tag === 24)), rev = k.find(isSeq);
  const issuer = name(issN);
  return { kind: 'crl', der: u8, issuer, title: nameTitle(issuer), thisUpdate: time(times[0]), nextUpdate: time(times[1]), revoked: rev && rev.kids ? rev.kids.length : 0, sigAlg: algName(oid(kid(kid(root, 1), 0))) };
}

/* ---------- PKCS#7 / CMS SignedData ---------- */
function attrs(n) {
  return ((n && n.kids) || []).map(a => ({ oid: oid(kid(a, 0)), values: (kid(a, 1) && kid(a, 1).kids) || [] }));
}
function signerInfo(si) {
  const k = si.kids || []; let i = 1;
  const sid = k[i++]; let issuer = null, issuerDer = null, serial = '', ski = '';
  if (isSeq(sid)) { issuerDer = derOf(kid(sid, 0)); issuer = name(kid(sid, 0)); serial = hex(bytes(kid(sid, 1)), ':'); } else if (isCtx(sid, 0)) ski = hex(bytes(sid), ':');
  const digestAlg = oid(kid(k[i++], 0));
  let signedN = null; if (isCtx(k[i], 0)) signedN = k[i++];
  const sigAlg = oid(kid(k[i++], 0)), sigN = k[i++];
  const unsignedN = isCtx(k[i], 1) ? k[i] : null;
  return { issuer, issuerDer, serial, ski, digestAlg, digestName: algName(digestAlg), sigAlg, sigName: algName(sigAlg), signature: sigN ? bytes(sigN) : new Uint8Array(0),
    signedAttrs: attrs(signedN), signedDer: signedN ? (() => { const d = derOf(signedN).slice(); d[0] = 0x31; return d; })() : null, unsignedAttrs: attrs(unsignedN) };
}
/* ContentInfo → { contentType, certs, crls, signers, eContentType, content (the encapsulated element, an octet string
   unwrapped when it holds one) } */
function pkcs7(u8) {
  const root = asn1(u8, 0), type = oid(kid(root, 0));
  if (!isSeq(root) || !type) throw new Error(t("It isn't a PKCS #7 file."));
  const out = { contentType: type, certs: [], crls: 0, signers: [], eContentType: '', content: null, bad: 0 };
  if (type !== '1.2.840.113549.1.7.2') return out;
  const sd = kid(kid(root, 1), 0); if (!isSeq(sd)) throw new Error(t("It isn't a PKCS #7 file."));
  let i = 1; i++;  /* version, digest algorithms */
  const enc = sd.kids[i++]; out.eContentType = oid(kid(enc, 0));
  const ec = kid(kid(enc, 1), 0); if (ec) out.content = ec.cls === 0 && ec.tag === 4 ? (() => { try { return asn1(bytes(ec).slice()); } catch { return ec; } })() : ec;
  for (; i < sd.kids.length; i++) {
    const n = sd.kids[i];
    if (isCtx(n, 0)) { for (const c of n.kids || []) { try { out.certs.push(x509(derOf(c).slice())); } catch { out.bad++; } } }
    else if (isCtx(n, 1)) out.crls = (n.kids || []).length;
    else if (isSet(n)) for (const si of n.kids || []) { try { out.signers.push(signerInfo(si)); } catch { out.bad++; } }
  }
  return out;
}
/* the certificate a signer used (issuer and serial, or its key ID) */
const signerCert = (p, s) => p.certs.find(c => (s.serial && c.serial === s.serial && (!s.issuerDer || sameBytes(c.issuerDer, s.issuerDer))) || (s.ski && c.ski === s.ski)) || null;

/* ---------- keys: public ones read, private ones only named ---------- */
const PRIV_ALG = { '1.2.840.113549.1.1.1': 'RSA', '1.2.840.113549.1.1.10': 'RSA-PSS', '1.2.840.10045.2.1': 'EC', '1.3.101.112': 'Ed25519', '1.3.101.113': 'Ed448', '1.3.101.110': 'X25519', '1.3.101.111': 'X448', '1.2.840.10040.4.1': 'DSA' };
/* what kind of private key the bytes hold; the bytes are wiped before this returns */
function privateInfo(b, label = '', headers = '') {
  const info = { kind: 'private', type: '', encrypted: /ENCRYPTED/.test(label) || /Proc-Type:\s*4,ENCRYPTED/i.test(headers), format: label || 'DER' };
  try {
    if (/OPENSSH/.test(label)) {
      const magic = 'openssh-key-v1\0'; let p = magic.length;
      if (latin1(b.subarray(0, p)) === magic) {
        const dv = new DataView(b.buffer, b.byteOffset, b.byteLength), sstr = () => { const n = dv.getUint32(p); const s = b.subarray(p + 4, p + 4 + n); p += 4 + n; return s; };
        const cipher = latin1(sstr()); sstr(); sstr(); p += 4;
        const pub = sstr(), pv = new DataView(pub.buffer, pub.byteOffset, pub.byteLength);
        info.type = sshTypeName(latin1(pub.subarray(4, 4 + pv.getUint32(0)))); info.encrypted = cipher !== 'none';
      }
    } else if (/^RSA /.test(label)) info.type = 'RSA';
    else if (/^EC /.test(label)) info.type = 'EC';
    else if (/^DSA /.test(label)) info.type = 'DSA';
    else if (!info.encrypted) {
      const n = asn1(b, 0), a = kid(n, 1);
      if (isSeq(a)) { const o = oid(kid(a, 0)); info.type = PRIV_ALG[o] || ''; if (o === '1.2.840.10045.2.1') { const c = CURVE[oid(kid(a, 1))]; if (c) info.type = `EC ${c[0]}`; } }
      else if (n.kids && n.kids.length >= 9) info.type = 'RSA';
      else if (n.kids && intNum(kid(n, 0)) === 1 && kid(n, 1) && kid(n, 1).tag === 4) info.type = 'EC';
    }
  } catch { /* its kind stays unknown */ }
  b.fill(0);
  return info;
}
/* is this DER a private key? (PKCS#8, PKCS#1, SEC1 or encrypted PKCS#8) */
function looksPrivate(n) {
  if (!isSeq(n) || !n.kids) return false;
  const [a, b, c] = n.kids;
  if (a && a.tag === 2 && a.cls === 0 && intNum(a) === 0 && isSeq(b) && c && c.tag === 4 && c.cls === 0) return true;  /* PKCS#8 */
  if (n.kids.length >= 9 && n.kids.every(k => k.tag === 2 && k.cls === 0) && intNum(a) === 0) return true;               /* PKCS#1 */
  if (a && intNum(a) === 1 && b && b.tag === 4 && b.cls === 0 && n.kids.length <= 4) return true;                        /* SEC1 */
  if (n.kids.length === 2 && isSeq(a) && /^1\.2\.840\.113549\.1\.(5|12)\./.test(oid(kid(a, 0))) && b && b.tag === 4) return true;  /* encrypted PKCS#8 */
  return false;
}
/* OpenSSH public keys (one line each, or RFC 4716's block) */
const sshTypeName = s => ({ 'ssh-rsa': 'RSA', 'ssh-ed25519': 'Ed25519', 'ssh-dss': 'DSA', 'ecdsa-sha2-nistp256': 'ECDSA P-256', 'ecdsa-sha2-nistp384': 'ECDSA P-384', 'ecdsa-sha2-nistp521': 'ECDSA P-521', 'sk-ssh-ed25519@openssh.com': 'Ed25519-SK', 'sk-ecdsa-sha2-nistp256@openssh.com': 'ECDSA-SK P-256', 'ssh-ed448': 'Ed448' })[s] || s;
function sshKey(blob, comment = '') {
  const dv = new DataView(blob.buffer, blob.byteOffset, blob.byteLength); let p = 0;
  const sstr = () => { if (p + 4 > blob.length) throw new RangeError('ssh: truncated'); const n = dv.getUint32(p); if (p + 4 + n > blob.length) throw new RangeError('ssh: truncated'); const s = blob.subarray(p + 4, p + 4 + n); p += 4 + n; return s; };
  const type = latin1(sstr()); let bits = 0;
  if (type === 'ssh-rsa') { sstr(); bits = bitLen(sstr()); }
  else if (type === 'ssh-dss') bits = bitLen(sstr());
  else if (/ed25519/.test(type)) bits = 256;
  else if (/ed448/.test(type)) bits = 456;
  else { const m = /nistp(\d+)/.exec(type); if (m) bits = +m[1]; }
  return { kind: 'ssh', type: sshTypeName(type), raw: type, bits, comment: comment.trim(), blob: blob.slice(), fp: null };
}
const b64bytes = s => { const c = String(s).replace(/[^A-Za-z0-9+/=_-]/g, '').replace(/-/g, '+').replace(/_/g, '/'); const bin = atob(c.replace(/=+$/, '') + '==='.slice(0, (4 - (c.replace(/=+$/, '').length % 4)) % 4)); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u; };
/* (the browser's own base64 where it has one, the same text) */
const b64of = u => (typeof u.toBase64 === 'function' ? u.toBase64() : btoa(latin1(u)));

/* ---------- a file: its blocks, each read for what it is ---------- */
/* a note that also says why nothing could be shown, when that is so (not "it also holds revocation lists") */
const why = (out, text) => { out.notes.push(text); if (!out.why) out.why = text; };
/* one DER element of a known (PEM label) or unknown kind → items */
function fromDer(der, label, out) {
  const L = label || '';
  if (/PRIVATE KEY/.test(L)) { out.items.push(privateInfo(der, L)); return; }
  let n;
  try { n = asn1(der, 0); } catch (e) { out.bad++; return; }
  if (!label && looksPrivate(n)) { out.items.push(privateInfo(der)); return; }
  const k = n.kids || [];
  /* PKCS #12 (version 3, then its content, then a MAC): its certificates are locked with its password */
  if ((!L || /PKCS12|PFX/.test(L)) && isSeq(n) && k.length >= 2 && k[0].cls === 0 && k[0].tag === 2 && intNum(k[0]) === 3 && isSeq(k[1]) && /^1\.2\.840\.113549\.1\.7\.[126]$/.test(oid(kid(k[1], 0)))) {
    why(out, t('A PKCS #12 file (.p12, .pfx): a certificate with its private key, locked with a password. StellarVisor doesn’t open these.')); return;
  }
  try {
    if (/PKCS7|CMS/.test(L) || (!L && k.length === 2 && k[0].tag === 6 && isCtx(k[1], 0))) {
      const p = pkcs7(der); for (const c of p.certs) out.items.push(c); out.bad += p.bad; out.p7 = true; if (p.crls) out.notes.push(t('It also holds {n} revocation lists.', { n: p.crls })); return;
    }
    if (/CERTIFICATE REQUEST/.test(L)) { out.items.push(csr(der)); return; }
    if (/X509 CRL/.test(L)) { out.items.push(crl(der)); return; }
    if (L === 'PUBLIC KEY' || (!L && k.length === 2 && isSeq(k[0]) && k[1].tag === 3 && k[1].cls === 0 && kid(k[0], 0) && kid(k[0], 0).tag === 6)) { out.items.push(Object.assign(spki(n), { kind: 'pub', format: 'SubjectPublicKeyInfo' })); return; }
    if (L === 'RSA PUBLIC KEY' || (!L && k.length === 2 && k.every(x => x.tag === 2 && x.cls === 0))) { out.items.push({ kind: 'pub', type: 'RSA', bits: bitLen(intBytes(k[0])), curve: '', der, format: 'PKCS #1' }); return; }
    if (/CERTIFICATE/.test(L) || (!L && k.length === 3 && isSeq(k[0]) && isSeq(k[1]) && k[2].tag === 3)) {
      const tk = k[0].kids || [];
      const isCsr = !L && tk[0] && tk[0].tag === 2 && tk[0].cls === 0 && isSeq(tk[1]) && isSeq(tk[2]) && isSeq(kid(tk[2], 0)) && !tk.some(x => isSeq(x) && x.kids && x.kids.length === 2 && x.kids.every(y => y.tag === 23 || y.tag === 24));
      const isCrl = !L && tk.some(x => x.cls === 0 && (x.tag === 23 || x.tag === 24));
      out.items.push(isCsr ? csr(der) : isCrl ? crl(der) : x509(der)); return;
    }
    if (L) why(out, t('A block StellarVisor doesn’t read: {label}', { label: L }));
    else out.bad++;
  } catch (e) { if (e instanceof RangeError) out.bad++; else why(out, e.message); }
}
function read(buf) {
  const u8 = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  const out = { items: [], bad: 0, notes: [], format: '', p7: false };
  const head = u8.subarray(0, 4096);
  /* a PEM saved as UTF-16 (Notepad's "Unicode") is text, though half its bytes are zeros */
  const utf16 = head[0] === 0xFF && head[1] === 0xFE ? 'utf-16le' : head[0] === 0xFE && head[1] === 0xFF ? 'utf-16be' : '';
  const binary = !utf16 && (head.some(b => b === 0) || (head[0] === 0x30 && head[1] >= 0x80));
  if (!binary) {
    const text = new TextDecoder(utf16 || 'utf-8').decode(u8).replace(/^﻿/, '');
    /* each BEGIN with its END found by indexOf; a label with no END left is not looked for again (a file of BEGINs
       with no END would otherwise be read to its end once for each of them) */
    const begin = /-----BEGIN ([A-Z0-9 #]+)-----/g, noEnd = new Set();
    let m, any = false;
    while ((m = begin.exec(text)) && out.items.length < 500) {
      if (noEnd.has(m[1])) continue;
      const endTag = `-----END ${m[1]}-----`, e = text.indexOf(endTag, begin.lastIndex);
      if (e < 0) { noEnd.add(m[1]); continue; }
      const body = text.slice(begin.lastIndex, e); begin.lastIndex = e + endTag.length;
      any = true; const label = m[1].trim();
      const hdr = (body.match(/^[A-Za-z-]+:.*$/gm) || []).join('\n'), b64 = body.replace(/^[A-Za-z-]+:.*$/gm, '');
      let der; try { der = b64bytes(b64); } catch { out.bad++; continue; }
      if (/PRIVATE KEY/.test(label)) out.items.push(privateInfo(der, label, hdr)); else fromDer(der, label, out);
    }
    if (any) { out.format = 'PEM'; return out; }
    /* RFC 4716 (---- BEGIN SSH2 PUBLIC KEY ----) */
    const r4716 = /---- BEGIN SSH2 PUBLIC KEY ----([\s\S]*?)---- END SSH2 PUBLIC KEY ----/g;
    while ((m = r4716.exec(text))) {
      const lines = m[1].replace(/\\\r?\n/g, '').split(/\r?\n/), cm = lines.find(l => /^Comment:/i.test(l));
      try { out.items.push(sshKey(b64bytes(lines.filter(l => !/^[A-Za-z-]+:/.test(l)).join('')), cm ? cm.replace(/^Comment:\s*/i, '').replace(/^"|"$/g, '') : '')); } catch { out.bad++; }
    }
    /* OpenSSH (authorized_keys too: options before the type are skipped) */
    for (const line of text.split(/\r?\n/)) {
      const s = /(?:^|\s)((?:ssh|ecdsa|sk)-[a-z0-9@.-]+)\s+(AAAA[A-Za-z0-9+/]+=*)(?:\s+(.*))?$/.exec(line.trim()); if (!s || out.items.length >= 500) continue;
      try { const k = sshKey(b64bytes(s[2]), s[3] || ''); if (k.raw === s[1]) out.items.push(k); else out.bad++; } catch { out.bad++; }
    }
    if (out.items.length) { out.format = 'OpenSSH'; return out; }
    /* base64 with no header at all */
    const bare = text.replace(/\s+/g, '');
    if (bare.length > 40 && /^[A-Za-z0-9+/]+=*$/.test(bare)) { try { fromDer(b64bytes(bare), '', out); out.format = 'Base64'; return out; } catch { /* not DER */ } }
    if (!/[\u0000-\u0008]/.test(text.slice(0, 2000)) && !(u8[0] === 0x30)) return out;
  }
  out.format = 'DER';
  fromDer(u8.slice(), '', out);
  return out;
}

/* ---------- the chain: from the certificate to its root ---------- */
function order(certs) {
  /* each certificate's issuer found once, by its subject's bytes (a store of hundreds stays instant) */
  const bySubject = new Map();
  for (const x of certs) { const k = latin1(x.subjectDer); const a = bySubject.get(k); if (a) a.push(x); else bySubject.set(k, [x]); }
  const issuer = new Map();
  for (const c of certs) issuer.set(c, (bySubject.get(latin1(c.issuerDer)) || []).find(x => x !== c && (!c.aki || !x.ski || c.aki === x.ski)) || null);
  const issuerOf = c => issuer.get(c) || null;
  const issuers = new Set(issuer.values());
  const leaves = certs.filter(c => !issuers.has(c));
  const start = leaves.find(c => !c.ca) || leaves[0] || certs[0];
  const chain = [], seen = new Set();
  for (let c = start; c && !seen.has(c) && chain.length < 64; c = c.selfSigned ? null : issuerOf(c)) { seen.add(c); chain.push(c); }
  const last = chain[chain.length - 1];
  return { chain, rest: certs.filter(c => !seen.has(c)), complete: !!(last && last.selfSigned), missing: last && !last.selfSigned ? nameTitle(last.issuer) : '' };
}

/* ---------- fingerprints (Web Crypto) ---------- */
async function fingerprints(der) {
  const s = crypto && crypto.subtle; if (!s) return null;
  const [a, b] = await Promise.all([s.digest('SHA-1', der), s.digest('SHA-256', der)]);
  return { sha1: hex(new Uint8Array(a), ':'), sha256: hex(new Uint8Array(b), ':') };
}
const sshFingerprint = async blob => `SHA256:${b64of(new Uint8Array(await crypto.subtle.digest('SHA-256', blob))).replace(/=+$/, '')}`;

/* ---------- on the sheet ---------- */
/* one formatter for every date of the page (a store of hundreds of certificates has two dates each) */
let DAYF = null;
const dayFmt = () => { if (!DAYF || DAYF.l !== loc()) DAYF = { l: loc(), f: new Intl.DateTimeFormat(loc(), { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' }) }; return DAYF.f; };
const day = d => d && !isNaN(d) ? dayFmt().format(d) : '—';
const DAY = 86400000;
/* valid, expiring soon, expired or not valid yet, as words */
function status(c, now = Date.now()) {
  if (!c.notBefore || !c.notAfter) return { k: 'bad', text: t('No valid dates'), sub: '' };
  if (now < +c.notBefore) { const n = Math.ceil((+c.notBefore - now) / DAY); return { k: 'warn', text: t('Not yet valid'), sub: n === 1 ? t('Valid from tomorrow') : t('Valid in {n} days', { n: R.num(n) }) }; }
  if (now > +c.notAfter) { const n = Math.floor((now - +c.notAfter) / DAY); return { k: 'bad', text: t('Expired'), sub: n < 1 ? t('Expired today') : n === 1 ? t('Expired yesterday') : t('Expired {n} days ago', { n: R.num(n) }) }; }
  const n = Math.floor((+c.notAfter - now) / DAY);
  return { k: n < 30 ? 'warn' : 'ok', text: n < 30 ? t('Expires soon') : t('Valid'), sub: n < 1 ? t('Expires today') : n === 1 ? t('{n} day left', { n: 1 }) : t('{n} days left', { n: R.num(n) }) };
}
const role = c => c.selfSigned ? (c.ca !== false ? t('Root certificate') : t('Self-signed certificate')) : c.ca ? t('Intermediate certificate') : t('Certificate');
const badge = st => `<span class="ce-badge ${st.k}">${ICON(st.k === 'ok' ? 'check' : st.k === 'warn' ? 'clock' : 'x')}<b>${esc(st.text)}</b></span>`;
const row = (label, inner) => inner ? `<div class="ce-row"><dt>${esc(label)}</dt><dd>${inner}</dd></div>` : '';
const nameRows = list => { const L = ATTR_LABEL(); return list.map(a => `<span class="ce-attr"><small>${esc(L[a.k] || a.k)}</small>${esc(a.v)}</span>`).join(''); };
const chips = list => list.length ? `<span class="ce-chips">${list.map(x => `<span class="ce-chip">${esc(x)}</span>`).join('')}</span>` : '';
const fpRows = (fp, i) => [['SHA-256', fp && fp.sha256], ['SHA-1', fp && fp.sha1]].map(([k, v]) => `<div class="ce-fp"><small>${k}</small><code data-fpv="${k}">${v ? esc(v) : t('Working out…')}</code><button class="tb" data-cefp="${i}:${k}" title="${t('Copy the {alg} fingerprint', { alg: k })}" aria-label="${t('Copy the {alg} fingerprint', { alg: k })}"${v ? '' : ' disabled'}>${ICON('copy')}</button></div>`).join('');
/* one certificate's summary (the head of its section; pe.js shows a program's signer with it) */
function card(c, o = {}) {
  const st = status(c, o.now), org = pick(c.subject, 'O');
  return `<div class="ce-card${o.compact ? ' compact' : ''}"><div class="ce-top"><span class="ce-ic">${ICON('shield')}</span><div class="ce-tt"><${o.h || 'h3'} class="ce-h">${esc(c.title)}</${o.h || 'h3'}><p class="ce-sub">${esc([org && org !== c.title ? org : '', o.role === false ? '' : role(c)].filter(Boolean).join(' · '))}</p></div>${badge(st)}</div>
    <p class="ce-when">${t('Valid from {from} to {to}', { from: esc(day(c.notBefore)), to: esc(day(c.notAfter)) })}${st.sub ? ` · <b>${esc(st.sub)}</b>` : ''}</p>
    ${o.compact ? `<dl class="ce-facts">${row(t('Issued by'), esc(nameTitle(c.issuer)))}${row(t('Serial number'), `<code>${esc(c.serial)}</code>`)}${row(t('Key'), esc(keyText(c.key)))}</dl>` : ''}</div>`;
}
function certSection(c, i, d) {
  const exts = c.exts.length ? `<details class="ce-more"><summary>${c.exts.length === 1 ? t('{n} extension', { n: 1 }) : t('{n} extensions', { n: c.exts.length })}</summary><dl class="ce-facts">${c.exts.map(x => row(`${x.name}${x.critical ? ` · ${t('critical')}` : ''}`, `<span class="ce-x">${esc(x.text || '—')}</span>${x.name === x.oid ? '' : `<small class="ce-oid">${esc(x.oid)}</small>`}`)).join('')}</dl></details>` : '';
  const sans = c.sans.map(s => s.type === 'DNS' ? s.v : `${s.type}: ${s.v}`);
  return `<section class="ce-sec" id="ce-${i}" aria-label="${esc(c.title)}">${card(c, { h: 'h2' })}
    <dl class="ce-facts">
      ${row(t('Issued to'), `<span class="ce-attrs">${nameRows(c.subject)}</span>`)}
      ${row(t('Issued by'), c.selfSigned ? esc(t('Itself (self-signed)')) : `<span class="ce-attrs">${nameRows(c.issuer)}</span>`)}
      ${row(t('Names it covers'), chips(sans.slice(0, 200)) + (sans.length > 200 ? `<small class="ce-oid">${t('and {n} more', { n: R.num(sans.length - 200) })}</small>` : ''))}
      ${row(t('Key usage'), chips(c.ku))}${row(t('Extended key usage'), chips(c.eku))}
      ${row(t('Key'), esc(keyText(c.key)))}${row(t('Signature algorithm'), esc(c.sigAlg))}
      ${row(t('Serial number'), `<code>${esc(c.serial)}</code>`)}${row(t('Version'), esc(`X.509 v${c.version}`))}
      ${row(t('Certificate authority'), c.ca == null ? '' : esc(c.ca ? (c.pathLen != null ? t('Yes, up to {n} below it', { n: c.pathLen }) : t('Yes')) : t('No')))}
      ${row(t('Revocation'), [...c.ocsp.map(u => `OCSP · ${u}`), ...c.crl.map(u => `CRL · ${u}`)].map(esc).join('<br>'))}
      ${row(t('Policies'), chips(c.policies))}
    </dl>
    ${c.kind === 'cert' ? `<div class="ce-fps">${fpRows(c.fp, i)}</div>` : ''}
    ${exts}
    <div class="ce-acts"><button class="btn sec sm" data-cesave="${i}:pem">${ICON('down')}${t('Save as .pem')}</button><button class="btn ghost sm" data-cesave="${i}:der">${ICON('down')}${t('Save as .cer (DER)')}</button></div>
  </section>`;
}
function otherSection(x, i) {
  const id = `ce-${i}`;
  if (x.kind === 'private') return `<section class="ce-sec ce-priv" id="${id}"><div class="ce-top"><span class="ce-ic bad">${ICON('shield')}</span><div class="ce-tt"><h2 class="ce-h">${x.type ? t('Private key ({type})', { type: esc(x.type) }) : t('Private key')}</h2><p class="ce-sub">${esc(x.format)}${x.encrypted ? ` · ${t('protected by a password')}` : ''}</p></div></div>
    <p class="ce-note">${t('This file holds a private key. StellarVisor doesn’t show it or keep it.')} ${t('Keep it secret: whoever has it can act as its owner.')}</p></section>`;
  if (x.kind === 'csr') return `<section class="ce-sec" id="${id}"><div class="ce-top"><span class="ce-ic">${ICON('edit')}</span><div class="ce-tt"><h2 class="ce-h">${esc(x.title)}</h2><p class="ce-sub">${t('Signing request')}</p></div><span class="ce-badge info">${ICON('clock')}<b>${t('Not signed yet')}</b></span></div>
    <dl class="ce-facts">${row(t('Asks for'), `<span class="ce-attrs">${nameRows(x.subject)}</span>`)}${row(t('Names it covers'), chips(x.sans.map(s => s.type === 'DNS' ? s.v : `${s.type}: ${s.v}`)))}${row(t('Key usage'), chips(x.ku))}${row(t('Extended key usage'), chips(x.eku))}${row(t('Key'), esc(keyText(x.key)))}${row(t('Signature algorithm'), esc(x.sigAlg))}</dl>
    <div class="ce-acts"><button class="btn sec sm" data-cesave="${i}:pem">${ICON('down')}${t('Save as .pem')}</button></div></section>`;
  if (x.kind === 'crl') return `<section class="ce-sec" id="${id}"><div class="ce-top"><span class="ce-ic">${ICON('list')}</span><div class="ce-tt"><h2 class="ce-h">${esc(x.title)}</h2><p class="ce-sub">${t('Revocation list')}</p></div></div>
    <dl class="ce-facts">${row(t('Issued by'), `<span class="ce-attrs">${nameRows(x.issuer)}</span>`)}${row(t('Published'), esc(day(x.thisUpdate)))}${row(t('Next update'), x.nextUpdate ? esc(day(x.nextUpdate)) : '')}${row(t('Revoked certificates'), esc(R.num(x.revoked)))}${row(t('Signature algorithm'), esc(x.sigAlg))}</dl></section>`;
  if (x.kind === 'pub') return `<section class="ce-sec" id="${id}"><div class="ce-top"><span class="ce-ic">${ICON('shield')}</span><div class="ce-tt"><h2 class="ce-h">${t('Public key')}</h2><p class="ce-sub">${esc(x.format)}</p></div></div>
    <dl class="ce-facts">${row(t('Key'), esc(keyText(x)))}${x.exp ? row(t('Exponent'), esc(String(x.exp))) : ''}</dl><div class="ce-fps">${fpRows(x.fp, i)}</div>
    <p class="ce-note soft">${t('A public key can be shared: it only lets others check signatures or encrypt for its owner.')}</p></section>`;
  if (x.kind === 'ssh') return `<section class="ce-sec" id="${id}"><div class="ce-top"><span class="ce-ic">${ICON('shield')}</span><div class="ce-tt"><h2 class="ce-h">${esc(x.comment || t('SSH public key'))}</h2><p class="ce-sub">${t('SSH public key')}</p></div></div>
    <dl class="ce-facts">${row(t('Key'), esc(x.bits && /^(RSA|DSA)$/.test(x.type) ? t('{type}, {n} bits', { type: x.type, n: x.bits }) : x.type))}${row(t('Comment'), esc(x.comment))}</dl>
    <div class="ce-fps"><div class="ce-fp"><small>${t('Fingerprint')}</small><code data-fpv="ssh">${x.fp ? esc(x.fp) : t('Working out…')}</code><button class="tb" data-cefp="${i}:ssh" title="${t('Copy the fingerprint')}" aria-label="${t('Copy the fingerprint')}"${x.fp ? '' : ' disabled'}>${ICON('copy')}</button></div></div></section>`;
  return '';
}
const stem = d => d.name.replace(/\.[^.]+$/, '');
const fileName = s => String(s || '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '').replace(/\s+/g, ' ').trim().slice(0, 80).replace(/[. ]+$/, '').replace(/^(con|prn|aux|nul|com\d|lpt\d)$/i, '_$1');
const pemOf = (label, der) => `-----BEGIN ${label}-----\n${b64of(der).replace(/.{1,64}/g, '$&\n')}-----END ${label}-----\n`;
function render(d, ctx) {
  const V = d.view, certs = V.items.filter(x => x.kind === 'cert'), ord = V.order || (V.order = order(certs));
  /* the chain first, in order, then everything else as it came */
  const list = V.list || (V.list = [...ord.chain, ...ord.rest, ...V.items.filter(x => x.kind !== 'cert')]);
  ctx.body.className = 'pages';
  const first = list[0], one = list.length === 1;
  const kinds = { cert: certs.length, csr: list.filter(x => x.kind === 'csr').length, priv: list.filter(x => x.kind === 'private').length };
  const headline = first ? (first.kind === 'cert' ? first.title : first.kind === 'private' ? t('Private key') : first.kind === 'csr' ? first.title : first.kind === 'crl' ? first.title : first.kind === 'ssh' ? (first.comment || t('SSH public key')) : t('Public key')) : '';
  const chainHtml = certs.length > 1 && ord.chain.length > 1 ? `<nav class="ce-chain" aria-label="${t('Certificate chain')}"><ol>${ord.chain.map((c, i) => `<li><button class="ce-link" data-cejump="ce-${i}">${badge(status(c)).replace('<b>', '<b class="sr">')}<span>${esc(c.title)}</span><small>${esc(role(c))}</small></button></li>`).join('')}</ol>
    ${ord.complete ? `<p class="ce-note soft">${ICON('check')}<span>${t('The chain goes all the way to its root.')}</span></p>` : `<p class="ce-note">${ICON('clock')}<span>${t('The chain is incomplete: the certificate of {name} isn’t in this file.', { name: esc(ord.missing) })}</span></p>`}</nav>` : '';
  ctx.body.innerHTML = `<div class="pg md-body wide cert-pg">
    <header class="ce-head"><h1>${esc(headline)}</h1><p class="ce-sub">${esc([one ? '' : list.length === 1 ? '' : t('{n} items', { n: list.length }), V.format, V.p7 ? 'PKCS #7' : ''].filter(Boolean).join(' · '))}</p></header>
    ${V.bad ? `<p class="ce-note">${ICON('x')}<span>${V.bad === 1 ? t('One part of the file is damaged and was skipped.') : t('{n} parts of the file are damaged and were skipped.', { n: V.bad })}</span></p>` : ''}
    ${V.notes.map(n => `<p class="ce-note soft">${esc(n)}</p>`).join('')}
    ${chainHtml}
    ${list.map((x, i) => x.kind === 'cert' ? certSection(x, i, d) : otherSection(x, i)).join('')}
  </div>`;
  const root = ctx.body.querySelector('.cert-pg');
  /* fingerprints arrive when they're worked out; drawn into this page if it is still the one shown */
  list.forEach((x, i) => {
    if ((x.kind === 'cert' || x.kind === 'pub') && !x.fp && x.der) fingerprints(x.der).then(fp => { x.fp = fp; fill(root, i, fp); }, () => {});
    if (x.kind === 'ssh' && !x.fp) sshFingerprint(x.blob).then(fp => { x.fp = fp; fill(root, i, { ssh: fp }); }, () => {});
  });
  root.addEventListener('click', e => {
    const j = e.target.closest('[data-cejump]'); if (j) { ctx.jump(j.dataset.cejump); R.sound && R.sound('navigate'); return; }
    const f = e.target.closest('[data-cefp]');
    if (f) { const [i, k] = f.dataset.cefp.split(':'), x = list[+i], v = x && x.fp ? (k === 'ssh' ? x.fp : k === 'SHA-1' ? x.fp.sha1 : x.fp.sha256) : ''; if (v && navigator.clipboard) navigator.clipboard.writeText(v).then(() => R.toast && R.toast(t('Fingerprint copied'), { sub: v, sound: 'copy' }), () => {}); return; }
    const s = e.target.closest('[data-cesave]');
    if (s) {
      const [i, k] = s.dataset.cesave.split(':'), x = list[+i]; if (!x || !x.der) return;
      const base = fileName(x.title) || stem(d), label = x.kind === 'csr' ? 'CERTIFICATE REQUEST' : 'CERTIFICATE';
      if (k === 'pem') ctx.save(new TextEncoder().encode(pemOf(label, x.der)), `${base}.pem`, { name: 'PEM', extensions: ['pem', 'crt'] }, 'application/x-pem-file');
      else ctx.save(x.der.slice(), `${base}.cer`, { name: 'DER', extensions: ['cer', 'der'] }, 'application/pkix-cert');
    }
  });
  const st = first && first.kind === 'cert' ? status(first) : null;
  return {
    stats: [
      [R.num(list.length), certs.length === list.length ? (list.length === 1 ? t('certificate') : t('certificates')) : list.length === 1 ? t('item') : t('items')],
      st ? [st.text, t('status'), st.sub || st.text] : [first && first.kind === 'private' ? t('Private') : first && first.kind === 'csr' ? t('Request') : t('Key'), t('kind')],
      [first && (first.key || first.kind === 'pub' || first.kind === 'ssh') ? (first.kind === 'ssh' ? first.type : keyText(first.key || first)) || '—' : first && first.kind === 'private' ? first.type || '—' : '—', t('key')],
    ],
    toc: list.length > 1 ? list.map((x, i) => ({ lv: 1, text: x.kind === 'private' ? t('Private key') : x.title || (x.kind === 'ssh' ? x.comment || t('SSH public key') : t('Public key')), id: `ce-${i}` })) : [],
  };
}
function fill(root, i, fp) {
  if (!root.isConnected) return;
  const sec = root.querySelector(`#ce-${i}`); if (!sec) return;
  for (const el of sec.querySelectorAll('[data-fpv]')) { const k = el.dataset.fpv, v = k === 'ssh' ? fp.ssh : k === 'SHA-1' ? fp.sha1 : fp.sha256; if (v) el.textContent = v; }
  for (const b of sec.querySelectorAll('[data-cefp]')) b.disabled = false;
}
async function open(buf, name) {
  const v = read(buf instanceof ArrayBuffer || buf instanceof Uint8Array ? buf : await buf);
  /* nothing to show: what was found says why (a PKCS #12 file, a PEM block of a kind not read here), else the file is damaged or of another kind */
  if (!v.items.length) throw new Error(v.why ? v.why : v.bad ? t('The file is damaged.') : R.ext(name || '') === 'pub' ? t('This .pub file isn’t a public key (it may be a Publisher document).') : t('This file isn’t a certificate or a key StellarVisor can read.'));
  return v;
}

/* ---------- a small DER writer (the preview's sample; pe.js's signed sample) ---------- */
const cat = (...p) => { const a = p.flat(Infinity).filter(Boolean), o = new Uint8Array(a.reduce((s, x) => s + x.length, 0)); let i = 0; for (const x of a) { o.set(x, i); i += x.length; } return o; };
const lenBytes = n => { if (n < 128) return [n]; const b = []; while (n) { b.unshift(n & 255); n = Math.floor(n / 256); } return [0x80 | b.length, ...b]; };
const tlv = (tag, ...body) => { const c = cat(...body); return cat(new Uint8Array([tag, ...lenBytes(c.length)]), c); };
const W = {
  cat, tlv,
  seq: (...p) => tlv(0x30, ...p), set: (...p) => tlv(0x31, ...p),
  ctx: (n, ...p) => tlv(0xa0 | n, ...p), ctxp: (n, b) => tlv(0x80 | n, b),
  oid: s => { const a = s.split('.').map(BigInt), out = []; const push = v => { const b = [Number(v & 127n)]; v >>= 7n; while (v) { b.unshift(Number(v & 127n) | 128); v >>= 7n; } out.push(...b); }; push(a[0] * 40n + a[1]); a.slice(2).forEach(push); return tlv(6, new Uint8Array(out)); },
  int: v => { let b; if (typeof v === 'number') { b = []; do { b.unshift(v & 255); v = Math.floor(v / 256); } while (v); b = new Uint8Array(b); } else b = v; if (b[0] & 0x80) b = cat(new Uint8Array([0]), b); return tlv(2, b); },
  utf8: s => tlv(12, new TextEncoder().encode(s)), print: s => tlv(19, new TextEncoder().encode(s)), ia5: s => tlv(22, new TextEncoder().encode(s)),
  bmp: s => { const b = new Uint8Array(s.length * 2); for (let i = 0; i < s.length; i++) { b[i * 2] = s.charCodeAt(i) >> 8; b[i * 2 + 1] = s.charCodeAt(i) & 255; } return tlv(30, b); },
  utc: d => tlv(23, new TextEncoder().encode(d.toISOString().replace(/[-:T]/g, '').slice(2, 14) + 'Z')),
  gen: d => tlv(24, new TextEncoder().encode(d.toISOString().replace(/[-:T]/g, '').slice(0, 14) + 'Z')),
  bits: (b, unused = 0) => tlv(3, new Uint8Array([unused]), b), octet: b => tlv(4, b), null: () => new Uint8Array([5, 0]), bool: v => new Uint8Array([1, 1, v ? 255 : 0]),
  name: pairs => W.seq(...pairs.map(([o, v]) => W.set(W.seq(W.oid(o), o === '2.5.4.6' ? W.print(v) : W.utf8(v))))),
};
/* a certificate made here (its signature is filler: nothing in the sample is verified against it) */
function makeCert(o) {
  const ext = (id, crit, v) => W.seq(W.oid(id), crit ? W.bool(true) : null, W.octet(v));
  const exts = [
    o.sans && ext('2.5.29.17', false, W.seq(...o.sans.map(s => /^\d+\.\d+\.\d+\.\d+$/.test(s) ? W.ctxp(7, new Uint8Array(s.split('.').map(Number))) : W.ctxp(2, new TextEncoder().encode(s))))),
    ext('2.5.29.19', true, W.seq(o.ca ? W.bool(true) : null, o.ca && o.pathLen != null ? W.int(o.pathLen) : null)),
    ext('2.5.29.15', true, o.ca ? W.bits(new Uint8Array([0x06]), 1) : W.bits(new Uint8Array([0xa0]), 5)),
    o.eku && ext('2.5.29.37', false, W.seq(...o.eku.map(W.oid))),
    o.ski && ext('2.5.29.14', false, W.octet(o.ski)), o.aki && ext('2.5.29.35', false, W.seq(W.ctxp(0, o.aki))),
    o.ocsp && ext('1.3.6.1.5.5.7.1.1', false, W.seq(W.seq(W.oid('1.3.6.1.5.5.7.48.1'), W.ctxp(6, new TextEncoder().encode(o.ocsp))), W.seq(W.oid('1.3.6.1.5.5.7.48.2'), W.ctxp(6, new TextEncoder().encode(o.ocsp.replace('ocsp.', 'certs.') + '/ca.crt'))))),
    o.crl && ext('2.5.29.31', false, W.seq(W.seq(W.ctx(0, W.ctx(0, W.ctxp(6, new TextEncoder().encode(o.crl))))))),
    o.policy && ext('2.5.29.32', false, W.seq(W.seq(W.oid(o.policy)))),
  ].filter(Boolean);
  const sigAlg = W.seq(W.oid(o.sigAlg || '1.2.840.113549.1.1.11'), o.sigAlg && /10045/.test(o.sigAlg) ? null : W.null());
  const tbs = W.seq(W.ctx(0, W.int(2)), W.int(o.serial), sigAlg, W.name(o.issuer), W.seq(W.utc(o.from), W.utc(o.to)), W.name(o.subject), o.spki, W.ctx(3, W.seq(...exts)));
  const filler = new Uint8Array(o.sigLen || 256); for (let i = 0; i < filler.length; i++) filler[i] = (i * 151 + 7) & 255;
  return W.seq(tbs, sigAlg, W.bits(filler));
}
/* an RSA public key of the given size (a made-up modulus: only its size and the exponent are read) */
const fakeRsa = bits => { const n = new Uint8Array(bits / 8); for (let i = 0; i < n.length; i++) n[i] = (i * 73 + 41) & 255; n[0] |= 0x80; return W.seq(W.seq(W.oid('1.2.840.113549.1.1.1'), W.null()), W.bits(W.seq(W.int(n), W.int(65537)))); };
const fakeEc = () => { const p = new Uint8Array(65); p[0] = 4; for (let i = 1; i < 65; i++) p[i] = (i * 29 + 3) & 255; return W.seq(W.seq(W.oid('1.2.840.10045.2.1'), W.oid('1.2.840.10045.3.1.7')), W.bits(p)); };
const id20 = k => { const b = new Uint8Array(20); for (let i = 0; i < 20; i++) b[i] = (k * 37 + i * 11) & 255; return b; };
function sample() {
  const now = Date.now(), D = n => new Date(now + n * DAY);
  const root = [['2.5.4.6', 'US'], ['2.5.4.10', 'Stellar Sample Trust'], ['2.5.4.3', 'Stellar Sample Root CA']];
  const mid = [['2.5.4.6', 'US'], ['2.5.4.10', 'Stellar Sample Trust'], ['2.5.4.3', 'Stellar Sample TLS CA 2026']];
  const leaf = [['2.5.4.3', 'example.org']];
  const certs = [
    makeCert({ serial: id20(1).subarray(0, 16), issuer: mid, subject: leaf, from: D(-62), to: D(88), spki: fakeEc(), sans: ['example.org', 'www.example.org', 'mail.example.org', '203.0.113.10'], eku: ['1.3.6.1.5.5.7.3.1', '1.3.6.1.5.5.7.3.2'], ski: id20(3), aki: id20(2), ocsp: 'http://ocsp.stellar-sample.example', crl: 'http://crl.stellar-sample.example/tls2026.crl', policy: '2.23.140.1.2.1', sigAlg: '1.2.840.113549.1.1.11' }),
    makeCert({ serial: id20(4).subarray(0, 16), issuer: root, subject: mid, from: D(-400), to: D(1425), spki: fakeRsa(2048), ca: true, pathLen: 0, eku: ['1.3.6.1.5.5.7.3.1', '1.3.6.1.5.5.7.3.2'], ski: id20(2), aki: id20(1), crl: 'http://crl.stellar-sample.example/root.crl' }),
    makeCert({ serial: id20(5).subarray(0, 16), issuer: root, subject: root, from: D(-3000), to: D(4300), spki: fakeRsa(4096), ca: true, ski: id20(1), sigLen: 512 }),
  ];
  return new TextEncoder().encode(certs.map(c => pemOf('CERTIFICATE', c)).join('')).buffer;
}

R.cert = { asn1, bytes, oid, str, time, hex, name, nameTitle, x509, csr, crl, pkcs7, signerInfo, signerCert, read, order, status, open, render, card, keyText, fingerprints, sshFingerprint, sample, der: W, makeCert, fakeRsa, fakeEc, pemOf, b64of, b64bytes, algName };
})();
