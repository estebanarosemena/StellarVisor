/* StellarVisor · archives, pictures, sound, 3D and shortcuts: what their viewers share with the rest of the app. The
   glyphs of the new store icons (MIDI, torrents), the file icons the theme lacks, and the store's screenshots drawn in
   HTML (as js/mocks.js does for the others). The viewers are in their own files: js/archive.js (7z, RAR, TAR and the
   other archives, in the Archives viewer), js/raster.js (TIFF, Photoshop, TGA and other pictures, in Images),
   js/mesh.js (glTF, PLY and OFF, in 3D models), js/audiokit.js (playlists and AIFF, in Music), js/midi.js (MIDI),
   js/shortcut.js (shortcuts) and js/torrent.js (torrents). Their strings are in i18n/<lang>/kinds.json. */
'use strict';
(() => {
const R = window.R = window.R || {};
const t = (s, v) => R.t(s, v);
const esc = s => R.esc(s);

/* ---------- the store's glyphs (24 × 24, drawn with the stroke of the others) ---------- */
Object.assign(R.ICONS, {
  piano: '<rect x="3.5" y="5.5" width="17" height="13" rx="2"/><path d="M8 5.5v13M12 5.5v13M16 5.5v13"/><path d="M6.6 5.5v7h2.8v-7M14.6 5.5v7h2.8v-7" fill="currentColor"/>',
  magnet: '<path d="M5.5 4.5h4v7.5a2.5 2.5 0 0 0 5 0V4.5h4V12a6.5 6.5 0 0 1-13 0z"/><path d="M5.5 8.5h4M14.5 8.5h4"/>',
});

/* ---------- file icons the theme has no entry for (its own ones stay) ---------- */
{
  const FI = R.FILE_ICONS && R.FILE_ICONS.ext;
  if (FI) for (const [e, id] of Object.entries({ lnk: 'sv-shortcut', website: 'url', webloc: 'url', desktop: 'sv-shortcut', torrent: 'sv-torrent', midi: 'audio', rmi: 'audio', kar: 'audio', aifc: 'audio', pls: 'audio', xspf: 'audio', wpl: 'audio',
    pcx: 'image', pam: 'image', hdr: 'image', qoi: 'image', psb: 'adobe-photoshop', off: '3d', tbz2: 'zip', tbz: 'zip', txz: 'zip', cpio: 'zip', xar: 'zip', lzh: 'zip', lha: 'zip', xpi: 'zip' })) if (!FI[e]) FI[e] = id;
}

/* ---------- the store's screenshots ---------- */
const roll = () => { let s = ''; const notes = [[4, 60, 10], [16, 64, 10], [28, 67, 10], [40, 72, 18], [60, 71, 8], [70, 67, 8], [80, 69, 16]]; for (const [x, p, w] of notes) s += `<i class="c0" style="left:${x}%;top:${(76 - p) * 5}%;width:${w}%"></i>`; for (let k = 0; k < 8; k++) s += `<i class="c1" style="left:${k * 12 + 2}%;top:${k % 2 ? 78 : 86}%;width:9%"></i>`; return s; };
Object.assign(R.MOCK || (R.MOCK = {}), {
  midiRoll: () => `<div class="mk-tools"><span class="pill on">${esc(t('Play'))}</span><span class="pill">0:12 / 0:48</span><span class="pill">${esc(t('{n} BPM', { n: 120 }))}</span></div><div class="mk-roll">${roll()}<b style="left:38%"></b></div>`,
  lnk: () => `<div class="mk-exe"><i class="mk-exe-ic">${R.ic('link')}</i><span><b>StellarVisor.lnk</b><small>${esc(t('Windows shortcut'))}</small></span></div><div class="mk-facts">${[[t('Target'), 'C:\\Program Files\\StellarVisor\\stellarvisor.exe'], [t('Arguments'), '--focus "Welcome.md"'], [t('Run'), t('Maximized')], [t('Shortcut key'), 'Ctrl + Alt + S']].map(([k, v]) => `<p><small>${esc(k)}</small><span>${esc(v)}</span></p>`).join('')}</div>`,
  torrent: () => `<div class="mk-exe"><i class="mk-exe-ic">${R.ic('magnet')}</i><span><b>Harbor timelapse</b><small>${esc(t('{n} files', { n: 5 }))} · 900 MB</small></span></div><div class="mk-facts">${[['Harbor timelapse 4K.mp4', '700 MB'], ['Harbor timelapse 1080p.mp4', '200 MB'], ['Subtitles/English.srt', '4 KB'], [t('Trackers'), '2']].map(([k, v]) => `<p><small>${esc(k)}</small><span>${esc(v)}</span></p>`).join('')}</div>`,
});
})();
