<div align="center">

# 🪐 StellarVisor

**A very light reader and editor for your files.**
Markdown on a real sheet, Word documents and PDFs you can edit, presentations, notebooks, books, e-mails, archives, databases, code,
logs, invoices, bank statements, certificates, fonts, subtitles, calendars, contacts, diagrams, 3D models and prints, your photos, your
music and your videos: thirty-four viewers for more than 160 kinds of file, in one calm window.

<!-- FOR THE MERGER (round 6): the new-type groups A (office/docs) and C (data/maps/code) change the counts in this
README; they are left as group B set them, not guessed. After merging A and C, recount and update: "thirty-four
viewers" and "more than 160 kinds of file" (the line above), "the thirty-four viewers" (the store picture's caption),
"all thirty-four" (the Viewer store paragraph), the "What it opens" table and the Roadmap's ticked and open lists;
the installer's kinds (packaging/StellarVisor.iss, 11 per column) too if a group added one. Then delete this note. -->

[![License: GPL v3](https://img.shields.io/badge/license-GPLv3-FF7A66.svg)](LICENSE)
![Windows | Linux](https://img.shields.io/badge/Windows%20%7C%20Linux-9ED6FF.svg)
![Rust + Tauri 2](https://img.shields.io/badge/Rust-Tauri%202-F4C26B.svg)
[![Release](https://img.shields.io/github/v/release/estebanarosemena/StellarVisor?color=7FE0B4)](https://github.com/estebanarosemena/StellarVisor/releases/latest)

**[📂 Everything it opens](FORMATS.md)** · **[⬇️ Download](https://github.com/estebanarosemena/StellarVisor/releases/latest)** · **[📝 What's new](CHANGELOG.md)**

![StellarVisor: a document on a real sheet, its folder beside it](docs/img/reader.png)

<table>
<tr>
<td width="50%"><img src="docs/img/home.png" alt="Home: where you left off and your recent files" width="100%"></td>
<td width="50%"><img src="docs/img/store.png" alt="The Viewer store" width="100%"></td>
</tr>
<tr>
<td align="center"><sub>Home: where you left off, a place to drop files, your recent files</sub></td>
<td align="center"><sub>The Viewer store: the thirty-four viewers, all included</sub></td>
</tr>
<tr>
<td colspan="2"><img src="docs/img/light.png" alt="Light mode: editing a Word document over StellarHub's daylight sky" width="100%"></td>
</tr>
<tr>
<td colspan="2" align="center"><sub>Light mode, with StellarHub's daylight sky: editing a Word document</sub></td>
</tr>
</table>

</div>

## 📑 Contents

- [What it is](#-what-it-is)
- [What it opens](#-what-it-opens)
- [How it is laid out](#-how-it-is-laid-out)
- [Languages](#-languages)
- [Getting started](#-getting-started)
- [Updates](#-updates)
- [Keyboard shortcuts](#-keyboard-shortcuts)
- [Privacy](#-privacy)
- [How it's built](#-how-its-built)
- [Roadmap](#-roadmap)
- [Contributing](#-contributing)
- [License and credits](#-license-and-credits)

## ✨ What it is

StellarVisor is the reading side of the Stellar family: one small app that opens the files you keep around
(notes, documentation, Word documents, PDF, books, e-mails, archives, code, data, pictures) quickly, shows them well
and lets you change the ones you write without opening a heavy editor.

It has **StellarHub's look**, on purpose: the same deep-space palette, the starfield, the glass panels, the same
curves, sounds and fonts. It is built with **Rust and Tauri 2**, so the installer is a few megabytes and it starts in a
moment.

## 📄 What it opens

| Viewer | Opens | What you can do |
| --- | --- | --- |
| **Markdown** | `.md` `.markdown` `.mdown` `.mkd` | Read it as GitHub shows it (lists with code inside, tables, inline HTML, footnotes, alerts) on a sheet (one endless sheet or A4 pages, Paper, Sepia or Night), edit it with one click (`Ctrl E`) and a format bar, tick tasks from the reading view, outline that follows you |
| **Code** | 50 languages (from C, Rust and Python to Haskell, Fortran, assembly and GDScript), Dockerfile, Makefile, CMake, Terraform, Protocol Buffers, GraphQL, MSBuild projects and plain text | Colours for each language, line numbers, edit and save |
| **Diagrams** | `.mmd` `.mermaid` | Mermaid diagrams (flowcharts, sequence, class, state, ER, Gantt, pie, mind maps, timelines and more) drawn on the sheet in its colours; Edit puts the text beside the diagram, redrawn as you type, with a mistake shown where it is; save in place; save any diagram as SVG or PNG. ` ```mermaid ` blocks in Markdown are drawn too, each with its source a click away |
| **JSON and data** | `.json` `.jsonc` `.yaml` `.yml` `.toml` `.xml` | JSON as a tree you can fold, the rest with colours; an OpenAPI or Swagger document as an API reference (endpoints by tag, parameters, schemas, examples) with a switch back |
| **Tables** | `.csv` `.tsv`, Excel `.xlsx` `.xlsm` `.xltx` `.xltm` `.xls` `.xlt`, LibreOffice `.ods` `.fods` | A table with a fixed header, sorted by any column; a chart of its columns (line, bars, dots or histogram) with your language's numbers and dates, saved as PNG. Workbooks read only, every sheet in its tab: the values as last saved with their number and date formats, merged cells, colours, the formula behind the selected cell, search, keyboard moves, a million rows drawn a screen at a time; any sheet saved as CSV |
| **PDF** | `.pdf` | Every page drawn on the sheet, sharp at any zoom: select and find the text (`Ctrl F`), its bookmarks in the outline, its links, print. Edit: highlight, text boxes, pen, your signature, undo; saved as a new copy ("name (edited).pdf"), never over the original |
| **Word** | `.docx` `.docm` `.dotx` `.dotm`, `.doc` `.dot`, `.odt` `.fodt`, `.rtf` | A4 pages with headings, lists, tables, images and the outline; edit the basics and save a copy. OpenDocument text, Rich Text and Word 97-2003 are read into the same pages (their notes, links and pictures too) |
| **Books** | `.epub` `.mobi` `.azw3` `.azw` `.fb2` `.fbz`, comics `.cbz` `.cbr` `.cb7` `.cbt` | A book's type on one sheet, its table of contents, and it opens where you left it (Kindle books without DRM). Comics page by page: one page or two side by side (the cover alone), fit to the width or the height, manga order, thumbnails and a page slider, ComicInfo.xml's title, series and bookmarks |
| **E-mails** | `.eml` `.msg` `.oft` `.emlx`, mailboxes `.mbox` `.mbx` | The message without trackers, and its attachments opened or saved; Outlook messages with their recipients, compressed RTF bodies and attached messages; a mailbox (Thunderbird, a Gmail export) as a list of its messages, newest first, with a search and the chosen one read beside it |
| **3D models** | `.stl` `.obj` `.3mf` `.gltf` `.glb` `.ply` `.off` | Turn it, come closer, see its wire, its size, and save a picture; a 3MF from a slicer with its parts where the build plate puts them; a glTF's meshes where its nodes put them (its buffers read only from the file itself or its own folder, never from the internet) |
| **Fonts** | `.ttf` `.otf` `.ttc` `.woff` `.woff2` | Your text at several sizes, the characters, the weights and what the font says about itself |
| **Logs** | `.log` | Each line in its level's colour, filters by level and text |
| **Subtitles** | `.srt` `.vtt` `.ass` `.ssa` `.sbv` `.lrc` | Every cue with its times, a timeline of the whole film and search, in UTF-8, UTF-16 or Windows-1252. Edit: the text and the times, shift every cue, two-point sync ("cue N should start at X"), fix cues that run over the next; saved as a new SRT or VTT copy, never over the original |
| **Calendars** | `.ics` | A month or an agenda in your time zone (TZID, UTC and floating times; repeating events with their exceptions), an event's time, place, organizer, guests and description; one event saved as its own `.ics`, the list as CSV |
| **Contacts** | `.vcf` | vCard 2.1, 3.0 and 4.0 as cards with their photo or initials, search, a contact's phones, e-mails, addresses, birthday and notes, a QR code to scan with a phone; all of them as CSV, or one `.vcf` per contact in a folder you pick |
| **SQLite** | `.sqlite` `.sqlite3` `.db` `.db3` | Its tables and rows, sortable, read only |
| **Archives** | `.zip` `.7z` `.rar` `.tar` `.tar.gz` `.tgz` `.tar.bz2` `.tar.xz` `.gz` `.cab` `.iso` and more | Walk through it like a folder, open what is inside, save one file or extract everything; a password-protected archive is said clearly |
| **Music** | `.mp3` `.m4a` `.aac` `.wav` `.flac` `.ogg` `.oga` `.opus` `.weba` `.aiff`, playlists `.m3u` `.m3u8` `.pls` `.xspf` `.wpl` `.cue` | Streamed from the disk, never read whole. A playlist's songs as the list (paths beside the list resolved; a song that isn't on this PC or is on the internet is marked and skipped; a cue sheet's tracks inside one file). The waveform (click to go there), speed, an A-B loop, the song's tags and cover art, synced lyrics from a `.lrc` beside it, the rest of the folder as a playlist. Edit: the tags, and a trimmed piece saved as a WAV copy, never over the original |
| **Videos** | `.mp4` `.m4v` `.mov` `.webm` `.mkv` `.ogv` | Streamed from the disk (a film of several GB starts at once), with controls of its own: speed, frame by frame, an A-B loop, subtitles from a `.srt`, `.vtt` or `.ass` beside it, the frame you see saved as PNG, picture in picture, and it picks up where you left off. What WebView2 plays: H.264, VP8, VP9 and AV1, and HEVC where Windows has its codec (on Linux, what GStreamer's installed plugins play); a format it can't play is said clearly |
| **Images** | `.png` `.jpg` `.webp` `.gif` `.svg` `.avif` `.bmp` `.ico` `.heic`, camera RAW, `.tif` `.tiff` `.psd` `.tga` `.pcx` `.pbm` `.pgm` `.ppm` `.pnm` `.hdr` `.qoi` | Fit, zoom, the next and previous picture in the folder. Edit: pencil, pen, marker, highlighter, shapes, arrows and text that stay movable; light, colour and effects (exposure, contrast, highlights, shadows, saturation, vibrance, warmth, tint, hue, sharpen, blur, vignette, grain, fade) live on the GPU; 12 filters; crop with ratios, straighten, rotate and flip; undo, redo and hold-to-compare; saved as a new copy ("name (edited).png", PNG, JPEG or WebP at the size you choose), never over the original. Privacy: what a photo reveals (where it was taken, as coordinates and the nearest city with no map and nothing online; when; the camera, lens and their serial numbers; the author, owner, people tagged and contacts; the hidden thumbnail), read from EXIF, XMP and IPTC; *Save a clean copy* writes "name (clean).jpg" with all of it removed and the picture's bytes untouched (JPEG, PNG, WebP). iPhone photos (`.heic` `.heif` `.hif`) are decoded by Windows itself (Microsoft's free HEIF and HEVC extensions, a link to them if they are missing); camera RAW (`.cr2` `.cr3` `.nef` `.nrw` `.arw` `.srf` `.sr2` `.dng` `.orf` `.rw2` `.raf` `.pef` `.srw` `.x3f`) shows the largest JPEG the camera saved inside, with its EXIF, marked as the camera's preview |
| **Diffs and patches** | `.diff` `.patch` | Every file a patch changes, side by side or unified, in the colours of its language, the changed words marked inside a line; the commit's author, date and message; fold a file, jump between files from the outline. Read only |
| **Certificates** | `.cer` `.crt` `.der` `.pem` `.p7b` `.p7c` `.csr` `.pub` `.key` | Who it belongs to and who issued it, valid / expired / not yet valid at a glance, its key, names (SANs), usages, extensions, SHA-1 and SHA-256 fingerprints and the chain in order; signing requests and public keys too. A private key is never shown: only that it is one, and its type |
| **Programs** | `.exe` `.dll` `.sys` `.ocx` `.scr` `.cpl` | Looked into, never run: version, company and icon, 32 or 64 bits, when it was built, who signed it and whether it changed since, imports, exports, sections with their entropy, the manifest. Not a trust check: Windows still decides that |
| **Event logs** | `.evtx` | Windows' events as a table (time, level, source, ID, details), filters by level, source and ID, search, CSV, and what the most common events mean in plain words; damaged chunks are skipped and counted |
| **Web archives** | `.mht` `.mhtml` | A page saved by Edge, Chrome or Internet Explorer, with its own pictures, shown like an e-mail: no scripts, nothing loaded from the internet |
| **3D printing** | `.gcode` `.gco` `.g` | A print layer by layer before it starts (PrusaSlicer, OrcaSlicer, Bambu Studio, Cura): walls, infill, supports and bridges in their colours, travel moves if you want them, a slider that follows the nozzle along a layer; the slicer's picture, print time, filament, layer height, nozzle and temperatures; the layer saved as PNG |
| **Profiles** | `.cpuprofile` `.speedscope.json` | A CPU profile from Chrome, Edge or Node.js as a flame graph: zoom into a call, search a function, the time of each call and the heaviest functions |
| **Presentations** | `.pptx` `.ppsx` `.potx` `.pptm` `.odp` | Every slide at its own shape with its text, shapes, pictures, tables, charts and SmartArt in the theme's colours and fonts, the speaker notes under it, slide titles as the outline and a grid of thumbnails; `F5` presents over the whole window (arrows, `Space`, a click, `Esc`), hidden slides skipped. Read only; macros never run |
| **Jupyter notebooks** | `.ipynb` | Text cells through the Markdown reader, code in its language's colours with its run number, and what it printed: text, tables, PNG, JPEG and SVG charts, errors in their ANSI colours; the headings as the outline, *Outputs only* to hide the code. Nothing runs, nothing loads from the internet |
| **Bank statements** | `.ofx` `.qfx` `.qif` | Every transaction with its running balance, per account; money in and out each month, where it went by category or payee, search, and the list saved as CSV. OFX 1 (SGML) and 2 (XML), Quicken QIF with its splits and either date order. The statement itself is never changed |
| **JSON Lines** | `.jsonl` `.ndjson` | One row per line and one column per field, search, sort by any column, a record as a tree, CSV; a line that isn't valid JSON is marked with its error |
| **Web traffic** | `.har` | Every request on a waterfall with its status, type, size and time; filters by type and errors; headers, cookies, what was sent and received (JSON as a tree, pictures shown) and where the time went |
| **Property lists** | `.plist` `.mobileconfig` | Binary, XML and OpenStep property lists and configuration profiles as a tree, dates and data told apart, saved as JSON |
| **Registry files** | `.reg` | Every key and value a .reg would write or delete, what deserves a second look first (startup programs, services, policies, file types); never imported |
| **Maps** | `.gpx` `.kml` `.kmz` `.geojson` `.topojson` | Drawn offline on a projected map with a grid and a scale (no tiles); each feature's properties; a track's distance, climb, time, speed and elevation profile; GeoJSON and PNG out |
| **Network captures** | `.pcap` `.pcapng` | Every packet with its addresses, protocol and a line in words (DNS, TLS server names, HTTP, ARP, ICMP...), protocol filters, layers and bytes, who talked to whom; read only, at most 300 000 packets |
| **Chess games** | `.pgn` | A board you step through with the arrows, by the rules; comments and marks, every game in the file, the position copied as FEN |
| **Markup documents** | `.rst` `.org` `.adoc` `.asciidoc` `.tex` `.ltx` `.bib` | reStructuredText, Org, AsciiDoc and LaTeX read as documents (headings as the outline, lists, tables, notes, code in colour) with a switch to the source; LaTeX as readable text and structure, not typeset; BibTeX as a searchable list of references with links to their DOI |
| **Translations** | `.po` `.pot` | gettext files as a table: each text beside its translation, its context, plurals and notes; how much is translated, and filters for what is missing, fuzzy or obsolete |
| **Electronic invoices** | `.xml` `.xsig` | An e-invoice shown as the invoice: parties, lines, allowances, taxes, totals and payment, with every sum checked and a clear warning when one doesn't add up; the lines as CSV and a switch back to the XML. UBL 2.1 (XRechnung, Peppol; invoices and credit notes), CII (ZUGFeRD, Factur-X), Facturae 3.x (signed `.xsig` too) and CFDI 3.3 / 4.0 |
| **MIDI** | `.mid` `.midi` `.rmi` `.kar` | A piano roll of every note by pitch and time, coloured by track, with each track's instrument, the tempo, the key and karaoke lyrics; played by a small built-in synthesizer (mute any track, click to jump), saved as a WAV copy |
| **Shortcuts** | `.lnk` `.url` `.website` `.webloc` `.desktop` | Where a shortcut leads, never followed: its target, arguments, start folder, icon, key, window and whether it asks for administrator rights, the drive and PC it was made on; a script host started with a command (PowerShell, `cmd`, `mshta`...) is pointed out |
| **Torrents** | `.torrent` | What it would download, without downloading or contacting anything: every file and its size, trackers and web seeds, pieces, private or not, who made it and when, its info hash and magnet link to copy (v1, v2 and hybrid) |

The **Viewer store** shows all thirty-four, each with what it does today and what comes next for it (SQL
queries, logs of several GB). Official viewers come with the app; *Viewers > Community* lists viewers
other people make, from a public catalog on GitHub: each download is checked against the catalog and runs in a
sandbox of its own.

## 🪟 How it is laid out

- **The left panel** follows the screen. On Home: your pinned folders and files, your places and drives. In the
  reader: the document's folder as a tree, like a code editor's (arrows to move, `Enter` to open, folders that unfold).
  In the store: its sections, with Official and Community at the foot. Below it, on every screen, what you have open
  (each with its own button to close it) and the three sections: Home, Viewers and Document. Drag its edge to make it
  narrower; `Ctrl B` hides it.
- **The document** is a real sheet: white paper by default on a light desk, with one bar for the file, whether it is
  saved, and its tools. It opens where you stopped reading it.
- **Home** is a start page: where you left off and how far you read, a place to drop files, and your recent files with
  a small picture of each. Folders open in its explorer.
- **Focus mode** leaves only the sheet. A file opened from Windows (a double click, *Open with*) opens in it, without
  the start sound (which plays only the first time StellarVisor opens after an update); the bar's full-screen button enters it too, and the rail's button opens the full app. Every window
  opens the size and in the place you left the last one.

## 🌍 Languages

English, Español, Português (Brasil), Italiano, Français, 简体中文, 日本語 and Русский: the same eight as StellarHub. It
follows the Windows language by default and can be changed in *Settings > Language*. Translations live in
[`src/i18n/`](src/i18n/): one JSON file per language and area (the app reads them merged into one file per language,
made by `node tools/i18n-bundle.mjs`), with the rules and glossary in its README.

## 🚀 Getting started

Download the installer from [Releases](https://github.com/estebanarosemena/StellarVisor/releases/latest):
`StellarVisor_x.y.z_x64-setup.exe` for Windows (StellarHub's kind of installer, in eight languages: for you only, with
no administrator rights, or for every user; you tick kind by kind which files open with StellarVisor, each with an
icon of its own (PDF, Word documents and Markdown at first; an app you already chose for a kind is never replaced, and
StellarVisor is offered under *Open with* for all of them); with PDF ticked, File Explorer shows a PDF's first page as its thumbnail, drawn by
Windows' own PDF renderer through a small handler, `stellarvisor_thumbs.dll`, built from
[`packaging/thumbs/`](packaging/thumbs/), that never replaces another app's), `StellarVisor_x.y.z_x64-portable.exe` to run it without installing, or the
`.deb` / `.AppImage` for Linux (offered under *Open with* for every kind of file it reads). A StellarVisor 1.12 to
1.14, installed by the older installers, is replaced by this one, settings kept (from the old `.msi`, which was for
all users, only by an install for all users).

To look at the interface without building anything, serve `src/` and open it in a browser (the disk is a sample one
there):

```sh
cd src
python -m http.server 47821 --bind 127.0.0.1
```

`http://127.0.0.1:47821/?abrir=Welcome.md` opens the welcome guide, as a file opened from Windows does.

To build the app you need [Rust](https://rustup.rs) and, on Windows, the MSVC build tools; then:

```sh
npx @tauri-apps/cli@2 dev      # run it
npx @tauri-apps/cli@2 build    # the program and Tauri's own bundles in src-tauri/target/release
```

The Windows installer of the releases is made from the built program with Inno Setup and Python (Pillow) by
`packaging/build-installer.ps1`, as the release workflow does.

## 🔄 Updates

StellarVisor updates itself from this repository's [releases](https://github.com/estebanarosemena/StellarVisor/releases),
with StellarHub's rules. It asks GitHub for the latest release (`api.github.com`, 15 seconds at most; offline or
rate-limited it says nothing unless you asked) 3.5 seconds after it opens and then every 6 hours, and what it does
depends on what changed:

| New version | What happens |
| --- | --- |
| **Major** (`X.0.0`, like 2.0.0) | A window shows both versions and the release notes, with a sound. *Update now*, *Later* or *Skip this version*. |
| **Minor** (`x.Y.0`, like 1.17.0) | With *Install new features automatically* on (the default), it downloads quietly in the background 10 minutes after the start and installs the next time StellarVisor opens (the start screen says "Updating to…"). Only where that needs no Windows prompt: installed for you. Turned off, or installed for all users: the window, as for a major version. |
| **Patch** (`x.y.Z`, like 1.16.1) | Nothing interrupts you: it waits in *Settings > Updates*, where *See and update* installs it. |

- *Settings > Updates* shows the installed version, *Check now* (which always shows the window when there is something
  newer, even a skipped version), the last check, what is waiting, *Check for updates automatically* (off: no request
  at all) and *Install new features automatically*, and the release notes. There is no beta channel: drafts and
  pre-releases are never offered.
- **Installing**: the installer (`StellarVisor_x.y.z_x64-setup.exe`) is downloaded only from this repository's release
  files on `github.com` (and the GitHub hosts it redirects to), over HTTPS, into your temporary folder, and checked
  before anything runs: its SHA-256 against the published `.sha256` and its **Ed25519 signature** (`.sig`), which binds
  the file name, the version and the exact bytes. An update that is not signed by a key the app trusts is never
  installed: you get its page instead. StellarVisor then closes, a copy of itself in the temporary folder checks the
  installer once more while holding it open, runs it silently (the folder, the shortcuts and the kinds of files you
  chose are kept), and opens StellarVisor again; the next start says it was updated. A document with unsaved changes,
  or another StellarVisor window, has to be dealt with first. Installed for all users, Windows asks for permission.
- **The portable program and Linux** are told about the new version and offered its download page (StellarHub replaces
  its portable copy in place; StellarVisor's portable is one `.exe` you may keep anywhere, so it is left to you).

**Release key (for the maintainer).** As StellarHub does, releases are signed on the maintainer's PC. The workflow
([`build.yml`](.github/workflows/build.yml)) could sign in CI only if a `STELLARVISOR_RELEASE_KEY` repository secret
existed, and it does not: CI publishes the release unsigned and the `.sig` files are added from the PC.
Once: `node tools/release-sign.mjs keygen` writes the private key to `~/.stellarvisor-release/release-key.pem` (never
inside the repository; keep an offline copy) and prints the public key, which goes in `TRUSTED_KEYS` in
[`src-tauri/src/update.rs`](src-tauri/src/update.rs). For each release, once the workflow has published it: download
its `.exe` files, `node tools/release-sign.mjs sign FILE... --version X` (it finds the key in that same place; `--key
FILE` picks another), and upload the `.sig` files to the release (`gh release upload vX FILE.sig ...`). Anyone can check a download with
`node tools/release-sign.mjs verify FILE FILE.sig --version X`.

## ⌨️ Keyboard shortcuts

| Keys | Does |
| --- | --- |
| `Ctrl K` | Search files, viewers and actions |
| `Ctrl O` | Open a file with the system's dialog |
| `Ctrl N` | New document |
| `Ctrl E` | Read / edit |
| `Ctrl S` | Save |
| `Ctrl F` | Find in the document |
| `Ctrl P` | Print or save as PDF |
| `Ctrl B` | Hide or show the left panel (bold while editing) |
| `Ctrl I` `Ctrl U` | Italic, underline while editing |
| `↑` `↓` `←` `→` `Enter` | Move through the folder in the panel, fold and unfold, open |
| `←` `→` | The previous or next image |
| `V` `P` `B` `M` `H` `U` `T` `E` | Image editing: select, pencil, pen, marker, highlighter, shapes, text, eraser (`[` `]` size, `\` hold to compare) |
| `Ctrl ,` | Settings |
| `Ctrl +` `Ctrl −` `Ctrl 0` | Zoom the sheet |
| `Alt ←` `Alt →` `Backspace` | Back, forward and up in the explorer |
| `Esc` | Close what is open (search, menu, a viewer's page) |

## 🔒 Privacy

StellarVisor has **no account, no telemetry and no ads**: pictures from the internet in a document or an e-mail are
not fetched. It goes online for two things only: checking GitHub for a new version of itself (see [Updates](#-updates);
it can be turned off in *Settings > Updates*), and *Viewers > Community*, which reads the community catalog from
GitHub while it is open. Your files are read and written only when you open and save
them, and the engine writes only where you decided (a file you opened, a path you chose to save to, a folder you
chose to extract into); the recent files list and your settings stay on your PC. See
[PRIVACY.md](PRIVACY.md).

## 🛠 How it's built

- **Engine**: Rust with [Tauri 2](https://tauri.app) (`src-tauri/`): folders and drives, reading and saving (through a
  temporary file and a rename, so a crash never leaves half a file; BOM, line ends and attributes kept), the save and
  folder dialogs and the list of places it may write to, search, the file it was opened with, one focus-mode window
  per file opened while it runs, and the `media` scheme (`src-tauri/src/media.rs`) that streams music and films to the
  players by HTTP ranges, so a big film is never read whole. A content security policy keeps the window to its own files.
- **Readers**: each format is read in the app, with no library: Markdown (`js/markdown.js`), Word (`js/docx.js`, and
  `js/docxw.js` to write it), books (`js/epub.js`, and `js/ebook.js` for FictionBook), e-mails (`js/mail.js`), SQLite
  (`js/sqlite.js`), fonts (`js/font.js`), 3D models and 3MF (`js/model.js`), G-code (`js/gcode.js`), camera RAW previews and HEIF (`js/photo.js`;
  iPhone photos are decoded by Windows' WIC in `src-tauri/src/photo.rs`, no codec bundled), charts (`js/chart.js`), TIFF, Photoshop, TGA, PCX, Netpbm, HDR and QOI (`js/raster.js`), glTF, PLY and OFF (`js/mesh.js`), MIDI and its synthesizer (`js/midi.js`), playlists and AIFF (`js/audiokit.js`), shortcuts (`js/shortcut.js`) and torrents (`js/torrent.js`); ZIP is read and written in `js/docx.js`, TAR and GZ read in `js/archive.js`, which hands 7z, RAR, CAB, ISO and the others to libarchive.js. PDF
  (`js/pdf.js`) is drawn by [pdf.js](https://mozilla.github.io/pdf.js/) and its marks are written by
  [pdf-lib](https://pdf-lib.js.org); Kindle books are read by [foliate-js](https://github.com/johnfactotum/foliate-js)'s
  `mobi.js`, and comics in RAR, 7-Zip and TAR (`js/comic.js`) by [libarchive.js](https://github.com/nika-begiashvili/libarchivejs)
  (libarchive in WebAssembly, in a worker). All of them are in `src/vendor/` and loaded only when such a file is opened
  or saved. A photo's EXIF, XMP and IPTC are read and removed by `js/exif.js` (the panel is `js/privacy.js`), and
  Mermaid diagrams (`js/diagram.js`) are drawn by [Mermaid](https://mermaid.js.org) (`src/vendor/mermaid/`, loaded with
  the first diagram, securityLevel strict).
- **Interface**: plain HTML, CSS and JavaScript with no framework (`src/`), drawn by the system's webview (WebView2 on
  Windows, WebKitGTK on Linux). `css/stellar.css` is StellarHub's design system, copied as it is; `css/reader.css` is
  StellarVisor's own, with tokens only.
- **File icons**: [Material Icon Theme](https://github.com/material-extensions/vscode-material-icon-theme) (MIT),
  generated with `tools/build-icons.mjs` (1 362 extensions, 2 148 file names, folders in Spanish too).
- **Translations**: `js/i18n.js` and `src/i18n/<lang>/<area>.json`, StellarHub's system: the code is written in
  English and every visible sentence goes through `R.t()`.
- **Releases** are built on GitHub from this repository (`.github/workflows/build.yml`), never on a personal computer;
  the maintainer then signs them on his PC (see "Release key" above).
- `node tools/check.mjs && node tools/test.mjs` checks the interface (scripts parse, nothing points to a missing file, one version
  everywhere, tokens only, every sentence translated into every language).

The design rules are in [DESIGN.md](DESIGN.md) and the product's in [PRODUCT.md](PRODUCT.md).

## 🗺 Roadmap

- [x] Explorer of its own, recent files, places and drives
- [x] Markdown: a real sheet, A4 pages, Night, Paper and Sepia, edit and save
- [x] Code, JSON, tables and images
- [x] Focus mode
- [x] Viewer store
- [x] A left panel that follows the screen: a folder tree in the reader, what is open, pinned folders
- [x] Eight languages, StellarHub's settings and themes
- [x] Light mode with StellarHub's daylight sky
- [x] Community viewers: a public catalog, stars and comments on GitHub, checked downloads, a sandbox for each
- [x] A Windows installer like StellarHub's, file-type icons, sounds that are StellarVisor's own in the volume mixer
- [x] Installer: choose kind by kind which files open with StellarVisor, instead of one switch for all; ticked by default: PDF, Word documents and Markdown only
- [x] PDF: read
- [x] PDF: highlight, text boxes, pen and signature (saved as a copy)
- [ ] PDF: merge, fill forms
- [x] Word documents: read `.docx`
- [x] Word documents: edit the basics (saved as a copy), new documents
- [x] Word documents: read `.doc`, `.odt`, `.rtf`
- [ ] Word documents: saving in place
- [x] Archives: `.zip`, 7z, RAR, TAR (`.tar.gz`, `.tar.bz2`, `.tar.xz`), GZ, CAB, ISO
- [x] Books: `.epub`, Kindle `.mobi` `.azw3` (without DRM), FictionBook `.fb2` `.fbz`
- [x] Comics: `.cbz`, `.cbr`, `.cb7`, `.cbt`
- [x] Fonts: preview
- [x] E-mails: `.eml`, Outlook `.msg`, mailboxes (`.mbox`)
- [x] Spreadsheets: Excel `.xlsx` `.xls` and LibreOffice `.ods`, read only
- [x] Markup documents (reStructuredText, Org, AsciiDoc, LaTeX, BibTeX) and gettext translations
- [x] 3D models: `.stl`, `.obj`, `.3mf`, glTF, PLY, OFF
- [x] MIDI, Windows shortcuts and torrents, read without running or downloading anything
- [x] SQLite: read
- [x] Photos: iPhone `.heic`, camera RAW previews
- [x] 3D printing: G-code layer by layer
- [x] Tables: charts
- [ ] SQL queries; installing fonts
- [ ] Conversion between formats (Markdown to PDF and HTML)
- [ ] macOS build

## 🤝 Contributing

Ideas, bug reports and improvements are welcome: open an issue or a pull request. Keep to the design system
(`css/stellar.css` comes from StellarHub and is not edited here) and run `node tools/check.mjs` before you send it.
Corrections to the translations from native speakers are especially welcome ([`src/i18n/`](src/i18n/)).

## 📜 License and credits

Created by **Esteban Arosemena** and **Claude**.

StellarVisor is free software: you can redistribute it and/or modify it under the terms of the
**GNU General Public License v3.0**. See [LICENSE](LICENSE).

Built with [Tauri](https://tauri.app) (MIT / Apache-2.0), the
[Material Icon Theme](https://github.com/material-extensions/vscode-material-icon-theme) icons (MIT, see
`src/icons/LICENSE`), [pdf.js](https://github.com/mozilla/pdf.js) (Apache-2.0, see `src/vendor/pdfjs/LICENSE`),
[pdf-lib](https://github.com/Hopding/pdf-lib) (MIT, see `src/vendor/pdf-lib/LICENSE.md`),
[foliate-js](https://github.com/johnfactotum/foliate-js)'s `mobi.js` (MIT, see `src/vendor/foliate/LICENSE`),
[libarchive.js](https://github.com/nika-begiashvili/libarchivejs) (MIT) with [libarchive](https://libarchive.org)
(BSD-2-Clause) and the libraries built into it (see `src/vendor/libarchive/LICENSE`), [Mermaid](https://github.com/mermaid-js/mermaid) (MIT, see `src/vendor/mermaid/LICENSE` and `THIRD_PARTY_NOTICES`) and the [Unbounded](https://github.com/googlefonts/unbounded) and
[Onest](https://github.com/simpals/onest) fonts (SIL Open Font License 1.1).

Sounds: StellarHub's **Orbital** set (CC0), except the soft hover of secondary elements, based on
["UI hover"](https://freesound.org/people/unfa/sounds/565131/) by unfa on Freesound (CC0), and the notification sound,
"UI_Single_Set 2_01.wav" from ["UI Utility Pack Vol 1"](https://opengameart.org/content/jc-sounds-ui-utility-pack-vol-1)
by JC Sounds, licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) (modified: trimmed, faded and
loudness-normalized). The list is in [`src/sounds/CREDITS.json`](src/sounds/CREDITS.json).
