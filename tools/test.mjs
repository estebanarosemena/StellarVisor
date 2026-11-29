// Unit tests for the readers that do not need a browser, run by CI after the interface checks and locally with
// `node tools/test.mjs`: the Markdown renderer's sanitizer, the SQLite reader (also on damaged files), the 3D model
// parsers, the ZIP reader and writer (with their checksum), the subtitle, calendar and contact readers and writers,
// and the QR encoder. The modules are loaded as the page loads them, into
// a context with a `window`.
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import vm from 'node:vm';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const ctx = { console, TextDecoder, TextEncoder, Blob, Response, DecompressionStream, Uint8Array, ArrayBuffer, DataView, BigInt, Math, Date, Map, Set, Promise };
ctx.window = ctx;
ctx.R = ctx.window.R = { t: (s, v) => v ? String(s).replace(/\{(\w+)\}/g, (m, k) => (k in v ? v[k] : m)) : String(s), tc: (c, s, v) => ctx.R.t(s, v), num: (n, d = 0) => (+n || 0).toFixed(d), i18n: { lang: 'en', locale: 'en-US', has: () => false }, ic: () => '', esc: s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]) };
vm.createContext(ctx);
for (const f of ['markdown.js', 'docx.js', 'sqlite.js', 'model.js']) vm.runInContext(readFileSync(join(root, 'src/js', f), 'utf8'), ctx, { filename: f });
const R = ctx.R;

let passed = 0;
const fails = [];
const test = async (name, fn) => { try { await fn(); passed++; } catch (e) { fails.push(`${name}: ${e.message}`); } };
const ok = (cond, msg) => { if (!cond) throw new Error(msg); };

// ---------- Markdown: nothing a document says can run ----------
await test('markdown escapes script and handlers', () => {
  const { html } = R.md.render('<script>alert(1)</script>\n\n<img src=x onerror=alert(1)>\n\n<div onclick="x()">a</div>\n\n<a href="javascript:alert(1)">b</a>\n\n[c](javascript:alert(1)) [d](java\tscript:alert(1)) ![e](data:text/html,x)');
  ok(!/<script/i.test(html), 'a <script> tag survived');
  ok(!/\son[a-z]+=/i.test(html), 'an on* attribute survived');
  ok(!/href="\s*java/i.test(html), 'a javascript: link survived');
  ok(!/src="data:/i.test(html), 'a data: image survived');
});
await test('markdown keeps safe links and gives headings their own ids', () => {
  const { html, toc } = R.md.render('# TOC\n\n## Toasts\n\n[web](https://example.com) [mail](mailto:a@b.c) [aquí](#toc)');
  ok(toc.every(t => t.id.startsWith('h-')), 'a heading id without h-');
  ok(html.includes('href="https://example.com"') && html.includes('href="mailto:a@b.c"'), 'a safe link was lost');
});
await test('markdown task inside a quote points to its own line', () => {
  const { html } = R.md.render('uno\n\ndos\n\n> - [ ] tarea');
  const m = /data-task="(\d+)"/.exec(html); ok(m && +m[1] === 4, `task line ${m && m[1]}`);
});

await test('markdown renders as GitHub does', () => {
  const h = s => R.md.render(s).html;
  ok(/<ol><li>step\s*<pre>[\s\S]*npm i[\s\S]*<\/pre><\/li><li>next<\/li><\/ol>/.test(h('1. step\n   ```sh\n   npm i\n   ```\n2. next')), 'a fence inside a list item');
  ok(h('3. x\n4. y').startsWith('<ol start="3">'), 'a list keeps its first number');
  ok((h('1. a\n\n2. b').match(/<ol/g) || []).length === 1, 'a loose list split in two');
  ok(h('a &nbsp; b &copy;').includes('&nbsp;') && h('a &nbsp; b &copy;').includes('&copy;'), 'entities escaped twice');
  ok(h('[x][r]\n\n[r]: https://a.com').includes('href="https://a.com"'), 'a reference link');
  ok(h('<https://a.com> y https://b.com/x.').includes('href="https://b.com/x"'), 'a bare address');
  ok(h('Title\n=====').startsWith('<h1') && h('text\n---').startsWith('<h2'), 'setext headings');
  ok(!h('\\*not em\\*').includes('<em>'), 'a backslash escape');
  ok(h('**bold *italic* bold**').includes('<strong>bold <em>italic</em> bold</strong>'), 'nested emphasis');
  ok(!h('snake_case_word').includes('<em>'), 'emphasis inside a word with underscores');
  ok(h('> [!WARNING]\n> cuidado').includes('alert-warning'), 'a GitHub alert');
  ok(h('## Learn C#').includes('>Learn C#</h2>'), 'a heading that ends in #');
  ok(h('uno\\\ndos').includes('<br>'), 'a hard line break');
  ok(h('[w](https://e.org/Foo_(bar))').includes('href="https://e.org/Foo_(bar)"'), 'parentheses in an address');
  ok(h('<b>Note:</b> **x**').includes('<strong>x</strong>'), 'an inline tag at the start of a line');
  for (const bad of ['[x](&#106;avascript:alert(1))', '[y](javascript&colon;alert(1))', '[z](java&Tab;script:alert(1))', '![i](data&colon;text/html,x)']) {
    /* what the browser makes of the attribute (one decoding) must not start with a scheme other than http(s) or mailto */
    const out = h(bad), attr = (/(?:href|src)="([^"]*)"/.exec(out) || [])[1] || '';
    const decoded = attr.replace(/&(amp|colon|Tab|NewLine|#\d+);/g, (_, e) => e === 'amp' ? '&' : e === 'colon' ? ':' : e === 'Tab' ? '\t' : e === 'NewLine' ? '\n' : String.fromCharCode(+e.slice(1)));
    const scheme = /^[\s\u0000-\u001f]*([a-z][a-z0-9+.\-\t\n]*):/i.exec(decoded);
    ok(!scheme || /^(https?|mailto)$/i.test(scheme[1]), `an entity-hidden scheme got through: ${out} (${decoded})`);
  }
  const tight = h('- > a\n  >\n  > b\n  ## h\n  text\n- next');
  ok((tight.match(/<p>/g) || []).length === (tight.match(/<\/p>/g) || []).length, `unbalanced paragraphs in a tight list: ${tight}`);
  ok(R.md.render('> ## En cita\n> texto').toc.length === 1, 'a heading inside a quote is missing from the outline');
  const twice = h('a[^n] b[^n]\n\n[^n]: nota');
  ok(twice.includes('id="fnref-n"') && twice.includes('id="fnref-n-2"'), 'a footnote cited twice reuses its anchor');
  ok(!h('```\n[^1]: en código\n```\n\nb[^1]').includes('class="fn"'), 'a definition inside code became a footnote');
  ok((h('[ver https://a.com/x](https://b.com)').match(/<a /g) || []).length === 1, 'a link inside a link');
  const fn = h('Uno[^a] dos[^b].\n\n[^b]: Segunda.\n[^a]: Primera.');
  ok(/href="#fn-a">1</.test(fn) && /href="#fn-b">2</.test(fn) && fn.includes('class="footnotes"'), 'footnotes numbered by first use');
});
await test('markdown never hangs', () => {
  for (const [name, s] of [['spaces in a heading', '# a' + ' '.repeat(100000) + 'x'], ['a run of [', '['.repeat(100000)], ['a tag never closed', '<div ' + '<a'.repeat(50000)],
    ['20 000 headings', '## Same\n'.repeat(20000)], ['5 000 quotes deep', '>'.repeat(5000) + ' x'], ['spaces before a line end', 'a' + ' '.repeat(100000) + '\nb']]) {
    const t0 = Date.now(); R.md.render(s); const ms = Date.now() - t0; ok(ms < 1500, `${name}: ${ms} ms`);
  }
});

// ---------- ZIP: what is written is read back; damage is caught ----------
await test('zip round trip with UTF-8 names', async () => {
  const buf = await R.zip.make([['Léeme.txt', 'hola'], ['carpeta/datos.csv', 'a,b\n1,2\n']]);
  const z = await R.zip.open(buf);
  ok(await z.text('Léeme.txt') === 'hola', 'text differs');
  ok(await z.text('carpeta/datos.csv') === 'a,b\n1,2\n', 'csv differs');
  ok([...z.files.values()].some(f => f.name === 'Léeme.txt'), 'the name lost its accent');
});
await test('zip checksum catches a damaged file', async () => {
  const buf = new Uint8Array(await R.zip.make([['a.txt', 'contenido original']]));
  const i = buf.indexOf('c'.charCodeAt(0), 30); buf[i] = 'x'.charCodeAt(0);
  let threw = false; try { await (await R.zip.open(buf.buffer)).read('a.txt'); } catch (e) { threw = e.message === 'bad_crc'; }
  ok(threw, 'a damaged entry was read without error');
});

// ---------- SQLite: the sample reads; damage never hangs ----------
await test('sqlite sample', () => {
  const db = R.sqlite.open(R.sqlite.sample());
  ok(db.tables.length === 2, `${db.tables.length} tables`);
  const p = db.read(db.tables[0]);
  ok(p.count === 7 && p.rows[0][0] === 1 && p.rows[0][1] === 'Cuaderno A5', 'rows differ');
});
await test('sqlite damaged files fail fast', () => {
  const good = new Uint8Array(R.sqlite.sample());
  const t0 = Date.now();
  let seed = 7; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  for (let k = 0; k < 300; k++) {
    const c = good.slice(); for (let j = 0; j < 12; j++) c[Math.floor(rnd() * c.length)] = Math.floor(rnd() * 256);
    try { const d = R.sqlite.open(c.buffer); for (const t of d.tables) { try { d.read(t, 5000); } catch {} } } catch {}
  }
  ok(Date.now() - t0 < 5000, `300 damaged files took ${Date.now() - t0} ms`);
});

// ---------- 3D models ----------
await test('stl binary sample and extra bytes', () => {
  const g = new Uint8Array(R.model.sample());
  ok(R.model.open(g.buffer, 'g.stl').tris === 1152, 'triangle count');
  const more = new Uint8Array(g.length + 9); more.set(g);
  ok(R.model.open(more.buffer, 'g.stl').tris === 1152, 'extra bytes broke it');
});
await test('stl text and obj with negative indices', () => {
  const stl = 'solid t\nfacet normal 0 0 1\nouter loop\nvertex 0 0 0\nvertex 1 0 0\nvertex 0 1 0\nendloop\nendfacet\nendsolid t\n';
  ok(R.model.open(new TextEncoder().encode(stl).buffer, 't.stl').tris === 1, 'text STL');
  const obj = 'v 0 0 0\nv 1 0 0\nv 1 1 0\nv 0 1 0\nf -4 -3 -2 -1\n';
  ok(R.model.open(new TextEncoder().encode(obj).buffer, 'q.obj').tris === 2, 'quad as two triangles');
});

// ---------- subtitles, calendars, contacts and the QR encoder (js/subs.js, js/ical.js, js/vcard.js, js/qr.js) ----------
Object.assign(ctx, { btoa, atob });
for (const f of ['subs.js', 'ical.js', 'qr.js', 'vcard.js']) vm.runInContext(readFileSync(join(root, 'src/js', f), 'utf8'), ctx, { filename: f });
const enc = s => new TextEncoder().encode(s).buffer;
await test('subtitles: SRT, VTT, ASS, SBV and LRC are read', () => {
  const srt = R.subs.parse('1\r\n00:00:01,000 --> 00:00:02,500\r\n<i>Hola</i>\r\nsegunda\r\n\r\n2\r\n00:00:03,000 --> 00:00:04,000\r\nB\r\n3\r\n00:00:05,000 --> 00:00:06,000\r\nC\r\n', 'a.srt');
  ok(srt.fmt === 'srt' && srt.cues.length === 3 && srt.cues[0].end === 2500 && srt.cues[0].text === '<i>Hola</i>\nsegunda', 'srt');
  ok(srt.cues[1].text === 'B' && srt.cues[2].start === 5000, 'two cues with no blank line between them');
  const vtt = R.subs.parse('WEBVTT\nKind: captions\n\nNOTE a note\n\nintro\n00:01.000 --> 00:02.000 align:start\n<v Ana>Hi &amp; bye\n', 'a.vtt');
  ok(vtt.fmt === 'vtt' && vtt.cues.length === 1 && vtt.cues[0].id === 'intro' && vtt.cues[0].settings === 'align:start' && vtt.cues[0].start === 1000, 'vtt');
  const ass = R.subs.parse('[Script Info]\nTitle: T\n\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\nDialogue: 0,0:00:03.50,0:00:05.00,Sign,,0,0,0,,{\\an8}Two, then\\Nthree\nDialogue: 0,0:00:01.00,0:00:02.00,Default,Bo,0,0,0,,{\\p1}m 0 0 l 10 0\nDialogue: 0,0:00:01.00,0:00:02.00,Default,Bo,0,0,0,,First\n', 'a.ass');
  ok(ass.cues.length === 2 && ass.cues[0].text === 'First' && ass.cues[1].text === 'Two, then\nthree' && ass.cues[1].start === 3500 && ass.cues[1].style === 'Sign', 'ass: sorted, tags out, drawings left out, commas kept');
  const sbv = R.subs.parse('0:00:01.000,0:00:02.000\nOne\n\n0:00:03.000,0:00:04.000\nTwo\n', 'a.sbv');
  ok(sbv.fmt === 'sbv' && sbv.cues.length === 2 && sbv.cues[1].start === 3000, 'sbv');
  const lrc = R.subs.parse('[ti:Song]\n[offset:500]\n[00:10.00][00:30.00]Chorus\n[00:20.00]Verse\n[00:25.00]\n', 'a.lrc');
  ok(lrc.fmt === 'lrc' && lrc.cues.length === 3 && lrc.cues[0].start === 9500 && lrc.cues[0].end === 19500 && lrc.cues[1].end === 24500 && lrc.cues[2].text === 'Chorus', 'lrc: offset, repeated stamps, a pause ends a line');
});
await test('subtitles: the encodings', () => {
  ok(R.subs.decode(new Uint8Array([0x43, 0x61, 0x6E, 0x63, 0x69, 0xF3, 0x6E])).text === 'Canción' && R.subs.decode(new Uint8Array([0x43, 0xF3])).enc === 'Windows-1252', 'Windows-1252');
  const u16 = new Uint8Array([0xFF, 0xFE, 0x41, 0, 0xF1, 0]); ok(R.subs.decode(u16).text === 'Añ' && R.subs.decode(u16).enc === 'UTF-16 LE', 'UTF-16 with a BOM');
  const raw = new Uint8Array(40); for (let i = 0; i < 40; i += 2) raw[i] = 0x41; ok(R.subs.decode(raw).enc === 'UTF-16 LE', 'UTF-16 without a BOM');
  ok(R.subs.decode(enc('﻿é')).text === 'é' && R.subs.decode(enc('ñ')).enc === 'UTF-8', 'UTF-8');
});
await test('subtitles: writers, shift, two-point sync, overlaps', () => {
  const cues = [{ start: 1000, end: 3500, text: '{\\i1}<i>A</i> --> x' }, { start: 3000, end: 4000, text: '<v Bo>B & c' }, { start: 5000, end: 6000, text: '' }];
  const srt = R.subs.toSrt(cues);
  ok(srt.startsWith('1\r\n00:00:01,000 --> 00:00:03,500\r\n<i>A</i> → x\r\n') && srt.includes('2\r\n00:00:03,000') && !srt.includes('<v') && !srt.includes('3\r\n'), `srt: ${JSON.stringify(srt)}`);
  const vtt = R.subs.toVtt(cues); ok(vtt.startsWith('WEBVTT\n\n00:00:01.000 --> 00:00:03.500\n') && vtt.includes('B &amp; c'), 'vtt');
  ok(R.subs.parse(srt, 'x.srt').cues.length === 2 && R.subs.parse(vtt, 'x.vtt').cues[1].start === 3000, 'written files read back');
  const c = [{ start: 500, end: 900, text: 'a' }, { start: 2000, end: 3000, text: 'b' }]; R.subs.shift(c, -1000);
  ok(c[0].start === 0 && c[0].end === 0 && c[1].start === 1000, 'nothing goes before 0');
  const s = [{ start: 1000, end: 2000 }, { start: 5000, end: 6000 }, { start: 11000, end: 12000 }];
  ok(R.subs.sync(s, 0, 2000, 2, 22000) && s[0].start === 2000 && s[1].start === 10000 && s[1].end === 12000 && s[2].start === 22000, 'two-point sync stretches and moves');
  ok(!R.subs.sync(s, 0, 5000, 2, 1000), 'a sync that would run backwards is refused');
  const o = [{ start: 0, end: 3000 }, { start: 2000, end: 2500 }, { start: 2000, end: 2600 }, { start: 4000, end: 3000 }];
  ok(R.subs.overlaps(o) === 1 && R.subs.fixOverlaps(o) === 2 && o[0].end === 2000 && o[3].end === 6000, 'overlaps fixed, stacked cues left alone');
  ok(R.subs.ms('1:02:03,4') === 3723400 && R.subs.ms('02:03.456') === 123456 && R.subs.stamp(3723400) === '01:02:03,400', 'times');
});
await test('calendar: time zones, floating times and durations', () => {
  const cal = R.ical.parse('BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nUID:a\r\nDTSTART;TZID=America/New_York:20260310T090000\r\nDTEND;TZID=America/New_York:20260310T100000\r\nSUMMARY:Long \r\n line\\, with comma\r\nEND:VEVENT\r\nBEGIN:VEVENT\r\nUID:b\r\nDTSTART:20260101T120000Z\r\nDURATION:PT1H30M\r\nEND:VEVENT\r\nBEGIN:VEVENT\r\nUID:c\r\nDTSTART;TZID="/mozilla.org/20050126_1/Europe/Berlin":20260801T100000\r\nEND:VEVENT\r\nBEGIN:VEVENT\r\nUID:d\r\nDTSTART;TZID=W. Europe Standard Time:20260115T100000\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n');
  const [a, b, c, d] = cal.events;
  ok(a.title === 'Long line, with comma', `unfolded and unescaped: ${a.title}`);
  ok(a.start.utc === Date.UTC(2026, 2, 10, 13) && a.len === 3600000, 'New York after the change to summer time is UTC-4');
  ok(b.start.utc === Date.UTC(2026, 0, 1, 12) && b.len === 5400000, 'UTC and DURATION');
  ok(c.start.utc === Date.UTC(2026, 7, 1, 8), 'a long TZID ending in an IANA name');
  ok(d.start.utc === Date.UTC(2026, 0, 15, 9), 'a Windows zone name');
  const z = R.ical.parse('BEGIN:VCALENDAR\nBEGIN:VTIMEZONE\nTZID:Custom\nBEGIN:STANDARD\nDTSTART:19701025T030000\nTZOFFSETFROM:+0200\nTZOFFSETTO:+0100\nRRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU\nEND:STANDARD\nBEGIN:DAYLIGHT\nDTSTART:19700329T020000\nTZOFFSETFROM:+0100\nTZOFFSETTO:+0200\nRRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU\nEND:DAYLIGHT\nEND:VTIMEZONE\nBEGIN:VEVENT\nDTSTART;TZID=Custom:20260701T120000\nEND:VEVENT\nBEGIN:VEVENT\nDTSTART;TZID=Custom:20261201T120000\nEND:VEVENT\nEND:VCALENDAR');
  ok(z.events[0].start.utc === Date.UTC(2026, 6, 1, 10) && z.events[1].start.utc === Date.UTC(2026, 11, 1, 11), 'the file\'s own VTIMEZONE rules');
  const fl = R.ical.parse('BEGIN:VCALENDAR\nBEGIN:VEVENT\nDTSTART:20260301T090000\nEND:VEVENT\nBEGIN:VEVENT\nDTSTART;VALUE=DATE:20260302\nEND:VEVENT\nEND:VCALENDAR');
  ok(fl.events[0].start.utc === new Date(2026, 2, 1, 9).getTime() && fl.events[1].allDay && fl.events[1].len === 86400000, 'floating time and an all-day event');
});
await test('calendar: repeating events', () => {
  const ev = (rule, extra = '') => R.ical.parse(`BEGIN:VCALENDAR\nBEGIN:VEVENT\nUID:r\nDTSTART:20260105T090000Z\nDTEND:20260105T100000Z\nRRULE:${rule}\n${extra}END:VEVENT\nEND:VCALENDAR`);
  const days = (cal, from, to) => R.ical.occurrences(cal, Date.UTC(...from), Date.UTC(...to)).map(o => new Date(o.start).toISOString().slice(0, 10));
  ok(days(ev('FREQ=WEEKLY;BYDAY=MO,WE;COUNT=5'), [2026, 0, 1], [2026, 2, 1]).join() === '2026-01-05,2026-01-07,2026-01-12,2026-01-14,2026-01-19', 'weekly, COUNT');
  ok(days(ev('FREQ=DAILY;INTERVAL=3;UNTIL=20260114T090000Z'), [2026, 0, 1], [2026, 2, 1]).join() === '2026-01-05,2026-01-08,2026-01-11,2026-01-14', 'daily, INTERVAL, UNTIL');
  ok(days(ev('FREQ=MONTHLY;BYDAY=-1FR'), [2026, 3, 1], [2026, 5, 1]).join() === '2026-04-24,2026-05-29', 'monthly, the last Friday, only in range');
  ok(days(ev('FREQ=MONTHLY;BYMONTHDAY=31;COUNT=3'), [2026, 0, 1], [2027, 0, 1]).join() === '2026-01-31,2026-03-31,2026-05-31', 'monthly on the 31st skips short months');
  ok(days(ev('FREQ=YEARLY;BYMONTH=11;BYDAY=4TH'), [2026, 0, 1], [2028, 0, 1]).join() === '2026-11-26,2027-11-25', 'yearly, the fourth Thursday of November');
  ok(days(ev('FREQ=WEEKLY;COUNT=4', 'EXDATE:20260112T090000Z\n'), [2026, 0, 1], [2026, 2, 1]).join() === '2026-01-05,2026-01-19,2026-01-26', 'EXDATE');
  const moved = R.ical.parse('BEGIN:VCALENDAR\nBEGIN:VEVENT\nUID:m\nDTSTART:20260105T090000Z\nRRULE:FREQ=DAILY;COUNT=3\nSUMMARY:Daily\nEND:VEVENT\nBEGIN:VEVENT\nUID:m\nRECURRENCE-ID:20260106T090000Z\nDTSTART:20260106T150000Z\nSUMMARY:Moved\nEND:VEVENT\nEND:VCALENDAR');
  ok(R.ical.occurrences(moved, Date.UTC(2026, 0, 1), Date.UTC(2026, 0, 31)).map(o => `${new Date(o.start).getUTCDate()}${o.ev.title[0]}`).join() === '5D,6M,7D', 'RECURRENCE-ID replaces one occurrence');
  const ny = R.ical.parse('BEGIN:VCALENDAR\nBEGIN:VEVENT\nDTSTART;TZID=America/New_York:20260302T090000\nRRULE:FREQ=WEEKLY;COUNT=2\nEND:VEVENT\nEND:VCALENDAR');
  ok(R.ical.occurrences(ny, Date.UTC(2026, 2, 1), Date.UTC(2026, 3, 1)).map(o => new Date(o.start).getUTCHours()).join() === '14,13', 'the wall clock is kept across a clock change');
});
await test('calendar: one event as .ics and the list as CSV', () => {
  const cal = R.ical.parse(new TextDecoder().decode(R.ical.sample()));
  ok(cal.events.length === 7 && cal.name === 'Team calendar', 'the sample');
  const one = R.ical.eventIcs(cal, cal.events.find(e => e.uid.startsWith('review')));
  ok(/^BEGIN:VCALENDAR\r\n/.test(one) && one.includes('BEGIN:VEVENT') && one.split('\r\n').every(l => new TextEncoder().encode(l).length <= 75), 'a calendar of its own, folded at 75 bytes');
  ok(R.ical.parse(one).events.length === 1, 'it reads back');
  const csv = R.ical.toCsv(cal); ok(csv.split('\r\n')[0] === '﻿Title,Start,End,All day,Place,Organizer,Repeats,Description' && csv.includes('"Fifteen minutes: what we did, what we will do, what is in the way."'), 'CSV quoted');
});
await test('contacts: vCard 2.1, 3.0 and 4.0', () => {
  const v = R.vcard.parse(new TextDecoder().decode(R.vcard.sample()));
  ok(v.contacts.length === 8, `${v.contacts.length} contacts`);
  const [ana, luis, marta, sam, , , olivier, elena] = v.contacts;
  ok(ana.photo && ana.photo.startsWith('data:image/svg+xml;base64,PHN2Zy') && ana.note === 'Met at the design conference.\nLikes coffee, not tea.', 'folded base64 photo and escaped text');
  ok(ana.tels[0].label === 'Mobile' && ana.emails[1].label === 'Work' && R.vcard.adrLines(ana.adrs[0]).join('|') === 'Calle Mayor 12, 3º B|28013 Madrid|Spain', 'types and the address');
  ok(luis.name === 'Luis Pérez' && luis.note === 'Bring the printed contract.' && luis.adrs[0].parts[6] === 'España', 'quoted-printable in its charset, with a soft line break');
  ok(marta.tels[0].v === '+34-600-555-333' && marta.tels[0].label === 'Mobile' && marta.bday === '--0923', 'vCard 4.0: a quoted TYPE list, tel: URI, a birthday without a year');
  ok(sam.org === 'Orbit Labs · Engineering' && olivier.tels[1].label === 'Shop' && elena.key === 'Elena Novak', 'organization units, X-ABLabel, a prefix left out of the sort');
  const iso = R.vcard.parse('BEGIN:VCARD\r\nVERSION:2.1\r\nN;CHARSET=ISO-8859-1;ENCODING=QUOTED-PRINTABLE:Mu=F1oz;Jos=E9\r\nEND:VCARD\r\n');
  ok(iso.contacts[0].name === 'José Muñoz', `a Latin-1 charset: ${iso.contacts[0].name}`);
  const files = R.vcard.split([{ name: 'A/B', raw: 'x' }, { name: 'A/B', raw: 'y' }, { name: '', raw: 'z' }]);
  ok(files.map(f => f[0]).join('|') === 'AB.vcf|AB (2).vcf|Contact 3.vcf', 'one file per contact, names safe and unique');
  ok(R.vcard.toCsv(v.contacts).includes('"Met at the design conference.\nLikes coffee, not tea."'), 'CSV');
  const qr = R.vcard.qrCard(ana); ok(qr.includes('TEL;TYPE=CELL:+34 600 123 456') && qr.includes('ADR:;;Calle Mayor 12\\, 3º B;Madrid;;28013;Spain') && !qr.includes('PHOTO'), 'the QR card');
});
await test('qr: sizes, capacity and the fixed patterns', () => {
  ok(R.qr.matrix('a'.repeat(14), 'M').length === 21 && R.qr.matrix('a'.repeat(15), 'M').length === 25 && R.qr.matrix('a'.repeat(17), 'L').length === 21, 'version 1 holds 14 bytes at M and 17 at L');
  ok(R.qr.matrix('a'.repeat(2953), 'L').length === 177 && R.qr.matrix('a'.repeat(2954), 'L') === null, 'version 40 at L holds 2953 bytes');
  const m = R.qr.matrix('BEGIN:VCARD\nFN:Ana\nEND:VCARD', 'M'), n = m.length;
  const finder = (x, y) => [0, 6].every(k => m[y][x + k] && m[y + k][x] && m[y + 6][x + k] && m[y + k][x + 6]) && !m[y + 1][x + 1] && m[y + 3][x + 3];
  ok(finder(0, 0) && finder(n - 7, 0) && finder(0, n - 7), 'three finder patterns');
  ok(Array.from({ length: n - 16 }, (_, i) => m[6][8 + i] === ((8 + i) % 2 === 0)).every(Boolean) && m[n - 8][8], 'timing pattern and the dark module');
  ok(/^<svg class="qr" viewBox="0 0 \d+ \d+"/.test(R.qr.svg('x')), 'svg');
});

// ---------- its own updates (js/update.js's rules; tools/release-sign.mjs, what the release workflow signs with) ----------
vm.runInContext(readFileSync(join(root, 'src/js', 'update.js'), 'utf8'), ctx, { filename: 'update.js' });
await test('update: what changed between two versions', () => {
  const k = R.update.kindOf;
  ok(k('1.16.0', '2.0.0') === 'major' && k('1.16.0', '1.17.0') === 'minor' && k('1.16.0', '1.16.1') === 'patch' && k('v1.9.3', 'v1.10.0') === 'minor', 'kindOf');
});
await test('update: which versions ask, install quietly or wait', () => {
  const d = R.update.decide, on = { autoUpdateFeatures: true, skipVersion: '' };
  const r = (latest, mode = 'direct') => ({ ok: true, newer: true, current: '1.16.0', latest, mode });
  ok(d(r('2.0.0'), on, false) === 'ask', 'a big version asks');
  ok(d(r('1.17.0'), on, false) === 'stage', 'new features install quietly where no prompt is needed');
  ok(d(r('1.17.0', 'uac'), on, false) === 'ask' && d(r('1.17.0', 'page'), on, false) === 'ask', 'new features ask where they cannot install quietly');
  ok(d(r('1.17.0'), { autoUpdateFeatures: false }, false) === 'ask', 'new features ask with the switch off');
  ok(d(r('1.16.1'), on, false) === 'wait', 'a small fix waits in Settings');
  ok(d(r('2.0.0'), { skipVersion: '2.0.0' }, false) === 'wait' && d(r('1.17.0'), { skipVersion: '1.17.0' }, false) === 'wait', 'a skipped version is not offered');
  ok(d(r('1.16.1'), on, true) === 'ask' && d(r('2.0.0'), { skipVersion: '2.0.0' }, true) === 'ask', 'Check now always shows it');
  ok(d({ ok: false }, on, true) === 'none' && d({ ok: true, newer: false }, on, false) === 'none', 'nothing newer');
});
await test('update: release notes are text, not markup', () => {
  const h = R.update.notesHTML('### New\n\n- **Bold** `code` [link](https://x.y)\n- <img src=x onerror=alert(1)>\n\n### How to install\n\n- skipped');
  ok(h.includes('<h4>New</h4>') && h.includes('<b>Bold</b>') && h.includes('<code>code</code>') && !h.includes('href'), 'formatting');
  ok(!/<img/i.test(h) && h.includes('&lt;img'), 'markup escaped');
  ok(!h.includes('skipped'), 'the install section is left out');
});
{
  const rs = await import(pathToFileURL(join(root, 'tools', 'release-sign.mjs')).href);
  await test('update: a signature binds the file, its name and its version', () => {
    const { pem, pub } = rs.keygen(), bytes = new TextEncoder().encode('installer'), name = 'StellarVisor_1.17.0_x64-setup.exe';
    const sig = rs.signFile(pem, name, '1.17.0', bytes);
    ok(sig.length === 64 && pub.length === 64, 'sizes');
    ok(rs.verifyFile(name, '1.17.0', bytes, sig, [pub]), 'a good signature verifies');
    ok(!rs.verifyFile(name, '1.17.1', bytes, sig, [pub]), 'another version');
    ok(!rs.verifyFile('StellarVisor_1.17.0_x64-portable.exe', '1.17.0', bytes, sig, [pub]), 'another file name');
    ok(!rs.verifyFile(name, '1.17.0', new TextEncoder().encode('installer!'), sig, [pub]), 'other bytes');
    ok(!rs.verifyFile(name, '1.17.0', bytes, sig, [rs.keygen().pub]), 'another key');
    ok(rs.manifest(name, '1.17.0', 'AB').toString() === `StellarVisor release\nfile: ${name}\nversion: 1.17.0\nsha256: ab\n`, 'the manifest (update.rs manifest())');
  });
  await test('update: the tool reads the keys the app trusts', () => {
    const src = readFileSync(join(root, 'src-tauri/src/update.rs'), 'utf8');
    ok(/pub const TRUSTED_KEYS: &\[&str\] = &\[/.test(src), 'TRUSTED_KEYS not found in update.rs');
    ok(Array.isArray(rs.trustedKeys()), 'trustedKeys');
    ok(src.includes('"StellarVisor release\\nfile: {name}\\nversion: {ver}\\nsha256: {}\\n"'), 'update.rs signs another text than the tool');
  });
}

if (fails.length) { console.error(`✗ ${fails.length} failed, ${passed} passed\n  ${fails.join('\n  ')}`); process.exit(1); }
console.log(`✓ ${passed} unit tests passed`);
