/* StellarVisor · the bridge to the engine (src-tauri/src/main.rs). R.native is null in a plain browser (the
   preview, with its sample disk); in the app it reads the real disk, saves, searches, and runs the window. */
'use strict';
(() => {
const T = window.__TAURI__;
if (!T || !T.core) { R.native = null; return; }
const invoke = T.core.invoke;
const W = T.window && T.window.getCurrentWindow ? T.window.getCurrentWindow() : null;
const WV = T.webviewWindow && T.webviewWindow.getCurrentWebviewWindow ? T.webviewWindow.getCurrentWebviewWindow() : null;
const FILTERS = [
  { name: R.t('Everything StellarVisor opens'), extensions: ['md', 'markdown', 'mdown', 'mkd', 'txt', 'json', 'yaml', 'yml', 'toml', 'xml', 'csv', 'tsv', 'png', 'jpg', 'jpeg', 'webp', 'gif', 'svg', 'avif', 'bmp', 'ico', 'pdf', 'docx', 'zip', 'jsonc', 'epub', 'mobi', 'azw3', 'azw', 'fb2', 'fbz', 'cbz', 'cbr', 'cb7', 'cbt', 'ttf', 'otf', 'woff', 'woff2', 'ttc', 'eml', 'stl', 'obj', 'sqlite', 'sqlite3', 'db', 'db3',
    'rs', 'py', 'js', 'ts', 'c', 'cpp', 'h', 'cs', 'java', 'go', 'html', 'css', 'sql', 'sh', 'ps1', 'lua', 'php', 'kt', 'swift', 'rb', 'log', 'ini', 'cfg', 'conf', 'mmd', 'mermaid', 'srt', 'vtt', 'ass', 'ssa', 'sbv', 'lrc', 'ics', 'ical', 'icalendar', 'vcf', 'vcard',
    'mp3', 'm4a', 'aac', 'wav', 'flac', 'ogg', 'oga', 'opus', 'weba', 'mp4', 'm4v', 'mov', 'webm', 'mkv', 'ogv'] },
  { name: R.t('All files'), extensions: ['*'] },
];
/* every extension a built-in viewer opens (js/data.js, loaded after this file): the list above had fallen behind
   (.tsx, .mjs, .htm, .bat, .env... opened but were hidden by the dialog's first filter) */
const filters = () => {
  if (!R.MODS || !R.kindFor) return FILTERS;
  const ext = [...new Set(R.MODS.flatMap(m => m.ext || []))].filter(e => /^[a-z0-9]+$/i.test(e) && R.kindFor(`x.${e}`));
  return ext.length ? [{ name: FILTERS[0].name, extensions: [...new Set([...FILTERS[0].extensions, ...ext])] }, FILTERS[1]] : FILTERS;
};
/* WebView2 (Windows) serves a custom scheme as http://<scheme>.localhost; WebKit as <scheme>://localhost */
const MEDIA_BASE = /Windows/.test(navigator.userAgent) ? 'http://media.localhost' : 'media://localhost';
/* the media scheme's token for this run (media.rs): only URLs made here name files */
let mediaTok = '';
const mediaReady = invoke('media_token').then(t => { mediaTok = String(t || ''); }).catch(() => {});
let winFitted = false;  /* the window is shaped like a picture opened from Windows (win.fitTo) */
R.native = {
  places: () => invoke('places'),
  list: path => invoke('list_dir', { path }),
  stat: path => invoke('stat', { path }),
  read: path => invoke('read_text', { path }),
  bytes: path => invoke('read_bytes', { path }),
  /* music and films are never read whole: a URL of the engine's media scheme (src-tauri/src/media.rs) that <audio>,
     <video> and fetch() read by ranges. Absolute paths of audio, video, subtitle, lyrics and picture files only; it
     answers the app's pages with CORS, so a <video crossorigin="anonymous"> can be drawn on a canvas */
  mediaUrl: path => `${MEDIA_BASE}/${mediaTok}/${encodeURIComponent(path)}`,
  mediaReady,
  write: (path, text, bom = false, crlf = false) => invoke('write_text', { path, text, bom, crlf }),
  /* bytes go as the raw body (no JSON array of numbers); the path as an ASCII header */
  writeBytes: (path, bytes, replace = false) => invoke('write_bytes', bytes, { headers: { 'x-path': encodeURIComponent(path), 'x-replace': replace ? '1' : '0' } }),
  /* the save and folder dialogs run in the engine, which then lets StellarVisor write there (and nowhere else new) */
  pickFolder: title => invoke('pick_folder', { title }),
  search: (root, query, limit = 200) => invoke('search', { root, query, limit }),
  reveal: path => invoke('reveal', { path }),
  /* Community viewers (src-tauri/src/community.rs): the installed ones, writing one's checked files, removing one */
  community: { list: () => invoke('community_list'), install: (id, files) => invoke('community_install', { id, files }), remove: id => invoke('community_remove', { id }) },
  startup: () => invoke('startup_file'),
  /* o: { title, filters } for another kind of file (Settings > Data > Import asks for a .json) */
  openDialog: (o = {}) => invoke('plugin:dialog|open', { options: { multiple: false, directory: false, filters: o.filters || filters(), title: o.title || R.t('Open with StellarVisor') } }),
  saveDialog: (name, filters) => invoke('pick_save', { name, title: R.t('Save as'), filters: filters || [{ name: 'Markdown', extensions: ['md'] }, { name: R.t('Text'), extensions: ['txt'] }] }),
  openUrl: url => invoke('plugin:opener|open_url', { url }),
  win: {
    min: () => W && W.minimize(),
    max: () => W && W.toggleMaximize(),
    close: () => W && W.close(),
    show: () => W && W.show().then(() => W.setFocus()).catch(() => {}),
    title: t => W && W.setTitle(t).catch(() => {}),
    /* the window opens the size and in the place you left the last one (on a screen that is still there), maximized if
       it was; every change is kept (in logical pixels, so a screen with another scale keeps the same size) */
    restore: async () => {
      if (!W || (R.settings && R.settings.keepWindow === false)) return;
      let st = null; try { st = JSON.parse(localStorage.getItem('sr.win') || 'null'); } catch { st = null; }
      if (!st || !(st.w > 300) || !(st.h > 200)) return;
      const D = T.dpi || T.window || {};
      try { if (D.LogicalSize) await W.setSize(new D.LogicalSize(Math.round(st.w), Math.round(st.h))); } catch { /* the default size */ }
      try {
        if (D.PhysicalPosition && st.x != null && T.window.availableMonitors) {
          const mons = await T.window.availableMonitors();
          const on = mons.some(m => st.x + 80 > m.position.x && st.x < m.position.x + m.size.width - 80 && st.y + 20 > m.position.y && st.y < m.position.y + m.size.height - 60);
          if (on) await W.setPosition(new D.PhysicalPosition(Math.round(st.x), Math.round(st.y)));
        }
      } catch { /* centred */ }
      if (st.max) { try { await W.maximize(); } catch { /* not maximized */ } }
    },
    /* the screen the window is on: its work area in logical pixels, and its scale */
    screen: async () => {
      try {
        const m = await T.window.currentMonitor(); if (!m) return null;
        const f = m.scaleFactor || 1, a = m.workArea || { size: { width: m.size.width, height: m.size.height - 48 * f } };
        return { f, w: a.size.width / f, h: a.size.height / f };
      } catch { return null; }
    },
    /* a picture opened from Windows: the window takes its shape (w x h logical), centred. Its own size is not kept
       (sr.win stays the app's), and unfit() gives it back when you go to the full app */
    fitTo: async (w, h) => {
      if (!W) return;
      const D = T.dpi || T.window || {};
      try {
        if (await W.isMaximized()) await W.unmaximize();
        winFitted = true;
        if (W.setMinSize && D.LogicalSize) await W.setMinSize(new D.LogicalSize(560, 380));
        await W.setSize(new D.LogicalSize(w, h));
        if (W.center) await W.center();
      } catch { /* the window stays as it is */ }
    },
    unfit: async () => {
      if (!W || !winFitted) return;
      winFitted = false;
      const D = T.dpi || T.window || {};
      const main = W.label === 'main';
      try {
        if (W.setMinSize && D.LogicalSize) await W.setMinSize(new D.LogicalSize(main ? 1100 : 720, main ? 700 : 560));
        let st = null; try { st = JSON.parse(localStorage.getItem('sr.win') || 'null'); } catch { st = null; }
        const w = st && st.w > 300 ? st.w : main ? 1320 : 1180, h = st && st.h > 200 ? st.h : main ? 840 : 860;
        await W.setSize(new D.LogicalSize(Math.round(w), Math.round(h)));
        if (st && st.max) await W.maximize(); else if (W.center) await W.center();
      } catch { /* the window stays as it is */ }
    },
    keep: () => {
      if (!W || !W.onResized) return;
      let t = 0;
      const save = () => { clearTimeout(t); t = setTimeout(async () => {
        if (winFitted) return;  /* shaped like a picture: not the size the app keeps */
        try {
          const [max, min] = await Promise.all([W.isMaximized(), W.isMinimized ? W.isMinimized() : false]); if (min) return;
          let st = {}; try { st = JSON.parse(localStorage.getItem('sr.win') || '{}') || {}; } catch { st = {}; }
          st.max = max;
          if (!max) { const [pos, size, f] = await Promise.all([W.outerPosition(), W.innerSize(), W.scaleFactor()]); Object.assign(st, { x: pos.x, y: pos.y, w: size.width / f, h: size.height / f }); }
          localStorage.setItem('sr.win', JSON.stringify(st));
        } catch { /* kept next time */ }
      }, 350); };
      W.onResized(save); W.onMoved(save);
    },
    /* a document with changes asks before the window closes (the X, Alt F4, the taskbar) */
    /* ...and when it does close, the closing sound plays (the app waits for it to end before it exits: sound.rs) */
    guard: ask => W && W.onCloseRequested && W.onCloseRequested(e => {
      e.preventDefault(); if (ask()) return;
      /* the main window closing ends the app (the exit sound); a document's own window only closes */
      R.sound(W.label === 'main' ? 'app_exit' : 'panel_close'); setTimeout(() => W.destroy().catch(() => {}), 90);  /* the sound reaches the app before the window goes */
    }),
  },
  /* files dragged from the system onto the window: enter, leave, drop (with their paths) */
  onDrop: (enter, leave, drop) => {
    if (!WV || !WV.onDragDropEvent) return;
    WV.onDragDropEvent(e => {
      const p = e.payload || {};
      if (p.type === 'enter' || p.type === 'over') enter(); else if (p.type === 'leave') leave(); else if (p.type === 'drop') drop(p.paths || []);
    });
  },
};
/* the window can be dragged by its top bar (and in focus mode by the strip along the top) */
document.querySelectorAll('.top, #fdrag').forEach(el => el.setAttribute('data-tauri-drag-region', ''));
})();
