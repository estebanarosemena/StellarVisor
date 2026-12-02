/* StellarVisor · developer and system files: what their six viewers share with the rest of the app. The glyphs of their
   store icons, the file icons the theme lacks (a .p7b is a certificate, a .sys a library, an .evtx a log), and the
   store's screenshots drawn in HTML (as js/mocks.js does for the others). The viewers themselves are in their own
   files: js/diff.js (diffs and patches), js/cert.js (certificates and keys), js/pe.js (Windows programs), js/evtx.js
   (event logs), js/mht.js (web archives), js/openapi.js (OpenAPI references inside the JSON viewer) and js/prof.js
   (CPU profiles). Their strings are in i18n/<lang>/devtools.json. */
'use strict';
(() => {
const R = window.R = window.R || {};
const t = (s, v) => R.t(s, v);

/* ---------- the store's glyphs (24 × 24, drawn with the stroke of the others) ---------- */
Object.assign(R.ICONS, {
  diff: '<path d="M7.5 4.5v6M4.5 7.5h6M4.5 16.5h6"/><path d="M14.5 4h4A1.5 1.5 0 0 1 20 5.5v13a1.5 1.5 0 0 1-1.5 1.5h-4z"/><path d="M16.5 8.5h1.5M16.5 12h1.5M16.5 15.5h1.5"/>',
  cert: '<rect x="3.5" y="4.5" width="17" height="12" rx="2"/><path d="M7 8.5h7M7 11.5h4"/><circle cx="16" cy="14.2" r="2.4"/><path d="M14.7 16.3 14 20.3l2-1.1 2 1.1-.7-4"/>',
  chip: '<rect x="3.5" y="4.5" width="17" height="15" rx="2.5"/><path d="M3.5 8.5h17M7.5 12.2l2.6 2.1-2.6 2.1M12.5 16.4h4"/>',
  pulse: '<path d="M3.5 12.5h3.8l2.2-5.5 4 11 2.4-5.5h4.6"/>',
  globe: '<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c2.3 2.4 3.4 5.2 3.4 8.5s-1.1 6.1-3.4 8.5M12 3.5C9.7 5.9 8.6 8.7 8.6 12s1.1 6.1 3.4 8.5"/>',
  flame: '<path d="M12 20.5c-3.5 0-6-2.4-6-5.6 0-3.4 2.7-5 3.5-8.4 1.6 1.2 2.4 2.7 2.4 4.3.9-.6 1.6-1.7 1.8-3 2.6 2 4.3 4.4 4.3 7.1 0 3.2-2.5 5.6-6 5.6z"/>',
  api: '<path d="M8 6.5 3.5 12 8 17.5M16 6.5l4.5 5.5-4.5 5.5M13.5 5l-3 14"/>',
});

/* ---------- file icons the theme has no entry for (its own ones stay) ---------- */
{
  const FI = R.FILE_ICONS && R.FILE_ICONS.ext;
  if (FI) for (const [e, id] of Object.entries({ der: 'certificate', p7b: 'certificate', p7c: 'certificate', csr: 'certificate', sys: 'dll', ocx: 'dll', cpl: 'dll', scr: 'exe', evtx: 'log', mht: 'html', mhtml: 'html', cpuprofile: 'lighthouse' })) if (!FI[e]) FI[e] = id;
}

/* ---------- the store's screenshots ---------- */
const esc = s => R.esc(s);
const L = (w, c = '') => `<i class="ml ${c}" style="width:${w}%"></i>`;
const diffRows = side => [[' ', 'fn open(path: &str) {'], ['-', '    let text = read(path);'], ['+', '    let text = read(path)?;'], [' ', '    render(&text);'], ['+', '    remember(path);'], [' ', '}']]
  .filter(([k]) => side === 'all' || k === ' ' || k === side);
const diffCode = (rows, n0 = 12) => rows.map(([k, s], i) => `<p class="${k === '+' ? 'add' : k === '-' ? 'del' : ''}"><b>${n0 + i}</b><span>${R.md.highlight(s, 'rs')}</span></p>`).join('');
const certCard = (title, sub, state, chain) => `<div class="mk-cert${chain ? ' ch' : ''}"><span class="mk-cert-ic">${R.ic('cert')}</span><span><b>${esc(title)}</b><small>${esc(sub)}</small></span><em class="${state}">${state === 'ok' ? esc(t('Valid')) : esc(t('Expired'))}</em></div>`;
Object.assign(R.MOCK || (R.MOCK = {}), {
  diffSplit: () => `<div class="mk-tools"><span class="pill on">${esc(t('Side by side'))}</span><span class="pill">${esc(t('Unified'))}</span><span class="mk-dstat"><i class="add">+2</i><i class="del">−1</i></span></div>
    <div class="mk-diff"><div>${diffCode(diffRows('-'))}</div><div>${diffCode(diffRows('+'))}</div></div>`,
  diffFiles: () => `<div class="mk-split w"><div class="mk-toc">${['src/main.rs', 'src/viewer.rs', 'README.md', 'Cargo.toml'].map((f, i) => `<p${i === 1 ? ' class="on"' : ''}>${esc(f)}</p>`).join('')}</div><div class="mk-diff one"><div>${diffCode(diffRows('all'), 40)}</div></div></div>`,
  cert: () => `${certCard('example.org', t('Issued by {name}', { name: 'Stellar Sample CA' }), 'ok')}<div class="mk-facts">${[[t('Valid until'), '14/03/2027'], [t('Key'), 'EC P-256'], [t('Names'), 'example.org, www.example.org'], ['SHA-256', '3F:9A:C2:71:…']].map(([k, v]) => `<p><small>${esc(k)}</small><span>${esc(v)}</span></p>`).join('')}</div>`,
  certChain: () => `${certCard('Stellar Sample Root', t('Self-signed'), 'ok', true)}${certCard('Stellar Sample CA', t('Issued by {name}', { name: 'Stellar Sample Root' }), 'ok', true)}${certCard('old.example.org', t('Issued by {name}', { name: 'Stellar Sample CA' }), 'bad', true)}`,
  exe: () => `<div class="mk-exe"><i class="mk-exe-ic">${R.ic('chip')}</i><span><b>Stellar Setup</b><small>Stellar Sample Software · 2.4.1</small></span></div><div class="mk-facts">${[[t('Kind'), t('64-bit program')], [t('Signed by'), 'Stellar Sample Software'], [t('Built'), '02/12/2026'], [t('Asks for'), t('Administrator rights')]].map(([k, v]) => `<p><small>${esc(k)}</small><span>${esc(v)}</span></p>`).join('')}</div>`,
  exeImports: () => `<div class="mk-imp">${[['KERNEL32.dll', ['CreateFileW', 'ReadFile', 'CloseHandle']], ['USER32.dll', ['MessageBoxW', 'CreateWindowExW']], ['ADVAPI32.dll', ['RegOpenKeyExW']]].map(([dll, fns]) => `<div><b>${dll}</b>${fns.map(f => `<span>${f}</span>`).join('')}</div>`).join('')}</div>`,
  evtx: () => `<div class="mk-tools"><span class="pill on">${esc(t('Errors'))} 3</span><span class="pill on">${esc(t('Warnings'))} 5</span><span class="pill">${esc(t('Information'))} 42</span></div><div class="mk-ev-rows">${[['err', '41', 'Kernel-Power'], ['inf', '7036', 'Service Control Manager'], ['warn', '1014', 'DNS Client Events'], ['inf', '4624', 'Security-Auditing'], ['err', '1000', 'Application Error'], ['inf', '6013', 'EventLog']]
    .map(([lv, id, src], i) => `<p><i class="${lv}"></i><span>09:${String(41 - i * 3).padStart(2, '0')}</span><b>${id}</b><span>${src}</span></p>`).join('')}</div>`,
  evtxNote: () => `<div class="mk-split w"><div class="mk-ev-rows s">${['err', 'inf', 'warn', 'inf', 'inf'].map((lv, i) => `<p class="${i === 0 ? 'on' : ''}"><i class="${lv}"></i>${L(70 - i * 8)}</p>`).join('')}</div><div class="mk-ev"><b>Kernel-Power 41</b><p class="mk-wrap">${esc(t('The PC restarted without shutting down cleanly first: it lost power, froze or was turned off by holding the button.'))}</p></div></div>`,
  mht: () => `<div class="mk-mht"><p class="mk-mht-bar">${R.ic('shield')}<span>${esc(t('Scripts and pictures from the internet are blocked.'))}</span></p><div class="mk-paper">${'<b class="mh"></b>'}${L(92)}${L(85)}<i class="mk-ph" style="--g:linear-gradient(160deg,#b8d8f2,#6c8fb4 46%,#2c3f5c 47%,#1a2638)"></i>${L(90)}${L(60)}</div></div>`,
  flame: () => `<div class="mk-flame">${[[[0, 100]], [[0, 62], [63, 37]], [[0, 30], [31, 30], [63, 22], [86, 14]], [[2, 18], [31, 12], [45, 14], [63, 15]], [[4, 9], [33, 7], [64, 9]]]
    .map((row, d) => row.map(([x, w], i) => `<i class="c${(d + i) % 4}" style="left:${x}%;width:${w}%;top:${d * 20}%"></i>`).join('')).join('')}</div>`,
});
})();
