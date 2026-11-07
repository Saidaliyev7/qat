// The devtools panel is never in a build that did not ask for it (Phase 8 B5): `qatjs compress`
// writes nothing of @qatjs/devtools-panel — its drawer, its agent, the dev hooks it reads — unless
// `--devtools` is passed; with it, the drawer loads before the app's first module, and the app's
// own chunks still carry no dev hook.
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join, relative } from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { compress } from '../src/compress.js'

const app = join(process.cwd(), 'examples/devtools-cases')
const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(dir, e.name)) : [join(dir, e.name)]))
/** the panel's code and the hooks it reads, by the names no app code has */
const MARKERS = [/__qat_devtools_agent/, /qat-devtools/, /data-qat-devtools/, /__qat_dev_form/, /__qat_dev_load/, /__qat_hmr_client/, /__qat_dev\b/, /introspect/, /QX-RESOURCE-GROWTH/]
const text = (dir: string, f: string) => (/\.(js|mjs|html|css|json)$/.test(f) && !relative(dir, f).startsWith('graph') ? readFileSync(f, 'utf8') : '')

let off: string
let on: string
beforeAll(async () => {
  off = (await compress({ root: app, out: '.out/compress-devtools-off', log: null })).outDir
  on = (await compress({ root: app, out: '.out/compress-devtools-on', devtools: true, log: null })).outDir
}, 60_000)

describe('qatjs compress and the devtools panel', () => {
  it('without --devtools: no file of dist/ holds the panel, its agent or a dev hook', () => {
    expect(existsSync(join(off, 'assets/qat-devtools'))).toBe(false)
    const hits = files(off).flatMap((f) => MARKERS.filter((m) => m.test(text(off, f))).map((m) => `${relative(off, f)}: ${m}`))
    expect(hits).toEqual([])
  })

  it('with --devtools: the drawer before the app’s first module, its files beside the assets', () => {
    const html = readFileSync(join(on, 'index.html'), 'utf8')
    const drawer = html.indexOf('/assets/qat-devtools/drawer.js')
    const entry = html.search(/<script type="module" src="\/assets\/main-/)
    expect(drawer).toBeGreaterThan(0)
    expect(drawer).toBeLessThan(entry)
    expect(readFileSync(join(on, 'assets/qat-devtools/drawer.js'), 'utf8')).toMatch(/__qat_devtools_agent/)
    // (the panel itself is a chunk the drawer loads when it opens)
    expect(readdirSync(join(on, 'assets/qat-devtools')).some((f) => /^panel-.+\.js$/.test(f))).toBe(true)
  })

  it('with --devtools: the app’s chunks are the same as without (the hooks stay dev-only)', () => {
    const appFiles = (dir: string) => files(join(dir, 'assets')).filter((f) => !f.includes('qat-devtools')).map((f) => relative(dir, f)).sort()
    expect(appFiles(on)).toEqual(appFiles(off))
    for (const f of appFiles(on)) expect(MARKERS.filter((m) => m.test(text(on, join(on, f))))).toEqual([])
  })
})
