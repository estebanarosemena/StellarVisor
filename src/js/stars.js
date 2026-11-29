/* StellarReader · the sky: StellarHub's starfield (ui/js/shell.js drawStars), with parallax, twinkle, shooting stars and the
   warp streaks of a view change. Redrawn at 25 fps (8 fps when idle) unless something quick happens; a still canvas
   costs the compositor nothing. */
'use strict';
(() => {
const cv = R.$('#stars'), cx = cv.getContext('2d'); let SW = 0, SH_ = 0, DPR = 1;
const S = R.sky = { stars: true, twinkle: true, parallax: true, shooting: true, starSpeed: 1, starBright: 1 };
let cleared = false;
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
let stars = [];
const star = () => ({ x: Math.random(), y: Math.random(), z: .15 + Math.random() * .85, r: Math.random() * 1.1 + .25, p: Math.random() * 6.28, tw: .4 + Math.random() * 1.4 });
stars = Array.from({ length: 240 }, star);
const shooters = []; let nextShot = performance.now() + 4000;
const warp = R.warp = new R.Spring(0, 70, 13);
const mouse = { x: new R.Spring(0, 40, 12), y: new R.Spring(0, 40, 12) };
const starAlpha = new R.Spring(0, 40, 12); starAlpha.t = 1;
let starDirty = true, starAcc = 0;
function sizeStars() { DPR = Math.min(1.5, devicePixelRatio || 1); SW = innerWidth; SH_ = innerHeight; cv.width = Math.round(SW * DPR); cv.height = Math.round(SH_ * DPR); starDirty = true; }
sizeStars(); addEventListener('resize', sizeStars);
addEventListener('pointermove', e => { if (!(innerWidth > 0 && innerHeight > 0)) return; mouse.x.t = (e.clientX / innerWidth - .5) * 2; mouse.y.t = (e.clientY / innerHeight - .5) * 2; }, { passive: true });
document.addEventListener('visibilitychange', () => { if (!document.hidden) { starDirty = true; starAcc = 1; } });

R.tickers.add((dt, t) => {
  if (!(innerWidth > 0 && innerHeight > 0)) { starDirty = true; return; }
  if (innerWidth !== SW || innerHeight !== SH_) sizeStars();
  starAlpha.t = S.stars ? 1 : 0;
  mouse.x.step(dt); mouse.y.step(dt); warp.step(dt); starAlpha.step(dt);
  /* stars off: the sky fades out, is cleared once, and nothing is drawn until they come back */
  if (starAlpha.v < .01 && !S.stars) { if (!cleared) { cx.setTransform(DPR, 0, 0, DPR, 0, 0); cx.clearRect(0, 0, SW, SH_); cleared = true; } return; }
  cleared = false;
  const moving = !reduced, par = S.parallax && moving ? 1 : 0;
  const fast = Math.abs(warp.v) > .02 || (par && (!mouse.x.idle || !mouse.y.idle)) || shooters.length > 0 || starAlpha.v < .99;
  starAcc += dt; if (t > nextShot && S.shooting && moving) starDirty = true;
  if (!starDirty && starAcc < (fast ? 0 : R.isIdle() ? .125 : .04)) return;
  const d = Math.min(starAcc, .25); starAcc = 0; starDirty = false;
  cx.setTransform(DPR, 0, 0, DPR, 0, 0); cx.clearRect(0, 0, SW, SH_);
  const drift = moving ? d * .004 * S.starSpeed : 0, bright = S.starBright;
  const cxs = SW / 2, cys = SH_ * .52, w = warp.v;
  /* shooting stars */
  if (S.shooting && moving && t > nextShot) {
    nextShot = t + 7000 + Math.random() * 11000;
    const a = .35 + Math.random() * .35, sp = 900 + Math.random() * 500;
    shooters.push({ x: Math.random() * SW * .8 + SW * .1, y: Math.random() * SH_ * .35, vx: Math.cos(a) * sp * (Math.random() < .5 ? -1 : 1), vy: Math.sin(a) * sp, life: 0, max: .7 + Math.random() * .4 });
  }
  for (let i = shooters.length - 1; i >= 0; i--) {
    const sh = shooters[i]; sh.life += d; sh.x += sh.vx * d; sh.y += sh.vy * d;
    const k = sh.life / sh.max; if (k >= 1) { shooters.splice(i, 1); continue; }
    const fade = Math.sin(k * Math.PI), tail = .12;
    const g = cx.createLinearGradient(sh.x, sh.y, sh.x - sh.vx * tail, sh.y - sh.vy * tail);
    g.addColorStop(0, `rgba(230,242,255,${.9 * fade * starAlpha.v})`); g.addColorStop(1, 'rgba(230,242,255,0)');
    cx.globalAlpha = 1; cx.strokeStyle = g; cx.lineWidth = 1.4; cx.beginPath(); cx.moveTo(sh.x, sh.y); cx.lineTo(sh.x - sh.vx * tail, sh.y - sh.vy * tail); cx.stroke();
  }
  const warping = Math.abs(w) > .02, tw0 = t / 1000, twk = moving && S.twinkle;
  const bk = warping ? null : {};
  for (const s of stars) {
    s.x -= drift * s.z; if (!(s.x >= 0)) s.x = Number.isFinite(s.x) ? s.x + 1 : Math.random();
    const x = s.x * SW - mouse.x.v * 22 * s.z * par, y = s.y * SH_ - mouse.y.v * 16 * s.z * par;
    const tw = twk ? (.65 + .35 * Math.sin(tw0 * s.tw + s.p)) : .8;
    const al = Math.min(1, (.25 + .6 * s.z) * tw * starAlpha.v * bright);
    if (warping) {
      cx.globalAlpha = al;
      const dx = x - cxs, dy = y - cys, len = w * s.z * .22;
      cx.strokeStyle = s.z > .7 ? '#cfe6ff' : '#9fb6d8'; cx.lineWidth = s.r; cx.beginPath(); cx.moveTo(x, y); cx.lineTo(x + dx * len, y + dy * len); cx.stroke();
    } else {
      /* grouped by (colour, opacity level): the style is set ~30 times, not once per star */
      const key = (s.z > .75 ? 16 : 0) + Math.round(al * 15), r = s.r * s.z + .2;
      (bk[key] || (bk[key] = [])).push(x, y, r);
    }
  }
  if (bk) for (const k in bk) {
    cx.globalAlpha = (k & 15) / 15; cx.fillStyle = k >= 16 ? '#e6f2ff' : '#a9bddc'; const a = bk[k];
    for (let i = 0; i < a.length; i += 3) { const x = a[i], y = a[i + 1], r = a[i + 2];
      if (r < 1.05) cx.fillRect(x - r, y - r, r * 2, r * 2); else { cx.beginPath(); cx.arc(x, y, r, 0, 6.283); cx.fill(); } }
  }
  cx.globalAlpha = 1;
});
})();
