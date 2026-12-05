/* StellarVisor · network captures (.pcap, .pcapng, from Wireshark, tcpdump, Fiddler or Microsoft's pktmon): every
   packet in a table (time, source, destination, protocol, length and a line on what it is), filters by protocol and a
   search, one packet's layers and bytes beside it, and a summary: the protocols, who talked to whom, the names asked
   of DNS, the sites reached over TLS (their names, from the hello) and the HTTP requests. Ethernet (with VLANs), Linux
   cooked, raw IP and loopback captures; IPv4, IPv6, ARP, ICMP, TCP and UDP, DNS, mDNS, LLMNR, DHCP, NTP, SSDP, QUIC,
   TLS and HTTP are named. The bytes are read as they are, every length checked; at most 300 000 packets. Nothing
   is sent or replayed. Read only (tools/test.mjs runs the reader). */
'use strict';
(() => {
const R = window.R = window.R || {};
const t = (s, v) => R.t(s, v);
const D = () => R.dd;
const MAX_PACKETS = 3e5;  /* a summary kept for each: about 75 MB at most */

/* ---------- the file: where each packet is, its time, sizes and link type ---------- */
function open(buf, name = '') {
  const b = buf instanceof Uint8Array ? buf : new Uint8Array(buf), dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (b.length < 24) throw new Error(t("This isn't a network capture StellarVisor can read (pcap or pcapng)."));
  let cap = 4096, n = 0, cut = false, bad = 0;
  let OFF = new Uint32Array(cap), CAP = new Uint32Array(cap), LEN = new Uint32Array(cap), TS = new Float64Array(cap), LINK = new Uint16Array(cap);
  const push = (off, cl, ol, ts, lt) => {
    if (n === MAX_PACKETS) { cut = true; return false; }
    if (n === cap) { cap *= 2; const g = (a, T) => { const x = new T(cap); x.set(a); return x; }; OFF = g(OFF, Uint32Array); CAP = g(CAP, Uint32Array); LEN = g(LEN, Uint32Array); TS = g(TS, Float64Array); LINK = g(LINK, Uint16Array); }
    OFF[n] = off; CAP[n] = cl; LEN[n] = ol; TS[n] = ts; LINK[n] = lt; n++; return true;
  };
  const m = dv.getUint32(0, false);
  let fmt;
  if (m === 0xA1B2C3D4 || m === 0xD4C3B2A1 || m === 0xA1B23C4D || m === 0x4D3CB2A1) {
    const le = m === 0xD4C3B2A1 || m === 0x4D3CB2A1, nano = m === 0xA1B23C4D || m === 0x4D3CB2A1, lt = dv.getUint32(20, le) & 0xFFFF;
    fmt = 'pcap';
    for (let p = 24; p + 16 <= b.length;) {
      const s = dv.getUint32(p, le), f = dv.getUint32(p + 4, le), cl = dv.getUint32(p + 8, le), ol = dv.getUint32(p + 12, le);
      if (cl > 262144 * 4 || p + 16 + cl > b.length) { bad++; break; }
      if (!push(p + 16, cl, ol, s + f / (nano ? 1e9 : 1e6), lt)) break;
      p += 16 + cl;
    }
  } else if (m === 0x0A0D0D0A) {
    fmt = 'pcapng';
    let le = true, ifs = [];
    for (let p = 0; p + 12 <= b.length;) {
      let type = dv.getUint32(p, le), len = dv.getUint32(p + 4, le);
      if (type === 0x0A0D0D0A) { const bom = dv.getUint32(p + 8, true); le = bom === 0x1A2B3C4D; if (!le && bom !== 0x4D3C2B1A) { bad++; break; } len = dv.getUint32(p + 4, le); ifs = []; }
      if (len < 12 || len % 4 || p + len > b.length) { bad++; break; }
      if (type === 1 && len >= 20) {
        /* an interface: its link type and its time resolution (if_tsresol: 10^-k or 2^-k seconds; microseconds by default) */
        let res = 1e-6, q = p + 16;
        while (q + 4 <= p + len - 4) { const code = dv.getUint16(q, le), ol = dv.getUint16(q + 2, le); if (code === 0) break; if (code === 9 && ol >= 1) { const v = b[q + 4]; res = v & 0x80 ? 2 ** -(v & 0x7F) : 10 ** -v; } q += 4 + Math.ceil(ol / 4) * 4; }
        ifs.push({ lt: dv.getUint16(p + 8, le), res });
      } else if (type === 6 && len >= 32) {
        const If = ifs[dv.getUint32(p + 8, le)] || { lt: 1, res: 1e-6 }, ts = (dv.getUint32(p + 12, le) * 4294967296 + dv.getUint32(p + 16, le)) * If.res;
        const cl = dv.getUint32(p + 20, le), ol = dv.getUint32(p + 24, le);
        if (28 + cl > len) { bad++; } else if (!push(p + 28, cl, ol, ts, If.lt)) break;
      } else if (type === 3 && len >= 16) {
        const If = ifs[0] || { lt: 1 }, ol = dv.getUint32(p + 8, le), cl = Math.min(ol, len - 16);
        if (!push(p + 12, cl, ol, NaN, If.lt)) break;
      } else if (type === 2 && len >= 32) {
        const If = ifs[dv.getUint16(p + 8, le)] || { lt: 1, res: 1e-6 }, ts = (dv.getUint32(p + 12, le) * 4294967296 + dv.getUint32(p + 16, le)) * If.res, cl = dv.getUint32(p + 20, le), ol = dv.getUint32(p + 24, le);
        if (28 + cl <= len && !push(p + 28, cl, ol, ts, If.lt)) break;
      }
      p += len;
    }
  } else if (m === 0x58435000 || m === 0x47424C00) throw new Error(t('This capture is in a format StellarVisor can’t read yet: save it as pcap or pcapng.'));
  else throw new Error(t("This isn't a network capture StellarVisor can read (pcap or pcapng)."));
  const first = TS.subarray(0, n).find(v => !isNaN(v));
  const V = { name, fmt, b, n, cut, bad, OFF, CAP, LEN, TS, LINK, t0: first ?? 0, sum: new Array(n), done: 0, finished: n === 0, stats: newStats() };
  V.bytes = 0; for (let i = 0; i < n; i++) V.bytes += LEN[i];
  return V;
}
const newStats = () => ({ proto: new Map(), conv: new Map(), dns: new Map(), sni: new Map(), http: [] });

/* ---------- reading a packet ---------- */
const u16 = (b, p) => (b[p] << 8) | b[p + 1];
const u32 = (b, p) => ((b[p] << 24) >>> 0) + (b[p + 1] << 16) + (b[p + 2] << 8) + b[p + 3];
const HEX2 = Array.from({ length: 256 }, (_, i) => i.toString(16).padStart(2, '0')), LATIN = new TextDecoder('latin1'), UTF8 = new TextDecoder();
const mac = (b, p) => `${HEX2[b[p]]}:${HEX2[b[p + 1]]}:${HEX2[b[p + 2]]}:${HEX2[b[p + 3]]}:${HEX2[b[p + 4]]}:${HEX2[b[p + 5]]}`;
const ip4 = (b, p) => `${b[p]}.${b[p + 1]}.${b[p + 2]}.${b[p + 3]}`;
function ip6(b, p) {
  const g = []; for (let i = 0; i < 8; i++) g.push(u16(b, p + i * 2).toString(16));
  /* the longest run of zero groups as :: */
  let bs = -1, bl = 0; for (let i = 0; i < 8;) { if (g[i] === '0') { let j = i; while (j < 8 && g[j] === '0') j++; if (j - i > bl && j - i > 1) { bs = i; bl = j - i; } i = j; } else i++; }
  return bs < 0 ? g.join(':') : `${g.slice(0, bs).join(':')}::${g.slice(bs + bl).join(':')}`;
}
const ETHER = { 0x0800: 'IPv4', 0x86DD: 'IPv6', 0x0806: 'ARP', 0x8100: 'VLAN', 0x88CC: 'LLDP', 0x888E: 'EAPOL', 0x8863: 'PPPoE', 0x8864: 'PPPoE', 0x8847: 'MPLS', 0x88A8: 'VLAN', 0x893A: 'IEEE 1905', 0x88E5: 'MACsec' };
const IPP = { 1: 'ICMP', 2: 'IGMP', 6: 'TCP', 17: 'UDP', 41: 'IPv6', 47: 'GRE', 50: 'ESP', 51: 'AH', 58: 'ICMPv6', 89: 'OSPF', 103: 'PIM', 112: 'VRRP', 132: 'SCTP' };
const PORTS = { 20: 'FTP', 21: 'FTP', 22: 'SSH', 23: 'Telnet', 25: 'SMTP', 53: 'DNS', 67: 'DHCP', 68: 'DHCP', 69: 'TFTP', 80: 'HTTP', 88: 'Kerberos', 110: 'POP3', 123: 'NTP', 137: 'NBNS', 138: 'NetBIOS', 139: 'NetBIOS', 143: 'IMAP', 161: 'SNMP', 162: 'SNMP', 389: 'LDAP', 443: 'HTTPS', 445: 'SMB', 465: 'SMTPS', 514: 'Syslog', 587: 'SMTP', 636: 'LDAPS', 853: 'DoT', 993: 'IMAPS', 995: 'POP3S', 1194: 'OpenVPN', 1900: 'SSDP', 3306: 'MySQL', 3389: 'RDP', 3478: 'STUN', 5060: 'SIP', 5353: 'mDNS', 5355: 'LLMNR', 5432: 'PostgreSQL', 5900: 'VNC', 6379: 'Redis', 8080: 'HTTP', 27017: 'MongoDB', 51820: 'WireGuard' };
const QTYPE = { 1: 'A', 2: 'NS', 5: 'CNAME', 6: 'SOA', 12: 'PTR', 15: 'MX', 16: 'TXT', 28: 'AAAA', 33: 'SRV', 35: 'NAPTR', 41: 'OPT', 43: 'DS', 46: 'RRSIG', 47: 'NSEC', 48: 'DNSKEY', 64: 'SVCB', 65: 'HTTPS', 255: 'ANY' };
const RCODE = { 1: 'Format error', 2: 'Server failure', 3: 'No such name', 4: 'Not implemented', 5: 'Refused' };
const ICMP4 = { 0: 'Echo (ping) reply', 3: 'Destination unreachable', 4: 'Source quench', 5: 'Redirect', 8: 'Echo (ping) request', 9: 'Router advertisement', 10: 'Router solicitation', 11: 'Time to live exceeded', 12: 'Parameter problem', 13: 'Timestamp request', 14: 'Timestamp reply' };
const ICMP6 = { 1: 'Destination unreachable', 2: 'Packet too big', 3: 'Time exceeded', 4: 'Parameter problem', 128: 'Echo (ping) request', 129: 'Echo (ping) reply', 130: 'Multicast listener query', 131: 'Multicast listener report', 133: 'Router solicitation', 134: 'Router advertisement', 135: 'Neighbor solicitation', 136: 'Neighbor advertisement', 137: 'Redirect', 143: 'Multicast listener report v2' };
const DHCP = { 1: 'Discover', 2: 'Offer', 3: 'Request', 4: 'Decline', 5: 'ACK', 6: 'NAK', 7: 'Release', 8: 'Inform' };
const TLSV = { 0x0301: 'TLS 1.0', 0x0302: 'TLS 1.1', 0x0303: 'TLS 1.2', 0x0304: 'TLS 1.3', 0x0300: 'SSL 3.0' };
const HS = { 1: 'Client Hello', 2: 'Server Hello', 4: 'New Session Ticket', 8: 'Encrypted Extensions', 11: 'Certificate', 12: 'Server Key Exchange', 13: 'Certificate Request', 14: 'Server Hello Done', 15: 'Certificate Verify', 16: 'Client Key Exchange', 20: 'Finished' };
const HTTP_START = /^(GET|POST|PUT|DELETE|HEAD|OPTIONS|PATCH|CONNECT|TRACE|PROPFIND|NOTIFY|M-SEARCH|SUBSCRIBE) \S+ (HTTP|RTSP)\/\d|^HTTP\/\d(\.\d)? \d{3}/;

/* a DNS name at p (compressed names followed at most 24 jumps); [name, where it ends in the message] */
function dnsName(b, s, e, p) {
  const parts = []; let end = -1, jumps = 0, len = 0;
  while (p < e) {
    const l = b[p];
    if (l === 0) { if (end < 0) end = p + 1; break; }
    if ((l & 0xC0) === 0xC0) { if (p + 1 >= e || ++jumps > 24) return null; if (end < 0) end = p + 2; p = s + (((l & 0x3F) << 8) | b[p + 1]); continue; }
    if (l > 63 || p + 1 + l > e || (len += l + 1) > 255) return null;
    parts.push(UTF8.decode(b.subarray(p + 1, p + 1 + l))); p += 1 + l;  /* (UTF-8: mDNS names such as Ana’s iPhone) */
  }
  return end < 0 ? null : [parts.join('.') || '<root>', end];
}
function dns(b, s, e, L) {
  if (e - s < 12) return null;
  const id = u16(b, s), fl = u16(b, s + 2), qd = u16(b, s + 4), an = u16(b, s + 6), resp = !!(fl & 0x8000), rc = fl & 15;
  let p = s + 12; const qs = [], ans = [];
  for (let i = 0; i < qd && i < 8; i++) { const nm = dnsName(b, s, e, p); if (!nm || nm[1] + 4 > e) break; qs.push([nm[0], u16(b, nm[1])]); p = nm[1] + 4; }
  for (let i = 0; i < an && i < 16; i++) {
    const nm = dnsName(b, s, e, p); if (!nm || nm[1] + 10 > e) break;
    const ty = u16(b, nm[1]), rl = u16(b, nm[1] + 8), d = nm[1] + 10; if (d + rl > e) break;
    let v = '';
    if (ty === 1 && rl === 4) v = ip4(b, d); else if (ty === 28 && rl === 16) v = ip6(b, d); else if (ty === 5 || ty === 12 || ty === 2) { const x = dnsName(b, s, e, d); v = x ? x[0] : ''; }
    ans.push([QTYPE[ty] || `TYPE${ty}`, v]); p = d + rl;
  }
  const q = qs[0];
  const info = `${resp ? 'Standard query response' : 'Standard query'} 0x${id.toString(16).padStart(4, '0')}${rc ? ` ${RCODE[rc] || `rcode ${rc}`}` : ''}${q ? ` ${QTYPE[q[1]] || `TYPE${q[1]}`} ${q[0]}` : ''}${ans.length ? ` ${ans.slice(0, 3).map(a => `${a[0]} ${a[1]}`).join(' ')}` : ''}`;
  if (L) L.push({ name: 'DNS', f: [['ID', `0x${id.toString(16).padStart(4, '0')}`], [t('Kind'), resp ? t('Response') : t('Query')], ...(rc ? [[t('Result'), RCODE[rc] || String(rc)]] : []), ...qs.map(x => [t('Question'), `${x[0]} ${QTYPE[x[1]] || x[1]}`]), ...ans.map(a => [t('Answer'), `${a[0]} ${a[1]}`])] });
  return { info, q: q ? q[0] : '', resp };
}
/* a TLS record: the handshake's name, and the server name and version a Client Hello asks for */
function tls(b, s, e, L) {
  if (e - s < 5) return null;
  const ct = b[s], ver = u16(b, s + 1);
  if (ct < 20 || ct > 24 || (ver >> 8) !== 3) return null;
  const names = { 20: 'Change Cipher Spec', 21: 'Alert', 22: 'Handshake', 23: 'Application Data', 24: 'Heartbeat' };
  /* the record's own version says little (TLS 1.3 writes 1.2 there): only a hello's is told */
  let info = names[ct], sni = '', alpn = '', v = '';
  if (ct === 22 && e - s >= 9) {
    const hs = b[s + 5]; info = HS[hs] || `Handshake ${hs}`;
    if (hs === 1 || hs === 2) {
      let p = s + 9; const hv = u16(b, p); v = TLSV[hv] || v; p += 2 + 32;
      if (p < e) { p += 1 + b[p]; }
      if (hs === 1) { if (p + 2 <= e) p += 2 + u16(b, p); if (p < e) p += 1 + b[p]; }
      else p += 3;
      if (p + 2 <= e) {
        const xe = Math.min(e, p + 2 + u16(b, p)); p += 2;
        while (p + 4 <= xe) {
          const ty = u16(b, p), l = u16(b, p + 2), d = p + 4; if (d + l > xe) break;
          if (ty === 0 && l >= 5 && b[d + 2] === 0) { const nl = u16(b, d + 3); if (d + 5 + nl <= d + l) sni = UTF8.decode(b.subarray(d + 5, d + 5 + nl)); }
          if (ty === 16 && l >= 3) { const al = b[d + 2]; if (d + 3 + al <= d + l) alpn = UTF8.decode(b.subarray(d + 3, d + 3 + al)); }
          if (ty === 43) { if (hs === 2 && l === 2) v = TLSV[u16(b, d)] || v; else if (hs === 1) for (let k = d + 1; k + 1 < d + l; k += 2) if (u16(b, k) === 0x0304) v = 'TLS 1.3'; }
          p = d + l;
        }
      }
    }
  }
  if (L) L.push({ name: 'TLS', f: [[t('Record'), names[ct] || String(ct)], ...(ct === 22 ? [['Handshake', info]] : []), ...(v ? [[t('Version'), v]] : []), ...(sni ? [[t('Server name'), sni]] : []), ...(alpn ? [['ALPN', alpn]] : [])] });
  return { info: `${v ? `${v} ` : ''}${info}${sni ? ` · ${sni}` : ''}`, sni, v };
}
const tcpFlags = f => ['FIN', 'SYN', 'RST', 'PSH', 'ACK', 'URG', 'ECE', 'CWR'].filter((_, i) => f & (1 << i)).join(', ');
/* the application on top of TCP or UDP: [protocol, line] or null */
function app(b, p, e, sp, dp, udp, L, S) {
  const port = (x, y) => sp === x || dp === x || (y && (sp === y || dp === y));
  const len = e - p; if (len <= 0) return null;
  if (udp && (port(53) || port(5353) || port(5355) || port(137))) { const r = dns(b, p, e, L); if (r) { if (S && r.q && !r.resp) S.dns.set(r.q, (S.dns.get(r.q) || 0) + 1); return [port(5353) ? 'mDNS' : port(5355) ? 'LLMNR' : port(137) ? 'NBNS' : 'DNS', r.info]; } }
  if (!udp && port(53) && len > 14) { const r = dns(b, p + 2, e, L); if (r) return ['DNS', r.info]; }
  if (udp && port(67, 68) && len > 240) { let q = p + 240, ty = 0; while (q + 2 <= e && b[q] !== 255) { if (b[q] === 0) { q++; continue; } if (b[q] === 53 && b[q + 1] === 1) ty = b[q + 2]; q += 2 + b[q + 1]; } const x = DHCP[ty] || 'DHCP'; if (L) L.push({ name: 'DHCP', f: [[t('Kind'), x], [t('Client address'), mac(b, p + 28)]] }); return ['DHCP', `DHCP ${x} · ${mac(b, p + 28)}`]; }
  if (udp && port(123) && len >= 48) { const mode = b[p] & 7; return ['NTP', `NTP ${['', 'symmetric active', 'symmetric passive', 'client', 'server', 'broadcast'][mode] || `mode ${mode}`}`]; }
  if (udp && port(443) && (b[p] & 0x80) && len > 6) { const ver = u32(b, p + 1); return ['QUIC', ver ? `QUIC ${ver === 1 ? 'v1' : ver === 0x6b3343cf ? 'v2' : `0x${ver.toString(16)}`} · ${['Initial', '0-RTT', 'Handshake', 'Retry'][(b[p] >> 4) & 3]}` : 'QUIC Version Negotiation']; }
  if (udp && port(443) && len > 0) return ['QUIC', 'QUIC · Protected payload'];
  /* text protocols start with a capital letter (GET, HTTP/1.1, M-SEARCH, SSH-): the rest is never decoded as text */
  const head = b[p] >= 65 && b[p] <= 90 ? LATIN.decode(b.subarray(p, Math.min(e, p + 512))) : '';
  if (HTTP_START.test(head)) {
    const line = head.split(/\r?\n/)[0], proto = port(1900) ? 'SSDP' : /RTSP/.test(line) ? 'RTSP' : 'HTTP';
    if (L) L.push({ name: proto, f: head.split(/\r?\n/).slice(0, 24).filter(Boolean).map((h, i) => (i ? [h.split(':')[0], h.slice(h.indexOf(':') + 1).trim()] : [t('First line'), h])) });
    if (S && proto === 'HTTP' && /^[A-Z]+ /.test(line) && S.http.length < 2000) { const host = (/\r?\nhost:\s*([^\r\n]+)/i.exec(head) || [])[1] || ''; S.http.push([line.split(' ').slice(0, 2).join(' '), host]); }
    return [proto, line];
  }
  if (!udp) { const r = tls(b, p, e, L); if (r) { if (S && r.sni) S.sni.set(r.sni, (S.sni.get(r.sni) || 0) + 1); return ['TLS', r.info]; } }
  if (/^SSH-\d/.test(head)) return ['SSH', head.split(/\r?\n/)[0]];
  return null;
}
/* one packet: its summary [protocol, source, destination, line] and, if asked for, its layers */
function decode(V, i, L, S) {
  const b = V.b, s = V.OFF[i], e = s + V.CAP[i], lt = V.LINK[i];
  let p = s, et = -1, src = '', dst = '', proto = '', info = '';
  if (lt === 1) {
    if (e - p < 14) return ['?', '', '', t('Damaged packet')];
    src = mac(b, p + 6); dst = mac(b, p); et = u16(b, p + 12); p += 14;
    const f = [[t('Destination'), dst], [t('Source'), src]];
    while ((et === 0x8100 || et === 0x88A8) && p + 4 <= e) { f.push(['VLAN', String(u16(b, p) & 0xFFF)]); et = u16(b, p + 2); p += 4; }
    if (L) L.push({ name: 'Ethernet', f: [...f, [t('Type'), ETHER[et] || `0x${et.toString(16).padStart(4, '0')}`]] });
    if (et <= 1500) return ['LLC', src, dst, `IEEE 802.3 · ${et} B`];
  } else if (lt === 113 && e - p >= 16) { et = u16(b, p + 14); p += 16; if (L) L.push({ name: 'Linux cooked', f: [[t('Type'), ETHER[et] || String(et)]] }); }
  else if (lt === 276 && e - p >= 20) { et = u16(b, p); p += 20; if (L) L.push({ name: 'Linux cooked v2', f: [[t('Type'), ETHER[et] || String(et)]] }); }
  else if ((lt === 0 || lt === 108) && e - p >= 4) { const fam = lt === 0 ? (b[p] || b[p + 3]) : u32(b, p); et = fam === 2 ? 0x0800 : [10, 24, 28, 30].includes(fam) ? 0x86DD : -1; p += 4; if (L) L.push({ name: t('Loopback'), f: [[t('Family'), String(fam)]] }); }
  else if (lt === 101 || lt === 12 || lt === 14 || lt === 228 || lt === 229) { const v = b[p] >> 4; et = v === 4 ? 0x0800 : v === 6 ? 0x86DD : -1; }
  else if (lt === 105 || lt === 127 || lt === 163) return ['802.11', '', '', t('Wi-Fi frame (not decoded)')];
  else return [`LINK ${lt}`, '', '', t('Link type {n} (not decoded)', { n: lt })];
  /* the network */
  let ipp = -1, ipEnd = e;
  if (et === 0x0800 && e - p >= 20) {
    const ihl = (b[p] & 15) * 4, total = u16(b, p + 2), frag = u16(b, p + 6);
    ipp = b[p + 9]; src = ip4(b, p + 12); dst = ip4(b, p + 16); ipEnd = Math.min(e, p + Math.max(total, ihl));
    if (L) L.push({ name: 'IPv4', f: [[t('Source'), src], [t('Destination'), dst], [t('Protocol'), IPP[ipp] || String(ipp)], ['TTL', String(b[p + 8])], [t('Length'), String(total)], ...(frag & 0x3FFF ? [[t('Fragment'), `offset ${(frag & 0x1FFF) * 8}${frag & 0x2000 ? ', more' : ''}`]] : [])] });
    if (frag & 0x1FFF) return ['IPv4', src, dst, t('Fragment of a larger packet')];
    p += ihl;
  } else if (et === 0x86DD && e - p >= 40) {
    ipp = b[p + 6]; src = ip6(b, p + 8); dst = ip6(b, p + 24); ipEnd = Math.min(e, p + 40 + u16(b, p + 4));
    const f = [[t('Source'), src], [t('Destination'), dst], ['Hop limit', String(b[p + 7])]];
    p += 40;
    for (let k = 0; k < 8 && (ipp === 0 || ipp === 43 || ipp === 60 || ipp === 44 || ipp === 51) && p + 8 <= e; k++) { const nx = b[p], l = ipp === 44 ? 8 : ipp === 51 ? (b[p + 1] + 2) * 4 : (b[p + 1] + 1) * 8; f.push([t('Extension'), ipp === 44 ? t('Fragment') : String(ipp)]); ipp = nx; p += l; }
    if (L) L.push({ name: 'IPv6', f: [...f, [t('Next'), IPP[ipp] || String(ipp)]] });
  } else if (et === 0x0806 && e - p >= 28) {
    const op = u16(b, p + 6), sip = ip4(b, p + 14), tip = ip4(b, p + 24), smac = mac(b, p + 8);
    if (L) L.push({ name: 'ARP', f: [[t('Kind'), op === 1 ? t('Request') : op === 2 ? t('Reply') : String(op)], [t('Sender'), `${sip} · ${smac}`], [t('Target'), tip]] });
    return ['ARP', src, dst || 'Broadcast', op === 1 ? `Who has ${tip}? Tell ${sip}` : op === 2 ? `${sip} is at ${smac}` : `ARP ${op}`];
  } else return [ETHER[et] || (et >= 0 ? `0x${et.toString(16).padStart(4, '0')}` : '?'), src, dst, ''];
  /* the transport */
  if (ipp === 6 && ipEnd - p >= 20) {
    const sp = u16(b, p), dp = u16(b, p + 2), seq = u32(b, p + 4), ack = u32(b, p + 8), off = (b[p + 12] >> 4) * 4, fl = b[p + 13], win = u16(b, p + 14), pl = Math.max(0, ipEnd - p - off);
    if (L) L.push({ name: 'TCP', f: [[t('Source port'), String(sp)], [t('Destination port'), String(dp)], [t('Flags'), tcpFlags(fl) || '—'], ['Seq', String(seq)], ['Ack', String(ack)], [t('Window'), String(win)], [t('Data'), `${pl} B`]] });
    if (S) { const k = src < dst ? `${src}|${dst}` : `${dst}|${src}`; const c = S.conv.get(k) || [0, 0]; c[0]++; c[1] += V.LEN[i]; S.conv.set(k, c); }
    const a = pl ? app(b, p + off, ipEnd, sp, dp, false, L, S) : null;
    return a ? [a[0], src, dst, a[1]] : ['TCP', src, dst, `${sp} → ${dp} [${tcpFlags(fl)}]${pl ? ` Len=${pl}` : ''}${PORTS[dp] || PORTS[sp] ? ` · ${PORTS[dp] || PORTS[sp]}` : ''}`];
  }
  if (ipp === 17 && ipEnd - p >= 8) {
    const sp = u16(b, p), dp = u16(b, p + 2), ul = u16(b, p + 4);
    if (L) L.push({ name: 'UDP', f: [[t('Source port'), String(sp)], [t('Destination port'), String(dp)], [t('Length'), String(ul)]] });
    if (S) { const k = src < dst ? `${src}|${dst}` : `${dst}|${src}`; const c = S.conv.get(k) || [0, 0]; c[0]++; c[1] += V.LEN[i]; S.conv.set(k, c); }
    const a = app(b, p + 8, Math.min(ipEnd, p + Math.max(8, ul)), sp, dp, true, L, S);
    return a ? [a[0], src, dst, a[1]] : ['UDP', src, dst, `${sp} → ${dp} Len=${Math.max(0, ul - 8)}${PORTS[dp] || PORTS[sp] ? ` · ${PORTS[dp] || PORTS[sp]}` : ''}`];
  }
  if ((ipp === 1 || ipp === 58) && ipEnd - p >= 4) {
    const ty = b[p], code = b[p + 1], name = (ipp === 1 ? ICMP4 : ICMP6)[ty] || `type ${ty}`;
    if (L) L.push({ name: ipp === 1 ? 'ICMP' : 'ICMPv6', f: [[t('Type'), `${ty} · ${name}`], [t('Code'), String(code)]] });
    const extra = (ty === 8 || ty === 0 || ty === 128 || ty === 129) && ipEnd - p >= 8 ? ` id=0x${u16(b, p + 4).toString(16).padStart(4, '0')} seq=${u16(b, p + 6)}` : ty === 135 && ipEnd - p >= 24 ? ` for ${ip6(b, p + 8)}` : '';
    return [ipp === 1 ? 'ICMP' : 'ICMPv6', src, dst, `${name}${extra}`];
  }
  return [IPP[ipp] || `IP ${ipp}`, src, dst, ''];
}
/* a packet's summary, read once (and counted in the summary when it is read in order) */
function summ(V, i) { let s = V.sum[i]; if (!s) { s = decode(V, i, null, null); V.sum[i] = s; } return s; }
/* the whole capture read in the background, a slice at a time, for the filters and the summary */
function work(V) {
  if (V.finished || V.stop) return;
  const end = performance.now() + 14;
  while (V.done < V.n && performance.now() < end) {
    for (let k = 0; k < 200 && V.done < V.n; k++) {
      const i = V.done++, s = decode(V, i, null, V.stats); V.sum[i] = s;
      V.stats.proto.set(s[0], (V.stats.proto.get(s[0]) || 0) + 1);
    }
  }
  if (V.done >= V.n) V.finished = true;
  if (V.notify) V.notify();
  if (!V.finished) setTimeout(() => work(V), 0);
}
/* everything at once (tests, small captures) */
function readAll(V) { while (V.done < V.n) { const i = V.done++, s = decode(V, i, null, V.stats); V.sum[i] = s; V.stats.proto.set(s[0], (V.stats.proto.get(s[0]) || 0) + 1); } V.finished = true; return V; }

function render(d, ctx) {
  const V = d.view, dd = D(), esc = dd.esc, ui = d.ui || (d.ui = { q: '', proto: '', sel: null, tab: 'packets' });
  ctx.body.className = 'pages';
  ctx.body.innerHTML = `<div class="pg md-body wide dd-pg pk-pg">
    <header class="dd-head">
      <div class="dd-bar">${dd.seg([['packets', t('Packets')], ['summary', t('Summary')]], ui.tab, 'pktab', t('View'))}
        <label class="lg-q dd-q">${dd.ICON('search')}<input type="search" placeholder="${esc(t('Search the packets'))}" value="${esc(ui.q)}" spellcheck="false" aria-label="${esc(t('Search the packets'))}"></label>
        <span class="dd-count" aria-live="polite"></span><span class="sb-sp"></span><span class="dd-fmt">${esc(V.fmt)}</span></div>
      <div class="dd-chips" role="group" aria-label="${esc(t('Protocol'))}"></div>
      <div class="dd-notes"></div>
    </header>
    <div class="pk-main"></div>
  </div>`;
  const root = ctx.body.querySelector('.pk-pg'), main = root.querySelector('.pk-main'), chips = root.querySelector('.dd-chips'), notes = root.querySelector('.dd-notes'), count = root.querySelector('.dd-count');
  requestAnimationFrame(() => dd.segFix(root, true));
  let L = null;
  const rel = i => (isNaN(V.TS[i]) ? '' : (V.TS[i] - V.t0).toFixed(6));
  const rows = () => {
    const q = dd.fold(ui.q.trim());
    if (!q && !ui.proto) return V.all || (V.all = Uint32Array.from({ length: V.n }, (_, i) => i));
    const out = [];
    for (let i = 0; i < V.done; i++) { const s = V.sum[i]; if ((!ui.proto || s[0] === ui.proto) && (!q || dd.fold(`${s[0]} ${s[1]} ${s[2]} ${s[3]}`).includes(q))) out.push(i); }
    return out;
  };
  const head = () => {
    const ps = [...V.stats.proto].sort((a, b) => b[1] - a[1]).slice(0, 16);
    chips.innerHTML = ps.length ? `<button class="lg-f${!ui.proto ? ' on' : ''}" data-pkp="" aria-pressed="${!ui.proto}">${esc(t('All'))}<em>${dd.num(V.n)}</em></button>${ps.map(([p, n]) => `<button class="lg-f${ui.proto === p ? ' on' : ''}" data-pkp="${esc(p)}" aria-pressed="${ui.proto === p}">${esc(p)}<em>${dd.num(n)}</em></button>`).join('')}` : '';
    const m = [];
    if (!V.finished) m.push(`<div class="dd-prog" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(V.done / V.n * 100)}"><span>${esc(t('Reading the capture… {pct} %', { pct: Math.round(V.done / V.n * 100) }))}</span><i><b style="width:${(V.done / V.n * 100).toFixed(1)}%"></b></i></div>`);
    if (V.cut) m.push(`<p class="dd-note">${dd.ICON('shield')}<span>${esc(t('Only the first {n} packets are shown.', { n: dd.num(MAX_PACKETS) }))}</span></p>`);
    if (V.bad) m.push(`<p class="dd-note">${dd.ICON('shield')}<span>${esc(t('The file ends early or is damaged: the packets after that point are missing.'))}</span></p>`);
    notes.innerHTML = m.join('');
  };
  const detail = i => {
    const Ls = []; decode(V, i, Ls, null);
    const b = V.b.subarray(V.OFF[i], V.OFF[i] + V.CAP[i]);
    return `<div class="dd-kvs">${dd.kv(t('Time'), isNaN(V.TS[i]) ? '' : `${dd.when(V.TS[i] * 1000)}`)}${dd.kv(t('Since the first packet'), rel(i) ? `${rel(i)} s` : '', true)}${dd.kv(t('Length'), `${dd.num(V.LEN[i])} B${V.CAP[i] < V.LEN[i] ? ` (${t('{n} B captured', { n: dd.num(V.CAP[i]) })})` : ''}`)}</div>
      ${Ls.map(l => `<h4>${esc(l.name)}</h4><dl class="dd-pairs">${l.f.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl>`).join('')}
      <h4>${esc(t('Bytes'))}</h4><pre class="dd-pre dd-hex">${esc(dd.hexDump(b, 4096))}</pre>${b.length > 4096 ? `<p class="dd-faint">${esc(t('Showing the first {n} bytes.', { n: dd.num(4096) }))}</p>` : ''}`;
  };
  const packets = () => {
    main.innerHTML = '<div class="dd-body"></div>';
    L = dd.list(main.querySelector('.dd-body'), {
      ui, label: d.name, cls: 'pk-tbl',
      cols: [{ k: 'n', label: '#', cls: 'dd-n' }, { k: 't', label: t('Time'), cls: 'pk-t' }, { k: 's', label: t('Source') }, { k: 'd', label: t('Destination') }, { k: 'p', label: t('Protocol'), cls: 'pk-p' }, { k: 'l', label: t('Length'), cls: 'pk-l' }, { k: 'i', label: t('Info') }],
      rows,
      row: i => { const s = summ(V, i); return `<td class="dd-n">${i + 1}</td><td class="pk-t">${rel(i)}</td><td class="pk-a" title="${esc(s[1])}">${esc(s[1])}</td><td class="pk-a" title="${esc(s[2])}">${esc(s[2])}</td><td class="pk-p"><span class="pk-pr" data-p="${esc(s[0])}">${esc(s[0])}</span></td><td class="pk-l">${V.LEN[i]}</td><td class="pk-i" title="${esc(s[3])}">${esc(s[3])}</td>`; },
      detailTitle: i => esc(t('Packet {n}', { n: dd.num(i + 1) })),
      detail,
      empty: () => `<div class="es es-sm"><b>${esc(V.n ? t('Nothing found') : t('No packets'))}</b><p>${esc(V.n ? t('No packet matches the filters.') : t('This capture has no packets.'))}</p></div>`,
    });
    L.paint(true);
  };
  const summary = () => {
    const S = V.stats, top = (m, k) => [...m].sort((a, b) => b[1] - a[1]).slice(0, k);
    const dur = V.n > 1 ? (V.TS[V.n - 1] - V.t0) * 1000 : 0, maxP = Math.max(1, ...[...S.proto.values()]);
    const conv = [...S.conv].sort((a, b) => b[1][1] - a[1][1]).slice(0, 25);
    main.innerHTML = `${dd.cards([[t('Packets'), dd.num(V.n)], [t('Bytes'), dd.bytes(V.bytes)], [t('Duration'), dd.ms(dur)], dur > 0 ? [t('Average'), `${dd.bytes(V.bytes / (dur / 1000))}/s`] : null, !isNaN(V.TS[0]) ? [t('Started'), dd.when(V.t0 * 1000)] : null])}
      ${V.finished ? '' : `<p class="dd-faint">${esc(t('Still reading: the figures grow as the capture is read.'))}</p>`}
      <div class="pk-sum">
        <section id="pk-s-proto"><h3>${esc(t('Protocols'))}</h3><ol class="dd-bars">${top(S.proto, 20).map(([p, n]) => `<li><span>${esc(p)}</span><i><b style="width:${(n / maxP * 100).toFixed(1)}%"></b></i><em>${dd.num(n)}</em></li>`).join('')}</ol></section>
        <section id="pk-s-conv"><h3>${esc(t('Who talked to whom'))}</h3>${conv.length ? `<table class="dd-tbl"><thead><tr><th scope="col">${esc(t('Between'))}</th><th scope="col" class="r">${esc(t('Packets'))}</th><th scope="col" class="r">${esc(t('Bytes'))}</th></tr></thead><tbody>${conv.map(([k, [n, by]]) => `<tr><td class="pk-a">${esc(k.split('|').join(' ↔ '))}</td><td class="r">${dd.num(n)}</td><td class="r">${dd.bytes(by)}</td></tr>`).join('')}</tbody></table>` : `<p class="dd-faint">${esc(t('None'))}</p>`}</section>
        <section id="pk-s-dns"><h3>${esc(t('Names asked of DNS'))}</h3>${S.dns.size ? `<ol class="dd-names">${top(S.dns, 60).map(([n, c]) => `<li><span>${esc(n)}</span><em>${dd.num(c)}</em></li>`).join('')}</ol>` : `<p class="dd-faint">${esc(t('None'))}</p>`}</section>
        <section id="pk-s-tls"><h3>${esc(t('Sites reached over TLS'))}</h3>${S.sni.size ? `<ol class="dd-names">${top(S.sni, 60).map(([n, c]) => `<li><span>${esc(n)}</span><em>${dd.num(c)}</em></li>`).join('')}</ol>` : `<p class="dd-faint">${esc(t('None'))}</p>`}</section>
        ${S.http.length ? `<section id="pk-s-http"><h3>${esc(t('HTTP requests'))}</h3><ol class="dd-names">${S.http.slice(0, 200).map(([l, h]) => `<li><span>${esc(l)}</span><em>${esc(h)}</em></li>`).join('')}</ol></section>` : ''}
      </div>`;
  };
  const show = keep => {
    root.querySelector('.dd-q').hidden = ui.tab !== 'packets'; chips.hidden = ui.tab !== 'packets';
    if (ui.tab === 'packets') { if (!L || !main.querySelector('.dd-list')) packets(); else L.paint(keep); const n = rows().length; count.textContent = n === V.n ? '' : (n === 1 ? t('{n} packet', { n: 1 }) : t('{n} packets', { n: dd.num(n) })); }
    else { L = null; summary(); }
    ctx.refind();
  };
  head(); show(true);
  dd.typed(root.querySelector('.dd-q input'), v => { ui.q = v; ui.sel = null; show(false); ctx.top(); }, 160);
  root.addEventListener('click', e => {
    const tb = e.target.closest('[data-pktab]'); if (tb) { if (ui.tab === tb.dataset.pktab) return; ui.tab = tb.dataset.pktab; dd.segTo(tb); R.sound && R.sound('tab_switch'); show(false); ctx.meta({ toc: toc() }); ctx.top(); return; }
    const pp = e.target.closest('[data-pkp]'); if (pp) { ui.proto = pp.dataset.pkp; ui.sel = null; R.sound && R.sound('tab_switch'); head(); show(false); ctx.top(); }
  });
  /* the background reading: the chips, the notes and the summary again, four times a second at most */
  let pend = 0;
  V.notify = () => { if (pend) return; pend = setTimeout(() => { pend = 0; if (!root.isConnected || d.view !== V) return; head(); if (ui.tab === 'summary') summary(); else if (ui.q || ui.proto) show(true); if (V.finished) ctx.meta({ stats: stats(V) }); }, 250); };
  if (!V.started) { V.started = true; setTimeout(() => work(V), 0); }
  const toc = () => (ui.tab === 'summary' ? [['pk-s-proto', t('Protocols')], ['pk-s-conv', t('Who talked to whom')], ['pk-s-dns', t('Names asked of DNS')], ['pk-s-tls', t('Sites reached over TLS')]].map(([id, text]) => ({ lv: 1, text, id })) : []);
  return { stats: stats(V), toc: toc() };
}
const stats = V => { const dd = D(); return [[dd.num(V.n), V.n === 1 ? t('packet') : t('packets')], [dd.bytes(V.bytes), t('size')], [V.n > 1 ? dd.ms((V.TS[V.n - 1] - V.t0) * 1000) : '—', t('long')]]; };
function free(d) { if (d.view) { d.view.stop = true; d.view.b = null; d.view.sum = []; } }

/* ---------- the preview's sample: a few seconds of a laptop opening a web page ---------- */
function sample() {
  const pk = [], me = [10, 0, 0, 12], gw = [10, 0, 0, 1], web = [93, 184, 216, 34];
  const mm = [0x3c, 0x52, 0x82, 0x1a, 0x2b, 0x3c], gm = [0x00, 0x1a, 0x2b, 0x3c, 0x4d, 0x5e];
  const be16 = v => [v >> 8, v & 255], be32 = v => [(v >>> 24) & 255, (v >> 16) & 255, (v >> 8) & 255, v & 255];
  const eth = (src, dst, type, body) => [...dst, ...src, ...be16(type), ...body];
  const ipv4 = (s, d2, proto, body) => { const tot = 20 + body.length; return [0x45, 0, ...be16(tot), 0x12, 0x34, 0x40, 0, 64, proto, 0, 0, ...s, ...d2, ...body]; };
  const udp = (sp, dp, body) => [...be16(sp), ...be16(dp), ...be16(8 + body.length), 0, 0, ...body];
  const tcp = (sp, dp, seq, ack, fl, body = []) => [...be16(sp), ...be16(dp), ...be32(seq), ...be32(ack), 0x50, fl, ...be16(64240), 0, 0, 0, 0, ...body];
  const qname = n => [...n.split('.').flatMap(l => [l.length, ...[...l].map(c => c.charCodeAt(0))]), 0];
  const dnsQ = (id, n, ty) => [...be16(id), 0x01, 0x00, 0, 1, 0, 0, 0, 0, 0, 0, ...qname(n), ...be16(ty), 0, 1];
  const dnsA = (id, n, ip) => [...be16(id), 0x81, 0x80, 0, 1, 0, 1, 0, 0, 0, 0, ...qname(n), 0, 1, 0, 1, 0xC0, 12, 0, 1, 0, 1, 0, 0, 0x0e, 0x10, 0, 4, ...ip];
  const sni = n => { const name = [...n].map(c => c.charCodeAt(0)); const ext = [0, 0, ...be16(name.length + 5), ...be16(name.length + 3), 0, ...be16(name.length), ...name, 0, 43, 0, 3, 2, 3, 4]; const body = [3, 3, ...new Array(32).fill(7), 0, 0, 2, 0x13, 0x01, 1, 0, ...be16(ext.length), ...ext]; const hs = [1, 0, ...be16(body.length), ...body]; return [22, 3, 1, ...be16(hs.length), ...hs]; };
  let ts = 1764400000.1;
  const add = (bytes, dt) => { ts += dt; pk.push([ts, bytes]); };
  add(eth(mm, [255, 255, 255, 255, 255, 255], 0x0806, [0, 1, 8, 0, 6, 4, 0, 1, ...mm, ...me, 0, 0, 0, 0, 0, 0, ...gw]), 0);
  add(eth(gm, mm, 0x0806, [0, 1, 8, 0, 6, 4, 0, 2, ...gm, ...gw, ...mm, ...me]), .0012);
  add(eth(mm, gm, 0x0800, ipv4(me, gw, 17, udp(53211, 53, dnsQ(0x1a2b, 'example.org', 1)))), .01);
  add(eth(gm, mm, 0x0800, ipv4(gw, me, 17, udp(53, 53211, dnsA(0x1a2b, 'example.org', web)))), .018);
  add(eth(mm, gm, 0x0800, ipv4(me, web, 6, tcp(52144, 443, 1000, 0, 0x02))), .002);
  add(eth(gm, mm, 0x0800, ipv4(web, me, 6, tcp(443, 52144, 5000, 1001, 0x12))), .031);
  add(eth(mm, gm, 0x0800, ipv4(me, web, 6, tcp(52144, 443, 1001, 5001, 0x10))), .0004);
  add(eth(mm, gm, 0x0800, ipv4(me, web, 6, tcp(52144, 443, 1001, 5001, 0x18, sni('example.org')))), .0011);
  add(eth(gm, mm, 0x0800, ipv4(web, me, 6, tcp(443, 52144, 5001, 1100, 0x10))), .03);
  const http = [...'GET /status HTTP/1.1\r\nHost: printer.local\r\nUser-Agent: curl/8.9\r\n\r\n'].map(c => c.charCodeAt(0));
  add(eth(mm, gm, 0x0800, ipv4(me, [10, 0, 0, 40], 6, tcp(52150, 80, 7000, 9000, 0x18, http))), .2);
  const ok = [...'HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: 15\r\n\r\n{"ink":"72 %"}'].map(c => c.charCodeAt(0));
  add(eth(gm, mm, 0x0800, ipv4([10, 0, 0, 40], me, 6, tcp(80, 52150, 9000, 7000 + http.length, 0x18, ok))), .004);
  add(eth(mm, gm, 0x0800, ipv4(me, [8, 8, 8, 8], 1, [8, 0, 0, 0, 0, 1, 0, 1, ...new Array(32).fill(0x61)])), .3);
  add(eth(gm, mm, 0x0800, ipv4([8, 8, 8, 8], me, 1, [0, 0, 0, 0, 0, 1, 0, 1, ...new Array(32).fill(0x61)])), .012);
  const ssdp = [...'M-SEARCH * HTTP/1.1\r\nHOST: 239.255.255.250:1900\r\nMAN: "ssdp:discover"\r\nST: ssdp:all\r\n\r\n'].map(c => c.charCodeAt(0));
  add(eth(mm, [1, 0, 0x5e, 0x7f, 0xff, 0xfa], 0x0800, ipv4(me, [239, 255, 255, 250], 17, udp(1900, 1900, ssdp))), .5);
  for (let k = 0; k < 6; k++) add(eth(gm, mm, 0x0800, ipv4(web, me, 6, tcp(443, 52144, 6000 + k * 1400, 1100, 0x10, [23, 3, 3, ...be16(64), ...new Array(64).fill(k)]))), .004);
  const out = [0xD4, 0xC3, 0xB2, 0xA1, 2, 0, 4, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0xFF, 0xFF, 0, 0, 1, 0, 0, 0];
  const le32 = v => [v & 255, (v >> 8) & 255, (v >> 16) & 255, (v >>> 24) & 255];
  for (const [ts2, bytes] of pk) out.push(...le32(Math.floor(ts2)), ...le32(Math.round((ts2 % 1) * 1e6)), ...le32(bytes.length), ...le32(bytes.length), ...bytes);
  return new Uint8Array(out).buffer;
}

R.pcap = { open, decode, summ, readAll, render, free, sample, dnsName, ip6 };
})();
