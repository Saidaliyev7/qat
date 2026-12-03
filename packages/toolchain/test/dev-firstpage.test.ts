// The first page in `qatjs dev` (D119): modulepreload hints for the route's module set, compiles in a
// worker pool for large projects, compiled components kept across restarts, HTTP/2 with --https.
import { readFileSync, mkdirSync, readdirSync, rmSync, writeFileSync, existsSync } from 'node:fs'
import { connect } from 'node:http2'
import { dirname, join, relative, resolve } from 'node:path'
import { WebSocket } from 'ws'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { compile } from '@qatjs/compiler'
import { createCompilePool } from '../src/compile-pool.js'
import { dev } from '../src/dev.js'
import { matchRoute } from '../src/preload.js'

const root = join(process.cwd(), 'packages/toolchain/test/.out/firstpage-app')
const write = (f: string, text: string) => (mkdirSync(dirname(join(root, f)), { recursive: true }), writeFileSync(join(root, f), text))
const cacheDir = join(root, 'node_modules/.qat/transform')

beforeAll(() => {
  rmSync(root, { recursive: true, force: true })
  write('package.json', JSON.stringify({ name: 'firstpage-app', private: true, type: 'module', dependencies: { '@qatjs/core': '*', '@qatjs/router': '*' } }))
  write('index.html', '<!doctype html><html><head><title>x</title></head><body><div id="app"></div><script type="module" src="/src/main.js"></script></body></html>')
  write('src/main.js', "import { render } from '@qatjs/core'\nimport routes from './routes.js'\nrender(routes, document.getElementById('app'))\n")
  write('src/routes.js', "import { layout, page, router } from '@qatjs/router'\n\nexport default router({\n  '/': layout('./layouts/shell.qx', {\n    '/': page('./pages/home.qx'),\n    '/users/:id': page('./pages/user.qx'),\n  }),\n  '*': page('./pages/404.qx'),\n})\n")
  write('src/layouts/shell.qx', "import Nav from '../components/nav.qx'\nexport default function Shell() {\n  return <div><Nav /><qat-outlet /></div>\n}\n")
  write('src/components/nav.qx', 'export default function Nav() {\n  return <nav>nav</nav>\n}\n')
  write('src/components/avatar.qx', 'export default function Avatar() {\n  return <img alt="" src="/a.png" />\n}\n')
  write('src/pages/home.qx', 'export default function Home() {\n  return <h1>Home</h1>\n}\n')
  write('src/pages/user.qx', "import Avatar from '../components/avatar.qx'\nexport default function User() {\n  return <h1>User <Avatar /></h1>\n}\n")
  write('src/pages/404.qx', 'export default function NotFound() {\n  return <h1>Not found</h1>\n}\n')
})

const hints = (html: string) => [...html.matchAll(/<link rel="modulepreload" href="([^"]+)">/g)].map((m) => m[1])

describe('modulepreload for the first page', () => {
  it('the route table says which page and layouts render at a URL', () => {
    const routes = [
      { path: '/', file: './pages/home.qx', layouts: ['./layouts/shell.qx'] },
      { path: '/users/:id', file: './pages/user.qx', layouts: ['./layouts/shell.qx'] },
      { path: '/docs/**', file: './pages/docs.qx', layouts: [] },
      { path: '*', file: './pages/404.qx', layouts: [] },
    ]
    // (native absolute files: relative to the routes file's directory, in POSIX form)
    const at = (p: string) => matchRoute(routes, '/app/src/routes.js', p).map((f) => relative(resolve('/app/src'), f).replaceAll('\\', '/'))
    expect(at('/')).toEqual(['layouts/shell.qx', 'pages/home.qx'])
    expect(at('/users/7')).toEqual(['layouts/shell.qx', 'pages/user.qx'])
    expect(at('/docs')).toEqual(['pages/docs.qx'])
    expect(at('/docs/a/b')).toEqual(['pages/docs.qx'])
    expect(at('/nope')).toEqual(['pages/404.qx'])
  })

  it('the page gets hints for its module set, after the import map, and nothing of other routes', async () => {
    const s = await dev({ root, port: 0, log: null, force: true })
    try {
      const html = await (await fetch(s.url + '/users/7')).text()
      const urls = hints(html)
      expect(urls).toEqual(expect.arrayContaining(['/src/main.js', '/src/routes.js', '/src/layouts/shell.qx', '/src/components/nav.qx', '/src/pages/user.qx', '/src/components/avatar.qx']))
      expect(urls.some((u) => u.startsWith('/@modules/@qatjs/core/'))).toBe(true) // the runtime the compiled components import
      expect(urls.some((u) => u.startsWith('/@modules/@qatjs/router/'))).toBe(true)
      expect(urls).not.toContain('/src/pages/home.qx')
      expect(urls).not.toContain('/src/pages/404.qx')
      expect(html.indexOf('<script type="importmap">')).toBeLessThan(html.indexOf('rel="modulepreload"'))
      // every hint is a URL the server serves
      for (const u of urls) expect((await fetch(s.url + u)).status, u).toBe(200)
      expect(hints(await (await fetch(s.url + '/')).text())).toContain('/src/pages/home.qx')
    } finally {
      await s.close()
    }
  })

  it('a federation shell gets no hints (its import map is made at boot, and must come first)', async () => {
    write('qat.federate.js', "export default { name: 'shell', remotes: { pay: 'http://localhost:1/qat.json' } }\n")
    const s = await dev({ root, port: 0, log: null })
    try {
      expect(hints(await (await fetch(s.url + '/')).text())).toEqual([])
    } finally {
      await s.close()
      rmSync(join(root, 'qat.federate.js'))
    }
  })
})

describe('compiled components are kept across restarts', () => {
  it('a later start serves a component from node_modules/.qat/transform; --force starts over', async () => {
    let s = await dev({ root, port: 0, log: null, force: true })
    const first = await (await fetch(s.url + '/src/pages/home.qx')).text()
    await s.close()
    await new Promise((r) => setTimeout(r, 50)) // (the cache is written asynchronously)
    const entries = readdirSync(cacheDir)
    expect(entries.length).toBeGreaterThan(0)
    // mark the cached result: served as is by the next start, which therefore compiled nothing
    for (const f of entries) {
      const e = JSON.parse(readFileSync(join(cacheDir, f), 'utf8'))
      if (e.code.includes('Home')) writeFileSync(join(cacheDir, f), JSON.stringify({ ...e, code: e.code + '\n// from the cache\n' }))
    }
    s = await dev({ root, port: 0, log: null })
    try {
      expect(await (await fetch(s.url + '/src/pages/home.qx')).text()).toContain('// from the cache')
    } finally {
      await s.close()
    }
    s = await dev({ root, port: 0, log: null, force: true })
    try {
      expect(await (await fetch(s.url + '/src/pages/home.qx')).text()).toBe(first)
    } finally {
      await s.close()
    }
  })

  it('an edit is a new key: the changed source compiles, the old result is not served', async () => {
    const s = await dev({ root, port: 0, log: null })
    try {
      write('src/pages/404.qx', 'export default function NotFound() {\n  return <h1>Gone</h1>\n}\n')
      expect(await (await fetch(s.url + '/src/pages/404.qx')).text()).toContain('Gone')
    } finally {
      await s.close()
    }
  })
})

describe('the compile pool', () => {
  it('no workers for a small project; a large one compiles in workers, with the same result', async () => {
    expect(createCompilePool({ files: 13 }).size).toBe(0)
    const pool = createCompilePool({ files: 1000 })
    try {
      expect(pool.size).toBeGreaterThan(0)
      expect(pool.size).toBeLessThanOrEqual(4)
      const src = 'export default function C({ n }: { n: number }) {\n  let x = state(n)\n  return <p on:click={() => x++}>{x}</p>\n}\n'
      const options = { filename: 'c.qx', dev: true, hmr: true }
      let r = null
      // (until a worker is up: two seconds were not enough on a Windows runner, where the pool gave nothing yet)
      for (let i = 0; i < 2000 && !(r = await pool.compile(src, options)); i++) await new Promise((t) => setTimeout(t, 10))
      const inline = compile(src, options)
      expect(r.code).toBe(inline.code)
      expect(r.diagnostics).toEqual(inline.diagnostics)
      expect(r.meta).toEqual(inline.meta)
    } finally {
      await pool.close()
    }
  })
  it('a worker that fails rejects the compiles it had: they waited for ever (D367)', async () => {
    const made: any[] = []
    vi.resetModules()
    vi.doMock('node:worker_threads', async () => {
      const { EventEmitter } = await import('node:events')
      // (a worker stand-in: ready at once, and it never answers)
      class Worker extends EventEmitter {
        constructor() {
          super()
          made.push(this)
          queueMicrotask(() => this.emit('message', { ready: true }))
        }
        postMessage() {}
        ref() {}
        unref() {}
        terminate = async () => 0
      }
      return { Worker }
    })
    try {
      const pool = (await import('../src/compile-pool.js')).createCompilePool({ files: 1000, max: 1 })
      await Promise.resolve()
      const p = pool.compile('x', {})
      expect(p).not.toBeNull()
      made[0].emit('error', new Error('out of memory'))
      await expect(Promise.race([p, new Promise((r) => setTimeout(r, 200, 'still waiting'))])).rejects.toThrow('out of memory')
      // (and the pool gives nothing from it after: the compile is inline)
      expect(pool.compile('x', {})).toBeNull()
    } finally {
      vi.doUnmock('node:worker_threads')
      vi.resetModules()
    }
  })
})

describe('qatjs dev --https', () => {
  it('serves HTTP/2 over TLS, with the HMR socket on the same port', async () => {
    const s = await dev({ root, port: 0, log: null, https: true })
    try {
      expect(s.url).toMatch(/^https:\/\/localhost:\d+$/)
      expect(existsSync(join(root, 'node_modules/.qat/dev-cert/cert.pem'))).toBe(true)
      const client = connect(s.url, { rejectUnauthorized: false })
      const [status, body] = await new Promise<[number, string]>((done, fail) => {
        const req = client.request({ ':path': '/src/pages/home.qx' })
        let status = 0
        let body = ''
        req.on('response', (h) => (status = Number(h[':status'])))
        req.on('data', (d) => (body += d))
        req.on('end', () => done([status, body]))
        req.on('error', fail)
      })
      client.close()
      expect(status).toBe(200)
      expect(body).toContain('Home')
      const ws = new WebSocket(s.url.replace('https', 'wss') + '/__qat/hmr', { rejectUnauthorized: false })
      await new Promise((done, fail) => (ws.once('open', done), ws.once('error', fail)))
      ws.close()
    } finally {
      await s.close()
    }
  // (on Windows the first certificate comes from Git's openssl, past 5 s twice on the runner (runs
  // 42404366095, 42409941542): 30 s there — carried over to Part E, Windows named; 5 s elsewhere, D324)
  }, process.platform === 'win32' ? 30_000 : undefined)
})
