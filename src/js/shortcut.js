/* StellarVisor · shortcuts (R.shortcut): Windows shortcuts (.lnk), internet shortcuts (.url, .website), macOS web
   locations (.webloc) and Linux launchers (.desktop), read and never followed: what a shortcut opens, with which
   arguments, in which folder, its icon, how its window starts, its key, whether it asks for administrator rights,
   the drive and the PC it was made on (the machine name a .lnk keeps). A shortcut that starts a script host or a
   command line with arguments is pointed out (a common way to hide a command behind an innocent icon). Nothing is run
   and nothing is opened: an internet shortcut's address is copied, or opened in the browser only when you press its
   button (http and https only). The readers are pure (tools/test.mjs). */
'use strict';
(() => {
const R = window.R = window.R || {};
const t = (s, v) => R.t(s, v);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const extOf = n => { const m = /\.([^.\\/]+)$/.exec(n || ''); return m ? m[1].toLowerCase() : ''; };
const u8 = b => (b instanceof Uint8Array ? b : ArrayBuffer.isView(b) ? new Uint8Array(b.buffer, b.byteOffset, b.byteLength) : new Uint8Array(b));
const bad = () => new Error(t("It isn't a shortcut StellarVisor can read, or it's damaged."));
const MAX_STR = 32767;

/* ---------- .lnk (MS-SHLLINK) ---------- */
const LNK_CLSID = [0x01, 0x14, 0x02, 0x00, 0x00, 0x00, 0x00, 0x00, 0xC0, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x46];
const ansi = new TextDecoder('windows-1252');
const utf16 = new TextDecoder('utf-16le');
const cstr = (b, o, max = 1024, wide = false) => {
  if (!(o >= 0 && o < b.length)) return '';
  let e = o; if (wide) { while (e + 1 < b.length && e - o < max * 2 && (b[e] || b[e + 1])) e += 2; return utf16.decode(b.subarray(o, e)); }
  while (e < b.length && e - o < max && b[e]) e++; return ansi.decode(b.subarray(o, e));
};
/* FILETIME (100 ns since 1601) as ms, or 0 */
const filetime = (dv, o) => { const lo = dv.getUint32(o, true), hi = dv.getUint32(o + 4, true); if (!lo && !hi) return 0; const ms = (hi * 4294967296 + lo) / 1e4 - 11644473600000; return ms > 0 && ms < 4102444800000 ? ms : 0; };
const DRIVE = { 0: '', 1: '', 2: 'Removable drive', 3: 'Fixed drive', 4: 'Network drive', 5: 'CD or DVD', 6: 'RAM disk' };
const SHOW = { 1: 'Normal window', 3: 'Maximized', 7: 'Minimized' };
const KNOWN_FOLDERS = { '20d04fe0-3aea-1069-a2d8-08002b30309d': 'This PC', '450d8fba-ad25-11d0-98a8-0800361b1103': 'Documents', '645ff040-5081-101b-9f08-00aa002f954e': 'Recycle Bin', '21ec2020-3aea-1069-a2dd-08002b30309d': 'Control Panel', '208d2c60-3aea-1069-a2d7-08002b30309d': 'Network', '59031a47-3f72-44a7-89c5-5595fe6b30ee': 'User folder', '871c5380-42a0-1069-a2ea-08002b30309d': 'Internet Explorer', '4234d49b-0245-4df3-b780-3893943456e1': 'Applications' };
const guid = (b, o) => { const h = i => b[o + i].toString(16).padStart(2, '0'); return `${h(3)}${h(2)}${h(1)}${h(0)}-${h(5)}${h(4)}-${h(7)}${h(6)}-${h(8)}${h(9)}-${h(10)}${h(11)}${h(12)}${h(13)}${h(14)}${h(15)}`; };
/* the target's path from the item list, when LinkInfo has none: a known folder, a drive, then each folder's or file's
   name (the long one from its 0xBEEF0004 block when there is one) */
function idListPath(b, o, end) {
  const parts = []; let p = o, n = 0;
  while (p + 2 <= end && n++ < 64) {
    const size = b[p] | (b[p + 1] << 8); if (size < 3 || p + size > end) break;
    const type = b[p + 2], it = b.subarray(p, p + size);
    if (type === 0x1F && size >= 20) { const g = guid(it, 4), k = KNOWN_FOLDERS[g]; if (k && k !== 'This PC') parts.push(`[${k}]`); }
    else if ((type & 0x70) === 0x20) { const s = cstr(it, 3, 32); if (/^[A-Za-z]:\\?$/.test(s)) parts.push(s.replace(/\\$/, '')); }
    else if ((type & 0x70) === 0x30 && size > 14) {
      let name = cstr(it, 14, 260), q = 14 + name.length + 1; if (q & 1) q++;
      if (type & 0x04) { name = cstr(it, 14, 260, true); q = 14 + (name.length + 1) * 2; }
      /* the extension block with the long name */
      for (let k = q; k + 8 < size; k++) {
        if (it[k + 4] === 0x04 && it[k + 5] === 0x00 && it[k + 6] === 0xEF && it[k + 7] === 0xBE) {
          const bs = it[k] | (it[k + 1] << 8), ver = it[k + 2] | (it[k + 3] << 8), off = ver >= 9 ? 46 : ver >= 7 ? 42 : ver >= 3 ? 22 : 18;
          if (bs > off && k + bs <= size) { const ln = cstr(it, k + off, 260, true); if (ln) name = ln; }
          break;
        }
      }
      if (name) parts.push(name);
    }
    else if (type === 0x61 || type === 0x71) { /* a URI or a Control Panel item */ }
    p += size;
  }
  return parts.length ? parts.join('\\').replace(/^([A-Za-z]:)(?!\\)/, '$1') : '';
}
function lnk(buf) {
  const b = u8(buf);
  if (b.length < 0x4C || b[0] !== 0x4C || b[1] || b[2] || b[3] || LNK_CLSID.some((v, i) => b[4 + i] !== v)) throw bad();
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength), flags = dv.getUint32(0x14, true), attrs = dv.getUint32(0x18, true);
  const L = { kind: 'lnk', flags, dir: !!(attrs & 0x10), created: filetime(dv, 0x1C), accessed: filetime(dv, 0x24), written: filetime(dv, 0x2C), size: dv.getUint32(0x34, true),
    iconIndex: dv.getInt32(0x38, true), show: dv.getUint32(0x3C, true), hotkey: dv.getUint16(0x40, true), admin: !!(flags & 0x2000), unicode: !!(flags & 0x80) };
  let p = 0x4C;
  if (flags & 1) { if (p + 2 > b.length) throw bad(); const n = dv.getUint16(p, true); if (p + 2 + n > b.length) throw bad(); L.idPath = idListPath(b, p + 2, p + 2 + n); p += 2 + n; }
  if (flags & 2) {
    if (p + 28 > b.length) throw bad();
    const size = dv.getUint32(p, true), hs = dv.getUint32(p + 4, true), lf = dv.getUint32(p + 8, true), end = p + size;
    if (size < 28 || end > b.length) throw bad();
    const at = k => p + dv.getUint32(p + k, true), wide = hs >= 0x24 && size >= 0x24;   /* (the Unicode offsets, when the header has them) */
    let base = '', suffix = '';
    if (lf & 1) {
      const v = at(12);
      if (v + 16 <= end) {
        L.drive = dv.getUint32(v + 4, true); L.serial = dv.getUint32(v + 8, true);
        const lo = dv.getUint32(v + 12, true); L.label = lo === 0x14 && v + 20 <= end ? cstr(b, v + dv.getUint32(v + 16, true), 64, true) : cstr(b, v + lo, 64);
      }
      base = wide && dv.getUint32(p + 28, true) ? cstr(b, at(28), 1024, true) : cstr(b, at(16), 1024);
    }
    if (lf & 2) {
      const c = at(20);
      if (c + 20 <= end) { const net = cstr(b, c + dv.getUint32(c + 8, true), 512), dev = dv.getUint32(c + 4, true) & 1 ? cstr(b, c + dv.getUint32(c + 12, true), 16) : ''; L.share = net; L.device = dev; if (!base) base = net; }
    }
    suffix = wide && dv.getUint32(p + 32, true) ? cstr(b, at(32), 1024, true) : cstr(b, at(24), 1024);
    L.path = base && suffix ? (base.endsWith('\\') ? base + suffix : `${base}\\${suffix}`) : base || suffix;
    p = end;
  }
  const read = () => { if (p + 2 > b.length) throw bad(); const n = Math.min(dv.getUint16(p, true), MAX_STR); p += 2; const len = L.unicode ? n * 2 : n; if (p + len > b.length) throw bad(); const s = L.unicode ? utf16.decode(b.subarray(p, p + len)) : ansi.decode(b.subarray(p, p + len)); p += len; return s; };
  if (flags & 0x04) L.comment = read();
  if (flags & 0x08) L.relative = read();
  if (flags & 0x10) L.workdir = read();
  if (flags & 0x20) L.args = read();
  if (flags & 0x40) L.icon = read();
  /* the extra blocks */
  for (let n = 0; p + 8 <= b.length && n < 64; n++) {
    const size = dv.getUint32(p, true); if (size < 8 || p + size > b.length) break;
    const sig = dv.getUint32(p + 4, true);
    if (sig === 0xA0000001 && size >= 788) L.envTarget = cstr(b, p + 268, 260, true) || cstr(b, p + 8, 260);
    else if (sig === 0xA0000007 && size >= 788) L.envIcon = cstr(b, p + 268, 260, true) || cstr(b, p + 8, 260);
    else if (sig === 0xA0000003 && size >= 96) L.machine = cstr(b, p + 16, 16);
    else if (sig === 0xA0000006 && size >= 788) L.darwin = cstr(b, p + 268, 260, true) || cstr(b, p + 8, 260);
    else if (sig === 0xA000000B && size >= 28) L.known = guid(b, p + 8);
    p += size;
  }
  L.target = L.envTarget || L.path || L.idPath || L.relative || '';
  return L;
}
/* a target worth a second look: a script host or a shell given a command (the way harmful shortcuts hide one). Every
   target the shortcut names is looked at (Windows runs the one of its environment block when there is one, and a
   harmful shortcut may put a harmless path in another); Windows takes / for \ too */
const RISKY = /(^|[\\/])(powershell|powershell_ise|pwsh|cmd|mshta|wscript|cscript|rundll32|regsvr32|certutil|bitsadmin|msiexec|conhost|forfiles|schtasks|curl|bash|wsl|wmic|hh|msbuild|installutil|regasm|regsvcs|cmstp|odbcconf|pcalua|scriptrunner|msxsl)(\.exe)?$/i;
const riskyTarget = L => (L.kind === 'lnk' && L.args ? [L.envTarget, L.path, L.idPath, L.relative, L.target].find(x => x && RISKY.test(String(x).trim().replace(/"/g, ''))) || '' : '');
const risky = L => !!riskyTarget(L);
const hotkeyText = h => {
  const k = h & 0xFF, m = h >> 8; if (!k) return '';
  const key = k >= 0x30 && k <= 0x5A ? String.fromCharCode(k) : k >= 0x70 && k <= 0x87 ? `F${k - 0x6F}` : k === 0x90 ? 'Num Lock' : k === 0x91 ? 'Scroll Lock' : `#${k}`;
  return [m & 2 ? 'Ctrl' : '', m & 1 ? 'Shift' : '', m & 4 ? 'Alt' : '', key].filter(Boolean).join(' + ');
};

/* ---------- .url, .website, .desktop (INI) and .webloc (a property list) ---------- */
/* (objects without a prototype: a section named [constructor] or [__proto__] is only a name, not Object's own) */
function ini(text) {
  const out = Object.create(null); let sec = '';
  for (const raw of String(text).split(/\r?\n/).slice(0, 5000)) {
    const l = raw.trim(); if (!l || l[0] === ';' || l[0] === '#') continue;
    const m = /^\[(.+)\]$/.exec(l); if (m) { sec = m[1].trim(); out[sec] = out[sec] || Object.create(null); continue; }
    const i = l.indexOf('='); if (i > 0 && sec) out[sec][l.slice(0, i).trim()] = l.slice(i + 1).trim().slice(0, 8192);
  }
  return out;
}
const textOf = b => { const x = u8(b); return x[0] === 0xFF && x[1] === 0xFE ? utf16.decode(x.subarray(2)) : new TextDecoder().decode(x).replace(/^\uFEFF/, ''); };
function urlFile(buf) {
  const I = ini(textOf(buf)), S = I.InternetShortcut || I.internetshortcut || I.DEFAULT;
  if (!S || !S.URL) throw bad();
  return { kind: 'url', url: S.URL, icon: S.IconFile || '', iconIndex: S.IconIndex != null ? +S.IconIndex || 0 : null, hotkey: +S.HotKey || 0, show: +S.ShowCommand || 0, workdir: S.WorkingDirectory || '', modified: S.Modified || '' };
}
function desktop(buf) {
  const I = ini(textOf(buf)), S = I['Desktop Entry']; if (!S) throw bad();
  return { kind: 'desktop', type: S.Type || '', name: S.Name || '', comment: S.Comment || '', url: S.URL || '', exec: S.Exec || '', icon: S.Icon || '', workdir: S.Path || '', terminal: /^true$/i.test(S.Terminal || '') };
}
function webloc(buf) {
  const b = u8(buf), s = new TextDecoder().decode(b);
  if (s.startsWith('bplist')) {
    /* a binary property list: the URL is its only long string; the first http(s) one */
    const m = /https?:\/\/[\x21-\x7e]+/.exec(new TextDecoder('latin1').decode(b)); if (m) return { kind: 'url', url: m[0] };
    throw bad();
  }
  const m = /<key>\s*URL\s*<\/key>\s*<string>([^<]*)<\/string>/i.exec(s); if (!m) throw bad();
  return { kind: 'url', url: m[1].replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").trim() };
}
function read(buf, name) {
  const e = extOf(name);
  if (e === 'lnk') return lnk(buf);
  if (e === 'webloc') return webloc(buf);
  if (e === 'desktop') return desktop(buf);
  return urlFile(buf);
}

/* ---------- the view ---------- */
const dateF = () => new Intl.DateTimeFormat(R.i18n ? R.i18n.locale : 'en-US', { dateStyle: 'medium', timeStyle: 'short' });
const fact = (k, v, mono) => v ? `<div><dt>${esc(k)}</dt><dd${mono ? ' class="kx-mono"' : ''}>${esc(v)}</dd></div>` : '';
const httpish = u => /^https?:\/\//i.test(String(u || ''));
async function open(buf, name) { return { s: read(buf, name), name }; }
function render(d, ctx) {
  const V = d.view, S = V.s, df = dateF(), when = ms => ms ? df.format(new Date(ms)) : '';
  ctx.body.className = 'pages';
  const title = String(d.name).replace(/\.(lnk|url|website|webloc|desktop)$/i, '');
  let rows = '', main = '', kind = '';
  if (S.kind === 'lnk') {
    kind = S.dir ? t('Shortcut to a folder') : t('Windows shortcut');
    main = S.target || S.darwin || (S.known ? t('A Windows folder ({id})', { id: S.known }) : '');
    rows = fact(t('Target'), main, true) + fact(t('Arguments'), S.args, true) + fact(t('Start in'), S.workdir, true)
      + fact(t('Icon'), S.envIcon || S.icon ? `${S.envIcon || S.icon}${S.iconIndex ? `, ${S.iconIndex}` : ''}` : '', true)
      + fact(t('Comment'), S.comment) + fact(t('Run'), SHOW[S.show] ? t(SHOW[S.show]) : '') + fact(t('Shortcut key'), hotkeyText(S.hotkey))
      + fact(t('Administrator rights'), S.admin ? t('Asks for them') : '')
      + fact(t('Installer package'), S.darwin ? t('Advertised by Windows Installer ({id})', { id: S.darwin }) : '')
      + fact(t('Relative path'), S.relative && S.relative !== main ? S.relative : '', true)
      + fact(t('Drive'), [S.label ? `«${S.label}»` : '', DRIVE[S.drive] ? t(DRIVE[S.drive]) : '', S.serial ? S.serial.toString(16).toUpperCase().padStart(8, '0').replace(/^(.{4})/, '$1-') : ''].filter(Boolean).join(' · '))
      + fact(t('Network share'), S.share, true)
      + fact(t('Made on the PC'), S.machine)
      + fact(t('Target created'), when(S.created)) + fact(t('Target changed'), when(S.written)) + fact(t('Target size'), S.size && !S.dir ? R.bytes(S.size) : '');
  } else if (S.kind === 'desktop') {
    kind = t('Linux launcher');
    main = S.url || S.exec;
    rows = fact(t('Name'), S.name) + fact(t('Kind'), S.type) + fact(S.url ? t('Address') : t('Command'), main, true) + fact(t('Start in'), S.workdir, true) + fact(t('Icon'), S.icon, true) + fact(t('Comment'), S.comment) + fact(t('Run'), S.terminal ? t('In a terminal') : '');
  } else {
    kind = t('Internet shortcut');
    main = S.url;
    rows = fact(t('Address'), S.url, true) + fact(t('Icon'), S.icon ? `${S.icon}${S.iconIndex ? `, ${S.iconIndex}` : ''}` : '', true) + fact(t('Shortcut key'), hotkeyText(S.hotkey || 0)) + fact(t('Start in'), S.workdir, true);
  }
  const rt = riskyTarget(S);
  const warn = rt ? `<p class="kx-note bad">${R.ic ? R.ic('shield') : ''}<span>${esc(t('This shortcut starts {name} with a command. Shortcuts like this are sometimes used to hide something harmful: read the arguments before you open it.', { name: String(rt).trim().replace(/"/g, '').split(/[\\/]/).pop() }))}</span></p>` : '';
  const scheme = S.kind !== 'lnk' && main && !httpish(main) && /^[a-z][a-z0-9+.-]*:/i.test(main) ? `<p class="kx-note">${esc(t('This address doesn’t start with http or https: it may open a program instead of a web page.'))}</p>` : '';
  ctx.body.innerHTML = `<div class="pg md-body wide kx-pg">
    <header class="kx-head"><span class="kx-ic">${R.ic ? R.ic('link') : ''}</span><div><h1>${esc(title)}</h1><p class="kx-sub">${esc(kind)}</p></div></header>
    ${warn}${scheme}
    ${main ? `<p class="kx-main"><code>${esc(main)}${S.args ? ` <b>${esc(S.args)}</b>` : ''}</code></p>` : ''}
    <div class="kx-acts">${main ? `<button class="btn sec sm" data-kx="copy">${esc(S.kind === 'lnk' ? t('Copy the target') : t('Copy the address'))}</button>` : ''}${S.kind !== 'lnk' && httpish(main) ? `<button class="btn sec sm" data-kx="web">${esc(t('Open in the browser'))}</button>` : ''}</div>
    <dl class="kx-facts">${rows}</dl>
    <p class="kx-foot">${esc(t('StellarVisor only reads the shortcut: nothing it points to is opened or run.'))}</p>
  </div>`;
  ctx.body.querySelector('.kx-pg').addEventListener('click', e => {
    const a = e.target.closest('[data-kx]'); if (!a) return;
    if (a.dataset.kx === 'copy') { const v = S.kind === 'lnk' && S.args ? `"${main}" ${S.args}` : main; if (navigator.clipboard) navigator.clipboard.writeText(v).then(() => R.toast && R.toast(t('Copied'), { sub: v.length > 120 ? `${v.slice(0, 120)}…` : v, sound: 'copy' }), () => {}); }
    else if (a.dataset.kx === 'web' && httpish(main)) { if (R.native && R.native.openUrl) R.native.openUrl(main).catch(() => {}); else window.open(main, '_blank', 'noopener'); }
  });
  return { stats: [[S.kind === 'lnk' ? 'LNK' : extOf(d.name).toUpperCase(), t('format')], [S.kind === 'lnk' ? (S.admin ? t('Administrator') : t('Normal')) : /^https:/i.test(main) ? 'HTTPS' : httpish(main) ? 'HTTP' : '—', t('kind')], [rt ? t('Check it') : t('Nothing odd'), t('status')]], toc: [] };
}
/* the preview's sample: a .lnk to a program with arguments, made here */
function sample(name) {
  const e = extOf(name);
  if (e !== 'lnk') return new TextEncoder().encode('[InternetShortcut]\r\nURL=https://github.com/estebanarosemena/StellarVisor\r\nIconIndex=0\r\n');
  const enc = s => { const o = new Uint8Array(2 + s.length * 2); o[0] = s.length & 255; o[1] = s.length >> 8; for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); o[2 + i * 2] = c & 255; o[3 + i * 2] = c >> 8; } return o; };
  const target = 'C:\\Program Files\\StellarVisor\\stellarvisor.exe', ansiZ = s => Uint8Array.from([...s].map(c => c.charCodeAt(0)).concat(0));
  const vol = Uint8Array.from([...new Uint8Array(16), ...ansiZ('Windows')]); new DataView(vol.buffer).setUint32(0, vol.length, true); new DataView(vol.buffer).setUint32(4, 3, true); new DataView(vol.buffer).setUint32(8, 0x5A3C9E21, true); new DataView(vol.buffer).setUint32(12, 16, true);
  const base = ansiZ(target), info = new Uint8Array(28 + vol.length + base.length + 1), iv = new DataView(info.buffer);
  iv.setUint32(0, info.length, true); iv.setUint32(4, 28, true); iv.setUint32(8, 1, true); iv.setUint32(12, 28, true); iv.setUint32(16, 28 + vol.length, true); iv.setUint32(24, info.length - 1, true);
  info.set(vol, 28); info.set(base, 28 + vol.length);
  const head = new Uint8Array(0x4C), hv = new DataView(head.buffer);
  hv.setUint32(0, 0x4C, true); head.set(LNK_CLSID, 4); hv.setUint32(0x14, 2 | 4 | 0x10 | 0x20 | 0x40 | 0x80, true); hv.setUint32(0x18, 0x20, true);
  const ft = ms => { const v = BigInt(ms + 11644473600000) * 10000n; return [Number(v & 0xFFFFFFFFn), Number(v >> 32n)]; };
  for (const [o, ms] of [[0x1C, Date.UTC(2026, 10, 2, 9, 30)], [0x24, Date.UTC(2026, 11, 4, 18, 5)], [0x2C, Date.UTC(2026, 11, 3, 12, 0)]]) { const [lo, hi] = ft(ms); hv.setUint32(o, lo, true); hv.setUint32(o + 4, hi, true); }
  hv.setUint32(0x34, 14680064, true); hv.setUint32(0x3C, 3, true); hv.setUint16(0x40, 0x0653, true);
  const parts = [head, info, enc('StellarVisor, your files in one window'), enc('C:\\Users\\Public\\Documents'), enc('--focus "Welcome.md"'), enc('C:\\Program Files\\StellarVisor\\stellarvisor.exe'), new Uint8Array(4)];
  const out = new Uint8Array(parts.reduce((s, x) => s + x.length, 0)); let o = 0; for (const x of parts) { out.set(x, o); o += x.length; }
  return out.buffer;
}
/* the run states', drives' and others' names, for the translations */
void [t('Normal window'), t('Maximized'), t('Minimized'), t('Removable drive'), t('Fixed drive'), t('Network drive'), t('CD or DVD'), t('RAM disk')];
R.shortcut = { lnk, urlFile, desktop, webloc, read, risky, hotkeyText, open, render, sample };
})();
