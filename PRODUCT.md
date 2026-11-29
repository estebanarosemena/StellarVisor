# StellarReader: product context

## What it is
A very light reader and editor for the files people keep around: notes, documentation, code, data and pictures,
and also PDF, Word documents, books, e-mails, archives, databases, logs, fonts and 3D models (fourteen modules,
all included). One
small desktop app (Rust + Tauri 2, one plain HTML/CSS/JS interface drawn by the system's webview) that opens a file
quickly, shows it well and lets you change it without a heavy editor. The reading side of the Stellar family; its
look is StellarHub's.

## Users
- **People with notes and documents**: Markdown, text, the odd CSV or JSON someone sent them. They want it to open at
  once and look good, and to fix a line without installing an IDE.
- **Tinkerers and developers** who live in files: they want colours for their language, a JSON they can fold, a table
  they can sort, a search across their folders, and keyboard shortcuts for all of it.
- Language: Spanish first (the interface), English for the repository.

## Surfaces and modes
- **StellarReader**: the left panel (recent files, places, drives; the store's sections in Modules), the content
  large on the right, the dock below. Home is the explorer; Modules is the store; a document opens on the right.
- **Focus mode**: the window a file opens in from the system. Only the sheet, the outline outside it, the document's
  facts, the floating tools and a minimal rail; nothing else competes with the document.
- Start screen (the boot overlay): the planet, seconds long.

## Brand commitments (StellarHub's, pinned by the owner)
- Space, galaxy, stellar: the animated starfield, the deep-space palette and the nebula wash stay.
- Coral `#FF7A66` and ice `#9ED6FF` are the accents.
- The planet-with-orbit mark is the identity; StellarReader's moon is a small sheet of paper.
- Unbounded (display) + Onest (text), both bundled. StellarHub's Orbital sounds.

## Constraints
- Light above all: a small installer, a quick start, nothing loaded that the open file does not need.
- Must stay fast on integrated GPUs: transform and opacity only, decoration slows down when idle, no new
  backdrop-filter on large areas, no per-frame loops besides the sky and the dock.
- Writing: sentence case, no ALL-CAPS labels, no emojis in the UI, no purple gradients.
- Layouts are designed for 1100 x 700 CSS px and must not wrap badly or overlap there; focus mode down to 720 x 560.
- Nothing is faked in the app: what is not built yet says so (each module's page names what comes later for it,
  and the store's captions show only what works today).
