// Unit tests for the readers that do not need a browser, run by CI after the interface checks and locally with
// `node tools/test.mjs`: the Markdown renderer's sanitizer, the SQLite reader (also on damaged files), the 3D model
// parsers, and the ZIP reader and writer (with their checksum). The modules are loaded as the page loads them, into
// a context with a `window`.
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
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

if (fails.length) { console.error(`✗ ${fails.length} failed, ${passed} passed\n  ${fails.join('\n  ')}`); process.exit(1); }
console.log(`✓ ${passed} unit tests passed`);
