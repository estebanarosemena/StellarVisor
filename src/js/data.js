/* StellarReader · preview data: the module catalog, the Code module's languages, a sample disk and sample documents.
   In the app the catalog is a signed JSON on GitHub Releases and the disk is read by Rust. */
'use strict';
(() => {
/* tones: the Stellar accents and states only (no purple) */
R.TONE = {
  coral: 'var(--accent)', ice: 'var(--accent2)', mint: 'var(--ok)', amber: 'var(--warn)', rose: 'var(--bad)',
  steel: 'color-mix(in oklab,var(--accent2) 45%,var(--mute))', sun: 'color-mix(in oklab,var(--accent) 50%,var(--warn))',
};
R.CATS = [
  { id: 'all', t: 'Todos' }, { id: 'docs', t: 'Documentos' }, { id: 'media', t: 'Imágenes y medios' },
  { id: 'data', t: 'Datos' }, { id: 'code', t: 'Código' }, { id: 'mine', t: 'Instalados' },
];
R.MODS = [
  { id: 'md', name: 'Markdown', ic: 'md', tone: 'ice', cat: 'docs', size: .6, ver: '1.0.0', builtin: true, ext: ['md', 'markdown', 'mdown', 'mkd'], kind: 'Documento Markdown',
    blurb: 'Tus notas en una hoja de verdad.',
    long: 'Abre cualquier archivo .md en una hoja: continua o por páginas A4, en Noche, Papel o Sepia, con títulos, tablas, código con colores y listas de tareas. Empieza en modo lectura; pulsa Editar (Ctrl E) cuando quieras cambiar algo y guarda con Ctrl S.',
    feats: ['Hoja continua o páginas A4', 'Noche, Papel o Sepia', 'Edición con un clic (Ctrl E)', 'Tareas que se marcan desde la vista', 'Índice que sigue tu lectura', 'Guarda sin romper el archivo'] },
  { id: 'pdf', name: 'PDF', ic: 'pdf', tone: 'coral', cat: 'docs', size: .1, ver: '1.3.0', builtin: true, ext: ['pdf'], kind: 'Documento PDF', hot: 'Nuevo',
    blurb: 'Lee cualquier PDF al instante.',
    long: 'Abre PDF al instante con el visor que ya trae el sistema, sin descargar nada: páginas, zoom, buscar, girar e imprimir, incluso con cientos de páginas. Subrayar, firmar y unir PDF llegarán en una próxima versión.',
    feats: ['Abre al instante, sin programas extra', 'Zoom, buscar y girar páginas', 'Imprimir o guardar una copia', 'Subrayar y firmar, más adelante'] },
  { id: 'doc', short: 'Word', name: 'Documentos', ic: 'doc', tone: 'steel', cat: 'docs', size: .1, ver: '1.4.0', builtin: true, ext: ['docx', 'doc', 'odt', 'rtf'], later: 'Word antiguo, .odt y .rtf', kind: 'Documento de Word', hot: 'Nuevo',
    blurb: 'Word sin Word: léelo y edita lo básico.',
    long: 'Lee documentos de Word (.docx) en páginas A4, con sus títulos, listas, tablas, imágenes, enlaces y formato, y un índice que sigue tu lectura. Edítalos sobre la misma hoja con lo básico de Word: negrita, cursiva, subrayado, fuente, tamaño, color, estilos, alineación, listas y márgenes; al guardar se crea una copia .docx y el original no se toca. También puedes empezar uno nuevo. Abrir .doc, .odt y .rtf llegará en una próxima versión.',
    feats: ['Páginas A4, en Noche, Papel o Sepia', 'Edita: fuente, tamaño, color, estilos, márgenes', 'Guarda una copia .docx, el original intacto', 'Documentos nuevos desde cero'] },
  { id: 'img', name: 'Imágenes', ic: 'img', tone: 'mint', cat: 'media', size: .2, ver: '1.0.0', builtin: true, ext: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'svg', 'avif', 'bmp', 'ico'], kind: 'Imagen',
    blurb: 'Visor instantáneo, con las flechas.',
    long: 'Abre fotos al instante y pasa de una a otra de la misma carpeta con las flechas. Ajusta cada una a la ventana o mírala a tamaño real, con sus medidas y su peso.',
    feats: ['PNG, JPG, WebP, AVIF, GIF y SVG', 'Ajustar a la ventana o tamaño real', 'La anterior y la siguiente con las flechas', 'Medidas y peso de cada imagen'] },
  { id: 'sheet', name: 'Tablas', ic: 'sheet', tone: 'sun', cat: 'data', size: .2, ver: '1.0.0', builtin: true, ext: ['csv', 'tsv', 'xlsx', 'xls', 'ods'], later: 'Excel y LibreOffice', kind: 'Tabla',
    blurb: 'CSV y TSV como una tabla de verdad.',
    long: 'Abre CSV y TSV como una tabla con la cabecera fija; ordena por cualquier columna y edita el texto si hace falta. Excel y LibreOffice (.xlsx, .xls, .ods) llegarán en una próxima versión.',
    feats: ['Cabecera fija al desplazarte', 'Ordena por cualquier columna', 'Coma, punto y coma o tabulador', 'Edita el texto y guarda'] },
  { id: 'json', short: 'JSON', name: 'JSON y datos', ic: 'json', tone: 'amber', cat: 'data', size: .2, ver: '1.0.0', builtin: true, ext: ['json', 'jsonc', 'yaml', 'yml', 'toml', 'xml'], kind: 'Datos',
    blurb: 'JSON como un árbol que se pliega.',
    long: 'Muestra un JSON como un árbol que se pliega, con cada tipo en su color, y avisa si no es válido y dónde. YAML, TOML y XML se abren con sus colores. Edita el texto y guarda cuando quieras.',
    feats: ['JSON como árbol plegable', 'Avisa si el JSON no es válido', 'YAML, TOML y XML con colores', 'Edita y guarda'] },
  { id: 'code', short: 'Código', name: 'Código y texto', ic: 'code', tone: 'coral', cat: 'code', size: .3, ver: '1.0.0', builtin: true, langs: true, kind: 'Código o texto',
    ext: ['rs', 'py', 'js', 'mjs', 'cjs', 'jsx', 'ts', 'tsx', 'c', 'cpp', 'cc', 'h', 'hpp', 'cs', 'java', 'go', 'html', 'htm', 'css', 'scss', 'sql', 'sh', 'bash', 'zsh', 'ps1', 'bat', 'cmd',
      'lua', 'php', 'kt', 'kts', 'swift', 'rb', 'txt', 'ini', 'cfg', 'conf', 'env', 'gitignore'],
    blurb: 'Código y texto, con colores y líneas.',
    long: 'Abre código y texto con los colores de su lenguaje y los números de línea: 16 lenguajes, además de texto plano, registros y configuración. Pasa a editar con un clic y guarda con Ctrl S.',
    feats: ['16 lenguajes con sus colores', 'Números de línea', 'Texto plano, registros y configuración', 'Edita y guarda'] },
  { id: 'zip', name: 'Comprimidos', short: 'ZIP', ic: 'zip', tone: 'sun', cat: 'data', size: .1, ver: '1.5.0', builtin: true, hot: 'Nuevo', ext: ['zip', '7z', 'rar', 'tar', 'gz'], later: '7z, RAR y TAR', kind: 'Archivo comprimido',
    blurb: 'Mira dentro sin descomprimir.',
    long: 'Navega por un ZIP como si fuera una carpeta y abre lo que hay dentro con los demás módulos, sin extraer nada. Guarda solo el archivo que quieres o extrae todo en una carpeta nueva. 7z, RAR y TAR llegarán en una próxima versión.',
    feats: ['Navegar sin extraer', 'Abrir lo de dentro con los otros módulos', 'Guardar solo lo que eliges', 'Extraer todo en una carpeta nueva'] },
  { id: 'book', name: 'Libros', short: 'EPUB', ic: 'book', tone: 'rose', cat: 'docs', size: .1, ver: '1.6.0', builtin: true, hot: 'Nuevo', ext: ['epub'], kind: 'Libro electrónico',
    blurb: 'Lectura cómoda, y recuerda por dónde ibas.',
    long: 'Lee libros EPUB en una hoja continua con tipografía de libro, en Noche, Papel o Sepia, con el índice del libro y su portada. Al volver, sigues donde lo dejaste. Marcadores y subrayados llegarán en una próxima versión.',
    feats: ['Tipografía de libro, en Noche, Papel o Sepia', 'El índice del libro', 'Sigue donde lo dejaste', 'Buscar en el libro (Ctrl F)'] },
  { id: 'mail', name: 'Correos', short: 'Correo', ic: 'mail', tone: 'ice', cat: 'docs', size: .1, ver: '1.8.0', builtin: true, hot: 'Nuevo', ext: ['eml', 'msg'], later: '.msg de Outlook', kind: 'Correo',
    blurb: 'Lee un correo guardado, con sus adjuntos.',
    long: 'Abre correos guardados (.eml) de cualquier programa: asunto, remitente, destinatarios y fecha, el mensaje limpio de rastreadores (las imágenes de internet no se cargan) y sus adjuntos, que se abren con los demás módulos o se guardan. Los .msg de Outlook llegarán en una próxima versión.',
    feats: ['Correos .eml de cualquier programa', 'Adjuntos que se abren o se guardan', 'Sin rastreadores ni imágenes de internet', 'Sin cuenta ni conexión'] },
  { id: 'log', name: 'Registros', short: 'Registros', ic: 'log', tone: 'steel', cat: 'code', size: .1, ver: '1.10.0', builtin: true, hot: 'Nuevo', ext: ['log'], kind: 'Registro',
    blurb: 'Cada nivel en su color, y filtros al vuelo.',
    long: 'Abre registros de hasta 64 MB con cada línea en el color de su nivel (errores, avisos, información, depuración); las líneas de un error que siguen, como una traza, van con él. Filtra por nivel o por texto al instante y salta al final. Los archivos de varios GB y el seguimiento en vivo llegarán en una próxima versión.',
    feats: ['Colores por nivel', 'Filtros por nivel y por texto', 'Las trazas van con su error', 'Salta al final'] },
  { id: 'sqlite', name: 'Bases de datos', short: 'SQLite', ic: 'db', tone: 'steel', cat: 'data', size: .1, ver: '1.10.0', builtin: true, hot: 'Nuevo', ext: ['sqlite', 'sqlite3', 'db', 'db3'], kind: 'Base de datos',
    blurb: 'Mira lo que hay en una base SQLite.',
    long: 'Abre bases de datos SQLite sin instalar nada: sus tablas, sus filas (las primeras 5000, ordenables por cualquier columna) y cómo está hecha cada tabla. Solo lectura: no se ejecuta nada ni se cambia el archivo. Las consultas SQL llegarán en una próxima versión.',
    feats: ['Todas sus tablas', 'Filas ordenables por columna', 'Cómo está hecha cada tabla', 'Solo lectura, sin instalar nada'] },
  { id: '3d', name: 'Modelos 3D', short: '3D', ic: 'cube', tone: 'ice', cat: 'media', size: .1, ver: '1.9.0', builtin: true, hot: 'Nuevo', ext: ['stl', 'obj', 'glb', 'gltf'], later: 'glTF', kind: 'Modelo 3D',
    blurb: 'Gira y mide modelos para imprimir.',
    long: 'Mira modelos STL y OBJ, gíralos con el mouse, acércate, míralos en alambre, conoce sus medidas y cuántos triángulos tienen, y guarda una imagen. glTF llegará en una próxima versión.',
    feats: ['STL y OBJ', 'Girar y acercar', 'Modo alambre', 'Medidas y una imagen en PNG'] },
  { id: 'font', name: 'Fuentes', ic: 'font', tone: 'rose', cat: 'media', size: .1, ver: '1.7.0', builtin: true, hot: 'Nuevo', ext: ['ttf', 'otf', 'woff', 'woff2', 'ttc'], kind: 'Fuente',
    blurb: 'Mírala con tu texto, sin instalarla.',
    long: 'Mira cómo se ve una fuente con tu propio texto y a varios tamaños, sus caracteres, sus pesos si es variable, y lo que dice de sí misma: versión, diseño y licencia. No se instala nada. Instalarla con un clic y comparar fuentes llegarán en una próxima versión.',
    feats: ['Vista previa con tu texto', 'Varios tamaños de un vistazo', 'Caracteres y pesos', 'Versión, diseño y licencia'] },
];

/* ---------- the store: screenshots per module, categories, the hero carousel and the shelves ---------- */
const SHOTS = {
  md: [['Lee con formato', 'md'], ['Edita con un clic', 'mdEdit'], ['Índice automático', 'mdToc']],
  pdf: [['Abre al instante', 'page'], ['Cientos de páginas, sin esperar', 'thumbs']],
  doc: [['Páginas A4', 'doc'], ['Edita lo básico', 'docMargins'], ['Tablas e imágenes', 'docTable']],
  img: [['Todos los formatos', 'photo'], ['De una a otra con las flechas', 'photoGrid']],
  sheet: [['Cabecera fija', 'table'], ['Ordena por columna', 'tableFilter']],
  json: [['Árbol plegable', 'tree'], ['Valida al instante', 'treeOk']],
  code: [['Colores por lenguaje', 'code'], ['16 lenguajes', 'codeLangs'], ['Busca con Ctrl F', 'codeFind']],
  zip: [['Mira dentro', 'files'], ['Abre lo de dentro', 'filesPreview'], ['Guarda solo lo que eliges', 'filesSel']],
  book: [['Lectura cómoda', 'book'], ['En Noche, Papel o Sepia', 'bookNight']],
  mail: [['Correos .eml', 'mail'], ['Con sus adjuntos', 'mailAtt']],
  log: [['Colores por nivel', 'log'], ['Filtra por nivel', 'logFilter']],
  sqlite: [['Tus tablas', 'table'], ['Cómo está hecha', 'sql']],
  '3d': [['Gira y acerca', 'model'], ['Modo alambre', 'modelWire'], ['Sus medidas', 'modelMeasure']],
  font: [['Sus caracteres', 'font'], ['Tu propio texto', 'fontText'], ['Los pesos de una variable', 'fontWeights']],
};
R.MODS.forEach(m => { m.shots = SHOTS[m.id] || []; });
R.CAT = {
  docs: { t: 'Documentos', ic: 'doc', p: 'Leer y editar documentos, libros y correos.' },
  media: { t: 'Imágenes y medios', ic: 'img', p: 'Fotos, modelos 3D y fuentes, al instante.' },
  data: { t: 'Datos', ic: 'sheet', p: 'Tablas CSV, JSON, bases de datos y comprimidos.' },
  code: { t: 'Código', ic: 'code', p: 'Un editor ligero y herramientas para quien programa.' },
};
R.HERO = [
  { mod: 'md', eyebrow: 'Incluido', title: 'Tus notas en una hoja de verdad', sub: 'Markdown en una hoja continua o por páginas A4, en Noche, Papel o Sepia. Edita con un clic.', shot: 'md' },
  { mod: 'code', eyebrow: 'Incluido', title: 'Un editor para cada lenguaje', sub: '16 lenguajes con sus colores y números de línea, además de texto, registros y configuración.', shot: 'codeLangs' },
  { mod: 'pdf', eyebrow: 'Nuevo · incluido', title: 'Tus PDF, sin programas pesados', sub: 'Ábrelos al instante, busca, gira e imprime, con el visor que ya trae tu sistema.', shot: 'page' },
  { mod: 'doc', eyebrow: 'Nuevo · incluido', title: 'Word sin Word', sub: 'Lee .docx en páginas A4 y edita lo básico (tamaño, color, estilos, márgenes) sobre la misma hoja.', shot: 'doc' },
  { mod: 'book', eyebrow: 'Nuevo · incluido', title: 'Tus libros, donde los dejaste', sub: 'EPUB con tipografía de libro, en Noche, Papel o Sepia, con su índice y su portada.', shot: 'book' },
  { mod: 'mail', eyebrow: 'Nuevo · incluido', title: 'Correos sin rastreadores', sub: 'Abre un .eml guardado con sus adjuntos; las imágenes de internet no se cargan.', shot: 'mail' },
  { mod: 'img', eyebrow: 'Incluido', title: 'Tus fotos, al instante', sub: 'PNG, JPG, WebP, AVIF y SVG. Pasa de una a otra con las flechas.', shot: 'photo' },
];
R.SHELVES = [
  { t: 'Incluidos', p: 'Vienen con StellarReader, listos para abrir', ids: ['md', 'pdf', 'doc', 'book', 'mail', 'code', 'log', 'json', 'sheet', 'sqlite', 'img', 'zip', 'font', '3d'] },
  { t: 'Para leer', p: 'Documentos, libros y correos, en una hoja de verdad', ids: ['md', 'doc', 'pdf', 'book', 'mail'] },
  { t: 'Datos y código', p: 'Para quien trabaja con archivos de texto, tablas y bases de datos', ids: ['code', 'log', 'json', 'sheet', 'sqlite', 'zip'] },
  { t: 'Imágenes y medios', p: 'Mira antes de abrir otro programa', ids: ['img', '3d', 'font'] },
];
R.TOP = ['md', 'pdf', 'doc', 'code', 'img', 'json', 'sheet', 'zip', 'book', 'mail', 'log', 'sqlite', 'font', '3d'];
R.modById = id => R.MODS.find(m => m.id === id);
R.modFor = name => { const e = R.ext(name), n = String(name).toLowerCase(); return R.MODS.find(m => m.ext.includes(e)) || (n.startsWith('.') ? R.MODS.find(m => m.ext.includes(n.slice(1))) : null) || null; };
R.BUILTIN = new Set(R.MODS.filter(m => m.builtin).map(m => m.id));
/* how a file is shown: md (the sheet), code (lines and colours), json (a tree), table, image; null: not yet */
R.kindFor = name => {
  const e = R.ext(name), m = R.modFor(name); if (!m || !m.builtin) return null;
  if (m.id === 'md') return 'md';
  if (m.id === 'img') return 'image';
  if (m.id === 'pdf') return 'pdf';
  if (m.id === 'doc') return e === 'docx' ? 'docx' : null;
  if (m.id === 'zip') return e === 'zip' ? 'zip' : null;
  if (m.id === 'book') return 'epub';
  if (m.id === 'font') return 'font';
  if (m.id === 'mail') return e === 'eml' ? 'mail' : null;
  if (m.id === '3d') return e === 'stl' || e === 'obj' ? 'model' : null;
  if (m.id === 'sqlite') return 'db';
  if (m.id === 'log') return 'log';
  if (m.id === 'sheet') return ['csv', 'tsv'].includes(e) ? 'table' : null;
  if (m.id === 'json') return e === 'json' || e === 'jsonc' ? 'json' : 'code';
  return 'code';
};

/* the Code module's languages: [id, name, badge, size in MB, extensions] */
R.LANGS = [
  ['py', 'Python', 'Py', .31, ['py']], ['rs', 'Rust', 'Rs', .42, ['rs']], ['js', 'JavaScript', 'JS', .28, ['js']],
  ['ts', 'TypeScript', 'TS', .36, ['ts']], ['c', 'C y C++', 'C', .47, ['c', 'cpp', 'h']], ['cs', 'C#', 'C#', .33, ['cs']],
  ['java', 'Java', 'Jv', .29, ['java']], ['go', 'Go', 'Go', .22, ['go']], ['html', 'HTML', '<>', .19, ['html']],
  ['css', 'CSS', '{}', .15, ['css']], ['sql', 'SQL', 'SQ', .21, ['sql']], ['sh', 'Bash y PowerShell', '>_', .26, ['sh', 'ps1']],
  ['lua', 'Lua', 'Lu', .12, ['lua']], ['php', 'PHP', 'Ph', .27, ['php']], ['kt', 'Kotlin', 'Kt', .3, ['kt']], ['swift', 'Swift', 'Sw', .32, ['swift']],
];
R.LANG_TONE = ['amber', 'coral', 'sun', 'ice', 'steel', 'mint', 'coral', 'ice', 'coral', 'ice', 'amber', 'mint', 'ice', 'steel', 'sun', 'coral'];

/* ---------- the sample disk ---------- */
let nid = 0;
const toBytes = s => { const m = /([\d,.]+)\s*(B|KB|MB|GB)/.exec(s || ''); return m ? parseFloat(m[1].replace(',', '.')) * { B: 1, KB: 1024, MB: 1048576, GB: 1073741824 }[m[2]] : 0; };
const f = (name, size, ago) => ({ id: ++nid, name, size, ago, dir: false, bytes: toBytes(size) });
const d = (name, children, ic) => ({ id: ++nid, name, children, ic, dir: true });
R.TREE = d('Este equipo', [
  d('Escritorio', [f('Lista de compras.md', '2 KB', 'hace 20 min'), f('captura-2026-11-28.png', '1,4 MB', 'ayer'),
    f('presentacion-final.pdf', '6,8 MB', 'ayer'), f('instalador.exe', '84 MB', 'hace 3 días')], 'desk'),
  d('Documentos', [
    d('Proyectos', [
      d('StellarReader', [f('README.md', '6 KB', 'hace 1 h'), f('roadmap.md', '3 KB', 'hoy'), f('notas-de-diseño.md', '4 KB', 'ayer'),
        f('main.rs', '2 KB', 'hoy'), f('Cargo.toml', '1 KB', 'hoy'), f('tauri.conf.json', '2 KB', 'hoy')]),
      d('Web personal', [f('index.html', '8 KB', 'lun'), f('styles.css', '5 KB', 'lun'), f('app.js', '11 KB', 'lun')]),
    ]),
    d('Universidad', [f('Tesis - borrador 3.docx', '412 KB', 'ayer'), f('Bibliografía.md', '9 KB', 'mar'),
      f('Resultados.csv', '2,1 MB', 'mar'), f('analisis.py', '6 KB', 'mar')]),
    f('Bienvenida.md', '3 KB', 'hace 5 min'), f('Notas de reunión.md', '4 KB', 'hoy, 09:12'), f('Informe trimestral.pdf', '3,2 MB', 'hace 1 h'),
    f('Contrato de alquiler.docx', '96 KB', 'lun'), f('Presupuesto 2027.xlsx', '180 KB', 'ayer'), f('ventas-noviembre.csv', '740 KB', 'ayer'),
    f('config.json', '3 KB', 'hoy'), f('fotos-viaje.zip', '212 MB', 'sáb'),
  ], 'docs'),
  d('Descargas', [f('Manual de usuario.pdf', '8,4 MB', 'hoy'), f('Cuentos del faro.epub', '1,1 MB', 'dom'), f('Factura 0042.eml', '220 KB', 'vie'),
    f('Unbounded.woff2', '48 KB', 'jue'), f('servidor.log', '1,6 GB', 'hoy'), f('inventario.sqlite', '18 MB', 'mié'),
    f('engranaje.stl', '3,9 MB', 'mié'), f('datos-abiertos.csv', '96 MB', 'mar')], 'down'),
  d('Imágenes', [f('Atardecer en la playa.jpg', '4,2 MB', 'sáb'), f('Nebulosa.png', '7,9 MB', 'vie'), f('Montañas.heic', '2,6 MB', 'vie'),
    f('Logo.svg', '12 KB', 'jue'), f('Retrato.webp', '640 KB', 'mié'), f('Ciudad de noche.jpg', '5,1 MB', 'mar')], 'pics'),
  d('Datos (D:)', [d('Respaldo 2026', [f('respaldo-octubre.zip', '4,8 GB', 'oct'), f('lista.txt', '1 KB', 'oct')]),
    f('Contactos.csv', '84 KB', 'sep'), f('Apuntes.md', '5 KB', 'sep')], 'drive'),
]);
(function link(n, p) { n.parent = p; if (n.dir) n.children.forEach(c => link(c, n)); })(R.TREE, null);
R.nodes = [];
(function walk(n) { R.nodes.push(n); if (n.dir) n.children.forEach(walk); })(R.TREE);
R.nodeById = id => R.nodes.find(n => n.id === +id);
R.nodeByName = name => R.nodes.find(n => n.name === name);
R.pathOf = n => { const p = []; for (let x = n; x; x = x.parent) p.unshift(x); return p; };

/* recent files: [name, when] */
R.RECENT = [['Bienvenida.md', 'hace 5 min'], ['Informe trimestral.pdf', 'hace 1 h'], ['README.md', 'hace 1 h'],
  ['Notas de reunión.md', 'hoy, 09:12'], ['Presupuesto 2027.xlsx', 'ayer'], ['main.rs', 'ayer'], ['Cuentos del faro.epub', 'dom']];

/* ---------- sample documents ---------- */
const T = '```';
R.DOCS = {
'Bienvenida.md': `# Bienvenido a StellarReader

Un lector y editor **muy ligero** para tus archivos. Todo empieza en modo lectura; cuando quieras cambiar algo, pulsa **Editar** o \`Ctrl E\`, y guarda con \`Ctrl S\`.

> Cada formato es un módulo. Los catorce vienen incluidos, y cada uno irá creciendo. Todo funciona sin conexión.

## Cómo funciona

1. Abre un archivo desde el inicio, arrástralo a la ventana o usa \`Ctrl O\`. Un doble clic en Windows también lo abre aquí.
2. A la izquierda tienes su carpeta, como un árbol: muévete con las flechas y abre con Enter. Debajo, lo que tienes abierto.
3. Lee, edita y guarda. Nada sale de tu equipo.

El panel de la izquierda se estrecha arrastrando su borde y se oculta con \`Ctrl B\`. El botón de pantalla completa de la hoja deja solo el documento.

## Lo que abre

| Módulo | Formatos | Estado |
| --- | --- | --- |
| Markdown | .md, .markdown | Incluido |
| Código y texto | 16 lenguajes, .txt | Incluido |
| JSON y datos | .json, .yaml, .toml, .xml | Incluido |
| Tablas | .csv, .tsv | Incluido |
| Imágenes | .png, .jpg, .webp, .svg | Incluido |
| PDF | .pdf | Incluido: para leer |
| Word | .docx | Incluido: leer y editar lo básico |
| Comprimidos | .zip | Incluido: mira dentro y extrae |
| Libros | .epub | Incluido: recuerda por dónde ibas |
| Fuentes | .ttf, .otf, .woff2 | Incluido: con tu texto |
| Correos | .eml | Incluido: con sus adjuntos |
| Modelos 3D | .stl, .obj | Incluido: gíralos y mídelos |
| Bases de datos | .sqlite, .db | Incluido: solo lectura |
| Registros | .log | Incluido: colores y filtros por nivel |

## Código con colores

El módulo de código colorea cada lenguaje con la paleta de Stellar:

${T}rust
fn main() {
    let modulos = ["markdown", "codigo", "json"];
    for nombre in modulos.iter() {
        println!("Incluido: {}", nombre);
    }
}
${T}

## Lista de tareas

Las casillas se marcan desde la propia vista:

- [x] Explorador de archivos propio
- [x] Hoja continua y páginas A4
- [x] Lector de PDF
- [x] Editor de documentos de Word

## Atajos

- \`Ctrl K\` busca archivos, módulos y acciones
- \`Ctrl E\` cambia entre leer y editar
- \`Ctrl S\` guarda
- \`Ctrl F\` busca en el documento
- \`Ctrl P\` imprime o guarda como PDF
- \`Ctrl +\` y \`Ctrl −\` acercan y alejan la hoja
- \`Ctrl ,\` abre los ajustes (modo claro, sonidos, la hoja)
- \`Ctrl B\` oculta o muestra el panel de la izquierda

---

Hecho con Rust y la misma alma visual que StellarHub.
`,
'README.md': `# StellarReader

Visor y editor de archivos **extremadamente ligero**, con la identidad visual de StellarHub.

## Arquitectura

- **Interfaz:** HTML, CSS y JS sin frameworks, dibujados por el webview del sistema (WebView2, WKWebView, WebKitGTK).
- **Motor:** Rust con Tauri 2. Lee el disco, abre los formatos y firma los módulos.
- **Módulos:** catorce, incluidos en la app; cada uno lee su formato sin conexión.

## Objetivos de rendimiento

| Medida | Meta |
| --- | ---: |
| Instalador base | < 8 MB |
| Arranque en frío | < 300 ms |
| Abrir un .md de 1 MB | < 50 ms |
| Memoria en reposo | < 120 MB |

## Estructura

${T}
src/          interfaz (esta vista previa)
src-tauri/    motor en Rust (siguiente paso)
modules/      un directorio por módulo
${T}

## Compilar

${T}sh
cargo tauri dev     # desarrollo
cargo tauri build   # instaladores .msi/.exe, .dmg y AppImage
${T}
`,
'roadmap.md': `# Hoja de ruta

## Etapa 1 · La base

- [x] Diseño portado desde StellarHub
- [x] Pantalla de inicio con explorador propio
- [x] Biblioteca de módulos
- [x] Motor en Rust con Tauri 2
- [x] Asociación de archivos ("Abrir con")

## Etapa 2 · Primeros módulos

- [x] Markdown (vista previa)
- [x] Imágenes
- [x] JSON y CSV
- [x] PDF

## Etapa 3 · Lo difícil

- [x] Comprimidos, que conectan todo
- [x] Documentos de Word
`,
'notas-de-diseño.md': `# Notas de diseño

El estilo es **idéntico** a StellarHub: mismos tokens, mismas curvas, mismos sonidos.

## Colores

| Token | Uso |
| --- | --- |
| \`--accent\` coral | la acción principal, la selección |
| \`--accent2\` hielo | datos vivos, foco, información |
| \`--ok\` menta | éxito, instalado |
| \`--warn\` ámbar | atención, sin guardar |

## Movimiento

- Las llegadas desaceleran (expo), los controles se asientan (quint).
- Sin rebotes: los resortes están amortiguados.
- Todo se anima con \`transform\` y \`opacity\`, nada más.

> Lo que se mueve solo para adornar baja a pocos cuadros por segundo cuando nadie toca nada.
`,
'Notas de reunión.md': `# Reunión de producto

**Fecha:** 29 de noviembre · **Asistentes:** diseño, motor, módulos

## Decisiones

1. El primer módulo de verdad será **Markdown**, porque prueba toda la cadena.
2. Los módulos se firman con ed25519, igual que las actualizaciones de StellarHub.
3. El explorador propio convive con el selector del sistema.

## Pendientes

- [ ] Medir el arranque en frío en un portátil con gráficos integrados
- [ ] Probar WebKitGTK en Linux con el modo ligero
- [x] Elegir los 16 lenguajes del módulo de código
`,
'Lista de compras.md': `# Lista de compras

- [x] Café
- [ ] Leche de avena
- [ ] Pan integral
- [x] Fruta
- [ ] Algo rico para el fin de semana
`,
'Bibliografía.md': `# Bibliografía

1. *Diseño de interfaces que no estorban*, capítulo 3.
2. *Rust en la práctica*, sobre rendimiento y memoria.
3. La documentación de [Tauri](https://tauri.app).
`,
'Apuntes.md': `# Apuntes

Notas sueltas guardadas en el disco **D:**.

- Los archivos grandes se leen por partes.
- La vista previa solo dibuja lo que está en pantalla.
`,
};
/* sample files of the preview's disk, by name; anything else gets a small sample of its kind (R.docFor) */
Object.assign(R.DOCS, {
'config.json': `{
  "nombre": "StellarReader",
  "version": "1.0.0",
  "ventana": { "ancho": 1320, "alto": 840, "marco": false },
  "lector": {
    "hoja": "noche",
    "paginas": false,
    "zoom": 1,
    "indice": true
  },
  "modulos": ["markdown", "codigo", "json", "tablas", "imagenes", "pdf", "docx", "zip"],
  "proximos": [
    { "id": "7z", "estado": "en camino" },
    { "id": "msg", "estado": "en camino" },
    { "id": "gltf", "estado": "en camino" }
  ],
  "sonidos": true,
  "ultimaApertura": null
}
`,
'tauri.conf.json': `{
  "productName": "StellarReader",
  "version": "1.0.0",
  "identifier": "com.estebanarosemena.stellarreader",
  "app": { "withGlobalTauri": true, "windows": [{ "width": 1320, "height": 840, "decorations": false }] },
  "bundle": { "active": true, "targets": "all" }
}
`,
'ventas-noviembre.csv': `Fecha,Región,Producto,Unidades,Precio,Total
2026-11-01,Norte,Cuaderno A5,120,3.50,420.00
2026-11-01,Sur,Bolígrafo azul,340,0.90,306.00
2026-11-02,Centro,Agenda 2027,45,12.00,540.00
2026-11-03,Norte,Bolígrafo azul,210,0.90,189.00
2026-11-04,Este,Carpeta,80,2.40,192.00
2026-11-05,Oeste,Cuaderno A4,95,4.80,456.00
2026-11-06,Sur,Agenda 2027,60,12.00,720.00
2026-11-07,Centro,Marcadores,150,1.75,262.50
2026-11-08,Norte,Carpeta,70,2.40,168.00
2026-11-09,Este,Cuaderno A5,130,3.50,455.00
2026-11-10,Oeste,Bolígrafo negro,280,0.90,252.00
2026-11-11,Sur,Marcadores,90,1.75,157.50
2026-11-12,Centro,Cuaderno A4,110,4.80,528.00
2026-11-13,Norte,Agenda 2027,38,12.00,456.00
2026-11-14,Este,Bolígrafo azul,400,0.90,360.00
2026-11-15,Oeste,Carpeta,65,2.40,156.00
2026-11-16,Sur,Cuaderno A5,140,3.50,490.00
2026-11-17,Centro,Agenda 2027,52,12.00,624.00
2026-11-18,Norte,Marcadores,175,1.75,306.25
2026-11-19,Este,Cuaderno A4,88,4.80,422.40
2026-11-20,Oeste,Agenda 2027,41,12.00,492.00
2026-11-21,Sur,Bolígrafo negro,260,0.90,234.00
2026-11-22,Centro,Carpeta,95,2.40,228.00
2026-11-23,Norte,Cuaderno A4,102,4.80,489.60
2026-11-24,Este,Marcadores,130,1.75,227.50
2026-11-25,Oeste,Cuaderno A5,115,3.50,402.50
2026-11-26,Sur,Carpeta,72,2.40,172.80
2026-11-27,Centro,Bolígrafo azul,360,0.90,324.00
2026-11-28,Norte,Agenda 2027,49,12.00,588.00
`,
'main.rs': `// StellarReader · el motor: lee el disco y abre archivos.
use std::fs;
use std::path::PathBuf;

/// Lee un texto de hasta 64 MB; un BOM al principio se quita.
fn leer(ruta: &PathBuf) -> Result<String, String> {
    let bytes = fs::read(ruta).map_err(|e| e.to_string())?;
    let texto = String::from_utf8_lossy(&bytes).into_owned();
    Ok(texto.trim_start_matches('\\u{feff}').to_string())
}

fn main() {
    let ruta = PathBuf::from("Bienvenida.md");
    match leer(&ruta) {
        Ok(texto) => println!("{} caracteres", texto.len()),
        Err(e) => eprintln!("No se pudo leer: {}", e),
    }
}
`,
'Cargo.toml': `[package]
name = "stellarreader"
version = "1.0.0"
edition = "2021"

[dependencies]
tauri = { version = "2", features = [] }
serde = { version = "1", features = ["derive"] }

# pequeño y rápido
[profile.release]
lto = true
opt-level = "s"
strip = true
`,
'analisis.py': `"""Resumen de los resultados del experimento."""
import csv
from statistics import mean

def cargar(ruta):
    with open(ruta, encoding="utf-8") as f:
        return [float(fila["valor"]) for fila in csv.DictReader(f)]

def resumen(valores):
    return {"n": len(valores), "media": round(mean(valores), 3), "max": max(valores)}

if __name__ == "__main__":
    datos = cargar("Resultados.csv")
    print(resumen(datos))  # {'n': 24, 'media': 0.512, 'max': 0.91}
`,
'Resultados.csv': `muestra;grupo;valor;valido
1;A;0,41;si
2;A;0,52;si
3;B;0,47;si
4;B;0,91;no
5;A;0,38;si
6;C;0,66;si
7;C;0,59;si
8;B;0,44;si
9;A;0,50;si
10;C;0,73;si
`,
'datos-abiertos.csv': `municipio,poblacion,superficie_km2,altitud_m
Ciudad del Norte,182340,96.4,412
Puerto Viejo,54210,31.2,8
Valle Alto,23980,140.7,1210
San Esteban,8740,22.5,640
La Estrella,121030,68.9,95
Río Claro,15620,77.3,302
`,
'Contactos.csv': `nombre,correo,telefono
Ana Ruiz,ana@ejemplo.com,600 111 222
Luis Pérez,luis@ejemplo.com,600 333 444
Marta Gil,marta@ejemplo.com,600 555 666
`,
'index.html': `<!doctype html>
<html lang="es">
<head>
  <meta charset="utf-8">
  <title>Mi web</title>
  <link rel="stylesheet" href="styles.css">
</head>
<body>
  <!-- la portada -->
  <main class="hero">
    <h1>Hola, soy Esteban</h1>
    <a href="#proyectos" class="btn">Ver proyectos</a>
  </main>
  <script src="app.js"></script>
</body>
</html>
`,
'styles.css': `/* colores de la web */
:root { --coral: #FF7A66; --hielo: #9ED6FF; }
body { margin: 0; font-family: system-ui, sans-serif; background: #060A14; color: #E9EEF7; }
.hero { min-height: 80vh; display: grid; place-items: center; }
.btn { padding: 10px 18px; border-radius: 999px; background: var(--coral); color: #1C0A06; }
`,
'app.js': `// la portada se anima al cargar
const hero = document.querySelector('.hero');
const saludos = ['Hola', 'Buenas', 'Bienvenido'];

function saludar(i = 0) {
  hero.querySelector('h1').textContent = \`\${saludos[i % saludos.length]}, soy Esteban\`;
  setTimeout(() => saludar(i + 1), 3000);
}

window.addEventListener('load', () => saludar());
`,
'servidor.log': `2026-11-29 08:00:01 INFO  Servidor iniciado en el puerto 8080
2026-11-29 08:00:02 INFO  Conectado a la base de datos
2026-11-29 08:05:14 INFO  GET /api/archivos 200 (12 ms)
2026-11-29 08:05:15 WARN  Respuesta lenta: GET /api/buscar 840 ms
2026-11-29 08:07:40 INFO  GET /api/modulos 200 (4 ms)
2026-11-29 08:12:03 ERROR No se pudo abrir backup.db: archivo bloqueado
2026-11-29 08:12:04 INFO  Reintentando en 5 s
2026-11-29 08:12:09 INFO  backup.db abierto
2026-11-29 09:00:00 INFO  Tarea programada: limpieza de temporales
`,
'lista.txt': `Cosas para el respaldo de octubre
- fotos del viaje
- documentos de la universidad
- la carpeta de proyectos
`,
});
R.docFor = name => {
  if (R.DOCS[name]) return R.DOCS[name];
  const e = R.ext(name), base = name.replace(/\.[^.]+$/, '');
  if (e === 'json') return `{\n  "nombre": "${base}",\n  "ejemplo": true\n}\n`;
  if (e === 'csv') return 'columna,valor\nuno,1\ndos,2\n';
  if (['md', 'markdown'].includes(e)) return `# ${base}\n\nUn archivo de ejemplo de la vista previa.\n`;
  return `${base}\n\nUn archivo de ejemplo de la vista previa.\n`;
};
})();
