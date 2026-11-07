/**
 * The program graph of one file (additions §6.3, Phase 8 B1): its nodes and edges, from the
 * compile's own analysis — the scope analysis, the roles the macros assigned, the components, and
 * the reactive reads of graph.ts (one classification per reference, shared with `meta.graph`).
 * Nothing here parses or analyzes again: a compiled file's graph is made from its `Ctx`; a plain
 * module's (`moduleGraph`) from the parse and scope analysis the boundary checks use; a route
 * table's (`routesGraph`) from `compileRoutes`.
 *
 * A file's graph is local: ids have no file part ('' is the module, `Cart`, `Cart.count`), and what
 * another file declares is a `Ref` (an import specifier, the imported name and a member path).
 * `@qatjs/toolchain` joins the files (src/graph/build.js): it resolves the refs, prefixes each id
 * with the file's path from the app (`src/cart.qx#Cart.count`) and writes `graph.json`.
 *
 * **Ids** are names, never positions: a component is its name, a signal `<component>.<name>`, a
 * store field `<store>.<field>`, an event `<component>.emit:<name>`; what has no name of its own is
 * named by what it is and where it hangs — `Cart.effect`, `Cart.{if}`, `Cart.on:click<button>`,
 * `Cart.<p>`, `Cart.provide:Theme` — and the second of a name in a component is `#2`, the third
 * `#3` (counted per name, so an edit elsewhere in the file renames nothing).
 *
 * **Handlers** carry the compiler's write set (what the body assigns or mutates: state, store
 * fields, imported signals) and call set (the loads it reloads or mutates, the forms it submits,
 * the store actions and events it calls). Bodies stay opaque beyond that: a local function the
 * handler calls is followed, nothing else.
 */
import { type Node, childNodes, parents, walk } from './ast'
import { edgesOf, knownImport, parseModule } from './boundary'
import type { Ctx } from './context'
import { classifier, lineIndex } from './graph'
import { isPrimitiveType } from './macros'
import { defaultName } from './modes'
import type { RoutesResult, RouteSite } from './routes'
import { policyUses } from './policy'
import { type Binding, type ScopeInfo, analyze } from './scope'

export type NodeKind =
  | 'module' | 'component' | 'prop' | 'state' | 'derived' | 'load' | 'form' | 'store' | 'action'
  | 'effect' | 'watch' | 'mount' | 'unmount' | 'idle' | 'block' | 'dom' | 'handler' | 'event'
  | 'provide' | 'inject' | 'route' | 'chunk' | 'expose' | 'remote' | 'operation'
export type EdgeKind = 'reads' | 'writes' | 'calls' | 'renders' | 'catches' | 'imports' | 'emits' | 'provides' | 'chunk'

/** what another module declares: `import { name } from spec`, then `.path` */
export interface Ref {
  spec: string
  name: string
  path?: string[]
}
/** a local id ('' is the module), or what another file declares */
export type Endpoint = string | Ref
/** [line, col, endLine, endCol], 1-based */
export type Span = [number, number, number, number]
/** a value domain (additions §6.3): the members, or 'opaque' */
export type Domain = string[] | 'opaque'

export interface FileNode {
  id: string
  kind: NodeKind
  span: Span
  /** what it belongs to (a component, a store, the module ''): absent for the module */
  in?: string
  name?: string
  domain?: Domain
  /** handlers, effects, actions: what the body assigns */
  writes?: Endpoint[]
  /** handlers, effects, actions: the loads, forms, actions and events the body calls */
  calls?: Endpoint[]
  /** provide/inject: the context key */
  token?: Endpoint | { symbol: string }
  /** provide: the value it provides (a store, a signal, a store factory's), which an inject of the same token reads (9c B1) */
  value?: Endpoint
  /** component: its export name */
  exported?: string
  /** dom/handler: the element's tag */
  tag?: string
  /** dom: what is bound on it ('text', attribute names) */
  binds?: string[]
  /** route: its pattern */
  path?: string
  /** store: `store.scoped` (one per provider) */
  scoped?: true
  /** route: the remote it mounts */
  remote?: string
  /** route: its render mode, when written */
  mode?: string
  /** form: the fields it binds; operation (`qatjs api`): its body's fields */
  fields?: string[]
  /** component, route: the permissions it asks for (`can('…')`, @qatjs/policy) */
  permissions?: string[]
  /** operation: each body field's type, whether required, its enum (QX-FORM-SCHEMA-DRIFT) */
  contract?: Record<string, { type: string; required: boolean; enum?: unknown[] }>
  /** route: `page(p, { budget })`, its initial JavaScript limit in bytes (gzip) */
  budget?: number
}

export type FileEdge = [Endpoint, EdgeKind, Endpoint]

/**
 * A component call site, for Phase 10a (f) (D280): the child, the component it is in, and each prop
 * as passed — `[]` a value that never changes (a literal, a constant), the enclosing component's
 * props it is computed from (`label={props.label + '.1'}`: `['label']`), or null for anything that
 * may change. `open`: a spread, so any prop may be passed.
 */
export interface PropSite {
  to: Endpoint
  in: string | null
  props: Record<string, string[] | null>
  open?: true
  /** the tag's local name (10b B1: the import a file may load on first open) */
  tag?: string
  /** 10b B1: inside an `{if}` that is closed when its component is made (see closedAt) */
  closed?: true
}

export interface FileGraph {
  nodes: FileNode[]
  edges: FileEdge[]
  /** export name → local name (a node's id, or a binding's name) */
  exports: Record<string, string>
  /** `export { name } from spec` (`name: '*'`: export * from) */
  reexports: { spec: string; name: string; imported: string }[]
  /** every import, re-export source and literal `import()` */
  imports: { spec: string; dynamic?: true }[]
  /** 10a (f): each component call site (not in graph.json: `qatjs compress` reads it from the file graphs) */
  sites?: PropSite[]
  /** 10a (f): the components used other than as a tag (`<Dynamic component={C}>`, `define('x', C)`) */
  values?: Endpoint[]
  /**
   * 10b B1 (D286): the paths of the default component's `data` (a page's or a layout's route data)
   * read only as an element's whole `innerHTML` or `textContent`: what the server writes there, the
   * browser has — the seed may leave them out
   */
  dataOmit?: string[]
}

const FN = new Set(['ArrowFunctionExpression', 'FunctionExpression', 'FunctionDeclaration'])
const MUTATORS = new Set(['push', 'pop', 'shift', 'unshift', 'splice', 'sort', 'reverse', 'fill', 'copyWithin', 'set', 'update', 'add', 'delete', 'clear'])
const BOOL: Domain = ['false', 'true']
const NULLABLE: Domain = ['null', 'non-null']
const LOAD: Domain = ['idle', 'pending', 'ready', 'error']
const FORM: Domain = ['pristine', 'dirty', 'submitting', 'submitted', 'invalid']
const COMPARE = new Set(['===', '!==', '==', '!=', '<', '>', '<=', '>=', 'in', 'instanceof'])
/** an app module (relative, root-absolute or a package.json `imports` alias), not a package */
export const appSpec = (s: string) => s.startsWith('.') || s.startsWith('/') || s.startsWith('#')

/** a binding's node: its id, and whether member paths name nodes below it (stores, props objects) */
type Local = { id: string; deep: boolean; kind?: NodeKind }

interface Env {
  src: string
  info: ScopeInfo
  parent: (n: Node) => Node | null
  /** the known function a callee names ('store', 'signal', 'state', …), or null */
  known: (callee: Node) => string | null
  local: Map<Binding, Local>
  /** component functions (not followed as local functions) */
  components: Set<Node>
}

class Builder {
  nodes: FileNode[] = []
  edges: FileEdge[] = []
  readonly byId = new Map<string, FileNode>()
  private taken = new Set<string>()
  private edgeKeys = new Set<string>()
  readonly at: (o: number) => { line: number; col: number }
  constructor(src: string) {
    this.at = lineIndex(src)
  }
  span(n: { start: number; end: number }): Span {
    const a = this.at(n.start)
    const b = this.at(n.end)
    return [a.line, a.col, b.line, b.col]
  }
  /** a free id: `base`, else `base#2`, `base#3` … */
  /** the next number of each name taken (2 for the second) */
  private next = new Map<string, number>()
  free(base: string) {
    if (!this.taken.has(base)) return base
    let i = this.next.get(base) ?? 2
    while (this.taken.has(`${base}#${i}`)) i++
    this.next.set(base, i + 1)
    return `${base}#${i}`
  }
  add(base: string, kind: NodeKind, at: { start: number; end: number }, extra?: Omit<FileNode, 'id' | 'kind' | 'span'>): FileNode {
    const id = this.free(base)
    this.taken.add(id)
    const n: FileNode = extra ? Object.assign({ id, kind, span: this.span(at) }, extra) : { id, kind, span: this.span(at) }
    this.nodes.push(n)
    this.byId.set(id, n)
    return n
  }
  edge(from: Endpoint, kind: EdgeKind, to: Endpoint) {
    const k = epKey(from) + '\0' + kind + '\0' + epKey(to)
    if (this.edgeKeys.has(k)) return
    this.edgeKeys.add(k)
    this.edges.push([from, kind, to])
  }
}

const unwrap = (n: Node | null | undefined): Node | null | undefined => {
  while (n && (n.type === 'ParenthesizedExpression' || n.type === 'TSAsExpression' || n.type === 'TSSatisfiesExpression' || n.type === 'TSNonNullExpression')) n = n.expression
  return n
}
const keyName = (p: Node): string | null => (p.type === 'Property' && !p.computed ? (p.key.name ?? (typeof p.key.value === 'string' ? p.key.value : null)) : null)
/** a literal's value (objects, arrays, strings, numbers, booleans, null), else undefined */
function literal(n: Node | null | undefined): any {
  const x = unwrap(n)
  if (!x) return undefined
  if (x.type === 'Literal') return x.value
  if (x.type === 'UnaryExpression' && x.operator === '-' && unwrap(x.argument)?.type === 'Literal') return -unwrap(x.argument)!.value
  if (x.type === 'ArrayExpression') return x.elements.map((e: Node) => literal(e))
  if (x.type === 'ObjectExpression') {
    const o: Record<string, any> = {}
    for (const p of x.properties as Node[]) {
      const k = keyName(p)
      if (k === null) return undefined
      o[k] = literal(p.value)
    }
    return o
  }
  return undefined
}
/** an import binding's specifier and imported name */
function importOf(b: Binding | null | undefined): { spec: string; name: string } | null {
  if (!b || b.kind !== 'import' || b.decl.type !== 'ImportDeclaration') return null
  const sp = b.decl.specifiers.find((s: Node) => s.local === b.id)
  if (!sp) return null
  return { spec: String(b.decl.source.value), name: sp.type === 'ImportDefaultSpecifier' ? 'default' : sp.type === 'ImportNamespaceSpecifier' ? '*' : (sp.imported.name ?? sp.imported.value) }
}
/** a member chain: `a.b.c` → the identifier `a` and ['b', 'c'] (null: not a plain chain) */
function chain(n: Node | null | undefined): { root: Node; path: string[] } | null {
  const path: string[] = []
  let x = unwrap(n)
  while (x?.type === 'MemberExpression' && !x.computed && x.property.type === 'Identifier') path.unshift(x.property.name), (x = unwrap(x.object))
  // (`.tsx` reads a signal by calling it: `user().name` is `user`'s field, as `user.name` is in `.qx`)
  if (x?.type === 'CallExpression' && !x.arguments.length && unwrap(x.callee)?.type === 'Identifier') x = unwrap(x.callee)
  return x?.type === 'Identifier' || x?.type === 'JSXIdentifier' ? { root: x, path } : null
}
/** what a chain names: a local node (with its path when deep), an app module's export, or null */
function resolveChain(env: Env, c: { root: Node; path: string[] } | null): Endpoint | null {
  if (!c) return null
  const b = env.info.refs.get(c.root) ?? env.info.decls.get(c.root)
  if (!b) return null
  const l = env.local.get(b)
  if (l) return l.deep && c.path.length ? `${l.id}.${c.path[0]}` : l.id
  const imp = importOf(b)
  if (imp && appSpec(imp.spec)) return c.path.length ? { spec: imp.spec, name: imp.name, path: c.path.slice(0, 2) } : { spec: imp.spec, name: imp.name }
  return null
}
const epKey = (e: Endpoint) => (typeof e === 'string' ? e : `\u0001${e.spec}\u0001${e.name}\u0001${e.path?.join('\u0001') ?? ''}`)
function pushUnique(list: Endpoint[], e: Endpoint | null) {
  if (e === null || e === undefined) return
  const k = epKey(e)
  if (!list.some((x) => epKey(x) === k)) list.push(e)
}

/** the function a binding holds (`function f() {}`, `const f = () => …`), if it is one */
function functionOf(env: Env, b: Binding | null | undefined): Node | null {
  if (!b) return null
  if (b.kind === 'function' && b.decl.type === 'FunctionDeclaration') return env.components.has(b.decl) ? null : b.decl
  const init = unwrap(b.init)
  return (b.kind === 'const' || b.kind === 'let') && init && FN.has(init.type) && !env.components.has(init) ? init : null
}

/**
 * The write set and call set of code that runs later (a handler, an effect, an action): what it
 * assigns or mutates, and the loads, forms, actions and events it calls. Local functions it calls
 * or passes on are followed; `emitOf` names an `emit('x')` call's event.
 */
function effects(env: Env, root: Node, emitOf: (call: Node) => Endpoint | null): { writes: Endpoint[]; calls: Endpoint[] } {
  const writes: Endpoint[] = []
  const calls: Endpoint[] = []
  const seen = new Set<Node>()
  const visit = (start: Node) => {
    if (seen.has(start)) return
    seen.add(start)
    walk(start, (n) => {
      if (n !== start && env.components.has(n)) return false
      if (n.type.startsWith('TS') && n.type !== 'TSAsExpression' && n.type !== 'TSNonNullExpression' && n.type !== 'TSSatisfiesExpression') return false
      if (n.type === 'AssignmentExpression') pushUnique(writes, resolveChain(env, chain(n.left)))
      else if (n.type === 'UpdateExpression') pushUnique(writes, resolveChain(env, chain(n.argument)))
      else if (n.type === 'CallExpression') {
        const callee = unwrap(n.callee)
        if (callee?.type === 'MemberExpression' && !callee.computed && callee.property.type === 'Identifier') {
          const method = callee.property.name
          const obj = chain(callee.object)
          const b = obj ? env.info.refs.get(obj.root) : null
          const l = b ? env.local.get(b) : undefined
          const kind = l?.kind
          const outside = !!l?.deep || !!(b && importOf(b) && appSpec(importOf(b)!.spec))
          // (a member of an imported object: `api.users.get(…)`, a generated client's operation; kept
          // only where it names a node there, so `cart.items.push` adds nothing here)
          if (outside && obj && obj.path.length && b && importOf(b)) pushUnique(calls, resolveChain(env, chain(callee)))
          if (kind === 'load' && (method === 'reload' || method === 'mutate') && !obj!.path.length) pushUnique(calls, l!.id)
          else if (kind === 'form' && !obj!.path.length) pushUnique(calls, l!.id)
          // (a signal's own writes: `count.set(1)`, `count.update(f)`)
          else if ((method === 'set' || method === 'update') && obj && !obj.path.length) pushUnique(writes, resolveChain(env, obj))
          // a store's action: `cart.add(p)`, `cart.clear()` (an action may be named like a mutator)
          else if (outside && obj && !obj.path.length) pushUnique(calls, resolveChain(env, chain(callee)))
          else if (MUTATORS.has(method)) pushUnique(writes, resolveChain(env, obj))
        } else if (callee?.type === 'Identifier') {
          const b = env.info.refs.get(callee)
          const ev = emitOf(n)
          if (ev) pushUnique(calls, ev)
          else if (b && importOf(b) && appSpec(importOf(b)!.spec)) pushUnique(calls, resolveChain(env, { root: callee, path: [] }))
        }
      } else if (n.type === 'Identifier') {
        // a local function called or passed on (`on:click={add}`, `f.submit(place)`): its body too
        const fn = functionOf(env, env.info.refs.get(n))
        if (fn) visit(fn)
      }
    })
  }
  visit(root)
  return { writes, calls }
}

/** what code reads (a computed's function, a store's derived field): the nodes its chains name */
function reads(env: Env, root: Node): Endpoint[] {
  const out: Endpoint[] = []
  walk(root, (n) => {
    if (n.type === 'Identifier' && env.info.refs.get(n)) {
      let top = n
      for (let p = env.parent(top); p?.type === 'MemberExpression' && p.object === top && !p.computed; p = env.parent(p)) top = p
      pushUnique(out, resolveChain(env, chain(top)))
      return false
    }
    if (n.type === 'MemberExpression') {
      const c = chain(n)
      if (c && env.info.refs.get(c.root)) {
        pushUnique(out, resolveChain(env, c))
        return false
      }
    }
  })
  return out
}

/** a destructured prop's name in the props (`{ a: b }` → a) */
function propKey(b: Binding, parent: (n: Node) => Node | null): string {
  const p = b.id && parent(b.id)
  return p?.type === 'Property' && p.value === b.id && !p.computed ? (p.key.name ?? String(p.key.value)) : b.name
}

/** a primitive keyword type as a domain member: it stands for every value of that kind (D36) */
const KIND: Record<string, string> = { TSNumberKeyword: 'number', TSStringKeyword: 'string', TSBigIntKeyword: 'bigint', TSSymbolKeyword: 'symbol', TSTemplateLiteralType: 'string' }
/** a literal type's kind (`'a'` → string, `1` and `-1` → number), to leave out members a kind covers */
function literalKind(t: Node): string | null {
  const v = t.literal
  if (v?.type === 'TemplateLiteral') return 'string'
  if (v?.type === 'UnaryExpression') return 'number'
  if (v?.type !== 'Literal') return null
  return v.bigint !== undefined && v.bigint !== null ? 'bigint' : typeof v.value
}
/**
 * A primitive-only type's domain (D36: the type argument that makes `state<T>` a plain signal):
 * its members in source order — literals as written, `false`/`true` for boolean, `null` for null,
 * undefined and void, and a kind (`number`, `string`, `bigint`, `symbol`) for a primitive keyword,
 * standing for every value of it. A literal its kind covers is left out (`'a' | string` → `string`).
 */
function primitiveDomain(t: Node, src: string): Domain {
  const members: string[] = []
  /** literal members → their kind */
  const kindOf = new Map<string, string | null>()
  const add = (m: string) => members.includes(m) || members.push(m)
  const visit = (x: Node): void => {
    if (x.type === 'TSParenthesizedType') return visit(x.typeAnnotation)
    if (x.type === 'TSUnionType') return (x.types as Node[]).forEach(visit)
    if (x.type === 'TSBooleanKeyword') return add('false'), void add('true')
    if (x.type === 'TSNullKeyword' || x.type === 'TSUndefinedKeyword' || x.type === 'TSVoidKeyword') return void add('null')
    if (x.type === 'TSLiteralType') {
      const v = x.literal
      if (v?.type === 'Literal' && typeof v.value === 'boolean') return void add(String(v.value))
      const text = src.slice(x.start, x.end)
      kindOf.set(text, literalKind(x))
      return void add(text)
    }
    const k = KIND[x.type]
    if (k) add(k)
  }
  visit(t)
  const out = members.filter((m) => {
    const k = kindOf.get(m)
    return !(k && members.includes(k))
  })
  // (`never` holds nothing: there is no member to name)
  return out.length ? out : 'opaque'
}

/** a type's value domain: a primitive-only type's members (D36); a union with null or undefined, null | non-null; else opaque */
function typeDomain(t: Node | undefined, src: string): Domain {
  if (!t) return 'opaque'
  if (isPrimitiveType(t)) return primitiveDomain(t, src)
  if (t.type === 'TSUnionType' && (t.types as Node[]).some((m) => m.type === 'TSNullKeyword' || m.type === 'TSUndefinedKeyword')) return NULLABLE
  return 'opaque'
}
const isBoolExpr = (e: Node | null | undefined): boolean => {
  e = unwrap(e)
  if (!e) return false
  if (e.type === 'Literal') return typeof e.value === 'boolean'
  if (e.type === 'UnaryExpression') return e.operator === '!'
  if (e.type === 'BinaryExpression') return COMPARE.has(e.operator)
  if (e.type === 'LogicalExpression') return e.operator !== '??' && isBoolExpr(e.left) && isBoolExpr(e.right)
  return false
}
/** a literal expression as a domain member (`'a'`, `3`, `true`, `null`), or null */
function literalMember(e: Node | null | undefined, src: string): string | null {
  e = unwrap(e)
  if (e?.type === 'Literal') return e.value === null ? 'null' : typeof e.value === 'boolean' ? String(e.value) : src.slice(e.start, e.end)
  if (e?.type === 'Identifier' && e.name === 'undefined') return 'null'
  if (e?.type === 'UnaryExpression' && e.operator === '-' && e.argument.type === 'Literal' && typeof e.argument.value === 'number') return src.slice(e.start, e.end)
  return null
}
/** a value's domain from its expression (9c B1): a comparison or negation is boolean, a literal its own member, a conditional the union of its branches, a prop its type's members, `a ?? b` a's members with b for null */
function exprDomain(e: Node | null | undefined, src: string, propOf: (e: Node) => Domain | null, widen = false): Domain {
  e = unwrap(e)
  if (!e) return 'opaque'
  if (isBoolExpr(e)) return BOOL
  const lit = literalMember(e, src)
  if (lit === 'null') return NULLABLE
  // (a state's first value widens to its kind, as TypeScript types `let`: state(0) holds any number)
  if (lit) return widen && !/^(true|false)$/.test(lit) ? [/^['"`]/.test(lit) ? 'string' : 'number'] : [lit]
  const prop = propOf(e)
  if (prop) return prop
  // (a literal its kind covers is left out, as in a type: `string | 'x'` → string)
  const covered = (m: string, all: string[]) => (/^['"`]/.test(m) && all.includes('string')) || (/^-?\d/.test(m) && all.includes('number'))
  const union = (a: Domain, b: Domain): Domain => {
    if (a === 'opaque' || b === 'opaque') return 'opaque'
    const all = [...a, ...b.filter((m) => !a.includes(m))]
    return all.filter((m) => !covered(m, all))
  }
  if (e.type === 'ConditionalExpression') return union(exprDomain(e.consequent, src, propOf, widen), exprDomain(e.alternate, src, propOf, widen))
  if (e.type === 'LogicalExpression' && e.operator === '??') {
    const a = exprDomain(e.left, src, propOf, widen)
    return a === 'opaque' || !a.includes('null') ? a : union(a.filter((m) => m !== 'null'), exprDomain(e.right, src, propOf, widen))
  }
  return 'opaque'
}
/** a signal's domain from its declaration (`state(false)`, `state<'a' | 'b'>('a')`, `derived(a > b)`, `state(!!props.open)`) */
function domainOf(kind: NodeKind, call: Node | null | undefined, src: string, propOf: (e: Node) => Domain | null = () => null): Domain {
  if (kind === 'load') return LOAD
  if (kind === 'form') return FORM
  if (!call || call.type !== 'CallExpression') return 'opaque'
  if (kind === 'derived') {
    const a = unwrap(call.arguments[0])
    return exprDomain(a && FN.has(a.type) ? (a.body.type === 'BlockStatement' ? null : a.body) : a, src, propOf)
  }
  const t = call.typeArguments?.params?.[0]
  if (t) return typeDomain(t, src)
  return exprDomain(call.arguments[0], src, propOf, true)
}

/** the props' declared types (9c B1): the component parameter's annotation — a type literal, or an intersection with one — name → its type and whether it is optional */
function propTypes(param: Node | undefined, local: (name: string) => Node | null): Map<string, { type: Node | undefined; optional: boolean }> {
  const out = new Map<string, { type: Node | undefined; optional: boolean }>()
  const members = (list: Node[]) => {
    for (const m of list) if (m.type === 'TSPropertySignature' && !m.computed && (m.key?.type === 'Identifier' || m.key?.type === 'Literal')) out.set(m.key.name ?? String(m.key.value), { type: m.typeAnnotation?.typeAnnotation, optional: !!m.optional })
  }
  const seen = new Set<Node>()
  const visit = (t: Node | undefined): void => {
    if (!t || seen.has(t)) return
    seen.add(t)
    if (t.type === 'TSParenthesizedType') return visit(t.typeAnnotation)
    if (t.type === 'TSIntersectionType') return (t.types as Node[]).forEach(visit)
    if (t.type === 'TSTypeLiteral') return members(t.members)
    // (a type of this file, by name: `interface FieldProps { … }`, `type P = { … }`)
    if (t.type === 'TSTypeReference' && t.typeName?.type === 'Identifier' && !t.typeArguments) {
      const d = local(t.typeName.name)
      if (d?.type === 'TSInterfaceDeclaration') return members(d.body.body)
      if (d?.type === 'TSTypeAliasDeclaration') return visit(d.typeAnnotation)
    }
  }
  visit(param?.typeAnnotation?.typeAnnotation)
  return out
}
/** a prop's domain from its declared type (an optional prop may also be absent: null); a type alias of this file is followed */
function propDomain(t: { type: Node | undefined; optional: boolean } | undefined, src: string, local: (name: string) => Node | null = () => null): Domain {
  if (!t) return 'opaque'
  let ty = t.type
  for (let i = 0; i < 5 && ty?.type === 'TSTypeReference' && ty.typeName?.type === 'Identifier' && !ty.typeArguments; i++) {
    const d = local(ty.typeName.name)
    if (d?.type !== 'TSTypeAliasDeclaration') break
    ty = d.typeAnnotation
  }
  const d = typeDomain(ty, src)
  return d === 'opaque' || !t.optional || d.includes('null') || d === NULLABLE ? d : [...d, 'null']
}

/** the value a `store({ state })` field starts with → its domain */
function literalDomain(v: Node | null | undefined): Domain {
  v = unwrap(v)
  if (v?.type === 'Literal' && typeof v.value === 'boolean') return BOOL
  if (v?.type === 'Literal' && v.value === null) return NULLABLE
  return 'opaque'
}

/**
 * Module scope: stores (`store()`, `store.scoped()`, a factory returning one), module signals
 * (`signal()`, `computed()`, `.qx` module `state`/`derived`), exports, re-exports and imports.
 */
function moduleScope(env: Env, program: Node, g: Builder, exportName: (b: Binding) => string | null, dynamic: string[] | null): Pick<FileGraph, 'exports' | 'reexports' | 'imports'> {
  const storeCall = (init: Node | null | undefined): { call: Node; scoped: boolean } | null => {
    let c = unwrap(init)
    // a factory: `() => store.scoped({ … })`
    if (c && FN.has(c.type) && c.body.type !== 'BlockStatement') c = unwrap(c.body)
    if (c?.type !== 'CallExpression') return null
    const callee = unwrap(c.callee)
    if (callee?.type === 'MemberExpression' && !callee.computed && callee.property.name === 'scoped' && env.known(callee.object) === 'store') return { call: c, scoped: true }
    return callee && env.known(callee) === 'store' ? { call: c, scoped: false } : null
  }
  const decls: { b: Binding; name: string; init: Node; at: Node }[] = []
  for (const s of program.body as Node[]) {
    const d = s.type === 'ExportNamedDeclaration' ? s.declaration : s
    if (d?.type === 'VariableDeclaration')
      for (const v of d.declarations) {
        const b = v.id.type === 'Identifier' ? env.info.decls.get(v.id) : undefined
        if (b && v.init) decls.push({ b, name: b.name, init: v.init, at: v })
      }
  }
  /** stores first: a signal's reads may name a store's fields */
  const later: (() => void)[] = []
  const store = (name: string, call: Node, scoped: boolean, at: Node, b: Binding | null) => {
    const node = g.add(name, 'store', at, { in: '', ...(scoped ? { scoped: true as const } : {}) })
    if (b) env.local.set(b, { id: node.id, deep: true, kind: 'store' })
    const def = unwrap(call.arguments[0])
    if (def?.type !== 'ObjectExpression') return
    for (const group of def.properties as Node[]) {
      const k = keyName(group)
      const v = unwrap(group.value)
      if (v?.type !== 'ObjectExpression' || !k) continue
      for (const p of v.properties as Node[]) {
        const f = keyName(p)
        if (!f) continue
        if (k === 'state') g.add(`${node.id}.${f}`, 'state', p, { in: node.id, domain: literalDomain(p.value) })
        else if (k === 'derived' || k === 'actions') {
          const fn = unwrap(p.value)
          const field = g.add(`${node.id}.${f}`, k === 'derived' ? 'derived' : 'action', p, { in: node.id, ...(k === 'derived' ? { domain: fn && FN.has(fn.type) && fn.body.type !== 'BlockStatement' && isBoolExpr(fn.body) ? BOOL : 'opaque' } : {}) })
          if (!fn || !FN.has(fn.type)) continue
          later.push(() => {
            // (the first parameter is the store's state: `s.items` is the field)
            const s = fn.params[0]?.type === 'Identifier' ? env.info.decls.get(fn.params[0]) : undefined
            if (s) env.local.set(s, { id: node.id, deep: true, kind: 'store' })
            if (k === 'derived') for (const r of reads(env, fn.body)) if (epKey(r) !== field.id) g.edge(field.id, 'reads', r)
            if (k === 'actions') {
              const e = effects(env, fn.body, () => null)
              if (e.writes.length) field.writes = e.writes
              if (e.calls.length) field.calls = e.calls
            }
          })
        }
      }
    }
  }
  for (const d of decls) {
    const s = storeCall(d.init)
    if (s) store(d.name, s.call, s.scoped, d.at, d.b)
  }
  for (const s of program.body as Node[])
    if (s.type === 'ExportDefaultDeclaration') {
      const c = storeCall(s.declaration)
      if (c) store('default', c.call, c.scoped, s, null)
    }
  for (const d of decls) {
    if (env.local.has(d.b)) continue
    const c = unwrap(d.init)
    if (c?.type !== 'CallExpression') continue
    const k = env.known(unwrap(c.callee)!)
    const role = d.b.role?.type
    const kind: NodeKind | null = k === 'signal' || role === 'state' ? 'state' : k === 'computed' || role === 'derived' ? 'derived' : null
    if (!kind) continue
    const node = g.add(d.name, kind, d.at, { in: '', domain: domainOf(kind, c, env.src) })
    env.local.set(d.b, { id: node.id, deep: false, kind })
    if (k === 'computed' && c.arguments[0]) later.push(() => reads(env, c.arguments[0]).forEach((r) => epKey(r) !== node.id && g.edge(node.id, 'reads', r)))
  }
  // a generated client (`qatjs api`): `export const api = { users: { get: operation('users.get', 'GET',
  // '/users/{id}', …) } }` — each operation a node (`api.users.get`), what handlers and loads call
  for (const d of decls) {
    const o = unwrap(d.init)
    if (env.local.has(d.b) || o?.type !== 'ObjectExpression') continue
    for (const ns of o.properties as Node[]) {
      const nk = ns.type === 'Property' ? keyName(ns) : null
      const nv = nk ? unwrap(ns.value) : null
      if (!nk || nv?.type !== 'ObjectExpression') continue
      for (const op of nv.properties as Node[]) {
        const ok = op.type === 'Property' ? keyName(op) : null
        const c = ok ? unwrap(op.value) : null
        const callee = c?.type === 'CallExpression' ? unwrap(c.callee) : null
        if (!ok || callee?.type !== 'Identifier' || callee.name !== 'operation') continue
        const [, m, path] = c!.arguments as Node[]
        g.add(`${d.name}.${nk}.${ok}`, 'operation', op, { in: '', ...(m?.type === 'Literal' && path?.type === 'Literal' ? { name: `${m.value} ${path.value}` } : {}) })
      }
    }
  }
  // (and each operation's form, `export const UsersCreateForm = { op: 'users.create', fields: {…} }`:
  // its fields and their rules on the operation's node)
  for (const d of decls) {
    const v = literal(d.init)
    if (!d.name.endsWith('Form') || !v || typeof v.op !== 'string' || !v.fields || typeof v.fields !== 'object') continue
    const n = g.nodes.find((x) => x.kind === 'operation' && x.id.endsWith('.' + v.op))
    if (!n) continue
    n.fields = Object.keys(v.fields)
    n.contract = Object.fromEntries(Object.entries(v.fields as Record<string, any>).map(([k, r]) => [k, { type: r.type ?? (r.enum ? 'enum' : 'text'), required: !!r.required, ...(r.enum ? { enum: r.enum } : {}) }]))
  }
  for (const f of later) f()

  // exports: name → the node's id or the binding's name
  const exports: Record<string, string> = {}
  const reexports: FileGraph['reexports'] = []
  const localName = (b: Binding | null | undefined, fallback: string) => (b ? (env.local.get(b)?.id ?? exportName(b) ?? b.name) : fallback)
  for (const s of program.body as Node[]) {
    if (s.type === 'ExportNamedDeclaration' && s.exportKind !== 'type') {
      if (s.source) {
        for (const sp of s.specifiers ?? []) reexports.push({ spec: String(s.source.value), name: sp.exported.name ?? sp.exported.value, imported: sp.local.name ?? sp.local.value })
        continue
      }
      const d = s.declaration
      if (d?.type === 'VariableDeclaration') for (const v of d.declarations) v.id.type === 'Identifier' && (exports[v.id.name] = localName(env.info.decls.get(v.id), v.id.name))
      else if (d?.id) exports[d.id.name] = localName(env.info.decls.get(d.id), d.id.name)
      for (const sp of s.specifiers ?? []) if (sp.local.type === 'Identifier') exports[sp.exported.name ?? sp.exported.value] = localName(env.info.refs.get(sp.local), sp.local.name)
    }
    if (s.type === 'ExportAllDeclaration' && s.exportKind !== 'type' && !s.exported) reexports.push({ spec: String(s.source.value), name: '*', imported: '*' })
    if (s.type === 'ExportDefaultDeclaration') {
      const d = unwrap(s.declaration)
      if (d?.type === 'Identifier') exports.default = localName(env.info.refs.get(d), d.name)
      else if (d?.id) exports.default = localName(env.info.decls.get(d.id), d.id.name)
      else if (g.nodes.some((n) => n.id === 'default')) exports.default = 'default'
    }
  }
  const imports: FileGraph['imports'] = []
  const seen = new Set<string>()
  const add = (spec: string, dyn: boolean) => {
    const k = spec + (dyn ? '\0d' : '')
    if (seen.has(k)) return
    seen.add(k)
    imports.push(dyn ? { spec, dynamic: true } : { spec })
  }
  if (dynamic) {
    // (a compiled file: its statements, and the literal `import()`s its compile found — no walk)
    for (const s of program.body as Node[]) {
      if (s.type === 'ImportDeclaration' && s.importKind !== 'type' && !(s.specifiers.length && s.specifiers.every((x: Node) => x.importKind === 'type'))) add(String(s.source.value), false)
      else if ((s.type === 'ExportNamedDeclaration' || s.type === 'ExportAllDeclaration') && s.source && s.exportKind !== 'type') add(String(s.source.value), false)
    }
    for (const d of dynamic) add(d, true)
  } else for (const e of edgesOf(program)) if (!e.type) add(e.spec, e.dynamic)
  return { exports, reexports, imports }
}

/** a component used in JSX (`meta.usages`): local name, where, its `on:`/`bind:` names, `ref`, attributes */
export interface Usage {
  name: string
  start: number
  end: number
  events: string[]
  binds: string[]
  ref: boolean
  attrs: { key: string; start: number; end: number }[]
}

/** TS nodes that hold a value expression (the rest are types, which hold nothing the walk wants) */
const TS_VALUE = new Set(['TSAsExpression', 'TSSatisfiesExpression', 'TSNonNullExpression', 'TSInstantiationExpression', 'TSParameterProperty', 'TSExportAssignment', 'TSEnumDeclaration'])
const SITE = new Set(['CallExpression', 'QxIf', 'QxFor', 'QxSwitch', 'QxTry'])
const sitesOf = new WeakMap<Ctx, { usages: Usage[]; at: { node: Node; comp: Node }[] }>()

/**
 * One walk of a compiled file, after its transforms: the components used in JSX (`meta.usages`,
 * for the cross-file checks), and in each component the calls, blocks and elements the program
 * graph is made from. Once per compile (the compile's usages and its program graph share it).
 */
export function collectSites(ctx: Ctx): { usages: Usage[]; at: { node: Node; comp: Node }[] } {
  const hit = sitesOf.get(ctx)
  if (hit) return hit
  const usages: Usage[] = []
  const at: { node: Node; comp: Node }[] = []
  const comps = ctx.components
  const visit = (n: Node, comp: Node | null): void => {
    const t = n.type
    if (t.charCodeAt(0) === 84 && t.startsWith('TS') && !TS_VALUE.has(t)) return
    if (comps.has(n)) comp = n
    if (t === 'JSXElement') {
      const name = n.openingElement.name
      if (name.type === 'JSXIdentifier' && /^[A-Z]/.test(name.name)) {
        const attrs = n.openingElement.attributes.filter((a: Node) => a.type === 'JSXAttribute')
        // (an event as written: `on:update:open` is scanned as `on:update-open`, TSX names having one colon)
        const ns = (k: string) => attrs.filter((a: Node) => a.name.type === 'JSXNamespacedName' && a.name.namespace.name === k).map((a: Node) => (k === 'on' && ctx.scanned.eventNames?.get(a.name.start)?.slice(3)) || a.name.name.name)
        usages.push({
          name: name.name,
          start: name.start,
          end: name.end,
          events: ns('on'),
          binds: ns('bind'),
          ref: attrs.some((a: Node) => a.name.type === 'JSXIdentifier' && a.name.name === 'ref'),
          attrs: attrs.map((a: Node) => ({ key: a.name.type === 'JSXNamespacedName' ? `${a.name.namespace.name}:${a.name.name.name}` : a.name.name, start: a.start, end: a.end })),
        })
      }
      if (comp) at.push({ node: n, comp })
    } else if (comp && SITE.has(t)) at.push({ node: n, comp })
    const kids = childNodes(n)
    for (let i = 0; i < kids.length; i++) visit(kids[i], comp)
  }
  visit(ctx.program, null)
  const out = { usages, at }
  sitesOf.set(ctx, out)
  return out
}

/** the file graph of a compiled `.qx`/`.tsx` file (`compile(…, { program: true })` → `meta.program`) */
export function programGraph(ctx: Ctx, dynamic: string[] = [], ids?: Map<number, string>): FileGraph {
  const g = new Builder(ctx.src)
  const parent = (n: Node) => ctx.printer.parentOf(n)
  const known = (c: Node) => {
    if (c?.type !== 'Identifier') return null
    const t = ctx.target(c)
    if (t) return t
    return knownImport(ctx.info.refs.get(c))
  }
  const env: Env = { src: ctx.src, info: ctx.info, parent, known, local: new Map(), components: new Set(ctx.components.keys()) }
  const classify = classifier(ctx)
  const compName = (fn: Node) => {
    const n = ctx.components.get(fn)!.name
    return n === 'default' ? defaultName(ctx.file) : n
  }
  const tagOf = (el: Node): string => {
    const n = el.openingElement?.name
    const t = n?.type === 'JSXIdentifier' ? n.name : n?.type === 'JSXNamespacedName' ? `${n.namespace.name}:${n.name.name}` : n ? ctx.src.slice(n.start, n.end) : 'fragment'
    return t.replace(/\./g, '_')
  }
  const attrName = (a: Node) => (a.name.type === 'JSXNamespacedName' ? `${a.name.namespace.name}:${a.name.name.name}` : a.name.name)

  g.add('', 'module', { start: 0, end: ctx.src.length })
  // component functions → their ids; the bindings that name a component (`<Child>` in this file)
  const compId = new Map<Node, string>()
  const compOfBinding = new Map<Binding, string>()
  for (const [fn, meta] of ctx.components) {
    const name = compName(fn)
    const node = g.add(name, 'component', fn, { in: '', ...(meta.exported ? { exported: meta.exported } : {}) })
    // (the permissions it asks for, `can('orders.cancel')`: `qatjs check --policy`)
    const perms = [...new Set(policyUses(ctx.program).filter((u) => u.node.start >= fn.start && u.node.end <= fn.end).map((u) => u.name))]
    if (perms.length) node.permissions = perms
    compId.set(fn, node.id)
    const decl = parent(fn)
    const id = fn.id ?? (decl?.type === 'VariableDeclarator' ? decl.id : null)
    const b = id ? ctx.info.decls.get(id) : undefined
    if (b) compOfBinding.set(b, node.id)
  }
  const exportName = (b: Binding) => compOfBinding.get(b) ?? null
  const mod = moduleScope(env, ctx.program, g, exportName, dynamic)
  for (const [fn, meta] of ctx.components) if (meta.exported) mod.exports[meta.exported] = compId.get(fn)!

  /** the component function a node is in (nearest), or null */
  const ranges = [...compId.keys()].sort((a, b) => b.start - a.start)
  const homeOf = (n: Node): Node | null => {
    // (the innermost component whose function holds the position: the last-starting one that does)
    for (const f of ranges) if (f.start <= n.start && n.end <= f.end) return f
    return null
  }
  /** `<Child>`: the child component, here or imported */
  const childOf = (el: Node): Endpoint | null => {
    const name = el.openingElement?.name
    if (name?.type !== 'JSXIdentifier' || !/^[A-Z]/.test(name.name)) return null
    const b = ctx.info.refs.get(name)
    if (!b) return null
    const local = compOfBinding.get(b)
    if (local) return local
    const imp = importOf(b)
    return imp && appSpec(imp.spec) ? { spec: imp.spec, name: imp.name } : null
  }
  const below = (e: Endpoint, seg: string): Endpoint => (typeof e === 'string' ? `${e}.${seg}` : { ...e, path: [...(e.path ?? []), seg] })

  // the nodes the read sites hang on
  const siteNode = new Map<Node, string>()
  const domNodes = new Map<Node, FileNode>()
  const dom = (el: Node, comp: string, bind: string) => {
    let n = domNodes.get(el)
    if (!n) {
      const at = el.type === 'JSXElement' ? el.openingElement : el
      const tag = el.type === 'JSXElement' ? tagOf(el) : 'text'
      n = g.add(`${comp}.<${tag}>`, 'dom', at, { in: comp, tag, binds: [bind] })
      domNodes.set(el, n)
      if (el.type === 'JSXElement') ids?.set(el.start, n.id)
    } else if (!n.binds!.includes(bind)) n.binds!.push(bind)
    return n.id
  }

  /** each component load and its function: what the function calls (a generated client's operation) */
  const loadFns: [FileNode, Node | null][] = []
  for (const [fn] of ctx.components) {
    const comp = compId.get(fn)!
    const meta = ctx.components.get(fn)!
    const mine = (b: Binding) => {
      for (let s: any = b.scope; s; s = s.parent) if (s.node === fn) return true
      return false
    }
    // props: destructured (a role each), or the props object (its member names); each prop's domain from its declared type
    const param = fn.params[0]
    /** a type declared in this file (exported or not), by name */
    const local = (name: string): Node | null => {
      for (const st of ctx.program.body as Node[]) {
        const d = st.type === 'ExportNamedDeclaration' ? st.declaration : st
        if ((d?.type === 'TSInterfaceDeclaration' || d?.type === 'TSTypeAliasDeclaration') && d.id?.name === name) return d
      }
      return null
    }
    const types = propTypes(param, local)
    /** `props.x` (or a destructured prop) → that prop's domain */
    const propOf = (e: Node): Domain | null => {
      const u = unwrap(e)
      if (u?.type === 'MemberExpression' && !u.computed && u.object.type === 'Identifier' && param?.type === 'Identifier' && ctx.info.refs.get(u.object) === ctx.info.decls.get(param)) return propDomain(types.get(u.property.name), ctx.src, local)
      if (u?.type === 'Identifier') {
        const b = ctx.info.refs.get(u)
        if (b?.role?.type === 'prop') return propDomain(types.get(propKey(b, parent)), ctx.src, local)
      }
      return null
    }
    if (param?.type === 'Identifier') {
      const b = ctx.info.decls.get(param)
      if (b) {
        env.local.set(b, { id: comp, deep: true, kind: 'prop' })
        const names: string[] = []
        for (const r of b.references) {
          const p = parent(r)
          if (p?.type === 'MemberExpression' && p.object === r && !p.computed && !names.includes(p.property.name)) names.push(p.property.name)
        }
        for (const nm of names) g.add(`${comp}.${nm}`, 'prop', param, { in: comp, domain: propDomain(types.get(nm), ctx.src, local) })
      }
    }
    for (const b of ctx.info.bindings) {
      if (!mine(b)) continue
      const role = b.role?.type
      const init = unwrap(b.init)
      let kind: NodeKind | null = role === 'state' || role === 'derived' || role === 'load' || role === 'prop' ? role : null
      if (!kind && init?.type === 'CallExpression') {
        const imp = importOf(init.callee.type === 'Identifier' ? ctx.info.refs.get(init.callee) : null)
        if (imp?.spec === '@qatjs/form' && imp.name === 'form') kind = 'form'
        // (the router's `query('page', 1)`: a signal bound to the URL)
        else if (imp?.spec === '@qatjs/router' && imp.name === 'query') kind = 'state'
      }
      if (!kind) continue
      const at = role === 'prop' ? b.id : (parent(b.id) ?? b.id)
      const node = g.add(`${comp}.${b.name}`, kind, at, { in: comp, domain: role === 'prop' ? propDomain(types.get(propKey(b, parent)), ctx.src, local) : domainOf(kind, init, ctx.src, propOf) })
      env.local.set(b, { id: node.id, deep: false, kind })
      if (init) siteNode.set(init, node.id)
      if (kind === 'load' && init?.type === 'CallExpression') loadFns.push([node, unwrap(init.arguments[0]) ?? null])
      if (kind === 'form' && init?.type === 'CallExpression') {
        // a form of an operation (`form(api.users.create)`, Phase 9a B2): it calls it; and the
        // fields the component binds (`f.field('email')`), for QX-FORM-UNKNOWN-FIELD and drift
        const a = chain(init.arguments[0])
        const target = a?.path.length && importOf(ctx.info.refs.get(a.root)) ? resolveChain(env, a) : null
        if (target) node.calls = [target]
        const fields: string[] = []
        for (const r of b.references) {
          const m = parent(r)
          const call = m?.type === 'MemberExpression' && m.object === r && !m.computed && m.property.name === 'field' ? parent(m) : null
          const arg = call?.type === 'CallExpression' && call.callee === m ? unwrap(call.arguments[0]) : null
          if (arg?.type === 'Literal' && typeof arg.value === 'string' && !fields.includes(arg.value)) fields.push(arg.value)
        }
        if (fields.length) node.fields = fields
      }
    }
    // declared events
    for (const ev of meta.emits?.keys() ?? []) g.add(`${comp}.emit:${ev}`, 'event', fn, { in: comp })
  }

  for (const [node, fn] of loadFns) {
    if (!fn || !FN.has(fn.type)) continue
    const e = effects(env, fn.body, () => null)
    if (e.calls.length) node.calls = e.calls
  }

  // the component bodies: effects, blocks, handlers, renders, provide/inject
  const emitOf = (comp: string) => (call: Node): Endpoint | null => {
    const c = unwrap(call.callee)
    const b = c?.type === 'Identifier' ? ctx.info.refs.get(c) : null
    if (b?.role?.type !== 'emit') return null
    const a = call.arguments[0]
    return a?.type === 'Literal' && typeof a.value === 'string' ? `${comp}.emit:${a.value}` : null
  }
  const tokenOf = (t: Node | undefined): FileNode['token'] | null => {
    const u = unwrap(t)
    if (!u) return null
    if (u.type === 'CallExpression' && u.callee.type === 'MemberExpression' && u.callee.object.name === 'Symbol' && u.callee.property.name === 'for' && u.arguments[0]?.type === 'Literal') return { symbol: String(u.arguments[0].value) }
    const c = chain(u)
    if (!c) return null
    const b = ctx.info.refs.get(c.root)
    if (!b) return null
    const imp = importOf(b)
    if (imp) return appSpec(imp.spec) ? (c.path.length ? { spec: imp.spec, name: imp.name, path: c.path } : { spec: imp.spec, name: imp.name }) : null
    // (a module-scope key of this file)
    return b.scope.node === ctx.program ? [b.name, ...c.path].join('.') : null
  }
  const writesOf = (node: FileNode, body: Node | null | undefined, comp: string) => {
    if (!body) return
    const e = effects(env, body, emitOf(comp))
    if (e.writes.length) node.writes = e.writes
    if (e.calls.length) node.calls = e.calls
  }
  for (const { node: n, comp: fn } of collectSites(ctx).at) {
    const comp = compId.get(fn)!
    if (n.type === 'CallExpression') {
      const k = known(unwrap(n.callee)!)
      if (k === 'effect' || k === 'watch' || k === 'mount' || k === 'unmount' || k === 'idle') {
        const node = g.add(`${comp}.${k}`, k, n, { in: comp })
        siteNode.set(n, node.id)
        const cb = unwrap(n.arguments[k === 'watch' ? 1 : 0])
        writesOf(node, cb && FN.has(cb.type) ? cb.body : cb, comp)
      } else if (k === 'provide' || k === 'inject') {
        const token = tokenOf(n.arguments[0])
        const label = token ? (typeof token === 'string' ? token : 'symbol' in token ? token.symbol : [token.name === 'default' ? token.spec.replace(/^.*\//, '').replace(/\..*$/, '') : token.name, ...(token.path ?? [])].join('.')) : '?'
        // (the provided value: a store or signal by name, or the store a factory call makes — provide(View, viewStore()))
        const v = k === 'provide' ? unwrap(n.arguments[1]) : null
        const value = v ? (resolveChain(env, chain(v)) ?? (v.type === 'CallExpression' ? resolveChain(env, chain(unwrap(v.callee)!)) : null)) : null
        g.add(`${comp}.${k}:${label.replace(/[#.\s]/g, '_')}`, k, n, { in: comp, ...(token ? { token } : {}), ...(value ? { value } : {}) })
      }
    } else if (n.type === 'JSXElement') {
      const child = childOf(n)
      if (child) g.edge(comp, 'renders', child)
      for (const a of n.openingElement.attributes as Node[]) {
        if (a.type !== 'JSXAttribute' || a.name.type !== 'JSXNamespacedName') continue
        const ns = a.name.namespace.name
        if (ns !== 'on' && ns !== 'bind') continue
        const tag = tagOf(n)
        const node = g.add(`${comp}.${attrName(a)}<${tag}>`, 'handler', a, { in: comp, tag })
        ids?.set(a.start, node.id)
        const v = a.value?.type === 'JSXExpressionContainer' ? unwrap(a.value.expression) : null
        if (ns === 'bind') {
          const w = resolveChain(env, chain(v))
          if (w) node.writes = [w]
        } else if (v) writesOf(node, FN.has(v.type) ? v.body : v, comp)
        // an event of a child component: the child's emit reaches this handler
        if (child) g.edge(below(child, `emit:${ns === 'bind' ? 'update:' + a.name.name.name : a.name.name.name}`), 'emits', node.id)
      }
    } else {
      const what = n.type === 'QxIf' ? 'if' : n.type === 'QxFor' ? 'for' : n.type === 'QxSwitch' ? 'switch' : 'try'
      siteNode.set(n, g.add(`${comp}.{${what}}`, 'block', { start: n.start, end: n.start + 1 }, { in: comp }).id)
    }
  }
  // events emitted without a declaration (`emits()` with a non-literal type): their nodes
  for (const n of [...g.nodes])
    for (const c of n.calls ?? [])
      if (typeof c === 'string' && /\.emit:/.test(c) && !g.nodes.some((x) => x.id === c)) {
        const comp = c.slice(0, c.indexOf('.emit:'))
        g.add(c, 'event', { start: 0, end: 0 }, { in: comp }).span = g.byId.get(comp)!.span
      }

  // reactive reads: each reference of a node's binding (or an app module's import), by where it is read
  const reader = (site: ReturnType<typeof classify>, home: Node | null): Endpoint | null => {
    if (!site) return null
    const { reader: r, site: at } = site
    const comp = home ? compId.get(home)! : null
    switch (r.kind) {
      case 'text':
      case 'attribute':
        return at && comp ? dom(at, comp, r.kind === 'text' ? 'text' : (r.name ?? 'attribute')) : null
      case 'block':
      case 'derived':
      case 'load':
      case 'effect':
      case 'watch':
        return at ? (siteNode.get(at) ?? null) : null
      case 'prop': {
        const child = at ? childOf(at) : null
        // (`bind:value={x}` on a component: its prop `value`)
        return child && r.name ? below(child, r.name.replace(/^bind:/, '')) : null
      }
      default:
        return null
    }
  }
  // (in source order: a bound DOM node's number is its place among its component's)
  const refs: Node[] = []
  for (const b of ctx.info.bindings) {
    const l = env.local.get(b)
    const imp = l ? null : importOf(b)
    if (!l && !(imp && appSpec(imp.spec))) continue
    if (compOfBinding.has(b)) continue
    for (const ref of b.references) if (ref.type !== 'JSXIdentifier') refs.push(ref)
  }
  refs.sort((a, b) => a.start - b.start)
  for (const ref of refs) {
    const home = homeOf(ref)
    const from = reader(classify(ref, home), home)
    if (from === null) continue
    let top = ref
    for (let p = parent(top); p?.type === 'MemberExpression' && p.object === top && !p.computed; p = parent(p)) top = p
    const to = resolveChain(env, chain(top))
    if (to !== null && epKey(to) !== epKey(from)) g.edge(from, 'reads', to)
  }
  const { sites, values } = propSites(ctx, childOf, compOfBinding, compId, homeOf)
  const omit = dataOmit(ctx)
  return { nodes: g.nodes, edges: g.edges, ...mod, ...(sites.length ? { sites } : {}), ...(values.length ? { values } : {}), ...(omit.length ? { dataOmit: omit } : {}) }
}

/**
 * 10b B1 (D284): is `el` inside an `{if}` branch that is closed when component `fn` is made, and on
 * the server — the first branch, whose test is a state of `fn` that starts falsy (`false`, `null`,
 * `0`, `''`, nothing) and is written only inside functions (handlers, effects), never in setup;
 * or `a && b` with such an `a`. What such a branch renders is wanted on first open, not at first paint.
 */
export function closedAt(ctx: Ctx, el: Node, fn: Node): boolean {
  const parent = (n: Node) => ctx.printer.parentOf(n)
  const closedTest = (t: Node | null | undefined): boolean => {
    if (!t) return false
    if (t.type === 'ParenthesizedExpression') return closedTest(t.expression)
    if (t.type === 'LogicalExpression' && t.operator === '&&') return closedTest(t.left)
    if (t.type !== 'Identifier') return false
    const b = ctx.info.refs.get(t)
    if (!b || b.role?.type !== 'state' || b.scope.functionScope().node !== fn) return false
    const init = b.init?.type === 'CallExpression' ? b.init.arguments[0] : null
    if (init && !(init.type === 'Literal' && !init.value) && !(init.type === 'Identifier' && init.name === 'undefined')) return false
    // (every write inside a function of its own: never at setup)
    return b.references.every((r) => {
      const up = parent(r)
      const write = (up?.type === 'AssignmentExpression' && up.left === r) || up?.type === 'UpdateExpression'
      if (!write) return true
      for (let x = parent(up!); x && x !== fn; x = parent(x)) if (/Function/.test(x.type)) return true
      return false
    })
  }
  for (let x: Node | null = el, up = parent(el); up && x !== fn; x = up, up = parent(up)) {
    if (up.type === 'QxBranch' && up.children?.includes(x)) {
      const block = parent(up)
      if (block?.type === 'QxIf' && block.branches[0] === up && closedTest(up.test)) return true
    }
  }
  return false
}

/**
 * 10b B1, D286: the default component's `data` paths read only as an element's whole `innerHTML` or
 * `textContent` (`<article innerHTML={data.html} />`). Any other read of a path, of its parent or of
 * `data` itself (passed on, spread, a computed key) keeps it — and everything under it — in the seed.
 */
export function dataOmit(ctx: Ctx): string[] {
  return [...dataOmitSites(ctx).keys()].sort()
}

/** dataOmit's paths, each with the expressions that read it (the innerHTML/textContent values) */
export function dataOmitSites(ctx: Ctx): Map<string, Node[]> {
  const fn = [...ctx.components].find(([, m]) => m.exported === 'default')?.[0]
  const param = fn?.params?.[0]
  if (!fn || !param) return new Map()
  const parent = (n: Node) => ctx.printer.parentOf(n)
  /** the binding whose reads are `data`, and the path prefix they stand for */
  let root: Binding | undefined
  let prefix: string[] = []
  if (param.type === 'ObjectPattern') {
    const prop = param.properties.find((x: Node) => x.type === 'Property' && !x.computed && (x.key.name ?? x.key.value) === 'data' && x.value.type === 'Identifier')
    root = prop ? ctx.info.decls.get(prop.value) : undefined
  } else if (param.type === 'Identifier') {
    root = ctx.info.decls.get(param)
    prefix = ['data']
  }
  if (!root) return new Map()
  const dom = new Map<string, Node[]>()
  const read = new Set<string>()
  for (const r of root.references) {
    // (the member chain from the reference: data.a.b)
    let x: Node = r
    const path: string[] = []
    while (true) {
      const up = parent(x)
      if (up?.type !== 'MemberExpression' || up.object !== x || up.computed || up.optional) break
      path.push(up.property.name)
      x = up
    }
    if (path.slice(0, prefix.length).join('.') !== prefix.join('.')) {
      if (path.length < prefix.length) read.add('')
      continue
    }
    const rest = path.slice(prefix.length)
    const key = rest.join('.')
    if (!rest.length) {
      read.add('')
      continue
    }
    // (the whole value of innerHTML / textContent on an element)
    const box = parent(x)
    const attr = box?.type === 'JSXExpressionContainer' ? parent(box) : null
    const name = attr?.type === 'JSXAttribute' && attr.name.type === 'JSXIdentifier' ? attr.name.name : null
    const el = attr ? parent(parent(attr)!) : null
    const tag = el?.openingElement?.name
    if ((name === 'innerHTML' || name === 'textContent') && tag?.type === 'JSXIdentifier' && /^[a-z]/.test(tag.name)) dom.set(key, [...(dom.get(key) ?? []), x])
    else read.add(key)
  }
  const kept = (k: string) => [...read].some((r) => r === '' || r === k || k.startsWith(r + '.') || r.startsWith(k + '.'))
  return new Map([...dom].filter(([k]) => !kept(k)))
}

/** 10a (f): the file's component call sites and its components used as values (see PropSite) */
function propSites(ctx: Ctx, childOf: (el: Node) => Endpoint | null, compOfBinding: Map<Binding, string>, compId: Map<Node, string>, homeOf: (n: Node) => Node | null): { sites: PropSite[]; values: Endpoint[] } {
  const sites: PropSite[] = []
  const values: Endpoint[] = []
  /** a value as passed, in component `fn`: [] constant, the props it reads, or null */
  const passed = (e: Node, fn: Node | null): string[] | null => {
    const deps = new Set<string>()
    let ok = true
    const propsParam = fn?.params?.[0]?.type === 'Identifier' ? ctx.info.decls.get(fn.params[0]) : null
    walk(e, (x: Node) => {
      if (!ok) return false
      if (/^(ParenthesizedExpression|BinaryExpression|LogicalExpression|ConditionalExpression|UnaryExpression|TemplateLiteral|TemplateElement|Literal|TSAsExpression|TSNonNullExpression)$/.test(x.type)) return
      if (x.type === 'MemberExpression' && !x.computed && !x.optional && x.object.type === 'Identifier' && propsParam && ctx.info.refs.get(x.object) === propsParam) {
        deps.add(x.property.name)
        return false
      }
      if (x.type === 'Identifier') {
        const b = ctx.info.refs.get(x)
        const role = b?.role
        if (b && role?.type === 'prop' && fn && b.scope.functionScope().node === fn && role.path.length === 1 && (!role.fallback || ctx.staticExpr(role.fallback))) deps.add(role.path[0])
        else if (!b || (!ctx.constants.has(b) && !(ctx.staticBinding(b) && b.kind === 'const' && /Literal$/.test(b.init?.type ?? '')))) ok = false
        return false
      }
      ok = false
      return false
    })
    return ok ? [...deps] : null
  }
  walk(ctx.program, (n: Node) => {
    if (n.type !== 'JSXElement') return
    const to = childOf(n)
    if (!to) return
    const fn = homeOf(n)
    const site: PropSite = { to, in: fn ? compId.get(fn)! : null, props: {}, tag: n.openingElement.name.name, ...(fn && closedAt(ctx, n, fn) ? { closed: true as const } : {}) }
    for (const a of n.openingElement.attributes as Node[]) {
      if (a.type === 'JSXSpreadAttribute') {
        site.open = true
        continue
      }
      const ns = a.name.type === 'JSXNamespacedName' ? a.name.namespace.name : null
      const name = ns ? a.name.name.name : a.name.name
      if (ns === 'bind') site.props[name] = null
      if (ns || name === 'key' || name === 'ref') continue
      const v = a.value
      site.props[name] = !v || v.type === 'Literal' ? [] : v.type === 'JSXExpressionContainer' && v.expression.type !== 'JSXEmptyExpression' ? passed(v.expression, fn) : null
    }
    if (n.children.some((c: Node) => c.type !== 'JSXText' || c.value.trim())) site.props.children = null
    sites.push(site)
  })
  // (used other than as a tag: a JSX tag name is a JSXIdentifier, every other use an Identifier)
  for (const [id, b] of ctx.info.refs) {
    if (!b || id.type !== 'Identifier' || !/^[A-Z]/.test(id.name)) continue
    const local = compOfBinding.get(b)
    const imp = local ? null : importOf(b)
    if (local) values.push(local)
    else if (imp && appSpec(imp.spec)) values.push({ spec: imp.spec, name: imp.name })
  }
  return { sites, values }
}

/** the file graph of a module the compiler does not compile (`.js`, `.ts`): stores, signals, imports */
export function moduleGraph(file: string, source: string): FileGraph | null {
  // (a plain module is small: the raw transfer's buffer would cost more to set up than it saves)
  const program = parseModule(file, source, false)
  if (!program) return null
  const info = analyze(program)
  const map = parents(program)
  const known = (c: Node) => (c?.type === 'Identifier' ? knownImport(info.refs.get(c)) : null)
  const env: Env = { src: source, info, parent: (n) => map.get(n) ?? null, known, local: new Map(), components: new Set() }
  const g = new Builder(source)
  g.add('', 'module', { start: 0, end: source.length })
  const mod = moduleScope(env, program, g, () => null, null)
  return { nodes: g.nodes, edges: g.edges, ...mod }
}

/**
 * The file graph of a route table from `compileRoutes`: a node per route (its pattern), what it
 * renders (the page, the layouts above it, `catch:` pages), the remotes it mounts, and the table's
 * imports. (`compileRoutes(…, { program: true })` → `result.program`.)
 */
export function routesGraph(source: string, r: Pick<RoutesResult, 'sites' | 'remotes' | 'lazy'>, program: Node): FileGraph {
  const g = new Builder(source)
  g.add('', 'module', { start: 0, end: source.length })
  // (a table of a thousand routes is the case to be quick in: each route's edges are distinct by
  // its own specifiers, so they skip the builder's general check)
  /** one `{ spec, name: 'default' }` per specifier, shared by the routes that render it */
  const refs = new Map<string, Ref>()
  const ref = (spec: string) => {
    let x = refs.get(spec)
    if (!x) refs.set(spec, (x = { spec, name: 'default' }))
    return x
  }
  // (the permissions a route's guards and loads ask for, `guard(() => can('admin'), …)`)
  const uses = policyUses(program)
  const fnSpan = (x: RouteSite['runs'][number]) => {
    if ('start' in x) return x
    const d = (program.body as Node[]).map((st) => (st.type === 'ExportNamedDeclaration' ? st.declaration : st)).find((st) => st?.type === 'FunctionDeclaration' && st.id?.name === x.name)
    return d ? { start: d.start, end: d.end } : null
  }
  for (const s of r.sites) {
    const node = g.add(s.path, 'route', s.at ?? { start: 0, end: 0 }, { in: '', path: s.path, ...(s.mode ? { mode: s.mode } : {}), ...(s.budget !== undefined ? { budget: s.budget } : {}) })
    if (uses.length) {
      const spans = s.runs.map(fnSpan).filter((x) => !!x)
      const perms = [...new Set(uses.filter((u) => spans.some((sp) => u.node.start >= sp.start && u.node.end <= sp.end)).map((u) => u.name))]
      if (perms.length) node.permissions = perms
    }
    const own = new Set<string>()
    // (what it renders: its layouts and page, the initial set's; its `catch:` pages render only
    // on an error, loaded then, as a lazy chunk is)
    for (const list of [s.layouts, [s.file]])
      for (const spec of list)
        if (!own.has(spec)) own.add(spec), g.edges.push([node.id, 'renders', ref(spec)])
    for (const spec of s.catches) if (!own.has(spec)) own.add(spec), g.edges.push([node.id, 'catches', ref(spec)])
  }
  for (const m of r.remotes ?? []) {
    const node = g.add(m.path, 'route', m.at, { in: '', path: m.path, remote: m.name })
    g.edges.push([node.id, 'imports', { spec: `remote:${m.name}`, name: m.expose }])
  }
  const imports: FileGraph['imports'] = []
  const statics = new Set<string>()
  const dynamics = new Set<string>()
  // (its statements' imports — a table is a long object literal: no walk of it — and its split
  // points: the pages, layouts and `catch:` pages, written as strings or as `() => import(…)`)
  for (const st of program.body as Node[])
    if ((st.type === 'ImportDeclaration' && st.importKind !== 'type') || ((st.type === 'ExportNamedDeclaration' || st.type === 'ExportAllDeclaration') && st.source && st.exportKind !== 'type')) {
      const spec = String(st.source.value)
      if (!statics.has(spec)) statics.add(spec), imports.push({ spec })
    }
  const dynamic = (spec: string) => {
    if (!dynamics.has(spec)) dynamics.add(spec), imports.push({ spec, dynamic: true })
  }
  for (const spec of r.lazy) dynamic(spec)
  for (const spec of refs.keys()) dynamic(spec)
  return { nodes: g.nodes, edges: g.edges, exports: {}, reexports: [], imports }
}
