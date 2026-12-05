// Writes one dictionary per language, src/i18n/<lang>.json, from the area files that are the source of truth
// (src/i18n/<lang>/<area>.json, merged in the order of AREAS in js/i18n.js, as js/i18n.js merges them). js/i18n.js
// reads this one file before the first paint instead of fourteen (each a synchronous request: ~200 to 500 ms of the
// start in the preview, against ~20 ms for one); without it, it falls back to the area files.
// `node tools/i18n-bundle.mjs` writes the files; `node tools/i18n-bundle.mjs --check` fails when one is out of date
// (tools/check.mjs runs it).
import { readFileSync, writeFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const I18N = join(root, 'src', 'i18n');

/* the areas and their order, read from js/i18n.js (one list for both) */
export function areas() {
  const m = /const AREAS = \[([^\]]*)\]/.exec(readFileSync(join(root, 'src', 'js', 'i18n.js'), 'utf8'));
  if (!m) throw new Error('js/i18n.js has no AREAS list');
  return [...m[1].matchAll(/'([a-z0-9-]+)'/g)].map(x => x[1]);
}
export function langs() {
  return readdirSync(I18N).filter(d => /^[a-z]{2}$/.test(d) && statSync(join(I18N, d)).isDirectory()).sort();
}
/* a language's dictionary, as js/i18n.js builds it from the area files */
export function bundle(lang, list = areas()) {
  const d = {};
  for (const a of list) {
    const f = join(I18N, lang, `${a}.json`);
    if (existsSync(f)) Object.assign(d, JSON.parse(readFileSync(f, 'utf8')));
  }
  return `${JSON.stringify(d)}\n`;
}

const check = process.argv.includes('--check'), list = areas(), stale = [];
for (const lang of langs()) {
  const out = join(I18N, `${lang}.json`), text = bundle(lang, list);
  const now = existsSync(out) ? readFileSync(out, 'utf8').replace(/\r\n/g, '\n') : null;
  if (now === text) continue;
  if (check) stale.push(`${lang}.json`); else { writeFileSync(out, text); console.log(`wrote src/i18n/${lang}.json`); }
}
if (check && stale.length) { console.error(`src/i18n bundles out of date: ${stale.join(', ')} (run node tools/i18n-bundle.mjs)`); process.exit(1); }
