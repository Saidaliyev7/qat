// Deploy adapters (package.json#qat.adapter: node | edge | static) and `qatjs compress --static`:
// one small app built three ways. Each output is run here without its platform: the node entry
// in-process, the generic fetch handler and the Workers module with Node's own Request/Response
// (the Workers one with a minimal shim for its ASSETS binding and ctx), the static output from
// its files. Each fills the runtime env (#qat-env, D108) from its platform's source.
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { compress } from '../src/compress.js'
import { preview } from '../src/preview.js'
import { validate } from '@qatjs/schemas'

// (under examples/ssr: its node_modules has qat, @qatjs/router and @qatjs/load)
const base = join(process.cwd(), 'examples/ssr/.out')

const FILES: Record<string, string> = {
  '.env': 'PUBLIC_API=runtime\nPUBLIC_NAME=fixture\n',
  'index.html': '<!doctype html>\n<html lang="en"><head><meta charset="utf-8"><title>Fixture</title></head><body><div id="app"></div><script type="module" src="/src/main.js"></script></body></html>\n',
  'public/robots.txt': 'User-agent: *\nAllow: /\n',
  'src/main.js': "import { render } from '@qatjs/core'\nimport routes from './routes.js'\nrender(routes, document.getElementById('app'))\n",
  'src/routes.js': `import { guard, page, router } from '@qatjs/router'
const POSTS = ['hello', 'second post']
export default router({
  '/': page('./pages/home.qx', { mode: 'static' }),
  '/now': page('./pages/now.qx', { mode: 'server' }),
  '/blog/:slug': page('./pages/post.qx', { mode: 'static', load: ({ params }) => ({ slug: params.slug }), paths: () => POSTS.map((slug) => ({ slug })) }),
  '/tag/:tag': page('./pages/post.qx', { mode: 'static', load: ({ params }) => ({ slug: params.tag }) }),
  '/app': page('./pages/app.qx'),
  '/admin': guard(() => false, page('./pages/app.qx', { mode: 'static' })),
  '*': page('./pages/missing.qx', { mode: 'static' }),
})
`,
  'src/pages/home.qx': `export default function Home() {
  let n = load(async () => 41 + 1, { cache: 'static' })
  return <main><h1>Home</h1><p class="n">{n.data}</p><p class="name">{import.meta.env.PUBLIC_NAME}</p></main>
}
`,
  'src/pages/now.qx': `export default function Now() {
  return <main><h1>Now</h1><p class="api">{import.meta.env.PUBLIC_API}</p></main>
}
`,
  'src/pages/post.qx': `export default function Post(props) {
  return <main><h1>Post {props.data.slug}</h1></main>
}
`,
  'src/pages/app.qx': `export default function App() {
  return <main><h1>App</h1></main>
}
`,
  'src/pages/missing.qx': `export default function Missing() {
  return <main><h1>Not found</h1></main>
}
`,
}

function app(adapter: string | null, name = adapter ?? 'default') {
  const root = join(base, 'deploy-' + name)
  rmSync(root, { recursive: true, force: true })
  for (const [f, text] of Object.entries(FILES)) {
    mkdirSync(dirname(join(root, f)), { recursive: true })
    writeFileSync(join(root, f), text)
  }
  writeFileSync(join(root, 'package.json'), JSON.stringify({ name: 'deploy-fixture', private: true, type: 'module', qat: { ...(adapter ? { adapter } : {}), site: 'https://example.test/' } }, null, 2))
  return root
}

const envOf = (html: string) => JSON.parse(/<script type="application\/json" id="qat-env">([\s\S]*?)<\/script>/.exec(html)?.[1] ?? 'null')
const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(dir, e.name)) : [join(dir, e.name)]))
const fresh = (file: string) => import(pathToFileURL(file).href + '?t=' + Math.random())

/** run compress with these process variables set (and restore them) */
async function build(root: string, vars: Record<string, string>, options: Record<string, unknown> = {}) {
  const before = Object.fromEntries(Object.keys(vars).map((k) => [k, process.env[k]]))
  Object.assign(process.env, vars)
  try {
    return await compress({ root, log: null, ...options })
  } finally {
    for (const [k, v] of Object.entries(before)) v === undefined ? delete process.env[k] : (process.env[k] = v)
  }
}

const SITEMAP = ['https://example.test/', 'https://example.test/app', 'https://example.test/blog/hello', 'https://example.test/blog/second%20post', 'https://example.test/now']

// (only its own folders: schemas-emitted.test.ts builds under examples/ssr/.out too, at the same time)
afterAll(() => {
  if (process.env.QAT_KEEP_OUT || !existsSync(base)) return
  for (const d of readdirSync(base)) if (d.startsWith('deploy-')) rmSync(join(base, d), { recursive: true, force: true })
})

describe('the node adapter (the default) with --static', () => {
  let root: string
  let dist: string
  let r: Awaited<ReturnType<typeof compress>>
  beforeAll(async () => {
    root = app(null)
    dist = join(root, 'dist')
    // (a build machine's runtime value never reaches the pages: the deployment fills them)
    r = await build(root, { QAT_PUBLIC_API: 'https://api.build' }, { static: true })
  }, 60_000)

  it('prerenders the static routes and the declared entries of one with params into the server', () => {
    expect(r.deploy?.adapter).toBe('node')
    const meta = JSON.parse(readFileSync(join(dist, 'server/routes.json'), 'utf8'))
    expect(meta.pages.sort()).toEqual(['/', '/blog/hello', '/blog/second%20post'])
    expect(readFileSync(join(dist, 'server/pages/blog/hello.html'), 'utf8')).toContain('<h1>Post <!--[--><!--,-->hello<!--]--><!----></h1>')
    const st = JSON.parse(readFileSync(join(dist, 'static.json'), 'utf8'))
    expect(st).toMatchObject({ $schema: 'https://qat.dev/schema/static/v1.json', version: 1, adapter: 'node', shell: null })
    expect(validate(st)).toEqual([])
    expect(st.skipped).toEqual(
      expect.arrayContaining([
        { pattern: '/now', why: "mode 'server' renders per request" },
        { pattern: '/tag/:tag', why: 'params and no paths: page(…, { paths })' },
        { pattern: '/admin', why: 'a guard runs before it' },
      ]),
    )
    // with resume state, and the build's runtime value not in them
    const home = readFileSync(join(dist, 'server/pages/index.html'), 'utf8')
    expect(home).toContain('<script type="qat/state"')
    expect(envOf(home)).toEqual({})
  })

  it('sitemap.xml: the paths without params, the declared entries; never a guarded route or *', () => {
    const xml = readFileSync(join(dist, 'sitemap.xml'), 'utf8')
    expect(xml).toMatch(/^<\?xml version="1.0" encoding="UTF-8"\?>\n<urlset xmlns="http:\/\/www.sitemaps.org\/schemas\/sitemap\/0.9">/)
    expect([...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1])).toEqual(SITEMAP)
    expect(readFileSync(join(dist, 'robots.txt'), 'utf8')).toBe('User-agent: *\nAllow: /\nSitemap: https://example.test/sitemap.xml\n')
  })

  it('dist/server/entry.mjs fills #qat-env and the server render from process.env at start', async () => {
    process.env.PUBLIC_API = 'https://api.node'
    try {
      const { handler } = await fresh(join(dist, 'server/entry.mjs'))
      const now = await (await handler(new Request('http://localhost/now'))).text()
      expect(envOf(now)).toEqual({ PUBLIC_API: 'https://api.node' })
      expect(now).toContain('<p class="api"><!--,-->https://api.node</p>')
      const home = await handler(new Request('http://localhost/'))
      expect(envOf(await home.text())).toEqual({ PUBLIC_API: 'https://api.node' })
      expect((await handler(new Request('http://localhost/blog/second%20post'))).status).toBe(200)
    } finally {
      delete process.env.PUBLIC_API
    }
  })
})

describe('the static adapter', () => {
  let root: string
  let dist: string
  let r: Awaited<ReturnType<typeof compress>>
  beforeAll(async () => {
    root = app('static')
    dist = join(root, 'dist')
    r = await build(root, { QAT_PUBLIC_API: 'https://api.static' })
  }, 60_000)

  it('implies --static: every static and server route is a file, with its resume state; no server is left', () => {
    expect(r.deploy?.static?.pages.map((p) => p.file).sort()).toEqual(['404.html', 'blog/hello/index.html', 'blog/second post/index.html', 'index.html', 'now/index.html'])
    expect(existsSync(join(dist, 'server'))).toBe(false)
    const now = readFileSync(join(dist, 'now/index.html'), 'utf8')
    expect(now).toContain('<h1>Now</h1>')
    expect(now).toContain('<script type="qat/state"')
    expect(readFileSync(join(dist, 'index.html'), 'utf8')).toContain('<p class="n"><!--,-->42</p>')
    expect(readFileSync(join(dist, '404.html'), 'utf8')).toContain('<h1>Not found</h1>')
  })

  it('the shell is 200.html for what is left to the browser (a client route, params without paths)', () => {
    const shell = readFileSync(join(dist, '200.html'), 'utf8')
    expect(shell).toContain('<div id="app"></div>')
    expect(JSON.parse(readFileSync(join(dist, 'static.json'), 'utf8')).shell).toBe('200.html')
  })

  it("fills #qat-env from the build's environment in every page (a static host has no run time)", () => {
    for (const f of files(dist).filter((f) => f.endsWith('.html'))) expect(envOf(readFileSync(f, 'utf8')), f).toEqual({ PUBLIC_API: 'https://api.static' })
    expect(readFileSync(join(dist, 'now/index.html'), 'utf8')).toContain('<p class="api"><!--,-->https://api.static</p>')
  })

  it('writes the same sitemap', () => {
    expect([...readFileSync(join(dist, 'sitemap.xml'), 'utf8').matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1])).toEqual(SITEMAP)
  })

  it('qatjs preview serves it as a static host: pages, the shell for any other path', async () => {
    const s: any = await preview({ root, port: 0, log: null })
    try {
      const blog = await fetch(s.url + '/blog/hello')
      expect(await blog.text()).toContain('<h1>Post <!--[--><!--,-->hello<!--]--><!----></h1>')
      const other = await fetch(s.url + '/app')
      expect(other.status).toBe(200)
      expect(await other.text()).toContain('<div id="app"></div>')
    } finally {
      await s.close()
    }
  })
})

describe('the static adapter under --base', () => {
  let root: string
  let dist: string
  let r: Awaited<ReturnType<typeof compress>>
  beforeAll(async () => {
    root = app('static')
    dist = join(root, 'dist')
    r = await build(root, {}, { base: '/site/' })
  }, 60_000)

  it('writes each page at its path within the base (the host serves dist/ there), and preview serves them under it', async () => {
    expect(r.deploy?.static?.pages.map((p) => p.file).sort()).toEqual(['404.html', 'blog/hello/index.html', 'blog/second post/index.html', 'index.html', 'now/index.html'])
    expect(r.deploy?.static?.pages.map((p) => p.path)).toContain('/site/blog/hello')
    expect(readFileSync(join(dist, 'blog/hello/index.html'), 'utf8')).toContain('<h1>Post <!--[--><!--,-->hello<!--]--><!----></h1>')
    expect(readFileSync(join(dist, '404.html'), 'utf8')).toContain('<h1>Not found</h1>')
    const s: any = await preview({ root, port: 0, log: null })
    try {
      expect(await (await fetch(s.url + '/site/blog/hello')).text()).toContain('<h1>Post <!--[--><!--,-->hello<!--]--><!----></h1>')
      expect(await (await fetch(s.url + '/site/app')).text()).toContain('<div id="app"></div>')
    } finally {
      await s.close()
    }
  })
})

describe('the edge adapter', () => {
  let root: string
  let dist: string
  beforeAll(async () => {
    root = app('edge')
    dist = join(root, 'dist')
    await build(root, {})
  }, 60_000)

  it('writes a Workers module and a generic { fetch } module, self-contained and free of Node APIs', () => {
    for (const f of ['_worker.js', 'server/fetch.mjs']) {
      const code = readFileSync(join(dist, f), 'utf8')
      expect(code, f).not.toMatch(/\bfrom\s*["']node:|\bimport\(\s*["']node:|\brequire\(/)
      expect(code, f).not.toMatch(/\bfrom\s*["']\.\.?\//) // (one file: nothing to upload beside it)
    }
    expect(readFileSync(join(dist, '.assetsignore'), 'utf8')).toBe('_worker.js\nserver\n')
  })

  it('the generic fetch handler runs on Node’s Request/Response, its env from the second argument', async () => {
    const mod = await fresh(join(dist, 'server/fetch.mjs'))
    expect(typeof mod.default.fetch).toBe('function')
    const now = await mod.default.fetch(new Request('http://edge.test/now'), { PUBLIC_API: 'https://api.edge' })
    expect(now.status).toBe(200)
    expect(now.headers.get('content-type')).toBe('text/html; charset=utf-8')
    const html = await now.text()
    expect(envOf(html)).toEqual({ PUBLIC_API: 'https://api.edge' })
    expect(html).toContain('<p class="api"><!--,-->https://api.edge</p>')
    // a static route: the page prerendered at build, bundled in
    const home = await (await mod.fetch(new Request('http://edge.test/'))).text()
    expect(home).toContain('<p class="n"><!--,-->42</p>')
    // a client route: the shell; an unknown path: the 404 page
    expect(await (await mod.fetch(new Request('http://edge.test/app'))).text()).toContain('<div id="app"></div>')
    expect((await mod.fetch(new Request('http://edge.test/nope/nope'))).status).toBe(404)
  })

  it('the Workers module serves static files from the ASSETS binding, never the server’s own', async () => {
    const asked: string[] = []
    // (a minimal shim of a Workers env: the ASSETS fetcher over dist/, a runtime variable, ctx)
    const env = {
      PUBLIC_API: 'https://api.workers',
      ASSETS: {
        fetch: async (req: Request) => {
          const path = decodeURIComponent(new URL(req.url).pathname)
          asked.push(path)
          const file = join(dist, path)
          return existsSync(file) && !path.endsWith('/') ? new Response(readFileSync(file), { headers: { 'content-type': 'text/javascript' } }) : new Response('not found', { status: 404 })
        },
      },
    }
    const waits: Promise<unknown>[] = []
    const ctx = { waitUntil: (p: Promise<unknown>) => waits.push(p), passThroughOnException() {} }
    const worker = (await fresh(join(dist, '_worker.js'))).default
    const main = readdirSync(join(dist, 'assets')).find((f) => /^main-.*\.js$/.test(f))!
    const js = await worker.fetch(new Request('https://w.test/assets/' + main), env, ctx)
    expect(js.status).toBe(200)
    expect(await js.text()).toBe(readFileSync(join(dist, 'assets', main), 'utf8'))
    // the server's files and the worker are never asked of ASSETS
    for (const p of ['/server/routes.json', '/_worker.js', '/index.html']) expect((await worker.fetch(new Request('https://w.test' + p), env, ctx)).status).toBe(404)
    expect(asked).toEqual(['/assets/' + main])
    const now = await (await worker.fetch(new Request('https://w.test/now'), env, ctx)).text()
    expect(envOf(now)).toEqual({ PUBLIC_API: 'https://api.workers' })
    expect(now).toContain('<p class="api"><!--,-->https://api.workers</p>')
  })

  it('qatjs preview --target edge serves it, dist/ as its ASSETS; no route needs what it lacks: no note', async () => {
    const lines: string[] = []
    const s: any = await preview({ root, port: 0, target: 'edge', log: (l: string) => lines.push(l) })
    try {
      expect(s.notes).toEqual([])
      expect(lines).toEqual([expect.stringMatching(/\(edge build\) on http/)])
      expect(await (await fetch(s.url + '/now')).text()).toContain('<h1>Now</h1>')
      const main = readdirSync(join(dist, 'assets')).find((f) => /^main-.*\.js$/.test(f))!
      expect((await fetch(s.url + '/assets/' + main)).status).toBe(200)
    } finally {
      await s.close()
    }
    await expect(preview({ root: join(base, 'nowhere'), port: 0, target: 'edge', log: null })).rejects.toThrow(/fetch\.mjs/)
  })
})

describe('qatjs preview --target edge: QX-EDGE-NO-ALS (the edge build has no AsyncLocalStorage), QX-EDGE-NO-EVAL', () => {
  it('reads the pages’ modes and the remote(…, { ssr }) mounts from the route table', async () => {
    const { tableFacts } = await import('../src/adapters/edge-limits.js')
    const facts = tableFacts(`import { guard, layout, page, router } from '@qatjs/router'
import { remote } from '@qatjs/federate'
export default router({
  '/': page('./home.qx', { mode: 'server' }),
  '/ssr': layout('./l.qx', {
    '/': page('./s.qx'),
    '/pay/**': remote('payments', './routes', { ssr: 'import' }),
    '/account/**': guard(() => true, remote('account', './routes', { ssr: 'fragment', timeout: 500 })),
    '/me/**': remote('account', './routes'),
  }),
})`)
    expect(facts.pages).toEqual([
      { path: '/', mode: 'server' },
      { path: '/ssr', mode: null },
    ])
    expect(facts.remotes).toEqual([
      { path: '/ssr/pay/**', remote: 'payments', ssr: 'import' },
      { path: '/ssr/account/**', remote: 'account', ssr: 'fragment' },
    ])
  })

  let root: string
  beforeAll(async () => {
    root = app('edge', 'edge-forms')
    // a form on a server route (listed) and on a client route (the browser's anyway: not listed)
    writeFileSync(
      join(root, 'src/pages/apply.qx'),
      `import { form } from '@qatjs/form'
export default function Apply() {
  let f = form({ name: { required: true } })
  return <main><form on:submit={f.submit(() => {})}><label>Name <input ref={f.field('name')} /></label><button>Send</button></form></main>
}
`,
    )
    const routes = readFileSync(join(root, 'src/routes.js'), 'utf8').replace("  '/app':", "  '/apply': page('./pages/apply.qx', { mode: 'server' }),\n  '/apply-later': page('./pages/apply.qx'),\n  '/app':")
    writeFileSync(join(root, 'src/routes.js'), routes)
    await build(root, {})
  }, 60_000)

  it('names the server routes with a form; the edge build renders them as the browser does', async () => {
    const lines: string[] = []
    const s: any = await preview({ root, port: 0, target: 'edge', log: (l: string) => lines.push(l) })
    try {
      expect(s.notes).toMatchObject([{ code: 'QX-EDGE-NO-ALS', severity: 'info', routes: [{ path: '/apply', feature: 'form' }] }])
      expect(lines[0]).toMatch(/^\[qat\] QX-EDGE-NO-ALS \(info\) the edge build has no AsyncLocalStorage/)
      expect(lines[0]).toContain('/apply (a form: rendered in the browser; a POST without JavaScript is not answered)')
      expect(lines[0]).not.toContain('/apply-later')
      expect(lines[0]).toContain('deploy with the edge-cloudflare adapter (nodejs_compat) or the node adapter')
      const page = await (await fetch(s.url + '/apply')).text()
      expect(page).toContain('<form')
      expect(page).not.toContain('qat-form=')
    } finally {
      await s.close()
    }
  })

  it("names the ssr: 'import' mounts on both targets (QX-EDGE-NO-EVAL), never 'fragment' ones; forms only on edge", async () => {
    const { edgeLimits } = await import('../src/adapters/edge-limits.js')
    const shell = join(base, 'deploy-edge-limits')
    rmSync(shell, { recursive: true, force: true })
    mkdirSync(join(shell, 'src'), { recursive: true })
    writeFileSync(
      join(shell, 'src/routes.js'),
      `import { layout, page, router } from '@qatjs/router'
import { remote } from '@qatjs/federate'
export default router({ '/': layout('./l.qx', { '/pay/**': remote('payments', './routes', { ssr: 'import' }), '/account/**': remote('account', './routes', { ssr: 'fragment' }) }) })`,
    )
    for (const target of ['edge', 'edge-cloudflare']) {
      const notes = edgeLimits(shell, join(shell, 'dist'), target)
      expect(notes.map((n) => n.code)).toEqual(['QX-EDGE-NO-EVAL'])
      expect(notes[0].routes).toEqual([{ path: '/pay/**', feature: 'federation', remote: 'payments', ssr: 'import' }])
      expect(notes[0].message).toContain(`ssr: 'import' cannot run a remote's server entry on ${target}`)
      expect(notes[0].message).toContain("Use ssr: 'fragment'")
    }
    // (the forms app: its form is answered by the edge-cloudflare build)
    expect(edgeLimits(root, join(root, 'dist'), 'edge-cloudflare')).toEqual([])
  })
})

describe('the edge-cloudflare adapter: the edge build plus progressive forms (node:async_hooks, nodejs_compat)', () => {
  let root: string
  let dist: string
  let r: Awaited<ReturnType<typeof compress>>
  beforeAll(async () => {
    root = app('edge-cloudflare')
    writeFileSync(
      join(root, 'src/pages/apply.qx'),
      `import { form } from '@qatjs/form'
import { navigate } from '@qatjs/router'
export default function Apply() {
  let f = form({ name: { required: true, minLength: 2 } })
  return <main><form on:submit={f.submit(() => navigate('/now'))}><label>Name <input ref={f.field('name')} /></label><button>Send</button></form></main>
}
`,
    )
    writeFileSync(join(root, 'src/routes.js'), readFileSync(join(root, 'src/routes.js'), 'utf8').replace("  '/app':", "  '/apply': page('./pages/apply.qx', { mode: 'server' }),\n  '/app':"))
    const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
    writeFileSync(join(root, 'package.json'), JSON.stringify({ ...pkg, dependencies: { '@qatjs/form': 'workspace:*' } }, null, 2))
    dist = join(root, 'dist')
    r = await build(root, {})
  }, 60_000)

  it('writes the same two files; their one Node import is node:async_hooks, and the build names the flag', () => {
    expect(r.deploy).toMatchObject({ adapter: 'edge-cloudflare', edge: { compatibilityFlags: ['nodejs_compat'] } })
    for (const f of ['_worker.js', 'server/fetch.mjs']) {
      const code = readFileSync(join(dist, f), 'utf8')
      expect([...code.matchAll(/\bfrom\s*["'](node:[\w/]+)["']|\bimport\(\s*["'](node:[\w/]+)["']/g)].map((m) => m[1] ?? m[2]), f).toEqual(['node:async_hooks'])
      expect(code, f).not.toMatch(/\brequire\(|\bfrom\s*["']\.\.?\//)
    }
  })

  it('answers a form posted without JavaScript: 422 with the errors, 303 where the handler navigated, 403 cross-site', async () => {
    const { fetch: edge } = await fresh(join(dist, 'server/fetch.mjs'))
    const page = await (await edge(new Request('http://edge.test/apply'), {})).text()
    const action = /<form[^>]*action="([^"]+)"/.exec(page)?.[1]
    expect(page).toMatch(/<form[^>]*method="post"/)
    expect(action).toBe('/apply?qat-form=0')
    const post = (name: string, origin = 'http://edge.test') =>
      edge(new Request('http://edge.test' + action, { method: 'POST', body: new URLSearchParams({ name }), headers: { 'content-type': 'application/x-www-form-urlencoded', origin } }), {})
    const bad = await post('A')
    expect(bad.status).toBe(422)
    expect(await bad.text()).toContain('aria-invalid="true"')
    const good = await post('Ada')
    expect([good.status, good.headers.get('location')]).toEqual([303, 'http://edge.test/now'])
    expect((await post('Ada', 'https://evil.example')).status).toBe(403)
  })
})

describe('the static adapter: a route whose paths are given and none (D354)', () => {
  // (`paths: () => []` says the route has no page now — an archive with nothing in it yet. It was
  // read as "no paths given": the route was left to the browser, 200.html written for it, and
  // every unknown address under it answered with the shell. Phase 11 worked around it in the
  // docs site: the fix in the router's entries cost a frozen byte.)
  it('is not left to the browser: no shell is written for it, and it is not said to be skipped', async () => {
    const root = app('static', 'static-empty-paths')
    writeFileSync(join(root, 'src/routes.js'), `import { page, router } from '@qatjs/router'
export default router({
  '/': page('./pages/home.qx', { mode: 'static' }),
  '/v/:minor': page('./pages/post.qx', { mode: 'static', load: ({ params }) => ({ slug: params.minor }), paths: () => [] }),
  '*': page('./pages/missing.qx', { mode: 'static' }),
})
`)
    const r = await build(root, {})
    const dist = join(root, 'dist')
    expect(existsSync(join(dist, '200.html'))).toBe(false)
    const record = JSON.parse(readFileSync(join(dist, 'static.json'), 'utf8'))
    expect(record.shell ?? null).toBe(null)
    expect((r.deploy?.static?.skipped ?? []).map((s: any) => s.pattern)).toEqual([])
    expect(existsSync(join(dist, '404.html'))).toBe(true)
  }, 60_000)
})
