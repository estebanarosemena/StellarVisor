StellarVisor 2.2.0: twelve new viewers and almost two hundred more kinds of file (43 viewers, more than 350 kinds), and two more review rounds over everything.

- Office: Excel and LibreOffice workbooks, OpenDocument, RTF and old Word files, Outlook messages and mailboxes, LaTeX, reStructuredText, AsciiDoc, Org, BibTeX and gettext translations.
- Archives, pictures and sound: 7z, RAR, TAR, GZ, ISO and CAB browsed like ZIP files; TIFF with its pages and Photoshop with its layers; AIFF, playlists and MIDI as a piano roll you can hear.
- Data and more: JSON Lines, HTTP archives, property lists, network captures, offline maps (GPX, KML, GeoJSON), chess games, 3D glTF/PLY/OFF, and code coloured in 50 languages.
- Read without running anything: Windows shortcuts with hidden commands pointed out, torrents, and registry files before you import them.
- Safer and faster: crafted files can no longer change the app's own objects or freeze it, playlists never reach network shares, and many big files open in a fraction of the time.

Everything is listed in the CHANGELOG.

From 2.1.0: four deep review rounds over the whole app. Big files open much faster, damaged or crafted files can no longer freeze it, and the updater explains problems in your language.

- Faster: long books show their first page in about 2 s (was 16), a 435-page Word document opens in 7 s (was 16), big CSV tables, archives, bank statements, invoices and contacts open many times faster, and start-up does less work.
- Safer: crafted pictures, fonts, databases, 3D models, event logs, certificates and programs are read in bounded time and memory; CSV exports neutralise spreadsheet formulas; with automatic checks off, Settings no longer contacts GitHub.
- Fixed: if one part of the app fails to load, StellarVisor still opens; Word copies keep footnotes and cell shading; books reopen at the exact line; music tags, frame-by-frame video, databases, calendars and e-mail names are read right.
- Keyboard and screen readers: no buttons inside buttons, the video timeline and volume take Tab, and Ctrl shortcuts work over every viewer.

Everything is listed in the CHANGELOG.

From 2.0.0: eleven new viewers, photos from phones and cameras, charts, and three deep review rounds. Thirty-one viewers for more than 160 kinds of file.

- Presentations with a slide show, Jupyter notebooks, bank statements and electronic invoices whose sums are checked.
- Diffs, certificates, Windows programs (who signed them), event logs, saved web pages, API references and CPU profiles.
- iPhone photos (HEIC) decoded by Windows, camera RAW previews, G-code layer by layer, .3mf models, and charts in tables.
- Well over a hundred fixes: shortcuts, two windows at once, Linux, security, keyboard and screen readers, translations.
- No sound when it closes, and animations follow Windows' reduce motion.

From 1.20.0: music and video. Songs with their waveform, tags, lyrics and the folder as a playlist; videos with subtitles, chapters, frame by frame and picture-in-picture, streamed from the disk.

From 1.19.0: zoom pictures with the mouse wheel and drag them around; a picture opened from Windows shapes the window to it.

From 1.18.1: a new logo, the sheet as the planet inside its ring.

From 1.18.0: comics, Kindle books, subtitles, calendars, contacts, photo privacy and Mermaid diagrams.

- Comics (.cbz, .cbr, .cb7) with two-page spreads and manga mode; Kindle (.mobi, .azw3) and FictionBook books.
- Subtitles you can re-time and convert; calendars (.ics) by month and agenda; contacts (.vcf) as cards, to CSV or a QR code.
- Photo privacy: see what a photo reveals (location, camera, serial) and save a clean copy.
- Mermaid diagrams in Markdown and in .mmd files. 99 kinds of file in all.

From 1.17.1: opening a file while StellarVisor is open no longer freezes it; the store lists the most popular viewers first.

From 1.17.0: updates like StellarHub's, an image editor, and PDF thumbnails.

- StellarVisor updates itself from GitHub: fixes wait in Settings, new features install at the next start, big versions ask first. Every update is signed.
- Edit photos: pencil, pen, markers, highlighter, shapes and text; 15 adjustments, 12 filters, crop and rotate; saving makes an edited copy.
- File Explorer shows each PDF's first page as its thumbnail.

From 1.16.0: our own PDF reader, PDF editing, and an installer that asks file by file.

- PDFs on real sheets, sharp at any zoom, with search, bookmarks and the right page count.
- Edit a PDF: change its text, highlight, add text boxes, draw and sign; saving makes an edited copy. Night, Paper and Sepia for PDFs too.
- The installer lets you pick which kinds of file open with StellarVisor (PDF, Word and Markdown by default), and StellarVisor now shows in Open with.
- Files opened from Windows open in focus mode; sounds everywhere, like StellarHub; a faster start.

From 1.15.1: a small fix to the Community's cards.

From 1.15.0: the Community, and an installer like StellarHub's.

- Community viewers made by other people, with stars and comments, each running in a sandbox.
- A new Windows installer in eight languages, with an icon for each kind of file. A portable program too.
- StellarVisor's sounds show under its own name in the volume mixer.

From StellarVisor 1.14.0: StellarReader is now StellarVisor, in eight languages.

- Modules are now viewers, and the store is the Viewer store.
- English, Español, Português (Brasil), Italiano, Français, 简体中文, 日本語 and Русский, following Windows by default.
- Settings like StellarHub's: themes, custom colors, interface size, background, animation and sound groups.
- A new app identity: uninstall StellarReader if you had it.

From 1.13.0: a new layout.

- The panel on the left follows the screen: pinned and places on Home, the document's folder as a tree in the reader, the store's sections in the store; what is open stays below.
- The document is a white sheet on a light desk, with one bar for the file and its tools.
- Home shows where you left off and your recent files; the store opens on Installed.
- Windows remember their size and place; files from Windows open without the start sound.

From 1.12.8: settings, in their place.

- Restoring the settings resets the explorer too; indicators keep their size; a sharp sky on any monitor.

From 1.12.7: sturdier settings and sound.

- Damaged settings fall back to defaults; the first click sounds; progress messages stay.

From 1.12.6: small fixes.

- Editing Markdown, the outline lands on the right heading when titles repeat.

From 1.12.5: resting, done right.

- Fixes to 1.12.4's resting loop: never twice at once, never stuck awake, smooth shooting stars.

From 1.12.4: StellarVisor rests when you do.

- Idle, it draws nothing and does no work: the CPU it used while idle dropped by about two thirds.

From 1.12.3: the interface's texts, read through.

- Nothing promises what is not there, and each thing has one name.

From 1.12.2: safer Markdown links, and fixes after the renderer rewrite.

- A link that hides `javascript:` behind HTML entities is plain text, also in exported HTML.
- Headings in quotes reach the outline; exported pages keep alerts and footnotes.

From 1.12.1: Markdown footnotes.

- Footnotes (`[^1]`) are numbered, listed at the end and linked both ways.

From 1.12.0: Markdown reads as GitHub shows it.

- Lists with code blocks inside, numbered lists that keep their numbers, inline HTML and entities, reference links,
  bare addresses, `===` headings, escapes, nested emphasis and GitHub's coloured alerts.
- A malformed heading can no longer freeze the app.
- From 1.11: edit Word documents, a content security policy, and StellarVisor writes only where you decided.

**Install:** the `_x64-setup.exe` below (Windows, no administrator needed) or the portable `.exe`; `.deb` or
`.AppImage` for Linux. Everything is in [CHANGELOG.md](https://github.com/estebanarosemena/StellarVisor/blob/main/CHANGELOG.md).
