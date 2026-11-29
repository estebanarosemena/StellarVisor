/* StellarReader · the bridge to the engine (src-tauri/src/main.rs). R.native is null in a plain browser (the
   preview, with its sample disk); in the app it reads the real disk, saves, searches, and runs the window. */
'use strict';
(() => {
const T = window.__TAURI__;
if (!T || !T.core) { R.native = null; return; }
const invoke = T.core.invoke;
const W = T.window && T.window.getCurrentWindow ? T.window.getCurrentWindow() : null;
const WV = T.webviewWindow && T.webviewWindow.getCurrentWebviewWindow ? T.webviewWindow.getCurrentWebviewWindow() : null;
const FILTERS = [
  { name: 'Todo lo que abre StellarReader', extensions: ['md', 'markdown', 'mdown', 'mkd', 'txt', 'json', 'yaml', 'yml', 'toml', 'xml', 'csv', 'tsv', 'png', 'jpg', 'jpeg', 'webp', 'gif', 'svg', 'avif', 'bmp', 'ico', 'pdf', 'docx', 'zip', 'jsonc', 'epub', 'ttf', 'otf', 'woff', 'woff2', 'ttc', 'eml', 'stl', 'obj', 'sqlite', 'sqlite3', 'db', 'db3',
    'rs', 'py', 'js', 'ts', 'c', 'cpp', 'h', 'cs', 'java', 'go', 'html', 'css', 'sql', 'sh', 'ps1', 'lua', 'php', 'kt', 'swift', 'rb', 'log', 'ini', 'cfg', 'conf'] },
  { name: 'Todos los archivos', extensions: ['*'] },
];
R.native = {
  places: () => invoke('places'),
  list: path => invoke('list_dir', { path }),
  stat: path => invoke('stat', { path }),
  read: path => invoke('read_text', { path }),
  bytes: path => invoke('read_bytes', { path }),
  write: (path, text, bom = false, crlf = false) => invoke('write_text', { path, text, bom, crlf }),
  /* bytes go as the raw body (no JSON array of numbers); the path as an ASCII header */
  writeBytes: (path, bytes, replace = false) => invoke('write_bytes', bytes, { headers: { 'x-path': encodeURIComponent(path), 'x-replace': replace ? '1' : '0' } }),
  pickFolder: title => invoke('plugin:dialog|open', { options: { directory: true, multiple: false, title } }),
  search: (root, query, limit = 200) => invoke('search', { root, query, limit }),
  reveal: path => invoke('reveal', { path }),
  startup: () => invoke('startup_file'),
  openDialog: () => invoke('plugin:dialog|open', { options: { multiple: false, directory: false, filters: FILTERS, title: 'Abrir con StellarReader' } }),
  saveDialog: (name, filters) => invoke('plugin:dialog|save', { options: { defaultPath: name, title: 'Guardar como', filters: filters || [{ name: 'Markdown', extensions: ['md'] }, { name: 'Texto', extensions: ['txt'] }] } }),
  openUrl: url => invoke('plugin:opener|open_url', { url }),
  win: {
    min: () => W && W.minimize(),
    max: () => W && W.toggleMaximize(),
    close: () => W && W.close(),
    show: () => W && W.show().then(() => W.setFocus()).catch(() => {}),
    title: t => W && W.setTitle(t).catch(() => {}),
    /* a document with changes asks before the window closes (the X, Alt F4, the taskbar) */
    guard: ask => W && W.onCloseRequested && W.onCloseRequested(e => { if (ask()) e.preventDefault(); }),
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
