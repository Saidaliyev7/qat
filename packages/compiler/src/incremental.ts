// 10b B6, D291: a `derived` whose body is a collection chain, recognized and proved for delta mode
// (`@qatjs/core/collections/delta`). The chain: a deep store collection (a `state([...])`, or a path into one),
// then `filter`, `map` and `sortBy` stages in any order, then at most one end — `length`, `reduce`,
// `find`, `some`, `every` or `groupBy`. `sortBy`, `groupBy` and the reducers `sum`, `count`, `avg` are
// @qatjs/core/collections', recognized by identity. Every callback is written in place, takes one parameter
// (the reducer of a `reduce`, two) and is proved pure: it reads only its parameters, its own locals,
// signals (state, derived, props: a change of one reruns what read it), constants and pure built-ins,
// and writes nothing outside itself. Anything else is not a chain or not proved: the `derived` is
// left as written, and the reason is what `qatjs check --suggest` says.
import type { Node } from './ast'
import { walk } from './ast'
import type { Binding, ScopeInfo } from './scope'

export const COLLECTIONS = '@qatjs/core/collections'

export interface Chain {
  /** the collection (an identifier or a member path rooted at a deep state) */
  source: Node
  /** `[0 filter | 1 map | 2 sortBy, callback]`, in order */
  stages: [0 | 1 | 2, Node][]
  /** `[0]` length, `[1, reducer, init, inverse]`, `[2..5, callback]` find, some, every, groupBy */
  end: { kind: number; fn?: Node; init?: Node; inverse: number } | null
}
export type Analysis = { chain: Chain } | { reason: string } | null

const STAGES: Record<string, 0 | 1> = { filter: 0, map: 1 }
const ENDS: Record<string, number> = { reduce: 1, find: 2, some: 3, every: 4 }
/** what a callback may call on a value: methods that read and return, never mutate */
const PURE_METHODS = new Set(
  'toLowerCase toUpperCase toLocaleLowerCase toLocaleUpperCase trim trimStart trimEnd includes startsWith endsWith indexOf lastIndexOf slice substring at charAt charCodeAt codePointAt padStart padEnd split concat replace replaceAll repeat toFixed toPrecision toString localeCompare normalize join filter map some every find findIndex findLast findLastIndex reduce reduceRight flat flatMap keys values entries getTime getFullYear getMonth getDate getDay getHours getMinutes valueOf toISOString has get'.split(
    ' ',
  ),
)
/** the globals a callback may read, and those of their members it may call */
const PURE_GLOBALS = new Set(['Math', 'Number', 'String', 'Boolean', 'Object', 'Array', 'JSON', 'Infinity', 'NaN', 'undefined', 'isNaN', 'isFinite', 'parseInt', 'parseFloat'])
const PURE_STATICS: Record<string, Set<string> | null> = {
  Math: null, // (every member but random)
  Number: new Set(['isFinite', 'isNaN', 'isInteger', 'parseFloat', 'parseInt']),
  Object: new Set(['keys', 'values', 'entries', 'hasOwn']),
  Array: new Set(['isArray']),
  JSON: new Set(['stringify']),
}

/** the name `callee` was imported as from @qatjs/core/collections, if it was */
function fromCollections(callee: Node, info: ScopeInfo): string | null {
  if (callee.type !== 'Identifier') return null
  const b = info.refs.get(callee)
  if (!b || b.kind !== 'import' || b.decl.type !== 'ImportDeclaration' || b.decl.source.value !== COLLECTIONS) return null
  const sp = (b.decl.specifiers as Node[]).find((s) => s.local === b.id)
  return sp?.type === 'ImportSpecifier' ? (sp.imported.name ?? sp.imported.value) : null
}

const unparen = (e: Node): Node => (e.type === 'ParenthesizedExpression' || e.type === 'TSAsExpression' || e.type === 'TSSatisfiesExpression' || e.type === 'TSNonNullExpression' ? unparen(e.expression) : e)
const isFn = (n: Node) => n.type === 'ArrowFunctionExpression' || n.type === 'FunctionExpression'

/**
 * The chain of a `derived` body, with the reason it cannot run in delta mode, or null when the body
 * is not a chain over a collection at all.
 * @param src the file's text (for the reasons' quotes)
 */
export function analyzeChain(body: Node, info: ScopeInfo, src: string, constant: (b: Binding) => boolean, tsx = false): Analysis {
  const text = (n: Node) => src.slice(n.start, n.end)
  const stages: [0 | 1 | 2, Node][] = []
  let end: Chain['end'] = null
  let e = unparen(body)
  let reason: string | null = null
  const why = (r: string) => (reason ??= r)
  // ---- the end
  if (e.type === 'MemberExpression' && !e.computed && e.property.name === 'length') (end = { kind: 0, inverse: 0 }), (e = unparen(e.object))
  else if (e.type === 'CallExpression') {
    const c = e.callee
    const m = c.type === 'MemberExpression' && !c.computed ? c.property.name : null
    const args = e.arguments as Node[]
    if (m && m in ENDS) {
      const kind = ENDS[m]
      if (kind === 1) {
        if (args.length !== 2) why('`reduce` without an initial value')
        const [r, init] = args
        const named = r && fromCollections(r, info)
        const numeric = !!init && ((init.type === 'Literal' && typeof init.value === 'number') || (init.type === 'UnaryExpression' && init.operator === '-' && init.argument.type === 'Literal'))
        const plus = r && isFn(r) && r.params.length === 2 && r.params.every((p: Node) => p.type === 'Identifier') && unparen(r.body).type === 'BinaryExpression' && unparen(r.body).operator === '+' && text(unparen(r.body).left) === r.params[0].name && text(unparen(r.body).right) === r.params[1].name
        const inverse = !numeric ? 0 : named === 'sum' || plus ? 1 : named === 'count' ? 2 : named === 'avg' ? 3 : 0
        if (r && !named && !(isFn(r) && r.params.length <= 2)) why(`the reducer \`${text(r)}\` is not written in place`)
        end = { kind, fn: r, init, inverse }
      } else end = { kind, fn: args[0], inverse: 0 }
      e = unparen(c.object)
    } else if (fromCollections(c, info) === 'groupBy') {
      end = { kind: 5, fn: args[1], inverse: 0 }
      e = unparen(args[0] ?? e)
    }
  }
  // ---- the stages, outermost first
  for (;;) {
    if (e.type === 'CallExpression') {
      const c = e.callee
      const m = c.type === 'MemberExpression' && !c.computed ? c.property.name : null
      const args = e.arguments as Node[]
      if (m && m in STAGES) {
        stages.unshift([STAGES[m], args[0]])
        if (args.length !== 1) why(`\`${m}\` with ${args.length} arguments`)
        e = unparen(c.object)
        continue
      }
      if (fromCollections(c, info) === 'sortBy' && args.length === 2) {
        stages.unshift([2, args[1]])
        e = unparen(args[0])
        continue
      }
      if (m && (m in ENDS || m === 'length') || fromCollections(c, info) === 'groupBy') why(`\`${m ?? 'groupBy'}\` in the middle of the chain: only its end may reduce`)
    }
    if (e.type === 'MemberExpression' && !e.computed && e.property.name === 'length') why('`length` in the middle of the chain: only its end may reduce')
    break
  }
  if (!stages.length && (!end || end.kind === 0)) return null
  // ---- the collection: a deep state, or a path into one (.tsx: read as a call, `rows()`)
  let root = e
  while (root.type === 'MemberExpression' && !root.computed) root = root.object
  if (tsx && root.type === 'CallExpression' && !root.arguments.length) root = root.callee
  const b = root.type === 'Identifier' ? info.refs.get(root) : null
  if (!b?.role || b.role.type !== 'state' || !b.role.deep || (tsx && root === e)) {
    if (e.type !== 'Identifier' && e.type !== 'MemberExpression' && !(tsx && e.type === 'CallExpression')) return null
    why(`\`${text(e)}\` is not a deep store collection (a \`state([...])\` or a path into one)`)
  }
  // ---- the callbacks
  const callbacks: [Node, number][] = [...stages.map(([, f]) => [f, 1] as [Node, number])]
  if (end?.fn && !(end.kind === 1 && fromCollections(end.fn, info))) callbacks.push([end.fn, end.kind === 1 ? 2 : 1])
  for (const [f, params] of callbacks) {
    if (!f || !isFn(f)) {
      why(`the callback \`${f ? text(f) : ''}\` is not written in place (the compiler proves a function it can see)`)
      continue
    }
    if (f.async || f.generator) why('an async or generator callback')
    else if (f.params.length > params) why(`\`${text(f)}\` takes ${f.params.length > 1 && params === 1 ? 'the index' : 'more than its element'}: an index changes with every insertion`)
    else {
      const r = impurity(f, info, text, constant, tsx)
      if (r) why(`\`${text(f).length > 40 ? text(f).slice(0, 40) + '…' : text(f)}\` ${r}`)
    }
  }
  if (reason) return { reason }
  return { chain: { source: e, stages, end } }
}

const signal = (b: Binding) => !!b.role && ['state', 'derived', 'load', 'prop', 'accessor'].includes(b.role.type)

/** what keeps a callback from being proved pure, or null */
function impurity(fn: Node, info: ScopeInfo, text: (n: Node) => string, constant: (b: Binding) => boolean, tsx: boolean): string | null {
  const inside = (b: Binding) => b.id.start >= fn.start && b.id.end <= fn.end
  const target = (n: Node): Node => (n.type === 'MemberExpression' ? target(n.object) : n)
  let bad: string | null = null
  walk(fn, (n: Node) => {
    if (bad) return false
    switch (n.type) {
      case 'AssignmentExpression':
      case 'UpdateExpression': {
        const t = target(n.type === 'AssignmentExpression' ? n.left : n.argument)
        const b = t.type === 'Identifier' ? info.refs.get(t) : null
        if (!b || !inside(b) || t !== (n.left ?? n.argument)) bad = `writes \`${text(n.left ?? n.argument)}\``
        return
      }
      case 'UnaryExpression':
        if (n.operator === 'delete') bad = 'deletes a property'
        return
      case 'AwaitExpression':
      case 'YieldExpression':
        bad = 'waits'
        return
      case 'ThisExpression':
        bad = 'reads `this`'
        return
      case 'NewExpression':
        bad = `creates \`new ${text(n.callee)}\` (a Date reads the clock)`
        return
      case 'CallExpression': {
        const c = unparen(n.callee)
        if (c.type === 'Identifier') {
          const b = info.refs.get(c)
          if (b === null) {
            if (!PURE_GLOBALS.has(c.name)) bad = `calls \`${c.name}()\``
          } else if (b && !inside(b) && !fromCollections(c, info) && !(tsx && signal(b))) bad = `calls \`${c.name}()\`, which the compiler cannot prove pure`
          return
        }
        if (c.type === 'MemberExpression' && !c.computed) {
          const o = unparen(c.object)
          const name = c.property.name
          if (o.type === 'Identifier' && info.refs.get(o) === null && o.name in PURE_STATICS) {
            const allowed = PURE_STATICS[o.name]
            if (allowed ? !allowed.has(name) : name === 'random') bad = `calls \`${o.name}.${name}()\``
          } else if (o.type === 'Identifier' && o.name === 'Date' && info.refs.get(o) === null) bad = 'reads the clock (`Date.now()`)'
          else if (!PURE_METHODS.has(name)) bad = `calls \`.${name}()\`, which may change what it is called on`
          return
        }
        bad = `calls \`${text(c)}\``
        return
      }
      case 'Identifier': {
        if (!info.refs.has(n)) return
        const b = info.refs.get(n)
        if (b === null) {
          if (!PURE_GLOBALS.has(n.name)) bad = `reads the global \`${n.name}\``
          return
        }
        if (!b || inside(b) || fromCollections(n, info)) return
        // (a signal: a change of it reruns what read it — the whole chain, which is correct; .tsx's
        // props object reads through getters, as a signal)
        if (signal(b) || (tsx && b.kind === 'param' && /^props$/.test(b.name))) return
        if (!constant(b)) bad = `reads \`${n.name}\`, which may change without telling the chain`
        return
      }
    }
  })
  return bad
}
