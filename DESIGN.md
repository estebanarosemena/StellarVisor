---
name: StellarReader
description: StellarHub's Orbital design system (observatory glass), with a desk and a sheet for documents.
inherits: StellarHub DESIGN.md (src/css/stellar.css is its base.css, copied as it is)
sheet:
  width: "860px (A4 at 96 dpi, a little larger)"
  height: "1216px (A4 proportion; the endless sheet's minimum)"
  padding: "84px 92px 96px"
  themes: { night: "the app's glass", paper: "StellarHub's Star chart day tokens", sepia: "warm paper" }
---

# StellarReader design system

## Overview
Everything StellarHub promises holds here: the sky is alive (starfield, nebula wash, shooting stars, the warp of a
view change), the work sits on dark lit glass in front of it, the brand lives in the details. `src/css/stellar.css`
is StellarHub's `base.css`, unchanged; `src/css/reader.css` adds StellarReader's pieces with tokens only
(`tools/check.mjs` fails on a stray hex colour).

## The frame
- One left panel on every screen (`#side`, 21 vw, 262 to 320 px): recent files, places and drives; in Modules it
  becomes the store's sections. Its content cross-fades when the view changes; the frame never moves.
- The content is large on the right (`#views`); the dock is below, centred, with StellarHub's magnification.
- The top bar: the brand, the search (`Ctrl K`), sound and settings, the window's buttons (the window is frameless).

## The desk and the sheet
- A document is a sheet on a desk: 860 px wide (A4, a little larger), text at 16 px / 1.75.
- Markdown is one endless sheet; *A4 pages* deals the blocks into pages of A4 proportion (a heading never stays alone
  at a page's foot), numbered "1 de 3". Word documents always open as pages; a list or table longer than a page
  goes on on the next one.
- Three sheet colours, set as tokens on the sheet itself so code, tables and quotes follow: Night (the app's glass),
  Paper (StellarHub's Star chart day tokens), Sepia.
- The tools float above the sheet in a pill: read / edit, zoom, the sheet's colour, endless / pages, the outline,
  save (a dot when there are changes), export. The sheet is scaled to fit a narrow window, on top of the zoom.

## The viewers
Every kind of file is drawn on the same desk, under the same floating tools, with the facts of the file in the
header line and, in focus mode, in the info panel. Each keeps the sheet's language:
- **Sheet kinds** (Markdown, Word, books, e-mails, code, JSON, tables, SQLite, logs, fonts): a sheet in Night, Paper
  or Sepia; zoom and colour in the tools. Books use a serif and indented paragraphs; e-mails are a letter with its
  header block and attachment chips; fonts show the font itself (its name, your text, sizes, characters).
- **Desk kinds** (PDF, 3D models): a rounded panel that fills the desk under the tools; they bring their own controls
  (the system's PDF bar; drag, wheel and double click for a model), so the tools only add what the app adds.
- **Folder kinds** (archives): a list on a sheet, breadcrumbs above, one row per file, a save button on hover; what is
  opened from inside gets a button back to its archive (or e-mail).
- Editing is the sheet itself: a textarea for text kinds, the sheet as a rich editor for Word, with a format bar that
  replaces the sheet colours while editing.

## Focus mode
- Nothing but the document: the sheet in the middle, the outline outside it on the left, the document's facts on the
  right (words, reading time, how far you are, saved or not, a few keys), the tools above.
- The rail: a vertical pill on the left edge at a third of its opacity until the pointer comes near; the planet opens
  the menu (the file, recent files, open, search, export, the full app).
- The window's buttons appear when the pointer reaches the top right corner. Below 1560 px the side columns step away
  and the outline floats as a panel.

## The store
- App Store / Play Store shapes in the Orbital look: a hero carousel (7 s, waits under the pointer), shelves, a
  numbered list, an editorial card; a module's page with its icon, a strip of facts, screenshots drawn in HTML
  (`js/mocks.js`, no images), what's new, formats and information.
- Module icons: a squircle in the module's tone with the glyph in white and a faint orbit across it.
- The button: *Abrir* for what is included (today, all fourteen), *Pronto* for a module still on its way; nothing
  pretends to download. A format a module does not open yet is named on its page as coming later.

## File icons
Material Icon Theme (VS Code's), looked up like VS Code does: the whole file name, then the longest extension; folders
by name, Spanish names included. Interface icons stay StellarHub's line icons (24 units, 1.4 px).

## Motion and sound
StellarHub's curves (`--e-out`, `--e-snap`, `--e-io`, the damped springs), `assemble()` entrances, the warp between
views, View Transitions between the two windows. Sounds are StellarHub's, with its rules: one per gesture, hover only
for a real mouse movement, a navigate click with a swoosh.
