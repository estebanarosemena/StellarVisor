/* StellarVisor · calendars (.ics, iCalendar, RFC 5545).
   A small reader of its own: lines unfolded, properties with their parameters, components nested (VCALENDAR, VEVENT,
   VTIMEZONE and its STANDARD/DAYLIGHT rules). Times are shown in your time zone: a TZID that names an IANA zone is
   converted with the system's own data; otherwise the file's VTIMEZONE rules are used (or a Windows zone name is
   mapped); a time with Z is UTC; one with neither is "floating" and stays as written. Repeating events (RRULE: DAILY,
   WEEKLY, MONTHLY, YEARLY with INTERVAL, COUNT, UNTIL, BYDAY, BYMONTHDAY, BYMONTH; EXDATE; a RECURRENCE-ID that moves
   one of them) are expanded only for the month on screen. A month grid and an agenda; an event's details; one event
   saved as its own .ics, or the whole list as CSV. The parser and the expansion are pure (tools/test.mjs). */
'use strict';
(() => {
const R = window.R = window.R || {};
const t = (s, v) => R.t(s, v);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const DAY = 86400000;

/* ---------- lines and components ---------- */
/* the logical lines, one at a time (a line that starts with a space or a tab goes on the one before it; blank ones go):
   read as they are asked for, not three copies of the whole file first */
function* unfold(text) {
  const s = String(text).replace(/^\uFEFF/, ''), re = /\r\n?|\n/g;
  let at = 0, cur = null;
  for (;;) {
    const m = re.exec(s), l = s.slice(at, m ? m.index : s.length);
    if (cur !== null && (l[0] === ' ' || l[0] === '\t')) cur += l.slice(1);
    else { if (cur !== null && cur.trim()) yield cur; cur = l; }
    if (!m) break;
    at = m.index + m[0].length;
  }
  if (cur !== null && cur.trim()) yield cur;
}
/* NAME;PARAM=a,"b;c":value -> { name, params: { PARAM: 'a,b;c' }, value } (quoted values may hold ; : and ,) */
function line(l) {
  const m = /^([A-Za-z0-9-]+)/.exec(l); if (!m) return null;
  const name = m[1].toUpperCase(), params = {}; let i = m[0].length;
  while (l[i] === ';') {
    i++; const eq = l.indexOf('=', i); if (eq < 0) break;
    const pn = l.slice(i, eq).trim().toUpperCase(); i = eq + 1; const vals = [];
    for (;;) {
      let v = '';
      if (l[i] === '"') { const e = l.indexOf('"', i + 1); v = l.slice(i + 1, e < 0 ? l.length : e); i = e < 0 ? l.length : e + 1; }
      else while (i < l.length && l[i] !== ';' && l[i] !== ':' && l[i] !== ',') v += l[i++];
      vals.push(v); if (l[i] === ',') { i++; continue; } break;
    }
    params[pn] = vals.join(',');
  }
  return { name, params, value: l[i] === ':' ? l.slice(i + 1) : '' };
}
/* (the readers below are generators: they pause now and then, so a big calendar opens in slices — see open — while
   parse runs them straight through) */
function* components(text) {
  const root = { type: 'ROOT', props: [], kids: [], raw: [] }, stack = [root];
  let n = 0;
  for (const l of unfold(text)) {
    if (++n % 500 === 0) yield;
    const p = line(l); if (!p) continue;
    const top = stack[stack.length - 1];
    if (p.name === 'BEGIN') { const c = { type: p.value.trim().toUpperCase(), props: [], kids: [], raw: [l] }; top.kids.push(c); stack.push(c); continue; }
    /* a component's own lines go on into the one holding it (an alarm into its event, a rule into its time zone), so an
       event or a zone can be saved whole; not into the calendar or the file: nothing needs them there, and a big
       calendar's lines spread into one call were more arguments than a call takes (it wouldn't open past ~100 000 lines) */
    if (p.name === 'END') { if (stack.length > 1) { top.raw.push(l); stack.pop(); const up = stack[stack.length - 1]; if (up.type !== 'ROOT' && up.type !== 'VCALENDAR') for (const x of top.raw) up.raw.push(x); } continue; }
    top.props.push(p); top.raw.push(l);
  }
  return root;
}
const unescape = s => String(s).replace(/\\([nN]|[,;\\])/g, (_, c) => (c === 'n' || c === 'N' ? '\n' : c));
const prop = (c, n) => c.props.find(p => p.name === n);
const props = (c, n) => c.props.filter(p => p.name === n);
const text = (c, n) => { const p = prop(c, n); return p ? unescape(p.value).trim() : ''; };

/* ---------- time zones ---------- */
const WIN = { 'Pacific Standard Time': 'America/Los_Angeles', 'Mountain Standard Time': 'America/Denver', 'US Mountain Standard Time': 'America/Phoenix', 'Central Standard Time': 'America/Chicago',
  'Eastern Standard Time': 'America/New_York', 'Atlantic Standard Time': 'America/Halifax', 'Alaskan Standard Time': 'America/Anchorage', 'Hawaiian Standard Time': 'Pacific/Honolulu',
  'Central Standard Time (Mexico)': 'America/Mexico_City', 'SA Pacific Standard Time': 'America/Bogota', 'Venezuela Standard Time': 'America/Caracas', 'Pacific SA Standard Time': 'America/Santiago',
  'Argentina Standard Time': 'America/Argentina/Buenos_Aires', 'E. South America Standard Time': 'America/Sao_Paulo', 'GMT Standard Time': 'Europe/London', 'Greenwich Standard Time': 'Atlantic/Reykjavik',
  'W. Europe Standard Time': 'Europe/Berlin', 'Romance Standard Time': 'Europe/Paris', 'Central Europe Standard Time': 'Europe/Budapest', 'Central European Standard Time': 'Europe/Warsaw',
  'E. Europe Standard Time': 'Europe/Chisinau', 'FLE Standard Time': 'Europe/Kiev', 'GTB Standard Time': 'Europe/Bucharest', 'Turkey Standard Time': 'Europe/Istanbul', 'Russian Standard Time': 'Europe/Moscow',
  'Israel Standard Time': 'Asia/Jerusalem', 'Arabian Standard Time': 'Asia/Dubai', 'India Standard Time': 'Asia/Kolkata', 'China Standard Time': 'Asia/Shanghai', 'Singapore Standard Time': 'Asia/Singapore',
  'Tokyo Standard Time': 'Asia/Tokyo', 'Korea Standard Time': 'Asia/Seoul', 'AUS Eastern Standard Time': 'Australia/Sydney', 'E. Australia Standard Time': 'Australia/Brisbane',
  'New Zealand Standard Time': 'Pacific/Auckland', 'South Africa Standard Time': 'Africa/Johannesburg', 'Egypt Standard Time': 'Africa/Cairo', 'UTC': 'UTC', 'Coordinated Universal Time': 'UTC' };
const dtfs = new Map();
function ianaOk(z) { try { new Intl.DateTimeFormat('en-US', { timeZone: z }); return true; } catch { return false; } }
/* an IANA zone: its offset (minutes) at a UTC instant, from the system's data. Asking the system is what costs (a
   calendar of years asks it some hundred thousand times), so each UTC day is asked at its first and last second once:
   the same offset at both is the day's (no zone changes its clocks twice in a day and back); a day with a change in
   it is asked for each instant */
const zoneDays = new Map();
function iana(z) {
  let f = dtfs.get(z);
  if (!f) { f = new Intl.DateTimeFormat('en-US', { timeZone: z, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' }); dtfs.set(z, f); }
  const exact = utc => { const p = {}; for (const x of f.formatToParts(new Date(utc))) p[x.type] = +x.value; return Math.round((Date.UTC(p.year, p.month - 1, p.day, p.hour % 24, p.minute, p.second) - Math.floor(utc / 1000) * 1000) / 60000); };
  let days = zoneDays.get(z); if (!days) zoneDays.set(z, days = new Map());
  return { name: z, offset: utc => {
    if (!isFinite(utc)) return exact(utc);
    const k = Math.floor(utc / DAY);
    let o = days.get(k);
    if (o === undefined) { const a = exact(k * DAY), b = exact(k * DAY + DAY - 1000); o = a === b ? a : null; if (days.size > 50000) days.clear(); days.set(k, o); }
    return o === null ? exact(utc) : o;
  } };
}
const offMin = s => { const m = /^([+-])(\d{2})(\d{2})(\d{2})?$/.exec(String(s).trim()); return m ? (m[1] === '-' ? -1 : 1) * (+m[2] * 60 + +m[3]) : 0; };
/* a VTIMEZONE from the file: each STANDARD/DAYLIGHT starts at its DTSTART and again each year by its RRULE (a month
   and the nth weekday) or on its RDATEs; the offset is the one of the latest start before the instant */
function vtz(c) {
  const obs = c.kids.filter(k => k.type === 'STANDARD' || k.type === 'DAYLIGHT').map(k => {
    const st = wall(text(k, 'DTSTART')) || { y: 1970, m: 1, d: 1, h: 0, mi: 0, s: 0 }, rr = rule(prop(k, 'RRULE'));
    return { from: offMin(text(k, 'TZOFFSETFROM')), to: offMin(text(k, 'TZOFFSETTO')), st, rr, rdates: props(k, 'RDATE').flatMap(p => p.value.split(',')).map(wall).filter(Boolean) };
  });
  const onsets = (o, y) => {
    const out = [];
    const at = w => Date.UTC(w.y, w.m - 1, w.d, w.h, w.mi, w.s) - o.from * 60000;
    if (o.rr && o.rr.freq === 'YEARLY') {
      for (const yy of [y - 1, y, y + 1]) {
        if (yy < o.st.y) continue;
        /* the first day the rule picks in its month: "-1SU", "2SU", or the older "SU" with BYMONTHDAY=8,...,14 */
        const mo = (o.rr.bymonth && o.rr.bymonth[0]) || o.st.m;
        const d = monthDays(yy, mo, o.rr, o.st.d)[0];
        if (!d) continue;
        const u = at({ y: yy, m: mo, d, h: o.st.h, mi: o.st.mi, s: o.st.s });
        if (o.rr.until != null && u > o.rr.until) continue;
        out.push(u);
      }
    } else out.push(at(o.st));
    for (const r of o.rdates) out.push(at(r));
    return out;
  };
  return { name: text(c, 'TZID'), offset: utc => {
    const y = new Date(utc).getUTCFullYear(); let best = -Infinity, off = null, first = Infinity, firstOff = 0;
    for (const o of obs) for (const u of onsets(o, y)) { if (u <= utc && u > best) { best = u; off = o.to; } if (u < first) { first = u; firstOff = o.from; } }
    return off == null ? firstOff : off;
  } };
}
/* the zone a TZID means: IANA (also as the last parts of a longer name, like /mozilla.org/.../Europe/Berlin), then the
   file's VTIMEZONE, then a Windows name; null: floating */
function zoneFor(tzid, cal) {
  if (!tzid) return null;
  const id = String(tzid).trim();
  if (/^(utc|gmt|z|etc\/utc|etc\/gmt)$/i.test(id)) return UTC;
  if (cal.zones.has(id)) return cal.zones.get(id);
  let z = null;
  const parts = id.replace(/^\/+/, '').split('/');
  for (let k = Math.min(3, parts.length); k >= 1 && !z; k--) { const c = parts.slice(-k).join('/'); if (/[A-Za-z]/.test(c) && ianaOk(c)) z = iana(c); }
  if (!z) { const c = cal.vtz.find(x => text(x, 'TZID') === id); if (c) z = vtz(c); }
  if (!z && WIN[id] && ianaOk(WIN[id])) z = iana(WIN[id]);
  cal.zones.set(id, z);
  return z;
}
const UTC = { name: 'UTC', offset: () => 0 };
/* a wall-clock time in a zone -> UTC ms. The offsets in force a day before and a day after are the only ones it can
   have: the one that gives this wall time back is the answer; when both do (the hour repeated when the clocks go
   back) the first is, as RFC 5545 says; when neither does (the hour skipped when they go forward) the time moves on by
   the change, with the offset from before it, as calendars do */
function toUtc(w, zone) {
  const guess = Date.UTC(w.y, w.m - 1, w.d, w.h, w.mi, w.s);
  if (zone === 'local') return new Date(w.y, w.m - 1, w.d, w.h, w.mi, w.s).getTime();
  if (!zone) return guess;
  const a = zone.offset(guess - DAY), b = zone.offset(guess + DAY), ua = guess - a * 60000;
  if (a === b) return ua;
  const ub = guess - b * 60000, okA = zone.offset(ua) === a, okB = zone.offset(ub) === b;
  return okA && okB ? Math.min(ua, ub) : okA ? ua : okB ? ub : ua;
}

/* ---------- dates and rules ---------- */
/* 20261129 or 20261129T093000(Z) -> parts */
function wall(v) {
  const m = /^(\d{4})-?(\d{2})-?(\d{2})(?:T(\d{2}):?(\d{2}):?(\d{2})?(Z)?)?/.exec(String(v || '').trim());
  return m ? { y: +m[1], m: +m[2], d: +m[3], h: +(m[4] || 0), mi: +(m[5] || 0), s: +(m[6] || 0), date: !m[4], z: !!m[7] } : null;
}
const WD = { SU: 0, MO: 1, TU: 2, WE: 3, TH: 4, FR: 5, SA: 6 };
function rule(p) {
  if (!p) return null;
  const r = {}; for (const kv of p.value.split(';')) { const [k, v] = kv.split('='); if (k && v != null) r[k.trim().toUpperCase()] = v.trim(); }
  if (!r.FREQ) return null;
  const until = r.UNTIL ? wall(r.UNTIL) : null;
  return { freq: r.FREQ.toUpperCase(), interval: Math.max(1, parseInt(r.INTERVAL, 10) || 1), count: r.COUNT ? parseInt(r.COUNT, 10) : null, untilW: until,
    until: until && until.z ? Date.UTC(until.y, until.m - 1, until.d, until.h, until.mi, until.s) : null,
    byday: r.BYDAY ? r.BYDAY.split(',').map(s => { const m = /^([+-]?\d+)?([A-Z]{2})$/.exec(s.trim().toUpperCase()); return m && m[2] in WD ? { n: m[1] ? +m[1] : 0, wd: WD[m[2]] } : null; }).filter(Boolean) : null,
    bymonthday: r.BYMONTHDAY ? r.BYMONTHDAY.split(',').map(Number).filter(n => n) : null, bymonth: r.BYMONTH ? r.BYMONTH.split(',').map(Number).filter(n => n >= 1 && n <= 12) : null,
    wkst: WD[(r.WKST || 'MO').toUpperCase()] ?? 1, raw: p.value };
}
const dim = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();
const dow = (y, m, d) => new Date(Date.UTC(y, m - 1, d)).getUTCDay();
/* the nth weekday of a month (n < 0 from the end; 0: none) */
function nthWeekday(y, m, wd, n) {
  const last = dim(y, m);
  if (n > 0) { const d = 1 + ((wd - dow(y, m, 1) + 7) % 7) + (n - 1) * 7; return d <= last ? d : 0; }
  if (n < 0) { const d = last - ((dow(y, m, last) - wd + 7) % 7) + (n + 1) * 7; return d >= 1 ? d : 0; }
  return 0;
}
/* the days of a month a BYDAY/BYMONTHDAY list picks (plain weekdays: all of them); with both, the days in both
   ("Friday the 13th": BYDAY=FR;BYMONTHDAY=13) */
function monthDays(y, m, r, fallback) {
  const last = dim(y, m);
  let out = new Set();
  if (r.byday) for (const b of r.byday) { if (b.n) { const d = nthWeekday(y, m, b.wd, b.n); if (d) out.add(d); } else for (let d = 1 + ((b.wd - dow(y, m, 1) + 7) % 7); d <= last; d += 7) out.add(d); }
  if (r.bymonthday) {
    const md = new Set(r.bymonthday.map(n => (n > 0 ? n : last + 1 + n)).filter(d => d >= 1 && d <= last));
    out = r.byday ? new Set([...out].filter(d => md.has(d))) : md;
  }
  if (!r.byday && !r.bymonthday && fallback <= last) out.add(fallback);
  return [...out].sort((a, b) => a - b);
}
/* the occurrences of a rule from its first date, in the event's own wall clock: each is { y, m, d } (the time stays
   the event's). fn(date) returns false to stop. COUNT counts from the first one; at most 50 000 periods */
function each(st, r, fn) {
  const addD = (w, n) => { const x = new Date(Date.UTC(w.y, w.m - 1, w.d) + n * DAY); return { y: x.getUTCFullYear(), m: x.getUTCMonth() + 1, d: x.getUTCDate() }; };
  const keyOf = w => w.y * 10000 + w.m * 100 + w.d, first = keyOf(st);
  let n = 0;
  /* past the year 9999 (or a date a huge INTERVAL made invalid) nothing more comes: no clock can say when it is */
  const emit = w => { if (!(w.y <= 9999)) return false; if (keyOf(w) < first) return true; if (r.count != null && n >= r.count) return false; n++; return fn(w); };
  for (let k = 0; k < 50000; k++) {
    let days = [];
    if (r.freq === 'DAILY') { const w = addD(st, k * r.interval); if ((!r.bymonth || r.bymonth.includes(w.m)) && (!r.byday || r.byday.some(b => b.wd === dow(w.y, w.m, w.d))) && (!r.bymonthday || r.bymonthday.includes(w.d))) days = [w]; }
    else if (r.freq === 'WEEKLY') {
      const back = (dow(st.y, st.m, st.d) - r.wkst + 7) % 7, ws = addD(st, -back + k * 7 * r.interval);
      const wds = r.byday ? r.byday.map(b => b.wd) : [dow(st.y, st.m, st.d)];
      days = wds.map(wd => addD(ws, (wd - r.wkst + 7) % 7)).filter(w => !r.bymonth || r.bymonth.includes(w.m)).sort((a, b) => keyOf(a) - keyOf(b));
    } else if (r.freq === 'MONTHLY') {
      const mm = st.m - 1 + k * r.interval, y = st.y + Math.floor(mm / 12), m = (mm % 12) + 1;
      if (!(y <= 9999)) return;
      if (!r.bymonth || r.bymonth.includes(m)) days = monthDays(y, m, r, st.d).map(d => ({ y, m, d }));
    } else if (r.freq === 'YEARLY') {
      const y = st.y + k * r.interval;
      if (!(y <= 9999)) return;
      for (const m of r.bymonth || [st.m]) days.push(...(r.byday || r.bymonthday ? monthDays(y, m, r, st.d) : (st.d <= dim(y, m) ? [st.d] : [])).map(d => ({ y, m, d })));
    } else return;
    for (const w of days) if (emit(w) === false) return;
    if (r.count != null && n >= r.count) return;
  }
}

/* ---------- the calendar ---------- */
function parse(src) { const g = reader(src); let r; while (!(r = g.next()).done); return r.value; }
/* the same in slices of about 40 ms, the page drawn and answering in between (a calendar of years, megabytes of it,
   was a second and a half of one long task) */
async function parseSliced(src) {
  const g = reader(src), pause = () => (globalThis.scheduler && scheduler.yield ? scheduler.yield() : new Promise(res => setTimeout(res, 0)));
  let t0 = performance.now(), r;
  while (!(r = g.next()).done) if (performance.now() - t0 > 40) { await pause(); t0 = performance.now(); }
  return r.value;
}
function* reader(src) {
  const root = yield* components(src), vcal = root.kids.find(k => k.type === 'VCALENDAR') || root;
  const cal = { name: text(vcal, 'X-WR-CALNAME'), tz: text(vcal, 'X-WR-TIMEZONE'), zones: new Map(), vtz: vcal.kids.filter(k => k.type === 'VTIMEZONE'), events: [], todos: 0 };
  cal.todos = vcal.kids.filter(k => k.type === 'VTODO').length;
  /* day: an all-day event Outlook wrote from midnight to midnight in a time zone (see below): its dates are days */
  const when = (p, fallbackTz, day) => {
    if (!p) return null; const w = wall(p.value); if (!w) return null;
    if (day) return { w: { ...w, h: 0, mi: 0, s: 0, date: true, z: false }, allDay: true, utc: Date.UTC(w.y, w.m - 1, w.d), zone: null, tzid: p.params.TZID || '' };
    if (w.date || /^DATE$/i.test(p.params.VALUE || '')) return { w, allDay: true, utc: Date.UTC(w.y, w.m - 1, w.d), zone: null };
    const zone = w.z ? UTC : p.params.TZID ? zoneFor(p.params.TZID, cal) || 'local' : fallbackTz ? zoneFor(fallbackTz, cal) || 'local' : 'local';
    return { w, allDay: false, utc: toUtc(w, zone), zone, tzid: w.z ? 'UTC' : p.params.TZID || '' };
  };
  let n = 0;
  for (const c of vcal.kids.filter(k => k.type === 'VEVENT')) {
    if (++n % 100 === 0) yield;
    /* Outlook and Exchange may write an all-day event as a time, midnight to midnight in a time zone, and say what it is
       in a property of their own: it is shown as a day (not as an event from 0:00 to 0:00 that moves in another zone) */
    const ds = prop(c, 'DTSTART'), dw = ds && wall(ds.value);
    const day = !!dw && !dw.date && !dw.h && !dw.mi && !dw.s && /^TRUE$/i.test(text(c, 'X-MICROSOFT-CDO-ALLDAYEVENT'));
    const s = when(ds, cal.tz, day); if (!s) continue;
    let e = when(prop(c, 'DTEND'), cal.tz, day);
    if (!e) { const dur = duration(text(c, 'DURATION')); e = { ...s, utc: s.utc + (dur != null ? dur : s.allDay ? DAY : 0) }; }
    const org = prop(c, 'ORGANIZER'), rid = prop(c, 'RECURRENCE-ID');
    cal.events.push({
      uid: text(c, 'UID'), title: text(c, 'SUMMARY'), place: text(c, 'LOCATION'), desc: htmlText(text(c, 'DESCRIPTION')), url: text(c, 'URL'), status: text(c, 'STATUS').toUpperCase(),
      cats: props(c, 'CATEGORIES').map(p => unescape(p.value)).join(', '),
      start: s, end: e, len: Math.max(0, e.utc - s.utc), allDay: s.allDay,
      org: org ? { name: unescape(org.params.CN || ''), mail: org.value.replace(/^mailto:/i, '') } : null,
      who: props(c, 'ATTENDEE').map(a => ({ name: unescape(a.params.CN || ''), mail: a.value.replace(/^mailto:/i, ''), state: (a.params.PARTSTAT || '').toUpperCase(), role: (a.params.ROLE || '').toUpperCase() })),
      rule: rule(prop(c, 'RRULE')), rdates: props(c, 'RDATE').flatMap(p => p.value.split(',').map(v => when({ value: v, params: p.params }, cal.tz, day))).filter(Boolean),
      ex: new Set(props(c, 'EXDATE').flatMap(p => p.value.split(',').map(v => { const x = when({ value: v, params: p.params }, cal.tz, day); return x && x.utc; })).filter(v => v != null)),
      rid: rid ? (when(rid, cal.tz, day) || {}).utc : null, raw: c.raw,
    });
  }
  /* an occurrence moved or changed on its own (RECURRENCE-ID) takes the place of the one it replaces */
  const moved = new Map();
  for (const ev of cal.events) if (ev.rid != null && ev.uid) { if (!moved.has(ev.uid)) moved.set(ev.uid, new Set()); moved.get(ev.uid).add(ev.rid); }
  for (const ev of cal.events) if (ev.rid == null && moved.has(ev.uid)) for (const u of moved.get(ev.uid)) ev.ex.add(u);
  return cal;
}
/* a description written in HTML (Google Calendar writes one so when it was given bold, lists or links) as the text it
   shows: line breaks, list items, a link's text and its address; any other tag goes. A text with no such tag is kept */
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0' };
const unent = s => s.replace(/&(amp|lt|gt|quot|apos|nbsp|#\d{1,7}|#x[0-9a-f]{1,6});/gi, (m, e) => { const k = e.toLowerCase(); if (k in ENT) return ENT[k]; const n = k[1] === 'x' ? parseInt(k.slice(2), 16) : +k.slice(1); return n > 0 && n <= 0x10FFFF ? String.fromCodePoint(n) : m; });
/* (a tag is a name and then a space, / or >: an address written <https://…>, as Outlook and Teams do, is no tag) */
const TAG = /<\/?[a-z][a-z0-9]*(?=[\s/>])[^>]*>/gi;
function htmlText(s) {
  if (!/<(br|p|div|span|b|i|u|strong|em|ul|ol|li|a|font|html|body)\b[^<>]*>/i.test(s)) return s;
  return unent(s.replace(/<a\b[^>]*?\bhref\s*=\s*(?:"([^"]*)"|'([^']*)')[^>]*>([\s\S]*?)<\/a\s*>/gi, (m, h1, h2, inner) => {
    const href = h1 ?? h2, txt = inner.replace(TAG, '');
    return /^(https?:|mailto:)/i.test(unent(href).trim()) && unent(txt).trim() !== unent(href).trim() ? `${txt} (${href})` : txt;
  }).replace(/<br\s*\/?>/gi, '\n').replace(/<li\b[^>]*>/gi, '\n• ').replace(/<\/(p|div|ul|ol|h[1-6]|tr)\s*>/gi, '\n').replace(TAG, ''))
    .replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}
/* P1DT2H30M, PT45M, -P1W -> ms */
function duration(v) {
  const m = /^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(String(v || '').trim()); if (!m) return null;
  return (m[1] === '-' ? -1 : 1) * ((((+(m[2] || 0) * 7 + +(m[3] || 0)) * 24 + +(m[4] || 0)) * 60 + +(m[5] || 0)) * 60 + +(m[6] || 0)) * 1000;
}
/* every occurrence that touches [from, to): { ev, start, end, allDay } (all-day ones as local midnights) */
function occurrences(cal, from, to) {
  const out = [];
  for (const ev of cal.events) {
    const mk = (utc, w) => {
      if (ev.allDay) { const s = new Date(w.y, w.m - 1, w.d).getTime(), days = Math.max(1, Math.round(ev.len / DAY)); return { ev, start: s, end: new Date(w.y, w.m - 1, w.d + days).getTime(), allDay: true, key: utc }; }
      return { ev, start: utc, end: utc + ev.len, allDay: false, key: utc };
    };
    const push = o => { if (o.end > from && o.start < to || (o.start === o.end && o.start >= from && o.start < to)) out.push(o); };
    if (!ev.rule) { push(mk(ev.start.utc, ev.start.w)); for (const rd of ev.rdates) push(mk(rd.utc, rd.w)); continue; }
    const st = ev.start.w, zone = ev.start.zone, r = ev.rule;
    const until = r.until != null ? r.until : r.untilW ? (ev.allDay ? Date.UTC(r.untilW.y, r.untilW.m - 1, r.untilW.d) : toUtc({ ...r.untilW, h: r.untilW.date ? 23 : r.untilW.h, mi: r.untilW.date ? 59 : r.untilW.mi, s: r.untilW.date ? 59 : r.untilW.s }, zone)) : null;
    const margin = Math.max(ev.len, DAY) + 2 * DAY;
    each(st, r, d => {
      /* long before the window: no time-zone maths (it is what costs), only the wall clock plus a day of zones */
      if (Date.UTC(d.y, d.m - 1, d.d, st.h || 0, st.mi || 0) + margin + DAY < from) return true;
      const w = { ...st, y: d.y, m: d.m, d: d.d }, utc = ev.allDay ? Date.UTC(d.y, d.m - 1, d.d) : toUtc(w, zone);
      if (until != null && utc > until) return false;
      if (utc - margin > to) return false;
      if (!ev.ex.has(utc)) push(mk(utc, w));
      return true;
    });
    for (const rd of ev.rdates) if (!ev.ex.has(rd.utc)) push(mk(rd.utc, rd.w));
  }
  return out.sort((a, b) => a.start - b.start || (b.allDay - a.allDay) || a.ev.title.localeCompare(b.ev.title));
}
/* the first occurrence at or after a moment, looking up to two years ahead (for the month the calendar opens on) */
function nextAfter(cal, at) { const list = occurrences(cal, at, at + 730 * DAY); return list.length ? list[0] : null; }

/* ---------- writers ---------- */
/* a line longer than 75 bytes goes on over several (each continuation starts with a space) */
function foldLine(l) {
  const enc = new TextEncoder(); if (enc.encode(l).length <= 75) return l;
  const out = []; let cur = '', size = 0;
  for (const ch of l) { const n = enc.encode(ch).length; if (size + n > (out.length ? 74 : 75)) { out.push(cur); cur = ''; size = 0; } cur += ch; size += n; }
  out.push(cur); return out.join('\r\n ');
}
/* one event as its own calendar, with the time zones it names */
function eventIcs(cal, ev) {
  const tzids = new Set([ev.start.tzid, ev.end && ev.end.tzid].filter(Boolean));
  const tzs = cal.vtz.filter(z => tzids.has(text(z, 'TZID')));
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//StellarVisor//Calendar//EN', 'CALSCALE:GREGORIAN', ...tzs.flatMap(z => z.raw), ...ev.raw, 'END:VCALENDAR'].map(foldLine).join('\r\n') + '\r\n';
}
const pad = n => String(n).padStart(2, '0');
const localStamp = (ms, dateOnly) => { const d = new Date(ms); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}${dateOnly ? '' : ` ${pad(d.getHours())}:${pad(d.getMinutes())}`}`; };
const csvCell = v => R.csvCell(v);
/* every event once (a repeating one with its rule), times in your time zone */
function toCsv(cal) {
  const head = [t('Title'), t('Start'), t('End'), t('All day'), t('Place'), t('Organizer'), t('Repeats'), t('Description')];
  const rows = cal.events.slice().sort((a, b) => a.start.utc - b.start.utc).map(ev => {
    const s = ev.allDay ? Date.UTC(ev.start.w.y, ev.start.w.m - 1, ev.start.w.d) : ev.start.utc;
    const start = ev.allDay ? `${ev.start.w.y}-${pad(ev.start.w.m)}-${pad(ev.start.w.d)}` : localStamp(s);
    const endMs = ev.allDay ? s + Math.max(DAY, ev.len) - DAY : ev.start.utc + ev.len, end = ev.allDay ? new Date(endMs).toISOString().slice(0, 10) : localStamp(endMs);
    return [ev.title, start, end, ev.allDay ? t('Yes') : t('No'), ev.place, ev.org ? (ev.org.name ? `${ev.org.name} <${ev.org.mail}>` : ev.org.mail) : '', ev.rule ? repeats(ev.rule) : '', ev.desc];
  });
  return '\uFEFF' + [head, ...rows].map(r => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}
/* "Every week on Monday, Wednesday", "Every 2 months, 6 times" */
function repeats(r) {
  const n = r.interval;
  const base = { DAILY: n === 1 ? t('Every day') : t('Every {n} days', { n }), WEEKLY: n === 1 ? t('Every week') : t('Every {n} weeks', { n }), MONTHLY: n === 1 ? t('Every month') : t('Every {n} months', { n }), YEARLY: n === 1 ? t('Every year') : t('Every {n} years', { n }) }[r.freq] || r.freq;
  /* "last" and "2nd" agree with the weekday in languages that give days a gender (Portuguese, Italian): a key per day
     (R.tc's context: sun … sat), the plain key where a language needs nothing else */
  const days = r.byday ? r.byday.map(b => nthDay(b.n, b.wd)).join(', ') : '';
  const end = r.count ? (r.count === 1 ? t('once') : t('{n} times', { n: r.count })) : r.untilW ? t('until {date}', { date: dtf('until', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(Date.UTC(r.untilW.y, r.untilW.m - 1, r.untilW.d, 12))) }) : '';
  return [base, days, end].filter(Boolean).join(' · ');
}
/* "Monday", "2nd Monday", "last Monday", "second-to-last Monday", "3rd Monday from the end" (BYDAY=MO, 2MO, -1MO,
   -2MO, -3MO): counted from the end, the number is said as a place before the last, never as "-2." The keys write
   the place as "{n}." (what most languages do, with their own marks); English, which has no translation of them,
   says it with its own endings: 1st, 2nd, 3rd, 4th, 11th, 21st */
const EN_TH = ['th', 'st', 'nd', 'rd'];
const enOrdinal = n => { const v = n % 100; return `${n}${EN_TH[(v - 20) % 10] || EN_TH[v] || EN_TH[0]}`; };
function nthDay(n, wd) {
  const day = weekday(wd, 'long'), g = WDC[wd];
  if (!n) return day;
  const place = (key, k) => (R.i18n && R.i18n.has && (R.i18n.has(`${g}|${key}`) || R.i18n.has(key)) ? R.tc(g, key, { n: k, day }) : key.replace('{n}.', enOrdinal(k)).replace('{day}', day));
  if (n > 0) return place('{n}. {day}', n);
  if (n === -1) return R.tc(g, 'last {day}', { day });
  if (n === -2) return R.tc(g, 'second-to-last {day}', { day });
  return place('{n}. {day} from the end', -n);
}
const WDC = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
/* date and time formatters, one per language and use, made once: toLocaleDateString / toLocaleTimeString with options
   build a new one at every call, and a month draws a time on every event and a name on every day */
const DTF = new Map();
const dtf = (key, o) => { const k = `${loc()}|${key}`; let f = DTF.get(k); if (!f) DTF.set(k, f = new Intl.DateTimeFormat(loc(), o)); return f; };
const weekday = (wd, style = 'short') => dtf(`wd|${style}`, { weekday: style, timeZone: 'UTC' }).format(new Date(Date.UTC(2026, 10, 1 + wd, 12)));

/* ---------- on the sheet ---------- */
const loc = () => (R.i18n ? R.i18n.locale : 'en-US');
function firstDay() { try { const l = new Intl.Locale(loc()), w = (l.getWeekInfo ? l.getWeekInfo() : l.weekInfo); if (w && w.firstDay) return w.firstDay % 7; } catch { /* the default below */ } return /^en-US|^ja|^zh|^pt-BR/.test(loc()) ? 0 : 1; }
const sameDay = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
const hm = ms => dtf('hm', { hour: 'numeric', minute: '2-digit' }).format(new Date(ms));
/* addresses found in the text as it is, then each piece escaped: "<https://…>" (as Outlook and Teams write them) or a
   quoted address keeps its link whole, without the brackets or quotes */
const LINK = /\b(https?:\/\/[^\s<>"']+[^\s<>"'.,;:)\]])|\b(mailto:[^\s<>"']+)|([\w.+-]+@[\w-]+(?:\.[\w-]+)+)/g;
const link = s => {
  const str = String(s ?? ''); let out = '', at = 0;
  for (const m of str.matchAll(LINK)) { out += `${esc(str.slice(at, m.index))}<a href="${esc(m[1] || m[2] || `mailto:${m[3]}`)}" target="_blank" rel="noopener">${esc(m[0])}</a>`; at = m.index + m[0].length; }
  return (out + esc(str.slice(at))).replace(/\n/g, '<br>');
};
function render(d, ctx) {
  const cal = d.view, ui = d.ui || (d.ui = initUi(cal));
  const y = ui.y, m = ui.m, from = new Date(y, m, 1), to = new Date(y, m + 1, 1);
  /* the grid: whole weeks around the month */
  const fd = firstDay(), gs = new Date(y, m, 1 - ((from.getDay() - fd + 7) % 7)), weeks = Math.ceil(((to - gs) / DAY + 0.01) / 7);
  const ge = new Date(gs.getFullYear(), gs.getMonth(), gs.getDate() + weeks * 7);
  const occ = occurrences(cal, gs.getTime(), ge.getTime()), inMonth = occ.filter(o => o.end > from.getTime() && o.start < to.getTime() || o.start === o.end && o.start >= from.getTime() && o.start < to.getTime());
  occ.forEach((o, i) => { o.i = i; });
  ui.occ = occ;
  const today = new Date(), title = dtf('month', { month: 'long', year: 'numeric' }).format(from);
  const ids = new Set(), chip = o => `<button${ids.has(o.i) ? '' : (ids.add(o.i), ` id="ic-o-${o.i}"`)} class="ic-ev${o.allDay ? ' all' : ''}${ui.sel === o.i ? ' on' : ''}${o.ev.status === 'CANCELLED' ? ' off' : ''}" data-oc="${o.i}" title="${esc(o.ev.title || t('(No title)'))}">${o.allDay ? '' : `<time>${hm(o.start)}</time>`}<span>${esc(o.ev.title || t('(No title)'))}</span></button>`;
  let grid = '';
  if (ui.view === 'month') {
    const heads = Array.from({ length: 7 }, (_, k) => `<span>${weekday((fd + k) % 7)}</span>`).join('');
    let cells = '';
    for (let k = 0; k < weeks * 7; k++) {
      const day = new Date(gs.getFullYear(), gs.getMonth(), gs.getDate() + k), s = day.getTime(), e = new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1).getTime();
      const here = occ.filter(o => o.end > s && o.start < e || (o.start === o.end && o.start >= s && o.start < e));
      cells += `<div class="ic-day${day.getMonth() !== m ? ' out' : ''}${sameDay(day, today) ? ' today' : ''}"><b>${day.getDate()}</b>${here.slice(0, 3).map(chip).join('')}${here.length > 3 ? `<button class="ic-more" data-day="${s}">${t('{n} more', { n: here.length - 3 })}</button>` : ''}</div>`;
    }
    grid = `<div class="ic-month"><div class="ic-wd">${heads}</div><div class="ic-cells" style="--weeks:${weeks}">${cells}</div></div>`;
  } else {
    const days = new Map();
    for (const o of inMonth) {
      const s = Math.max(o.start, from.getTime()), d0 = new Date(s), key = new Date(d0.getFullYear(), d0.getMonth(), d0.getDate()).getTime();
      if (!days.has(key)) days.set(key, []); days.get(key).push(o);
    }
    grid = days.size ? `<div class="ic-agenda">${[...days].map(([k, list]) => { const day = new Date(k); return `<section class="ic-ag-day${sameDay(day, today) ? ' today' : ''}" id="ic-d-${k}"><h3><b>${day.getDate()}</b><span>${dtf('wdl', { weekday: 'long' }).format(day)}${sameDay(day, today) ? `<small>${t('Today')}</small>` : ''}</span></h3>
      <div>${list.map(o => `<button class="ic-row${ui.sel === o.i ? ' on' : ''}${o.ev.status === 'CANCELLED' ? ' off' : ''}" data-oc="${o.i}" id="ic-o-${o.i}"><time>${o.allDay ? t('All day') : `${hm(o.start)}${o.end > o.start ? ` – ${hm(o.end)}` : ''}`}</time><span><b>${esc(o.ev.title || t('(No title)'))}</b>${o.ev.place ? `<small>${esc(o.ev.place)}</small>` : ''}</span>${o.ev.rule ? `<i class="ic-rep" title="${esc(repeats(o.ev.rule))}">${R.ic ? R.ic('refresh') : ''}</i>` : ''}</button>`).join('')}</div></section>`; }).join('')}</div>`
      : `<div class="es es-sm"><b>${t('Nothing this month')}</b><p>${t('Move to another month with the arrows.')}</p></div>`;
  }
  const sel = ui.sel != null ? occ[ui.sel] : null;
  ctx.body.className = 'pages';
  ctx.body.innerHTML = `<div class="pg md-body wide ical-pg${sel ? ' has-sel' : ''}">
    <header class="ic-head">
      <div class="ic-nav"><button class="tb" data-icnav="-1" title="${t('Previous month')}" aria-label="${t('Previous month')}">${R.ic ? R.ic('back') : '‹'}</button><h2>${esc(title)}</h2><button class="tb" data-icnav="1" title="${t('Next month')}" aria-label="${t('Next month')}">${R.ic ? R.ic('fwd') : '›'}</button><button class="btn ghost sm" data-icnav="0">${t('Today')}</button></div>
      <div class="ic-sub">${cal.name ? `<b>${esc(cal.name)}</b> · ` : ''}${t('Times in your time zone ({zone})', { zone: esc(Intl.DateTimeFormat().resolvedOptions().timeZone || 'local') })}</div>
      <div class="ic-acts"><div class="seg ic-seg"><i class="ind"></i><button data-icview="month" class="${ui.view === 'month' ? 'on' : ''}">${t('Month')}</button><button data-icview="agenda" class="${ui.view === 'agenda' ? 'on' : ''}">${t('Agenda')}</button></div>
        <button class="btn sec sm" data-iccsv>${R.ic ? R.ic('down') : ''}${t('Export as CSV')}</button></div>
    </header>
    <div class="ic-body"><div class="ic-main">${grid}</div>${sel ? detail(cal, sel) : ''}</div>
  </div>`;
  const root = ctx.body.querySelector('.ical-pg');
  /* the segmented control's indicator, once it has a size */
  requestAnimationFrame(() => { const seg = root.querySelector('.ic-seg'), on = seg && seg.querySelector('button.on'), ind = seg && seg.querySelector('.ind'); if (on && ind && on.offsetWidth) { ind.style.width = `${on.offsetWidth}px`; ind.style.transform = `translateX(${on.offsetLeft - 3}px)`; } });
  /* every change draws the page again: a control that had the focus hands it to its twin in the new drawing (the nth of
     its kind: an event over several days has a chip on each), so the keyboard carries on from where it was */
  const keyed = b => document.activeElement === b;
  const focusAgain = (sel, n = 0) => { const el = ctx.body.querySelectorAll(sel)[n] || ctx.body.querySelector(sel); if (el) el.focus({ preventScroll: true }); };
  root.addEventListener('click', e => {
    const nav = e.target.closest('[data-icnav]');
    if (nav) { const f = keyed(nav), k = +nav.dataset.icnav; if (k) { const x = new Date(ui.y, ui.m + k, 1); ui.y = x.getFullYear(); ui.m = x.getMonth(); } else { ui.y = today.getFullYear(); ui.m = today.getMonth(); } ui.sel = null; R.sound && R.sound('tab_switch'); ctx.redraw(); ctx.top(); if (f) focusAgain(`[data-icnav="${nav.dataset.icnav}"]`); return; }
    const v = e.target.closest('[data-icview]'); if (v) { if (ui.view !== v.dataset.icview) { const f = keyed(v); ui.view = v.dataset.icview; R.sound && R.sound('tab_switch'); ctx.redraw(); if (f) focusAgain(`[data-icview="${v.dataset.icview}"]`); } return; }
    const more = e.target.closest('[data-day]'); if (more) { const f = keyed(more); ui.view = 'agenda'; R.sound && R.sound('tab_switch'); ctx.redraw(); requestAnimationFrame(() => { ctx.jump(`ic-d-${more.dataset.day}`); if (f) focusAgain(`#ic-d-${more.dataset.day} .ic-row`); }); return; }
    const oc = e.target.closest('[data-oc]'); if (oc) { const f = keyed(oc), sel = `[data-oc="${oc.dataset.oc}"]`, n = [...root.querySelectorAll(sel)].indexOf(oc), i = +oc.dataset.oc; ui.sel = ui.sel === i ? null : i; R.sound && R.sound(ui.sel == null ? 'panel_close' : 'panel_open'); ctx.redraw(); if (f) focusAgain(sel, n); return; }
    const x = e.target.closest('[data-icclose]'); if (x) { const f = keyed(x), was = ui.sel; ui.sel = null; R.sound && R.sound('panel_close'); ctx.redraw(); if (f && was != null) focusAgain(`[data-oc="${was}"]`); return; }
    if (e.target.closest('[data-icsave]')) { if (sel) saveEvent(d, ctx, sel.ev); return; }
    if (e.target.closest('[data-iccsv]')) { saveCsv(d, ctx); }
  });
  const shown = cal.events.length;
  const stats = [[R.num(shown), shown === 1 ? t('event') : t('events')], [R.num(inMonth.length), t('this month'), inMonth.length === 1 ? t('{n} event this month', { n: 1 }) : t('{n} events this month', { n: R.num(inMonth.length) })], [cal.tz || '—', t('time zone'), cal.tz ? t('written in {zone}', { zone: cal.tz }) : null]].filter(s => s[2] !== null);
  const toc = inMonth.slice(0, 200).map(o => ({ lv: 1, text: `${new Date(Math.max(o.start, from.getTime())).getDate()} · ${o.ev.title || t('(No title)')}`, id: `ic-o-${o.i}` }));
  return { stats, toc };
}
function detail(cal, o) {
  const ev = o.ev, sd = new Date(o.start), ed = new Date(o.allDay ? o.end - DAY : o.end);
  const dl = x => dtf('long', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(x);
  const when = o.allDay ? (sameDay(sd, ed) ? dl(sd) : `${dl(sd)} – ${dl(ed)}`) : sameDay(sd, ed) ? `${dl(sd)}<br>${hm(o.start)}${o.end > o.start ? ` – ${hm(o.end)}` : ''}` : `${dl(sd)}, ${hm(o.start)} –<br>${dl(ed)}, ${hm(o.end)}`;
  /* the time where it was written, when that zone is not yours */
  const z = ev.start.zone, mine = -new Date(o.start).getTimezoneOffset();
  const there = !o.allDay && z && z !== 'local' && z.offset(o.start) !== mine ? t('{time} in {zone}', { time: dtf('hmz', { hour: '2-digit', minute: '2-digit', timeZone: 'UTC' }).format(new Date(o.start + z.offset(o.start) * 60000)), zone: esc(ev.start.tzid || z.name) }) : '';
  const STATE = { ACCEPTED: t('Accepted'), DECLINED: t('Declined'), TENTATIVE: t('Maybe'), 'NEEDS-ACTION': t('No answer yet'), DELEGATED: t('Delegated') };
  const mail = m => (m ? `<a href="mailto:${esc(m)}" target="_blank" rel="noopener">${esc(m)}</a>` : '');
  const person = p => (p.name ? `<span class="ic-p"><b>${esc(p.name)}</b>${mail(p.mail)}</span>` : `<span class="ic-p">${mail(p.mail)}</span>`);
  return `<aside class="ic-detail" aria-label="${t('Event details')}">
    <div class="ic-dh"><h3>${esc(ev.title || t('(No title)'))}</h3><button class="tb" data-icclose title="${t('Close')}" aria-label="${t('Close')}">${R.ic ? R.ic('x') : '×'}</button></div>
    ${ev.status === 'CANCELLED' ? `<p class="chip bad">${t('Cancelled')}</p>` : ev.status === 'TENTATIVE' ? `<p class="chip warn">${t('Tentative')}</p>` : ''}
    <dl>
      <dt>${R.ic ? R.ic('clock') : ''}</dt><dd class="ic-when">${when}${o.allDay ? `<small>${t('All day')}</small>` : ''}${there ? `<small>${there}</small>` : ''}${ev.rule ? `<small>${esc(repeats(ev.rule))}</small>` : ''}</dd>
      ${ev.place ? `<dt>${R.ic ? R.ic('place') : ''}</dt><dd>${link(ev.place)}</dd>` : ''}
      ${ev.org ? `<dt>${R.ic ? R.ic('user') : ''}</dt><dd><small>${t('Organizer')}</small>${person(ev.org)}</dd>` : ''}
      ${ev.who.length ? `<dt>${R.ic ? R.ic('users') : ''}</dt><dd><small>${ev.who.length === 1 ? t('{n} guest', { n: 1 }) : t('{n} guests', { n: R.num(ev.who.length) })}</small><ul class="ic-who">${ev.who.map(p => `<li>${person(p)}${STATE[p.state] ? `<span class="ic-st s-${p.state.toLowerCase()}">${STATE[p.state]}</span>` : ''}</li>`).join('')}</ul></dd>` : ''}
      ${ev.url ? `<dt>${R.ic ? R.ic('link') : ''}</dt><dd>${link(ev.url)}</dd>` : ''}
      ${ev.cats ? `<dt>${R.ic ? R.ic('toc') : ''}</dt><dd>${esc(ev.cats)}</dd>` : ''}
    </dl>
    ${ev.desc ? `<div class="ic-desc">${link(ev.desc)}</div>` : ''}
    <button class="btn sec sm" data-icsave>${R.ic ? R.ic('down') : ''}${t('Save this event (.ics)')}</button>
  </aside>`;
}
function initUi(cal) {
  const now = Date.now(), nx = nextAfter(cal, new Date(new Date().getFullYear(), new Date().getMonth(), 1).getTime());
  let at = nx ? nx.start : cal.events.length ? cal.events.reduce((mx, e) => Math.max(mx, e.allDay ? new Date(e.start.w.y, e.start.w.m - 1, e.start.w.d).getTime() : e.start.utc), -Infinity) : now;
  const d = new Date(at);
  return { y: d.getFullYear(), m: d.getMonth(), view: 'month', sel: null };
}
const stem = d => d.name.replace(/\.[^.]+$/, '');
const fileName = s => String(s || '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '').replace(/\s+/g, ' ').trim().slice(0, 80).replace(/[. ]+$/, '');
async function saveEvent(d, ctx, ev) {
  await ctx.save(new TextEncoder().encode(eventIcs(d.view, ev)), `${fileName(ev.title) || t('Event')}.ics`, { name: t('Calendar'), extensions: ['ics'] }, 'text/calendar');
}
async function saveCsv(d, ctx) {
  await ctx.save(new TextEncoder().encode(toCsv(d.view)), `${stem(d)}.csv`, { name: 'CSV', extensions: ['csv'] }, 'text/csv');
}
function open(buf) { const dec = R.decodeText ? R.decodeText(buf, true) : { text: new TextDecoder().decode(buf) }; return parseSliced(dec.text); }

/* ---------- the preview's sample: a team calendar around today ---------- */
function sample() {
  const n = new Date(), y = n.getFullYear(), mo = n.getMonth(), p = x => String(x).padStart(2, '0');
  const dt = (dd, h, mi = 0) => { const x = new Date(y, mo, dd, h, mi); return `${x.getFullYear()}${p(x.getMonth() + 1)}${p(x.getDate())}T${p(x.getHours())}${p(x.getMinutes())}00`; };
  const day = dd => { const x = new Date(y, mo, dd); return `${x.getFullYear()}${p(x.getMonth() + 1)}${p(x.getDate())}`; };
  const firstMon = 1 + ((8 - new Date(y, mo, 1).getDay()) % 7);
  const ev = (uid, lines) => ['BEGIN:VEVENT', `UID:${uid}@stellarvisor.sample`, 'DTSTAMP:20261101T090000Z', ...lines, 'END:VEVENT'];
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//StellarVisor//Sample//EN', 'X-WR-CALNAME:Team calendar', 'X-WR-TIMEZONE:Europe/Madrid',
    ...ev('standup', [`DTSTART;TZID=Europe/Madrid:${dt(firstMon, 9, 30)}`, `DTEND;TZID=Europe/Madrid:${dt(firstMon, 9, 45)}`, 'RRULE:FREQ=WEEKLY;BYDAY=MO,WE,FR;COUNT=14', 'SUMMARY:Stand-up', 'LOCATION:Room Orion', 'ORGANIZER;CN=Ana Ruiz:mailto:ana@example.com', 'ATTENDEE;CN=Luis Pérez;PARTSTAT=ACCEPTED:mailto:luis@example.com', 'ATTENDEE;CN=Marta Gil;PARTSTAT=TENTATIVE:mailto:marta@example.com', 'DESCRIPTION:Fifteen minutes: what we did\\, what we will do\\, what is in the way.']),
    ...ev('review', [`DTSTART;TZID=America/New_York:${dt(12, 10)}`, `DTEND;TZID=America/New_York:${dt(12, 11, 30)}`, 'SUMMARY:Design review with New York', 'LOCATION:https://meet.example.com/orion', 'ORGANIZER;CN=Sam Lee:mailto:sam@example.com', 'ATTENDEE;CN=Ana Ruiz;PARTSTAT=ACCEPTED:mailto:ana@example.com', 'ATTENDEE;CN=Luis Pérez;PARTSTAT=NEEDS-ACTION:mailto:luis@example.com', 'DESCRIPTION:The new viewers: subtitles\\, calendars and contacts.\\nSlides: https://example.com/slides']),
    ...ev('trip', [`DTSTART;VALUE=DATE:${day(18)}`, `DTEND;VALUE=DATE:${day(21)}`, 'SUMMARY:Trip to Lisbon', 'LOCATION:Lisbon']),
    ...ev('lunch', [`DTSTART:${dt(n.getDate(), 13, 30)}`, `DTEND:${dt(n.getDate(), 14, 30)}`, 'SUMMARY:Lunch with Marta', 'LOCATION:Café Estrella']),
    ...ev('release', [`DTSTART;TZID=Europe/Madrid:${dt(26, 17)}`, 'DURATION:PT1H', 'SUMMARY:Release 1.18', 'DESCRIPTION:Build\\, sign and publish.', 'STATUS:CONFIRMED']),
    ...ev('pay', [`DTSTART;VALUE=DATE:${day(28)}`, 'RRULE:FREQ=MONTHLY;BYMONTHDAY=-3', 'SUMMARY:Pay the rent']),
    ...ev('yoga', [`DTSTART;TZID=Europe/Madrid:${dt(2, 19)}`, `DTEND;TZID=Europe/Madrid:${dt(2, 20)}`, 'RRULE:FREQ=WEEKLY;INTERVAL=1;BYDAY=TU,TH;UNTIL=' + `${day(25)}T235959Z`, 'SUMMARY:Yoga', 'LOCATION:Studio North']),
    'END:VCALENDAR'];
  return new TextEncoder().encode(lines.join('\r\n') + '\r\n').buffer;
}

R.ical = { parse, open, occurrences, nextAfter, duration, toCsv, eventIcs, repeats, render, sample, zoneFor, toUtc, wall, rule, each, link };
})();
