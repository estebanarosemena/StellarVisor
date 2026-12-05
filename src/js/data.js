/* StellarVisor · the viewer catalog, the Code viewer's languages, and the preview's sample disk and documents.
   The catalog is the app's own too (every official viewer comes with this version; the Community's catalog is read from
   GitHub, js/app.js); in the app the disk is read by Rust and the sample disk is only the preview's.
   Every visible text is English wrapped in R.t (translations in i18n/<lang>/viewers.json; the welcome guide in
   i18n/<lang>/guide.json). The sample disk keeps its file and folder names: other code looks them up by name. */
'use strict';
(() => {
/* tones: the Stellar accents and states only (no purple) */
R.TONE = {
  coral: 'var(--accent)', ice: 'var(--accent2)', mint: 'var(--ok)', amber: 'var(--warn)', rose: 'var(--bad)',
  steel: 'color-mix(in oklab,var(--accent2) 45%,var(--mute))', sun: 'color-mix(in oklab,var(--accent) 50%,var(--warn))',
};
R.CATS = [
  { id: 'all', t: R.t('All') }, { id: 'docs', t: R.t('Documents') }, { id: 'media', t: R.t('Images and media') },
  { id: 'data', t: R.t('Data') }, { id: 'code', t: R.t('Code') }, { id: 'mine', t: R.t('Installed') },
];
R.MODS = [
  { id: 'md', name: 'Markdown', ic: 'md', tone: 'ice', cat: 'docs', size: .6, ver: '1.0.0', builtin: true, ext: ['md', 'markdown', 'mdown', 'mkd'], kind: R.t('Markdown document'),
    blurb: R.t('Your notes on a real sheet.'),
    long: R.t('Opens any .md file on a sheet: continuous or as A4 pages, in Night, Paper or Sepia, with headings, tables, colored code and task lists. It starts in reading mode; press Edit (Ctrl E) when you want to change something and save with Ctrl S.'),
    feats: [R.t('Continuous sheet or A4 pages'), R.t('Night, Paper or Sepia'), R.t('One-click editing (Ctrl E)'), R.t('Tasks you check right from the view'), R.t('An outline that follows your reading'), R.t('Saves without breaking the file')] },
  { id: 'pdf', name: 'PDF', ic: 'pdf', tone: 'coral', cat: 'docs', size: 2.1, ver: '1.4.0', builtin: true, ext: ['pdf'], kind: R.t('PDF document'), hot: R.t('New'),
    blurb: R.t('Read, highlight and sign any PDF.'),
    long: R.t("Opens PDFs on real sheets, drawn by StellarVisor itself: sharp at any zoom, with search, the document's bookmarks in the outline, links and printing. Press Edit to highlight, add text boxes, draw and sign; saving creates an edited copy and leaves the original untouched."),
    feats: [R.t('Sharp pages at any zoom'), R.t('Search, bookmarks and links'), R.t('Highlight, write, draw and sign'), R.t('Saves an edited copy, the original untouched')] },
  { id: 'doc', short: 'Word', name: R.t('Documents'), ic: 'doc', tone: 'steel', cat: 'docs', size: .1, ver: '1.4.0', builtin: true, ext: ['docx', 'doc', 'odt', 'rtf'], later: R.t('Legacy Word, .odt and .rtf'), kind: R.t('Word document'), hot: R.t('New'),
    blurb: R.t('Word without Word: read it and edit the basics.'),
    long: R.t('Reads Word documents (.docx) as A4 pages, with their headings, lists, tables, images, links and formatting, plus an outline that follows your reading. Edit them on the same sheet with the Word basics: bold, italic, underline, font, size, color, styles, alignment, lists and margins; saving creates a .docx copy and leaves the original untouched. You can also start a new one. Opening .doc, .odt and .rtf is coming in a future version.'),
    feats: [R.t('A4 pages, in Night, Paper or Sepia'), R.t('Edit: font, size, color, styles, margins'), R.t('Saves a .docx copy, the original untouched'), R.t('New documents from scratch')] },
  { id: 'img', name: R.t('Images'), ic: 'img', tone: 'mint', cat: 'media', size: .2, ver: '2.0.0', builtin: true, ext: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'svg', 'avif', 'bmp', 'ico'], kind: R.t('Image'), hot: R.t('New'),
    blurb: R.t('View your photos and edit them: draw, adjust, filter and crop.'),
    long: R.t('Opens photos instantly and moves between the ones in the same folder with the arrow keys. Press Edit to draw with a pencil, pen, marker or highlighter, add shapes, arrows and text you can move and recolor, adjust light and color (exposure, contrast, warmth, vibrance, sharpness, vignette, grain…), pick one of 12 filters, and crop, straighten, rotate or flip. Nothing changes until you save: a new copy (PNG, JPEG or WebP, at the size you choose) next to the original, which stays untouched.'),
    feats: [R.t('PNG, JPG, WebP, AVIF, GIF and SVG'), R.t('Pen, marker, shapes, arrows and text'), R.t('Light, color and 12 filters, live'), R.t('Crop, straighten, rotate and flip'), R.t('Saves an edited copy, the original untouched'), R.t('Previous and next with the arrow keys'), R.t('See what a photo reveals and save a clean copy')] },
  { id: 'audio', name: R.t('Music'), short: R.t('Audio'), ic: 'music', tone: 'sun', cat: 'media', size: .1, ver: '1.0.0', builtin: true, hot: R.t('New'), ext: ['mp3', 'm4a', 'aac', 'wav', 'flac', 'ogg', 'oga', 'opus', 'weba'], kind: R.t('Audio'),
    blurb: R.t('Play a song with its waveform, its cover and its lyrics.'),
    long: R.t("Plays MP3, M4A and AAC, WAV, FLAC, Ogg, Opus and WebM audio with its waveform: click anywhere to go there, change the speed and loop the part between two points (A-B). It shows the song's tags and cover art and the synced lyrics of a .lrc file beside it, and plays the rest of the folder as a playlist. Press Edit to change the tags or trim the song and save the piece as a WAV copy; the original stays untouched."),
    feats: [R.t('MP3, M4A, WAV, FLAC and Ogg'), R.t('Waveform, speed and A-B loop'), R.t('Tags, cover art and synced lyrics'), R.t('The folder as a playlist'), R.t('Trim a piece into a WAV copy')] },
  { id: 'video', name: R.t('Videos'), short: R.t('Video'), ic: 'video', tone: 'coral', cat: 'media', size: .1, ver: '1.0.0', builtin: true, hot: R.t('New'), ext: ['mp4', 'm4v', 'mov', 'webm', 'mkv', 'ogv'], kind: R.t('Video'),
    blurb: R.t('Watch a video with its subtitles, frame by frame if you like.'),
    long: R.t("Plays MP4, MOV, WebM, MKV and Ogg videos with controls of its own: the speed, frame by frame and a loop between two points (A-B). Subtitles in a .srt, .vtt or .ass file beside the video show up by themselves. Save the frame you see as a PNG, keep watching in a small floating window (picture in picture) and pick up where you left off. A format your PC can't play tells you so clearly."),
    feats: [R.t('MP4, MOV, WebM, MKV and Ogg'), R.t('Speed, frame by frame and A-B loop'), R.t('Subtitles from a file beside it'), R.t('A frame saved as PNG'), R.t('Picture in picture'), R.t('Pick up where you left off')] },
  { id: 'sheet', name: R.t('Tables'), ic: 'sheet', tone: 'sun', cat: 'data', size: .2, ver: '1.0.0', builtin: true, ext: ['csv', 'tsv', 'xlsx', 'xls', 'ods'], later: R.t('Excel and LibreOffice'), kind: R.t('Table'),
    blurb: R.t('CSV and TSV as a real table.'),
    long: R.t('Opens CSV and TSV as a table with a fixed header; sort by any column and edit the text if needed. Excel and LibreOffice (.xlsx, .xls, .ods) are coming in a future version.'),
    feats: [R.t('Header stays put as you scroll'), R.t('Sort by any column'), R.t('Comma, semicolon or tab'), R.t('Edit the text and save')] },
  { id: 'json', short: 'JSON', name: R.t('JSON and data'), ic: 'json', tone: 'amber', cat: 'data', size: .2, ver: '1.0.0', builtin: true, ext: ['json', 'jsonc', 'yaml', 'yml', 'toml', 'xml'], kind: R.t('Data'),
    blurb: R.t('JSON as a collapsible tree.'),
    long: R.t("Shows JSON as a collapsible tree, each type in its own color, and tells you if it isn't valid and where. YAML, TOML and XML open with their colors. Edit the text and save whenever you like."),
    feats: [R.t('JSON as a collapsible tree'), R.t("Tells you if the JSON isn't valid"), R.t('YAML, TOML and XML in color'), R.t('Edit and save'), R.t('OpenAPI and Swagger as an API reference')] },
  { id: 'code', short: R.t('Code'), name: R.t('Code and text'), ic: 'code', tone: 'coral', cat: 'code', size: .3, ver: '1.0.0', builtin: true, langs: true, kind: R.t('Code or text'),
    ext: ['rs', 'py', 'js', 'mjs', 'cjs', 'jsx', 'ts', 'tsx', 'c', 'cpp', 'cc', 'h', 'hpp', 'cs', 'java', 'go', 'html', 'htm', 'css', 'scss', 'sql', 'sh', 'bash', 'zsh', 'ps1', 'bat', 'cmd',
      'lua', 'php', 'kt', 'kts', 'swift', 'rb', 'txt', 'ini', 'cfg', 'conf', 'env', 'gitignore'],
    blurb: R.t('Code and text, with colors and line numbers.'),
    long: R.t('Opens code and text with the colors of its language and line numbers: 16 languages, plus plain text, logs and configuration. Switch to editing with one click and save with Ctrl S.'),
    feats: [R.t('16 languages in color'), R.t('Line numbers'), R.t('Plain text, logs and configuration'), R.t('Edit and save')] },
  { id: 'mermaid', name: R.t('Diagrams'), short: 'Mermaid', ic: 'flow', tone: 'mint', cat: 'code', size: 4.1, ver: '1.0.0', builtin: true, hot: R.t('New'), ext: ['mmd', 'mermaid'], kind: R.t('Mermaid diagram'),
    blurb: R.t('Mermaid diagrams, drawn as you type.'),
    long: R.t('Opens Mermaid diagrams (.mmd): flowcharts, sequence, class and state diagrams, Gantt charts, pie charts, mind maps, timelines and more, drawn on the sheet in Night, Paper or Sepia. Press Edit to change the text with the diagram beside it, redrawn as you type, and save the file in place. Diagrams inside Markdown documents are drawn too, and any of them can be saved as SVG or PNG. Everything is drawn on your PC.'),
    feats: [R.t('Flowcharts, sequences, Gantt and more'), R.t('Edit with the diagram beside it'), R.t('Diagrams inside Markdown, too'), R.t('Save as SVG or PNG')] },
  { id: 'zip', name: R.t('Archives'), short: 'ZIP', ic: 'zip', tone: 'sun', cat: 'data', size: .1, ver: '1.5.0', builtin: true, hot: R.t('New'), ext: ['zip', '7z', 'rar', 'tar', 'gz', 'tgz', 'bz2', 'tbz2', 'tbz', 'xz', 'txz', 'cab', 'iso', 'cpio', 'deb', 'xar', 'lzh', 'lha', 'jar', 'apk', 'xpi', 'vsix', 'nupkg', 'whl'], kind: R.t('Compressed archive'),
    blurb: R.t('Look inside without extracting.'),
    long: R.t("Browse ZIP, 7z, RAR, TAR (also .tar.gz, .tar.bz2 and .tar.xz), GZ, CAB and ISO archives as if they were folders and open what's inside with the other viewers, without extracting anything. Save just the file you want or extract everything to a new folder."),
    feats: [R.t('ZIP, 7z, RAR, TAR, GZ, CAB and ISO'), R.t('Browse without extracting'), R.t("Open what's inside with the other viewers"), R.t('Save just what you choose'), R.t('Extract everything to a new folder')] },
  { id: 'book', name: R.t('Books'), short: 'EPUB', ic: 'book', tone: 'rose', cat: 'docs', size: 1.1, ver: '1.7.0', builtin: true, hot: R.t('New'), ext: ['epub', 'mobi', 'azw3', 'azw', 'fb2', 'fbz', 'cbz', 'cbr', 'cb7', 'cbt'], kind: R.t('E-book'),
    blurb: R.t('Books and comics that remember where you left off.'),
    long: R.t("Read EPUB, Kindle (MOBI, AZW3) and FictionBook (FB2) books on a continuous sheet with book typography, in Night, Paper or Sepia, with the book's table of contents and its cover. Comics (CBZ, CBR, CB7) open page by page, one at a time or two side by side, fitted to the width or the height, in manga order if you like. When you come back, you pick up where you left off. Books with DRM can't be opened. Bookmarks and highlights are coming in a future version."),
    feats: [R.t('EPUB, MOBI, AZW3 and FB2'), R.t('Comics: CBZ, CBR and CB7'), R.t('Two pages side by side, manga order'), R.t('Book typography, in Night, Paper or Sepia'), R.t("The book's table of contents"), R.t('Pick up where you left off')] },
  { id: 'mail', name: R.t('Emails'), short: R.t('Email'), ic: 'mail', tone: 'ice', cat: 'docs', size: .1, ver: '1.8.0', builtin: true, hot: R.t('New'), ext: ['eml', 'msg'], later: R.t('Outlook .msg'), kind: R.t('Email'),
    blurb: R.t('Read a saved email, with its attachments.'),
    long: R.t("Opens saved emails (.eml) from any app: subject, sender, recipients and date, the message cleaned of trackers (images from the internet aren't loaded) and its attachments, which you can open with the other viewers or save. Outlook .msg files are coming in a future version."),
    feats: [R.t('.eml emails from any app'), R.t('Attachments you can open or save'), R.t('No trackers or internet images'), R.t('No account or connection needed')] },
  { id: 'log', name: R.t('Logs'), short: R.t('Logs'), ic: 'log', tone: 'steel', cat: 'code', size: .1, ver: '1.10.0', builtin: true, hot: R.t('New'), ext: ['log'], kind: R.t('Log'),
    blurb: R.t('Each level in its color, with instant filters.'),
    long: R.t('Opens logs up to 64 MB with each line in the color of its level (errors, warnings, info, debug); the lines that follow an error, like a stack trace, stay with it. Filter by level or text instantly and jump to the end. Multi-GB files and live tailing are coming in a future version.'),
    feats: [R.t('Colors by level'), R.t('Filter by level and text'), R.t('Traces stay with their error'), R.t('Jump to the end')] },
  { id: 'sqlite', name: R.t('Databases'), short: 'SQLite', ic: 'db', tone: 'steel', cat: 'data', size: .1, ver: '1.10.0', builtin: true, hot: R.t('New'), ext: ['sqlite', 'sqlite3', 'db', 'db3'], kind: R.t('Database'),
    blurb: R.t("See what's inside a SQLite database."),
    long: R.t("Opens SQLite databases without installing anything: their tables, their rows (the first 5000, sortable by any column) and how each table is built. Read-only: nothing runs and the file isn't changed. SQL queries are coming in a future version."),
    feats: [R.t('All its tables'), R.t('Rows sortable by column'), R.t('How each table is built'), R.t('Read-only, nothing to install')] },
  { id: '3d', name: R.t('3D models'), short: '3D', ic: 'cube', tone: 'ice', cat: 'media', size: .1, ver: '1.9.0', builtin: true, hot: R.t('New'), ext: ['stl', 'obj', 'glb', 'gltf', 'ply', 'off'], kind: R.t('3D model'),
    blurb: R.t('Rotate and measure models for printing.'),
    long: R.t('View STL, OBJ, glTF (.gltf and .glb), PLY and OFF models, rotate them with the mouse, zoom in, see them in wireframe, check their dimensions and how many triangles they have, and save an image.'),
    feats: [R.t('STL, OBJ, glTF, PLY and OFF'), R.t('Rotate and zoom'), R.t('Wireframe mode'), R.t('Dimensions and a PNG image')] },
  { id: 'font', name: R.t('Fonts'), ic: 'font', tone: 'rose', cat: 'media', size: .1, ver: '1.7.0', builtin: true, hot: R.t('New'), ext: ['ttf', 'otf', 'woff', 'woff2', 'ttc'], kind: R.t('Font'),
    blurb: R.t('See it with your text, without installing it.'),
    long: R.t("See how a font looks with your own text and at several sizes, its characters, its weights if it's variable, and what it says about itself: version, designer and license. Nothing gets installed. One-click install and comparing fonts are coming in a future version."),
    feats: [R.t('Preview with your text'), R.t('Several sizes at a glance'), R.t('Characters and weights'), R.t('Version, designer and license')] },
  { id: 'subs', name: R.t('Subtitles'), short: R.t('Subtitles'), ic: 'subs', tone: 'amber', cat: 'media', size: .1, ver: '1.0.0', builtin: true, hot: R.t('New'), ext: ['srt', 'vtt', 'ass', 'ssa', 'sbv', 'lrc'], kind: R.t('Subtitles'),
    blurb: R.t('Read, fix and sync any subtitle file.'),
    long: R.t('Opens SRT, WebVTT, ASS/SSA, SBV and LRC as a clean list of cues, with their times, a timeline of the whole film and search, in any encoding (UTF-8, UTF-16 or Windows-1252). Press Edit to change the text and the times, move every cue earlier or later, sync them from two points and fix cues that run over the next one. Saving creates an SRT or VTT copy and leaves the original untouched.'),
    feats: [R.t('SRT, VTT, ASS/SSA, SBV and LRC'), R.t('Shift and two-point sync'), R.t('Fixes overlapping cues'), R.t('Saves an SRT or VTT copy')] },
  { id: 'ical', name: R.t('Calendars'), short: R.t('Calendar'), ic: 'cal', tone: 'coral', cat: 'data', size: .1, ver: '1.0.0', builtin: true, hot: R.t('New'), ext: ['ics', 'ical', 'icalendar'], kind: R.t('Calendar'),
    blurb: R.t('An invitation or a whole calendar, in your time zone.'),
    long: R.t('Opens .ics calendars and invitations as a month or an agenda, with every time in your time zone, repeating events and their exceptions. An event shows when and where it is, who organizes it, who is invited and its description with links. Save one event as its own .ics or the whole list as CSV. Nothing is sent anywhere.'),
    feats: [R.t('Month and agenda'), R.t('In your time zone'), R.t('Repeating events'), R.t('One event as .ics, all as CSV')] },
  { id: 'vcard', name: R.t('Contacts'), short: R.t('Contacts'), ic: 'contact', tone: 'mint', cat: 'data', size: .1, ver: '1.0.0', builtin: true, hot: R.t('New'), ext: ['vcf', 'vcard'], kind: R.t('Contacts'),
    blurb: R.t('Your contacts as cards, with a QR code for each.'),
    long: R.t('Opens .vcf contacts from any phone or app (vCard 2.1, 3.0 and 4.0) as cards with their photo or initials. Search them, open one to see its phones, emails, addresses, birthday and notes, and show it as a QR code a phone can scan. Save them all as CSV, or split a big file into one .vcf per contact.'),
    feats: [R.t('vCard 2.1, 3.0 and 4.0'), R.t('Photos, phones and addresses'), R.t('A QR code for each contact'), R.t('CSV, or one file per contact')] },
  /* developer and system files (js/diff.js, js/cert.js, js/pe.js, js/evtx.js, js/mht.js, js/prof.js; their strings in
     i18n/<lang>/devtools.json) */
  { id: 'diff', name: R.t('Diffs and patches'), short: R.t('Diff'), ic: 'diff', tone: 'mint', cat: 'code', size: .1, ver: '1.0.0', builtin: true, hot: R.t('New'), ext: ['diff', 'patch'], kind: R.t('Diff'),
    blurb: R.t('See what a patch changes, file by file.'),
    long: R.t('Opens .diff and .patch files (from Git or diff -u) as the changes they make: every file with its lines added and removed, side by side or one above the other, in the colours of its language, with the words that changed inside a line marked. Fold a file away and jump from one file to the next from the outline. Read-only.'),
    feats: [R.t('Side by side or unified'), R.t('The colours of each language'), R.t('The words that changed in a line'), R.t('Every file in the outline')] },
  { id: 'cert', name: R.t('Certificates'), short: R.t('Certificate'), ic: 'cert', tone: 'ice', cat: 'code', size: .1, ver: '1.0.0', builtin: true, hot: R.t('New'), ext: ['cer', 'crt', 'der', 'pem', 'p7b', 'p7c', 'csr', 'pub', 'key'], kind: R.t('Certificate'),
    blurb: R.t('Who a certificate belongs to, and whether it is still valid.'),
    long: R.t('Opens certificates (.cer, .crt, .der, .pem), chains (.p7b) and signing requests (.csr): who it belongs to and who issued it, when it is valid, its key, the names it covers, what it may be used for, its fingerprints and the whole chain in order. A private key is never shown: StellarVisor only tells you that it is one.'),
    feats: [R.t('Valid, expired or not yet valid'), R.t('Names, key, usages and fingerprints'), R.t('The chain in order'), R.t('Private keys stay hidden')] },
  { id: 'exe', name: R.t('Programs'), short: R.t('Program'), ic: 'chip', tone: 'steel', cat: 'code', size: .1, ver: '1.0.0', builtin: true, hot: R.t('New'), ext: ['exe', 'dll', 'sys', 'ocx', 'scr', 'cpl'], kind: R.t('Windows program'),
    blurb: R.t('Look inside a Windows program without running it.'),
    long: R.t('Opens Windows programs and libraries (.exe, .dll, .sys) to show what they are without running them: who made them and their version, whether they are signed and by whom, 32 or 64 bits, when they were built, their icon, the libraries and functions they use or offer, their sections and what they ask Windows for. Nothing is ever run.'),
    feats: [R.t('Nothing is ever run'), R.t('Version, company and icon'), R.t('Who signed it'), R.t('Imports, exports and sections')] },
  { id: 'evtx', name: R.t('Event logs'), short: R.t('Events'), ic: 'pulse', tone: 'amber', cat: 'code', size: .1, ver: '1.0.0', builtin: true, hot: R.t('New'), ext: ['evtx'], kind: R.t('Windows event log'),
    blurb: R.t("Windows' event logs, in plain words."),
    long: R.t('Opens Windows event logs (.evtx), saved from Event Viewer or copied from a PC, as a table: when, how serious, which program, the event ID and its details. Filter by level, source or ID, search everything, and read what the most common events mean in plain words. A damaged part of the file is skipped and counted.'),
    feats: [R.t('Time, level, source and ID'), R.t('Filters and search'), R.t('What common events mean'), R.t('Damaged parts skipped and counted')] },
  { id: 'mht', name: R.t('Web archives'), short: 'MHT', ic: 'globe', tone: 'coral', cat: 'docs', size: .1, ver: '1.0.0', builtin: true, hot: R.t('New'), ext: ['mht', 'mhtml'], kind: R.t('Web archive'),
    blurb: R.t('A saved web page, without its trackers.'),
    long: R.t('Opens web pages saved as one file (.mht, .mhtml from Edge, Chrome or Internet Explorer) with their text, pictures and links, the way StellarVisor shows emails: nothing on the page runs and nothing is loaded from the internet, so the page can’t track you.'),
    feats: [R.t('.mht and .mhtml'), R.t('Pictures from the archive itself'), R.t('No scripts, no trackers'), R.t('Works offline')] },
  { id: 'prof', name: R.t('Profiles'), short: R.t('Profile'), ic: 'flame', tone: 'sun', cat: 'code', size: .1, ver: '1.0.0', builtin: true, hot: R.t('New'), ext: ['cpuprofile'], kind: R.t('CPU profile'),
    blurb: R.t('Where a program spends its time, as a flame graph.'),
    long: R.t('Opens CPU profiles saved by Chrome, Edge or Node.js (.cpuprofile) and speedscope files (.speedscope.json) as a flame graph: zoom into any call, search for a function and see how long it and what it calls took.'),
    feats: [R.t('Chrome, Edge and Node.js profiles'), R.t('speedscope files'), R.t('Zoom and search'), R.t('Time of each call')] },
  /* office, notebooks and money (js/slides.js, js/ipynb.js, js/bank.js, js/invoice.js; their strings in
     i18n/<lang>/office.json). An .xml file that is an invoice opens in the JSON viewer's place as the invoice */
  { id: 'slides', name: R.t('Presentations'), short: R.t('Slides'), ic: 'slides', tone: 'coral', cat: 'docs', size: .2, ver: '1.0.0', builtin: true, hot: R.t('New'), ext: ['pptx', 'ppsx', 'potx', 'pptm', 'odp'], kind: R.t('Presentation'),
    blurb: R.t('PowerPoint slides, without PowerPoint.'),
    long: R.t('Opens PowerPoint (.pptx, .ppsx, .potx) and OpenDocument (.odp) presentations: every slide with its text, shapes, pictures, tables and charts in the theme’s colours and fonts, the speaker notes under it, the titles as the outline and a grid of thumbnails. Press F5 to present over the whole window. Read-only; macros never run.'),
    feats: [R.t('Slides, notes and thumbnails'), R.t('Tables, charts and SmartArt'), R.t('Present with F5'), R.t('PowerPoint and OpenDocument')] },
  { id: 'notebook', name: R.t('Jupyter notebooks'), short: R.t('Notebook'), ic: 'notebook', tone: 'sun', cat: 'code', size: .1, ver: '1.0.0', builtin: true, hot: R.t('New'), ext: ['ipynb'], kind: R.t('Jupyter notebook'),
    blurb: R.t('Read a notebook with its charts, without running it.'),
    long: R.t('Opens Jupyter notebooks (.ipynb) as they were saved: the text cells with their headings, the code in colour with its run number, and what it printed, from tables and charts to errors in their own colours. Nothing runs and nothing loads from the internet; the headings make the outline.'),
    feats: [R.t('Text, code and outputs'), R.t('Tables, charts and errors'), R.t('Nothing runs'), R.t('The headings as the outline')] },
  { id: 'bank', name: R.t('Bank statements'), short: R.t('Bank'), ic: 'bank', tone: 'mint', cat: 'data', size: .1, ver: '1.0.0', builtin: true, hot: R.t('New'), ext: ['ofx', 'qfx', 'qif'], kind: R.t('Bank statement'),
    blurb: R.t('Where your money went, from your bank’s own file.'),
    long: R.t('Opens the statements banks let you download (.ofx, .qfx, .qif) as a table of every transaction with its balance, the money in and out of each month and where it went by category or payee. Search it, and save it as CSV for a spreadsheet. The statement itself is never changed.'),
    feats: [R.t('Every transaction and the balance'), R.t('In and out per month'), R.t('Where the money went'), R.t('Search and CSV')] },
  { id: 'invoice', name: R.t('Electronic invoices'), short: R.t('Invoice'), ic: 'receipt', tone: 'amber', cat: 'data', size: .1, ver: '1.0.0', builtin: true, hot: R.t('New'), ext: ['xsig'], kind: R.t('Electronic invoice'),
    blurb: R.t('An e-invoice as an invoice, with its sums checked.'),
    long: R.t('Opens electronic invoices as the invoice they describe: UBL and XRechnung, Peppol, ZUGFeRD and Factur-X, Spain’s Facturae (.xsig and .xml) and Mexico’s CFDI. Its lines, taxes and totals are checked, and it says clearly when a sum doesn’t add up. Any .xml that is an invoice opens this way, with a switch back to its XML.'),
    feats: [R.t('UBL, CII, Facturae and CFDI'), R.t('Every sum checked'), R.t('Lines as CSV'), R.t('A switch to the XML')] },
];

/* ---------- the store: screenshots per viewer, categories, the hero carousel and the shelves ---------- */
const SHOTS = {
  md: [[R.t('Reads with formatting'), 'md'], [R.t('Edit with one click'), 'mdEdit'], [R.t('Automatic outline'), 'mdToc']],
  pdf: [[R.t('Opens instantly'), 'page'], [R.t('Hundreds of pages, no waiting'), 'thumbs']],
  doc: [[R.t('A4 pages'), 'doc'], [R.t('Edit the basics'), 'docMargins'], [R.t('Tables and images'), 'docTable']],
  img: [[R.t('Every format'), 'photo'], [R.t('From one to the next with the arrow keys'), 'photoGrid'], [R.t('What a photo reveals'), 'privacy']],
  mermaid: [[R.t('Drawn as you type'), 'flowEdit'], [R.t('On the sheet you like'), 'flow']],
  sheet: [[R.t('Fixed header'), 'table'], [R.t('Sort by column'), 'tableFilter']],
  json: [[R.t('Collapsible tree'), 'tree'], [R.t('Validates instantly'), 'treeOk']],
  code: [[R.t('Colors by language'), 'code'], [R.t('16 languages'), 'codeLangs'], [R.t('Search with Ctrl F'), 'codeFind']],
  zip: [[R.t('Look inside'), 'files'], [R.t("Open what's inside"), 'filesPreview'], [R.t('Save only what you choose'), 'filesSel']],
  book: [[R.t('Comfortable reading'), 'book'], [R.t('Comics, two pages side by side'), 'comic'], [R.t('In Night, Paper or Sepia'), 'bookNight']],
  mail: [[R.t('.eml emails'), 'mail'], [R.t('With its attachments'), 'mailAtt']],
  log: [[R.t('Colors by level'), 'log'], [R.t('Filter by level'), 'logFilter']],
  sqlite: [[R.t('Your tables'), 'table'], [R.t("How it's built"), 'sql']],
  '3d': [[R.t('Rotate and zoom in'), 'model'], [R.t('Wireframe mode'), 'modelWire'], [R.t('Its dimensions'), 'modelMeasure']],
  font: [[R.t('Its characters'), 'font'], [R.t('Your own text'), 'fontText'], [R.t("A variable font's weights"), 'fontWeights']],
  audio: [[R.t('Its waveform, its cover and its tags'), 'audio'], [R.t('Lyrics that follow the song'), 'audioLyrics']],
  video: [[R.t('Controls of its own'), 'video'], [R.t('Subtitles beside it, shown by themselves'), 'videoSubs']],
  subs: [[R.t('Every cue, with its times'), 'subs'], [R.t('Shift and sync'), 'subsSync']],
  ical: [[R.t('The month at a glance'), 'cal'], [R.t('Every detail of an event'), 'calEvent']],
  vcard: [[R.t('Your contacts as cards'), 'contacts'], [R.t('A QR code for each'), 'contactQr']],
  /* developer and system files: drawn by js/devtools.js */
  diff: [[R.t('Side by side, in colour'), 'diffSplit'], [R.t('Every file of the patch'), 'diffFiles']],
  cert: [[R.t('Valid or expired, at a glance'), 'cert'], [R.t('The chain in order'), 'certChain']],
  exe: [[R.t('What a program is'), 'exe'], [R.t('What it uses'), 'exeImports']],
  evtx: [[R.t('Every event in a table'), 'evtx'], [R.t('What it means'), 'evtxNote']],
  mht: [[R.t('A saved page, safely'), 'mht']],
  prof: [[R.t('A flame graph'), 'flame']],
  /* office, notebooks and money: drawn by js/office.js */
  slides: [[R.t('Slides with their notes'), 'slides'], [R.t('Present with F5'), 'slidesShow']],
  notebook: [[R.t('Code, tables and charts'), 'notebook']],
  bank: [[R.t('Every transaction'), 'bank'], [R.t('Where the money went'), 'bankMonths']],
  invoice: [[R.t('Every sum checked'), 'invoice'], [R.t('When a sum doesn’t add up'), 'invoiceBad']],
};
/* photos, 3D printing and charts: iPhone photos (HEIC/HEIF, decoded by Windows itself) and camera RAW (the JPEG preview
   the camera saved inside) open in Images (js/photo.js); .3mf in 3D models (js/model.js); G-code in its own viewer
   (js/gcode.js); Tables draw charts of their columns (js/chart.js) */
{
  const by = id => R.MODS.find(m => m.id === id), img = by('img'), m3d = by('3d'), sheet = by('sheet');
  img.ext.push('heic', 'heif', 'hif', 'cr2', 'cr3', 'nef', 'nrw', 'arw', 'srf', 'sr2', 'dng', 'orf', 'rw2', 'raf', 'pef', 'srw', 'x3f');
  img.feats.push(R.t('iPhone photos (HEIC) and camera RAW previews'));
  m3d.ext.push('3mf'); m3d.feats.push(R.t('3MF from your slicer'));
  sheet.feats.push(R.t('Line, bar, dot and histogram charts'));
  R.MODS.push({ id: 'gcode', name: R.t('3D printing'), short: 'G-code', ic: 'nozzle', tone: 'sun', cat: 'media', size: .1, ver: '1.0.0', builtin: true, hot: R.t('New'), ext: ['gcode', 'gco', 'g'], kind: R.t('G-code'),
    blurb: R.t('See a print layer by layer before it starts.'),
    long: R.t('Opens G-code from PrusaSlicer, OrcaSlicer, Bambu Studio, Cura and others as the printer will lay it down, layer by layer: walls, infill, supports, bridges and skirt in their own colors, travel moves if you want them, and a slider that follows the nozzle along a layer. Beside it, what the slicer wrote: its picture, print time, filament, layer height, nozzle, temperatures and printer. Read-only: the file is never changed.'),
    feats: [R.t('Layer by layer, from above'), R.t('Colors by line type'), R.t('Print time and filament'), R.t('Follow the nozzle')] });
  SHOTS.gcode = [[R.t('Layer by layer'), 'gcode'], [R.t('What the slicer says'), 'gcodeInfo']];
  SHOTS.sheet.push([R.t('Charts of your columns'), 'chart']);
}
/* archives, pictures, sound, 3D and shortcuts: more pictures in Images (js/raster.js), AIFF and playlists in Music
   (js/audiokit.js), MIDI (js/midi.js), shortcuts (js/shortcut.js) and torrents (js/torrent.js); 7z, RAR, TAR and the
   others in Archives (js/archive.js), glTF, PLY and OFF in 3D models (js/mesh.js). Their strings in
   i18n/<lang>/kinds.json */
{
  const by = id => R.MODS.find(m => m.id === id), img = by('img'), audio = by('audio');
  img.ext.push('tif', 'tiff', 'psd', 'psb', 'tga', 'pcx', 'pbm', 'pgm', 'ppm', 'pnm', 'pam', 'hdr', 'qoi');
  img.feats.push(R.t('TIFF with its pages, Photoshop with its layers, TGA, PCX, Netpbm, HDR and QOI'));
  audio.ext.push('aiff', 'aif', 'aifc', 'm3u', 'm3u8', 'pls', 'xspf', 'wpl', 'cue');
  audio.feats.push(R.t('AIFF, and playlists: M3U, PLS, XSPF, WPL and cue sheets'));
  R.MODS.push(
    { id: 'midi', name: 'MIDI', short: 'MIDI', ic: 'piano', tone: 'mint', cat: 'media', size: .1, ver: '1.0.0', builtin: true, hot: R.t('New'), ext: ['mid', 'midi', 'rmi', 'kar'], kind: R.t('MIDI file'),
      blurb: R.t('See the notes of a MIDI file and hear them.'),
      long: R.t('Opens MIDI files (.mid, .midi, .rmi, .kar) as a piano roll: every note by pitch and time, coloured by track, with each track’s instrument, the tempo, the key and the karaoke lyrics. A small built-in synthesizer plays it, track by track if you like, and it can be saved as a WAV copy. Nothing is downloaded.'),
      feats: [R.t('A piano roll of every note'), R.t('Played by a built-in synthesizer'), R.t('Tracks you can mute'), R.t('Karaoke lyrics'), R.t('A WAV copy')] },
    { id: 'shortcut', name: R.t('Shortcuts'), short: R.t('Shortcut'), ic: 'link', tone: 'ice', cat: 'data', size: .1, ver: '1.0.0', builtin: true, hot: R.t('New'), ext: ['lnk', 'url', 'website', 'webloc', 'desktop'], kind: R.t('Shortcut'),
      blurb: R.t('Where a shortcut leads, without following it.'),
      long: R.t('Opens Windows shortcuts (.lnk) and internet shortcuts (.url, .webloc, .desktop) to show what they open: the target, its arguments, the folder it starts in, its icon, its key and whether it asks for administrator rights, plus the drive and the PC it was made on. A shortcut that hides a command behind an innocent icon is pointed out. Nothing is followed or run.'),
      feats: [R.t('Target, arguments and folder'), R.t('Icon, key and window'), R.t('Hidden commands pointed out'), R.t('Nothing is run')] },
    { id: 'torrent', name: R.t('Torrents'), short: 'Torrent', ic: 'magnet', tone: 'coral', cat: 'data', size: .1, ver: '1.0.0', builtin: true, hot: R.t('New'), ext: ['torrent'], kind: R.t('Torrent'),
      blurb: R.t('What a torrent holds, without downloading anything.'),
      long: R.t('Opens .torrent files to show what they would download: every file with its size, the trackers and web seeds, the pieces, whether it is private, who made it and when, and its info hash and magnet link to copy. Nothing is downloaded and no tracker is contacted.'),
      feats: [R.t('Every file and its size'), R.t('Trackers and web seeds'), R.t('Info hash and magnet link'), R.t('Nothing is downloaded')] });
  SHOTS.midi = [[R.t('Every note, by track'), 'midiRoll']];
  SHOTS.shortcut = [[R.t('Where it leads'), 'lnk']];
  SHOTS.torrent = [[R.t('What it would download'), 'torrent']];
}
/* data, maps, network and games (js/datadev.js and the viewers it lends to: jsonl, har, plist, reg, geo, pcap, pgn) */
{
  const mod = (id, name, short, ic, tone, cat, ext, kind, blurb, long, feats, shots) => { R.MODS.push({ id, name, short, ic, tone, cat, size: .1, ver: '1.0.0', builtin: true, hot: R.t('New'), ext, kind, blurb, long, feats }); SHOTS[id] = shots; };
  mod('jsonl', 'JSON Lines', 'JSONL', 'lines', 'amber', 'data', ['jsonl', 'ndjson', 'ldjson', 'jsonlines'], R.t('JSON Lines'),
    R.t('Logs and exports with one JSON record per line, as a table.'),
    R.t('Opens JSON Lines files (.jsonl, .ndjson), the format of many logs, exports and datasets, as a table: one row per line, one column per field. Search every line, sort by any column, open a record as a tree, and save the table as CSV. Large files are read a page at a time, and a line that isn’t valid JSON is marked with its error instead of stopping the rest.'),
    [R.t('A table of every record'), R.t('Search and sort'), R.t('Each record as a tree'), R.t('Save as CSV')], [[R.t('Every record in a table'), 'jsonl']]);
  mod('har', R.t('Web traffic'), 'HAR', 'har', 'ice', 'code', ['har'], R.t('HTTP archive'),
    R.t('A browser’s saved network traffic, request by request.'),
    R.t('Opens HTTP archives (.har) saved from the developer tools of Edge, Chrome, Firefox or Safari: every request with its status, type, size and time on a waterfall. Filter by type or errors, search, and open a request to read its headers, cookies, what was sent and what came back (JSON as a tree, pictures shown) and where its time went. Nothing is sent again.'),
    [R.t('Every request on a waterfall'), R.t('Headers, cookies and bodies'), R.t('Where the time went'), R.t('Filter by type and errors')], [[R.t('Every request'), 'har'], [R.t('One request'), 'harDetail']]);
  mod('plist', R.t('Property lists'), 'plist', 'plist', 'steel', 'data', ['plist', 'mobileconfig', 'entitlements', 'xcprivacy'], R.t('Property list'),
    R.t('Apple settings and app files, binary or XML.'),
    R.t('Opens Apple property lists (.plist), binary or XML, and configuration profiles (.mobileconfig): an app’s Info.plist, a Mac or iPhone setting, entitlements. Every key and value as a tree, with dates and data told apart, the top keys in the outline, and the whole list saved as JSON. A damaged file stops with a message instead of hanging.'),
    [R.t('Binary and XML'), R.t('Every key as a tree'), R.t('Configuration profiles'), R.t('Save as JSON')], [[R.t('Every key as a tree'), 'plist']]);
  mod('reg', R.t('Registry files'), 'REG', 'reg', 'coral', 'code', ['reg'], R.t('Registry file'),
    R.t('See what a .reg file would change before you import it.'),
    R.t('Opens Windows registry files (.reg) without importing them: every key it would add, change or delete, with each value’s name, type and data in plain text. What deserves a second look comes first: programs started with Windows, services, policies, file types and more. Search the keys and values. The registry itself is never touched.'),
    [R.t('Every key and value'), R.t('What deserves a second look'), R.t('Deletions marked'), R.t('Never imported')], [[R.t('What it would change'), 'reg']]);
  mod('geo', R.t('Maps'), R.t('Maps'), 'map', 'mint', 'data', ['geojson', 'topojson', 'gpx', 'kml', 'kmz'], R.t('Map'),
    R.t('Routes, tracks and places on a map, offline.'),
    R.t('Opens GPX tracks from your watch or phone, KML and KMZ from Google Earth, and GeoJSON or TopoJSON from maps and data portals, drawn on a map with a grid and a scale: no internet and no map tiles needed. Pick a feature to read its properties; a track shows its distance, climb, time and speed, and an elevation profile you can follow on the map. Save as GeoJSON, or the map as a picture.'),
    [R.t('GPX, KML, KMZ and GeoJSON'), R.t('Distance, climb and time'), R.t('Elevation profile'), R.t('Works offline')], [[R.t('Your route on a map'), 'geo'], [R.t('Distance and climb'), 'geoTrack']]);
  mod('pcap', R.t('Network captures'), 'PCAP', 'packet', 'steel', 'code', ['pcap', 'pcapng'], R.t('Network capture'),
    R.t('Wireshark and tcpdump captures, packet by packet.'),
    R.t('Opens network captures (.pcap, .pcapng) from Wireshark, tcpdump or pktmon: every packet with its time, addresses, protocol and a line on what it is, with DNS questions, TLS server names and HTTP requests told in words. Filter by protocol, search, and open a packet to see its layers and bytes. A summary shows who talked to whom. Nothing is sent or replayed.'),
    [R.t('Every packet in a table'), R.t('DNS, TLS and HTTP in words'), R.t('Who talked to whom'), R.t('Layers and bytes')], [[R.t('Every packet'), 'pcap']]);
  mod('pgn', R.t('Chess games'), 'PGN', 'chess', 'sun', 'media', ['pgn'], R.t('Chess game'),
    R.t('Replay chess games move by move.'),
    R.t('Opens chess games (.pgn) from Lichess, Chess.com or any chess program on a board you can step through, move by move, with the arrow keys: the players, the event and the result, the comments and marks beside the moves, the board turned round, the position copied as FEN. A file with many games lists them all.'),
    [R.t('A board to step through'), R.t('Comments and marks'), R.t('Every game in the file'), R.t('Copy the position as FEN')], [[R.t('Move by move'), 'pgn']]);
}
/* office files, mail and markup: Excel and LibreOffice sheets (js/workbook.js), OpenDocument text, RTF and Word 97-2003
   in the Word reader (js/odt.js), Outlook messages and mailboxes (js/msg.js, js/mbox.js), and documents written in
   reStructuredText, Org, AsciiDoc, LaTeX, BibTeX and gettext (js/markup.js) */
{
  const by = id => R.MODS.find(m => m.id === id), sheet = by('sheet'), doc = by('doc'), mail = by('mail');
  sheet.ext.push('xlsm', 'xltx', 'xltm', 'xlt', 'fods'); sheet.later = null;
  sheet.blurb = R.t('CSV, Excel and LibreOffice sheets as real tables.');
  sheet.long = R.t('Opens CSV and TSV as a table with a fixed header; sort by any column and edit the text if needed. Excel (.xlsx, .xlsm, .xls) and LibreOffice (.ods) workbooks open read-only with every sheet in its tab: the values as last saved, with their number and date formats, merged cells, colours and the formula behind each cell, even in sheets of a million rows. Save any sheet as CSV.');
  sheet.feats.unshift(R.t('Excel and LibreOffice workbooks'), R.t('Every sheet, with its formulas and formats'));
  doc.ext.push('fodt', 'dotx', 'docm', 'dotm', 'dot'); doc.later = null;
  doc.long = R.t('Reads Word documents (.docx, and the old .doc), OpenDocument text (.odt) and Rich Text (.rtf) as A4 pages, with their headings, lists, tables, images, links and formatting, plus an outline that follows your reading. Edit them on the same sheet with the Word basics: bold, italic, underline, font, size, color, styles, alignment, lists and margins; saving creates a .docx copy and leaves the original untouched. You can also start a new one.');
  doc.feats.push(R.t('Also .doc, .odt and .rtf'));
  mail.ext.push('oft', 'emlx', 'mbox', 'mbx'); mail.later = null;
  mail.long = R.t("Opens saved emails from any app: .eml, Outlook's .msg and Apple Mail's .emlx, with subject, sender, recipients and date, the message cleaned of trackers (images from the internet aren't loaded) and its attachments, which you can open with the other viewers or save. A whole mailbox (.mbox, from Thunderbird or a Gmail export) opens as a list of its messages, newest first, with a search.");
  mail.feats.unshift(R.t('.eml, Outlook .msg and whole mailboxes'));
  R.MODS.push({ id: 'markup', name: R.t('Markup documents'), short: 'reST · LaTeX', ic: 'markup', tone: 'mint', cat: 'docs', size: .1, ver: '1.0.0', builtin: true, hot: R.t('New'), ext: ['rst', 'rest', 'org', 'adoc', 'asciidoc', 'tex', 'ltx', 'latex', 'bib'], kind: R.t('Markup document'),
    blurb: R.t('reStructuredText, Org, AsciiDoc and LaTeX, read as documents.'),
    long: R.t('Opens text written in a markup of its own as a document you can read: reStructuredText (.rst), Org (.org), AsciiDoc (.adoc) and LaTeX (.tex), with their headings as the outline, lists, tables, notes and code in colour, and a switch to the source. A BibTeX file (.bib) shows its references as a list you can search, with links to their DOI. LaTeX is shown as readable text and structure, not typeset. Read-only.'),
    feats: [R.t('Headings as the outline'), R.t('Tables, notes and code'), R.t('BibTeX references you can search'), R.t('A switch to the source')] });
  R.MODS.push({ id: 'gettext', name: R.t('Translations'), short: 'gettext', ic: 'translate', tone: 'steel', cat: 'code', size: .1, ver: '1.0.0', builtin: true, hot: R.t('New'), ext: ['po', 'pot'], kind: R.t('Translation file'),
    blurb: R.t('Every text of a program beside its translation.'),
    long: R.t('Opens gettext translations (.po) and templates (.pot) as a table: each text of the program beside its translation, with its context, plural forms and the translator’s notes. See at a glance how much is translated, and filter what is missing or fuzzy. Read-only.'),
    feats: [R.t('Text and translation side by side'), R.t('What is missing or fuzzy'), R.t('Plural forms and context'), R.t('Search every text')] });
  SHOTS.sheet.unshift([R.t('Excel and LibreOffice sheets'), 'workbook']);
  SHOTS.mail.push([R.t('Outlook messages'), 'msg'], [R.t('A whole mailbox'), 'mbox']);
  SHOTS.markup = [[R.t('Read as a document'), 'markup'], [R.t('BibTeX references'), 'bib']];
  SHOTS.gettext = [[R.t('Text and translation side by side'), 'po']];
}
R.MODS.forEach(m => { m.shots = SHOTS[m.id] || []; });
R.CAT = {
  docs: { t: R.t('Documents'), ic: 'doc', p: R.t('Read and edit documents, books and emails.') },
  media: { t: R.t('Images and media'), ic: 'img', p: R.t('Photos, music, videos, 3D models and fonts, instantly.') },
  data: { t: R.t('Data'), ic: 'sheet', p: R.t('CSV tables, JSON, databases and archives.') },
  code: { t: R.t('Code'), ic: 'code', p: R.t('A lightweight editor and tools for developers.') },
};
R.HERO = [
  { mod: 'md', eyebrow: R.t('Included'), title: R.t('Your notes on a real sheet'), sub: R.t('Markdown on a continuous sheet or as A4 pages, in Night, Paper or Sepia. Edit with one click.'), shot: 'md' },
  { mod: 'code', eyebrow: R.t('Included'), title: R.t('An editor for every language'), sub: R.t('16 languages with their colors and line numbers, plus text, logs and configuration.'), shot: 'codeLangs' },
  { mod: 'pdf', eyebrow: R.t('New · included'), title: R.t('Your PDFs, without heavy software'), sub: R.t('Open them instantly, search, highlight, sign and print, all drawn by StellarVisor itself.'), shot: 'page' },
  { mod: 'doc', eyebrow: R.t('New · included'), title: R.t('Word without Word'), sub: R.t('Read .docx as A4 pages and edit the basics (size, color, styles, margins) on the same sheet.'), shot: 'doc' },
  { mod: 'book', eyebrow: R.t('New · included'), title: R.t('Your books, right where you left them'), sub: R.t('EPUB with book typography, in Night, Paper or Sepia, with its table of contents and its cover.'), shot: 'book' },
  { mod: 'mail', eyebrow: R.t('New · included'), title: R.t('Emails without trackers'), sub: R.t("Open a saved .eml with its attachments; images from the internet aren't loaded."), shot: 'mail' },
  { mod: 'video', eyebrow: R.t('New · included'), title: R.t('Your music and your films, right here'), sub: R.t('A song with its waveform and its lyrics, a film with its subtitles: no other app needed.'), shot: 'video' },
  { mod: 'img', eyebrow: R.t('Included'), title: R.t('Your photos, instantly'), sub: R.t('PNG, JPG, WebP, AVIF and SVG. Move from one to the next with the arrow keys.'), shot: 'photo' },
];
R.SHELVES = [
  { t: R.t('Built-in'), p: R.t('Included with StellarVisor, ready to open'), ids: ['md', 'pdf', 'doc', 'book', 'mail', 'code', 'mermaid', 'log', 'json', 'sheet', 'sqlite', 'img', 'audio', 'video', 'zip', 'font', '3d', 'subs', 'ical', 'vcard'] },
  { t: R.t('For reading'), p: R.t('Documents, books and emails, on a real sheet'), ids: ['md', 'doc', 'pdf', 'book', 'mail'] },
  { t: R.t('Data and code'), p: R.t('For anyone who works with text files, tables and databases'), ids: ['code', 'mermaid', 'log', 'json', 'sheet', 'sqlite', 'zip', 'ical', 'vcard'] },
  { t: R.t('Images and media'), p: R.t('Take a look before opening another app'), ids: ['img', 'audio', 'video', '3d', 'font', 'subs'] },
];
R.TOP = ['md', 'pdf', 'doc', 'code', 'img', 'audio', 'video', 'json', 'sheet', 'zip', 'book', 'mail', 'mermaid', 'log', 'sqlite', 'font', '3d', 'subs', 'ical', 'vcard'];
/* developer and system files: on the shelves, after the others */
R.SHELVES[0].ids.push('diff', 'cert', 'exe', 'evtx', 'mht', 'prof'); R.SHELVES[1].ids.push('mht'); R.SHELVES[2].ids.push('diff', 'cert', 'exe', 'evtx', 'prof');
R.TOP.push('diff', 'cert', 'exe', 'evtx', 'mht', 'prof');
/* 3D printing (js/gcode.js) on the shelves */
R.SHELVES[0].ids.push('gcode'); R.SHELVES[3].ids.push('gcode'); R.TOP.push('gcode');
/* office, notebooks and money: on the shelves, after the others */
R.SHELVES[0].ids.push('slides', 'notebook', 'bank', 'invoice'); R.SHELVES[1].ids.push('slides'); R.SHELVES[2].ids.push('notebook', 'bank', 'invoice');
R.TOP.push('slides', 'notebook', 'bank', 'invoice');
/* MIDI, shortcuts and torrents: on the shelves, after the others */
R.SHELVES[0].ids.push('midi', 'shortcut', 'torrent'); R.SHELVES[2].ids.push('shortcut', 'torrent'); R.SHELVES[3].ids.push('midi');
R.TOP.push('midi', 'shortcut', 'torrent');
/* data, maps, network and games: on the shelves, after the others */
R.SHELVES[0].ids.push('jsonl', 'har', 'plist', 'reg', 'geo', 'pcap', 'pgn'); R.SHELVES[2].ids.push('jsonl', 'har', 'plist', 'reg', 'geo', 'pcap'); R.SHELVES[3].ids.push('geo', 'pgn');
R.TOP.push('geo', 'jsonl', 'har', 'plist', 'reg', 'pcap', 'pgn');
/* documents in a markup of their own and translations, on the shelves */
R.SHELVES[0].ids.push('markup', 'gettext'); R.SHELVES[1].ids.push('markup'); R.SHELVES[2].ids.push('gettext');
R.TOP.push('markup', 'gettext');
R.modById = id => R.MODS.find(m => m.id === id);
/* each extension's viewer, the first in the catalog that lists it (made at the first look-up, once the catalog is
   whole; it is asked several times for every file of a listing) */
let EXT_MOD = null;
const modOfExt = e => {
  if (!EXT_MOD) { EXT_MOD = new Map(); for (const m of R.MODS) for (const x of m.ext) if (!EXT_MOD.has(x)) EXT_MOD.set(x, m); }
  return EXT_MOD.get(e);
};
R.modFor = name => { const e = R.ext(name), n = String(name).toLowerCase(); return modOfExt(e) || (n.startsWith('.') ? modOfExt(n.slice(1)) : null) || null; };
R.BUILTIN = new Set(R.MODS.filter(m => m.builtin).map(m => m.id));
/* how the reader shows a file (md: the sheet, code: lines and colours, json: a tree, table, image, pdf, docx, zip,
   epub, comic, font, mail, model, db, log, diagram, subs, ical, vcard, audio, video); null: its viewer doesn't open it yet */
R.kindFor = name => {
  if (/\.speedscope\.json$/i.test(String(name))) return 'prof';  /* a speedscope file is JSON with a name of its own (js/prof.js) */
  const e = R.ext(name), m = R.modFor(name); if (!m || !m.builtin) return null;
  if (m.id === 'md') return 'md';
  if (m.id === 'img') return 'image';
  if (m.id === 'pdf') return 'pdf';
  if (m.id === 'doc') return e === 'docx' ? 'docx' : null;
  if (m.id === 'zip') return 'zip';  /* ZIP by js/docx.js, the others by js/archive.js */
  if (m.id === 'book') return /^cb[zr7t]$/.test(e) ? 'comic' : 'epub';
  if (m.id === 'font') return 'font';
  if (m.id === 'mail') return e === 'eml' ? 'mail' : null;
  if (m.id === '3d') return e === 'stl' || e === 'obj' ? 'model' : null;
  if (m.id === 'sqlite') return 'db';
  if (m.id === 'log') return 'log';
  if (m.id === 'mermaid') return 'diagram';
  if (m.id === 'subs' || m.id === 'ical' || m.id === 'vcard') return m.id;
  if (m.id === 'audio' || m.id === 'video') return m.id;  /* streamed, never read as bytes (js/audio.js, js/video.js) */
  if (/^(diff|cert|exe|evtx|mht|prof)$/.test(m.id)) return m.id;  /* developer and system files, read as bytes by their own viewers */
  if (/^(slides|notebook|bank|invoice)$/.test(m.id)) return m.id;  /* office, notebooks and money, read as bytes by their own viewers */
  if (m.id === 'sheet') return ['csv', 'tsv'].includes(e) ? 'table' : null;
  if (m.id === 'json') return e === 'json' || e === 'jsonc' ? 'json' : 'code';
  return 'code';
};
/* .3mf is a 3D model (js/model.js); G-code has its own viewer (js/gcode.js) */
{
  const before = R.kindFor;
  R.kindFor = name => { const e = R.ext(name), m = R.modFor(name); return e === '3mf' ? 'model' : m && m.id === 'gcode' ? 'gcode' : before(name); };
}
/* glTF, PLY and OFF are 3D models (js/mesh.js); MIDI, shortcuts and torrents have viewers of their own */
{
  const before = R.kindFor;
  R.kindFor = name => { const e = R.ext(name), m = R.modFor(name); return m && m.id === '3d' && /^(gltf|glb|ply|off)$/.test(e) ? 'model' : m && /^(midi|shortcut|torrent)$/.test(m.id) ? m.id : before(name); };
}
/* workbooks (js/workbook.js), every word processor's document in the Word reader (js/odt.js), Outlook messages and
   mailboxes (js/msg.js, js/mbox.js), and markup documents and translations (js/markup.js) */
{
  const before = R.kindFor;
  R.kindFor = name => {
    const e = R.ext(name), m = R.modFor(name), id = m && m.builtin ? m.id : '';
    if (id === 'sheet' && e !== 'csv' && e !== 'tsv') return 'workbook';
    if (id === 'doc') return 'docx';
    if (id === 'mail') return e === 'mbox' || e === 'mbx' ? 'mbox' : 'mail';
    if (id === 'markup' || id === 'gettext') return 'markup';
    return before(name);
  };
}

/* the Code viewer's languages: [id, name, badge, size in MB, extensions] */
R.LANGS = [
  ['py', 'Python', 'Py', .31, ['py']], ['rs', 'Rust', 'Rs', .42, ['rs']], ['js', 'JavaScript', 'JS', .28, ['js']],
  ['ts', 'TypeScript', 'TS', .36, ['ts']], ['c', R.t('C and C++'), 'C', .47, ['c', 'cpp', 'h']], ['cs', 'C#', 'C#', .33, ['cs']],
  ['java', 'Java', 'Jv', .29, ['java']], ['go', 'Go', 'Go', .22, ['go']], ['html', 'HTML', '<>', .19, ['html']],
  ['css', 'CSS', '{}', .15, ['css']], ['sql', 'SQL', 'SQ', .21, ['sql']], ['sh', R.t('Bash and PowerShell'), '>_', .26, ['sh', 'ps1']],
  ['lua', 'Lua', 'Lu', .12, ['lua']], ['php', 'PHP', 'Ph', .27, ['php']], ['kt', 'Kotlin', 'Kt', .3, ['kt']], ['swift', 'Swift', 'Sw', .32, ['swift']],
];
R.LANG_TONE = ['amber', 'coral', 'sun', 'ice', 'steel', 'mint', 'coral', 'ice', 'coral', 'ice', 'amber', 'mint', 'ice', 'steel', 'sun', 'coral'];
/* more languages in the Code viewer (their colours in js/markdown.js), and the build and schema files developers keep
   beside their code: Dockerfile, Makefile and CMakeLists.txt are known by their whole name */
{
  R.LANGS.push(['rb', 'Ruby', 'Rb', .1, ['rb']], ['dart', 'Dart', 'Da', .1, ['dart']], ['scala', 'Scala', 'Sc', .1, ['scala', 'sc', 'sbt']], ['r', 'R', 'R', .1, ['r']],
    ['julia', 'Julia', 'Jl', .1, ['jl']], ['zig', 'Zig', 'Zg', .1, ['zig', 'zon']], ['haskell', 'Haskell', 'Hs', .1, ['hs', 'lhs']], ['elixir', 'Elixir', 'Ex', .1, ['ex', 'exs']],
    ['erlang', 'Erlang', 'Er', .1, ['erl', 'hrl']], ['clojure', 'Clojure', 'Cj', .1, ['clj', 'cljs', 'cljc', 'edn']], ['perl', 'Perl', 'Pl', .1, ['pl', 'pm']],
    ['objc', 'Objective-C', 'OC', .1, ['m', 'mm']], ['matlab', 'MATLAB', 'Ml', .1, ['m']], ['fsharp', 'F#', 'F#', .1, ['fs', 'fsi', 'fsx']], ['groovy', 'Groovy', 'Gr', .1, ['groovy', 'gradle']],
    ['vb', 'Visual Basic', 'VB', .1, ['vb', 'vbs', 'bas']], ['fortran', 'Fortran', 'F', .1, ['f90', 'f', 'f77', 'f95', 'f03', 'f08', 'for']], ['asm', R.t('Assembly'), 'As', .1, ['asm', 's', 'nasm']],
    ['nim', 'Nim', 'Nm', .1, ['nim', 'nims', 'nimble']], ['ocaml', 'OCaml', 'ML', .1, ['ml', 'mli']], ['solidity', 'Solidity', 'So', .1, ['sol']], ['pascal', 'Pascal', 'Pa', .1, ['pas', 'dpr']],
    ['gdscript', 'GDScript', 'Gd', .1, ['gd']], ['verilog', 'Verilog', 'Vl', .1, ['v', 'sv', 'svh']], ['vhdl', 'VHDL', 'VH', .1, ['vhd', 'vhdl']], ['ada', 'Ada', 'Ad', .1, ['adb', 'ads']],
    ['bat', 'Batch', 'Bt', .1, ['bat', 'cmd']], ['proto', 'Protocol Buffers', 'Pb', .1, ['proto']], ['graphql', 'GraphQL', 'GQ', .1, ['graphql', 'gql']],
    ['hcl', 'Terraform', 'Tf', .1, ['tf', 'tfvars', 'hcl']], ['nix', 'Nix', 'Nx', .1, ['nix']], ['docker', 'Dockerfile', 'Dk', .1, ['dockerfile']], ['make', 'Makefile', 'Mk', .1, ['mk', 'mak']],
    ['cmake', 'CMake', 'CM', .1, ['cmake']]);
  const code = R.MODS.find(m => m.id === 'code'), known = new Set(R.MODS.flatMap(m => m.ext));
  for (const l of R.LANGS) for (const e of l[4]) if (!known.has(e)) { code.ext.push(e); known.add(e); }
  /* project and configuration files, coloured as the closest language (XML, INI) */
  for (const e of ['vue', 'svelte', 'astro', 'psm1', 'psd1', 'csproj', 'vbproj', 'fsproj', 'vcxproj', 'props', 'targets', 'sln', 'properties', 'editorconfig', 'gitattributes', 'dockerignore', 'npmrc', 'tscn', 'tres']) if (!known.has(e)) { code.ext.push(e); known.add(e); }
  code.long = R.t('Opens code and text with the colors of its language and line numbers: 50 languages, plus plain text, logs and configuration. Switch to editing with one click and save with Ctrl S.');
  code.feats[0] = R.t('50 languages in color');
  code.feats.push(R.t('Dockerfile, Makefile, Terraform and more'));
  SHOTS.code[1][0] = R.t('50 languages');
  R.HERO.find(h => h.mod === 'code').sub = R.t('50 languages with their colors and line numbers, plus text, logs and configuration.');
}
/* a file known by its whole name (Dockerfile, Makefile, CMakeLists.txt...) is code */
{
  const NAMED = /^(?:(?:docker|container)file(?:\.[\w.-]+)?|(?:gnu)?makefile|jenkinsfile|vagrantfile|gemfile|rakefile|podfile|procfile|justfile)$/i;
  const named = name => NAMED.test(String(name).replace(/^.*[\\/]/, ''));
  const kindBefore = R.kindFor, modBefore = R.modFor;
  R.kindFor = name => named(name) ? 'code' : kindBefore(name);
  R.modFor = name => named(name) ? R.modById('code') : modBefore(name);
}
/* data, maps, network and games: each read as bytes by its own viewer (js/jsonl.js, har.js, plist.js, reg.js, geo.js,
   pcap.js, pgn.js) */
{
  const OWN = new Set(['jsonl', 'har', 'plist', 'reg', 'geo', 'pcap', 'pgn']), before = R.kindFor;
  R.kindFor = name => { const m = R.modFor(name); return m && OWN.has(m.id) ? m.id : before(name); };
}

/* ---------- the sample disk (its names stay as they are: other code looks them up) ---------- */
let nid = 0;
const toBytes = s => { const m = /([\d,.]+)\s*(B|KB|MB|GB)/.exec(s || ''); return m ? parseFloat(m[1].replace(',', '.')) * { B: 1, KB: 1024, MB: 1048576, GB: 1073741824 }[m[2]] : 0; };
/* '1,4 MB' shown in the language's own way (1.4 MB in English) */
const sizeText = s => { const m = /^([\d,]+)\s*(\w+)$/.exec(s || ''); return m ? `${R.num(parseFloat(m[1].replace(',', '.')), (m[1].split(',')[1] || '').length)} ${m[2]}` : s; };
/* when a sample file was last changed */
const A = {
  min: n => R.t('{n} min ago', { n }), h: n => R.t('{n} h ago', { n }), days: n => R.t('{n} days ago', { n }),
  today: () => R.t('today'), todayAt: time => R.t('today, {time}', { time }), yesterday: () => R.t('yesterday'),
  mon: () => R.t('Mon'), tue: () => R.t('Tue'), wed: () => R.t('Wed'), thu: () => R.t('Thu'), fri: () => R.t('Fri'), sat: () => R.t('Sat'), sun: () => R.t('Sun'),
  sep: () => R.t('Sep'), oct: () => R.t('Oct'),
};
const f = (name, size, ago) => ({ id: ++nid, name, size: sizeText(size), ago, dir: false, bytes: toBytes(size) });
const d = (name, children, ic) => ({ id: ++nid, name, children, ic, dir: true });
R.TREE = d('This PC', [
  d('Desktop', [f('Shopping list.md', '2 KB', A.min(20)), f('screenshot-2026-11-28.png', '1,4 MB', A.yesterday()),
    f('final-presentation.pdf', '6,8 MB', A.yesterday()), f('installer.exe', '84 MB', A.days(3))], 'desk'),
  d('Documents', [
    d('Projects', [
      d('StellarVisor', [f('README.md', '6 KB', A.h(1)), f('roadmap.md', '3 KB', A.today()), f('design-notes.md', '4 KB', A.yesterday()),
        f('main.rs', '2 KB', A.today()), f('Cargo.toml', '1 KB', A.today()), f('tauri.conf.json', '2 KB', A.today()),
        f('architecture.md', '3 KB', A.today()), f('release-flow.mmd', '1 KB', A.today())]),
      d('Personal website', [f('index.html', '8 KB', A.mon()), f('styles.css', '5 KB', A.mon()), f('app.js', '11 KB', A.mon())]),
    ]),
    d('University', [f('Thesis - draft 3.docx', '412 KB', A.yesterday()), f('Bibliography.md', '9 KB', A.tue()),
      f('Results.csv', '2,1 MB', A.tue()), f('analysis.py', '6 KB', A.tue())]),
    f('Welcome.md', '3 KB', A.min(5)), f('Meeting notes.md', '4 KB', A.todayAt('09:12')), f('Quarterly report.pdf', '3,2 MB', A.h(1)),
    f('Rental agreement.docx', '96 KB', A.mon()), f('Budget 2027.xlsx', '180 KB', A.yesterday()), f('november-sales.csv', '740 KB', A.yesterday()),
    f('config.json', '3 KB', A.today()), f('trip-photos.zip', '212 MB', A.sat()), f('Contacts.vcf', '24 KB', A.mon()),
  ], 'docs'),
  d('Downloads', [f('User manual.pdf', '8,4 MB', A.today()), f('Lighthouse tales.epub', '1,1 MB', A.sun()), f('Star Harbor 01.cbz', '24 MB', A.sat()), f('Invoice 0042.eml', '220 KB', A.fri()),
    f('Unbounded.woff2', '48 KB', A.thu()), f('server.log', '1,6 GB', A.today()), f('inventory.sqlite', '18 MB', A.wed()),
    f('gear.stl', '3,9 MB', A.wed()), f('open-data.csv', '96 MB', A.tue()), f('Night train.srt', '42 KB', A.today()), f('Team calendar.ics', '8 KB', A.yesterday())], 'down'),
  d('Pictures', [f('Beach sunset.jpg', '4,2 MB', A.sat()), f('Nebula.png', '7,9 MB', A.fri()), f('Mountains.heic', '2,6 MB', A.fri()),
    f('Logo.svg', '12 KB', A.thu()), f('Portrait.webp', '640 KB', A.wed()), f('City at night.jpg', '5,1 MB', A.tue()),
    f('IMG_20260814_193512.jpg', '3,8 MB', A.sat())], 'pics'),
  /* the players make their own samples (R.audio.sample, R.video.sample): these files have no bytes */
  d('Music', [f('Night drive.mp3', '8,4 MB', A.sun())]),
  d('Videos', [f('Harbor timelapse.mp4', '64 MB', A.sat())]),
  d('Data (D:)', [d('Backup 2026', [f('october-backup.zip', '4,8 GB', A.oct()), f('list.txt', '1 KB', A.oct())]),
    f('Contacts.csv', '84 KB', A.sep()), f('Notes.md', '5 KB', A.sep())], 'drive'),
]);
/* developer and system files: their samples (each viewer makes its own bytes, R.<viewer>.sample; installer.exe on the
   Desktop is the Programs viewer's; petstore.yaml is an OpenAPI document, js/openapi.js) */
{
  const at = name => R.TREE.children.find(x => x.name === name).children;
  at('Downloads').push(f('fix-login.patch', '6 KB', A.today()), f('example.org.crt', '2 KB', A.mon()), f('Application.evtx', '1,1 MB', A.yesterday()),
    f('Saved article.mht', '310 KB', A.thu()), f('page-load.cpuprofile', '880 KB', A.tue()));
  R.TREE.children.find(x => x.name === 'Documents').children[0].children[0].children.push(f('petstore.yaml', '5 KB', A.today()));
}
/* a camera RAW in Pictures and a print in Downloads (R.gcode.sample; the RAW is painted like the other pictures) */
R.TREE.children.find(c => c.name === 'Pictures').children.push(f('DSC_0412.NEF', '24 MB', A.sat()));
R.TREE.children.find(c => c.name === 'Downloads').children.push(f('Vase.gcode', '6,8 MB', A.mon()));
/* office, notebooks and money: their samples (R.slides.sample, R.ipynb.sample, R.bank.sample, R.invoice.sample; the
   invoice in XML is in R.DOCS, js/office.js) */
{
  const at = name => R.TREE.children.find(x => x.name === name).children;
  at('Documents').push(f('Reading report Q4.pptx', '1,2 MB', A.today()), f('Invoice RE-2026-0412.xml', '9 KB', A.mon()), f('Statement Sep-Nov 2026.ofx', '14 KB', A.yesterday()));
  R.TREE.children.find(x => x.name === 'Documents').children[1].children.push(f('reading-habits.ipynb', '84 KB', A.tue()));
}
/* MIDI, shortcuts and torrents: their samples (R.midi.sample, R.shortcut.sample, R.torrent.sample) */
{
  const at = name => R.TREE.children.find(x => x.name === name).children;
  at('Music').push(f('Little tune.mid', '2 KB', A.sun())); at('Desktop').push(f('StellarVisor.lnk', '2 KB', A.days(3))); at('Downloads').push(f('Harbor timelapse.torrent', '18 KB', A.sat()));
}
/* data, maps, network and games: their samples (R.jsonl.sample, R.har.sample, R.plist.sample, R.reg.sample,
   R.geo.sample, R.pcap.sample, R.pgn.sample) */
{
  const at = name => R.TREE.children.find(x => x.name === name).children;
  at('Documents').push(f('Lakes of Peñalara.gpx', '64 KB', A.sun()), f('Opera game.pgn', '1 KB', A.sat()));
  at('Downloads').push(f('server-log.jsonl', '38 KB', A.today()), f('page-load.har', '42 KB', A.yesterday()), f('Info.plist', '1 KB', A.mon()),
    f('dark-mode.reg', '2 KB', A.fri()), f('capture.pcap', '3 KB', A.thu()));
}
/* office files, mail and markup: their samples (R.workbook.sample makes Budget 2027.xlsx; R.docx.sample, R.msg.sample,
   R.mbox.sample and R.markup.sample the others) */
{
  const at = name => R.TREE.children.find(x => x.name === name).children, docs = at('Documents');
  docs.push(f('Meeting minutes.odt', '28 KB', A.today()), f('Cover letter.rtf', '36 KB', A.wed()), f('Trip planning.org', '3 KB', A.yesterday()));
  docs[1].children.push(f('Thesis - chapter 2.tex', '22 KB', A.tue()), f('References.bib', '14 KB', A.tue()));
  docs[0].children[0].children.push(f('install.rst', '4 KB', A.today()), f('release-notes.adoc', '5 KB', A.today()), f('es.po', '38 KB', A.yesterday()));
  at('Downloads').push(f('Release notes for Thursday.msg', '64 KB', A.today()), f('Travel.mbox', '2,4 MB', A.mon()));
}
(function link(n, p) { n.parent = p; if (n.dir) n.children.forEach(c => link(c, n)); })(R.TREE, null);
R.nodes = [];
(function walk(n) { R.nodes.push(n); if (n.dir) n.children.forEach(walk); })(R.TREE);
R.nodeById = id => R.nodes.find(n => n.id === +id);
R.nodeByName = name => R.nodes.find(n => n.name === name);
R.pathOf = n => { const p = []; for (let x = n; x; x = x.parent) p.unshift(x); return p; };

/* recent files: [name, when] */
R.RECENT = [['Welcome.md', A.min(5)], ['Quarterly report.pdf', A.h(1)], ['README.md', A.h(1)],
  ['Meeting notes.md', A.todayAt('09:12')], ['Budget 2027.xlsx', A.yesterday()], ['main.rs', A.yesterday()], ['Lighthouse tales.epub', A.sun()]];

/* subtitles, calendars and contacts make their own samples (R.subs.sample, R.ical.sample, R.vcard.sample) */
/* ---------- sample documents ---------- */
const T = '```';
/* the welcome guide in English; other languages have it whole in i18n/<lang>/guide.json */
const GUIDE_EN = `# Welcome to StellarVisor

A **very lightweight** reader and editor for your files. Everything starts in reading mode; when you want to change something, press **Edit** or \`Ctrl E\`, and save with \`Ctrl S\`.

> Each format is a viewer. They all come included, and each one will keep growing. Everything works offline.

## How it works

1. Open a file from Home, drag it onto the window or use \`Ctrl O\`. Double-clicking a file in Windows also opens it here.
2. On the left you have its folder, as a tree: move with the arrow keys and open with Enter. Below it, what you have open.
3. Read, edit and save. Nothing leaves your computer.

Drag the edge of the left panel to make it narrower, and hide it with \`Ctrl B\`. The sheet's full screen button leaves just the document.

## What it opens

| Viewer | Formats | Status |
| --- | --- | --- |
| Markdown | .md, .markdown | Included |
| Code and text | 50 languages, .txt | Included |
| JSON and data | .json, .yaml, .toml, .xml | Included |
| Tables | .csv, .tsv | Included |
| Images | .png, .jpg, .webp, .gif, .svg | Included: edit and crop them |
| Music | .mp3, .flac, .wav, .ogg, .m4a | Included: with its cover and lyrics |
| Videos | .mp4, .mkv, .webm, .mov | Included: with its subtitles |
| PDF | .pdf | Included: read, highlight and sign |
| Word | .docx | Included: read and edit the basics |
| Archives | .zip | Included: look inside and extract |
| Books | .epub, .cbz | Included: remembers where you left off |
| Fonts | .ttf, .otf, .woff2 | Included: with your text |
| Emails | .eml | Included: with their attachments |
| 3D models | .stl, .obj | Included: rotate and measure them |
| Databases | .sqlite, .db | Included: read-only |
| Logs | .log | Included: colors and filters by level |
| Subtitles | .srt, .vtt, .ass | Included: fix and sync them |
| Diagrams | .mmd | Included: Mermaid, drawn as you type |
| Calendars | .ics | Included: in your time zone |
| Contacts | .vcf | Included: with a QR code for each |
| Diffs and patches | .diff, .patch | Included: side by side, in colour |
| Certificates | .cer, .crt, .pem, .p7b, .csr | Included: valid or expired, at a glance |
| Programs | .exe, .dll, .sys | Included: looked into, never run |
| Event logs | .evtx | Included: filters and plain words |
| Web archives | .mht, .mhtml | Included: no scripts, no trackers |
| Profiles | .cpuprofile | Included: as a flame graph |
| 3D printing | .gcode | Included: layer by layer |
| Camera photos | .heic, RAW | Included: in Images |
| Presentations | .pptx, .ppsx, .potx, .odp | Included: notes, thumbnails and F5 to present |
| Jupyter notebooks | .ipynb | Included: code, tables and charts, nothing runs |
| Bank statements | .ofx, .qfx, .qif | Included: months, categories and CSV |
| Electronic invoices | .xml, .xsig | Included: UBL, CII, Facturae and CFDI, sums checked |
| JSON Lines | .jsonl, .ndjson | Included: a table you can search and sort |
| Web traffic | .har | Included: every request, its headers and timings |
| Property lists | .plist, .mobileconfig | Included: binary or XML, as a tree |
| Registry files | .reg | Included: what it would change, never imported |
| Maps | .gpx, .kml, .kmz, .geojson | Included: offline, with distance and climb |
| Network captures | .pcap, .pcapng | Included: packet by packet, nothing sent |
| Chess games | .pgn | Included: step through the moves |

## Colored code

The code viewer colors each language with the Stellar palette:

${T}rust
fn main() {
    let viewers = ["markdown", "code", "json"];
    for name in viewers.iter() {
        println!("Included: {}", name);
    }
}
${T}

## Task list

You can check the boxes right from the view:

- [x] Its own file explorer
- [x] Continuous sheet and A4 pages
- [x] PDF reader
- [x] Word document editor

## Shortcuts

- \`Ctrl K\` searches files, viewers and actions
- \`Ctrl E\` switches between reading and editing
- \`Ctrl S\` saves
- \`Ctrl F\` searches the document
- \`Ctrl P\` prints or saves as PDF
- \`Ctrl +\` and \`Ctrl −\` zoom the sheet in and out
- \`Ctrl ,\` opens settings (light mode, sounds, the sheet)
- \`Ctrl B\` hides or shows the left panel

---

Made with Rust and the same visual soul as StellarHub.
`;
R.guideText = () => (R.i18n && R.i18n.has('Welcome guide') ? R.t('Welcome guide') : GUIDE_EN);
R.DOCS = {
/* the guide keeps its sample name: other code looks it up as 'Welcome.md' */
get 'Welcome.md'() { return R.guideText(); },
'README.md': `# StellarVisor

An **extremely lightweight** file viewer and editor, with StellarHub's visual identity.

## Architecture

- **Interface:** HTML, CSS and JS with no frameworks, drawn by the system's webview (WebView2, WKWebView, WebKitGTK).
- **Engine:** Rust with Tauri 2. It reads the disk, opens the formats and signs the viewers.
- **Viewers:** included in the app; each one reads its format offline.

## Performance goals

| Measure | Goal |
| --- | ---: |
| Base installer | < 8 MB |
| Cold start | < 300 ms |
| Open a 1 MB .md | < 50 ms |
| Idle memory | < 120 MB |

## Structure

${T}
src/          interface (this preview)
src-tauri/    Rust engine (next step)
viewers/      one folder per viewer
${T}

## Build

${T}sh
cargo tauri dev     # development
cargo tauri build   # .msi/.exe, .dmg and AppImage installers
${T}
`,
'roadmap.md': `# Roadmap

## Stage 1 · The foundation

- [x] Design ported from StellarHub
- [x] Home screen with its own file explorer
- [x] Viewer library
- [x] Rust engine with Tauri 2
- [x] File association ("Open with")

## Stage 2 · First viewers

- [x] Markdown (preview)
- [x] Images
- [x] JSON and CSV
- [x] PDF

## Stage 3 · The hard part

- [x] Archives, which connect everything
- [x] Word documents
`,
'design-notes.md': `# Design notes

The style is **identical** to StellarHub: same tokens, same curves, same sounds.

## Colors

| Token | Use |
| --- | --- |
| \`--accent\` coral | the main action, the selection |
| \`--accent2\` ice | live data, focus, information |
| \`--ok\` mint | success, installed |
| \`--warn\` amber | attention, unsaved |

## Motion

- Arrivals decelerate (expo), controls settle (quint).
- No bounces: the springs are damped.
- Everything animates with \`transform\` and \`opacity\`, nothing else.

> Whatever moves only for decoration drops to a few frames per second when nobody touches anything.
`,
'Meeting notes.md': `# Product meeting

**Date:** November 29 · **Attendees:** design, engine, viewers

## Decisions

1. The first real viewer will be **Markdown**, because it tests the whole chain.
2. Viewers are signed with ed25519, just like StellarHub's updates.
3. The built-in explorer lives alongside the system file picker.

## To do

- [ ] Measure the cold start on a laptop with integrated graphics
- [ ] Try WebKitGTK on Linux in light mode
- [x] Choose the 16 languages for the code viewer
`,
'Shopping list.md': `# Shopping list

- [x] Coffee
- [ ] Oat milk
- [ ] Whole wheat bread
- [x] Fruit
- [ ] Something nice for the weekend
`,
'Bibliography.md': `# Bibliography

1. *Designing interfaces that stay out of the way*, chapter 3.
2. *Rust in practice*, on performance and memory.
3. The [Tauri](https://tauri.app) documentation.
`,
'Notes.md': `# Notes

Loose notes saved on drive **D:**.

- Large files are read in parts.
- The preview only draws what is on screen.
`,
};
/* sample files of the preview's disk, by name; anything else gets a small sample of its kind (R.docFor) */
Object.assign(R.DOCS, {
'config.json': `{
  "name": "StellarVisor",
  "version": "1.0.0",
  "window": { "width": 1320, "height": 840, "frame": false },
  "reader": {
    "sheet": "night",
    "pages": false,
    "zoom": 1,
    "outline": true
  },
  "viewers": ["markdown", "code", "json", "tables", "images", "pdf", "docx", "zip"],
  "upcoming": [
    { "id": "7z", "status": "on the way" },
    { "id": "msg", "status": "on the way" },
    { "id": "gltf", "status": "on the way" }
  ],
  "sounds": true,
  "lastOpened": null
}
`,
'tauri.conf.json': `{
  "productName": "StellarVisor",
  "version": "1.0.0",
  "identifier": "com.estebanarosemena.stellarvisor",
  "app": { "withGlobalTauri": true, "windows": [{ "width": 1320, "height": 840, "decorations": false }] },
  "bundle": { "active": true, "targets": "all" }
}
`,
'november-sales.csv': `Date,Region,Product,Units,Price,Total
2026-11-01,North,A5 notebook,120,3.50,420.00
2026-11-01,South,Blue pen,340,0.90,306.00
2026-11-02,Center,Planner 2027,45,12.00,540.00
2026-11-03,North,Blue pen,210,0.90,189.00
2026-11-04,East,Folder,80,2.40,192.00
2026-11-05,West,A4 notebook,95,4.80,456.00
2026-11-06,South,Planner 2027,60,12.00,720.00
2026-11-07,Center,Markers,150,1.75,262.50
2026-11-08,North,Folder,70,2.40,168.00
2026-11-09,East,A5 notebook,130,3.50,455.00
2026-11-10,West,Black pen,280,0.90,252.00
2026-11-11,South,Markers,90,1.75,157.50
2026-11-12,Center,A4 notebook,110,4.80,528.00
2026-11-13,North,Planner 2027,38,12.00,456.00
2026-11-14,East,Blue pen,400,0.90,360.00
2026-11-15,West,Folder,65,2.40,156.00
2026-11-16,South,A5 notebook,140,3.50,490.00
2026-11-17,Center,Planner 2027,52,12.00,624.00
2026-11-18,North,Markers,175,1.75,306.25
2026-11-19,East,A4 notebook,88,4.80,422.40
2026-11-20,West,Planner 2027,41,12.00,492.00
2026-11-21,South,Black pen,260,0.90,234.00
2026-11-22,Center,Folder,95,2.40,228.00
2026-11-23,North,A4 notebook,102,4.80,489.60
2026-11-24,East,Markers,130,1.75,227.50
2026-11-25,West,A5 notebook,115,3.50,402.50
2026-11-26,South,Folder,72,2.40,172.80
2026-11-27,Center,Blue pen,360,0.90,324.00
2026-11-28,North,Planner 2027,49,12.00,588.00
`,
'main.rs': `// StellarVisor · the engine: reads the disk and opens files.
use std::fs;
use std::path::PathBuf;

/// Reads a text of up to 64 MB; a BOM at the start is removed.
fn read(path: &PathBuf) -> Result<String, String> {
    let bytes = fs::read(path).map_err(|e| e.to_string())?;
    let text = String::from_utf8_lossy(&bytes).into_owned();
    Ok(text.trim_start_matches('\\u{feff}').to_string())
}

fn main() {
    let path = PathBuf::from("Welcome.md");
    match read(&path) {
        Ok(text) => println!("{} characters", text.len()),
        Err(e) => eprintln!("Could not read it: {}", e),
    }
}
`,
'Cargo.toml': `[package]
name = "stellarvisor"
version = "1.0.0"
edition = "2021"

[dependencies]
tauri = { version = "2", features = [] }
serde = { version = "1", features = ["derive"] }

# small and fast
[profile.release]
lto = true
opt-level = "s"
strip = true
`,
'analysis.py': `"""Summary of the experiment's results."""
import csv
from statistics import mean

def load(path):
    with open(path, encoding="utf-8") as f:
        return [float(row["value"]) for row in csv.DictReader(f, delimiter=";")]

def summary(values):
    return {"n": len(values), "mean": round(mean(values), 3), "max": max(values)}

if __name__ == "__main__":
    data = load("Results.csv")
    print(summary(data))  # {'n': 24, 'mean': 0.512, 'max': 0.91}
`,
'Results.csv': `sample;group;value;valid
1;A;0.41;yes
2;A;0.52;yes
3;B;0.47;yes
4;B;0.91;no
5;A;0.38;yes
6;C;0.66;yes
7;C;0.59;yes
8;B;0.44;yes
9;A;0.50;yes
10;C;0.73;yes
`,
'open-data.csv': `town,population,area_km2,altitude_m
Northbridge,182340,96.4,412
Old Harbor,54210,31.2,8
High Valley,23980,140.7,1210
San Esteban,8740,22.5,640
Starfield,121030,68.9,95
Clearwater,15620,77.3,302
`,
'Contacts.csv': `name,email,phone
Ana Ruiz,ana@example.com,555 0101
Luis Pérez,luis@example.com,555 0102
Marta Gil,marta@example.com,555 0103
`,
'index.html': `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>My website</title>
  <link rel="stylesheet" href="styles.css">
</head>
<body>
  <!-- the hero -->
  <main class="hero">
    <h1>Hi, I'm Esteban</h1>
    <a href="#projects" class="btn">See my projects</a>
  </main>
  <script src="app.js"></script>
</body>
</html>
`,
'styles.css': `/* the site's colors */
:root { --coral: #FF7A66; --ice: #9ED6FF; }
body { margin: 0; font-family: system-ui, sans-serif; background: #060A14; color: #E9EEF7; }
.hero { min-height: 80vh; display: grid; place-items: center; }
.btn { padding: 10px 18px; border-radius: 999px; background: var(--coral); color: #1C0A06; }
`,
'app.js': `// the hero comes alive on load
const hero = document.querySelector('.hero');
const greetings = ['Hi', 'Hello', 'Welcome'];

function greet(i = 0) {
  hero.querySelector('h1').textContent = \`\${greetings[i % greetings.length]}, I'm Esteban\`;
  setTimeout(() => greet(i + 1), 3000);
}

window.addEventListener('load', () => greet());
`,
'server.log': `2026-11-29 08:00:01 INFO  Server started on port 8080
2026-11-29 08:00:02 INFO  Connected to the database
2026-11-29 08:05:14 INFO  GET /api/files 200 (12 ms)
2026-11-29 08:05:15 WARN  Slow response: GET /api/search 840 ms
2026-11-29 08:07:40 INFO  GET /api/viewers 200 (4 ms)
2026-11-29 08:12:03 ERROR Could not open backup.db: file is locked
2026-11-29 08:12:04 INFO  Retrying in 5 s
2026-11-29 08:12:09 INFO  backup.db opened
2026-11-29 09:00:00 INFO  Scheduled task: cleaning up temporary files
`,
'list.txt': `Things for the October backup
- the trip photos
- the university documents
- the projects folder
`,
});
R.docFor = name => {
  if (R.DOCS[name]) return R.DOCS[name];
  const e = R.ext(name), base = name.replace(/\.[^.]+$/, '');
  if (e === 'json') return `{\n  "name": ${JSON.stringify(base)},\n  "sample": true\n}\n`;  /* (a name with a quote made a broken sample) */
  if (e === 'csv') return 'column,value\none,1\ntwo,2\n';
  if (['md', 'markdown'].includes(e)) return `# ${base}\n\nA sample file from the preview.\n`;
  return `${base}\n\nA sample file from the preview.\n`;
};
})();
