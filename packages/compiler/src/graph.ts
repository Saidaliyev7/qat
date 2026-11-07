/**
 * The reactive graph of a file's components, from the compile (additions §6.1): each `state`,
 * `derived`, `load` and prop, and what reads it — DOM positions (text, attributes, blocks), other
 * derived values, effects and watches, child components' props — and where. `qatjs explain` prints
 * it, the language server's inlay hints count it, and the devtools (Phase 8) will show the same
 * data. Static: nothing runs.
 */
import type { Node } from './ast'
import type { Ctx } from './context'
import type { Binding } from './scope'

export type ReaderKind = 'text' | 'attribute' | 'block' | 'derived' | 'load' | 'effect' | 'watch' | 'prop' | 'handler' | 'setup'

export interface Reader {
  kind: ReaderKind
  /**
   * text/attribute/block: the element (`<p>`) or block (`{if}`); derived: its name; load: the
   * load's name (its function or key reads the value: it refetches when it changes); prop: the
   * component; effect/watch: ''
   */
  target: string
  /** attribute or prop name, when there is one */
  name?: string
  line: number
  col: number
}

export interface Reactive {
  name: string
  kind: 'state' | 'derived' | 'load' | 'prop'
  line: number
  col: number
  readers: Reader[]
}

export interface ComponentGraph {
  name: string
  line: number
  reactive: Reactive[]
}

/** what reactive reads amount to: the inlay hint's numbers */
export function summary(r: Reactive) {
  const nodes = r.readers.filter((x) => x.kind === 'text' || x.kind === 'attribute' || x.kind === 'block').length
  const derived = new Set(r.readers.filter((x) => x.kind === 'derived').map((x) => x.target)).size
  const components = new Set(r.readers.filter((x) => x.kind === 'prop').map((x) => x.target)).size
  const effects = r.readers.filter((x) => x.kind === 'effect' || x.kind === 'watch').length
  return { nodes, derived, components, effects }
}

const FUNCTION = new Set(['ArrowFunctionExpression', 'FunctionExpression', 'FunctionDeclaration'])

/** offset → 1-based line and column, by a binary search over the line starts (computed once) */
export function lineIndex(src: string): (offset: number) => { line: number; col: number } {
  const starts = [0]
  for (let i = src.indexOf('\n'); i >= 0; i = src.indexOf('\n', i + 1)) starts.push(i + 1)
  return (o: number) => {
    let lo = 0
    let hi = starts.length - 1
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1
      if (starts[mid] <= o) lo = mid
      else hi = mid - 1
    }
    return { line: lo + 1, col: o - starts[lo] + 1 }
  }
}

/**
 * Where a reference is read (the program graph, program.ts): the reader, and the node it hangs on —
 * the element of a text or attribute, the block of a block head, the call of a derived, load,
 * effect or watch, the child component's element of a prop, the function of a handler (null: a
 * read once at setup).
 */
export interface ReadSite {
  reader: Reader
  site: Node | null
  /** the reference */
  ref: Node
}

/** the classification of every reference, once per compile (reactiveGraph and program.ts share it) */
const classified = new WeakMap<Ctx, (ref: Node, home: Node | null) => ReadSite | null>()

/** the reader of one reference (`home`: the component function the walk stops at; null: the program) */
export function classifier(ctx: Ctx): (ref: Node, home: Node | null) => ReadSite | null {
  const hit = classified.get(ctx)
  if (hit) return hit
  const lc = lineIndex(ctx.src)
  const at = (n: Node) => lc(n.start)
  const parent = (n: Node) => ctx.printer.parentOf(n)
  const tagName = (el: Node) => {
    const n = el.openingElement?.name
    return n?.type === 'JSXIdentifier' ? n.name : n?.type === 'JSXMemberExpression' ? ctx.src.slice(n.start, n.end) : n?.type === 'JSXNamespacedName' ? `${n.namespace.name}:${n.name.name}` : 'fragment'
  }
  const attrName = (a: Node) => (a.name.type === 'JSXNamespacedName' ? `${a.name.namespace.name}:${a.name.name.name}` : a.name.name)
  const calleeName = (c: Node) => (c.callee?.type === 'Identifier' ? c.callee.name : null)
  const declared = (call: Node) => {
    const decl = parent(call)
    return decl?.type === 'VariableDeclarator' && decl.id.type === 'Identifier' ? decl.id.name : '?'
  }
  /** `load(fn, { key })`: the load whose function (`n`) or options object (`n`) this is */
  const loadOf = (n: Node): Node | null => {
    const p = parent(n)
    if (p?.type === 'CallExpression' && calleeName(p) === 'load' && (p.arguments[0] === n || p.arguments[1] === n)) return p
    // a function key: `{ key: () => … }`
    if (p?.type === 'Property' && p.value === n) {
      const o = parent(p)
      const call = o && parent(o)
      if (call?.type === 'CallExpression' && calleeName(call) === 'load' && call.arguments[1] === o) return call
    }
    return null
  }

  /** what a reference of a reactive value is read by, from its nearest meaningful ancestor */
  function classify(ref: Node, home: Node | null): ReadSite | null {
    const r = classifyAt(ref, home)
    return r && { reader: r[0], site: r[1], ref }
  }
  function classifyAt(ref: Node, home: Node | null): [Reader, Node | null] | null {
    const where = at(ref)
    let child = ref
    for (let n = parent(ref); n && n !== home; child = n, n = parent(n)) {
      // inside a function that runs later (a handler, a callback): not a reactive read, unless it
      // is a derived/effect/watch body or a reactive JSX function
      if (FUNCTION.has(n.type)) {
        const p = parent(n)
        const load = loadOf(n)
        if (load) return [{ kind: 'load', target: declared(load), ...where }, load]
        if (p?.type === 'CallExpression' && p.arguments.includes(n)) {
          const fn = calleeName(p)
          // (.tsx: `derived(() => …)`, the getter form)
          if (fn === 'derived' && p.arguments[0] === n) return [{ kind: 'derived', target: declared(p), ...where }, p]
          if (fn === 'effect') return [{ kind: 'effect', target: '', ...where }, p]
          if (fn === 'watch') return [{ kind: 'watch', target: '', ...where }, p]
          if (fn === 'mount' || fn === 'unmount' || fn === 'idle') return null
        }
        if (p?.type === 'JSXExpressionContainer' && parent(p)?.type === 'JSXAttribute') {
          const a = parent(p)!
          if (a.name.type === 'JSXNamespacedName' && a.name.namespace.name === 'on') return [{ kind: 'handler', target: `<${tagName(parent(parent(a)!)!)}>`, name: attrName(a), ...where }, n]
        }
        if (p?.type !== 'JSXExpressionContainer') return [{ kind: 'handler', target: '', ...where }, n]
      }
      if (n.type === 'CallExpression' && calleeName(n) === 'derived' && n.arguments.includes(child)) return [{ kind: 'derived', target: declared(n), ...where }, n]
      // the key of `load(fn, { key: [...] })` (reactive, D161)
      if (n.type === 'ObjectExpression' && loadOf(n)) return [{ kind: 'load', target: declared(loadOf(n)!), ...where }, loadOf(n)]
      if (n.type === 'CallExpression' && calleeName(n) === 'watch' && n.arguments[0] === child) return [{ kind: 'watch', target: '', ...where }, n]
      if (n.type === 'JSXAttribute') {
        const el = parent(parent(n)!)!
        const tag = tagName(el)
        if (/^[A-Z]/.test(tag)) return [{ kind: 'prop', target: tag, name: attrName(n), ...where }, el]
        if (n.name.type === 'JSXNamespacedName' && n.name.namespace.name === 'on') return [{ kind: 'handler', target: `<${tag}>`, name: attrName(n), ...where }, n]
        return [{ kind: 'attribute', target: `<${tag}>`, name: attrName(n), ...where }, el]
      }
      if (n.type === 'JSXExpressionContainer' && (parent(n)?.type === 'JSXElement' || parent(n)?.type === 'JSXFragment' || parent(n)?.type === 'QxBranch'))
        return [{ kind: 'text', target: parent(n)?.type === 'JSXElement' ? `<${tagName(parent(n)!)}>` : '', ...where }, parent(n)?.type === 'JSXElement' ? parent(n) : n]
      if (n.type === 'QxIf' || n.type === 'QxBranch') return [{ kind: 'block', target: '{if}', ...where }, n.type === 'QxBranch' ? parent(n) : n]
      if (n.type === 'QxFor') return [{ kind: 'block', target: '{for}', ...where }, n]
      if (n.type === 'QxSwitch') return [{ kind: 'block', target: '{switch}', ...where }, n]
    }
    return [{ kind: 'setup', target: '', ...where }, null]
  }

  classified.set(ctx, classify)
  return classify
}

export function reactiveGraph(ctx: Ctx): ComponentGraph[] {
  const at = lineIndex(ctx.src)
  const classify = classifier(ctx)
  const out: ComponentGraph[] = []
  for (const [fn, meta] of ctx.components) {
    const mine = (b: Binding) => {
      for (let s: any = b.scope; s; s = s.parent) if (s.node === fn) return true
      return false
    }
    const reactive: Reactive[] = []
    for (const b of ctx.info.bindings) {
      const role = b.role?.type
      if (role !== 'state' && role !== 'derived' && role !== 'load' && role !== 'prop') continue
      if (!mine(b)) continue
      const readers = b.references.map((r) => classify(r, fn)?.reader).filter((r): r is Reader => !!r)
      reactive.push({ name: b.name, kind: role, ...at(b.id.start), readers })
    }
    out.push({ name: meta.name, ...at(fn.start), reactive: reactive.sort((a, b) => a.line - b.line || a.col - b.col) })
  }
  return out.sort((a, b) => a.line - b.line)
}
