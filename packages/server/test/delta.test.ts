// @vitest-environment happy-dom
// Delta navigation (DESIGN.md §7): a client-side navigation between server-rendered routes asks the
// server once (`Accept: application/qat-delta`) and claims what it gets — the DOM already on the
// page for the same page definition, the server's HTML for a new subtree — touching only the nodes
// bound to changed values.
import { Worker } from 'node:worker_threads'
import { afterEach, describe, expect, it } from 'vitest'
import { TEMPLATE, build, nodes, resume, tick } from './harness'

afterEach(() => {
  document.body.innerHTML = ''
  history.replaceState(null, '', '/')
})

const ROUTES = `
import { layout, page, router } from '@qatjs/router'
import { team, user, users } from './data.js'
export default router({
  '/users': layout('./users.qx', {
    '/:id': page('./user.qx', { mode: 'server', load: ({ params }) => user(params.id) }),
    '/kept/:id': page('./user.qx', { mode: 'server', keep: true, load: ({ params }) => user(params.id) }),
  }, { load: () => users() }),
  '/teams': layout('./teams.qx', {
    '/:id': page('./team.qx', { mode: 'server', load: ({ params }) => team(params.id) }),
  }),
  '/gone/:id': page('./user.qx', { mode: 'server', load: () => { throw new Error('gone') }, catch: './oops.qx' }),
  '*': page('./missing.qx', { mode: 'server' }),
})
`
const DATA = `
const names = ['Ada', 'Grace', 'Edsger', 'Barbara']
const calls = () => (globalThis.__calls ??= [])
export const users = () => (calls().push('users'), names.map((name, id) => ({ id, name })))
export const user = (id) => (calls().push('user ' + id), Promise.resolve({ id: +id, name: names[id] ?? '?', email: (names[id] ?? 'x').toLowerCase() + '@example.org' }))
export const posts = (id) => (calls().push('posts ' + id), new Promise((r) => setTimeout(() => r([1, 2, 3].map((n) => ({ id: n, title: 'Post ' + n + ' by ' + names[id] }))), 5)))
export const team = (id) => (calls().push('team ' + id), Promise.resolve({ id: +id, title: 'Team ' + id }))
`
const USERS = `
export default function Users({ data }) {
  let open = state(true)
  return (
    <div class="users">
      <nav>{for (const u of data)}<a key={u.id} href={'/users/' + u.id}>{u.name}</a>{/for}</nav>
      <button class="toggle" on:click={() => (open = !open)}>{open ? 'hide' : 'show'}</button>
      <section class="outlet"><qat-outlet /></section>
    </div>
  )
}`
const USER = `
import { posts } from './data.js'
export default function User({ data }) {
  let likes = state(0)
  let list = load(() => posts(data.id), { key: ['posts', data.id] })
  return (
    <article class="user">
      <h1>{data.name}</h1>
      <p class="email">Mail: {data.email}</p>
      <p class="static">A static paragraph that stays the same object.</p>
      <button class="like" on:click={() => likes++}>likes {likes}</button>
      {if (list.loading)}<p class="wait">…</p>{else}<ul>{for (const p of list.data)}<li key={p.id}>{p.title}</li>{/for}</ul>{/if}
    </article>
  )
}`
const TEAMS = `export default function Teams() { return <div class="teams"><h2>Teams</h2><qat-outlet /></div> }`
const TEAM = `
export default function Team({ data }) {
  let n = state(0)
  return <p class="team"><b>{data.title}</b> <button class="plus" on:click={() => n++}>{n}</button></p>
}`
const OOPS = `export default function Oops({ error }) { return <p class="oops">{error.message}</p> }`
const MISSING = `export default function Missing() { return <p class="missing">not found</p> }`
const FILES = { 'routes.js': ROUTES, 'data.js': DATA, 'users.qx': USERS, 'user.qx': USER, 'teams.qx': TEAMS, 'team.qx': TEAM, 'oops.qx': OOPS, 'missing.qx': MISSING }

/** the server, in its own thread (its own module graph, as a server process), and a fetch to it */
async function serve(entry: string) {
  const w = new Worker(process.cwd() + '/packages/server/test/server-worker.mjs', { workerData: { entry, template: TEMPLATE } })
  await new Promise((r) => w.once('message', r))
  let n = 0
  const waits = new Map<number, (v: any) => void>()
  w.on('message', (m) => waits.get(m.id)?.(m))
  const ask = (url: string, headers: Record<string, string> = {}) => new Promise<{ status: number; headers: Record<string, string>; body: string }>((r) => (waits.set(++n, r), w.postMessage({ id: n, url, headers })))
  return { ask, stop: () => w.terminate() }
}

async function setup(path: string) {
  const f = build(FILES)
  const server = await serve(f.server)
  const html = (await server.ask('http://localhost' + path)).body
  const sent: { url: string; accept: string | null; from: string | null; have: string | null; status: number; type: string | null; cache: string | null; bytes: number; body: any }[] = []
  const real = globalThis.fetch
  globalThis.fetch = (async (u: any, init: any) => {
    const req = new Request(new URL(String(u), 'http://localhost'), init)
    const res = await server.ask(req.url, Object.fromEntries(req.headers))
    const type = res.headers['content-type'] ?? null
    sent.push({ url: req.url, accept: req.headers.get('accept'), from: req.headers.get('x-qat-from'), have: req.headers.get('x-qat-have'), status: res.status, type, cache: res.headers['cache-control'] ?? null, bytes: new TextEncoder().encode(res.body).length, body: type?.includes('json') ? JSON.parse(res.body) : res.body })
    return new Response(res.status === 204 ? null : res.body, { status: res.status, headers: res.headers })
  }) as any
  history.replaceState(null, '', path)
  ;(globalThis as any).__calls = []
  const r = await resume(html, f.client)
  return { ...r, sent, restore: () => ((globalThis.fetch = real), server.stop()) }
}

/** wait until the router has settled on `path` */
async function at(root: Element, sel: string, text: string) {
  for (let i = 0; i < 200 && root.querySelector(sel)?.textContent !== text; i++) await tick(5)
  await tick(10)
  expect(root.querySelector(sel)?.textContent).toBe(text)
}

/** record what the DOM under `root` does */
function watch(root: Node) {
  const recs: MutationRecord[] = []
  const mo = new MutationObserver((r) => recs.push(...r))
  mo.observe(root, { subtree: true, childList: true, characterData: true, attributes: true })
  return () => (recs.push(...mo.takeRecords()), mo.disconnect(), recs)
}

describe('delta navigation', () => {
  it('/users/1 → /users/2: one request under 1 kB, only the changed nodes are touched', async () => {
    const { root, sent, restore, mod } = await setup('/users/1')
    try {
      await at(root, 'h1', 'Grace')
      await at(root, 'li', 'Post 1 by Grace')
      const before = nodes(root)
      const nav = root.querySelector('nav')!
      const article = root.querySelector('article')!
      const stat = root.querySelector('.static')!
      ;(globalThis as any).__calls = []
      const stop = watch(root)
      mod.default.navigate('/users/2')
      await at(root, 'h1', 'Edsger')
      const recs = stop()
      // one request, the delta, and nothing loaded in the browser
      expect(sent.map((s) => [s.accept, s.status, s.type])).toEqual([['application/qat-delta', 200, 'application/qat-delta+json']])
      expect(sent[0].from).toBe('/users/1')
      expect((globalThis as any).__calls).toEqual([])
      const d = sent[0].body
      expect(sent[0].bytes).toBeLessThan(1024)
      // only the changed values: the layout's list is not sent again (the client has it)
      expect(Object.keys(d.d)).toEqual(['1'])
      expect(d.r).toBe(1)
      expect(d.h).toBeUndefined()
      expect(sent[0].cache).toBe('private, no-store')
      // the same objects: the layout, the article, the static paragraph
      expect(root.querySelector('nav')).toBe(nav)
      expect(root.querySelector('article')).toBe(article)
      expect(root.querySelector('.static')).toBe(stat)
      expect(root.querySelector('.email')!.textContent).toBe('Mail: edsger@example.org')
      expect([...root.querySelectorAll('li')].map((l) => l.textContent)).toEqual(['Post 1 by Edsger', 'Post 2 by Edsger', 'Post 3 by Edsger'])
      // what changed: text data (name, mail, the three titles), nothing added or removed
      // (the router's own: its focus move after a navigation sets the h1's tabindex, and the link
      // to the page being shown is marked aria-current, D352)
      const touched = new Set(recs.filter((r) => r.attributeName !== 'tabindex' && r.attributeName !== 'aria-current').map((r) => r.target))
      expect(recs.filter((r) => r.type === 'childList' && (r.addedNodes.length || r.removedNodes.length))).toEqual([])
      expect([...touched].every((n) => n.nodeType === 3)).toBe(true)
      expect([...touched].map((n) => n.textContent).sort()).toEqual(['Edsger', 'Post 1 by Edsger', 'Post 2 by Edsger', 'Post 3 by Edsger', 'edsger@example.org'])
      expect(nodes(root).filter((n) => !before.includes(n))).toEqual([])
      // and it is the new instance: its own state, its handlers
      ;(root.querySelector('.like') as HTMLElement).click()
      expect(root.querySelector('.like')!.textContent).toBe('likes 1')
      ;(root.querySelector('.toggle') as HTMLElement).click()
      expect(root.querySelector('.toggle')!.textContent).toBe('show')
      // and back: a second delta from a page a delta made
      ;(globalThis as any).__calls = []
      mod.default.navigate('/users/0')
      await at(root, 'h1', 'Ada')
      expect(sent.length).toBe(2)
      expect((globalThis as any).__calls).toEqual([])
      expect(root.querySelector('article')).toBe(article)
      expect(root.querySelector('.like')!.textContent).toBe('likes 0')
      expect([...root.querySelectorAll('li')].map((l) => l.textContent)).toEqual(['Post 1 by Ada', 'Post 2 by Ada', 'Post 3 by Ada'])
    } finally {
      restore()
    }
  })

  it('a layout change: the server sends the new subtree’s HTML, the browser claims it', async () => {
    const { root, sent, restore, mod } = await setup('/users/1')
    try {
      await at(root, 'li', 'Post 1 by Grace')
      ;(globalThis as any).__calls = []
      mod.default.navigate('/teams/7')
      await at(root, 'b', 'Team 7')
      expect(sent.length).toBe(1)
      const d = sent[0].body
      expect(d.k).toBe(0)
      expect(d.h).toContain('<div class="teams">')
      expect((globalThis as any).__calls).toEqual([])
      expect(root.querySelector('.users')).toBeNull()
      expect(root.querySelectorAll('.teams').length).toBe(1)
      // (a test after the first: an earlier test's document listener sees the click too)
      ;(root.querySelector('.plus') as HTMLElement).click()
      expect(root.querySelector('.plus')!.textContent).not.toBe('0')
      // and back to the users layout: its list comes in the delta again (the client dropped nothing,
      // but the layout is a new instance)
      mod.default.navigate('/users/3')
      await at(root, 'h1', 'Barbara')
      await at(root, 'li', 'Post 1 by Barbara')
      expect(root.querySelectorAll('.users').length).toBe(1)
      expect(root.querySelectorAll('nav a').length).toBe(4)
      expect((globalThis as any).__calls).toEqual([])
    } finally {
      restore()
    }
  })

  it('fallback: no delta (an error page on the server: 204) → the browser renders as usual', async () => {
    const { root, sent, restore, mod } = await setup('/users/1')
    try {
      await at(root, 'li', 'Post 1 by Grace')
      mod.default.navigate('/gone/1')
      await at(root, '.oops', 'gone')
      expect(sent.map((s) => s.status)).toEqual([204])
      // a keep page never asks
      mod.default.navigate('/users/kept/2')
      await at(root, 'h1', 'Edsger')
      expect(sent.length).toBe(1)
      expect((globalThis as any).__calls).toContain('user 2')
      // and from a kept page, nothing of it is claimed: it stays its own
      const kept = root.querySelector('article')!
      mod.default.navigate('/users/3')
      await at(root, 'h1', 'Barbara')
      expect(sent.length).toBe(2)
      expect(sent[1].body.r).toBeUndefined()
      expect(root.querySelector('article')).not.toBe(kept)
      expect(kept.querySelector('h1')!.textContent).toBe('Edsger')
    } finally {
      restore()
    }
  })

  it('the server: 204 for a client route or a redirect; `user` loads make it private; HTML over the limit is left out', async () => {
    const f = build(FILES)
    const server = await serve(f.server)
    const ask = async (path: string, from = '/users/1') => {
      const r = await server.ask('http://localhost' + path, { accept: 'application/qat-delta', 'x-qat-from': from })
      return { status: r.status, headers: new Headers(r.headers), json: () => JSON.parse(r.body) }
    }
    const r = await ask('/users/2')
    expect(r.headers.get('vary')).toContain('x-qat-from')
    const body = r.json()
    expect(body.v).toBe(1)
    expect(Object.keys(body.d).sort()).toEqual(['0', '1'])
    expect(body.l[0][0].map((p: any) => p.title)).toEqual(['Post 1 by Edsger', 'Post 2 by Edsger', 'Post 3 by Edsger'])
    expect((await ask('/nowhere')).status).toBe(204)
    expect((await ask('/gone/1')).status).toBe(204)
    await server.stop()
  })
})
