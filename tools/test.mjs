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
ctx.R = ctx.window.R = { ic: () => '', esc: s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]) };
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
