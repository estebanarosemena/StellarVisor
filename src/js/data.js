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
  { id: 'md', name: 'Markdown', ic: 'md', tone: 'ice', cat: 'docs', size: .6, ver: '0.1.0', ext: ['md', 'markdown', 'txt'], kind: 'Documento Markdown',
    blurb: 'Lee con formato y edita con un clic.',
    long: 'Abre cualquier archivo .md con títulos, tablas, código con colores y listas de tareas. Empieza en modo lectura; pulsa Editar (Ctrl E) cuando quieras cambiar algo.',
    feats: ['Vista con formato e índice automático', 'Edición con un clic, sin cambiar de ventana', 'Listas de tareas que se marcan desde la vista', 'Bloques de código con colores'] },
  { id: 'pdf', name: 'PDF', ic: 'pdf', tone: 'coral', cat: 'docs', size: 2.4, ver: '0.1.0', ext: ['pdf'], kind: 'Documento PDF', hot: 'El más usado',
    blurb: 'Lee, subraya, firma y une PDFs.',
    long: 'Un lector de PDF que abre al instante incluso archivos de cientos de páginas. Subraya, anota, rellena formularios y firma; une, divide y reordena páginas sin subir nada a internet.',
    feats: ['Resaltar, anotar y comentar', 'Rellenar formularios y firmar', 'Unir, dividir y reordenar páginas', 'Comprimir para enviar por correo'] },
  { id: 'doc', name: 'Documentos', ic: 'doc', tone: 'steel', cat: 'docs', size: 3.1, ver: '0.1.0', ext: ['docx', 'doc', 'odt', 'rtf'], kind: 'Documento de Word',
    blurb: 'Word sin Word: lo básico, rápido.',
    long: 'Edita documentos de Word y LibreOffice con las herramientas que de verdad se usan: fuente, tamaño, color, estilos, márgenes y tamaño de página. Lo que no entiende lo guarda tal cual, así el archivo no se rompe.',
    feats: ['Fuente, tamaño, color y estilos', 'Márgenes y tamaño de página', 'Imágenes y tablas', 'Guarda sin romper el formato original'] },
  { id: 'img', name: 'Imágenes', ic: 'img', tone: 'mint', cat: 'media', size: 1.8, ver: '0.1.0', ext: ['png', 'jpg', 'jpeg', 'webp', 'heic', 'avif', 'gif', 'svg'], kind: 'Imagen',
    blurb: 'Visor instantáneo para todos los formatos.',
    long: 'Abre fotos al instante, incluso HEIC del iPhone, AVIF y RAW. Pasa de una a otra con las flechas, recorta, rota, cambia el tamaño o conviértelas a otro formato.',
    feats: ['HEIC, AVIF, WebP, RAW y SVG', 'Recortar, rotar y redimensionar', 'Convertir entre formatos', 'Pasar fotos con las flechas'] },
  { id: 'sheet', name: 'Hojas y CSV', ic: 'sheet', tone: 'sun', cat: 'data', size: 1.2, ver: '0.1.0', ext: ['csv', 'tsv', 'xlsx', 'xls', 'ods'], kind: 'Hoja de cálculo',
    blurb: 'Millones de filas en un segundo.',
    long: 'Abre CSV y hojas de Excel enormes sin esperar: solo se dibuja lo que ves. Ordena, filtra, busca y edita celdas.',
    feats: ['Archivos de varios GB sin congelarse', 'Ordenar, filtrar y buscar', 'Editar celdas y guardar', 'Convertir CSV a Excel y al revés'] },
  { id: 'json', name: 'JSON y datos', ic: 'json', tone: 'amber', cat: 'data', size: .4, ver: '0.1.0', ext: ['json', 'yaml', 'yml', 'xml', 'toml'], kind: 'Datos',
    blurb: 'Árbol navegable, formato y validación.',
    long: 'Muestra JSON, YAML, XML y TOML como un árbol que se pliega, con formato automático, validación y búsqueda por ruta.',
    feats: ['Vista de árbol plegable', 'Formato y validación', 'Búsqueda por ruta', 'Archivos grandes sin esperar'] },
  { id: 'code', name: 'Código', ic: 'code', tone: 'coral', cat: 'code', size: .9, ver: '0.1.0', langs: true, kind: 'Código fuente',
    ext: ['rs', 'py', 'js', 'ts', 'c', 'cpp', 'h', 'cs', 'java', 'go', 'html', 'css', 'sql', 'sh', 'ps1', 'lua', 'php', 'kt', 'swift'],
    blurb: 'Un editor ligero; cada lenguaje es un módulo.',
    long: 'Un editor rápido con pestañas, buscar y reemplazar, varios cursores y minimapa. Los colores de cada lenguaje se instalan aparte: añade solo los que usas.',
    feats: ['Pestañas, buscar y reemplazar', 'Varios cursores y minimapa', 'Colores exactos por lenguaje (tree-sitter)', 'Abrir carpetas completas'] },
  { id: 'zip', name: 'Comprimidos', ic: 'zip', tone: 'sun', cat: 'data', size: .8, ver: '0.1.0', ext: ['zip', '7z', 'rar', 'tar', 'gz'], kind: 'Archivo comprimido',
    blurb: 'Mira dentro sin descomprimir.',
    long: 'Navega por ZIP, 7z, RAR y TAR como si fueran carpetas y abre lo que hay dentro con los demás módulos, sin extraer nada.',
    feats: ['Navegar sin extraer', 'Vista previa con los otros módulos', 'Extraer solo lo que eliges', 'Crear ZIP arrastrando'] },
  { id: 'book', name: 'Libros', ic: 'book', tone: 'rose', cat: 'docs', size: .7, ver: '0.1.0', ext: ['epub'], kind: 'Libro electrónico',
    blurb: 'Lectura cómoda, con tu tipografía.',
    long: 'Lee libros EPUB con tipografía cuidada, modo nocturno, marcadores y el progreso guardado.',
    feats: ['Tipografía y márgenes a tu gusto', 'Marcadores y subrayados', 'Progreso guardado', 'Modo nocturno'] },
  { id: 'mail', name: 'Correos', ic: 'mail', tone: 'ice', cat: 'docs', size: .5, ver: '0.1.0', ext: ['eml', 'msg'], kind: 'Correo',
    blurb: 'Abre ese .msg que nadie puede abrir.',
    long: 'Abre correos guardados de Outlook (.msg) y de cualquier programa (.eml), con sus adjuntos.',
    feats: ['.msg de Outlook y .eml', 'Adjuntos con vista previa', 'Copiar o guardar el texto', 'Sin cuenta ni conexión'] },
  { id: 'log', name: 'Registros', ic: 'log', tone: 'steel', cat: 'code', size: .3, ver: '0.1.0', ext: ['log'], kind: 'Registro',
    blurb: 'Archivos de varios GB, filtrados al vuelo.',
    long: 'Abre registros enormes sin cargarlos enteros, filtra por texto o nivel y sigue en vivo lo que se va escribiendo.',
    feats: ['Archivos de varios GB', 'Filtros por texto y nivel', 'Seguir en vivo', 'Colores por nivel'] },
  { id: 'sqlite', name: 'SQLite', ic: 'db', tone: 'amber', cat: 'data', size: .9, ver: '0.1.0', ext: ['db', 'sqlite', 'sqlite3'], kind: 'Base de datos',
    blurb: 'Tablas y consultas, sin nada más.',
    long: 'Abre bases de datos SQLite, recorre sus tablas y ejecuta consultas.',
    feats: ['Ver tablas y esquemas', 'Consultas SQL', 'Exportar a CSV', 'Solo lectura por defecto'] },
  { id: '3d', name: 'Modelos 3D', ic: 'cube', tone: 'ice', cat: 'media', size: 1.5, ver: '0.1.0', ext: ['stl', 'obj', 'glb', 'gltf'], kind: 'Modelo 3D',
    blurb: 'Gira y mide modelos para imprimir.',
    long: 'Mira modelos STL, OBJ y glTF, gíralos, mide sus dimensiones y revisa que estén listos para imprimir.',
    feats: ['STL, OBJ y glTF', 'Girar, acercar y medir', 'Modo alambre', 'Captura en PNG'] },
  { id: 'font', name: 'Fuentes', ic: 'font', tone: 'rose', cat: 'media', size: .4, ver: '0.1.0', ext: ['ttf', 'otf', 'woff', 'woff2'], kind: 'Fuente',
    blurb: 'Todos los glifos, y la instalas.',
    long: 'Mira cómo se ve una fuente con tu propio texto, todos sus glifos y pesos, e instálala con un clic.',
    feats: ['Vista previa con tu texto', 'Todos los glifos y pesos', 'Instalar con un clic', 'Comparar fuentes'] },
];

/* ---------- the store: screenshots per module, categories, the hero carousel and the shelves ---------- */
const SHOTS = {
  md: [['Lee con formato', 'md'], ['Edita con un clic', 'mdEdit'], ['Índice automático', 'mdToc']],
  pdf: [['Abre al instante', 'page'], ['Subraya y anota', 'pageHl'], ['Ordena las páginas', 'thumbs']],
  doc: [['Edita lo básico', 'doc'], ['Márgenes y página', 'docMargins'], ['Tablas e imágenes', 'docTable']],
  img: [['Todos los formatos', 'photo'], ['Tu galería', 'photoGrid'], ['Recorta y gira', 'crop']],
  sheet: [['Millones de filas', 'tableBig'], ['Filtra y ordena', 'tableFilter'], ['Edita celdas', 'table']],
  json: [['Árbol plegable', 'tree'], ['Valida al instante', 'treeOk'], ['Busca por ruta', 'treeFind']],
  code: [['Colores por lenguaje', 'code'], ['Pestañas y archivos', 'codeLangs'], ['Busca y reemplaza', 'codeFind']],
  zip: [['Mira dentro', 'files'], ['Vista previa', 'filesPreview'], ['Extrae solo lo que eliges', 'filesSel']],
  book: [['Lectura cómoda', 'book'], ['Modo nocturno', 'bookNight'], ['Tu progreso', 'book']],
  mail: [['Abre .msg y .eml', 'mail'], ['Con sus adjuntos', 'mailAtt'], ['Sin cuenta', 'mail']],
  log: [['Archivos gigantes', 'log'], ['Filtra por nivel', 'logFilter'], ['Sigue en vivo', 'logLive']],
  sqlite: [['Tus tablas', 'table'], ['Consultas SQL', 'sql'], ['El esquema', 'tree']],
  '3d': [['Gira y acerca', 'model'], ['Modo alambre', 'modelWire'], ['Mide', 'modelMeasure']],
  font: [['Todos los glifos', 'font'], ['Tu propio texto', 'fontText'], ['Pesos y estilos', 'fontWeights']],
};
R.MODS.forEach(m => { m.shots = SHOTS[m.id] || []; });
R.CAT = {
  docs: { t: 'Documentos', ic: 'doc', p: 'Leer, anotar y editar documentos, libros y correos.' },
  media: { t: 'Imágenes y medios', ic: 'img', p: 'Fotos, modelos 3D y fuentes, al instante.' },
  data: { t: 'Datos', ic: 'sheet', p: 'Hojas de cálculo, JSON, bases de datos y comprimidos.' },
  code: { t: 'Código', ic: 'code', p: 'Un editor ligero y herramientas para quien programa.' },
};
R.HERO = [
  { mod: 'code', eyebrow: 'Nuevo', title: 'Un editor para cada lenguaje', sub: 'Instala el editor y añade solo los lenguajes que usas. Cada uno pesa menos que una foto.', shot: 'codeLangs' },
  { mod: 'pdf', eyebrow: 'El más usado', title: 'Tus PDF, sin programas pesados', sub: 'Lee, subraya, firma y une documentos en un módulo de 2,4 MB.', shot: 'pageHl' },
  { mod: 'img', eyebrow: 'Destacado', title: 'Fotos HEIC y AVIF, al instante', sub: 'Abre las fotos del móvil sin convertir nada y pásalas con las flechas.', shot: 'photo' },
];
R.SHELVES = [
  { t: 'Esenciales', p: 'Lo que casi todo el mundo usa', ids: ['pdf', 'img', 'doc', 'sheet', 'zip', 'md', 'book'] },
  { t: 'Para tus datos', p: 'Tablas, árboles y consultas', ids: ['json', 'sheet', 'sqlite', 'log', 'zip'] },
  { t: 'Imágenes y medios', p: 'Mira antes de abrir otro programa', ids: ['img', '3d', 'font', 'book', 'mail'] },
];
R.TOP = ['pdf', 'img', 'doc', 'md', 'sheet', 'zip', 'code', 'json', 'mail'];
R.modById = id => R.MODS.find(m => m.id === id);
R.modFor = name => { const e = R.ext(name); return R.MODS.find(m => m.ext.includes(e)) || null; };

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
const f = (name, size, ago) => ({ id: ++nid, name, size, ago, dir: false });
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
  d('Descargas', [f('Manual de usuario.pdf', '8,4 MB', 'hoy'), f('El principito.epub', '1,1 MB', 'dom'), f('Factura 0042.msg', '220 KB', 'vie'),
    f('Inter-Variable.ttf', '804 KB', 'jue'), f('servidor.log', '1,6 GB', 'hoy'), f('inventario.sqlite', '18 MB', 'mié'),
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
  ['Notas de reunión.md', 'hoy, 09:12'], ['Presupuesto 2027.xlsx', 'ayer'], ['main.rs', 'ayer'], ['El principito.epub', 'dom']];

/* ---------- sample documents ---------- */
const T = '```';
R.DOCS = {
'Bienvenida.md': `# Bienvenido a StellarReader

Un lector y editor **ultraligero** para casi cualquier archivo. Todo empieza en modo lectura; cuando quieras cambiar algo, pulsa **Editar** o \`Ctrl E\`.

> Cada formato es un módulo. Instalas solo lo que usas, y todo funciona sin conexión.

## Cómo funciona

1. Abre un archivo desde el explorador del inicio, o arrástralo a la ventana.
2. Si su módulo no está instalado, StellarReader te ofrece instalarlo en segundos.
3. Lee, edita y guarda. Nada sale de tu equipo.

## Módulos disponibles

| Módulo | Formatos | Peso |
| --- | --- | ---: |
| Markdown | .md, .markdown | 0,6 MB |
| PDF | .pdf | 2,4 MB |
| Documentos | .docx, .odt, .rtf | 3,1 MB |
| Código | 16 lenguajes | 0,9 MB + lenguajes |

## Código con colores

El módulo de código colorea cada lenguaje con la paleta de Stellar:

${T}rust
fn main() {
    let modules = ["markdown", "pdf", "code"];
    for name in modules.iter() {
        println!("Instalando {}", name); // menos de un segundo
    }
}
${T}

## Lista de tareas

Las casillas se marcan desde la propia vista:

- [x] Explorador de archivos propio
- [x] Biblioteca de módulos
- [ ] Lector de PDF
- [ ] Editor de documentos

## Atajos

- \`Ctrl K\` busca archivos, módulos y acciones
- \`Ctrl E\` cambia entre leer y editar
- \`Ctrl S\` guarda
- \`Ctrl O\` abre con el selector del sistema

---

Hecho con Rust y la misma alma visual que StellarHub.
`,
'README.md': `# StellarReader

Visor y editor de archivos **extremadamente ligero**, con la identidad visual de StellarHub.

## Arquitectura

- **Interfaz:** HTML, CSS y JS sin frameworks, dibujados por el webview del sistema (WebView2, WKWebView, WebKitGTK).
- **Motor:** Rust con Tauri 2. Lee el disco, abre los formatos y firma los módulos.
- **Módulos:** paquetes firmados (interfaz + Rust compilado a WASM) que se descargan de GitHub Releases.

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
- [ ] Motor en Rust con Tauri 2
- [ ] Asociación de archivos ("Abrir con")

## Etapa 2 · Primeros módulos

- [x] Markdown (vista previa)
- [ ] Imágenes
- [ ] JSON y CSV
- [ ] PDF

## Etapa 3 · Lo difícil

- [ ] Comprimidos, que conectan todo
- [ ] Documentos de Word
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
R.docFor = name => R.DOCS[name] || `# ${name.replace(/\.[^.]+$/, '')}\n\nUn archivo de ejemplo de la vista previa.\n`;
})();
