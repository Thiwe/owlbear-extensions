# Card Compendium — Owlbear Rodeo extension

Browse a library of card images in color-coded accordion menus (inspired by the
Foundryborne compendium): sections → colored groups → cards, with search and a
full-size viewer with previous/next paging.

**Install link:** `https://thiwe.github.io/owlbear-extensions/card-compendium/manifest.json`
(paste under **Add Extension** in your Owlbear profile)

## How it gets cards

This extension ships **no card images**. You import a folder of images once
(drag it from your file explorer onto the drop zone, or click to pick), and the
cards are stored in your browser's IndexedDB — locally, never uploaded
anywhere. Each player who wants the compendium imports their own copy.

The folder structure becomes the menu:

```
MyCards/
  Domains/            <- section
    Arcana/           <- color-coded group
      L01 Rune Ward.webp
  Ancestries/         <- cards directly in a section work too
    Goblin.webp
```

- A `L01 ` / `L10 ` filename prefix becomes a level badge and sort order.
- A plain numeric prefix (`1 Foundation.webp`) sets sort order only.
- Known Daggerheart domain and class names get their official-ish colors;
  anything else gets a stable auto-color.
- Re-importing the same paths overwrites in place (easy updates); "Add folder"
  merges more sections in; "Clear" wipes the library.

## Companion: card extraction

The cards themselves can be produced from the free Darrington Press card PDFs
with a local script (PyMuPDF) that crops each card and writes this folder
structure. The art is copyrighted, which is why images are imported locally
per-browser instead of being hosted with the extension.

## Development

Plain HTML/CSS/JS, no build step, no SDK dependency (works identically in a
plain browser tab). `manifest.json` uses root-relative GitHub Pages paths.
Bump `?v=N` in `index.html` when changing `app.js`/`style.css` (Pages caches
~10 min). Test hook: `window.__ingest([{file, relPath}])`.
