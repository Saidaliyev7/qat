// @vitest-environment happy-dom
// The server of one build beside the index.html of another (a deploy that reached one and not yet
// the other, a server left running over new files). The template's JavaScript claims the server's
// nodes by the shape of its own templates and takes the loads' values by their position: a page
// one build rendered and the other resumed stayed on the page twice — the server's copy dead, the
// browser's beside it — and a load took the value of whichever load stood at its position in the
// other build, with nothing said. `qatjs compress` names the build in the index.html
// (`<meta name="qat-version">`) and stamps its server entry with the same id (`createHandler`'s
// `build`): where they differ nothing is rendered on the server — the shell, as for a `'client'`
// route — and a page of another build gets no delta. And the inline event queue lets go when the
// page's JavaScript will not come: every click was held, a link's too, for good.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { TEMPLATE, build, nodes, resume, serverRender, tick } from './harness'

afterEach(() => {
  document.body.innerHTML = ''
  document.head.innerHTML = ''
  vi.restoreAllMocks()
  delete (globalThis as any).__qatq
  delete (globalThis as any).__qatr
})

/** the shell of build `id`, as `qatjs compress` writes it */
const shell = (id: string) => TEMPLATE.replace('<head>', `<head><meta name="qat-version" content="${id}">`)
const OLD = `export default function A() { let n = state(1); return <main><h1>Old title</h1><p class="n">{n} old</p><button on:click={() => n++}>add</button></main> }`
const NEW = `export default function A() { let n = state(1); return <main><h1>New title</h1><p class="n">{n} new</p><button on:click={() => n++}>add</button></main> }`
const LATER = `const later = (v) => new Promise((ok) => setTimeout(() => ok(v), 5))\n`
const ONE_LOAD = LATER + `export default function A() { let user = load(() => later('USER-SECRET'), { stream: 'critical' }); return <main><p class="u">{user.data}</p></main> }`
const TWO_LOADS = LATER + `export default function A() { let banner = load(() => later('banner'), { stream: 'critical' }); let user = load(() => later('user'), { stream: 'critical' }); return <main><p class="b">{banner.data}</p><p class="u">{user.data}</p></main> }`

/** the server of `serverSrc` (build `server`) answering with the shell of build `client`, whose JavaScript is `clientSrc` */
async function across(serverSrc: string, clientSrc: string, ids: { server?: string; client?: string }) {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  const s = build({ 'a.qx': serverSrc })
  const c = build({ 'a.qx': clientSrc })
  const { html, status } = await serverRender(s.server, 'http://localhost/', { template: ids.client ? shell(ids.client) : TEMPLATE, build: ids.server })
  const warned = warn.mock.calls.map((a) => String(a[0]))
  let before: Node[] = []
  const r = await resume(html, c.client, () => (before = nodes(document.getElementById('app')!)))
  await tick(30)
  return { ...r, html, status, warned, before }
}

/** its button counts (by how much is the document's: the pages of the tests before left their listeners on it) */
async function works(root: Element) {
  expect(root.querySelector('.n')!.textContent).toBe('1 new')
  root.querySelector('button')!.click()
  await tick()
  expect(parseInt(root.querySelector('.n')!.textContent!)).toBeGreaterThan(1)
  expect(root.querySelector('.n')!.textContent).toMatch(/^\d new$/)
}

describe('a server and a template of two builds', () => {
  it('a template that differs: one copy of the page, the browser’s, and it works', async () => {
    const t = await across(OLD, NEW, { server: 'aaaaaaaaaaaa', client: 'bbbbbbbbbbbb' })
    // (the shell: nothing of the old build's page, no state, no event queue — and said once, with both builds)
    expect(t.status).toBe(200)
    expect(t.html).toBe(shell('bbbbbbbbbbbb'))
    expect(t.warned).toHaveLength(1)
    expect(t.warned[0]).toContain('aaaaaaaaaaaa')
    expect(t.warned[0]).toContain('bbbbbbbbbbbb')
    expect(t.before).toEqual([])
    expect(t.root.querySelectorAll('main').length).toBe(1)
    expect(t.root.querySelector('h1')!.textContent).toBe('New title')
    expect(t.root.textContent).not.toContain('Old')
    await works(t.root)
  })

  it('a load more in the browser’s build: none takes the value another load had at its position', async () => {
    const t = await across(ONE_LOAD, TWO_LOADS, { server: 'aaaaaaaaaaaa', client: 'bbbbbbbbbbbb' })
    expect(t.html).not.toContain('USER-SECRET')
    expect(t.html).not.toContain('qat-state')
    await tick(30)
    expect(t.root.querySelectorAll('main').length).toBe(1)
    expect(t.root.querySelector('.b')!.textContent).toBe('banner')
    expect(t.root.querySelector('.u')!.textContent).toBe('user')
    expect(document.body.textContent).not.toContain('USER-SECRET')
  })

  it('one build: rendered on the server and resumed, every node the server’s', async () => {
    const t = await across(NEW, NEW, { server: 'bbbbbbbbbbbb', client: 'bbbbbbbbbbbb' })
    expect(t.warned).toEqual([])
    expect(t.html).toContain('<h1>New title</h1>')
    expect(t.html).toContain('id="qat-state"')
    expect(t.html).toContain('<meta name="qat-version" content="bbbbbbbbbbbb">')
    const made = nodes(t.root).filter((n) => !t.before.includes(n) && !(n.nodeType === 3 && !n.textContent))
    expect(made).toEqual([])
    expect(t.before).toContain(t.root.querySelector('h1'))
    await works(t.root)
  })

  it('no build named on one side (a dev page, a server written by hand, a build from before): rendered as before', async () => {
    for (const ids of [{ server: 'aaaaaaaaaaaa' }, { client: 'bbbbbbbbbbbb' }, {}]) {
      const s = build({ 'a.qx': NEW })
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
      const { html } = await serverRender(s.server, 'http://localhost/', { template: ids.client ? shell(ids.client) : TEMPLATE, build: ids.server })
      expect(html).toContain('<h1>New title</h1>')
      expect(html).toContain('id="qat-state"')
      expect(warn).not.toHaveBeenCalled()
      warn.mockRestore()
    }
  })

  it('the build a shell names, however its meta is written', async () => {
    const { buildOf } = await import('@qatjs/server')
    expect(buildOf(shell('1a2b3c4d5e6f'))).toBe('1a2b3c4d5e6f')
    expect(buildOf(`<head><meta content='x1' name='qat-version' /></head>`)).toBe('x1')
    expect(buildOf(`<head><meta name=qat-version content=x2></head>`)).toBe('x2')
    expect(buildOf(TEMPLATE)).toBeUndefined()
    expect(buildOf(`<head><meta name="qat-version" content=""><meta name="viewport" content="width=device-width"></head>`)).toBeUndefined()
  })
})

const ROUTES = `
import { page, router } from '@qatjs/router'
export default router({
  '/': page('./home.qx', { mode: 'server', load: () => 'HOME-DATA' }),
  '/about': page('./about.qx', { mode: 'static', load: () => 'ABOUT-DATA' }),
  '/shell': page('./home.qx', { mode: 'client' }),
  '*': page('./missing.qx', { mode: 'server' }),
})
`
const FILES = {
  'routes.js': ROUTES,
  'home.qx': `export default function Home({ data }) { return <p class="home">{data}</p> }`,
  'about.qx': `export default function About({ data }) { return <p class="about">{data}</p> }`,
  'missing.qx': `export default function Missing() { return <p class="missing">not found</p> }`,
}

async function handlers(o: Record<string, unknown>) {
  const f = build(FILES)
  vi.resetModules()
  const server = await import('@qatjs/server')
  const { withDelta } = await import('@qatjs/server/delta')
  const app = (await import(/* @vite-ignore */ f.server)).default
  const options = { app, template: TEMPLATE, mode: 'server', ...o } as any
  return withDelta(server.createHandler(options), options)
}
const get = (h: (r: Request) => Promise<Response>, path: string, headers: Record<string, string> = {}) => h(new Request('http://localhost' + path, { headers }))
const delta = { accept: 'application/qat-delta', 'x-qat-from': '/about' }

describe('routes, prerendered pages and deltas across two builds', () => {
  it('every route is the shell: a server route, a prerendered page, an unknown path (404)', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const tpl = shell('bbbbbbbbbbbb')
    const h = await handlers({ template: tpl, build: 'aaaaaaaaaaaa', pages: { '/about': '<p>PRERENDERED BY THE OLD BUILD</p>' } })
    for (const [path, status] of [['/', 200], ['/about', 200], ['/shell', 200], ['/nope', 404]] as const) {
      const r = await get(h, path)
      expect([path, r.status, await r.text()]).toEqual([path, status, tpl])
    }
    expect(console.warn).toHaveBeenCalledTimes(1)
    // (and no delta for the pages it serves: they run the other build)
    expect((await get(h, '/', delta)).status).toBe(204)
    expect((await get(h, '/', { ...delta, 'x-qat-build': 'bbbbbbbbbbbb' })).status).toBe(204)
  })

  it('a page of another build asks the server for a delta (a tab opened before the deploy): none, and it renders the route itself', async () => {
    const h = await handlers({ template: shell('bbbbbbbbbbbb'), build: 'bbbbbbbbbbbb' })
    const mine = await get(h, '/', { ...delta, 'x-qat-build': 'bbbbbbbbbbbb' })
    expect(mine.headers.get('content-type')).toContain('qat-delta')
    expect(await mine.text()).toContain('HOME-DATA')
    const old = await get(h, '/', { ...delta, 'x-qat-build': 'aaaaaaaaaaaa' })
    expect([old.status, await old.text()]).toEqual([204, ''])
    expect(old.headers.get('vary')).toContain('x-qat-build')
    // (a page that names no build — its shell had none — is answered as before)
    for (const none of [{}, { 'x-qat-build': '' }] as Record<string, string>[]) expect((await get(h, '/', { ...delta, ...none })).headers.get('content-type')).toContain('qat-delta')
    // (the page itself is rendered here: one build)
    expect(await (await get(h, '/')).text()).toContain('HOME-DATA')
  })

  it('a server that names no build answers every page’s delta, as before', async () => {
    const h = await handlers({ template: shell('bbbbbbbbbbbb') })
    expect((await get(h, '/', { ...delta, 'x-qat-build': 'aaaaaaaaaaaa' })).headers.get('content-type')).toContain('qat-delta')
  })
})

describe('the inline event queue, when the page’s JavaScript does not come', () => {
  /** the page as the server sent it, its inline script run */
  async function page() {
    const { BOOT } = await import('@qatjs/server')
    document.body.innerHTML = '<a id="l" href="#x">a link</a><form id="f"><button id="b">go</button></form><img id="i"><script id="s" type="text/plain"></script>'
    // (its listeners are the window's: each test takes its own away)
    const added: [string, any, any][] = []
    const add = window.addEventListener
    const spy = vi.spyOn(window, 'addEventListener').mockImplementation(function (this: any, t: string, f: any, o?: any) {
      added.push([t, f, o])
      return add.call(window, t, f, o)
    } as any)
    ;(0, eval)(BOOT)
    spy.mockRestore()
    return () => added.forEach(([t, f, o]) => window.removeEventListener(t, f, o))
  }
  const click = (id: string) => {
    const e = new MouseEvent('click', { bubbles: true, cancelable: true })
    document.getElementById(id)!.dispatchEvent(e)
    return e.defaultPrevented
  }
  const queue = () => (globalThis as any).__qatq as Event[]

  it('until resume has run, a click is held for it', async () => {
    const off = await page()
    expect(click('l')).toBe(true)
    expect(queue().length).toBe(1)
    off()
  })

  it('the app’s module did not load: a link is followed and a form posted, as without JavaScript', async () => {
    const off = await page()
    expect(click('l')).toBe(true)
    // (an image that did not load is not the app's: still held)
    document.getElementById('i')!.dispatchEvent(new Event('error'))
    expect(click('l')).toBe(true)
    document.getElementById('s')!.dispatchEvent(new Event('error'))
    expect(click('l')).toBe(false)
    const submit = new Event('submit', { bubbles: true, cancelable: true })
    document.getElementById('f')!.dispatchEvent(submit)
    expect(submit.defaultPrevented).toBe(false)
    // (what was held before stays for a resume that still ends)
    expect(queue().length).toBe(2)
    off()
  })

  it('a script threw before resume: the same', async () => {
    const off = await page()
    window.dispatchEvent(new Event('error'))
    expect(click('l')).toBe(false)
    expect(queue().length).toBe(0)
    off()
  })

  it('resume ran after all: it decides again, element by element', async () => {
    const off = await page()
    window.dispatchEvent(new Event('error'))
    let waiting = true
    ;(globalThis as any).__qatr = (t: Element) => waiting && t.id === 'b'
    expect(click('b')).toBe(true)
    expect(click('l')).toBe(false)
    waiting = false
    expect(click('b')).toBe(false)
    expect(queue().length).toBe(1)
    off()
  })
})
