/* StellarReader · Settings: StellarHub's sheet (stellar.css .sheet: a side panel with its sections on the left) with
   what StellarReader lets you choose. Saved in R.settings (local storage); applied at start and on every change. */
'use strict';
(() => {
const { $, $$, esc, ic, anim, assemble, EASE, sound, toast } = R;
const S = R.settings;
const DEF = { mode: 'dark', accent: '#FF7A66', accent2: '#9ED6FF', stars: true, shooting: true, motion: 'full', corners: 'mid', density: 'comfortable', volume: .7, sounds: true };
/* a value saved by an older version, or damaged, falls back to its default instead of breaking the sheet */
const VALID = { mode: ['dark', 'light', 'system'], motion: ['full', 'calm'], corners: ['soft', 'mid', 'sharp'], density: ['comfortable', 'compact'] };
for (const k in DEF) {
  const v = S[k], d = DEF[k];
  const ok = typeof v === typeof d && (typeof d !== 'number' || (v >= 0 && v <= 1)) && (!/^accent/.test(k) || /^#[0-9a-f]{6}$/i.test(v)) && (!VALID[k] || VALID[k].includes(v));
  if (!ok) S[k] = d;
}
/* the colour pairs are StellarHub's */
const ACCENTS = [['#FF7A66', '#9ED6FF', 'Coral y hielo'], ['#9ED6FF', '#FF9E7A', 'Hielo y coral'], ['#F4C26B', '#8FD3E8', 'Ámbar'], ['#7FE0B4', '#FFB08A', 'Menta'], ['#FF8FB1', '#A6E3FF', 'Rosa'], ['#C9D4E8', '#FF7A66', 'Plata']];

/* ---------- applying ---------- */
/* in light mode the accents are drawn deeper so text on them and in them keeps its contrast (StellarHub's SH.tone) */
const TONED = { '#FF7A66': '#BE3F2F', '#9ED6FF': '#0E71A7' };
const tone = hex => TONED[hex.toUpperCase()] || (() => { const n = parseInt(hex.slice(1), 16), k = .58; const c = [n >> 16, (n >> 8) & 255, n & 255].map(v => Math.round(v * k)); return `#${c.map(v => v.toString(16).padStart(2, '0')).join('')}`; })();
const sysLight = matchMedia('(prefers-color-scheme: light)');
const modeNow = () => S.mode === 'system' ? (sysLight.matches ? 'light' : 'dark') : S.mode;
sysLight.addEventListener('change', () => { if (S.mode === 'system') apply(); });
function apply() {
  const r = R.ROOT, light = modeNow() === 'light';
  const look = `${light}|${S.accent}`;
  if (r.dataset.mode !== (light ? 'light' : 'dark')) r.dataset.mode = light ? 'light' : 'dark';
  if (apply.look !== look) { apply.look = look; if (R.skyLook) requestAnimationFrame(R.skyLook); }
  r.style.setProperty('--accent', light ? tone(S.accent) : S.accent); r.style.setProperty('--accent2', light ? tone(S.accent2) : S.accent2);
  r.style.setProperty('--brand', S.accent); r.style.setProperty('--brand2', S.accent2);
  r.style.setProperty('--f', S.motion === 'calm' ? '.55' : '1');
  r.dataset.corners = S.corners; r.dataset.density = S.density;
  r.dataset.int = S.motion === 'calm' ? 'min' : 'max';
  if (R.sky) { R.sky.stars = S.stars; R.sky.shooting = S.shooting && S.motion !== 'calm'; R.sky.twinkle = S.motion !== 'calm'; R.sky.parallax = S.motion !== 'calm'; }
  R.sound.volume();
}
R.applySettings = apply;
apply();
function set(k, v) { S[k] = v; R.saveSettings(); apply(); if (R.onSetting) R.onSetting(k, v); }

/* ---------- the sheet ---------- */
const SECTIONS = [['general', 'General', 'gear'], ['look', 'Apariencia', 'sparkle'], ['reader', 'Lector', 'doc'], ['data', 'Datos', 'db'], ['about', 'Acerca de', 'shield']];
R.ICONS.gear = '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>';
R.ICONS.sparkle = '<path d="M12 3.5 13.8 10.2 20.5 12 13.8 13.8 12 20.5 10.2 13.8 3.5 12 10.2 10.2z"/>';
const O = document.createElement('div');
O.className = 'overlay'; O.id = 'setO';
O.innerHTML = '<div class="scrim"></div><div class="sheet" role="dialog" aria-label="Ajustes"><nav id="setNav"><h2>Ajustes</h2><i class="ind"></i></nav><div class="body" id="setBody"></div><button class="iconbtn x" data-set="close" aria-label="Cerrar">' + ic('x') + '</button></div>';
document.body.appendChild(O);
const sheet = $('.sheet', O), nav = $('#setNav'), body = $('#setBody');
nav.insertAdjacentHTML('beforeend', SECTIONS.map(([id, t, i]) => `<button data-sec="${id}">${ic(i)}<span>${t}</span></button>`).join('') + `<span class="ver">StellarReader ${R.VERSION}</span>`);
let open = false, sec = 'general';

const tog = (k, on) => `<button class="toggle${on ? ' on' : ''}" role="switch" aria-checked="${!!on}" data-tog="${k}"><i></i></button>`;
const seg = (k, opts, v) => `<div class="seg" data-seg="${k}"><i class="ind"></i>${opts.map(([val, t]) => `<button data-v="${val}" class="${String(v) === String(val) ? 'on' : ''}">${t}</button>`).join('')}</div>`;
const row = (label, sub, ctl) => `<div class="set inline"><div class="lbl"><div>${label}${sub ? `<span>${sub}</span>` : ''}</div></div>${ctl}</div>`;
const block = (label, sub, ctl) => `<div class="set"><div class="lbl"><div>${label}${sub ? `<span>${sub}</span>` : ''}</div></div>${ctl}</div>`;
function page(id) {
  const rd = R.reader ? R.reader.get() : { paper: 'paper', paged: false, out: false };
  if (id === 'general') return `<div class="sec"><h3>General</h3><p>Cómo suena y cómo abre StellarReader.</p>
    ${row('Sonidos', 'Los de StellarHub: un clic, el paso entre vistas, los avisos.', tog('sounds', S.sounds))}
    ${block('Volumen', '', `<input class="rng" type="range" min="0" max="1" step=".05" value="${S.volume}" data-rng="volume" style="--p:${S.volume * 100}%">`)}
    ${row('Abrir con StellarReader', 'Un archivo abierto desde el sistema se abre en modo enfoque: solo la hoja.', `<span class="chip ok">${ic('check')}Siempre</span>`)}</div>`;
  if (id === 'look') return `<div class="sec"><h3>Apariencia</h3><p>Los mismos colores y formas que StellarHub.</p>
    ${block('Modo', '«Como el sistema» sigue el modo claro u oscuro del sistema.', seg('mode', [['dark', 'Oscuro'], ['light', 'Claro'], ['system', 'Como el sistema']], S.mode))}
    ${block('Colores', '', `<div class="sw-row">${ACCENTS.map(([a, b, n]) => `<button class="swatch${S.accent === a && S.accent2 === b ? ' on' : ''}" style="--s:${a};--s2:${b}" data-acc="${a}|${b}" aria-label="${n}" title="${n}"></button>`).join('')}</div>`)}
    ${row('Estrellas', 'El cielo detrás de todo.', tog('stars', S.stars))}
    ${row('Estrellas fugaces', 'De vez en cuando, cruzando el cielo.', tog('shooting', S.shooting))}
    ${block('Movimiento', '«Tranquilo» acorta las animaciones y detiene lo que se mueve solo para adornar.', seg('motion', [['full', 'Completo'], ['calm', 'Tranquilo']], S.motion))}
    ${block('Esquinas', '', seg('corners', [['soft', 'Muy redondas'], ['mid', 'Redondas'], ['sharp', 'Rectas']], S.corners))}
    ${block('Densidad', '', seg('density', [['comfortable', 'Cómoda'], ['compact', 'Compacta']], S.density))}</div>`;
  if (id === 'reader') return `<div class="sec"><h3>Lector</h3><p>Cómo se abre un documento.</p>
    ${block('Hoja', 'También se cambia en la barra de la hoja.', seg('paper', [['night', R.ROOT.dataset.mode === 'light' ? 'Clara' : 'Noche'], ['paper', 'Papel'], ['sepia', 'Sepia']], rd.paper))}
    ${block('Markdown', 'Una hoja que no se acaba, o páginas A4 numeradas.', seg('paged', [['false', 'Hoja continua'], ['true', 'Páginas A4']], rd.paged))}
    ${row('Índice al lado de la hoja', 'Las secciones del documento, siguiendo tu lectura.', tog('out', rd.out))}</div>`;
  if (id === 'data') return `<div class="sec"><h3>Datos</h3><p>StellarReader no tiene cuenta ni envía nada. Esto es todo lo que guarda en tu equipo.</p>
    ${row('Archivos recientes', 'La lista del panel izquierdo (rutas y nombres).', '<button class="btn sm sec" data-set="recent">Vaciar</button>')}
    ${row('Ajustes', 'Vuelve a los ajustes de fábrica.', '<button class="btn sm sec" data-set="reset">Restablecer</button>')}
    <p class="set-note">Las imágenes de internet en un documento no se cargan: así ningún archivo hace que StellarReader se conecte.</p></div>`;
  return `<div class="sec"><div class="about-h"><svg viewBox="0 0 24 24" fill="none"><path d="M1.8 12.6A10.2 3 0 0 1 22.2 12.6" transform="rotate(-20 12 12.6)" style="stroke:var(--brand2)" stroke-opacity=".55" stroke-width="1.6"/><circle cx="12" cy="12.6" r="5.2" style="fill:var(--brand)"/><path d="M22.2 12.6A10.2 3 0 0 1 1.8 12.6" transform="rotate(-20 12 12.6)" style="stroke:var(--brand2)" stroke-width="1.6"/><circle cx="19.6" cy="4.4" r="1.5" style="fill:var(--brand2)"/></svg>
    <div><h3>StellarReader</h3><p>Versión ${R.VERSION} · ${R.native ? 'app de escritorio' : 'vista previa'}</p></div></div>
    <p>Un lector y editor muy ligero para tus archivos, de la familia Stellar: notas, código, datos, PDF, Word, libros, correos, comprimidos, bases de datos, registros, fuentes, imágenes y modelos 3D, sin conexión. Hecho por Esteban Arosemena y Claude, con Rust y Tauri.</p>
    <div class="keys">${[['Ctrl K', 'Buscar archivos, módulos y acciones'], ['Ctrl O', 'Abrir un archivo'], ['Ctrl N', 'Nuevo documento'], ['Ctrl E', 'Leer o editar'], ['Ctrl S', 'Guardar'], ['Ctrl F', 'Buscar en el documento'], ['Ctrl P', 'Imprimir o guardar como PDF'], ['Ctrl + / Ctrl −', 'Acercar y alejar la hoja'], ['← / →', 'La imagen anterior o la siguiente'], ['Alt ← / Alt →', 'Atrás y adelante en el explorador'], ['Ctrl ,', 'Ajustes']].map(([k, t]) => `<div><kbd>${k}</kbd><span>${t}</span></div>`).join('')}</div>
    <p class="set-note">Software libre (GPL-3.0). Iconos de archivo: Material Icon Theme (MIT). Fuentes Unbounded y Onest (OFL). Sonidos Orbital de StellarHub.</p></div>`;
}
function placeNav(instant) {
  const on = $(`button[data-sec="${sec}"]`, nav), ind = $('.ind', nav); if (!on || !ind) return;
  if (instant) ind.style.transition = 'none';
  ind.style.transform = `translateY(${on.offsetTop}px)`; ind.style.height = `${on.offsetHeight}px`;
  if (instant) { void ind.offsetWidth; ind.style.transition = ''; }
}
function placeSegs() {
  $$('.seg', body).forEach(s => { const ind = $('.ind', s), on = $('button.on', s); if (!ind || !on) return; ind.style.transition = 'none'; ind.style.width = `${on.offsetWidth}px`; ind.style.transform = `translateX(${on.offsetLeft - 3}px)`; void ind.offsetWidth; ind.style.transition = ''; });
}
function show(id, quiet) {
  sec = id;
  $$('button[data-sec]', nav).forEach(b => b.classList.toggle('on', b.dataset.sec === id));
  body.innerHTML = page(id); placeNav(quiet); requestAnimationFrame(placeSegs);
  if (!quiet) { sound('tab_switch'); assemble(body, 0, 30, '.sec > *'); }
}
R.openSettings = (id = sec) => {
  if (open) return show(id); open = true;
  O.classList.add('on'); show(id, true); sound('panel_open');
  anim($('.scrim', O), [{ opacity: 0 }, { opacity: 1 }], { d: 240 });
  anim(sheet, [{ opacity: 0, transform: 'translate3d(36px,0,0) scale(.985)' }, { opacity: 1, transform: 'none' }], { d: 560, e: EASE.spring });
  assemble(body, 100, 30, '.sec > *');
  requestAnimationFrame(() => placeNav(true));
};
function close() {
  if (!open) return; open = false; sound('panel_close');
  anim($('.scrim', O), [{ opacity: 1 }, { opacity: 0 }], { d: 200 });
  anim(sheet, [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translate3d(28px,0,0) scale(.99)' }], { d: 240, e: EASE.io })
    .finished.then(() => { if (!open) O.classList.remove('on'); }, () => {});
}
R.closeSettings = close;
R.settingsOpen = () => open;
$('.scrim', O).addEventListener('click', close);
nav.addEventListener('click', e => { const b = e.target.closest('button[data-sec]'); if (b && b.dataset.sec !== sec) show(b.dataset.sec); });
O.addEventListener('click', e => {
  const t = e.target.closest('[data-tog],[data-seg] button,[data-acc],[data-set]'); if (!t) return;
  if (t.dataset.set === 'close') return close();
  if (t.dataset.tog) {
    const k = t.dataset.tog, on = !t.classList.contains('on');
    t.classList.toggle('on', on); t.setAttribute('aria-checked', on);
    if (k === 'out') R.reader && R.reader.set('out', on); else set(k, on);
    sound(on ? 'toggle_on' : 'toggle_off');
    return;
  }
  if (t.dataset.acc) {
    const [a, b] = t.dataset.acc.split('|'); set('accent', a); set('accent2', b);
    $$('[data-acc]', O).forEach(s => s.classList.toggle('on', s === t)); sound('tab_switch'); return;
  }
  if (t.dataset.set === 'recent') { R.save('sr.recent', []); if (R.onSetting) R.onSetting('recent'); toast('Recientes vaciados', { sound: 'delete' }); return; }
  if (t.dataset.set === 'reset') {
    Object.assign(S, DEF); R.saveSettings(); apply(); if (R.onSetting) R.onSetting('reset');
    ['sr.sheet', 'sr.paged', 'sr.out2', 'sr.zoom', 'sr.exView', 'sr.sort', 'sr.sidew', 'sr.sideOff'].forEach(k => { try { localStorage.removeItem(k); } catch {} });
    if (R.reader) R.reader.reset();
    show(sec, true); toast('Ajustes restablecidos', { sound: 'undo' }); return;
  }
  const sg = t.closest('[data-seg]'); if (!sg || t.classList.contains('on')) return;
  const k = sg.dataset.seg, v = t.dataset.v;
  $$('button', sg).forEach(b => b.classList.toggle('on', b === t));
  const ind = $('.ind', sg); ind.style.width = `${t.offsetWidth}px`; ind.style.transform = `translateX(${t.offsetLeft - 3}px)`;
  sound('tab_switch');
  if (k === 'paper' || k === 'paged') R.reader && R.reader.set(k, k === 'paged' ? v === 'true' : v);
  else set(k, v);
  /* corners and density change the sizes the indicators were measured with */
  if (k === 'corners' || k === 'density') requestAnimationFrame(() => { placeSegs(); placeNav(true); });
});
O.addEventListener('input', e => {
  const r = e.target.closest('[data-rng]'); if (!r) return;
  r.style.setProperty('--p', `${r.value * 100}%`);
  set('volume', +r.value);
});
O.addEventListener('change', e => { if (e.target.closest('[data-rng]')) sound('toggle_on'); });
})();
