/**
 * Typed routes (main spec §7). A `routes.js`/`routes.ts` module holds the route table:
 *
 *   export default router({
 *     '/': page('./pages/home.qx'),
 *     '/users': layout('./layouts/users.qx', { '/:id': page('./pages/users/detail.qx', { … }) }),
 *   })
 *
 * `compileRoutes` turns string specifiers (page, layout, `catch:`) into split points
 * (`() => import('./pages/home.qx')`), appends the `to` helpers named after the page files
 * (`to.users.detail({ id })` → '/users/7'), and returns `routes.d.ts`: the helpers' types and the
 * app's hrefs, which narrow `<a href>` so `qatjs check` (and `tsc`) report a link to no route.
 */
import { type Node, type OxcOptions, RAW, oxcParse } from './ast'
import { routesGraph } from './program'

export interface RouteInfo {
  /** full pattern, e.g. '/users/:id' */
  path: string
  /** the page module specifier */
  file: string
  /** the helper's path under `to`, from the file name: ['users', 'detail'] */
  name: string[]
  params: string[]
  /** the layout module specifiers above the page, outermost first (what renders with it) */
  layouts: string[]
  /** `page(p, { budget })`: the route's initial JavaScript limit in bytes (gzip), for `qatjs compress` */
  budget?: number
  /** `page(p, { mode })`, when written as a string (absent: the default, `'client'`) */
  mode?: string
  /** `page(p, { resume: [...] })` is written (prioritized resume) */
  resume?: boolean
  /** `page(p, { speculate: true })` is written (speculative navigation) */
  speculate?: boolean
}

/** the render modes of `page(p, { mode })` (additions §6.2.0); the default is `'client'` */
export const RENDER_MODES = ['client', 'server', 'static', 'island', 'auto'] as const

/**
 * A page's effective mode, as `qatjs compress`, `qatjs check` and the server resolve it: its literal
 * `mode`, else the app's default (`QAT_MODE`, read by the toolchain), else `'client'`.
 */
export const routeMode = (literal: string | null | undefined, fallback?: string | null): string => literal ?? fallback ?? 'client'

/**
 * A page of the table with what the render-mode checks of `qatjs check` need: every page (the
 * catch-all too), where its `mode` is written, and the functions the route itself runs.
 */
export interface RouteSite {
  path: string
  /** the page module specifier */
  file: string
  /** the layouts above the page, outermost first */
  layouts: string[]
  /** the `catch:` pages of the page and of the layouts above it */
  catches: string[]
  /** the `mode` string (null: not given, or not a string literal) */
  mode: string | null
  /** where the `mode` value is written */
  modeAt: { start: number; end: number } | null
  /** behind a `guard()` (10b B5: `mode: 'auto'` keeps it on the client) */
  guarded?: true
  /**
   * the functions the route runs: the page's and its layouts' `load`, and the guards around it —
   * a function's position, or the name of a function declared in the module
   */
  runs: ({ start: number; end: number } | { name: string })[]
  /** where the page's call is written (`page('./x.qx', …)`: the program graph's span) */
  at?: { start: number; end: number }
  /** `page(p, { budget })` in bytes (gzip): the program graph's route `budget` (`qatjs budget`) */
  budget?: number
}

/** a federation remote mounted by the table: `'/pay/**': remote('payments', './routes')` */
export interface RemoteMount {
  path: string
  /** the remote's name and the expose it mounts */
  name: string
  expose: string
  at: { start: number; end: number }
}

/** '30kb', '1.5 kB', '900b', or a number of bytes → bytes (null: not a size) */
export function parseSize(v: unknown): number | null {
  if (typeof v === 'number') return v
  const m = /^\s*([\d.]+)\s*(k|m)?i?b?\s*$/i.exec(String(v))
  return m ? Math.round(Number(m[1]) * (m[2]?.toLowerCase() === 'm' ? 1e6 : m[2] ? 1e3 : 1)) : null
}

export interface RoutesResult {
  code: string
  dts: string
  routes: RouteInfo[]
  /** every page with its mode and the functions it runs */
  sites: RouteSite[]
  /** every specifier the table makes a split point (pages, layouts, `catch:`) */
  lazy: string[]
  /** with `resume`: the module specifier of each numbered loader (`__qat_route(n, …)`) */
  loaders?: string[]
  /** the remotes the table mounts */
  remotes: RemoteMount[]
  /** with `program`: the table's program graph (program.ts) */
  program?: import('./program').FileGraph
}

const ROUTE_FNS = new Set(['page', 'layout', 'guard', 'remote'])

/**
 * `resume` (a build with server-rendered routes, Phase 7): each split point becomes
 * `__qat_route(n, () => import(…))` and each route `load` `__qat_load(n, …)`, numbered in source
 * order, so the server and `@qatjs/resume` agree on which module and data belong to which route.
 *
 * A table with `page(p, { speculate: true })` is built through `@qatjs/router/speculate`:
 * `router(table)` becomes `__qat_speculate(router, table)`, so an app without one never loads it
 * (`speculate: false`: a server build, which never speculates).
 *
 * `base` (`qatjs compress --base`, 7b §9): the app is served below a path. The top-level table's
 * keys, `redirect('/…')` literals and guard redirects of the module, and the `to` helpers get
 * the prefix, so the router matches and links under it with no base code of its own. A string is
 * the prefix ('/shop'); `{ code }` is an expression the browser evaluates (a relative build).
 * The types (routes.d.ts) and `routes` stay unprefixed: they describe the app, not a deployment.
 *
 * `prefix` (a federation remote's own table): the numbers are `'<prefix>:<n>'`. A `remote()` mount
 * gets `__qat_route` as its fourth argument: resume waits for the remote's table too.
 */
export function compileRoutes(
  source: string,
  options: {
    filename?: string
    resume?: boolean
    speculate?: boolean
    base?: string | { code: string }
    prefix?: string
    mode?: string
    program?: boolean
    /** `qatjs dev`: the router is registered with the dev client (`hot.r`), for @qatjs/devtools */
    dev?: boolean
    /**
     * 10b B1, D286 (the server's table): the route-data paths a page or layout (by its spec as written)
     * reads only as an element's innerHTML/textContent — what the server writes there, the browser has.
     * Its load's result keeps them for the render and leaves them out of the seed (not enumerable).
     * A streamed level (`stream: 'deferred'`) keeps all: its data arrives before its DOM
     */
    seedOmit?: (spec: string) => string[] | undefined
    /** 10b B5, D290: each `mode: 'auto'` route's chosen mode, by path (`qatjs compress` chose it) */
    autoModes?: Record<string, string>
    /** a recording build (`qatjs compress --report`, `qatjs repro`): the file's graph path; the router is registered with @qatjs/devtools/hot */
    record?: string
  } = {},
): RoutesResult {
  // (the graph path is a module path on every OS, as compile() keeps it, 14 D)
  if (options.record?.includes('\\')) options = { ...options, record: options.record.replaceAll('\\', '/') }
  const file = options.filename ?? 'routes.js'
  const r = oxcParse(file, source, { lang: /\.ts$/.test(file) ? 'ts' : 'js', experimentalRawTransfer: RAW } as OxcOptions)
  const edits: [number, number, string][] = []
  const routes: RouteInfo[] = []
  const sites: RouteSite[] = []
  const lazySpecs: string[] = []
  // a federation remote's mount: its own table (typed in the remote) lives below the prefix
  const mounts: string[] = []
  const remotes: RemoteMount[] = []
  const lazies: Node[] = []
  const loads: [Node, Node][] = []
  /** (dev and recording builds) each page's and layout's `load`, with its id: the route's pattern, `layout:<prefix>` for a layout */
  const recLoads = new Map<Node, string>()
  /** (resume) each numbered page/layout: where its load wrapper goes, and the page's delta path */
  const levels: { first: Node; load?: Node; opts?: Node; after: Node; to?: string }[] = []
  const at: { router?: Node } = {}
  /** the `router(…)` calls, and whether a page asks for speculation */
  const calls: Node[] = []
  let speculated = false
  const lazy = (n: Node | undefined) => {
    if (n?.type === 'Literal' && typeof n.value === 'string') {
      lazies.push(n)
      lazySpecs.push(n.value)
    }
  }
  const base = options.base || undefined
  /** a path of the app as the browser sees it: the prefix + the path (an expression) */
  const prefixed = (path: string) => (typeof base === 'string' ? JSON.stringify(base + path) : `(__qat_base + ${JSON.stringify(path)})`)
  /** a string literal that is a path of the app (`'/cart'`) */
  const appPath = (n: Node | undefined) => n?.type === 'Literal' && typeof n.value === 'string' && n.value.startsWith('/') && !n.value.startsWith('//')
  const join = (a: string, b: string) => (b === '*' ? b : (a + b).replace(/\/+/g, '/').replace(/(.)\/$/, '$1'))
  /** a module specifier: a string, or `() => import('…')` written by hand */
  const specOf = (n: Node | undefined): string | null => {
    if (n?.type === 'Literal' && typeof n.value === 'string') return n.value
    let b = n?.type === 'ArrowFunctionExpression' && n.expression ? n.body : null
    while (b?.type === 'ParenthesizedExpression') b = b.expression
    return b?.type === 'ImportExpression' && b.source.type === 'Literal' && typeof b.source.value === 'string' ? b.source.value : null
  }
  const option = (opts: Node | undefined, name: string): Node | undefined =>
    opts?.type === 'ObjectExpression' ? opts.properties.find((p: Node) => p.type === 'Property' && (p.key.name ?? p.key.value) === name)?.value : undefined
  /** a function the route runs: its position, or the name of a function declared in the module */
  const runs = (n: Node | undefined): RouteSite['runs'] =>
    n?.type === 'ArrowFunctionExpression' || n?.type === 'FunctionExpression' ? [{ start: n.start, end: n.end }] : n?.type === 'Identifier' ? [{ name: n.name }] : []

  /** what a page inherits from the layouts and guards above it */
  interface Above {
    /** (RouteInfo: string layouts only, as before) */
    layouts: string[]
    sites: Pick<RouteSite, 'layouts' | 'catches' | 'runs' | 'guarded'>
  }
  const table = (obj: Node, prefix: string, above: Above = { layouts: [], sites: { layouts: [], catches: [], runs: [] } }, top = false) => {
    for (const prop of obj.properties as Node[]) {
      if (prop.type !== 'Property') continue
      const key = prop.key.type === 'Literal' ? String(prop.key.value) : prop.key.name
      // (the top-level table's keys get the base: every route below them follows)
      if (top && base && !prop.computed && key !== '*') edits.push([prop.key.start, prop.key.end, typeof base === 'string' ? JSON.stringify(base + key) : `[${prefixed(key)}]`])
      def(prop.value, join(prefix, key), above)
    }
  }
  const def = (call: Node, path: string, above: Above): void => {
    if (call?.type !== 'CallExpression' || call.callee.type !== 'Identifier' || !ROUTE_FNS.has(call.callee.name)) return
    const [first, second, third] = call.arguments as Node[]
    const fn = call.callee.name
    if (fn === 'guard' && base) {
      // its redirect (default '/') is a path of the app
      const to = option(third, 'redirect')
      if (appPath(to)) edits.push([to!.start, to!.end, prefixed(String(to!.value))])
      else if (!to && third?.type === 'ObjectExpression') edits.push([third.start + 1, third.start + 1, ` redirect: ${prefixed('/')},`])
      else if (!third && second) edits.push([second.end, second.end, `, { redirect: ${prefixed('/')} }`])
    }
    if (fn === 'guard') return def(second, path, { ...above, sites: { ...above.sites, runs: [...above.sites.runs, ...runs(first)], guarded: true } })
    if (fn === 'remote') {
      // (resume: the remote's table is a module the first pass waits for, like a page's)
      if (options.resume) edits.push([call.end - 1, call.end - 1, ', undefined'.repeat(Math.max(0, 3 - call.arguments.length)) + ', __qat_route'])
      if (first?.type === 'Literal' && second?.type === 'Literal') remotes.push({ path, name: String(first.value), expose: String(second.value), at: { start: call.start, end: call.end } })
      return void mounts.push(path.replace(/\/\*\*$/, '') || '/')
    }
    lazy(first)
    const opts = fn === 'layout' ? third : second
    if (opts?.type === 'ObjectExpression') for (const p of opts.properties) if (p.type === 'Property' && (p.key.name ?? p.key.value) === 'catch') lazy(p.value)
    const spec = specOf(first)
    const caught = specOf(option(opts, 'catch'))
    const catches = caught !== null ? [...above.sites.catches, caught] : above.sites.catches
    const ran = [...above.sites.runs, ...runs(option(opts, 'load'))]
    const load = option(opts, 'load')
    if (load && first?.type === 'Literal') loads.push([first, load])
    if (load && (fn === 'page' || fn === 'layout')) recLoads.set(load, fn === 'layout' ? `layout:${path}` : path)
    // (resume) a page that may navigate by delta: rendered on the server, not kept, not speculated,
    // in the app's own table (a federation remote's paths are relative to the shell's mount)
    if (first?.type === 'Literal' && (fn === 'page' || fn === 'layout')) {
      const m = option(opts, 'mode')
      const mode = m?.type === 'Literal' ? (m.value === 'auto' && options.autoModes ? (options.autoModes[path] ?? 'client') : m.value) : options.mode
      const off = (k: string) => {
        const v = option(opts, k)
        return v !== undefined && !(v.type === 'Literal' && v.value === false)
      }
      const to = fn !== 'page' ? undefined : !options.prefix && mode !== 'client' && mode !== undefined && path !== '*' && !path.includes('*') && !off('keep') && !off('speculate') ? path : ''
      levels.push({ first, load, opts, after: fn === 'layout' ? second : first, to })
    }
    if (fn === 'layout' && second?.type === 'ObjectExpression')
      return table(second, path, {
        layouts: first?.type === 'Literal' ? [...above.layouts, String(first.value)] : above.layouts,
        sites: { layouts: spec !== null ? [...above.sites.layouts, spec] : above.sites.layouts, catches, runs: ran, ...(above.sites.guarded ? { guarded: true as const } : {}) },
      })
    if (fn !== 'page') return
    const specOpt = option(opts, 'speculate')
    if (specOpt?.type === 'Literal' && specOpt.value === true) speculated = true
    const modeNode = option(opts, 'mode')
    let mode = modeNode?.type === 'Literal' && typeof modeNode.value === 'string' ? modeNode.value : null
    // (10b B5, D290: `mode: 'auto'`, the mode the build chose for the route — written in its place)
    if (mode === 'auto' && options.autoModes) {
      mode = options.autoModes[path] ?? 'client'
      edits.push([modeNode!.start, modeNode!.end, JSON.stringify(mode)])
    }
    const budgetNode = option(opts, 'budget')
    const budget = budgetNode?.type === 'Literal' ? parseSize(budgetNode.value) : null
    if (spec !== null) sites.push({ path, file: spec, layouts: above.sites.layouts, catches, mode, modeAt: mode !== null ? { start: modeNode!.start, end: modeNode!.end } : null, runs: ran, at: { start: call.start, end: call.end }, ...(budget !== null ? { budget } : {}), ...(above.sites.guarded ? { guarded: true as const } : {}) })
    const layouts = above.layouts
    if (first?.type === 'Literal' && path !== '*') {
      const name = String(first.value)
        .replace(/^.*?pages\//, '')
        .replace(/\.(qx|[jt]sx?)$/, '')
        .split('/')
        .map((s) => s.replace(/[^\w$]+(\w)/g, (_, c) => c.toUpperCase()).replace(/^(\d)/, '_$1'))
      routes.push({ path, file: String(first.value), name, params: [...path.matchAll(/:(\w+)/g)].map((m) => m[1]), layouts, ...(budget !== null ? { budget } : {}), ...(mode !== null ? { mode } : {}), ...(option(opts, 'resume') ? { resume: true } : {}), ...(specOpt?.type === 'Literal' && specOpt.value === true ? { speculate: true } : {}) })
    }
  }

  const walk = (n: any) => {
    if (!n || typeof n !== 'object') return
    if (Array.isArray(n)) return n.forEach(walk)
    if (n.type === 'CallExpression' && n.callee.type === 'Identifier' && n.callee.name === 'router' && n.arguments[0]?.type === 'ObjectExpression') return (at.router = n), calls.push(n), table(n.arguments[0], '', undefined, true)
    // a table on its own (a lazy child table, a federation remote's routes): `export default { … }`
    if (n.type === 'ExportDefaultDeclaration' && n.declaration.type === 'ObjectExpression') return table(n.declaration, '')
    for (const k in n) if (k !== 'parent' && typeof n[k] === 'object') walk(n[k])
  }
  walk(r.program)
  // `throw redirect('/products')` anywhere in the module: a path of the app
  if (base) {
    const redirects = (n: any): void => {
      if (!n || typeof n !== 'object') return
      if (Array.isArray(n)) return n.forEach(redirects)
      if (n.type === 'CallExpression' && n.callee.type === 'Identifier' && n.callee.name === 'redirect' && appPath(n.arguments[0])) edits.push([n.arguments[0].start, n.arguments[0].end, prefixed(String(n.arguments[0].value))])
      for (const k in n) if (k !== 'parent' && typeof n[k] === 'object') redirects(n[k])
    }
    redirects(r.program)
  }

  lazies.sort((a, b) => a.start - b.start)
  // (a federation remote's table: its numbers carry its name, `'payments:0'`, so they never meet the
  // shell's on one page)
  const num = new Map(lazies.map((n, i) => [n, options.prefix ? JSON.stringify(`${options.prefix}:${i}`) : String(i)]))
  for (const n of lazies) {
    const imp = `() => import(${source.slice(n.start, n.end)})`
    edits.push([n.start, n.end, options.resume ? `__qat_route(${num.get(n)}, ${imp})` : imp])
  }
  if (speculated && options.speculate !== false)
    for (const c of calls) edits.push([c.callee.start, c.callee.end, '__qat_speculate'], [c.arguments[0].start, c.arguments[0].start, `${source.slice(c.callee.start, c.callee.end)}, `])
  // (resume) every numbered level gets a load wrapper (`__qat_load(n, load, path)`), so that a
  // navigation asks the server for a delta once for the whole chain (@qatjs/resume/delta); the page's
  // `path` says it may (its pattern) or may not ('') navigate by delta
  // dev and recording builds (§6.3): each route's load is named for @qatjs/devtools, `__qat_rec.rl(file, "/products/:id", load)`
  // (snapshot records what it settled with; a restore answers it without a request)
  const rec = options.record ? JSON.stringify(options.record) : options.dev ? 'import.meta.url' : null
  const recOpen = (load: Node) => (rec && at.router && recLoads.has(load) ? `__qat_rec.rl(${rec}, ${JSON.stringify(recLoads.get(load))}, ` : '')
  const recDone = new Set<Node>()
  let hides = false
  if (options.resume)
    for (const l of levels) {
      const n = num.get(l.first)
      const to = l.to === undefined ? '' : `, ${l.to ? JSON.stringify(l.to) : 0}`
      if (l.load) {
        // (both wrappers in one edit at each end: `__qat_load(n, __qat_rec.rl(…, load), to)`)
        const open = recOpen(l.load)
        if (open) recDone.add(l.load)
        const streamed = option(l.opts, 'stream')
        const omit = streamed?.type === 'Literal' && streamed.value === 'deferred' ? undefined : options.seedOmit?.(String(l.first.value))
        if (omit?.length) hides = true
        const [hideOpen, hideClose] = omit?.length ? ['__qat_hide(', `, ${JSON.stringify(omit)})`] : ['', '']
        edits.push([l.load.start, l.load.start, `__qat_load(${n}, ${open}${hideOpen}`])
        edits.push([l.load.end, l.load.end, `${hideClose}${open ? ')' : ''}${to})`])
      } else if (l.opts?.type === 'ObjectExpression') edits.push([l.opts.start + 1, l.opts.start + 1, ` load: __qat_load(${n}, undefined${to}),`])
      else if (!l.opts && l.after) edits.push([l.after.end, l.after.end, `, { load: __qat_load(${n}, undefined${to}) }`])
    }
  if (options.resume && at.router) edits.push([at.router.start, at.router.start, '__qat_app('], [at.router.end, at.router.end, ')'])
  for (const load of recLoads.keys())
    if (!recDone.has(load) && recOpen(load)) edits.push([load.start, load.start, recOpen(load)], [load.end, load.end, ')'])
  // dev and recording builds (§6.3): the router is told to @qatjs/devtools (its route, params, navigations)
  if (rec && at.router) edits.push([at.router.start, at.router.start, `__qat_rec.r(${rec}, `], [at.router.end, at.router.end, ')'])

  let code = source
  // (at one position: closing edits, then replacements, then insertions — which end up first)
  const rank = (e: [number, number, string]) => (e[2].endsWith(')') && !e[2].startsWith('__qat') ? 0 : e[1] > e[0] ? 1 : 2)
  for (const [s, e, t] of edits.sort((a, b) => b[0] - a[0] || rank(a) - rank(b))) code = code.slice(0, s) + t + code.slice(e)
  if (options.resume) code = `import { app as __qat_app, route as __qat_route, routeLoad as __qat_load } from '@qatjs/resume/delta'\n` + code
  // (10b B1: what the seed leaves out — the paths' last keys made not enumerable, so JSON skips them)
  if (hides)
    code =
      `const __qat_hide = (load, paths) => (a) => { const hide = (v) => { for (const p of paths) { const k = p.split('.'); let o = v; for (let i = 0; i < k.length - 1 && o; i++) o = o[k[i]]; try { if (o && typeof o == 'object' && Object.hasOwn(o, k[k.length - 1])) Object.defineProperty(o, k[k.length - 1], { enumerable: false }) } catch {} } return v }; const r = load(a); return r && typeof r.then == 'function' ? r.then(hide) : hide(r) }\n` +
      code
  if (rec && at.router) code = `import { hot as __qat_rec } from '${options.record ? '@qatjs/devtools/hot' : '/@qatjs/hmr.js'}'; ` + code
  if (speculated && options.speculate !== false && calls.length) code = `import { speculate as __qat_speculate } from '@qatjs/router/speculate'\n` + code
  // (on the first line: the module's lines stay where they were)
  if (base && typeof base !== 'string') code = `const __qat_base = ${base.code}; ` + code

  // to.* helpers: a tree of functions building paths
  const tree: any = {}
  for (const rt of routes) {
    let o = tree
    rt.name.slice(0, -1).forEach((k) => (o = o[k] ??= {}))
    o[rt.name[rt.name.length - 1]] ??= rt // a page file used by two routes is named after the first
  }
  const pathExpr = (rt: RouteInfo) =>
    '`' + (typeof base === 'string' ? base.replace(/[`$\\]/g, '\\$&') : base ? '${__qat_base}' : '') + rt.path.replace(/\/\*\*$/, '').replace(/[`$\\]/g, '\\$&').replace(/:(\w+)/g, (_, k) => '${encodeURIComponent(p.' + k + ')}') + '`'
  const js = (o: any, depth: number): string => {
    const pad = '  '.repeat(depth)
    return '{\n' + Object.entries(o).map(([k, v]: [string, any]) => `${pad}  ${JSON.stringify(k)}: ${'path' in v ? `(${v.params.length ? 'p' : ''}) => ${pathExpr(v)}` : js(v, depth + 1)},\n`).join('') + pad + '}'
  }
  const typeOf = (rt: RouteInfo) => '`' + rt.path.replace(/\/\*\*$/, '/${string}').replace(/:(\w+)/g, '${string}') + '`'
  const ts = (o: any, depth: number): string => {
    const pad = '  '.repeat(depth)
    return '{\n' + Object.entries(o).map(([k, v]: [string, any]) => `${pad}  ${JSON.stringify(k)}: ${'path' in v ? `(${v.params.length ? `p: { ${v.params.map((x: string) => `${x}: string | number`).join('; ')} }` : ''}) => ${typeOf(v)}` : ts(v, depth + 1)}\n`).join('') + pad + '}'
  }
  code += `\n/** typed links, generated from the route table (\`to.users.detail({ id })\`) */\nexport const to = ${js(tree, 0)}\n`
  const remoteHrefs = mounts.flatMap((m) => ['`' + m + '`', '`' + m.replace(/\/$/, '') + '/${string}`'])
  const hrefs = [...new Set([...routes.map(typeOf), ...remoteHrefs])].join(' | ') || 'never'
  const dts = `// Generated by @qatjs/compiler from ${file.replace(/^.*\//, '')}: do not edit.
declare const routes: import('@qatjs/router').Router
export default routes
/** the table's paths (a link may add a query or a fragment: \`/long#part\`) */
type RoutePath = ${hrefs}
/** typed links: \`to.users.detail({ id })\` */
export declare const to: ${ts(tree, 0)}
declare global {
  /** the app's internal links: \`<a href>\` takes one of these (or an external / hash / query URL) */
  interface QatRoutes {
    href: RoutePath | \`\${RoutePath}/\` | \`\${RoutePath}?\${string}\` | \`\${RoutePath}#\${string}\`
  }
}
`
  const out: RoutesResult = { code, dts, routes, sites, lazy: lazySpecs, remotes, ...(options.resume ? { loaders: lazies.map((n) => String(n.value)) } : {}) }
  if (options.program) out.program = routesGraph(source, out, r.program as unknown as Node)
  return out
}
