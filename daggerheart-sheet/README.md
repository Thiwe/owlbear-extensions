# Daggerheart Sheet — Owlbear Rodeo extension

A visual Daggerheart character sheet with a Diablo-style equipment doll: portrait in the middle, item slots around it. Clicking a slot opens a single editor window where everything happens in one place — paste an image URL (it loads and saves immediately), drag to pan, pinch or scroll to zoom, and fill in the item's name, tier and details. The portrait editor also shows a movable circle: drag it over the character's face (scroll or use the slider to resize) and hit **Add to scene** to create a round token from exactly that part of the portrait, dropped in the middle of the current scene for the player to use. Below the doll: Evasion, Armor, thresholds, HP/Stress/Armor/Hope pips, conditions, and tabs for General, Rest, Inventory, Background, Journal and domain Cards (loadout + vault).

Everything is plain HTML/CSS/JS — no build step, no dependencies to install. The Owlbear SDK loads from a CDN.

## Try it in 2 minutes

```
cd daggerheart-sheet
python3 -m http.server 8000
```

Then either:

- Open `http://localhost:8000` in a browser — this is **preview mode** (a banner says so). The sheet works fully but saves to your browser's localStorage instead of the game room.
- Note: `manifest.json` uses root-relative paths tied to the GitHub Pages layout (`/owlbear-extensions/daggerheart-sheet/…`), because Owlbear resolves manifest paths against the site origin. To add a localhost manifest to Owlbear directly, temporarily change those paths to `/index.html` and `/icon.svg`.

## Host it for your table

Localhost only works on your own machine. For your players' devices, host the folder on any static host. GitHub Pages is free:

1. Create a repository and push these files to it.
2. Repository **Settings → Pages → Deploy from a branch**, pick `main`, folder `/ (root)`.
3. Your manifest URL becomes `https://<you>.github.io/<repo>/manifest.json` — that's the link everyone adds under **Add Extension** in their Owlbear profile (or just you, if you're hosting the room).

## How saving works

- Inside Owlbear, all characters live in the **room's metadata**, so the whole table sees the same character list and edits sync live — great for a GM watching the kids' sheets.
- Room storage is small. Item images are stored as URLs plus three numbers (never the image itself), so gear costs almost nothing — but keep journals reasonable if you run many characters in one room.
- If a save fails you'll get a notification; trim some text and it will save again.
- Image URLs must be publicly reachable. If a link dies later, the slot just falls back to its placeholder icon.

## Make it yours

- **Language**: all labels sit in the config objects at the top of `app.js` (`SLOTS`, `TABS`, `PIP_ROWS`, `CONDITIONS`, `DOMAINS`, `GOLD`) plus the panel templates right below — easy to switch to Swedish.
- **Slots**: sizes, labels and placeholder icons are in `SLOTS`. The pan/zoom math adapts automatically if you resize them.
- **Theme**: colors and fonts are CSS variables in `style.css` under `:root`.
- **Loadout cap**: `LOADOUT_CAP` in `app.js` (default 5).
