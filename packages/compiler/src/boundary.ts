/**
 * The server/client boundary, per file (additions §6.2.0): what a module does that matters when a
 * route renders on the server. Mode-independent facts, collected from the AST; `qatjs check`
 * (modes.ts) applies them to the routes that reach the module.
 *
 * **What runs on the server.** When a route renders in `server`, `static` or `island` mode, the
 * server imports the route table, the page, its layouts and `catch:` pages, and everything they
 * import (statically, or with a literal `import()`), and renders the page. These run there:
 *
 * - **module code**: every module's top-level statements (they run when it is imported);
 * - **setup**: a component's body;
 * - **render**: what its markup evaluates — text and attribute expressions, block heads
 *   (`{if}`, `{for}`, `{switch}`), `bind:` reads, and render functions in children position;
 * - **load**: a `load(fn, …)` function and its key, except a `cache: 'user'` load on a `static`
 *   route (a build has no user: that load runs in the browser);
 * - **static**: the argument of `static(…)` (evaluated at build time);
 * - **route**: the `load` functions of the route's page and layouts and the guards around it, in
 *   the route table;
 * - and, inside any of these, the functions called on the spot: an immediately invoked function,
 *   the callbacks of `derived`, `untrack`, `batch`, `transition`, `defer` and `computed`, `watch`'s
 *   source, and array callbacks (`map`, `filter`, `forEach`, …).
 *
 * Everything else is client-only: `mount`, `unmount`, `idle`, `effect` and `watch` callbacks,
 * `on:` handlers, and any function that is only defined (not called) where it is written. The
 * check is lexical: a function declared in one place and called from server code elsewhere is not
 * followed. Code under `typeof window !== 'undefined'` (any browser global) is client-only too.
 */
import { type Node, type OxcOptions, RAW, oxcParse, childNodes, parse } from './ast'
import type { RouteSite } from './routes'
import { scan } from './scan'
import { type Binding, type ScopeInfo, analyze } from './scope'
import { isTsx } from './tsx'

/** browser-only globals: reading one on the server throws (a ReferenceError, or no such API) */
export const BROWSER_GLOBALS = new Set([
  'window', 'document', 'navigator', 'location', 'history', 'screen', 'localStorage', 'sessionStorage', 'indexedDB',
  'matchMedia', 'getComputedStyle', 'getSelection', 'requestAnimationFrame', 'cancelAnimationFrame', 'requestIdleCallback',
  'cancelIdleCallback', 'innerWidth', 'innerHeight', 'outerWidth', 'outerHeight', 'scrollX', 'scrollY', 'pageXOffset',
  'pageYOffset', 'devicePixelRatio', 'visualViewport', 'scrollTo', 'scrollBy', 'alert', 'confirm', 'prompt', 'customElements',
  'IntersectionObserver', 'ResizeObserver', 'MutationObserver', 'Element', 'Image', 'Audio', 'DOMParser', 'XMLHttpRequest',
  'Notification', 'opener', 'frames',
])
const isBrowserGlobal = (name: string) => BROWSER_GLOBALS.has(name) || /^(HTML|SVG)\w*Element$/.test(name)

/** where a piece of code runs on the server (see the module comment) */
export type ServerPlace = 'module' | 'setup' | 'render' | 'load' | 'static' | 'route'

export interface DomUse {
  /** the browser global */
  name: string
  start: number
  end: number
  place: ServerPlace
  /** the component it is in, if any */
  component: string | null
  /** in a `cache: 'user'` load (client-only on a static route) */
  user?: true
  /** place 'route': the start of the route function it is in */
  run?: number
  /** a statement directly in a component body: it can move into `mount` */
  fix?: { start: number; end: number; text: string }
}

/** a component's first interactive syntax: `on:`, `bind:` or `mount` */
export interface Interactive {
  component: string
  what: string
  start: number
  end: number
}

/** module-scope state: one instance for the whole process on a server */
export interface GlobalState {
  /** the local name ('default' for `export default store(…)`) */
  name: string
  kind: 'store' | 'signal' | 'state'
  /** the names it is exported as */
  exported: string[]
  /** read in its own module, by code that runs on the server for every route (not a route's own function) */
  read: boolean
  /** the route functions of its own module (a guard, a load: their starts) that read it */
  runs?: number[]
  /** a vault store (`persist: 'vault'`, Phase 13.2): locked on the server, its fields are their initial state */
  vault?: true
  start: number
  end: number
}

/** a component's `load(fn, { cache, then })` */
export interface LoadPolicy {
  component: string
  name: string
  cache: string | null
  then: string | null
  /** the `cache` value, for a fix-it */
  cacheAt: { start: number; end: number } | null
  /** the `stream` option ('critical', 'deferred'; null: not written, the default — deferred) */
  stream: string | null
  /** where `stream: 'critical'` goes, for a fix-it */
  streamFix: { at: number; text: string } | null
  start: number
  end: number
}

/** a component's `state` written in code that runs after mount (`mount`, `idle`, `effect`, `watch`'s callback) */
export interface AfterMount {
  component: string
  name: string
  /** the function it is written in: 'mount()', 'effect()', … */
  via: string
  start: number
  end: number
}

/** an import, a re-export or a literal `import()` */
export interface ModuleEdge {
  spec: string
  names: { local: string; imported: string }[]
  dynamic: boolean
  /** `import type` / `export type`: no runtime edge */
  type: boolean
}

export interface BoundaryFacts {
  edges: ModuleEdge[]
  dom: DomUse[]
  interactive: Interactive[]
  /** the pure components (compiled files): island mode never runs them in the browser */
  pure?: string[]
  globals: GlobalState[]
  loads: LoadPolicy[]
  /** state written only once the component is in the browser (what the server never renders) */
  afterMount?: AfterMount[]
  /** imported names the module reads in code that runs on the server, whatever the route */
  reads: string[]
  /** a route table: the imported names each route function (a guard, a load, by its start) reads — for its route only */
  runReads?: Record<number, string[]>
  /** top-level functions by name → start (a route's `load: loadUsers`) */
  functions: Record<string, number>
}

/** the extensions `./x` resolves with, then `./x/index.*` (the order of `qatjs check --unused`) */
export const MODULE_EXTENSIONS = ['.qx', '.tsx', '.ts', '.jsx', '.js']
/** the files `base` may name, in resolution order */
export const moduleCandidates = (base: string, sep = '/'): string[] => [base, ...MODULE_EXTENSIONS.map((e) => base + e), ...MODULE_EXTENSIONS.map((e) => base + sep + 'index' + e)]

/** the imports, re-exports and literal dynamic imports of a program */
export function edgesOf(program: Node): ModuleEdge[] {
  const out: ModuleEdge[] = []
  const name = (n: Node) => n.name ?? n.value
  for (const s of program.body as Node[]) {
    if (s.type === 'ImportDeclaration')
      out.push({
        spec: String(s.source.value),
        names: s.specifiers.map((x: Node) => ({ local: x.local.name, imported: x.type === 'ImportDefaultSpecifier' ? 'default' : x.type === 'ImportNamespaceSpecifier' ? '*' : name(x.imported) })),
        dynamic: false,
        type: s.importKind === 'type' || (s.specifiers.length > 0 && s.specifiers.every((x: Node) => x.importKind === 'type')),
      })
    else if ((s.type === 'ExportNamedDeclaration' || s.type === 'ExportAllDeclaration') && s.source)
      out.push({ spec: String(s.source.value), names: (s.specifiers ?? []).map((x: Node) => ({ local: name(x.exported), imported: name(x.local) })), dynamic: false, type: s.exportKind === 'type' })
  }
  const visit = (n: Node) => {
    if (n.type === 'ImportExpression' && n.source.type === 'Literal' && typeof n.source.value === 'string') out.push({ spec: n.source.value, names: [], dynamic: true, type: false })
    for (const c of childNodes(n)) visit(c)
  }
  visit(program)
  return out
}

/** parse any module of an app (.qx, .tsx, .js, …); null when it does not parse */
export function parseModule(file: string, source: string, raw: boolean = RAW): Node | null {
  if (/\.(qx|[jt]sx)$/.test(file) || /\.qx\.[jt]s$/.test(file)) {
    const tsx = isTsx(file)
    const scanned = tsx ? { code: source, blocks: new Map(), styles: [], modifiers: new Map(), diagnostics: [], rootBlocks: new Set<Node>() } : scan(source, file)
    if (scanned.diagnostics.some((d) => d.severity === 'error')) return null
    const parsed = parse(source, scanned as any, file)
    return parsed.diagnostics.length ? null : parsed.program
  }
  const r = oxcParse(file, source, { lang: /\.tsx?$/.test(file) ? 'ts' : 'js', experimentalRawTransfer: raw } as OxcOptions)
  return r.errors.length ? null : (r.program as unknown as Node)
}

/** what a module imports (the edges `qatjs check --unused` and the render-mode checks follow) */
export function moduleEdges(file: string, source: string): ModuleEdge[] {
  const program = parseModule(file, source)
  return program ? edgesOf(program) : []
}

const FUNCTION = new Set(['FunctionDeclaration', 'FunctionExpression', 'ArrowFunctionExpression'])
/** TS nodes that hold a value expression (the rest are types) */
const TS_VALUE = new Set(['TSAsExpression', 'TSSatisfiesExpression', 'TSNonNullExpression', 'TSInstantiationExpression', 'TSParameterProperty', 'TSExportAssignment', 'TSEnumDeclaration'])
/** array methods that call their callback on the spot */
const ITERATION = new Set(['map', 'forEach', 'filter', 'reduce', 'reduceRight', 'some', 'every', 'find', 'findIndex', 'findLast', 'findLastIndex', 'flatMap', 'sort', 'toSorted'])
/** functions from `@qatjs/core` (and its siblings) the classification knows, by exported name */
const KNOWN_IMPORTS: Record<string, Record<string, string>> = {
  '@qatjs/core': Object.fromEntries(['signal', 'computed', 'effect', 'watch', 'untrack', 'batch', 'root', 'onMount', 'onCleanup', 'state', 'shallow', 'derived', 'load', 'mount', 'unmount', 'idle', 'transition', 'defer'].map((n) => [n, n])),
  '@qatjs/store': { store: 'store' },
  '@qatjs/load': { createLoad: 'load' },
  // (Phase 13.2: a test on the vault's status — `{if (vault.status() === 'unlocked')}` — is a client-only boundary)
  '@qatjs/vault': { vault: 'vault' },
}
/** the canonical name an import binding stands for, if the classification knows it */
export function knownImport(b: Binding | null | undefined): string | null {
  if (!b || b.kind !== 'import' || b.decl.type !== 'ImportDeclaration') return null
  const sp = b.decl.specifiers.find((s: Node) => s.local === b.id)
  if (sp?.type !== 'ImportSpecifier') return null
  return KNOWN_IMPORTS[String(b.decl.source.value)]?.[sp.imported.name ?? sp.imported.value] ?? null
}

export interface FactsInput {
  program: Node
  info: ScopeInfo
  src: string
  /** the function a callee names: 'effect', 'load', 'store', … (macros, imports from qat), or null */
  known: (callee: Node) => string | null
  /** component function → its name */
  components: Map<Node, string>
  /** functions route tables run (routes modules): their positions and names */
  runs?: RouteSite['runs']
  /** what to call to defer a statement to mount, for the fix-it (null: no fix-it) */
  mount: string | null
}

type Region = { place: ServerPlace; user?: true; run?: number } | null

/** the boundary facts of a parsed module */
export function boundaryFacts(input: FactsInput): BoundaryFacts {
  const { program, info, src, known, components, mount } = input
  const parents = new Map<Node, Node | null>()
  const dom: DomUse[] = []
  const interactive = new Map<string, Interactive>()
  const loads: LoadPolicy[] = []
  const functions: Record<string, number> = {}
  /** bindings read by code that runs on the server */
  const serverReads = new Set<Binding>()
  /** route function (its start) → the bindings it reads: server code for the routes it is written on only */
  const routeReads = new Map<number, Set<Binding>>()
  for (const s of program.body as Node[]) {
    const d = s.type === 'ExportNamedDeclaration' || s.type === 'ExportDefaultDeclaration' ? s.declaration : s
    if (d?.type === 'FunctionDeclaration' && d.id) functions[d.id.name] = d.start
    if (d?.type === 'VariableDeclaration') for (const v of d.declarations) if (v.id.type === 'Identifier' && v.init && FUNCTION.has(v.init.type)) functions[v.id.name] = v.init.start
  }
  const runStarts = new Set<number>()
  for (const r of input.runs ?? []) {
    if ('start' in r) runStarts.add(r.start)
    else if (r.name in functions) runStarts.add(functions[r.name])
  }

  const optionsOf = (call: Node) => {
    const o = call.arguments[1]
    const get = (k: string): Node | undefined => (o?.type === 'ObjectExpression' ? o.properties.find((p: Node) => p.type === 'Property' && !p.computed && (p.key.name ?? p.key.value) === k)?.value : undefined)
    const str = (n: Node | undefined) => (n?.type === 'Literal' && typeof n.value === 'string' ? n.value : null)
    const cache = get('cache')
    const streamFix = o?.type === 'ObjectExpression' ? { at: o.start + 1, text: " stream: 'critical'," } : !o && call.arguments[0] ? { at: call.arguments[0].end, text: ", { stream: 'critical' }" } : null
    return { cache: str(cache), then: str(get('then')), cacheAt: str(cache) !== null ? { start: cache!.start, end: cache!.end } : null, stream: str(get('stream')), streamFix }
  }
  const afterMount: AfterMount[] = []
  const AFTER = new Set(['mount', 'idle', 'effect', 'onMount', 'watch'])
  const MUTATORS = new Set(['push', 'pop', 'shift', 'unshift', 'splice', 'sort', 'reverse', 'fill', 'set', 'add', 'delete', 'clear'])
  const text = (n: Node) => src.slice(n.start, n.end).replace(/\s+/g, '')
  /**
   * `x = <the state's initial value with the watched source as the callback's value>` in a
   * watch() callback: the state mirrors what it watches (the controlled-prop pattern, `let x =
   * state(!!props.open)` and `watch(props.open, (v) => (x = !!v))`). The server renders that first
   * value from the same source, so it is not client-only content.
   */
  const mirrors = (n: Node, b: Binding, watched: { src: string; param: string } | null) => {
    const first = b.init?.type === 'CallExpression' ? b.init.arguments[0] : null
    if (!watched || !first || n.type !== 'AssignmentExpression' || n.operator !== '=' || n.left.type !== 'Identifier') return false
    return text(first).split(watched.src).join(watched.param) === text(n.right)
  }
  /** the state variables `fn` writes (assignments, updates, mutating calls on them) */
  const writes = (fn: Node, comp: string, via: string, watched: { src: string; param: string } | null = null) => {
    const state = (id: Node | undefined) => {
      while (id?.type === 'MemberExpression') id = id.object
      const b = id?.type === 'Identifier' ? info.refs.get(id) : null
      return b && b.role?.type === 'state' ? b : null
    }
    const walk = (n: any): void => {
      if (!n || typeof n !== 'object') return
      if (Array.isArray(n)) return n.forEach(walk)
      let target: Node | undefined
      if (n.type === 'AssignmentExpression') target = n.left
      else if (n.type === 'UpdateExpression') target = n.argument
      else if (n.type === 'CallExpression' && n.callee.type === 'MemberExpression' && !n.callee.computed && MUTATORS.has(n.callee.property.name)) target = n.callee.object
      const b = target && state(target)
      if (b && !mirrors(n, b, watched) && !afterMount.some((w) => w.component === comp && w.name === b.name)) afterMount.push({ component: comp, name: b.name, via, start: target!.start, end: target!.end })
      for (const k in n) if (k !== 'parent' && k !== 'type' && typeof n[k] === 'object') walk(n[k])
    }
    walk(fn)
  }
  const userOnly = (call: Node): true | undefined => {
    const o = optionsOf(call)
    return o.cache === 'user' && o.then === null ? true : undefined
  }
  const unparen = (n: Node, p: Node | null): [Node, Node | null] => {
    while (p?.type === 'ParenthesizedExpression') (n = p), (p = parents.get(p) ?? null)
    return [n, p]
  }
  /** the region a function's body runs in, from where it is written (region: where it is written) */
  const fnRegion = (fn: Node, parent: Node | null, region: Region): Region => {
    if (!region) return null
    const [child, p] = unparen(fn, parent)
    if (p?.type === 'CallExpression') {
      if (p.callee === child) return region // invoked on the spot
      const i = p.arguments.indexOf(child)
      if (i < 0) return null
      switch (known(p.callee)) {
        case 'watch':
          return i === 0 ? region : null
        case 'load':
          return i === 0 ? { place: 'load', user: userOnly(p) } : null
        case 'derived':
        case 'computed':
        case 'untrack':
        case 'batch':
        case 'root':
        case 'transition':
        case 'defer':
          return region
        case 'static':
          return { place: 'static' }
      }
      const c = p.callee
      if (c.type === 'MemberExpression' && !c.computed && (ITERATION.has(c.property.name) || (c.property.name === 'from' && c.object.type === 'Identifier' && c.object.name === 'Array'))) return region
      return null
    }
    // a render function in children position (`{(row) => …}`, `<For>`'s child)
    if (p?.type === 'JSXExpressionContainer' && parents.get(p)?.type !== 'JSXAttribute') return { ...region, place: region.place === 'setup' ? 'render' : region.place }
    // a function key: `load(fn, { key: () => … })`
    if (p?.type === 'Property' && p.value === child) {
      const o = parents.get(p)
      const call = o ? parents.get(o) : null
      if (call?.type === 'CallExpression' && call.arguments[1] === o && known(call.callee) === 'load') return { place: 'load', user: userOnly(call) }
    }
    return null
  }
  /** a test that reads `@qatjs/vault`'s `vault` (its status): what it guards runs unlocked, in the browser */
  const vaulted = (t: Node | null | undefined): boolean => !!t && ((t.type === 'Identifier' && knownImport(info.refs.get(t)) === 'vault') || childNodes(t).some(vaulted))
  /** `typeof window !== 'undefined'` (any browser global): which side of the test it guards */
  const guarded = (test: Node): 'yes' | 'no' | null => {
    let t = test
    while (t.type === 'ParenthesizedExpression') t = t.expression
    if (t.type === 'LogicalExpression' && t.operator === '&&') return guarded(t.left) === 'yes' || guarded(t.right) === 'yes' ? 'yes' : null
    if (t.type !== 'BinaryExpression') return null
    const isTypeof = (n: Node) => n.type === 'UnaryExpression' && n.operator === 'typeof' && n.argument.type === 'Identifier' && isBrowserGlobal(n.argument.name)
    const isUndefined = (n: Node) => n.type === 'Literal' && n.value === 'undefined'
    if (!(isTypeof(t.left) || isTypeof(t.right))) return null
    const other = isTypeof(t.left) ? t.right : t.left
    const eq = t.operator === '===' || t.operator === '=='
    const ne = t.operator === '!==' || t.operator === '!='
    if (isUndefined(other)) return ne ? 'yes' : eq ? 'no' : null
    return eq ? 'yes' : null // typeof window === 'object'
  }
  const record = (name: string, n: Node, region: NonNullable<Region>, comp: string | null) => {
    const use: DomUse = { name, start: n.start, end: n.end, place: region.place, component: comp }
    if (region.user) use.user = true
    if (region.run !== undefined) use.run = region.run
    if (region.place === 'setup' && mount) {
      // a statement directly in the component's body moves into mount() as it is
      for (let s: Node | null | undefined = n, p = parents.get(n); s && p; s = p, p = parents.get(p)) {
        if (FUNCTION.has(p.type)) break
        if (s.type === 'ExpressionStatement' && p.type === 'BlockStatement' && components.has(parents.get(p)!)) {
          use.fix = { start: s.start, end: s.end, text: `${mount}(() => {\n  ${src.slice(s.start, s.end)}\n})` }
          break
        }
      }
    }
    dom.push(use)
  }
  const interact = (comp: string, what: string, n: Node) => {
    const seen = interactive.get(comp)
    if (!seen || n.start < seen.start) interactive.set(comp, { component: comp, what, start: n.start, end: n.end })
  }

  const visit = (n: Node, region: Region, comp: string | null, parent: Node | null): void => {
    parents.set(n, parent)
    if (n.type.startsWith('TS') && !TS_VALUE.has(n.type)) return
    const go = (c: Node, r: Region = region, k: string | null = comp) => visit(c, r, k, n)
    if (FUNCTION.has(n.type)) {
      const name = components.get(n)
      const inner: Region = name !== undefined ? { place: 'setup' } : runStarts.has(n.start) ? { place: 'route', run: n.start } : fnRegion(n, parent, region)
      for (const c of childNodes(n)) go(c, inner, name ?? comp)
      return
    }
    switch (n.type) {
      case 'UnaryExpression':
        if (n.operator === 'typeof' && n.argument.type === 'Identifier') return // (`typeof window` reads nothing)
        break
      case 'IfStatement':
      case 'ConditionalExpression': {
        if (region && vaulted(n.test)) {
          go(n.test)
          go(n.consequent, null)
          if (n.alternate) go(n.alternate)
          return
        }
        const g = region && guarded(n.test)
        if (!g) break
        go(n.test)
        go(n.consequent, g === 'yes' ? null : region)
        if (n.alternate) go(n.alternate, g === 'no' ? null : region)
        return
      }
      case 'LogicalExpression':
        if (region && n.operator === '&&' && (guarded(n.left) === 'yes' || vaulted(n.left))) {
          go(n.left)
          go(n.right, null)
          return
        }
        break
      case 'Identifier': {
        const b = info.refs.get(n)
        if (region && b === null && isBrowserGlobal(n.name)) record(n.name, n, region, comp)
        if (region && b && parent?.type !== 'ExportSpecifier' && parent?.type !== 'ExportDefaultDeclaration') {
          if (region.place === 'route' && region.run !== undefined) routeReads.set(region.run, (routeReads.get(region.run) ?? new Set()).add(b))
          else serverReads.add(b)
        }
        return
      }
      case 'MemberExpression':
        // globalThis.localStorage, self.document
        if (region && !n.computed && n.object.type === 'Identifier' && (n.object.name === 'globalThis' || n.object.name === 'self') && info.refs.get(n.object) === null && isBrowserGlobal(n.property.name))
          record(n.property.name, n.property, region, comp)
        break
      case 'CallExpression': {
        const k = known(n.callee)
        if (comp && (k === 'mount' || k === 'idle' || k === 'onMount')) interact(comp, `${k}()`, n.callee)
        if (comp && k && AFTER.has(k)) {
          const fn = n.arguments[k === 'watch' ? 1 : 0]
          const param = k === 'watch' && fn?.params?.[0]?.type === 'Identifier' ? fn.params[0].name : null
          if (fn && FUNCTION.has(fn.type)) writes(fn.body, comp, k + '()', param && n.arguments[0] ? { src: text(n.arguments[0]), param } : null)
        }
        if (comp && k === 'load' && parent?.type === 'VariableDeclarator' && parent.id.type === 'Identifier') loads.push({ component: comp, name: parent.id.name, ...optionsOf(n), start: parent.id.start, end: parent.id.end })
        if (k === 'static' && region) {
          for (const c of childNodes(n)) go(c, c === n.callee ? region : FUNCTION.has(c.type) ? region : { place: 'static' })
          return
        }
        break
      }
      case 'JSXAttribute': {
        const ns = n.name.type === 'JSXNamespacedName' ? n.name.namespace.name : null
        if (comp && (ns === 'on' || ns === 'bind')) interact(comp, `${ns}:${n.name.name.name}`, n.name)
        const r: Region = ns === 'on' ? null : region && { ...region, place: region.place === 'setup' ? 'render' : region.place }
        for (const c of childNodes(n)) go(c, r)
        return
      }
      case 'JSXElement':
      case 'JSXFragment':
      case 'QxIf':
      case 'QxFor':
      case 'QxSwitch':
      case 'QxTry':
        // (one clause for `{if}`: it stood twice, and the second — a block that is a component's
        // whole result is its render, not its setup — was never reached, D347)
        if (n.type === 'QxIf') {
          // (a branch on the vault's status runs in the browser only: the server, locked, renders the others)
          if (region && n.branches.some((b: Node) => vaulted(b.test))) {
            const r: Region = region.place === 'setup' ? { ...region, place: 'render' } : region
            for (const b of n.branches) {
              if (b.test) go(b.test, r)
              for (const c of b.children) go(c, vaulted(b.test) ? null : r)
            }
            return
          }
        }
        if (region?.place === 'setup') {
          for (const c of childNodes(n)) go(c, { ...region, place: 'render' })
          return
        }
        break
    }
    for (const c of childNodes(n)) go(c)
  }
  for (const s of program.body as Node[]) visit(s, { place: 'module' }, null, program)

  // ---- module-scope state
  const exportedAs = new Map<Binding, string[]>()
  const add = (b: Binding | null | undefined, name: string) => b && exportedAs.set(b, [...(exportedAs.get(b) ?? []), name])
  for (const s of program.body as Node[]) {
    if (s.type === 'ExportNamedDeclaration' && s.declaration?.type === 'VariableDeclaration')
      for (const d of s.declaration.declarations) if (d.id.type === 'Identifier') add(info.decls.get(d.id), d.id.name)
    if (s.type === 'ExportNamedDeclaration' && !s.source) for (const sp of s.specifiers ?? []) if (sp.local.type === 'Identifier') add(info.refs.get(sp.local), sp.exported.name ?? sp.exported.value)
    if (s.type === 'ExportDefaultDeclaration' && s.declaration.type === 'Identifier') add(info.refs.get(s.declaration), 'default')
  }
  const unwrap = (n: Node | null | undefined): Node | null | undefined => {
    while (n && (n.type === 'ParenthesizedExpression' || n.type === 'TSAsExpression' || n.type === 'TSSatisfiesExpression' || n.type === 'TSNonNullExpression')) n = n.expression
    return n
  }
  const kindOf = (init: Node | null | undefined): GlobalState['kind'] | null => {
    const c = unwrap(init)
    if (c?.type !== 'CallExpression') return null
    const k = known(c.callee)
    return k === 'store' ? 'store' : k === 'signal' ? 'signal' : k === 'state' || k === 'shallow' ? 'state' : null
  }
  const globals: GlobalState[] = []
  for (const s of program.body as Node[]) {
    const d = s.type === 'ExportNamedDeclaration' ? s.declaration : s
    if (d?.type === 'VariableDeclaration')
      for (const v of d.declarations) {
        const kind = kindOf(v.init)
        const b = v.id.type === 'Identifier' ? info.decls.get(v.id) : undefined
        if (!kind || !b) continue
        const call = unwrap(v.init)!
        const vault = kind === 'store' && call.arguments[0]?.type === 'ObjectExpression' && call.arguments[0].properties.some((p: Node) => p.type === 'Property' && (p.key.name ?? p.key.value) === 'persist' && p.value.type === 'Literal' && p.value.value === 'vault')
        const runs = [...routeReads].filter(([, set]) => set.has(b)).map(([run]) => run)
        globals.push({ name: b.name, kind, exported: exportedAs.get(b) ?? [], read: serverReads.has(b), ...(runs.length ? { runs } : {}), ...(vault ? { vault: true as const } : {}), start: call.callee.start, end: call.callee.end })
      }
    if (s.type === 'ExportDefaultDeclaration' && s.declaration.type !== 'Identifier') {
      const kind = kindOf(s.declaration)
      if (kind) {
        const call = unwrap(s.declaration)!
        globals.push({ name: 'default', kind, exported: ['default'], read: false, start: call.callee.start, end: call.callee.end })
      }
    }
  }
  const reads = info.bindings.filter((b) => b.kind === 'import' && serverReads.has(b)).map((b) => b.name)
  const runReads = Object.fromEntries([...routeReads].map(([run, set]) => [run, [...set].filter((b) => b.kind === 'import').map((b) => b.name)]).filter(([, names]) => (names as string[]).length))
  return { edges: edgesOf(program), dom, interactive: [...interactive.values()], globals, loads, afterMount, reads, ...(routeReads.size ? { runReads } : {}), functions }
}

/** the boundary facts of a module the compiler does not compile (.js, .ts: stores, the route table) */
export function moduleFacts(file: string, source: string, runs?: RouteSite['runs']): BoundaryFacts | null {
  const program = parseModule(file, source)
  if (!program) return null
  const info = analyze(program)
  const known = (callee: Node) => {
    if (callee.type !== 'Identifier') return null
    const b = info.refs.get(callee)
    return b === null ? (callee.name === 'static' ? 'static' : null) : knownImport(b)
  }
  return boundaryFacts({ program, info, src: source, known, components: new Map(), runs, mount: null })
}
