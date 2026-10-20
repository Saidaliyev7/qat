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
 * app's hrefs, which narrow `<a href>` so `qat check` (and `tsc`) report a link to no route.
 */
import { parseSync } from 'oxc-parser'
import { type Node, type OxcOptions, RAW } from './ast'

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
  /** `page(p, { budget })`: the route's initial JavaScript limit in bytes (gzip), for `qat compress` */
  budget?: number
  /** `page(p, { mode })` (Phase 7), when written as a literal */
  mode?: string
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
  /** with `resume`: the module specifier of each numbered loader (`__qat_route(n, …)`) */
  loaders?: string[]
}

const ROUTE_FNS = new Set(['page', 'layout', 'guard', 'remote'])

/**
 * `resume` (a build with server-rendered routes, Phase 7): each split point becomes
 * `__qat_route(n, () => import(…))` and each route `load` `__qat_load(n, …)`, numbered in source
 * order, so the server and `@qat/resume` agree on which module and data belong to which route.
 */
export function compileRoutes(source: string, options: { filename?: string; resume?: boolean } = {}): RoutesResult {
  const file = options.filename ?? 'routes.js'
  const r = parseSync(file, source, { lang: /\.ts$/.test(file) ? 'ts' : 'js', experimentalRawTransfer: RAW } as OxcOptions)
  const edits: [number, number, string][] = []
  const routes: RouteInfo[] = []
  // a federation remote's mount: its own table (typed in the remote) lives below the prefix
  const mounts: string[] = []
  const lazies: Node[] = []
  const loads: [Node, Node][] = []
  const lazy = (n: Node | undefined) => {
    if (n?.type === 'Literal' && typeof n.value === 'string') lazies.push(n)
  }
  const join = (a: string, b: string) => (b === '*' ? b : (a + b).replace(/\/+/g, '/').replace(/(.)\/$/, '$1'))

  const table = (obj: Node, prefix: string, layouts: string[] = []) => {
    for (const prop of obj.properties as Node[]) {
      if (prop.type !== 'Property') continue
      const key = prop.key.type === 'Literal' ? String(prop.key.value) : prop.key.name
      def(prop.value, join(prefix, key), layouts)
    }
  }
  const def = (call: Node, path: string, layouts: string[]): void => {
    if (call?.type !== 'CallExpression' || call.callee.type !== 'Identifier' || !ROUTE_FNS.has(call.callee.name)) return
    const [first, second, third] = call.arguments as Node[]
    const fn = call.callee.name
    if (fn === 'guard') return def(second, path, layouts)
    if (fn === 'remote') return void mounts.push(path.replace(/\/\*\*$/, '') || '/')
    lazy(first)
    const opts = fn === 'layout' ? third : second
    if (opts?.type === 'ObjectExpression')
      for (const p of opts.properties) {
        const k = p.type === 'Property' && (p.key.name ?? p.key.value)
        if (k === 'catch') lazy(p.value)
        if (k === 'load' && first?.type === 'Literal') loads.push([first, p.value])
      }
    if (fn === 'layout' && second?.type === 'ObjectExpression') return table(second, path, first?.type === 'Literal' ? [...layouts, String(first.value)] : layouts)
    if (fn === 'page' && first?.type === 'Literal' && path !== '*') {
      const spec = String(first.value)
      const name = spec
        .replace(/^.*?pages\//, '')
        .replace(/\.(qx|[jt]sx?)$/, '')
        .split('/')
        .map((s) => s.replace(/[^\w$]+(\w)/g, (_, c) => c.toUpperCase()).replace(/^(\d)/, '_$1'))
      const budgetNode = opts?.type === 'ObjectExpression' ? opts.properties.find((p: Node) => p.type === 'Property' && (p.key.name ?? p.key.value) === 'budget')?.value : null
      const budget = budgetNode?.type === 'Literal' ? parseSize(budgetNode.value) : null
      const modeNode = opts?.type === 'ObjectExpression' ? opts.properties.find((p: Node) => p.type === 'Property' && (p.key.name ?? p.key.value) === 'mode')?.value : null
      const mode = modeNode?.type === 'Literal' && typeof modeNode.value === 'string' ? modeNode.value : null
      routes.push({ path, file: spec, name, params: [...path.matchAll(/:(\w+)/g)].map((m) => m[1]), layouts, ...(budget !== null ? { budget } : {}), ...(mode ? { mode } : {}) })
    }
  }

  const walk = (n: any) => {
    if (!n || typeof n !== 'object') return
    if (Array.isArray(n)) return n.forEach(walk)
    if (n.type === 'CallExpression' && n.callee.type === 'Identifier' && n.callee.name === 'router' && n.arguments[0]?.type === 'ObjectExpression') return table(n.arguments[0], '')
    // a table on its own (a lazy child table, a federation remote's routes): `export default { … }`
    if (n.type === 'ExportDefaultDeclaration' && n.declaration.type === 'ObjectExpression') return table(n.declaration, '')
    for (const k in n) if (k !== 'parent' && typeof n[k] === 'object') walk(n[k])
  }
  walk(r.program)

  lazies.sort((a, b) => a.start - b.start)
  const num = new Map(lazies.map((n, i) => [n, i]))
  for (const n of lazies) {
    const imp = `() => import(${source.slice(n.start, n.end)})`
    edits.push([n.start, n.end, options.resume ? `__qat_route(${num.get(n)}, ${imp})` : imp])
  }
  if (options.resume)
    for (const [page, load] of loads) {
      edits.push([load.start, load.start, `__qat_load(${num.get(page)}, `])
      edits.push([load.end, load.end, ')'])
    }

  let code = source
  // (from the end; at one position, a closing edit goes after an opening one)
  for (const [s, e, t] of edits.sort((a, b) => b[0] - a[0] || (a[2] === ')' ? -1 : 1))) code = code.slice(0, s) + t + code.slice(e)
  if (options.resume) code = `import { route as __qat_route, routeLoad as __qat_load } from '@qat/resume'\n` + code

  // to.* helpers: a tree of functions building paths
  const tree: any = {}
  for (const rt of routes) {
    let o = tree
    rt.name.slice(0, -1).forEach((k) => (o = o[k] ??= {}))
    o[rt.name[rt.name.length - 1]] ??= rt // a page file used by two routes is named after the first
  }
  const pathExpr = (rt: RouteInfo) =>
    '`' + rt.path.replace(/\/\*\*$/, '').replace(/[`$\\]/g, '\\$&').replace(/:(\w+)/g, (_, k) => '${encodeURIComponent(p.' + k + ')}') + '`'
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
  const dts = `// Generated by @qat/compiler from ${file.replace(/^.*\//, '')}: do not edit.
declare const routes: import('@qat/router').Router
export default routes
/** typed links: \`to.users.detail({ id })\` */
export declare const to: ${ts(tree, 0)}
declare global {
  /** the app's internal links: \`<a href>\` takes one of these (or an external / hash / query URL) */
  interface QatRoutes {
    href: ${hrefs}
  }
}
`
  return { code, dts, routes, ...(options.resume ? { loaders: lazies.map((n) => String(n.value)) } : {}) }
}
