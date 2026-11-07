/**
 * `Secret<T>` provenance (Phase 13.1, D318): where a secret flows, across the app's modules. A
 * value is a secret when it comes from `secret(…)` (@qatjs/core/secret) or a vault store's field (13.2), or
 * is derived from one — a property of it, a template or a concatenation with it, an array or object
 * holding it, what a function returns when it was given one, a closure that captured one, a
 * derived/state/load over one, a prop, an emit's payload or an inject that carried one. `reveal()`
 * is the only way out (QX-SECRET-REVEALED, info).
 *
 * A secret may be shown in the markup of its view and kept in a vault store. Every other sink is an
 * error with the flow's path (`token → buildPayload() → fetch()`): to the server, into the resume
 * seed or a trace, a shared cache, a URL, a log, storage, a shared document, a scenario. What the
 * analysis cannot see into — a third-party function, `as any`, a dynamic key on an object it does
 * not own, an eval-like construct, a bridged component's prop — is a warning naming it
 * (QX-SECRET-ESCAPES-UNCHECKED; an error with `--strict-secrets`).
 *
 * The analysis is flow-insensitive and context-insensitive: a binding that ever holds a secret is
 * one; a function's parameter is a secret if any call passes one, and then so is what it returns.
 * That over-approximates (a false positive is possible, a false negative is the corpus's blocker).
 */
import { childNodes, type Node } from './ast'
import { moduleCandidates, parseModule } from './boundary'
import { type Diagnostic, diag, ignoredAt } from './diagnostics'

type Path = string[]
interface B {
  name: string
  file: string
  taint: Path | null
  /** a function's node (a declaration, or a const holding an arrow/function) */
  fn?: Node
  /** what the function returns */
  ret?: Path | null
  /** imported: the exporter's binding, once resolved */
  link?: B
  /** where it came from: an import's module and name */
  from?: { spec: string; name: string }
  /** what made it: 'shared', 'scenario', 'store', 'query', 'socket', 'emit', 'secret', 'reveal' */
  made?: string
  /** a value the analysis cannot see into, and why: a module import() loaded, a global's value, a
   * function passed in. A secret handed to a call through it escapes unchecked (14 D, D324) */
  opaque?: string
  /** a store's persist ('local', 'vault', …) and cold */
  persist?: string | null
  cold?: boolean
  /** a component's props parameter, and its destructured fields */
  props?: Map<string, B>
  propsAll?: B
  /** a component's emitted events' payloads */
  emitted?: Map<string, Path>
}
interface Mod {
  file: string
  src: string
  program: Node
  /** each identifier reference → its binding */
  refs: Map<Node, B>
  /** the module's top-level bindings by name, and its exports */
  top: Map<string, B>
  exports: Map<string, B>
  /** a function node → the bindings it declares (its params and locals) */
  own: Map<Node, Set<B>>
}

const SINK = {
  server: 'QX-SECRET-TO-SERVER',
  seed: 'QX-SECRET-IN-SEED',
  cache: 'QX-SECRET-IN-CACHE',
  url: 'QX-SECRET-IN-URL',
  log: 'QX-SECRET-LOGGED',
  storage: 'QX-SECRET-IN-STORAGE',
  sync: 'QX-SECRET-IN-SYNC',
  scenario: 'QX-SECRET-IN-SCENARIO',
  unchecked: 'QX-SECRET-ESCAPES-UNCHECKED',
  revealed: 'QX-SECRET-REVEALED',
} as const

/** pure built-ins: what they return is a secret when given one, and nothing escapes */
const PURE = /^(JSON\.(stringify|parse)|String|Number|Boolean|BigInt|Array\.(from|of|isArray)|Object\.(assign|keys|values|entries|fromEntries|freeze)|Math\.\w+|encodeURIComponent|decodeURIComponent|encodeURI|decodeURI|btoa|atob|structuredClone|Promise\.(resolve|all|allSettled|race)|parseInt|parseFloat|isNaN|Symbol)$/
/** qat's own: pass-through or handled here */
const QAT = /^(qat|qat\/.+|@qatjs\/.+)$/
/** the .qx macros and the browser's schedulers: they run the app's own code (no boundary) */
const KNOWN = /^(state|derived|load|effect|watch|mount|unmount|idle|visible|resize|emits|expose|provide|inject|untrack|batch|computed|signal|ref|entries|lazy|static|invariant|setTimeout|setInterval|queueMicrotask|requestAnimationFrame|requestIdleCallback|addEventListener)$/
/** what answers a request: its result is the server's, not the secret */
const REQUEST = /^((globalThis|window)\.)?(fetch|navigator\.sendBeacon)$/
const URL_ATTRS = /^(href|src|srcset|poster|formaction|to|ping|cite|data|background|manifest|xlink:href)$/
/** a DOM property the browser fetches or navigates to when it is set (14 D, M1) */
const URL_PROPS = /^(src|href|srcset|action|formAction|poster|ping)$/
/** what an app's own binding is made by: a property of it set is no DOM's */
const HELD = /^(state|shared|scenario|store|query|emit)$/
const FN = new Set(['ArrowFunctionExpression', 'FunctionExpression', 'FunctionDeclaration'])

const dirname = (f: string) => f.slice(0, Math.max(0, f.lastIndexOf('/')))
/** every node under `n`, `n` first */
const walkNodes = (n: Node, f: (x: Node) => void): void => {
  f(n)
  for (const c of childNodes(n)) walkNodes(c, f)
}
function join(from: string, spec: string): string {
  const out: string[] = []
  for (const p of (dirname(from) + '/' + spec.split('?')[0]).split('/')) {
    if (p === '..') out.pop()
    else if (p !== '.' && p !== '') out.push(p)
  }
  return (from.startsWith('/') ? '/' : '') + out.join('/')
}
const nameOf = (n: Node | null | undefined): string | null =>
  !n ? null : n.type === 'Identifier' ? n.name : n.type === 'MemberExpression' && !n.computed ? ((o) => (o ? `${o}.${n.property.name ?? n.property.value}` : null))(nameOf(n.object)) : n.type === 'ThisExpression' ? 'this' : null
const unparen = (e: Node): Node => (e && (e.type === 'ParenthesizedExpression' || e.type === 'TSNonNullExpression' || e.type === 'TSSatisfiesExpression' || e.type === 'ChainExpression') ? unparen(e.expression) : e)
const patternIds = (p: Node | null | undefined, out: Node[] = []): Node[] => {
  if (!p) return out
  if (p.type === 'Identifier') out.push(p)
  else if (p.type === 'ObjectPattern') for (const x of p.properties) patternIds(x.type === 'RestElement' ? x.argument : x.value, out)
  else if (p.type === 'ArrayPattern') for (const x of p.elements) patternIds(x, out)
  else if (p.type === 'AssignmentPattern') patternIds(p.left, out)
  else if (p.type === 'RestElement') patternIds(p.argument, out)
  else if (p.type === 'TSParameterProperty') patternIds(p.parameter, out)
  return out
}
const keyName = (p: Node) => (p.key?.type === 'Identifier' ? p.key.name : p.key?.type === 'Literal' ? String(p.key.value) : null)

/** declare every binding of a module and resolve every reference (lexical scopes) */
function scope(file: string, src: string, program: Node): Mod {
  const refs = new Map<Node, B>()
  const top = new Map<string, B>()
  const exports = new Map<string, B>()
  const own = new Map<Node, Set<B>>()
  type Scope = { vars: Map<string, B>; up: Scope | null; fn: Node | null }
  const mk = (up: Scope | null, fn: Node | null): Scope => ({ vars: new Map(), up, fn })
  const declare = (s: Scope, id: Node, extra: Partial<B> = {}) => {
    const b: B = { name: id.name, file, taint: null, ...extra }
    s.vars.set(id.name, b)
    refs.set(id, b)
    if (s.fn) (own.get(s.fn) ?? own.set(s.fn, new Set()).get(s.fn)!).add(b)
    return b
  }
  const lookup = (s: Scope | null, name: string): B | undefined => (s ? (s.vars.get(name) ?? lookup(s.up, name)) : undefined)
  // (`import('./x').then((m) => …)`: the callback's parameter is the module import() loaded)
  const importThen = new Map<Node, string>()
  const findThen = (n: any): void => {
    if (!n || typeof n !== 'object') return
    if (Array.isArray(n)) return n.forEach(findThen)
    if (n.type === 'CallExpression' && n.callee?.type === 'MemberExpression' && n.callee.property?.name === 'then' && unparen(n.callee.object).type === 'ImportExpression') {
      const f = n.arguments?.[0] && unparen(n.arguments[0])
      const so = unparen(n.callee.object).source
      if (f && FN.has(f.type)) importThen.set(f, `a module loaded by import(${so?.type === 'Literal' ? JSON.stringify(so.value) : '…'})`)
    }
    for (const k in n) if (k !== 'parent' && n[k] && typeof n[k] === 'object') findThen(n[k])
  }
  const root = mk(null, null)
  // (hoisting: a block's function declarations and lets, before its statements are read)
  const hoist = (s: Scope, body: Node[]) => {
    for (const st0 of body) {
      const st = st0.type === 'ExportNamedDeclaration' || st0.type === 'ExportDefaultDeclaration' ? (st0.declaration ?? st0) : st0
      if (st.type === 'FunctionDeclaration' && st.id) declare(s, st.id, { fn: st })
      if (st.type === 'ClassDeclaration' && st.id) declare(s, st.id)
      if (st.type === 'VariableDeclaration')
        for (const d of st.declarations) {
          const init = d.init && unparen(d.init)
          for (const id of patternIds(d.id)) declare(s, id, d.id.type === 'Identifier' && init && FN.has(init.type) ? { fn: init } : {})
        }
      if (st.type === 'ImportDeclaration')
        for (const sp of st.specifiers) declare(s, sp.local, { from: { spec: String(st.source.value), name: sp.type === 'ImportDefaultSpecifier' ? 'default' : sp.type === 'ImportNamespaceSpecifier' ? '*' : (sp.imported.name ?? sp.imported.value) } })
    }
  }
  const visit = (n: Node, s: Scope) => {
    if (!n || typeof n !== 'object') return
    switch (n.type) {
      case 'Program':
      case 'BlockStatement':
      case 'StaticBlock': {
        const inner = n.type === 'Program' ? s : mk(s, s.fn)
        hoist(inner, n.body)
        for (const c of n.body) visit(c, inner)
        return
      }
      case 'FunctionDeclaration':
      case 'FunctionExpression':
      case 'ArrowFunctionExpression': {
        const inner = mk(s, n)
        own.set(n, own.get(n) ?? new Set())
        if (n.type === 'FunctionExpression' && n.id) declare(inner, n.id, { fn: n })
        for (const p of n.params) {
          for (const id of patternIds(p)) declare(inner, id, { opaque: importThen.get(n) ?? 'a function passed in' })
          visitPattern(p, inner)
        }
        if (n.body.type === 'BlockStatement') {
          hoist(inner, n.body.body)
          for (const c of n.body.body) visit(c, inner)
        } else visit(n.body, inner)
        return
      }
      case 'VariableDeclarator':
        // (declared by hoist; its id's defaults and its init are read here)
        visitPattern(n.id, s, true)
        visit(n.init, s)
        return
      case 'ForOfStatement':
      case 'ForInStatement':
      case 'ForStatement': {
        const inner = mk(s, s.fn)
        const decl = n.type === 'ForStatement' ? n.init : n.left
        if (decl?.type === 'VariableDeclaration') for (const d of decl.declarations) for (const id of patternIds(d.id)) declare(inner, id)
        for (const c of childNodes(n)) visit(c, inner)
        return
      }
      case 'CatchClause': {
        const inner = mk(s, s.fn)
        for (const id of patternIds(n.param)) declare(inner, id)
        visit(n.body, inner)
        return
      }
      case 'QxFor': {
        const inner = mk(s, s.fn)
        for (const id of [...patternIds(n.item), ...patternIds(n.index)]) declare(inner, id)
        visit(n.iterable, s)
        for (const c of n.children) visit(c, inner)
        return
      }
      case 'QxTry': {
        for (const c of n.children) visit(c, s)
        const inner = mk(s, s.fn)
        for (const p of n.params) for (const id of patternIds(p)) declare(inner, id)
        for (const c of n.handler) visit(c, inner)
        return
      }
      case 'ImportDeclaration':
        return
      case 'Identifier': {
        const b = lookup(s, n.name)
        if (b && !refs.has(n)) refs.set(n, b)
        return
      }
      case 'MemberExpression':
        visit(n.object, s)
        if (n.computed) visit(n.property, s)
        return
      case 'Property':
        if (n.computed) visit(n.key, s)
        visit(n.value, s)
        return
      case 'JSXAttribute':
        visit(n.value, s)
        return
      case 'JSXIdentifier': {
        const b = lookup(s, n.name)
        if (b) refs.set(n, b)
        return
      }
      case 'LabeledStatement':
      case 'BreakStatement':
      case 'ContinueStatement':
        return
      case 'TSTypeAnnotation':
      case 'TSTypeReference':
      case 'TSInterfaceDeclaration':
      case 'TSTypeAliasDeclaration':
        return
    }
    for (const c of childNodes(n)) visit(c, s)
  }
  const visitPattern = (p: Node, s: Scope, declared = false) => {
    if (!p) return
    if (p.type === 'AssignmentPattern') visit(p.right, s), visitPattern(p.left, s, declared)
    else if (p.type === 'ObjectPattern') for (const x of p.properties) x.type === 'RestElement' ? visitPattern(x.argument, s, declared) : (x.computed && visit(x.key, s), visitPattern(x.value, s, declared))
    else if (p.type === 'ArrayPattern') for (const x of p.elements) visitPattern(x, s, declared)
    else if (p.type === 'Identifier' && !declared && !refs.has(p)) {
      const b = lookup(s, p.name)
      if (b) refs.set(p, b)
    }
  }
  findThen(program)
  visit(program, root)
  for (const [k, b] of root.vars) top.set(k, b)
  // what it exports
  for (const st of program.body as Node[]) {
    if (st.type === 'ExportNamedDeclaration') {
      if (st.declaration) {
        const d = st.declaration
        if (d.id) exports.set(d.id.name, top.get(d.id.name)!)
        if (d.type === 'VariableDeclaration') for (const x of d.declarations) for (const id of patternIds(x.id)) exports.set(id.name, top.get(id.name)!)
      }
      for (const sp of st.specifiers ?? []) {
        const local = sp.local.name ?? sp.local.value
        const b = st.source ? { name: local, file, taint: null, from: { spec: String(st.source.value), name: local } } : top.get(local)
        if (b) exports.set(sp.exported.name ?? sp.exported.value, b)
      }
    } else if (st.type === 'ExportDefaultDeclaration') {
      const d = st.declaration
      if (d.id && top.get(d.id.name)) exports.set('default', top.get(d.id.name)!)
      else if (d.type === 'Identifier' && top.get(d.name)) exports.set('default', top.get(d.name)!)
      else exports.set('default', { name: 'default', file, taint: null, fn: FN.has(d.type) ? d : undefined })
    }
  }
  return { file, src, program, refs, top, exports, own }
}

export interface SecretOptions {
  lint?: Record<string, 'off' | 'warn' | 'error'>
  /** `--strict-secrets`: what cannot be verified is an error */
  strict?: boolean
}

/** does any of these sources use secrets (the analysis runs only then) */
export const usesSecrets = (sources: Record<string, string>) => Object.values(sources).some((s) => s.includes('@qatjs/core/secret') || /persist\s*:\s*['"]vault['"]/.test(s))

/** a reference to a secret: where, its name, and where it came from */
export interface SecretFlow {
  file: string
  name: string
  start: number
  end: number
  /** `token → build() → payload` */
  path: string[]
}

/** the secret diagnostics of an app: `sources` are its modules (.qx, .tsx, .js, .ts) by path */
export function secretDiagnostics(sources: Record<string, string>, o: SecretOptions = {}): Diagnostic[] {
  return secretAnalysis(sources, o).diagnostics
}

/** every reference to a secret in the app (the LSP's hover, devtools, `qatjs mcp`'s explain show the path) */
export function secretFlows(sources: Record<string, string>): SecretFlow[] {
  return secretAnalysis(sources).flows
}

function secretAnalysis(sources: Record<string, string>, o: SecretOptions = {}): { diagnostics: Diagnostic[]; flows: SecretFlow[] } {
  const mods = new Map<string, Mod>()
  for (const [file, src] of Object.entries(sources)) {
    if (!/\.(qx|[jt]sx?|mjs)$/.test(file)) continue
    const program = parseModule(file, src)
    if (program) mods.set(file, scope(file, src, program))
  }
  const resolveFile = (from: string, spec: string) => (spec.startsWith('.') ? moduleCandidates(join(from, spec)).find((c) => mods.has(c)) : undefined)
  // imports to their exporters' bindings
  const target = (b: B, seen = new Set<B>()): B | undefined => {
    if (!b.from || seen.has(b)) return b.link
    seen.add(b)
    const f = resolveFile(b.file, b.from.spec)
    const e = f ? mods.get(f)!.exports.get(b.from.name) : undefined
    if (e?.from) return (e.link = target(e, seen) ?? e.link), e.link ?? e
    return e
  }
  for (const m of mods.values()) for (const b of new Set(m.refs.values())) if (b.from) b.link = target(b)
  const real = (b: B | undefined): B | undefined => (b?.link ? real(b.link) : b)
  /** a binding imported from @qatjs/core/secret, @qatjs/store, … by its name there */
  const fromPkg = (b: B | undefined, spec: RegExp, name?: string) => !!b?.from && spec.test(b.from.spec) && (!name || b.from.name === name)

  const out = new Map<string, Diagnostic>()
  const report = (m: Mod, code: string, at: Node, args: Record<string, string>) => {
    const key = `${code} ${m.file} ${at.start}`
    if (out.has(key) || ignoredAt(m.src, at.start, code)) return
    const level = o.lint?.[code.replace(/^QX-/, '').toLowerCase()]
    if (level === 'off') return
    const d = diag(code, m.src, m.file, at.start, at.end, args)
    if (level === 'error' || (o.strict && code === SINK.unchecked)) d.severity = 'error'
    else if (level === 'warn') d.severity = 'warning'
    out.set(key, d)
  }
  const trail = (p: Path, sink: string) => [...p, sink].join(' → ')

  let changed = true
  const union = (a: Path | null | undefined, b: Path | null | undefined): Path | null => a ?? b ?? null
  const taintB = (b: B | undefined, p: Path | null) => {
    b = real(b)
    if (!b || !p || b.taint) return
    b.taint = p
    changed = true
  }
  const label = (p: Path, l: string) => (p[p.length - 1] === l ? p : [...p, l])
  const injected = new Map<string, Path>()

  /** a function's binding, when `callee` names one in the app */
  const fnOf = (m: Mod, callee: Node): B | undefined => {
    const c = unparen(callee)
    if (c.type === 'Identifier') {
      const b = real(m.refs.get(c))
      return b?.fn ? b : undefined
    }
    return undefined
  }
  /** the component a JSX element names, in the app */
  const componentOf = (m: Mod, el: Node): B | undefined => {
    const n = el.openingElement?.name
    if (n?.type !== 'JSXIdentifier' || !/^[A-Z]/.test(n.name)) return undefined
    return real(m.refs.get(n))
  }
  const propsOf = (b: B) => {
    if (b.props || !b.fn) return
    b.props = new Map()
    const p0 = b.fn.params?.[0]
    if (!p0) return
    const mod = mods.get(b.file)
    if (!mod) return
    if (p0.type === 'ObjectPattern') {
      for (const x of p0.properties) {
        const k = x.type === 'Property' ? keyName(x) : null
        const ids = patternIds(x.type === 'RestElement' ? x.argument : x.value)
        for (const id of ids) {
          const pb = mod.refs.get(id)
          if (pb) x.type === 'RestElement' ? (b.propsAll = pb) : k && b.props.set(k, pb)
        }
      }
    } else for (const id of patternIds(p0)) b.propsAll = mod.refs.get(id)
  }

  /**
   * each node's provenance in this round (taints only grow: a value read before a binding was
   * tainted in the same round is read again in the next one, which `changed` asks for)
   */
  let memo = new Map<Node, Path | null>()
  const memoRet = new Map<Node, { round: number; p: Path | null }>()
  let roundNo = 0
  /** the provenance of an expression, or null */
  const taintOf = (m: Mod, e0: Node | null | undefined): Path | null => {
    if (!e0) return null
    const hit = memo.get(e0)
    if (hit !== undefined) return hit
    memo.set(e0, null)
    const p = taintOf0(m, e0)
    memo.set(e0, p)
    return p
  }
  const taintOf0 = (m: Mod, e0: Node): Path | null => {
    const e = unparen(e0)
    switch (e.type) {
      case 'Identifier':
        return real(m.refs.get(e))?.taint ?? null
      case 'Literal':
      case 'ThisExpression':
      case 'Super':
        return null
      case 'TemplateLiteral':
        return e.expressions.reduce((a: Path | null, x: Node) => union(a, taintOf(m, x)), null)
      case 'TaggedTemplateExpression':
        return union(taintOf(m, e.tag), taintOf(m, e.quasi))
      case 'BinaryExpression':
      case 'LogicalExpression':
        return union(taintOf(m, e.left), taintOf(m, e.right))
      case 'ConditionalExpression':
        return union(taintOf(m, e.consequent), taintOf(m, e.alternate))
      case 'SequenceExpression':
        return taintOf(m, e.expressions[e.expressions.length - 1])
      case 'UnaryExpression':
        return e.operator === 'typeof' || e.operator === 'void' || e.operator === 'delete' ? null : taintOf(m, e.argument)
      case 'AwaitExpression':
      case 'SpreadElement':
      case 'YieldExpression':
        return taintOf(m, e.argument)
      case 'AssignmentExpression':
        return taintOf(m, e.right)
      case 'MemberExpression':
        return union(taintOf(m, e.object), e.computed ? taintOf(m, e.property) : null)
      case 'ArrayExpression':
        return e.elements.reduce((a: Path | null, x: Node) => union(a, taintOf(m, x)), null)
      case 'ObjectExpression':
        return e.properties.reduce((a: Path | null, x: Node) => union(a, x.type === 'SpreadElement' ? taintOf(m, x.argument) : taintOf(m, x.value)), null)
      case 'TSAsExpression':
      case 'TSTypeAssertion':
        return taintOf(m, e.expression)
      case 'ArrowFunctionExpression':
      case 'FunctionExpression':
        // (a function value carries what it returns — a closure returning a secret is one; the sinks
        // inside it are checked where they are)
        return returns(m, e)
      case 'CallExpression':
        return callTaint(m, e)
      case 'NewExpression':
        return e.arguments.reduce((a: Path | null, x: Node) => union(a, taintOf(m, x)), null)
      case 'JSXElement':
      case 'JSXFragment': {
        let p: Path | null = null
        for (const a of e.openingElement?.attributes ?? []) p = union(p, a.type === 'JSXSpreadAttribute' ? taintOf(m, a.argument) : a.value?.type === 'JSXExpressionContainer' ? taintOf(m, a.value.expression) : null)
        for (const c of e.children ?? []) p = union(p, c.type === 'JSXExpressionContainer' ? taintOf(m, c.expression) : c.type === 'JSXElement' ? taintOf(m, c) : null)
        return p
      }
    }
    return null
  }
  const nodeFns = new WeakMap<Node, B>()
  /** a call's result */
  const callTaint = (m: Mod, e: Node): Path | null => {
    const callee = unparen(e.callee)
    const cb = callee.type === 'Identifier' ? m.refs.get(callee) : undefined
    if (fromPkg(cb, /^@qatjs\/core\/secret$/, 'secret')) return ['secret(…)']
    if (fromPkg(cb, /^@qatjs\/core\/secret$/, 'reveal')) return null
    if (REQUEST.test(nameOf(callee) ?? '')) return null
    const f = fnOf(m, callee)
    const args = e.arguments.reduce((a: Path | null, x: Node) => union(a, taintOf(m, x)), null)
    if (f) return f.ret ? label(f.ret, `${f.name}()`) : null
    // (a method of a secret, or a function given one: its result is one)
    if (callee.type === 'MemberExpression') return union(taintOf(m, callee.object), args)
    return args ?? (callee.type === 'Identifier' && real(cb)?.taint ? label(real(cb)!.taint!, `${callee.name}()`) : null)
  }

  // ---------------------------------------------------------------- the passes
  // (nothing marked secret anywhere, no vault store: nothing to follow)
  const sources0 = [...mods.values()].some((m) => m.src.includes('@qatjs/core/secret') || /persist\s*:\s*['"]vault['"]/.test(m.src))
  if (!sources0) return { diagnostics: [], flows: [] }
  for (let round = 0; changed && round < 50; round++) {
    changed = false
    memo = new Map()
    roundNo++
    for (const m of mods.values()) {
      for (const [fn, set] of m.own) void set, fn
      const walk = (n: Node, fnStack: Node[]) => {
        if (!n || typeof n !== 'object') return
        if (FN.has(n.type)) fnStack = [...fnStack, n]
        flow(m, n, fnStack)
        for (const c of childNodes(n)) walk(c, fnStack)
      }
      walk(m.program, [])
    }
  }
  // (diagnostics, once taints are settled)
  memo = new Map()
  roundNo++
  for (const m of mods.values()) {
    const walk = (n: Node, ancestors: Node[]) => {
      if (!n || typeof n !== 'object') return
      sinks(m, n, ancestors)
      for (const c of childNodes(n)) walk(c, [...ancestors, n])
    }
    walk(m.program, [])
  }

  /** one node's flows: declarations, assignments, calls into the app's functions, returns, props, emits */
  function flow(m: Mod, n: Node, fnStack: Node[]) {
    switch (n.type) {
      case 'VariableDeclarator': {
        const init = n.init && unparen(n.init)
        if (init && n.id.type === 'Identifier') {
          const b = m.refs.get(n.id)
          if (b && FN.has(init.type)) nodeFns.set(init, b)
          madeBy(m, b, init)
        }
        const p = taintOf(m, n.init)
        if (p) for (const id of patternIds(n.id)) taintB(m.refs.get(id), p[0] === 'secret(…)' && p.length === 1 ? [id.name] : label(p, id.name))
        return
      }
      case 'FunctionDeclaration':
        if (n.id) {
          const b = m.refs.get(n.id)
          if (b) nodeFns.set(n, b)
        }
        return
      case 'AssignmentExpression': {
        const p = taintOf(m, n.right)
        if (!p) return
        const left = unparen(n.left)
        if (left.type === 'Identifier') taintB(m.refs.get(left), label(p, left.name))
        else if (left.type === 'MemberExpression') {
          // (an object holding a secret is one)
          let root = left
          while (root.type === 'MemberExpression') root = unparen(root.object)
          if (root.type === 'Identifier') taintB(m.refs.get(root), label(p, root.name))
        } else for (const id of patternIds(left)) taintB(m.refs.get(id), label(p, id.name))
        return
      }
      case 'ReturnStatement': {
        const fn = fnStack[fnStack.length - 1]
        const b = fn && real(nodeFns.get(fn))
        const p = taintOf(m, n.argument)
        if (b && p && !b.ret) (b.ret = p), (changed = true)
        return
      }
      case 'ArrowFunctionExpression':
        if (n.body.type !== 'BlockStatement') {
          const b = real(nodeFns.get(n))
          const p = taintOf(m, n.body)
          if (b && p && !b.ret) (b.ret = p), (changed = true)
        }
        return
      case 'CallExpression': {
        const callee = unparen(n.callee)
        const f = fnOf(m, callee)
        if (f?.fn) {
          const mod = mods.get(f.file)
          if (mod)
            f.fn.params.forEach((p: Node, i: number) => {
              const at = n.arguments[i]
              const t = at && (at.type === 'SpreadElement' ? taintOf(m, at.argument) : taintOf(m, at))
              if (t) for (const id of patternIds(p)) taintB(mod.refs.get(id), label(t, `${f.name}()`))
            })
        }
        // (a secret's method given a callback: its parameters are the secret's — `.then(v => …)`, `.map(x => …)`)
        if (callee.type === 'MemberExpression') {
          const ot = taintOf(m, callee.object)
          if (ot) for (const a of n.arguments) if (FN.has(unparen(a).type)) for (const p of unparen(a).params) for (const id of patternIds(p)) taintB(m.refs.get(id), label(ot, id.name))
        }
        // (a method given a secret: the object it belongs to holds one — `list.push(t)`)
        if (callee.type === 'MemberExpression') {
          const t = n.arguments.reduce((a: Path | null, x: Node) => union(a, taintOf(m, x)), null)
          let root = callee.object
          while (unparen(root).type === 'MemberExpression') root = unparen(root).object
          root = unparen(root)
          if (t && root.type === 'Identifier' && m.refs.get(root)) taintB(m.refs.get(root), label(t, root.name))
          // (provide(Token, secret) → inject(Token))
        }
        const cb = callee.type === 'Identifier' ? m.refs.get(callee) : undefined
        if (callee.type === 'Identifier' && (callee.name === 'provide' || fromPkg(cb, QAT, 'provide'))) {
          const tok = nameOf(n.arguments[0])
          const t = taintOf(m, n.arguments[1])
          if (tok && t && !injected.has(tok)) injected.set(tok, label(t, `provide(${tok})`)), (changed = true)
        }
        // (an emit's payload, for the parents that listen)
        const eb = callee.type === 'Identifier' && real(cb)
        if (eb && eb.made === 'emit' && n.arguments[0]?.type === 'Literal') {
          const comp = fnStack[0] && real(nodeFns.get(fnStack[0]))
          const t = taintOf(m, n.arguments[1])
          if (comp && t) {
            comp.emitted ??= new Map()
            if (!comp.emitted.has(String(n.arguments[0].value))) comp.emitted.set(String(n.arguments[0].value), label(t, `emit('${n.arguments[0].value}')`)), (changed = true)
          }
        }
        return
      }
      case 'JSXElement': {
        const c = componentOf(m, n)
        if (!c?.fn) return
        propsOf(c)
        for (const a of n.openingElement.attributes) {
          if (a.type === 'JSXSpreadAttribute') {
            const t = taintOf(m, a.argument)
            if (t) taintB(c.propsAll ?? [...(c.props?.values() ?? [])][0], label(t, `<${c.name}>`))
            continue
          }
          const name = a.name.type === 'JSXNamespacedName' ? `${a.name.namespace.name}:${a.name.name.name}` : a.name.name
          const v = a.value?.type === 'JSXExpressionContainer' ? a.value.expression : null
          if (name.startsWith('on:') && v && c.emitted?.has(name.slice(3))) {
            // (the handler's first parameter is the payload)
            const h = unparen(v)
            const hf = FN.has(h.type) ? h : h.type === 'Identifier' ? real(m.refs.get(h))?.fn : null
            const hm = FN.has(h.type) ? m : h.type === 'Identifier' ? mods.get(real(m.refs.get(h))!.file) : null
            if (hf && hm) for (const id of patternIds(hf.params[0])) taintB(hm.refs.get(id), c.emitted.get(name.slice(3))!)
            continue
          }
          const t = taintOf(m, v)
          if (!t) continue
          taintB(c.props?.get(name) ?? c.propsAll, label(t, `<${c.name} ${name}>`))
        }
        // (children: a component's `children` prop)
        const kids = (n.children ?? []).reduce((a: Path | null, x: Node) => union(a, x.type === 'JSXExpressionContainer' ? taintOf(m, x.expression) : x.type === 'JSXElement' ? taintOf(m, x) : null), null)
        if (kids) taintB(c.props?.get('children') ?? c.propsAll, label(kids, `<${c.name}>`))
        return
      }
      case 'QxFor': {
        const t = taintOf(m, n.iterable)
        if (t) for (const id of [...patternIds(n.item)]) taintB(m.refs.get(id), label(t, id.name))
        return
      }
      case 'ForOfStatement':
      case 'ForInStatement': {
        const t = taintOf(m, n.right)
        if (t && n.left.type === 'VariableDeclaration') for (const d of n.left.declarations) for (const id of patternIds(d.id)) taintB(m.refs.get(id), label(t, id.name))
        return
      }
    }
    // inject(Token): what was provided for it
    if (n.type === 'CallExpression') return
  }

  /** what a declaration's initializer makes: a shared document, a scenario, a store, a query, a socket, an emitter, an inject */
  function madeBy(m: Mod, b: B | undefined, init: Node) {
    if (!b) return
    // (the app's own object: a state, or a literal — a `src` set on it is no element's, 14 D)
    if (/^(ObjectExpression|ArrayExpression)$/.test(unparen(init).type)) b.made ||= 'state'
    const made = unparen(init).type === 'CallExpression' ? unparen(unparen(init).callee) : null
    if (made?.type === 'Identifier' && /^(state|shallow)$/.test(made.name)) b.made ||= 'state'
    // (a value the analysis cannot see into: a module import() loads, a global's member, D324)
    const value = unparen(init).type === 'AwaitExpression' ? unparen(unparen(init).argument) : unparen(init)
    if (value.type === 'ImportExpression') b.opaque ||= `a module loaded by import(${value.source?.type === 'Literal' ? JSON.stringify(value.source.value) : '…'})`
    if (value.type === 'MemberExpression') {
      let o = unparen(value.object)
      while (o.type === 'MemberExpression') o = unparen(o.object)
      if (o.type === 'Identifier' && /^(window|globalThis|self)$/.test(o.name) && !m.refs.get(o)) b.opaque ||= 'a global'
    }
    // (`const send = fetch`: the platform's fetch under another name — 14 D, M1)
    if (/^((globalThis|window)\.)?fetch$/.test(nameOf(unparen(init)) ?? '') && !(unparen(init).type === 'Identifier' && m.refs.get(unparen(init)))) b.made ||= 'fetch'
    const call = init.type === 'CallExpression' ? init : init.type === 'NewExpression' ? init : null
    if (!call) return
    const callee = unparen(call.callee)
    const cb = callee.type === 'Identifier' ? m.refs.get(callee) : undefined
    const name = callee.type === 'Identifier' ? callee.name : nameOf(callee)
    if (init.type === 'NewExpression' && /^(WebSocket|EventSource|XMLHttpRequest|BroadcastChannel|Worker)$/.test(String(name))) b.made ||= 'socket'
    // (a socket a function of the app makes, `const ws = sock()`: one too — 14 D, M1)
    const fn = init.type === 'CallExpression' ? real(cb)?.fn : undefined
    if (fn) {
      let socket = false
      const back = (e: Node) => void (unparen(e)?.type === 'NewExpression' && /^(WebSocket|EventSource|XMLHttpRequest|BroadcastChannel|Worker)$/.test(String(nameOf(unparen(unparen(e).callee)))) && (socket = true))
      if (fn.body?.type !== 'BlockStatement') back(fn.body)
      else walkNodes(fn.body, (x) => x.type === 'ReturnStatement' && x.argument && back(x.argument))
      if (socket) b.made ||= 'socket'
    }
    if (fromPkg(cb, /^@qatjs\/core\/sync$/, 'shared')) b.made ||= 'shared'
    if (fromPkg(cb, /^@qatjs\/core\/scenario$/, 'scenario')) b.made ||= 'scenario'
    if (fromPkg(cb, /^@qatjs\/router$/, 'query')) b.made ||= 'query'
    if (name === 'emits') b.made ||= 'emit'
    if (name === 'inject' || fromPkg(cb, QAT, 'inject')) {
      const tok = nameOf(call.arguments[0])
      const t = tok && injected.get(tok)
      if (t) taintB(b, label(t, `inject(${tok})`))
    }
    if (name === 'store' || name === 'store.scoped' || fromPkg(cb, /^@qatjs\/store$/, 'store')) {
      b.made ||= 'store'
      const def = call.arguments[0]
      if (def?.type === 'ObjectExpression') {
        const prop = (k: string) => def.properties.find((x: Node) => x.type === 'Property' && keyName(x) === k)
        const persist = prop('persist')?.value
        b.persist = persist?.type === 'Literal' ? String(persist.value) : persist ? 'adapter' : null
        b.cold = !!prop('cold') && prop('cold').value?.value !== false
        // (a vault store: every field a secret, by construction — 13.2)
        if (b.persist === 'vault') taintB(b, [b.name])
      }
    }
  }

  /** the sinks at one node */
  function sinks(m: Mod, n: Node, ancestors: Node[]) {
    const comp = () => ancestors.find((a) => FN.has(a.type))
    if (n.type === 'CallExpression') {
      const callee = unparen(n.callee)
      const name = nameOf(callee) ?? ''
      const cb = callee.type === 'Identifier' ? m.refs.get(callee) : undefined
      const rb = real(cb)
      const args = n.arguments as Node[]
      const argT = (i?: number) => (i === undefined ? args.reduce((a: Path | null, x) => union(a, taintOf(m, x)), null) : taintOf(m, args[i]))
      if (fromPkg(cb, /^@qatjs\/core\/secret$/, 'reveal')) {
        const p = taintOf(m, args[0])
        return report(m, SINK.revealed, n, { path: p ? p.join(' → ') : ctxt(m, args[0]) })
      }
      const t = argT()
      // ---- to the server
      if (t && (/^(globalThis\.|window\.)?fetch$/.test(name) || /^navigator\.sendBeacon$/.test(name) || (callee.type === 'Identifier' && real(cb)?.made === 'fetch'))) return report(m, SINK.server, n, { path: trail(t, `${name}()`) })
      // (fetch handed on as a callback — `urls.forEach(fetch)` — given what the call holds: 14 D, M1)
      const handed = args.some((x) => /^((globalThis|window)\.)?fetch$/.test(nameOf(unparen(x)) ?? '') && !(unparen(x).type === 'Identifier' && m.refs.get(unparen(x))))
      if (handed && (t || (callee.type === 'MemberExpression' && taintOf(m, callee.object)))) return report(m, SINK.server, n, { path: trail((t ?? taintOf(m, callee.object))!, `${name}(fetch)`) })
      if (t && /\.(send)$/.test(name) && callee.type === 'MemberExpression') {
        const root = unparen(callee.object)
        if (root.type === 'Identifier' && real(m.refs.get(root))?.made === 'socket') return report(m, SINK.server, n, { path: trail(t, `${name}()`) })
      }
      // (an XMLHttpRequest's open(): its URL — 14 D, M1)
      if (t && /\.open$/.test(name) && callee.type === 'MemberExpression') {
        const root = unparen(callee.object)
        if (root.type === 'Identifier' && real(m.refs.get(root))?.made === 'socket') return report(m, SINK.server, n, { path: trail(t, `${name}()`) })
      }
      if (t && callee.type === 'MemberExpression' && (callee.property.name === 'mutate') && !isScenario(m, callee.object)) return report(m, SINK.server, n, { path: trail(t, 'mutate()') })
      if (t && apiCall(m, callee)) return report(m, SINK.server, n, { path: trail(t, `${name}()`) })
      if (t && (name === 'form' || fromPkg(cb, /^@qatjs\/form/, 'form'))) return report(m, SINK.server, n, { path: trail(t, 'form()') })
      // ---- a load: its data goes into the seed, and a shared cache when it is not the user's
      if ((name === 'load' || name === 'createLoad' || fromPkg(cb, /^@qatjs\/load/, 'createLoad')) && args[0]) {
        const fn = unparen(args[0])
        const data = FN.has(fn.type) ? returns(m, fn) : taintOf(m, fn)
        const cache = args[1]?.type === 'ObjectExpression' ? args[1].properties.find((x: Node) => x.type === 'Property' && keyName(x) === 'cache')?.value : null
        if (data && cache?.type === 'Literal' && cache.value !== 'user') return report(m, SINK.cache, n, { path: trail(data, `load({ cache: '${cache.value}' })`) })
        if (data) return report(m, SINK.seed, n, { path: trail(data, 'load()') })
      }
      // ---- traces
      if (t && (/^(report|snapshot|repro|record)$/.test(name) || /\.(report|snapshot)$/.test(name))) return report(m, SINK.seed, n, { path: trail(t, `${name}()`) })
      // ---- URLs
      if (t && (/^(navigate|history\.(pushState|replaceState)|location\.(assign|replace)|window\.open)$/.test(name) || /^(\w+\.)?navigate$/.test(name))) return report(m, SINK.url, n, { path: trail(t, `${name}()`) })
      if (t && /^to(\.\w+)+$/.test(name) && toRoutes(m, callee)) return report(m, SINK.url, n, { path: trail(t, `${name}()`) })
      if (t && callee.type === 'MemberExpression' && callee.property.name === 'set' && real(rootB(m, callee.object))?.made === 'query') return report(m, SINK.url, n, { path: trail(t, `${nameOf(callee.object)}.set()`) })
      // ---- logs
      if (t && (/^console\.\w+$/.test(name) || /(^|\.)explain$/.test(name))) return report(m, SINK.log, n, { path: trail(t, `${name}()`) })
      // ---- storage
      if (t && /^(window\.)?(localStorage|sessionStorage)\.setItem$/.test(name)) return report(m, SINK.storage, n, { path: trail(t, `${name}()`) })
      if (t && /^(indexedDB|caches)\./.test(name)) return report(m, SINK.storage, n, { path: trail(t, `${name}()`) })
      if (name === 'store' || name === 'store.scoped' || fromPkg(cb, /^@qatjs\/store$/, 'store') || fromPkg(cb, /^@qatjs\/core\/cold$/)) {
        const def = args[0]
        if (def?.type === 'ObjectExpression') {
          const prop = (k: string) => def.properties.find((x: Node) => x.type === 'Property' && keyName(x) === k)
          const persist = prop('persist')?.value
          const pv = persist?.type === 'Literal' ? String(persist.value) : persist ? 'adapter' : null
          const st = taintOf(m, prop('state')?.value)
          const cold = prop('cold') && prop('cold').value?.value !== false
          if (st && cold) return report(m, SINK.storage, n, { path: trail(st, 'store({ cold })') })
          if (st && pv && pv !== 'vault') return report(m, SINK.storage, n, { path: trail(st, `store({ persist: '${pv}' })`) })
        }
      }
      // ---- sync and scenarios
      if (t && fromPkg(cb, /^@qatjs\/core\/sync$/, 'shared')) return report(m, SINK.sync, n, { path: trail(t, 'shared()') })
      if (callee.type === 'MemberExpression' && real(rootB(m, callee.object))?.made === 'shared' && t) return report(m, SINK.sync, n, { path: trail(t, `${name}()`) })
      if (callee.type === 'MemberExpression' && isScenario(m, callee.object)) {
        const prop = callee.property.name
        if (prop === 'mutate') {
          const target = taintOf(m, args[0]) ?? (args[1] && taintOf(m, args[1]))
          if (target) return report(m, SINK.scenario, n, { path: trail(target, `${name}()`) })
        }
        if ((prop === 'of' || prop === 'run') && t) return report(m, SINK.scenario, n, { path: trail(t, `${name}()`) })
      }
      if (t && (name === 'scoped' || fromPkg(cb, /^@qatjs\/core\/scenario$/, 'scoped'))) return report(m, SINK.scenario, n, { path: trail(t, 'scoped()') })
      // ---- what cannot be seen into
      if (t && (name === 'eval' || name === 'Function' || /^(setTimeout|setInterval)$/.test(name) && args[0] && taintOf(m, args[0]) && unparen(args[0]).type !== 'ArrowFunctionExpression' && unparen(args[0]).type !== 'FunctionExpression')) return report(m, SINK.unchecked, n, { path: trail(t, `${name}()`), boundary: `${name} (code from a string)` })
      if (t && callee.type === 'MemberExpression' && callee.computed && unparen(callee.property).type !== 'Literal') return report(m, SINK.unchecked, n, { path: trail(t, `${ctxt(m, callee)}()`), boundary: 'a method chosen by a dynamic name' })
      // (a function the graph cannot resolve: from a module import() loaded, a global's value, or
      // passed in — what it does with the secret is not followed, D324)
      const ob = real(rootB(m, callee))
      if (t && ob?.opaque && !ob.fn && !fnOf(m, callee) && !ob.made && !ob.props) return report(m, SINK.unchecked, n, { path: trail(t, `${name || ctxt(m, callee)}()`), boundary: `${name || ctxt(m, callee)} (${ob.opaque})` })
      if (t && !fnOf(m, callee) && !PURE.test(name) && !KNOWN.test(name) && !QAT.test(rb?.from?.spec ?? '') && !rb?.fn) {
        const third = rb?.from && !rb.from.spec.startsWith('.')
        const method = callee.type === 'MemberExpression'
        // (a method of the app's own value, or of a secret, is a flow, not a boundary)
        if (method) {
          const root = rootB(m, callee.object)
          const global = !root && /^[a-z]/i.test(nameOf(callee.object)?.split('.')[0] ?? '') && !/^(this)$/.test(nameOf(callee.object) ?? '')
          const fromThird = real(root)?.from && !real(root)!.from!.spec.startsWith('.') && !QAT.test(real(root)!.from!.spec)
          if (fromThird || (global && !taintOf(m, callee.object))) return report(m, SINK.unchecked, n, { path: trail(t, `${name}()`), boundary: `${name} (${fromThird ? real(root)!.from!.spec : 'a global'})` })
        } else if (third || !rb) {
          if (!/^(Error|TypeError|RangeError|URL|URLSearchParams|Map|Set|Date|RegExp|Promise|Array|Object)$/.test(name)) return report(m, SINK.unchecked, n, { path: trail(t, `${name}()`), boundary: `${name} (${third ? rb!.from!.spec : 'a global'})` })
        }
      }
      return
    }
    if (n.type === 'NewExpression') {
      const name = nameOf(unparen(n.callee)) ?? ''
      const t = n.arguments.reduce((a: Path | null, x: Node) => union(a, taintOf(m, x)), null)
      if (t && /^(WebSocket|EventSource)$/.test(name)) return report(m, SINK.server, n, { path: trail(t, `new ${name}()`) })
      if (t && name === 'Function') return report(m, SINK.unchecked, n, { path: trail(t, 'new Function()'), boundary: 'new Function (code from a string)' })
      // (an instance of the app's own class: its fields are not followed — 14 D, M1)
      const cls = unparen(n.callee).type === 'Identifier' ? real(m.refs.get(unparen(n.callee))) : undefined
      if (t && cls && !cls.from && /^[A-Z]/.test(name)) return report(m, SINK.unchecked, n, { path: trail(t, `new ${name}()`), boundary: `an instance of ${name} (its fields are not followed)` })
      return
    }
    if (n.type === 'ThrowStatement') {
      const t = taintOf(m, n.argument)
      if (t) report(m, SINK.log, n, { path: trail(t, 'throw') })
      return
    }
    if (n.type === 'AssignmentExpression') {
      const t = taintOf(m, n.right)
      if (!t) return
      const left = unparen(n.left)
      const ln = nameOf(left) ?? ''
      if (/^((window|globalThis|self|document)\.)?location(\.(href|search|hash|pathname))?$/.test(ln)) return report(m, SINK.url, n, { path: trail(t, ln) })
      // (kept by the browser beyond the page: the tab's title and history, a window's name across origins — 14 D, M1)
      if (/^document\.title$|^(window|globalThis|self)\.name$/.test(ln)) return report(m, SINK.storage, n, { path: trail(t, ln) })
      // (a DOM property the browser fetches when set: img.src, new Image().src, a.href, form.action — 14 D, M1)
      if (left.type === 'MemberExpression' && !left.computed && URL_PROPS.test(left.property.name ?? '') && !HELD.test(real(rootB(m, left))?.made ?? '')) return report(m, SINK.url, n, { path: trail(t, `${ctxt(m, left)} =`) })
      if (/^document\.cookie$/.test(ln)) return report(m, SINK.storage, n, { path: trail(t, 'document.cookie') })
      // (a query() signal written in .qx — `q = t` — writes the URL; Phase 14 B: the mutation test's find)
      if (left.type === 'Identifier' && real(m.refs.get(left))?.made === 'query') return report(m, SINK.url, n, { path: trail(t, `${left.name} =`) })
      if (left.type === 'MemberExpression') {
        const root = real(rootB(m, left))
        if (root?.made === 'shared') return report(m, SINK.sync, n, { path: trail(t, `${ctxt(m, left)} =`) })
        if (root?.made === 'store' && root.persist && root.persist !== 'vault') return report(m, SINK.storage, n, { path: trail(t, `${ctxt(m, left)} = (persist: '${root.persist}')`) })
        if (root?.made === 'store' && root.cold) return report(m, SINK.storage, n, { path: trail(t, `${ctxt(m, left)} = (cold)`) })
        if (left.computed && unparen(left.property).type !== 'Literal' && !root) return report(m, SINK.unchecked, n, { path: trail(t, `${ctxt(m, left)} =`), boundary: 'a dynamic key on an object this app does not hold' })
        // (a global: every script in the page reads it, a package's or a third party's — 14 D, M1)
        const g = unparen(left.object)
        if (g.type === 'Identifier' && /^(window|globalThis|self)$/.test(g.name) && !m.refs.get(g)) return report(m, SINK.unchecked, n, { path: trail(t, `${ctxt(m, left)} =`), boundary: 'a global (any script in the page reads it)' })
      }
      return
    }
    if (n.type === 'TSAsExpression' && n.typeAnnotation?.type === 'TSAnyKeyword') {
      const t = taintOf(m, n.expression)
      if (t) report(m, SINK.unchecked, n, { path: trail(t, 'as any'), boundary: '`as any` (its type no longer says secret)' })
      return
    }
    if (n.type === 'JSXElement') {
      const opening = n.openingElement
      const tag = opening.name?.type === 'JSXIdentifier' ? opening.name.name : ''
      const c = /^[A-Z]/.test(tag) ? real(m.refs.get(opening.name)) : undefined
      // (a form whose action is another origin's, written in the markup: what its fields hold is posted
      // there — a hidden input with a secret in it is a request to that origin; 14 D, M1)
      const action = tag === 'form' && opening.attributes.find((a: Node) => a.type === 'JSXAttribute' && a.name.name === 'action')
      if (action?.value?.type === 'Literal' && /^(https?:)?\/\//.test(String(action.value.value)))
        walkNodes(n, (x) => {
          if (x.type !== 'JSXElement' || !/^(input|textarea|select|button)$/.test(x.openingElement.name?.name ?? '')) return
          for (const f of x.openingElement.attributes) {
            const fname = f.name?.type === 'JSXNamespacedName' ? `${f.name.namespace.name}:${f.name.name.name}` : f.name?.name
            const ft = f.value?.type === 'JSXExpressionContainer' && /^(value|defaultValue|bind:value)$/.test(fname ?? '') ? taintOf(m, f.value.expression) : null
            if (ft) report(m, SINK.server, f, { path: trail(ft, `<form action="${action.value.value}">`) })
          }
        })
      for (const a of opening.attributes) {
        if (a.type !== 'JSXAttribute') continue
        const name = a.name.type === 'JSXIdentifier' ? a.name.name : a.name.type === 'JSXNamespacedName' ? `${a.name.namespace.name}:${a.name.name.name}` : ''
        const t = a.value?.type === 'JSXExpressionContainer' ? taintOf(m, a.value.expression) : null
        if (!t) continue
        if (!c && (tag === 'form' || tag === 'button' || tag === 'input') && /^(action|formaction)$/.test(name)) report(m, SINK.server, a, { path: trail(t, `<${tag} ${name}>`) })
        // (a style the browser may fetch from — url() — and a meta refresh's target: 14 D, M1)
        else if (!c && (name === 'style' || name.startsWith('style:') || (tag === 'meta' && name === 'content'))) report(m, SINK.url, a, { path: trail(t, `<${tag} ${name}>`) })
        else if (!c && URL_ATTRS.test(name)) report(m, SINK.url, a, { path: trail(t, `<${tag} ${name}>`) })
        // (a component the analysis cannot see into: a package's, or another framework's)
        else if (/^[A-Z]/.test(tag) && (!c?.fn) && c?.from && (!c.from.spec.startsWith('.') || /\.(vue|jsx)$/.test(c.from.spec)) && !QAT.test(c.from.spec)) report(m, SINK.unchecked, a, { path: trail(t, `<${tag} ${name}>`), boundary: `<${tag}> from ${c.from.spec}` })
      }
      return
    }
    void comp
  }
  /** what a function returns (a load's data) */
  function returns(m: Mod, fn: Node): Path | null {
    const hit = memoRet.get(fn)
    if (hit !== undefined && hit.round === roundNo) return hit.p
    const p = returns0(m, fn)
    memoRet.set(fn, { round: roundNo, p })
    return p
  }
  function returns0(m: Mod, fn: Node): Path | null {
    if (fn.body.type !== 'BlockStatement') return taintOf(m, fn.body)
    let p: Path | null = null
    const walk = (n: Node) => {
      if (p || !n || typeof n !== 'object') return
      if (n.type === 'ReturnStatement') return void (p = taintOf(m, n.argument))
      if (FN.has(n.type)) return
      for (const c of childNodes(n)) walk(c)
    }
    walk(fn.body)
    return p
  }
  function rootB(m: Mod, e: Node): B | undefined {
    let r = unparen(e)
    while (r.type === 'MemberExpression' || r.type === 'CallExpression') r = unparen(r.type === 'MemberExpression' ? r.object : r.callee)
    return r.type === 'Identifier' ? m.refs.get(r) : undefined
  }
  function isScenario(m: Mod, e: Node) {
    return real(rootB(m, e))?.made === 'scenario'
  }
  /** `api.<tag>.<op>(…)`: `api` from the app's contract (a relative import), or one named `api` */
  function apiCall(m: Mod, callee: Node) {
    if (callee.type !== 'MemberExpression') return false
    const parts = (nameOf(callee) ?? '').split('.')
    if (parts.length < 3 || parts[0] !== 'api') return false
    const b = real(rootB(m, callee))
    return !b || !!b.from?.spec.startsWith('.') || b.file !== m.file || true
  }
  /** `to.<route>(…)`: the typed routes, from the app's routes.js */
  function toRoutes(m: Mod, callee: Node) {
    const b = rootB(m, callee)
    return !!b?.from && /routes(\.[jt]s)?$/.test(b.from.spec)
  }
  function ctxt(m: Mod, n: Node | null | undefined) {
    return n ? m.src.slice(n.start, Math.min(n.end, n.start + 40)) : ''
  }

  const flows: SecretFlow[] = []
  for (const m of mods.values())
    for (const [id, b] of m.refs) {
      const t = real(b)?.taint
      if (t && (id.type === 'Identifier' || id.type === 'JSXIdentifier')) flows.push({ file: m.file, name: id.name, start: id.start, end: id.end, path: t })
    }
  return { diagnostics: [...out.values()].sort((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : a.start - b.start)), flows: flows.sort((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : a.start - b.start)) }
}
