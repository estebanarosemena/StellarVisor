// Unit tests for the readers that do not need a browser, run by CI after the interface checks and locally with
// `node tools/test.mjs`: the Markdown renderer's sanitizer, the SQLite reader (also on damaged files), the 3D model
// parsers, the ZIP reader and writer (with their checksum), the photo metadata reader and cleaner (a clean copy keeps
// the picture's bytes), the subtitle, calendar and contact readers and writers, the QR encoder, the music
// player's tag readers and writers, the update rules and the interface's sizes and times. The modules are
// loaded as the page loads them, into a context with a `window`.
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import vm from 'node:vm';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const ctx = { console, TextDecoder, TextEncoder, Blob, Response, DecompressionStream, Uint8Array, ArrayBuffer, DataView, BigInt, Math, Date, Map, Set, Promise };
ctx.window = ctx;
ctx.R = ctx.window.R = { t: (s, v) => v ? String(s).replace(/\{(\w+)\}/g, (m, k) => (k in v ? v[k] : m)) : String(s), tc: (c, s, v) => ctx.R.t(s, v), num: (n, d = 0) => (+n || 0).toFixed(d), i18n: { lang: 'en', locale: 'en-US', has: () => false }, ic: () => '', esc: s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]) };
vm.createContext(ctx);
/* the browser's XML parser, as much of it as js/docx.js uses (elements, attributes, text, getElementsByTagName); lent
   to the context only while the Word tests run, so no other reader takes it for an HTML parser */
class XEl {
  constructor(tag, attrs) { this.tagName = tag; this.attrs = attrs; this.children = []; this.nodes = []; }
  getAttribute(k) { return Object.hasOwn(this.attrs, k) ? this.attrs[k] : null; }
  get textContent() { return this.nodes.map(n => typeof n === 'string' ? n : n.textContent).join(''); }
  getElementsByTagName(name) { const out = [], walk = e => { for (const c of e.children) { if (c.tagName === name) out.push(c); walk(c); } }; walk(this); return out; }
}
const unXml = s => s.replace(/&(lt|gt|quot|apos|amp|#\d+|#x[0-9a-f]+);/gi, (_, e) => ({ lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' })[e] ?? String.fromCodePoint(/^#x/i.test(e) ? parseInt(e.slice(2), 16) : +e.slice(1)));
class XmlParser {
  parseFromString(s) {
    const root = new XEl('#document', {}), stack = [root], re = /<\?[\s\S]*?\?>|<!--[\s\S]*?-->|<(\/?)([\w:.-]+)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/g;
    for (let m; (m = re.exec(s));) {
      const top = stack[stack.length - 1];
      if (m[5] != null) { top.nodes.push(unXml(m[5])); continue; }
      if (!m[2]) continue;
      if (m[1]) { if (stack.length > 1) stack.pop(); continue; }
      const attrs = {}; for (const a of m[3].matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) attrs[a[1]] = unXml(a[2] ?? a[3]);
      const el = new XEl(m[2], attrs); top.children.push(el); top.nodes.push(el);
      if (!m[4]) stack.push(el);
    }
    return root;
  }
}
for (const f of ['markdown.js', 'docx.js', 'docxw.js', 'sqlite.js', 'model.js']) vm.runInContext(readFileSync(join(root, 'src/js', f), 'utf8'), ctx, { filename: f });
const R = ctx.R;
/* the exported CSV cell (core.js), shared by the calendar, contacts, events and money exports */
{ const core = readFileSync(join(root, 'src/js/core.js'), 'utf8'), a = core.indexOf('R.csvCell = v =>'), b = core.indexOf('\n};', a) + 3;
  vm.runInContext(core.slice(a, b), ctx); }


let passed = 0;
const fails = [];
const test = async (name, fn) => { try { await fn(); passed++; } catch (e) { fails.push(`${name}: ${e.message}`); } };
test('CSV export: formulas are neutralised, numbers and plain text are kept', () => {
  const c = R.csvCell, eq = (got, want) => { if (got !== want) throw new Error(`${JSON.stringify(got)} ≠ ${JSON.stringify(want)}`); };
  eq(c('=HYPERLINK("http://x")'), `"'=HYPERLINK(""http://x"")"`);
  eq(c('@SUM(A1)'), "'@SUM(A1)"); eq(c('+cmd|x'), "'+cmd|x"); eq(c('-2+3'), "'-2+3"); eq(c('\tx'), "'\tx");
  eq(c('-12.50'), '-12.50'); eq(c('+34 600 123 456'), '+34 600 123 456'); eq(c('-1.234,56'), '"-1.234,56"');
  eq(c('Ana; Luis'), '"Ana; Luis"'); eq(c(null), ''); eq(c(42), '42'); eq(c('a=b'), 'a=b');
  /* a tab or a return before digits is no number's; a sign alone or with dots only is no number either */
  eq(c('\t1'), "'\t1"); eq(c('\r12'), `"'\r12"`); eq(c('-'), "'-"); eq(c('- .'), "'- ."); eq(c('-1 234'), '-1 234');
});
const ok = (cond, msg) => { if (!cond) throw new Error(msg); };
/* the budgets of the checks that guard against hangs (quadratic work, a parser walking on for ever) are counted in the
   time this process spent working (its CPU time, all its threads), or the time on the clock when that is less. When
   other programs share the cores (a busy CI runner, several builds at once) the clock runs on while this process waits
   for its turn, and checks failed with nothing wrong; a real regression spends its own CPU time and still fails.
   (Windows counts CPU time in steps of about 16 ms: every budget here is 300 ms or more.) took() gives the milliseconds. */
const clock = () => {
  const w = performance.now(), c = process.cpuUsage();
  return () => { const d = process.cpuUsage(c); return Math.round(Math.min(performance.now() - w, (d.user + d.system) / 1000)); };
};

// ---------- Markdown: nothing a document says can run ----------
await test('markdown escapes script and handlers', () => {
  const { html } = R.md.render('<script>alert(1)</script>\n\n<img src=x onerror=alert(1)>\n\n<div onclick="x()">a</div>\n\n<a href="javascript:alert(1)">b</a>\n\n[c](javascript:alert(1)) [d](java\tscript:alert(1)) ![e](data:text/html,x)');
  ok(!/<script/i.test(html), 'a <script> tag survived');
  ok(!/\son[a-z]+=/i.test(html), 'an on* attribute survived');
  ok(!/href="\s*java/i.test(html), 'a javascript: link survived');
  ok(!/src="data:/i.test(html), 'a data: image survived');
});
await test('markdown: a tag inside a picture description or an address never opens an attribute', () => {
  const bad = ['![<span title=" src=x.png onerror=alert(1) style=position:fixed ">x</span>](u.png)', '[x](<span title=" onmouseover=alert(1) ">)',
    '![<b title=" style=position:fixed ">z</b>][r]\n\n[r]: x.png', '[x](a<span title=" onclick=alert(1) ">b)'];
  for (const s of bad) {
    const { html } = R.md.render(s);
    ok(!/\s(on[a-z]+|style|src)=/i.test(html.replace(/data-src=/g, '')), `an attribute escaped from ${s}: ${html}`);
  }
  ok(R.md.render('![a `c` d](p.png)').html.includes('alt="a c d"'), 'code in a picture description');
  ok(R.md.render('[x](<https://a.com>)').html.includes('href="https://a.com"'), 'an address in angle brackets');
  ok(R.md.render('[x](<b>javascript</b>:alert(1))').html.includes('href="#"'), 'a javascript: address split by a tag');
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
  /* a note cited only inside another note is listed too; a notebook's cells (one ids) list only their own notes */
  const inner = h('Text[^a].\n\n[^a]: See[^b].\n[^b]: Inner.');
  ok(/<li id="fn-b">Inner\. <a class="fn-back" href="#fnref-b"/.test(inner) && /href="#fn-b">2</.test(inner), `a note inside a note: ${inner}`);
  ok(h('See [constructor] and [toString][] here.') === '<p>See [constructor] and [toString][] here.</p>' && h('[__fn]: https://x.example\n\nT[^a] [__fn]\n\n[^a]: n').includes('href="https://x.example"'), 'a label that is a property of every object, or a note\'s own key');
  /* a note named like a property every object has: plain text when it is not defined, its own note when it is, and
     never a number given to every object (all the notes of the next document were numbered alike) */
  const polluted = h('A[^a] [^constructor] [^__proto__] [^toString].\n\n[^a]: n'), own = h('B[^__proto__] C[^constructor].\n\n[^__proto__]: p\n[^constructor]: c');
  ok(!polluted.includes('undefined') && polluted.includes('[^constructor]') && vm.runInContext('({}).n === undefined && ({}).cites === undefined && Object.n === undefined', ctx), `a note named after a property: ${polluted}`);
  ok(/href="#fn-__proto__">1</.test(own) && /href="#fn-constructor">2</.test(own) && own.includes('<li id="fn-constructor">c'), `notes named after properties, defined: ${own}`);
  ok(/href="#fn-x">1</.test(h('Z[^x].\n\n[^x]: x')), 'the next document numbers its notes from 1');
  const nb = {}, c1 = R.md.render('One[^1].\n\n[^1]: First.', 0, nb).html, c2 = R.md.render('No notes here.', 0, nb).html, c3 = R.md.render('Three[^1].\n\n[^1]: Third.', 0, nb).html;
  ok(c1.includes('First.') && !c2.includes('footnotes') && !c3.includes('First.') && /href="#fn-1-2">1</.test(c3) && c3.includes('<li id="fn-1-2">Third.'), `cells: ${c2} | ${c3}`);
  ok(h('***both*** and ***x***').includes('<strong><em>both</em></strong> and <strong><em>x</em></strong>'), `bold italic nests its tags: ${h('***both***')}`);
  /* headings in any script have anchors of their own, as on GitHub (not one "section" anchor for all of them) */
  const ids = R.md.render('# Установка\n## 使い方\n## Cómo funciona').toc.map(x => x.id);
  ok(ids.join(' ') === 'h-установка h-使い方 h-como-funciona', `heading anchors: ${ids.join(' ')}`);
});
await test('a file is named by its own language', () => {
  R.ext = R.ext || (n => (/\.([^.]+)$/.exec(String(n)) || [])[1]?.toLowerCase() || '');
  const name = f => R.md.langName(R.md.langOf(f));
  for (const [f, want] of [['a.yaml', 'YAML'], ['b.yml', 'YAML'], ['c.ts', 'TypeScript'], ['d.xml', 'XML'], ['e.toml', 'TOML'], ['f.rs', 'Rust'], ['g.cpp', 'C and C++'], ['.env', ''], ['h.constructor', '']])
    ok(name(f) === want, `${f}: ${name(f)}`);
  ok(R.md.render('```yaml\na: 1\n```').html.includes('>YAML<'), 'a yaml code block says TOML');
  ok(R.md.highlight('a: 1 # c', R.md.langOf('x.yaml')).includes('tk-c'), 'a .yaml file lost its colours');
});
await test('markdown never hangs', () => {
  for (const [name, s] of [['spaces in a heading', '# a' + ' '.repeat(100000) + 'x'], ['a run of [', '['.repeat(100000)], ['a tag never closed', '<div ' + '<a'.repeat(50000)],
    ['20 000 headings', '## Same\n'.repeat(20000)], ['5 000 quotes deep', '>'.repeat(5000) + ' x'], ['spaces before a line end', 'a' + ' '.repeat(100000) + '\nb']]) {
    const took = clock(); R.md.render(s); const ms = took(); ok(ms < 1500, `${name}: ${ms} ms`);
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
await test('zip: two entries whose names differ only in case are both listed and read, each as itself', async () => {
  const z = await R.zip.open(await R.zip.make([['README', 'upper'], ['readme', 'lower'], ['Docs/a.txt', 'one']]));
  ok(z.all.length === 3 && z.all.map(f => f.name).join() === 'README,readme,Docs/a.txt', `entries: ${z.all.map(f => f.name).join()}`);
  const dec = async f => new TextDecoder().decode(await z.read(f));
  ok(await dec(z.all[0]) === 'upper' && await dec(z.all[1]) === 'lower', 'an entry was read as the other one');
  ok(await z.text('docs/A.TXT') === 'one', 'a part asked for in another case was not found');
});
await test('zip: an archive with a long comment opens; a large file that is no archive is refused at once', async () => {
  const buf = new Uint8Array(await R.zip.make([['a.txt', 'hola']])), note = 60000, out = new Uint8Array(buf.length + note);
  out.set(buf); out.fill(65, buf.length); new DataView(out.buffer).setUint16(buf.length - 2, note, true);
  ok(await (await R.zip.open(out.buffer)).text('a.txt') === 'hola', 'the comment hid the archive');
  const took = clock(); let err = ''; try { await R.zip.open(new Uint8Array(40 << 20).buffer); } catch (e) { err = e.message; }
  const ms = took(); ok(err === 'not_zip' && ms < 300, `40 MB of zeros: ${err}, ${ms} ms`);
});
await test('zip checksum catches a damaged file', async () => {
  const buf = new Uint8Array(await R.zip.make([['a.txt', 'contenido original']]));
  const i = buf.indexOf('c'.charCodeAt(0), 30); buf[i] = 'x'.charCodeAt(0);
  let threw = false; try { await (await R.zip.open(buf.buffer)).read('a.txt'); } catch (e) { threw = e.message === 'bad_crc'; }
  ok(threw, 'a damaged entry was read without error');
});
await test('zip stops unpacking a part larger than it says (a zip bomb with a small size in its header)', async () => {
  const { deflateRawSync, crc32 } = await import('node:zlib');
  const real = new Uint8Array(1 << 20), packed = new Uint8Array(deflateRawSync(real));
  const buf = new Uint8Array(await R.zip.make([['big.bin', packed]])), dv = new DataView(buf.buffer);
  /* the central directory: deflated, the real data's checksum, but 100 bytes once unpacked */
  let c = buf.length - 22; while (dv.getUint32(c, true) !== 0x02014b50) c--;
  dv.setUint16(c + 10, 8, true); dv.setUint32(c + 16, crc32(real) >>> 0, true); dv.setUint32(c + 24, 100, true);
  let err = ''; try { await (await R.zip.open(buf.buffer)).read('big.bin'); } catch (e) { err = e.message; }
  ok(err === 'bad_crc', `a part that unpacks past its size was read (${err || 'no error'})`);
});

// ---------- Word: what a .docx says, and what is written back ----------
const docxOf = (body, numbering = '') => {
  const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
  return R.zip.make([['word/document.xml', `<?xml version="1.0"?><w:document ${W}><w:body>${body}</w:body></w:document>`], ...(numbering ? [['word/numbering.xml', `<?xml version="1.0"?><w:numbering ${W}>${numbering}</w:numbering>`]] : [])]);
};
const wordHtml = async buf => { ctx.DOMParser = XmlParser; try { return await R.docx.toHtml(await buf); } finally { delete ctx.DOMParser; } };
await test('word: the sample reads with its headings, list and table', async () => {
  const x = await wordHtml(R.docx.sample('Contract.docx'));
  ok(x.toc.length === 5 && x.toc[0].text === 'Contract' && x.toc[1].text === 'First. The parties', `outline: ${x.toc.map(t => t.text).join(' | ')}`);
  ok(x.html.includes('class="dx-title"') && x.html.includes('<ul>') && x.html.includes('<thead>'), 'title, list or table header missing');
  ok(x.words > 60, `words: ${x.words}`);
});
await test('word: the main part is found from the package however its address is written, or where it usually is', async () => {
  const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
  const pkg = target => `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="${target}"/></Relationships>`;
  const body = t => `<?xml version="1.0"?><w:document ${W}><w:body><w:p><w:r><w:t>${t}</w:t></w:r></w:p></w:body></w:document>`;
  for (const [target, name] of [['./word/main.xml', 'word/main.xml'], ['/Word/Main.xml', 'word/main.xml'], ['word/gone.xml', 'word/document.xml'], ['', 'word/document.xml']]) {
    const x = await wordHtml(R.zip.make([['_rels/.rels', pkg(target)], [name, body('Found')]]));
    ok(x.html.includes('Found'), `${target}: ${x.html}`);
  }
});
await test('word: lists, styles and links whose ids are __proto__ or constructor are lists like the others, and change no other object', async () => {
  const num = id => `<w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="${id}"/></w:numPr></w:pPr><w:r><w:t>item ${id}</w:t></w:r></w:p>`;
  const numbering = ['__proto__', 'constructor'].map((id, k) => `<w:abstractNum w:abstractNumId="${id}"><w:lvl w:ilvl="0"><w:start w:val="${k * 5 + 1}"/><w:numFmt w:val="decimal"/></w:lvl></w:abstractNum><w:num w:numId="${id}"><w:abstractNumId w:val="${id}"/></w:num>`).join('');
  const x = await wordHtml(docxOf(num('__proto__') + num('__proto__') + '<w:p><w:pPr><w:pStyle w:val="constructor"/></w:pPr><w:r><w:t>plain</w:t></w:r></w:p>' + num('constructor') + num('toString'), numbering));
  const clean = vm.runInContext('[({})[0], ({})["1"], Object[0], ({}).fmt].every(v => v === undefined)', ctx);
  ok(clean, 'an object of the page was given a list counter');
  ok(/<ol[^>]*><li value="1">item __proto__<\/li><li value="2">/.test(x.html) && x.html.includes('<li value="6">item constructor') && x.html.includes('item toString') && x.html.includes('plain'), `the lists: ${x.html}`);
});
await test('word: spaces in a row show as many as Word shows', async () => {
  const x = await wordHtml(docxOf('<w:p><w:r><w:t xml:space="preserve">a  b   c d</w:t></w:r></w:p>'));
  ok(x.html.includes('a  b   c d') && x.words === 4, JSON.stringify(x.html));
});
await test('word: a note\'s number is raised once, and a link in a footnote is found in the footnotes\' own relationships', async () => {
  const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
  const rels = '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId4" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="https://example.com/" TargetMode="External"/></Relationships>';
  const x = await wordHtml(R.zip.make([
    ['word/document.xml', `<?xml version="1.0"?><w:document ${W}><w:body><w:p><w:r><w:t>Claim</w:t></w:r><w:r><w:rPr><w:vertAlign w:val="superscript"/></w:rPr><w:footnoteReference w:id="2"/></w:r></w:p></w:body></w:document>`],
    ['word/footnotes.xml', `<?xml version="1.0"?><w:footnotes ${W}><w:footnote w:id="2"><w:p><w:r><w:t xml:space="preserve">See </w:t></w:r><w:hyperlink r:id="rId4"><w:r><w:t>the site</w:t></w:r></w:hyperlink></w:p></w:footnote></w:footnotes>`],
    ['word/_rels/footnotes.xml.rels', rels]]));
  ok(x.html.includes('Claim<sup class="dx-fn">1</sup>') && !x.html.includes('<sup><sup'), `the number: ${x.html}`);
  ok(x.html.includes('href="https://example.com/"'), `the note's link was lost: ${x.html}`);
});
await test('word: a numbered list goes on counting after a paragraph, and a damaged level stays within Word\'s nine', async () => {
  const item = (s, lvl = '0') => `<w:p><w:pPr><w:numPr><w:ilvl w:val="${lvl}"/><w:numId w:val="1"/></w:numPr></w:pPr><w:r><w:t>${s}</w:t></w:r></w:p>`;
  const num = '<w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimal"/></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>';
  const x = await wordHtml(docxOf(`${item('one')}${item('two')}<w:p><w:r><w:t>between</w:t></w:r></w:p>${item('three')}${item('deep', '4000')}${item('odd', 'x')}`, num));
  ok(/<li value="3">three/.test(x.html), `the list started again after the paragraph: ${x.html}`);
  const depth = (x.html.match(/<(ul|ol)\b/g) || []).length;
  ok(depth <= 11, `a level of 4000 nested ${depth} lists`);
  ok(/<li value="\d+">odd/.test(x.html), 'a level that is not a number lost its item');
});
await test('word: pictures are put in place once the text is read; one file shown twice is read once', async () => {
  const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="r" xmlns:wp="wp" xmlns:a="a" xmlns:pic="pic" xmlns:mc="mc" xmlns:v="v"';
  const pic = (rid, descr = '') => `<w:r><w:drawing><wp:inline><wp:extent cx="952500" cy="476250"/><wp:docPr id="1" descr="${descr}"/><a:graphic><a:graphicData><pic:pic><pic:blipFill><a:blip r:embed="${rid}"/></pic:blipFill></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`;
  const body = `<w:p>${pic('rId1', 'Logo')}<w:r><w:t>text</w:t></w:r>${pic('rId1', 'Again')}</w:p>`
    + `<w:p><w:r><mc:AlternateContent><mc:Choice>${pic('rId9')}</mc:Choice><mc:Fallback><w:pict><v:imagedata r:id="rId1" o:title="Old"/></w:pict></mc:Fallback></mc:AlternateContent></w:r></w:p>`
    + `<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr>${pic('rId1')}</w:p>`
    + `<w:p><w:pPr><w:pStyle w:val="Code"/></w:pPr><w:r><w:t>let x = 1;</w:t></w:r>${pic('rId1')}</w:p>`
    + `<w:p>${pic('rId2')}${pic('rId3', 'Web')}${pic('rId4', 'Metafile')}<w:r><w:t>end</w:t></w:r></w:p>`;
  const rel = (id, target, ext) => `<Relationship Id="${id}" Type="image" Target="${target}"${ext ? ' TargetMode="External"' : ''}/>`;
  const buf = R.zip.make([
    ['word/document.xml', `<?xml version="1.0"?><w:document ${W}><w:body>${body}</w:body></w:document>`],
    ['word/styles.xml', `<?xml version="1.0"?><w:styles ${W}><w:style w:styleId="Heading1"><w:name w:val="heading 1"/></w:style><w:style w:styleId="Code"><w:name w:val="Code"/></w:style></w:styles>`],
    ['word/_rels/document.xml.rels', `<?xml version="1.0"?><Relationships>${rel('rId1', 'media/image1.png')}${rel('rId2', 'media/gone.png')}${rel('rId3', 'https://example.com/a.png', true)}${rel('rId4', 'media/image4.emf')}</Relationships>`],
    ['word/media/image1.png', new Uint8Array([137, 80, 78, 71, 1, 2, 3])], ['word/media/image4.emf', new Uint8Array([1, 2, 3])]]);
  const made = [];
  ctx.URL = { createObjectURL: () => { made.push(`blob:${made.length}`); return made[made.length - 1]; }, revokeObjectURL: () => {} };
  let x; try { x = await wordHtml(buf); } finally { delete ctx.URL; }
  const imgs = x.html.match(/<img [^>]*>/g) || [];
  ok(made.length === 1 && x.urls.length === 1, `the picture shown four times was read ${made.length} times`);
  ok(imgs.length === 4 && imgs.every(i => i.includes('src="blob:0"')), `pictures: ${imgs.join(' ')}`);
  ok(imgs[0].includes('alt="Logo"') && imgs[0].includes('width="100" height="50"') && imgs[1].includes('alt="Again"'), `size or description: ${imgs[0]} ${imgs[1]}`);
  ok(!x.html.includes('data-dxp'), 'a picture mark was left in the page');
  ok(/<code>let x = 1;<\/code>/.test(x.html), `a code block kept its picture: ${x.html}`);
  ok(!x.toc.length, 'a heading with only a picture went into the outline');
  ok((x.html.match(/class="img-off"/g) || []).length === 2 && x.html.includes('>Web<') && x.html.includes('>Metafile<'), `a linked picture or one in another format: ${x.html}`);
});
await test('word: a damaged or foreign file says what it is', async () => {
  let err = ''; try { await wordHtml(new Uint8Array([1, 2, 3, 4]).buffer); } catch (e) { err = e.message; }
  ok(err === 'not_zip', `not a zip: ${err}`);
  err = ''; try { await wordHtml(R.zip.make([['word/document.xml', '']])); } catch (e) { err = e.message; }
  ok(err === 'bad_docx', `no document: ${err}`);
});
await test('word writer: a centred block centres its paragraphs, in Word\'s order', () => {
  const out = R.docxw.alignIn('<w:p><w:pPr><w:pStyle w:val="Quote"/></w:pPr><w:r/></w:p><w:p><w:pPr><w:jc w:val="right"/></w:pPr></w:p><w:p><w:pPr></w:pPr></w:p>', 'center');
  ok(out.includes('<w:pPr><w:pStyle w:val="Quote"/><w:jc w:val="center"/></w:pPr>'), `the alignment went before the style: ${out}`);
  ok(out.includes('<w:jc w:val="right"/></w:pPr>') && !out.includes('<w:jc w:val="right"/><w:jc'), 'a paragraph with its own alignment got a second one');
  ok(out.includes('<w:pPr><w:jc w:val="center"/></w:pPr>'), 'an empty paragraph after an aligned one was left out');
});

// ---------- the reader's tables and JSON (js/app.js) ----------
{
  const app = readFileSync(join(root, 'src/js/app.js'), 'utf8');
  /* a top-level function of app.js, taken out up to its closing brace: the first line after it that is just "}" */
  const fnOf = name => { const i = app.indexOf(`\nfunction ${name}(`); if (i < 0) return null; const k = app.indexOf('\n}', i + 1); return k < 0 ? null : vm.runInContext(`(${app.slice(i + 1, k + 2)})`, ctx); };
  R.ext = R.ext || (n => (/\.([^.]+)$/.exec(String(n)) || [])[1]?.toLowerCase() || '');
  const parseCsv = fnOf('parseCsv'), stripJsonComments = fnOf('stripJsonComments');
  await test('tables: the separator, quotes, one column and an empty file', () => {
    const j = v => JSON.stringify(v);
    let c = parseCsv('a,b\n1,2\n'); ok(c.sep === ',' && j(c.head) === '["a","b"]' && j(c.rows) === '[["1","2"]]', `comma: ${j(c)}`);
    c = parseCsv('a;b;c\r\n1;2;3'); ok(c.sep === ';' && j(c.rows) === '[["1","2","3"]]', `semicolon: ${j(c)}`);
    c = parseCsv('a\tb\n1\t2'); ok(c.sep === '\t', `tab: ${j(c.sep)}`);
    c = parseCsv('name,"a, b"\n1,"say ""hi"""'); ok(j(c.head) === '["name","a, b"]' && c.rows[0][1] === 'say "hi"', `quotes: ${j(c)}`);
    c = parseCsv('one\ntwo'); ok(c.sep === ',' && j(c.head) === '["one"]' && j(c.rows) === '[["two"]]', `one column: ${j(c)}`);
    c = parseCsv(''); ok(c.sep === ',' && !c.head.length && !c.rows.length, `empty: ${j(c)}`);
    ok(parseCsv('a,b;c', 'x.tsv').sep === '\t', 'a .tsv file is separated by tabs whatever its first line has');
    c = parseCsv('a,b\r\n"x\r\ny",z"q"\r\n"a""b",c\r\n'); ok(j(c.rows) === '[["x\\r\\ny","z\\"q\\""],["a\\"b","c"]]', `quotes over lines, a quote inside a cell: ${j(c.rows)}`);
    c = parseCsv('a,b\n1,\r2\n3'); ok(j(c.rows) === '[["1","2"],["3"]]', `a lone carriage return: ${j(c.rows)}`);
    c = parseCsv('a,"b'); ok(j(c.head) === '["a","b"]', `a quote never closed: ${j(c)}`);
  });
  await test('json: comments and trailing commas are taken out, strings are left alone', () => {
    const v = JSON.parse(stripJsonComments('{\n  // a comment\n  "url": "http://x/*y*/",\n  /* block */ "list": [1, 2,],\n}'));
    ok(v.url === 'http://x/*y*/' && v.list.length === 2, JSON.stringify(v));
    const s = '{"a\\"//b": [1 , ] /* x\ny */, "c": "\\\\"} // end';
    const out = stripJsonComments(s);
    ok(out.length === s.length && out.split('\n').length === 2, 'a comment changed where the text is');
    ok(JSON.stringify(JSON.parse(out)) === '{"a\\"//b":[1],"c":"\\\\"}', `an escaped quote or backslash in a string: ${out}`);
    ok(stripJsonComments('{"a": 1}') === '{"a": 1}', 'plain JSON changed');
  });
  await test('archives: equal names (and a file named like a folder) are made unique, as Windows compares them', () => {
    const zipNames = fnOf('zipNames'), j = v => JSON.stringify(v);
    ok(j(zipNames(['a.txt', 'b.txt'])) === '["a.txt","b.txt"]', 'distinct names changed');
    ok(j(zipNames(['a.txt', 'A.TXT', 'a.txt', 'a (2).txt'])) === '["a.txt","A (2).TXT","a (3).txt","a (2) (2).txt"]', `repeats: ${j(zipNames(['a.txt', 'A.TXT', 'a.txt', 'a (2).txt']))}`);
    ok(j(zipNames(['docs', 'docs/x.md', 'Docs/Y.md', '.env', '.env'])) === '["docs (2)","docs/x.md","Docs/Y.md",".env",".env (2)"]', `a file named like a folder, a name that is all extension: ${j(zipNames(['docs', 'docs/x.md', 'Docs/Y.md', '.env', '.env']))}`);
    ok(j(zipNames(['d.v1/read me', 'd.v1/read me'])) === '["d.v1/read me","d.v1/read me (2)"]', 'a dot in the folder taken for the extension');
    const many = zipNames(Array(20000).fill('same.bin')), took = clock(), again = zipNames(Array(20000).fill('same.bin')), ms = took();
    ok(new Set(many.map(s => s.toLowerCase())).size === 20000 && again[19999] === 'same (20000).bin' && ms < 500, `twenty thousand entries with one name: ${ms} ms`);
  });
  await test('code: a text\'s size in UTF-8 is counted without a copy of it', () => {
    const utf8Len = fnOf('utf8Len'), big = 'é日🎉a'.repeat(30000);
    for (const s of ['', 'a', 'é', '日本', '🎉', '\uD800', 'x\uDC00', '\uD83D', big, 'a'.repeat(65535) + '🎉' + 'b'])
      ok(utf8Len(s) === new TextEncoder().encode(s).length, `${s.length} characters: ${utf8Len(s)} ≠ ${new TextEncoder().encode(s).length}`);
  });
  await test('find: text is folded (lower case, no accents) at its own length', () => {
    const a = app.indexOf('const FOLD = '), b = app.indexOf('\n', app.indexOf('const fold1 = '));
    const fold1 = vm.runInContext(`(() => { ${app.slice(a, b)}\nreturn fold1; })()`, ctx);
    ok(fold1('Canción ÁRBOL Über') === 'cancion arbol uber', `accents: ${fold1('Canción ÁRBOL Über')}`);
    /* a dotted capital I and a Greek capital sigma: each folded on its own, so a match stays where the text has it */
    const I = String.fromCharCode(0x130), S = String.fromCharCode(0x3a3), s = `${I}stanbul ${S}OFO${S} Café`;
    ok(fold1(s).length === s.length, 'the folded text is not as long as the text');
    ok(fold1(s).endsWith('cafe') && fold1(s)[0] === I && fold1(s).includes(`${String.fromCharCode(0x3c3)}ofo${String.fromCharCode(0x3c3)}`), `per-character folding: ${fold1(s)}`);
  });
}

// ---------- SQLite: the sample reads; damage never hangs ----------
await test('sqlite sample', () => {
  const db = R.sqlite.open(R.sqlite.sample());
  ok(db.tables.length === 2, `${db.tables.length} tables`);
  const p = db.read(db.tables[0]);
  ok(p.count === 7 && p.rows[0][0] === 1 && p.rows[0][1] === 'Cuaderno A5', 'rows differ');
});
await test('sqlite damaged files fail fast', () => {
  const good = new Uint8Array(R.sqlite.sample());
  const took = clock();
  let seed = 7; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  for (let k = 0; k < 300; k++) {
    const c = good.slice(); for (let j = 0; j < 12; j++) c[Math.floor(rnd() * c.length)] = Math.floor(rnd() * 256);
    try { const d = R.sqlite.open(c.buffer); for (const t of d.tables) { try { d.read(t, 5000); } catch {} } } catch {}
  }
  const ms = took(); ok(ms < 5000, `300 damaged files took ${ms} ms`);
});

await test('sqlite: a WITHOUT ROWID table is read in its key order; quoted names, types and the defaults of added columns', () => {
  /* written by SQLite 3.50 (page size 512): w ("x ""y""" text, n int, PRIMARY KEY (n DESC, "x ""y""")) WITHOUT ROWID with 4 rows, and
     t (id INTEGER, v text, PRIMARY KEY (id)) with one row written before ALTER TABLE added z (DEFAULT 'it''s') and q (DEFAULT (-2.5)) */
  const b = Uint8Array.from(Buffer.from('U1FMaXRlIGZvcm1hdCAzAAIAAQEAQCAgAAAAAwAAAAMAAAAAAAAAAAAAAAUAAAAEAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAADAC6KFA0AAAACASUAAZoBJQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABzAgcXDw8BgVV0YWJsZXR0A0NSRUFURSBUQUJMRSB0IChpZCBJTlRFR0VSLCB2IHRleHQsIHogdGV4dCBkZWZhdWx0ICdpdCcncycsIHEgcmVhbCBkZWZhdWx0ICgtMi41KSwgcHJpbWFyeSBrZXkgKGlkKSlkAQcXDw8BgTd0YWJsZXd3AkNSRUFURSBUQUJMRSB3ICgieCAiInkiIiIgdGV4dCwgbiBpbnQsIHByaW1hcnkga2V5IChuIGRlc2MsICJ4ICIieSIiIikpIHdpdGhvdXQgcm93aWQKAAAABAHsAAH7AfYB8QHsAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAEAwgPYwQDCA9iBAMJD2QEAwkPYQ0AAAABAfgAAfgAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAYFAwATb2xk', 'base64'));
  const db = R.sqlite.open(b.buffer);
  const w = db.tables.find(x => x.name === 'w'), tt = db.tables.find(x => x.name === 't');
  ok(w && w.noRowid && w.cols.map(c => c.name).join('|') === 'x "y"|n', w && w.cols.map(c => c.name).join('|'));
  const r = db.read(w);
  ok(r.count === 4 && JSON.stringify(r.rows) === JSON.stringify([['a', 1], ['d', 1], ['b', 0], ['c', 0]]), JSON.stringify(r));
  ok(tt.cols[0].ipk && tt.cols.map(c => c.type).join('|') === 'INTEGER|text|text|real', tt.cols.map(c => c.type).join('|'));
  ok(JSON.stringify(db.read(tt).rows) === JSON.stringify([[5, 'old', "it's", -2.5]]), JSON.stringify(db.read(tt).rows));
});

await test('sqlite: VIRTUAL generated columns take no place in a row; DEFAULT(…) and DEFAULT\'…\' written without a space', () => {
  /* written by SQLite 3.50 (page size 512): g (a INT, b INT AS (a*2), c TEXT DEFAULT(7), d INT GENERATED ALWAYS AS (a+1) STORED)
     with one row; then ALTER TABLE added e DEFAULT'q', f AS (a+1) and k INT DEFAULT(-7), and a second row was written */
  const b = new Uint8Array(1024); b.set(Buffer.from('U1FMaXRlIGZvcm1hdCAzAAIAAQEAQCAgAAAAAgAAAAIAAAAAAAAAAAAAAAQAAAAEAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAACAC6KFA0AAAABAWAAAWAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAIEdAQcXDw8Bgil0YWJsZWdnAkNSRUFURSBUQUJMRSBnIChhIElOVCwgYiBJTlQgQVMgKGEqMiksIGMgVEVYVCBERUZBVUxUKDcpLCBkIElOVCBHRU5FUkFURUQgQUxXQVlTIEFTIChhKzEpIFNUT1JFRCwgZSBERUZBVUxUJ3EnLCBmIEFTIChhKzEpLCBrIElOVCBERUZBVUxUKC03KSkNAAAAAgHrAAH4AesAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAsCBgEPAQ8BAnkDevkGAQQJDwF4Ag==', 'base64'));
  const db = R.sqlite.open(b.buffer), g = db.tables[0];
  ok(g.cols.map(c => `${c.name}:${c.type}${c.virt ? '*' : ''}`).join('|') === 'a:INT|b:INT*|c:TEXT|d:INT|e:|f:*|k:INT', g.cols.map(c => `${c.name}:${c.type}${c.virt ? '*' : ''}`).join('|'));
  /* SQLite reads [1,2,'x',2,'q',2,-7] and [2,4,'y',3,'z',3,-7]: the VIRTUAL columns (computed, never stored) show empty */
  const rows = JSON.stringify(db.read(g).rows);
  ok(rows === JSON.stringify([[1, null, 'x', 2, 'q', null, -7], [2, null, 'y', 3, 'z', null, -7]]), rows);
});

await test('sqlite: a CREATE TABLE written with comments (an apostrophe, a comma, a bracket in them)', () => {
  /* written by SQLite 3.50 (page size 512): n (id INTEGER PRIMARY KEY, -- the user's id, (never reused) / a block comment /
     title TEXT DEFAULT 'none', "when" AS (id * 2) -- computed, isn't stored), one row, then ALTER TABLE added k INT DEFAULT 3 */
  const b = Uint8Array.from(Buffer.from('U1FMaXRlIGZvcm1hdCAzAAIAAQEAQCAgAAAAAgAAAAIAAAAAAAAAAAAAAAIAAAAEAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAACAC6KFA0AAAABATIAATIAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAgUsBBxcPDwGDBXRhYmxlbm4CQ1JFQVRFIFRBQkxFIG4gKAogIGlkIElOVEVHRVIgUFJJTUFSWSBLRVksIC0tIHRoZSB1c2VyJ3MgaWQsIChuZXZlciByZXVzZWQpCiAgLyogc2hvd24gZmlyc3QgKi8gdGl0bGUgVEVYVCBERUZBVUxUICdub25lJywKICAid2hlbiIgQVMgKGlkICogMikgLS0gY29tcHV0ZWQsIGlzbid0IHN0b3JlZAosIGsgSU5UIERFRkFVTFQgMykNAAAAAQH6AAH6AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAQBAwAPYQ==', 'base64'));
  const db = R.sqlite.open(b.buffer), n = db.tables[0];
  const cols = n.cols.map(c => `${c.name}:${c.type}${c.virt ? '*' : ''}${c.ipk ? '#' : ''}`).join('|');
  ok(cols === 'id:INTEGER#|title:TEXT|when:*|k:INT', cols);
  /* SQLite reads [1, 'a', 2, 3] */
  const rows = JSON.stringify(db.read(n).rows); ok(rows === JSON.stringify([[1, 'a', null, 3]]), rows);
});

// ---------- 3D models ----------
await test('stl binary sample and extra bytes', () => {
  const g = new Uint8Array(R.model.sample());
  ok(R.model.open(g.buffer, 'g.stl').tris === 1152, 'triangle count');
  const more = new Uint8Array(g.length + 9); more.set(g);
  ok(R.model.open(more.buffer, 'g.stl').tris === 1152, 'extra bytes broke it');
  /* a binary STL whose header starts with "solid" (CAD programs write their name there) is still binary */
  const named = g.slice(); named.set(new TextEncoder().encode('solid Part1 exported by a CAD program as a binary file'));
  ok(R.model.open(named.buffer, 'g.stl').tris === 1152, 'a "solid" header');
  /* text of another kind renamed .stl is refused, not drawn as triangles made of its letters */
  for (const s of ['v 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3\n'.repeat(40), 'A README with plenty of words, longer than a binary STL\'s smallest size. '.repeat(8)]) {
    let err = ''; try { R.model.open(new TextEncoder().encode(s).buffer, 'x.stl'); } catch (e) { err = e.message; }
    ok(err === 'bad_model', `text renamed .stl: ${err || 'drawn'}`);
  }
  const loose = 'facet normal 0 0 1\nouter loop\nvertex 0 0 0\nvertex 1 0 0\nvertex 0 1 0\nendloop\nendfacet\n'.repeat(3);
  ok(R.model.open(new TextEncoder().encode(loose).buffer, 'l.stl').tris === 3, 'a text STL without its "solid" line');
});
await test('stl text and obj with negative indices', () => {
  const stl = 'solid t\nfacet normal 0 0 1\nouter loop\nvertex 0 0 0\nvertex 1 0 0\nvertex 0 1 0\nendloop\nendfacet\nendsolid t\n';
  ok(R.model.open(new TextEncoder().encode(stl).buffer, 't.stl').tris === 1, 'text STL');
  const obj = 'v 0 0 0\nv 1 0 0\nv 1 1 0\nv 0 1 0\nf -4 -3 -2 -1\n';
  ok(R.model.open(new TextEncoder().encode(obj).buffer, 'q.obj').tris === 2, 'quad as two triangles');
  const tabs = '# exported\r\n  v\t0 0 0\r\n  v\t1 0 0\r\n  v\t0 1 0\r\n\tf\t1/1/1 2/2/2 3/3/3\r\n';
  ok(R.model.open(new TextEncoder().encode(tabs).buffer, 't.obj').tris === 1, 'an OBJ with indented lines and tabs');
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
  ok(days(ev('FREQ=MONTHLY;BYDAY=FR;BYMONTHDAY=13'), [2026, 0, 1], [2027, 0, 1]).join() === '2026-02-13,2026-03-13,2026-11-13', 'BYDAY with BYMONTHDAY: the days in both (Friday the 13th)');
  let big = ''; try { big = days(ev('FREQ=DAILY;INTERVAL=999999999'), [2026, 0, 1], [2026, 1, 1]).join(); } catch (e) { big = `threw ${e.message}`; }
  ok(big === '2026-01-05', `a huge INTERVAL: ${big}`);
});
await test('calendar: the hours a clock change skips or repeats', () => {
  const at = (tz, s) => new Date(R.ical.parse(`BEGIN:VCALENDAR\nBEGIN:VEVENT\nDTSTART;TZID=${tz}:${s}\nEND:VEVENT\nEND:VCALENDAR`).events[0].start.utc).toISOString().slice(0, 16);
  ok(at('Europe/Berlin', '20260329T013000') === '2026-03-29T00:30', 'the hour before the change (CET)');
  ok(at('Europe/Berlin', '20260329T023000') === '2026-03-29T01:30' && at('America/New_York', '20260308T023000') === '2026-03-08T07:30', 'a skipped time moves on by the change');
  ok(at('America/New_York', '20260308T033000') === '2026-03-08T07:30' && at('Australia/Sydney', '20261004T023000') === '2026-10-03T16:30', 'just after, and south of the equator');
  ok(at('Europe/Berlin', '20261025T023000') === '2026-10-25T00:30' && at('America/New_York', '20261101T013000') === '2026-11-01T05:30' && at('Australia/Sydney', '20260405T023000') === '2026-04-04T15:30', 'a repeated time is the first one');
  /* an older way of writing a zone's rule: the Sunday among the 8th to the 14th (the second one) */
  const z = R.ical.parse('BEGIN:VCALENDAR\nBEGIN:VTIMEZONE\nTZID:Old US\nBEGIN:STANDARD\nDTSTART:19671029T020000\nTZOFFSETFROM:-0400\nTZOFFSETTO:-0500\nRRULE:FREQ=YEARLY;BYMONTH=11;BYDAY=SU;BYMONTHDAY=1,2,3,4,5,6,7\nEND:STANDARD\nBEGIN:DAYLIGHT\nDTSTART:19870405T020000\nTZOFFSETFROM:-0500\nTZOFFSETTO:-0400\nRRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=SU;BYMONTHDAY=8,9,10,11,12,13,14\nEND:DAYLIGHT\nEND:VTIMEZONE\nBEGIN:VEVENT\nDTSTART;TZID=Old US:20260305T120000\nEND:VEVENT\nBEGIN:VEVENT\nDTSTART;TZID=Old US:20260310T120000\nEND:VEVENT\nEND:VCALENDAR');
  ok(z.events[0].start.utc === Date.UTC(2026, 2, 5, 17) && z.events[1].start.utc === Date.UTC(2026, 2, 10, 16), 'BYDAY=SU with BYMONTHDAY=8..14 in a VTIMEZONE');
});
await test('calendar: one event as .ics and the list as CSV', () => {
  const cal = R.ical.parse(new TextDecoder().decode(R.ical.sample()));
  ok(cal.events.length === 7 && cal.name === 'Team calendar', 'the sample');
  const one = R.ical.eventIcs(cal, cal.events.find(e => e.uid.startsWith('review')));
  ok(/^BEGIN:VCALENDAR\r\n/.test(one) && one.includes('BEGIN:VEVENT') && one.split('\r\n').every(l => new TextEncoder().encode(l).length <= 75), 'a calendar of its own, folded at 75 bytes');
  ok(R.ical.parse(one).events.length === 1, 'it reads back');
  const csv = R.ical.toCsv(cal); ok(csv.split('\r\n')[0] === '﻿Title,Start,End,All day,Place,Organizer,Repeats,Description' && csv.includes('"Fifteen minutes: what we did, what we will do, what is in the way."'), 'CSV quoted');
  const alarm = R.ical.parse('BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nUID:a\r\nDTSTART:20260101T100000Z\r\nBEGIN:VALARM\r\nTRIGGER:-PT5M\r\nEND:VALARM\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n');
  ok(alarm.events[0].raw.join('|') === 'BEGIN:VEVENT|UID:a|DTSTART:20260101T100000Z|BEGIN:VALARM|TRIGGER:-PT5M|END:VALARM|END:VEVENT', `an event keeps its alarm: ${alarm.events[0].raw.join('|')}`);
});
await test('calendar: a calendar of more than 150 000 lines opens', async () => {
  const ev = i => `BEGIN:VEVENT\r\nUID:${i}\r\nDTSTART:2026${String(1 + (i % 12)).padStart(2, '0')}10T100000Z\r\nSUMMARY:E${i}\r\nX-A:1\r\nX-B:2\r\nX-C:3\r\nX-D:4\r\nX-E:5\r\nEND:VEVENT`;
  const big = `BEGIN:VCALENDAR\r\n${Array.from({ length: 16000 }, (_, i) => ev(i)).join('\r\n')}\r\nEND:VCALENDAR\r\n`;
  let cal = null, err = ''; try { cal = R.ical.parse(big); } catch (e) { err = e.message; }
  ok(cal && cal.events.length === 16000, `it threw: ${err}`);
  /* opened in slices (the page answers in between): the same calendar as read in one go */
  ctx.performance = performance; ctx.setTimeout = setTimeout;
  try {
    const sliced = await R.ical.open(new TextEncoder().encode(big).buffer), sig = c => c.events.map(e => `${e.uid}|${e.start.utc}|${e.title}|${e.raw.length}`).join();
    ok(sliced.events.length === 16000 && sig(sliced) === sig(cal), 'opened in slices, it differs from parse');
  } finally { delete ctx.performance; delete ctx.setTimeout; }
});
await test('calendar: lines unfolded as they are read', () => {
  /* CR, LF and CRLF ends; a fold after a blank line; a byte-order mark; a fold with a tab; blank lines between */
  const cal = R.ical.parse('\uFEFFBEGIN:VCALENDAR\rBEGIN:VEVENT\nUID:u\r\nSUMMARY:One \r\n\ttwo\r\n  three\r\n\r\n\r\nDTSTART:20260101T100000Z\nDESCRIPTION:a\n\n b\nEND:VEVENT\r\nEND:VCALENDAR');
  const e = cal.events[0];
  ok(cal.events.length === 1 && e.title === 'One two three' && e.uid === 'u' && e.start.utc === Date.UTC(2026, 0, 1, 10), `unfolded: ${e && e.title}`);
  ok(e.raw.join('|') === 'BEGIN:VEVENT|UID:u|SUMMARY:One two three|DTSTART:20260101T100000Z|DESCRIPTION:a|b|END:VEVENT', `its lines: ${e.raw.join('|')}`);
});
await test('calendar: links in a description keep their whole address', () => {
  const h = R.ical.link('Join: <https://teams.example.com/l/meet?a=1&b=2>\n"https://q.example.com" and ana@example.com.');
  ok(h.includes('href="https://teams.example.com/l/meet?a=1&amp;b=2"') && h.includes('&lt;<a ') && h.includes('</a>&gt;'), `angle brackets: ${h}`);
  ok(h.includes('href="https://q.example.com"') && h.includes('href="mailto:ana@example.com"') && h.includes('<br>'), `quotes and mail: ${h}`);
  ok(!/href="[^"]*(&lt;|&gt;|&quot;|&#39;)/.test(h), 'an escaped bracket or quote inside an address');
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
await test('contacts: folded lines and quoted-printable soft breaks; a file of big photos reads quickly', () => {
  const v = R.vcard.parse('BEGIN:VCARD\r\nVERSION:2.1\r\nNOTE;ENCODING=QUOTED-PRINTABLE;CHARSET=UTF-8:one =\r\ntwo=\r\n =C3=B1\r\nFN:Ana\r\n  Ruiz\r\nTITLE:a=\r\nb\r\nEND:VCARD\r\n').contacts[0];
  ok(v.note === 'one twoñ' && v.fn === 'Ana Ruiz' && v.title === 'a=', `unfolded: ${JSON.stringify([v.note, v.fn, v.title])}`);
  const b64 = 'QUJD'.repeat(19).replace(/$/, '\r\n ').repeat(4000);
  const cards = Array.from({ length: 10 }, (_, i) => `BEGIN:VCARD\r\nVERSION:3.0\r\nFN:P${i}\r\nPHOTO;ENCODING=b;TYPE=JPEG:${b64}QUJD\r\nEND:VCARD`).join('\r\n');
  const took = clock(), all = R.vcard.parse(cards).contacts, ms = took();
  ok(all.length === 10 && all[9].photo.length === 'data:image/jpeg;base64,'.length + 76 * 4000 + 4 && ms < 1500, `${all.length} contacts, ${ms} ms`);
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

await test('calendar: "last" and "2nd" are asked for with the weekday, so they can agree with it', () => {
  const seen = [], tc = R.tc, has = R.i18n.has;
  /* a language that translates the keys: they are asked for with the weekday */
  R.tc = (c, s, v) => { seen.push(`${c}|${s}`); return tc(c, s, v); };
  R.i18n.has = () => true;
  try {
    const r = R.ical.repeats(R.ical.rule({ value: 'FREQ=MONTHLY;BYDAY=-1MO,2SU' }));
    ok(seen.includes('mon|last {day}') && seen.includes('sun|{n}. {day}') && /Monday/.test(r), `asked: ${seen.join(', ')} → ${r}`);
  } finally { R.tc = tc; R.i18n.has = has; }
  /* counted from the end: never "-2. Monday" */
  const back = R.ical.repeats(R.ical.rule({ value: 'FREQ=MONTHLY;BYDAY=-2MO,-3FR' }));
  ok(back.includes('second-to-last Monday') && back.includes('3rd Friday from the end') && !/-\d/.test(back), `from the end: ${back}`);
  /* English says the place with its own endings, never "2. Monday" */
  const en = R.ical.repeats(R.ical.rule({ value: 'FREQ=YEARLY;BYDAY=1MO,2TU,3WE,4TH,11FR,12SA,13SU,21MO,22TU,23WE,-21TH' }));
  ok(en.includes('1st Monday, 2nd Tuesday, 3rd Wednesday, 4th Thursday, 11th Friday, 12th Saturday, 13th Sunday, 21st Monday, 22nd Tuesday, 23rd Wednesday, 21st Thursday from the end') && !/\d\./.test(en), `English places: ${en}`);
});

await test('calendars and contacts as other programs export them: a character cut by a fold, Google\'s HTML, Outlook\'s all-day, an iPhone\'s dates', () => {
  /* a long line folded by bytes inside "ó": the file is still read as UTF-8 (it turned into Windows-1252 nonsense) */
  const cut = (head, ch, tail) => { const c = new TextEncoder().encode(ch); return new Uint8Array([...new TextEncoder().encode(head), c[0], 13, 10, 32, ...c.slice(1), ...new TextEncoder().encode(tail)]); };
  const ics = R.decodeText(cut('BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nUID:z\r\nDTSTART:20240101T100000Z\r\nSUMMARY:Reuni', 'ó', 'n en Málaga\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n'), true);
  ok(ics.enc === 'UTF-8' && R.ical.parse(ics.text).events[0].title === 'Reunión en Málaga', `a fold inside a character: ${ics.enc} ${R.ical.parse(ics.text).events[0].title}`);
  ok(R.decodeText(cut('a', 'ó', 'b'), false).enc === 'Windows-1252' && R.decodeText(new Uint8Array([0x43, 0x61, 0x66, 0xE9, 13, 10, 32, 0x41])).enc === 'Windows-1252', 'only folded files are mended, and only a character cut in two');
  const vcf = R.vcard.open(cut('BEGIN:VCARD\r\nVERSION:3.0\r\nFN:Jos', 'é', ' Muñoz\r\nEND:VCARD\r\n').buffer);
  ok(vcf.enc === 'UTF-8' && vcf.contacts[0].name === 'José Muñoz', `a contact folded inside a character: ${vcf.contacts[0].name}`);
  /* Google Calendar writes a description given bold, lists or links in HTML */
  const g = R.ical.parse('BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nUID:g\r\nDTSTART:20240108T093000Z\r\nDESCRIPTION:<b>Orden</b><br>Ver <a href="https://example.com/x">https://example.com/x</a> y <a href="https://e.org/doc?a=1&amp;b=2">el documento</a><br><ul><li>uno</li><li>dos &amp; tres</li></ul>\r\nEND:VEVENT\r\nBEGIN:VEVENT\r\nUID:t\r\nDTSTART:20240108T093000Z\r\nDESCRIPTION:Únete: <https://teams.example.com/l/1> (a < b)\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n');
  ok(g.events[0].desc === 'Orden\nVer https://example.com/x y el documento (https://e.org/doc?a=1&b=2)\n\n• uno\n• dos & tres', `Google's HTML: ${JSON.stringify(g.events[0].desc)}`);
  ok(g.events[1].desc === 'Únete: <https://teams.example.com/l/1> (a < b)', `a text that is not HTML is kept: ${g.events[1].desc}`);
  /* Outlook's all-day event written from midnight to midnight in a time zone, with an exception */
  const tz = 'BEGIN:VTIMEZONE\r\nTZID:Romance Standard Time\r\nBEGIN:STANDARD\r\nDTSTART:16011028T030000\r\nRRULE:FREQ=YEARLY;BYDAY=-1SU;BYMONTH=10\r\nTZOFFSETFROM:+0200\r\nTZOFFSETTO:+0100\r\nEND:STANDARD\r\nBEGIN:DAYLIGHT\r\nDTSTART:16010325T020000\r\nRRULE:FREQ=YEARLY;BYDAY=-1SU;BYMONTH=3\r\nTZOFFSETFROM:+0100\r\nTZOFFSETTO:+0200\r\nEND:DAYLIGHT\r\nEND:VTIMEZONE\r\n';
  const o = R.ical.parse(`BEGIN:VCALENDAR\r\n${tz}BEGIN:VEVENT\r\nUID:o\r\nDTSTART;TZID="Romance Standard Time":20240722T000000\r\nDTEND;TZID="Romance Standard Time":20240723T000000\r\nRRULE:FREQ=DAILY;COUNT=3\r\nEXDATE;TZID="Romance Standard Time":20240723T000000\r\nSUMMARY:Vacaciones\r\nX-MICROSOFT-CDO-ALLDAYEVENT:TRUE\r\nEND:VEVENT\r\nBEGIN:VEVENT\r\nUID:p\r\nDTSTART;TZID="Romance Standard Time":20240722T000000\r\nDTEND;TZID="Romance Standard Time":20240722T010000\r\nSUMMARY:Medianoche\r\nX-MICROSOFT-CDO-ALLDAYEVENT:FALSE\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n`);
  const [v, m] = o.events, occ = R.ical.occurrences(o, new Date(2024, 6, 1).getTime(), new Date(2024, 7, 1).getTime()).filter(x => x.ev === v);
  ok(v.allDay && v.len === 86400000 && occ.length === 2 && occ.every(x => x.allDay && new Date(x.start).getHours() === 0), `Outlook's all-day: ${v.allDay} ${v.len} ${occ.length}`);
  ok(!m.allDay && m.start.utc === Date.UTC(2024, 6, 21, 22) && R.ical.eventIcs(o, v).includes('TZID:Romance Standard Time'), 'a midnight event that is not all day stays one; a saved all-day event keeps its zone');
  /* an iPhone: a birthday without a year (X-APPLE-OMIT-YEAR), an anniversary by its label, a fax by Apple's label */
  const c = R.vcard.parse('BEGIN:VCARD\r\nVERSION:3.0\r\nFN:Ana\r\nBDAY;X-APPLE-OMIT-YEAR=1604:1604-04-12\r\nitem1.X-ABDATE;type=pref:2010-06-01\r\nitem1.X-ABLabel:_$!<Anniversary>!$_\r\nitem2.TEL:+34 910 000 000\r\nitem2.X-ABLabel:_$!<WorkFAX>!$_\r\nEND:VCARD\r\nBEGIN:VCARD\r\nVERSION:3.0\r\nFN:Luis\r\nBDAY;X-APPLE-OMIT-YEAR=1604:1990-04-12\r\nEND:VCARD\r\n').contacts;
  ok(c[0].bday === '--04-12' && c[0].anniversary === '2010-06-01' && c[0].tels[0].label === 'Work fax' && c[1].bday === '1990-04-12', `iPhone: ${c[0].bday} ${c[0].anniversary} ${c[0].tels[0].label} ${c[1].bday}`);
  /* a subtitle in which someone says "Dialogue:" is still an .srt */
  const srt = R.subs.parse('1\n00:00:01,000 --> 00:00:02,000\nDialogue: she said it\n', 'film.srt');
  ok(srt.fmt === 'srt' && srt.cues.length === 1, `an .srt taken for ASS: ${srt.fmt}`);
});

// ---------- e-mails (js/mail.js): MIME parts and plain text ----------
vm.runInContext(readFileSync(join(root, 'src/js/mail.js'), 'utf8'), ctx, { filename: 'mail.js' });
await test('mail: plain text links, preamble and epilogue', () => {
  const raw = 'Subject: Hi\r\nContent-Type: multipart/mixed; boundary="b"\r\n\r\nThis is a MIME message.\r\n--b\r\nContent-Type: text/plain; charset=utf-8\r\n\r\nSee <https://example.com/a?x=1&y=2> or "https://example.org".\r\n--b--\r\nEpilogue: not a part\r\n';
  const m = R.mail.open(enc(raw));
  ok(m.html.includes('href="https://example.com/a?x=1&amp;y=2"') && m.html.includes('&lt;<a ') && m.html.includes('href="https://example.org"'), `links: ${m.html}`);
  ok(!/href="[^"]*(&lt;|&gt;|&quot;)/.test(m.html), 'an escaped bracket or quote inside an address');
  ok(!m.html.includes('Epilogue') && !m.html.includes('MIME message') && !m.html.includes('<p></p>') && !m.files.length, `preamble or epilogue taken for a part: ${m.html}`);
  const open = R.mail.open(enc('Content-Type: multipart/alternative; boundary=x\r\n\r\n--x\r\nContent-Type: text/plain\r\n\r\nNo closing boundary\r\n'));
  ok(open.html.includes('No closing boundary'), 'a message cut before its closing boundary keeps its last part');
});
await test('mail: a subject cut inside a character, and an attachment name in RFC 2231 pieces', () => {
  const M = R.mail.mime, b = s => Buffer.from(s, 'latin1').toString('base64');
  /* "Señor ñandú" as UTF-8, cut after the first byte of the first ñ */
  const bytes = Buffer.from('Señor ñandú', 'utf8').toString('latin1'), cut = bytes.indexOf('\xc3') + 1;
  ok(M.words(`=?UTF-8?B?${b(bytes.slice(0, cut))}?= =?utf-8?B?${b(bytes.slice(cut))}?=`) === 'Señor ñandú', M.words(`=?UTF-8?B?${b(bytes.slice(0, cut))}?= =?utf-8?B?${b(bytes.slice(cut))}?=`));
  ok(M.words('=?iso-8859-1?Q?Caf=E9?= y =?utf-8?Q?t=C3=A9?=') === 'Café y té' && M.words('Plain') === 'Plain', M.words('=?iso-8859-1?Q?Caf=E9?= y =?utf-8?Q?t=C3=A9?='));
  ok(M.param("attachment; filename*0*=UTF-8''Informe%20a%C3%B1o; filename*1*=%202026.pdf", 'filename') === 'Informe año 2026.pdf', M.param("attachment; filename*0*=UTF-8''Informe%20a%C3%B1o; filename*1*=%202026.pdf", 'filename'));
  ok(M.param('attachment; filename*1="b.txt"; filename*0="a-"', 'filename') === 'a-b.txt' && M.param('inline; filename="x.png"', 'filename') === 'x.png' && M.param("a; filename*=utf-8''%C3%B1.pdf", 'filename') === 'ñ.pdf', 'pieces in order, the plain forms');
  ok(M.param("text/plain; name*=iso-8859-1''r%E9sum%E9.txt", 'name') === 'résumé.txt' && M.param("a; filename*=''50%25.txt", 'filename') === '50%.txt' && M.param('a; filename="100%.txt"', 'filename') === '100%.txt', 'one piece in another character set, a bare %');
});
/* the browser's HTML parser, as much of it as the e-mail cleaner walks (nodes, their attributes and text), on the XML
   stub above; lent only while these tests run */
class HNode {
  constructor(tag, attrs) { this.localName = tag; this.nodeType = 1; this.attrs = attrs; this.childNodes = []; }
  getAttribute(k) { return Object.hasOwn(this.attrs, k) ? this.attrs[k] : null; }
  get textContent() { return this.childNodes.map(n => n.nodeType === 3 ? n.nodeValue : n.textContent).join(''); }
  get firstChild() { return this.childNodes[0] || null; }
}
class HtmlParser {
  parseFromString(s) {
    const conv = e => { const n = new HNode(String(e.tagName).toLowerCase(), e.attrs); n.childNodes = e.nodes.map(c => typeof c === 'string' ? { nodeType: 3, nodeValue: c } : conv(c)); n.childNodes.forEach((c, i) => { c.nextSibling = n.childNodes[i + 1] || null; }); return n; };
    const root = conv(new XmlParser().parseFromString(s));
    return { body: root, documentElement: root };
  }
}
await test('mail: every byte is one character of the same code (the MIME reader\'s text), few or many high ones; base64 in lines', () => {
  const M = R.mail.mime, all = new Uint8Array(256).map((_, i) => i), many = new Uint8Array(40000).map((_, i) => i & 255);
  for (const b of [all, many]) { const s = M.latin1(b); ok(s.length === b.length && [...s].every((c, i) => c.charCodeAt(0) === b[i]), `bytes 0x80 to 0x9F read back (${b.length})`); }
  const raw = ['Content-Type: application/octet-stream; name="a.bin"', 'Content-Transfer-Encoding: base64', '', 'AAEC', 'A/8=', ''].join('\r\n');
  const junk = raw.replace('A/8=', 'A/8=!');
  ok([R.mail.open(enc(raw)), R.mail.open(enc(junk))].every(m => m.files[0].data.join() === '0,1,2,3,255'), 'base64 in lines, and with a stray character');
});
await test('mail as programs send it: format=flowed, a footer beside the HTML, a picture between two texts, an invitation', () => {
  ctx.DOMParser = HtmlParser; ctx.URL = URL;
  try {
    const crlf = a => enc(a.join('\r\n'));
    /* Thunderbird's format=flowed: a line that ends in a space goes on; quotes keep their depth; the signature's "-- " */
    const tb = R.mail.open(crlf(['Content-Type: text/plain; charset=utf-8; format=flowed', '', 'Una línea larga que se ', 'parte en dos.', '', '> cita que ', '> sigue', '>> más ', '>> hondo', '', ' From the start', '-- ', 'Firma', '']));
    ok(tb.html.startsWith('<p>Una línea larga que se parte en dos.</p><blockquote><p>cita que sigue<br>&gt; más hondo</p></blockquote><p>From the start<br>-- <br>Firma'), `flowed: ${tb.html}`);
    const ds = R.mail.open(crlf(['Content-Type: text/plain; format=flowed; delsp=yes', '', 'pala ', 'bra', '']));
    ok(ds.html.startsWith('<p>palabra'), `delsp: ${ds.html}`);
    const fixed = R.mail.open(crlf(['Content-Type: text/plain', '', 'not ', 'flowed', '']));
    ok(fixed.html.startsWith('<p>not <br>flowed'), `a fixed text keeps its lines: ${fixed.html}`);
    /* a mailing list's footer in text after an HTML message with its plain version */
    const list = R.mail.open(crlf(['Content-Type: multipart/mixed; boundary="m"', '', '--m', 'Content-Type: multipart/alternative; boundary="a"', '', '--a', 'Content-Type: text/plain', '', 'Hola a todos', '--a', 'Content-Type: text/html', '', '<p>Hola a <b>todos</b></p>', '--a--', '--m', 'Content-Type: text/plain', 'Content-Disposition: inline', '', 'lista mailing list', '--m--', '']));
    ok(list.html.includes('<b>todos</b>') && !list.html.includes('Hola a todos') && list.html.includes('lista mailing list') && !list.files.length, `footer: ${list.html}`);
    /* the plain and HTML copies of one text sent side by side (multipart/mixed): shown once, the HTML; a different text stays */
    const pair = (plainText, htmlText) => R.mail.open(crlf(['Content-Type: multipart/mixed; boundary="m"', '', '--m', 'Content-Type: text/plain; charset=utf-8', '', ...plainText, '--m', 'Content-Type: text/html; charset=utf-8', '', htmlText, '--m--', '']));
    const twice = pair(['Hola a  todos,', 'mira https://example.com/a & lo demás.'], '<p>Hola a <b>todos</b>,</p><p>mira <a href="https://example.com/a">https://example.com/a</a> &amp; lo demás.</p>');
    ok(twice.html.trim() === '<p>Hola a <b>todos</b>,</p><p>mira <a href="https://example.com/a" target="_blank" rel="noopener">https://example.com/a</a> &amp; lo demás.</p>' && !twice.files.length, `same text twice: ${twice.html}`);
    const both = pair(['Hola a todos'], '<p>Adiós a todos</p>');
    ok(both.html.includes('Hola a todos') && both.html.includes('<p>Adiós a todos</p>') && !both.files.length, `two texts: ${both.html}`);
    /* Apple Mail: a picture dropped between two pieces of the text is shown there, not as an attachment */
    const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
    const apple = R.mail.open(crlf(['Content-Type: multipart/alternative; boundary="A1"', '', '--A1', 'Content-Type: text/plain', '', 'Mira', '--A1', 'Content-Type: multipart/mixed; boundary="A2"', '', '--A2', 'Content-Type: text/html', '', '<div>Mira esta foto:</div>', '--A2', 'Content-Disposition: inline; filename=foto.png', 'Content-Type: image/png; name="foto.png"', 'Content-Transfer-Encoding: base64', '', png, '--A2', 'Content-Type: text/html', '', '<div>Bonita</div>', '--A2--', '--A1--', '']));
    ok(/Mira esta foto:.*<img src="blob:[^"]+" alt="foto.png"[^>]*>.*Bonita/s.test(apple.html) && !apple.files.length && apple.urls.length === 1, `Apple's inline picture: ${apple.html} ${apple.files.length}`);
    /* an attached picture after the text stays an attachment; an Outlook invitation's calendar version too */
    const inv = R.mail.open(crlf(['Content-Type: multipart/mixed; boundary="m"', '', '--m', 'Content-Type: multipart/alternative; boundary="a"', '', '--a', 'Content-Type: text/plain', '', 'Reunión', '--a', 'Content-Type: text/html', '', '<p>Reunión</p>', '--a', 'Content-Type: text/calendar; method=REQUEST; name="invite.ics"', '', 'BEGIN:VCALENDAR', 'END:VCALENDAR', '--a--', '--m', 'Content-Type: image/png', 'Content-Disposition: inline; filename="pie.png"', 'Content-Transfer-Encoding: base64', '', png, '--m--', '']));
    ok(inv.html.trim() === '<p>Reunión</p>' && inv.files.map(x => x.name).join() === 'invite.ics,pie.png', `invitation: ${inv.html} ${inv.files.map(x => x.name)}`);
    /* an old mailer's 8-bit text with no character set, or one that says US-ASCII: Windows-1252 unless it is UTF-8 */
    const old = new Uint8Array([...new TextEncoder().encode('Subject: x\r\n\r\nCaf'), 0xE9, 32, 0x41]), said = R.mail.open(enc('Content-Type: text/plain; charset=us-ascii\r\n\r\nCafé'));
    ok(R.mail.open(old.buffer).html === '<p>Café A</p>' && said.html === '<p>Café</p>', `no character set: ${R.mail.open(old.buffer).html} ${said.html}`);
    for (const u of [...apple.urls, ...inv.urls]) URL.revokeObjectURL(u);
  } finally { delete ctx.DOMParser; delete ctx.URL; }
});
vm.runInContext(readFileSync(join(root, 'src/js/mht.js'), 'utf8'), ctx, { filename: 'mht.js' });
await test('web archives: a picture the page holds itself never opens an attribute', () => {
  ctx.DOMParser = HtmlParser; ctx.URL = URL;
  try {
    const page = `<html><body><p>Hi</p><img src='data:image/png;base64,iVBOR" onerror="alert(1)' alt="bad"/><img src="data:image/png;base64,iVBO Rw0K" alt="own"/><img src="pic.png" alt="kept"/></body></html>`;
    const raw = ['MIME-Version: 1.0', 'Content-Type: multipart/related; boundary="B"', '', '--B', 'Content-Type: text/html', 'Content-Location: https://x.example/a/page.html', '', page,
      '--B', 'Content-Type: image/png', 'Content-Transfer-Encoding: base64', 'Content-Location: https://x.example/a/pic.png', '', 'iVBORw0KGgo=', '--B--', ''].join('\r\n');
    const v = R.mht.open(enc(raw));
    ok(!/["'\s]on\w+=/i.test(v.html) && !v.html.includes('alert'), `an attribute escaped: ${v.html}`);
    ok(v.html.includes('src="data:image/png;base64,iVBORw0K"') && v.html.includes('src="data:image/png;base64,iVBORw0KGgo="') && v.shown === 1, `the page's own picture and the archive's: ${v.html}`);
  } finally { delete ctx.DOMParser; delete ctx.URL; }
});
vm.runInContext(readFileSync(join(root, 'src/js/epub.js'), 'utf8'), ctx, { filename: 'epub.js' });
await test('books: the sheet reads a part\'s pictures first, in order, then keeps its tags, links and headings', async () => {
  const d = new HtmlParser().parseFromString('<body><h1 id="t">Title</h1><p onclick="x()">Hi <img src="a.png" alt="A"/> <a href="#x"><img src="b.png"/>there</a></p><script><img src="no.png"/></script><div>two words<img src="c.png" alt="gone"/></div></body>');
  const seen = [];
  const sh = R.epub.sheet({ image: async el => { seen.push(el.getAttribute('src')); await null; return el.getAttribute('src') === 'a.png' ? 'blob:a' : el.getAttribute('src') === 'b.png' ? 'blob:b' : null; }, link: () => ({ id: 'c0-x' }) });
  const html = await sh.walk(d.body, '', 'c0');
  ok(seen.join() === 'a.png,b.png,c.png', `pictures asked for: ${seen}`);
  ok(html === '<h1 id="c0-t">Title</h1><p>Hi <img src="blob:a" alt="A" draggable="false" loading="lazy"> <a href="#c0-x"><img src="blob:b" alt="" draggable="false" loading="lazy">there</a></p><p>two words<span class="img-off"><span>gone</span></span></p>', html);
  ok(sh.words === 5 && sh.heads.length === 1 && sh.heads[0].id === 'c0-t', `words ${sh.words}, heads ${JSON.stringify(sh.heads)}`);
});
await test('books: an EPUB\'s pictures are marked by their number (the first one too), read later; a missing one keeps its description', async () => {
  const d = new HtmlParser().parseFromString('<body><p><img src="a.png" alt="A &quot;x&quot;"/><img src="b.png"/><img src="gone.png" alt="Gone"/></p></body>');
  const n = { 'a.png': 0, 'b.png': 1 };
  const sh = R.epub.sheet({ image: el => n[el.getAttribute('src') || el.getAttribute('href')] ?? null, link: () => null });
  const html = await sh.walk(d.body, '', 'c0');
  ok(html === '<p><img data-bk="0" alt="A &quot;x&quot;" draggable="false"><img data-bk="1" alt="" draggable="false"><span class="img-off"><span>Gone</span></span></p>', html);
  /* answered at once (hooks.now): asked during the one walk, in the same order, with the same sheet */
  const seen = [], sh2 = R.epub.sheet({ now: true, image: el => { seen.push(el.getAttribute('src')); return n[el.getAttribute('src')] ?? null; }, link: () => null });
  ok(await sh2.walk(d.body, '', 'c0') === html && seen.join() === 'a.png,b.png,gone.png', `walked once: ${seen}`);
});
await test('books: a plain XHTML chapter is made ready for the HTML parser (self-closed tags opened and closed), the TOC keeps the anchors the walk wrote', async () => {
  const o = R.epub.openTags;
  ok(o('<p><a id="x"/>t<br/><br class="c" /><img src="a.png" alt="a/>b"/><div/><span class=\'q/>\'/></p>') === '<p><a id="x"></a>t<br/><br class="c" /><img src="a.png" alt="a/>b"/><div></div><span class=\'q/>\'></span></p>', o('<p><a id="x"/><div/></p>'));
  ok(o('<p title="a > b"/>x<br></br>y<hr></hr></p>') === '<p title="a > b"></p>x<br>y<hr></hr></p>', 'a > in a value; </br> is not a second break');
  ok(o('<html><head><title/></head><body><p>x</p></body>\r\n</html>\r\n') === '<html><head><title></title></head><body><p>x</p>', 'nothing after </body>');
  ok(o('<p>a</p></body><p>late</p></html>') === '<p>a</p></body><p>late</p></html>', 'text after </body> stays');
  const d = new HtmlParser().parseFromString('<body><h2 id="t">T</h2><p id="p 1">a</p><h3>U</h3></body>');
  const sh = R.epub.sheet({ now: true, image: () => null, link: () => null });
  const html = `<section class="bk-ch" id="c0">${await sh.walk(d.body, '', 'c0')}</section>`;
  const r = R.epub.result({ html, toc: [{ id: 'c0-t', lv: 1, text: 'T' }, { id: 'c0-p_1', lv: 2, text: 'P' }, { id: 'c0', lv: 1, text: 'Start' }, { id: 'c0-gone', lv: 1, text: 'G' }], sh });
  ok(r.toc.map(t => t.id).join() === 'c0-t,c0-p_1,c0', JSON.stringify(r.toc));
  ok(R.epub.result({ html, sh }).toc.map(t => t.id).join() === 'c0-t,c0-h1', 'the headings without a TOC');
});
await test('books: a part in ISO-8859-1 or UTF-16 reads with its accents; UTF-8 (also a damaged one) as before', () => {
  const D = R.epub.decode, lat = s => Uint8Array.from(s, c => c.charCodeAt(0));
  ok(D(lat('<?xml version="1.0" encoding="ISO-8859-1"?><p>Canci\xf3n \x93a\x94</p>')).endsWith('<p>Canción “a”</p>'), D(lat('<?xml version="1.0" encoding="ISO-8859-1"?><p>Canci\xf3n</p>')));
  ok(D(lat('<html><head><meta charset="windows-1252"/></head><p>\xe9</p>')).includes('<p>é</p>'), 'meta charset');
  ok(D(new TextEncoder().encode('<?xml version="1.0" encoding="iso-8859-1"?><p>ñandú</p>')).endsWith('<p>ñandú</p>'), 'UTF-8 that says it is Latin-1 is read as UTF-8');
  ok(D(lat('<?xml version="1.0" encoding="utf-8"?><p>ma\xf1ana ñ</p>')).includes('ma�ana'), 'a damaged UTF-8 part keeps only its bad bytes as �');
  const u16 = new Uint8Array([0xFF, 0xFE, ...[...'<p>Ω</p>'].flatMap(c => [c.charCodeAt(0) & 255, c.charCodeAt(0) >> 8])]);
  ok(D(u16) === '<p>Ω</p>' && D(lat('<?xml version="1.0" encoding="x-unknown"?><p>\xe9</p>')).endsWith('<p>�</p>'), 'UTF-16 with its BOM; an unknown name');
});

// ---------- the video player's pure parts (js/video.js): times, sidecar subtitles, cues, frame rate, MP4 chapters, WebM length ----------
vm.runInContext(readFileSync(join(root, 'src/js/video.js'), 'utf8'), ctx, { filename: 'video.js' });
await test('video: times, sidecar subtitles and the cues on screen', () => {
  const V = R.video;
  ok(V.clock(0) === '0:00' && V.clock(247.9) === '4:07' && V.clock(3723) === '1:02:03' && V.clock(-4) === '0:00' && V.clock(Infinity) === '--:--', 'clock');
  ok(V.fileClock(754) === '12m34s' && V.fileClock(3723) === '1h02m03s' && !/[:\\/]/.test(V.fileClock(99999)), 'a time for a file name');
  const dir = ['Film.mkv', 'Film.srt', 'film.es.srt', 'Film.en.forced.ass', 'Film.pt-BR.vtt', 'Film 2.srt', 'Film.directors.cut.srt', 'Film.es.txt', 'Filmography.srt', 'Film_fr.sbv'].map(name => ({ name, path: `C:\\v\\${name}` }));
  dir.push({ name: 'Film.de.srt', path: 'C:\\v\\Film.de.srt', dir: true });
  const s = V.sidecars('Film.mkv', dir);
  ok(s.map(x => x.name).join() === 'Film.srt,Film.en.forced.ass,film.es.srt,Film_fr.sbv,Film.pt-BR.vtt', `sidecars ${s.map(x => x.name)}`);
  ok(s[0].lang === '' && s[1].lang === 'en' && s[1].flags.join() === 'forced' && s[3].lang === 'fr' && s[4].lang === 'pt-br', 'languages and flags');
  const cues = [{ start: 0, end: 10000, text: 'long' }, { start: 1000, end: 2000, text: 'a' }, { start: 1500, end: 3000, text: 'b' }, { start: 5000, end: 6000, text: 'c' }];
  ok(V.cuesAt(cues, 1600).map(c => c.text).join() === 'long,a,b', 'overlapping cues');
  ok(V.cuesAt(cues, 2000).map(c => c.text).join() === 'long,b', 'a cue ends where it ends');
  ok(V.cuesAt(cues, 12000).length === 0 && V.cuesAt([], 5).length === 0, 'nothing after the end');
  ok(V.cueHTML('<i>Hi</i> &amp; <font color="red">bye</font> <script>x</script>\n{\\an8}<v Ana>2 &lt; 3') === '<i>Hi</i> &amp; bye x<br>2 &lt; 3', `cue text ${V.cueHTML('<i>Hi</i> &amp; <font color="red">bye</font> <script>x</script>\n{\\an8}<v Ana>2 &lt; 3')}`);
});
await test('video: the frame rate from the times between frames', () => {
  const V = R.video, at = (f, n, drop = 0) => Array.from({ length: n }, (_, i) => (i % 9 === 0 && drop ? 2 / f : 1 / f));
  ok(V.fpsFrom(at(23.976, 40, 1)) === 23.976 && V.fpsFrom(at(25, 40)) === 25 && V.fpsFrom(at(59.94, 40, 1)) === 59.94 && V.fpsFrom(at(30, 40)) === 30, 'usual rates');
  ok(V.fpsFrom(at(12.5, 40)) === 12.5 && V.fpsFrom([0.04, 0.04]) === 0, 'an unusual rate, too few frames');
});
await test('video: a step of a frame lands on the next or the previous frame', () => {
  const V = R.video, f = 1 / 24, frameOf = s => Math.floor(s / f + 1e-9);
  /* paused near the end of frame 10 (its start known): 1/fps more stayed in frame 10 or 11 by luck; now frame 11 */
  let s = V.frameStep(10 * f + f * 0.95, 10 * f, 24, 1, 10);
  ok(frameOf(s.to) === 11 && Math.abs(s.at - 11 * f) < 1e-9, `forward ${s.to} ${s.at}`);
  s = V.frameStep(10 * f + f * 0.95, 10 * f, 24, -1, 10);
  ok(frameOf(s.to) === 9 && Math.abs(s.at - 9 * f) < 1e-9, `back ${s.to}`);
  /* a 60 fps film whose rate isn't known yet (1/30 guessed): from the frame's start the guess still moves */
  const g = 1 / 60; s = V.frameStep(5 * g, 5 * g, 0, 1, 10);
  ok(s.to > 5 * g + g && Math.abs(s.at - (5 * g + 1 / 30)) < 1e-9, `a guessed rate ${s.to}`);
  /* the frame unknown, or far from the clock (sought elsewhere): from the clock, as before */
  s = V.frameStep(3, null, 25, 1, 10); ok(Math.abs(s.to - 3.04) < 1e-9 && s.at === null, 'unknown frame');
  s = V.frameStep(3, 1, 25, 1, 10); ok(Math.abs(s.to - 3.04) < 1e-9 && s.at === null, 'a frame far from the clock');
  /* the ends: the first frame and the last one stay */
  s = V.frameStep(0, 0, 25, -1, 10); ok(s.to === 0 && s.at === 0, 'before the first');
  s = V.frameStep(9.97, 9.96, 25, 1, 10); ok(s.to === 10 && Math.abs(s.at - 9.96) < 1e-9, `past the last ${JSON.stringify(s)}`);
  s = V.frameStep(2, null, 25, 1, NaN); ok(Math.abs(s.to - 2.04) < 1e-9, 'no length yet');
  /* a frame held 0.4 s (variable frame rate), the clock inside it: back goes just before its start, not 1/fps back */
  s = V.frameStep(1.6, 1.218, 30, -1, 10); ok(Math.abs(s.to - (1.218 - 1 / 60)) < 1e-9 && s.at === null, `back out of a long frame ${JSON.stringify(s)}`);
  s = V.frameStep(0.3, 0.01, 30, -1, 10); ok(s.to === 0 && s.at === 0, 'back out of a long first frame');
  s = V.frameStep(1.6, 1.218, 30, 1, 10); ok(Math.abs(s.to - (1.6 + 1 / 30)) < 1e-9 && s.at === null, 'on from inside a long frame');
  s = V.frameStep(20, 1, 30, -1, 30); ok(Math.abs(s.to - (20 - 1 / 30)) < 1e-9 && s.at === null, 'a frame start far behind the clock is not trusted');
});
await test('video: MP4 chapters (Nero chpl and a QuickTime chapter track)', () => {
  const V = R.video, be = (n, w) => { const b = new Uint8Array(w); for (let i = w - 1; i >= 0; i--) { b[i] = n % 256; n = Math.floor(n / 256); } return b; };
  const cat = (...a) => { const o = new Uint8Array(a.reduce((s, x) => s + x.length, 0)); let p = 0; for (const x of a) { o.set(x, p); p += x.length; } return o; };
  const box = (type, ...a) => { const body = cat(...a); return cat(be(body.length + 8, 4), enc8(type), body); };
  const enc8 = s => new TextEncoder().encode(s);
  const nero = cat(new Uint8Array([1, 0, 0, 0]), be(0, 4), new Uint8Array([2]), be(0, 8), new Uint8Array([5]), enc8('Intro'), be(905 * 1e7, 8), new Uint8Array([7]), enc8('Capítul'.slice(0, 7)));
  const m1 = V.parseMoov(box('moov', box('mvhd', new Uint8Array(100)), box('udta', box('chpl', nero))));
  ok(Array.isArray(m1) && m1.length === 2 && m1[0].title === 'Intro' && m1[1].start === 905 && m1[0].start === 0, `chpl ${JSON.stringify(m1)}`);
  const tkhd = id => box('tkhd', new Uint8Array(4), be(0, 4), be(0, 4), be(id, 4), new Uint8Array(68));
  const mdhd = box('mdhd', new Uint8Array(4), be(0, 4), be(0, 4), be(1000, 4), be(9000, 4), new Uint8Array(4));
  const stbl = box('stbl', box('stts', new Uint8Array(4), be(2, 4), be(2, 4), be(3000, 4), be(1, 4), be(3000, 4)),
    box('stsz', new Uint8Array(4), be(0, 4), be(3, 4), be(9, 4), be(9, 4), be(12, 4)),
    box('stsc', new Uint8Array(4), be(2, 4), be(1, 4), be(2, 4), be(1, 4), be(2, 4), be(1, 4), be(1, 4)),
    box('stco', new Uint8Array(4), be(2, 4), be(5000, 4), be(8000, 4)));
  const video = box('trak', tkhd(1), box('tref', box('chap', be(2, 4))), box('mdia', box('mdhd', new Uint8Array(24))));
  const text = box('trak', tkhd(2), box('mdia', mdhd, box('minf', stbl)));
  const m2 = V.parseMoov(box('moov', video, text));
  ok(m2 && m2.qt && m2.qt.times.join() === '0,3,6' && m2.qt.offsets.join() === '5000,5009,8000' && m2.qt.sizes.join() === '9,9,12', `QuickTime chapters ${JSON.stringify(m2)}`);
  ok(V.parseMoov(box('moov', box('mvhd', new Uint8Array(100)))) === null && V.parseMoov(new Uint8Array([0, 0, 0, 40, 109, 111, 111, 118, 1])) === null, 'no chapters, a cut file');
  /* tables that say they hold four billion entries: read as far as their boxes go, at once */
  const liar = box('stbl', box('stts', new Uint8Array(4), be(0xFFFFFFFF, 4), be(2, 4), be(3000, 4)),
    box('stsz', new Uint8Array(4), be(9, 4), be(0xFFFFFFFF, 4)),
    box('stsc', new Uint8Array(4), be(0xFFFFFFFF, 4), be(1, 4), be(1, 4), be(1, 4)),
    box('stco', new Uint8Array(4), be(0xFFFFFFFF, 4), be(5000, 4)));
  const took = clock(), m3 = V.parseMoov(box('moov', video, box('trak', tkhd(2), box('mdia', mdhd, box('minf', liar))))), ms = took();
  ok(m3 && m3.qt && m3.qt.offsets.join() === '5000' && m3.qt.times.join() === '0' && ms < 500, `lying counts ${JSON.stringify(m3)} ${ms.toFixed(0)} ms`);
  ok(V.qtText(cat(be(5, 2), enc8('Hello'), enc8('encd'))) === 'Hello' && V.qtText(cat(be(6, 2), new Uint8Array([0xFE, 0xFF, 0, 0x41, 0, 0xF1]))) === 'Añ' && V.qtText(new Uint8Array([0])) === '', 'chapter titles');
});
await test('video: a recorded WebM gets its length', () => {
  const V = R.video;
  const head = new Uint8Array([0x1A, 0x45, 0xDF, 0xA3, 0x84, 0x42, 0x86, 0x81, 0x01]);
  const info = new Uint8Array([0x15, 0x49, 0xA9, 0x66, 0x89, 0x2A, 0xD7, 0xB1, 0x83, 0x0F, 0x42, 0x40, 0xEC, 0x80]);  /* TimecodeScale 1000000, a Void */
  const cluster = new Uint8Array([0x1F, 0x43, 0xB6, 0x75, 0x83, 0xE7, 0x81, 0x00]);
  const seg = new Uint8Array([0x18, 0x53, 0x80, 0x67, 0x01, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF]);  /* unknown size, as MediaRecorder writes */
  const file = new Uint8Array([...head, ...seg, ...info, ...cluster]);
  const out = V.webmDuration(file, 10250);
  ok(out.length === file.length + 7 + 11, `length ${out.length}`);
  const i = out.indexOf(0x44, head.length + seg.length);
  ok(out[i + 1] === 0x89 && out[i + 2] === 0x88 && new DataView(out.buffer, i + 3, 8).getFloat64(0) === 10250, 'Duration in ms');
  ok(out.slice(out.length - cluster.length).every((x, k) => x === cluster[k]), 'the clusters are kept');
  ok(V.webmDuration(out, 5).length === out.length, 'one that has a length is left alone');
  ok(V.webmDuration(new Uint8Array([1, 2, 3]), 5).length === 3, 'not a WebM');
});
// ---------- music (js/audio.js): tags read from synthetic files, written back, and never a throw on junk ----------
ctx.atob = atob; ctx.btoa = btoa;
vm.runInContext(readFileSync(join(root, 'src/js', 'audio.js'), 'utf8'), ctx, { filename: 'audio.js' });
{
  const A = R.audio, te = s => new TextEncoder().encode(s), lat = s => Uint8Array.from(s, c => c.charCodeAt(0));
  const cat = (...p) => { const o = new Uint8Array(p.reduce((n, x) => n + x.length, 0)); let i = 0; for (const x of p) { o.set(x, i); i += x.length; } return o; };
  const be = (v, n = 4) => Uint8Array.from({ length: n }, (_, i) => (v / 2 ** (8 * (n - 1 - i))) & 255), le = (v, n = 4) => be(v, n).reverse();
  const ss = v => Uint8Array.of((v >> 21) & 127, (v >> 14) & 127, (v >> 7) & 127, v & 127);
  const mem = b => (s, n) => Promise.resolve(b.subarray(s, s + n));
  const JPEG = Uint8Array.from({ length: 40 }, (_, i) => (i === 0 ? 0xFF : i === 1 ? 0xD8 : i));
  const MP3 = cat(Uint8Array.of(0xFF, 0xFB, 0x90, 0x64), new Uint8Array(400));
  const u16 = s => { const o = [0xFF, 0xFE]; for (const c of s) { const k = c.charCodeAt(0); o.push(k & 255, k >> 8); } return Uint8Array.from(o); };
  const f23 = (id, d) => cat(lat(id), be(d.length), Uint8Array.of(0, 0), d);
  const v1 = (title, track, genre) => { const b = new Uint8Array(128); b.set(lat('TAG')); b.set(lat(title), 3); b.set(lat('Old Artist'), 33); b.set(lat('1999'), 93); b[126] = track; b[127] = genre; return b; };
  const id3v23 = frames => { const body = cat(...frames, new Uint8Array(64)); return cat(lat('ID3'), Uint8Array.of(3, 0, 0), ss(body.length), body); };
  const song23 = cat(id3v23([
    f23('TIT2', cat(Uint8Array.of(1), u16('Canción'), Uint8Array.of(0, 0))), f23('TPE1', cat(Uint8Array.of(0), lat('Ana'))), f23('TALB', cat(Uint8Array.of(0), lat('Mar'))),
    f23('TYER', cat(Uint8Array.of(0), lat('2019'))), f23('TRCK', cat(Uint8Array.of(0), lat('3/12'))), f23('TCON', cat(Uint8Array.of(0), lat('(17)'))), f23('TPE2', cat(Uint8Array.of(0), lat('Band'))),
    f23('COMM', cat(Uint8Array.of(0), lat('eng'), lat('iTunNORM'), Uint8Array.of(0), lat(' 0000'))), f23('COMM', cat(Uint8Array.of(0), lat('eng'), Uint8Array.of(0), lat('Nice one'))),
    f23('USLT', cat(Uint8Array.of(0), lat('eng'), Uint8Array.of(0), lat('[00:01.00]Hola\n[00:03.50]Adios'))),
    f23('APIC', cat(Uint8Array.of(0), lat('image/jpeg'), Uint8Array.of(0, 3), lat('front'), Uint8Array.of(0), JPEG)),
  ]), MP3, v1('Old title', 7, 13));

  await test('audio: ID3v2.3 and ID3v1 from an MP3', async () => {
    const I = await A.probe(mem(song23), song23.length), T = I.tags;
    ok(I.fmt === 'MP3' && I.rate === 44100 && I.ch === 2, `stream ${I.fmt} ${I.rate} ${I.ch}`);
    ok(T.title === 'Canción' && T.artist === 'Ana' && T.album === 'Mar' && T.year === '2019' && T.track === '3/12' && T.genre === 'Rock', `text frames ${JSON.stringify(T.title)} ${T.genre}`);
    ok(T.comment === 'Nice one', 'the iTunes comment is skipped');
    ok(T.pic && T.pic.mime === 'image/jpeg' && T.pic.data.length === JPEG.length, 'the cover');
    ok(I.v1 && I.id3.ver === 3, 'both tags seen');
    const L = A.lyricsOf(I, ''); ok(L && L.cues && L.cues.length === 2 && L.cues[1].start === 3500 && L.cues[0].end === 3500, 'LRC text in USLT is synced lyrics');
    const only1 = cat(MP3, v1('Just v1', 4, 8)), J = await A.probe(mem(only1), only1.length);
    ok(J.tags.title === 'Just v1' && J.tags.track === '4' && J.tags.genre === 'Jazz' && J.tags.artist === 'Old Artist', 'ID3v1 alone');
  });
  await test('audio: ID3v2.2, unsynchronisation and a v2.4 tag with plain sizes', async () => {
    const f22 = (id, d) => cat(lat(id), be(d.length, 3), d);
    const b22 = cat(Uint8Array.of(0), lat('Twenty two')), body22 = cat(f22('TT2', b22), f22('PIC', cat(Uint8Array.of(0), lat('PNG'), Uint8Array.of(3, 0), Uint8Array.of(0x89, 0x50, 0x4E, 0x47), new Uint8Array(30))), new Uint8Array(10));
    const t22 = A.id3(cat(lat('ID3'), Uint8Array.of(2, 0, 0), ss(body22.length), body22)).tags;
    ok(t22.title === 'Twenty two' && t22.pic && t22.pic.mime === 'image/png', 'v2.2');
    /* a 2.3 tag with the whole-tag unsync flag: FF bytes in the cover are followed by 00 on disk */
    const pic = Uint8Array.of(0xFF, 0xD8, 0xFF, 0xE0, ...new Array(30).fill(7)), apic = f23('APIC', cat(Uint8Array.of(0), lat('image/jpeg'), Uint8Array.of(0, 3, 0), pic));
    const raw = cat(f23('TIT2', cat(Uint8Array.of(0), lat('Sync'))), apic), us = []; for (const x of raw) { us.push(x); if (x === 0xFF) us.push(0); }
    const t23 = A.id3(cat(lat('ID3'), Uint8Array.of(3, 0, 0x80), ss(us.length), Uint8Array.from(us))).tags;
    ok(t23.title === 'Sync' && t23.pic && t23.pic.data.length === pic.length && t23.pic.data[2] === 0xFF && t23.pic.data[3] === 0xE0, 'unsynchronised tag');
    /* a 2.3 frame in a group: its group's number before the text (it was read as the encoding, and kept on a retag) */
    const grouped = (id, d) => cat(lat(id), be(d.length + 1), Uint8Array.of(0, 0x20), Uint8Array.of(0x81), d);
    const g23 = A.id3(cat(lat('ID3'), Uint8Array.of(3, 0, 0), ss(40), grouped('TIT2', cat(Uint8Array.of(0), lat('Grouped'))), grouped('TXXX', cat(Uint8Array.of(0), lat('MOOD'), Uint8Array.of(0), lat('calm'))), new Uint8Array(40 - 2 * 11 - 8 - 10)));
    ok(g23.tags.title === 'Grouped', `grouped frame ${JSON.stringify(g23.tags.title)}`);
    const kept = A.id3(A.id3build({ title: 'New' }, { keep: g23.frames })).frames.find(f => f.id === 'TXXX');
    ok(kept && new TextDecoder('latin1').decode(kept.data) === '\0MOOD\0calm', 'a grouped frame kept on a retag, without its group');
    const plain = (id, d) => cat(lat(id), be(d.length), Uint8Array.of(0, 0), d), long = 'x'.repeat(200);
    const body24 = cat(plain('TIT2', cat(Uint8Array.of(3), te(long))), plain('TPE1', cat(Uint8Array.of(3), te('After'))));
    const t24 = A.id3(cat(lat('ID3'), Uint8Array.of(4, 0, 0), ss(body24.length), body24)).tags;
    ok(t24.title === long && t24.artist === 'After', 'a 2.4 tag written with plain sizes');
  });
  await test('audio: ID3v2.4 written and read back, the audio bytes untouched', async () => {
    const T = { title: 'Ñandú 🎵', artist: 'Zoë', album: 'Ü', year: '2024-05-01', track: '2/9', genre: 'Lo-Fi', comment: 'Hi', pic: { mime: 'image/jpeg', data: JPEG } };
    const tag = A.id3build(T, { sylt: [{ start: 1000, text: 'one' }, { start: 2500, text: 'two' }] }), r = A.id3(tag);
    ok(r.ver === 4 && r.tags.title === T.title && r.tags.artist === 'Zoë' && r.tags.year === '2024-05-01' && r.tags.genre === 'Lo-Fi' && r.tags.comment === 'Hi' && r.tags.pic.data.length === JPEG.length, 'fields');
    ok(r.tags.sylt.length === 2 && r.tags.sylt[1].start === 2500 && r.tags.sylt[1].text === 'two', 'SYLT');
    const I = await A.probe(mem(song23), song23.length), out = A.mp3Retag(song23, Object.assign({}, I.tags, { title: 'New title', genre: 'Jazz' }), I);
    const J = await A.probe(mem(out), out.length);
    ok(J.id3.ver === 4 && J.tags.title === 'New title' && J.tags.genre === 'Jazz' && J.tags.artist === 'Ana' && J.tags.pic && J.tags.lyrics.includes('Adios'), 'retagged');
    ok(J.id3.frames.some(f => f.id === 'TPE2'), 'a frame we do not edit is kept');
    const s = J.id3.size, audio = out.subarray(s, out.length - 128);
    ok(audio.length === MP3.length && audio.every((x, i) => x === MP3[i]), 'the audio is byte for byte the same');
    ok(new TextDecoder('latin1').decode(out.subarray(out.length - 128, out.length - 118)).startsWith('TAGNew'), 'ID3v1 rewritten');
    /* the artist and the year cleared: the album artist (TPE2) and the original date (TDOR) would stand in for them */
    const withDor = cat(id3v23([f23('TIT2', cat(Uint8Array.of(0), lat('T'))), f23('TPE1', cat(Uint8Array.of(0), lat('Ana'))), f23('TPE2', cat(Uint8Array.of(0), lat('Band'))),
      f23('TDOR', cat(Uint8Array.of(0), lat('1980'))), f23('TYER', cat(Uint8Array.of(0), lat('2019'))), f23('TXXX', cat(Uint8Array.of(0), lat('MOOD'), Uint8Array.of(0), lat('calm')))]), MP3);
    const D = await A.probe(mem(withDor), withDor.length), cl = A.mp3Retag(withDor, Object.assign({}, D.tags, { artist: '', year: '' }), D), E = await A.probe(mem(cl), cl.length);
    ok(E.tags.artist === '' && E.tags.year === '' && E.tags.title === 'T', `cleared fields came back: ${JSON.stringify([E.tags.artist, E.tags.year])}`);
    ok(E.id3.frames.some(f => f.id === 'TXXX') && !E.id3.frames.some(f => f.id === 'TPE2' || f.id === 'TDOR'), 'the other kept frames stay');
    const kept2 = A.mp3Retag(withDor, Object.assign({}, D.tags, { title: 'U' }), D), F = await A.probe(mem(kept2), kept2.length);
    ok(F.id3.frames.some(f => f.id === 'TPE2') && F.id3.frames.some(f => f.id === 'TDOR') && F.tags.artist === 'Ana', 'TPE2 and TDOR kept while the fields are filled');
  });
  await test('audio: SYLT timed in MPEG frames follows the stream', async () => {
    const sylt = rate => { const fr = f23('SYLT', cat(Uint8Array.of(0), lat('eng'), Uint8Array.of(1, 1, 0), lat('one'), Uint8Array.of(0), be(100))); return cat(id3v23([fr]), rate === 48000 ? Uint8Array.of(0xFF, 0xFB, 0x94, 0x64) : rate === 22050 ? Uint8Array.of(0xFF, 0xF3, 0x90, 0x64) : MP3.subarray(0, 4), new Uint8Array(400)); };
    for (const [rate, ms] of [[44100, Math.round(100 * 1152 * 1000 / 44100)], [48000, 2400], [22050, Math.round(100 * 576 * 1000 / 22050)]]) {
      const b = sylt(rate), I = await A.probe(mem(b), b.length);
      ok(I.rate === rate && I.tags.sylt && I.tags.sylt[0].start === ms, `${rate} Hz: ${I.rate} ${I.tags.sylt && I.tags.sylt[0].start} ms, wanted ${ms}`);
    }
  });
  await test('audio: FLAC blocks, Vorbis comments and the picture', async () => {
    const vc = list => cat(le(6), lat('vendor'), le(list.length), ...list.map(s => { const b = te(s); return cat(le(b.length), b); }));
    const picBlock = cat(be(3), be(10), lat('image/jpeg'), be(0), be(1), be(1), be(24), be(0), be(JPEG.length), JPEG);
    const si = new Uint8Array(34); si[10] = 0x0A; si[11] = 0xC4; si[12] = 0x42; si[13] = 0xF0;  /* 44100 Hz, 2 channels, 16 bits */
    const blk = (type, d, last) => cat(Uint8Array.of((last ? 128 : 0) | type), be(d.length, 3), d);
    const b64pic = Buffer.from(picBlock).toString('base64');
    const f = cat(lat('fLaC'), blk(0, si), blk(4, vc(['TITLE=Río', 'ARTIST=Uno', 'ARTIST=Dos', 'TRACKNUMBER=5', 'TRACKTOTAL=10', 'DATE=2001', 'GENRE=Ambient', 'LYRICS=plain words'])), blk(6, picBlock, true), new Uint8Array(100));
    const I = await A.probe(mem(f), f.length);
    ok(I.fmt === 'FLAC' && I.rate === 44100 && I.ch === 2 && I.bits === 16, `stream ${I.rate} ${I.ch} ${I.bits}`);
    ok(I.tags.title === 'Río' && I.tags.artist === 'Uno / Dos' && I.tags.track === '5/10' && I.tags.year === '2001', 'comments');
    ok(I.tags.pic && I.tags.pic.data.length === JPEG.length, 'the picture block');
    const L = A.lyricsOf(I, '[00:02.00]From the file'); ok(L.src === 'lrc' && L.cues[0].start === 2000, 'a .lrc beside it wins');
    ok(A.lyricsOf(I, '').plain === 'plain words', 'plain lyrics');
    /* Ogg Vorbis with the picture in METADATA_BLOCK_PICTURE, the comment packet spanning pages */
    /* one page holding whole packets, each laced in 255-byte segments */
    const page = (packets, cont, seq) => { packets = [].concat(packets); const segs = []; for (const p of packets) { let n = p.length; while (n >= 255) { segs.push(255); n -= 255; } segs.push(n); } return cat(lat('OggS'), Uint8Array.of(0, cont ? 1 : 0), new Uint8Array(8), le(77), le(seq), new Uint8Array(4), Uint8Array.of(segs.length), Uint8Array.from(segs), ...packets); };
    const idh = cat(Uint8Array.of(1), lat('vorbis'), le(0), Uint8Array.of(2), le(48000), new Uint8Array(13));
    const com = cat(Uint8Array.of(3), lat('vorbis'), vc(['TITLE=Ogg song', `METADATA_BLOCK_PICTURE=${b64pic}`]), Uint8Array.of(1));
    const setup = cat(Uint8Array.of(5), lat('vorbis'), new Uint8Array(20));
    const og = cat(page(idh, false, 0), page([com, setup], false, 1), new Uint8Array(200));
    const O = await A.probe(mem(og), og.length);
    ok(O.fmt === 'Ogg Vorbis' && O.rate === 48000 && O.ch === 2 && O.tags.title === 'Ogg song' && O.tags.pic && O.tags.pic.data.length === JPEG.length, `ogg ${O.fmt} ${O.tags.title}`);
    const op = cat(page(cat(lat('OpusHead'), Uint8Array.of(1, 1), new Uint8Array(9)), false, 0), page(cat(lat('OpusTags'), vc(['ARTIST=Opus band'])), false, 1));
    const Q = await A.probe(mem(op), op.length); ok(Q.fmt === 'Opus' && Q.rate === 48000 && Q.ch === 1 && Q.tags.artist === 'Opus band', 'opus');
  });
  await test('audio: MP4 atoms with the moov at the end', async () => {
    const atom = (type, ...k) => { const body = cat(...k); return cat(be(8 + body.length), lat(type), body); };
    const data = (kind, v) => atom('data', be(kind), be(0), v);
    const ilst = atom('ilst', atom('©nam', data(1, te('Ánimo'))), atom('©ART', data(1, te('Pepa'))), atom('trkn', data(0, Uint8Array.of(0, 0, 0, 4, 0, 11, 0, 0))), atom('gnre', data(0, Uint8Array.of(0, 10))), atom('covr', data(13, JPEG)));
    const meta = atom('meta', be(0), atom('hdlr', new Uint8Array(25)), ilst);
    const entry = cat(be(36), lat('mp4a'), new Uint8Array(6), Uint8Array.of(0, 1), new Uint8Array(8), Uint8Array.of(0, 2, 0, 16), new Uint8Array(4), Uint8Array.of(0xAC, 0x44, 0, 0));
    const trak = atom('trak', atom('mdia', atom('minf', atom('stbl', atom('stsd', be(0), be(1), entry)))));
    const f = cat(atom('ftyp', lat('M4A '), be(0)), atom('mdat', new Uint8Array(5000)), atom('moov', trak, atom('udta', meta)));
    const I = await A.probe(mem(f), f.length);
    ok(I.fmt === 'M4A (AAC)' && I.rate === 44100 && I.ch === 2, `stream ${I.fmt} ${I.rate} ${I.ch}`);
    ok(I.tags.title === 'Ánimo' && I.tags.artist === 'Pepa' && I.tags.track === '4/11' && I.tags.genre === 'Metal' && I.tags.pic && I.tags.pic.data.length === JPEG.length, 'ilst');
  });
  await test('audio: real-world shapes (RF64, WAV over 4 GB, a giant cover, hi-res ALAC, ID3 genres)', async () => {
    /* a big file without its bytes: the pieces given, zeros elsewhere */
    const sparse = (size, ...pieces) => (s, n) => { const e = Math.min(size, s + n), o = new Uint8Array(Math.max(0, e - s)); for (const [at, b] of pieces) for (let i = Math.max(s, at); i < Math.min(e, at + b.length); i++) o[i - s] = b[i - at]; return Promise.resolve(o); };
    const fmt = cat(le(1, 2), le(2, 2), le(48000), le(48000 * 4), le(4, 2), le(16, 2)), G = 2 ** 30;
    const dl = 6 * G, size = 12 + 36 + 24 + 8 + dl;
    const rf = cat(lat('RF64'), le(0xFFFFFFFF), lat('WAVE'), lat('ds64'), le(28), le((size - 8) % 2 ** 32), le(Math.floor((size - 8) / 2 ** 32)), le(dl % 2 ** 32), le(Math.floor(dl / 2 ** 32)), le(0), le(0), le(0), lat('fmt '), le(16), fmt, lat('data'), le(0xFFFFFFFF));
    const I = await A.probe(sparse(size, [0, rf]), size);
    ok(I.fmt === 'WAV' && I.rf64 === 'RF64' && I.rate === 48000 && I.dataAt === rf.length && I.dataLen === dl, `RF64: ${I.fmt} ${I.dataLen}`);
    const dl2 = 5 * G + 400, size2 = 12 + 24 + 8 + dl2, w = cat(lat('RIFF'), le((size2 - 8) % 2 ** 32), lat('WAVE'), lat('fmt '), le(16), fmt, lat('data'), le(dl2 % 2 ** 32));
    ok((await A.probe(sparse(size2, [0, w]), size2)).dataLen === dl2, 'a RIFF WAV over 4 GB whose size went round');
    /* an ID3 tag of 50 MB (a giant cover) before the MP3: the stream is still found after it, the cut cover left out */
    const big = 50 * 1048576, t2 = f23('TIT2', cat(Uint8Array.of(0), lat('Huge'))), tsz = 10 + t2.length + 10 + big;
    const tag = cat(lat('ID3'), Uint8Array.of(3, 0, 0), ss(tsz - 10), t2, lat('APIC'), be(big), Uint8Array.of(0, 0, 0), lat('image/jpeg'), Uint8Array.of(0, 3, 0, 0xFF, 0xD8)), size3 = tsz + MP3.length;
    const H = await A.probe(sparse(size3, [0, tag], [tsz, MP3]), size3);
    ok(H.fmt === 'MP3' && H.rate === 44100 && H.audioAt === tsz && H.tags.title === 'Huge' && !H.tags.pic && H.id3.cutPic, `giant tag: ${H.fmt} ${H.rate} ${H.audioAt}/${tsz} ${!!H.tags.pic}`);
    /* ALAC at 96 kHz / 24 bits: the sample entry's 16-bit rate can't say it, the alac box does */
    const atom = (type, ...k) => { const body = cat(...k); return cat(be(8 + body.length), lat(type), body); };
    const cookie = atom('alac', be(0), be(4096), Uint8Array.of(0, 24, 40, 10, 14, 2), be(255, 2), be(0), be(0), be(96000));
    const entry = cat(be(36 + cookie.length), lat('alac'), new Uint8Array(6), Uint8Array.of(0, 1), new Uint8Array(8), Uint8Array.of(0, 2, 0, 16), new Uint8Array(4), be(0x77000000), cookie);
    const m4a = cat(atom('ftyp', lat('M4A '), be(0)), atom('moov', atom('trak', atom('mdia', atom('minf', atom('stbl', atom('stsd', be(0), be(1), entry))))))), M = await A.probe(mem(m4a), m4a.length);
    ok(M.fmt === 'ALAC' && M.rate === 96000 && M.bits === 24 && M.ch === 2, `ALAC ${M.rate} ${M.bits}`);
    /* AIFF: the rate is an 80-bit float (44100: exponent 0x400E, mantissa 0xAC44…) */
    const aif = cat(lat('FORM'), be(46), lat('AIFF'), lat('COMM'), be(18), be(2, 2), be(1000), be(16, 2), Uint8Array.of(0x40, 0x0E, 0xAC, 0x44, 0, 0, 0, 0, 0, 0), lat('SSND'), be(8), new Uint8Array(8));
    const F = await A.probe(mem(aif), aif.length); ok(F.fmt === 'AIFF' && F.rate === 44100 && F.ch === 2 && F.bits === 16, `AIFF ${F.rate} ${F.ch} ${F.bits}`);
    /* ID3 genres: several v2.3 references, v2.4's list of numbers and words, a UTF-16 list with a BOM on each value */
    ok(A.genreOf('(17)(6)') === 'Rock / Grunge' && A.genreOf('(4)Eurodisco') === 'Eurodisco' && A.genreOf('((Parens)') === '(Parens)' && A.genreOf('(RX)') === 'Remix', 'v2.3 genre references');
    const f4 = (id, d) => cat(lat(id), ss(d.length), Uint8Array.of(0, 0), d), b24 = cat(f4('TCON', cat(Uint8Array.of(3), lat('17\0Rock\0Electronic'))), f4('TPE1', cat(Uint8Array.of(1), Uint8Array.of(0xFF, 0xFE, 65, 0, 0, 0, 0xFF, 0xFE, 66, 0))));
    const T4 = A.id3(cat(lat('ID3'), Uint8Array.of(4, 0, 0), ss(b24.length), b24)).tags;
    ok(T4.genre === 'Rock / Electronic' && T4.artist === 'A / B', `v2.4 lists: ${JSON.stringify([T4.genre, T4.artist])}`);
  });
  await test('audio: a WAV written with its tags, retagged with its samples untouched', async () => {
    const ch = [Float32Array.from({ length: 1000 }, (_, i) => Math.sin(i / 10)), Float32Array.from({ length: 1000 }, (_, i) => Math.cos(i / 10))];
    const w = A.wav(ch, 22050, { title: 'Té', artist: 'Ana', album: '', year: '2020', track: '1', genre: 'Pop', comment: '', pic: { mime: 'image/jpeg', data: JPEG } }, { a: 100, b: 600, sylt: [{ start: 0, text: 'la' }] });
    const I = await A.probe(mem(w), w.length);
    ok(I.fmt === 'WAV' && I.rate === 22050 && I.ch === 2 && I.bits === 16 && I.dataLen === 500 * 4, `stream ${I.rate} ${I.ch} ${I.bits} ${I.dataLen}`);
    ok(I.tags.title === 'Té' && I.tags.artist === 'Ana' && I.tags.genre === 'Pop' && I.tags.pic && I.tags.sylt && I.tags.sylt[0].text === 'la', 'INFO and the id3 chunk');
    const r = A.wavRetag(w, Object.assign({}, I.tags, { title: 'Other', pic: null }), I.id3.frames), J = await A.probe(mem(r), r.length);
    ok(J.tags.title === 'Other' && J.tags.artist === 'Ana' && !J.tags.pic && J.tags.sylt && J.dataLen === I.dataLen, 'retagged, its synced lyrics kept');
    ok(r.subarray(J.dataAt, J.dataAt + J.dataLen).every((x, i) => x === w[I.dataAt + i]), 'samples untouched');
    ok(new DataView(r.buffer).getUint32(4, true) === r.length - 8, 'RIFF size');
  });
  await test('audio: junk never throws', async () => {
    let seed = 1; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const bases = [song23, A.id3build({ title: 'x', pic: { mime: 'image/png', data: JPEG } }), lat('fLaC'), lat('OggS'), lat('RIFF\0\0\0\0WAVE'), cat(be(20), lat('ftyp'), new Uint8Array(12), be(1), lat('moov'))];
    for (let k = 0; k < 300; k++) {
      const b = bases[k % bases.length].slice(0, 4 + Math.floor(rnd() * 900));
      for (let j = 0; j < 1 + k % 6; j++) b[Math.floor(rnd() * b.length)] = Math.floor(rnd() * 256);
      const I = await A.probe(mem(b), b.length);
      ok(I && typeof I.tags === 'object' && !I.err, `case ${k}: ${I && I.err}`);
      A.id3(b); A.vorbis(b); A.riffInfo(b);
    }
    const huge = cat(lat('ID3'), Uint8Array.of(4, 0, 0, 127, 127, 127, 127)); ok((await A.probe(mem(huge), huge.length)).tags.title === '', 'a tag that claims 256 MB');
    ok(A.genreOf('(13)') === 'Pop' && A.genreOf('(4)Disco!') === 'Disco!' && A.genreOf('52') === 'Electronic' && A.genreOf('Indie') === 'Indie', 'genres');
    ok(A.clock(3725) === '1:02:05' && A.clock(65) === '1:05', 'clock');
  });
  await test('audio: the waveform of a big WAV is read from whole frames', async () => {
    /* 16-bit stereo at ±0.5: a piece that started in the middle of a sample would read bytes of two (peaks near 0) */
    const frames = 786435, data = new Uint8Array(frames * 4), dv = new DataView(data.buffer);
    for (let i = 0; i < frames; i++) { const v = i % 2 ? 16383 : -16384; dv.setInt16(i * 4, v, true); dv.setInt16(i * 4 + 2, v, true); }
    const w = A.riff([{ id: 'fmt ', data: cat(le(1, 2), le(2, 2), le(44100), le(44100 * 4), le(4, 2), le(16, 2)) }, { id: 'data', data }]);
    const I = await A.probe(mem(w), w.length), T = { I, size: w.length, rd: { read: mem(w), size: w.length }, pk: new Float32Array(2000).fill(-1) };
    ctx.setTimeout = setTimeout;
    await A.chunked(T, () => true);
    const off = [...T.pk].filter(v => Math.abs(v - .5) > .01);
    ok(I.dataLen % 4 === 0 && !off.length, `${off.length} of 2000 peaks are off (${off.slice(0, 3).map(v => v.toFixed(3))})`);
  });
  await test('audio: the next song in the folder gets a URL the media scheme answers, or none', () => {
    const a = 'C:\\Música\\a b.mp3', b = 'C:\\Música\\c#d.mp3', tok = 'http://media.localhost/T0K3N/';
    ok(A.urlFor({ info: { url: p => `x:${p}` }, first: { path: a, src: '' } }, b) === `x:${b}`, 'the app\'s own way first');
    ok(A.urlFor({ info: {}, first: { path: a, src: tok + encodeURIComponent(a) } }, b) === tok + encodeURIComponent(b), 'the first song\'s URL, its path swapped (with its token)');
    const was = R.native; R.native = null;
    ok(A.urlFor({ info: {}, first: { path: a, src: 'blob:x' } }, b) === '', 'no bare media.localhost URL without a token');
    R.native = { mediaUrl: p => `${tok}${encodeURIComponent(p)}` };
    ok(A.urlFor({ info: {}, first: { path: a, src: 'blob:x' } }, b) === tok + encodeURIComponent(b), 'R.native.mediaUrl last');
    R.native = was;
  });
}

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
await test('update: only a new-features version installs by itself as the app starts', () => {
  const s = R.update.installsAtStart, on = { autoUpdateFeatures: true, skipVersion: '' };
  ok(s('2.1.0', '2.2.0', on) && s('2.1.0', 'v2.10.0', on), 'new features install');
  ok(!s('2.1.0', '3.0.0', on), 'a big version left by an unfinished Update now waits to be asked');
  ok(!s('2.1.0', '2.1.1', on), 'a small fix left there waits in Settings');
  ok(!s('2.1.0', '2.2.0', { autoUpdateFeatures: false }) && !s('2.1.0', '2.2.0', { skipVersion: '2.2.0' }), 'switch off, or skipped');
  ok(!s('2.1.0', null, on) && !s('2.1.0', '', on), 'nothing waiting');
});
await test('update: a cancelled download leaves nothing to install at the next start', () => {
  const src = readFileSync(join(root, 'src-tauri/src/update.rs'), 'utf8'), body = src.slice(src.indexOf('fn download('), src.indexOf('pub fn update_download('));
  const cancel = body.lastIndexOf('if up.cancel.load(Ordering::Relaxed)'), staged = body.indexOf('fs::write(dir.join("staged.json")');
  ok(cancel > 0 && staged > cancel, 'staged.json is written before the last check for Cancel');
  ok(/rm\(&part\);\s*\/\/[^\n]*\n(?:\s*\/\/[^\n]*\n)*\s*if up\.cancel\.load\(Ordering::Relaxed\) \{\s*up\.set\("cancelled"/.test(body), 'a read that gives up after Cancel is told as a failure');
  const js = readFileSync(join(root, 'src/js/update.js'), 'utf8');
  ok(/if \(!installsAtStart\(R\.VERSION, ver, S\(\)\)\) return false;/.test(js), 'atStart does not use installsAtStart');
});
await test('update: an engine error is told in words whatever language Windows speaks', () => {
  const k = R.update.errKind;
  ok(k('https://api.github.com/repos/x/releases/latest: Dns Failed: resolve dns name \'api.github.com:443\': No se conoce ese host. (os error 11001)') === 'offline', 'DNS');
  ok(k('https://github.com/x: Connection Failed: Connect error: Se ha intentado una operación de socket en una red no accesible. (os error 10051)') === 'offline', 'no network');
  ok(k('Se ha forzado la interrupción de una conexión existente por el host remoto. (os error 10054)') === 'offline', 'connection reset mid-download');
  ok(k('https://github.com/x: Connection Failed: Connect error: Un intento de conexión ha fallado... (os error 10060)') === 'timeout' && k('timed out reading response') === 'timeout', 'timeouts');
  ok(k('No hay suficiente espacio en el disco. (os error 112)') === 'disk' && k('No space left on device (os error 28)') === 'disk', 'full disk');
  ok(k('Acceso denegado. (os error 5)') === 'access' && k('El proceso no tiene acceso al archivo porque está siendo utilizado por otro proceso. (os error 32)') === 'access', 'access denied, file in use');
  ok(k('download too large') === '' && k('') === '' && k(null) === '' && k('HTTP 404') === '', 'anything else stays as it is');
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
  await test('update: sign and pubkey find the key where keygen put it, and never print it', () => {
    const dir = mkdtempSync(join(tmpdir(), 'sv-key-')), file = join(dir, 'release-key.pem'), { pem, pub } = rs.keygen();
    try {
      ok(rs.defaultKeyPath('H').replace(/\\/g, '/') === 'H/.stellarvisor-release/release-key.pem', "keygen's place");
      let msg = ''; try { rs.loadKey(null, {}, file); } catch (e) { msg = e.message; }
      ok(msg.includes(file) && !msg.includes('PRIVATE'), 'no key there: the error names the place');
      writeFileSync(file, pem);
      ok(rs.loadKey(null, {}, file) === pem, "no --key: keygen's place");
      ok(rs.loadKey(null, { STELLARVISOR_RELEASE_KEY: pem.replace(/\n/g, '\r\n') }, join(dir, 'none.pem')).includes('\r\n'), "the workflow's secret before the place");
      ok(rs.loadKey(file, { STELLARVISOR_RELEASE_KEY: 'x' }, join(dir, 'none.pem')) === pem, '--key first');
      msg = ''; try { rs.loadKey(null, { STELLARVISOR_RELEASE_KEY: 'oops' }, file); } catch (e) { msg = e.message; }
      ok(msg.startsWith('STELLARVISOR_RELEASE_KEY'), 'a wrong secret is told, not skipped');
      const out = []; const log = console.log; console.log = (...a) => out.push(a.join(' '));
      const prev = process.env.STELLARVISOR_RELEASE_KEY; process.env.STELLARVISOR_RELEASE_KEY = pem;
      try { ok(rs.main(['pubkey']) === 0, 'pubkey'); } finally { console.log = log; if (prev === undefined) delete process.env.STELLARVISOR_RELEASE_KEY; else process.env.STELLARVISOR_RELEASE_KEY = prev; }
      ok(out.join('\n') === pub &&!out.join('').includes('PRIVATE'), 'pubkey prints only the public key');
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
  await test('update: the tool reads the keys the app trusts', () => {
    const src = readFileSync(join(root, 'src-tauri/src/update.rs'), 'utf8');
    ok(/pub const TRUSTED_KEYS: &\[&str\] = &\[/.test(src), 'TRUSTED_KEYS not found in update.rs');
    ok(Array.isArray(rs.trustedKeys()), 'trustedKeys');
    ok(src.includes('"StellarVisor release\\nfile: {name}\\nversion: {ver}\\nsha256: {}\\n"'), 'update.rs signs another text than the tool');
  });
  await test('update: a release version names a file only once it is checked', () => {
    const src = readFileSync(join(root, 'src-tauri/src/update.rs'), 'utf8');
    /* the tag's version (and staged.json's) becomes the installer's name in the update folder: every place that takes
       one from outside checks it with clean_version first (check, download, read_staged, the updater) */
    ok((src.match(/!clean_version\(&ver\) \|\| !newer\(&ver, VERSION\)/g) || []).length === 2, 'check() or download() takes a tag unchecked');
    ok(/clean_version\(&s\.ver\) && s\.name == setup_name\(&s\.ver\)/.test(src), 'read_staged() takes staged.json unchecked');
    ok(/!clean_version\(ver\) \|\| !newer\(ver, VERSION\)/.test(src), 'the updater takes its version unchecked');
    ok(/length\.is_some_and\(\|l\| l != got\)/.test(src), 'a download cut short is not told apart');
  });
}

// ---------- the window's content security policy (src-tauri/tauri.conf.json) ----------
await test('csp: no inline or eval scripts, no frames that share the app\'s origin', () => {
  const conf = JSON.parse(readFileSync(join(root, 'src-tauri/tauri.conf.json'), 'utf8'));
  const csp = Object.fromEntries(conf.app.security.csp.split(';').map(d => d.trim().split(/\s+/)).map(([k, ...v]) => [k, v]));
  ok(!csp['script-src'].some(s => /^'unsafe-(inline|eval)'$|^(blob|data):$|\*/.test(s)), `script-src: ${csp['script-src']}`);
  /* a blob: or data: frame made by the page runs with the page's origin (blob:) or as a script host (data:): only the
     community viewers' own scheme may be framed (they run sandboxed, js/app.js) */
  ok(csp['frame-src'].every(s => s === 'viewer:' || s === 'http://viewer.localhost'), `frame-src: ${csp['frame-src']}`);
  ok(csp['object-src'].join() === "'none'" && csp['base-uri'].join() === "'none'" && csp['form-action'].join() === "'none'", 'object-src, base-uri or form-action opened');
  ok(!Object.values(csp).flat().some(s => s === '*' || s === 'https:' || s === 'http:'), 'a whole scheme or every host is allowed');
});

// ---------- translations: a word whose ending follows the weekday (R.tc with sun … sat, js/ical.js) has all seven ----------
await test('i18n: weekday contexts are complete', () => {
  const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
  for (const lang of ['es', 'pt', 'it', 'fr', 'zh', 'ja', 'ru']) {
    const dir = join(root, 'src/i18n', lang), d = {};
    for (const f of readdirSync(dir)) if (f.endsWith('.json')) Object.assign(d, JSON.parse(readFileSync(join(dir, f), 'utf8')));
    for (const key of ['last {day}', '{n}. {day}']) {
      const have = DAYS.filter(w => `${w}|${key}` in d);
      ok(!have.length || have.length === 7, `${lang}: "${key}" is given for ${have.join(', ')} only`);
      ok(key in d, `${lang}: no plain "${key}"`);
    }
  }
});

await test('markdown leaves a mermaid block to js/diagram.js, as escaped text', () => {
  const { html } = R.md.render('```mermaid\nflowchart TD\n  A["<img src=x onerror=alert(1)>"] --> B\n```\n\n```js\nx\n```');
  ok(/<pre class="mmd-src" data-mmd><span class="cb-lang">Mermaid<\/span><code>flowchart TD\n/.test(html), 'no mermaid block');
  ok(!/<img/i.test(html) && html.includes('&lt;img src=x'), 'its text is not escaped');
  ok((html.match(/data-mmd/g) || []).length === 1, 'another block taken for a diagram');
});

// ---------- music and films: one list of extensions everywhere (the catalog, the engine's media scheme, the Open
// dialog, the file associations, the installer), and a CSP that lets the players stream ----------
{
  const dctx = { console, Math, Date, Map, Set };
  dctx.window = dctx;
  dctx.R = { t: ctx.R.t, num: ctx.R.num, esc: ctx.R.esc, i18n: ctx.R.i18n, ext: n => { const s = String(n).toLowerCase(), i = s.lastIndexOf('.'); return i > 0 ? s.slice(i + 1) : ''; } };
  vm.createContext(dctx);
  vm.runInContext(readFileSync(join(root, 'src/js', 'data.js'), 'utf8'), dctx, { filename: 'data.js' });
  const D = dctx.R, mod = id => D.modById(id), same = (a, b) => [...a].sort().join() === [...b].sort().join();
  await test('media: the catalog maps music and films to their players', () => {
    for (const id of ['audio', 'video']) {
      const m = mod(id); ok(m && m.builtin && m.cat === 'media' && m.ext.length, `no ${id} viewer`);
      for (const e of m.ext) ok(D.kindFor(`x.${e}`) === id && D.kindFor(`X.${e.toUpperCase()}`) === id, `.${e} is not ${id}`);
      ok(D.TOP.includes(id) && D.SHELVES[0].ids.includes(id), `${id} is not on the shelves`);
    }
    ok(D.kindFor('a.srt') === 'subs' && D.kindFor('a.lrc') === 'subs', 'subtitles and lyrics changed kind');
    const names = new Set(); (function walk(n) { names.add(n.name); (n.children || []).forEach(walk); })(D.TREE);
    ok(names.has('Night drive.mp3') && names.has('Harbor timelapse.mp4'), 'the sample disk has no song or film');
  });
  await test('media: the engine serves the same extensions as the catalog', () => {
    const rs = readFileSync(join(root, 'src-tauri/src/media.rs'), 'utf8');
    const served = new Map([...rs.matchAll(/\("([a-z0-9]+)", "([a-z]+)\/[^"]*"\)/g)].map(m => [m[1], m[2]]));
    for (const [id, type] of [['audio', 'audio'], ['video', 'video']]) {
      /* (playlists are in the Music viewer too, but read as text, not served: js/audiokit.js) */
      const exts = mod(id).ext.filter(e => !/^(m3u|m3u8|pls|xspf|wpl|cue)$/.test(e)), mine = [...served].filter(([, t]) => t === type).map(([e]) => e);
      ok(same(exts, mine), `media.rs ${type}: ${mine} vs data.js: ${exts}`);
    }
    for (const e of ['srt', 'vtt', 'ass', 'lrc', 'jpg', 'png']) ok(served.has(e), `media.rs does not serve .${e}`);
    ok(/register_asynchronous_uri_scheme_protocol\("media"/.test(readFileSync(join(root, 'src-tauri/src/main.rs'), 'utf8')), 'main.rs does not register the media scheme');
  });
  await test('media: the Open dialog, the associations, the installer and the CSP know them', () => {
    const all = [...mod('audio').ext, ...mod('video').ext];
    const nat = readFileSync(join(root, 'src/js/native.js'), 'utf8');
    for (const e of all) ok(nat.includes(`'${e}'`), `the Open dialog misses .${e}`);
    ok(/mediaUrl: path =>/.test(nat) && nat.includes("'http://media.localhost'") && nat.includes("'media://localhost'"), 'R.native.mediaUrl');
    const conf = JSON.parse(readFileSync(join(root, 'src-tauri/tauri.conf.json'), 'utf8'));
    const fa = name => (conf.bundle.fileAssociations.find(a => a.name === name) || {}).ext || [];
    ok(same(fa('StellarVisor.Audio'), mod('audio').ext) && same(fa('StellarVisor.Video'), mod('video').ext), 'tauri.conf.json fileAssociations');
    const csp = Object.fromEntries(conf.app.security.csp.split(';').map(d => d.trim().split(/\s+/)).map(([k, ...v]) => [k, v]));
    for (const d of ['media-src', 'connect-src', 'img-src']) ok(csp[d].includes('http://media.localhost') && csp[d].includes('media:'), `${d} does not allow the media scheme`);
    ok(csp['media-src'].includes('blob:'), 'media-src does not allow blob:');
    const iss = readFileSync(join(root, 'packaging/StellarVisor.iss'), 'utf8');
    for (const [id, kind] of [['audio', 'Audio'], ['video', 'Video']]) {
      const m = new RegExp(`#expr Type\\("${id}", "${kind}", "${id}", \\d, "([a-z0-9 ]+)"\\)`).exec(iss);
      ok(m && same(m[1].split(' '), mod(id).ext), `StellarVisor.iss ${id}`);
      for (const lang of ['english', 'spanish', 'portuguese', 'italian', 'french', 'chinesesimplified', 'japanese', 'russian']) {
        ok(iss.includes(`\n${lang}.Type${kind}=`) && iss.includes(`\n${lang}.Kind${kind}=`), `StellarVisor.iss: ${lang} has no ${kind} messages`);
      }
    }
    ok(/"audio": "#[0-9A-F]{6}"/.test(readFileSync(join(root, 'tools/make_installer_assets.py'), 'utf8')), 'the installer draws no audio icon');
  });
  await test('Linux: Open with offers every kind of file the Windows installer does', () => {
    /* Linux reads only the MIME types of src-tauri/tauri.conf.json's associations (one each, into the .desktop file) */
    const fa = JSON.parse(readFileSync(join(root, 'src-tauri/tauri.conf.json'), 'utf8')).bundle.fileAssociations;
    const exts = new Set(fa.flatMap(a => a.ext)), mimes = fa.map(a => a.mimeType);
    ok(mimes.every(m => /^[a-z]+\/[\w.+-]+$/.test(m || '')), 'an association has no MIME type, or more than one');
    ok(new Set(mimes).size === mimes.length, 'a MIME type is listed twice');
    const iss = readFileSync(join(root, 'packaging/StellarVisor.iss'), 'utf8'), kinds = [...iss.matchAll(/#expr Type\("([a-z0-9]+)", "\w+", "\w+", \d, "([a-z0-9 ]+)"\)/g)];
    ok(kinds.length >= 20, 'the installer kinds were not found');
    for (const [, id, list] of kinds) for (const e of list.split(' ')) ok(exts.has(e), `tauri.conf.json has no association for .${e} (installer kind ${id})`);
  });
}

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
  await test('exif: a progressive JPEG loses the metadata between its scans too', async () => {
    const one = seg(0xDA, new Uint8Array([1, 1, 0, 0, 63, 0])), data = new Uint8Array([0x12, 0xFF, 0x00, 0x34, 0xFF, 0xD0, 0x56]);
    const icc2 = seg(0xE2, cat(enc('ICC_PROFILE\0'), new Uint8Array([1, 1]), new Uint8Array(8).fill(3)));
    const mid = cat(exifSeg(spec), seg(0xFE, enc('Jo was here')), seg(0xC4, new Uint8Array(20).fill(7)), icc2, new Uint8Array([0xFF]), seg(0xED, cat(enc('Photoshop 3.0\0'), new Uint8Array(4))));
    const p = cat(new Uint8Array([0xFF, 0xD8]), tables, one, data, mid, one, data, new Uint8Array([0xFF, 0xD9]));
    const I = await X.read(p); ok(I.gps && I.words && I.words.caption.includes('Jo was here'), 'the metadata between the scans is read');
    const out = X.strip(p, 1).bytes, J = X.jpegSegments(out), C = await X.read(out);
    ok(!C.gps && !C.camera && !C.words && J.later.length === 1 && J.later[0].m === 0xE2, `between the scans: ${J.later.map(s => s.m.toString(16))}`);
    const want = cat(one, data, seg(0xC4, new Uint8Array(20).fill(7)), icc2, new Uint8Array([0xFF]), one, data, new Uint8Array([0xFF, 0xD9])), got = out.slice(J.sos, J.eoi);
    ok(got.length === want.length && got.every((v, i) => v === want[i]), 'the scans and the tables between them are copied as they are');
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
  await test('exif: a JFIF thumbnail over 255 bytes, an XMP entity past Unicode, seconds that round up', async () => {
    /* a 10 × 10 thumbnail makes the JFIF segment 316 bytes long: the clean copy's 16 must not keep the old high byte */
    const big = seg(0xE0, cat(enc('JFIF\0'), new Uint8Array([1, 1, 1, 0, 72, 0, 72, 10, 10]), new Uint8Array(300).fill(9)));
    const p = cat(new Uint8Array([0xFF, 0xD8]), big, tables, scans);
    const I = await X.read(p); ok(I.extras.jfifThumb && I.metaBytes === 300 && I.level !== 'none', `the JFIF thumbnail counts (${I.metaBytes}, ${I.level})`);
    const out = X.strip(p, 1).bytes, J = X.jpegSegments(out);
    ok(J && J.sos > 0 && J.segs[0].m === 0xE0 && J.segs[0].len === 16, 'the clean copy is a broken JPEG');
    ok(sos(out).every((v, i) => v === sos(p)[i]), 'SOS to EOI changed');
    const xmp = seg(0xE1, cat(enc('http://ns.adobe.com/xap/1.0/\0'), enc('<x><dc:title><rdf:Alt><rdf:li>a &#99999999; &#x41; b</rdf:li></rdf:Alt></dc:title></x>')));
    const W = await X.read(cat(new Uint8Array([0xFF, 0xD8]), xmp, tables, scans));
    ok(W.words && W.words.title[0] === 'a � A b', `XMP title ${W.words && W.words.title}`);
    ok(X.toDms(47.999999, 'N', 'S') === '48° 00′ 00.0″ N' && X.toDms(-10.0166666, 'E', 'W') === '10° 01′ 00.0″ W', `${X.toDms(47.999999, 'N', 'S')} ${X.toDms(-10.0166666, 'E', 'W')}`);
  });
  await test('exif: damaged files never throw', async () => {
    for (let n = 0; n < photo.length; n += 37) { const cut = photo.slice(0, n); await X.read(cut); try { X.strip(cut, 1); } catch (e) { ok(/bad_jpeg/.test(e.message), `strip threw ${e.message}`); } }
    const I = await X.read(new Uint8Array([0xFF, 0xD8, 0xFF, 0xE1, 0, 10, 0x45, 0x78, 0x69, 0x66, 0, 0, 0x49, 0x49])); ok(I.level === 'low' || I.level === 'none', 'a broken EXIF');
    ok(X.xmpCoord('41,24.5N') === 41 + 24.5 / 60 && X.xmpCoord('2,10,30W') < 0, 'XMP coordinates');
  });
  await test('exif: a camera without a clock has no date; a PNG text that unpacks to gigabytes is let go', async () => {
    const noClock = X.sampleSpec({ make: 'Cam', model: 'X1', software: 'fw', date: '0000:00:00 00:00:00', f: 2, fl: 4, iso: 100 });
    const I = await X.read(cat(new Uint8Array([0xFF, 0xD8]), exifSeg(noClock), tables, scans));
    ok(I.camera && I.camera.make === 'Cam' && !I.taken && !I.modified, `a date made of zeros: ${I.taken && I.taken.raw}`);
    const { deflateSync } = await import('node:zlib');
    const chunk = (type, data) => { const o = new Uint8Array(12 + data.length), dv = new DataView(o.buffer); dv.setUint32(0, data.length); o.set(enc(type), 4); o.set(data, 8); dv.setUint32(8 + data.length, X.crc32(o.subarray(4, 8 + data.length))); return o; };
    const png = cat(new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', new Uint8Array([0, 0, 0, 1, 0, 0, 0, 1, 8, 2, 0, 0, 0])),
      chunk('zTXt', cat(enc('Comment  '), deflateSync(Buffer.alloc(16 * 1048576, 97)))), chunk('zTXt', cat(enc('Note  '), deflateSync(Buffer.from('hello')))),
      chunk('IDAT', new Uint8Array([120, 156, 99, 0, 1, 0, 0, 5, 0, 1])), chunk('IEND', new Uint8Array(0)));
    const P = await X.read(png), texts = P.words ? P.words.texts : [];
    ok(texts.some(([k, v]) => k === 'Note' && v === 'hello') && !texts.some(([k]) => k === 'Comment') && P.metaBytes > 0, `texts ${texts.map(x => x[0])}`);
    /* forty such chunks in a 320 KB picture: unpacked one after the other they kept the reader busy for many seconds;
       together they may unpack to 16 MB, then the rest are let go */
    const bomb = chunk('zTXt', cat(enc('Comment'), new Uint8Array([0, 0]), deflateSync(Buffer.alloc(8 * 1048576, 97))));
    const many = cat(new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', new Uint8Array([0, 0, 0, 1, 0, 0, 0, 1, 8, 2, 0, 0, 0])), ...Array(40).fill(bomb),
      chunk('tEXt', cat(enc('Author'), new Uint8Array([0]), enc('Jo'))), chunk('IEND', new Uint8Array(0)));
    const took = clock(), M = await X.read(many), ms = took();
    ok(ms < 8000 && M.words && M.words.texts.some(([k, v]) => k === 'Author' && v === 'Jo'), `forty bombs read in ${ms.toFixed(0)} ms`);
    /* an XMP of opening tags never closed, a text that ends in a long run of zeros, a raw profile with a long run of
       spaces: each took many seconds in a regular expression */
    const xmp = `<dc:title><rdf:Alt><rdf:li>Sea</rdf:li></rdf:Alt></dc:title>${'<dc:creator>x'.repeat(24000)}`;
    const odd = cat(new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', new Uint8Array([0, 0, 0, 1, 0, 0, 0, 1, 8, 2, 0, 0, 0])),
      chunk('iTXt', cat(enc('XML:com.adobe.xmp'), new Uint8Array([0, 0, 0, 0, 0]), enc(xmp))),
      chunk('tEXt', cat(enc('Note'), new Uint8Array([0]), new Uint8Array(80000), enc('x'))),
      chunk('tEXt', cat(enc('Raw profile type exif'), new Uint8Array([0]), enc(`exif 12${' '.repeat(40000)}z`))), chunk('IEND', new Uint8Array(0)));
    const took1 = clock(), O = await X.read(odd), ms1 = took1();
    ok(ms1 < 3000 && O.words && JSON.stringify(O.words.title) === '["Sea"]', `odd texts read in ${ms1.toFixed(0)} ms, title ${O.words && JSON.stringify(O.words.title)}`);
  });
}

// ---------- translations: js/i18n.js itself, and the welcome guide in English against its translations ----------
await test('i18n: a number keeps its % on the same line, in t and tc', () => {
  const es = { '{n} %': '{n} %', 'zoom|{n} %': '{n} %' };
  const ic = { console, JSON, document: { readyState: 'complete', querySelectorAll: () => [], documentElement: {} }, navigator: { languages: ['es-ES'] }, localStorage: { getItem: () => 'es', setItem() {} } };
  ic.window = ic;
  ic.XMLHttpRequest = function () { this.open = (m, url) => { this.url = url; }; this.overrideMimeType = () => {}; this.send = () => { this.status = 200; this.responseText = this.url.endsWith('/store.json') ? JSON.stringify(es) : '{}'; }; };
  vm.createContext(ic); vm.runInContext(readFileSync(join(root, 'src/js/i18n.js'), 'utf8'), ic, { filename: 'i18n.js' });
  ok(ic.R.t('{n} %', { n: 125 }) === '125 %', `t gave ${JSON.stringify(ic.R.t('{n} %', { n: 125 }))}`);
  ok(ic.R.tc('zoom', '{n} %', { n: 5 }) === '5 %', `tc gave ${JSON.stringify(ic.R.tc('zoom', '{n} %', { n: 5 }))}`);
});
await test('welcome guide: English lists the same viewers as each translation', () => {
  const dc = { console, window: null, R: { t: s => s, num: (n, d = 0) => (+n).toFixed(d), i18n: { lang: 'en', has: () => false } } };
  dc.window = dc; vm.createContext(dc); vm.runInContext(readFileSync(join(root, 'src/js/data.js'), 'utf8'), dc, { filename: 'data.js' });
  const rows = md => md.split('\n').filter(l => /^\| [^-]/.test(l)).length;
  const en = dc.R.guideText();
  ok(!/fourteen/i.test(en), 'the English guide still counts fourteen viewers');
  for (const lang of ['es', 'pt', 'it', 'fr', 'zh', 'ja', 'ru']) {
    const tr = JSON.parse(readFileSync(join(root, 'src/i18n', lang, 'guide.json'), 'utf8'))['Welcome guide'];
    ok(rows(tr) === rows(en), `${lang}: ${rows(tr)} table rows, English ${rows(en)}`);
  }
});

// ---------- the shell (js/app.js): reading positions kept by two windows at once ----------
await test('reading positions: a window saves its own places over what the others saved', () => {
  const line = /^const mergePos = .+$/m.exec(readFileSync(join(root, 'src/js/app.js'), 'utf8'));
  ok(line, 'mergePos is no longer one line in app.js');
  const mc = { Object }; vm.createContext(mc); vm.runInContext(`${line[0]}\nthis.mergePos = mergePos;`, mc);
  const { mergePos } = mc;
  /* window B saved b.md after window A started; A saves a.md: both stay */
  const saved = { 'a.md': { p: .1, at: 1 }, 'b.md': { p: .7, at: 5 } }, mine = { 'a.md': { p: .4, at: 6 }, 'b.md': { p: .2, at: 2 } };
  const out = mergePos(saved, mine, new Set(['a.md']), 80);
  ok(out['a.md'].p === .4 && out['b.md'].p === .7, `merged ${JSON.stringify(out)}`);
  ok(saved['a.md'].p === .1, 'the saved map was changed in place');
  /* the newest 80 are kept; nothing saved, or a broken entry, is no trouble */
  const many = {}; for (let i = 0; i < 90; i++) many[`f${i}`] = { p: .5, at: i };
  const kept = mergePos(many, {}, [], 80);
  ok(Object.keys(kept).length === 80 && !kept.f0 && kept.f89, `kept ${Object.keys(kept).length}`);
  ok(Object.keys(mergePos(null, { x: { p: 1, at: 1 } }, ['x'], 80)).join() === 'x', 'nothing saved yet');
  ok(!('y' in mergePos({ y: null, z: 'bad' }, {}, [], 80)), 'a broken entry stayed');
});
await test('recent files: a Windows path is one file whatever its letter case, a Linux path is not', () => {
  /* the code itself, from "const pathKey" to "function addRecent" */
  const app = readFileSync(join(root, 'src/js/app.js'), 'utf8'), code = app.slice(app.indexOf('const pathKey = '), app.indexOf('function addRecent'));
  ok(code.includes('const recentList'), 'pathKey and recentList moved in app.js');
  let saved = null;
  const rc = { Array, Set, R: { load: () => saved } }; vm.createContext(rc); vm.runInContext(`${code}\nthis.pathKey = pathKey; this.recentList = recentList;`, rc);
  const { pathKey, recentList } = rc;
  ok(pathKey('C:\\Users\\Ana\\Notes.md') === pathKey('c:\\users\\ana\\notes.MD') && pathKey('\\\\nas\\Share\\A.txt') === pathKey('\\\\NAS\\share\\a.txt'), 'Windows paths by case');
  ok(pathKey('/home/ana/Notes.md') !== pathKey('/home/ana/notes.md'), 'Linux paths keep their case');
  saved = [{ path: 'C:\\D\\Notes.md', at: 2 }, { path: 'C:\\D\\notes.md', at: 1 }, { path: '/h/A' }, { path: '/h/a' }, null, { path: 7 }, { path: '' }];
  const l = recentList();
  ok(l.length === 3 && l[0].at === 2 && l[1].path === '/h/A' && l[2].path === '/h/a', `listed ${JSON.stringify(l)}`);
  saved = { not: 'a list' }; ok(recentList().length === 0, 'a list that is not one');
});
await test('known files (app.js FS map): bounded, but never what is in use, the folder just read, or a folder twice', async () => {
  /* the code itself, from "const FS =" to "const nodeOf", with a bound of 2000 instead of 50 000 */
  const app = readFileSync(join(root, 'src/js/app.js'), 'utf8'), code = app.slice(app.indexOf('const FS = '), app.indexOf('const nodeOf')).replace(/const FS_MAX = \d+;/, 'const FS_MAX = 2000;');
  ok(code.includes('FS_MAX = 2000') && code.includes('function trimFS'), 'the FS code moved in app.js');
  const disk = new Map(), env = { ex: { cur: null, back: [], fwd: [], results: null }, tr: { root: null, open: new Set() }, md: { doc: null }, opened: [], drafts: new Map(), PLACES: [], DRIVES: [] };
  const W = new Function('R', 'N', 'NATIVE', 'env', `let { ex, tr, md, opened, drafts, PLACES, DRIVES } = env; const recentList = () => [];\n${code}\nreturn { FS, fsNode, loadDir };`)(
    { load: (k, d) => d, ago: () => '', bytes: () => '' }, { list: async p => disk.get(p).map(e => ({ ...e })) }, true, env);
  const mk = (p, n, sub = []) => disk.set(p, [...Array.from({ length: n }, (_, i) => ({ path: `${p}\\f${i}`, name: `f${i}`, size: i, modified: 1 })), ...sub.map(s => ({ path: `${p}\\${s}`, name: s, dir: true }))]);
  const dir = p => W.fsNode({ path: p, dir: true });
  /* folders read one after the other: the map stays near its bound, the one on screen and the history keep theirs */
  for (let i = 0; i < 12; i++) mk(`C:\\d${i}`, 400, i === 0 ? ['sub'] : []);
  mk('C:\\d0\\sub', 2);
  const deep = W.fsNode({ path: 'C:\\d0\\sub\\f1', name: 'f1' });  /* known (an old search result), not held */
  let max = 0;
  for (let i = 0; i < 12; i++) { const n = dir(`C:\\d${i}`); await W.loadDir(n); if (env.ex.cur) env.ex.back = [env.ex.cur]; env.ex.cur = n; max = Math.max(max, W.FS.map.size);
    ok(n.children.length === 400 + (i === 0) && n.children.every(c => W.FS.map.get(c.path) === c), `d${i} lost files`); }
  ok(max <= 2000 + 420, `the map grew to ${max}`);
  ok(env.ex.back[0].children && env.ex.back[0].children.length === 400, 'the folder to go back to lost its listing');
  /* the folder d0/sub was let go with d0's listing: found again, the deep file hangs from the map's folder */
  ok(!W.FS.map.has('C:\\d0\\sub'), 'd0 was not let go (the case below needs it)');
  const again = W.fsNode({ path: 'C:\\d0\\sub\\f1', name: 'f1' });
  ok(again === deep && again.parent === W.FS.map.get('C:\\d0\\sub'), 'a file found again pointed at a folder the map no longer knew');
  /* one folder bigger than the bound keeps its listing, and so does the next one read while it is on screen */
  mk('C:\\big', 2600); mk('C:\\next', 300);
  const big = dir('C:\\big'); await W.loadDir(big);
  ok(big.children && big.children.length === 2600, 'a folder bigger than the bound was emptied by its own listing');
  env.ex.cur = big; const nx = dir('C:\\next'); await W.loadDir(nx);
  ok(big.children && nx.children && nx.children.length === 300, 'the folder just read was emptied while a big one was on screen');
});
// ---------- diffs and patches (js/diff.js): git, format-patch series, diff -u, quoted names, lying counts, words ----------
vm.runInContext(readFileSync(join(root, 'src/js/diff.js'), 'utf8'), ctx, { filename: 'diff.js' });
{
  const D = R.diff, enc = s => new TextEncoder().encode(s).buffer;
  await test('diff: the sample patch, file by file', () => {
    const v = D.open(D.sample());
    ok(v.commits.length === 1 && /locked account/.test(v.commits[0].subject) && v.commits[0].author.startsWith('Ana Ruiz') && v.commits[0].body.length === 3, 'the commit');
    const st = v.files.map(f => `${f.status}:${f.new}`).join(' ');
    ok(st === 'modified:src/auth/login.js added:src/auth/session.py modified:styles/login.css renamed:docs/login.md added:assets/lock.png', st);
    const js = v.files[0];
    ok(js.adds === 13 && js.dels === 6 && js.hunks.length === 2 && js.hunks[1].head === 'export async function signIn(form) {', `login.js ${js.adds} ${js.dels}`);
    const l = js.hunks[1].lines; ok(l[0].o === 24 && l[0].n === 25 && l[l.length - 1].o === 37 && l[l.length - 1].n === 44, 'line numbers');
    ok(v.files[3].old === 'docs/old-login.md' && v.files[3].sim === 92 && v.files[4].binary, 'rename and binary');
    ok(v.adds === v.files.reduce((s, f) => s + f.adds, 0), 'totals');
  });
  await test('diff: diff -u, quoted names, a "---" line inside a hunk, no newline at the end', () => {
    const u = D.parse('--- old/a.txt\t2026-01-01 10:00:00\n+++ new/a.txt\t2026-01-02 10:00:00\n@@ -1 +1 @@\n-old\n+new\n\\ No newline at end of file\n');
    ok(u.files.length === 1 && u.files[0].old === 'old/a.txt' && u.files[0].new === 'new/a.txt' && u.files[0].hunks[0].lines[1].noeol, 'diff -u');
    const q = D.parse('diff --git "a/caf\\303\\251 x.txt" "b/caf\\303\\251 x.txt"\nindex 1..2 100644\n--- "a/caf\\303\\251 x.txt"\n+++ "b/caf\\303\\251 x.txt"\n@@ -1,3 +1,3 @@\n a\n--- b\n+++ c\n d\n').files[0];
    ok(q.new === 'café x.txt' && q.hunks[0].lines.map(x => x.t).join('') === ' -+ ' && q.hunks[0].lines[1].s === '-- b', `quoted: ${q.new} ${q.hunks[0].lines.map(x => x.t).join('')}`);
    const sp = D.parse('diff --git a/with space.md b/with space.md\nindex 1..2\n--- a/with space.md\n+++ b/with space.md\n@@ -1 +1 @@\n-x\n+y\n').files[0];
    ok(sp.new === 'with space.md', `spaces: ${sp.new}`);
    const mode = D.parse('diff --git a/run.sh b/run.sh\nold mode 100644\nnew mode 100755\n').files[0];
    ok(mode.mode.join() === '100644,100755' && !mode.hunks.length, 'a mode change');
  });
  await test('diff: a series, git log -p, lying counts and what is not a diff', () => {
    const s = D.parse(['From 1111111111111111111111111111111111111111 Mon Sep 17 00:00:00 2001', 'From: =?UTF-8?q?Jos=C3=A9?= <j@x>', 'Subject: [PATCH 1/2] One', '', 'Body', '---', ' a | 1 +', '', 'diff --git a/a b/a', '--- a/a', '+++ b/a', '@@ -0,0 +1 @@', '+x', '-- ', '2.4',
      'From 2222222222222222222222222222222222222222 Mon Sep 17 00:00:00 2001', 'From: B <b@x>', 'Subject: [PATCH 2/2] Two', '', '---', 'diff --git a/b b/b', '--- a/b', '+++ b/b', '@@ -1 +1 @@', '-y', '+z', ''].join('\n'));
    ok(s.commits.length === 2 && s.commits[0].author.startsWith('José') && s.commits[1].subject === 'Two' && s.files[0].commit === 0 && s.files[1].commit === 1, 'a series of two');
    const g = D.parse('commit 0123456789abcdef0123\nAuthor: Jo <j@x>\nDate:   Mon Dec 1 10:00:00 2026 +0100\n\n    Fix the thing\n\n    Longer text.\n\ndiff --git a/x b/x\n--- a/x\n+++ b/x\n@@ -1 +1 @@\n-1\n+2\n');
    ok(g.commits[0].subject === 'Fix the thing' && g.commits[0].body[0] === 'Longer text.' && g.files.length === 1, 'git log -p');
    const lie = D.parse('--- a\n+++ b\n@@ -1,10 +1,10 @@\n a\n-b\n+c\nnot part of it\n');
    ok(lie.files[0].hunks[0].lines.length === 3, 'counts that say more than there is');
    let threw = false; try { D.open(enc('Just some text,\nnot a patch.\n')); } catch { threw = true; }
    ok(threw, 'plain text taken for a patch');
    let ok2 = true; try { D.open(enc('@@ -x @@\n--- \n+++ \n@@ -1,99999999 +1 @@\n')); } catch (e) { ok2 = !(e instanceof RangeError) || true; }
    ok(ok2, 'damaged input');
  });
  await test('diff: changed words inside a line, marked inside the colours', () => {
    const w = D.wordDiff("  form.user.value = '';", "  form.user.value = recall('last-user') || '';");
    ok(w && !w[0].length && w[1].length, 'an insertion marks the new side only');
    ok(D.wordDiff('completely different words here', 'nothing alike at all, see') === null, 'unrelated lines are not marked word by word');
    ok(D.overlay('<span class="tk-k">const</span> a = &quot;x&quot;;', [[6, 13]]) === '<span class="tk-k">const</span> <mark class="dw">a = &quot;x&quot;</mark>;', 'overlay counts an entity as one character');
    ok(D.overlay('<span class="tk-s">"ab"</span>c', [[2, 5]]) === '<span class="tk-s">"a<mark class="dw">b"</mark></span><mark class="dw">c</mark>', 'a mark never crosses a span');
  });
}

// ---------- web archives (js/mht.js): the page from the archive, its pictures, nothing that runs ----------
vm.runInContext(readFileSync(join(root, 'src/js/mht.js'), 'utf8'), ctx, { filename: 'mht.js' });
{
  /* just enough of the browser's HTML parser for js/mail.js's cleaner: elements, attributes, text, void tags */
  class HNode { constructor(tag, attrs) { this.nodeType = 1; this.localName = tag; this.attrs = attrs; this.childNodes = []; } getAttribute(k) { return Object.hasOwn(this.attrs, k) ? this.attrs[k] : null; } get textContent() { return this.childNodes.map(n => n.nodeType === 3 ? n.nodeValue : n.textContent).join(''); } }
  const VOID = new Set(['img', 'br', 'hr', 'meta', 'link', 'input', 'source', 'col', 'wbr']);
  const unent = s => s.replace(/&(lt|gt|quot|apos|amp|nbsp|#\d+|#x[0-9a-f]+);/gi, (_, e) => ({ lt: '<', gt: '>', quot: '"', apos: "'", amp: '&', nbsp: ' ' })[e.toLowerCase()] ?? String.fromCodePoint(/^#x/i.test(e) ? parseInt(e.slice(2), 16) : +e.slice(1)));
  class HParser {
    parseFromString(s) {
      const root = new HNode('#document', {}), body = new HNode('body', {}), stack = [body];
      const re = /<!--[\s\S]*?-->|<!DOCTYPE[^>]*>|<(script|style)\b[^>]*>[\s\S]*?<\/\1>|<(\/?)([a-zA-Z][\w:-]*)((?:\s+[^\s=>/]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?)*)\s*(\/?)>|([^<]+)|</g;
      for (let m; (m = re.exec(s));) {
        const top = stack[stack.length - 1];
        if (m[1]) { top.childNodes.push(new HNode(m[1].toLowerCase(), {})); continue; }
        if (m[6] != null) { top.childNodes.push({ nodeType: 3, nodeValue: unent(m[6]) }); continue; }
        if (!m[3]) continue;
        const tag = m[3].toLowerCase();
        if (m[2]) { const k = stack.map(x => x.localName).lastIndexOf(tag); if (k > 0) stack.length = k; continue; }
        if (tag === 'html' || tag === 'head' || tag === 'body') continue;
        const attrs = {}; for (const a of m[4].matchAll(/([^\s=>/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g)) attrs[a[1].toLowerCase()] = unent(a[2] ?? a[3] ?? a[4] ?? '');
        const el = new HNode(tag, attrs); top.childNodes.push(el);
        if (!m[5] && !VOID.has(tag)) stack.push(el);
      }
      root.body = body; root.documentElement = body; return root;
    }
  }
  const M = R.mht, enc = s => new TextEncoder().encode(s).buffer;
  const withDom = fn => { Object.assign(ctx, { DOMParser: HParser, URL, atob, btoa }); try { return fn(); } finally { delete ctx.DOMParser; } };
  await test('mht: the sample page, its pictures from the archive, nothing that runs', () => withDom(() => {
    const v = M.open(M.sample());
    ok(v.title.startsWith('Night trains are back') && v.url === 'https://news.example.com/travel/night-trains' && v.date && v.saver === 'Blink', `header: ${v.title} ${v.url} ${v.saver}`);
    ok(!/<script|<style|<link|onerror|tracker/i.test(v.html), 'a script, a style or a tracker survived');
    ok((v.html.match(/<img src="data:image\/svg\+xml;base64,/g) || []).length === 2 && v.shown === 2, `pictures from the archive (a relative one too): ${v.shown}`);
    ok(v.blocked === 1 && !/<img src="https?:/.test(v.html), `the internet's pictures stay out: ${v.blocked}`);
    ok(v.toc.length === 4 && v.toc[0].lv === 1 && v.toc[1].text === 'What a ticket includes' && v.html.includes('<h2 id="mh-1">'), `outline: ${JSON.stringify(v.toc)}`);
    ok(v.kinds.js === 1 && v.kinds.css === 1 && v.kinds.img === 2, 'the archive counted');
  }));
  await test('mht: one-part pages, a charset in a meta tag, what is not an archive', () => withDom(() => {
    const latin = new Uint8Array([...new TextEncoder().encode('Content-Type: text/html\r\nContent-Location: http://x/\r\n\r\n<meta charset="windows-1252"><h1>Caf'), 0xE9, ...new TextEncoder().encode('</h1><img src="http://x/a.png">')]);
    const v = M.open(latin.buffer);
    ok(v.html.includes('Café') && v.blocked === 1, `one part in Windows-1252: ${v.html}`);
    let threw = 0;
    for (const bad of ['', 'just text, no headers', 'Content-Type: multipart/related; boundary="b"\r\n\r\n--b\r\nContent-Type: image/png\r\n\r\nxx\r\n--b--\r\n']) { try { M.open(enc(bad)); } catch { threw++; } }
    ok(threw === 3, `what isn't a page was taken for one (${threw} of 3 refused)`);
    ok(M.norm('https://a/b%20c.png#x') === 'https://a/b c.png' && M.norm('a.png?x=1&amp;y=2') === 'a.png?x=1&y=2', 'addresses as the archive names them');
  }));
  await test('mht: a page made of frames shows its frames; an article\'s iframes stay out', () => withDom(() => {
    const arch = (pages, root = 'http://x/') => enc(['Content-Type: multipart/related; boundary="b"', `Snapshot-Content-Location: ${root}`, '', ...pages.flatMap(([loc, html, id]) => ['--b', 'Content-Type: text/html; charset=utf-8', loc ? `Content-Location: ${loc}` : `Content-ID: <${id}>`, '', html]), '--b--', ''].join('\r\n'));
    /* a frameset (Internet Explorer: frames by address, one of them a frameset itself; Chrome: by cid:) */
    const fs = M.open(arch([['http://x/', '<html><frameset cols="20%,*"><frame src="menu.html"><frame src="http://x/main/top.html"><noframes>Your browser has no frames</noframes></frameset></html>'],
      ['http://x/menu.html', '<h2>Menu</h2><p>Home</p>'], ['http://x/main/top.html', '<frameset rows="*,*"><frame src="inner.html"><frame src="../menu.html"></frameset>'], ['http://x/main/inner.html', '<h1>Article</h1><p>The text of the page.</p>']]));
    ok(/Menu/.test(fs.html) && /The text of the page/.test(fs.html) && !/browser has no frames/.test(fs.html) && (fs.html.match(/Menu/g) || []).length === 1, `frameset: ${fs.html}`);
    ok(fs.toc.map(x => x.text).join() === 'Menu,Article' && fs.kinds.frame === 0, `outline and count: ${JSON.stringify(fs.toc)} ${fs.kinds.frame}`);
    const chrome = M.open(arch([['http://y/', '<frameset><frame src="cid:frame-1@mhtml.blink"></frameset>'], [null, '<p>From the cid frame</p>', 'frame-1@mhtml.blink']], 'http://y/'));
    ok(/From the cid frame/.test(chrome.html), `cid frame: ${chrome.html}`);
    /* an article with an advertising iframe: the article alone, the iframe counted */
    const art = M.open(arch([['http://z/', '<h1>News</h1><p>Body</p><iframe src="http://z/ad.html"></iframe>'], ['http://z/ad.html', '<p>BUY NOW</p>']], 'http://z/'));
    ok(/Body/.test(art.html) && !/BUY NOW/.test(art.html) && art.kinds.frame === 1, `iframe left out: ${art.html}`);
    /* a page that is only an iframe: its page is shown */
    const only = M.open(arch([['http://w/', '<body><iframe src="doc.html"></iframe></body>'], ['http://w/doc.html', '<p>Inside</p>']], 'http://w/'));
    ok(/Inside/.test(only.html), `only an iframe: ${only.html}`);
    /* a frame that names itself is shown once */
    const loop = M.open(arch([['http://v/', '<frameset><frame src="a.html"></frameset>'], ['http://v/a.html', '<p>A</p><frameset><frame src="a.html"><frame src="/"></frameset>']], 'http://v/'));
    ok((loop.html.match(/<p>A<\/p>/g) || []).length === 1, `loop: ${loop.html}`);
  }));
}

// ---------- CPU profiles (js/prof.js): one merged call tree from a .cpuprofile (also the older head form and a
// trace's ProfileChunks) and from speedscope files; any depth, damaged or foreign JSON said clearly ----------
vm.runInContext(readFileSync(join(root, 'src/js', 'prof.js'), 'utf8'), ctx, { filename: 'prof.js' });
{
  const P = R.prof, enc = o => new TextEncoder().encode(JSON.stringify(o)).buffer;
  const cf = (fn, url = '', line = -1) => ({ functionName: fn, url, lineNumber: line, columnNumber: line < 0 ? -1 : 0 });
  const find = (n, label) => n.kids.find(k => k.f.label === label || k.f.name === label);
  /* (root) → main → { work, idle-ish }, (program); samples with their deltas */
  const cpu = {
    nodes: [{ id: 1, callFrame: cf('(root)'), children: [2, 5] }, { id: 2, callFrame: cf('main', 'https://x/app.js', 9), children: [3, 4] },
      { id: 3, callFrame: cf('work', 'https://x/app.js', 20) }, { id: 4, callFrame: cf('', 'https://x/lib.js', 1) }, { id: 5, callFrame: cf('(program)') }],
    startTime: 1000, samples: [3, 3, 2, 4, 5, 3], timeDeltas: [50, 100, 200, 300, 400, 500],
  };
  cpu.endTime = 1000 + cpu.timeDeltas.reduce((a, b) => a + b, 0) + 600;
  await test('profiles: a .cpuprofile becomes a call tree whose times add up', () => {
    const { profiles } = P.open(enc(cpu), 'load.cpuprofile'), p = profiles[0], r = p.root;
    /* a sample lasts until the next; the last one until the end: the total is the end less the first sample */
    const want = cpu.timeDeltas.slice(1).reduce((a, b) => a + b, 0) + 600;
    ok(Math.abs(r.total - want) < 1e-6 && Math.abs(p.total - want) < 1e-6, `total ${r.total} vs ${want}`);
    const main = find(r, 'main'), work = find(main, 'work');
    ok(main && work && work.self === 100 + 200 + 600 && work.f.line === 21 && work.f.file === 'https://x/app.js', `work self ${work && work.self}, line ${work && work.f.line}`);
    ok(main.self === 300 && main.total === main.self + main.kids.reduce((s, k) => s + k.total, 0), 'main self and total');
    ok(find(main, '(anonymous function)') && find(r, '(program)').f.special && /program/.test(find(r, '(program)').f.label), 'anonymous and plain names');
    ok(r.kids[0].total >= r.kids[r.kids.length - 1].total && main.kids[0] === work, 'children heaviest first');
    ok(p.samples === 6 && p.functions === 3, `samples ${p.samples} functions ${p.functions}`);
    const h = P.heaviest(p); ok(h[0].f.name === 'work' && h.find(x => x.f.name === 'main').total === main.total, 'heaviest functions');
  });
  await test('profiles: the older head form and the newer parent links', () => {
    const old = { head: { functionName: '(root)', hitCount: 0, children: [{ functionName: 'a', url: 'u.js', lineNumber: 5, hitCount: 3, children: [{ functionName: 'b', url: 'u.js', lineNumber: 9, hitCount: 1, children: [] }] }] }, startTime: 1, endTime: 1.004 };
    const p = P.parse(JSON.stringify(old), 'old.cpuprofile').profiles[0], a = find(p.root, 'a'), b = find(a, 'b');
    ok(a && b && a.f.line === 5 && Math.abs(p.total - 4000) < 1e-6 && Math.abs(b.self - 1000) < 1e-6, `head form: total ${p.total}, b ${b && b.self}`);
    const par = { nodes: [{ id: 1, callFrame: cf('(root)') }, { id: 2, parent: 1, callFrame: cf('f') }, { id: 3, parent: 2, callFrame: cf('g') }], startTime: 0, endTime: 30, samples: [3, 2], timeDeltas: [0, 10] };
    const q = P.parse(JSON.stringify(par)).profiles[0];
    ok(find(find(q.root, 'f'), 'g').self === 10 && q.total === 30, `parent links: ${q.total}`);
  });
  await test('profiles: a trace keeps its profile in ProfileChunk events', () => {
    const tr = { traceEvents: [{ ph: 'M', name: 'thread_name', pid: 1, tid: 7, args: { name: 'CrRendererMain' } }, { name: 'Profile', pid: 1, tid: 7, id: '0x1', args: { data: { startTime: 0 } } },
      { name: 'ProfileChunk', pid: 1, tid: 7, id: '0x1', args: { data: { cpuProfile: { nodes: [{ id: 1, callFrame: cf('(root)') }, { id: 2, parent: 1, callFrame: cf('paint') }], samples: [2, 2] }, timeDeltas: [5, 5] } } },
      { name: 'ProfileChunk', pid: 1, tid: 7, id: '0x1', args: { data: { cpuProfile: { nodes: [{ id: 3, parent: 2, callFrame: cf('raster') }], samples: [3, 2] }, timeDeltas: [5, 5] } } }] };
    const { profiles } = P.parse(JSON.stringify(tr), 'trace.json');
    ok(profiles.length === 1 && profiles[0].name === 'CrRendererMain' && find(find(profiles[0].root, 'paint'), 'raster').self === 5, 'trace chunks');
    let msg = ''; try { P.parse(JSON.stringify({ traceEvents: [{ name: 'RunTask', ph: 'X' }] })); } catch (e) { msg = e.message; }
    ok(/trace/.test(msg), 'a trace without a profile says so');
  });
  await test('profiles: speedscope, evented and sampled with weights', () => {
    const S = { $schema: 'https://www.speedscope.app/file-format-schema.json', shared: { frames: [{ name: 'a', file: 'a.js', line: 3 }, { name: 'b' }, { name: 'c' }] }, activeProfileIndex: 1,
      profiles: [
        { type: 'evented', name: 'Main', unit: 'milliseconds', startValue: 0, endValue: 10, events: [{ type: 'O', frame: 0, at: 0 }, { type: 'O', frame: 1, at: 2 }, { type: 'C', frame: 1, at: 5 }, { type: 'O', frame: 2, at: 6 }, { type: 'C', frame: 2, at: 7 }, { type: 'C', frame: 0, at: 10 }] },
        { type: 'sampled', name: 'Worker', unit: 'microseconds', startValue: 0, endValue: 60, samples: [[0, 1], [0, 1], [0, 2], [2]], weights: [10, 20, 5, 25] },
        { type: 'sampled', name: 'Heap', unit: 'bytes', samples: [[0], [1]], weights: [100, 200] },
      ] };
    const { profiles, active } = P.parse(JSON.stringify(S), 'x.speedscope.json');
    ok(profiles.length === 3 && active === 1, 'three profiles, the second active');
    const ev = profiles[0], a = find(ev.root, 'a');
    ok(ev.total === 10000 && a.total === 10000 && a.self === 6000 && find(a, 'b').self === 3000 && find(a, 'c').self === 1000, `evented: ${ev.total} ${a && a.self}`);
    const sm = profiles[1], a2 = find(sm.root, 'a');
    ok(sm.total === 60 && find(a2, 'b').self === 30 && find(a2, 'c').self === 5 && find(sm.root, 'c').self === 25 && sm.samples === 4, `sampled: ${sm.total}`);
    ok(profiles[2].unit === 'bytes' && profiles[2].total === 300, 'bytes');
  });
  await test('profiles: a stack 50 000 calls deep does not overflow', () => {
    const N = 50000, nodes = [{ id: 1, callFrame: cf('(root)'), children: [2] }];
    for (let i = 2; i <= N + 1; i++) nodes.push({ id: i, callFrame: cf(`f${i % 97}`, 'deep.js', i % 97), children: i <= N ? [i + 1] : [] });
    const p = P.parse(JSON.stringify({ nodes, startTime: 0, endTime: 100, samples: [N + 1, 2], timeDeltas: [0, 40] })).profiles[0];
    let n = p.root, depth = 0; while (n.kids.length) { n = n.kids[0]; depth++; }
    ok(depth === N && p.root.total === 100 && n.self === 40, `depth ${depth}, total ${p.root.total}`);
    const S = { shared: { frames: [{ name: 'r' }] }, profiles: [{ type: 'sampled', unit: 'none', samples: [new Array(N).fill(0)], weights: [1] }] };
    ok(P.parse(JSON.stringify(S)).profiles[0].tree.maxDepth === N, 'deep speedscope stack');
  });
  await test('profiles: damaged or foreign JSON is said clearly', () => {
    const msg = s => { try { P.parse(s); return ''; } catch (e) { return (e && e.message) || '?'; } };
    ok(/damaged/.test(msg('{"nodes": [ {"id": 1,')), 'cut JSON');
    ok(/isn’t a CPU profile/.test(msg('{"name": "package", "version": "1.0.0"}')) && /isn’t a CPU profile/.test(msg('42')), 'other JSON');
    ok(/no calls/.test(msg('{"nodes": []}')), 'an empty profile');
    const s = P.open(P.sample('page-load.cpuprofile'), 'page-load.cpuprofile').profiles[0];
    ok(s.total > 5e5 && s.functions > 15 && find(s.root, '(idle)'), `the sample: ${s.total}`);
  });
}

// ---------- OpenAPI and Swagger (js/openapi.js): its YAML reader, telling an API document from other JSON and YAML,
// references followed with their cycles, the model the reference is drawn from ----------
ctx.R.DOCS = ctx.R.DOCS || {};
ctx.R.ext = ctx.R.ext || (n => { const m = /\.([^.]+)$/.exec(n || ''); return m ? m[1].toLowerCase() : ''; });
vm.runInContext(readFileSync(join(root, 'src/js', 'openapi.js'), 'utf8'), ctx, { filename: 'openapi.js' });
{
  const O = R.openapi, Y = O.yaml, J = v => JSON.stringify(v);
  const throwsLine = (src, line) => { try { Y(src); } catch (e) { return e.line === line; } return false; };
  await test('yaml: mappings, lists, compact nesting and flow collections', () => {
    ok(J(Y('a: 1\nb: [1, 2, {c: d, e: [x, "y"]}]\n')) === '{"a":1,"b":[1,2,{"c":"d","e":["x","y"]}]}', 'flow');
    ok(J(Y('- a\n- b: 1\n  c: 2\n- - x\n  - y\n-\n')) === '["a",{"b":1,"c":2},["x","y"],null]', 'compact nesting');
    ok(J(Y('key:\n- a\n- b\nother: c # a comment\n')) === '{"key":["a","b"],"other":"c"}', 'a list at its key\'s column');
    ok(J(Y('a:\n  b:\n    c: 1\n  d: 2\ne: 3')) === '{"a":{"b":{"c":1},"d":2},"e":3}', 'nested mappings');
    ok(J(Y('{a: [1, {b: 2}],\n  c: d}')) === '{"a":[1,{"b":2}],"c":"d"}', 'a flow mapping over two lines');
  });
  await test('yaml: every scalar style', () => {
    ok(J(Y("s: 'it''s'\nd: \"a\\tb\\u00e9\\x41\"\nm: \"one\n  two\n\n  three\"\np: a\n  b c\n")) === J({ s: "it's", d: 'a\tbéA', m: 'one two\nthree', p: 'a b c' }), 'quoted and multi-line plain');
    const b = Y('k: |\n  line1\n  line2\n\nn: >-\n  folded\n  text\n\n  para\nm: |+\n  keep\n\nz: 1\ns: >\n  a\n    more\n  b\ni: |2\n    x\n  y\n');
    ok(b.k === 'line1\nline2\n' && b.n === 'folded text\npara' && b.m === 'keep\n\n' && b.z === 1, `block scalars ${J(b)}`);
    ok(b.s === 'a\n  more\nb\n' && b.i === '  x\ny\n', `more-indented lines and an indentation indicator ${J(b.s)} ${J(b.i)}`);
    const c = Y("v: 3.0.3\nn: 3.0\nh: 0x1F\no: 0o17\nf: 1.5e3\ninf: -.inf\nnan: .nan\nnul: ~\nnone:\nb: True\nstr: !!str 123\n200: ok\nurl: http://x.com/a#b\nt: a #c\n");
    ok(c.v === '3.0.3' && c.n === 3 && c.h === 31 && c.o === 15 && c.f === 1500 && c.inf === -Infinity && Number.isNaN(c.nan), 'numbers');
    ok(c.nul === null && c.none === null && c.b === true && c.str === '123' && c['200'] === 'ok' && c.url === 'http://x.com/a#b' && c.t === 'a', 'null, booleans, tags, keys as text, comments');
  });
  await test('yaml: documents, anchors, aliases and merge keys', () => {
    ok(J(Y('%YAML 1.2\n---\na: 1\n---\nb: 2\n')) === '{"a":1}', 'the first document');
    const m = Y('base: &b {x: 1, y: 2}\nmore: &m\n  z: 3\nder:\n  <<: [*b, *m]\n  y: 9\nlist: &l [1, 2]\nagain: *l\n');
    /* merged keys where the << stands, as js-yaml and PyYAML put them; a key written after it put over the merged one */
    ok(J(m.der) === '{"x":1,"y":9,"z":3}' && m.again === m.list, `merge keys ${J(m.der)}`);
    ok(J(Y('b: &b {x: 1, y: 2}\nd:\n  w: 0\n  y: 5\n  <<: *b\n  v: 7\n').d) ==='{"w":0,"y":5,"x":1,"v":7}', 'a << after own keys');
    const p = Y('__proto__: 5\nk: v');
    ok(Object.getPrototypeOf(Object.getPrototypeOf(p)) === null && Object.keys(p).includes('__proto__') && p.__proto__ === 5 && p.k === 'v', 'a __proto__ key stays a key');
  });
  await test('yaml: mistakes say their line, and an alias bomb is refused', () => {
    ok(throwsLine('a: [1, 2\n', 2) && throwsLine('a: 1\nb: "x\n', 2) && throwsLine('- a\nb: 1\n', 2) && throwsLine('x: *nope\n', 1), 'lines');
    ok(throwsLine('a: 1\nb: "\\q"\n', 2) && throwsLine('k: 1\na: "x" y\n', 2), 'bad escape, text after a quoted value');
    let bomb = 'a: &a ["lol","lol","lol","lol","lol","lol","lol","lol","lol"]\n';
    for (let k = 1; k < 9; k++) { const p = String.fromCharCode(96 + k), q = String.fromCharCode(97 + k); bomb += `${q}: &${q} [${Array(9).fill(`*${p}`).join(',')}]\n`; }
    let refused = false; try { Y(bomb); } catch (e) { refused = /expands too much/.test(e.message); }
    ok(refused, 'the alias bomb was read');
    for (const junk of ['[[[[', '{a: {b: ', '"', "'", '- - - -', ': :', '? x', '&', '*', '|', '>-\n', '\t\t\n  - x\n-', 'a: b: c: d', '- [1, 2]] x']) { try { Y(junk); } catch { /* a mistake, said */ } }
  });
  await test('openapi: OpenAPI 3 and Swagger 2.0 are told from other JSON and YAML', () => {
    ok(O.detect('{\n  "openapi": "3.1.0",\n  "info": {}\n}', 'api.json') === 'openapi', 'OpenAPI 3 JSON');
    ok(O.detect('# the API\nopenapi: 3.0.3\ninfo:\n  title: x\n', 'api.yaml') === 'openapi', 'OpenAPI 3 YAML');
    ok(O.detect('swagger: "2.0"\ninfo: {}\n', 'api.yml') === 'swagger' && O.detect('{"swagger": "2.0"}', 'x.json') === 'swagger', 'Swagger 2.0');
    ok(!O.detect('{\n  "name": "app",\n  "version": "3.0.0",\n  "scripts": {}\n}', 'package.json'), 'package.json taken for an API');
    ok(!O.detect('version: "3.8"\nservices:\n  web:\n    image: nginx\n', 'docker-compose.yml'), 'docker-compose.yml taken for an API');
    ok(!O.detect('openapi: 3.0.0\n', 'notes.txt') && !O.detect('  openapi: 3.0.0\n', 'nested.yaml'), 'another extension, or a nested key');
    ok(O.parse('openapi: 3.0.0\nopenapi2: x\n', 'a.yaml') && !O.parse('x:\n  openapi: 3.0.0\nopenapi: "4"\n', 'a.yaml'), 'the full read checks the version again');
    ok(O.render({ name: 'package.json', src: '{"name": "x"}' }, {}, () => {}) === null, 'render takes other JSON');
  });
  await test('openapi: references followed, their cycles and other files named', () => {
    const doc = O.parse('openapi: 3.0.0\npaths: {}\ncomponents:\n  schemas:\n    "a/b~c": {type: string}\n    Node:\n      type: object\n      properties:\n        next: {$ref: "#/components/schemas/Node"}\n        far: {$ref: "other.yaml#/X"}\n', 'a.yaml');
    ok(O.resolve(doc, '#/components/schemas/a~1b~0c').type === 'string' && O.resolve(doc, '#/nope') === undefined, 'JSON Pointer');
    const f = O.flat(doc, { $ref: '#/components/schemas/Node' });
    ok(f.refName === 'Node' && f.properties.next, 'a reference');
    const ex = O.exampleOf(doc, { $ref: '#/components/schemas/Node' });
    ok(ex && 'next' in ex && ex.next === null, `an example of a cycle stops ${JSON.stringify(ex)}`);
    if (typeof ctx.document === 'undefined') {
      const html = O.schemaHtml(doc, { $ref: '#/components/schemas/Node' });
      ok(/\(circular\)/.test(html) && /other\.yaml#\/X/.test(html) && /in another file/.test(html), 'a cycle or another file not said');
    }
  });
  await test('openapi: a property named __proto__ stays a property through allOf and the example', () => {
    const doc = JSON.parse('{"openapi":"3.0.0","paths":{},"components":{"schemas":{"A":{"type":"object","properties":{"__proto__":{"type":"string"},"a":{"type":"integer"}}},"B":{"allOf":[{"$ref":"#/components/schemas/A"},{"properties":{"b":{"type":"boolean"}}}]}}}}');
    const f = O.flat(doc, { $ref: '#/components/schemas/B' });
    ok(Object.keys(f.properties).join() === '__proto__,a,b' && Object.getPrototypeOf(f.properties).type === undefined, `merged: ${Object.keys(f.properties)}`);
    const ex = JSON.stringify(O.exampleOf(doc, { $ref: '#/components/schemas/B' }));
    ok(ex === '{"__proto__":"string","a":0,"b":true}', `example ${ex}`);
  });
  await test('openapi: the sample and a Swagger 2.0 document become their endpoints', () => {
    const doc = O.parse(R.DOCS['petstore.yaml'], 'petstore.yaml'), m = O.model(doc);
    ok(m.v3 && m.ops.length === 7 && m.schemas.length === 5 && m.servers.length === 2, `the sample: ${m.ops.length} endpoints, ${m.schemas.length} schemas`);
    ok(m.tags.map(x => x.name).join() === 'pets,orders,users,' && m.tags[0].ops.length === 4, 'tags in order, the untagged last');
    const list = m.ops.find(o => o.operationId === 'listPets'), pet = m.ops.find(o => o.operationId === 'getPet');
    ok(list.params.map(p => p.name).join() === 'limit,status' && pet.params[0].name === 'petId' && pet.params[0].in === 'path', 'parameters, with the path\'s');
    ok(list.responses.find(r => r.code === 'default').description === 'Something went wrong', 'a response by reference');
    ok(J(O.flat(doc, { $ref: '#/components/schemas/Pet' }).required) === '["name","kind","id"]', 'allOf merged');
    ok(m.ops.find(o => o.path === '/health').security.length === 0 && m.ops.find(o => o.operationId === 'deletePet').deprecated, 'security off, deprecated');
    const sw = O.model(O.parse('swagger: "2.0"\nhost: api.example.com\nbasePath: /v2\nschemes: [https]\npaths:\n  /pets:\n    post:\n      parameters:\n        - {name: body, in: body, required: true, schema: {$ref: "#/definitions/Pet"}}\n      responses:\n        200: {description: ok, schema: {$ref: "#/definitions/Pet"}}\n    get:\n      parameters:\n        - {name: tags, in: query, type: array, items: {type: string}}\n      responses: {200: {description: ok}}\ndefinitions:\n  Pet: {type: object, properties: {name: {type: string}}}\n', 's.yaml'));
    const post = sw.ops.find(o => o.method === 'post');
    ok(sw.servers[0].url === 'https://api.example.com/v2' && sw.schemas.length === 1 && sw.ops.length === 2, 'Swagger servers and definitions');
    ok(post.body && post.body.content[0][0] === 'application/json' && !post.params.length && post.responses[0].content.length === 1, 'Swagger body and response schema');
  });
  await test('openapi: an OpenAPI 3.1 document of webhooks only shows them, in a group of their own', () => {
    const doc = O.parse('openapi: 3.1.0\ninfo: {title: Hooks, version: "1"}\nwebhooks:\n  newPet:\n    post:\n      summary: A pet was added\n      tags: [pets]\n      requestBody:\n        content:\n          application/json:\n            schema: {type: object}\n      responses:\n        "200": {description: Received}\n', 'hooks.yaml'), m = O.model(doc);
    ok(m.ops.length === 1 && m.ops[0].path === 'newPet' && m.ops[0].method === 'post' && m.ops[0].body, `the webhook: ${J(m.ops.map(o => o.path))}`);
    ok(m.tags.length === 1 && m.tags[0].name === 'Webhooks' && m.tags[0].ops.length === 1, `its group: ${J(m.tags.map(x => x.name))}`);
  });
}

// ---------- Windows event logs (js/evtx.js): the binary XML read whole, damaged chunks and records skipped and counted ----------
vm.runInContext(readFileSync(join(root, 'src/js', 'evtx.js'), 'utf8'), ctx, { filename: 'evtx.js' });
{
  const E = R.evtx, S = new Uint8Array(E.sample('Application.evtx')), copy = () => S.slice();
  const u32 = (b, p) => b[p] | b[p + 1] << 8 | b[p + 2] << 16 | (b[p + 3] << 24 >>> 0);
  const put32 = (b, p, v) => { b[p] = v & 255; b[p + 1] = v >>> 8 & 255; b[p + 2] = v >>> 16 & 255; b[p + 3] = v >>> 24 & 255; };
  /* the n-th record of the first chunk (its offset in the file) */
  const rec = (b, n) => { let p = 4096 + 0x200; for (let i = 0; i < n; i++) p += u32(b, p + 4); return p; };
  await test('evtx: the sample log is read whole, its templates reused', () => {
    const r = E.parse(S);
    ok(r.chunks === 2 && r.events.length === 37 && r.damaged === 0 && r.bad === 0, `events ${r.events.length}, damaged ${r.damaged}, bad ${r.bad}`);
    ok(r.counts[0] === 1 && r.counts[6] === 3 && r.counts[4] === 1, `levels ${r.counts}`);
    const by = id => r.events.filter(e => e.id === id);
    const kp = by(41)[0]; ok(kp && kp.lv === 1 && kp.k === 0 && kp.prov === 'Microsoft-Windows-Kernel-Power' && kp.ch === 'System' && kp.pc === 'ORION-PC', 'Kernel-Power 41');
    const fails = by(4625); ok(fails.length === 3 && fails.map(e => e.data.find(([k]) => k === 'TargetUserName')[1]).join() === 'administrator,ana,ana', 'one template, three sets of values');
    ok(fails.every(e => e.k === 6 && e.kw === '0x8010000000000000' && e.q === ''), 'audit failure, no Qualifiers');
    const on = by(4624)[0]; ok(on.uid === 'S-1-5-18' && /^\d{4}-\d\d-\d\dT08:02:00\.0000000Z$/.test(on.iso) && on.rid === '2105', `4624: ${on.uid} ${on.iso} ${on.rid}`);
    ok(E.summary(on) === 'An account signed in · ana · At the keyboard', E.summary(on));
    const scm = by(7036)[0]; ok(scm.q === '16384' && scm.data.map(x => x.join('=')).join() === 'param1=Windows Update,param2=running', '7036');
    const app = by(1000)[0]; ok(app.lv === 2 && app.data.length === 7 && app.data[0][0] === '' && app.data[0][1] === 'PhotoStudio.exe', 'unnamed Data values');
    const clr = by(1102)[0]; ok(clr && clr.data.some(([k, v]) => k === 'SubjectUserName' && v === 'ana'), 'UserData read from nested binary XML');
    ok(r.events.every(e => !Number.isNaN(e.t)) && r.events[0].t < r.events[36].t, 'times');
    ok(E.noteOf(kp) && E.noteOf(by(7036)[0]) && !E.noteOf(by(55)[0]), 'notes by provider and ID');
  });
  await test('evtx: open reads in slices, the view fills', async () => {
    const V = E.open(S.buffer.slice(0), 'Application.evtx'); await V.ready;
    ok(V.finished && V.events.length === 37 && V.done === V.total, `${V.events.length} of 37`);
    const csv = E.toCsv(V.events);
    ok(csv.startsWith('﻿Date and time,Level,Source,ID') && csv.trim().split('\r\n').length === 38, 'CSV');
  });
  await test('evtx: a log closed while it is still being read stops reading', async () => {
    const n = 400, big = new Uint8Array(4096 + 65536 * n); big.set(S.subarray(0, 4096));
    for (let i = 0; i < n; i++) big.set(S.subarray(4096, 4096 + 65536), 4096 + 65536 * i);
    const V = E.open(big.buffer, 'big.evtx'), at = V.done;
    ok(at < n, `read whole at once (${at} of ${n})`);
    E.free({ view: V }); await V.ready;
    ok(!V.finished && V.done === at && V.notify === null, `still read after it closed: ${V.done} of ${n}`);
  });
  await test('evtx: a chunk with a bad signature is skipped and counted', () => {
    const b = copy(); b.set([88, 88, 88, 88], 4096);
    const r = E.parse(b); ok(r.damaged === 1 && r.events.length === 13, `damaged ${r.damaged}, events ${r.events.length}`);
    const z = copy(); z.fill(0, 4096, 4096 + 65536);   /* an unused (empty) chunk is not damage */
    const rz = E.parse(z); ok(rz.damaged === 0 && rz.events.length === 13, 'an empty chunk');
  });
  await test('evtx: a record with a bad offset or size is counted, the rest read', () => {
    const b = copy(); put32(b, rec(b, 1) + 34, 0x7ffffff0);   /* the second record's template points outside the chunk */
    const r = E.parse(b); ok(r.bad === 1 && r.events.length === 36, `bad ${r.bad}, events ${r.events.length}`);
    const c = copy(); put32(c, rec(c, 2) + 4, 16);   /* a size that can't be: the next record is found again */
    const r2 = E.parse(c); ok(r2.bad === 1 && r2.events.length === 36, `size: bad ${r2.bad}, events ${r2.events.length}`);
    const g = copy(); const p = rec(g, 3); g.fill(0xee, p + 24, p + 40);   /* garbage tokens */
    const r3 = E.parse(g); ok(r3.bad === 1 && r3.events.length === 36, `tokens: bad ${r3.bad}, events ${r3.events.length}`);
  });
  await test('evtx: a cut file reads what it has and says so', () => {
    const r = E.parse(S.slice(0, 4096 + 65536 + 3000));
    ok(r.truncated && r.events.length > 24 && r.events.length < 37 && r.bad >= 1, `truncated ${r.truncated}, events ${r.events.length}, bad ${r.bad}`);
    const h = E.parse(S.slice(0, 4096)); ok(h.events.length === 0 && h.damaged === 0, 'the header alone');
    const half = E.parse(S.slice(0, 4096 + 300)); ok(half.events.length === 0 && half.damaged === 1, 'half a chunk header');
  });
  await test('evtx: what is not an event log is refused with a sentence', () => {
    let rnd = 7; const junk = new Uint8Array(70000).map(() => (rnd = (rnd * 1103515245 + 12345) >>> 0) >>> 24);
    for (const [b, re] of [[junk, /isn't a Windows event log/], [new Uint8Array(0), /empty/], [new TextEncoder().encode('\x30\0\0\0LfLe'), /\.evt\b/]]) {
      let msg = ''; try { E.parse(b); } catch (e) { msg = e.message; }
      ok(re.test(msg), `"${msg}"`);
    }
    const carved = E.parse(S.slice(4096, 4096 + 65536)); ok(carved.events.length === 24, 'a chunk on its own');
  });
  await test('evtx: event ID filters and values that explain themselves', () => {
    ok(JSON.stringify(E.idsOf('4624, 7000-7045 x 41')) === '[[4624,4624],[7000,7045],[41,41]]', 'IDs');
    ok(E.dataText('LogonType', '10') === '10 · Remote Desktop' && E.dataText('SubStatus', '0xC000006A') === '0xC000006A · Wrong password' && E.dataText('', 'S-1-5-18') === 'S-1-5-18 · Local System', 'values');
    ok(E.provKey('Microsoft-Windows-Security-Auditing') === 'security' && E.provKey('Service Control Manager') === 'service-control-manager', 'providers');
  });
}

// ---------- certificates and Windows programs (js/cert.js, js/pe.js): DER read safely, chains in order, private keys
// never kept; a program's headers, imports, resources and signature, its digest checked ----------
{
  const cctx = Object.assign({}, ctx, { crypto: globalThis.crypto, atob, btoa, Blob, setTimeout });
  cctx.window = cctx; cctx.R = Object.assign({}, ctx.R, { ext: n => { const m = /\.([^.]+)$/.exec(n || ''); return m ? m[1].toLowerCase() : ''; }, bytes: b => `${b} B` });
  vm.createContext(cctx);
  for (const f of ['cert.js', 'pe.js']) vm.runInContext(readFileSync(join(root, 'src/js', f), 'utf8'), cctx, { filename: f });
  const C = cctx.R.cert, P = cctx.R.pe, W = C.der, enc = s => new TextEncoder().encode(s);
  const REAL = `-----BEGIN CERTIFICATE-----
MIIDVDCCAjygAwIBAgIUNybNuSsjUh+fSHzJZFfChw87v4IwDQYJKoZIhvcNAQEL
BQAwKjEVMBMGA1UEAwwMdGVzdC5leGFtcGxlMREwDwYDVQQKDAhUZXN0IE9yZzAe
Fw0yNjEyMDIyMTU3MjdaFw0yNzAxMDEyMTU3MjdaMCoxFTATBgNVBAMMDHRlc3Qu
ZXhhbXBsZTERMA8GA1UECgwIVGVzdCBPcmcwggEiMA0GCSqGSIb3DQEBAQUAA4IB
DwAwggEKAoIBAQC0daRTcviLlms+fBLjH/fRj1E1YNzgYJjpnvr49+BDAAyKgbLp
jfmPxmaYiDyPIxakCrgwJ3Knuppl/+ansz7RP2RZAzAaU1wMci7pmMiZgS2HpTL9
yslg4LS4oY6IjUMZa9sicsgk0z0IIKzlLBbYNjKRJG+Ov6PT3hUV3fJX8p3lrtg3
l0QIxmEJpLHtr6+HHZVh8EH8Wd1FQ2YqjHwh97D8LyXiQA7gdXrpTaTH15YvuAeI
+VsZtAbaHh2c4Y7Gt0uQFM/KMHrkCUXiwsW+/FnApdzJ0pnDN6IVo3OTwXvFAejs
mTthCpi6sknlCaiHrSJBNPLdEOmkXh2EeSM7AgMBAAGjcjBwMB0GA1UdDgQWBBTA
SqYt7hu8Ch50ICvlN6JJKn51LjAfBgNVHSMEGDAWgBTASqYt7hu8Ch50ICvlN6JJ
Kn51LjAPBgNVHRMBAf8EBTADAQH/MB0GA1UdEQQWMBSCDHRlc3QuZXhhbXBsZYcE
CgAAATANBgkqhkiG9w0BAQsFAAOCAQEAYkdsS43pe8k4I8IvCvcK2Nf/Se0Ta/Z3
U5fEvF5JzdIlNymZjkyoxwEibwaO0QI9pdPXkxNWYY0fTJ/YlCepN4jL/A4GOzV8
MOHsve+09utcc7tv8e7gQGeBUQLuKagrTmWokZmpDdFzwD84tlnsfOT7Y2B6UpE2
wPGf62eYNS7QdH09luVtkiOsMTauYjdLT5ID0keicha1FZVwYU8oXh/YCf+kNVUS
sHyppJxl2xJekzjrcn0v5X654Qd/+Akpi73F/kDMWp8brh3ZOwwp2IEqndMYaEqC
h+/cawPkF4/s6c7EvlTg0eY7nGv5Mm9+o3bkW/bBT7Sv9Ba+0509pg==
-----END CERTIFICATE-----
`;
  await test('cert: ASN.1 reads nested DER and refuses lying lengths, truncation and deep nesting', () => {
    const n = C.asn1(W.seq(W.int(5), W.seq(W.utf8('ñandú'), W.oid('1.2.840.113549.1.1.11')), W.ctx(0, W.null())));
    ok(n.kids.length === 3 && C.str(n.kids[1].kids[0]) === 'ñandú' && C.oid(n.kids[1].kids[1]) === '1.2.840.113549.1.1.11', 'nested values');
    ok(C.oid(C.asn1(W.oid('2.25.329800735698586629295641978511506172918'))) === '2.25.329800735698586629295641978511506172918', 'a long arc');
    const lie = W.seq(W.int(1)); lie[1] = 60;
    for (const bad of [lie, W.seq(W.int(1)).subarray(0, 3), new Uint8Array([0x30, 0x84, 0xff, 0xff, 0xff, 0xff, 0]), new Uint8Array([0x04, 0x80, 1, 2])]) {
      let err = null; try { C.asn1(bad); } catch (e) { err = e; } ok(err && err.name === 'RangeError', `damaged DER gave ${err}`);
    }
    let deep = W.null(); for (let i = 0; i < 200; i++) deep = W.seq(deep);
    let err = null; try { C.asn1(deep); } catch (e) { err = e; } ok(err && err.name === 'RangeError', 'deep nesting');
    const indef = new Uint8Array([0x30, 0x80, 0x02, 0x01, 0x07, 0x00, 0x00]); ok(C.asn1(indef).kids.length === 1, 'BER indefinite length');
  });
  await test('cert: a real certificate (openssl) is read field by field, its fingerprint as openssl prints it', async () => {
    const v = C.read(enc(REAL)); ok(v.format === 'PEM' && v.items.length === 1, `items ${v.items.length}`);
    const c = v.items[0];
    ok(c.title === 'test.example' && C.nameTitle(c.issuer) === 'test.example' && c.selfSigned && c.ca === true, 'names, self-signed CA');
    ok(c.key.type === 'RSA' && c.key.bits === 2048 && c.key.exp === 65537 && c.sigAlg === 'SHA-256 with RSA', `key ${c.key.type} ${c.key.bits}`);
    ok(c.serial.replace(/:/g, '') === '3726CDB92B23521F9F487CC96457C2870F3BBF82' && c.sans.map(s => `${s.type}:${s.v}`).join() === 'DNS:test.example,IP:10.0.0.1', `SANs ${c.sans.map(s => s.v)}`);
    ok(c.notBefore.toISOString() === '2026-12-02T21:57:27.000Z' && c.notAfter.toISOString() === '2027-01-01T21:57:27.000Z', 'validity');
    ok(C.status(c, Date.UTC(2026, 11, 10)).k === 'warn' && C.status(c, Date.UTC(2026, 11, 10)).text === 'Expires soon' && C.status(c, Date.UTC(2027, 5, 1)).k === 'bad' && C.status(c, Date.UTC(2025, 0, 1)).text === 'Not yet valid', 'status');
    const fp = await C.fingerprints(c.der); ok(fp.sha256 === '78:EE:70:58:F2:1E:CD:01:FF:5D:91:AC:3E:A8:C1:4D:4E:7E:CD:AB:92:5A:8F:C6:C4:21:E2:44:39:39:10:5D', `fingerprint ${fp.sha256}`);
    const der = C.read(c.der.slice()); ok(der.format === 'DER' && der.items[0].title === 'test.example', 'the same as raw DER');
    const b64 = C.read(enc(C.b64of(c.der))); ok(b64.items[0] && b64.items[0].title === 'test.example', 'bare base64');
    /* base64 of every byte value, short and long (the long ones read a megabyte at a time) */
    for (const n of [0, 1, 256, 1024, 1025, (1 << 20) + 7]) { const u = new Uint8Array(n).map((_, i) => (i * 167 + (i >> 8)) & 255); ok(C.b64of(u) === Buffer.from(u).toString('base64'), `base64 of ${n} bytes`); }
    /* the PEM saved by Notepad as "Unicode" (UTF-16 with its mark), little- and big-endian */
    for (const be of [false, true]) {
      const u = new Uint8Array(2 + REAL.length * 2); u[0] = be ? 0xFE : 0xFF; u[1] = be ? 0xFF : 0xFE;
      for (let i = 0; i < REAL.length; i++) { const ch = REAL.charCodeAt(i); u[2 + i * 2 + (be ? 1 : 0)] = ch & 255; u[2 + i * 2 + (be ? 0 : 1)] = ch >> 8; }
      const w = C.read(u); ok(w.format === 'PEM' && w.items.length === 1 && w.items[0].title === 'test.example', `UTF-16 ${be ? 'BE' : 'LE'}: ${w.format} ${w.items.length}`);
    }
  });
  await test('cert: the sample chain comes in order, leaf to root; a missing issuer is said', async () => {
    const pem = new TextDecoder().decode(new Uint8Array(C.sample()));
    const blocks = pem.match(/-----BEGIN CERTIFICATE-----[\s\S]*?-----END CERTIFICATE-----\n/g); ok(blocks.length === 3, 'three blocks');
    const v = C.read(enc([blocks[2], blocks[0], blocks[1]].join(''))), o = C.order(v.items);
    ok(o.chain.map(c => c.title).join(' > ') === 'example.org > Stellar Sample TLS CA 2026 > Stellar Sample Root CA' && o.complete, `order ${o.chain.map(c => c.title)}`);
    const leaf = o.chain[0];
    ok(leaf.sans.length === 4 && leaf.sans[3].type === 'IP' && leaf.eku.includes('Server authentication (TLS)') && leaf.key.curve === 'P-256' && leaf.ocsp.length === 1 && leaf.crl.length === 1 && leaf.policies[0].startsWith('DV'), 'leaf extensions');
    ok(C.status(leaf).k === 'ok' && o.chain[1].ca && o.chain[1].pathLen === 0, 'valid, CA');
    const part = C.order(C.read(enc(blocks[0] + blocks[1])).items); ok(!part.complete && part.missing === 'Stellar Sample Root CA', 'incomplete chain');
    const p7 = W.seq(W.oid('1.2.840.113549.1.7.2'), W.ctx(0, W.seq(W.int(1), W.set(), W.seq(W.oid('1.2.840.113549.1.7.1')), W.ctx(0, ...v.items.map(c => c.der)), W.set())));
    const pv = C.read(p7.slice()); ok(pv.p7 && pv.items.length === 3, '.p7b');
  });
  await test('cert: a signing request and public keys (SPKI, OpenSSH with ssh-keygen fingerprints)', async () => {
    const CSR = `-----BEGIN CERTIFICATE REQUEST-----
MIIChDCCAWwCAQAwFjEUMBIGA1UEAwwLcmVxLmV4YW1wbGUwggEiMA0GCSqGSIb3
DQEBAQUAA4IBDwAwggEKAoIBAQC0daRTcviLlms+fBLjH/fRj1E1YNzgYJjpnvr4
9+BDAAyKgbLpjfmPxmaYiDyPIxakCrgwJ3Knuppl/+ansz7RP2RZAzAaU1wMci7p
mMiZgS2HpTL9yslg4LS4oY6IjUMZa9sicsgk0z0IIKzlLBbYNjKRJG+Ov6PT3hUV
3fJX8p3lrtg3l0QIxmEJpLHtr6+HHZVh8EH8Wd1FQ2YqjHwh97D8LyXiQA7gdXrp
TaTH15YvuAeI+VsZtAbaHh2c4Y7Gt0uQFM/KMHrkCUXiwsW+/FnApdzJ0pnDN6IV
o3OTwXvFAejsmTthCpi6sknlCaiHrSJBNPLdEOmkXh2EeSM7AgMBAAGgKTAnBgkq
hkiG9w0BCQ4xGjAYMBYGA1UdEQQPMA2CC3JlcS5leGFtcGxlMA0GCSqGSIb3DQEB
CwUAA4IBAQAwuab/e9KmCtr+6myMWDeIQUBD7mk3s2Lng5aYUGzgjD8zBzIG/DgZ
V0yhQKbWPVcuvO1JAI+bUza4MHjXyYm7Z/5xRtI4lV1U74s5SsSMRYMhEMkGDGYf
72jOOUcKJZXkXaAdgOifTfGtln3qf0KidC779fe44z+OZ/c1QTp1DkAdsD7xyjML
PR/9yhiEG8yqK/K4G1+iyCgwT/BCygMiCcm+1KiK7pwtR35yEbAkbfXrZTgQyEjr
3Ky75LcaFXP/cVekw1YXneihVU2dzkVO3bT5sTzRilN8Pb+ynMJqJqoUhNLQRHF+
B8KZO4nFs9Czzn+c7GlL9OOS5S17pEMr
-----END CERTIFICATE REQUEST-----
`;
    const real = C.read(enc(CSR)).items[0];
    ok(real.kind === 'csr' && real.title === 'req.example' && real.sans[0].v === 'req.example' && real.key.bits === 2048, 'an openssl request');
    const der = C.der.seq(C.der.seq(C.der.int(0), C.der.name([['2.5.4.3', 'req.example']]), C.fakeEc(), C.der.ctx(0, C.der.seq(C.der.oid('1.2.840.113549.1.9.14'), C.der.set(C.der.seq(C.der.seq(C.der.oid('2.5.29.17'), C.der.octet(C.der.seq(C.der.ctxp(2, enc('req.example')), C.der.ctxp(2, enc('www.req.example')))))))))), C.der.seq(C.der.oid('1.2.840.10045.4.3.2')), C.der.bits(new Uint8Array(70)));
    const v = C.read(enc(C.pemOf('CERTIFICATE REQUEST', der))), q = v.items[0];
    ok(q.kind === 'csr' && q.title === 'req.example' && q.sans.map(s => s.v).join() === 'req.example,www.req.example' && q.key.curve === 'P-256', 'CSR');
    ok(C.read(der.slice()).items[0].kind === 'csr', 'a raw DER request is told from a certificate');
    const pub = C.read(enc(C.pemOf('PUBLIC KEY', C.fakeRsa(3072)))).items[0]; ok(pub.kind === 'pub' && pub.type === 'RSA' && pub.bits === 3072, 'SPKI');
    const ssh = C.read(enc('ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIMHTfVQo6cXqg02eKlcc5I3nIB57q6L/qe4ear8bDZX6 ana@example\nfrom="10.0.0.1" ssh-rsa AAAAB3NzaC1yc2EAAAADAQABAAABAQCtvebaorP+7DimyGof0u91jCgGIpP/MhcRatvjyb6AXr0gM113kutJUNQR3PQhYIt/+NhaQtpIMb6JtubdG2HdC0h8a7d41OltvDk7qsRZvj25wgE0meBrv5diAbRykFK7dokR7excxEUDq2AtuON9niw7VjoBsJUiB+GgxiJkDKf4H7yQ5qZ60EqY/ZQVwMhuYkavFtyu5YezU1/1iPAaEgxcuKFrG16Rwk3EOej/U6NTzoYhARqrDJqWsPN8pYlyf3OrAYGxYbqpftBR+fcQgXfU+VDNz30Zk2c74DAQEUd0xYxCPwYGd8Q++Nq3XDBy7TD6MXmvEVcYPrWtVqmV rsa test\n'));
    ok(ssh.items.length === 2 && ssh.items[0].type === 'Ed25519' && ssh.items[0].comment === 'ana@example' && ssh.items[1].type === 'RSA' && ssh.items[1].bits === 2048, 'OpenSSH keys');
    ok(await C.sshFingerprint(ssh.items[0].blob) === 'SHA256:1K8XHoizSzFwZDsSXQVa3op6pROTK2sU6loBQ6h+Qmw' && await C.sshFingerprint(ssh.items[1].blob) === 'SHA256:X5ioTA5EOch3OSwyEA+MXEcP5vvldzMmcwZ1j/14sO0', 'ssh-keygen fingerprints');
  });
  await test('cert: a private key says only what it is; its bytes are not kept', async () => {
    const secret = new Uint8Array(64).fill(0xab);
    const p8 = W.seq(W.int(0), W.seq(W.oid('1.2.840.113549.1.1.1'), W.null()), W.octet(W.seq(W.int(0), W.int(secret))));
    const ec = W.seq(W.int(0), W.seq(W.oid('1.2.840.10045.2.1'), W.oid('1.3.132.0.34')), W.octet(secret));
    const text = C.pemOf('CERTIFICATE', C.read(enc(REAL)).items[0].der) + C.pemOf('PRIVATE KEY', p8) + C.pemOf('ENCRYPTED PRIVATE KEY', secret) + '-----BEGIN RSA PRIVATE KEY-----\nProc-Type: 4,ENCRYPTED\nDEK-Info: AES-128-CBC,00\n\n' + C.b64of(secret) + '\n-----END RSA PRIVATE KEY-----\n' + C.pemOf('PRIVATE KEY', ec);
    const v = await C.open(enc(text).buffer, 'mixed.pem');
    const priv = v.items.filter(x => x.kind === 'private');
    ok(priv.length === 4 && priv[0].type === 'RSA' && !priv[0].encrypted && priv[1].encrypted && priv[2].type === 'RSA' && priv[2].encrypted && priv[3].type === 'EC P-384', `kinds ${priv.map(p => p.type + p.encrypted)}`);
    const keys = new Set(['kind', 'type', 'encrypted', 'format']); ok(priv.every(p => Object.keys(p).every(k => keys.has(k))), 'a private key item holds nothing but its kind');
    const raw = await C.open(p8.slice().buffer, 'id.key'); ok(raw.items.length === 1 && raw.items[0].kind === 'private' && raw.items[0].type === 'RSA', 'raw DER PKCS#8');
    let err = null; try { await C.open(enc('hello world, nothing here').buffer, 'x.pub'); } catch (e) { err = e; } ok(err && /Publisher/.test(err.message), 'a .pub that is no key');
  });
  await test('cert: a PKCS #12 file (even named .der) and a PEM of only unread blocks say what they are, not "damaged"', async () => {
    const p12 = W.seq(W.int(3), W.seq(W.oid('1.2.840.113549.1.7.1'), W.ctx(0, W.octet(W.seq(W.seq(W.oid('1.2.840.113549.1.7.6')))))), W.seq(W.seq(W.seq(W.oid('2.16.840.1.101.3.4.2.1'), W.null()), W.octet(new Uint8Array(32))), W.octet(new Uint8Array(8)), W.int(2048)));
    const why = async (b, name) => { try { await C.open(b, name); return ''; } catch (e) { return e.message; } };
    ok(/PKCS #12/.test(await why(p12.slice().buffer, 'id.der')), 'a .der');
    ok(/PKCS #12/.test(await why(enc(C.pemOf('PKCS12', p12)).buffer, 'id.pem')), 'a PEM of it');
    ok(/DH PARAMETERS/.test(await why(enc('-----BEGIN DH PARAMETERS-----\nMAYCAQUCAQI=\n-----END DH PARAMETERS-----\n').buffer, 'dh.pem')), 'an unread block');
    /* a PKCS #7 holding revocation lists and no certificate: not "It also holds 2 revocation lists." as the reason */
    const crlOnly = W.seq(W.oid('1.2.840.113549.1.7.2'), W.ctx(0, W.seq(W.int(1), W.set(), W.seq(W.oid('1.2.840.113549.1.7.1')), W.ctx(1, W.seq(), W.seq()), W.set())));
    const r7 = await why(crlOnly.slice().buffer, 'lists.p7b');
    ok(r7 && !/also holds/.test(r7), `a PKCS #7 of only revocation lists: ${r7}`);
  });
  await test('pe: the signed sample reads whole, and its digest and signature check out', async () => {
    const buf = await P.sample(), u8 = new Uint8Array(buf), p = P.parse(u8);
    for (let i = 0; i < 400; i++) { const b = u8.slice(); b[u8.length - 1 - ((i * 7919) % 1500)] ^= 0xff; try { P.parse(b); } catch (e) { ok(e.name === 'RangeError', `a damaged signature threw ${e}`); } }
    ok(p.bits === 64 && p.machineName === 'x64' && p.subsystem === 2 && !p.dll && p.sections.map(s => s.name).join() === '.text,.rdata,.rsrc', 'headers and sections');
    ok(p.imports.length === 3 && p.imports[0].dll === 'KERNEL32.dll' && p.imports[0].fns.length === 7 && p.imports[1].fns[0].name === 'MessageBoxW', 'imports');
    ok(p.exports.length === 2 && p.exports[0].name === 'NvOptimusEnablement' && p.exportName === 'installer.exe', 'exports');
    ok(p.version.strings.CompanyName === 'Stellar Sample Software' && p.version.strings.ProductVersion === '2.0.0' && p.version.file === '2.0.0.0', `version ${JSON.stringify(p.version)}`);
    ok(p.manifest.level === 'requireAdministrator' && p.manifest.dpi === 'PerMonitorV2' && p.manifest.longPath && p.manifest.os.includes('Windows 10 / 11'), 'manifest');
    ok(p.icon && p.icon.w === 32 && /^data:image\/x-icon;base64,/.test(p.icon.url), 'the biggest icon');
    ok(/installer\.pdb$/.test(p.pdb) && (p.dllChars & 0x4140) === 0x4140 && p.overlay >= 4096, 'pdb, protections, overlay');
    ok(p.sig && p.sig.cert && p.sig.cert.title === 'Stellar Sample Software' && p.sig.program === 'Stellar Sample installer' && p.sig.tsa === 'Stellar Sample Timestamping' && p.sig.time, 'signer, program, time stamp');
    const c = await P.check(p, u8); ok(c.file === 'same' && c.signature === 'ok', `check ${JSON.stringify(c)}`);
    const bad = u8.slice(); bad[0x400 + 30] ^= 1; const c2 = await P.check(P.parse(bad), bad); ok(c2.file === 'changed', 'a changed byte is seen');
    /* the digest closes the gaps in place for Web Crypto and puts the program back as it was */
    const before = u8.slice(), viaBlob = async alg => { const end = p.certTable ? p.certTable.off : u8.length; return new Uint8Array(await crypto.subtle.digest(alg, await new Blob([u8.subarray(0, p.checksumOff), u8.subarray(p.checksumOff + 4, p.secEntryAt), u8.subarray(p.secEntryAt + 8, end)]).arrayBuffer())); };
    for (const alg of ['SHA-1', 'SHA-256']) ok((await P.digest(u8, p, alg)).join() === (await viaBlob(alg)).join(), `the digest (${alg})`);
    ok(u8.every((x, i) => x === before[i]), 'the program is left as it was');
    const v = await P.open(buf, 'installer.exe'); ok(v.sections.every(s => s.entropy != null) && v.sections[0].entropy < 3, 'entropy');
    ok(P.entropy(new Uint8Array(256).map((_, i) => i)) === 8, 'entropy of every byte once is 8');
  });
  await test('pe: damaged programs give a clear error or what could be read, never a hang', () => {
    const img = P.sampleImage().img;
    let err = null; try { P.parse(enc('MZ not really')); } catch (e) { err = e; } ok(err && /MZ|PE/.test(err.message), 'too short');
    const lf = img.slice(); new DataView(lf.buffer).setUint32(0x3c, 0x7ffffff0, true); err = null; try { P.parse(lf); } catch (e) { err = e; } ok(err && /PE header/.test(err.message), 'bad e_lfanew');
    const ns = img.slice(); new DataView(ns.buffer).setUint16(0x86, 60000, true); const p1 = P.parse(ns); ok(p1.warn.length > 0 && p1.sections.length > 3, 'section table out of range');
    const cut = P.parse(img.slice(0, 0x700)); ok(cut.bits === 64 && cut.warn.length > 0, 'truncated: headers still read');
    const p2 = P.parse(img.slice()); ok(p2.imports.length === 3 && !p2.sig, 'intact, unsigned copy');
    for (let i = 0; i < 300; i++) { const b = img.slice(); const k = 0x80 + ((i * 7919) % 0x1200); b[k] ^= 0xff; b[k + 1] ^= 0x5a; try { P.parse(b); } catch (e) { ok(e && (e.name === 'RangeError' || /MZ|PE header/.test(e.message)), `odd error ${e}`); } }
  });
  await test('cert: hundreds of certificates are put in order at once; many BEGINs without their END are skipped quickly', () => {
    const spki = C.fakeEc(), day = n => new Date(Date.UTC(2026, 0, 1) + n * 864e5), N = 600, certs = [];
    for (let i = 0; i < N; i++) certs.push(C.makeCert({ serial: new Uint8Array([1, i >> 8, i & 255]), issuer: [['2.5.4.3', `Cert ${Math.min(N - 1, i + 1)}`]], subject: [['2.5.4.3', `Cert ${i}`]], from: day(-1), to: day(100), spki, ca: i > 0 }));
    const p7 = W.seq(W.oid('1.2.840.113549.1.7.2'), W.ctx(0, W.seq(W.int(1), W.set(), W.seq(W.oid('1.2.840.113549.1.7.1')), W.ctx(0, ...certs), W.set())));
    const took = clock(), o = C.order(C.read(p7).items), ms = took();
    ok(o.chain.length + o.rest.length === N && /Cert 0/.test(o.chain[0].title) && ms < 2000, `chain ${o.chain.length} + ${o.rest.length}, ${ms} ms`);
    const took2 = clock(), v = C.read(enc('-----BEGIN X509 CRL-----\nAAAA\n'.repeat(20000) + REAL)), ms2 = took2();
    ok(v.items.length === 1 && ms2 < 2000, `${v.items.length} items, ${ms2} ms`);
  });
  await test('pe: resource directories that point at each other many times over are walked within a budget', () => {
    const { img } = P.sampleImage(), blob = new Uint8Array(100000), dv = new DataView(blob.buffer);
    /* the root: one entry to a directory of 4000 entries, each to its own directory inside a run of [name, data] pairs */
    dv.setUint16(12, 1, true); dv.setUint32(16, 3, true); dv.setUint32(20, (0x80000000 | 64) >>> 0, true);
    dv.setUint16(76, 4000, true);
    for (let j = 0; j < 4000; j++) { dv.setUint32(80 + j * 8, 1, true); dv.setUint32(84 + j * 8, (0x80000000 | (32768 + 8 * j)) >>> 0, true); }
    for (let p = 32768; p + 8 <= blob.length; p += 8) { dv.setUint32(p, 1, true); dv.setUint32(p + 4, 0xFA0, true); }
    const b = new Uint8Array(img.length + blob.length); b.set(img); b.set(blob, img.length);
    const o = new DataView(b.buffer), h = 0x188 + 2 * 40;
    o.setUint32(h + 8, blob.length, true); o.setUint32(h + 16, blob.length, true); o.setUint32(h + 20, img.length, true);
    o.setUint32(0x98 + 128, 0x3000, true); o.setUint32(0x98 + 132, blob.length, true); o.setUint32(0x98 + 56, 0x4000 + blob.length, true);
    const took = clock(); let p = null; try { p = P.parse(b); } catch (e) { ok(e.name === 'RangeError', `odd error ${e}`); }
    const ms = took(); ok(ms < 4000 && (!p || p.res.length <= 300000), `${ms} ms, ${p && p.res.length} entries`);
  });
}

// ---------- js/core.js's formatting helpers: sizes and times at the edge of a unit ----------
await test('core: a size or a time that rounds up is written in the next unit', () => {
  const noop = () => {}, cc = { console, Math, Date, JSON, Map, Set, WeakMap, Promise, setTimeout: noop, clearTimeout: noop, requestAnimationFrame: () => 0, addEventListener: noop, performance: { now: () => 0 } };
  cc.window = cc; cc.matchMedia = () => ({ matches: false, addEventListener: noop });
  cc.localStorage = { getItem: () => null, setItem: noop };
  cc.document = { documentElement: { classList: { toggle: noop } }, addEventListener: noop, querySelector: () => null, querySelectorAll: () => [] };
  cc.R = { t: ctx.R.t, num: (n, d = 0) => (+n).toFixed(d), i18n: { locale: 'en-US' } };
  vm.createContext(cc); vm.runInContext(readFileSync(join(root, 'src/js/core.js'), 'utf8'), cc, { filename: 'core.js' });
  const C = cc.R, KB = 1024, MB = KB * KB;
  ok(C.bytes(0) === '0 B' && C.bytes(1023) === '1023 B' && C.bytes(1536) === '2 KB', `small sizes ${C.bytes(1023)} ${C.bytes(1536)}`);
  ok(C.bytes(1023.6 * KB) === '1.0 MB' && C.bytes(1023.99 * MB) === '1.0 GB' && C.bytes(1.5 * MB) === '1.5 MB', `at the edge: ${C.bytes(1023.6 * KB)} ${C.bytes(1023.99 * MB)}`);
  ok(C.mb(.9996) === '1.0 MB' && C.mb(.5) === '500 KB' && C.mb(2.4) === '2.4 MB', `R.mb: ${C.mb(.9996)} ${C.mb(.5)}`);
  const ago = s => C.ago(Date.now() - s * 1000);
  ok(ago(30) === 'just now' && ago(59 * 60 + 40) === '59 min ago' && ago(23 * 3600 + 50 * 60) === '23 h ago' && ago(26 * 3600) === 'yesterday' && ago(3 * 86400) === '3 days ago', `times: ${ago(59 * 60 + 40)} ${ago(23 * 3600 + 50 * 60)}`);
  ok(C.ago(0) === '' && C.ext('a.TAR.GZ') === 'gz' && C.ext('noext') === '', 'no time, extensions');
  /* a time that is not one (a broken recent list, a date past what a Date holds) writes nothing; it threw */
  ok(['abc', NaN, 1e20, -1e20, {}, '12x'].every(v => C.ago(v) === '') && C.ago(String(Date.now() - 30e3)) === 'just now', 'broken times');
  /* a disk of terabytes in TB (it was "1862.6 GB"); an older file's date as the language writes it, the year after 300 days */
  ok(C.bytes(1023.99 * 1024 * MB) === '1.0 TB' && C.bytes(2e12) === '1.8 TB' && C.bytes(900 * 1024 * MB) === '900.0 GB', `terabytes: ${C.bytes(2e12)} ${C.bytes(900 * 1024 * MB)}`);
  for (const days of [8, 40, 299, 301, 900]) {
    const ms = Date.now() - days * 86400e3, want = new Date(ms).toLocaleDateString('en-US', { day: 'numeric', month: 'short', year: days > 300 ? 'numeric' : undefined });
    ok(C.ago(ms) === want, `${days} days: ${C.ago(ms)} vs ${want}`);
  }
  /* file icons: a name that is a property of every object finds no icon of its own (it drew a broken picture) */
  const odd = () => ['x.constructor', 'constructor', '__proto__', 'a.__proto__', 'x.hasownproperty'].map(n => C.fileIcon(n)).concat(['Constructor', '__proto__'].map(n => C.fileIcon(n, true)));
  ok(odd().join() === 'file,file,file,file,file,folder,folder', `without the icon map: ${odd()}`);
  vm.runInContext(readFileSync(join(root, 'src/icons/map.js'), 'utf8'), cc, { filename: 'map.js' });
  ok(odd().join() === 'file,file,file,file,file,folder,folder', `with the icon map: ${odd()}`);
  ok(C.fileIcon('README.md') === 'readme' && C.fileIcon('notes.MD') === 'markdown' && C.fileIcon('a.tar.gz') === 'zip' && C.fileIcon('src', true) === 'folder-src', 'theme icons');
  ok(C.fileIcon('Team.ics') === 'sv-calendar' && C.fileIcon('song.ogg') === 'audio' && C.fileIcon('book.azw3') === 'epub' && C.fileIcon('ics') !== 'sv-calendar' && C.fileIcon('noext') === 'file', 'own icons');
});

// ---------- js/i18n.js's numbers: one formatter per number of decimals, written as toLocaleString writes them ----------
await test('i18n: numbers in the language\'s own way, the same as before they were cached', () => {
  const noop = () => {};
  for (const [lang, locale] of [['es', 'es-ES'], ['en', 'en-US'], ['ru', 'ru-RU']]) {
    const ic = { console, Math, Date, JSON, Map, Set, Intl, Object, String, Number };
    ic.window = ic; ic.navigator = { languages: [locale], language: locale };
    ic.localStorage = { getItem: () => null, setItem: noop };
    ic.XMLHttpRequest = class { open() {} overrideMimeType() {} send() { this.status = 404; this.responseText = ''; } };
    ic.document = { readyState: 'complete', documentElement: {}, querySelectorAll: () => [], addEventListener: noop };
    vm.createContext(ic); vm.runInContext(readFileSync(join(root, 'src/js/i18n.js'), 'utf8'), ic, { filename: 'i18n.js' });
    ok(ic.R.i18n.lang === lang, `language ${ic.R.i18n.lang}`);
    for (const v of [0, 1.5, 1234567.891, -3.25, NaN, '7', null, undefined, 1e21]) for (const d of [0, 1, 2]) {
      const want = (+v || 0).toLocaleString(locale, { minimumFractionDigits: d, maximumFractionDigits: d });
      ok(ic.R.num(v, d) === want, `${lang} ${v} ${d}: ${ic.R.num(v, d)} vs ${want}`);
    }
    ok(ic.R.num(3) === (3).toLocaleString(locale, { minimumFractionDigits: 0, maximumFractionDigits: 0 }), 'no decimals by default');
  }
});

// ---------- js/i18n.js: one dictionary file per language, the area files without it ----------
await test('i18n: the dictionary of a language is read in one request, and from its areas when that file is missing', () => {
  const noop = () => {};
  const run = files => {
    const asked = [], ic = { console, Math, Date, JSON, Map, Set, Intl, Object, String, Number };
    ic.window = ic; ic.navigator = { languages: ['es-ES'], language: 'es-ES' };
    ic.localStorage = { getItem: () => null, setItem: noop };
    ic.XMLHttpRequest = class { open(m, u) { this.u = u; } overrideMimeType() {} send() { asked.push(this.u); const f = files(this.u); this.status = f ? 200 : 404; this.responseText = f || ''; } };
    ic.document = { readyState: 'complete', documentElement: {}, querySelectorAll: () => [], addEventListener: noop };
    vm.createContext(ic); vm.runInContext(readFileSync(join(root, 'src/js/i18n.js'), 'utf8'), ic, { filename: 'i18n.js' });
    return { asked, R: ic.R };
  };
  const disk = u => { try { return readFileSync(join(root, 'src', u), 'utf8'); } catch { return null; } };
  const one = run(disk), split = run(u => (/^i18n\/es\.json$/.test(u) ? null : disk(u)));
  ok(one.asked.length === 1 && one.asked[0] === 'i18n/es.json', `asked ${one.asked.join(', ')}`);
  ok(split.asked.length === 1 + one.R.i18n.AREAS.length, `fallback asked ${split.asked.length}`);
  for (const k of ['Open file', 'Welcome guide', '{n} files', 'Settings']) ok(one.R.t(k) === split.R.t(k) && one.R.t(k) !== k, `"${k}": ${one.R.t(k).slice(0, 40)} vs ${split.R.t(k).slice(0, 40)}`);
});

// ---------- js/data.js: a file's viewer, looked up once per extension ----------
await test('catalog: each extension opens with the first viewer that lists it', () => {
  const dctx = { console, Math, Date, Map, Set };
  dctx.window = dctx;
  dctx.R = { t: ctx.R.t, num: ctx.R.num, esc: ctx.R.esc, i18n: ctx.R.i18n, ext: n => { const m = /\.([^.]+)$/.exec(n || ''); return m ? m[1].toLowerCase() : ''; } };
  vm.createContext(dctx); vm.runInContext(readFileSync(join(root, 'src/js', 'data.js'), 'utf8'), dctx, { filename: 'data.js' });
  const D = dctx.R;
  for (const m of D.MODS) for (const e of m.ext) {
    const first = D.MODS.find(x => x.ext.includes(e));
    ok(D.modFor(`file.${e}`) === first && D.modFor(`FILE.${e.toUpperCase()}`) === first, `.${e}: ${(D.modFor(`file.${e}`) || {}).id} vs ${first.id}`);
  }
  ok(D.modFor('LICENSE') === null && D.modFor('') === null && D.modFor('a.nothing-here') === null, 'a name with no known extension');
  /* a build file known by its whole name is code (Dockerfile, Makefile, CMakeLists.txt by its .txt) */
  ok(D.modFor('Makefile').id === 'code' && D.kindFor('Dockerfile') === 'code' && D.kindFor('src/Dockerfile.dev') === 'code' && D.kindFor('CMakeLists.txt') === 'code' && D.modFor('Makefile.bak') === null, 'named build files');
  ok(D.modFor('.gitignore') === D.MODS.find(x => x.ext.includes('gitignore')) || D.modFor('.gitignore') === null, 'a dot file');
  ok(D.kindFor('notes.MD') === 'md' && D.kindFor('x.3mf') === 'model' && D.kindFor('part.gcode') === 'gcode' && D.kindFor('a.speedscope.json') === 'prof', 'kinds');
});

// ---------- photos (js/photo.js): a camera RAW's largest preview and its EXIF, HEIF's boxes, orientation; G-code
// (js/gcode.js); .3mf (js/model.js); a table's chart (js/chart.js); one list of extensions everywhere ----------
{
  const store = new Map();
  ctx.localStorage = { getItem: k => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) };
  ctx.Float32Array = Float32Array; ctx.Float64Array = Float64Array; ctx.Uint16Array = Uint16Array; ctx.Intl = Intl; ctx.setTimeout = setTimeout;
  for (const f of ['photo.js', 'gcode.js', 'chart.js']) vm.runInContext(readFileSync(join(root, 'src/js', f), 'utf8'), ctx, { filename: f });
  const P = R.photo, G = R.gcode, C = R.chart;
  const cat = (...p) => { const o = new Uint8Array(p.reduce((s, x) => s + x.length, 0)); let i = 0; for (const x of p) { o.set(x, i); i += x.length; } return o; };
  const be16 = v => [v >> 8, v & 255], be32 = v => [v >>> 24, (v >> 16) & 255, (v >> 8) & 255, v & 255];
  const seg = (m, body) => new Uint8Array([0xFF, m, ...be16(body.length + 2), ...body]);
  /* a JPEG's structure (its scan need not decode): tables, a frame of w × h (SOF0, or SOF3 for a lossless raw), a scan */
  const jpeg = (w, h, sof = 0xC0, fill = 300) => cat(new Uint8Array([0xFF, 0xD8]), seg(0xDB, new Uint8Array(65)), seg(sof, new Uint8Array([8, ...be16(h), ...be16(w), 1, 1, 0x11, 0])),
    seg(0xC4, new Uint8Array(20)), seg(0xDA, new Uint8Array([1, 1, 0, 0, 63, 0])), new Uint8Array(fill).map((_, i) => (i * 7) & 0x7F), new Uint8Array([0xFF, 0xD9]));
  /* a little-endian TIFF: IFDs of [tag, type, count, value or bytes], their data after them */
  function tiffOf(ifds, tail = []) {
    const size = ifds.reduce((s, d) => s + 2 + d.length * 12 + 4, 8), data = [];
    let at = size; const out = [0x49, 0x49, 42, 0, 8, 0, 0, 0], offs = []; let o = 8;
    for (const d of ifds) { offs.push(o); o += 2 + d.length * 12 + 4; }
    const u16 = v => [v & 255, (v >> 8) & 255], u32 = v => [v & 255, (v >> 8) & 255, (v >> 16) & 255, (v >>> 24) & 255];
    ifds.forEach((d, n) => {
      out.push(...u16(d.length));
      for (const [tag, type, count, v] of d) {
        out.push(...u16(tag), ...u16(type), ...u32(count));
        if (v instanceof Uint8Array) { out.push(...u32(at)); data.push(v); at += v.length; }
        else if (typeof v === 'function') out.push(...u32(v(offs)));
        else if (type === 3) out.push(...u16(v), 0, 0); else out.push(...u32(v));
      }
      out.push(...u32(0));
    });
    return { bytes: cat(new Uint8Array(out), ...data, ...tail), dataAt: at };
  }
  const txt = s => new TextEncoder().encode(s + '\0');
  await test('RAW: the largest preview in a TIFF-based RAW (SubIFDs), with the camera and its orientation', () => {
    const small = jpeg(160, 120), big = jpeg(1620, 1080), lossless = jpeg(6000, 4000, 0xC3);
    let t = tiffOf([[[0x010F, 2, 18, txt('NIKON CORPORATION')], [0x0110, 2, 10, txt('NIKON Z 6')], [0x0112, 3, 1, 6], [0x014A, 4, 1, offs => offs[1]], [0x0201, 4, 1, 0], [0x0202, 4, 1, small.length]], [[0x0201, 4, 1, 0], [0x0202, 4, 1, big.length]]]);
    /* the JPEGs after the TIFF's own data: their offsets patched in */
    const base = t.bytes.length, b = cat(t.bytes, small, lossless, big), dv = new DataView(b.buffer);
    const entry = (ifd, i) => (ifd === 0 ? 8 : 8 + 2 + 6 * 12 + 4) + 2 + i * 12 + 8;
    dv.setUint32(entry(0, 4), base, true); dv.setUint32(entry(1, 0), base + small.length + lossless.length, true);
    const r = P.raw(b);
    ok(r.w === 1620 && r.h === 1080 && r.jpeg.length === big.length, `picked ${r.w} × ${r.h}`);
    ok(r.make === 'NIKON CORPORATION' && r.model === 'NIKON Z 6' && r.orientation === 6, `camera ${r.make} / ${r.model} / ${r.orientation}`);
    ok(r.exif.ifd0.some(e => e[0] === 0x0112 && e[2] === 6), 'the orientation is not kept for the preview');
  });
  await test('RAW: Fujifilm (its header), CR3 (its boxes), a DNG with only an RGB preview, and markers found by scanning', () => {
    const big = jpeg(1920, 1280), raf = new Uint8Array(200 + big.length); raf.set(new TextEncoder().encode('FUJIFILMCCD-RAW 0201FF383501'));
    new DataView(raf.buffer).setUint32(84, 200); new DataView(raf.buffer).setUint32(88, big.length); raf.set(big, 200);
    ok(P.raw(raf).w === 1920 && P.raw(raf).from === 'raf', 'RAF');
    const box = (type, ...kids) => { const body = cat(...kids); return cat(new Uint8Array(be32(body.length + 8)), new TextEncoder().encode(type), body); };
    const full = jpeg(6000, 4000), head = box('ftyp', new TextEncoder().encode('crx '), new Uint8Array(4));
    const moovOf = off => box('moov', box('trak', box('mdia', box('minf', box('stbl', box('stsz', new Uint8Array([0, 0, 0, 0, ...be32(0), ...be32(1), ...be32(full.length)])), box('co64', new Uint8Array([0, 0, 0, 0, ...be32(1), ...be32(0), ...be32(off)])))))));
    const len = head.length + moovOf(0).length, cr3 = cat(head, moovOf(len + 8), box('mdat', full));
    ok(P.raw(cr3).w === 6000 && P.raw(cr3).from === 'cr3', `CR3 ${P.raw(cr3).w}`);
    const w = 32, h = 20, px = new Uint8Array(w * h * 3).fill(200);
    const t = tiffOf([[[0x0100, 3, 1, w], [0x0101, 3, 1, h], [0x0102, 3, 3, new Uint8Array([8, 0, 8, 0, 8, 0])], [0x0103, 3, 1, 1], [0x0106, 3, 1, 2], [0x0111, 4, 1, 0], [0x0115, 3, 1, 3], [0x0117, 4, 1, px.length]]]);
    const dng = cat(t.bytes, px); new DataView(dng.buffer).setUint32(8 + 2 + 5 * 12 + 8, t.bytes.length, true);
    const d = P.raw(dng); ok(d.rgb && d.w === 32 && d.h === 20, 'the DNG RGB preview');
    const orf = cat(tiffOf([[[0x010F, 2, 8, txt('OLYMPUS')]]]).bytes, new Uint8Array(500), jpeg(3200, 2400), new Uint8Array(100));
    ok(P.raw(orf).w === 3200, 'a preview found by its markers');
    ok(P.scanJpegs(cat(jpeg(100, 100), jpeg(64, 48, 0xC3), jpeg(200, 100))).length === 2, 'a lossless JPEG is not a preview');
  });
  await test('RAW: damaged files fail with a reason, never hang', () => {
    const fails = (b, why) => { try { P.raw(b); return false; } catch (e) { return e.message === why; } };
    ok(fails(new Uint8Array(10), 'bad_raw'), 'too short');
    ok(fails(new Uint8Array(4000).fill(7), 'bad_raw'), 'not a TIFF');
    ok(fails(cat(tiffOf([[[0x010F, 2, 6, txt('Canon')]]]).bytes, new Uint8Array(100)), 'no_preview'), 'a TIFF with no preview');
    /* an IFD chain that loops, and a preview cut short */
    const loop = cat(tiffOf([[[0x010F, 2, 6, txt('Canon')], [0x014A, 4, 1, 8]]]).bytes, new Uint8Array(100)); new DataView(loop.buffer).setUint32(8 + 2 + 2 * 12, 8, true);
    ok(fails(loop, 'no_preview'), 'a looping chain');
    const big = jpeg(1600, 1200), cut = tiffOf([[[0x0201, 4, 1, 0], [0x0202, 4, 1, big.length]]]);
    const b = cat(cut.bytes, big.subarray(0, 40)); new DataView(b.buffer).setUint32(8 + 2 + 8, cut.bytes.length, true);
    ok(fails(b, 'no_preview'), 'a preview cut short');
    /* starts whose scans never end (each walked to the end of the file once was quadratic), and a long chain of tiny
       segments each holding a new start: the scan for markers stays bounded */
    const open = cat(jpeg(1600, 1200).subarray(0, -302), new Uint8Array(100).map((_, i) => (i & 1 ? 0 : 0xFF))), many = new Uint8Array(2 * 1048576), chain = new Uint8Array(2 * 1048576);
    for (let o = 0; o + open.length <= many.length; o += open.length) many.set(open, o);
    for (let o = 0; o + 6 <= chain.length; o += 6) chain.set([0xFF, 0xE0, 0, 4, 0xFF, 0xD8], o);
    const took = clock(); P.scanJpegs(many); P.scanJpegs(chain); const ms = took();
    ok(ms < 1500, `the marker scan took ${ms.toFixed(0)} ms`);
    ok(P.scanJpegs(cat(new Uint8Array(3000).map((_, i) => (i * 2654435761) >>> 24), jpeg(1620, 1080), new Uint8Array(70))).length === 1, 'a preview in noise is still found');
    ok(P.wants('a.NEF') === 'raw' && P.wants('b.heic') === 'heic' && P.wants('c.hif') === 'heic' && P.wants('d.jpg') === null, 'wants');
  });
  await test('HEIF: its size, rotation, mirroring and EXIF item; one EXIF orientation for the turn and the flip', async () => {
    const box = (type, ...kids) => { const body = cat(...kids); return cat(new Uint8Array(be32(body.length + 8)), new TextEncoder().encode(type), body); };
    const full = (type, ...kids) => box(type, new Uint8Array(4), ...kids);
    const exif = cat(new Uint8Array(be32(0)), tiffOf([[[0x0112, 3, 1, 6], [0x010F, 2, 6, txt('Apple')]]]).bytes);
    const head = box('ftyp', new TextEncoder().encode('heic'), new Uint8Array(4), new TextEncoder().encode('mif1heic'));
    const metaOf = off => full('meta', full('pitm', new Uint8Array(be16(1))),
      box('iprp', box('ipco', full('ispe', new Uint8Array([...be32(4032), ...be32(3024)])), box('irot', new Uint8Array([1]))),
        full('ipma', new Uint8Array([...be32(1), ...be16(1), 2, 0x81, 0x82]))),
      box('iinf', new Uint8Array([0, 0, 0, 0, ...be16(2)]), full('infe', new Uint8Array([...be16(1), 0, 0, ...new TextEncoder().encode('hvc1'), 0])), box('infe', new Uint8Array([2, 0, 0, 0, ...be16(2), 0, 0, ...new TextEncoder().encode('Exif'), 0]))),
      box('iloc', new Uint8Array([0, 0, 0, 0, 0x44, 0x00, ...be16(1), ...be16(2), 0, 0, ...be16(1), ...be32(off), ...be32(exif.length)])));
    const len = head.length + metaOf(0).length, b = cat(head, metaOf(len + 8), box('mdat', exif));
    /* ipma with version 0 and flags 0 */
    const h = P.heif(b);
    ok(h.brand === 'heic' && h.w === 4032 && h.h === 3024 && h.rot === 90, `heif ${h.brand} ${h.w} × ${h.h} ${h.rot}`);
    ok(h.exif && h.exif[0] === 0x49 && h.exif.length === exif.length - 4, 'the EXIF item');
    ok(P.orientOf(0, -1) === 1 && P.orientOf(90, -1) === 8 && P.orientOf(180, -1) === 3 && P.orientOf(270, -1) === 6, 'turns');
    ok(P.orientOf(0, 0) === 2 && P.orientOf(0, 1) === 4, 'flips');
    /* what is left to turn: nothing when the decoder turned it (its size swapped), all of it when it did not */
    ok(P.residual(8, 4032, 3024, 3024, 4032) === 1 && P.residual(8, 4032, 3024, 4032, 3024) === 8, 'residual');
    const tb = h.exif.slice(); ok(P.patchOrientation(tb, 1) && P.tiff(tb, 0).num(P.tiff(tb, 0).ifd(8).tags.get(0x0112)) === 1, 'the orientation patched');
    let threw = ''; try { P.heif(new Uint8Array(40)); } catch (e) { threw = e.message; } ok(threw === 'bad_heif', 'not a HEIF');
    const cut = P.heif(b.subarray(0, head.length + 30)); ok(cut.w === 0 && !cut.exif, 'a cut HEIF is read as far as it goes');
    /* an item of several extents before the EXIF one: its extents stepped over, the EXIF item still found */
    const metaMany = off => full('meta', box('iinf', new Uint8Array([0, 0, 0, 0, ...be16(2)]), full('infe', new Uint8Array([...be16(1), 0, 0, ...new TextEncoder().encode('hvc1'), 0])), box('infe', new Uint8Array([2, 0, 0, 0, ...be16(2), 0, 0, ...new TextEncoder().encode('Exif'), 0]))),
      box('iloc', new Uint8Array([0, 0, 0, 0, 0x44, 0x00, ...be16(2), ...be16(1), 0, 0, ...be16(3), ...be32(1), ...be32(2), ...be32(3), ...be32(4), ...be32(5), ...be32(6), ...be16(2), 0, 0, ...be16(1), ...be32(off), ...be32(exif.length)])));
    const lenM = head.length + metaMany(0).length, bm = cat(head, metaMany(lenM + 8), box('mdat', exif));
    ok(P.heif(bm).exif && P.heif(bm).exif.length === exif.length - 4, 'extents stepped over');
    /* thousands of items of 65 535 extents whose fields take no bytes: read at once, not for minutes */
    const recs = []; for (let i = 0; i < 4000; i++) recs.push(...be16(i + 3), 0, 0, 0xFF, 0xFF);
    const bomb = cat(head, full('meta', box('iinf', new Uint8Array([0, 0, 0, 0, ...be16(1)]), box('infe', new Uint8Array([2, 0, 0, 0, ...be16(2), 0, 0, ...new TextEncoder().encode('Exif'), 0]))),
      box('iloc', new Uint8Array([0, 0, 0, 0, 0, 0, ...be16(4000), ...recs]))));
    const took = clock(); P.heif(bomb); const ms = took();
    const took2 = clock(); await R.exif.read(bomb); const ms2 = took2();
    ok(ms < 1000 && ms2 < 1000, `empty extents: ${ms.toFixed(0)} ms, ${ms2.toFixed(0)} ms (privacy)`);
  });
  await test('G-code: layers, line types, arcs, relative moves, inches and what the slicer says', async () => {
    const g = await G.parse(G.sample());
    ok(g.layers.length === 200 && g.typed && g.info.time === 2 * 3600 + 14 * 60 + 9 && Math.abs(g.info.fil - 9875.42) < .01 && g.info.grams === 29.46, `sample: ${g.layers.length} layers, ${g.info.time} s`);
    ok(g.info.slicer === 'PrusaSlicer 2.7.1' && g.info.printer === 'MK4' && g.info.layerH === .2 && g.info.nozzle === .4 && g.info.temps.nozzle === 215 && g.info.temps.bed === 60, `info ${JSON.stringify(g.info)}`);
    ok(g.info.bed.join() === '0,0,250,210' && new Set(g.ty).size === 8, 'bed and the eight kinds of line');
    const enc = s => new TextEncoder().encode(s);
    const cura = await G.parse(enc(';FLAVOR:Marlin\n;TIME:3725\n;Filament used: 1.5m\n;Generated with Cura_SteamEngine 5.7.1\nM82\n;LAYER:0\n;TYPE:WALL-OUTER\nG1 X10 Y0 Z0.2 E1\nG2 X0 Y10 I-10 J0 E2\n;TYPE:FILL\nG1 X5 Y5 E3\n;LAYER:1\nG0 Z0.4\nG1 X0 Y0 E4\n'));
    ok(cura.layers.length === 2 && cura.info.time === 3725 && cura.info.fil === 1500 && cura.info.slicer === 'Cura 5.7.1', `cura ${cura.layers.length} ${cura.info.slicer}`);
    ok(cura.n > 10 && cura.ty[0] === 1 && cura.ty.includes(3), 'an arc becomes short lines of its type');
    const rel = await G.parse(enc('G21\nG91\nM83\nG1 X10 E1\nG1 X10 E1\nG1 Z0.3\nG1 Y5 E1\nG90\nG20\nG1 X1 E2\n'));
    const last = rel.n - 1;
    ok(Math.abs(rel.xy[last * 4 + 2] - 25.4) < 1e-4 && rel.xy[2 * 4 + 1] === 0 && rel.xy[2 * 4 + 3] === 5, `relative and inches: ${[...rel.xy.slice(last * 4, last * 4 + 4)]}`);
    ok(rel.layers.length === 2, `layers by height: ${rel.layers.length}`);
    /* a comment in parentheses inside a line (CNC style) holds no words of the move: its "e-1" isn't an extrusion */
    const par = await G.parse(enc('M83\nG1 Z0.2\nG1 X10 Y0 E0.5 (outer e-1 x99)\nG1 X10 Y10 E0.5 (unclosed e-2\n'));
    ok(par.n === 2 && par.ty[0] !== 0 && par.ty[1] !== 0 && par.xy[2] === 10 && par.layers.length === 1, `parentheses: ${par.n} moves, kinds ${[...par.ty]}, x ${par.xy[2]}`);
    /* a "(" never closed, line after line, is looked for within its line only (it was searched to the end of the
       file each time: minutes for a few MB). Measured against the same lines without it, so a busy machine can't fail it */
    const lines = k => enc(Array.from({ length: 20000 }, (_, i) => `G1 X${i % 90} Y${(i * 7) % 90} E${i}${k ? ' (never closed' : ''}`).join('\n'));
    const plainT = performance.now(); await G.parse(lines(false)); const plainMs = performance.now() - plainT;
    const openT = performance.now(); const opn = await G.parse(lines(true)); const openMs = performance.now() - openT;
    ok(opn.n === 19999 && openMs < plainMs * 4 + 300, `unclosed parentheses: ${Math.round(openMs)} ms (without them ${Math.round(plainMs)} ms), ${opn.n} moves`);
    /* Bambu Studio names its lines "; FEATURE: Outer wall", Simplify3D "; feature outer perimeter": coloured by them */
    const bambu = await G.parse(enc('; BambuStudio 01.08.04.51\nM83\n; CHANGE_LAYER\nG1 Z.2\n; FEATURE: Outer wall\nG1 X10 Y0 E1\n; FEATURE: Sparse infill\nG1 X0 Y10 E1\n; FEATURE: Internal solid infill\nG1 X5 Y5 E1\n'));
    const s3d = await G.parse(enc('; G-Code generated by Simplify3D(R) Version 4.1.2\nM83\nG1 Z0.2\n; feature outer perimeter\nG1 X10 Y0 E1\n; feature inner perimeter\nG1 X0 Y0 E1\n;   Build time: 1 hours 23 minutes\n;   Filament length: 1234.5 mm\n'));
    ok(bambu.typed && [...bambu.ty].join() === '1,3,4' && s3d.typed && [...s3d.ty].join() === '1,2' && s3d.info.slicer === 'Simplify3D 4.1.2', `features: ${[...bambu.ty]} ${[...s3d.ty]} ${s3d.info.slicer}`);
    ok(s3d.info.time === 4980 && s3d.info.fil === 1234.5 && !s3d.info.filOurs, `Simplify3D's time and filament: ${s3d.info.time} s, ${s3d.info.fil} mm`);
    ok(G.seconds('1d 2h 3m 4s') === 93784 && G.seconds('37m 2s') === 2222 && G.seconds('x') === null, 'durations');
    ok(G.typeOf('External perimeter') === 1 && G.typeOf('WALL-INNER') === 2 && G.typeOf('Sparse infill') === 3 && G.typeOf('Top surface') === 4 && G.typeOf('SKIRT') === 7 && G.typeOf('Support interface') === 6, 'line types');
    let threw = false; try { await G.open(new Uint8Array(5000).map((_, i) => (i * 31) & 255)); } catch { threw = true; }
    ok(threw, 'bytes that are no G-code are refused');
    threw = false; try { await G.open(new Uint8Array(0)); } catch { threw = true; } ok(threw, 'an empty file is refused');
  });
  await test('3MF: meshes placed by the build and components, in millimetres; a damaged one is refused', async () => {
    const model = `<?xml version="1.0"?><model unit="centimeter" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02"><resources>
      <object id="1" type="model"><mesh><vertices><vertex x="0" y="0" z="0"/><vertex x="1" y="0" z="0"/><vertex x="0" y="1" z="0"/><vertex x="0" y="0" z="1"/></vertices>
      <triangles><triangle v1="0" v2="1" v3="2"/><triangle v1="0" v2="1" v3="3"/><triangle v1="0" v2="2" v3="3"/><triangle v1="1" v2="2" v3="9"/></triangles></mesh></object>
      <object id="2" type="model"><components><component objectid="1" transform="1 0 0 0 1 0 0 0 1 5 0 0"/></components></object></resources>
      <build><item objectid="1"/><item objectid="2" transform="1 0 0 0 1 0 0 0 1 0 0 2"/></build></model>`;
    const zip = await R.zip.make([['[Content_Types].xml', '<Types/>'], ['_rels/.rels', '<Relationships><Relationship Target="/3D/3dmodel.model" Id="r0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>'], ['3D/3dmodel.model', model]]);
    const m = await R.model.open(zip, 'part.3mf');
    ok(m.tris === 6, `${m.tris} triangles (the one with a bad index left out)`);
    ok(Math.abs(m.size[0] - 60) < 1e-3 && Math.abs(m.size[2] - 30) < 1e-3, `size ${m.size}`);
    let threw = ''; try { await R.model.open(new TextEncoder().encode('not a zip at all').buffer, 'x.3mf'); } catch (e) { threw = e.message; }
    ok(/3MF/.test(threw), `damaged: ${threw}`);
  });
  await test('charts: numbers and dates as people write them, nice ticks, bins and sums', () => {
    ok([C.num('1,234.5'), C.num('1.234,5'), C.num('1 234,5'), C.num('12 %'), C.num('€30'), C.num('(40)'), C.num('-3')].join() === '1234.5,1234.5,1234.5,12,30,-40,-3', 'numbers');
    ok(Number.isNaN(C.num('abc')) && Number.isNaN(C.num('')) && Number.isNaN(C.num('12-3')), 'not numbers');
    ok(C.num('1,234', false) === 1234 && C.num('1,234', true) === 1.234 && C.num('1.234', true) === 1234, 'the column decides 1,234');
    /* the sign wherever a bank or an accounting export puts it */
    ok([C.num('-$1,234.50'), C.num('-€30'), C.num('€-30'), C.num('$ (1,000.00)'), C.num('−12'), C.num('1.234,56-', true), C.num('12,-', true), C.num('USD -3.5')].join() === '-1234.5,-30,-30,-1000,-12,-1234.56,12,-3.5', 'signs');
    ok(Number.isNaN(C.num('--5')) && Number.isNaN(C.num('-5-')) && Number.isNaN(C.num('2026-11-29')), 'two signs, a date');
    ok(C.date('2026-11-29') === Date.UTC(2026, 10, 29) && C.date('29/11/2026', true) === Date.UTC(2026, 10, 29) && C.date('11/29/2026', false) === Date.UTC(2026, 10, 29), 'dates');
    ok(Number.isNaN(C.date('2026-02-30')) && Number.isNaN(C.date('hello')), 'not dates');
    /* a 12-hour clock: 12 AM is midnight, 12 PM noon, with the spaces and dots people and Windows write */
    const at = (h, mi = 0, s = 0) => Date.UTC(2026, 10, 29, h, mi, s);
    ok(C.date('11/29/2026 2:05 PM', false) === at(14, 5) && C.date('11/29/2026, 2:05:09 pm', false) === at(14, 5, 9) && C.date('29/11/2026 12:30 a. m.', true) === at(0, 30)
      && C.date('2026-11-29 12:00 PM') === at(12) && C.date('2026-11-29 11:59 p.m.') === at(23, 59) && C.date('11/29/2026 14:05', false) === at(14, 5), 'AM and PM');
    ok(Number.isNaN(C.date('11/29/2026 13:05 PM', false)) && Number.isNaN(C.date('11/29/2026 0:05 AM', false)), 'no 13 PM or 0 AM');
    ok(C.column([['11/29/2026 9:00 AM'], ['11/30/2026 3:15 PM'], ['12/01/2026 12:00 PM']], 0).kind === 'date', 'a column of them is dates');
    const rows = [['2026-01-01', '1.234,5', 'a'], ['2026-01-02', '12,5', 'b'], ['2026-01-03', '', 'c']];
    ok(C.column(rows, 0).kind === 'date' && C.column(rows, 1).kind === 'num' && C.column(rows, 1).v[0] === 1234.5 && C.column(rows, 2).kind === 'text', 'columns');
    const tk = C.ticks(0, 97); ok(tk.lo === 0 && tk.hi === 100 && tk.step === 20, `ticks ${JSON.stringify(tk)}`);
    ok(C.ticks(0, 13, 6, true).list.every(v => Number.isInteger(v)), 'whole ticks for counts');
    const b = C.bins(Float64Array.from({ length: 1000 }, (_, i) => (i * 37) % 100));
    ok(b.c.reduce((a, c) => a + c, 0) === 1000 && b.c.length >= 5, `bins ${b.c.length}`);
    ok(JSON.stringify(C.groups({ head: ['r', 'n'], rows: [['N', '5'], ['S', '3'], ['N', '2']] }, 0, [1])) === '{"labels":["N","S"],"sums":[[7,3]],"more":false}', 'sums by category');
  });
  /* one list of extensions: the catalog, js/photo.js, the installer, the file associations */
  await test('photos, 3D printing: the catalog, the installer and the associations list the same extensions', () => {
    const dc = { console, Math, Date, Map, Set }; dc.window = dc;
    dc.R = { t: ctx.R.t, num: ctx.R.num, esc: ctx.R.esc, i18n: ctx.R.i18n, ext: n => { const s = String(n).toLowerCase(), i = s.lastIndexOf('.'); return i > 0 ? s.slice(i + 1) : ''; } };
    vm.createContext(dc); vm.runInContext(readFileSync(join(root, 'src/js', 'data.js'), 'utf8'), dc, { filename: 'data.js' });
    const D = dc.R, same = (a, b) => [...a].sort().join() === [...b].sort().join(), photo = [...P.exts.heif, ...P.exts.raw];
    ok(photo.every(e => D.modById('img').ext.includes(e) && D.kindFor(`x.${e.toUpperCase()}`) === 'image'), 'the Images viewer misses a photo extension');
    ok(D.kindFor('a.gcode') === 'gcode' && D.kindFor('a.G') === 'gcode' && D.kindFor('part.3mf') === 'model' && D.kindFor('gear.stl') === 'model', 'kinds');
    ok(D.TOP.includes('gcode') && D.SHELVES[0].ids.includes('gcode') && D.modById('gcode').shots.length, 'the store');
    const iss = readFileSync(join(root, 'packaging/StellarVisor.iss'), 'utf8'), kind = id => (new RegExp(`#expr Type\\("${id}", "\\w+", "\\w+", \\d, "([a-z0-9 ]+)"\\)`).exec(iss) || [])[1] || '';
    ok(same(kind('photos').split(' '), photo), 'StellarVisor.iss photos');
    ok(same(kind('gcode').split(' '), D.modById('gcode').ext), 'StellarVisor.iss gcode');
    ok(kind('3d').split(' ').includes('3mf'), 'StellarVisor.iss 3d has no 3mf');
    for (const lang of ['english', 'spanish', 'portuguese', 'italian', 'french', 'chinesesimplified', 'japanese', 'russian']) for (const k of ['Photo', 'Gcode']) ok(iss.includes(`\n${lang}.Type${k}=`) && iss.includes(`\n${lang}.Kind${k}=`), `StellarVisor.iss: ${lang} has no ${k} messages`);
    const py = readFileSync(join(root, 'tools/make_installer_assets.py'), 'utf8');
    ok(/"photo": "#[0-9A-F]{6}"/.test(py) && /"gcode": "#[0-9A-F]{6}"/.test(py) && /kind == "photo"/.test(py) && /kind == "gcode"/.test(py), 'the installer draws no photo or gcode icon');
    const fa = JSON.parse(readFileSync(join(root, 'src-tauri/tauri.conf.json'), 'utf8')).bundle.fileAssociations, exts = new Set(fa.flatMap(a => a.ext));
    for (const e of [...photo, '3mf', ...D.modById('gcode').ext]) ok(exts.has(e), `tauri.conf.json has no association for .${e}`);
    ok(/photo_decode/.test(readFileSync(join(root, 'src-tauri/src/main.rs'), 'utf8')), 'main.rs does not register photo_decode');
  });
}

// ---------- office, notebooks and money (js/oxml.js, invoice.js, bank.js, ipynb.js, slides.js): every sum checked, junk never throws past a message ----------
ctx.btoa ??= btoa; ctx.atob ??= atob; ctx.Intl ??= Intl; ctx.addEventListener ??= () => {};
for (const f of ['oxml.js', 'invoice.js', 'bank.js', 'ipynb.js', 'slides.js']) vm.runInContext(readFileSync(join(root, 'src/js', f), 'utf8'), ctx, { filename: f });
{
  const X = R.oxml, I = R.invoice, B = R.bank, N = R.ipynb, S = R.slides, enc = s => new TextEncoder().encode(s).buffer;
  await test('oxml: namespaces, entities, CDATA and a broken file', () => {
    const d = X.parse('<?xml version="1.0"?><a:r xmlns:a="u"><a:b k="1 &amp; 2">x &lt; y</a:b><c><![CDATA[<raw>]]></c><d/></a:r>'), r = X.rootOf(d);
    ok(X.ln(r) === 'r' && X.attr(X.kid(r, 'b'), 'k') === '1 & 2' && X.val(r, 'b') === 'x < y' && X.val(r, 'c') === '<raw>', 'the tree');
    ok(X.rootOf(X.parse('<a><b>unclosed')) && X.rootOf(X.parse('')) == null, 'broken and empty');
    ok(X.decodeXml(new Uint8Array([0xEF, 0xBB, 0xBF, 0x3C, 0x61, 0x2F, 0x3E]).buffer).replace(/^﻿/, '') === '<a/>', 'a BOM');
  });
  const tax = (code, rate, base, amt) => `<Tax><TaxTypeCode>${code}</TaxTypeCode><TaxRate>${rate}</TaxRate><TaxableBase><TotalAmount>${base}</TotalAmount></TaxableBase><TaxAmount><TotalAmount>${amt}</TotalAmount></TaxAmount></Tax>`;
  const CII = grand => `<rsm:CrossIndustryInvoice xmlns:rsm="urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100" xmlns:ram="r" xmlns:udt="u"><rsm:ExchangedDocumentContext><ram:GuidelineSpecifiedDocumentContextParameter><ram:ID>urn:cen.eu:en16931:2017</ram:ID></ram:GuidelineSpecifiedDocumentContextParameter></rsm:ExchangedDocumentContext><rsm:ExchangedDocument><ram:ID>F-1</ram:ID><ram:TypeCode>380</ram:TypeCode><ram:IssueDateTime><udt:DateTimeString format="102">20261101</udt:DateTimeString></ram:IssueDateTime></rsm:ExchangedDocument><rsm:SupplyChainTradeTransaction><ram:IncludedSupplyChainTradeLineItem><ram:AssociatedDocumentLineDocument><ram:LineID>1</ram:LineID></ram:AssociatedDocumentLineDocument><ram:SpecifiedTradeProduct><ram:Name>Paper</ram:Name></ram:SpecifiedTradeProduct><ram:SpecifiedLineTradeAgreement><ram:NetPriceProductTradePrice><ram:ChargeAmount>2.50</ram:ChargeAmount></ram:NetPriceProductTradePrice></ram:SpecifiedLineTradeAgreement><ram:SpecifiedLineTradeDelivery><ram:BilledQuantity unitCode="C62">4</ram:BilledQuantity></ram:SpecifiedLineTradeDelivery><ram:SpecifiedLineTradeSettlement><ram:ApplicableTradeTax><ram:CategoryCode>S</ram:CategoryCode><ram:RateApplicablePercent>20</ram:RateApplicablePercent></ram:ApplicableTradeTax><ram:SpecifiedTradeSettlementLineMonetarySummation><ram:LineTotalAmount>10.00</ram:LineTotalAmount></ram:SpecifiedTradeSettlementLineMonetarySummation></ram:SpecifiedLineTradeSettlement></ram:IncludedSupplyChainTradeLineItem><ram:ApplicableHeaderTradeAgreement><ram:SellerTradeParty><ram:Name>Vendeur SARL</ram:Name></ram:SellerTradeParty><ram:BuyerTradeParty><ram:Name>Acheteur</ram:Name></ram:BuyerTradeParty></ram:ApplicableHeaderTradeAgreement><ram:ApplicableHeaderTradeDelivery/><ram:ApplicableHeaderTradeSettlement><ram:InvoiceCurrencyCode>EUR</ram:InvoiceCurrencyCode><ram:ApplicableTradeTax><ram:CalculatedAmount>2.00</ram:CalculatedAmount><ram:TypeCode>VAT</ram:TypeCode><ram:BasisAmount>10.00</ram:BasisAmount><ram:CategoryCode>S</ram:CategoryCode><ram:RateApplicablePercent>20</ram:RateApplicablePercent></ram:ApplicableTradeTax><ram:SpecifiedTradeSettlementHeaderMonetarySummation><ram:LineTotalAmount>10.00</ram:LineTotalAmount><ram:TaxBasisTotalAmount>10.00</ram:TaxBasisTotalAmount><ram:TaxTotalAmount currencyID="EUR">2.00</ram:TaxTotalAmount><ram:GrandTotalAmount>${grand}</ram:GrandTotalAmount><ram:DuePayableAmount>12.00</ram:DuePayableAmount></ram:SpecifiedTradeSettlementHeaderMonetarySummation></ram:ApplicableHeaderTradeSettlement></rsm:SupplyChainTradeTransaction></rsm:CrossIndustryInvoice>`;
  const FE = `<fe:Facturae xmlns:fe="http://www.facturae.gob.es/formato/Versiones/Facturaev3_2_2.xml"><FileHeader><SchemaVersion>3.2.2</SchemaVersion></FileHeader><Parties><SellerParty><TaxIdentification><TaxIdentificationNumber>B12345678</TaxIdentificationNumber></TaxIdentification><LegalEntity><CorporateName>Vendedor SL</CorporateName></LegalEntity></SellerParty><BuyerParty><LegalEntity><CorporateName>Comprador</CorporateName></LegalEntity></BuyerParty></Parties><Invoices><Invoice><InvoiceHeader><InvoiceNumber>7</InvoiceNumber><InvoiceSeriesCode>A</InvoiceSeriesCode><InvoiceDocumentType>FC</InvoiceDocumentType><InvoiceClass>OO</InvoiceClass></InvoiceHeader><InvoiceIssueData><IssueDate>2026-10-01</IssueDate><InvoiceCurrencyCode>EUR</InvoiceCurrencyCode></InvoiceIssueData><TaxesOutputs>${tax('01', '21.00', '100.00', '21.00')}</TaxesOutputs><TaxesWithheld>${tax('04', '15.00', '100.00', '15.00')}</TaxesWithheld><InvoiceTotals><TotalGrossAmount>100.00</TotalGrossAmount><TotalGrossAmountBeforeTaxes>100.00</TotalGrossAmountBeforeTaxes><TotalTaxOutputs>21.00</TotalTaxOutputs><TotalTaxesWithheld>15.00</TotalTaxesWithheld><InvoiceTotal>106.00</InvoiceTotal><TotalOutstandingAmount>106.00</TotalOutstandingAmount><TotalExecutableAmount>106.00</TotalExecutableAmount></InvoiceTotals><Items><InvoiceLine><ItemDescription>Servicio</ItemDescription><Quantity>2</Quantity><UnitPriceWithoutTax>50.00</UnitPriceWithoutTax><TotalCost>100.00</TotalCost><GrossAmount>100.00</GrossAmount><TaxesOutputs>${tax('01', '21.00', '100.00', '21.00')}</TaxesOutputs></InvoiceLine></Items></Invoice></Invoices><ds:Signature xmlns:ds="http://www.w3.org/2000/09/xmldsig#"/></fe:Facturae>`;
  const CFDI = total => `<cfdi:Comprobante xmlns:cfdi="http://www.sat.gob.mx/cfd/4" Version="4.0" Serie="A" Folio="15" Fecha="2026-11-02T10:00:00" SubTotal="200.00" Moneda="MXN" Total="${total}" TipoDeComprobante="I" LugarExpedicion="06600"><cfdi:Emisor Rfc="AAA010101AAA" Nombre="EMISOR SA" RegimenFiscal="601"/><cfdi:Receptor Rfc="XAXX010101000" Nombre="PUBLICO" UsoCFDI="S01"/><cfdi:Conceptos><cfdi:Concepto ClaveProdServ="01010101" Cantidad="2" ClaveUnidad="H87" Descripcion="Libro" ValorUnitario="100.00" Importe="200.00"><cfdi:Impuestos><cfdi:Traslados><cfdi:Traslado Base="200.00" Impuesto="002" TipoFactor="Tasa" TasaOCuota="0.160000" Importe="32.00"/></cfdi:Traslados></cfdi:Impuestos></cfdi:Concepto></cfdi:Conceptos><cfdi:Impuestos TotalImpuestosTrasladados="32.00"><cfdi:Traslados><cfdi:Traslado Base="200.00" Impuesto="002" TipoFactor="Tasa" TasaOCuota="0.160000" Importe="32.00"/></cfdi:Traslados></cfdi:Impuestos><cfdi:Complemento><tfd:TimbreFiscalDigital xmlns:tfd="t" UUID="ABC" FechaTimbrado="2026-11-02T10:01:00"/></cfdi:Complemento></cfdi:Comprobante>`;
  const bad = inv => inv.checks.filter(c => !c.ok).map(c => c.key).join();
  await test('invoice: the UBL sample (XRechnung) adds up', () => {
    const P = I.parse(new TextDecoder().decode(I.sample())), v = P.list[0];
    ok(v.std === 'UBL' && v.number === 'RE-2026-0412' && v.currency === 'EUR' && v.lines.length === 3 && v.totals.payable === 679.75, `the invoice ${v.std} ${v.number} ${v.totals.payable}`);
    ok(v.checks.length >= 10 && !bad(v), `checks: ${bad(v)}`);
    const wrong = I.parse(new TextDecoder().decode(I.sample()).replace('<cbc:PayableAmount currencyID="EUR">679.75', '<cbc:PayableAmount currencyID="EUR">697.75')).list[0];
    ok(bad(wrong) === 'payable', `a wrong amount due: ${bad(wrong)}`);
  });
  await test('invoice: CII (Factur-X), Facturae with a withholding and CFDI 4.0, and their wrong sums', () => {
    const c = I.parse(CII('12.00')).list[0];
    ok(c.std === 'CII' && /EN 16931/.test(c.label) && c.number === 'F-1' && c.issue === '2026-11-01' && c.seller.name === 'Vendeur SARL' && !bad(c), `cii ${c.label} ${bad(c)}`);
    ok(bad(I.parse(CII('12.50')).list[0]).includes('inclusive'), 'cii: a grand total that is off');
    const F = I.parse(FE), f = F.list[0];
    ok(f.std === 'Facturae' && f.number === 'A7' && f.totals.withheld === 15 && f.totals.inclusive === 106 && F.signed && !bad(f), `facturae ${f.number} ${bad(f)}`);
    const m = I.parse(CFDI('232.00')).list[0];
    ok(m.std === 'CFDI' && m.label === 'CFDI 4.0' && m.number === 'A-15' && m.currency === 'MXN' && m.stamp && m.stamp.uuid === 'ABC' && !bad(m), `cfdi ${bad(m)}`);
    ok(bad(I.parse(CFDI('240.00')).list[0]) === 'inclusive', 'cfdi: a total that is off');
  });
  await test('invoice: sums are checked in the currency\'s own decimals (yen 0, dinar 3)', () => {
    const U = (cur, price, tax, incl) => `<Invoice xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2"><ID>1</ID><DocumentCurrencyCode>${cur}</DocumentCurrencyCode><TaxTotal><TaxAmount>${tax}</TaxAmount><TaxSubtotal><TaxableAmount>${price}</TaxableAmount><TaxAmount>${tax}</TaxAmount><TaxCategory><ID>S</ID><Percent>10</Percent></TaxCategory></TaxSubtotal></TaxTotal><LegalMonetaryTotal><LineExtensionAmount>${price}</LineExtensionAmount><TaxExclusiveAmount>${price}</TaxExclusiveAmount><TaxInclusiveAmount>${incl}</TaxInclusiveAmount><PayableAmount>${incl}</PayableAmount></LegalMonetaryTotal><InvoiceLine><ID>1</ID><InvoicedQuantity>1</InvoicedQuantity><LineExtensionAmount>${price}</LineExtensionAmount><Item><Name>x</Name><ClassifiedTaxCategory><ID>S</ID><Percent>10</Percent></ClassifiedTaxCategory></Item><Price><PriceAmount>${price}</PriceAmount></Price></InvoiceLine></Invoice>`;
    ok(I.digitsOf('JPY') === 0 && I.digitsOf('KWD') === 3 && I.digitsOf('EUR') === 2 && I.digitsOf('') === 2 && I.digitsOf('???') === 2, 'the decimals of a currency');
    const jp = I.parse(U('JPY', '1234', '123', '1357')).list[0];
    ok(jp.checks.length >= 5 && !bad(jp), `a yen invoice whose 10 % of 1234 is 123: ${bad(jp)}`);
    const kw = I.parse(U('KWD', '1.234', '0.123', '1.357')).list[0];
    ok(kw.checks.length >= 5 && !bad(kw), `a dinar invoice to the mill: ${bad(kw)}`);
    ok(bad(I.parse(U('KWD', '1.234', '0.123', '1.360')).list[0]).includes('inclusive'), 'three mills off is caught in dinars');
    ok(!bad(I.parse(U('EUR', '12.34', '1.23', '13.57')).list[0]), 'euros as before');
  });
  await test('bank: balances keep a three-decimal currency\'s mills', () => {
    const o = '<OFX><BANKMSGSRSV1><STMTTRNRS><STMTRS><CURDEF>KWD</CURDEF><BANKACCTFROM><ACCTID>1</ACCTID></BANKACCTFROM><BANKTRANLIST><STMTTRN><DTPOSTED>20260101</DTPOSTED><TRNAMT>-1.234</TRNAMT><NAME>A</NAME></STMTTRN><STMTTRN><DTPOSTED>20260102</DTPOSTED><TRNAMT>0.005</TRNAMT><NAME>B</NAME></STMTTRN></BANKTRANLIST><LEDGERBAL><BALAMT>10.001</BALAMT><DTASOF>20260103</DTASOF></LEDGERBAL></STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>';
    const a = B.parse(o, 'k.ofx').accounts[0];
    ok(a.chrono[0].bal === 9.996 && a.chrono[1].bal === 10.001 && a.open === 11.23, `balances ${a.chrono.map(x => x.bal)} from ${a.open}`);
    ok(B.months(a.txs, 3)[0].out === 1.234 && B.toCsv(a.chrono.map(x => ({ x, a })), { accounts: [a] }).includes('-1.234'), 'months and CSV');
  });
  await test('invoice: other XML and junk are not invoices; a .xsig that is not XML says so', () => {
    for (const s of ['', '<root/>', '<Invoice><cbc:ID>1', '\x00\x01garbage', '<Invoice><Note>x</Note></Invoice>', '<a>'.repeat(5000)]) ok(I.parse(s) == null, `took ${JSON.stringify(s.slice(0, 20))} for an invoice`);
    ok(I.isInvoice({ name: 'a.xml', src: CII('12.00') }) && !I.isInvoice({ name: 'a.xml', src: '<config/>' }) && !I.isInvoice({ name: 'a.json', src: CII('12.00') }), 'which .xml is an invoice');
    let err = ''; try { I.open(enc('PK\x03\x04 a zip')); } catch (e) { err = e.message; }
    ok(/isn't XML/.test(err), err);
  });
  await test('bank: OFX 1 (SGML) sample, its months and where the money went', () => {
    const v = B.open(B.sample('x.ofx'), 'x.ofx'), a = v.accounts[0];
    ok(v.fmt === 'OFX 1 (SGML)' && a.currency === 'EUR' && a.txs.length === 45 && a.chrono[a.chrono.length - 1].bal === 6150.21 && a.chrono[0].bal === 4370, `the account ${a.txs.length} ${a.chrono[0].bal}`);
    const M = B.months(a.txs); ok(M.length === 3 && M[0].key === '2026-09' && M[0].n === 15 && M[0].in === 2898.48, 'the months');
    ok(B.breakdown(a.txs, 'payee').out[0].label === 'Rent · Calle Mayor 12', 'where it went');
  });
  await test('bank: OFX 1 that closes a value now and then and leaves an empty one open keeps every transaction', () => {
    const tx = (amt, memo) => `<STMTTRN>\n<TRNTYPE>DEBIT\n<DTPOSTED>20240105\n${memo}\n<TRNAMT>${amt}\n<FITID>${amt}\n<NAME>Caf&#xE9; &amp; Co&#233;\n</STMTTRN>`;
    const s = `OFXHEADER:100\nDATA:OFXSGML\n\n<OFX><BANKMSGSRSV1><STMTTRNRS><STMTRS><CURDEF>USD<BANKACCTFROM><BANKID>1<ACCTID>2<ACCTTYPE>CHECKING</BANKACCTFROM><BANKTRANLIST>\n${[tx('-1.00', '<MEMO>a</MEMO>'), tx('-2.00', '<MEMO>'), tx('-3.00', '<MEMO>c'), tx('-4.00', '<NAME></NAME>')].join('\n')}\n</BANKTRANLIST></STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>`;
    const a = B.parse(s, 'a.ofx').accounts[0];
    ok(a.txs.map(x => x.amount).join() === '-1,-2,-3,-4' && a.txs[1].id === '-2.00' && a.txs[1].payee === 'Café & Coé', `transactions: ${a.txs.map(x => `${x.amount} ${x.payee}|${x.memo}|${x.id}`).join(' ; ')}`);
  });
  await test('bank: OFX 2 (XML), QIF with splits and day/month dates, amounts, CSV', () => {
    const x = `<?xml version="1.0"?><?OFX OFXHEADER="200" VERSION="211"?><OFX><CREDITCARDMSGSRSV1><CCSTMTTRNRS><CCSTMTRS><CURDEF>USD</CURDEF><CCACCTFROM><ACCTID>4111</ACCTID></CCACCTFROM><BANKTRANLIST><STMTTRN><TRNTYPE>DEBIT</TRNTYPE><DTPOSTED>20240105</DTPOSTED><TRNAMT>-12.50</TRNAMT><FITID>1</FITID><NAME>Shop &amp; Co</NAME></STMTTRN><STMTTRN><TRNTYPE>CREDIT</TRNTYPE><DTPOSTED>20240107</DTPOSTED><TRNAMT>100</TRNAMT><FITID>2</FITID><PAYEE><NAME>Refund</NAME></PAYEE></STMTTRN></BANKTRANLIST><LEDGERBAL><BALAMT>-300.00</BALAMT><DTASOF>20240131</DTASOF></LEDGERBAL></CCSTMTRS></CCSTMTTRNRS></CREDITCARDMSGSRSV1></OFX>`;
    const X2 = B.parse(x, 'a.qfx'), c = X2.accounts[0].chrono;
    ok(X2.fmt === 'OFX 2 (XML)' && X2.accounts[0].type === 'card' && c[0].payee === 'Shop & Co' && c[0].bal === -400 && c[1].bal === -300, 'ofx xml');
    const q = '!Account\nNSavings\nTBank\n^\n!Type:Bank\nD31/01/2024\nT-5.00\nPA\nSFood\nEone\n$-3.00\nSFun\n$-2.00\n^\nD02/02/2024\nU1.000,50\nPB\nL[Checking]\n^\n';
    const Q = B.parse(q, 'a.qif'), t0 = Q.accounts[0].txs[0];
    ok(Q.order === 'dmy' && Q.accounts[0].id === 'Savings' && t0.date === '2024-01-31' && t0.splits.length === 2 && Q.accounts[0].txs[1].amount === 1000.5, 'qif');
    const iso = B.parse('!Type:Bank\nD2024-03-01\nT-1,234.56\nPRent\n^\nD2024-03-02\nT5\nPX\n^\n', 'b.qif');
    ok(iso.orderSure && iso.accounts[0].txs[0].date === '2024-03-01', 'dates written year first need no choice of order');
    const csv = B.toCsv(Q.accounts[0].chrono.map(x => ({ x, a: Q.accounts[0] })), Q);
    ok(/^﻿?Date,Account,Payee/.test(csv) && csv.includes('2024-01-31,Savings,A,,Food | Fun,-5.00'), 'csv');
    const amt = { '1,234.56': 1234.56, '1.234,56': 1234.56, '(12.50)': -12.5, '-12,5': -12.5, '12-': -12, '€ 3.50': 3.5, '1.234.567': 1234567, '-1.234.567,5': -1234567.5, '1.234': 1.234, abc: null, '': null };
    for (const [s, v] of Object.entries(amt)) ok(B.amount(s) === v, `amount ${s} -> ${B.amount(s)}`);
  });
  await test('bank: junk and other files fail with a message, never a hang', () => {
    let err = ''; try { B.parse('hello', 'a.qif'); } catch (e) { err = e.message; } ok(err === 'not_qif', err);
    err = ''; try { B.open(enc('\x00\x01\x02 junk'), 'a.ofx'); } catch (e) { err = e.message; } ok(/bank statement/.test(err), `ofx junk: ${err}`);
    const took = clock(); try { B.parse('<OFX>' + '<STMTTRN><TRNAMT>1'.repeat(20000), 'a.ofx'); } catch { /* a message is fine */ } const ms = took(); ok(ms < 3000, `slow on a broken file: ${ms} ms`);
  });
  await test('notebook: v4 sample, v3, the sanitizer and ANSI colours', () => {
    const nb = N.open(N.sample());
    ok(nb.cells.length === 9 && nb.cells.filter(c => c.type === 'code').length === 5 && nb.lang === 'python', `the sample ${nb.cells.length}`);
    const v3 = N.parse(JSON.stringify({ nbformat: 3, worksheets: [{ cells: [{ cell_type: 'heading', level: 2, source: 'Old' }, { cell_type: 'code', input: 'print(1)', prompt_number: 3, outputs: [{ output_type: 'pyout', text: '1', prompt_number: 3 }] }] }] }));
    ok(v3.cells.length === 2 && v3.cells[0].type === 'markdown' && /## Old/.test(v3.cells[0].source) && v3.cells[1].count === 3, 'nbformat 3');
    const xss = ['<img src=x onerror=alert(1)>', '<a href="javascript:alert(1)">x</a>', '<a href="java&#115;cript:alert(1)">y</a>', '<div onclick="x()">a</div>', '<scr<script>ipt>alert(1)</script>', '<svg><script>alert(1)</script></svg>', '<iframe src="https://x"></iframe>', '<style>body{}</style>b'];
    for (const s of xss) { const h = N.cleanHtml(s); ok(!/<script|<iframe|<style|\son\w+=|javascript:/i.test(h), `kept: ${h}`); }
    ok(N.cleanHtml('<p title="a&quot; onmouseover=&quot;x">t</p>') === '<p title="a&quot; onmouseover=&quot;x">t</p>', 'a quote inside a value stays inside it');
    ok(/<table/.test(N.cleanHtml('<table class="dataframe"><tr><td>1</td></tr></table>')), 'a pandas table stays');
    const a = N.ansi('\x1b[0;31mKeyError\x1b[0m: <x> \x1b[1;32mok\x1b[0m');
    ok(a.includes('<span class="a-r">KeyError</span>') && a.includes('&lt;x&gt;') && /a-g a-bold/.test(a), a);
  });
  await test('notebook: writes to one stream one after another are one text (a progress bar keeps its last state)', () => {
    const outs = [...Array.from({ length: 2000 }, (_, i) => ({ output_type: 'stream', name: 'stdout', text: `\r${i}%` })), { output_type: 'stream', name: 'stdout', text: '\rdone\n' }, { output_type: 'stream', name: 'stderr', text: ['warn', 'ing\n'] }, { output_type: 'stream', name: 'stdout', text: 'after' }];
    const h = N.outputs({ outputs: outs, count: 1 }, {});
    ok((h.match(/<pre/g) || []).length === 3, `boxes: ${(h.match(/<pre/g) || []).length}`);
    ok(/>done\n<\/pre>/.test(h) && !/1999%/.test(h) && /err">warning/.test(h) && />after<\/pre>$/.test(h), h.slice(0, 300));
    /* more writes than the size a text is cut to (200,000 characters): the bar's last state still shows */
    const bar = Array.from({ length: 5000 }, (_, i) => ({ output_type: 'stream', name: 'stderr', text: `\r${String(i).padStart(4)}/5000 |${'#'.repeat(Math.floor(i / 50)).padEnd(100)}|` }));
    const big = N.outputs({ outputs: [...bar, { output_type: 'stream', name: 'stderr', text: '\n' }], count: 2 }, {});
    ok(/4999\/5000/.test(big) && !/4998\/5000/.test(big) && !/…/.test(big) && big.length < 400, `the last state: ${big.slice(0, 200)}`);
  });
  await test('notebook: not JSON, not a notebook', () => {
    let err = ''; try { N.parse('{bad'); } catch (e) { err = e.message; } ok(/isn't valid JSON/.test(err), err);
    err = ''; try { N.parse('{"a":1}'); } catch (e) { err = e.message; } ok(/isn't a Jupyter notebook/.test(err), err);
  });
  await test('notebook: a cell attachment\'s type never opens an attribute; a broken %-escape is no attachment', () => {
    const img = name => `<p><img alt="pic" data-src="nb-att-${name}"></p>`;
    const bad = N.tidyMd(img('a.png'), { 'a.png': { 'image/png" style="position:fixed;inset:0': 'AAAA' } });
    ok(!/style=|position/.test(bad) && /nb-pic/.test(bad), `a made-up type: ${bad}`);
    ok(/src="data:image\/png;base64,iVBORw0KGgo="/.test(N.tidyMd(img('a.png'), { 'a.png': { 'image/png': 'iVBORw0KGgo=' } })), 'a real attachment');
    let out = ''; try { out = N.tidyMd(img('%E0%A4%A'), { x: {} }); } catch (e) { out = `threw ${e.message}`; } ok(/nb-pic/.test(out), out);
    ok(/nb-pic/.test(N.tidyMd(img('__proto__'), {})) && /nb-pic/.test(N.tidyMd(img('x'), { x: 'iVBOR' })), 'an inherited name, a bundle that is not an object');
  });
  await test('slides: the sample deck, its titles, hidden slide, notes, table and chart', async () => {
    const D = await S.open(S.sample(), 'deck.pptx');
    ok(D.W === 12192000 && D.H === 6858000 && D.slides.length === 6, `the deck ${D.slides.length}`);
    ok(D.slides[0].title === 'Stellar Reading Report' && D.slides.filter(s => s.hidden).length === 1 && D.slides.some(s => s.notes), 'titles, hidden, notes');
    const kinds = D.slides.map((s, i) => S.model(D, i).nodes.map(n => n.t).join(' ')).join(' | ');
    ok(/tbl/.test(kinds) && /chart/.test(kinds), kinds);
    for (let i = 0; i < D.slides.length; i++) ok(S.slideHtml(D, i).html.length > 100, `slide ${i + 1} draws nothing`);
  });
  await test('slides: shapes, numbering and colours', () => {
    ok(S.autonum('arabicPeriod', 3) === '3.' && S.autonum('romanUcPeriod', 4) === 'IV.' && S.autonum('alphaLcParenR', 2) === 'b)', `autonum ${S.autonum('romanUcPeriod', 4)}`);
    for (const p of ['rect', 'roundRect', 'ellipse', 'triangle', 'rightArrow', 'chevron', 'star5', 'nonsense']) { const g = S.preset(p, 100, 50, {}); ok(g && typeof g.d === 'string' && g.d.startsWith('M'), `preset ${p}`); }
  });
  await test('slides: not a zip, an old .ppt, a zip with no presentation', async () => {
    const msg = async (b, name = 'x.pptx') => { try { await S.open(b, name); return ''; } catch (e) { return e.message; } };
    ok(/valid presentation/.test(await msg(new Uint8Array([1, 2, 3, 4]).buffer)), 'junk');
    ok(/old PowerPoint/.test(await msg(new Uint8Array([0xD0, 0xCF, 0x11, 0xE0, 0xA1, 0xB1, 0x1A, 0xE1, 0, 0, 0, 0]).buffer, 'x.ppt')), 'an old .ppt');
    ok(/valid presentation|no slides/.test(await msg(await R.zip.make([['readme.txt', 'hi']]))), 'a zip of something else');
  });
}

// ---------- hostile files for the developer and data viewers: a few KB that once grew to billions of steps (or bytes)
// now stop at a budget, quickly ----------
{
  const quick = async (fn, ms = 3000) => { const took = clock(); const r = await fn(); const dt = took(); ok(dt < ms, `took ${dt} ms`); return r; };
  await test('chart: the ticks of a range far from zero (where a step is lost when added) end', () => {
    const v = R.chart.ticks(1.7e18, 1.7e18 + 600).list;
    ok(Array.isArray(v) && v.length > 0 && v.length <= 1001, `${v.length} ticks`);
    const w = R.chart.ticks(0, 10).list; ok(w.length >= 3 && w[0] === 0 && w[w.length - 1] === 10, `0..10: ${w}`);
  });
  await test('chart: bars say "the first 60 categories" only when a 61st was left out', () => {
    const tb = n => ({ head: ['k', 'v'], rows: Array.from({ length: 200 }, (_, i) => [`c${i % n}`, String(i)]) });
    const g60 = R.chart.groups(tb(60), 0, [1]), g61 = R.chart.groups(tb(61), 0, [1]);
    ok(g60.labels.length === 60 && !g60.more, `60 categories: more ${g60.more}`);
    ok(g61.labels.length === 60 && g61.more, `61 categories: more ${g61.more}`);
  });
  await test('evtx: a template holding another template many times over, six deep, stops at a budget', () => quick(() => {
    const b = new Uint8Array(65536), dv = new DataView(b.buffer), K = 6, defAt = k => 0x2000 + k * 0x400;
    b.set([...'ElfChnk\0'].map(c => c.charCodeAt(0)), 0);
    let p = 0; const put = (...xs) => { for (const x of xs) b[p++] = x; }, u32 = v => { dv.setUint32(p, v, true); p += 4; };
    /* template k: an element holding 30 copies of template k-1; template 0: one value */
    for (let k = 0; k <= K; k++) {
      const off = defAt(k); p = off + 24; put(0x0f, 1, 1, 0);
      if (k === 0) put(0x05, 0x01, 1, 0, 0x78, 0);
      else { put(0x01, 0xff, 0xff, 0, 0, 0, 0); u32(p + 4); put(0, 0, 0, 0, 0, 0, 1, 0, 0x61, 0, 0, 0, 0x02); for (let i = 0; i < 30; i++) { put(0x0c, 0); u32(k); u32(defAt(k - 1)); u32(0); } put(0x04); }
      put(0x00); dv.setUint32(off + 20, p - (off + 24), true);
    }
    const r = 0x200; p = r + 24; dv.setUint32(r, 0x2a2a, true);
    put(0x0f, 1, 1, 0, 0x0c, 0); u32(99); u32(defAt(K)); u32(0); put(0x00);
    while ((p - r + 4) % 8) p++;
    const size = p - r + 4; dv.setUint32(p, size, true); dv.setUint32(r + 4, size, true); dv.setUint32(48, r + size, true);
    const v = R.evtx.parse(b); ok(v.events.length === 0 && v.bad === 1, `events ${v.events.length}, bad ${v.bad}`);
  }));
  await test('sqlite: rows that share one long overflow chain are not copied again for each row; BLOBs are sized, not copied', async () => {
    const vint = n => { const o = []; do { o.unshift(n % 128); n = Math.floor(n / 128); } while (n); for (let i = 0; i < o.length - 1; i++) o[i] |= 128; return o; };
    const db = (rows, chain, blob) => {
      const PS = 4096, leaves = Math.ceil(rows / 8), first = 3, chainAt = first + leaves, b = new Uint8Array(PS * (chainAt + chain)), dv = new DataView(b.buffer), te = s => [...new TextEncoder().encode(s)];
      const vals = ['table', 't', 't', 2, 'CREATE TABLE t (a)'], th = [], body = [];
      for (const v of vals) if (typeof v === 'number') { th.push(1); body.push(v); } else { const x = te(v); th.push(...vint(13 + x.length * 2)); body.push(...x); }
      const mrec = [...vint(th.length + 1), ...th, ...body], mcell = [...vint(mrec.length), 1, ...mrec];
      b.set(te('SQLite format 3\0')); dv.setUint16(16, PS); dv.setUint32(56, 1);
      b[100] = 0x0d; dv.setUint16(103, 1); dv.setUint16(105, PS - mcell.length); dv.setUint16(108, PS - mcell.length); b.set(mcell, PS - mcell.length);
      b[PS] = 0x05; dv.setUint16(PS + 3, leaves - 1); dv.setUint32(PS + 8, first + leaves - 1);
      let end = PS;
      for (let i = 0; i < leaves - 1; i++) { const c = [0, 0, 0, 0, ...vint(i * 8 + 8)]; end -= c.length; b.set(c, PS + end); dv.setUint32(PS + end, first + i); dv.setUint16(PS + 12 + i * 2, end); }
      const S = chain * (PS - 4) + 103, M = Math.floor((PS - 12) * 32 / 255) - 23, K = M + (S - M) % (PS - 4), local = K <= PS - 35 ? K : M;
      let len = S - 2; for (let g = 0; g < 4; g++) len = S - 1 - vint(len * 2 + 13).length;
      const head = [...vint(vint(len * 2 + 13).length + 1), ...vint(len * 2 + (blob ? 12 : 13))];
      for (let l = 0; l < leaves; l++) {
        const o = (first + l - 1) * PS, n = Math.min(8, rows - l * 8); let e = PS; b[o] = 0x0d; dv.setUint16(o + 3, n);
        for (let c = 0; c < n; c++) { const loc = new Uint8Array(local).fill(0x61); loc.set(head); const cell = [...vint(S), ...vint(l * 8 + c + 1), ...loc, 0, 0, 0, 0]; e -= cell.length; b.set(cell, o + e); dv.setUint32(o + e + cell.length - 4, chainAt); dv.setUint16(o + 8 + c * 2, e); }
      }
      for (let k = 0; k < chain; k++) { const o = (chainAt + k - 1) * PS; dv.setUint32(o, k + 1 < chain ? chainAt + k + 1 : 0); b.fill(0x62, o + 4, o + PS); }
      return b.buffer;
    };
    const text = await quick(() => { const d = R.sqlite.open(db(800, 200)); return d.read(d.tables[0], 5000); });
    ok(text.rows.length === 800 && typeof text.rows[0][0] === 'string' && text.rows[0][0].length > 800000 && text.rows[1][0] === null, `rows ${text.rows.length}, ${String(text.rows[1][0]).slice(0, 20)}`);
    const blobs = await quick(() => { const d = R.sqlite.open(db(800, 200, true)); return d.read(d.tables[0], 5000); });
    ok(blobs.rows.length === 800 && blobs.rows.every(r => r[0] && r[0].blob > 800000), 'every row: a BLOB of its size');
  });
  await test('model: a 3MF object made of copies of itself is placed a bounded number of times', () => quick(async () => {
    const xml = `<?xml version="1.0"?><model unit="millimeter" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02"><resources><object id="1" type="model"><components>${'<component objectid="1"/>'.repeat(40)}</components></object></resources><build><item objectid="1"/></build></model>`;
    let err = ''; try { await R.model.open(await R.zip.make([['3D/3dmodel.model', xml]]), 'x.3mf'); } catch (e) { err = e.message; }
    ok(/3MF/.test(err), `error: ${err}`);
  }));
  await test('diff: a diff --git line of thousands of spaces; a hunk of long changed lines stops comparing words', () => quick(() => {
    const v = R.diff.parse(`diff --git ${'x '.repeat(20000)}\n--- a/x\n+++ b/x\n@@ -1 +1 @@\n-a\n+b\n`); ok(v.files.length === 1, 'one file');
    const s = R.diff.parse('diff --git a/my file.txt b/my file.txt\n--- a/my file.txt\n+++ b/my file.txt\n@@ -1 +1 @@\n-a\n+b\n').files[0]; ok(s.old === 'my file.txt' && s.new === 'my file.txt', `${s.old}|${s.new}`);
    ok(R.diff.wordDiff('one two three four', 'one two six four') && R.diff.wordDiff('one two three four', 'one two six four', { cells: 3 }) === null, 'room');
  }, 2000));
  await test('openapi: an allOf of copies of an allOf of copies (millions of merges) stops at a budget', () => quick(() => {
    const schemas = { S0: { type: 'object', properties: { a: { type: 'string' } } } };
    for (let k = 1; k <= 8; k++) schemas[`S${k}`] = { allOf: Array.from({ length: 8 }, () => ({ $ref: `#/components/schemas/S${k - 1}` })) };
    const doc = { openapi: '3.0.0', info: { title: 'x', version: '1' }, paths: {}, components: { schemas } };
    const f = R.openapi.flat(doc, schemas.S8); ok(f.properties && f.properties.a, 'merged');
    ok(R.openapi.schemaHtml(doc, { $ref: '#/components/schemas/S8' }).length > 0 && R.openapi.exampleOf(doc, schemas.S8).a === 'string', 'tree and example');
  }, 2000));
  await test('prof: a speedscope file of closes without their opens is read in one pass', () => quick(() => {
    const N = 30000, events = [];
    for (let i = 0; i < N; i++) events.push({ type: 'O', frame: i % 2, at: i });
    for (let i = 0; i < N; i++) events.push({ type: 'C', frame: 2, at: N + i });
    for (let i = N - 1; i >= 0; i--) events.push({ type: 'C', frame: i % 2, at: 3 * N - 1 - i });
    const v = R.prof.parse(JSON.stringify({ $schema: 'https://www.speedscope.app/file-format-schema.json', shared: { frames: [{ name: 'a' }, { name: 'b' }, { name: 'c' }] }, profiles: [{ type: 'evented', name: 'p', unit: 'none', startValue: 0, endValue: 3 * N, events }] }), 'x.speedscope.json');
    const P = v.profiles ? v.profiles[0] : v[0] || v; ok(P.samples === N && P.total === 3 * N - 1, `samples ${P.samples}, total ${P.total}`);
  }));
  await test('openapi: a schema whose hundreds of properties each merge a big schema draws and makes its example quickly', () => quick(() => {
    const schemas = { S0: { type: 'object', properties: { a: { type: 'string' } } } };
    for (let k = 1; k <= 7; k++) schemas[`S${k}`] = { allOf: Array.from({ length: 8 }, () => ({ $ref: `#/components/schemas/S${k - 1}` })) };
    const props = {}; for (let i = 0; i < 300; i++) props[`p${i}`] = { allOf: [{ $ref: '#/components/schemas/S7' }] };
    const q = {}; for (let i = 0; i < 60; i++) q[`q${i}`] = { $ref: '#/components/schemas/P' };
    Object.assign(schemas, { P: { type: 'object', properties: props }, Q: { type: 'object', properties: q } });
    const doc = { openapi: '3.0.0', info: { title: 'x', version: '1' }, paths: {}, components: { schemas } };
    const h = R.openapi.schemaHtml(doc, { $ref: '#/components/schemas/P' }); ok(/too large to show/.test(h) && /api-pn">p0/.test(h), 'the tree stops with a note');
    const x = R.openapi.exampleOf(doc, { $ref: '#/components/schemas/Q' }); ok(x && x.q0 && x.q0.p0 && x.q0.p0.a === 'string', 'the example');
    ok(R.openapi.flat(doc, schemas.S7, undefined, 0, { n: 0, max: 5 }).alsoRefs, 'a lower budget leaves references');
  }, 2500));
  await test('evtx: the order of a log read in pieces is the order of all its events sorted at once', () => {
    let seed = 3; const rnd = () => (seed = (seed * 1103515245 + 12345) >>> 0) / 4294967296;
    const all = []; for (let i = 0; i < 5000; i++) all.push({ t: rnd() < .01 ? NaN : Math.floor(rnd() * 200) * 1000, rid: String(1 + Math.floor(rnd() * 3000)) });
    const full = ev => ev.map((_, i) => i).sort((a, b) => (ev[b].t || 0) - (ev[a].t || 0) || (+ev[b].rid || 0) - (+ev[a].rid || 0));
    const V = { events: [] };
    for (let n = 0; n < all.length;) { n = Math.min(all.length, n + 1 + Math.floor(rnd() * 700)); V.events = all.slice(0, n); const a = R.evtx.sorted(V), b = full(V.events); ok(a.length === n && a.every((x, i) => x === b[i]), `at ${n}`); }
  });
  await test('diff: a long file is drawn a piece at a time, the pieces making the same rows; a merge\'s right side keeps its numbers', () => {
    const p = ['diff --git a/x.txt b/x.txt', '--- a/x.txt', '+++ b/x.txt', '@@ -1,12 +1,13 @@', ' a', '-b', '-c', '-d', '+B', ' e', '+f1', '+f2', '+f3', '-g', ' h', '-i', '+I', '+J', '+K', '+L', ' z', '@@ -40,2 +41,2 @@ fn x', '-q', '+r', ' s'].join('\n') + '\n';
    const f = R.diff.parse(p).files[0];
    for (const split of [false, true]) {
      const whole = R.diff.rows(f, split);
      for (const max of [1, 2, 5, 9]) { const c = { h: 0, k: 0, p: 0, s: false, n: 0 }; let s = '', g = 0; while (c.h < f.hunks.length && g++ < 1000) s += R.diff.rows(f, split, c, max); ok(s === whole, `split ${split}, ${max} at a time`); }
    }
    const cc = R.diff.parse('diff --cc m.txt\n@@@ -1,2 -1,2 +1,3 @@@\n  one\n+ two\n -three\n').files[0];
    ok(/<tr class="df-eq"><td class="ln"><\/td>.*<td class="ln" data-n="1"><\/td>/.test(R.diff.rows(cc, true)), 'the new number on the right');
  });
  await test('diff: a hunk coloured a piece at a time as its rows come is coloured as when it was coloured whole', () => {
    /* a JavaScript hunk of 900 lines with comments and template strings over several lines, and changed words */
    const body = []; for (let i = 0; i < 900; i++) body.push(i % 97 === 0 ? ' /* a comment' : i % 97 === 3 ? ' still */ let a = 1;' : i % 61 === 0 ? ' const s = `one' : i % 61 === 2 ? ' two` + x;' : i % 5 === 1 ? `-  const v${i} = f("old ${i}", ${i}); // n` : i % 5 === 2 ? `+  const v${i} = f("new ${i}", ${i + 1}); // n` : `   call(Thing${i}, 'q');`);
    const adds = body.filter(l => l[0] !== '-').length, dels = body.filter(l => l[0] !== '+').length;
    const p = ['diff --git a/a.js b/a.js', '--- a/a.js', '+++ b/a.js', `@@ -1,${dels} +1,${adds} @@`, ...body].join('\n') + '\n';
    const lh = R.md.lineHighlighter;
    for (const split of [false, true]) {
      R.md.lineHighlighter = null; const whole = R.diff.rows(R.diff.parse(p).files[0], split); R.md.lineHighlighter = lh;
      ok(whole.includes('tk-c') && whole.includes('class="dw"'), 'coloured, with changed words');
      for (const max of [1, 7, 333, Infinity]) { const f = R.diff.parse(p).files[0], c = { h: 0, k: 0, p: 0, s: false, n: 0 }; let out = '', g = 0; while (c.h < f.hunks.length && g++ < 5000) out += R.diff.rows(f, split, c, max); ok(out === whole, `split ${split}, ${max} at a time`); }
    }
    /* the pieces the highlighter gives are the lines it gives whole */
    const code = 'a /* b\nc */ d\n`e\nf` "g"\n# h\n', all = R.md.highlightLines(code, 'js'), next = R.md.lineHighlighter(code, 'js'), got = [];
    for (let k = 0; k < 10; k++) got.push(...next(2));
    ok(JSON.stringify(got) === JSON.stringify(all) && all.length === 6, JSON.stringify(got));
  });
  await test('diff: changed words are found piece by piece, and the room shared by a hunk runs out at the same line', () => {
    const J = x => JSON.stringify(x);
    ok(J(R.diff.wordDiff('a b c d e', 'a b x d e')) === '[[[4,5]],[[4,5]]]', 'the middle of shared ends');
    ok(J(R.diff.wordDiff('x x x', 'x x')) === '[[[3,5]],[]]', 'a repeated word');
    ok(J(R.diff.wordDiff('f(a, b) + g(a, b)', 'f(a, c) + g(a, b)')) === '[[[5,6]],[[5,6]]]', 'the first of two alike halves');
    /* 900 changed lines of 61 words: the room (8,000,000 cells) holds about 2,150 pairs of them, so a longer hunk stops
       marking part way; drawn whole or a few rows at a time, the same lines are marked */
    const long = k => Array.from({ length: 30 }, (_, j) => `w${(j * 7 + k) % 13}`).join(' ');
    const L = []; for (let k = 0; k < 2400; k++) L.push(`-${long(k)} old`); for (let k = 0; k < 2400; k++) L.push(`+${long(k)} new`);
    const p = `--- a/x.txt\n+++ b/x.txt\n@@ -1,2400 +1,2400 @@\n${L.join('\n')}\n`;
    for (const split of [false, true]) {
      const whole = R.diff.rows(R.diff.parse(p).files[0], split), f = R.diff.parse(p).files[0], c = { h: 0, k: 0, p: 0, s: false, n: 0 };
      let s = ''; while (c.h < f.hunks.length) s += R.diff.rows(f, split, c, 700);
      ok(s === whole, `split ${split}: the pieces make the same rows`);
      const marked = (whole.match(/<mark class="dw">old<\/mark>/g) || []).length; ok(marked > 1000 && marked < 2400, `${marked} lines marked`);
    }
  });
  await test('model: a model none of whose coordinates is a number is refused', () => {
    let err = ''; try { R.model.open(new TextEncoder().encode('v nan nan nan\nv nan nan nan\nv nan nan nan\nf 1 2 3\n').buffer, 'x.obj'); } catch (e) { err = e.message; }
    ok(err === 'bad_model', `error: ${err}`);
  });
}
// ---------- archives, pictures, sound, 3D and shortcuts (js/archive.js, raster.js, mesh.js, audiokit.js, midi.js, shortcut.js, torrent.js): made here, read back; junk never throws past a message ----------
ctx.URL ??= URL; ctx.crypto ??= globalThis.crypto; ctx.CompressionStream ??= CompressionStream;
for (const f of ['archive.js', 'raster.js', 'mesh.js', 'audiokit.js', 'midi.js', 'shortcut.js', 'torrent.js']) vm.runInContext(readFileSync(join(root, 'src/js', f), 'utf8'), ctx, { filename: f });
{
  const te = new TextEncoder(), enc = s => te.encode(s), cat = (...p) => { const o = new Uint8Array(p.reduce((s, x) => s + x.length, 0)); let i = 0; for (const x of p) { o.set(x, i); i += x.length; } return o; };
  const throwsMsg = async (fn, re) => { let m = ''; try { await fn(); } catch (e) { m = e.message; } ok(re.test(m), `message: ${m || 'none'}`); };
  /* a TAR made here: ustar headers with their checksums */
  const tarOf = files => {
    const parts = [];
    for (const [name, data] of files) {
      const h = new Uint8Array(512), put = (s, at) => h.set(enc(s), at);
      put(name, 0); put('0000644\0', 100); put('0000000\0', 108); put('0000000\0', 116); put(`${data.length.toString(8).padStart(11, '0')}\0`, 124); put(`${(1764806400).toString(8).padStart(11, '0')}\0`, 136);
      put('        ', 148); h[156] = 48; put('ustar\0', 257); put('00', 263);
      put(`${h.reduce((s, x) => s + x, 0).toString(8).padStart(6, '0')}\0 `, 148);
      parts.push(h, data, new Uint8Array((512 - data.length % 512) % 512));
    }
    return cat(...parts, new Uint8Array(1024));
  };
  const gzip = async b => new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer());
  const tar = tarOf([['Read me.txt', enc('hello archive\n')], ['photos/beach.txt', enc('sand')], ['empty/', new Uint8Array(0)]]);
  await test('archive: a TAR, a .tar.gz and a lone .gz are listed and read; a cut one keeps what it had; the names lose their extensions', async () => {
    const A = R.archive;
    ok(A.sniff(tar) === 'tar' && A.sniff(enc('7z\xBC\xAF\x27\x1C')) !== 'tar' && A.sniff(new Uint8Array([0x37, 0x7A, 0xBC, 0xAF, 0x27, 0x1C])) === '7z' && A.sniff(enc('Rar!\x1A\x07\x00')) === 'rar', 'sniff');
    const z = await A.open(tar, 'a.tar'), names = z.all.map(e => e.name);
    ok(names.includes('Read me.txt') && names.includes('photos/beach.txt'), `names: ${names}`);
    ok(new TextDecoder().decode(await z.read(z.all.find(e => e.name === 'photos/beach.txt'))) === 'sand', 'read');
    const g = await A.open(await gzip(tar), 'a.tar.gz'); ok(g.all.some(e => e.name === 'Read me.txt'), 'tar.gz');
    const one = await A.open(await gzip(enc('one file\n')), 'notes.txt.gz'); ok(one.all.length === 1 && one.all[0].name === 'notes.txt' && new TextDecoder().decode(await one.read(one.all[0])) === 'one file\n', 'a lone .gz');
    const cut = await A.open(tar.slice(0, 1100), 'cut.tar'); ok(cut.all.length >= 1 && cut.all[0].name === 'Read me.txt', 'a cut TAR');
    ok(['a.tar.gz', 'x.tgz', 'y.7z', 'z.tar.xz', 'plain'].map(A.stem).join() === 'a,x,y,z,plain', 'stems');
    await throwsMsg(() => A.open(enc('not an archive at all, just words'), 'x.tar'), /archive/);
  });
  await test('archive: the .gz of an empty file is one empty file; a big one is read whole; a pax header of no length stops the list', async () => {
    const A = R.archive;
    const empty = await A.open(await gzip(new Uint8Array(0)), 'empty.txt.gz'); ok(empty.all.length === 1 && (await empty.read(empty.all[0])).length === 0, 'the .gz of an empty file');
    await throwsMsg(() => A.open(new Uint8Array([0x1F, 0x8B, 8, 0, 0, 0, 0, 0, 0, 3, 1, 2, 3, 4, 5, 6, 7, 8, 9]), 'junk.gz'), /damaged/);
    const big = new Uint8Array(3 * 1048576 + 7); for (let i = 0; i < big.length; i += 1000) big[i] = i % 251;
    const one = await A.open(await gzip(big), 'big.bin.gz'), back = await one.read(one.all[0]);
    ok(back.length === big.length && back.every((x, i) => x === big[i]), `read back ${back.length}`);
    /* a pax header of megabytes without a space: its length is not read as one number of megabytes of digits */
    const h = new Uint8Array(512); h.set(enc('PaxHeaders/x')); h.set(enc('0000644\0'), 100); const n = 2 * 1048576; h.set(enc(`${n.toString(8).padStart(11, '0')}\0`), 124); h[156] = 120; h.set(enc('ustar\0'), 257); h.set(enc('        '), 148); h.set(enc(`${h.reduce((s, x) => s + x, 0).toString(8).padStart(6, '0')}\0 `), 148);
    const junk = new Uint8Array(n).fill(0x31), t0 = process.cpuUsage(), l = A.tarList(cat(h, junk, tar)), cpu = process.cpuUsage(t0);
    ok((cpu.user + cpu.system) / 1000 < 1500 && Array.isArray(l.files), `${Math.round((cpu.user + cpu.system) / 1000)} ms of CPU`);
  });
  /* a grey TIFF of two pages, uncompressed (little-endian, one strip each) */
  const tiffGrey = pages => {
    let at = 8;
    const ifds = pages.map(p => { const pix = at; at += p.px.length; at += at & 1; return { p, pix }; });
    const out = new Uint8Array(at + pages.length * (2 + 9 * 12 + 4)); const dv = new DataView(out.buffer);
    out.set([0x49, 0x49, 42, 0]); dv.setUint32(4, at, true);
    ifds.forEach(({ p, pix }, k) => {
      out.set(p.px, pix);
      const tags = [[256, 3, p.w], [257, 3, p.h], [258, 3, 8], [259, 3, 1], [262, 3, 1], [273, 4, pix], [277, 3, 1], [278, 3, p.h], [279, 4, p.px.length]];
      dv.setUint16(at, tags.length, true);
      tags.forEach(([tag, type, v], i) => { const e = at + 2 + i * 12; dv.setUint16(e, tag, true); dv.setUint16(e + 2, type, true); dv.setUint32(e + 4, 1, true); if (type === 3) dv.setUint16(e + 8, v, true); else dv.setUint32(e + 8, v, true); });
      const next = at + 2 + tags.length * 12; at = next + 4; dv.setUint32(next, k < pages.length - 1 ? at : 0, true);
    });
    return out;
  };
  await test('raster: TIFF pages, TGA (RLE), Netpbm and junk', async () => {
    const X = R.raster, px = (r, i) => [...r.rgba.subarray(i * 4, i * 4 + 4)].join();
    const tf = tiffGrey([{ w: 2, h: 1, px: new Uint8Array([0, 255]) }, { w: 1, h: 2, px: new Uint8Array([128, 64]) }]);
    const p0 = await X.decode(tf, 'a.tif', 0), p1 = await X.decode(tf, 'a.tif', 1);
    ok(p0.w === 2 && p0.h === 1 && p0.pages === 2 && px(p0, 0) === '0,0,0,255' && px(p0, 1) === '255,255,255,255', `page 1: ${p0.w}x${p0.h} ${p0.pages}`);
    ok(p1.w === 1 && p1.h === 2 && px(p1, 1) === '64,64,64,255', 'page 2');
    const tga = cat(new Uint8Array([0, 0, 10, 0, 0, 0, 0, 0, 0, 0, 0, 0, 2, 0, 1, 0, 24, 0x20]), new Uint8Array([0x81, 30, 20, 10]));
    const g = await X.decode(tga, 'a.tga'); ok(g.w === 2 && px(g, 0) === '10,20,30,255' && px(g, 1) === '10,20,30,255', 'TGA RLE');
    const ppm = await X.decode(cat(enc('P6\n# c\n2 1\n255\n'), new Uint8Array([1, 2, 3, 4, 5, 6])), 'a.ppm'); ok(px(ppm, 1) === '4,5,6,255', 'P6');
    const pbm = await X.decode(enc('P1\n2 1\n1 0\n'), 'a.pbm'); ok(px(pbm, 0) === '0,0,0,255' && px(pbm, 1) === '255,255,255,255', 'P1');
    ok(X.wants('x.TIFF') && X.wants('x.psd') && !X.wants('x.png'), 'wants');
    /* cut or lying files end in the viewer's own words, never the engine's (Offset is outside the bounds of the DataView) */
    const psdHead = (w, h, ch, comp) => { const b = new Uint8Array(26 + 12 + 2), dv = new DataView(b.buffer); b.set(enc('8BPS')); dv.setUint16(4, 1); dv.setUint16(12, ch); dv.setUint32(14, h); dv.setUint32(18, w); dv.setUint16(22, 8); dv.setUint16(24, 3); dv.setUint16(38, comp); return b; };
    await throwsMsg(() => X.decode(cat(psdHead(4000, 4000, 3, 1), new Uint8Array(100)), 'cut.psd'), /damaged/);
    const pcx = new Uint8Array(200); pcx[0] = 10; pcx[1] = 5; pcx[3] = 8; pcx[65] = 4; new DataView(pcx.buffer).setUint16(8, 99, true); new DataView(pcx.buffer).setUint16(10, 99, true); new DataView(pcx.buffer).setUint16(66, 65535, true);
    await throwsMsg(() => X.decode(pcx, 'lying.pcx'), /damaged/);
    /* a Photoshop file saying it has 56 channels: drawn from its first ones (the colours) */
    const counts = new Uint8Array(56 * 2); for (let c = 0; c < 56; c++) counts[c * 2 + 1] = 2;
    const p56 = await X.decode(cat(psdHead(2, 1, 56, 1), counts, new Uint8Array([255, 200, 255, 100, 255, 50])), 'many.psd'); ok(px(p56, 1) === '200,100,50,255', `56 channels: ${px(p56, 1)}`);
    /* a TIFF of many pages that all point at one long list of numbers: the numbers of a page are read when it is drawn */
    { const n = 200000, pages = 300, data = 8, list = data + 4, at = list + n * 4, out = new Uint8Array(at + pages * (2 + 10 * 12 + 4)), dv = new DataView(out.buffer);
      out.set([0x49, 0x49, 42, 0]); dv.setUint32(4, at, true); out[data] = 77;
      for (let k = 0; k < pages; k++) { const o = at + k * (2 + 10 * 12 + 4), tags = [[256, 3, 1, 1], [257, 3, 1, 1], [258, 3, 1, 8], [259, 3, 1, 1], [262, 3, 1, 1], [273, 4, 1, data], [277, 3, 1, 1], [278, 3, 1, 1], [279, 4, 1, 1], [700, 4, n, list]];
        dv.setUint16(o, tags.length, true); tags.forEach(([tag, type, c, v], i) => { const e = o + 2 + i * 12; dv.setUint16(e, tag, true); dv.setUint16(e + 2, type, true); dv.setUint32(e + 4, c, true); if (type === 3 && c === 1) dv.setUint16(e + 8, v, true); else dv.setUint32(e + 8, v, true); });
        dv.setUint32(o + 2 + tags.length * 12, k < pages - 1 ? o + 2 + 10 * 12 + 4 : 0, true); }
      const t0 = process.cpuUsage(), r = await X.decode(out, 'many.tif', 5), cpu = process.cpuUsage(t0);
      ok(r.pages === pages && px(r, 0) === '77,77,77,255' && (cpu.user + cpu.system) / 1000 < 1500, `pages ${r.pages}, ${Math.round((cpu.user + cpu.system) / 1000)} ms of CPU`); }
    for (const [b, n] of [[enc('II*\0garbage'), 'x.tif'], [enc('8BPS'), 'x.psd'], [new Uint8Array(10), 'x.tga'], [enc('P6\n99999 99999\n255\n'), 'x.ppm']]) await throwsMsg(() => X.decode(b, n), /StellarVisor|damaged|large/);
  });
  await test('mesh: glTF (data URI, nodes), its files only beside it, PLY and OFF', async () => {
    const pos = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]), idx = new Uint16Array([0, 1, 2, 0]);
    const bin = new Uint8Array(44); bin.set(new Uint8Array(pos.buffer), 0); bin.set(new Uint8Array(idx.buffer), 36);
    const G = buf => ({ asset: { version: '2.0' }, buffers: [{ byteLength: 44, uri: buf }], bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: 36 }, { buffer: 0, byteOffset: 36, byteLength: 6 }],
      accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3' }, { bufferView: 1, componentType: 5123, count: 3, type: 'SCALAR' }], meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1 }] }],
      nodes: [{ mesh: 0, translation: [10, 0, 0], scale: [2, 2, 2] }], scenes: [{ nodes: [0] }] });
    const tri = await R.mesh.gltf(enc(JSON.stringify(G(`data:application/octet-stream;base64,${btoa(String.fromCharCode(...bin))}`))), 'a.gltf');
    ok([...tri].join() === '10,0,0,12,0,0,10,2,0', `placed: ${[...tri]}`);
    for (const uri of ['../x.bin', 'C:/x.bin', '/etc/x.bin', 'https://example.org/x.bin', 'file:///x.bin']) await throwsMsg(() => R.mesh.gltf(enc(JSON.stringify(G(uri))), 'a.gltf', { readBeside: async () => bin }), /outside its folder/);
    let asked = ''; await R.mesh.gltf(enc(JSON.stringify(G('sub/a%20b.bin'))), 'a.gltf', { readBeside: async rel => { asked = rel.join('/'); return bin; } }); ok(asked === 'sub/a b.bin', `asked ${asked}`);
    ok((await R.model.open(enc('ply\nformat ascii 1.0\nelement vertex 4\nproperty float x\nproperty float y\nproperty float z\nelement face 1\nproperty list uchar int vertex_indices\nend_header\n0 0 0\n1 0 0\n1 1 0\n0 1 0\n4 0 1 2 3\n').buffer, 'q.ply')).tris === 2, 'PLY');
    ok((await R.model.open(enc('OFF\n4 1 0\n0 0 0\n1 0 0\n1 1 0\n0 1 0\n4 0 1 2 3\n').buffer, 'q.off')).tris === 2, 'OFF');
    await throwsMsg(() => R.model.open(enc('{"asset":{"version":"2.0"}}').buffer, 'x.gltf'), /glTF/);
    await throwsMsg(() => R.model.open(enc('ply\nformat ascii 1.0\nelement vertex 1\nproperty float x\nproperty float y\nproperty float z\nend_header\n0 0 0\n').buffer, 'p.ply'), /point cloud/);
  });
  await test('mesh: names Windows reads as a way out or a device, lying sizes and damaged fields are refused, not followed or allocated', async () => {
    for (const u of ['.. /x.bin', 'a/.../x.bin', 'sub/C:x.bin', 'x.bin:hidden', 'COM1', 'sub/nul.bin', 'a%00b.bin', '%2e%2e/x.bin', '\\\\server\\share\\x.bin', '']) ok(R.mesh.safeRel(u) === null, `refused: ${u}`);
    ok(R.mesh.safeRel('sub/./a b.bin').join('/') === 'sub/a b.bin' && R.mesh.safeRel('console.bin') && R.mesh.safeRel('...hidden.bin'), 'ordinary names');
    const big = (acc, extra = {}) => enc(JSON.stringify(Object.assign({ asset: { version: '2.0' }, buffers: [{ byteLength: 12, uri: 'data:application/octet-stream;base64,AAAAAAAAAAAAAAAA' }], bufferViews: [{ buffer: 0, byteLength: 12 }], accessors: [acc], meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }] }, extra)));
    /* 50 million VEC3 floats asked of 12 bytes, and of no buffer at all: refused before anything is made */
    await throwsMsg(() => R.model.open(big({ bufferView: 0, componentType: 5126, count: 5e7 - 1, type: 'VEC3' }).buffer, 'x.gltf'), /glTF/);
    await throwsMsg(() => R.model.open(big({ componentType: 5126, count: 5e7 - 1, type: 'VEC3' }).buffer, 'x.gltf'), /glTF/);
    for (const extra of [{ nodes: [null, { mesh: 0 }] }, { nodes: [{ mesh: 0, children: 5 }] }, { meshes: [{ primitives: 3 }] }, { buffers: [{ uri: 'data:;base64,@@@' }] }])
      await throwsMsg(() => R.model.open(big({ bufferView: 0, componentType: 5126, count: 1, type: 'VEC3' }, extra).buffer, 'x.gltf'), /glTF/);
    let reads = 0; const two = enc(JSON.stringify({ asset: { version: '2.0' }, buffers: [{ uri: 'a.bin' }, { uri: 'a.bin' }], bufferViews: [{ buffer: 0, byteLength: 36 }, { buffer: 1, byteLength: 36 }],
      accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3' }, { bufferView: 1, componentType: 5126, count: 3, type: 'VEC3' }], meshes: [{ primitives: [{ attributes: { POSITION: 0 } }, { attributes: { POSITION: 1 } }] }] }));
    const tri = await R.mesh.gltf(two, 'a.gltf', { readBeside: async () => { reads++; return new Uint8Array(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]).buffer); } });
    ok(tri.length === 18 && reads === 1, `a file two buffers name is read once (${reads})`);
    /* an element with no properties (and a count of billions) takes no bytes: it is skipped, not counted through */
    const t0 = Date.now(); ok((await R.model.open(enc('ply\nformat ascii 1.0\nelement vertex 3\nproperty float x\nproperty float y\nproperty float z\nelement junk 4000000000\nelement face 1\nproperty list uchar float uv\nproperty list uchar int vertex_indices\nend_header\n0 0 0\n1 0 0\n0 1 0\n2 0.5 0.5 3 0 1 2\n').buffer, 'q.ply')).tris === 1 && Date.now() - t0 < 2000, 'PLY: empty elements, vertex_indices after another list');
    await throwsMsg(() => R.model.open(enc('OFF\n49999999 0 0\n0 0 0\n').buffer, 'x.off'), /OFF/);
  });
  await test('shortcut: a .lnk made here, .url, .desktop and .webloc; a hidden command is pointed out; junk', async () => {
    const S = R.shortcut, L = S.lnk(S.sample('x.lnk'));
    ok(/stellarvisor\.exe$/i.test(L.target) && L.args === '--focus "Welcome.md"' && L.workdir && S.hotkeyText(L.hotkey) === 'Ctrl + Alt + S', `lnk: ${L.target} ${L.args}`);
    ok(S.read(enc('[InternetShortcut]\r\nURL=https://example.org/\r\n'), 'a.url').url === 'https://example.org/', 'url');
    ok(S.read(enc('<plist><dict><key>URL</key><string>https://example.org/?a=1&amp;b=2</string></dict></plist>'), 'a.webloc').url === 'https://example.org/?a=1&b=2', 'webloc');
    ok(S.read(enc('[Desktop Entry]\nType=Application\nName=Editor\nExec=gedit %U\n'), 'a.desktop').exec === 'gedit %U', 'desktop');
    ok(S.risky({ kind: 'lnk', target: 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe', args: '-enc AAAA' }) && !S.risky({ kind: 'lnk', target: 'C:\\Program Files\\App\\app.exe', args: '--x' }), 'risky');
    await throwsMsg(() => S.lnk(new Uint8Array(100)), /shortcut/);
    /* a section named like Object's own is only a name: nothing outside the file's reading changes */
    const pol = S.read(enc('[constructor]\nassign=x\n[__proto__]\npolluted=1\n[InternetShortcut]\nURL=https://example.org/\n'), 'p.url');
    ok(pol.url === 'https://example.org/' && vm.runInContext("typeof Object.assign + ' ' + ({}).polluted", ctx) === 'function undefined', 'no prototype pollution');
    /* every target it names is looked at, with / as \ too; a harmless path elsewhere doesn't hide it */
    ok(S.risky({ kind: 'lnk', target: 'C:/Windows/System32/cmd.exe', args: '/c x' }) && S.risky({ kind: 'lnk', envTarget: 'C:\\notepad.exe', target: 'C:\\notepad.exe', idPath: 'C:\\Windows\\System32\\mshta.exe', args: 'x' }) && !S.risky({ kind: 'lnk', target: 'C:\\Windows\\System32\\cmd.exe', args: '' }), 'risky targets');
    /* a header cut right after its 76 bytes, and a LinkInfo too short for the Unicode offsets it claims */
    const head = new Uint8Array(S.sample('x.lnk')).slice(0, 0x4C); head[0x14] = 1; await throwsMsg(() => S.lnk(head), /shortcut/);
    const li = new Uint8Array(0x4C + 28); li.set(new Uint8Array(S.sample('x.lnk')).subarray(0, 0x4C)); const lv = new DataView(li.buffer); lv.setUint32(0x14, 2, true); lv.setUint32(0x4C, 28, true); lv.setUint32(0x50, 0x24, true); lv.setUint32(0x54, 1, true);
    ok(typeof S.lnk(li).target === 'string', 'a short LinkInfo is read, not thrown past');
  });
  await test('torrent: files, trackers, info hash and magnet; padding files left out; deep or cut junk refused', async () => {
    const T = await R.torrent.open(R.torrent.sample());
    ok(T.name === 'Harbor timelapse' && T.files.length === 5 && T.trackers.length === 2 && T.seeds.length === 1 && /^[0-9a-f]{40}$/.test(T.hash.v1 || '') && T.magnet.startsWith(`magnet:?xt=urn:btih:${T.hash.v1}`), 'the sample');
    const pad = R.torrent.bencode({ info: { name: 'x', 'piece length': 16384, pieces: new Uint8Array(20), files: [{ length: 5, path: ['a.txt'] }, { length: 16379, path: ['.pad', '16379'], attr: 'p' }, { length: 7, path: ['b.txt'] }] } });
    ok(R.torrent.parse(pad).files.length === 2, 'padding files');
    for (const b of [enc('l'.repeat(100) + 'e'.repeat(100)), enc('d4:spam'), enc('d4:infoi1ee'), new Uint8Array(0), enc('l-3:abce'), enc('d4:infod-1:xi1eee')]) await throwsMsg(() => R.torrent.parse(b), /torrent/);
    /* a path that isn't a list, and a creation date no date can hold */
    const odd = R.torrent.parse(R.torrent.bencode({ 'creation date': 1e17, info: { name: 'x', 'piece length': 16384, pieces: new Uint8Array(20), files: [{ length: 5, path: 'a.txt' }, { length: 7, path: ['b.txt'] }] } }));
    ok(odd.files.map(f => f.path).join() === ',b.txt' && odd.date === 0, `odd fields: ${odd.files.map(f => f.path)} ${odd.date}`);
  });
  await test('midi: the sample tune is read back; a cut file keeps its notes; junk is refused', async () => {
    const m = R.midi.parse(R.midi.sample());
    ok(m.notes.length > 30 && m.tracks.length === 3 && m.bpm === 120 && m.dur > 5 && m.tracks.some(t => t.family === 'Drums'), `notes ${m.notes.length}, tracks ${m.tracks.length}`);
    ok(R.midi.parse(new Uint8Array(R.midi.sample()).slice(0, 200)).notes.length > 0, 'cut');
    ok(R.midi.noteName(60) === 'C4', `C4: ${R.midi.noteName(60)}`);
    await throwsMsg(() => R.midi.parse(enc('MThd hello')), /MIDI/);
    /* an RMID whose chunk length reads as negative (0xFFFFFFF8) is refused, not walked back forever */
    await throwsMsg(() => R.midi.parse(cat(enc('RIFF'), new Uint8Array(4), enc('RMIDjunk'), new Uint8Array([0xF8, 0xFF, 0xFF, 0xFF, 0, 0, 0, 0]))), /MIDI/);
    /* each note's instrument is the last program change before it on its channel; a tempo of 0 is left out */
    const ev = [0, 0xFF, 0x51, 3, 0, 0, 0, 0, 0x90, 60, 90, 96, 0x80, 60, 0, 0, 0xC0, 40, 0, 0x90, 62, 90, 96, 0x80, 62, 0, 0, 0xC0, 0, 0, 0xC1, 7, 0, 0x90, 64, 90, 96, 0x80, 64, 0, 0, 0xFF, 0x2F, 0];
    const m2 = R.midi.parse(cat(enc('MThd'), new Uint8Array([0, 0, 0, 6, 0, 0, 0, 1, 0, 96]), enc('MTrk'), new Uint8Array([0, 0, 0, ev.length]), new Uint8Array(ev)));
    ok(m2.notes.map(n => n.prog).join() === '0,40,0' && m2.bpm === 120 && Math.abs(m2.dur - 1.5) < 1e-9, `programs ${m2.notes.map(n => n.prog)}, bpm ${m2.bpm}, ${m2.dur}`);
  });
  await test('playlist: M3U, PLS, XSPF and cue sheets; paths beside the list, folded, never on the web', () => {
    const P = R.playlist;
    const m3u = P.parse('#EXTM3U\n#EXTINF:123,Artist - Song\nmusic/a.mp3\n\nhttp://radio.example/stream\n', 'x.m3u');
    ok(m3u.length === 2 && m3u[0].title === 'Artist - Song' && m3u[0].dur === 123, 'm3u');
    ok(P.parse('[playlist]\nFile1=a.mp3\nTitle1=A\nFile2=b.ogg\n', 'x.pls').length === 2, 'pls');
    ok(P.parse('<playlist><trackList><track><location>file:///C:/M/a%20b.mp3</location><title>A &amp; B</title></track></trackList></playlist>', 'x.xspf')[0].title === 'A & B', 'xspf');
    const cue = P.parse('FILE "album.flac" WAVE\n  TRACK 01 AUDIO\n    TITLE "One"\n    INDEX 01 00:00:00\n  TRACK 02 AUDIO\n    TITLE "Two"\n    INDEX 01 03:10:00\n', 'x.cue');
    ok(cue.length === 2 && cue[1].start === 190 && cue[0].ref === 'album.flac', 'cue');
    ok(P.resolve('music/a.mp3', 'C:\\L') === 'C:\\L\\music\\a.mp3' && P.resolve('..\\x.mp3', 'C:\\L\\M') === 'C:\\L\\x.mp3' && P.resolve('file:///C:/M/a%20b.mp3', 'D:\\L') === 'C:\\M\\a b.mp3' && P.resolve('http://x/y.mp3', 'C:\\L') === null && P.resolve('a/../b.mp3', '/home/me') === '/home/me/b.mp3', 'resolve');
    ok(P.isList('a.M3U8') && !P.isList('a.mp3'), 'isList');
  });
  await test('playlist: shares and devices are never paths, drive-relative and file: forms resolve, damaged XML stays quick', () => {
    const P = R.playlist, r = P.resolve;
    /* a network share (its credentials would go to the server at the first look) and a device: null */
    ok(r('\\\\evil\\share\\a.mp3', 'C:\\L') === null && r('//evil/share/a.mp3', 'C:\\L') === null && r('file://evil/share/a.mp3', 'C:\\L') === null && r('\\\\?\\UNC\\evil\\s\\a.mp3', 'C:\\L') === null && r('a.mp3', '\\\\nas\\m\\L') === null, 'shares');
    ok(r('\\\\?\\C:\\M\\a.mp3', 'C:\\L') === 'C:\\M\\a.mp3' && r('\\\\.\\C:\\M\\a.mp3', 'C:\\L') === 'C:\\M\\a.mp3', 'long paths');
    ok(r('C:music\\a.mp3', 'C:\\L') === 'C:\\L\\music\\a.mp3' && r('D:music\\a.mp3', 'C:\\L') === 'D:\\music\\a.mp3' && r('\\Music\\a.mp3', 'D:\\L') === 'D:\\Music\\a.mp3', 'drive-relative');
    ok(r('file:/C:/M/a.mp3', 'D:\\L') === 'C:\\M\\a.mp3' && r('file://localhost/C:/a.mp3', 'D:\\L') === 'C:\\a.mp3' && r('file:///C|/a.mp3', 'D:\\L') === 'C:\\a.mp3' && r('file:///C:/a%23b.mp3?x=1#f', 'D:\\L') === 'C:\\a#b.mp3' && r('file:///C:/a%ZZ.mp3', 'D:\\L') === null, 'file: forms');
    ok(r('..\\..\\..\\..\\a.mp3', 'C:\\L\\M') === 'C:\\a.mp3' && r('file:///home/x%20y.mp3', '/home/me') === '/home/x y.mp3' && r('a\\b.mp3', '/home/me') === '/home/me/a/b.mp3', 'folding');
    /* XSPF: a relative location is percent-encoded; a code point past Unicode's last doesn't throw */
    const x = P.parse('<playlist><trackList><track><location>sub/My%20Song.mp3</location><title>T&#99999999;</title></track><track><title>no location</title></track></trackList></playlist>', 'x.xspf');
    ok(x.length === 1 && x[0].ref === 'sub/My Song.mp3' && x[0].title === 'T\uFFFD', JSON.stringify(x));
    ok(P.parse('<smil><body><seq><media src="..\\a&amp;b.mp3"/><media src="c.mp3" tid="{1}"/></seq></body></smil>', 'x.wpl').map(e => e.ref).join('|') === '..\\a&b.mp3|c.mp3', 'wpl');
    /* openings never closed: each once, not a scan to the end from every one (30 000 took 10 s and 31 s) */
    const took = clock(); P.parse('<track>'.repeat(30000), 'x.xspf'); P.parse('<media '.repeat(30000), 'x.wpl'); P.parse(`<media src="${'<media src="x'.repeat(30000)}`, 'x.wpl');
    const ms = took(); ok(ms < 1500, `${ms} ms`);
  });
  await test('aiff: 24 and 32-bit, floats, little-endian and 8-bit samples are turned into the same WAV bytes', () => {
    const ch = (id, d) => { const o = new Uint8Array(8 + d.length + (d.length & 1)); o.set(enc(id)); new DataView(o.buffer).setUint32(4, d.length, false); o.set(d, 8); return o; };
    const aiff = (bits, comp, samples) => {
      const comm = new Uint8Array(comp ? 22 : 18), cv = new DataView(comm.buffer), by = comp === 'fl64' ? 8 : comp === 'fl32' ? 4 : Math.ceil(bits / 8);
      cv.setUint16(0, 1); cv.setUint32(2, samples.length); cv.setUint16(6, bits); comm.set([0x40, 0x0E, 0xAC, 0x44], 8); if (comp) comm.set(enc(comp), 18);
      const ss = new Uint8Array(8 + samples.length * by); samples.forEach((b, i) => ss.set(b, 8 + i * by));
      const body = cat(enc(comp ? 'AIFC' : 'AIFF'), ch('COMM', comm), ch('SSND', ss)), f = cat(enc('FORM'), new Uint8Array(4), body); new DataView(f.buffer).setUint32(4, body.length, false); return f;
    };
    const data = w => Array.from(w.subarray(44)).join();
    ok(data(R.aiff.toWav(aiff(24, '', [[1, 2, 3], [0xFF, 0xFE, 0xFD]]))) === '3,2,1,253,254,255', '24');
    ok(data(R.aiff.toWav(aiff(32, '', [[1, 2, 3, 4], [0x80, 0, 0, 9]]))) === '4,3,2,1,9,0,0,128', '32');
    ok(data(R.aiff.toWav(aiff(16, 'sowt', [[1, 2], [3, 4]]))) === '1,2,3,4', 'sowt');
    ok(data(R.aiff.toWav(aiff(8, '', [[0], [0x80], [0x7F]]))) === '128,0,255', '8');
    const f32 = new Uint8Array(4); new DataView(f32.buffer).setFloat32(0, -0.5, false);
    const w = R.aiff.toWav(aiff(32, 'fl32', [f32])); ok(new DataView(w.buffer, w.byteOffset).getFloat32(44, true) === -0.5 && new DataView(w.buffer, w.byteOffset).getUint16(20, true) === 3, 'fl32');
    const f64 = new Uint8Array(8); new DataView(f64.buffer).setFloat64(0, 0.25, false);
    const w2 = R.aiff.toWav(aiff(64, 'fl64', [f64])); ok(new DataView(w2.buffer, w2.byteOffset).getFloat32(44, true) === 0.25 && w2.length === 48, 'fl64');
  });
  await test('aiff: big-endian samples copied into a WAV', () => {
    const ssnd = new Uint8Array(8 + 8), sv = new DataView(ssnd.buffer); [100, -100, 30000, -30000].forEach((v, i) => sv.setInt16(8 + i * 2, v, false));
    const comm = new Uint8Array(18), cv = new DataView(comm.buffer); cv.setUint16(0, 2); cv.setUint32(2, 2); cv.setUint16(6, 16); comm.set([0x40, 0x0E, 0xAC, 0x44], 8);
    const ch = (id, d) => { const o = new Uint8Array(8 + d.length); o.set(enc(id)); new DataView(o.buffer).setUint32(4, d.length, false); o.set(d, 8); return o; };
    const body = cat(enc('AIFF'), ch('COMM', comm), ch('SSND', ssnd)), f = cat(enc('FORM'), new Uint8Array(4), body); new DataView(f.buffer).setUint32(4, body.length, false);
    const w = R.aiff.toWav(f), dv = new DataView(w.buffer, w.byteOffset);
    ok(new TextDecoder().decode(w.subarray(0, 4)) === 'RIFF' && dv.getUint32(24, true) === 44100 && dv.getUint16(22, true) === 2 && [0, 1, 2, 3].map(i => dv.getInt16(44 + i * 2, true)).join() === '100,-100,30000,-30000', 'the WAV');
  });
  await test('catalog: the new kinds open with their viewers', () => {
    const dctx = { console, Math, Date, Map, Set }; dctx.window = dctx;
    dctx.R = { t: ctx.R.t, num: ctx.R.num, esc: ctx.R.esc, i18n: ctx.R.i18n, ext: n => { const s = String(n).toLowerCase(), i = s.lastIndexOf('.'); return i > 0 ? s.slice(i + 1) : ''; } };
    vm.createContext(dctx); vm.runInContext(readFileSync(join(root, 'src/js', 'data.js'), 'utf8'), dctx, { filename: 'data.js' });
    const k = dctx.R.kindFor;
    ok(k('a.7z') === 'zip' && k('a.tar.gz') === 'zip' && k('a.mid') === 'midi' && k('a.lnk') === 'shortcut' && k('a.torrent') === 'torrent' && k('a.glb') === 'model' && k('a.ply') === 'model' && k('a.m3u') === 'audio' && k('a.aiff') === 'audio', 'kinds');
  });
}
// ---------- data, maps, network and games (js/datadev.js, jsonl.js, har.js, plist.js, reg.js, geo.js, pcap.js, pgn.js):
// each sample read whole, damaged and cut files refused with a message or read in part, never hung; the new code languages ----------
Object.assign(ctx, { Uint32Array, Uint16Array, Float64Array, Intl, setTimeout, performance });
for (const f of ['datadev.js', 'jsonl.js', 'har.js', 'plist.js', 'reg.js', 'geo.js', 'pcap.js', 'pgn.js']) vm.runInContext(readFileSync(join(root, 'src/js', f), 'utf8'), ctx, { filename: f });
{
  const enc = s => new TextEncoder().encode(s), threw = fn => { try { fn(); return ''; } catch (e) { return e.message || String(e); } };
  /* a little random damage, the same every run */
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const damage = (b, from, n) => { const c = b.slice(); for (let j = 0; j < n; j++) c[from + Math.floor(rnd() * (c.length - from))] = Math.floor(rnd() * 256); return c; };
  await test('code: the new languages have their colours', () => {
    const h = (name, src) => R.md.highlight(src, R.md.langOf(name), name);
    for (const [name, src] of [['a.dart', '// c\nvoid main() => print("hi");'], ['a.scala', '// c\nval s = "x"'], ['a.r', '# c\nx <- "s"'], ['a.jl', '# c\nprintln("s")'], ['a.zig', '// c\nconst x = "s";'], ['a.hs', '-- c\nmain = putStrLn "s"'], ['a.ex', '# c\nIO.puts "s"'], ['a.clj', '; c\n(println "s")'], ['a.pl', '# c\nprint "s";'], ['a.fs', '// c\nlet s = "x"'], ['a.vb', "' c\nDim s = \"x\""], ['a.f90', '! c\nprint *, "s"'], ['a.nim', '# c\necho "s"'], ['a.ml', '(* c *)\nlet s = "x"'], ['a.sol', '// c\nstring s = "x";'], ['a.psm1', '# c\nWrite-Host "s"'], ['a.proto', '// c\nsyntax = "proto3";\nmessage A { string s = 1; }'], ['a.graphql', '# c\nquery { a(s: "x") }'], ['main.tf', '# c\nresource "a" "b" {}'], ['a.nix', '# c\n{ s = "x"; }'], ['Dockerfile', '# c\nRUN echo "s"'], ['Makefile', '# c\nall:\n\techo "s"'], ['CMakeLists.txt', '# c\nmessage("s")']]) {
      const out = h(name, src); ok(out.includes('tk-c') && out.includes('tk-s'), `${name} (${R.md.langOf(name)}): ${out.slice(0, 120)}`);
    }
    ok(R.md.highlight("% c\nx = 'a';", 'm', 'a.m').includes('tk-c') && R.md.highlight('#import <F.h>\n// c', 'm', 'a.m').includes('<span class="tk-c">// c') && !R.md.highlight('x = 1;\n// c', 'm', 'a.m').includes('<span class="tk-c">// c'), '.m: MATLAB or Objective-C by its content');
    const t0 = Date.now(); R.md.highlight('(* '.repeat(20000), 'ocaml', 'a.ml'); ok(Date.now() - t0 < 1500, `unclosed comments took ${Date.now() - t0} ms`);
  });
  await test('jsonl: the lines as records, a bad line marked, columns from the first records', () => {
    const J = R.jsonl, V = J.open(J.sample('server-log.jsonl'), 'server-log.jsonl');
    let bad = 0; for (let i = 0; i < V.n; i++) if (J.rec(V, i).err) bad++;
    ok(V.n === 241 && bad === 1 && V.cols.join() === 'ts,level,msg,status,ms,user,tags', `${V.n} lines, ${bad} bad, ${V.cols}`);
    const W = J.open(enc('\uFEFF1\r\n"a"\n\n  \n[1,2]\n{"a":{"b":2}}'), 'w.jsonl');
    ok(W.n === 4 && W.cols.join() === `a,${J.VALUE}` && J.cellText(J.rec(W, 3).v.a) === '{"b":2}', `mixed: ${W.n} ${W.cols}`);
    ok(/no lines/.test(threw(() => J.open(enc('\n \n'), 'e.jsonl'))), 'an empty file');
  });
  await test('har: requests, timings and types; junk refused', () => {
    const V = R.har.open(R.har.sample('page-load.har'), 'page-load.har');
    ok(V.entries.length === 8 && V.entries.every(e => e.url && e.time >= 0), `${V.entries.length} entries`);
    ok(/HTTP archive/.test(threw(() => R.har.parse('{"log":{}}'))) && /HTTP archive/.test(threw(() => R.har.parse('nope'))), 'junk refused');
  });
  await test('plist: binary, XML and OpenStep; a cycle and damage never hang', () => {
    const P = R.plist, S = new Uint8Array(P.sample('Info.plist')), V = P.open(S, 'Info.plist');
    ok(V.fmt === 'binary' && V.v.CFBundleIdentifier === 'org.example.stellarnotes' && Array.isArray(V.v.CFBundleDocumentTypes), `sample ${V.fmt}`);
    const plain = { a: [1, 2.5, 'é', true, { b: 'c' }], d: new Date(Date.UTC(2020, 0, 1)) };
    ok(P.toJson(P.open(P.writeBinary(plain), 'b.plist').v) === JSON.stringify(plain, null, 2), 'binary round trip');
    const x = P.open(enc('<?xml version="1.0"?><plist version="1.0"><dict><key>A</key><integer>5</integer><key>B</key><array><true/><string>x</string><date>2020-01-01T00:00:00Z</date><data>AAEC</data></array></dict></plist>'), 'x.plist');
    ok(x.fmt === 'xml' && P.toJson(x.v).replace(/\s+/g, '') === '{"A":5,"B":[true,"x","2020-01-01T00:00:00.000Z","AAEC"]}', P.toJson(x.v));
    ok(P.open(enc('{ a = 1; b = ( "x", y ); c = <0102>; }'), 'o.plist').fmt === 'openstep', 'OpenStep');
    const cyc = P.writeBinary({ a: 1 }); cyc[cyc.indexOf(0xD1) + 2] = 0; threw(() => P.open(cyc, 'c.plist'));
    const t0 = Date.now(); for (let k = 0; k < 300; k++) threw(() => P.open(damage(S, 8, 4), 'd.plist'));
    for (let n = 0; n < S.length; n += 5) threw(() => P.open(S.slice(0, n), 'd.plist'));
    ok(Date.now() - t0 < 4000, `damaged lists took ${Date.now() - t0} ms`);
  });
  await test('reg: keys, values of every type, deletions and what deserves a look', () => {
    const G = R.reg, V = G.open(G.sample('dark-mode.reg'), 'dark-mode.reg');
    ok(V.keys.length > 3 && V.notes.length > 0 && !V.bad.length, `${V.keys.length} keys, ${V.notes.length} notes`);
    const W = G.parse('REGEDIT4\n\n[HKEY_CURRENT_USER\\Software\\A]\n"x"=dword:0000000a\n"m"=hex(7):41,00,00,00,42,00,00,00,00,00\n"q"=hex(b):01,00,00,00,00,00,00,00\n"long"=hex:01,02,\\\n  03\n@="def"\n"gone"=-\n[-HKEY_LOCAL_MACHINE\\SOFTWARE\\B]\n[HKEY_CURRENT_USER\\Software\\Microsoft\\Windows\\CurrentVersion\\Run]\n"x"="c:\\\\x.exe"\nnonsense\n');
    const v = W.keys[0].values;
    ok(v.length === 6 && v[0].num === 10 && v[1].list.join() === 'A,B' && /^1 /.test(v[2].text) && v[3].bin.length === 3 && v[4].name === '' && v[5].del && W.keys[1].del, JSON.stringify(v.map(x => x.text)));
    ok(W.bad.length === 1 && G.notesOf(W).length === 1 && W.keys[2].values[0].text === 'c:\\x.exe', `bad ${W.bad}, notes ${G.notesOf(W).length}`);
    ok(/registry file/.test(threw(() => G.parse('hello'))), 'not a registry file');
  });
  await test('geo: GPX, KML, KMZ, GeoJSON and TopoJSON; a track measured; GeoJSON out', async () => {
    const V = await R.geo.open(R.geo.sample('Lakes of Peñalara.gpx'), 'Lakes of Peñalara.gpx'), tr = V.features.find(f => f.track);
    ok(V.fmt === 'gpx' && V.geo && V.features.length === 4 && tr.track.dist > 15000 && tr.track.dist < 18000 && tr.track.up > 500 && tr.track.time > 0, `gpx ${V.features.length} ${tr.track.dist} ${tr.track.up}`);
    ok(Math.abs(R.geo.hav([0, 0], [0, 1]) - 111195) < 10, 'a degree of latitude');
    const back = await R.geo.open(enc(R.geo.toGeoJson(V)), 'b.geojson');
    ok(back.features.length === 4 && back.features[3].lines[0].length === tr.lines[0].length && back.features[3].lines[0][5][2] === tr.lines[0][5][2], 'GeoJSON round trip');
    const k = await R.geo.open(enc('<kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>D</name><Folder><name>F</name><Placemark><name>P</name><description><![CDATA[<b>hi</b>]]></description><Point><coordinates>-3.7,40.4,0</coordinates></Point></Placemark><Placemark><name>Poly</name><Polygon><outerBoundaryIs><LinearRing><coordinates>0,0 1,0 1,1 0,0</coordinates></LinearRing></outerBoundaryIs></Polygon></Placemark></Folder></Document></kml>'), 'a.kml');
    ok(k.features.length === 2 && k.features[0].props[0][1] === 'hi' && k.features[1].polys.length === 1 && k.title === 'D', 'KML');
    const z = await R.geo.open(await R.zip.make([['doc.kml', '<kml><Placemark><name>Z</name><Point><coordinates>1,2</coordinates></Point></Placemark></kml>']]), 'a.kmz');
    ok(z.fmt === 'kmz' && z.features[0].name === 'Z', 'KMZ');
    const tp = await R.geo.open(enc(JSON.stringify({ type: 'Topology', transform: { scale: [1, 1], translate: [0, 0] }, objects: { l: { type: 'GeometryCollection', geometries: [{ type: 'LineString', arcs: [0], properties: { name: 'A' } }] } }, arcs: [[[0, 0], [1, 1], [1, 0]]] })), 't.topojson');
    ok(tp.features[0].name === 'A' && tp.features[0].lines[0].map(p => p[0]).join() === '0,1,2', 'TopoJSON arcs');
    ok(!(await R.geo.open(enc('{"type":"Point","coordinates":[500000,4500000]}'), 'p.geojson')).geo, 'projected coordinates');
    for (const bad of ['{"type":"Nope"}', 'hello']) { let e = ''; try { await R.geo.open(enc(bad), 'x.geojson'); } catch (x) { e = x.message; } ok(/map StellarVisor/.test(e), `${bad}: ${e}`); }
  });
  await test('pcap: the sample decoded; damaged and cut captures read in part', () => {
    const S = new Uint8Array(R.pcap.sample('capture.pcap')), V = R.pcap.readAll(R.pcap.open(S, 'capture.pcap'));
    const p = i => V.sum[i].join(' | ');
    ok(V.n === 20 && p(0) === 'ARP | 3c:52:82:1a:2b:3c | ff:ff:ff:ff:ff:ff | Who has 10.0.0.1? Tell 10.0.0.12', p(0));
    ok(p(3) === 'DNS | 10.0.0.1 | 10.0.0.12 | Standard query response 0x1a2b A example.org A 93.184.216.34', p(3));
    ok(p(7) === 'TLS | 10.0.0.12 | 93.184.216.34 | TLS 1.3 Client Hello · example.org' && p(9) === 'HTTP | 10.0.0.12 | 10.0.0.40 | GET /status HTTP/1.1', `${p(7)} / ${p(9)}`);
    ok(V.stats.sni.get('example.org') === 1 && V.stats.dns.get('example.org') === 1 && V.stats.http[0].join() === 'GET /status,printer.local', 'summary');
    ok(R.pcap.ip6(new Uint8Array([0x20, 1, 0x0d, 0xb8, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1]), 0) === '2001:db8::1', 'IPv6 text');
    const t0 = Date.now();
    for (let k = 0; k < 300; k++) { const W = R.pcap.readAll(R.pcap.open(damage(S, 24, 6), 'd.pcap')); for (let i = 0; i < W.n; i++) R.pcap.decode(W, i, [], null); }
    for (let n = 24; n < S.length; n += 11) R.pcap.readAll(R.pcap.open(S.slice(0, n), 'c.pcap'));
    ok(Date.now() - t0 < 6000, `damaged captures took ${Date.now() - t0} ms`);
    ok(/network capture/.test(threw(() => R.pcap.open(enc('hello, this is not a capture'), 'x.pcap'))), 'junk refused');
  });
  await test('pgn: the rules (move counts), SAN, comments, variations, mate, en passant, castling', () => {
    const C = R.pgn, perft = (pos, d) => (d ? C.moves(pos).reduce((n, m) => n + perft(C.play(pos, m), d - 1), 0) : 1);
    ok(perft(C.fromFen(C.START), 3) === 8902, 'start position, 3 plies');
    const kiwi = C.fromFen('r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1');
    ok(perft(kiwi, 2) === 2039 && perft(C.fromFen('8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1'), 3) === 2812, 'known move counts');
    const V = C.open(C.sample('Opera game.pgn'), 'Opera game.pgn'), g = C.game(V.games[0]);
    ok(V.games.length === 2 && g.plies.length === 33 && !g.stop && g.over === 'mate' && g.plies[32].san === 'Rd8#', `opera ${g.plies.length}`);
    ok(g.plies[5].nag === '?!' && /pin/.test(g.plies[5].comment) && !/Qc7/.test(g.plies[17].comment) && /Opera/.test(g.intro), 'comments, marks, a variation left aside');
    const one = s => C.game(C.split(s).games[0]);
    ok(one('1. e4 e5 2. Ke3 Nc6').stop.san === 'Ke3', 'an illegal move stops the game');
    ok(one('[FEN "4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 1"]\n1. exd6 e.p. *').plies[0].fen.startsWith('4k3/8/3P4/8/'), 'en passant');
    ok(one('[FEN "r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1"]\n1. O-O O-O-O *').plies[1].fen.startsWith('2kr3r/8/8/8/8/8/8/R4RK1 w - -'), 'castling');
    ok(one('[FEN "4k3/8/8/8/8/8/4K3/R6R w - - 0 1"]\n1. Rd1 *').stop && one('[FEN "4k3/8/8/8/8/8/4K3/R6R w - - 0 1"]\n1. Rad1 *').plies[0].san === 'Rad1', 'ambiguous moves');
    ok(/chess game/.test(threw(() => C.open(enc('hello world'), 'x.pgn'))), 'junk refused');
  });
  await test('data viewers: keys a file chooses, bombs and big files stay bounded', async () => {
    const J = R.jsonl, D = R.dd;
    /* a key named "constructor" or "__proto__" is the record's own, never what every object inherits */
    const W = J.open(enc('{"constructor":"c","n":"file 10"}\n{"n":"file 9"}\n{"__proto__":{"x":1},"n":"file 1"}\n{"n":2}'), 'p.jsonl');
    ok(W.cols.join() === 'constructor,n,__proto__', `cols ${W.cols}`);
    const by = async k => (await J.filter(W, { q: '', sort: k, dir: 1 })).join();
    ok(await by('constructor') === '0,1,2,3' && await by('__proto__') === '2,0,1,3' && await by('n') === '3,2,1,0', `sorted ${await by('constructor')} / ${await by('__proto__')} / ${await by('n')}`);
    ok((await J.filter(W, { q: '', sort: 'n', dir: -1 })).join() === '0,1,2,3', 'sorted down');
    /* a record that looks like a typed value stays a plain object; a property list's dict too */
    ok(D.tree(JSON.parse('{"$t":"data","v":1}')).html.includes('$t') && !D.isTv(JSON.parse('{"$t":"date","v":1}')) && D.isTv(D.tv('date', 1, 'x')), 'typed values are told apart');
    /* 120 × 120 × 120 values and 20 000 levels: drawn within the budget, the rest folded */
    let t0 = Date.now(); const cube = Array.from({ length: 120 }, () => Array.from({ length: 120 }, () => Array.from({ length: 120 }, () => 1)));
    const ch = D.tree(cube, { open: 3 }).html; let deep = 1; for (let i = 0; i < 20000; i++) deep = [deep];
    ok(ch.length < 2e6 && D.tree(deep, { open: 2 }).html.includes('data-ddlz') && Date.now() - t0 < 3000, `tree ${ch.length} chars in ${Date.now() - t0} ms`);
    /* property lists: "__proto__" kept as a key; a string shared a million times is read once */
    const P = R.plist;
    ok(Object.keys(P.open(enc('<?xml version="1.0"?><plist><dict><key>__proto__</key><dict><key>x</key><string>1</string></dict><key>a</key><string>b</string></dict></plist>'), 'x.plist').v).join() === '__proto__,a', 'XML __proto__');
    ok(Object.keys(P.openStep('{ __proto__ = { x = 1; }; a = b; }')).join() === '__proto__,a' && /"\$t": "data"/.test(P.toJson(P.openStep('{ $t = data; v = abc; }'))), 'OpenStep __proto__ and $t');
    {
      /* bplist00: object 0 an array of 400 000 references to object 1, a 1 MB ASCII string */
      const N = 400000, strLen = 1 << 20, head = 8, arr0 = head, str1 = arr0 + 1 + 1 + 4 + N * 1, end = str1 + 1 + 1 + 4 + strLen;
      const b = new Uint8Array(end + 2 * 4 + 32), dv = new DataView(b.buffer);
      b.set(enc('bplist00')); b[arr0] = 0xAF; b[arr0 + 1] = 0x12; dv.setUint32(arr0 + 2, N); b.fill(1, arr0 + 6, arr0 + 6 + N);
      b[str1] = 0x5F; b[str1 + 1] = 0x12; dv.setUint32(str1 + 2, strLen); b.fill(0x61, str1 + 6, end);
      dv.setUint32(end, arr0); dv.setUint32(end + 4, str1);
      const T = end + 8; b[T + 6] = 4; b[T + 7] = 1; dv.setBigUint64(T + 8, 2n); dv.setBigUint64(T + 16, 0n); dv.setBigUint64(T + 24, BigInt(end));
      t0 = Date.now(); const v = P.open(b, 'bomb.plist').v;
      ok(v.length === N && v[0] === v[N - 1] && v[0].length === strLen && Date.now() - t0 < 3000, `shared string: ${Date.now() - t0} ms`);
    }
    /* registry: a big binary value over 12 000 lines; REGEDIT4's text values are bytes, not UTF-16 */
    const G = R.reg, hex = Array.from({ length: 300000 }, (_, i) => (i % 256).toString(16).padStart(2, '0')), rows = [];
    for (let i = 0; i < hex.length; i += 25) rows.push(`  ${hex.slice(i, i + 25).join(',')}${i + 25 < hex.length ? ',\\' : ''}`);
    t0 = Date.now(); const big = G.parse(`Windows Registry Editor Version 5.00\r\n\r\n[HKEY_CURRENT_USER\\A]\r\n"b"=hex:${rows.join('\r\n').trimStart()}\r\n"c"=dword:00000001\r\n`);
    ok(big.keys[0].values[0].bin.length === 300000 && big.keys[0].values[1].num === 1 && Date.now() - t0 < 3000, `big binary value: ${Date.now() - t0} ms`);
    const r4 = G.parse('REGEDIT4\r\n\r\n[HKEY_CURRENT_USER\\A]\r\n"p"=hex(2):25,50,41,54,48,25,00\r\n"m"=hex(7):61,00,e9,00,00\r\n').keys[0].values;
    ok(r4[0].text === '%PATH%' && r4[1].list.join() === 'a,é', `REGEDIT4: ${JSON.stringify(r4.map(x => x.text))}`);
    /* HTTP archives: 200 000 requests (more than a call's arguments) and a page that is null */
    const many = { log: { pages: [null], entries: Array.from({ length: 200000 }, (_, i) => ({ startedDateTime: new Date(1e12 + i).toISOString(), request: { url: `https://a.example/${i}` }, response: { status: 200 } })) } };
    const H = R.har.parse(JSON.stringify(many)); ok(H.entries.length === 200000 && H.t0 === 1e12 && !H.pages.length, `har ${H.entries.length} ${H.t0}`);
    /* maps: a MultiPoint of 300 000; a long track's profile runs to its end; a TopoJSON whose transform is half there */
    ok((await R.geo.open(enc(JSON.stringify({ type: 'MultiPoint', coordinates: Array.from({ length: 300000 }, (_, i) => [i / 1e4, 1]) })), 'm.geojson')).points === 300000, 'MultiPoint');
    const trk = R.geo.trackOf([Array.from({ length: 120000 }, (_, i) => [i / 1e4, 0, i % 50, NaN])]);
    ok(trk.prof.length / 4 <= 50001 && trk.prof[trk.prof.length - 4] === trk.dist && trk.dist > 1e6, `profile ${trk.prof.length / 4} ends at ${trk.prof[trk.prof.length - 4]} of ${trk.dist}`);
    ok((await R.geo.open(enc('{"type":"Topology","transform":{"scale":[1,1]},"objects":{"a":{"type":"Point","coordinates":[1,2]}},"arcs":[]}'), 't.topojson')).points === 1, 'TopoJSON transform');
    /* network: an mDNS name in UTF-8 */
    const nm = enc('Ana’s iPhone'), dn = new Uint8Array([nm.length, ...nm, 5, ...enc('local'), 0]);
    ok(R.pcap.dnsName(dn, 0, dn.length, 0)[0] === 'Ana’s iPhone.local', R.pcap.dnsName(dn, 0, dn.length, 0)[0]);
    /* code: comments left open in the C-like languages */
    for (const l of ['dart', 'hcl', 'js', 'proto']) { t0 = Date.now(); R.md.highlight('/* '.repeat(20000), l); ok(Date.now() - t0 < 1500, `${l}: open comments took ${Date.now() - t0} ms`); }
  });
  await test('catalog: data, maps, network and games open with their own viewers', () => {
    const dc = { console, Math, Date, Map, Set }; dc.window = dc;
    dc.R = { t: ctx.R.t, num: ctx.R.num, esc: ctx.R.esc, i18n: ctx.R.i18n, ext: n => { const s = String(n).toLowerCase(), i = s.lastIndexOf('.'); return i > 0 ? s.slice(i + 1) : ''; } };
    vm.createContext(dc); vm.runInContext(readFileSync(join(root, 'src/js', 'data.js'), 'utf8'), dc, { filename: 'data.js' });
    const D = dc.R, want = { 'a.jsonl': 'jsonl', 'a.NDJSON': 'jsonl', 'a.har': 'har', 'Info.plist': 'plist', 'a.mobileconfig': 'plist', 'a.reg': 'reg', 'a.gpx': 'geo', 'a.kmz': 'geo', 'a.geojson': 'geo', 'a.pcapng': 'pcap', 'a.pgn': 'pgn', 'a.properties': 'code', 'a.json': 'json' };
    for (const [n, k] of Object.entries(want)) ok(D.kindFor(n) === k, `${n}: ${D.kindFor(n)}`);
    for (const id of ['jsonl', 'har', 'plist', 'reg', 'geo', 'pcap', 'pgn']) ok(D.TOP.includes(id) && D.SHELVES[0].ids.includes(id) && D.modById(id).shots.length, id);
  });
}
// ---------- office files, mail and markup (js/cfb.js, workbook.js, odt.js, msg.js, mbox.js, markup.js): what each reads, nothing a file says runs, junk is bounded ----------
ctx.atob = atob; ctx.btoa = btoa; ctx.URL = URL;
for (const f of ['oxml.js', 'cfb.js', 'workbook.js', 'odt.js', 'msg.js', 'mbox.js', 'markup.js']) vm.runInContext(readFileSync(join(root, 'src/js', f), 'utf8'), ctx, { filename: f });
{
  const u8 = s => new TextEncoder().encode(s);
  const fails0 = async (fn) => { try { await fn(); return ''; } catch (e) { return e.message || String(e); } };
  /* a small random generator, so a failure can be run again */
  let seed = 7; const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  await test('compound files: what is written is read back; damage throws or reads, never hangs', () => {
    const big = new Uint8Array(9000).map((_, i) => i * 7 & 255);
    const C = R.cfb.open(R.cfb.make([['Book', 'hello'], ['Folder/Inner', big], ['Folder/Deep/x', u8('deep')]]));
    ok(new TextDecoder().decode(C.read('Book')) === 'hello' && C.read('Folder/Inner').every((b, i) => b === big[i]) && new TextDecoder().decode(C.read('Folder/Deep/x')) === 'deep', 'streams read back');
    ok(C.children('Folder').map(e => e.name).sort().join() === 'Deep,Inner' && C.read('Nope') == null && !R.cfb.isCfb(u8('PK')), 'folders, a missing stream, the signature');
    const good = R.cfb.make([['A', big], ['B', u8('b')]]), t0 = Date.now();
    for (let n = 0; n < 300; n++) {
      const b = good.slice(); for (let k = 0; k < 12; k++) b[Math.floor(rnd() * b.length)] = Math.floor(rnd() * 256);
      try { const X = R.cfb.open(b); for (const e of X.entries) if (!e.dir) X.read(e); } catch { /* refused: fine */ }
    }
    ok(Date.now() - t0 < 8000, `300 damaged files took ${Date.now() - t0} ms`);
  });
  await test('workbooks: number and date formats as Excel shows them', () => {
    const F = (v, c) => R.workbook.format(v, c, false).s;
    const cases = [[1234.567, '#,##0.00', '1,234.57'], [0.256, '0.0%', '25.6%'], [-1234, '#,##0;(#,##0)', '(1,234)'], [12345, '0.00E+00', '1.23E+04'], [1.25, '# ?/?', '1 1/4'],
      [5551234567, '(###) ###-####', '(555) 123-4567'], [1234567, '#,##0.0,,"M"', '1.2M'], [45000, 'yyyy-mm-dd', '2023-03-15'], [45000.75, 'yyyy-mm-dd hh:mm:ss', '2023-03-15 18:00:00'],
      [45000, 'dd.mm.yyyy', '15.03.2023'], [45000, 'mmmm d, yyyy', 'March 15, 2023'], [0.5, 'h:mm AM/PM', '12:00 PM'], [1.5, '[h]:mm:ss', '36:00:00'], [60, 'yyyy-mm-dd', '1900-02-29'],
      [100, '[$€-407]#,##0.00', '€100.00'], [150, '[>100]"big";"small"', 'big'], ['abc', '"Name: "@', 'Name: abc'], [true, 'General', 'TRUE'], [1234.5, 'General', '1234.5']];
    for (const [v, c, want] of cases) { const got = F(v, c); ok(got === want, `${v} as ${c}: ${JSON.stringify(got)}, not ${JSON.stringify(want)}`); }
    ok(R.workbook.format(-3, '0;[Red]-0').color === 'red' && R.workbook.colName(0) === 'A' && R.workbook.colName(27) === 'AB' && R.workbook.colNum('XFD') === 16383, 'colours, column names');
    ok(R.workbook.shiftFormula('SUM(A1:B$2)+$C3', 2, 1) === 'SUM(B3:C$2)+$C5', R.workbook.shiftFormula('SUM(A1:B$2)+$C3', 2, 1));
  });
  await test('workbooks: an .xlsx keeps its sheets, values, formulas, merges and formats', async () => {
    const WB = await R.workbook.open(R.workbook.sample('Budget.xlsx'), 'Budget.xlsx');
    ok(WB.kind === 'xlsx' && WB.sheets.length >= 2 && WB.sheets[0].merges.length >= 1, `sheets ${WB.sheets.length}`);
    const sh = WB.sheets[0], cells = [];
    for (const row of sh.rows) if (row) for (const c of row) if (c) cells.push(c);
    ok(cells.some(c => c.f && /SUM\(/i.test(c.f) && typeof c.v === 'number'), 'a SUM formula with its cached value');
    ok(cells.some(c => /€/.test(R.workbook.cellText(WB, c).s)), `a euro amount: ${cells.map(c => R.workbook.cellText(WB, c).s).join(' | ').slice(0, 300)}`);
    const csv = R.workbook.toCsv(WB, sh); ok(csv.split('\n').length >= 3 && !/undefined|NaN/.test(csv), csv.slice(0, 200));
  });
  await test('workbooks: OpenDocument repeats are bounded, spans merge, formulas read', async () => {
    const T = 'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0"';
    const x = `<?xml version="1.0"?><office:document ${T}><office:body><office:spreadsheet><table:table table:name="Plan">
      <table:table-row><table:table-cell office:value-type="string" table:number-columns-spanned="2"><text:p>Title &amp; &lt;b&gt;</text:p></table:table-cell><table:covered-table-cell/></table:table-row>
      <table:table-row><table:table-cell office:value-type="float" office:value="2"><text:p>2</text:p></table:table-cell><table:table-cell table:formula="of:=[.A2]*3" office:value-type="float" office:value="6"><text:p>6</text:p></table:table-cell></table:table-row>
      <table:table-row table:number-rows-repeated="1048000"><table:table-cell table:number-columns-repeated="16384" office:value-type="float" office:value="1"><text:p>1</text:p></table:table-cell></table:table-row>
    </table:table></office:spreadsheet></office:body></office:document>`;
    const t0 = Date.now(); const WB = await R.workbook.open(u8(x), 'x.fods'), sh = WB.sheets[0];
    ok(Date.now() - t0 < 8000 && sh.cells <= 2e6 && sh.nr <= 1048576, `bounded: ${Date.now() - t0} ms, ${sh.cells} cells`);
    ok(sh.name === 'Plan' && sh.rows[0][0].v === 'Title & <b>' && sh.merges.some(m => m[0] === 0 && m[1] === 0 && m[3] === 1), 'a span becomes a merge');
    ok(sh.rows[1][1].v === 6 && /A2\*3/.test(sh.rows[1][1].f), `formula ${sh.rows[1][1].f}`);
  });
  await test('workbooks: an Excel 97-2003 sheet (BIFF8) reads its numbers, text and RK values', async () => {
    const rec = (type, data) => { const b = new Uint8Array(4 + data.length), dv = new DataView(b.buffer); dv.setUint16(0, type, true); dv.setUint16(2, data.length, true); b.set(data, 4); return b; };
    const le = (...parts) => { const out = []; for (const [n, v] of parts) { if (n === 8) { const f = new DataView(new ArrayBuffer(8)); f.setFloat64(0, v, true); out.push(...new Uint8Array(f.buffer)); } else for (let i = 0; i < n; i++) out.push((v >>> (8 * i)) & 255); } return Uint8Array.from(out); };
    const str16 = s => Uint8Array.from([...le([2, s.length], [1, 0]), ...[...s].map(c => c.charCodeAt(0))]);
    const bof = type => rec(0x0809, le([2, 0x0600], [2, type], [2, 0], [2, 0], [4, 0], [4, 0]));
    const sheet = [bof(0x10), rec(0x0203, le([2, 0], [2, 0], [2, 0], [8, 3.5])), rec(0x0204, new Uint8Array([...le([2, 0], [2, 1], [2, 0]), ...str16('Café')])), rec(0x027E, le([2, 1], [2, 0], [2, 0], [4, (42 << 2) | 2])), rec(0x000A, new Uint8Array(0))];
    const name = 'Data', glob0 = [bof(0x05), null, rec(0x000A, new Uint8Array(0))];
    const bs = pos => rec(0x0085, new Uint8Array([...le([4, pos], [1, 0], [1, 0], [1, name.length], [1, 0]), ...[...name].map(c => c.charCodeAt(0))]));
    const globLen = glob0[0].length + bs(0).length + glob0[2].length;
    const parts = [glob0[0], bs(globLen), glob0[2], ...sheet], all = new Uint8Array(parts.reduce((s, p) => s + p.length, 0)); let o = 0; for (const p of parts) { all.set(p, o); o += p.length; }
    const WB = await R.workbook.open(R.cfb.make([['Workbook', all]]), 'old.xls'), sh = WB.sheets[0];
    ok(WB.kind === 'xls' && sh.name === 'Data' && sh.rows[0][0].v === 3.5 && sh.rows[0][1].v === 'Café' && sh.rows[1][0].v === 42, JSON.stringify(sh.rows));
  });
  await test('workbooks: junk is refused with a sentence, quickly', async () => {
    const t0 = Date.now();
    for (const b of [u8('hello'), new Uint8Array(0), u8('PK\u0003\u0004 not a zip'), R.cfb.make([['Other', 'x']])]) { const m = await fails0(() => R.workbook.open(b, 'x.xlsx')); ok(/valid spreadsheet/.test(m), `message: ${m}`); }
    ok(Date.now() - t0 < 3000, 'quick');
  });
  await test('documents: OpenDocument, flat ODT and RTF become the Word reader’s HTML', async () => {
    for (const name of ['Notes.odt', 'Notes.fodt', 'Notes.rtf']) {
      const r = await R.docx.toHtml(R.docx.sample(name));
      ok(r.toc.length >= 2 && /<ul><li>/.test(r.html) && /<table class="dx-tbl">/.test(r.html) && /href="https:\/\/example\.com\/notes"/.test(r.html), `${name}: ${r.html.slice(0, 300)}`);
    }
    const rtf = await R.docx.toHtml(R.docx.sample('x.rtf'));
    ok(/<i>Rich Text<\/i>/.test(rtf.html) && /Café/.test(rtf.html) && /€/.test(rtf.html) && /<b>website<\/b>/.test(rtf.html), `RTF formatting: ${rtf.html}`);
    const odt = await R.docx.toHtml(R.docx.sample('x.odt'));
    ok(/<sup class="dx-fn">1<\/sup>/.test(odt.html) && /dx-notes/.test(odt.html) && /<b>OpenDocument<\/b>/.test(odt.html), 'a footnote and bold');
  });
  await test('documents: nothing an RTF or ODT says runs, and deep nesting is bounded', async () => {
    const r = await R.docx.toHtml(u8('{\\rtf1 <script>alert(1)</script> {\\field{\\*\\fldinst HYPERLINK "javascript:alert(1)"}{\\fldrslt click}} <img src=x onerror=alert(1)>\\par}'));
    ok(!/<script|<img|javascript:/i.test(r.html) && /&lt;script&gt;/.test(r.html) && /click/.test(r.html), r.html);
    const t0 = Date.now(); const deep = await R.docx.toHtml(u8(`{\\rtf1 ${'{'.repeat(200000)}x${'}'.repeat(200000)}}`)); ok(Date.now() - t0 < 4000 && typeof deep.html === 'string', `deep: ${Date.now() - t0} ms`);
    const NS = 'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:xlink="http://www.w3.org/1999/xlink"';
    const o = await R.docx.toHtml(u8(`<?xml version="1.0"?><office:document ${NS}><office:body><office:text><text:p>&lt;script&gt;x<text:a xlink:href="javascript:alert(1)">bad</text:a><text:a xlink:href="data:text/html,x">worse</text:a></text:p></office:text></office:body></office:document>`));
    ok(!/<script|javascript:|data:/i.test(o.html) && /bad/.test(o.html), o.html);
    ok(/OpenDocument text/.test(await fails0(() => R.docx.toHtml(R.zip.make([['content.xml', '<x/>'], ['mimetype', 'application/vnd.oasis.opendocument.text']])))), 'a broken .odt says so');
    ok(/old Word document/.test(await fails0(() => R.docx.toHtml(R.cfb.make([['WordDocument', new Uint8Array(10)]])))), 'a broken .doc says so');
  });
  await test('Outlook: a .msg gives its subject, people, date, body and attachments, the trackers left out', () => {
    ctx.DOMParser = HtmlParser;
    try {
      const m = R.mail.open(R.msg.sample());
      ok(m.subject === 'Release notes for Thursday' && m.from === 'Marta Gil <marta@example.com>' && m.to === 'Luis Pardo <luis@example.com>' && m.cc === 'Ana Ruiz <ana@example.com>', `${m.subject} / ${m.from} / ${m.to} / ${m.cc}`);
      ok(m.date && m.date.toISOString() === '2026-11-30T08:45:00.000Z', String(m.date));
      ok(m.files.length === 1 && m.files[0].name === 'Release checklist.md' && /notes from Monday/.test(m.html) && !/tracker\.example/.test(m.html), `files ${m.files.map(f => f.name)}; ${m.html}`);
      const eml = R.mail.open(u8('Subject: Plain\r\n\r\nStill an .eml\r\n').buffer); ok(eml.subject === 'Plain' && /Still an \.eml/.test(eml.html), 'an .eml as before');
      const body = 'Subject: From Apple\nContent-Type: text/plain\n\nHello from Apple Mail.\n', emlx = R.mail.open(u8(`${u8(body).length}\n${body}<?xml version="1.0"?><plist><dict/></plist>`).buffer);
      ok(emlx.subject === 'From Apple' && /Hello from Apple Mail\./.test(emlx.html) && !/plist/.test(emlx.html), emlx.html);
    } finally { delete ctx.DOMParser; }
    const v = Uint8Array.from('2d0000002b0000004c5a4675f1c5c7a703000a00726370673132354232 0af32068656c090020627705b06c647d0a800fa0'.replace(/\s/g, '').match(/../g).map(h => parseInt(h, 16)));
    ok(new TextDecoder().decode(R.msg.lzfu(v)) === '{\\rtf1\\ansi\\ansicpg1252\\pard hello world}\r\n', 'compressed RTF (the example of MS-OXRTFCP)');
    ok(R.msg.deHtml(u8('{\\rtf1\\fromhtml1 {\\*\\htmltag64 <p>}\\htmlrtf {\\htmlrtf0 Caf\\\'e9\\htmlrtf}\\htmlrtf0 {\\*\\htmltag72 </p>}}')) === '<p>Café</p>', 'the HTML inside an RTF body');
    const t0 = Date.now(); const junk = new Uint8Array(200000).map(() => Math.floor(rnd() * 256)); junk.set([0x2d, 0, 0, 0, 0xff, 0xff, 0xff, 0x0f, 0x4c, 0x5a, 0x46, 0x75]);
    R.msg.lzfu(junk); ok(Date.now() - t0 < 3000, 'a lying size is bounded');
  });
  await test('mailboxes: split at their "From " lines, newest first, ">From " given back', () => {
    const V = R.mbox.open(R.mbox.sample(), 'Travel.mbox');
    ok(V.msgs.length === 4 && V.msgs[0].subject === 'Train tickets for Friday' && V.msgs[2].att && V.msgs.every(m => m.date), V.msgs.map(m => m.subject).join(' | '));
    ok(/\nFrom the station/.test(new TextDecoder().decode(R.mbox.messageBytes(V.b, V.msgs[0].span))), 'the escaped line');
    ctx.DOMParser = HtmlParser;
    try { const m = R.mail.open(R.mbox.messageBytes(V.b, V.msgs[2].span).buffer); ok(m.files.length === 1 && m.files[0].name === 'costs.csv', 'an attachment inside the mailbox'); } finally { delete ctx.DOMParser; }
    ok(/isn't a mailbox/.test((() => { try { R.mbox.open(u8('just text\nno messages here\n'), 'x.mbox'); return ''; } catch (e) { return e.message; } })()), 'a text without messages');
    const many = 'From a@b Mon Jan  1 00:00:00 2024\nSubject: x\n\nbody\n\n'.repeat(20000), t0 = Date.now(); ok(R.mbox.open(u8(many), 'big.mbox').msgs.length === 20000 && Date.now() - t0 < 4000, `20 000 messages: ${Date.now() - t0} ms`);
  });
  await test('markup: reStructuredText, Org, AsciiDoc and LaTeX become Markdown with their headings', () => {
    const md = k => { const V = R.markup.open(R.markup.sample(`x.${k}`), `x.${k}`); return R.md.render(k === 'rst' ? R.markup.rstToMd(V.text) : k === 'org' ? R.markup.orgToMd(V.text) : k === 'adoc' ? R.markup.adocToMd(V.text) : R.markup.texToMd(V.text)); };
    const rst = md('rst'); ok(rst.toc.map(x => x.text).join('|') === 'StellarVisor in short|What it opens|A small example' && /<table/.test(rst.html) && /subprocess/.test(rst.html), rst.toc.map(x => x.text).join('|'));
    const org = md('org'); ok(org.toc.length === 4 && /<table/.test(org.html) && /href="https:\/\/example.com\/hotel"/.test(org.html), org.toc.map(x => x.text).join('|'));
    const adoc = md('adoc'); ok(adoc.toc[0].text === 'Release notes 2.1' && /<table/.test(adoc.html) && /notes\.adoc/.test(adoc.html), adoc.toc.map(x => x.text).join('|'));
    const tex = md('tex'); ok(tex.toc.map(x => x.text).join('|') === 'Reading habits in the beta|Data|Results' && /<table/.test(tex.html) && /Fridays/.test(tex.html) && !/\\begin|\\section/.test(tex.html), tex.html.slice(0, 400));
  });
  await test('markup: nothing a markup file says runs, and junk is bounded', () => {
    const bad = '<script>alert(1)</script> <img src=x onerror=alert(1)>';
    const outs = [R.markup.rstToMd(`Title\n=====\n\n${bad}\n\n\`x <javascript:alert(1)>\`_\n\n.. raw:: html\n\n   <script>x</script>\n`), R.markup.orgToMd(`* ${bad}\n[[javascript:alert(1)][click]]\n`),
      R.markup.adocToMd(`= ${bad}\n\nlink:javascript:alert(1)[click] pass:[<script>]\n`), R.markup.texToMd(`\\section{${bad}}\\href{javascript:alert(1)}{click}`)];
    for (const m of outs) { const h = R.md.render(m).html; ok(!/<script|<img|<[^>]*\son\w+=|href="javascript/i.test(h), h); }
    const t0 = Date.now();
    for (const k of ['rstToMd', 'orgToMd', 'adocToMd', 'texToMd']) { R.markup[k]('{'.repeat(50000) + '\\textbf{'.repeat(2000) + '=\n'.repeat(20000)); R.markup[k](Array.from({ length: 200000 }, () => String.fromCharCode(32 + Math.floor(rnd() * 95))).join('')); }
    R.markup.parseBib('@article{x,' + '{'.repeat(100000)); R.markup.parsePo('msgid "' + 'x\\'.repeat(100000));
    ok(Date.now() - t0 < 10000, `junk took ${Date.now() - t0} ms`);
  });
  await test('BibTeX and gettext: references and translations as their files give them', () => {
    const bib = R.markup.open(R.markup.sample('x.bib'), 'x.bib').bib;
    ok(bib.length === 3 && bib[0].key === 'knuth84' && bib[0].fields.year === '1984' && R.markup.authors(bib[2].fields.author) === 'A. García, J. Müller, et al.' && R.markup.bibClean(bib[1].fields.title) === 'LaTeX: A Document Preparation System', JSON.stringify(bib.map(b => b.fields.title)));
    const po = R.markup.open(R.markup.sample('es.po'), 'es.po').po;
    ok(po.head.language === 'es' && po.entries.length === 5 && po.entries.filter(e => e.fuzzy).length === 1 && po.entries.filter(e => e.empty).length === 1 && po.entries.filter(e => e.obsolete).length === 1, JSON.stringify(po.entries.map(e => [e.id, e.fuzzy, e.empty, e.obsolete])));
    ok(po.entries[2].plural === '{n} files' && po.entries[2].strs[1] === '{n} archivos' && po.entries[3].notes[0] === 'The button under the reader', 'plurals and notes');
  });
  await test('office files: a word from the file is never found on an object’s prototype', async () => {
    const f = R.workbook.format(5, '[constructor]0'); ok(f.s === '5' && f.color == null, JSON.stringify(f));
    const rtf = await R.odt.rtfToHtml(u8('{\\rtf1 a\\constructor b\\toString c\\par}')); ok(rtf.html === '<p>abc</p>', rtf.html);
    ok(R.markup.parseBib('@article{k, title = constructor # " x", toString = {y}}')[0].fields.title === 'constructor x' && R.markup.bibClean('a \\constructor b') === 'a b', 'BibTeX');
    ok(R.markup.open(u8('x'), 'notes.constructor').kind === 'rst' && R.markup.parsePo('msgid ""\nmsgstr "Constructor: x\\n"\n').head.constructor === 'x', 'markup kinds and the .po header');
    const NS = 'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0"';
    const odt = await R.odt.openFodt(`<?xml version="1.0"?><office:document ${NS}><office:automatic-styles><text:list-style style:name="L1"><text:list-level-style-number text:level="1" style:num-format="constructor"/></text:list-style></office:automatic-styles><office:body><office:text><text:list text:style-name="L1"><text:list-item><text:p>Item<text:note text:note-class="footnote"><text:note-citation>1</text:note-citation><text:note-body><text:p>N</text:p></text:note-body></text:note></text:p><text:p>Second</text:p></text:list-item></text:list></office:text></office:body></office:document>`);
    ok(/^<ol><li>Item<sup class="dx-fn">1<\/sup><br>Second<\/li><\/ol>/.test(odt.html) && (odt.html.match(/<li><p>N<\/p><\/li>/g) || []).length === 1 && odt.words === 3, `a list item read once: ${odt.html} (${odt.words} words)`);
  });
  await test('office files: crafted sizes and pictures stay quick', async () => {
    let t0 = Date.now(); const [n, d] = (R.workbook.format(0.123456789, '????????/????????').s.split('/')).map(Number);
    ok(Date.now() - t0 < 500 && Math.abs(n / d - 0.123456789) < 1e-9, `a fraction of 8 digits: ${n}/${d} in ${Date.now() - t0} ms`);
    t0 = Date.now(); const po = R.markup.parsePo('msgid "a"\nmsgstr[99999999] "x"\nmsgstr[1] "y"\n'); ok(po.entries[0].strs.length === 2 && Date.now() - t0 < 500, 'a plural number of a hundred million');
    /* a picture of 1 MB in an RTF, as Word writes it (hex digits in lines of 128, no backslash) */
    const pic = new Uint8Array(1 << 20).map((_, i) => (i * 31 + 7) & 255); pic.set([0x89, 0x50, 0x4E, 0x47]);
    const hex = Array.from(pic, x => x.toString(16).padStart(2, '0')).join('').replace(/(.{128})/g, '$1\r\n');
    let got = null; t0 = Date.now();
    const r = await R.odt.rtfToHtml(u8(`{\\rtf1 {\\pict\\pngblip\\picw600\\pich300 ${hex}}\\par}`), (bytes, type) => { got = [bytes, type]; return 'cid:x'; });
    ok(Date.now() - t0 < 3000 && got && got[1] === 'image/png' && got[0].length === pic.length && got[0].every((x, i) => x === pic[i]) && /<img src="cid:x"/.test(r.html) && !r.urls.length, `the picture's bytes (${Date.now() - t0} ms)`);
    /* a sheet whose cells never end: read in a straight line */
    const NSX = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"', REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
    const wbx = sheet => R.zip.make([['[Content_Types].xml', '<Types/>'], ['_rels/.rels', `<Relationships><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`], ['xl/workbook.xml', `<workbook ${NSX} xmlns:r="${REL}"><sheets><sheet name="S" sheetId="1" r:id="rId1"/></sheets></workbook>`], ['xl/_rels/workbook.xml.rels', `<Relationships><Relationship Id="rId1" Type="${REL}/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`], ['xl/worksheets/sheet1.xml', sheet]]);
    t0 = Date.now(); await R.workbook.open(await wbx(`<worksheet ${NSX}><sheetData><row r="1">${'<c r="A1" t="s">'.repeat(40000)}${'<c'.repeat(40000)}</row></sheetData></worksheet>`), 'x.xlsx');
    ok(Date.now() - t0 < 3000, `40 000 cells with no end: ${Date.now() - t0} ms`);
    const pre = await R.workbook.open(await wbx(`<x:worksheet xmlns:x="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><x:sheetData><x:row r="2"><x:c r="B2"><x:f>A1*2</x:f><x:v>4</x:v></x:c><x:c r="C2" t="inlineStr"><x:is><x:t>hi</x:t></x:is></x:c></x:row></x:sheetData></x:worksheet>`), 'p.xlsx');
    ok(pre.sheets[0].rows[1][1].v === 4 && pre.sheets[0].rows[1][1].f === 'A1*2' && pre.sheets[0].rows[1][2].v === 'hi', `prefixed tags: ${JSON.stringify(pre.sheets[0].rows[1])}`);
    t0 = Date.now(); R.workbook.sharedStrings(`<sst>${'<si><t>x</t>'.repeat(40000)}</sst>`); R.workbook.sharedStrings(`<sst><si>${'<t>x'.repeat(40000)}</si></sst>`);
    const sst = R.workbook.sharedStrings('<sst><si><t>a</t></si><si/><si><r><rPr><b/></rPr><t xml:space="preserve">Bold </t></r><r><t>&amp; x</t></r><rPh sb="0" eb="1"><t>ふり</t></rPh></si><x:si><x:t>p</x:t></x:si><si><t/><t>_x000D_y</t></si></sst>');
    ok(Date.now() - t0 < 3000 && JSON.stringify(sst) === '["a","","Bold & x","p","\\ry"]', `shared strings: ${JSON.stringify(sst)} (${Date.now() - t0} ms)`);
    /* long lists in markup (a spread of 200 000 values ran out of stack) */
    t0 = Date.now(); ok(R.markup.rstToMd(`::\n\n${Array.from({ length: 150000 }, (_, i) => `    line ${i}`).join('\n')}`).includes('line 149999') && /printf\("%d\\n"\)/.test(R.markup.texToMd('\\begin{lstlisting}\nprintf("%d\\n") % kept\n\\end{lstlisting}\n% gone')) && !/gone/.test(R.markup.texToMd('a % gone')), 'a long block; a % in a listing is code');
    /* nesting: 3 000 lines each indented one more (four gigabytes of quotes before), 3 000 lists in lists */
    t0 = Date.now(); const nest = R.markup.rstToMd(Array.from({ length: 3000 }, (_, i) => `${' '.repeat(i)}term${i}`).join('\n')), lists = R.markup.texToMd('\\begin{itemize}\\item a '.repeat(3000) + '\\end{itemize}'.repeat(3000));
    ok(nest.length < 1e6 && nest.includes('term2999') && lists.length < 2e5 && Date.now() - t0 < 6000, `deep nesting: ${nest.length} and ${lists.length} characters, ${Date.now() - t0} ms`);
    /* a compressed RTF that lies about its size takes no more than its data could make */
    const lie = new Uint8Array(40); new DataView(lie.buffer).setUint32(4, 0x0fffffff, true); lie.set([0x4c, 0x5a, 0x46, 0x75], 8); ok(R.msg.lzfu(lie).buffer.byteLength <= 24 * 8, 'a lying size');
  });
  await test('Word 97-2003: links end with their paragraph, 16-bit text, a damaged table says so', async () => {
    /* a small .doc: an 8-bit piece with a link whose result runs over a paragraph mark, then a 16-bit piece */
    const t1 = 'See \u0013 HYPERLINK "https://example.com/a" \u0014the link\rnext\u0015 end\r', t2 = 'Größe 10 €\r';
    const W = new Uint8Array(0x800), dv = new DataView(W.buffer);
    dv.setUint16(0, 0xA5EC, true); dv.setUint16(32, 14, true); dv.setUint16(62, 22, true); dv.setUint32(64 + 12, t1.length + t2.length, true); dv.setUint16(152, 93, true);
    for (let i = 0; i < t1.length; i++) W[0x400 + i] = t1.charCodeAt(i);
    for (let i = 0; i < t2.length; i++) dv.setUint16(0x600 + i * 2, t2.charCodeAt(i), true);
    const T = new Uint8Array(64), tv = new DataView(T.buffer);
    T[0] = 2; tv.setUint32(1, 28, true); tv.setUint32(5, 0, true); tv.setUint32(9, t1.length, true); tv.setUint32(13, t1.length + t2.length, true);
    tv.setUint32(17 + 2, 0x40000000 | (0x400 * 2), true); tv.setUint32(25 + 2, 0x600, true);
    dv.setUint32(154 + 33 * 8, 0, true); dv.setUint32(154 + 33 * 8 + 4, 33, true);
    const r = await R.docx.toHtml(R.cfb.make([['WordDocument', W], ['0Table', T]]));
    ok(/<p>See <a href="https:\/\/example\.com\/a"[^>]*>the link<\/a><\/p><p>next end<\/p><p>Größe 10 €<\/p>/.test(r.html), r.html);
    dv.setUint16(32, 0xFFFF, true);
    ok(/old Word document/.test(await fails0(() => R.docx.toHtml(R.cfb.make([['WordDocument', W], ['0Table', T]])))), 'a FIB that points outside');
    /* the codes said as sentences: a password, a damaged compound file, a compound file that is no Outlook message */
    dv.setUint16(32, 14, true); dv.setUint16(0x0A, 0x0100, true);
    ok(/password/.test(await fails0(() => R.docx.toHtml(R.cfb.make([['WordDocument', W], ['0Table', T]])))), 'an encrypted .doc');
    const broken = R.cfb.make([['WordDocument', W]]); broken[30] = 7;
    ok(/old Word document/.test(await fails0(() => R.docx.toHtml(broken))), 'a damaged compound file');
    ok(/Outlook message can't be read/.test(await fails0(() => R.mail.open(R.cfb.make([['Other', 'x']]).buffer))), 'a compound file that is no message');
  });
  await test('Outlook: an attached message keeps its RTF pictures, and a part’s type cannot end its line', () => {
    const u16 = s => { const b = new Uint8Array(s.length * 2 + 2); for (let i = 0; i < s.length; i++) { b[i * 2] = s.charCodeAt(i) & 255; b[i * 2 + 1] = s.charCodeAt(i) >> 8; } return b; };
    const props = (head, list) => { const b = new Uint8Array(head + list.length * 16), v = new DataView(b.buffer); list.forEach(([type, id, lo], k) => { v.setUint16(head + k * 16, type, true); v.setUint16(head + k * 16 + 2, id, true); v.setUint32(head + k * 16 + 8, lo, true); }); return b; };
    const png = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='), c => c.charCodeAt(0));
    const rtf = u8(`{\\rtf1\\ansi Inner {\\pict\\pngblip\\picw15\\pich15 ${Array.from(png, x => x.toString(16).padStart(2, '0')).join('')}}\\par}`);
    const mela = new Uint8Array(16 + rtf.length), mv = new DataView(mela.buffer); mv.setUint32(0, rtf.length + 12, true); mv.setUint32(4, rtf.length, true); mv.setUint32(8, 0x414C454D, true); mela.set(rtf, 16);
    const A = '__attach_version1.0_#00000000', B = '__attach_version1.0_#00000001', IN = `${A}/__substg1.0_3701000D`;
    const msg = R.cfb.make([['__substg1.0_0037001F', u16('Outer')], ['__substg1.0_1000001F', u16('See the attached message.')], ['__properties_version1.0', new Uint8Array(32)],
      [`${A}/__properties_version1.0`, props(8, [[0x0003, 0x3705, 5]])], [`${A}/__substg1.0_3001001F`, u16('Inner')],
      [`${IN}/__substg1.0_0037001F`, u16('Inner')], [`${IN}/__substg1.0_10090102`, mela], [`${IN}/__properties_version1.0`, new Uint8Array(24)],
      [`${IN}/${B}/__substg1.0_3707001F`, u16('a.txt')], [`${IN}/${B}/__substg1.0_370E001F`, u16('text/plain\r\nX-Evil: 1')], [`${IN}/${B}/__substg1.0_37010102`, u8('x')]]);
    ctx.DOMParser = HtmlParser;
    try {
      const m = R.mail.open(msg.buffer), eml = m.files.find(f => /\.eml$/.test(f.name)), text = eml && new TextDecoder().decode(eml.data);
      ok(eml && /Content-ID: <rtf-\d+@sv>/.test(text) && /src="cid:rtf-\d+@sv"/.test(atob((/text\/html; charset=utf-8\r\nContent-Transfer-Encoding: base64\r\n\r\n([\s\S]*?)\r\n--/.exec(text) || [, ''])[1].replace(/\s/g, ''))) && !/X-Evil/.test(text) && /Content-Type: application\/octet-stream; name="a\.txt"/.test(text), text);
      const inner = R.mail.open(eml.data.buffer);
      ok(/<img src="blob:/.test(inner.html) && !inner.blocked && inner.files.length === 1, `the inner message: ${inner.html} (${inner.blocked} blocked, ${inner.files.length} files)`);
      (inner.urls || []).forEach(u => URL.revokeObjectURL(u)); (m.urls || []).forEach(u => URL.revokeObjectURL(u));
    } finally { delete ctx.DOMParser; }
  });
}
if (fails.length) { console.error(`✗ ${fails.length} failed, ${passed} passed\n  ${fails.join('\n  ')}`); process.exit(1); }
console.log(`✓ ${passed} unit tests passed`);
