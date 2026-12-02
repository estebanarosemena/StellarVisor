# StellarVisor: product context

## What it is
A very light reader and editor for the files people keep around: notes, documentation, code, data and pictures,
and also PDF, Word documents, books, e-mails, archives, databases, logs, fonts, 3D models and prints, diagrams, subtitles,
calendars, contacts, music and videos (twenty-seven viewers, all included, and community viewers from a public catalog). One
small desktop app (Rust + Tauri 2, one plain HTML/CSS/JS interface drawn by the system's webview) that opens a file
quickly, shows it well and lets you change it without a heavy editor. The reading side of the Stellar family; its
look is StellarHub's.

## Users
- **People with notes and documents**: Markdown, text, the odd CSV or JSON someone sent them. They want it to open at
  once and look good, and to fix a line without installing an IDE.
- **Tinkerers and developers** who live in files: they want colours for their language, a JSON they can fold, a table
  they can sort, a search across their folders, and keyboard shortcuts for all of it.
- Languages: the interface is written in English and translated into the same eight languages as StellarHub
  (Español, Português (Brasil), Italiano, Français, 简体中文, 日本語, Русский); it follows Windows by default.

## Surfaces and modes
- **StellarVisor**: a left panel that follows the screen (Home: pinned folders, places, drives; the reader: the
  document's folder as a tree; the Viewer store: its sections), with what is open and the three sections (Home,
  Viewers, Document) at its foot; the content large on the right, up to the window's edges.
- **Focus mode**: the window a file opens in from Windows (a double click, Open with), and the sheet's full-screen
  button. Only the sheet, the outline outside it, the document's facts, the
  floating tools and a minimal rail; nothing else competes with the document.
- Start screen (the boot overlay): the mark, the sheet breathing and a light running along its ring, seconds long.

## Brand commitments (StellarHub's, pinned by the owner)
- Space, galaxy, stellar: the animated starfield, the deep-space palette and the nebula wash stay.
- Coral `#FF7A66` and ice `#9ED6FF` are the accents.
- StellarHub's planet-with-orbit mark is the identity; in StellarVisor the planet is a coral sheet of paper with its
  corner folded, the ice ring around it (src/img/logo.svg). No moon.
- Unbounded (display) + Onest (text), both bundled. StellarHub's Orbital sounds.

## Constraints
- Light above all: a small installer, a quick start, nothing loaded that the open file does not need.
- Must stay fast on integrated GPUs: transform and opacity only, decoration slows down when idle, no new
  backdrop-filter on large areas, no per-frame loops besides the sky; when nothing is touched the frame loop sleeps.
- Writing: sentence case, no ALL-CAPS labels, no emojis in the UI, no purple gradients.
- Layouts are designed for 1100 x 700 CSS px and must not wrap badly or overlap there; focus mode down to 720 x 560.
- Nothing is faked in the app: what is not built yet says so (each viewer's page names what comes later for it,
  and the store's captions show only what works today).
