<div align="center">

# 🪐 StellarReader

**A very light reader and editor for your files.**
Markdown on a real sheet, Word documents you can edit, PDF, books, e-mails, archives, databases, code, logs, fonts,
3D models and your images: fourteen kinds of file in one calm window.

[![License: GPL v3](https://img.shields.io/badge/license-GPLv3-FF7A66.svg)](LICENSE)
![Windows | Linux](https://img.shields.io/badge/Windows%20%7C%20Linux-9ED6FF.svg)
![Rust + Tauri 2](https://img.shields.io/badge/Rust-Tauri%202-F4C26B.svg)
[![Release](https://img.shields.io/github/v/release/estebanarosemena/StellarReader?color=7FE0B4)](https://github.com/estebanarosemena/StellarReader/releases/latest)

![StellarReader: Home, the explorer](docs/img/home.png)

<table>
<tr>
<td width="50%"><img src="docs/img/focus.png" alt="Focus mode: a file opened from the system, only the sheet" width="100%"></td>
<td width="50%"><img src="docs/img/store.png" alt="The module store" width="100%"></td>
</tr>
<tr>
<td align="center"><sub>Focus mode: a file opened from Windows, only the sheet and what is around it</sub></td>
<td align="center"><sub>Modules: the fourteen kinds of file StellarReader opens, all included</sub></td>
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
- [Two windows](#-two-windows)
- [Getting started](#-getting-started)
- [Keyboard shortcuts](#-keyboard-shortcuts)
- [Privacy](#-privacy)
- [How it's built](#-how-its-built)
- [Roadmap](#-roadmap)
- [Contributing](#-contributing)
- [License and credits](#-license-and-credits)

## ✨ What it is

StellarReader is the reading side of the Stellar family: one small app that opens the files you keep around
(notes, documentation, Word documents, PDF, books, e-mails, archives, code, data, pictures) quickly, shows them well
and lets you change the ones you write without opening a heavy editor.

It has **StellarHub's look**, on purpose: the same deep-space palette, the starfield, the glass panels, the same
curves, sounds and fonts. It is built with **Rust and Tauri 2**, so the installer is a few megabytes and it starts in a
moment.

## 📄 What it opens

| Module | Opens | What you can do |
| --- | --- | --- |
| **Markdown** | `.md` `.markdown` `.txt` | Read it as GitHub shows it (lists with code inside, tables, inline HTML, footnotes, alerts) on a sheet (one endless sheet or A4 pages, Night, Paper or Sepia), edit it with one click (`Ctrl E`) and a format bar, tick tasks from the reading view, outline that follows you |
| **Code** | 16 languages and plain text | Colours for each language, line numbers, edit and save |
| **JSON and data** | `.json` `.jsonc` `.yaml` `.toml` `.xml` | JSON as a tree you can fold, the rest with colours |
| **Tables** | `.csv` `.tsv` | A table with a fixed header, sorted by any column |
| **PDF** | `.pdf` | Opens at once with the system's own viewer: pages, zoom, find, rotate, print |
| **Word** | `.docx` | A4 pages with headings, lists, tables, images and the outline; edit the basics and save a copy |
| **Books** | `.epub` | A book's type on one sheet, its table of contents, and it opens where you left it |
| **E-mails** | `.eml` | The message without trackers, and its attachments opened or saved |
| **3D models** | `.stl` `.obj` | Turn it, come closer, see its wire, its size, and save a picture |
| **Fonts** | `.ttf` `.otf` `.woff` `.woff2` | Your text at several sizes, the characters, the weights and what the font says about itself |
| **Logs** | `.log` | Each line in its level's colour, filters by level and text |
| **SQLite** | `.sqlite` `.db` | Its tables and rows, sortable, read only |
| **Archives** | `.zip` | Walk through it like a folder, open what is inside, save one file or extract everything |
| **Images** | `.png` `.jpg` `.webp` `.gif` `.svg` `.avif` `.bmp` | Fit, zoom, the next and previous picture in the folder |

The **Modules** screen shows all fourteen, each with what it does today and what comes next for it (editing Word
documents, 7z and RAR, Outlook `.msg`, SQL queries, glTF, logs of several GB).

## 🪟 Two windows

- **StellarReader**: the left panel (recent files, places and drives; in Modules, its sections), what you are doing
  large on the right, and the dock below. Home is an explorer of its own, with search across your folders.
- **Focus mode**: opening a file from the system (*right click > Open with > StellarReader*, or a double click once
  it is the default app) opens just that file: the sheet in the middle, the outline outside it on the left, the
  document's facts on the right, the tools floating above it and a minimal rail on the edge. The rail's planet opens a
  menu; *Open StellarReader* takes you to the full app.

## 🚀 Getting started

Download the installer from [Releases](https://github.com/estebanarosemena/StellarReader/releases/latest):
`StellarReader_x.y.z_x64-setup.exe` (Windows, no administrator needed), the `.msi`, or the `.deb` / `.AppImage` for
Linux.

To look at the interface without building anything, serve `src/` and open it in a browser (the disk is a sample one
there):

```sh
cd src
python -m http.server 47821 --bind 127.0.0.1
```

`http://127.0.0.1:47821/?abrir=Bienvenida.md` shows focus mode.

To build the app you need [Rust](https://rustup.rs) and, on Windows, the MSVC build tools; then:

```sh
npx @tauri-apps/cli@2 dev      # run it
npx @tauri-apps/cli@2 build    # installers in src-tauri/target/release/bundle
```

## ⌨️ Keyboard shortcuts

| Keys | Does |
| --- | --- |
| `Ctrl K` | Search files, modules and actions |
| `Ctrl O` | Open a file with the system's dialog |
| `Ctrl N` | New document |
| `Ctrl E` | Read / edit |
| `Ctrl S` | Save |
| `Ctrl F` | Find in the document |
| `Ctrl P` | Print or save as PDF |
| `Ctrl B` `Ctrl I` `Ctrl U` | Bold, italic, underline while editing |
| `←` `→` | The previous or next image |
| `Ctrl ,` | Settings |
| `Ctrl +` `Ctrl −` `Ctrl 0` | Zoom the sheet |
| `Alt ←` `Alt →` `Backspace` | Back, forward and up in the explorer |
| `Esc` | Close what is open (search, menu, a module's page) |

## 🔒 Privacy

StellarReader has **no account, no telemetry and no ads**, and it never goes online by itself: pictures from the
internet in a document or an e-mail are not fetched. Your files are read and written only when you open and save
them, and the engine writes only where you decided (a file you opened, a path you chose to save to, a folder you
chose to extract into); the recent files list and your settings stay on your PC. See
[PRIVACY.md](PRIVACY.md).

## 🛠 How it's built

- **Engine**: Rust with [Tauri 2](https://tauri.app) (`src-tauri/`): folders and drives, reading and saving (through a
  temporary file and a rename, so a crash never leaves half a file; BOM, line ends and attributes kept), the save and
  folder dialogs and the list of places it may write to, search, the file it was opened with, one focus-mode window
  per file opened while it runs. A content security policy keeps the window to its own files.
- **Readers**: each format is read in the app, with no library: Markdown (`js/markdown.js`), Word (`js/docx.js`, and
  `js/docxw.js` to write it), books (`js/epub.js`), e-mails (`js/mail.js`), SQLite (`js/sqlite.js`), fonts
  (`js/font.js`), 3D models (`js/model.js`); ZIP is read and written in `js/docx.js`. PDF uses the system's viewer.
- **Interface**: plain HTML, CSS and JavaScript with no framework (`src/`), drawn by the system's webview (WebView2 on
  Windows, WebKitGTK on Linux). `css/stellar.css` is StellarHub's design system, copied as it is; `css/reader.css` is
  StellarReader's own, with tokens only.
- **File icons**: [Material Icon Theme](https://github.com/material-extensions/vscode-material-icon-theme) (MIT),
  generated with `tools/build-icons.mjs` (1 362 extensions, 2 148 file names, folders in Spanish too).
- **Releases** are built on GitHub from this repository (`.github/workflows/build.yml`), never on a personal computer.
- `node tools/check.mjs && node tools/test.mjs` checks the interface (scripts parse, nothing points to a missing file, one version
  everywhere, tokens only).

The design rules are in [DESIGN.md](DESIGN.md) and the product's in [PRODUCT.md](PRODUCT.md).

## 🗺 Roadmap

- [x] Explorer of its own, recent files, places and drives
- [x] Markdown: a real sheet, A4 pages, Night, Paper and Sepia, edit and save
- [x] Code, JSON, tables and images
- [x] Focus mode for files opened from the system
- [x] Module store
- [x] Light mode with StellarHub's daylight sky
- [ ] Modules downloaded on demand, signed and verified (the store's *Get*)
- [x] PDF: read
- [ ] PDF: highlight, sign, merge
- [x] Word documents: read `.docx`
- [x] Word documents: edit the basics (saved as a copy), new documents
- [ ] Word documents: `.doc`, `.odt`, `.rtf`; saving in place
- [x] Archives: `.zip`
- [x] Books: `.epub`
- [x] Fonts: preview
- [x] E-mails: `.eml`
- [x] 3D models: `.stl`, `.obj`
- [x] SQLite: read
- [ ] Archives: 7z, RAR, TAR; Outlook `.msg`, SQL queries, glTF; installing fonts
- [ ] Conversion between formats (Markdown to PDF and HTML)
- [ ] macOS build, the eight languages of StellarHub

## 🤝 Contributing

Ideas, bug reports and improvements are welcome: open an issue or a pull request. Keep to the design system
(`css/stellar.css` comes from StellarHub and is not edited here) and run `node tools/check.mjs` before you send it.

## 📜 License and credits

Created by **Esteban Arosemena** and **Claude**.

StellarReader is free software: you can redistribute it and/or modify it under the terms of the
**GNU General Public License v3.0**. See [LICENSE](LICENSE).

Built with [Tauri](https://tauri.app) (MIT / Apache-2.0), the
[Material Icon Theme](https://github.com/material-extensions/vscode-material-icon-theme) icons (MIT, see
`src/icons/LICENSE`) and the [Unbounded](https://github.com/googlefonts/unbounded) and
[Onest](https://github.com/simpals/onest) fonts (SIL Open Font License 1.1).

Sounds: StellarHub's **Orbital** set (CC0), except the soft hover of secondary elements, based on
["UI hover"](https://freesound.org/people/unfa/sounds/565131/) by unfa on Freesound (CC0), and the notification sound,
"UI_Single_Set 2_01.wav" from ["UI Utility Pack Vol 1"](https://opengameart.org/content/jc-sounds-ui-utility-pack-vol-1)
by JC Sounds, licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) (modified: trimmed, faded and
loudness-normalized). The list is in [`src/sounds/CREDITS.json`](src/sounds/CREDITS.json).
