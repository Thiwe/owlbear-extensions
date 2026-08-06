# Folder Importer — Owlbear Rodeo extension

Drop a folder from your file explorer onto the extension window and it finds every
image inside it — subfolders included — and bulk-imports them into your Owlbear
Rodeo asset library.

**Install link:** `https://thiwe.github.io/owlbear-folder-importer/manifest.json`
(paste under **Add Extension** in your Owlbear profile)

## How it works

1. Open the extension in a room and drag a folder from Windows Explorer / Finder
   onto the drop zone (or click the zone to pick a folder).
2. It lists what it found, grouped per subfolder, with image counts and sizes.
3. Pick the asset type (Characters, Props, Maps, …), untick any folders you don't
   want, and hit **Upload**.
4. Each folder is sent to Owlbear's own image importer as one batch — confirm each
   batch in the dialog that opens. Owlbear applies its usual processing (WebP
   conversion with Storage Saver, sizing, etc.).

Supported formats: `jpg` `jpeg` `png` `webp` `gif` `svg` `avif`. Other files are
skipped silently.

## About folder hierarchy

Owlbear's extension API can't create folders in your asset library or target
uploads into them (`ImageUpload` has no folder field), so a dropped folder tree
can't be mirrored fully automatically. However, uploads land in whichever
folder is currently **open in the Asset Manager**, so mirroring a structure is
quick:

1. Create and open the target folder in the Asset Manager.
2. Click the ⥅ button on the matching row in the extension — only that
   subfolder's images are uploaded, straight into the open folder.
3. Repeat per subfolder.

There's also an optional "Folder path in names" toggle that bakes each image's
subfolder path into its asset name (e.g. `goblins - archer`), which makes
search-and-**Move to** sorting easy if you'd rather upload everything at once.

## Development

Plain HTML/CSS/JS, no build step. `manifest.json` uses root-relative paths tied
to GitHub Pages (`/owlbear-folder-importer/…`) because Owlbear resolves manifest
paths against the site origin. Bump the `?v=N` query params in `index.html` when
changing `app.js`/`style.css` — GitHub Pages caches for ~10 minutes.

For a quick UI check outside Owlbear, serve the folder
(`python -m http.server`) and open it in a browser — uploads are disabled but
scanning and listing work, and `window.__ingest` lets you inject fake files from
the console.
