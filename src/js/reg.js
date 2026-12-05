/* StellarVisor · Windows registry files (.reg): what a double click would write into the registry, read before it is
   ever imported. Every key it creates or deletes, each of its values decoded (text, numbers, lists, expandable text,
   binary), and plain warnings where a change matters: a program that starts with Windows, a policy, a file type taken
   over, a service, a debugger slipped in front of a program, the sign-in. Nothing is imported: StellarVisor only
   reads the file. Regedit 5 (UTF-16) and REGEDIT4 files both open (tools/test.mjs runs the reader). */
'use strict';
(() => {
const R = window.R = window.R || {};
const t = (s, v) => R.t(s, v);
const D = () => R.dd;
const MAX_KEYS = 200000;
const HIVES = { HKLM: 'HKEY_LOCAL_MACHINE', HKCU: 'HKEY_CURRENT_USER', HKCR: 'HKEY_CLASSES_ROOT', HKU: 'HKEY_USERS', HKCC: 'HKEY_CURRENT_CONFIG' };
const TYPE = { 0: 'REG_NONE', 1: 'REG_SZ', 2: 'REG_EXPAND_SZ', 3: 'REG_BINARY', 4: 'REG_DWORD', 5: 'REG_DWORD_BIG_ENDIAN', 6: 'REG_LINK', 7: 'REG_MULTI_SZ', 8: 'REG_RESOURCE_LIST', 11: 'REG_QWORD' };

/* a quoted string of the file: "a \"b\" c\\d" (the backslash escapes only \ and ") */
function quoted(s, i) {
  let out = ''; i++;
  while (i < s.length && s[i] !== '"') { if (s[i] === '\\' && i + 1 < s.length) { out += s[i + 1]; i += 2; } else out += s[i++]; }
  return i < s.length ? [out, i + 1] : null;
}
const hexBytes = s => { const h = s.replace(/[\s\\]/g, ''); if (!h) return new Uint8Array(0); const parts = h.split(','); const b = new Uint8Array(parts.length); for (let i = 0; i < parts.length; i++) { const v = parseInt(parts[i], 16); if (!/^[\da-f]{1,2}$/i.test(parts[i])) return null; b[i] = v; } return b; };
const utf16 = b => { let s = ''; for (let i = 0; i + 1 < b.length; i += 2) s += String.fromCharCode(b[i] | (b[i + 1] << 8)); return s; };
/* REGEDIT4 writes the text of hex(2) and hex(7) values a byte a character, in the Windows code page (unless every
   second byte is zero: then it is UTF-16 after all, as some tools write it) */
let ANSI = null;
const ansi = b => { let wide = b.length >= 2 && b.length % 2 === 0; for (let i = 1; wide && i < b.length; i += 2) if (b[i]) wide = false; return wide ? utf16(b) : (ANSI || (ANSI = new TextDecoder('windows-1252'))).decode(b); };
/* a value's data: [type, shown text, plain value]; old: a REGEDIT4 file */
function data(raw, old) {
  if (raw === '-') return { del: true };
  if (raw[0] === '"') { const q = quoted(raw, 0); return q ? { type: 'REG_SZ', text: q[0] } : null; }
  let m = /^dword:([\da-f]{1,8})$/i.exec(raw);
  if (m) { const v = parseInt(m[1], 16) >>> 0; return { type: 'REG_DWORD', text: `${v} (0x${m[1].toLowerCase().padStart(8, '0')})`, num: v }; }
  m = /^hex(?:\(([\da-f]{1,8})\))?:([\s\S]*)$/i.exec(raw);
  if (!m) return null;
  const kind = m[1] ? parseInt(m[1], 16) : 3, b = hexBytes(m[2]);
  if (!b) return null;
  const type = TYPE[kind] || `REG_${kind}`;
  const str = old ? ansi : utf16;
  if (kind === 2 || kind === 1 || kind === 6) return { type, text: str(b).replace(/\0+$/, '') };
  if (kind === 7) { const parts = str(b).replace(/\0+$/, '').split('\0'); return { type, text: parts.join('\n'), list: parts }; }
  if (kind === 11 && b.length === 8) { let v = 0n; for (let i = 7; i >= 0; i--) v = (v << 8n) | BigInt(b[i]); return { type, text: `${v} (0x${v.toString(16).padStart(16, '0')})` }; }
  if (kind === 4 && b.length === 4) { const v = (b[0] | (b[1] << 8) | (b[2] << 16) | (b[3] << 24)) >>> 0; return { type, text: `${v} (0x${v.toString(16).padStart(8, '0')})` }; }
  return { type, text: b.length ? `${b.length} B · ${[...b.subarray(0, 48)].map(x => x.toString(16).padStart(2, '0')).join(' ')}${b.length > 48 ? ' …' : ''}` : t('(empty)'), bin: b };
}
function parse(text) {
  const lines = String(text).replace(/^\uFEFF/, '').split(/\r\n|\n|\r/);
  const head = (lines[0] || '').trim();
  if (!/^(Windows Registry Editor Version 5\.00|REGEDIT4)$/i.test(head)) throw new Error(t("This isn't a registry file (it should start with “Windows Registry Editor Version 5.00” or “REGEDIT4”)."));
  const keys = [], bad = [], old = /^REGEDIT4$/i.test(head);
  let key = null, cut = false;
  for (let i = 1; i < lines.length; i++) {
    let line = lines[i];
    const no = i + 1;
    /* a value's data may go on over several lines, each ending in a backslash (gathered and joined once: a big binary
       value is thousands of lines) */
    if (/\\\s*$/.test(line) && !/^\s*[[;]/.test(line) && i + 1 < lines.length) {
      const parts = [line.replace(/\\\s*$/, '')];
      for (;;) { const next = lines[++i].trim(); if (/\\$/.test(next) && i + 1 < lines.length) parts.push(next.slice(0, -1)); else { parts.push(next); break; } }
      line = parts.join('');
    }
    const s = line.trim();
    if (!s || s[0] === ';') continue;
    if (s[0] === '[') {
      const m = /^\[(-?)([^\]]*)\]\s*(;.*)?$/.exec(s);
      if (!m || !m[2].trim()) { bad.push(no); key = null; continue; }
      if (keys.length >= MAX_KEYS) { cut = true; break; }
      let path = m[2].trim();
      const root = path.split('\\')[0].toUpperCase();
      if (HIVES[root]) path = HIVES[root] + path.slice(root.length);
      key = { path, del: !!m[1], values: [], line: no };
      keys.push(key);
      continue;
    }
    if (!key) { bad.push(no); continue; }
    let name, rest;
    if (s[0] === '@') { name = ''; rest = s.slice(1); }
    else if (s[0] === '"') { const q = quoted(s, 0); if (!q) { bad.push(no); continue; } name = q[0]; rest = s.slice(q[1]); }
    else { bad.push(no); continue; }
    const eq = /^\s*=\s*/.exec(rest); if (!eq) { bad.push(no); continue; }
    const v = data(rest.slice(eq[0].length).trim(), old);
    if (!v) { bad.push(no); continue; }
    key.values.push({ name, ...v, line: no });
  }
  return { version: old ? 'REGEDIT4' : '5.00', keys, bad, cut };
}
function open(buf, name = '') {
  const b = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  const text = b[0] === 0xFF && b[1] === 0xFE ? new TextDecoder('utf-16le').decode(b.subarray(2)) : R.oxml.decode(b);
  const V = parse(text); V.name = name; V.size = b.length; V.notes = notesOf(V); return V;
}

/* ---------- what matters in a change: [test on the key's path (and the value), what it means] ---------- */
const RULES = () => [
  [/\\Microsoft\\Windows\\CurrentVersion\\(Run|RunOnce|RunServices|RunServicesOnce)(Ex)?$/i, t('Starts a program with Windows')],
  [/\\Microsoft\\Windows NT\\CurrentVersion\\Winlogon$/i, t('Changes how Windows signs you in')],
  [/\\Microsoft\\Windows NT\\CurrentVersion\\Image File Execution Options\\/i, t('Runs another program in place of a program (a “debugger”)')],
  [/\\SYSTEM\\(CurrentControlSet|ControlSet\d+)\\Services\\/i, t('Adds or changes a Windows service or driver')],
  [/\\Policies\\/i, t('Sets a policy (what you are allowed to do or change)')],
  [/\\(Software\\Classes|HKEY_CLASSES_ROOT)\\[^\\]*\\shell(ex)?\\/i, t('Changes what happens when you open a type of file')],
  [/^HKEY_CLASSES_ROOT\\\.|\\Software\\Classes\\\./i, t('Changes which program opens a type of file')],
  [/\\Explorer\\(Shell Folders|User Shell Folders)$/i, t('Moves a personal folder')],
  [/\\Windows Defender\\|\\Microsoft\\Windows Defender/i, t('Changes Microsoft Defender')],
  [/\\Microsoft\\Windows\\CurrentVersion\\Explorer\\(ShellExecuteHooks|Browser Helper Objects)/i, t('Adds a program that runs inside File Explorer')],
  [/\\Control\\Session Manager$/i, t('Changes what Windows does as it starts')],
  [/\\Internet Settings$/i, t('Changes the internet and proxy settings')],
  [/\\Environment$/i, t('Changes environment variables')],
];
function notesOf(V) {
  const out = new Map(), rules = RULES();
  V.keys.forEach((k, i) => { for (const [re, what] of rules) if (re.test(k.path)) { const o = out.get(what) || { what, keys: [] }; o.keys.push(i); out.set(what, o); } });
  return [...out.values()];
}

function render(d, ctx) {
  const V = d.view, dd = D(), esc = dd.esc, ui = d.ui || (d.ui = { q: '' });
  const nVals = V.keys.reduce((s, k) => s + k.values.length, 0), dels = V.keys.filter(k => k.del).length + V.keys.reduce((s, k) => s + k.values.filter(v => v.del).length, 0);
  const hives = [...new Set(V.keys.map(k => k.path.split('\\')[0]))];
  ctx.body.className = 'pages';
  ctx.body.innerHTML = `<div class="pg md-body wide dd-pg reg-pg">
    <header class="dd-head"><div class="dd-bar">
      <label class="lg-q dd-q">${dd.ICON('search')}<input type="search" placeholder="${esc(t('Search the keys and values'))}" value="${esc(ui.q)}" spellcheck="false" aria-label="${esc(t('Search the keys and values'))}"></label>
      <span class="dd-count" aria-live="polite"></span><span class="sb-sp"></span><span class="dd-fmt">${esc(t('Registry file'))} · ${esc(V.version)}</span></div></header>
    <p class="dd-note info">${dd.ICON('shield')}<span>${esc(t('This is what the file would change if you imported it. StellarVisor only reads it: nothing is written into the registry.'))}</span></p>
    ${dd.cards([[t('Keys'), dd.num(V.keys.length)], [t('Values'), dd.num(nVals)], dels ? [t('Deletions'), dd.num(dels), 'neg'] : null, [t('Where'), hives.map(h => Object.keys(HIVES).find(k => HIVES[k] === h.toUpperCase()) || h).join(', ') || '—']])}
    ${V.notes.length ? `<section class="reg-warn" id="reg-notes"><h3>${dd.ICON('shield')}${esc(t('Worth a look before importing'))}</h3><ul>${V.notes.map(n => `<li><b>${esc(n.what)}</b>${n.keys.slice(0, 6).map(i => `<button class="reg-go" data-reggo="${i}">${esc(V.keys[i].path)}</button>`).join('')}${n.keys.length > 6 ? `<small>${esc(t('and {n} more', { n: dd.num(n.keys.length - 6) }))}</small>` : ''}</li>`).join('')}</ul></section>` : ''}
    ${V.cut ? `<p class="dd-note">${dd.ICON('shield')}<span>${esc(t('Only the first {n} keys are shown.', { n: dd.num(MAX_KEYS) }))}</span></p>` : ''}
    ${V.bad.length ? `<p class="dd-note">${dd.ICON('x')}<span>${esc(V.bad.length === 1 ? t('Line {n} could not be read and was skipped.', { n: V.bad[0] }) : t('{n} lines could not be read and were skipped (from line {first}).', { n: dd.num(V.bad.length), first: V.bad[0] }))}</span></p>` : ''}
    <div class="reg-keys"></div>
  </div>`;
  const root = ctx.body.querySelector('.reg-pg'), box = root.querySelector('.reg-keys'), count = root.querySelector('.dd-count');
  const SHOW = 600;
  const paint = () => {
    const q = dd.fold(ui.q.trim());
    const hit = k => !q || dd.fold(k.path).includes(q) || k.values.some(v => dd.fold(`${v.name} ${v.text || ''}`).includes(q));
    const list = []; V.keys.forEach((k, i) => { if (hit(k)) list.push(i); });
    count.textContent = q ? t('{n} of {total}', { n: dd.num(list.length), total: dd.num(V.keys.length) }) : '';
    const html = list.slice(0, ui.more ? list.length : SHOW).map(i => {
      const k = V.keys[i], parts = k.path.split('\\');
      return `<section class="reg-key${k.del ? ' del' : ''}" id="reg-k-${i}"><h4 title="${esc(k.path)}">${dd.ICON('folder')}<span>${parts.slice(0, -1).map(p => `<small>${esc(p)}\\</small>`).join('')}<b>${esc(parts[parts.length - 1])}</b></span>${k.del ? `<em class="reg-del">${esc(t('Deletes this key and everything in it'))}</em>` : ''}</h4>
        ${k.values.length ? `<table class="reg-vals"><thead><tr><th scope="col">${esc(t('Name'))}</th><th scope="col">${esc(t('Type'))}</th><th scope="col">${esc(t('Data'))}</th></tr></thead><tbody>${k.values.map(v => `<tr class="${v.del ? 'del' : ''}"><td class="rn">${v.name ? esc(v.name) : `<i>${esc(t('(Default)'))}</i>`}</td><td class="rt">${v.del ? '' : esc(v.type)}</td><td class="rd">${v.del ? `<em class="reg-del">${esc(t('Deletes this value'))}</em>` : esc(v.text)}</td></tr>`).join('')}</tbody></table>` : k.del ? '' : `<p class="dd-faint">${esc(t('Creates the key, with no values.'))}</p>`}</section>`;
    }).join('') || `<div class="es es-sm"><b>${esc(t('Nothing found'))}</b><p>${esc(t('No key or value matches the search.'))}</p></div>`;
    box.innerHTML = html + (list.length > SHOW && !ui.more ? `<p class="dd-more"><button class="btn ghost sm" data-regmore>${esc(t('Show all {n}', { n: dd.num(list.length) }))}</button></p>` : '');
    ctx.refind();
    return list;
  };
  dd.typed(root.querySelector('.dd-q input'), v => { ui.q = v; paint(); }, 120);
  root.addEventListener('click', e => {
    if (e.target.closest('[data-regmore]')) { ui.more = true; paint(); return; }
    const go = e.target.closest('[data-reggo]'); if (go) { if (ui.q) { ui.q = ''; root.querySelector('.dd-q input').value = ''; } const i = +go.dataset.reggo; if (i >= SHOW) ui.more = true; paint(); const el = root.querySelector(`#reg-k-${i}`); if (el) { el.scrollIntoView({ block: 'start', behavior: 'smooth' }); el.classList.add('flash'); setTimeout(() => el.classList.remove('flash'), 1200); } }
  });
  paint();
  const toc = [...(V.notes.length ? [{ lv: 1, text: t('Worth a look before importing'), id: 'reg-notes' }] : []), ...V.keys.slice(0, Math.min(SHOW, 300)).map((k, i) => ({ lv: 1, text: k.path.split('\\').slice(-2).join('\\'), id: `reg-k-${i}` }))];
  return { stats: [[dd.num(V.keys.length), V.keys.length === 1 ? t('key') : t('keys')], [dd.num(nVals), nVals === 1 ? t('value') : t('values')], [dd.num(V.notes.length), V.notes.length === 1 ? t('warning') : t('warnings')]], toc };
}

/* ---------- the preview's sample: a tweak downloaded from the internet ---------- */
function sample() {
  const s = `Windows Registry Editor Version 5.00\r\n\r\n; Dark mode and a few tweaks\r\n[HKEY_CURRENT_USER\\Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize]\r\n"AppsUseLightTheme"=dword:00000000\r\n"SystemUsesLightTheme"=dword:00000000\r\n\r\n[HKEY_CURRENT_USER\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\Advanced]\r\n"HideFileExt"=dword:00000000\r\n"LaunchTo"=dword:00000001\r\n\r\n[HKEY_CURRENT_USER\\Software\\Microsoft\\Windows\\CurrentVersion\\Run]\r\n"TweakHelper"="\\"C:\\\\Users\\\\Public\\\\Tools\\\\tweak-helper.exe\\" --tray"\r\n\r\n[HKEY_CURRENT_USER\\Environment]\r\n"TOOLS"=hex(2):25,00,55,00,53,00,45,00,52,00,50,00,52,00,4f,00,46,00,49,00,4c,00,\\\r\n  45,00,25,00,5c,00,54,00,6f,00,6f,00,6c,00,73,00,00,00\r\n\r\n[HKEY_LOCAL_MACHINE\\SOFTWARE\\Policies\\Microsoft\\Windows\\WindowsUpdate\\AU]\r\n"NoAutoRebootWithLoggedOnUsers"=dword:00000001\r\n"Folders"=hex(7):44,00,6f,00,63,00,73,00,00,00,4d,00,75,00,73,00,69,00,63,00,00,00,00,00\r\n\r\n[-HKEY_CURRENT_USER\\Software\\OldTweaks]\r\n\r\n[HKEY_CURRENT_USER\\Software\\Example\\Settings]\r\n@="Example"\r\n"Window"=hex:2c,00,00,00,02,00,00,00,03,00,00,00\r\n"Limit"=hex(b):00,e4,0b,54,02,00,00,00\r\n"Obsolete"=-\r\n`;
  const b = new Uint8Array(2 + s.length * 2); b[0] = 0xFF; b[1] = 0xFE;
  for (let i = 0; i < s.length; i++) { b[2 + i * 2] = s.charCodeAt(i) & 255; b[3 + i * 2] = s.charCodeAt(i) >> 8; }
  return b.buffer;
}

R.reg = { parse, open, data, notesOf, render, sample };
})();
