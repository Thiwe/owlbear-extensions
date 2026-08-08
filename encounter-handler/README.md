# Encounter Handler — Owlbear Rodeo extension

A Daggerheart adversary library for the GM: import statblocks, then drop
tokens into the scene with the key stats shown in small circles around them —

```
Difficulty: 13 | Thresholds: 14/27 | HP: 10 | Stress: 5
ATK: +4 | Tail Whip: Very Close | 2d8+6 Physical
Experience: Wind Rider +2
```

becomes a token with a purple Difficulty circle (top-left), red HP circle
(top-right, `0/10`), blue ATK circle (left), amber Stress circle (right), a
thresholds pill (`14/27`, bottom), and attack + experience pills underneath.

**Install link:** `https://thiwe.github.io/owlbear-extensions/encounter-handler/manifest.json`
(paste under **Add Extension** in your Owlbear profile)

## Getting adversaries in

Three ways, all stored locally in this browser's IndexedDB:

1. **URL** — paste an adversary page URL (e.g.
   `https://heartofdaggers.com/homebrew/adversaries/sky-eater/`) and hit
   Fetch. The page text is parsed for the standard Daggerheart statblock
   lines; the page's title and image become the entry's name and token art.
   Pages that block cross-origin reads are fetched through a fallback chain:
   direct → this site's `/proxy` (Cloudflare deployment only) → public CORS
   mirrors. If every route fails, paste the text instead.
2. **Folder** — drop a folder like the card compendium does. Images become
   entries (grouped by their folder); a `.txt`/`.md` file with the same
   basename as an image is parsed as its statblock. Text files without an
   image work too.
3. **Paste** — paste the statblock text straight in.

Every entry opens into an editable statblock form, so partial parses (or
image-only imports) can be fixed by hand — or by pasting text into the
"parse into fields" box.

## Tokens

"Add to scene" places the token at the viewport center (grid-snapped,
nudged when adding copies — copies get numbered names). Adversary art is
used when available: web images by URL, folder images downscaled to a
256 px circular webp data URI so other players can see them. Without art
you get a circle colored by adversary type with the name's initials.

Badges are locked, non-interactive attachments, so they move with the
token and are deleted with it.

## Running the encounter

Select a placed token and pick **Encounter Tracker** in its context menu:
HP and Stress steppers (Daggerheart-style: you *mark* up to the max), the
damage thresholds reminder, and the attack/experience lines. Marks update
the HP/Stress circles on the map live for everyone.

## Development

Plain HTML/CSS/JS, no build step. `background.html` registers the context
menu (needs `background_url` in the manifest); `contextmenu.html` is the
embed. Bump `?v=N` in the HTML files when changing JS/CSS (Pages caches
~10 min). Test hooks in a plain browser tab: `window.__parse(text)`,
`window.__ingest([{file, relPath}])`.

Untested-in-app assumptions worth checking on first run: shape items are
positioned by their center (matches other badge extensions); `data:` URLs
work as image item URLs (fallback: the token becomes a colored circle if
the data URI is over ~200 KB, but a broken render would need a real host).
