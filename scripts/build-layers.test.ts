import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { buildLayers } from './build-layers.ts'

// Write a layers folder from { 'layer/file.json': json } and return its path.
function fixture(files: Record<string, object>): string {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'layers-'))
    for (const [name, json] of Object.entries(files)) {
        fs.mkdirSync(path.join(dir, path.dirname(name)), { recursive: true })
        fs.writeFileSync(path.join(dir, name), JSON.stringify(json))
    }
    return dir
}

const manifest = {
    id: 'political',
    name: 'Political',
    dimension: 'overworld',
    titleField: 'name',
    fields: [{ key: 'name', label: 'Name', type: 'text' }, { key: 'entities', label: 'Political entities', type: 'entities' }],
}
const nations = { id: 'nations', name: 'Nations', dimension: 'overworld', titleField: 'name', fields: [{ key: 'name', label: 'Name', type: 'text' }] }
const nation = { type: 'Feature', id: 'ent_a', geometry: null, properties: { name: 'Adfelis' } }
const polygon = {
    type: 'Feature',
    id: 'pol_a',
    geometry: { type: 'Polygon', coordinates: [[[0, 0], [10, 0], [10, 10], [0, 0]]] },
    properties: { entities: ['ent_a'] },
}
const hidden = { ...polygon, id: 'pol_b', properties: { entities: ['ent_a'], hidden: true } }

test('builds visible objects and an index', () => {
    const src = fixture({
        'nations/layer.json': nations,
        'nations/ent_a.json': nation,
        'political/layer.json': manifest,
        'political/pol_a.json': polygon,
        'political/pol_b.json': hidden,
    })
    const out = path.join(src, 'out')
    buildLayers(src, out)

    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(out, 'index.json'), 'utf8')), [nations, manifest])
    const built = JSON.parse(fs.readFileSync(path.join(out, 'political.json'), 'utf8'))
    assert.deepEqual(built.features.map((f: { id: string }) => f.id), ['pol_a'])
})

test('reports every problem at once', () => {
    const src = fixture({
        'nations/layer.json': nations,
        'nations/ent_a.json': nation,
        'nations/ent_b.json': { ...nation, id: 'ent_b' }, // duplicate entity name
        'nations/pol_e.json': { ...polygon, id: 'pol_e' }, // nations have no shape
        'political/layer.json': manifest,
        'political/ent_f.json': { ...nation, id: 'ent_f', properties: { name: 'Bob' } }, // only nations are shapeless
        'political/pol_a.json': { ...polygon, properties: { entities: ['ent_c'] } }, // no such entity
        'political/pol_c.json': { ...polygon, id: 'pol_d' }, // wrong file name
        'nether/layer.json': { ...manifest, id: 'wrong' },
    })
    assert.throws(() => buildLayers(src, path.join(src, 'out')), (e: Error) => {
        assert.match(e.message, /doesn't match its folder "nether"/)
        assert.match(e.message, /pol_c\.json: File name doesn't match ID "pol_d"/)
        assert.match(e.message, /ent_b\.json: Duplicate entity name "Adfelis"/)
        assert.match(e.message, /Lists missing entity "ent_c"/)
        assert.match(e.message, /pol_e\.json: [^]*Nations have no shape/)
        assert.match(e.message, /ent_f\.json: [^]*Needs a shape: only nations have none/)
        return true
    })
    assert.ok(!fs.existsSync(path.join(src, 'out')))
})
