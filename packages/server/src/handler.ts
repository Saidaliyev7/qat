// SPDX-License-Identifier: MIT
/**
 * The adapter interface (DESIGN.md §6): `createHandler(options)` is `(request: Request) =>
 * Promise<Response>` — static files first, then the route: a redirect, the client shell for a
 * `'client'` route, or the page rendered and streamed. Node, edge and static adapters wrap it.
 */
import { component } from '@qatjs/core'
import { type Router, missing, modeOf, pageOf, peek, resolve } from '@qatjs/router/server'
import { type Context, context, ext } from './context'
import { type PageParts, dataChunk, page, skewed } from './document'
import { headHTML, winners } from './head'
import { appHTML, errorOf, json, markRanges, pass, renderApp, sendable, settledOf, stateOf } from './render'
import { restore } from './cache'

export type Mode = 'client' | 'server' | 'static' | 'island'
export type Handler = (request: Request) => Promise<Response>

export interface HandlerOptions {
  /** the app: the router (routes.js's default export) or a component */
  app: Router | ((props: any) => unknown)
  /** the client build's index.html */
  template: string
  /** the container's id (default 'app') */
  root?: string
  /** a route's mode when its `page()` sets none (default 'client'; `QAT_MODE` in tests) */
  mode?: Mode
  /** loader number → the module's URL, and its stylesheets (from `qatjs compress`) */
  modules?: Record<number, { file: string; imports?: string[]; css?: string[] }>
  /** static files (the client build): served before routes */
  assets?: (request: Request) => Promise<Response | null>
  /** 'static' load values written at build (dist/server/cache.json) */
  cache?: Record<string, { data: unknown; time: number }>
  /** prerendered pages of 'static' routes, by path */
  pages?: Record<string, string>
  /**
   * render for a file, not a request (`qatjs compress --static`): every non-client route is rendered
   * complete, as a `'static'` one is (all loads settled; `cache: 'user'` ones left to the browser)
   */
  prerender?: boolean
  /** the longest the stream stays open for pending loads (ms; default 10 s) */
  timeout?: number
  /**
   * `<link rel=modulepreload>` for the route's modules (default true). A federated shell turns it
   * off: its modules import bare names its import map, injected by the boot, resolves later.
   */
  preload?: boolean
  /**
   * the build this server's code is of (`qatjs compress` writes it into its server entry: the id
   * of the client build made with it, the one its index.html names in `<meta name="qat-version">`).
   * When the `template` names another build — the server of one deploy beside the files of
   * another — no route is rendered here: every route is answered with the shell, as a `'client'`
   * route is, and the browser renders it (its loads fetch their own data). Without it, or with a
   * template that names no build, nothing is compared.
   */
  build?: string
}

const isRouter = (a: any): a is Router & { _t?: unknown } => typeof a === 'function' && 'pending' in a && 'navigate' in a
const html = (body: BodyInit, status = 200, headers: Record<string, string> = {}) => new Response(body, { status, headers: { 'content-type': 'text/html; charset=utf-8', ...headers } })

export function createHandler(o: HandlerOptions): Handler {
  if (o.cache) restore(o.cache)
  const root = o.root ?? 'app'
  const done = new Map<string, string>(Object.entries(o.pages ?? {}))
  // (the server of one build, the template of another: said once, where the one who deploys reads it)
  const skew = skewed(o)
  if (skew) console.warn(`@qatjs/server: this server is of build ${o.build} and its template (index.html) of build ${skew}: every page is rendered in the browser until the two are deployed together`)
  return (request) =>
    serve(request).catch((e) => {
      // (what no {try} and no route catch page handled)
      console.error(e)
      return html('<!doctype html><title>500</title><h1>Internal Server Error</h1>', 500)
    })
  async function serve(request: Request): Promise<Response> {
    const asset = await o.assets?.(request)
    if (asset) return asset
    // (a page is read, and its own form posted: any other method is not the page's. Each was
    // answered with the page, 200 — to a client that had asked to delete something, D358)
    if (!/^(GET|HEAD|POST|OPTIONS)$/.test(request.method)) return new Response(null, { status: 405, headers: { allow: 'GET, HEAD, POST' } })
    const url = new URL(request.url)
    // (another build's template: its JavaScript would resume this build's markup and take this
    // build's load values by position — nothing is rendered here, a prerendered page is not sent)
    if (skew) return html(o.template, isRouter(o.app) && missing(o.app, url) ? 404 : 200)
    // a 'client' route: the shell, and nothing of it runs here
    // (a path that is no route's is a 404 here too: the browser's router shows its `*` page)
    if (isRouter(o.app) && (peek(o.app, url)?.mode ?? o.mode ?? 'client') === 'client') return html(o.template, missing(o.app, url) ? 404 : 200)
    const res = isRouter(o.app) ? await resolve(o.app, url, request.signal, false, request) : null
    if (res?.location) return new Response(null, { status: 302, headers: { location: res.location } })
    // (a page's own mode, else the nearest layout's: a federation remote mounted with `ssr`)
    // (never 'auto' here: `qatjs compress` wrote the route's chosen mode in its place, D290)
    const mode: Mode = (res && (modeOf(res) as Mode | undefined)) ?? o.mode ?? (res ? 'client' : 'server')
    if (mode === 'client') return html(o.template)
    // a form posted without JavaScript (@qatjs/server/form): validated, handled, redirected or re-rendered
    if (request.method === 'POST' && ext.post)
      return ext.post(
        request,
        url,
        async (sub) => {
          const r = await renderPage(o, request, url, res, mode, root, sub)
          return html(r.stream, sub ? 422 : r.status)
        },
        (ctx) => ((ctx.route = res), (ctx.mode = mode), renderApp(ctx, viewOf(o.app))),
      )
    if (mode === 'static' && done.has(url.pathname)) return html(done.get(url.pathname)!, res?.status)
    const r = await renderPage(o, request, url, res, mode, root)
    if (mode !== 'static' && !o.prerender) return html(r.stream, r.status)
    const text = await new Response(r.stream).text()
    // (kept up to a number of pages: a route with params has as many paths as are asked for)
    r.status === 200 && done.size < 1e4 && done.set(url.pathname, text)
    return html(text, r.status)
  }
}

/** render one request: the page as a stream (the first chunk at once, then each pending load) */
const viewOf = (app: HandlerOptions['app']) => (isRouter(app) ? (app as unknown as () => any) : () => component(app as any, {}))

export async function renderPage(o: HandlerOptions, request: Request | undefined, url: URL, res: Awaited<ReturnType<typeof resolve>> | null, mode: Mode, root = 'app', sub?: Context['sub']) {
  const ctx = context(url, request)
  ctx.route = res
  ctx.mode = o.prerender ? 'static' : mode
  ctx.sub = sub
  const view = viewOf(o.app)
  let el = await renderApp(ctx, view)
  // static: every load settled first (the page is complete once and for all; a load revealed by
  // another's data is waited for in the next pass)
  for (let i = 0; (mode === 'static' || o.prerender) && i < 4; i++) {
    const open = ctx.loads.filter((r) => r.p && !r.done)
    if (!open.length) break
    await Promise.allSettled(open.map((r) => r.p))
    ctx.dispose?.()
    el = pass(ctx, view)
  }
  const opts = res ? pageOf(res) : undefined
  if (opts?.resume?.length || mode === 'island') markRanges(ctx, el, { resume: opts?.resume, island: mode === 'island' })
  ext.done?.(ctx)
  // (federation: the remotes' fragments, or their positions left to the browser)
  await ext.remotes?.(ctx)
  const modules: [number | string, string][] = []
  const css: string[] = []
  const preload = new Set<string>()
  for (const L of res?.levels ?? []) {
    // (a federation remote's route: its module from its qat.json)
    const m = L.n !== undefined && ((o.modules as any)?.[L.n] ?? ext.module?.(L.n))
    if (!m) continue
    modules.push([L.n!, m.file])
    css.push(...(m.css ?? []))
    if (o.preload !== false) for (const f of [m.file, ...(m.imports ?? [])]) preload.add(f)
  }
  const state = stateOf(ctx, modules, res)
  // (federation: the remotes' state joins the page's, their stylesheets its <head>)
  ext.state?.(ctx, state, css)
  const parts: PageParts = {
    app: appHTML(el),
    root,
    head: headHTML(winners(ctx.head)),
    css,
    preload: [...preload],
    state: json({ r: root, ...state }),
    extra: [...ctx.css].map(([id, t]) => `<style data-qat-css="${id}">${t}</style>`).join(''),
  }
  ctx.dispose?.()
  const [first, last] = page(o.template, parts)
  const enc = new TextEncoder()
  const late = ctx.loads.map((r, n) => [r, ctx.ids ? ctx.ids(n) : n] as const).filter(([r, id]) => r.late && id !== null)
  const deferred = (res?.info ?? []).map((d, i) => [d, i] as const).filter(([d, i]) => d.n !== undefined && d.load && (d.defer || !res!.settled[i]))
  const stream = new ReadableStream<Uint8Array>({
    start(c) {
      c.enqueue(enc.encode(first))
      let open = late.length + deferred.length
      let closed = false
      const close = () => {
        if (closed) return
        closed = true
        clearTimeout(timer)
        c.enqueue(enc.encode(last))
        c.close()
      }
      const timer = setTimeout(close, o.timeout ?? 1e4)
      const sent = () => --open || close()
      if (!open) return close()
      // each settles into a data chunk, in completion order
      // (a value that cannot be sent — it holds itself — goes as its error: the stream still ends)
      const chunkOf = (v: unknown[], what: string) => json(v.length > 1 || sendable(v[0], what) ? v : [null, errorOf(Error('a value that cannot be sent to the browser'))])
      for (const [r, id] of late) r.p!.then(() => 0, () => 0).then(() => closed || (c.enqueue(enc.encode(dataChunk(id!, chunkOf(settledOf(r), `the value of load #${id}`)))), sent()))
      for (const [d, i] of deferred)
        res!.data[i]!.then(
          (v) => [v],
          (x) => [null, errorOf(x)],
        ).then((v) => closed || (c.enqueue(enc.encode(dataChunk('r' + d.n, chunkOf(v, `the data of route level ${d.n}`)))), sent()))
    },
  })
  return { stream, status: res?.status ?? 200, ctx }
}
