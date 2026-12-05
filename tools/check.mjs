// Interface checks, run by CI before every build and locally with `node tools/check.mjs`:
// - every script parses (as the classic script index.html loads);
// - every file index.html, the CSS and the icon map point to exists;
// - the version is the same in tauri.conf.json, Cargo.toml and the interface (js/core.js R.VERSION);
// - no hex colours in reader.css outside the token sets (the design system's rule: tokens only);
// - every sound the code plays is a file in src/sounds;
// - every sentence is translated, in the interface and in the installer's eight languages.
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import vm from 'node:vm';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const src = join(root, 'src');
const fails = [];
const fail = m => fails.push(m);
const read = p => readFileSync(join(root, p), 'utf8');

// scripts parse, as index.html loads them: classic scripts (not modules, not CommonJS, so a stray top-level return
// fails here as it would in the webview). Parsed in this process: a `node --check` per file started 48 programs, about
// a second each on a busy PC (the whole check took ~50 s; this part now takes ~0.5 s).
for (const f of readdirSync(join(src, 'js')).filter(f => f.endsWith('.js'))) {
  try { new vm.Script(readFileSync(join(src, 'js', f), 'utf8'), { filename: `js/${f}` }); }
  catch (e) { fail(`js/${f} does not parse:\n${String(e.stack || e).split('\n').slice(0, 5).join('\n')}`); }
}

// no invisible control characters in the scripts and stylesheets (tab, line feed and carriage return are fine): a literal
// backspace typed inside a regular expression once hid a bug, since it shows as nothing in an editor; write \b, \x08...
for (const dir of ['js', 'css']) {
  for (const f of readdirSync(join(src, dir)).filter(f => f.endsWith(`.${dir}`))) {
    const text = readFileSync(join(src, dir, f), 'utf8'), m = /[\x00-\x08\x0B\x0C\x0E-\x1F]/.exec(text);
    if (m) fail(`${dir}/${f} has an invisible control character U+${m[0].charCodeAt(0).toString(16).padStart(4, '0').toUpperCase()} on line ${text.slice(0, m.index).split('\n').length}: write it as an escape`);
  }
}

// files referenced by the page and the stylesheets
const html = read('src/index.html');
for (const [, ref] of html.matchAll(/(?:src|href)="([^"#:]+)"/g)) if (!existsSync(join(src, ref))) fail(`index.html points to a missing file: ${ref}`);
for (const css of ['css/stellar.css', 'css/reader.css']) {
  for (const [, ref] of read(`src/${css}`).matchAll(/url\(([^)'"]+)\)/g)) if (!ref.startsWith('data:') && !existsSync(join(src, 'css', ref))) fail(`${css} points to a missing file: ${ref}`);
}

// the icon map
const map = read('src/icons/map.js');
const ids = new Set([...map.matchAll(/:"([a-z0-9_-]+)"/g)].map(m => m[1]));
for (const id of ids) if (!existsSync(join(src, 'icons', 'svg', `${id}.svg`))) fail(`icons/map.js names a missing icon: ${id}.svg`);

// one version everywhere
const conf = JSON.parse(read('src-tauri/tauri.conf.json')).version;
const cargo = /^version = "([^"]+)"/m.exec(read('src-tauri/Cargo.toml'))[1];
const ui = /R\.VERSION = '([^']+)'/.exec(read('src/js/core.js'));
if (!ui) fail('js/core.js has no R.VERSION');
else if (new Set([conf, cargo, ui[1]]).size !== 1) fail(`versions differ: tauri.conf.json ${conf}, Cargo.toml ${cargo}, core.js ${ui[1]}`);

// tokens only in the app's stylesheet (hex colours are allowed inside the sheet themes and the thumbnails' art, .thumb and .mini)
const css = read('src/css/reader.css').replace(/\/\*[\s\S]*?\*\//g, '');
for (const rule of css.split('}')) {
  if (/data-paper=(paper|sepia)|\.pp\.sepia|\.thumb|\.mini|mask-image|printing|@media print/.test(rule)) continue;
  const hex = rule.match(/#[0-9a-fA-F]{3,8}\b/g);
  if (hex) fail(`reader.css uses a hex colour outside the token sets: ${hex[0]} in "${rule.trim().slice(0, 80)}"`);
}

// sounds
const used = new Set();
for (const f of ['js/core.js']) for (const [, ev] of read(`src/${f}`).matchAll(/^\s+(\w+): \{ g:/gm)) used.add(ev);
const files = new Set(readdirSync(join(src, 'sounds')).map(f => f.replace(/\.ogg$/, '')));
for (const ev of used) if (!files.has(ev) && !files.has(`${ev}_1`) && ev !== 'navigate') fail(`sound ${ev} has no file`);

// translations (src/i18n/README.md): every literal key the code passes to t() / R.t() / R.tc() has its Spanish entry; every
// language has every key; a translation keeps the key's {placeholders} and HTML tags
{
  const I18N = join(src, 'i18n'), LANGS = ['es', 'pt', 'it', 'fr', 'zh', 'ja', 'ru'];
  /* a language's area files merged; a key two areas give different translations would depend on the merge order */
  const dict = lang => {
    const d = {}, from = {};
    if (!existsSync(join(I18N, lang))) return d;
    for (const f of readdirSync(join(I18N, lang))) if (f.endsWith('.json')) {
      let part;
      try { part = JSON.parse(readFileSync(join(I18N, lang, f), 'utf8')); } catch (e) { fail(`i18n/${lang}/${f} is not valid JSON: ${e.message}`); continue; }
      for (const [k, v] of Object.entries(part)) {
        if (k in d && d[k] !== v) fail(`i18n/${lang}: "${k.slice(0, 50)}" is translated differently in ${from[k]} and ${f} (keep one)`);
        d[k] = v; from[k] = f;
      }
    }
    return d;
  };
  const es = dict('es');
  const keyRe = /\b(?:R\.)?t\(\s*(?:'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)"|`((?:[^`\\$]|\\.)*)`)/g, ctxRe = /\bR\.tc\(\s*'([^']+)'\s*,\s*'((?:[^'\\]|\\.)*)'/g;
  const unesc = s => s.replace(/\\n/g, '\n').replace(/\\t/g, '\t').replace(/\\(['"`\\])/g, '$1');
  for (const f of readdirSync(join(src, 'js'))) {
    if (!f.endsWith('.js') || f === 'i18n.js') continue;
    const code = read(`src/js/${f}`);
    for (const m of code.matchAll(keyRe)) { const k = unesc(m[1] ?? m[2] ?? m[3]); if (!(k in es)) fail(`js/${f}: no Spanish entry for "${k.slice(0, 70)}"`); }
    for (const m of code.matchAll(ctxRe)) { const k = `${m[1]}|${unesc(m[2])}`; if (!(k in es) && !(unesc(m[2]) in es)) fail(`js/${f}: no Spanish entry for "${k.slice(0, 70)}"`); }
  }
  const marks = s => [...String(s).matchAll(/\{\w+\}|<\/?[a-z]+\b/gi)].map(x => x[0]).sort().join(' ');
  for (const lang of LANGS) {
    const d = lang === 'es' ? es : dict(lang);
    let missing = 0;
    for (const k of Object.keys(es)) {
      if (!(k in d) || d[k] === '') { missing++; continue; }
      if (k !== 'Welcome guide' && marks(k.replace(/^[a-z]+\|/, '')) !== marks(d[k])) fail(`i18n/${lang}: "${k.slice(0, 50)}" changes its {placeholders} or tags`);
    }
    if (missing) fail(`i18n/${lang}: ${missing} of ${Object.keys(es).length} keys have no translation`);
  }
}

// the installer (packaging/StellarVisor.iss): every message it shows has its text in each of its eight languages, and
// every message its script asks for ({cm:X}, CustomMessage('X')) exists
{
  const iss = read('packaging/StellarVisor.iss');
  const ISS_LANGS = ['english', 'spanish', 'portuguese', 'italian', 'french', 'chinesesimplified', 'japanese', 'russian'];
  const msgs = lang => new Set([...iss.matchAll(new RegExp(`^${lang}\\.(\\w+)=`, 'gm'))].map(m => m[1]));
  const en = msgs('english');
  for (const lang of ISS_LANGS.slice(1)) {
    const have = msgs(lang), missing = [...en].filter(k => !have.has(k)), extra = [...have].filter(k => !en.has(k));
    if (missing.length) fail(`StellarVisor.iss: ${lang} has no text for ${missing.join(', ')}`);
    if (extra.length) fail(`StellarVisor.iss: ${lang} has messages English lacks: ${extra.join(', ')}`);
  }
  for (const [, k] of iss.matchAll(/(?:\{cm:|CustomMessage\(')(\w+)/g)) if (!/^(Type|Kind|Group)$/.test(k) && !en.has(k)) fail(`StellarVisor.iss asks for a message it doesn't define: ${k}`);
}

/* FORMATS.md, the list of everything it opens, is generated from the catalog and must match it */
try { execFileSync(process.execPath, [join(root, 'tools', 'formats.mjs'), '--check'], { stdio: 'pipe' }); }
catch { fail('FORMATS.md is out of date: run node tools/formats.mjs'); }

/* each language's dictionary in one file (src/i18n/<lang>.json, what the app reads at the start) is made from the area
   files and must match them */
try { execFileSync(process.execPath, [join(root, 'tools', 'i18n-bundle.mjs'), '--check'], { stdio: 'pipe' }); }
catch { fail('src/i18n/<lang>.json is out of date: run node tools/i18n-bundle.mjs'); }

if (fails.length) { console.error(fails.map(f => `✗ ${f}`).join('\n')); process.exit(1); }
console.log(`✓ interface checks passed (version ${conf})`);
