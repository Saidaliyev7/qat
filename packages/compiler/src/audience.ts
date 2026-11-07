/**
 * Audience builds (additions §6.2.1; the mechanism of Phase 7, bound to `@qatjs/policy` in Phase 9).
 *
 *   '/admin/users': page('./pages/admin/users.qx', { audience: ['admin'] })
 *
 * A page with an `audience` exists only in the builds of those audiences: `qatjs compress --audience
 * officer` removes every other annotated page from the route table before anything is compiled, so
 * the code only those pages reach (components, stores, runtime units, the route's own path and `to`
 * helper) is never part of `dist/officer/`. A page without `audience` is in every build; a layout
 * whose pages are all removed goes with them.
 *
 * A link from code a build ships to a route that build removes is `QX-AUDIENCE-LINK`, in `qatjs check`
 * (for every audience the tables name) and in `qatjs compress --audience` (for the one it builds).
 * `QX-AUDIENCE-VALUE`: an `audience` that is not a non-empty array of string literals, or one
 * written on a layout (it is read at build time, from the table as written).
 */
import { type Node, type OxcOptions, RAW, oxcParse } from './ast'
import { moduleCandidates } from './boundary'
import { type Diagnostic, type Phrase, diag, ignoredAt, phrase } from './diagnostics'
import type { BundleFacts, LinkFact } from './facts'
import { compileRoutes } from './routes'

export interface AudiencePage {
  /** the full pattern ('/admin/users'); '*' for the catch-all */
  path: string
  /** the page module specifier (null: a federation mount, or not a string) */
  file: string | null
  /** the layouts above it, outermost first */
  layouts: string[]
  /** null: every audience */
  audience: string[] | null
  /** the `to` helper's name (['admin', 'users']), when it has one */
  name: string[] | null
  /** the property of the table that holds it (what a build without its audience removes) */
  prop: { start: number; end: number }
  /** the props of the layouts above it, outermost first */
  above: { start: number; end: number }[]
  /** the `audience` property of its options (a build that keeps the page drops it: the router never reads it) */
  option: { start: number; end: number } | null
}

export interface AudienceTable {
  file: string
  pages: AudiencePage[]
  /** every audience the table names, sorted */
  audiences: string[]
  /** `audience` values that cannot be read */
  invalid: { start: number; end: number; why: Phrase }[]
}

const isRoutesFile = (f: string) => /(^|\/)routes\.[jt]s$/.test(f)

/** a route table's pages with their audiences (null: the source is not a table that names one) */
export function audienceTable(source: string, file: string): AudienceTable | null {
  if (!/\baudience\s*:/.test(source)) return null
  const r = oxcParse(file, source, { lang: /\.ts$/.test(file) ? 'ts' : 'js', experimentalRawTransfer: RAW } as OxcOptions)
  if (r.errors.length) return null
  const pages: AudiencePage[] = []
  const invalid: AudienceTable['invalid'] = []
  const join = (a: string, b: string) => (b === '*' ? b : (a + b).replace(/\/+/g, '/').replace(/(.)\/$/, '$1'))
  const option = (opts: Node | undefined, name: string): Node | undefined =>
    opts?.type === 'ObjectExpression' ? opts.properties.find((p: Node) => p.type === 'Property' && (p.key.name ?? p.key.value) === name)?.value : undefined
  const spec = (n: Node | undefined) => (n?.type === 'Literal' && typeof n.value === 'string' ? n.value : null)
  const audienceOf = (n: Node | undefined): string[] | null => {
    if (!n) return null
    if (n.type !== 'ArrayExpression' || !n.elements.length || n.elements.some((e: Node | null) => e?.type !== 'Literal' || typeof e.value !== 'string')) {
      invalid.push({ start: n.start, end: n.end, why: phrase("it is read at build time: write it as an array of string literals, e.g. `audience: ['admin']`") })
      return null
    }
    return n.elements.map((e: Node) => String(e.value))
  }
  const table = (obj: Node, prefix: string, layouts: string[], above: AudiencePage['above']) => {
    for (const prop of obj.properties as Node[]) {
      if (prop.type !== 'Property') continue
      const key = prop.key.type === 'Literal' ? String(prop.key.value) : prop.key.name
      def(prop.value, join(prefix, key), layouts, above, { start: prop.start, end: prop.end })
    }
  }
  const def = (call: Node, path: string, layouts: string[], above: AudiencePage['above'], prop: AudiencePage['prop']): void => {
    if (call?.type !== 'CallExpression' || call.callee.type !== 'Identifier') return
    const [first, second, third] = call.arguments as Node[]
    const fn = call.callee.name
    if (fn === 'guard') return def(second, path, layouts, above, prop)
    if (fn === 'remote') return void pages.push({ path, file: null, layouts, audience: null, name: null, prop, above, option: null })
    if (fn === 'layout') {
      const a = option(third, 'audience')
      if (a) invalid.push({ start: a.start, end: a.end, why: phrase('an audience belongs to page(): a layout goes when all its pages do') })
      if (second?.type === 'ObjectExpression') table(second, path, spec(first) !== null ? [...layouts, spec(first)!] : layouts, [...above, prop])
      return
    }
    if (fn !== 'page') return
    const own = second?.type === 'ObjectExpression' ? second.properties.find((p: Node) => p.type === 'Property' && (p.key.name ?? p.key.value) === 'audience') : null
    pages.push({ path, file: spec(first), layouts, audience: audienceOf(option(second, 'audience')), name: null, prop, above, option: own ? { start: own.start, end: own.end } : null })
  }
  const walk = (n: any) => {
    if (!n || typeof n !== 'object') return
    if (Array.isArray(n)) return n.forEach(walk)
    if (n.type === 'CallExpression' && n.callee.type === 'Identifier' && n.callee.name === 'router' && n.arguments[0]?.type === 'ObjectExpression') return table(n.arguments[0], '', [], [])
    if (n.type === 'ExportDefaultDeclaration' && n.declaration.type === 'ObjectExpression') return table(n.declaration, '', [], [])
    for (const k in n) if (k !== 'parent' && typeof n[k] === 'object') walk(n[k])
  }
  walk(r.program)
  // the `to` helpers' names, as the route compiler gives them
  try {
    const named = compileRoutes(source, { filename: file }).routes
    for (const p of pages) p.name = named.find((x) => x.path === p.path && x.file === p.file)?.name ?? null
  } catch {
    // (the names only serve `to.…()` links)
  }
  const audiences = [...new Set(pages.flatMap((p) => p.audience ?? []))].sort()
  return { file, pages, audiences, invalid }
}

/** the route tables among `modules` (path → source) that name an audience */
export function audienceTables(modules: Record<string, string>): AudienceTable[] {
  return Object.entries(modules)
    .filter(([f]) => isRoutesFile(f))
    .map(([f, src]) => audienceTable(src, f))
    .filter((t): t is AudienceTable => !!t)
}

/** whether `audience`'s build has the page */
export const inAudience = (p: AudiencePage, audience: string) => !p.audience || p.audience.includes(audience)

/**
 * The route table as `audience`'s build sees it: every page that build does not have is removed
 * from the source (its property, so its path, module and `to` helper are gone), and so is a layout
 * whose pages are all removed.
 */
export function stripAudience(source: string, file: string, audience: string): { code: string; included: string[]; excluded: string[] } {
  const t = audienceTable(source, file)
  if (!t) return { code: source, included: [], excluded: [] }
  const out = t.pages.filter((p) => !inAudience(p, audience))
  const cut = new Map<number, number>()
  for (const p of out) {
    // the outermost prop whose pages are all removed
    const props = [...p.above, p.prop]
    const whole = props.find((pr) => t.pages.filter((q) => q.prop === pr || q.above.includes(pr)).every((q) => !inAudience(q, audience)))!
    cut.set(whole.start, whole.end)
  }
  // (and the `audience` of the pages it keeps: the names of other audiences stay out of the build)
  for (const p of t.pages) if (p.option && inAudience(p, audience)) cut.set(p.option.start, p.option.end)
  let code = source
  for (const [start, end] of [...cut].sort((a, b) => b[0] - a[0])) {
    // (with the comma after it)
    const m = /^\s*,/.exec(code.slice(end))
    code = code.slice(0, start) + code.slice(end + (m ? m[0].length : 0))
  }
  return { code, included: t.pages.filter((p) => inAudience(p, audience) && p.file !== null).map((p) => p.path), excluded: out.map((p) => p.path) }
}

const patternOf = (path: string) =>
  new RegExp(
    '^' +
      path
        .replace(/\/\*\*$/, '\u0001')
        .replace(/[.+?^${}()|[\]\\]/g, '\\$&')
        .replace(/:\w+/g, '[^/]+')
        .replace('\u0001', '(?:/.*)?') +
      '/?$',
  )

/** the pages a link can lead to (none: an unknown or external URL, or only the catch-all) */
export function linkTargets(link: LinkFact, tables: AudienceTable[]): AudiencePage[] {
  const pages = tables.flatMap((t) => t.pages).filter((p) => p.path !== '*')
  if (link.to) return pages.filter((p) => p.name?.join('.') === link.to!.join('.'))
  // (a dynamic part stands for one segment's worth of text; the query and the fragment do not route)
  const url = link.url!.replace(/[?#].*$/s, '').replaceAll('\u0000', 'x') || '/'
  return pages.filter((p) => patternOf(p.path).test(url))
}

/** a link's targets when every one of them is absent from `audience`'s build (else null) */
export function brokenLink(link: LinkFact, tables: AudienceTable[], audience: string): AudiencePage[] | null {
  const targets = linkTargets(link, tables)
  return targets.length && targets.every((p) => !inAudience(p, audience)) ? targets : null
}

/** QX-AUDIENCE-LINK for one link of `file` (null: suppressed with `// qat-ignore audience-link`) */
export function audienceLinkDiagnostic(file: string, src: string, link: LinkFact, targets: AudiencePage[], builds: string[], lint?: Record<string, string>): Diagnostic | null {
  if (lint?.['audience-link'] === 'off' || ignoredAt(src, link.start, 'QX-AUDIENCE-LINK')) return null
  const text = link.to ? `to.${link.to.join('.')}()` : link.url!.replaceAll('\u0000', '${…}')
  const only = [...new Set(targets.flatMap((p) => p.audience ?? []))].sort()
  const d = diag('QX-AUDIENCE-LINK', src, file, link.start, link.end, {
    link: text,
    route: targets.map((p) => p.path).join('`, `'),
    only: only.map((a) => `'${a}'`).join(', '),
    builds: builds.map((a) => `'${a}'`).join(', '),
    s: builds.length > 1 ? 's' : '',
  })
  if (lint?.['audience-link'] === 'warn') d.severity = 'warning'
  return d
}

/** QX-AUDIENCE-VALUE for each `audience` of the table that cannot be read */
export const audienceValueDiagnostics = (t: AudienceTable, src: string): Diagnostic[] => t.invalid.map((v) => diag('QX-AUDIENCE-VALUE', src, t.file, v.start, v.end, { why: v.why }))

const dirname = (f: string) => (f.includes('/') ? f.slice(0, f.lastIndexOf('/')) : '.')
function joinPath(from: string, spec: string): string {
  const out: string[] = []
  for (const p of (dirname(from) + '/' + spec.split('?')[0]).split('/')) {
    if (p === '..') out.pop()
    else if (p !== '.' && p !== '') out.push(p)
  }
  return (from.startsWith('/') ? '/' : '') + out.join('/')
}

export interface AudienceInput {
  /** every module of the app, compiled or not: path → source */
  sources: Record<string, string>
  /** each module's relative imports (static and literal dynamic ones) and its facts */
  modules: Map<string, { imports: string[]; facts: BundleFacts | null }>
  /** the app's entries (index.html's module scripts) */
  entries: string[]
  lint?: Record<string, string>
}

/**
 * `qatjs check`: for every audience the route tables name, the files its build ships (from the
 * entries, the tables and the pages it has, over imports) and their links to pages it does not have.
 */
export function audienceDiagnostics(input: AudienceInput): Diagnostic[] {
  const { sources, modules, entries, lint } = input
  const tables = audienceTables(Object.fromEntries(Object.entries(sources).filter(([f]) => isRoutesFile(f))))
  const out: Diagnostic[] = []
  for (const t of tables) out.push(...audienceValueDiagnostics(t, sources[t.file]))
  const resolve = (from: string, spec: string) => (spec.startsWith('.') || spec.startsWith('/') ? (moduleCandidates(joinPath(from, spec)).find((c) => c in sources) ?? null) : null)
  /** link (file, start) → its targets and the builds it is broken in */
  const broken = new Map<string, { file: string; link: LinkFact; targets: AudiencePage[]; builds: string[] }>()
  for (const audience of [...new Set(tables.flatMap((t) => t.audiences))].sort()) {
    const todo = [...entries, ...tables.map((t) => t.file)]
    for (const t of tables)
      for (const p of t.pages)
        if (inAudience(p, audience)) for (const s of [p.file, ...p.layouts]) if (s !== null) todo.push(resolve(t.file, s) ?? '')
    const seen = new Set<string>()
    while (todo.length) {
      const f = todo.pop()!
      if (!f || seen.has(f) || !(f in sources)) continue
      seen.add(f)
      const m = modules.get(f)
      for (const s of m?.imports ?? []) {
        const to = resolve(f, s)
        if (to && !seen.has(to)) todo.push(to)
      }
      for (const link of m?.facts?.links ?? []) {
        const targets = brokenLink(link, tables, audience)
        if (!targets) continue
        const key = `${f}\0${link.start}`
        const b = broken.get(key) ?? { file: f, link, targets, builds: [] }
        b.builds.push(audience)
        broken.set(key, b)
      }
    }
  }
  for (const b of broken.values()) {
    const d = audienceLinkDiagnostic(b.file, sources[b.file], b.link, b.targets, b.builds, lint)
    if (d) out.push(d)
  }
  return out
}
