// Copies the server's Dynmap into a folder of tiles the map draws beneath
// every layer, in Leaflet's own layout, so the map needs no knowledge of
// Dynmap's:
//
//   <tiles dir>/<zoom>/<x>/<y>.png     a 128px tile
//   <tiles dir>/<zoom>/<x>/<y>.etag    its ETag, so the next run only fetches what changed
//
// The `dynmap` service runs this. It scrapes once at start if the folder is
// empty, then every night. To run it yourself once:
//   node scripts/scrape-dynmap.ts <tiles dir> --once

import fs from 'node:fs/promises'
import path from 'node:path'

// The Overworld's top-down map.
const DYNMAP = process.env.DYNMAP_URL ?? 'http://dynmap.elgeis.com:10102'
const TILES = `${DYNMAP}/tiles/8302018/flat2`
// Distance from (0, 0) to the world border (MAP_SIZE in src/map.ts).
const BORDER = 5500
// How many blocks north of z = 0 Dynmap's tile grid starts: one full-size tile.
// The map's does too (see CRS in src/map.ts).
const GRID_OFFSET = 8
// Leaflet zooms, from as far out as Dynmap goes to one short of as far in as
// our map goes: that last one is three quarters of the tiles, and the map
// stretches zoom 1 to fill it. The far-out ones are few, so the whole map
// shows early in a first run.
const ZOOMS = [-3, -2, -1, 0, 1]
// Downloads at once, so the server isn't swamped.
const AT_ONCE = 4
// When the nightly run starts, in UTC.
const NIGHTLY_HOUR = 9

interface Tile { zoom: number, x: number, y: number }

// Every Leaflet tile covering the world border.
export function* tiles(): Generator<Tile> {
    for (const zoom of ZOOMS) {
        const blocks = 128 / 2 ** zoom
        const index = (block: number) => Math.floor(block / blocks)
        for (let x = index(-BORDER); x <= index(BORDER); x++) {
            for (let y = index(-BORDER + GRID_OFFSET); y <= index(BORDER + GRID_OFFSET); y++) yield { zoom, x, y }
        }
    }
}

// Where Dynmap keeps a Leaflet tile. It numbers tiles in full-size (zoom 4)
// ones, counting northward. A zoomed-out tile has the number of the full-size
// tile in its north-west corner.
export function dynmapUrl({ zoom, x, y }: Tile) {
    const out = 4 - zoom, step = 2 ** out
    const tx = x * step, ty = -y * step
    const prefix = out ? 'z'.repeat(out) + '_' : ''
    return `${TILES}/${Math.floor(tx / 32)}_${Math.floor(ty / 32)}/${prefix}${tx}_${ty}.png`
}

// Brings one tile up to date. Says whether it changed.
async function fetchTile(dir: string, tile: Tile) {
    const file = path.join(dir, String(tile.zoom), String(tile.x), String(tile.y))
    const etag = await fs.readFile(file + '.etag', 'utf8').catch(() => undefined)
    const response = await fetch(dynmapUrl(tile), { headers: etag ? { 'If-None-Match': etag } : {} })
    if (response.status === 304) return false
    if (!response.ok) throw new Error(`${response.status} ${response.statusText}`)
    await fs.mkdir(path.dirname(file), { recursive: true })
    // Written aside and renamed into place, so nothing ever sees half a tile.
    const write = async (name: string, data: string | Uint8Array) => {
        await fs.writeFile(name + '.tmp', data)
        await fs.rename(name + '.tmp', name)
    }
    await write(file + '.png', new Uint8Array(await response.arrayBuffer()))
    const newTag = response.headers.get('ETag')
    if (newTag) await write(file + '.etag', newTag)
    else await fs.rm(file + '.etag', { force: true })
    return true
}

// `all` is shared by the workers, so it must be one iterator, not a list.
export async function scrape(dir: string, all: IterableIterator<Tile> = tiles()) {
    const started = Date.now()
    let changed = 0, failed = 0, done = 0
    // A few workers, each taking the next tile until there are none left.
    await Promise.all(Array.from({ length: AT_ONCE }, async () => {
        for (const tile of all) {
            try {
                // eslint-disable-next-line no-await-in-loop -- one at a time per worker, on purpose
                if (await fetchTile(dir, tile)) changed++
            } catch (e) {
                if (failed++ < 10) console.error(`Tile ${tile.zoom}/${tile.x}/${tile.y} failed:`, (e as Error).message)
            }
            if (++done % 1000 === 0) console.log(`${done} tiles checked`)
        }
    }))
    const minutes = Math.round((Date.now() - started) / 60000)
    console.log(`Scraped the Dynmap in ${minutes} min: ${done} tiles, ${changed} changed, ${failed} failed`)
}

// Milliseconds until the next nightly run.
function untilTonight(now = new Date()) {
    const next = new Date(now)
    next.setUTCHours(NIGHTLY_HOUR, 0, 0, 0)
    if (next <= now) next.setUTCDate(next.getUTCDate() + 1)
    return next.getTime() - now.getTime()
}

if (import.meta.main) {
    const [dir, once] = process.argv.slice(2)
    if (!dir) throw new Error('Usage: node scripts/scrape-dynmap.ts <tiles dir> [--once]')
    await fs.mkdir(dir, { recursive: true })
    if (once || !(await fs.readdir(dir)).length) await scrape(dir)
    while (!once) {
        // eslint-disable-next-line no-await-in-loop -- one run a night
        await new Promise(r => setTimeout(r, untilTonight()))
        // eslint-disable-next-line no-await-in-loop
        await scrape(dir).catch(e => console.error('Scraping the Dynmap failed:', e))
    }
}
