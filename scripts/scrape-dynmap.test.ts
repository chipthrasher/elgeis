import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'

// A stand-in Dynmap: every tile is its own URL, with an ETag of "v1".
const requests: { url: string, etag?: string }[] = []
const server = http.createServer((req, res) => {
    requests.push({ url: req.url!, etag: req.headers['if-none-match'] })
    if (req.headers['if-none-match'] === '"v1"') return res.writeHead(304).end()
    res.writeHead(200, { ETag: '"v1"' }).end(req.url)
})
await new Promise<void>(r => server.listen(0, r))
process.env.DYNMAP_URL = `http://localhost:${(server.address() as { port: number }).port}`
const { dynmapUrl, scrape, tiles } = await import('./scrape-dynmap.ts')
after(() => { server.closeAllConnections(); server.close() })
const at = (url: string) => url.slice(process.env.DYNMAP_URL!.length)

test('maps Leaflet tiles to Dynmap tiles', () => {
    // Full size is zoom 4: one tile, 8 blocks. Block (100, -50) is in tile (12, 6).
    assert.equal(at(dynmapUrl({ zoom: 4, x: 12, y: -7 })), '/tiles/8302018/flat2/0_0/12_6.png')
    // Two levels out, south-west of the middle.
    assert.equal(at(dynmapUrl({ zoom: 2, x: -1, y: 0 })), '/tiles/8302018/flat2/-1_-1/zz_-4_-4.png')
    // Seven levels out, far from the middle: folders of 32 tiles.
    assert.equal(at(dynmapUrl({ zoom: -3, x: 5, y: -6 })), '/tiles/8302018/flat2/20_20/zzzzzzz_640_640.png')
})

test('covers the world border', () => {
    const all = [...tiles()]
    assert.equal(all.length, 39_544)
    assert.ok(all.some(t => t.zoom === -3 && t.x === -1 && t.y === -1))
    assert.ok(all.some(t => t.zoom === 1 && t.x === 85) && !all.some(t => t.zoom === 1 && t.x === 86))
    assert.ok(!all.some(t => t.zoom === 2))
})

test('downloads tiles, then only asks whether they changed', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tiles-'))
    const some = () => [{ zoom: 0, x: 1, y: 2 }, { zoom: -1, x: -3, y: 4 }].values()
    await scrape(dir, some())
    assert.equal(fs.readFileSync(path.join(dir, '0/1/2.png'), 'utf8'), '/tiles/8302018/flat2/0_-2/zzzz_16_-48.png')
    assert.equal(fs.readFileSync(path.join(dir, '-1/-3/4.etag'), 'utf8'), '"v1"')
    assert.deepEqual(fs.readdirSync(path.join(dir, '0/1')).sort(), ['2.etag', '2.png'])

    requests.length = 0
    fs.writeFileSync(path.join(dir, '0/1/2.png'), 'kept')
    await scrape(dir, some())
    assert.deepEqual(requests.map(r => r.etag), ['"v1"', '"v1"'])
    assert.equal(fs.readFileSync(path.join(dir, '0/1/2.png'), 'utf8'), 'kept')
})
