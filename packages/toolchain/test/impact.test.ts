// `qatjs check --impact` (9c B4): what a change reaches. On a small app in its own git repository: a
// component, its parent, a store field and its readers, a new chunk on a route. And the gate: on
// this repository's history, the shared-chunk CSS fix (b8fb243, D247 — a toolchain change) names the
// docs pages whose links it changed, among them the four Lighthouse measured shifting.
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { impact, markdown } from '../src/impact.js'

const repo = process.cwd()
const sh = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })

describe('qatjs check --impact on an app of its own', () => {
  it('a changed child, store and route: its renderers, the store field’s readers, the route’s new chunk', async () => {
    const app = join(repo, 'packages/toolchain/test/.out/impact-app')
    rmSync(app, { recursive: true, force: true })
    mkdirSync(join(app, 'src/pages'), { recursive: true })
    const write = (f: string, s: string) => writeFileSync(join(app, f), s)
    write('package.json', JSON.stringify({ name: 'impact-app', private: true, type: 'module' }))
    write('index.html', '<!doctype html><html lang="en"><body><div id="app"></div><script type="module" src="/src/main.js"></script></body></html>')
    write('src/main.js', "import { render } from '@qatjs/core'\nimport routes from './routes.js'\nrender(routes, document.getElementById('app'))\n")
    write('src/routes.js', "import { page, router } from '@qatjs/router'\nexport default router({ '/': page('./pages/home.qx'), '/about': page('./pages/about.qx') })\n")
    write('src/cart.js', "import { signal } from '@qatjs/core'\nexport const count = signal(0)\n")
    write('src/badge.qx', "export default function Badge(props) { return <b>{props.n}</b> }\n")
    write('src/pages/home.qx', "import Badge from '../badge.qx'\nimport { count } from '../cart.js'\nexport default function Home() { return <p><Badge n={count} /></p> }\n")
    write('src/pages/about.qx', "export default function About() { return <p>about</p> }\n")
    mkdirSync(join(app, 'node_modules/@qatjs'), { recursive: true })
    for (const [n, at] of [['qat', 'packages/qat'], ['@qatjs/router', 'packages/router'], ['@qatjs/toolchain', 'packages/toolchain']]) symlinkSync(join(repo, at), join(app, 'node_modules', n), 'dir')
    sh(app, 'init', '-q')
    sh(app, 'add', '-A')
    sh(app, '-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-q', '-m', 'base')
    // the change: the badge's markup, and the about page now uses the badge too (a chunk moves)
    write('src/badge.qx', "export default function Badge(props) { return <b class=\"badge\">{props.n}</b> }\n")
    write('src/pages/about.qx', "import Badge from '../badge.qx'\nimport { count } from '../cart.js'\nexport default function About() { return <p>about <Badge n={count} /></p> }\n")
    write('src/cart.js', "import { signal } from '@qatjs/core'\nexport const count = signal(1)\n")
    const r = await impact(app, 'HEAD')
    expect(r.schema).toBe(1)
    expect(r.changed.sort()).toEqual(['src/badge.qx', 'src/cart.js', 'src/pages/about.qx'])
    // (the module signal's reader: the badge both pages pass it to — where it is read, as the graph says)
    expect(r.files.find((f) => f.file === 'src/cart.js')!.readers).toEqual(['src/badge.qx#Badge'])
    const badge = r.files.find((f) => f.file === 'src/badge.qx')!
    expect(badge.components).toEqual(['src/badge.qx#Badge'])
    expect(badge.renderedBy.sort()).toEqual(['src/pages/about.qx#About', 'src/pages/home.qx#Home'])
    expect(r.routes.map((x) => x.path)).toContain('/about')
    const md = markdown(r)
    expect(md).toContain('**`src/badge.qx`**: components `Badge`; rendered by `src/pages/about.qx#About`')
    expect(md).toMatch(/\| `\/about` \|/)
  }, 180_000)
})

describe('the gate: the shared-chunk CSS fix on the docs site (b8fb243)', () => {
  const known = spawnSync('git', ['cat-file', '-e', 'b8fb243^{commit}'], { cwd: repo }).status === 0
  it.skipIf(!known)('names the pages whose stylesheets it added: every qat/ui page with a shared component', async () => {
    const r = await impact(join(repo, 'examples/docs'), 'b8fb243^', { head: 'b8fb243' })
    expect(r.outside).toContain('packages/toolchain/src/server-build.js')
    const pages = r.pages.map((p) => p.path)
    // (the four Lighthouse measured shifting, D247)
    for (const p of ['/ui/checkbox', '/ui/disclosure', '/ui/select', '/ui/input']) expect(pages).toContain(p)
    expect(r.pages.find((p) => p.path === '/ui/checkbox')!.added).toEqual(['checkbox.css'])
    // (a docs page with no qat/ui component links what it did)
    expect(pages).not.toContain('/reactivity')
    expect(r.pages.every((p) => p.removed.length === 0)).toBe(true)
  }, 300_000)
})
