/* StellarVisor · MIDI files (.mid, .midi, .rmi, .kar) as a piano roll you can play (R.midi).
   The file is read into notes (format 0, 1 and 2; running status; tempo changes; SMPTE time; a RIFF RMID wrapper),
   with each track's name and instrument (its General MIDI family), the tempo, time and key signatures, markers and
   karaoke lyrics. The roll shows every note by pitch and time, coloured by track; click to go there, scroll to move
   through it, Ctrl and the wheel (or + and −) to zoom. A small synthesizer made of the webview's own oscillators plays
   it (a voice per instrument family, drums from noise): no sound font, nothing downloaded. Space plays and pauses.
   It can also be saved as a WAV copy, rendered the same way. Bounded: 400 000 notes, and the WAV at most 20 minutes.
   The reader is pure (tools/test.mjs). */
'use strict';
(() => {
const R = window.R = window.R || {};
const t = (s, v) => R.t(s, v);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const u8 = b => (b instanceof Uint8Array ? b : ArrayBuffer.isView(b) ? new Uint8Array(b.buffer, b.byteOffset, b.byteLength) : new Uint8Array(b));
const ascii = (b, o, n) => { let s = ''; for (let i = 0; i < n && o + i < b.length; i++) s += String.fromCharCode(b[o + i]); return s; };
const bad = () => new Error(t("It isn't a MIDI file, or it's damaged."));
const MAX_NOTES = 400000;
const FAMILY = ['Piano', 'Chromatic percussion', 'Organ', 'Guitar', 'Bass', 'Strings', 'Ensemble', 'Brass', 'Reed', 'Pipe', 'Synth lead', 'Synth pad', 'Synth effects', 'Ethnic', 'Percussive', 'Sound effects'];
void [t('Piano'), t('Chromatic percussion'), t('Organ'), t('Guitar'), t('Bass'), t('Strings'), t('Ensemble'), t('Brass'), t('Reed'), t('Pipe'), t('Synth lead'), t('Synth pad'), t('Synth effects'), t('Ethnic'), t('Percussive'), t('Sound effects'), t('Drums')];
const NOTE = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
const KEYS = ['C♭', 'G♭', 'D♭', 'A♭', 'E♭', 'B♭', 'F', 'C', 'G', 'D', 'A', 'E', 'B', 'F♯', 'C♯'];
const MKEYS = ['A♭', 'E♭', 'B♭', 'F', 'C', 'G', 'D', 'A', 'E', 'B', 'F♯', 'C♯', 'G♯', 'D♯', 'A♯'];
const latin = new TextDecoder('latin1'), utf8 = new TextDecoder('utf-8', { fatal: true });
const text = b => { try { return utf8.decode(b); } catch { return latin.decode(b); } };

/* ---------- reading ---------- */
function parse(buf) {
  let b = u8(buf);
  if (ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 4) === 'RMID') {
    let p = 12; while (p + 8 <= b.length) { const n = (b[p + 4] | (b[p + 5] << 8) | (b[p + 6] << 16) | (b[p + 7] << 24)) >>> 0;   /* unsigned: a damaged length never walks back */ if (ascii(b, p, 4) === 'data') { b = b.subarray(p + 8, p + 8 + n); break; } p += 8 + n + (n & 1); }
  }
  if (ascii(b, 0, 4) !== 'MThd' || b.length < 14) throw bad();
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength), hl = dv.getUint32(4);
  const format = dv.getUint16(8), ntrk = dv.getUint16(10), div = dv.getUint16(12);
  const smpte = div & 0x8000 ? (256 - (div >> 8)) * (div & 255) : 0, tpq = smpte ? 0 : div || 96;
  let p = 8 + hl;
  const tracks = [], tempos = [], notes = [], metas = { time: null, key: null, markers: [], lyrics: [], copyright: '', texts: [] };
  let truncated = false;
  for (let ti = 0; ti < ntrk && p + 8 <= b.length && ti < 512; ti++) {
    const id = ascii(b, p, 4), len = dv.getUint32(p + 4), s = p + 8, end = Math.min(b.length, s + len);
    p = s + len;
    if (id !== 'MTrk') { ti--; if (p > b.length) break; continue; }
    const T = { name: '', program: -1, chans: new Set(), notes: 0, index: tracks.length };
    tracks.push(T);
    let q = s, tick = 0, run = 0;
    const open = new Map();   /* channel*128+pitch → stack of [tick, vel] */
    const vlq = () => { let v = 0; for (let k = 0; k < 4 && q < end; k++) { const c = b[q++]; v = (v << 7) | (c & 127); if (!(c & 128)) break; } return v; };
    const close = (ch, pitch, at) => { const st = open.get(ch * 128 + pitch); if (!st || !st.length) return; const [t0, vel] = st.shift(); if (notes.length < MAX_NOTES) { notes.push({ t0, t1: Math.max(at, t0 + 1), pitch, vel, ch, tr: T.index }); T.notes++; } else truncated = true; };
    while (q < end) {
      tick += vlq(); if (q >= end) break;
      let st = b[q];
      if (st & 0x80) { q++; if (st < 0xF0) run = st; } else if (run) st = run; else { truncated = true; break; }
      if (st === 0xFF) {
        const type = b[q++], n = vlq(), data = b.subarray(q, Math.min(end, q + n)); q += n;
        if (type === 0x51 && n === 3) { const us = (data[0] << 16) | (data[1] << 8) | data[2]; if (us) tempos.push({ tick, us }); }   /* a tempo of 0 would stop the clock */
        else if (type === 0x03 && !T.name) T.name = text(data).trim().slice(0, 120);
        else if (type === 0x58 && n >= 2 && data[1] < 8 && !metas.time) metas.time = `${data[0]}/${1 << data[1]}`;
        else if (type === 0x59 && n >= 2 && !metas.key) { const sf = (data[0] << 24) >> 24, minor = data[1] === 1; if (sf >= -7 && sf <= 7) metas.key = minor ? `${MKEYS[sf + 7]} ${t('minor')}` : `${KEYS[sf + 7]} ${t('major')}`; }
        else if (type === 0x06 && metas.markers.length < 500) metas.markers.push({ tick, text: text(data).trim().slice(0, 120) });
        else if ((type === 0x05 || (type === 0x01 && data[0] !== 0x40 && tick > 0)) && metas.lyrics.length < 20000) metas.lyrics.push({ tick, text: text(data).slice(0, 120) });
        else if (type === 0x02 && !metas.copyright) metas.copyright = text(data).trim().slice(0, 300);
        else if (type === 0x01 && metas.texts.length < 20) metas.texts.push(text(data).trim().slice(0, 300));
        else if (type === 0x2F) break;
        continue;
      }
      if (st === 0xF0 || st === 0xF7) { const n = vlq(); q += n; continue; }
      if (st >= 0xF1) { q += st === 0xF2 ? 2 : st === 0xF3 || st === 0xF1 ? 1 : 0; continue; }
      const hi = st & 0xF0, ch = st & 15, d1 = b[q++] & 127, d2 = hi === 0xC0 || hi === 0xD0 ? 0 : b[q++] & 127;
      if (hi === 0x90 && d2) { const k = ch * 128 + d1; if (!open.has(k)) open.set(k, []); const stk = open.get(k); if (stk.length < 64) stk.push([tick, d2]); T.chans.add(ch); }
      else if (hi === 0x80 || hi === 0x90) close(ch, d1, tick);
      else if (hi === 0xC0 && T.program < 0) { T.program = d1; T.progCh = ch; }
      if (hi === 0xC0) { (T.progs || (T.progs = [])).push({ tick, ch, prog: d1 }); }
    }
    for (const [k, st] of open) while (st.length) close(k >> 7, k & 127, tick);
  }
  if (!tracks.length) throw bad();
  /* ticks to seconds, through every tempo change (format 2's tracks share one map: good enough to show them) */
  tempos.sort((a, b2) => a.tick - b2.tick);
  const map = [{ tick: 0, sec: 0, us: 500000 }];
  for (const x of tempos) { const l = map[map.length - 1]; const sec = l.sec + (x.tick - l.tick) * l.us / 1e6 / (tpq || 1); if (x.tick === l.tick) l.us = x.us; else map.push({ tick: x.tick, sec, us: x.us }); }
  const sec = tick => {
    if (smpte) return tick / smpte;
    let lo = 0, hi = map.length - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (map[m].tick <= tick) lo = m; else hi = m - 1; }
    const s = map[lo]; return s.sec + (tick - s.tick) * s.us / 1e6 / tpq;
  };
  /* each channel's instrument at a note: the last program change before it on that channel */
  const progs = Array.from({ length: 16 }, () => []);
  for (const T of tracks) for (const x of T.progs || []) progs[x.ch].push(x);
  progs.forEach(l => l.sort((a, b2) => a.tick - b2.tick));
  const progAt = (ch, tick) => { const l = progs[ch]; let lo = 0, hi = l.length; while (lo < hi) { const m = (lo + hi) >> 1; if (l[m].tick <= tick) lo = m + 1; else hi = m; } return lo ? l[lo - 1].prog : 0; };
  for (const n of notes) { n.s = sec(n.t0); n.e = sec(n.t1); n.prog = n.ch === 9 ? -1 : progAt(n.ch, n.t0); }
  notes.sort((a, b2) => a.s - b2.s || a.pitch - b2.pitch);
  for (const m of metas.markers) m.s = sec(m.tick);
  for (const m of metas.lyrics) m.s = sec(m.tick);
  const dur = notes.reduce((m, n) => Math.max(m, n.e), 0);
  const bpm = Math.round(60e6 / (tempos.length ? tempos[0].us : 500000));
  let lo = 127, hi = 0; for (const n of notes) { if (n.pitch < lo) lo = n.pitch; if (n.pitch > hi) hi = n.pitch; }
  const used = tracks.filter(T => T.notes);
  for (const T of tracks) T.family = [...T.chans].includes(9) ? 'Drums' : T.program >= 0 ? FAMILY[T.program >> 3] : T.notes ? FAMILY[0] : '';
  return { format, tpq, smpte, tracks, used, notes, dur, bpm, tempoChanges: tempos.length, lo: notes.length ? lo : 60, hi: notes.length ? hi : 72, metas, truncated, maxLen: notes.reduce((m, n) => Math.max(m, n.e - n.s), 0) };
}
const noteName = p => `${NOTE[p % 12]}${Math.floor(p / 12) - 1}`;

/* ---------- the synthesizer ---------- */
let noiseBuf = null;
const noise = ac => { if (noiseBuf && noiseBuf.sampleRate === ac.sampleRate) return noiseBuf; const n = ac.sampleRate, b = ac.createBuffer(1, n, n), d = b.getChannelData(0); let s = 12345; for (let i = 0; i < n; i++) { s = (s * 1103515245 + 12345) & 0x7FFFFFFF; d[i] = s / 0x3FFFFFFF - 1; } noiseBuf = b; return b; };
/* a voice per family: [wave, attack, decay to sustain, sustain level, release, low-pass in Hz] */
const VOICE = [['triangle', .005, .9, .25, .25, 5000], ['sine', .002, .5, .1, .3, 8000], ['square', .01, .05, .8, .08, 2600], ['triangle', .004, .6, .2, .2, 3500], ['triangle', .005, .3, .6, .1, 1200], ['sawtooth', .08, .2, .8, .3, 3000], ['sawtooth', .1, .3, .75, .35, 2600], ['sawtooth', .03, .1, .75, .12, 2800], ['square', .03, .1, .7, .1, 2200], ['sine', .04, .1, .8, .15, 6000], ['square', .01, .1, .7, .1, 4000], ['sawtooth', .3, .5, .7, .6, 1800], ['sawtooth', .05, .4, .5, .4, 2500], ['triangle', .005, .4, .3, .2, 4000], ['sine', .002, .25, .05, .15, 6000], ['sine', .01, .3, .3, .2, 3000]];
function playNote(ac, out, n, at, rate = 1) {
  const dur = Math.max(.03, (n.e - n.s) / rate), vel = (n.vel / 127) ** 1.6 * .32;
  if (n.ch === 9) {
    const src = ac.createBufferSource(), g = ac.createGain(), f = ac.createBiquadFilter(), p = n.pitch;
    src.buffer = noise(ac);
    const kick = p === 35 || p === 36, snare = p === 38 || p === 40 || p === 37, hat = p === 42 || p === 44 || p === 46, cym = p === 49 || p === 51 || p === 52 || p === 55 || p === 57 || p === 59;
    if (kick) {
      const o = ac.createOscillator(), og = ac.createGain(); o.frequency.setValueAtTime(140, at); o.frequency.exponentialRampToValueAtTime(45, at + .12);
      og.gain.setValueAtTime(vel * 2.2, at); og.gain.exponentialRampToValueAtTime(.001, at + .25); o.connect(og).connect(out); o.start(at); o.stop(at + .3); return;
    }
    f.type = hat || cym ? 'highpass' : 'bandpass'; f.frequency.value = hat ? 7000 : cym ? 5000 : snare ? 1800 : 400 + (p - 40) * 40; f.Q.value = snare ? .7 : 1;
    const len = hat ? (p === 46 ? .3 : .06) : cym ? 1.2 : snare ? .18 : .25;
    g.gain.setValueAtTime(vel * (snare ? 1.6 : 1.1), at); g.gain.exponentialRampToValueAtTime(.001, at + len);
    src.connect(f).connect(g).connect(out); src.start(at, Math.random() * .5); src.stop(at + len + .05); return;
  }
  const [wave, a, d, s, r, lp] = VOICE[n.prog >> 3] || VOICE[0], o = ac.createOscillator(), g = ac.createGain(), f = ac.createBiquadFilter();
  o.type = wave; o.frequency.value = 440 * 2 ** ((n.pitch - 69) / 12);
  f.type = 'lowpass'; f.frequency.value = Math.min(lp, ac.sampleRate / 2 - 100);
  const peak = vel * (wave === 'sine' ? 1.3 : wave === 'triangle' ? 1.1 : .55), end = at + dur;
  g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(peak, at + Math.min(a, dur));
  g.gain.setTargetAtTime(peak * s, at + a, d / 3);
  g.gain.setValueAtTime(g.gain.value, end); g.gain.cancelScheduledValues(end); g.gain.setTargetAtTime(0, end, r / 3);
  o.connect(f).connect(g).connect(out); o.start(at); o.stop(end + r * 2);
}

/* ---------- the player (one at a time) ---------- */
let P = null;
const playing = () => !!(P && P.on);
if (R.media && R.media.playing) { const before = R.media.playing; R.media.playing = () => before() || playing(); }
/* keep: the sound device stays open for the next start (a seek while playing: dragging the position bar would
   otherwise open and close one per step); the notes already scheduled go silent with their bus */
function stop(keep) {
  if (!P) return;
  P.on = false; clearInterval(P.timer); P.timer = 0;
  try { P.bus.disconnect(); P.comp.disconnect(); } catch { /* gone */ }
  if (!keep) { try { P.ac.close(); } catch { /* closed */ } P = null; }
}
function start(V, from, paint) {
  const reuse = P && P.V === V && P.ac.state !== 'closed' ? P.ac : null;
  stop(!!reuse);
  const AC = window.AudioContext || window.webkitAudioContext; if (!reuse && !AC) throw new Error(t('This PC can’t play sound here.'));
  const ac = reuse || new AC(), comp = ac.createDynamicsCompressor(), bus = ac.createGain();
  bus.gain.value = V.vol ?? .9; comp.threshold.value = -14; comp.ratio.value = 6;
  bus.connect(comp).connect(ac.destination);
  P = { ac, bus, comp, V, on: true, t0: ac.currentTime + .08, from, idx: 0, timer: 0, paint };
  /* the first note that sounds at or after "from" */
  let lo = 0, hi = V.m.notes.length; while (lo < hi) { const m = (lo + hi) >> 1; if (V.m.notes[m].s < from - V.m.maxLen) lo = m + 1; else hi = m; }
  P.idx = lo;
  const tick = () => {
    if (!P || !P.on) return;
    if (!P.V.root || !P.V.root.isConnected) { stop(); return; }   /* the document left the page: silence */
    const now = ac.currentTime - P.t0 + P.from, until = now + .6, notes = P.V.m.notes;
    let active = 0;
    while (P.idx < notes.length && notes[P.idx].s < until) {
      const n = notes[P.idx++];
      if (n.s < P.from || P.V.muted.has(n.tr) || ++active > 160) continue;
      try { playNote(ac, bus, n, P.t0 + n.s - P.from); } catch { /* a note the engine refused */ }
    }
    P.V.pos = Math.min(P.V.m.dur, Math.max(0, now));
    if (now > P.V.m.dur + .5) { P.V.pos = 0; stop(); }
    P && P.paint ? P.paint() : paint();
  };
  P.timer = setInterval(tick, 50); tick();
}

/* ---------- the view ---------- */
async function open(buf) { const m = parse(buf); return { m, pos: 0, span: Math.min(24, Math.max(6, m.dur)), muted: new Set(), vol: .9 }; }
const clock = s => { s = Math.max(0, Math.floor(s)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const css = (el, v, d) => getComputedStyle(el).getPropertyValue(v).trim() || d;
const TONES = ['--accent', '--accent2', '--ok', '--warn', '--bad'];
function render(d, ctx) {
  const V = d.view, m = V.m, ICON = n => (R.ic ? R.ic(n) : '');
  if (P && P.V !== V) stop();
  ctx.body.className = 'pages';
  const tracks = m.tracks.filter(T => T.notes);
  ctx.body.innerHTML = `<div class="pg md-body wide kx-pg mi-pg">
    <header class="kx-head"><span class="kx-ic">${ICON('music')}</span><div><h1>${esc((m.tracks.find(T => T.name) || {}).name || d.name)}</h1>
      <p class="kx-sub">${esc([clock(m.dur), t('{n} BPM', { n: m.bpm }), m.metas.time, m.metas.key, tracks.length === 1 ? t('{n} track', { n: 1 }) : t('{n} tracks', { n: tracks.length })].filter(Boolean).join(' · '))}</p></div></header>
    ${m.truncated ? `<p class="kx-note">${esc(t('This file is very long or partly damaged: the first {n} notes are shown.', { n: R.num(MAX_NOTES) }))}</p>` : ''}
    <div class="mi-bar">
      <button class="btn pri sm mi-play" data-mi="play" aria-label="${esc(t('Play'))}">${esc(t('Play'))}</button>
      <button class="btn sec sm" data-mi="stop">${esc(t('Back to the start'))}</button>
      <span class="mi-time" aria-live="off"><b>0:00</b> / ${clock(m.dur)}</span>
      <span class="mi-sp"></span>
      <button class="tb" data-mi="out" title="${esc(t('Zoom out'))}" aria-label="${esc(t('Zoom out'))}">−</button><button class="tb" data-mi="in" title="${esc(t('Zoom in'))}" aria-label="${esc(t('Zoom in'))}">+</button>
      <button class="btn sec sm" data-mi="wav">${esc(t('Save as WAV'))}</button>
    </div>
    <div class="mi-roll" tabindex="0" role="img" aria-label="${esc(t('The notes, by pitch and time'))}"><canvas></canvas></div>
    <input class="mi-pos" type="range" min="0" max="${Math.max(1, Math.ceil(m.dur * 10))}" value="0" aria-label="${esc(t('Position'))}">
    <p class="mi-lyr" aria-live="off"></p>
    <h2 class="kx-h">${esc(t('Tracks'))}</h2>
    <ul class="mi-tracks">${tracks.map((T, i) => `<li><label><input type="checkbox" data-mt="${T.index}" ${V.muted.has(T.index) ? '' : 'checked'}><i style="background:var(${TONES[i % TONES.length]})"></i><b>${esc(T.name || t('Track {n}', { n: T.index + 1 }))}</b><small>${esc([T.family ? t(T.family) : '', T.notes === 1 ? t('{n} note', { n: 1 }) : t('{n} notes', { n: R.num(T.notes) })].filter(Boolean).join(' · '))}</small></label></li>`).join('')}</ul>
    ${m.metas.copyright || m.metas.texts.length ? `<p class="kx-foot">${esc([m.metas.copyright, ...m.metas.texts.slice(0, 3)].filter(Boolean).join(' · '))}</p>` : ''}
    <p class="kx-foot">${esc(t('Played by a small synthesizer made of simple waves: instruments sound alike, not as in a studio.'))}</p>
  </div>`;
  const root = ctx.body.querySelector('.mi-pg'), roll = root.querySelector('.mi-roll'), cv = roll.querySelector('canvas'), pos = root.querySelector('.mi-pos'), timeEl = root.querySelector('.mi-time b'), playBtn = root.querySelector('.mi-play'), lyr = root.querySelector('.mi-lyr');
  V.root = root;
  const colors = TONES.map((v, i) => css(root, v, ['#FF7A66', '#9ED6FF', '#6FD3A2', '#F4C27A', '#FF6B81'][i]));
  const trackColor = new Map(tracks.map((T, i) => [T.index, colors[i % colors.length]]));
  const ink = css(root, '--line', 'rgba(255,255,255,.08)'), faint = css(root, '--faint', '#667'), head = css(root, '--ink', '#fff');
  /* the view's window: [x0, x0 + span] seconds */
  const lo = Math.max(0, m.lo - 2), hi = Math.min(127, m.hi + 2);
  const draw = () => {
    const w = roll.clientWidth, h = roll.clientHeight, dpr = Math.min(2, devicePixelRatio || 1);
    if (!w || !h) return;
    if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
    const c = cv.getContext('2d'); c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, w, h);
    const span = V.span, x0 = Math.max(0, Math.min(V.pos - span * .25, Math.max(0, m.dur - span))), sx = w / span, rows = hi - lo + 1, rh = h / rows;
    /* the rows of the black keys, and each C */
    for (let p = lo; p <= hi; p++) { const y = h - (p - lo + 1) * rh; if ([1, 3, 6, 8, 10].includes(p % 12)) { c.fillStyle = ink; c.fillRect(0, y, w, rh); } if (p % 12 === 0) { c.fillStyle = faint; c.font = `${Math.min(11, Math.max(8, rh))}px system-ui,sans-serif`; c.fillText(noteName(p), 4, y + rh - 1); } }
    /* the seconds */
    c.fillStyle = ink; const step = span > 60 ? 10 : span > 20 ? 5 : 1; for (let s = Math.ceil(x0 / step) * step; s < x0 + span; s += step) c.fillRect((s - x0) * sx, 0, 1, h);
    /* the notes in view */
    const notes = m.notes; let i0 = 0, i1 = notes.length; { let a = 0, b2 = notes.length; while (a < b2) { const k = (a + b2) >> 1; if (notes[k].s < x0 - m.maxLen) a = k + 1; else b2 = k; } i0 = a; }
    for (let i = i0; i < i1; i++) {
      const n = notes[i]; if (n.s > x0 + span) break; if (n.e < x0) continue;
      c.globalAlpha = V.muted.has(n.tr) ? .18 : .45 + n.vel / 127 * .55; c.fillStyle = trackColor.get(n.tr) || colors[0];
      c.fillRect((n.s - x0) * sx, h - (n.pitch - lo + 1) * rh, Math.max(1.5, (n.e - n.s) * sx - .5), Math.max(1, rh - .5));
    }
    c.globalAlpha = 1;
    for (const mk of m.metas.markers) if (mk.s >= x0 && mk.s <= x0 + span) { c.fillStyle = faint; c.fillRect((mk.s - x0) * sx, 0, 1, h); c.fillText(mk.text.slice(0, 24), (mk.s - x0) * sx + 3, 11); }
    c.fillStyle = head; c.fillRect((V.pos - x0) * sx, 0, 2, h);
    timeEl.textContent = clock(V.pos); pos.value = Math.round(V.pos * 10);
    const on = playing() && P.V === V; playBtn.textContent = on ? t('Pause') : t('Play'); playBtn.setAttribute('aria-label', playBtn.textContent);
    if (m.metas.lyrics.length) { let k = -1; for (let j = 0; j < m.metas.lyrics.length && m.metas.lyrics[j].s <= V.pos; j++) k = j; const line = []; for (let j = Math.max(0, k - 6); j <= k; j++) line.push(m.metas.lyrics[j].text); lyr.textContent = line.join('').replace(/[\\/]/g, ' ').trim().slice(-120); }
  };
  V.paint = draw;
  const toggle = () => {
    if (playing() && P.V === V) { stop(); draw(); return; }
    try { start(V, V.pos >= m.dur ? 0 : V.pos, draw); } catch (e) { if (R.toast) R.toast(String(e.message || e), { sound: 'error' }); }
  };
  const seek = s => { V.pos = Math.max(0, Math.min(m.dur, s)); if (playing() && P.V === V) start(V, V.pos, draw); else draw(); };
  root.addEventListener('click', e => {
    const b2 = e.target.closest('[data-mi]'); if (!b2) return;
    const k = b2.dataset.mi;
    if (k === 'play') toggle();
    else if (k === 'stop') seek(0);
    else if (k === 'in') { V.span = Math.max(1, V.span / 1.5); draw(); }
    else if (k === 'out') { V.span = Math.min(Math.max(6, m.dur), V.span * 1.5); draw(); }
    else if (k === 'wav') saveWav(d, ctx);
  });
  root.addEventListener('change', e => { const c = e.target.closest('[data-mt]'); if (!c) return; const i = +c.dataset.mt; if (c.checked) V.muted.delete(i); else V.muted.add(i); draw(); });
  pos.addEventListener('input', () => seek(pos.value / 10));
  cv.addEventListener('click', e => { const r = cv.getBoundingClientRect(), span = V.span, x0 = Math.max(0, Math.min(V.pos - span * .25, Math.max(0, m.dur - span))); seek(x0 + (e.clientX - r.left) / r.width * span); });
  roll.addEventListener('wheel', e => { if (e.ctrlKey) { e.preventDefault(); V.span = Math.max(1, Math.min(Math.max(6, m.dur), V.span * (e.deltaY > 0 ? 1.25 : .8))); draw(); } else if (Math.abs(e.deltaX) > Math.abs(e.deltaY) || e.shiftKey) { e.preventDefault(); seek(V.pos + (e.deltaX || e.deltaY) / 400 * V.span); } }, { passive: false });
  roll.addEventListener('keydown', e => { if (e.key === ' ') { e.preventDefault(); toggle(); } else if (e.key === 'ArrowRight') seek(V.pos + V.span / 10); else if (e.key === 'ArrowLeft') seek(V.pos - V.span / 10); else if (e.key === '+' || e.key === '=') { V.span = Math.max(1, V.span / 1.5); draw(); } else if (e.key === '-') { V.span = Math.min(Math.max(6, m.dur), V.span * 1.5); draw(); } });
  if (P && P.V === V) P.paint = draw;
  requestAnimationFrame(draw);
  if (typeof ResizeObserver === 'function') { const ro = new ResizeObserver(() => { if (!root.isConnected) { ro.disconnect(); return; } draw(); }); ro.observe(roll); }
  return { stats: [[clock(m.dur), t('length')], [R.num(m.notes.length), m.notes.length === 1 ? t('note') : t('notes')], [R.num(tracks.length), tracks.length === 1 ? t('track') : t('tracks')]], toc: [] };
}
/* the song rendered offline with the same voices, as a 16-bit stereo WAV */
let saving = false;
async function saveWav(d, ctx) {
  if (saving) return; saving = true;
  const m = d.view.m, len = Math.min(m.dur + 1.5, 20 * 60), rate = 44100;
  const note = R.toast ? R.toast(t('Making the WAV…'), { sticky: true, sound: false }) : null;
  try {
    const OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext; if (!OAC) throw new Error(t('This PC can’t play sound here.'));
    const ac = new OAC(2, Math.ceil(len * rate), rate), comp = ac.createDynamicsCompressor(), bus = ac.createGain();
    comp.threshold.value = -14; comp.ratio.value = 6; bus.gain.value = .9; bus.connect(comp).connect(ac.destination);
    for (const n of m.notes) if (n.s < len && !d.view.muted.has(n.tr)) playNote(ac, bus, n, n.s);
    const out = await ac.startRendering(), L = out.getChannelData(0), Rr = out.getChannelData(1), n = L.length;
    const wav = new ArrayBuffer(44 + n * 4), dv = new DataView(wav), w = (o, s) => { for (let i = 0; i < s.length; i++) dv.setUint8(o + i, s.charCodeAt(i)); };
    w(0, 'RIFF'); dv.setUint32(4, 36 + n * 4, true); w(8, 'WAVE'); w(12, 'fmt '); dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 2, true); dv.setUint32(24, rate, true); dv.setUint32(28, rate * 4, true); dv.setUint16(32, 4, true); dv.setUint16(34, 16, true); w(36, 'data'); dv.setUint32(40, n * 4, true);
    for (let i = 0, o = 44; i < n; i++, o += 4) { dv.setInt16(o, Math.max(-1, Math.min(1, L[i])) * 32767, true); dv.setInt16(o + 2, Math.max(-1, Math.min(1, Rr[i])) * 32767, true); }
    if (note && note.close) note.close();
    await ctx.save(new Uint8Array(wav), `${String(d.name).replace(/\.[^.]+$/, '')}.wav`, { name: 'WAV', extensions: ['wav'] }, 'audio/wav');
  } catch (e) { if (note && note.close) note.close(); if (R.toast) R.toast(t("Couldn't save"), { sub: String((e && e.message) || e), sound: 'error' }); }
  finally { saving = false; }
}
function free(d) { if (P && d && P.V === d.view) stop(); }
/* the preview's sample: a short tune in two tracks and drums, written here */
function sample() {
  const ev = [], vlq = n => { const o = [n & 127]; while ((n >>= 7)) o.unshift((n & 127) | 128); return o; };
  const track = (name, prog, ch, notes) => {
    const list = [];
    list.push([0, [0xFF, 0x03, name.length, ...[...name].map(c => c.charCodeAt(0))]]);
    if (ch === 0) list.push([0, [0xFF, 0x51, 3, 0x07, 0xA1, 0x20]], [0, [0xFF, 0x58, 4, 4, 2, 24, 8]], [0, [0xFF, 0x59, 2, 0, 0]]);
    if (prog >= 0) list.push([0, [0xC0 | ch, prog]]);
    for (const [at, len, p, v] of notes) { list.push([at, [0x90 | ch, p, v]], [at + len, [0x80 | ch, p, 0]]); }
    list.sort((a, b) => a[0] - b[0]);
    const bytes = []; let last = 0; for (const [at, e] of list) { bytes.push(...vlq(at - last), ...e); last = at; }
    bytes.push(0, 0xFF, 0x2F, 0);
    return [0x4D, 0x54, 0x72, 0x6B, (bytes.length >>> 24) & 255, (bytes.length >> 16) & 255, (bytes.length >> 8) & 255, bytes.length & 255, ...bytes];
  };
  const Q = 480, mel = [[60, 1], [64, 1], [67, 1], [72, 2], [71, 1], [67, 1], [69, 2], [65, 1], [69, 1], [72, 1], [77, 2], [76, 1], [72, 1], [74, 4]];
  let at = 0; const lead = mel.map(([p, l]) => { const n = [at, l * Q - 20, p, 96]; at += l * Q; return n; });
  const bass = [48, 48, 53, 53, 45, 45, 50, 43].flatMap((p, i) => [[i * 2 * Q, Q - 30, p, 80], [(i * 2 + 1) * Q, Q - 30, p + 12, 70]]);
  const drums = Array.from({ length: 32 }, (_, i) => [i * Q / 2, 60, i % 4 === 0 ? 36 : i % 4 === 2 ? 38 : 42, i % 4 === 1 || i % 4 === 3 ? 60 : 100]);
  ev.push(...[0x4D, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 1, 0, 3, Q >> 8, Q & 255], ...track('Melody', 0, 0, lead), ...track('Bass', 33, 1, bass), ...track('Drums', -1, 9, drums));
  return new Uint8Array(ev).buffer;
}
R.midi = { parse, open, render, free, sample, noteName, playing, stop: () => stop() };
})();
