# Changelog

All notable changes to StellarVisor. Versions follow [Semantic Versioning](https://semver.org): small fixes are
patches (1.0.x), new things and medium changes are minor versions (1.x.0), and a big step is a major version (2.0.0).

## [2.2.0] - 2026-12-05

Twelve new viewers and almost two hundred more kinds of file (43 viewers, more than 350 kinds): Excel and LibreOffice
workbooks, Outlook messages and mailboxes, OpenDocument, RTF and old Word files, 7z, RAR and TAR archives, TIFF and
Photoshop pictures, MIDI, maps, network captures, chess games and fifty code languages. And two more review rounds,
from new angles: real-world files from other programs, flows that cross viewers, slow PCs, and the new viewers.

### New kinds of file
- **Workbooks:** Excel `.xlsx` `.xlsm` `.xls` (and their templates) and LibreOffice `.ods` `.fods`: sheet tabs, values
  with their formulas, number and date formats, merged cells, big sheets drawn as you scroll, find, save as CSV.
- **Word reader:** OpenDocument `.odt` `.fodt`, `.rtf`, and the text of old Word `.doc` files.
- **Mail:** Outlook `.msg` and `.oft`, Apple Mail `.emlx`, and mailboxes (`.mbox`) as a list beside a reading pane.
- **Markup documents:** reStructuredText, Org, AsciiDoc and LaTeX read as documents; BibTeX as a list of references;
  gettext `.po` translations as a table with how much is translated.
- **Archives:** 7z, RAR, TAR (`.tar.gz`, `.tar.bz2`, `.tar.xz`), GZ, CAB, ISO, DEB, JAR, APK and more, browsed and
  opened like ZIP files.
- **Pictures:** TIFF with its pages, Photoshop `.psd` with its layers, TGA, PCX, Netpbm, HDR and QOI, with the editor.
- **Sound:** AIFF, playlists (M3U, PLS, XSPF, WPL, cue sheets), and MIDI as a piano roll you can hear and save as WAV.
- **3D models:** glTF and GLB (only their own files, nothing from the internet), PLY and OFF.
- **Read without running anything:** Windows shortcuts (`.lnk`, `.url`) with hidden commands pointed out, `.torrent`
  files, registry files (`.reg`) before you import them.
- **Data:** JSON Lines as a table, HTTP archives (`.har`) on a waterfall, Apple property lists, network captures
  (`.pcap`, `.pcapng`) packet by packet.
- **Maps, offline:** GPX tracks, KML/KMZ and GeoJSON drawn with a grid and a scale, with distance, climb and an
  elevation profile.
- **Chess games** (`.pgn`) on a board you step through; **code** coloured in 50 languages, plus Dockerfile, Makefile,
  CMake, Terraform, Protocol Buffers and GraphQL.

### Faster
- For contributors: `node tools/check.mjs` parses the scripts in its own process instead of starting Node 48 times
  (about 51 s down to 6 s on a busy PC), and also catches a stray top-level `return` the webview would refuse.
- Long EPUB books open about 2.4 times faster; their first page shows sooner.
- An e-mail of 34 MB with big attachments opens in half a second instead of 7; big bank statements faster too.
- Huge diffs colour only the lines coming into view; a MIDI file with many instrument changes opens in a second
  (100,000 notes: 41 s before); big torrents, certificates and signed programs read much faster and with less memory.

### Fixed
- Updates: Cancel answers at once ("Stopping the download…") and can't be pressed twice; a connection that hung and
  then gave up after Cancel is told as cancelled, not as "the download stopped before it finished".
- Updates: a download cancelled while it was being checked, or an Update now that could not finish (another window
  open), is no longer installed silently at the next start. Only a new-features version (x.Y.0) installs by itself
  then, as Settings > Updates promises; a big version waits to be asked again.
- README: the Markdown row listed `.txt` (it opens in Code and text) and left out `.mdown` and `.mkd`; `.yml` is
  listed with the data files. The release notes no longer name the 1.20.0 installer.
- Updates: a Cancel pressed in the very moment the download's check ends no longer leaves that update to install by
  itself at the next start (the window said "Update cancelled").
- Installer: the archives' tick reads "ZIP, 7z, RAR, TAR" and fits its column; "Archives (ZIP, 7z, RAR, TAR)" was cut
  off in every language.
- Translations: Photoshop's own names for the Screen (French) and Dissolve (Russian) blend modes, Windows' Chinese
  term for an advertised shortcut, and a torrent's pieces said as pieces in Spanish, Portuguese, Italian and French.
- Calendars and contacts: accents split across folded lines, Google's HTML descriptions, Outlook's all-day events,
  iPhone birthdays without a year (they showed the year 1604) and anniversaries.
- E-mails: Thunderbird's flowed text, text parts beside an HTML body, Apple Mail's inline pictures, old mail with no
  character set, and plain and HTML copies sent side by side shown once.
- Music: broadcast WAVs over 4 GB, giant covers, hi-res ALAC and FLAC in MP4, ID3 genres and lists, AIFF's sample rate,
  cue sheets that follow the playing track; video frame steps check that the picture really changed.
- Books: EPUBs in old encodings, FictionBook files with stray entities; notes inside notes in Markdown.
- Files and folders that are gone (a recent file, a pin, the last document, a file renamed while open) no longer give
  wrong screens; saving a file that was moved offers Save as instead of writing a second copy.
- Databases with comments in CREATE TABLE and computed columns; charts read money signs from bank exports and AM/PM
  dates; G-code from Bambu Studio and Simplify3D; OpenAPI 3.1 webhooks; text renamed `.stl` is refused.

### Safer
- Release signing: `tools/release-sign.mjs sign` and `pubkey` find the key where `keygen` put it
  (`~/.stellarvisor-release/release-key.pem`) when no `--key` is given, and never print it; README and the workflow say
  exactly who signs (the maintainer, on his PC; CI only if a `STELLARVISOR_RELEASE_KEY` secret existed, and none does).
- Files that name their own keys (`__proto__`, `constructor`) in Markdown notes, Word lists, EPUBs, shortcuts, property
  lists and JSON Lines can no longer change the page's own objects.
- Playlists never reach network shares; glTF models read only files beside them; gzip, TIFF, PSD, PLY, OFF, torrent,
  MIDI and registry files are read in bounded time and memory.
- An HTTP archive or map with hundreds of thousands of entries no longer overflows the stack.

### Accessibility
- The update window's Cancel keeps the keyboard once pressed (it is marked unavailable, not disabled), and screen
  readers hear "Stopping the download…".
- The video timeline and volume take the keyboard; the chess board has rows for screen readers; store rows are real
  buttons.

## [2.1.0] - 2026-12-05

Four more review rounds over the whole app: big files open much faster, crafted files can no longer freeze a viewer,
and the updater says what went wrong in your language.

### Faster
- **Big files.** JSON and CSV open and sort much faster; long Markdown and code render faster; Word documents are
  converted without waiting at every run of text, and A4 pages are cut after everything is measured (a 435-page
  document: 16.5 s to 7.3 s). Diffs of huge patches are drawn 1,500 lines at a time; Windows event logs sort only the
  new events while they load (7.8 s of sorting down to 1.5 s); OpenAPI documents that merge the same schema hundreds of
  times open a schema in under a second (was 4.6 s).
- **Calendars and contacts.** Calendars of 100,000+ lines open, and read in about half the time; contacts with big
  photos open in a quarter of a second (was 37 s), and 5,000 contacts sort in 0.3 s (was 3.4 s).
- **Long lists** lay out only what is on screen: the explorer, the folder tree, archives (20,000 files: first frame
  in about 5 s instead of 13 s), songs, contacts. Folders of thousands of songs and comics of thousands of pages sort
  with one collator (3,000 songs in 21 ms instead of about 2 s).
- **Start-up:** each language's translations are read in one request instead of fourteen, with less work before the
  first paint.
- **Lighter on memory:** a long MP3's waveform, the image editor's undo (about 32 MB at most), thumbnails far out of
  view, pictures used several times in a Word document, book or e-mail, the privacy panel, and the sound of each click.
- Bank statements, invoices, charts, certificates, CPU profiles and listings make their number and date formatters
  once instead of at every value; presentations draw each slide once in Present mode; books read a chapter's pictures
  first and then build it in one pass.

- **Long books** show their first page in about 2 s instead of 16, and fill in the rest without freezing: chapters
  are laid out when they come near the screen and pictures are read only then. A big calendar opens in short slices
  (its longest pause went from 0.8 s to 0.13 s).
### Fixed
- Invoices and bank statements use the currency's own decimals (yen 0, dinar 3), so correct totals no longer fail
  their check; amounts like 1.234.567 are read; an OFX 1 file that sometimes closes a value no longer loses
  transactions.
- Databases: a WITHOUT ROWID table opens; a row written before ALTER TABLE added a column shows that column's default;
  a damaged schema row no longer stops the whole file.
- Web archives saved from frames show their frames' pages instead of an empty page.
- E-mail subjects split inside a character, and attachment names sent in pieces or in another character set
  (RFC 2231), are read right.
- Calendars: times next to a clock change, Friday-the-13th rules and older time-zone rules are read right; repeating
  rules say "second-to-last Monday" and "2nd Monday" instead of "-2. Monday" or "2. Monday", with the weekday's gender
  in Portuguese, Italian and Russian.
- Very large Markdown outlines, long pen strokes in PDFs, huge calendars and big Word tables no longer fail with
  "Maximum call stack size exceeded".
- Notebooks: repeated writes to an output show as one text, as in Jupyter, and a progress bar shows its last state.
- Word copies: an empty paragraph is one line again (it was twice as tall in Word); a picture shown several times is
  saved once.
- The video player's frame step always lands on the previous or next frame; the play/pause media key acts once per
  press; Space presses the button you reached with Tab.
- A book reopens at the line you left; certificates in a PKCS #12 file say what they are instead of "damaged".
- A file opened while StellarVisor was closing is no longer lost.
- Searches typed just before leaving a document no longer reach the next one; a picture or comic page left while
  loading no longer gives its size to the next one.
- Updates: a failure says what happened in your language (no connection, GitHub too slow, a full disk, Windows
  refusing the files, a download cut short), with the technical detail small underneath; an update already downloaded
  in the background installs without going online again; a check that gets no answer says so.
- Uninstalling also deletes a downloaded update that was never installed. Texts the app no longer shows were removed
  from the translations.

- **Start-up:** if one part of the app fails to load, StellarVisor still opens and the other kinds of file still open.
- Word copies keep footnotes as real footnotes and table cells keep their shading; a footnote's number is no longer
  raised twice and its links keep their address. Printing a paged document no longer prints the sheet's page numbers.
- Databases: a generated (computed) column no longer shifts every later column, and defaults written as `DEFAULT(7)`
  are read. G-code with comments in brackets no longer turns extrusions into travel moves.
- Searching a long OpenAPI document finds endpoints that weren't drawn yet, and Chinese, Japanese or Korean typing in
  its search is no longer lost.
- Music tags: clearing the artist or the year no longer brings back the album artist or the original year; lyrics
  timed in MPEG frames follow the song at any sample rate. Variable-frame-rate videos step one real frame at a time.
- Photo clean copies also remove metadata hidden between the scans of a progressive JPEG; photos too wide for Windows'
  encoder say so instead of "no codec".
- Installing a community viewer explains a bad or incomplete file in your language.
- Keys held with Ctrl or Alt (Ctrl+Home, Ctrl+0) reach the app again from 3D models, charts, profiles, G-code and
  event lists.
### Safer
- Crafted or damaged files (pictures' metadata, RAW previews, PNG text bombs, fonts, HEIC, diffs, OpenAPI, event logs,
  SQLite, 3D models, G-code, certificates, Windows programs) are read in bounded time and memory instead of freezing
  the reader.
- CSV exports (calendar, contacts, Windows events, bank statements) neutralise cells a spreadsheet would run as
  formulas.
- Notebooks, web archives and pictures inside them can no longer add attributes to the page; an OpenAPI property named
  `__proto__` stays a plain property.
- The updater checks a release's version before it names a file with it, and leaves no half-written file on a full
  disk; the app's content policy no longer allows blob: frames; the build workflow is read-only except where it
  publishes a release.
- With *Check for updates automatically* off, opening *Settings > Updates* no longer contacts GitHub.

### Accessibility
- The update window's progress is a progress bar that a screen reader hears once per step (not every megabyte), and a
  failure is announced.
- 3D models turn, zoom and reset with the keyboard; the chart kinds are one radio group with arrow keys; the video
  player's buttons and the music list keep the focus where it belongs.
- Toasts are announced from the first one; the logo is a button, search fields are named, decoration is hidden.
- No more buttons inside buttons: the open-documents list, store cards and mail attachments have one button for each
  action. The video timeline and volume, and the RAW preview's note, can be reached with Tab; Escape from a slide show
  returns to its Present button; focus moves with the section when Settings opens on one.

## [2.0.0] - 2026-12-03

Eleven new viewers, photos from phones and cameras, charts, and three deep review rounds over the whole app.
StellarVisor now has thirty-one viewers for more than 160 kinds of file (twenty and 114 in 1.20).

### Added
- **Presentations** (.pptx, .ppsx, .potx, .pptm, .odp): each slide on its own sheet with its theme, text, shapes,
  pictures, tables and charts, speaker notes, an outline of titles, thumbnails, and *Present* (F5, Shift F5).
- **Jupyter notebooks** (.ipynb): Markdown cells, code with colours, outputs (text, HTML made safe, pictures, errors in
  their colours), run counts, and *Outputs only*.
- **Bank statements** (.ofx, .qfx, .qif): the transactions with a running balance, months, a breakdown by category or
  payee, search, and the list saved as CSV.
- **Electronic invoices** (UBL / XRechnung / Peppol, ZUGFeRD / Factur-X, Facturae, CFDI 3.3 and 4.0): a readable
  invoice whose lines, taxes and totals are added up again, with a warning when they don't match; a switch to the XML.
- **Diffs and patches** (.diff, .patch): side by side or unified, the changed words marked, files in the outline.
- **Certificates and keys** (.cer, .crt, .der, .pem, .p7b, .csr, .pub, .key): who, by whom, until when, the chain and
  fingerprints. A private key only says that it is one.
- **Windows programs** (.exe, .dll, .sys…), read and never run: what they are, what they use, their version, and who
  signed them and whether the file changed since.
- **Windows event logs** (.evtx): filters, search, CSV, and what the most common events mean.
- **Saved web pages** (.mht, .mhtml), shown without scripts and without the internet.
- **API references** for OpenAPI and Swagger files (JSON or YAML), with a switch back to the text.
- **CPU profiles** (.cpuprofile, .speedscope.json) as a flame graph.
- **iPhone photos** (HEIC, HEIF) decoded by Windows itself, and **camera RAW** (Canon, Nikon, Sony, Fujifilm, Olympus,
  Panasonic, Pentax, Samsung, DNG…) through the preview the camera saved, in the Images viewer with zoom, editing and
  privacy.
- **3D printing**: G-code layer by layer with the slicer's details, and .3mf models in the 3D viewer.
- **Charts in tables**: lines, bars, dots or a histogram from a CSV's columns, saved as PNG.
- The installer offers the new kinds (unticked) and arranges thirty-three kinds on its page.

### Changed
- No sound when StellarVisor closes.
- Animations follow Windows' *reduce motion* everywhere.

### Fixed
- Three review rounds, section by section, fixed well over a hundred things. Among them:
  - Almost every shortcut stopped answering while the focus mode's menu existed; keys acted behind Settings, the
    update window and other dialogs.
  - Two windows open at once wiped each other's reading positions; a document opened for the first time could start
    part way down.
  - A Markdown link or picture description could break out of its attribute; a lying ZIP or Word header got past the
    size check; a path with '..' could climb out of a folder chosen for extracting.
  - On Linux a pipe or a device in the folder tree froze the app, music and videos didn't load, and many kinds were
    missing from Open with.
  - Upgrading from 1.12–1.14 left a second copy behind; saving failed with very long or Chinese/Japanese names; two
    clicks on Install started two installers.
  - A clean photo copy broke some JPEGs; a 50-minute MP3 used gigabytes of memory for its waveform; a video restarted
    from 0 after it ended.
  - The Community's error says what happened; the store's carousel and its bar agree.
  - Keyboard and screen-reader access across the app; translations reviewed in all seven languages.

## [1.20.0] - 2026-12-02

### Added
- **Music.** MP3, M4A/AAC, WAV, FLAC, Ogg/Opus and WebM audio play on a card with their cover and tags (ID3, Vorbis
  comments, MP4 atoms, RIFF INFO), and the waveform is the seek bar. Speed, loop, an A-B loop you drag on the
  waveform, synced lyrics from a .lrc beside the song or from its tags, the folder as a playlist, Windows' media keys
  and overlay. *Edit* changes the tags (MP3, WAV) and trims a part into a WAV copy. A song comes back where it was.
- **Video.** MP4, M4V, MOV, WebM, MKV and OGV play filling the reader, with controls that hide while it plays: a seek
  bar with a frame preview and chapters (MP4), speed, frame by frame, an A-B loop, picture-in-picture, full screen,
  subtitles from a .srt/.vtt/.ass beside the video (or loaded by hand, with a delay and three sizes), a frame saved as
  PNG, and "Resume from…". A video opened from Windows shapes the window to it.
- Both stream from the disk by ranges (the engine's media scheme), so a film of several GB plays at once and is never
  read whole. Only the app's pages can use it, and only files on a drive. The installer offers the two new kinds
  (unticked).

### Changed
- The start sound plays only the first time StellarVisor opens after an update.
- The interface's sounds keep quiet while a song or a video plays.

### Fixed
- In focus mode the info beside the sheet no longer shows over a photo.

## [1.19.0] - 2026-12-02

### Added
- **Pictures zoom with the mouse wheel**, toward the pointer, and a zoomed picture moves by dragging it. A double click
  goes from fitted to a closer look where you clicked, and back. The bar's zoom shows the picture's own scale (100 % is
  one pixel of the picture per pixel on screen); its fit button switches between fitted and the picture's own pixels.
- **A picture opened from Windows shapes the window to it**: the window takes the picture's proportions (as large as
  90 % of the screen, never past the picture's own size) and is centred, so there are no wide empty bands beside it.
  Going to the full app gives the window back its usual size.

## [1.18.1] - 2026-11-29

### Changed
- **A new logo.** The sheet is now the planet: a coral page with its corner folded, inside the ice ring, instead of a
  planet with a small sheet floating beside it. It is the app's icon, the installer's artwork, the badge on the file
  icons and the mark inside the app (the start screen, the top bar, focus mode's rail).

## [1.18.0] - 2026-11-29

### Added
- **Comics.** .cbz, .cbr, .cb7 and .cbt open in the Books viewer as a comic reader: one page or two side by side
  (the cover alone), fit width or height, manga mode (right to left), a page slider and thumbnails, ComicInfo.xml's
  series and title, and the page you were on remembered. RAR, 7-Zip and TAR are read by libarchive.js.
- **Kindle and FictionBook books.** .mobi, .azw, .azw3, .fb2 and .fbz open on the same sheet as EPUB (Kindle by
  foliate-js); a book with DRM says so.
- **Subtitles.** .srt, .vtt, .ass/.ssa, .sbv and .lrc as a list of cues with a timeline, search and overlaps marked;
  *Edit* changes text and times, shifts everything, syncs by two points and fixes overlaps; it saves an SRT or VTT copy.
- **Calendars.** .ics as a month and an agenda in your time zone, repeating events included; one event as its own
  .ics, all as CSV.
- **Contacts.** .vcf (vCard 2.1 to 4.0) as cards with their photos; export all as CSV, one file per contact, or a QR
  code for a contact.
- **Photo privacy.** The Images viewer's *Privacy* panel shows what a photo says about you (where it was taken, when,
  the camera and its serial number, the author) and saves a clean copy with all of it removed and the picture's bytes
  untouched. A photo with a location is marked.
- **Mermaid diagrams.** ```mermaid blocks in Markdown are drawn in the sheet's colours (with their source and export
  to SVG or PNG), and .mmd files open as diagrams, edited with a live preview.

### Changed
- StellarVisor now opens 99 kinds of file with 18 viewers. The installer offers the new kinds (unticked).

## [1.17.1] - 2026-11-29

### Fixed
- Opening a file from Windows while StellarVisor was already open could freeze it with no new window, and every later
  double click then went to the frozen app. The window for the file is now built where it can't block the app.

### Changed
- The Viewer store lists the most popular viewers first (a community viewer by its stars), with a small *Sort* menu
  for name order.

## [1.17.0] - 2026-11-29

### Added
- **Updates, as in StellarHub.** StellarVisor checks its GitHub releases a few seconds after it starts and every six
  hours. A major version (X.0.0) opens a window with what is new; a minor one (x.Y.0) installs by itself at the next
  start when *Install new features automatically* is on (otherwise it asks); a fix (x.y.Z) waits quietly in
  *Settings > Updates*, with *Check now* and *Skip this version*. An update is installed only when its SHA-256 and its
  Ed25519 signature check out; your folder, shortcuts and kinds of file are kept. The portable program and Linux are
  told about the new version and offered its page.
- **An image editor.** *Edit* on a photo: pencil, pen, marker, highlighter, eight shapes, text and an eraser, with
  colours, size, opacity and fill; 15 adjustments (exposure, brightness, contrast, highlights, shadows, saturation,
  vibrance, temperature, tint, hue, sharpness, blur, vignette, grain, fade), 12 filters with a strength slider, crop
  with ratios, rotate, flip and straighten; undo and redo, hold to compare with the original. Saving writes an edited
  copy (PNG, JPEG or WebP, at full size) and never touches the original.
- **PDF thumbnails in File Explorer.** With PDF ticked in the installer, Explorer shows each PDF's first page instead
  of StellarVisor's icon, drawn by Windows' own PDF renderer through a small thumbnail handler that ships with the app
  (`stellarvisor_thumbs.dll`, built from `packaging/thumbs`). It runs in Explorer's isolated thumbnail process, an
  encrypted or broken PDF simply keeps its icon, another app's PDF thumbnails are never replaced, and unticking PDF or
  uninstalling removes it.

## [1.16.0] - 2026-11-29

### Added
- **StellarVisor's own PDF reader.** PDFs open on real sheets drawn by StellarVisor (pdf.js), like the other documents,
  instead of the system's viewer framed inside the sheet: sharp at any zoom, pages drawn as you reach them, text you can
  select and find with Ctrl F, the document's bookmarks in the outline, its links, and printing. The page count is
  right (it said 8 for a 14-page PDF).
- **PDF editing.** *Edit* gives *Edit text* (click a line of the PDF and change it: the original is covered and the new
  text written in its place, in the closest standard font), highlight (over text or a box), text boxes, a pen, a
  signature you draw once and place on any page, eraser and undo. Night, Paper and Sepia work on PDFs too (on screen
  only; printing and saving keep the PDF's colours). Saving writes an edited copy next to the original, "name (edited).pdf" (pdf-lib), and
  never touches the original.
- **The installer lets you choose, kind by kind, which files open with StellarVisor**, in three columns with their
  icons. A new install ticks only PDF, Word documents and Markdown; an upgrade keeps your choice. A ticked kind becomes
  the default only where no app has it yet. Silent installs take `/FILES=pdf,docx,md` (or `all`, `none`).

### Changed
- A file opened from Windows (a double click, *Open with*) opens in focus mode, only the document, as it did before
  1.13; focus mode's window buttons are always shown.
- Sounds follow StellarHub's rules everywhere: cards, recent files, languages and the main buttons play the hover
  sound, every other control and the rows that light up the soft one; a choice already made says nothing; a disabled
  button pressed says it is not available. Closing the app plays its closing sound whole.
- The reader's bar and desk follow the app's theme (Settings > Appearance); Night, Paper and Sepia change only the sheet.
- Faster start: the start screen no longer waits half a second on top of the loading, folders are read together, and
  the window no longer waits for the audio device. Photo thumbnails are made small and kept; 25 unused sounds are gone.

### Fixed
- StellarVisor appears in Windows' *Open with* list and in Settings > Apps > Default apps, for every kind of file.
- The reader's tools did nothing (show in folder, export, save, zoom, pages, outline): the bar works again, and hides
  tools one by one on a narrow window instead of overflowing.
- The folder tree's guide lines no longer cross the arrows or show double at 125 %.
- A setting changed in one window no longer undoes one changed in another; the "not available" sound no longer plays
  under a menu or a dialog.

## [1.15.1] - 2026-11-29

### Fixed
- A community viewer's stars and comments stay on one line on a narrow card.

## [1.15.0] - 2026-11-29

### Added
- **Community viewers.** *Viewers > Community* lists viewers other people make, from a public catalog on GitHub
  (estebanarosemena/StellarVisor-Community), with their stars and comments; *Get* installs one after checking every file
  against the catalog's SHA-256. A community viewer is one HTML file that runs in a sandboxed frame of its own: it gets
  the file you open with it and nothing else (no disk, no network, no StellarVisor). Files no official viewer opens go
  to the one installed for their extension, and the right-click menu offers *Open with* each one that reads a file.
  The first two: Hex (any file as bytes) and GPX tracks.
- **A Windows installer like StellarHub's** (Inno Setup, its dark wizard and artwork, eight languages): for you only
  without administrator rights, or for every user; it can make StellarVisor the app for its kinds of file, each with
  an icon of its own that shows what it is and carries StellarVisor's planet. Releases also carry the portable program.

### Changed
- Sounds are played by StellarVisor itself, so Windows' volume mixer shows them under StellarVisor instead of
  "Microsoft Edge WebView2".

### Fixed
- A store page that arrives while the previous one fades out is no longer covered by it.

## [1.14.0] - 2026-11-29

### Changed
- StellarReader is now **StellarVisor**, and its modules are **viewers**: the store is the Viewer store. The app has a
  new identity on Windows and Linux (name, program, settings folder), so it installs as a new app; uninstall the old
  StellarReader if you had it.
- Eight languages, the same as StellarHub: English, Español, Português (Brasil), Italiano, Français, 简体中文, 日本語 and
  Русский. It follows the Windows language by default and can be changed in Settings > Language. The interface is
  written in English and translated with StellarHub's files, rules and glossary (src/i18n).
- Settings now have StellarHub's sections: Appearance (mode, the three themes with their light and dark versions,
  colors with custom ones, interface size, density, corners, solid panels), Language, Background (stardust, number of
  stars, drift, brightness, twinkle, shooting stars, nebula), Animation (intensity, speed, mouse depth, lighter
  effects) and Sound (volume and its four groups, a sample), then Reader, General (where the app starts, remembering
  the window), Data (export and import settings), Shortcuts and About.

## [1.13.0] - 2026-11-29

### Changed
- A new layout. The panel on the left changes with the screen: on Home your pinned folders and files, your places and
  drives; in the reader the document's folder as a tree (arrows to move, Enter to open, folders that unfold); in the
  store its sections. What you have open stays below it on every screen, each with its own button to close it, and
  the three sections (Home, Modules, Document) sit at its foot. Its width is yours (drag its edge, up to the width it
  has by default) and `Ctrl B` hides it.
- The document is a real sheet: white paper by default, on a light desk, with one bar on top for the file, whether it
  is saved, and its tools. The outline opens from the bar when you want it.
- Home is a start page: where you left off (with how far you read), a place to drop files, your recent files with a
  small picture of each, and your modules. Folders open in the explorer, from the panel or with Abrir carpeta.
- The store opens on Installed, every module in a card with what it does, and Official / Community at the foot of its
  panel (Community is coming).
- Opening a file from Windows shows it in the reader with its folder beside it, without the start sound; the app keeps
  its sound for when you open it yourself.
- Every window opens the size and in the place you left the last one, maximized if it was.
- Documents open where you stopped reading them.

### Fixed
- A short last section in the outline can be chosen: it stays marked even when the page cannot scroll up to it.

## [1.12.8] - 2026-11-29

### Fixed
- Restoring the settings also puts the explorer back to a grid sorted by name, and every indicator in its place.
- Choosing compact density or other corners leaves the settings' indicators the right size.
- Moving the window to a monitor with another scale keeps the sky sharp.

## [1.12.7] - 2026-11-29

### Fixed
- Settings saved by an older version, or damaged, fall back to their defaults instead of breaking the settings sheet.
- The click that wakes the sound up now makes its sound; a sound file that fails to load is not fetched again on every
  hover.
- A burst of messages no longer pushes out a long task's progress message.
- With reduced motion turned on in the system, the daylight sky stays still, and the app follows that setting if it
  changes while open.

## [1.12.6] - 2026-11-29

### Fixed
- Editing Markdown, the outline takes you to the right heading even when titles repeat or a heading sits in a quote
  or a list.
- The welcome guide lists the shortcuts for find, print and settings.

## [1.12.5] - 2026-11-29

### Fixed
- The resting loop from 1.12.4: it can never run twice at once, it no longer stays awake after the stars are turned
  off or the mode changes, a shooting star starts smoothly, and navigating, resizing or coming back to the window
  wakes it at once.
- The search's suggestion says it looks in your personal folder.

## [1.12.4] - 2026-11-29

### Fixed
- StellarVisor rests when you do: after a few seconds without input the sky holds still, the frame loop sleeps
  (waking at once on any input), and nothing animates in views that are not on screen. Measured in the app, an idle
  window now does no layout, no style work and draws no frames; the CPU it used while idle dropped by about two
  thirds.
- README and PRIVACY.md describe today's app.

## [1.12.3] - 2026-11-29

### Fixed
- The interface's Spanish, read through: nothing promises what is not there (the home chip is *Ver módulos*, the
  search box says it looks in your personal folder, the sample documents' roadmaps are up to date, no word about
  downloads), one wording per thing (*Pronto: ...*, *Vista inicial*, *Lista con viñetas*, «...» for quotes,
  *No se pudo...* for errors), clearer settings texts, and the sample e-mail's table opens with its decimals.

## [1.12.2] - 2026-11-29

### Security
- A Markdown link or image whose address hides a scheme behind HTML entities (`&#106;avascript:`, `javascript&colon;`)
  is plain text, never a live link, also in exported HTML. A unit test checks it the way a browser decodes it.

### Fixed
- Headings inside quotes and alerts are in the outline; a quote inside a tight list no longer leaves broken
  paragraphs; a footnote cited twice gets its own anchor each time, and two labels never share one; a definition
  inside a code block stays code; a bare address inside a link's text is not a second link.
- Exported HTML keeps the alerts' colours, footnotes and loose task lists.

## [1.12.1] - 2026-11-29

### Fixed
- Markdown footnotes (`[^1]` and `[^1]: ...`): numbered in the order they are used, listed at the end, with links
  there and back. Any link to an anchor on the page (a footnote, a note) jumps to it.
- Code blocks: an unclosed string in a very long line no longer slows the colouring down.

## [1.12.0] - 2026-11-29

### New
- **Markdown reads as GitHub shows it**, for the READMEs and notes people really keep:
  - list items hold code blocks, tables and nested lists; a numbered list goes on across blank lines and starts at its
    own number;
  - inline HTML in paragraphs and tables (badges, `<kbd>`, links with attributes) through the same short list of
    harmless tags; entities such as `&nbsp;` and `&copy;`;
  - reference links (`[x][ref]`), autolinks (`<https://...>`) and bare addresses; link titles and parentheses in
    addresses; backslash escapes; nested emphasis; hard line breaks;
  - `===` / `---` headings, indented code, headings that end in `#` (*C#*), tables with single dashes, `\|` and
    pipes inside code;
  - GitHub's alerts (`> [!NOTE]`, `[!TIP]`, `[!IMPORTANT]`, `[!WARNING]`, `[!CAUTION]`) in colour;
  - repeated headings get GitHub's ids (`#usage-1`).

### Fixed
- A malformed heading line (a long run of spaces) could freeze the app; every pattern in the renderer now runs in
  linear time, and unit tests check it on 100 KB inputs.

## [1.11.3] - 2026-11-29

### Fixed
- Searching across the PC: a new search stops the one still running, so typing no longer piles up scans.
- Builds are reproducible: the crates (Cargo.lock) and the Tauri CLI are pinned, and a release tag must match the
  app's version.
- Unit tests run on every build: the Markdown sanitizer, the SQLite reader (also on 300 damaged files), the 3D model
  parsers and the ZIP reader and writer with its checksum.

## [1.11.2] - 2026-11-29

### Fixed
- Saving keeps a file's hidden or system mark on Windows, and works in folders where a file can be changed but no
  new file made (it is then written in place).
- Starting StellarVisor again after closing its main window, while a document window is still open, opens a new
  main window.

## [1.11.1] - 2026-11-29

### Security
- StellarVisor only writes where you decided: a file you opened, a path you chose in a *Save* dialog, or inside a
  folder you chose to extract into. The save and folder dialogs now run in the engine, which keeps that list; any
  other write is refused, so not even a script that got into the page could place a file anywhere else (for example
  in Windows' startup folder).

## [1.11.0] - 2026-11-29

### New
- **Edit Word documents**, as asked from the start: *Editar* turns the sheet itself into the editor, with a Word-like
  bar: bold, italic, underline (`Ctrl B` / `Ctrl I` / `Ctrl U`), font, size, colour, paragraph style (normal, two heading
  levels, quote), alignment, bulleted and numbered lists, and page margins. Saving writes a **copy** (*name
  (editado).docx*) that Word and LibreOffice open with their own styles; the original is never replaced, because a
  document can hold things this editor does not keep (headers, comments, complex layouts).
- **New Word document** in the search (`Ctrl K`).
- Changes to a Word document you leave stay as a draft under *Sin guardar*.
- Word documents show the fonts they choose (Georgia, Times New Roman, Arial...) when reading.
### Security and packaging
- A content security policy: the window only loads StellarVisor's own files, pictures made in the app and nothing
  from the internet, even if a document ever managed to carry a script; links open only on the web or in mail.
- Windows file associations have names of their own (*StellarVisor.Markdown*...) and no longer cover kinds whose
  system handler they could shadow (ZIP archives, fonts, PDF, Word, images, .ini, .xml): those still open from
  *Open with* and from the app. Linux registers its file types too.
- Extracting never writes over a file that appeared meanwhile and flushes each file to the disk; Explorer selects a
  file whose path has a comma; a network drive no longer slows down the list of drives.

### Fixed
- Pasting into a Word document brings the text, without pictures from the internet or foreign markup; find works on
  the sheet being edited; links open with `Ctrl` + click while editing.

## [1.10.2] - 2026-11-29

### Fixed
- Big files open much faster: a 2.5 MB Markdown shows in under a second instead of eight (only the first pieces of a
  page animate in), a 6 MB CSV in under half a second, and filtering a log of 600 000 lines takes half a second.
- Files in an archive and e-mail attachments can be reached with the keyboard and opened with `Enter`.
- Settings, *About*: what StellarVisor opens today and the shortcuts for find, print, the image arrows and settings.

## [1.10.1] - 2026-11-29

### Fixed
- Windows offers StellarVisor for every kind it opens: PDF, Word, books, e-mails, archives, databases, 3D models,
  fonts, logs and images, besides Markdown, text and data.
- `Ctrl P` prints the document for every kind (a PDF points to its own print button, a 3D model saves a picture)
  and never the whole window.
- Logs, books, databases and the rest of the read-only kinds no longer offer to edit; zoom keys do nothing where the
  page is not zoomed; the image arrows only show where they can move.
- Find follows the page when a folder, a table, a sort, a log filter or the font sample is drawn again, and finds
  folder and table names.
- Errors read the same plain way wherever a file is opened from; pictures and PDFs inside archives and e-mails show
  their size; a message or archive stays whole while an edited file inside it can bring you back to it.
- The preview's *Abrir* buttons open every module's sample.

## [1.10.0] - 2026-11-29

### New
- **SQLite databases** (`.sqlite`, `.db`) are a built-in module, read only: every table as a tab, its first 5000 rows
  as a table you can sort by any column, and how each table is made. StellarVisor reads the file's own pages (long
  values on overflow pages too); no SQL runs and the file is never changed. Queries come later.
- **Logs** (`.log`) are a built-in module: each line in its level's colour (errors, warnings, information,
  debugging), lines that follow an error (a stack trace) go with it, filters by level and by text at once, and a jump
  to the end. Files of several GB and following a log live come later.
- Every module in the store is now included: fourteen, with nothing to download.

### Fixed
- SQLite: a damaged or hostile database is refused at once instead of filling the memory or hanging (a header that
  makes no sense, pages that point back to themselves, sizes bigger than the file, records that run past their end);
  a table whose `PRIMARY KEY(id)` is written at the end shows its ids; `WITHOUT ROWID, STRICT` is recognised.
- 3D models: binary STL files with extra bytes or a wrong triangle count open; a model is drawn again if the graphics
  card resets.
- Logs: filtering a big log is quick (each line is prepared once), and very long lines are cut on screen.

## [1.9.0] - 2026-11-29

### New
- **3D models** (`.stl`, `.obj`) are a built-in module: the model in soft light, in the accent colour; drag to turn it,
  scroll to come closer, double click to start again; a wire mode that shows its triangles; its size along each axis
  and how many triangles it has; and a picture of the view saved as PNG. glTF comes later.

## [1.8.0] - 2026-11-29

### New
- **E-mails** (`.eml`) are a built-in module: the subject, who sent it, to whom and when, the message as a letter on
  the sheet, and its attachments, which open with the other modules (a button takes you back to the message) or are
  saved. The HTML is rebuilt with a short list of harmless tags: no styles, scripts, forms or tracking pixels, and
  pictures from the internet are not fetched, so the sender never learns you opened it. Outlook's `.msg` comes later.

### Fixed
- Narrow windows: the outline column only opens for the kinds that have one.
- E-mails: a message's pictures stay while something can come back to it; an attachment opens only if it is still
  the last thing you asked for; attachment names are cleaned (no folders, no characters that flip how a name reads,
  no device names); parts are split only on their own boundary line; several text pieces (as Apple Mail sends them)
  are all shown; an attached message in base64 is read.
- Fonts: a damaged table only loses its part and the font still shows; a file that is not a font says so; fonts and
  pictures are let go when you move on.
- Store: captions say what each module does today, the carousel shows the new modules, and a module's page counts
  only the formats it opens now.

## [1.7.0] - 2026-11-29

### New
- **Fonts** (`.ttf`, `.otf`, `.woff`, `.woff2`, `.ttc`) are a built-in module: the font on the sheet with your own
  text (type in the box and every line follows), six sizes at a glance, its weights when it is a variable font, its
  characters, and what it says about itself (style, version, glyphs, designer, maker, license, copyright). Nothing
  is installed. Installing with one click and comparing fonts come later.

## [1.6.0] - 2026-11-29

### New
- **Books** (`.epub`) are a built-in module: one long sheet with a book's type (a serif, indented paragraphs,
  chapters that start apart), the cover's title and author, the book's own table of contents (EPUB 3 or EPUB 2) as
  the outline, its pictures, and links between chapters. When you come back, it opens where you left it. Each chapter
  is rebuilt with a short list of harmless tags: no styles, scripts or events from a book ever run. Bookmarks and
  highlights come later.

### Fixed
- Archives: a damaged archive is caught by its checksum instead of giving damaged files; names are made safe for
  Windows (no device names such as `CON` or `NUL`, no trailing dots or spaces); a text file you edited inside an
  archive keeps your changes when you open it again; the last file you click is the one that opens.
- Books: links to notes and chapters jump to them; the place you got to is restored once, when the book opens; a
  chapter that cannot be read is skipped instead of failing the whole book.

## [1.5.0] - 2026-11-29

### New
- **Archives** (`.zip`) are a built-in module: walk through one like a folder without extracting it, open what is
  inside with the other modules (Markdown, code, JSON, tables, images, PDF, Word, even a ZIP inside a ZIP), go back
  to the archive with one click, save a single file, or extract everything into a new folder named after the
  archive (nothing already on the disk is touched; names that try to climb out of the folder are cleaned). The
  arrows walk the images of a folder in the archive. 7z, RAR and TAR come later.

### Fixed
- The *Open* dialog lists PDF, Word, ZIP and JSONC files with the rest.
- Home: the format chips use short names so the line under the title is never cut.

## [1.4.0] - 2026-11-29

### New
- **Word documents** (`.docx`) are a built-in module: they open on A4 pages, in Night, Paper or Sepia, with their
  title and headings (and the outline that follows your reading), alignment, bold, italic, underline, sizes, colours
  and highlights, numbered and bulleted lists, quotes, tables, images, web links and Word's own page breaks. `Ctrl F`
  finds in them. Everything is read inside the app; nothing in a document can run. Editing with Word's tools, and
  `.doc`, `.odt` and `.rtf`, come later.
- Also in Word documents: numbered lists keep counting across paragraphs and start where Word says; footnotes and
  endnotes are numbered and listed at the end; text boxes, equations, moved text and content controls are shown;
  older VML pictures load.
- **A4 pages** (Word, and Markdown in page mode): a list or a table longer than a page goes on on the next one (a
  numbered list keeps its numbers), and the pages are laid out again when the window changes size.

## [1.3.0] - 2026-11-29

### New
- **PDF** is a built-in module: a PDF opens at once inside the desk with the viewer the system already has (WebView2's
  on Windows), with its pages, zoom, find, rotate, print and save a copy; the page count shows beside the name. Nothing
  extra to download. Highlighting, signing and merging come later.

## [1.2.0] - 2026-11-29

### New
- **Light mode**, as in StellarHub (*Settings → Appearance → Mode*: Dark, Light or Like the system). The light sky is
  StellarHub's daylight chart, with its grid, the ecliptic and the constellations; the accents are drawn deeper so text
  keeps its contrast.
- **Format bar** while editing Markdown: bold, italic, heading, list, task, link, code and quote (`Ctrl B`, `Ctrl I`).
  `Ctrl Z` undoes them.
- **Explorer**: sort by name, date, size or type (remembered), and move with the keyboard: arrows, `Home` / `End`, a
  letter to jump to a name, `Enter` to open.
- Unsaved documents are listed in the search (`Ctrl K`) under *Unsaved*, and a new document you leave keeps its text.
- JSON with comments (`.jsonc`) opens as a tree.

### Fixed
- **Files that are not UTF-8** (old Windows text, UTF-16) no longer get silently changed: StellarVisor asks before a
  save would change their characters. UTF-8 files keep their BOM and their CRLF line ends.
- Opening the document you are editing again no longer reads it from the disk over your changes.
- Saving marks the document saved only if nothing was typed meanwhile; the file is flushed to the disk before it
  replaces the old one, keeps its permissions, and a link is saved through to its file.
- A slow drive or a big image no longer freezes the window: the disk is read off the main thread.
- A file opened from a terminal with a relative path is found where it was typed.
- A heading called *TOC* or *Toasts* can no longer take the app's own pieces; GitHub-style anchors find their heading.
- A `%` in an image or link path no longer stops the document from showing; a task inside a quote ticks its own line.
- Find keeps its place in text written with decomposed accents (files from a Mac).
- Back and Forward in the explorer only move once the folder is shown; the last file you asked for is the one that
  opens.
- `.tsv` is always split by tabs; menus stay inside the window; links only go to the web, mail or files.
- In a narrow focus window with the outline open, the sheet fits beside it.

## [1.1.0] - 2026-11-29

### New
- **Settings** in StellarHub's sheet (the gear, `Ctrl ,` or the palette): sounds and their volume; StellarHub's six
  colour pairs, the stars and shooting stars, *Calm* motion, corners and density; the reader's sheet colour, endless
  sheet or A4 pages and the outline; empty the recent files or reset everything; About, with the shortcuts.
- **Find in the document** (`Ctrl F`): every match marked, `Enter` / `Shift Enter` to move, accents ignored; in edit
  mode the matches are selected in the source.
- **Export**: *Print or save as PDF* (`Ctrl P`, only the document on white paper) and *Save as HTML* (one page that
  opens in any browser).

### Fixed
- HTML in Markdown (READMEs) renders through a short list of harmless tags; images next to a document load from the
  disk, images on the internet are not fetched and show their description.
- Long JSON values no longer stretch the sheet; code scrolls sideways inside its sheet.
- Home re-reads a folder when you come back to it, and keeps your scroll when nothing changed.
- Focus mode in windows under 1560 px: the sheet moves over when the outline is open.

## [1.0.0] "Lyra" - 2026-11-29

The first version: a very light reader and editor for your files, with StellarHub's look.

### Opens
- **Markdown** on a real sheet: one endless sheet or A4 pages (a heading never stays alone at a page's foot), Night,
  Paper or Sepia, zoom, an outline that follows your reading; edit with one click (`Ctrl E`), tick tasks from the
  reading view, save (`Ctrl S`).
- **Code and text** with numbered lines in their language's colours (16 languages: Python, Rust, JavaScript,
  TypeScript, C and C++, C#, Java, Go, HTML, CSS, SQL, shell, Lua, PHP, Kotlin, Swift; also Ruby, TOML, YAML, logs and
  configuration). Edit and save.
- **JSON** as a tree that folds, each type in its colour, and where it fails when it is not valid; YAML, TOML and XML
  with colours.
- **CSV and TSV** as a table with a fixed header, sorted by any column (comma, semicolon or tab, found by itself).
- **Images** (PNG, JPG, WebP, AVIF, GIF, SVG, BMP), fitted to the window or at their own size, the next and previous
  one in the folder with the arrows.

### The app
- One frame on every screen: the left panel (recent files, places, drives; the store's sections in Modules), the
  content large on the right, the dock below.
- **Home** is an explorer of its own: grid and list, back, forward, up and refresh, breadcrumbs, thumbnails of your
  photos, search across your user folder as you type, a context menu (open, open in focus mode, show in folder, copy
  the path).
- **Focus mode**: a file opened from the system opens alone, with the outline outside the sheet, the document's facts
  beside it, the tools floating above and a minimal rail. A second file opened while StellarVisor runs gets a window
  of its own.
- **Modules**: a store in the App Store's shapes (a hero carousel, shelves, every module with screenshots, formats and
  information). Five modules are included; PDF, Word documents, archives, books, e-mail, SQLite, 3D models and fonts
  are on the way and say so.
- `Ctrl K` searches files, modules and actions; drag a file onto the window to open it.
- Nothing is lost: saving goes through a temporary file and a rename, a document you leave with changes is kept as a
  draft, and the window asks before closing with unsaved changes.
- File icons from Material Icon Theme (VS Code's), StellarHub's design system, starfield, motion and sounds.
- Installers for Windows (`.exe`, no administrator needed, and `.msi`) and Linux (`.deb`, `.AppImage`), built on
  GitHub from this repository.
