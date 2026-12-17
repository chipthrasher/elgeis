# AGENTS.md

You have free rein to edit this codebase. I have everything tracked in Git, so be careful before running destructive Git commands.

When you fix something that was in the below "Roadmap", please remove it from the list.

If you can accomplish something with less code, please do so. If you can accomplish something with more code but better readability, please do so.

## Roadmap

Built from [DESIGN.md](DESIGN.md). Each item should be one reviewable change. Items are numbered so they can be approved by number; when one is done, delete it and leave the other numbers alone.

### Milestone 7: Backups

- **Backups.** A `backup` service that dumps Postgres nightly into the backups volume. Verify that pushes to the layers remote work after every commit.

### Milestone 9: Nether Highway

- **Leave the political map alone while the Nether Highway is shown.** While the `nether` layer is turned on in the layers control, the base layer (the political map) can't be clicked or hovered, so clicks reach the highway and its portals instead of the nations beneath them. Turning the highway off makes it selectable again.
- **Label the portals where there's room.** Show each Nether portal's name beside it, placed by a label-placement algorithm that tries a few spots around the portal (right, left, above, below) and keeps the first that doesn't overlap another label, a portal, or the highway's lines. Labels with no free spot are hidden, and placement reruns when the map is zoomed or the layer changes.

### Milestone 10: Export API

- **Export without a browser.** `curl '/api/export?format=jpg&scale=2&from=-1000,-500&to=1000,500&zoom=-1&layers=…'` returns the image, taking the same params as `/export` (see `export.ts`). A `renderer` service in `compose.yaml` (on Microsoft's Playwright image, with a small Node server) opens `/export` in headless Chromium with a big window, so there are fewer screenfuls to pan across, and returns what the export makes. Caddy routes `/api/export` to it. To allow that, `/export` gets a param that skips the form and starts at once, and the page exposes a function that resolves to the finished image instead of downloading it. The service renders one export at a time, and refuses images over a size cap or that take too long. It caches results by their params and the layers repo's commit.
