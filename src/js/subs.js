/* StellarVisor · subtitles (.srt, .vtt, .ass/.ssa, .sbv, .lrc).
   The file is read as bytes and its text found here (UTF-8, UTF-16 with or without a BOM, otherwise Windows-1252), so a
   subtitle from an old player keeps its accents. Each cue is shown as it plays: its number, when it starts and ends,
   and its text (ASS/SSA override tags and VTT voice tags taken out, italics and bold kept), with a timeline of the whole
   film above. Edit changes the text and the times, moves every cue at once, syncs them from two points (cue N should
   start at X) and fixes cues that run over the next one; the result is saved as a new SRT or VTT copy, never over the
   original. The parsers and the writers are pure functions (tools/test.mjs). */
'use strict';
(() => {
const R = window.R = window.R || {};
const t = (s, v) => R.t(s, v);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const extOf = n => { const m = /\.([^.]+)$/.exec(n || ''); return m ? m[1].toLowerCase() : ''; };
/* Undo's arrow (the PDF bar's), for the bulk changes */
if (R.ICONS && !R.ICONS.undo) R.ICONS.undo = '<path d="M9.5 6.5 5 11l4.5 4.5"/><path d="M5 11h9.5a4.5 4.5 0 0 1 0 9H12"/>';

/* ---------- the text of a file: UTF-8, UTF-16 (BOM or many zero bytes on one side) or Windows-1252 ---------- */
/* folded (calendars and contacts): a long line cut into several by bytes, as some programs do, may part a character
   in two ("\xC3", line break and space, "\xA9"); read as it is, the file isn't UTF-8 and every accent in it turned
   into Windows-1252 nonsense. Those breaks are taken out first (only those: a byte of a character before the break,
   another after the space), and the file is read as UTF-8 when it then is */
const mendFolds = b => {
  const out = new Uint8Array(b.length); let n = 0, cut = 0;
  for (let i = 0; i < b.length; i++) {
    const c = b[i];
    if ((c === 13 || c === 10) && i && b[i - 1] >= 0x80) {
      const j = c === 13 && b[i + 1] === 10 ? i + 2 : i + 1;
      if ((b[j] === 32 || b[j] === 9) && b[j + 1] >= 0x80 && b[j + 1] < 0xC0) { i = j; cut++; continue; }
    }
    out[n++] = c;
  }
  return cut ? out.subarray(0, n) : null;
};
function decode(buf, folded) {
  const b = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  const dec = (enc, from = 0) => new TextDecoder(enc).decode(b.subarray(from));
  if (b[0] === 0xEF && b[1] === 0xBB && b[2] === 0xBF) return { text: dec('utf-8', 3), enc: 'UTF-8', bom: true };
  if (b[0] === 0xFF && b[1] === 0xFE) return { text: dec('utf-16le', 2), enc: 'UTF-16 LE' };
  if (b[0] === 0xFE && b[1] === 0xFF) return { text: dec('utf-16be', 2), enc: 'UTF-16 BE' };
  const n = Math.min(b.length, 4096) & ~1; let z0 = 0, z1 = 0;
  for (let i = 0; i < n; i++) if (!b[i]) { if (i & 1) z1++; else z0++; }
  if (n >= 8 && z1 > n / 6 && z0 < n / 100) return { text: dec('utf-16le'), enc: 'UTF-16 LE' };
  if (n >= 8 && z0 > n / 6 && z1 < n / 100) return { text: dec('utf-16be'), enc: 'UTF-16 BE' };
  try { return { text: new TextDecoder('utf-8', { fatal: true }).decode(b), enc: 'UTF-8' }; } catch { /* not UTF-8 */ }
  const mended = folded && mendFolds(b);
  if (mended) { try { return { text: new TextDecoder('utf-8', { fatal: true }).decode(mended), enc: 'UTF-8' }; } catch { /* not UTF-8 either */ } }
  try { return { text: dec('windows-1252'), enc: 'Windows-1252' }; } catch { return { text: dec('utf-8'), enc: 'UTF-8' }; }
}

/* ---------- times: "01:02:03,456", "02:03.456" (VTT without hours), "0:01:02.35" (ASS centiseconds) -> ms ---------- */
function ms(s) {
  const m = /^\s*(?:(\d+):)?(\d{1,3}):(\d{1,2})(?:[.,](\d+))?\s*$/.exec(String(s));
  if (!m) return NaN;
  return ((+(m[1] || 0) * 60 + +m[2]) * 60 + +m[3]) * 1000 + (m[4] ? Math.round(+`0.${m[4]}` * 1000) : 0);
}
/* ms -> "00:01:02,350" (sep ',' for SRT, '.' for VTT) */
function stamp(v, sep = ',') {
  v = Math.max(0, Math.round(+v || 0));
  const p = (n, w = 2) => String(n).padStart(w, '0');
  return `${p(Math.floor(v / 3600000))}:${p(Math.floor(v / 60000) % 60)}:${p(Math.floor(v / 1000) % 60)}${sep}${p(v % 1000, 3)}`;
}
/* a length as people read it: 1:32:05, 4:07 */
const clock = v => { v = Math.max(0, Math.round(v / 1000)); const h = Math.floor(v / 3600), m = Math.floor(v / 60) % 60, s = v % 60; return h ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`; };

/* ---------- parsers: every format becomes { fmt, cues: [{ start, end, text, id?, style?, settings? }], ... } ---------- */
const ARROW = /^\s*(\S+)\s*-->\s*(\S+)(.*)$/;
/* SRT and VTT: blocks between blank lines, the time line with -->; a block with several time lines (no blank line
   between cues, as some tools write) is split at each one; text with no time line goes with the cue before */
function parseArrow(text, vtt) {
  const cues = []; let header = '';
  text.split(/\n[ \t]*\n/).forEach((block, bi) => {
    const lines = block.split('\n'); while (lines.length && !lines[0].trim()) lines.shift();
    if (!lines.length) return;
    if (vtt && bi === 0 && /^WEBVTT/.test(lines[0])) { const k = lines.findIndex(l => l.includes('-->')); if (k < 0) { header = lines.join('\n').trim(); return; } header = lines.slice(0, k - (k > 1 ? 1 : 0)).join('\n').trim(); lines.splice(0, k - (k > 1 ? 1 : 0)); }
    if (vtt && /^(NOTE|STYLE|REGION)\b/.test(lines[0])) return;
    const arrows = lines.map((l, i) => (ARROW.test(l) && !isNaN(ms(ARROW.exec(l)[1])) ? i : -1)).filter(i => i >= 0);
    if (!arrows.length) { if (cues.length && !/^\d+$/.test(lines.join('').trim())) cues[cues.length - 1].text += `\n\n${lines.join('\n').trim()}`; return; }
    arrows.forEach((a, j) => {
      const next = j + 1 < arrows.length ? arrows[j + 1] : lines.length;
      const idLine = j === 0 ? lines.slice(0, a).join(' ').trim() : (a > 0 && /^\d+$/.test(lines[a - 1].trim()) ? lines[a - 1].trim() : '');
      const stop = next < lines.length && next - 1 > a && /^\d+$/.test(lines[next - 1].trim()) ? next - 1 : next;
      const m = ARROW.exec(lines[a]), start = ms(m[1]), end = ms(m[2]);
      cues.push({ id: idLine, start, end: isNaN(end) ? start + 2000 : end, text: lines.slice(a + 1, stop).join('\n').replace(/\s+$/, ''), settings: vtt ? m[3].trim() : '' });
    });
  });
  return { cues, header };
}
/* YouTube's SBV: "0:00:01.000,0:00:04.000" then the text */
function parseSbv(text) {
  const cues = [];
  for (const block of text.split(/\n[ \t]*\n/)) {
    const lines = block.split('\n').filter((l, i, a) => i || l.trim()); if (!lines.length) continue;
    const m = /^\s*([\d:.]+)\s*,\s*([\d:.]+)\s*$/.exec(lines[0]); if (!m || isNaN(ms(m[1]))) continue;
    cues.push({ start: ms(m[1]), end: isNaN(ms(m[2])) ? ms(m[1]) + 2000 : ms(m[2]), text: lines.slice(1).join('\n').trim() });
  }
  return { cues };
}
/* ASS/SSA: the [Events] section's Dialogue lines in the order its Format line gives; override tags {\...} out, \N and
   \n are line breaks, \h a space; drawings ({\p1}) have no text and are left out */
const assText = s => (/\{[^}]*\\p[1-9]/.test(s) ? '' : s.replace(/\{[^}]*\}/g, '').replace(/\\[Nn]/g, '\n').replace(/\\h/g, ' ').replace(/[ \t]+\n/g, '\n').trim());
function parseAss(text) {
  let sec = '', fEv = null, fSt = null; const cues = [], styles = [], info = {};
  for (const raw of text.split('\n')) {
    const l = raw.trim(); if (!l || l[0] === ';' || l.startsWith('!:')) continue;
    const s = /^\[(.+)\]$/.exec(l); if (s) { sec = s[1].trim().toLowerCase(); continue; }
    const i = l.indexOf(':'); if (i < 0) continue;
    const key = l.slice(0, i).trim().toLowerCase(), val = l.slice(i + 1).trim();
    if (sec === 'script info') info[key] = val;
    else if (/styles/.test(sec)) {
      if (key === 'format') fSt = val.split(',').map(x => x.trim().toLowerCase());
      else if (key === 'style') { const v = val.split(','), f = fSt || ['name', 'fontname', 'fontsize']; styles.push({ name: (v[f.indexOf('name')] || '').trim(), font: (v[f.indexOf('fontname')] || '').trim(), size: (v[f.indexOf('fontsize')] || '').trim() }); }
    } else if (sec === 'events') {
      if (key === 'format') fEv = val.split(',').map(x => x.trim().toLowerCase());
      else if (key === 'dialogue') {
        const f = fEv || ['layer', 'start', 'end', 'style', 'name', 'marginl', 'marginr', 'marginv', 'effect', 'text'];
        const parts = val.split(','), head = parts.slice(0, f.length - 1), get = k => (f.indexOf(k) >= 0 ? (head[f.indexOf(k)] || '').trim() : '');
        const start = ms(get('start')), end = ms(get('end')), txt = assText(parts.slice(f.length - 1).join(','));
        if (!isNaN(start) && txt) cues.push({ start, end: isNaN(end) ? start + 2000 : end, style: get('style').replace(/^\*/, ''), actor: get('name'), text: txt });
      }
    }
  }
  cues.sort((a, b) => a.start - b.start || a.end - b.end);
  return { cues, styles, title: info.title || '' };
}
/* LRC lyrics: [mm:ss.xx] stamps (several on one line repeat it), [offset:+ms], [ti:] [ar:] [al:]; a line ends when the
   next one starts (an empty line is a pause), the last after four seconds */
function parseLrc(text) {
  const all = [], meta = {}; let offset = 0;
  for (const l of text.split('\n')) {
    const tags = [...l.matchAll(/\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g)];
    if (!tags.length) { const m = /^\s*\[([a-z#]+):(.*)\]\s*$/i.exec(l); if (m) { if (m[1].toLowerCase() === 'offset') offset = parseInt(m[2], 10) || 0; else meta[m[1].toLowerCase()] = m[2].trim(); } continue; }
    const txt = l.replace(/\[[^\]]*\]/g, '').replace(/<\d+:\d+(?:[.:]\d+)?>/g, '').trim();
    for (const g of tags) all.push({ start: (+g[1] * 60 + +g[2]) * 1000 + (g[3] ? Math.round(+`0.${g[3]}` * 1000) : 0), text: txt });
  }
  all.sort((a, b) => a.start - b.start);
  all.forEach((c, i) => { c.start = Math.max(0, c.start - offset); });
  all.forEach((c, i) => { const n = all[i + 1]; c.end = n && n.start > c.start ? n.start : c.start + 4000; });
  return { cues: all.filter(c => c.text), title: [meta.ar, meta.ti].filter(Boolean).join(' · ') };
}
function detect(text, name) {
  const e = extOf(name);
  if (/^WEBVTT/.test(text)) return 'vtt';
  /* an .srt with its times is one, even when someone in it says "Dialogue: …" at the start of a line */
  if ((e === 'srt' || e === 'vtt') && /^[^\n]*-->/m.test(text) && !/^\s*\[Script Info\]/i.test(text)) return e;
  if (/^\s*\[Script Info\]/im.test(text) || /^Dialogue:/m.test(text)) return e === 'ssa' ? 'ssa' : 'ass';
  if (/-->/.test(text)) return e === 'vtt' ? 'vtt' : 'srt';
  if (e === 'lrc' || /^\s*\[\d{1,3}:\d{1,2}(?:[.:]\d+)?\]/m.test(text)) return 'lrc';
  if (e === 'sbv' || /^\s*[\d:.]+,[\d:.]+\s*$/m.test(text)) return 'sbv';
  return e === 'vtt' ? 'vtt' : 'srt';
}
function parse(text, name = '') {
  text = String(text).replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const fmt = detect(text, name);
  const r = fmt === 'vtt' ? parseArrow(text, true) : fmt === 'srt' ? parseArrow(text, false) : fmt === 'ass' || fmt === 'ssa' ? parseAss(text) : fmt === 'lrc' ? parseLrc(text) : parseSbv(text);
  r.cues.forEach(c => { if (!(c.end >= c.start)) c.end = c.start; });
  return Object.assign({ fmt, header: '', styles: [], title: '' }, r);
}
function open(buf, name) { const d = decode(buf), s = parse(d.text, name); s.enc = d.enc; return s; }

/* ---------- writers ---------- */
/* text for SRT: italics, bold and underline stay; VTT's voices, classes, timestamps and ruby, and ASS tags, go */
const srtText = s => String(s).replace(/\{\\[^}]*\}/g, '').replace(/<v(?:\.[^\s>]*)?\s+([^>]*)>/gi, '').replace(/<\/?(?!(?:i|b|u)>)[a-z][^>]*>|<\d[\d:.]*>|<\/(?:c|v|ruby|rt|lang)>/gi, '').replace(/-->/g, '→').trim();
/* text for VTT: the same tags (VTT reads them), a lone & or < written as an entity */
const vttText = s => srtText(s).replace(/&(?![a-z]+;|#\d+;)/gi, '&amp;').replace(/<(?!\/?(?:i|b|u)>)/gi, '&lt;');
function toSrt(cues) {
  return cues.filter(c => srtText(c.text)).map((c, i) => `${i + 1}\r\n${stamp(c.start)} --> ${stamp(Math.max(c.end, c.start))}\r\n${srtText(c.text).replace(/\n+/g, '\r\n')}\r\n`).join('\r\n');
}
function toVtt(cues, header = '') {
  const head = /^WEBVTT/.test(header) ? header.replace(/-->/g, '→') : 'WEBVTT';
  return `${head}\n\n${cues.filter(c => srtText(c.text)).map(c => `${c.id && !/^\d+$/.test(c.id) && !c.id.includes('-->') ? `${c.id}\n` : ''}${stamp(c.start, '.')} --> ${stamp(Math.max(c.end, c.start), '.')}${c.settings ? ` ${c.settings}` : ''}\n${vttText(c.text).replace(/\n+/g, '\n')}\n`).join('\n')}`;
}

/* ---------- editing: every cue at once ---------- */
/* move every cue by ms (earlier when negative; nothing goes before 0) */
function shift(cues, by) { for (const c of cues) { c.start = Math.max(0, Math.round(c.start + by)); c.end = Math.max(c.start, Math.round(c.end + by)); } return cues.length; }
/* two-point sync: cue a should start at ta and cue b at tb; everything is stretched (or squeezed) and moved to match */
function sync(cues, a, ta, b, tb) {
  const sa = cues[a] && cues[a].start, sb = cues[b] && cues[b].start;
  if (sa == null || sb == null || sa === sb || isNaN(ta) || isNaN(tb)) return false;
  const k = (tb - ta) / (sb - sa); if (!(k > 0)) return false;
  for (const c of cues) { c.start = Math.max(0, Math.round(ta + (c.start - sa) * k)); c.end = Math.max(c.start, Math.round(ta + (c.end - sa) * k)); }
  return true;
}
/* a cue that runs over the next one ends where the next starts; one that ends before it starts gets two seconds (or up
   to the next). Cues that start together (two lines placed apart, as ASS does) are left as they are */
const overAt = (cues, i) => { const c = cues[i], nx = cues[i + 1]; return !!(c && nx && c.end > nx.start && nx.start > c.start); };
function overlaps(cues) { let n = 0; for (let i = 0; i + 1 < cues.length; i++) if (overAt(cues, i)) n++; return n; }
function fixOverlaps(cues) {
  cues.sort((a, b) => a.start - b.start); let n = 0;
  cues.forEach((c, i) => {
    const nx = cues[i + 1];
    if (c.end < c.start) { c.end = nx && nx.start > c.start ? Math.min(c.start + 2000, nx.start) : c.start + 2000; n++; }
    else if (nx && c.end > nx.start && nx.start > c.start) { c.end = nx.start; n++; }
  });
  return n;
}

/* ---------- on the sheet ---------- */
/* what a cue shows: its tags out, italics, bold and underline kept (escaped first, then only those three come back) */
const showText = s => esc(String(s).replace(/\{\\[^}]*\}/g, '').replace(/<v(?:\.[^\s>]*)?\s+([^>]*)>/gi, '$1: ').replace(/<\/?(?!(?:i|b|u)>)[a-z][^>]*>|<\d[\d:.]*>|<\/[a-z]+>/gi, m => (/^<\/?(i|b|u)>$/i.test(m) ? m : ''))).replace(/&lt;(\/?)(i|b|u)&gt;/gi, '<$1$2>').replace(/\n/g, '<br>');
const fold = s => String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const FMT = { srt: 'SRT', vtt: 'WebVTT', ass: 'ASS', ssa: 'SSA', sbv: 'SBV', lrc: 'LRC' };
function stats(S) {
  const len = S.cues.reduce((m, c) => Math.max(m, c.end), 0), f = FMT[S.fmt] || S.fmt.toUpperCase();
  return [[R.num(S.cues.length), S.cues.length === 1 ? t('cue') : t('cues')], [clock(len), t('length')], [f, t('format'), `${f} · ${S.enc || 'UTF-8'}`]];
}
/* the outline: a mark every few minutes, at the first cue after it */
function toc(S) {
  const len = S.cues.reduce((m, c) => Math.max(m, c.end), 0), step = len > 2400000 ? 600000 : len > 600000 ? 300000 : 60000, out = [];
  let next = 0;
  S.cues.forEach((c, i) => { if (c.start >= next) { out.push({ lv: 1, text: `${clock(Math.floor(c.start / step) * step)} · ${String(c.text).replace(/<[^>]*>|\{[^}]*\}/g, '').replace(/\s+/g, ' ').slice(0, 40)}`, id: `sb-${i}` }); next = (Math.floor(c.start / step) + 1) * step; } });
  return out.length > 1 ? out : [];
}
function render(d, ctx) {
  const S = d.view, ui = d.ui || (d.ui = { q: '', undo: [], shift: '0.5' }), ed = ctx.editing, E = S.fmt;
  const others = ed ? ['srt', 'vtt'] : ['srt', 'vtt'].filter(f => f !== E);
  const over = overlaps(S.cues);
  ctx.body.className = 'pages';
  ctx.body.innerHTML = `<div class="pg md-body wide subs-pg${ed ? ' editing' : ''}">
    <div class="sb-head">
      <div class="sb-bar">
        <label class="lg-q sb-q">${R.ic ? R.ic('search') : ''}<input type="search" placeholder="${t('Find in the subtitles')}" value="${esc(ui.q)}" spellcheck="false" aria-label="${t('Find in the subtitles')}"></label>
        <span class="sb-count" aria-live="polite"></span>
        ${S.enc && S.enc !== 'UTF-8' ? `<span class="chip sb-enc" title="${t('Read as {enc}; copies are saved in UTF-8.', { enc: S.enc })}">${esc(S.enc)}</span>` : ''}
        ${over && !ed ? `<span class="chip warn sb-ov" title="${t('Some cues run over the next one. Edit can fix them.')}">${over === 1 ? t('{n} overlap', { n: 1 }) : t('{n} overlaps', { n: R.num(over) })}</span>` : ''}
        <span class="sb-sp"></span>
        ${others.map(f => `<button class="btn sec sm" data-sbsave="${f}">${R.ic ? R.ic('down') : ''}${f === 'srt' ? t('Save as SRT') : t('Save as VTT')}</button>`).join('')}
      </div>
      ${ed ? `<div class="sb-tools">
        <div class="sb-tool"><b>${t('Shift all')}</b><label class="sb-num"><input type="number" step="0.1" min="0" data-sbshift value="${esc(ui.shift)}" aria-label="${t('Seconds')}"><span>s</span></label><button class="btn sec sm" data-sbop="earlier">${t('Earlier')}</button><button class="btn sec sm" data-sbop="later">${t('Later')}</button></div>
        <div class="sb-tool"><b>${t('Sync')}</b><span class="sb-sync">${t('Cue {n} should start at {time}', { n: `<input class="sb-in n" data-sync="a" value="${esc(ui.sa || 1)}" inputmode="numeric" aria-label="${t('Cue number')}">`, time: `<input class="sb-in tm" data-sync="ta" value="${esc(ui.ta || stamp(S.cues[0] ? S.cues[0].start : 0))}" aria-label="${t('Start time')}">` })}</span>
          <span class="sb-sync">${t('and cue {n} at {time}', { n: `<input class="sb-in n" data-sync="b" value="${esc(ui.sb || S.cues.length)}" inputmode="numeric" aria-label="${t('Cue number')}">`, time: `<input class="sb-in tm" data-sync="tb" value="${esc(ui.tb || stamp(S.cues.length ? S.cues[S.cues.length - 1].start : 0))}" aria-label="${t('Start time')}">` })}</span><button class="btn sec sm" data-sbop="sync">${t('Apply')}</button></div>
        <div class="sb-tool plain"><button class="btn sec sm" data-sbop="fix"${over ? '' : ' disabled'}>${over ? t('Fix overlaps ({n})', { n: R.num(over) }) : t('No overlaps')}</button><button class="btn ghost sm" data-sbop="undo"${ui.undo.length ? '' : ' disabled'}>${R.ic ? R.ic('undo') : ''}${t('Undo')}</button></div>
      </div>` : ''}
      <div class="sb-tl" title="${t('The whole film: click to go there')}"><div class="sb-tl-in"></div><span class="sb-t0">0:00</span><span class="sb-t1"></span></div>
    </div>
    <div class="sb-list" role="list"></div>
  </div>`;
  const root = ctx.body.querySelector('.subs-pg'), list = root.querySelector('.sb-list');
  paint(d, ctx, root);
  /* search: as you type (a pause first on big files) */
  const q = root.querySelector('.sb-q input'); let qt = 0;
  q.addEventListener('input', () => { clearTimeout(qt); qt = setTimeout(() => { if (!root.isConnected) return; ui.q = q.value; filter(d, ctx, root); ctx.top(); }, S.cues.length > 3000 ? 160 : 60); });
  root.querySelector('.sb-tl').addEventListener('click', e => {
    const box = e.currentTarget.querySelector('.sb-tl-in').getBoundingClientRect(), len = S.cues.reduce((m, c) => Math.max(m, c.end), 0) || 1;
    const at = Math.max(0, Math.min(1, (e.clientX - box.left) / box.width)) * len;
    let i = S.cues.findIndex(c => c.end >= at); if (i < 0) i = S.cues.length - 1;
    const el = root.querySelector(`#sb-${i}`); if (!el) return;
    if (el.hidden) { ui.q = ''; q.value = ''; filter(d, ctx, root); }
    ctx.jump(`sb-${i}`); R.sound && R.sound('tab_switch');
  });
  root.addEventListener('click', e => {
    const s = e.target.closest('[data-sbsave]'); if (s) { saveAs(d, ctx, s.dataset.sbsave); return; }
    /* a change draws the sheet again: the button keeps the focus in the new drawing (unless it has nothing left to do) */
    const o = e.target.closest('[data-sbop]');
    if (o && !o.disabled) { const f = document.activeElement === o; op(d, ctx, root, o.dataset.sbop); const n = f && ctx.body.querySelector(`[data-sbop="${o.dataset.sbop}"]`); if (n && !n.disabled) n.focus({ preventScroll: true }); }
  });
  root.addEventListener('input', e => {
    const el = e.target;
    if (el.matches('[data-sbshift]')) { ui.shift = el.value; return; }
    if (el.matches('[data-sync]')) { ui[{ a: 'sa', b: 'sb', ta: 'ta', tb: 'tb' }[el.dataset.sync]] = el.value; return; }
    const row = el.closest('.sb-c'); if (!row) return;
    const c = S.cues[+row.dataset.i]; if (!c) return;
    if (el.matches('textarea')) { c.text = el.value; el.rows = Math.max(1, el.value.split('\n').length); ctx.dirty(); }
  });
  /* a time is taken when it is valid (and the field goes back to it when it is not) */
  root.addEventListener('change', e => {
    const el = e.target, row = el.closest('.sb-c'); if (!row || !el.dataset.k) return;
    const c = S.cues[+row.dataset.i], v = ms(el.value);
    if (!c) return;
    if (isNaN(v)) { el.value = stamp(c[el.dataset.k]); el.classList.add('bad'); setTimeout(() => el.classList.remove('bad'), 900); return; }
    c[el.dataset.k] = v; if (c.end < c.start) c.end = c.start;
    el.value = stamp(v); ctx.dirty(); paintTimeline(d, root); paintOver(d, root, +row.dataset.i); ctx.meta({ stats: stats(S) });
  });
  /* Enter in a time field goes to the next one, as in a table */
  root.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.matches('.sb-tm')) { e.preventDefault(); e.target.dispatchEvent(new Event('change', { bubbles: true })); const all = [...root.querySelectorAll('.sb-tm')], i = all.indexOf(e.target); if (all[i + 1]) all[i + 1].focus(); } });
  return { stats: stats(S), toc: toc(S) };
}
/* the cues (those that match the search), and the timeline */
function paint(d, ctx, root) {
  const S = d.view, ui = d.ui, ed = ctx.editing, list = root.querySelector('.sb-list');
  const fq = fold(ui.q.trim()), on = c => !fq || fold(c.text).includes(fq);
  let n = 0;
  const rows = S.cues.map((c, i) => {
    const hit = on(c); if (hit) n++;
    const ov = overAt(S.cues, i);
    const meta = [c.style && c.style !== 'Default' ? `<span class="sb-st">${esc(c.style)}</span>` : '', c.actor ? `<span class="sb-st">${esc(c.actor)}</span>` : '', ov ? ovBadge() : ''].join('');
    return `<div class="sb-c${ov ? ' ov' : ''}" id="sb-${i}" data-i="${i}" role="listitem"${hit ? '' : ' hidden'}><span class="sb-n">${i + 1}</span>
      ${ed ? `<span class="sb-time"><input class="sb-tm" data-k="start" value="${stamp(c.start)}" aria-label="${t('Start time')}" spellcheck="false"><i>→</i><input class="sb-tm" data-k="end" value="${stamp(c.end)}" aria-label="${t('End time')}" spellcheck="false"></span>`
        : `<span class="sb-time"><span>${stamp(c.start)}</span><i>→</i><span>${stamp(c.end)}</span><small>${R.num((c.end - c.start) / 1000, 1)} s</small></span>`}
      ${ed ? `<textarea class="sb-x" rows="${Math.max(1, c.text.split('\n').length)}" spellcheck="true" aria-label="${t('Text of cue {n}', { n: i + 1 })}">${esc(c.text)}</textarea>` : `<span class="sb-x">${showText(c.text) || `<em class="sb-empty">${t('(empty)')}</em>`}</span>`}
      ${meta ? `<span class="sb-meta">${meta}</span>` : ''}</div>`;
  });
  list.innerHTML = S.cues.length ? rows.join('') : `<div class="es es-sm"><b>${t('No subtitles')}</b><p>${t("This file has no cues StellarVisor can read.")}</p></div>`;
  if (S.cues.length && !n) list.insertAdjacentHTML('beforeend', `<div class="es es-sm"><b>${t('No cues')}</b><p>${t('No cue matches the search.')}</p></div>`);
  root.querySelector('.sb-count').textContent = fq ? (n === 1 ? t('{n} cue', { n: 1 }) : t('{n} cues', { n: R.num(n) })) : '';
  paintTimeline(d, root);
  ctx.refind();
}
/* a search: the rows already drawn are shown or hidden and the timeline's marks lit, so a film's thousands of cues are
   not drawn again on every key (when what is drawn doesn't match the cues, everything is drawn) */
function filter(d, ctx, root) {
  const S = d.view, list = root.querySelector('.sb-list'), rows = list.querySelectorAll(':scope > .sb-c'), marks = root.querySelector('.sb-tl-in').children;
  if (!S.cues.length || rows.length !== S.cues.length || marks.length !== S.cues.length) { paint(d, ctx, root); return; }
  const fq = fold(d.ui.q.trim());
  let n = 0;
  S.cues.forEach((c, i) => { const hit = !fq || fold(c.text).includes(fq); if (hit) n++; if (rows[i].hidden === hit) rows[i].hidden = !hit; marks[i].classList.toggle('hit', !!fq && hit); });
  list.querySelector(':scope > .es')?.remove();
  if (!n) list.insertAdjacentHTML('beforeend', `<div class="es es-sm"><b>${t('No cues')}</b><p>${t('No cue matches the search.')}</p></div>`);
  root.querySelector('.sb-count').textContent = fq ? (n === 1 ? t('{n} cue', { n: 1 }) : t('{n} cues', { n: R.num(n) })) : '';
  ctx.refind();
}
const ovBadge = () => `<span class="sb-ovb" title="${t('Runs over the next cue')}">${t('Overlaps')}</span>`;
/* a time changed in Edit: the cue and the one before it may now run over (or no longer), and Fix counts them again */
function paintOver(d, root, i) {
  const S = d.view;
  for (const k of [i - 1, i]) {
    const row = root.querySelector(`#sb-${k}`); if (!row) continue;
    const ov = overAt(S.cues, k), b = row.querySelector('.sb-ovb'); row.classList.toggle('ov', ov);
    if (ov && !b) { let m = row.querySelector('.sb-meta'); if (!m) { m = document.createElement('span'); m.className = 'sb-meta'; row.append(m); } m.insertAdjacentHTML('beforeend', ovBadge()); }
    else if (!ov && b) { const m = b.parentNode; b.remove(); if (!m.childElementCount) m.remove(); }
  }
  const fix = root.querySelector('[data-sbop="fix"]'), n = overlaps(S.cues);
  if (fix) { fix.disabled = !n; fix.textContent = n ? t('Fix overlaps ({n})', { n: R.num(n) }) : t('No overlaps'); }
}
function paintTimeline(d, root) {
  const S = d.view, fq = fold((d.ui.q || '').trim()), len = S.cues.reduce((m, c) => Math.max(m, c.end), 0) || 1;
  root.querySelector('.sb-tl-in').innerHTML = S.cues.map((c, i) => `<i class="${fq && fold(c.text).includes(fq) ? 'hit' : ''}${overAt(S.cues, i) ? ' ov' : ''}" style="left:${(c.start / len * 100).toFixed(3)}%;width:${Math.max(.12, (c.end - c.start) / len * 100).toFixed(3)}%"></i>`).join('');
  root.querySelector('.sb-t1').textContent = clock(len);
}
/* the bulk changes: each one can be undone (the cues before it are kept) */
function op(d, ctx, root, what) {
  const S = d.view, ui = d.ui, keep = () => { ui.undo.push(JSON.stringify(S.cues)); if (ui.undo.length > 30) ui.undo.shift(); };
  if (what === 'undo') { const prev = ui.undo.pop(); if (!prev) return; S.cues = JSON.parse(prev); ctx.dirty(); ctx.redraw(); R.toast(t('Undone'), { sound: 'undo' }); return; }
  if (what === 'earlier' || what === 'later') {
    const s = parseFloat(String(ui.shift).replace(',', '.')); if (!(s > 0)) { R.toast(t('Type how many seconds to move them'), { sound: 'unavailable' }); return; }
    keep(); shift(S.cues, (what === 'earlier' ? -1 : 1) * s * 1000); ctx.dirty(); ctx.redraw();
    R.toast(what === 'earlier' ? t('All cues {s} s earlier', { s: R.num(s, s % 1 ? 1 : 0) }) : t('All cues {s} s later', { s: R.num(s, s % 1 ? 1 : 0) }), { sound: 'success' }); return;
  }
  if (what === 'sync') {
    const a = parseInt(ui.sa || 1, 10) - 1, b = parseInt(ui.sb || S.cues.length, 10) - 1, ta = ms(ui.ta || ''), tb = ms(ui.tb || '');
    if (!S.cues[a] || !S.cues[b] || a === b) { R.toast(t('Choose two different cues'), { sub: t('Between 1 and {n}.', { n: S.cues.length }), sound: 'unavailable' }); return; }
    if (isNaN(ta) || isNaN(tb)) { R.toast(t('Write the times as 00:01:02,500'), { sound: 'unavailable' }); return; }
    keep(); if (!sync(S.cues, a, ta, b, tb)) { ui.undo.pop(); R.toast(t("Those two points can't be matched"), { sub: t('The later cue must start after the earlier one.'), sound: 'unavailable' }); return; }
    ctx.dirty(); ctx.redraw(); R.toast(t('Synced'), { sub: t('Cue {a} at {ta}, cue {b} at {tb}', { a: a + 1, ta: stamp(ta), b: b + 1, tb: stamp(tb) }), sound: 'success' }); return;
  }
  if (what === 'fix') { keep(); const n = fixOverlaps(S.cues); ctx.dirty(); ctx.redraw(); R.toast(n === 1 ? t('{n} cue fixed', { n: 1 }) : t('{n} cues fixed', { n: R.num(n) }), { sound: 'success' }); }
}
/* a copy in SRT or VTT, next to the original: "name (edited).srt" when it is the same format, "name.vtt" otherwise */
async function saveAs(d, ctx, f) {
  const S = d.view, text = f === 'vtt' ? toVtt(S.cues, S.fmt === 'vtt' ? S.header : '') : toSrt(S.cues);
  const stem = d.name.replace(/\.[^.]+$/, ''), same = extOf(d.name) === f;
  const name = same || ctx.dirtyNow() ? t('{name} (edited).{ext}', { name: stem, ext: f }) : `${stem}.${f}`;
  const done = await ctx.save(new TextEncoder().encode(text), name, { name: f === 'vtt' ? 'WebVTT' : 'SubRip', extensions: [f] }, 'text/plain');
  if (done) ctx.saved();
}
function save(d, ctx) { return saveAs(d, ctx, d.view.fmt === 'vtt' ? 'vtt' : 'srt'); }

/* ---------- the preview's samples ---------- */
const LINES = ['Where does this train go at night?', 'North, past the last town on the map.', 'And then?', 'Then it comes back. It always comes back.',
  'I used to count the stations from my window.', '<i>Twelve, before the sea.</i>', 'There are only eleven now.', 'They closed the one by the lighthouse.',
  "Let's get off there anyway.", 'You heard the man: it is closed.', 'Doors close. Lights stay on.', '[train whistle]', 'Tickets, please.', 'We are just looking at the stars.', 'From a train?',
  'The best place for it.'];
function sample(name = '') {
  const e = extOf(name), cues = LINES.map((s, i) => ({ start: 2000 + i * 3400 + (i % 3) * 300, end: 2000 + i * 3400 + 3000 + (i === 3 || i === 9 ? 900 : 0), text: s }));
  let text;
  if (e === 'vtt') text = toVtt(cues);
  else if (e === 'ass' || e === 'ssa') text = `[Script Info]\nTitle: Night train\nScriptType: v4.00+\n\n[V4+ Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour, Bold, Italic, Alignment\nStyle: Default,Onest,52,&H00FFFFFF,0,0,2\nStyle: Sign,Onest,40,&H0066A0FF,1,0,8\n\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n${cues.map((c, i) => `Dialogue: 0,${stamp(c.start, '.').slice(1, -1)},${stamp(c.end, '.').slice(1, -1)},${i === 11 ? 'Sign' : 'Default'},${i % 2 ? 'Mara' : 'Ilan'},0,0,0,,${i === 5 ? '{\\i1}' : '{\\fad(200,200)}'}${c.text.replace(/<\/?i>/g, '')}`).join('\n')}\n`;
  else if (e === 'sbv') text = cues.map(c => `${stamp(c.start, '.').slice(1)},${stamp(c.end, '.').slice(1)}\n${c.text}\n`).join('\n');
  else if (e === 'lrc') text = `[ti:Night train]\n[ar:Stellar]\n${cues.map(c => `[${String(Math.floor(c.start / 60000)).padStart(2, '0')}:${String(Math.floor(c.start / 1000) % 60).padStart(2, '0')}.${String(Math.floor(c.start / 10) % 100).padStart(2, '0')}]${c.text.replace(/<\/?i>/g, '')}`).join('\n')}\n`;
  else text = toSrt(cues);
  return new TextEncoder().encode(text).buffer;
}

R.decodeText = decode;
R.subs = { decode, parse, open, ms, stamp, toSrt, toVtt, shift, sync, fixOverlaps, overlaps, render, save, sample, editable: true };
})();
