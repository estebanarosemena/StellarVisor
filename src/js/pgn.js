/* StellarVisor · chess games (.pgn): every game in the file (players, event, date, result), and one at a time on a
   board you step through, move by move, with the arrows, the buttons or a click in the list of moves; the players'
   comments and the marks (!, ?, !!) beside the moves, the board turned round, the position copied as FEN. The moves
   are played by the rules (a move that isn't legal stops the game there, with a note), so the board is always a real
   position; a game may start from a FEN. Variations in brackets are left aside. At most 20 000 games and 1 000 moves
   a game are read. Read only (tools/test.mjs runs the rules). */
'use strict';
(() => {
const R = window.R = window.R || {};
const t = (s, v) => R.t(s, v);
const D = () => R.dd;
const MAX_GAMES = 20000, MAX_PLIES = 2000;
const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

/* ---------- the rules: a position is { b: 64 squares (a8 first, 'P' white, 'p' black, '' empty), w: white to move,
   c: castling rights 'KQkq', ep: the square a pawn may take en passant or -1, h: halfmove clock, n: move number } ---------- */
const sq = s => (8 - +s[1]) * 8 + (s.charCodeAt(0) - 97);
const name = i => `${String.fromCharCode(97 + (i & 7))}${8 - (i >> 3)}`;
function fromFen(fen) {
  const [pl, side, cas, ep, h, n] = String(fen).trim().split(/\s+/), b = [];
  if (!pl) return null;
  for (const ch of pl) { if (ch === '/') continue; if (/[1-8]/.test(ch)) for (let k = 0; k < +ch; k++) b.push(''); else if (/[pnbrqkPNBRQK]/.test(ch)) b.push(ch); else return null; }
  if (b.length !== 64 || pl.split('/').length !== 8) return null;
  return { b, w: side !== 'b', c: cas && cas !== '-' ? cas.replace(/[^KQkq]/g, '') : '', ep: ep && /^[a-h][36]$/.test(ep) ? sq(ep) : -1, h: +h || 0, n: +n || 1 };
}
function toFen(P) {
  let s = '';
  for (let r = 0; r < 8; r++) { let e = 0; for (let f = 0; f < 8; f++) { const x = P.b[r * 8 + f]; if (!x) e++; else { if (e) s += e; e = 0; s += x; } } if (e) s += e; if (r < 7) s += '/'; }
  return `${s} ${P.w ? 'w' : 'b'} ${P.c || '-'} ${P.ep >= 0 ? name(P.ep) : '-'} ${P.h} ${P.n}`;
}
const white = x => x && x === x.toUpperCase();
const own = (P, x) => x && white(x) === P.w;
const DIRS = { n: [[-2, -1], [-2, 1], [-1, -2], [-1, 2], [1, -2], [1, 2], [2, -1], [2, 1]], b: [[-1, -1], [-1, 1], [1, -1], [1, 1]], r: [[-1, 0], [1, 0], [0, -1], [0, 1]] };
DIRS.q = DIRS.k = [...DIRS.b, ...DIRS.r];
/* is square i attacked by the side byWhite? */
function attacked(b, i, byWhite) {
  const r = i >> 3, f = i & 7, at = (rr, ff) => (rr >= 0 && rr < 8 && ff >= 0 && ff < 8 ? b[rr * 8 + ff] : null);
  const is = (x, k) => x && white(x) === byWhite && x.toLowerCase() === k;
  const pr = byWhite ? r + 1 : r - 1; if (is(at(pr, f - 1), 'p') || is(at(pr, f + 1), 'p')) return true;
  for (const [dr, df] of DIRS.n) if (is(at(r + dr, f + df), 'n')) return true;
  for (const [dr, df] of DIRS.k) if (is(at(r + dr, f + df), 'k')) return true;
  for (const [dr, df] of DIRS.q) {
    const diag = dr && df;
    for (let k = 1; k < 8; k++) { const x = at(r + dr * k, f + df * k); if (x === null) break; if (!x) continue; if (is(x, 'q') || is(x, diag ? 'b' : 'r')) return true; break; }
  }
  return false;
}
const kingOf = (b, w) => b.indexOf(w ? 'K' : 'k');
/* the moves of the side to move: { from, to, promo, castle, ep }; pseudo: before the own king's safety is checked */
function pseudo(P) {
  const out = [], b = P.b, w = P.w;
  const add = (from, to, extra = {}) => out.push({ from, to, ...extra });
  for (let i = 0; i < 64; i++) {
    const x = b[i]; if (!own(P, x)) continue;
    const k = x.toLowerCase(), r = i >> 3, f = i & 7;
    if (k === 'p') {
      const dir = w ? -1 : 1, start = w ? 6 : 1, last = w ? 0 : 7, one = i + dir * 8;
      const push = (to, extra = {}) => { if ((to >> 3) === last) for (const p of 'qrbn') add(i, to, { ...extra, promo: p }); else add(i, to, extra); };
      if (r + dir >= 0 && r + dir < 8 && !b[one]) { push(one); if (r === start && !b[one + dir * 8]) add(i, one + dir * 8); }
      for (const df of [-1, 1]) { if (f + df < 0 || f + df > 7 || r + dir < 0 || r + dir > 7) continue; const to = one + df; if (b[to] && !own(P, b[to])) push(to); else if (to === P.ep) add(i, to, { ep: true }); }
    } else {
      for (const [dr, df] of DIRS[k]) {
        for (let s = 1; s < 8; s++) {
          const rr = r + dr * s, ff = f + df * s; if (rr < 0 || rr > 7 || ff < 0 || ff > 7) break;
          const to = rr * 8 + ff; if (own(P, b[to])) break; add(i, to); if (b[to] || k === 'n' || k === 'k') break;
        }
      }
      if (k === 'k') {
        const home = w ? 60 : 4;
        if (i === home && !attacked(b, i, !w)) {
          if (P.c.includes(w ? 'K' : 'k') && !b[i + 1] && !b[i + 2] && b[i + 3] === (w ? 'R' : 'r') && !attacked(b, i + 1, !w)) add(i, i + 2, { castle: 'k' });
          if (P.c.includes(w ? 'Q' : 'q') && !b[i - 1] && !b[i - 2] && !b[i - 3] && b[i - 4] === (w ? 'R' : 'r') && !attacked(b, i - 1, !w)) add(i, i - 2, { castle: 'q' });
        }
      }
    }
  }
  return out;
}
const legal = (P, m) => { const n = play(P, m), kq = kingOf(n.b, P.w); return kq < 0 || !attacked(n.b, kq, !P.w); };
const moves = P => pseudo(P).filter(m => legal(P, m));
const hasMove = P => pseudo(P).some(m => legal(P, m));
function play(P, m) {
  const b = P.b.slice(), x = b[m.from], k = x.toLowerCase(), cap = !!b[m.to] || m.ep;
  b[m.to] = m.promo ? (P.w ? m.promo.toUpperCase() : m.promo) : x; b[m.from] = '';
  if (m.ep) b[m.to + (P.w ? 8 : -8)] = '';
  if (m.castle === 'k') { b[m.to - 1] = b[m.to + 1]; b[m.to + 1] = ''; }
  if (m.castle === 'q') { b[m.to + 1] = b[m.to - 2]; b[m.to - 2] = ''; }
  let c = P.c;
  if (k === 'k') c = c.replace(P.w ? /[KQ]/g : /[kq]/g, '');
  for (const [s, r] of [[63, 'K'], [56, 'Q'], [7, 'k'], [0, 'q']]) if (m.from === s || m.to === s) c = c.replace(r, '');
  return { b, w: !P.w, c, ep: k === 'p' && Math.abs(m.to - m.from) === 16 ? (m.from + m.to) / 2 : -1, h: k === 'p' || cap ? 0 : P.h + 1, n: P.w ? P.n : P.n + 1 };
}
const inCheck = P => { const kq = kingOf(P.b, P.w); return kq >= 0 && attacked(P.b, kq, !P.w); };
/* the move a SAN names in this position, or null */
function fromSan(P, san) {
  const s = san.replace(/[+#!?]+$/, '').replace(/^0-0(-0)?$/, x => x.replace(/0/g, 'O'));
  const all = pseudo(P);
  if (s === 'O-O' || s === 'O-O-O') return all.find(m => m.castle === (s === 'O-O' ? 'k' : 'q') && legal(P, m)) || null;
  const m = /^([NBRQK])?([a-h])?([1-8])?x?-?([a-h][1-8])(?:=?([NBRQnbrq]))?(?:e\.?p\.?)?$/.exec(s);
  if (!m) return null;
  const piece = (m[1] || 'P').toLowerCase(), to = sq(m[4]), promo = m[5] ? m[5].toLowerCase() : undefined;
  const c = all.filter(x => x.to === to && P.b[x.from].toLowerCase() === piece && (!m[2] || (x.from & 7) === m[2].charCodeAt(0) - 97) && (!m[3] || 8 - (x.from >> 3) === +m[3]) && (x.promo || undefined) === (x.promo ? promo || 'q' : undefined) && legal(P, x));
  return c.length === 1 ? c[0] : null;
}
/* the SAN of a move, written as books do (for the list: a file's own spelling may differ) */
function toSan(P, m) {
  const x = P.b[m.from].toLowerCase(), cap = !!P.b[m.to] || m.ep;
  let s = '';
  if (m.castle) s = m.castle === 'k' ? 'O-O' : 'O-O-O';
  else if (x === 'p') s = `${cap ? `${name(m.from)[0]}x` : ''}${name(m.to)}${m.promo ? `=${m.promo.toUpperCase()}` : ''}`;
  else {
    const rivals = pseudo(P).filter(o => o.to === m.to && o.from !== m.from && P.b[o.from].toLowerCase() === x && legal(P, o));
    let dis = '';
    if (rivals.length) { const fa = rivals.some(o => (o.from & 7) === (m.from & 7)), ra = rivals.some(o => (o.from >> 3) === (m.from >> 3)); dis = !fa ? name(m.from)[0] : !ra ? name(m.from)[1] : name(m.from); }
    s = `${x.toUpperCase()}${dis}${cap ? 'x' : ''}${name(m.to)}`;
  }
  const n = play(P, m);
  return s + (inCheck(n) ? (hasMove(n) ? '+' : '#') : '');
}

/* ---------- the file: the games, their tags, their moves as written (played when a game is opened) ---------- */
const NAG = { 1: '!', 2: '?', 3: '!!', 4: '??', 5: '!?', 6: '?!', 10: '=', 13: '∞', 14: '⩲', 15: '⩱', 16: '±', 17: '∓', 18: '+−', 19: '−+' };
function split(text) {
  const games = [], src = String(text).replace(/^﻿/, '').replace(/\r\n?/g, '\n');
  let g = null, i = 0, cut = false;
  const lines = src.split('\n');
  for (let li = 0; li < lines.length; li++) {
    const line = lines[li];
    if (/^\s*\[\s*\w+\s+"/.test(line) && (!g || g.moves.trim())) { if (games.length >= MAX_GAMES) { cut = true; break; } g = { tags: [], moves: '', line: li + 1 }; games.push(g); }
    if (!g) { if (!line.trim() || line[0] === '%') continue; g = { tags: [], moves: '', line: li + 1 }; games.push(g); }
    const tg = /^\s*\[\s*(\w+)\s+"((?:[^"\\]|\\.)*)"\s*\]\s*$/.exec(line);
    if (tg && !g.moves.trim()) g.tags.push([tg[1], tg[2].replace(/\\(.)/g, '$1')]);
    else if (line[0] !== '%') g.moves += `${line}\n`;
    i++;
  }
  return { games: games.filter(x => x.tags.length || x.moves.trim()), cut };
}
const tag = (g, k) => { const x = g.tags.find(p => p[0] === k); return x ? x[1] : ''; };
/* the tokens of a game's moves, variations left aside; then each played: [{ san, from, to, fen, comment, nag }] */
function game(g) {
  if (g.plies) return g;
  const s = g.moves, toks = [];
  let depth = 0;
  for (let i = 0; i < s.length;) {
    const c = s[i];
    if (c === '{') { const e = s.indexOf('}', i + 1), x = s.slice(i + 1, e < 0 ? s.length : e); if (!depth) toks.push({ c: x.replace(/\[%[^\]]*\]/g, '').replace(/\s+/g, ' ').trim() }); i = e < 0 ? s.length : e + 1; continue; }
    if (c === ';') { const e = s.indexOf('\n', i); if (!depth) toks.push({ c: s.slice(i + 1, e < 0 ? s.length : e).trim() }); i = e < 0 ? s.length : e; continue; }
    if (c === '(') { depth++; i++; continue; }
    if (c === ')') { depth = Math.max(0, depth - 1); i++; continue; }
    if (/\s/.test(c)) { i++; continue; }
    const m = /^[^\s{}();]+/.exec(s.slice(i, i + 40)); const w = m ? m[0] : c; i += w.length;
    if (depth) continue;
    if (/^\$\d+$/.test(w)) toks.push({ nag: NAG[+w.slice(1)] || '' });
    else if (/^(1-0|0-1|1\/2-1\/2|½-½|\*)$/.test(w)) toks.push({ res: w.replace('½-½', '1/2-1/2') });
    else { const mv = w.replace(/^\d+\.+/, ''); if (mv && !/^\d+$/.test(mv)) toks.push({ san: mv }); }
    if (toks.length > MAX_PLIES * 3) break;
  }
  const fen = tag(g, 'FEN'), start = (fen && fromFen(fen)) || fromFen(START);
  g.start = toFen(start); g.badFen = !!fen && !fromFen(fen);
  g.plies = []; g.intro = '';
  let P = start;
  for (const k of toks) {
    if (k.c != null) { if (g.plies.length) { const p = g.plies[g.plies.length - 1]; p.comment = p.comment ? `${p.comment} ${k.c}` : k.c; } else g.intro = g.intro ? `${g.intro} ${k.c}` : k.c; continue; }
    if (k.nag != null) { if (g.plies.length) g.plies[g.plies.length - 1].nag += k.nag; continue; }
    if (k.res) { g.res = k.res; continue; }
    if (g.stop || g.plies.length >= MAX_PLIES) continue;
    const mark = (/[!?]+$/.exec(k.san.replace(/[+#]+$/, '')) || [''])[0];
    const m = fromSan(P, k.san);
    if (!m) { g.stop = { san: k.san, ply: g.plies.length }; continue; }
    const san = toSan(P, m), before = P; P = play(P, m);
    g.plies.push({ san, from: m.from, to: m.to, fen: toFen(P), w: before.w, n: before.n, nag: mark, comment: '' });
  }
  g.end = P;
  g.over = !hasMove(P) ? (inCheck(P) ? 'mate' : 'stalemate') : '';
  return g;
}
function open(buf, name = '') {
  const text = D() ? D().text(buf) : new TextDecoder().decode(buf);
  const r = split(text);
  if (!r.games.length || !r.games.some(g => g.tags.length || /\b[a-hNBRQKO][\w-]*\d|O-O/.test(g.moves))) throw new Error(t("This isn't a chess game StellarVisor can read (PGN)."));
  return { name, games: r.games, cut: r.cut };
}

/* ---------- on the sheet ---------- */
const GLYPH = { k: '♚', q: '♛', r: '♜', b: '♝', n: '♞', p: '♟' };
const RES = () => ({ '1-0': t('White won'), '0-1': t('Black won'), '1/2-1/2': t('Draw'), '*': t('Unfinished') });
function render(d, ctx) {
  const V = d.view, dd = D(), esc = dd.esc;
  const ui = d.ui || (d.ui = { g: 0, ply: null, flip: false, q: '' });
  const g = game(V.games[ui.g]);
  if (ui.ply == null || ui.ply > g.plies.length) ui.ply = 0;
  const who = (k) => tag(g, k) || '?';
  const res = tag(g, 'Result') || g.res || '*';
  const many = V.games.length > 1;
  /* the menu of games holds the 5 000 around the one shown (all 20 000 make it slow to open), so every game can be
     reached: the last ones listed lead on to the next */
  const PICK = 5000, pick0 = Math.max(0, Math.min(ui.g - PICK / 2, V.games.length - PICK));
  ctx.body.className = 'pages';
  ctx.body.innerHTML = `<div class="pg md-body wide dd-pg cg-pg">
    <header class="dd-head"><div class="dd-bar">
      ${many ? `<label class="cg-pick">${dd.ICON('chess')}<select class="wsel" data-cgg aria-label="${esc(t('Game'))}">${V.games.slice(pick0, pick0 + PICK).map((x, j) => { const i = pick0 + j; return `<option value="${i}"${i === ui.g ? ' selected' : ''}>${esc(`${i + 1}. ${tag(x, 'White') || '?'} – ${tag(x, 'Black') || '?'}${tag(x, 'Result') ? ` · ${tag(x, 'Result')}` : ''}${tag(x, 'Date') ? ` · ${tag(x, 'Date').replace(/\.\?\?/g, '')}` : ''}`)}</option>`; }).join('')}</select></label>` : `<b class="cg-title">${dd.ICON('chess')}<span>${esc(`${who('White')} – ${who('Black')}`)}</span></b>`}
      <span class="sb-sp"></span>
      <button class="btn sec sm" data-cgflip title="${esc(t('Turn the board round (F)'))}">${dd.ICON('refresh')}${esc(t('Turn round'))}</button>
      <button class="btn sec sm" data-cgfen title="${esc(t('Copy this position as FEN'))}">${dd.ICON('copy')}FEN</button></div>
      ${V.cut ? `<p class="dd-note">${dd.ICON('shield')}<span>${esc(t('Only the first {n} games are shown.', { n: dd.num(MAX_GAMES) }))}</span></p>` : ''}
      ${g.stop ? `<p class="dd-note">${dd.ICON('shield')}<span>${esc(t('The move “{m}” isn’t legal here, so the game stops at move {n}.', { m: g.stop.san, n: dd.num(Math.floor(g.stop.ply / 2) + 1) }))}</span></p>` : ''}
      ${g.badFen ? `<p class="dd-note">${dd.ICON('shield')}<span>${esc(t('The starting position (FEN) is damaged: the game starts from the usual one.'))}</span></p>` : ''}
    </header>
    <div class="cg-main">
      <div class="cg-left">
        <div class="cg-player top"></div>
        <div class="cg-board" tabindex="0" role="grid" aria-label="${esc(t('Board: the arrows step through the moves'))}"></div>
        <div class="cg-player bot"></div>
        <div class="cg-nav" role="group" aria-label="${esc(t('Moves'))}">
          <button class="tb" data-cgnav="first" title="${esc(t('Start (Home)'))}" aria-label="${esc(t('Start'))}">${dd.ICON('ddFirst')}</button>
          <button class="tb" data-cgnav="prev" title="${esc(t('Back (←)'))}" aria-label="${esc(t('Back'))}">${dd.ICON('back')}</button>
          <span class="cg-at" aria-live="polite"></span>
          <button class="tb" data-cgnav="next" title="${esc(t('Forward (→)'))}" aria-label="${esc(t('Forward'))}">${dd.ICON('fwd')}</button>
          <button class="tb" data-cgnav="last" title="${esc(t('End (End)'))}" aria-label="${esc(t('End'))}">${dd.ICON('ddLast')}</button>
        </div>
      </div>
      <aside class="cg-side">
        <div class="dd-kvs">${dd.kv(t('Event'), tag(g, 'Event'))}${dd.kv(t('Place'), tag(g, 'Site'))}${dd.kv(t('Date'), tag(g, 'Date').replace(/\.\?\?/g, ''))}${dd.kv(t('Round'), tag(g, 'Round'))}${dd.kv(t('Result'), `${res} · ${Object.hasOwn(RES(), res) ? RES()[res] : ''}`)}${dd.kv(t('Opening'), [tag(g, 'ECO'), tag(g, 'Opening'), tag(g, 'Variation')].filter(Boolean).join(' · '))}${dd.kv(t('Time control'), tag(g, 'TimeControl'), true)}</div>
        ${g.intro ? `<p class="cg-intro">${esc(g.intro)}</p>` : ''}
        <p class="cg-comment" aria-live="polite"></p>
        <ol class="cg-moves"></ol>
      </aside>
    </div></div>`;
  const root = ctx.body.querySelector('.cg-pg'), board = root.querySelector('.cg-board'), list = root.querySelector('.cg-moves'), at = root.querySelector('.cg-at'), note = root.querySelector('.cg-comment');
  /* the move list: numbered pairs */
  let h = '';
  g.plies.forEach((p, i) => { if (p.w || i === 0) h += `<li${p.w ? '' : ' class="cg-black"'}><b>${p.n}${p.w ? '.' : '…'}</b>`; h += `<button data-cgply="${i + 1}" class="cg-mv">${esc(p.san)}${p.nag ? `<em>${esc(p.nag)}</em>` : ''}</button>${p.comment ? `<span class="cg-c" title="${esc(p.comment)}">${dd.ICON('ddNote')}</span>` : ''}`; if (!p.w || i === g.plies.length - 1) h += '</li>'; else if (g.plies[i + 1] && g.plies[i + 1].w) h += '</li>'; });
  list.innerHTML = h + (g.plies.length ? '' : `<li class="dd-faint">${esc(t('No moves'))}</li>`) + `<li class="cg-res">${esc(res)}${g.over === 'mate' ? ` · ${esc(t('Checkmate'))}` : g.over === 'stalemate' ? ` · ${esc(t('Stalemate'))}` : ''}</li>`;
  const players = () => {
    const w = `<i class="cg-dot w"></i><b>${esc(who('White'))}</b>${tag(g, 'WhiteElo') ? `<small>${esc(tag(g, 'WhiteElo'))}</small>` : ''}`, b = `<i class="cg-dot b"></i><b>${esc(who('Black'))}</b>${tag(g, 'BlackElo') ? `<small>${esc(tag(g, 'BlackElo'))}</small>` : ''}`;
    root.querySelector('.cg-player.top').innerHTML = ui.flip ? w : b; root.querySelector('.cg-player.bot').innerHTML = ui.flip ? b : w;
  };
  const fenAt = () => (ui.ply ? g.plies[ui.ply - 1].fen : g.start);
  function draw() {
    const P = fromFen(fenAt()), last = ui.ply ? g.plies[ui.ply - 1] : null, chk = inCheck(P) ? kingOf(P.b, P.w) : -1;
    let s = '';
    /* a grid's cells sit in rows (a screen reader moves by rank and file); the rows add no box (CSS: display:contents) */
    for (let r = 0; r < 8; r++) for (let f = 0; f < 8; f++) {
      if (!f) s += `${r ? '</div>' : ''}<div class="cg-rank" role="row">`;
      const i = ui.flip ? (7 - r) * 8 + (7 - f) : r * 8 + f, x = P.b[i], dark = ((i >> 3) + (i & 7)) % 2 === 1;
      const lab = `${f === 0 ? `<small class="rk">${name(i)[1]}</small>` : ''}${r === 7 ? `<small class="fl">${name(i)[0]}</small>` : ''}`;
      s += `<div class="cg-sq${dark ? ' d' : ''}${last && (i === last.from || i === last.to) ? ' last' : ''}${i === chk ? ' chk' : ''}" role="gridcell" aria-label="${name(i)}${x ? ` ${pieceName(x)}` : ''}">${x ? `<span class="cg-pc ${white(x) ? 'w' : 'b'}">${GLYPH[x.toLowerCase()]}</span>` : ''}${lab}</div>`;
    }
    board.innerHTML = `${s}</div>`;
    list.querySelectorAll('.cg-mv.on').forEach(b => b.classList.remove('on'));
    const cur = list.querySelector(`[data-cgply="${ui.ply}"]`);
    if (cur) { cur.classList.add('on'); const lr = list.getBoundingClientRect(), cr = cur.getBoundingClientRect(); if (cr.top < lr.top || cr.bottom > lr.bottom) list.scrollTop += cr.top - lr.top - lr.height / 2; }
    at.textContent = ui.ply ? `${last.n}${last.w ? '.' : '…'} ${last.san}` : t('Start');
    note.textContent = ui.ply ? last.comment : '';
    note.hidden = !note.textContent;
  }
  const pieceName = x => ({ k: t('king'), q: t('queen'), r: t('rook'), b: t('bishop'), n: t('knight'), p: t('pawn') })[x.toLowerCase()] + (white(x) ? ` (${t('white')})` : ` (${t('black')})`);
  const go = to => { to = Math.max(0, Math.min(g.plies.length, to)); if (to === ui.ply) return; ui.ply = to; R.sound && R.sound('focus_move'); draw(); };
  root.addEventListener('click', e => {
    const n = e.target.closest('[data-cgnav]'); if (n) go({ first: 0, prev: ui.ply - 1, next: ui.ply + 1, last: g.plies.length }[n.dataset.cgnav]);
    const p = e.target.closest('[data-cgply]'); if (p) go(+p.dataset.cgply);
    if (e.target.closest('[data-cgflip]')) { ui.flip = !ui.flip; R.sound && R.sound('tab_switch'); players(); draw(); }
    if (e.target.closest('[data-cgfen]')) { const f = fenAt(); (navigator.clipboard ? navigator.clipboard.writeText(f) : Promise.reject()).then(() => R.toast && R.toast(t('Position copied as FEN'), { sound: 'copy' }), () => {}); }
  });
  const sel = root.querySelector('[data-cgg]');
  if (sel) sel.addEventListener('change', () => { ui.g = +sel.value; ui.ply = 0; R.sound && R.sound('tab_switch'); ctx.redraw ? ctx.redraw() : render(d, ctx); });
  root.addEventListener('keydown', e => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.target.closest('select, input')) return;
    const k = { ArrowLeft: ui.ply - 1, ArrowRight: ui.ply + 1, Home: 0, End: g.plies.length, ArrowUp: ui.ply - 2, ArrowDown: ui.ply + 2 }[e.key];
    if (k != null && (e.target === board || e.target.closest('.cg-nav, .cg-moves'))) { e.preventDefault(); go(k); }
    else if ((e.key === 'f' || e.key === 'F') && e.target === board) { ui.flip = !ui.flip; players(); draw(); }
  });
  players(); draw();
  const stats = [[dd.num(V.games.length), V.games.length === 1 ? t('game') : t('games')], [dd.num(Math.ceil(g.plies.length / 2)), t('moves')], [res, t('result')]];
  return { stats, toc: [] };
}

/* ---------- the preview's sample: the "Opera game" (Morphy, Paris 1858) and a short second one ---------- */
function sample() {
  return new TextEncoder().encode(`[Event "A Night at the Opera"]
[Site "Paris FRA"]
[Date "1858.??.??"]
[Round "?"]
[White "Paul Morphy"]
[Black "Duke Karl / Count Isouard"]
[Result "1-0"]
[ECO "C41"]
[Opening "Philidor Defense"]

{Played in a box at the Paris Opera, during The Barber of Seville.}
1. e4 e5 2. Nf3 d6 3. d4 Bg4 $6 {This pin gives White the bishop pair and time.} 4. dxe5 Bxf3 5. Qxf3 dxe5
6. Bc4 Nf6 7. Qb3 Qe7 8. Nc3 c6 9. Bg5 b5 $2 (9... Qc7 {holds a while longer.}) 10. Nxb5 $1 cxb5
11. Bxb5+ Nbd7 12. O-O-O Rd8 13. Rxd7 $1 Rxd7 14. Rd1 Qe6 15. Bxd7+ Nxd7
16. Qb8+ $3 {The queen is given up for a mate.} Nxb8 17. Rd8# 1-0

[Event "Casual game"]
[White "Ana"]
[Black "Luis"]
[Result "0-1"]

1. f3 e5 2. g4 Qh4# 0-1
`).buffer;
}

R.pgn = { open, split, game, fromFen, toFen, moves, play, fromSan, toSan, inCheck, render, sample, START };
})();
