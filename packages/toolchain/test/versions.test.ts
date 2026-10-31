// dist/versions.json and chunk retention (11b B2 level 0, D300): each build is an entry; the earlier
// ones (package.json#qat.retain, 3) follow it and their chunks stay in dist/assets, so a session
// opened on one keeps loading its own; past that they go. A page using qat/version names its build
// in <meta name="qat-version">; a path only the newer build routes is listed for the older ones.
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { validate } from '@qat/schemas'
import { compress } from '../src/compress.js'
import { retentionNotes } from '../src/versions.js'

const root = join(import.meta.dirname, '.out/versions-app')
const write = (f: string, t: string) => (mkdirSync(join(root, f, '..'), { recursive: true }), writeFileSync(join(root, f), t))
const page = (name: string, text: string) => `export default function ${name}() {\n  let n = state(0)\n  return <p on:click={() => n++}>${text} {n}</p>\n}\n`
const routes = (extra = '') => `import { page, router } from '@qat/router'\nexport default router({\n  '/': page('./pages/home.qx'),\n  '/a': page('./pages/a.qx'),\n${extra}  '*': page('./pages/home.qx'),\n})\n`
const versions = () => JSON.parse(readFileSync(join(root, 'dist/versions.json'), 'utf8'))
const build = () => compress({ root, log: null })
afterAll(() => rmSync(root, { recursive: true, force: true }))

describe('versions.json and retention', () => {
  rmSync(root, { recursive: true, force: true })
  write('package.json', JSON.stringify({ name: 'versions-app', private: true, type: 'module', dependencies: { qat: '*', '@qat/router': '*' } }))
  write('index.html', '<!doctype html><html><head><title>v</title></head><body><div id="app"></div><script type="module" src="/src/main.js"></script></body></html>')
  write('src/main.js', "import { render } from 'qat'\nimport { outdated } from 'qat/version'\nimport routes from './routes.js'\nrender(routes, document.getElementById('app'))\nglobalThis.outdated = outdated\n")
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
    // (qat preview: kept, nothing to say; a kept build missing a chunk, a warning)
    expect(retentionNotes(join(root, 'dist'))).toEqual([])
    const lost = v.previous[0].chunks.find((c: string) => !v.current.chunks.includes(c))
    const bytes = readFileSync(join(root, 'dist', lost))
    rmSync(join(root, 'dist', lost))
    expect(retentionNotes(join(root, 'dist')).map((n: any) => [n.code, n.severity])).toEqual([['QX-DEPLOY-NO-RETENTION', 'warning']])
    writeFileSync(join(root, 'dist', lost), bytes)
    write('package.json', JSON.stringify({ name: 'versions-app', private: true, type: 'module', dependencies: { qat: '*', '@qat/router': '*' }, qat: { retain: 0 } }))
    write('src/pages/a.qx', page('A', 'a, sixth'))
    await build()
    expect(versions().previous).toEqual([])
    expect(retentionNotes(join(root, 'dist'))).toEqual([])
    for (const e of v.previous) expect(e.chunks.filter((c: string) => !versions().current.chunks.includes(c) && existsSync(join(root, 'dist', c)))).toEqual([])
  }, 240_000)
})
