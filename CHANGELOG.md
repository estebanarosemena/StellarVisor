# Changelog

All notable changes to StellarReader. Versions follow [Semantic Versioning](https://semver.org): small fixes are
patches (1.0.x), new things and medium changes are minor versions (1.x.0).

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
  beside it, the tools floating above and a minimal rail. A second file opened while StellarReader runs gets a window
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
