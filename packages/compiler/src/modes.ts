/**
 * Render modes in `qatjs check` (additions §6.2.0, §4.2): the server/client boundary as compile
 * errors. A route's mode is its effective one (routeMode: the literal `page(p, { mode })`, else the
 * default `QAT_MODE` gives, else client — as `qatjs compress` builds it), the files it renders are
 * what the route reaches over imports (the reachability of `qatjs check --unused`), and each file's
 * facts come from boundary.ts. No directive: the route mode and the compiler decide.
 *
 * - QX-ROUTE-MODE: a `mode` that is not client, server, static or island;
 * - QX-SERVER-DOM: a browser API in code that runs on the server (boundary.ts says what does);
 * - QX-SERVER-INTERACTIVE (a warning): a server/static route resumes every component in the browser;
 *   when it reaches pure ones (no state, handlers, effects, loads, context or children), `'island'`
 *   would not run them — reported at the route's mode, with `'island'` as the fix-it. A route whose
 *   components are all interactive gets nothing;
 * - QX-SYNC-STATIC: @qatjs/core/sync imported by code a static route reaches (12 B1: a shared document
 *   changes after the build; a server route is seeded from the relay instead);
 * - QX-SERVER-GLOBAL: a module-scope `store()`/`signal`/`state` read by code a server-rendered
 *   route runs on the server (a read in a handler or `mount` happens in one user's browser);
 * - QX-VAULT-IN-SERVER-RENDER: a vault store (`persist: 'vault'`, Phase 13.2) read by code a
 *   server-rendered route runs on the server, outside a test on `vault.status`: the server has no key
 *   (it renders the skeleton), the browser decrypts;
 * - QX-CACHE-LEAK: a `cache: 'user'` load whose data flows (reactive graph: derived values, loads,
 *   props) into a load cached for everyone (`'static'` or a duration);
 * - QX-RESUME-STRUCTURE (a warning): a `cache: 'user'` value the server does not render (a static
 *   route; `then: 'user'` anywhere) decides an `{if}`/`{switch}`: that branch is built in the browser;
 * - QX-SEO-CLIENT-ONLY (a warning): content a crawler without JavaScript does not get — a
 *   `cache: 'user'` load shown on a static route, a deferred load that fills the route page's
 *   headings, title or meta on a server/island route (fix-it: `stream: 'critical'`), state filled
 *   in `mount`/`effect`/`idle` that decides a block or fills a heading.
 */
import { type BoundaryFacts, type LoadPolicy, moduleCandidates, moduleFacts } from './boundary'
import type { ComponentMeta } from './context'
import { type Diagnostic, type FixSpec, type Phrase, diag, ignoredAt, phrase } from './diagnostics'
import type { ComponentGraph } from './graph'
import { RENDER_MODES, type RouteSite, compileRoutes, routeMode } from './routes'

/** what a crawler reads first: a page's headings, its title and meta (a deferred load there is reported) */
const HEADLINE = /^<(h[1-6]|title|meta)>$/

/** the modes that render on the server */
export const SERVER_MODES = new Set(['server', 'static', 'island'])

/** a route table module: `routes.js`/`routes.ts` */
export const isRoutesFile = (f: string) => /(^|\/)routes\.[jt]s$/.test(f)

export interface RouteTable {
  file: string
  sites: RouteSite[]
}

/**
 * the route tables among `modules` that name a mode (the rest are all client: nothing to check);
 * every table when the default `mode` (QAT_MODE) is not client
 */
export function routeTables(modules: Record<string, string>, mode?: string | null): RouteTable[] {
  const out: RouteTable[] = []
  for (const [file, src] of Object.entries(modules)) {
    if (!isRoutesFile(file) || (routeMode(null, mode) === 'client' && !/\bmode\s*:/.test(src))) continue
    try {
      out.push({ file, sites: compileRoutes(src, { filename: file }).sites })
    } catch {
      // (a table that does not parse: the dev server and TypeScript report it)
    }
  }
  return out
}

export const hasServerRoutes = (tables: RouteTable[], mode?: string | null) => tables.some((t) => t.sites.some((s) => SERVER_MODES.has(routeMode(s.mode, mode))))

export interface ModesInput {
  /** every module of the app, compiled or not: path → source */
  sources: Record<string, string>
  tables: RouteTable[]
  /** the mode of a page without a literal one (`QAT_MODE`; absent: client) */
  mode?: string | null
  /** compiled files (.qx, .tsx, .jsx): their facts, reactive graphs and components */
  compiled: Map<string, { boundary?: BoundaryFacts; graph?: ComponentGraph[]; components: ComponentMeta[] }>
  lint?: Record<string, 'off' | 'warn' | 'error'>
  /** every route its own diagnostics: a fault in a file several routes reach, once per route (not once) — `mode: 'auto'` asks so */
  perRoute?: boolean
}

const dirname = (f: string) => (f.includes('/') ? f.slice(0, f.lastIndexOf('/')) : '.')
function join(from: string, spec: string): string {
  const out: string[] = []
  for (const p of (dirname(from) + '/' + spec.split('?')[0]).split('/')) {
    if (p === '..') out.pop()
    else if (p !== '.' && p !== '') out.push(p)
  }
  return (from.startsWith('/') ? '/' : '') + out.join('/')
}
/** shared by everyone who requests it: `'static'` or a duration (`'5m'`, `'30s'`, `'1h'`) */
const shared = (cache: string | null) => cache === 'static' || (cache !== null && /^\d+(\.\d+)?\s*(ms|s|m|h|d|w)$/.test(cache))
const PLACE: Record<string, (c: string | null) => string> = {
  module: () => "this module's top-level code (it runs when the module is imported)",
  setup: (c) => `the setup of <${c}>`,
  render: (c) => `the markup of <${c}>`,
  load: () => 'this load function',
  static: () => 'static(…)',
  route: () => "the route's load or guard",
}

export function renderModeDiagnostics(input: ModesInput): Diagnostic[] {
  const { sources, tables, compiled, lint } = input
  const modeOf = (s: RouteSite) => routeMode(s.mode, input.mode)
  const out: Diagnostic[] = []
  const report = (code: string, file: string, start: number, end: number, args: Record<string, string | Phrase>, fixes: FixSpec[] = []) => {
    const level = lint?.[code.replace(/^QX-/, '').toLowerCase()]
    const src = sources[file]
    if (level === 'off' || ignoredAt(src, start, code)) return
    const d = diag(code, src, file, start, end, args, fixes)
    if (level === 'error') d.severity = 'error'
    else if (level === 'warn') d.severity = 'warning'
    out.push(d)
  }

  // ---- the modes themselves
  for (const t of tables)
    for (const s of t.sites)
      if (s.mode !== null && !(RENDER_MODES as readonly string[]).includes(s.mode)) report('QX-ROUTE-MODE', t.file, s.modeAt!.start, s.modeAt!.end, { mode: s.mode })
  if (!hasServerRoutes(tables, input.mode)) return out

  // ---- each file's facts (compiled files carry them; the rest are parsed here, once)
  const runsOf = new Map<string, RouteSite['runs']>(tables.map((t) => [t.file, t.sites.flatMap((s) => s.runs)]))
  const memo = new Map<string, BoundaryFacts | null>()
  const facts = (file: string): BoundaryFacts | null => {
    if (!memo.has(file)) memo.set(file, compiled.get(file)?.boundary ?? (compiled.has(file) || !(file in sources) ? null : moduleFacts(file, sources[file], runsOf.get(file))))
    return memo.get(file)!
  }
  const resolve = (from: string, spec: string): string | null => {
    if (!spec.startsWith('.') && !spec.startsWith('/')) return null
    return moduleCandidates(join(from, spec)).find((c) => c in sources) ?? null
  }
  /** what a route renders with: the table, the page, its layouts and catch pages, and their imports */
  const reach = (table: string, site: RouteSite): Set<string> => {
    const seen = new Set<string>()
    const todo = [table, ...[site.file, ...site.layouts, ...site.catches].map((s) => resolve(table, s)).filter((f): f is string => !!f)]
    while (todo.length) {
      const f = todo.pop()!
      if (seen.has(f)) continue
      seen.add(f)
      for (const e of facts(f)?.edges ?? []) {
        if (e.type) continue
        const t = resolve(f, e.spec)
        if (t && !seen.has(t)) todo.push(t)
      }
    }
    return seen
  }
  const quote = (file: string, at: { start: number }) => (sources[file][at.start] === '"' ? '"' : sources[file][at.start] === '`' ? '`' : "'")

  const servers = tables.flatMap((t) => t.sites.filter((s) => SERVER_MODES.has(modeOf(s))).map((site) => ({ table: t.file, site, files: reach(t.file, site) })))
  const done = new Set<string>()
  let route = ''
  const once = (key: string) => ((key = input.perRoute ? `${key} ${route}` : key), !done.has(key) && !!done.add(key))

  for (const { table, site, files } of servers) {
    route = `${table} ${site.path}`
    const mode = modeOf(site)
    const pure = new Set<string>()
    const runStarts = new Set(site.runs.map((r) => ('start' in r ? r.start : facts(table)?.functions[r.name])).filter((x) => x !== undefined))
    for (const file of files) {
      const f = facts(file)
      if (!f) continue
      // ---- 1. browser APIs in code that runs on the server
      for (const d of f.dom) {
        if (d.place === 'route' && !(file === table && runStarts.has(d.run!))) continue
        if (d.user && mode === 'static') continue // (a user load on a static route runs in the browser)
        if (!once(`dom ${file} ${d.start}`)) continue
        const fixes = d.fix ? [{ message: 'run it after mount, in the browser', edits: [{ start: d.fix.start, end: d.fix.end, text: d.fix.text }] }] : []
        report('QX-SERVER-DOM', file, d.start, d.end, { name: d.name, where: PLACE[d.place](d.component), mode, route: site.path }, fixes)
      }
      // ---- 2. (after the files) pure components a server/static route resumes for nothing
      // (a route's own page, layouts and catch pages always run: the router renders them)
      const levels = new Set([site.file, ...site.layouts, ...site.catches].map((s) => resolve(table, s)))
      const own = levels.has(file) ? new Set(compiled.get(file)?.components.filter((c) => c.exported === 'default').map((c) => componentName(file, c.name))) : null
      if (mode !== 'island') for (const c of f.pure ?? []) own?.has(c) || pure.add(`<${c}>`)
      // ---- 3. a shared document on a static route (@qatjs/core/sync, 12 B1, D312)
      for (const [spec, code] of [['@qatjs/core/sync', 'QX-SYNC-STATIC'], ['@qatjs/core/scenario', 'QX-SCENARIO-STATIC']])
        if (mode === 'static' && f.edges.some((e) => !e.type && e.spec === spec) && once(`${spec} ${file}`)) {
          const at = Math.max(0, sources[file].indexOf(spec) - 1)
          report(code, file, at, at + spec.length + 2, { file, route: site.path })
        }
      // ---- 4. module-scope state a server-rendered route reads
      for (const g of f.globals) {
        // (a route function's reads — a guard, a load — are its own route's: D372)
        let reader: string | null = g.read || (file === table && g.runs?.some((r) => runStarts.has(r))) ? file : null
        for (const other of files) {
          if (reader) break
          const of = facts(other)
          for (const e of of?.edges ?? []) {
            if (e.type || resolve(other, e.spec) !== file) continue
            const readHere = (name: string) => of!.reads.includes(name) || (other === table && [...runStarts].some((r) => of!.runReads?.[r]?.includes(name)))
            if (e.names.some((n) => (n.imported === '*' || g.exported.includes(n.imported)) && readHere(n.local))) reader = other
          }
        }
        if (!reader || !once(`global ${file} ${g.start}`)) continue
        // (a vault store: the server, locked, has only its initial state — the browser decrypts it)
        if (g.vault) {
          report('QX-VAULT-IN-SERVER-RENDER', file, g.start, g.end, { name: g.name, mode, route: site.path, reader })
          continue
        }
        const remedy = g.kind === 'store' ? phrase('`store.scoped(…)` and provide()/inject()') : phrase('state inside the component, or a `store.scoped(…)` with provide()/inject()')
        report('QX-SERVER-GLOBAL', file, g.start, g.end, { name: g.name, kind: g.kind === 'store' ? 'store()' : g.kind === 'signal' ? 'signal()' : 'state()', mode, route: site.path, reader, remedy })
      }
    }

    if (pure.size && once(`pure ${table} ${site.path}`)) {
      const names = [...pure].sort()
      // (at the literal mode, with the fix-it; a mode from QAT_MODE: at the page call, no fix-it)
      const at = site.modeAt ?? site.at ?? { start: 0, end: 0 }
      const q = site.modeAt ? quote(table, site.modeAt) : "'"
      report('QX-SERVER-INTERACTIVE', table, at.start, at.end, { mode, route: site.path, count: names.length === 1 ? phrase('1 component') : phrase('{n} components', { n: String(names.length) }), components: names.join(', ') }, site.modeAt ? [
        { message: `render ${site.path} as an island`, edits: [{ start: at.start, end: at.end, text: `${q}island${q}` }] },
      ] : [])
    }

    // ---- 5. user data in a fragment cached for everyone (reactive graph: load → derived → load, props)
    type Item = { file: string; component: string; name: string; origin: LoadPolicy & { file: string } }
    const policy = (file: string, component: string, name: string) => facts(file)?.loads.find((l) => l.component === component && l.name === name)
    const work: Item[] = []
    for (const file of files) for (const l of facts(file)?.loads ?? []) if (l.cache === 'user') work.push({ file, component: l.component, name: l.name, origin: { ...l, file } })
    const seen = new Set<string>()
    while (work.length) {
      const it = work.pop()!
      const key = `${it.file} ${it.component} ${it.name} ${it.origin.file} ${it.origin.start}`
      if (seen.has(key)) continue
      seen.add(key)
      const c = compiled.get(it.file)
      const graph = c?.graph?.find((g) => g.name === it.component || (g.name === 'default' && it.component === componentName(it.file, g.name)))
      for (const r of graph?.reactive.filter((x) => x.name === it.name) ?? [])
        for (const reader of r.readers) {
          if (reader.kind === 'derived') work.push({ ...it, name: reader.target })
          else if (reader.kind === 'load') {
            const target = policy(it.file, it.component, reader.target)
            if (!target || !shared(target.cache) || !target.cacheAt) {
              if (target) work.push({ ...it, name: reader.target })
              continue
            }
            if (!once(`leak ${it.file} ${target.start} ${it.origin.file} ${it.origin.start}`)) continue
            const q = quote(it.file, target.cacheAt)
            const from = it.origin.file === it.file && it.origin.component === it.component ? '' : ` (in <${it.origin.component}>, ${it.origin.file})`
            report('QX-CACHE-LEAK', it.file, target.cacheAt.start, target.cacheAt.end, { target: target.name, policy: target.cache!, source: it.name, user: it.origin.name + from, mode, route: site.path }, [
              { message: `cache \`${target.name}\` per user`, edits: [{ start: target.cacheAt.start, end: target.cacheAt.end, text: `${q}user${q}` }] },
            ])
          } else if (reader.kind === 'prop') {
            const child = childComponent(it.file, reader.target)
            if (child) work.push({ ...it, file: child.file, component: child.name, name: reader.name! })
          }
        }
    }
  }
  // ---- 6. what the server does not render: structure decided in the browser, content crawlers miss
  for (const { table, site, files } of servers) {
    const mode = modeOf(site)
    const page = resolve(table, site.file)
    for (const file of files) {
      const f = facts(file)
      if (!f) continue
      for (const l of f.loads) {
        const shown = outputs(file, l.component, l.name)
        const userOnly = l.cache === 'user' && l.then === null
        // the server renders the shared value or nothing: a branch it decides is the browser's
        if ((userOnly && mode === 'static') || (l.cache === 'user' && l.then === 'user')) {
          const b = shown.find((o) => o.reader.kind === 'block' && (o.reader.target === '{if}' || o.reader.target === '{switch}'))
          if (b && once(`structure ${file} ${l.start}`))
            report('QX-RESUME-STRUCTURE', file, l.start, l.end, { name: l.name, then: l.then ? `, then: '${l.then}'` : '', block: b.reader.target, line: String(b.reader.line), col: String(b.reader.col), mode, route: site.path })
        }
        const visible = shown.some((o) => o.reader.kind === 'text' || o.reader.kind === 'block' || o.reader.kind === 'attribute')
        if (!visible) continue
        if (userOnly && mode === 'static' && l.cacheAt && once(`seo user ${file} ${l.start}`)) {
          const q = quote(file, l.cacheAt)
          report('QX-SEO-CLIENT-ONLY', file, l.start, l.end, { what: phrase("`{name}` is a cache: 'user' load shown in <{component}>", { name: l.name, component: l.component }), mode, route: site.path, seen: phrase('its loading state (a build has no user)'), remedy: phrase("Render a shared value on the server and the user's own in the browser: cache: 'static', then: 'user'") }, [
            { message: "render a shared value on the server (then: 'user')", edits: [{ start: l.cacheAt.start, end: l.cacheAt.end, text: `${q}static${q}, then: ${q}user${q}` }] },
          ])
        } else if (mode !== 'static' && file === page && l.cache !== 'user' && l.stream === null && shown.some((o) => HEADLINE.test(o.reader.target)) && once(`seo stream ${file} ${l.start}`))
          report('QX-SEO-CLIENT-ONLY', file, l.start, l.end, { what: phrase("`{name}` streams after the page (stream: 'deferred', the default) and fills {target} in <{component}>", { name: l.name, target: shown.find((o) => HEADLINE.test(o.reader.target))!.reader.target, component: l.component }), mode, route: site.path, seen: phrase('its loading state'), remedy: phrase("If it matters for search, send it with the page: stream: 'critical' (or write stream: 'deferred' to keep it streamed and silence this)") }, l.streamFix ? [{ message: "send it with the page (stream: 'critical')", edits: [{ start: l.streamFix.at, end: l.streamFix.at, text: l.streamFix.text }] }] : [])
      }
      for (const w of f.afterMount ?? []) {
        // (what it decides: a block — a list, a branch — or a heading; a number shown in a <p> is not content)
        if (!outputs(file, w.component, w.name).some((o) => o.reader.kind === 'block' || HEADLINE.test(o.reader.target))) continue
        if (once(`seo mount ${file} ${w.start}`))
          report('QX-SEO-CLIENT-ONLY', file, w.start, w.end, { what: phrase('`{name}` is filled in {via} and shown in <{component}>', { name: w.name, via: w.via, component: w.component }), mode, route: site.path, seen: phrase('its first value only'), remedy: phrase("Load it with load(…), which the server renders (stream: 'critical' holds the page for it)") })
      }
    }
  }
  return out

  /** where a value ends up: the DOM positions it reaches through derived values and props */
  function outputs(file: string, component: string, name: string) {
    const out: { file: string; reader: { kind: string; target: string; line: number; col: number } }[] = []
    const seen = new Set<string>()
    const work: [string, string, string][] = [[file, component, name]]
    while (work.length) {
      const [f, c, n] = work.pop()!
      const key = `${f} ${c} ${n}`
      if (seen.has(key)) continue
      seen.add(key)
      const graph = compiled.get(f)?.graph?.find((g) => g.name === c || (g.name === 'default' && c === componentName(f, g.name)))
      for (const r of graph?.reactive.filter((x) => x.name === n) ?? [])
        for (const reader of r.readers) {
          if (reader.kind === 'text' || reader.kind === 'attribute' || reader.kind === 'block') out.push({ file: f, reader })
          else if (reader.kind === 'derived') work.push([f, c, reader.target])
          else if (reader.kind === 'prop') {
            const child = childComponent(f, reader.target)
            if (child && reader.name) work.push([child.file, child.name, reader.name])
          }
        }
    }
    return out
  }

  /** a component's name as the facts record it */
  function componentName(file: string, name: string) {
    return name === 'default' ? defaultName(file) : name
  }
  /** `<Child>` used in `file`: the component and its file (same file, or a relative import) */
  function childComponent(file: string, tag: string): { file: string; name: string } | null {
    const own = compiled.get(file)?.components.find((c) => c.name === tag)
    if (own) return { file, name: tag }
    for (const e of facts(file)?.edges ?? []) {
      const n = e.names.find((x) => x.local === tag)
      if (!n) continue
      const target = resolve(file, e.spec)
      const c = target ? compiled.get(target)?.components.find((x) => x.exported === n.imported) : null
      if (target && c) return { file: target, name: componentName(target, c.name) }
    }
    return null
  }
}

/** the name of an anonymous default-exported component: its file's (pages/user-list.qx → UserList) */
export function defaultName(file: string): string {
  const base = file.replace(/^.*\//, '').replace(/\..*$/, '')
  return base.replace(/(^|[^a-zA-Z0-9]+)([a-zA-Z0-9])/g, (_, __, c) => c.toUpperCase()) || 'Component'
}
