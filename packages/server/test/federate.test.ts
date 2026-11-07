// @vitest-environment node
// Federation in server rendering (additions §6.2.0): a shell's server renders a remote's routes in
// its own pass (`ssr: 'import'`, the remote's server entry bound to this server's runtime) or as a
// fragment from the remote's own server (`ssr: 'fragment'`, with a timeout and the client path
// after it); the page's load positions follow what the browser will count. (In Chrome, with the
// built apps: examples/federation/e2e/ssr.spec.js.)
import { afterEach, describe, expect, it, vi } from 'vitest'
import { TEMPLATE, build } from './harness'

const ROUTES = `import { layout, page, router } from '@qatjs/router'
import { remote } from '@qatjs/federate'
export default router({
  '/': layout('./shell.qx', {
    '/pay/**': remote('payments', './routes', { ssr: 'import' }),
    '/acc/**': remote('account', './routes', { ssr: 'fragment', timeout: 150 }),
    '/me/**': remote('account', './routes'),
  }),
})`
const SHELL = `import News from './news.qx'
export default function Shell() { return <div class="shell"><main><qat-outlet /></main><News /></div> }`
// (a load after the remote's content: its position follows the remote's loads)
const NEWS = `export default function News() { let n = load(() => Promise.resolve('fresh'), { stream: 'critical' }); return <footer>{n.data}</footer> }`

// a remote's server entry as `qatjs federate` writes it: one module, its qat/@qatjs imports bare
const PAYMENTS = `import { page } from "@qatjs/router";
import { insert, template } from "@qatjs/core";
import { route } from "@qatjs/resume";
const t = template('<p class="pay"></p>');
function Pay() { const p = t(); insert(p, () => "paid by " + (globalThis.__who ?? "?")); return p }
export default { "/": page(route("payments:0", () => Promise.resolve({ default: Pay }))) };`

const json = (v: unknown) => new Response(JSON.stringify(v), { headers: { 'content-type': 'application/json' } })
let asked: string[] = []
function remotes() {
  asked = []
  vi.stubGlobal('fetch', async (input: string | URL, init?: RequestInit) => {
    const url = String(input)
    asked.push(url)
    if (url === 'http://pay.example/qat.json') return json({ name: 'payments', exposes: { './routes': { client: 'assets/routes.js', server: 'server/routes.mjs', modules: { 'payments:0': { file: 'assets/pay.js', css: ['assets/pay.css'] } } } } })
    if (url === 'http://pay.example/server/routes.mjs') return new Response(PAYMENTS)
    if (url === 'http://acc.example/qat.json') return json({ name: 'account', exposes: { './routes': { client: 'assets/routes.js', server: 'server/routes.mjs', fragment: '__qat/fragment' } } })
    if (url.startsWith('http://acc.example/__qat/fragment')) {
      if (new URL(url).searchParams.get('path') === '/slow')
        return new Promise((_, ko) => init!.signal!.addEventListener('abort', () => ko(init!.signal!.reason)))
      return json({ version: 1, html: '<section class="acc">two loads</section>', n: 2, l: { 0: ['a'], 1: ['b'] }, d: { 'account:0': [{ id: 1 }] }, m: [['account:0', 'assets/profile.js']], css: ['assets/acc.css'] })
    }
    return new Response('not found', { status: 404 })
  })
}

async function shell() {
  vi.resetModules()
  const f = build({ 'routes.js': ROUTES, 'shell.qx': SHELL, 'news.qx': NEWS })
  const server = await import('@qatjs/server')
  const fed = await import('@qatjs/server/federate')
  fed.configure({ remotes: { payments: 'http://pay.example/qat.json', account: 'http://acc.example/qat.json' }, env: { PUBLIC_API_URL: 'https://api.example' } })
  const app = (await import(/* @vite-ignore */ f.server)).default
  const handler = server.createHandler({ app, template: TEMPLATE, preload: false } as any)
  return async (path: string) => {
    const res = await handler(new Request('http://localhost' + path))
    const html = await res.text()
    const state = /<script type="qat\/state" id="qat-state">(.*?)<\/script>/.exec(html)?.[1]
    return { status: res.status, html, state: state && JSON.parse(state) }
  }
}

afterEach(() => {
  vi.unstubAllGlobals()
  delete (globalThis as any).__who
})

describe('federation on the server', () => {
  it("ssr: 'import' — the remote's server entry renders in the shell's pass, on the shell's runtime", async () => {
    remotes()
    const get = await shell()
    ;(globalThis as any).__who = 'Ada'
    const r = await get('/pay')
    expect(r.status).toBe(200)
    expect(r.html).toMatch(/<qat-outlet><p class="pay">(<!--,-->)?paid by Ada<\/p><\/qat-outlet>/)
    // its module and stylesheet, from its qat.json (no modulepreload: the boot's import map comes first)
    expect(r.state.m).toContainEqual(['payments:0', 'http://pay.example/assets/pay.js'])
    expect(r.html).toContain('<link rel="stylesheet" href="http://pay.example/assets/pay.css">')
    expect(r.html).not.toContain('modulepreload')
    // the shell's load after the remote keeps its position
    expect(r.state.l).toEqual({ 0: ['fresh'] })
    // the server entry is fetched once per process
    await get('/pay')
    expect(asked.filter((u) => u.endsWith('routes.mjs'))).toHaveLength(1)
  })

  it("ssr: 'fragment' — the marker filled with the remote's HTML; its loads take their places, the shell's move after them", async () => {
    remotes()
    const get = await shell()
    const r = await get('/acc/x?tab=2')
    expect(asked).toContain('http://acc.example/__qat/fragment?expose=.%2Froutes&path=%2Fx%3Ftab%3D2')
    expect(r.html).toContain('<qat-outlet><section class="acc">two loads</section></qat-outlet>')
    expect(r.html).not.toContain('qat:remote')
    expect(r.state.l).toEqual({ 0: ['a'], 1: ['b'], 2: ['fresh'] })
    expect(r.state.d).toEqual({ 'account:0': [{ id: 1 }] })
    expect(r.state.m).toContainEqual(['account:0', 'http://acc.example/assets/profile.js'])
    expect(r.html).toContain('<link rel="stylesheet" href="http://acc.example/assets/acc.css">')
  })

  it('a fragment that does not come in time: the marker stays, the browser renders the remote and the loads after it', async () => {
    remotes()
    const get = await shell()
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {})
    const t0 = Date.now()
    const r = await get('/acc/slow')
    expect(Date.now() - t0).toBeLessThan(1000)
    expect(r.html).toContain('<qat-outlet><!--qat:remote:account--></qat-outlet>')
    expect(r.state.l).toEqual({})
    expect(errors.mock.calls.flat().join(' ')).toContain('remote account rendered in the browser (no answer within 150 ms)')
  })

  it("a remote's server entry that cannot be loaded: this request goes to the browser, the next one tries again", async () => {
    remotes()
    const get = await shell()
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {})
    const ok = globalThis.fetch
    vi.stubGlobal('fetch', async (u: string) => (String(u).endsWith('routes.mjs') ? new Response('down', { status: 503 }) : ok(u)))
    const down = await get('/pay')
    expect(down.html).toContain('<!--qat:remote:payments-->')
    expect(errors.mock.calls.flat().join(' ')).toContain('remote payments rendered in the browser')
    vi.stubGlobal('fetch', ok)
    const up = await get('/pay')
    expect(up.html).toContain('class="pay"')
  })

  it('without ssr, the remote’s routes are client routes: the shell is sent', async () => {
    remotes()
    const get = await shell()
    const r = await get('/me')
    expect(r.html).toBe(TEMPLATE)
    expect(asked).toEqual([])
  })

  it('importRemote binds bare qat imports to this server’s instances; one it does not share is an error', async () => {
    vi.resetModules()
    const fed = await import('@qatjs/server/federate')
    const shared = (globalThis as any)[Symbol.for('qat.server-shared')]
    const m = await fed.importRemote(`import { signal } from "@qatjs/core";\nimport { page } from "@qatjs/router";\nexport const s = signal, p = page;`)
    expect(m.s).toBe(shared['@qatjs/core'].signal)
    expect(m.p).toBe(shared['@qatjs/router'].page) // (@qatjs/router is the server's router)
    // a remote's compiled route table imports its wrappers from @qatjs/resume/delta: the server's resume
    const r = await fed.importRemote(`import { route, routeLoad } from "@qatjs/resume/delta";\nexport { route, routeLoad };`)
    expect(r.routeLoad).toBe(shared['@qatjs/resume'].routeLoad)
    await expect(fed.importRemote(`import { x } from "@qatjs/nope";`)).rejects.toThrow("imports @qatjs/nope, which this server does not share (share('@qatjs/nope', …) in the server entry)")
  })

  it("fragmentHandler: the remote's own server answers with its routes as the shell's outlet holds them, every load settled", async () => {
    vi.resetModules()
    const f = build({
      'routes.js': `import { page } from '@qatjs/router'\nexport default { '/': page('./profile.qx'), '/:id': page('./profile.qx', { load: ({ params }) => ({ id: params.id }) }) }`,
      'profile.qx': `import { ShellEnv } from '@qatjs/federate'\nexport default function Profile(props) { const env = inject(ShellEnv); let plan = load(() => new Promise((ok) => setTimeout(() => ok('Gold'), 20))); return <p class="profile">{plan.data} {props.data?.id} {env.PUBLIC_API_URL}</p> }`,
    })
    const fed = await import('@qatjs/server/federate')
    const table = (await import(/* @vite-ignore */ f.server)).default
    const handler = fed.fragmentHandler({ routes: { './routes': table }, modules: { 1: { file: 'assets/profile.js' } } as any })
    expect(await handler(new Request('http://remote/qat.json'))).toBeNull()
    const res = await handler(new Request('http://remote/__qat/fragment?expose=./routes&path=/7', { headers: { 'qat-shell-env': JSON.stringify({ PUBLIC_API_URL: 'https://api.example' }) } }))
    const body = await res!.json()
    expect(body).toMatchObject({ $schema: 'https://qat.dev/schema/fragment/v1.json', version: 1, n: 1, l: { 0: ['Gold'] }, d: { 1: [{ id: '7' }] } })
    // what the shell's <qat-outlet> holds: the page, its load settled, what the shell passed (ShellEnv)
    expect(body.html).toMatch(/^<p class="profile">.*Gold.*7.*https:\/\/api\.example.*<\/p>$/)
    expect((await handler(new Request('http://remote/__qat/fragment?expose=./nope')))!.status).toBe(404)
  })
})
