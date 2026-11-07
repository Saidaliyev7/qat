// `qatjs check --unused` (D140): dead code across the app, with a confidence, never deleted.
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { findUnused } from '../src/unused.js'

const ws = join(process.cwd(), 'packages/toolchain/test/.out/unused-ws')
const app = join(ws, 'app')
const write = (f: string, text: string) => (mkdirSync(dirname(join(ws, f)), { recursive: true }), writeFileSync(join(ws, f), text))

beforeAll(() => {
  rmSync(ws, { recursive: true, force: true })
  write('package.json', JSON.stringify({ name: 'ws', private: true, workspaces: ['app', 'shell'] }))
  write('app/package.json', JSON.stringify({ name: 'app', private: true, type: 'module' }))
  write('app/index.html', '<link rel="stylesheet" href="/src/global.css"><script type="module" src="/src/main.js"></script>')
  write('app/src/global.css', '.used { color: red }\n.never-used { color: blue }\nbody { margin: 0 }\n.dyn-x { color: green }\n')
  write('app/src/main.js', "import { render } from '@qatjs/core'\nimport routes from './routes.js'\nrender(routes, document.body)\n")
  write('app/src/routes.js', "import { page, router } from '@qatjs/router'\nexport default router({ '/': page('./pages/home.qx') })\n")
  write(
    'app/src/pages/home.qx',
    "import Card from '../components/card.qx'\nimport Ghost from '../components/ghost.qx'\nimport { count, unread } from '../stores.js'\n\nexport default function Home() {\n  const pick = Ghost\n  return <main class=\"used\">{count}<Card on:pick={() => 1} /></main>\n}\n",
  )
  write(
    'app/src/components/card.qx',
    "export default function Card() {\n  let emit = emits<{ pick: []; close: [] }>()\n  return <button on:click={() => emit('pick')}>card</button>\n}\n",
  )
  write('app/src/components/ghost.qx', 'export default function Ghost() {\n  return <p>boo</p>\n}\n')
  write('app/src/components/orphan.qx', 'export default function Orphan() {\n  return <p>nobody</p>\n}\n')
  write('app/src/stores.js', "import { signal, store } from '@qatjs/core'\nexport const count = signal(0)\nexport const unread = signal(1)\nexport const lonely = store({ state: { a: 1 } })\n")
  write('app/qat.federate.js', "export default { name: 'app', exposes: { './routes': './src/routes.js', './card': './src/components/card.qx' } }\n")
  write('shell/package.json', JSON.stringify({ name: 'shell', private: true, type: 'module' }))
  write('shell/qat.federate.js', "export default { name: 'shell', remotes: { app: 'http://localhost:1/qat.json' } }\n")
  write('shell/src/routes.js', "import { router } from '@qatjs/router'\nimport { remote } from '@qatjs/federate'\nexport default router({ '/app/**': remote('app', './routes') })\n")
})

const entries = () => findUnused(app).packages.flatMap((p) => p.unused.map((u) => `${u.kind} ${u.name} ${u.confidence}`))

describe('qatjs check --unused', () => {
  it('finds each kind, with its confidence', () => {
    expect(entries().sort()).toEqual(
      [
        'component Orphan certain', // no route or module reaches it
        'component Ghost likely', // imported, used as a value, never as a tag
        'signal unread certain', // imported, never read
        'store lonely certain', // imported nowhere
        'event Card close certain', // declared, nobody listens
        'expose app ./card certain', // the workspace's shell imports ./routes only
        'css .never-used certain',
        'css .dyn-x certain', // (until a class name is built at runtime: below)
      ].sort(),
    )
  })

  it('what is used is not reported: the page, Card, count, pick, ./routes, .used, element rules', () => {
    const all = entries().join('\n')
    for (const used of ['Home', 'component Card', 'count ', 'pick', './routes', '.used', 'body']) expect(all).not.toContain(used)
  })

  it('class names built at runtime make the CSS entries likely', () => {
    write('app/src/components/card.qx', "export default function Card() {\n  let emit = emits<{ pick: []; close: [] }>()\n  let k = state('x')\n  return <button class={'dyn-' + k} on:click={() => emit('pick')}>card</button>\n}\n")
    expect(entries()).toContain('css .never-used likely')
    expect(entries()).toContain('css .dyn-x likely') // ('dyn-' + k could be it)
  })

  it('a state nothing writes (10a (a), QX-STATE-NEVER-WRITTEN), with the compiler\'s fix-its', () => {
    // (the card above declares `k = state('x')` and never writes it: the build makes it a constant)
    expect(entries()).toContain('state k certain')
    const k = findUnused(app).packages.flatMap((p) => p.unused).find((u) => u.kind === 'state')!
    expect(k).toMatchObject({ file: 'src/components/card.qx', line: 3, reason: expect.stringContaining('QX-STATE-NEVER-WRITTEN') })
    expect(k.fixes?.map((f: any) => f.message)).toEqual(['make it `const k`'])
  })

  it('the CLI prints it grouped by package (and as JSON), and deletes nothing', () => {
    const bin = join(process.cwd(), 'packages/toolchain/bin/qatjs.js')
    const text = execFileSync(process.execPath, [bin, 'check', app, '--unused'], { encoding: 'utf8' })
    expect(text).toMatch(/^app \(\.\)$/m)
    expect(text).toMatch(/component Orphan {2}src\/components\/orphan\.qx:1 {2}certain — no entry, route or expose reaches its module/)
    expect(text).toMatch(/\d+ unused \(\d+ certain, \d+ likely\); nothing was deleted/)
    const json = JSON.parse(execFileSync(process.execPath, [bin, 'check', app, '--unused', '--json'], { encoding: 'utf8' }))
    expect(json.packages[0].unused[0]).toMatchObject({ kind: expect.any(String), file: expect.any(String), line: expect.any(Number), confidence: expect.stringMatching(/certain|likely/) })
    expect(existsSync(join(app, 'src/components/orphan.qx'))).toBe(true)
  })
})
