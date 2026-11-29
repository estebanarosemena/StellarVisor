# Privacy

StellarReader runs on your PC and works with your own files. It has **no account, no telemetry, no analytics and no
ads**, and it never sends anything about you, your files or what you do with them to its author or to anyone else.

## What it reads and writes
- A file is read when you open it and written only when you save it (`Ctrl S`). Saving goes through a temporary file
  next to the original and a rename, so the original is never left half written.
- StellarReader writes only where you decided: a file you opened, a path you chose in a *Save* dialog, or inside a
  folder you chose to extract an archive into. Editing a Word document saves a copy; the original is never replaced.
- Archives, books, Word documents, e-mails, databases, fonts and 3D models are read inside the app; nothing is
  uploaded or sent anywhere to read them.
- The explorer lists the folders you open; the search walks your user folder while you type, in memory, and keeps
  nothing.
- It keeps, on your PC only (the webview's local storage): the list of recent files (paths and names), your settings
  (sounds, the sheet's colour, zoom, pages, the outline, light or dark), where you got to in each book, and nothing
  else.

## When StellarReader goes online
It doesn't. Pictures from the internet in a document, a book or an e-mail are **not fetched** (an e-mail's tracking
pixels never tell the sender you opened it); a note says how many were left out. A link you click opens in your
browser; that is your browser's request, not StellarReader's. The window's content security policy keeps it to
StellarReader's own files. Future versions that download modules will say so here before they do.
