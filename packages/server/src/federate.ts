// SPDX-License-Identifier: MIT
/**
 * `@qatjs/server/federate` — federation in server rendering (additions §6.2.0). A server build
 * resolves `@qatjs/federate` here: the shell's route table is the same, and `remote(name, path,
 * { ssr })` decides how the shell's server renders the remote's routes.
 *
 * - **`ssr: 'import'`** (same process): the remote's qat.json names a server entry
 *   (`exposes['./routes'].server`), an ES module whose `qat`/`@qatjs/*` imports are bare. The shell's
 *   server fetches it, binds those imports to its own instances (one runtime, one pass) and renders
 *   the remote's routes in its own pass, as if they were its own.
 * - **`ssr: 'fragment'`** (ESI-style): the shell's pass writes `<!--qat:remote:<name>-->` where
 *   the remote's routes go and asks the remote's own server for that HTML
 *   (`exposes['./routes'].fragment`, answered by `fragmentHandler()`), with a timeout. On time, the
 *   marker is replaced by the fragment and the fragment's state joins the page's. Late or failed,
 *   the marker stays and the browser renders the remote (the client path).
 * - **No `ssr`:** the remote's routes are `'client'` routes; the shell's server sends the shell.
 *
 * Either way the browser resumes: the remote's route numbers carry its name (`'payments:0'`, from
 * its own build), so its modules and route data sit in the page's state next to the shell's; its
 * component loads are positions in the one pass, and positions the browser will count differently
 * (a remote it renders itself) are shifted or left to it.
 */
import * as qat from '@qatjs/core'
import { inject, insert, provide, template } from '@qatjs/core'
import * as deep from '@qatjs/core/deep'
import * as load from '@qatjs/load'
import * as routerServer from '@qatjs/router/server'
import { type Resolution, type Table, layout, page, resolve, router } from '@qatjs/router/server'
import { type Context, context, current, ext } from './context'
import { COMMENT, ELEMENT, SNode, serialize } from './dom'
import { pass, renderApp, stateOf } from './render'
import * as resume from './resume'
import * as head from './head'
import * as element from './element'
import * as stubs from './stubs'

/** what the shell gives its remotes (as `@qatjs/federate`'s: a global symbol) */
export const ShellEnv = Symbol.for('qat.shell-env')
export type ShellEnvValues = Readonly<Record<string, string | boolean | undefined>>

/** how the shell's server renders a remote's routes (the browser ignores it) */
export interface RemoteOptions {
  ssr?: 'import' | 'fragment'
  /** the longest the shell's server waits for the remote (ms, default 1000) */
  timeout?: number
}

export interface FederationConfig {
  /** remote name → the URL of its qat.json (the shell's qat.federate.js `remotes`) */
  remotes: Record<string, string>
  /** what the remotes read with `inject(ShellEnv)` (the names the shell's `env` lists) */
  env?: Record<string, unknown>
  /** how long a remote's qat.json is kept before it is fetched again (ms, default 60 s) */
  ttl?: number
}

let cfg: FederationConfig = { remotes: {} }
/** the shell's remotes (a server build calls it from the shell's qat.federate.js) */
export function configure(c: FederationConfig) {
  cfg = { ...cfg, ...c }
  manifests.clear()
}

// ---------------------------------------------------------------- the shared modules

/**
 * The modules a remote's server entry may import by bare name, as this server's own instances:
 * its components then run on this runtime, in this pass. A server build adds the shell's other
 * `@qatjs/*` packages with `share()`.
 */
const SHARED: Record<string, object> = {
  '@qatjs/core': qat,
  '@qatjs/core/deep': deep,
  '@qatjs/load': load,
  '@qatjs/router': routerServer,
  '@qatjs/resume': resume,
  '@qatjs/resume/later': resume,
  '@qatjs/resume/delta': resume,
  '@qatjs/resume/element': stubs,
  '@qatjs/head': head,
  '@qatjs/core/element': element,
  '@qatjs/core/style': stubs,
  '@qatjs/core/portal': stubs,
}
const KEY = Symbol.for('qat.server-shared')
const ID = Math.random().toString(36).slice(2)
;(globalThis as any)[KEY] = SHARED
/** share `ns` under `spec` with remotes' server entries */
export const share = (spec: string, ns: object) => void (SHARED[spec] = ns)

/** a module re-exporting this server's instance of `spec` */
function bound(spec: string) {
  const ns = SHARED[spec]
  if (!ns) throw new Error(`qat federation: a remote's server entry imports ${spec}, which this server does not share (share('${spec}', …) in the server entry)`)
  const names = Object.keys(ns).filter((k) => k !== 'default' && /^[A-Za-z_$][\w$]*$/.test(k))
  // (a module per registry: one loaded again — tests, a dev server — gets its own)
  return 'data:text/javascript,' + encodeURIComponent(`/*${ID}*/const m=globalThis[Symbol.for('qat.server-shared')][${JSON.stringify(spec)}];export const {${names.join(',')}}=m;`)
}

/**
 * Import a remote's server entry: its bare `qat`/`@qatjs/*` imports bound to this server's
 * instances. (The entry is one file: its pages are inlined, nothing else is fetched.)
 */
export async function importRemote(code: string): Promise<any> {
  const linked = code.replace(/(\bfrom\s*|\bimport\s*\(?\s*)(["'])((?:qat|@qatjs\/[\w-]+)(?:\/[\w./-]+)?)\2/g, (_, kw: string, _q, spec: string) => kw + JSON.stringify(bound(spec)))
  return import(/* @vite-ignore */ 'data:text/javascript,' + encodeURIComponent(linked))
}
SHARED['@qatjs/federate'] = { ShellEnv, remote: (...a: Parameters<typeof remote>) => remote(...a), expose: (...a: Parameters<typeof expose>) => expose(...a) }

// ---------------------------------------------------------------- manifests and server entries

interface Manifest {
  name: string
  exposes: Record<string, string | { file?: string; client?: string; server?: string; fragment?: string; modules?: Record<string, { file: string; imports?: string[]; css?: string[] }> }>
}
const manifests = new Map<string, { at: number; p: Promise<Manifest & { url: string }> }>()
const entries = new Map<string, Promise<any>>()
/** loader number → module, of every remote route this server rendered (their client modules) */
const modules = new Map<string, { file: string; imports?: string[]; css?: string[] }>()

const timed = (ms: number) => AbortSignal.timeout(ms)

function manifest(name: string, timeout: number) {
  const href = cfg.remotes[name]
  if (!href) return Promise.reject(new Error(`qat federation: no remote ${name} (the shell's qat.federate.js remotes)`))
  const hit = manifests.get(name)
  if (hit && Date.now() - hit.at < (cfg.ttl ?? 6e4)) return hit.p
  const p = fetch(href, { signal: timed(timeout) }).then(async (r) => {
    if (!r.ok) throw new Error(`qat federation: ${href}: ${r.status}`)
    return { ...((await r.json()) as Manifest), url: r.url || href }
  })
  manifests.set(name, { at: Date.now(), p })
  p.catch(() => manifests.delete(name))
  return p
}

const exposeOf = (m: Manifest, path: string) => {
  const e = m.exposes[path]
  if (!e || typeof e === 'string') throw new Error(`qat federation: remote ${m.name} exposes no server entry for ${path} (exposes: { '${path}': { client, server } } in its qat.federate.js)`)
  return e
}

/** the remote's modules by loader number, resolved against its qat.json */
function learn(m: Manifest & { url: string }, e: ReturnType<typeof exposeOf>) {
  const abs = (f: string) => new URL(f, m.url).href
  for (const [n, x] of Object.entries(e.modules ?? {})) modules.set(n, { file: abs(x.file), imports: (x.imports ?? []).map(abs), css: (x.css ?? []).map(abs) })
}

/** the remote's route table, from its server entry (same process) */
async function table(name: string, path: string, timeout: number): Promise<Table> {
  const m = await manifest(name, timeout)
  const e = exposeOf(m, path)
  if (!e.server) throw new Error(`qat federation: remote ${name} has no server entry for ${path}`)
  const url = new URL(e.server, m.url).href
  let p = entries.get(url)
  if (!p) {
    p = fetch(url, { signal: timed(timeout) })
      .then((r) => {
        if (!r.ok) throw new Error(`qat federation: ${url}: ${r.status}`)
        return r.text()
      })
      .then(importRemote)
    entries.set(url, p)
    p.catch(() => entries.delete(url))
  }
  learn(m, e)
  return (await p).default
}

ext.module = (n) => (typeof n === 'string' ? modules.get(n) : undefined)

// ---------------------------------------------------------------- remote() on the server

const OUTLET = Symbol.for('qat.outlet')
const T = template('<qat-outlet></qat-outlet>')
/** as `@qatjs/federate`'s outlet: the remote's routes render in it, with what the shell passes */
function Outlet() {
  // (on a remote's own server, rendering a fragment: what the shell sent along)
  provide(ShellEnv, (current() as any)?.shellEnv ?? cfg.env ?? {})
  const el = T()
  insert(el, inject(OUTLET) as any)
  return el
}

/** a remote job of a request: the fragment it waits for */
interface Fragment {
  html: string
  /** how many loads the fragment's pass created (the browser counts them where the marker is) */
  n: number
  l: Record<number, unknown>
  d: Record<string, unknown>
  m: [string, string][]
  css: string[]
}

/** where the remote's routes go: the marker, and (fragment) the request for its HTML */
const Marker = (name: string, path: string, o: RemoteOptions) => () => {
  const ctx = current()!
  const node = new SNode(COMMENT)
  node.data = node._k = `qat:remote:${name}`
  let job: Promise<Fragment | null> | undefined
  if (o.ssr === 'fragment') {
    // (a pass may run twice — critical loads —: one request per page)
    const rest = '/' + (ctx.route?.route.params.rest ?? '') + ctx.url.search
    const key = name + ' ' + path + ' ' + rest
    const asked = ((ctx as any).asked ??= new Map<string, Promise<Fragment | null>>())
    job = asked.get(key) ?? asked.set(key, fragment(name, path, rest, ctx.request, o.timeout ?? 1000)).get(key)
  }
  ctx.remotes!.push({ at: ctx.n, node, job })
  return node
}

async function fragment(name: string, path: string, rest: string, request: Request | undefined, timeout: number): Promise<Fragment | null> {
  const t0 = Date.now()
  try {
    const m = await manifest(name, timeout)
    const e = exposeOf(m, path)
    if (!e.fragment) throw new Error(`qat federation: remote ${name} has no fragment endpoint for ${path}`)
    const url = new URL(e.fragment, m.url)
    url.searchParams.set('expose', path)
    url.searchParams.set('path', rest)
    const headers: Record<string, string> = { accept: 'application/json', 'qat-shell-env': JSON.stringify(cfg.env ?? {}) }
    const lang = request?.headers.get('accept-language')
    if (lang) headers['accept-language'] = lang
    const r = await fetch(url, { headers, signal: timed(Math.max(1, timeout - (Date.now() - t0))) })
    if (!r.ok) throw new Error(`qat federation: ${url}: ${r.status}`)
    const f = await r.json()
    const abs = (x: string) => new URL(x, m.url).href
    return { html: f.html, n: f.n, l: f.l, d: f.d, m: f.m.map(([k, v]: [string, string]) => [k, abs(v)]), css: (f.css ?? []).map(abs) }
  } catch (x) {
    console.error(`qat federation: remote ${name} rendered in the browser (${(x as Error)?.name === 'TimeoutError' ? `no answer within ${timeout} ms` : (x as Error)?.message})`)
    return null
  }
}

/**
 * Once the pass is over: each fragment that came in time replaces its marker and brings its state;
 * load positions after a remote are shifted by its loads (or, when the browser renders it, left
 * to the browser, which will count them differently).
 */
ext.remotes = async (ctx) => {
  const list = (ctx.remotes ?? []).slice().sort((a, b) => a.at - b.at)
  if (!list.length) return
  const got = await Promise.all(list.map((r) => r.job ?? null))
  const more = { l: {} as Record<number, unknown>, d: {} as Record<string, unknown>, m: [] as [string, string][], css: [] as string[] }
  const steps: [number, number | null][] = []
  let shift = 0
  let lost = Infinity
  list.forEach((r, i) => {
    const f = got[i] as Fragment | null
    if (!f || r.at >= lost) {
      lost = Math.min(lost, r.at)
      return
    }
    r.node._html = f.html
    for (const [id, v] of Object.entries(f.l)) more.l[r.at + shift + Number(id)] = v
    Object.assign(more.d, f.d)
    more.m.push(...f.m)
    more.css.push(...f.css)
    steps.push([r.at, f.n])
    shift += f.n
  })
  const ids = (ctx.ids = (id) => {
    if (id >= lost) return null
    let s = 0
    for (const [at, n] of steps) if (id >= at) s += n!
    return id + s
  })
  // the page's state, its positions moved, and the remotes' own
  ;(ctx as any).fix = (st: Parameters<NonNullable<typeof ext.state>>[1], css: string[]) => {
    const l: Record<number, unknown> = { ...more.l }
    for (const [n, v] of Object.entries(st.l)) {
      const id = ids(+n)
      if (id !== null) l[id] = v
    }
    st.l = l
    st.p = st.p.flatMap((n) => {
      const id = ids(n)
      if (id === null) ctx.loads[n].late = false
      return id === null ? [] : [id]
    })
    Object.assign(st.d, more.d)
    st.m.push(...more.m)
    css.push(...more.css)
  }
}
ext.state = (ctx, st, css) => (ctx as any).fix?.(st, css)

/**
 * A Qat remote's route table below this route's prefix, rendered on the shell's server as
 * `options.ssr` says (see the module's comment).
 * @example '/pay/**': remote('payments', './routes', { ssr: 'import' })
 */
export function remote(name: string, path = './routes', o: RemoteOptions = {}) {
  const stand = () => ({ default: { '/**': page(() => Marker(name, path, o) as any) } as Table, once: o.ssr === 'import' })
  return layout(
    () => Outlet as any,
    async () => {
      if (o.ssr !== 'import') return stand()
      try {
        return { default: await table(name, path, o.timeout ?? 1000) }
      } catch (x) {
        console.error(`qat federation: remote ${name} rendered in the browser (${(x as Error)?.message})`)
        return stand()
      }
    },
    { mode: o.ssr ? 'server' : 'client' },
  )
}

/** an exposed module of a remote: on the server, its server entry */
export const expose = async <T = any>(name: string, path: string): Promise<T> => {
  const m = await manifest(name, 1e4)
  const e = exposeOf(m, path)
  if (!e.server) throw new Error(`qat federation: remote ${name} has no server entry for ${path}`)
  // (within ten seconds, and only what the remote answered with: an error page is not its module)
  const r = await fetch(new URL(e.server, m.url), { signal: timed(1e4) })
  if (!r.ok) throw new Error(`qat federation: remote ${name}'s server entry for ${path}: ${r.status}`)
  return importRemote(await r.text())
}

// ---------------------------------------------------------------- the remote's own server

/** the content of the first `<qat-outlet>` under `n` */
function outletOf(n: SNode): SNode | null {
  for (let c = n.firstChild; c; c = c.nextSibling) {
    if (c.nodeType === ELEMENT && c.localName === 'qat-outlet') return c
    const x = outletOf(c)
    if (x) return x
  }
  return null
}

export interface FragmentOptions {
  /** expose path → its route table (`'./routes'`) */
  routes: Record<string, Table>
  /** loader number → its client module, relative to the remote's qat.json */
  modules?: Record<string, { file: string; imports?: string[]; css?: string[] }>
}

/**
 * A remote's fragment endpoint, `GET /__qat/fragment?expose=./routes&path=/7`: its routes rendered
 * as they will be in the shell's outlet, every load settled, and their state:
 * `{ $schema, version: 1, html, n, l, d, m, css }`. Null for any other request.
 */
/** the fragment's `$schema` (@qatjs/schemas `fragment` v1; written as `stamp()` would, without importing the schemas into the server) */
const FRAGMENT = 'https://qat.dev/schema/fragment/v1.json'

export function fragmentHandler(o: FragmentOptions) {
  const routers = new Map<string, any>()
  return async (request: Request): Promise<Response | null> => {
    const url = new URL(request.url)
    if (url.pathname !== '/__qat/fragment') return null
    const key = url.searchParams.get('expose') ?? './routes'
    if (!o.routes[key]) return new Response('no such expose', { status: 404 })
    const target = new URL(url.searchParams.get('path') ?? '/', url)
    let env: Record<string, unknown> = {}
    try {
      env = JSON.parse(request.headers.get('qat-shell-env') ?? '{}')
    } catch {
      // (none)
    }
    const app = routers.get(key) ?? routers.set(key, router({ '/': layout(() => Outlet as any, o.routes[key]) })).get(key)
    const res: Resolution = await resolve(app, target, request.signal, false, request)
    if (res.location) return Response.json({ $schema: FRAGMENT, version: 1, redirect: res.location }, { status: 409 })
    const ctx: Context = context(target, request)
    ;(ctx as any).shellEnv = env
    ctx.route = res
    ctx.mode = 'server'
    let el = await renderApp(ctx, app)
    // every load settled (the shell's page goes out with them), also those another's data reveals
    await Promise.allSettled(res.data)
    for (let i = 0; i < 4; i++) {
      const open = ctx.loads.filter((r) => r.p && !r.done)
      if (!open.length) break
      await Promise.allSettled(open.map((r) => r.p))
      ctx.dispose?.()
      el = pass(ctx, app)
    }
    const outlet = outletOf(el)
    let html = ''
    for (let c = outlet?.firstChild ?? null; c; c = c.nextSibling) html += serialize(c)
    const mods: [string, string][] = []
    const css: string[] = []
    for (const L of res.levels) {
      const m = typeof L.n === 'string' ? o.modules?.[L.n] : undefined
      if (m) mods.push([L.n as string, m.file]), css.push(...(m.css ?? []))
    }
    const st = stateOf(ctx, mods, res)
    ctx.dispose?.()
    return Response.json({ $schema: FRAGMENT, version: 1, html, n: ctx.n, l: st.l, d: st.d, m: st.m, css }, { headers: { 'cache-control': 'no-store' } })
  }
}
