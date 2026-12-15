// A layers repo for tests, cloned from a stand-in remote with one nation (ent_a)
// and, in a small political layer, its polygon (pol_a).

import { after } from 'node:test'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { formatJson } from '../shared/format.ts'
import type { LayerObject } from '../shared/layer.ts'
import { LayersRepo } from './layers.ts'

export const git = (dir: string, ...args: string[]) => execFileSync('git', args, { cwd: dir, encoding: 'utf8' })

export const MANIFEST = {
    id: 'political', name: 'Political', dimension: 'overworld', titleField: 'name',
    fields: [
        { key: 'name', label: 'Name', type: 'text' },
        { key: 'color', label: 'Color', type: 'color' },
        { key: 'entities', label: 'Political entities', type: 'entities' },
    ],
}
export const NATIONS_MANIFEST = {
    id: 'nations', name: 'Nations', dimension: 'overworld', titleField: 'name',
    fields: [
        { key: 'name', label: 'Name', type: 'text' },
        { key: 'color', label: 'Color', type: 'color' },
    ],
}
export const NATION: LayerObject = { type: 'Feature', id: 'ent_a', geometry: null, properties: { name: 'Adfelis', color: '#ff0000' } }
export const POLYGON: LayerObject = {
    type: 'Feature', id: 'pol_a',
    geometry: { type: 'Polygon', coordinates: [[[0, 0], [10, 0], [10, 10], [0, 0]]] },
    properties: { entities: ['ent_a'] },
}

export function testRepo() {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'layers-'))
    after(() => fs.rmSync(tmp, { recursive: true }))

    const remote = path.join(tmp, 'remote')
    const files = { 'nations/layer.json': NATIONS_MANIFEST, 'nations/ent_a.json': NATION, 'political/layer.json': MANIFEST, 'political/pol_a.json': POLYGON }
    for (const [file, json] of Object.entries(files)) {
        fs.mkdirSync(path.join(remote, path.dirname(file)), { recursive: true })
        fs.writeFileSync(path.join(remote, file), formatJson(json))
    }
    git(remote, 'init', '--quiet', '--initial-branch=main')
    git(remote, 'add', '--all')
    git(remote, '-c', 'user.name=A', '-c', 'user.email=a@example.com', 'commit', '--quiet', '--message=From the remote')
    // Let the clone push to the checked-out branch.
    git(remote, 'config', 'receive.denyCurrentBranch', 'updateInstead')

    const dir = path.join(tmp, 'repo')
    const build = path.join(tmp, 'build')
    fs.mkdirSync(dir) // like an empty volume
    return { tmp, remote, dir, build, repo: new LayersRepo(dir, build, remote) }
}
