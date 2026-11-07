// dist/versions.json and chunk retention (11b B2 level 0, D300): each build is an entry; the earlier
// ones (package.json#qat.retain, 3) follow it and their chunks stay in dist/assets, so a session
// opened on one keeps loading its own; past that they go. A page using @qatjs/core/version names its build
// in <meta name="qat-version">; a path only the newer build routes is listed for the older ones.
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { validate } from '@qatjs/schemas'
import { compress } from '../src/compress.js'
import { liveVariants, migrationsNeeded, retentionNotes, storeShapes } from '../src/versions.js'

const root = join(import.meta.dirname, '.out/versions-app')
const write = (f: string, t: string) => (mkdirSync(join(root, f, '..'), { recursive: true }), writeFileSync(join(root, f), t))
const page = (name: string, text: string) => `export default function ${name}() {\n  let n = state(0)\n  return <p on:click={() => n++}>${text} {n}</p>\n}\n`
const routes = (extra = '') => `import { page, router } from '@qatjs/router'\nexport default router({\n  '/': page('./pages/home.qx'),\n  '/a': page('./pages/a.qx'),\n${extra}  '*': page('./pages/home.qx'),\n})\n`
const versions = () => JSON.parse(readFileSync(join(root, 'dist/versions.json'), 'utf8'))
const build = () => compress({ root, log: null })
afterAll(() => rmSync(root, { recursive: true, force: true }))

describe('versions.json and retention', () => {
  rmSync(root, { recursive: true, force: true })
  write('package.json', JSON.stringify({ name: 'versions-app', private: true, type: 'module', dependencies: { '@qatjs/core': '*', '@qatjs/router': '*' } }))
  write('index.html', '<!doctype html><html><head><title>v</title></head><body><div id="app"></div><script type="module" src="/src/main.js"></script></body></html>')
  write('src/main.js', "import { render } from '@qatjs/core'\nimport { outdated } from '@qatjs/core/version'\nimport routes from './routes.js'\nrender(routes, document.getElementById('app'))\nglobalThis.outdated = outdated\n")
  write('src/routes.js', routes())
  write('src/pages/home.qx', page('Home', 'home'))
  write('src/pages/a.qx', page('A', 'a, first'))

  let first: any
  it('a build is an entry: its chunks, modules, routes, component signatures; the page names it', async () => {
    await build()
    const v = versions()
    expect(validate(v)).toEqual([])
    first = v.current
    expect([v.previous, first.routes, first.added]).toEqual([[], ['/', '/a'], {}])
    expect(first.chunks.every((c: string) => existsSync(join(root, 'dist', c)))).toBe(true)
    expect(first.modules['src/pages/a.qx']).toMatch(/^assets\/a-[\w-]{8}\.js$/)
    expect(Object.keys(first.components).sort()).toEqual(['src/pages/a.qx#A', 'src/pages/home.qx#Home'])
    expect(readFileSync(join(root, 'dist/index.html'), 'utf8')).toContain(`<meta name="qat-version" content="${first.id}">`)
    // (the same sources: the same build, no new entry)
    await build()
    expect([versions().current.id, versions().previous]).toEqual([first.id, []])
  }, 120_000)

  it('the next build keeps the earlier one: its entry after it, its chunks in assets/', async () => {
    write('src/pages/a.qx', page('A', 'a, second'))
    await build()
    const v = versions()
    expect(v.current.id).not.toBe(first.id)
    expect(v.previous.map((e: any) => e.id)).toEqual([first.id])
    const gone = first.modules['src/pages/a.qx']
    expect([v.current.modules['src/pages/a.qx'] !== gone, existsSync(join(root, 'dist', gone))]).toEqual([true, true])
    // (a's state is the same: its signature too)
    expect(v.current.components['src/pages/a.qx#A']).toBe(first.components['src/pages/a.qx#A'])
  }, 120_000)

  it('a route only the newer build has is listed, as a pattern, for each earlier build', async () => {
    write('src/pages/b.qx', page('B', 'b'))
    write('src/routes.js', routes("  '/b/:id': page('./pages/b.qx'),\n"))
    await build()
    const v = versions()
    expect(v.current.routes).toEqual(['/', '/a', '/b/:id'])
    for (const e of v.previous) expect([e.id, RegExp(v.current.added[e.id]).test('/b/7'), RegExp(v.current.added[e.id]).test('/a')]).toEqual([e.id, true, false])
  }, 120_000)

  it('up to package.json#qat.retain builds (3) are kept; past that their chunks go', async () => {
    write('src/pages/a.qx', page('A', 'a, fourth'))
    await build()
    write('src/pages/a.qx', page('A', 'a, fifth'))
    await build()
    const v = versions()
    expect(v.previous.length).toBe(3)
    expect(v.previous.map((e: any) => e.id)).not.toContain(first.id)
    expect(existsSync(join(root, 'dist', first.modules['src/pages/a.qx']))).toBe(false)
    for (const e of v.previous) for (const c of e.chunks) expect([c, existsSync(join(root, 'dist', c))]).toEqual([c, true])
    // (qatjs preview: kept, nothing to say; a kept build missing a chunk, a warning)
    expect(retentionNotes(join(root, 'dist'))).toEqual([])
    const lost = v.previous[0].chunks.find((c: string) => !v.current.chunks.includes(c))
    const bytes = readFileSync(join(root, 'dist', lost))
    rmSync(join(root, 'dist', lost))
    expect(retentionNotes(join(root, 'dist')).map((n: any) => [n.code, n.severity])).toEqual([['QX-DEPLOY-NO-RETENTION', 'warning']])
    writeFileSync(join(root, 'dist', lost), bytes)
    write('package.json', JSON.stringify({ name: 'versions-app', private: true, type: 'module', dependencies: { '@qatjs/core': '*', '@qatjs/router': '*' }, qat: { retain: 0 } }))
    write('src/pages/a.qx', page('A', 'a, sixth'))
    await build()
    expect(versions().previous).toEqual([])
    expect(retentionNotes(join(root, 'dist'))).toEqual([])
    for (const e of v.previous) expect(e.chunks.filter((c: string) => !versions().current.chunks.includes(c) && existsSync(join(root, 'dist', c)))).toEqual([])
  }, 240_000)
})

describe('stores between builds: what migrates by itself, and QX-STORE-MIGRATION-NEEDED (level 2)', () => {
  const at = (version: number, fields: Record<string, any>, migrate: number[] = []) => ({ version, persist: true, fields, migrate })
  const build = (id: string, stores: any) => ({ id, stores })
  const s = (shape: string, start?: unknown) => ({ shape, ...(start !== undefined && { start }) })
  const id = 'src/stores/draft.js#draft'
  const kept = [build('aaaaaaaaaaaa', { [id]: at(1, { name: s('string', ''), email: s('string', ''), qty: s('number', 0) }) })]
  it('an added field with a defaultable start, or a removed field: nothing to write', () => {
    expect(migrationsNeeded({ [id]: at(1, { name: s('string', ''), email: s('string', ''), qty: s('number', 0), address: s('null', null), tags: s('array', []) }) }, kept)).toEqual([])
    expect(migrationsNeeded({ [id]: at(1, { name: s('string', ''), qty: s('number', 0) }) }, kept)).toEqual([])
  })
  it('only a state that outlives a build: a store in memory, in an ordinary build, starts anew — but in a live build it is handed over', () => {
    const memory = { [id]: { version: 1, fields: { fullName: s('string', '') }, migrate: [] } }
    const keptMemory = [build('aaaaaaaaaaaa', { [id]: { version: 1, fields: { name: s('string', '') }, migrate: [] } })]
    expect(migrationsNeeded(memory, keptMemory)).toEqual([])
    expect(migrationsNeeded(memory, keptMemory, true)).toHaveLength(1)
  })
  it('a rename, a type change, a start a state cannot take: needed — unless the version went up with its migration', () => {
    const renamed = { [id]: at(1, { fullName: s('string', ''), email: s('string', ''), qty: s('number', 0) }) }
    const [r] = migrationsNeeded(renamed, kept)
    expect(r.message).toBe("src/stores/draft.js#draft (version 1 in build aaaaaaaaaaaa): `name` removed and `fullName` added (a rename or a split?) — raise its version to 2 and write migrate[2]: (state) => … the state as version 2 has it")
    expect(migrationsNeeded({ [id]: at(1, { name: s('string', ''), email: s('string', ''), qty: s('string', '') }) }, kept)[0].message).toContain('`qty` number → string')
    expect(migrationsNeeded({ [id]: at(1, { name: s('string', ''), email: s('string', ''), qty: s('number', 0), city: s('string') }) }, kept)[0].message).toContain('`city` added with a start a state without it cannot take')
    // (raised, written: fine; raised, not written: still needed)
    expect(migrationsNeeded({ [id]: { ...renamed[id], version: 2, migrate: [2] } }, kept)).toEqual([])
    expect(migrationsNeeded({ [id]: { ...renamed[id], version: 2 } }, kept)).toHaveLength(1)
  })
  it('qatjs compress stops on it, before writing anything; the store read from its source', async () => {
    const dir = join(import.meta.dirname, '.out/versions-store-app')
    const put = (f: string, t: string) => (mkdirSync(join(dir, f, '..'), { recursive: true }), writeFileSync(join(dir, f), t))
    rmSync(dir, { recursive: true, force: true })
    put('package.json', JSON.stringify({ name: 'versions-store-app', private: true, type: 'module', dependencies: { '@qatjs/core': '*', '@qatjs/store': '*' } }))
    put('index.html', '<!doctype html><html><head><title>s</title></head><body><script type="module" src="/src/main.js"></script></body></html>')
    put('src/main.js', "import { draft } from './stores/draft.js'\ndocument.body.textContent = draft.name()\n")
    const store = (state: string, more = '') => `import { store } from '@qatjs/store'\nexport const draft = store({ name: 'draft', state: { ${state} }${more}, persist: 'session' })\n`
    put('src/stores/draft.js', store("name: '', email: /** @type {string} */ ('')"))
    // (the workspace's packages, as an installed app has them)
    const repo = join(import.meta.dirname, '../../..')
    mkdirSync(join(dir, 'node_modules/@qatjs'), { recursive: true })
    symlinkSync(join(repo, 'packages/qat'), join(dir, 'node_modules/qat'), 'junction')
    symlinkSync(join(repo, 'packages/store'), join(dir, 'node_modules/@qatjs/store'), 'junction')
    await compress({ root: dir, log: null })
    expect(storeShapes(dir)).toEqual({ [id]: { version: 1, persist: true, fields: { name: { shape: 'string', start: '' }, email: { shape: 'string', start: '' } }, migrate: [] } })
    put('src/stores/draft.js', store("fullName: '', email: ''"))
    const before = readFileSync(join(dir, 'dist/versions.json'), 'utf8')
    await expect(compress({ root: dir, log: null })).rejects.toThrow(/QX-STORE-MIGRATION-NEEDED\n  src\/stores\/draft\.js#draft .*`name` removed and `fullName` added/)
    expect(readFileSync(join(dir, 'dist/versions.json'), 'utf8')).toBe(before)
    put('src/stores/draft.js', store("fullName: '', email: ''", ', version: 2, migrate: { 2: (s) => ({ ...s, fullName: s.name }) }'))
    await compress({ root: dir, log: null })
    expect(JSON.parse(readFileSync(join(dir, 'dist/versions.json'), 'utf8')).current.stores[id]).toMatchObject({ version: 2, migrate: [2] })
    // (and the build routes the store to @qatjs/store/version: its handoff read is in the app's code)
    const js = JSON.parse(readFileSync(join(dir, 'dist/versions.json'), 'utf8')).current.chunks.filter((c: string) => c.endsWith('.js')).map((c: string) => readFileSync(join(dir, 'dist', c), 'utf8')).join('\n')
    expect(js).toContain('__qat_handoff')
    rmSync(dir, { recursive: true, force: true })
  }, 120_000)
})

describe('a remote between deploys (federation): a shell session stays on the build it started with', () => {
  it('the remote keeps its earlier build: the qat.json a shell read at boot still names files it serves', async () => {
    const from = join(import.meta.dirname, '../../../examples/federation/payments')
    const dir = join(import.meta.dirname, '.out/versions-remote')
    rmSync(dir, { recursive: true, force: true })
    mkdirSync(dir, { recursive: true })
    for (const e of readdirSync(from)) if (!['dist', 'node_modules', '.qat'].includes(e)) cpSync(join(from, e), join(dir, e), { recursive: true })
    symlinkSync(realpathSync(join(from, 'node_modules')), join(dir, 'node_modules'), 'junction')
    await compress({ root: dir, log: null })
    const before = JSON.parse(readFileSync(join(dir, 'dist/qat.json'), 'utf8'))
    const page = readdirSync(join(dir, 'src/pages')).find((f) => f.endsWith('.qx'))!
    writeFileSync(join(dir, 'src/pages', page), readFileSync(join(dir, 'src/pages', page), 'utf8').replace(/<\/h1>/, ' (v2)</h1>'))
    await compress({ root: dir, log: null })
    const after = JSON.parse(readFileSync(join(dir, 'dist/qat.json'), 'utf8'))
    const v = JSON.parse(readFileSync(join(dir, 'dist/versions.json'), 'utf8'))
    expect(v.previous).toHaveLength(1)
    // (what the earlier qat.json named, a session's import map holds: still there, whatever the newer one names)
    const files = (m: any) => JSON.stringify(m).match(/assets\/[\w./-]+\.js/g) ?? []
    expect(files(before).length).toBeGreaterThan(0)
    for (const f of files(before)) expect([f, existsSync(join(dir, 'dist', f))]).toEqual([f, true])
    expect(files(after).sort()).not.toEqual(files(before).sort())
    rmSync(dir, { recursive: true, force: true })
  }, 120_000)
})

describe('live variants (level 1): a newer build\'s changed chunks, for a page running an older one', () => {
  it('each import points at the file itself: the running build\'s own where it is the same, the variant beside it where it changed; a chunk finds its assets where it is', () => {
    const dir = join(import.meta.dirname, '.out/versions-variants')
    rmSync(dir, { recursive: true, force: true })
    mkdirSync(join(dir, 'assets'), { recursive: true })
    const files: Record<string, string> = {
      'assets/qat-AAAAAAAA.js': 'export const core = 1',
      'assets/store-BBBBBBB2.js': 'export const s = 2',
      'assets/page-CCCCCCC2.js': 'import{core}from"./qat.js";import{s}from"./store.js";const m=new URL("./i18n/page.en-XXXXXXXX.json",import.meta.url);export default ()=>import("./later.js")',
      'assets/later-DDDDDDDD.js': 'export const later = 1',
    }
    for (const [f, t] of Object.entries(files)) writeFileSync(join(dir, f), t)
    const written: Record<string, string> = {}
    const v = liveVariants({ outDir: dir, own: Object.keys(files), earlier: [{ id: 'aaaaaaaaaaaa', chunks: ['assets/qat-AAAAAAAA.js', 'assets/store-BBBBBBB1.js', 'assets/page-CCCCCCC1.js', 'assets/later-DDDDDDDD.js'] }], write: (p, d) => (written[p] = d) })
    expect(v).toEqual({ aaaaaaaaaaaa: ['assets/live/aaaaaaaaaaaa/page-CCCCCCC2.js', 'assets/live/aaaaaaaaaaaa/store-BBBBBBB2.js'] })
    expect(written['assets/live/aaaaaaaaaaaa/page-CCCCCCC2.js']).toBe('import{core}from"../../qat-AAAAAAAA.js";import{s}from"./store-BBBBBBB2.js";const m=new URL("./i18n/page.en-XXXXXXXX.json",new URL("../../page-CCCCCCC2.js",import.meta.url).href);export default ()=>import("../../later-DDDDDDDD.js")')
    // (nothing changed for a build: nothing written for it)
    expect(liveVariants({ outDir: dir, own: Object.keys(files), earlier: [{ id: 'bbbbbbbbbbbb', chunks: Object.keys(files) }], write: () => {} })).toEqual({})
    rmSync(dir, { recursive: true, force: true })
  })
})
