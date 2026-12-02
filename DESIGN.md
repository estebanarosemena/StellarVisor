---
name: StellarVisor
description: StellarHub's Orbital design system (observatory glass), with a desk and a sheet for documents.
inherits: StellarHub DESIGN.md (src/css/stellar.css is its base.css, copied as it is)
sheet:
  width: "860px (A4 at 96 dpi, a little larger)"
  height: "1216px (A4 proportion; the endless sheet's minimum)"
  padding: "84px 92px 96px"
  themes: { night: "the app's glass", paper: "StellarHub's Star chart day tokens", sepia: "warm paper" }
---

# StellarVisor design system

## Overview
Everything StellarHub promises holds here: the sky is alive (starfield, nebula wash, shooting stars, the warp of a
view change), the work sits on dark lit glass in front of it, the brand lives in the details. `src/css/stellar.css`
is StellarHub's `base.css`, unchanged; `src/css/reader.css` adds StellarVisor's pieces with tokens only
(`tools/check.mjs` fails on a stray hex colour).

## The frame
- One left panel on every screen (`#side`, 300 px, narrower by dragging its edge down to 220, hidden with `Ctrl B`),
  flat on the sky. Its top part follows the view: on Home pinned folders, places and drives; in the reader the
  document's folder as a tree (guides for the levels, the open file in the accent, the keyboard's row ringed); in the
  Viewer store its sections, with Official / Community at the foot. Below it on every screen: what is open (a close
  button each, a dot for unsaved changes) and the three sections (Home, Viewers, Document) in a row. It cross-fades
  when the view changes; the frame never moves.
- The content is large on the right (`#views`), up to 12 px from the window's edges, so the sky shows around it.
- The top bar: the brand, the search (`Ctrl K`), sound and settings, the window's buttons (the window is frameless).

## The desk and the sheet
- A document is a sheet on a desk: 860 px wide (A4, a little larger), text at 16 px / 1.75.
- Markdown is one endless sheet; *A4 pages* deals the blocks into pages of A4 proportion (a heading never stays alone
  at a page's foot), numbered "1 of 3". Word documents always open as pages; a list or table longer than a page
  goes on on the next one.
- Three sheet colours, set as tokens on the sheet itself so code, tables and quotes follow: Night (the app's glass),
  Paper (StellarHub's Star chart day tokens), Sepia.
- The document sits on a light desk (white paper by default) with one bar on top: the file, its folder, whether it
  is saved, then read / edit, zoom, the sheet's colour, endless / pages, the outline, save, export, focus mode and
  close. In focus mode the tools float above the sheet in a pill. The sheet is scaled to fit a narrow window.

## The viewers
Every kind of file is drawn on the same desk, under the same floating tools, with the facts of the file in the
header line and, in focus mode, in the info panel. Each keeps the sheet's language:
- **Sheet kinds** (Markdown, Word, books, e-mails, code, JSON, tables, SQLite, logs, fonts): a sheet in Night, Paper
  or Sepia; zoom and colour in the tools. Books use a serif and indented paragraphs; e-mails are a letter with its
  header block and attachment chips; fonts show the font itself (its name, your text, sizes, characters).
- **Desk kinds** (PDF, 3D models): a rounded panel that fills the desk under the tools; they bring their own controls
  (the system's PDF bar; drag, wheel and double click for a model), so the tools only add what the app adds.
- **Comics** (part of Books): the pages lie on the desk itself with a sheet's shadow, one page or two meeting at the
  spine (a soft fold, square inner corners); how to view them sits in the floating tools (two pages, cover alone, fit
  width or height, manga order, thumbnails), where you are in a pill under the pages (first, previous, the series and
  title, a slider, "12–13 of 120", next, last) that stays in sight while a page taller than the window scrolls. The
  thumbnails are a glass strip over the bottom of the pages.
- **Folder kinds** (archives): a list on a sheet, breadcrumbs above, one row per file, a save button on hover; what is
  opened from inside gets a button back to its archive (or e-mail).
- **Developer kinds** (diffs, certificates, programs, event logs, web archives, profiles) are sheet kinds too: a wide
  sheet with a sticky bar of its own (how to show a diff, the filters of a log) and cards in the sheet's tokens; a web
  archive is a letter like an e-mail, a profile's flame graph a canvas on the sheet.
- **3D printing** (G-code) is a sheet kind with a canvas: the layer seen from above on its bed, a layer slider and the
  slicer's facts beside it; each line type keeps one colour of the chart palette in light and dark. A table's
  **chart** is a canvas above the table (the table stays as its text view): one axis, the palette's fixed order, a
  legend from two series on, a tooltip, numbers and dates in the language's formats.
- **Photos the webview can't draw** (iPhone HEIC, camera RAW) open in the Images viewer as any picture; a RAW carries
  a glass note that it is the camera's preview, and a missing Windows codec is a friendly card with the Store links.
- Editing is the sheet itself: a textarea for text kinds, the sheet as a rich editor for Word, with a format bar that
  replaces the sheet colours while editing.

## Focus mode
- Nothing but the document: the sheet in the middle, the outline outside it on the left, the document's facts on the
  right (words, reading time, how far you are, saved or not, a few keys), the tools above.
- The rail: a vertical pill on the left edge at a third of its opacity until the pointer comes near; the mark (the coral
  sheet in its ice ring) opens the menu (the file, recent files, open, search, export, the full app).
- The window's buttons appear when the pointer reaches the top right corner. Below 1560 px the side columns step away
  and the outline floats as a panel.

## The store
- App Store / Play Store shapes in the Orbital look: a hero carousel (7 s, waits under the pointer), shelves, a
  numbered list, an editorial card; a viewer's page with its icon, a strip of facts, screenshots drawn in HTML
  (`js/mocks.js`, no images), what's new, formats and information.
- Viewer icons: a squircle in the viewer's tone with the glyph in white and a faint orbit across it.
- The button: *Open* for what is included (today, all twenty-seven), *Coming soon* for a viewer still on its way; nothing
  pretends to download (a community viewer's *Get* really downloads it). A format a viewer does not open yet is named on its page as coming later.

## File icons
Material Icon Theme (VS Code's), looked up like VS Code does: the whole file name, then the longest extension; folders
by name, Spanish names included. Interface icons stay StellarHub's line icons (24 units, 1.4 px).

## Motion and sound
StellarHub's curves (`--e-out`, `--e-snap`, `--e-io`, the damped springs), `assemble()` entrances, the warp between
views, View Transitions between the two windows. Sounds are StellarHub's, with its rules: one per gesture, hover only
for a real mouse movement, a navigate click with a swoosh.
