# AGENTS.md

You have free rein to edit this codebase. I have everything tracked in Git, so be careful before running destructive Git commands.

When you fix something that was in the below "Roadmap", please remove it from the list.

If you can accomplish something with less code, please do so. If you can accomplish something with more code but better readability, please do so.

## Roadmap

Built from [DESIGN.md](DESIGN.md). Each item should be one reviewable change. Items are numbered so they can be approved by number; when one is done, delete it and leave the other numbers alone.

### Milestone 7: Backups

- **Backups.** A `backup` service that dumps Postgres nightly into the backups volume. Verify that pushes to the layers remote work after every commit.

### Milestone 8: Dynmap

Our Dynmap is at http://dynmap.elgeis.com:10102/ (`/up/configuration` lists its worlds and maps). We use the Overworld's top-down map: world `8302018`, map `flat2`, 128px PNG tiles at 16px per block, with 7 zoomed-out levels. A tile is at `/tiles/8302018/flat2/<rx>_<ry>/<zoom><tx>_<ty>.png`, where:

- `<zoom>` is empty at full size, or one `z` per zoomed-out level then `_` (`zz_` is 2 levels out). At `n` levels out, a tile covers `8 × 2^n` blocks a side, and `tx`/`ty` are multiples of `2^n`.
- `tx = floor(x / 8)` and `ty = floor(-z / 8)` in full-size tile units (`ty` grows northward), and the folder is `rx = floor(tx / 32)`, `ry = floor(ty / 32)` (the server seems to ignore the folder, but use the right one).
- Tiles answer `If-None-Match` with `304` when unchanged, and missing tiles come back as a 143-byte blank PNG.

`n` levels out is Leaflet zoom `4 - n` (one pixel per block is zoom 0), so a Leaflet tile `(x, y)` at zoom `4 - n` is the Dynmap tile `tx = x × 2^n`, `ty = -(y + 1) × 2^n`.

- **Scrape the Dynmap nightly.** A `dynmap` service in `compose.yaml` downloads the tiles covering the world border (-5500 to 5500) from 2 to 7 levels out (Leaflet zooms 2 to -3, which is as far in as our map goes), about 160k tiles, a few at a time so the server isn't swamped. It saves them in Leaflet's own `<zoom>/<x>/<y>.png` layout in a `tiles` volume, so the frontend needs no knowledge of Dynmap's scheme, and keeps each tile's ETag beside it, so a nightly run only downloads what changed. Each tile is written to a temporary file and renamed into place, so a half-done run never shows a broken tile. It runs once at start if the volume is empty. Caddy serves the volume at `/tiles/`.
- **Draw the scraped tiles.** In `map.ts`, an `L.tileLayer('/tiles/{z}/{x}/{y}.png', { tileSize: 128, minNativeZoom: -3, maxNativeZoom: 2 })` bounded at the world border replaces the `dynmap.jpg` image overlay, keeping its name in the layers control, its opacity, and its place at the bottom. Then delete `dynmap.jpg`.

### Milestone 9: Nether Highway

- **Leave the political map alone while the Nether Highway is shown.** While the `nether` layer is turned on in the layers control, the base layer (the political map) can't be clicked or hovered, so clicks reach the highway and its portals instead of the nations beneath them. Turning the highway off makes it selectable again.
- **Label the portals where there's room.** Show each Nether portal's name beside it, placed by a label-placement algorithm that tries a few spots around the portal (right, left, above, below) and keeps the first that doesn't overlap another label, a portal, or the highway's lines. Labels with no free spot are hidden, and placement reruns when the map is zoomed or the layer changes.

### Milestone 10: Export API

- **Export without a browser.** `curl '/api/export?format=jpg&scale=2&from=-1000,-500&to=1000,500&zoom=-1&layers=…'` returns the image, taking the same params as `/export` (see `export.ts`). A `renderer` service in `compose.yaml` (on Microsoft's Playwright image, with a small Node server) opens `/export` in headless Chromium with a big window, so there are fewer screenfuls to pan across, and returns what the export makes. Caddy routes `/api/export` to it. To allow that, `/export` gets a param that skips the form and starts at once, and the page exposes a function that resolves to the finished image instead of downloading it. The service renders one export at a time, and refuses images over a size cap or that take too long. It caches results by their params and the layers repo's commit.
