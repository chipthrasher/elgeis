import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { objectVersion } from '../shared/changes.ts'
import { formatJson } from '../shared/format.ts'
import { LayersRepo } from './layers.ts'
import { git, NATION, POLYGON, testRepo } from './test-layers.ts'

const subjects = (repo: string) => git(repo, 'log', '--format=%s').trim().split('\n')

test('the repo is cloned from the remote into an empty folder once, then built', () => {
    const { tmp, dir, build, remote, repo } = testRepo()
    assert.deepEqual(repo.data.map(l => l.layer.id), ['nations', 'political'])
    assert.ok(fs.existsSync(path.join(build, 'political.json')))
    assert.deepEqual(subjects(dir), ['From the remote'])
    assert.equal(git(dir, 'remote', 'get-url', 'origin').trim(), remote)

    // A second start doesn't clone again, and the remote has nothing new.
    new LayersRepo(dir, build, path.join(tmp, 'missing'))
    assert.deepEqual(subjects(dir), ['From the remote'])

    assert.throws(() => new LayersRepo(path.join(tmp, 'other'), build, path.join(tmp, 'missing')), /Command failed: git/)
})

test("a start pulls in the remote's commits first, so a fix there takes", () => {
    const { tmp, dir, build, remote } = testRepo()
    // A local commit that doesn't build, as if the site's rules changed under it.
    fs.writeFileSync(path.join(dir, 'political', 'pol_b.json'), formatJson({ ...POLYGON, id: 'pol_b', properties: { entities: ['ent_zzz'] } }))
    git(dir, 'add', '--all')
    git(dir, '-c', 'user.name=A', '-c', 'user.email=a@example.com', 'commit', '--quiet', '--message=Broken')
    assert.throws(() => new LayersRepo(dir, build, path.join(tmp, 'missing')), /Lists missing entity "ent_zzz"/)

    // The remote gains the nation it lists.
    fs.writeFileSync(path.join(remote, 'nations', 'ent_zzz.json'), formatJson({ ...NATION, id: 'ent_zzz', properties: { name: 'Zed' } }))
    git(remote, 'add', '--all')
    git(remote, '-c', 'user.name=B', '-c', 'user.email=b@example.com', 'commit', '--quiet', '--message=Add Zed')
    const repo = new LayersRepo(dir, build, remote)
    assert.deepEqual(subjects(dir), ['Broken', 'Add Zed', 'From the remote'])
    assert.deepEqual(repo.data[0].objects.map(o => o.id).sort(), ['ent_a', 'ent_zzz'])
})

test('a branch of the remote is followed, also by a repo cloned before', () => {
    const { dir, build, remote } = testRepo()
    git(remote, 'switch', '--quiet', '--create', 'dev')
    git(remote, 'rm', '--quiet', 'political/pol_a.json')
    git(remote, '-c', 'user.name=A', '-c', 'user.email=a@example.com', 'commit', '--quiet', '--message=On dev')
    git(remote, 'switch', '--quiet', 'main')

    new LayersRepo(dir, build, remote) // on main
    const repo = new LayersRepo(dir, build, remote, new Set(), 'dev')
    assert.deepEqual(subjects(dir), ['On dev', 'From the remote'])
    assert.deepEqual(repo.data[1].objects, [])
    assert.equal(git(dir, 'rev-parse', '--abbrev-ref', '@{upstream}').trim(), 'origin/dev')
})

test('commits write, delete, rebuild, and push', () => {
    const { dir, build, remote, repo } = testRepo()
    const renamed = { ...NATION, properties: { ...NATION.properties, name: 'Emeraldia' } }
    const layers = [{ layer: repo.data[0].layer, objects: [renamed as never] }, { layer: repo.data[1].layer, objects: [] }]
    const hash = repo.commit({
        layers,
        changed: new Map([['nations', ['ent_a']], ['political', ['pol_a']]]),
        author: { name: 'Steve', email: 'steve@users.noreply.map.test' },
        message: 'Rename Adfelis\n\nChange-Request: 7\n',
    })
    assert.match(hash, /^[0-9a-f]{40}$/)
    assert.equal(git(dir, 'log', '-1', '--format=%an <%ae>').trim(), 'Steve <steve@users.noreply.map.test>')
    assert.deepEqual(fs.readdirSync(path.join(dir, 'political')), ['layer.json'])
    assert.match(fs.readFileSync(path.join(build, 'nations.json'), 'utf8'), /Emeraldia/)
    assert.deepEqual(repo.recentCommits(5).map(c => c.message.split('\n')[0]), ['Rename Adfelis', 'From the remote'])
    assert.equal(repo.recentCommits(1)[0].hash, hash)

    repo.push()
    assert.equal(git(remote, 'rev-parse', 'HEAD').trim(), hash)
})

test("a commit that doesn't build is undone", () => {
    const { dir, repo } = testRepo()
    const before = git(dir, 'rev-parse', 'HEAD')
    // Deleting the nation leaves its polygon listing a missing entity.
    assert.throws(() => repo.commit({
        layers: [{ layer: repo.data[0].layer, objects: [] }],
        changed: new Map([['nations', ['ent_a']]]),
        author: { name: 'Steve', email: 's@example.com' },
        message: 'Oops',
    }), /Lists missing entity "ent_a"/)
    assert.equal(git(dir, 'rev-parse', 'HEAD'), before)
    assert.equal(git(dir, 'status', '--porcelain'), '')
    assert.equal(repo.data[0].objects.length, 1)
})

// A commit made straight to the remote, as if by hand.
function commitToRemote(remote: string, file: string, object: object) {
    fs.writeFileSync(path.join(remote, file), formatJson(object))
    git(remote, 'add', '--all')
    git(remote, '-c', 'user.name=B', '-c', 'user.email=b@example.com', 'commit', '--quiet', '--message=By hand')
}
const named = (name: string) => ({ ...NATION, properties: { ...NATION.properties, name } })
const rename = (repo: LayersRepo, name: string) => repo.commit({
    layers: [{ layer: repo.data[0].layer, objects: [named(name) as never] }],
    changed: new Map([['nations', ['ent_a']]]),
    author: { name: 'Steve', email: 's@example.com' },
    message: `Rename to ${name}`,
})

test("sync pulls in the remote's commits and rebuilds", () => {
    const { remote, build, repo } = testRepo()
    assert.equal(repo.sync(), false)
    commitToRemote(remote, 'nations/ent_a.json', named('Emeraldia'))
    assert.equal(repo.sync(), true)
    assert.equal(repo.data[0].objects.find(o => o.id === 'ent_a')!.properties.name, 'Emeraldia')
    assert.match(fs.readFileSync(path.join(build, 'nations.json'), 'utf8'), /Emeraldia/)
    assert.equal(repo.sync(), false)
})

test('sync puts unpushed commits on top of the remote, so they push', () => {
    const { dir, remote, repo } = testRepo()
    commitToRemote(remote, 'nations/ent_b.json', { ...NATION, id: 'ent_b', properties: { name: 'Goomlandia' } })
    rename(repo, 'Emeraldia')
    repo.push() // refused: the remote has a commit we don't
    assert.deepEqual(subjects(remote), ['By hand', 'From the remote'])

    assert.equal(repo.sync(), true)
    assert.deepEqual(subjects(dir), ['Rename to Emeraldia', 'By hand', 'From the remote'])
    assert.deepEqual(repo.data[0].objects.map(o => o.id).sort(), ['ent_a', 'ent_b'])
    repo.push()
    assert.equal(git(remote, 'rev-parse', 'HEAD'), git(dir, 'rev-parse', 'HEAD'))
})

test("sync changes nothing if the remote's commits conflict with ours", () => {
    const { dir, remote, repo } = testRepo()
    commitToRemote(remote, 'nations/ent_a.json', named('Goomlandia'))
    rename(repo, 'Emeraldia')
    const head = git(dir, 'rev-parse', 'HEAD')
    assert.throws(() => repo.sync(), /conflict with this site's unpushed changes/)
    assert.equal(git(dir, 'rev-parse', 'HEAD'), head)
    assert.equal(git(dir, 'status', '--porcelain'), '')
    assert.equal(repo.data[0].objects.find(o => o.id === 'ent_a')!.properties.name, 'Emeraldia')
})

test("sync changes nothing if the remote's commits don't build", () => {
    const { dir, remote, repo } = testRepo()
    const head = git(dir, 'rev-parse', 'HEAD')
    // A polygon listing a nation that doesn't exist.
    commitToRemote(remote, 'political/pol_b.json', { ...POLYGON, id: 'pol_b', properties: { entities: ['ent_zzz'] } })
    assert.throws(() => repo.sync(), /don't build/)
    assert.equal(git(dir, 'rev-parse', 'HEAD'), head)
    assert.equal(repo.data[1].objects.length, 1)
})

test("sync carries on if the remote can't be reached", () => {
    const { dir, tmp, repo } = testRepo()
    git(dir, 'remote', 'set-url', 'origin', path.join(tmp, 'missing'))
    assert.equal(repo.sync(), false)
})

test('finds an object as it was at a version, from history', () => {
    const { repo } = testRepo()
    const original = repo.data[0].objects.find(o => o.id === 'ent_a')!
    rename(repo, 'Emeraldia')
    rename(repo, 'Goomlandia')
    assert.deepEqual(repo.findVersion('nations', 'ent_a', objectVersion(original)), original)
    assert.equal(repo.findVersion('nations', 'ent_a', objectVersion(named('Emeraldia') as never))!.properties.name, 'Emeraldia')
    assert.equal(repo.findVersion('nations', 'ent_a', 'nope'), null)
    assert.equal(repo.findVersion('nations', 'ent_zzz', 'nope'), null)
})
