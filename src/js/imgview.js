/* StellarVisor · the picture in the Images viewer's reading mode (R.imgview): it fits the room it has, the mouse wheel
   zooms in and out where the pointer is, a drag moves a zoomed picture, a double click goes from fitted to a closer
   look where you clicked and back. The zoom is the picture's own (100 % = one pixel of the picture per pixel on
   screen), apart from the reader's zoom, which stays at 1 for pictures. */
'use strict';
(() => {
const MAX = 16;          /* the closest look: 16 screen pixels for one of the picture */
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/* box: the viewport (.imgv); img: the picture in it. o.change(view) is told each time the zoom changes. */
function attach(box, img, o = {}) {
  let iw = 0, ih = 0, s = 1, x = 0, y = 0, fitted = true, drag = null, anim = 0;
  const room = () => {
    const cs = getComputedStyle(box);
    const pl = parseFloat(cs.paddingLeft) || 0, pr = parseFloat(cs.paddingRight) || 0, pt = parseFloat(cs.paddingTop) || 0, pb = parseFloat(cs.paddingBottom) || 0;
    return { l: pl, t: pt, w: Math.max(1, box.clientWidth - pl - pr), h: Math.max(1, box.clientHeight - pt - pb) };
  };
  /* fitted: the whole picture, never larger than its own pixels */
  const fitS = (r = room()) => (iw ? Math.min(1, r.w / iw, r.h / ih) : 1);
  /* a picture smaller than the room is centred; a larger one can't leave a gap at its edges */
  const place = (r = room()) => {
    const w = iw * s, h = ih * s;
    x = w <= r.w ? r.l + (r.w - w) / 2 : clamp(x, r.l + r.w - w, r.l);
    y = h <= r.h ? r.t + (r.h - h) / 2 : clamp(y, r.t + r.h - h, r.t);
  };
  const draw = (smooth, r = room()) => {
    /* the room measured once, before anything is written (measured again after the transform it forced a new layout
       on every wheel step and every move of a drag) */
    place(r);
    img.style.transition = smooth && R.motion() > .1 ? `transform ${Math.round(220 * R.motion())}ms cubic-bezier(.2,.8,.2,1)` : 'none';
    img.style.transform = `translate3d(${x}px,${y}px,0) scale(${s})`;
    const big = iw * s > r.w + .5 || ih * s > r.h + .5;
    box.classList.toggle('pan', big); box.classList.toggle('zoomed', !fitted);
    if (o.change) o.change(view);
  };
  /* zoom to scale t, keeping the picture's point under (cx, cy) (box coordinates) where it is */
  /* (the room is measured once for the whole step: four readings of the style and the box sizes before) */
  const zoomTo = (t, cx, cy, smooth) => {
    const r = room(), f = fitS(r);
    t = clamp(t, Math.min(f, 1), Math.max(MAX, f));
    if (cx == null) { cx = r.l + r.w / 2; cy = r.t + r.h / 2; }
    const px = (cx - x) / s, py = (cy - y) / s;
    s = t; x = cx - px * s; y = cy - py * s;
    fitted = Math.abs(s - f) < 1e-3;
    draw(smooth, r);
  };
  const fit = smooth => { const r = room(); s = fitS(r); fitted = true; draw(smooth, r); };
  const at = e => { const b = box.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; };

  const onWheel = e => {
    if (!iw) return;
    e.preventDefault();
    const d = e.deltaMode === 1 ? e.deltaY * 40 : e.deltaMode === 2 ? e.deltaY * 400 : e.deltaY;
    const [cx, cy] = at(e);
    zoomTo(s * Math.exp(-clamp(d, -240, 240) * .0016), cx, cy, false);
  };
  const onDown = e => {
    if (!iw || (e.button !== 0 && e.button !== 1)) return;
    if (!box.classList.contains('pan')) return;
    e.preventDefault();
    drag = { id: e.pointerId, sx: e.clientX, sy: e.clientY, x, y, moved: false };
    box.setPointerCapture(e.pointerId); box.classList.add('grabbing');
  };
  const onMove = e => {
    if (!drag || e.pointerId !== drag.id) return;
    const dx = e.clientX - drag.sx, dy = e.clientY - drag.sy;
    if (Math.abs(dx) + Math.abs(dy) > 3) drag.moved = true;
    x = drag.x + dx; y = drag.y + dy; draw(false);
  };
  const onUp = e => {
    if (!drag || e.pointerId !== drag.id) return;
    try { box.releasePointerCapture(e.pointerId); } catch { /* already let go */ }
    box.classList.remove('grabbing'); drag = null;
  };
  /* a double click: from fitted, a closer look where you clicked (twice the fit, at least the picture's own pixels);
     zoomed in, back to fitted */
  const onDbl = e => {
    if (!iw) return;
    if (!fitted) { fit(true); return; }
    const [cx, cy] = at(e);
    zoomTo(Math.max(1, fitS() * 2.5), cx, cy, true);
  };
  /* the room changed (the window, the panel, the privacy panel): fitted stays fitted; zoomed keeps its centre */
  const ro = new ResizeObserver(() => { cancelAnimationFrame(anim); anim = requestAnimationFrame(() => { if (!iw) return; if (fitted) fit(false); else draw(false); }); });
  let dead = false;   /* let go (another picture drawn) before this one had loaded: it changes nothing any more */
  const ready = () => {
    if (dead) return;
    iw = img.naturalWidth; ih = img.naturalHeight;
    if (!iw) return;
    img.style.width = `${iw}px`; img.style.height = `${ih}px`;
    fit(false); box.classList.add('ready');
  };
  box.addEventListener('wheel', onWheel, { passive: false });
  box.addEventListener('pointerdown', onDown);
  box.addEventListener('pointermove', onMove);
  box.addEventListener('pointerup', onUp);
  box.addEventListener('pointercancel', onUp);
  box.addEventListener('dblclick', onDbl);
  ro.observe(box);

  const view = {
    box,
    get percent() { return Math.round(s * 100); },
    get fitted() { return fitted; },
    get size() { return [iw, ih]; },
    /* the buttons and keys: a step in or out around the centre, fitted, or the picture's own pixels */
    step: dir => zoomTo(s * (dir > 0 ? 1.25 : 1 / 1.25), null, null, true),
    fit: () => fit(true),
    actual: () => zoomTo(1, null, null, true),
    /* the space around the picture when it is fitted, in CSS pixels: what a window of the picture's shape adds to it */
    chrome: () => { const r = room(), b = box.getBoundingClientRect(); return { x: innerWidth - r.w, y: innerHeight - r.h, top: b.top + r.t }; },
    destroy: () => {
      dead = true; drag = null; ro.disconnect(); cancelAnimationFrame(anim); img.removeEventListener('load', ready);
      box.removeEventListener('wheel', onWheel); box.removeEventListener('pointerdown', onDown); box.removeEventListener('pointermove', onMove);
      box.removeEventListener('pointerup', onUp); box.removeEventListener('pointercancel', onUp); box.removeEventListener('dblclick', onDbl);
    },
  };
  /* a picture already loaded (Edit back to Read) is measured once this call has returned, so the caller already
     holds the view when it is first told of the zoom */
  if (img.complete && img.naturalWidth) queueMicrotask(ready); else img.addEventListener('load', ready, { once: true });
  return view;
}
R.imgview = { attach };
})();
