// The build id a server and its pages share. `qatjs compress` names the build of an app with
// server-rendered routes in its index.html (`<meta name="qat-version">`: the id versions.json
// gives it, of its chunks' names) and stamps the server entry it writes with the same id. A server
// started beside another build's index.html — one deploy's `dist/server`, the next one's files —
// renders nothing: the JavaScript that index.html loads would resume this build's markup by the
// shape of its own templates and take its loads' values by their position (the page stayed twice,
// a load took another's value). It answers with the shell, and says so once.
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { compress } from '../src/compress.js'

// (under examples/ssr: its node_modules has qat, @qatjs/router and @qatjs/load)
const base = join(process.cwd(), 'examples/ssr/.out')

const files = (title: string, loads: string): Record<string, string> => ({
  'index.html': '<!doctype html>\n<html lang="en"><head><meta charset="utf-8"><title>Fixture</title></head><body><div id="app"></div><script type="module" src="/src/main.js"></script></body></html>\n',
  'src/main.js': "import { render } from '@qatjs/core'\nimport routes from './routes.js'\nrender(routes, document.getElementById('app'))\n",
  'src/routes.js': `import { page, router } from '@qatjs/router'
export default router({
  '/': page('./pages/home.qx', { mode: 'server' }),
  '/about': page('./pages/about.qx', { mode: 'static' }),
  '*': page('./pages/missing.qx', { mode: 'server' }),
})
`,
  'src/pages/home.qx': `export default function Home() {
  ${loads}
  return <main><h1>${title}</h1><p class="u">{user.data}</p></main>
}
`,
  'src/pages/about.qx': `export default function About() {
  return <main><h1>About ${title}</h1></main>
}
`,
  'src/pages/missing.qx': `export default function Missing() {
  return <main><h1>Not found</h1></main>
}
`,
})

function app(name: string, adapter: string | null, src: Record<string, string>) {
  const root = join(base, 'skew-' + name)
  rmSync(root, { recursive: true, force: true })
  for (const [f, text] of Object.entries(src)) {
    mkdirSync(dirname(join(root, f)), { recursive: true })
    writeFileSync(join(root, f), text)
  }
  writeFileSync(join(root, 'package.json'), JSON.stringify({ name: 'skew-fixture', private: true, type: 'module', qat: adapter ? { adapter } : {} }, null, 2))
  return root
}
const fresh = (file: string) => import(pathToFileURL(file).href + '?t=' + Math.random())
const idOf = (html: string) => /<meta name="qat-version" content="([^"]+)">/.exec(html)?.[1]
const read = (root: string, f: string) => readFileSync(join(root, 'dist', f), 'utf8')

afterAll(() => {
  if (process.env.QAT_KEEP_OUT || !existsSync(base)) return
  for (const d of readdirSync(base)) if (d.startsWith('skew-')) rmSync(join(base, d), { recursive: true, force: true })
})

describe('a server entry and the index.html of its build', () => {
  let a: string
  let b: string
  beforeAll(async () => {
    a = app('a', null, files('Old title', `let user = load(async () => 'USER-SECRET', { stream: 'critical' })`))
    b = app('b', null, files('New title', `let banner = load(async () => 'banner', { stream: 'critical' })\n  let user = load(async () => 'user', { stream: 'critical' })`))
    await compress({ root: a, log: null })
    await compress({ root: b, log: null })
  }, 120_000)

  it('the build is named in index.html and in the server entry, the same id as versions.json’s', () => {
    for (const root of [a, b]) {
      const id = idOf(read(root, 'index.html'))
      expect(id).toMatch(/^[0-9a-f]{12}$/)
      expect(JSON.parse(read(root, 'versions.json')).current.id).toBe(id)
      expect(read(root, 'server/entry.mjs')).toContain(`build: "${id}"`)
      // (a prerendered page is of its build too)
      expect(idOf(read(root, 'server/pages/about.html'))).toBe(id)
    }
    expect(idOf(read(a, 'index.html'))).not.toBe(idOf(read(b, 'index.html')))
  })

  it('one build: its routes are rendered on the server', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { handler } = await fresh(join(a, 'dist/server/entry.mjs'))
    const home = await (await handler(new Request('http://localhost/'))).text()
    expect(home).toContain('<h1>Old title</h1>')
    expect(home).toContain('USER-SECRET')
    expect(home).toContain('id="qat-state"')
    expect(await (await handler(new Request('http://localhost/about'))).text()).toContain('<h1>About Old title</h1>')
    expect(warn.mock.calls.filter((c) => /build/.test(String(c[0])))).toEqual([])
    warn.mockRestore()
  })

  it('the server of one build beside the index.html of the next: the shell for every route, said once; no markup, no load value of the old build', async () => {
    // (a deploy that replaced the files and left the server: `dist/server` of a, the rest of b)
    const mixed = join(base, 'skew-mixed')
    rmSync(mixed, { recursive: true, force: true })
    cpSync(join(b, 'dist'), join(mixed, 'dist'), { recursive: true })
    rmSync(join(mixed, 'dist/server'), { recursive: true })
    cpSync(join(a, 'dist/server'), join(mixed, 'dist/server'), { recursive: true })
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { handler } = await fresh(join(mixed, 'dist/server/entry.mjs'))
    const said = warn.mock.calls.map((c) => String(c[0])).filter((m) => m.includes('@qatjs/server'))
    expect(said).toHaveLength(1)
    expect(said[0]).toContain(idOf(read(a, 'index.html')))
    expect(said[0]).toContain(idOf(read(b, 'index.html')))
    const shell = read(b, 'index.html')
    for (const [path, status] of [['/', 200], ['/about', 200], ['/nope', 404]] as const) {
      const r = await handler(new Request('http://localhost' + path))
      const html = await r.text()
      expect([path, r.status]).toEqual([path, status])
      expect(html).toBe(shell)
      expect(html).not.toContain('USER-SECRET')
      expect(html).not.toContain('Old title')
      expect(html).not.toContain('qat-state')
    }
    // (a delta too: the page that asks runs the other build)
    const delta = await handler(new Request('http://localhost/', { headers: { accept: 'application/qat-delta', 'x-qat-from': '/about' } }))
    expect(delta.status).toBe(204)
    // (its files are served as they are)
    const asset = /src="(\/assets\/[^"]+\.js)"/.exec(shell)![1]
    expect((await handler(new Request('http://localhost' + asset))).status).toBe(200)
    warn.mockRestore()
  })

  it('the client sends the build its page names with a delta request', () => {
    // (the id is read from the page: a chunk cannot hold the hash of its own name)
    const chunks = readdirSync(join(a, 'dist/assets')).filter((f) => f.endsWith('.js')).map((f) => read(a, 'assets/' + f))
    expect(chunks.some((c) => c.includes('x-qat-build') && c.includes('meta[name=qat-version]'))).toBe(true)
  })
})

describe('the edge entry', () => {
  it('is stamped with the build of the index.html it holds', async () => {
    const root = app('edge', 'edge', files('Edge title', `let user = load(async () => 'u', { stream: 'critical' })`))
    await compress({ root, log: null })
    const id = idOf(read(root, 'index.html'))
    expect(id).toMatch(/^[0-9a-f]{12}$/)
    const code = read(root, 'server/fetch.mjs')
    expect(code).toContain(`build: "${id}"`)
    const mod = await fresh(join(root, 'dist/server/fetch.mjs'))
    expect(await (await mod.default.fetch(new Request('http://edge.test/'), {})).text()).toContain('<h1>Edge title</h1>')
    // (a tab opened before a deploy asks for a delta: none)
    const h = { accept: 'application/qat-delta', 'x-qat-from': '/about' }
    expect((await mod.default.fetch(new Request('http://edge.test/', { headers: { ...h, 'x-qat-build': 'another00000' } }), {})).status).toBe(204)
    expect((await mod.default.fetch(new Request('http://edge.test/', { headers: { ...h, 'x-qat-build': id! } }), {})).headers.get('content-type')).toContain('qat-delta')
  }, 120_000)
})
