# Privacy

StellarVisor runs on your PC and works with your own files. It has **no account, no telemetry, no analytics and no
ads**, and it never sends anything about you, your files or what you do with them to its author or to anyone else.

## What it reads and writes
- A file is read when you open it and written only when you save it (`Ctrl S`). Saving goes through a temporary file
  next to the original and a rename, so the original is never left half written.
- StellarVisor writes only where you decided: a file you opened, a path you chose in a *Save* dialog, or inside a
  folder you chose to extract an archive into. Editing a Word document saves a copy; the original is never replaced.
- Archives, books, Word documents, e-mails, databases, fonts and 3D models are read inside the app; nothing is
  uploaded or sent anywhere to read them.
- The explorer lists the folders you open; the search walks your user folder while you type, in memory, and keeps
  nothing.
- It keeps, on your PC only (the webview's local storage): the list of recent files (paths and names), your settings
  (sounds, the sheet's colour, zoom, pages, the outline, light or dark), your pinned folders, where you got to in each
  book, song and video, and nothing else. In its data folder: the community viewers you got, and a short note while an
  update installs. An update it downloads waits in your temporary folder (`%TEMP%\StellarVisor-update`) until it is
  installed, and is deleted after that (or when you uninstall StellarVisor).

## When StellarVisor goes online
Pictures from the internet in a document, a book or an e-mail are **not fetched** (an e-mail's tracking
pixels never tell the sender you opened it); a note says how many were left out. A link you click opens in your
browser; that is your browser's request, not StellarVisor's. The window's content security policy keeps it to
StellarVisor's own files.

**Updates.** When it opens and every 6 hours, StellarVisor asks GitHub (`api.github.com`) for the latest release of
this repository, with no account and nothing about you beyond what any web request carries (your IP address, to
GitHub). If you install an update, the installer comes from this repository's release files on `github.com` (and
the GitHub hosts it redirects to), is checked (SHA-256 and the author's signature) and runs; nothing is sent.
*Settings > Updates > Check for updates automatically* turns the check off, and then StellarVisor only asks when
you press *Check now*.

**Community.** Besides updates, there is the **Community** page (*Viewers > Community*), and only while it is open: it reads the catalog
of community viewers from GitHub (`raw.githubusercontent.com`) and their stars and comments (`api.github.com`), with
no account and nothing about you beyond what any web request carries (your IP address, to GitHub). *Get* downloads
that viewer's files from the same place and checks each one against the catalog's SHA-256 before keeping it in
StellarVisor's data folder. A community viewer runs in a sandboxed frame with no network, no access to your disk and
no way to reach StellarVisor: it only receives the file you open with it. Rating and commenting happen on GitHub, in
your browser.
