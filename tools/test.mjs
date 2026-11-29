// Unit tests for the readers that do not need a browser, run by CI after the interface checks and locally with
// `node tools/test.mjs`: the Markdown renderer's sanitizer, the SQLite reader (also on damaged files), the 3D model
// parsers, the ZIP reader and writer (with their checksum), and the photo metadata reader and cleaner (a clean copy
// keeps the picture's bytes). The modules are loaded as the page loads them, into a context with a `window`.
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

await test('markdown leaves a mermaid block to js/diagram.js, as escaped text', () => {
  const { html } = R.md.render('```mermaid\nflowchart TD\n  A["<img src=x onerror=alert(1)>"] --> B\n```\n\n```js\nx\n```');
  ok(/<pre class="mmd-src" data-mmd><span class="cb-lang">Mermaid<\/span><code>flowchart TD\n/.test(html), 'no mermaid block');
  ok(!/<img/i.test(html) && html.includes('&lt;img src=x'), 'its text is not escaped');
  ok((html.match(/data-mmd/g) || []).length === 1, 'another block taken for a diagram');
});

// ---------- photo privacy (js/exif.js): what a photo says is read; the clean copy keeps the picture's bytes ----------
vm.runInContext(readFileSync(join(root, 'src/js', 'exif.js'), 'utf8'), ctx, { filename: 'exif.js' });
{
  const X = R.exif, enc = s => new TextEncoder().encode(s), cat = (...p) => { const o = new Uint8Array(p.reduce((s, x) => s + x.length, 0)); let i = 0; for (const x of p) { o.set(x, i); i += x.length; } return o; };
  const seg = (m, body) => cat(new Uint8Array([0xFF, m, (body.length + 2) >> 8, (body.length + 2) & 255]), body);
  const exifSeg = spec => seg(0xE1, cat(enc('Exif\0\0'), X.writeTiff(spec)));
  /* a JPEG's structure (the bytes need not decode): tables, two scans with a table between them, stuffed 0xFF00
     bytes and restart markers in the entropy data, then EOI and a trailer (as a phone's motion photo) */
  const scans = cat(seg(0xDA, new Uint8Array([1, 1, 0, 0, 63, 0])), new Uint8Array([0x12, 0xFF, 0x00, 0x34, 0xFF, 0xD0, 0x56, 0xFF, 0xFF, 0x00, 0x78]),
    seg(0xC4, new Uint8Array(20).fill(7)), seg(0xDA, new Uint8Array([1, 1, 0, 0, 63, 0])), new Uint8Array([0x9A, 0xFF, 0x00, 0xBC, 0xFF, 0xD7, 0xDE]), new Uint8Array([0xFF, 0xD9]));
  const spec = X.sampleSpec({ make: 'Canon', model: 'Canon EOS R6', software: 'Firmware 1.8', date: '2026:05:01 10:20:30', tz: '+02:00', f: 4, fl: 50, iso: 200,
    serial: '012345678901', lens: 'RF50mm F1.8 STM', lensSerial: '0000c1234', owner: 'Jo Example', artist: 'Jo Example', copyright: '(c) Jo',
    lat: 38.69788, lon: -9.42153, alt: 12.5, dir: 270, utc: [8, 20, 30], utcDate: '2026:05:01' });
  spec.ifd0 = spec.ifd0.map(e => e[0] === 0x0112 ? [0x0112, 3, 6] : e);   /* a photo taken sideways */
  const thumb = cat(new Uint8Array([0xFF, 0xD8]), new Uint8Array(300).fill(1), new Uint8Array([0xFF, 0xD9]));
  const xmp = seg(0xE1, cat(enc('http://ns.adobe.com/xap/1.0/\0'), enc('<x:xmpmeta><rdf:RDF><rdf:Description photoshop:City="Cascais" xmlns:photoshop="p"><dc:creator><rdf:Seq><rdf:li>Jo Example</rdf:li></rdf:Seq></dc:creator><Iptc4xmpExt:PersonInImage><rdf:Bag><rdf:li>Kim</rdf:li></rdf:Bag></Iptc4xmpExt:PersonInImage></rdf:Description></rdf:RDF></x:xmpmeta>')));
  const iptc = (() => { const v = enc('Lisbon'), ds = cat(new Uint8Array([0x1C, 2, 90, 0, v.length]), v), res = cat(enc('8BIM'), new Uint8Array([4, 4, 0, 0, 0, 0, 0, ds.length]), ds, new Uint8Array(ds.length & 1)); return seg(0xED, cat(enc('Photoshop 3.0\0'), res)); })();
  const jfif = seg(0xE0, cat(enc('JFIF\0'), new Uint8Array([1, 1, 1, 0, 72, 0, 72, 2, 1, 9, 9, 9, 8, 8, 8])));   /* with a 2 × 1 thumbnail */
  const icc = seg(0xE2, cat(enc('ICC_PROFILE\0'), new Uint8Array([1, 1]), new Uint8Array(40).fill(3)));
  const tables = cat(seg(0xDB, new Uint8Array(65).fill(2)), seg(0xC0, new Uint8Array([8, 0, 16, 0, 16, 1, 1, 0x11, 0])), seg(0xC4, new Uint8Array(30).fill(5)));
  const photo = cat(new Uint8Array([0xFF, 0xD8]), jfif, exifSeg(Object.assign({}, spec, { thumb })), xmp, iptc, icc, seg(0xFE, enc('Taken by Jo')), seg(0xE2, cat(enc('MPF\0'), new Uint8Array(20))), tables, scans, enc('MotionPhoto_Data trailer'));
  const sos = b => { const J = X.jpegSegments(b); return b.slice(J.sos, J.eoi); };

  await test('exif: everything a photo says is read', async () => {
    const I = await X.read(photo);
    ok(I.format === 'jpeg', 'format');
    ok(I.gps && Math.abs(I.gps.lat - 38.69788) < 1e-4 && Math.abs(I.gps.lon + 9.42153) < 1e-4, `GPS ${I.gps && [I.gps.lat, I.gps.lon]}`);
    ok(Math.abs(I.gps.alt - 12.5) < .01 && I.gps.dir === 270 && /2026-05-01 08:20:30 UTC/.test(I.gps.time), 'altitude, direction, GPS time');
    ok(I.taken && I.taken.y === 2026 && I.taken.h === 10 && I.taken.tz === '+02:00', 'date taken');
    ok(I.camera.make === 'Canon' && I.camera.model === 'Canon EOS R6' && I.camera.serial === '012345678901' && I.camera.lensSerial === '0000c1234' && I.camera.lens === 'RF50mm F1.8 STM', 'camera, lens, serials');
    ok(I.who.artist.includes('Jo Example') && I.who.owner.includes('Jo Example') && I.who.copyright.includes('(c) Jo') && I.who.people.includes('Kim'), 'who');
    ok(I.place.city === 'Cascais', 'XMP city');
    ok(I.words.caption.includes('Taken by Jo'), 'the comment');
    ok(I.thumb && I.thumb.length === thumb.length, 'the EXIF thumbnail');
    ok(I.extras.jfifThumb && I.extras.mpf && I.extras.trailer === 24 && I.extras.icc, 'JFIF thumbnail, MPF, trailer, ICC');
    ok(I.orientation === 6 && I.level === 'high', 'orientation, level');
    const n = X.nearest(I.gps.lat, I.gps.lon); ok(n.city === 'Lisbon' && n.km > 15 && n.km < 40, `nearest ${n.city} ${n.km}`);
  });
  await test('exif: a clean JPEG keeps its pixels byte for byte', async () => {
    const r = X.strip(photo, 6), b = r.bytes;
    ok(r.format === 'jpeg' && r.removed > 0, 'removed nothing');
    const a = sos(photo), c = sos(b);
    ok(a.length === scans.length && c.length === a.length && a.every((v, i) => v === c[i]), 'SOS to EOI is not identical');
    ok(b.at(-2) === 0xFF && b.at(-1) === 0xD9, 'ends at EOI (the trailer goes)');
    const J = X.jpegSegments(b), names = J.segs.map(s => s.m);
    ok(names.includes(0xDB) && names.includes(0xC0) && names.includes(0xC4), 'the tables stay');
    ok(names.filter(m => m === 0xE2).length === 1 && !names.includes(0xED) && !names.includes(0xFE), 'ICC stays; IPTC, MPF and the comment go');
    const jf = J.segs.find(s => s.m === 0xE0); ok(jf && jf.len === 16, 'JFIF without its thumbnail');
    const ex = J.segs.filter(s => s.m === 0xE1); ok(ex.length === 1 && ex[0].len === 2 + 6 + 26, `one minimal EXIF (${ex.map(s => s.len)})`);
    const I = await X.read(b);
    ok(!I.gps && !I.camera && !I.who && !I.words && !I.thumb && !I.taken && !I.place && I.orientation === 6, 'something personal is left');
    ok(X.strip(photo, 1).bytes.length === b.length - 36 && !X.jpegSegments(X.strip(photo, 1).bytes).segs.some(s => s.m === 0xE1), 'no EXIF at all when the photo is upright');
    ok(X.strip(b, 6).bytes.length === b.length, 'cleaning a clean copy changes nothing');
  });
  await test('exif: PNG keeps colour and pixels, drops text, eXIf and tIME', async () => {
    const chunk = (type, data) => { const o = new Uint8Array(12 + data.length), dv = new DataView(o.buffer); dv.setUint32(0, data.length); o.set(enc(type), 4); o.set(data, 8); dv.setUint32(8 + data.length, X.crc32(o.subarray(4, 8 + data.length))); return o; };
    const idat = chunk('IDAT', new Uint8Array([120, 156, 99, 0, 1, 0, 0, 5, 0, 1])), ihdr = chunk('IHDR', new Uint8Array([0, 0, 0, 1, 0, 0, 0, 1, 8, 2, 0, 0, 0]));
    const png = cat(new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), ihdr, chunk('sRGB', new Uint8Array([0])), chunk('gAMA', new Uint8Array([0, 0, 177, 143])),
      chunk('eXIf', X.writeTiff(spec)), chunk('tEXt', enc('Author\0Jo Example')), chunk('iTXt', cat(enc('XML:com.adobe.xmp\0\0\0\0\0'), enc('<x><rdf:li>a</rdf:li><dc:creator><rdf:Seq><rdf:li>Jo PNG</rdf:li></rdf:Seq></dc:creator></x>'))),
      chunk('tIME', new Uint8Array([7, 234, 5, 1, 10, 0, 0])), idat, chunk('IEND', new Uint8Array(0)));
    const I = await X.read(png);
    ok(I.format === 'png' && I.gps && I.camera.serial === '012345678901' && I.who.artist.includes('Jo PNG') && I.words.texts.some(([k]) => k === 'Author') && I.pngTime === '2026-05-01 10:00:00', 'PNG read');
    const out = X.strip(png, 6).bytes, cs = X.pngChunks(out).map(c => c.type);
    ok(cs.join() === 'IHDR,sRGB,gAMA,eXIf,IDAT,IEND', `chunks ${cs}`);
    const id = X.pngChunks(out).find(c => c.type === 'IDAT'); ok(out.slice(id.o, id.end).every((v, i) => v === idat[i]), 'IDAT changed');
    for (const c of X.pngChunks(out)) { const crc = new DataView(out.buffer, out.byteOffset).getUint32(c.end - 4); ok(crc === X.crc32(out.subarray(c.o + 4, c.end - 4)), `bad CRC in ${c.type}`); }
    const J = await X.read(out); ok(!J.gps && !J.camera && !J.who && J.orientation === 6, 'PNG still says something');
  });
  await test('exif: WebP drops EXIF and XMP and fixes its sizes', async () => {
    const ck = (type, data) => { const o = new Uint8Array(8 + data.length + (data.length & 1)); o.set(enc(type)); new DataView(o.buffer).setUint32(4, data.length, true); o.set(data, 8); return o; };
    const vp8x = ck('VP8X', new Uint8Array([0x2C, 0, 0, 0, 0, 0, 0, 0, 0, 0])), vp8l = ck('VP8L', new Uint8Array([0x2F, 1, 2, 3, 4, 5, 6]));
    const body = cat(enc('WEBP'), vp8x, ck('ICCP', new Uint8Array(12).fill(4)), vp8l, ck('EXIF', X.writeTiff(spec)), ck('XMP ', enc('<dc:creator><rdf:Seq><rdf:li>Jo W</rdf:li></rdf:Seq></dc:creator>')));
    const webp = cat(enc('RIFF'), new Uint8Array(new Uint32Array([body.length]).buffer), body);
    const I = await X.read(webp); ok(I.format === 'webp' && I.gps && I.who.artist.includes('Jo W'), 'WebP read');
    const out = X.strip(webp, 1).bytes, cs = X.webpChunks(out);
    ok(cs.map(c => c.type).join() === 'VP8X,ICCP,VP8L', `chunks ${cs.map(c => c.type)}`);
    ok(new DataView(out.buffer, out.byteOffset).getUint32(4, true) === out.length - 8, 'RIFF size');
    ok((out[20] & 0x0C) === 0 && (out[20] & 0x20) === 0x20, `VP8X flags ${out[20].toString(16)}`);
    const v = cs.find(c => c.type === 'VP8L'); ok(out.slice(v.o, v.end).every((x, i) => x === vp8l[i]), 'VP8L changed');
  });
  await test('exif: damaged files never throw', async () => {
    for (let n = 0; n < photo.length; n += 37) { const cut = photo.slice(0, n); await X.read(cut); try { X.strip(cut, 1); } catch (e) { ok(/bad_jpeg/.test(e.message), `strip threw ${e.message}`); } }
    const I = await X.read(new Uint8Array([0xFF, 0xD8, 0xFF, 0xE1, 0, 10, 0x45, 0x78, 0x69, 0x66, 0, 0, 0x49, 0x49])); ok(I.level === 'low' || I.level === 'none', 'a broken EXIF');
    ok(X.xmpCoord('41,24.5N') === 41 + 24.5 / 60 && X.xmpCoord('2,10,30W') < 0, 'XMP coordinates');
  });
}

if (fails.length) { console.error(`✗ ${fails.length} failed, ${passed} passed\n  ${fails.join('\n  ')}`); process.exit(1); }
console.log(`✓ ${passed} unit tests passed`);
