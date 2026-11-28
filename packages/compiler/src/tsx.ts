/**
 * The standard `.tsx` surface (additions prompt §3). A `.tsx`/`.jsx` file has no macros, blocks or
 * `<style>`: it uses the explicit runtime API (`const n = state(0)`, `n()`, `n.set(v)`) and
 * control-flow components imported from `@qatjs/core`. Those imports are *compile targets*: the compiler
 * lowers them to exactly what the `.qx` macro or block compiles to, so both surfaces produce the
 * same output. `<If>/<For>/<Switch>/<Try>` become the `Qx*` block nodes here, before scope analysis,
 * so a `<For>` callback's parameters become the block's item and index bindings.
 */
import { type Node, walk } from './ast'
import type { Diagnostic } from './diagnostics'
import { diag } from './diagnostics'
import type { QxBranch, QxFor, QxIf, QxSwitch, QxTry } from './ast'
import type { Binding, ScopeInfo } from './scope'

/** names `qat` exports for `.tsx` that exist only as compile targets (no runtime code) */
export const TSX_TARGETS = new Set([
  'state', 'shallow', 'derived', 'load', 'effect', 'watch', 'mount', 'unmount', 'idle', 'provide', 'inject', 'raw', 'untrack', 'batch',
  'emits', 'expose', 'define', 'Portal', 'Dynamic', 'If', 'For', 'Switch', 'Case', 'Default', 'Try', 'withModifiers', 'defer', 'transition', 'chunked',
])
const CONTROL = new Set(['If', 'For', 'Switch', 'Try'])

/** `.tsx`/`.jsx` (not `.qx`, `.qx.ts`): compiled with the explicit-API rules */
export const isTsx = (file: string) => /\.[jt]sx$/.test(file) && !/\.qx\.[jt]sx?$/.test(file)

/** compile targets imported from `@qatjs/core`: import binding → exported name */
export function tsxTargets(program: Node, info: ScopeInfo): Map<Binding, string> {
  const out = new Map<Binding, string>()
  for (const s of program.body as Node[]) {
    if (s.type !== 'ImportDeclaration' || s.source.value !== '@qatjs/core' || s.importKind === 'type') continue
    for (const sp of s.specifiers) {
      if (sp.type !== 'ImportSpecifier' || sp.importKind === 'type') continue
      const name = sp.imported.name ?? sp.imported.value
      const b = info.decls.get(sp.local)
      if (b && TSX_TARGETS.has(name)) out.set(b, name)
    }
  }
  return out
}

/** local names of the control-flow components imported from `@qatjs/core` (local → exported) */
function controlImports(program: Node): Map<string, string> {
  const m = new Map<string, string>()
  for (const s of program.body as Node[])
    if (s.type === 'ImportDeclaration' && s.source.value === '@qatjs/core' && s.importKind !== 'type')
      for (const sp of s.specifiers) {
        const name = sp.type === 'ImportSpecifier' ? (sp.imported.name ?? sp.imported.value) : null
        if (name && (CONTROL.has(name) || name === 'Case' || name === 'Default')) m.set(sp.local.name, name)
      }
  return m
}

/**
 * Replace `<If>`, `<For>`, `<Switch>` and `<Try>` elements in JSX children with block nodes.
 * In a `.qx` file they still compile (to the same nodes) but are reported as `QX-CONTROL-COMPONENT`.
 */
export function lowerControlFlow(program: Node, src: string, file: string, tsx: boolean, diagnostics: Diagnostic[]) {
  const names = controlImports(program)
  if (!names.size) return
  const kind = (el: Node): string | null => {
    const n = el.type === 'JSXElement' ? el.openingElement.name : null
    return n?.type === 'JSXIdentifier' ? (names.get(n.name) ?? null) : null
  }
  const attr = (el: Node, name: string): Node | undefined =>
    el.openingElement.attributes.find((a: Node) => a.type === 'JSXAttribute' && a.name.type === 'JSXIdentifier' && a.name.name === name)
  const value = (a: Node | undefined): Node | null => {
    const v = a?.value
    if (!v) return null
    return v.type === 'JSXExpressionContainer' ? (v.expression.type === 'JSXEmptyExpression' ? null : v.expression) : v
  }
  const error = (n: Node, message: string) => diagnostics.push(diag('QX-CONTROL-PROPS', src, file, n.start, n.end, { message }))
  const unparen = (e: Node): Node => (e.type === 'ParenthesizedExpression' ? unparen(e.expression) : e)
  /** an expression as JSX children: a JSX element stays itself, anything else becomes `{expr}` */
  const asChildren = (e: Node): Node[] => {
    const x = unparen(e)
    if (x.type === 'JSXElement') return [x]
    if (x.type === 'JSXFragment') return x.children
    return [{ type: 'JSXExpressionContainer', start: e.start, end: e.end, expression: e }]
  }
  /**
   * what stands where a prop that is needed was not given, after the error is said: the passes that
   * follow read a node there, and threw on none — the error that says what is missing was never
   * returned (`<For>` with no `each`, a `<Switch>` with no `on`: found by the fuzz, D358)
   */
  const none = (at: Node): Node => ({ type: 'Literal', start: at.start, end: at.start, value: null, raw: 'null' })
  const meaningful = (c: Node) => !(c.type === 'JSXText' && !c.value.trim()) && !(c.type === 'JSXExpressionContainer' && c.expression.type === 'JSXEmptyExpression')

  const lower = (el: Node): Node => {
    const k = kind(el)!
    if (!tsx) diagnostics.push(diag('QX-CONTROL-COMPONENT', src, file, el.openingElement.start, el.openingElement.end, { name: k }))
    if (k === 'If') {
      const node: QxIf = { type: 'QxIf', start: el.start, end: el.end, branches: [] }
      // <If when={a}>A</If> with fallback={<If when={b}>B</If>} is an else-if chain
      for (let cur: Node | null = el; cur; ) {
        const when = value(attr(cur, 'when'))
        if (!when) error(cur.openingElement, '<If> needs when={…}')
        node.branches.push({ type: 'QxBranch', start: cur.start, end: cur.end, test: when ?? none(cur), children: cur.children } as QxBranch)
        const fb = value(attr(cur, 'fallback'))
        cur = null
        if (fb) {
          const x = unparen(fb)
          if (x.type === 'JSXElement' && kind(x) === 'If') cur = x
          else node.branches.push({ type: 'QxBranch', start: fb.start, end: fb.end, test: null, children: asChildren(fb) } as QxBranch)
        }
      }
      return node
    }
    if (k === 'Switch') {
      const on = value(attr(el, 'on'))
      if (!on) error(el.openingElement, '<Switch> needs on={…}')
      const node: QxSwitch = { type: 'QxSwitch', start: el.start, end: el.end, discriminant: on ?? none(el), cases: [] }
      for (const c of el.children.filter(meaningful)) {
        const ck = c.type === 'JSXElement' && c.openingElement.name.type === 'JSXIdentifier' ? names.get(c.openingElement.name.name) : null
        if (ck !== 'Case' && ck !== 'Default') {
          error(c, '<Switch> children are <Case value={…}> and <Default>')
          continue
        }
        const test = ck === 'Case' ? value(attr(c, 'value')) : null
        if (ck === 'Case' && !test) error(c.openingElement, '<Case> needs value={…}')
        node.cases.push({ type: 'QxBranch', start: c.start, end: c.end, test: ck === 'Case' ? (test ?? none(c)) : null, children: c.children } as QxBranch)
      }
      return node
    }
    if (k === 'For') {
      const each = value(attr(el, 'each'))
      const key = value(attr(el, 'key'))
      const fns = el.children.filter(meaningful)
      const fn = fns.length === 1 && fns[0].type === 'JSXExpressionContainer' ? unparen(fns[0].expression) : null
      if (!each) error(el.openingElement, '<For> needs each={…}')
      if (!fn || (fn.type !== 'ArrowFunctionExpression' && fn.type !== 'FunctionExpression') || !fn.params.length || fn.params.length > 2) {
        error(el, '<For> takes one child: a function {(item, index) => …}')
        return { type: 'JSXExpressionContainer', start: el.start, end: el.end, expression: { type: 'Literal', start: el.start, end: el.start, value: null } }
      }
      if (key && fn.params[0].type !== 'Identifier') error(fn.params[0], 'with key={…} the item is an accessor: name it (item) and read item()')
      let body: Node | null = fn.body
      if (body!.type === 'BlockStatement') {
        // `{ …; return <li/> }` is not a block body the list can render once per item
        const ret = body!.body.length === 1 && body!.body[0].type === 'ReturnStatement' ? body!.body[0].argument : null
        if (!ret) error(fn.body, 'the <For> callback must return JSX directly: (item) => <li>…</li>')
        body = ret
      }
      const node: QxFor = { type: 'QxFor', start: el.start, end: el.end, item: fn.params[0], index: fn.params[1] ?? null, iterable: each ?? none(el), children: body ? asChildren(body) : [] }
      ;(node as any).keyFn = key
      return node
    }
    // Try
    const fb = value(attr(el, 'fallback'))
    const node: QxTry = { type: 'QxTry', start: el.start, end: el.end, children: el.children, params: [], handler: [], catchStart: fb?.start ?? el.start }
    const x = fb && unparen(fb)
    if (x && (x.type === 'ArrowFunctionExpression' || x.type === 'FunctionExpression')) {
      node.params = x.params
      node.handler = x.body.type === 'BlockStatement' ? [] : asChildren(x.body)
      if (x.body.type === 'BlockStatement') error(x.body, 'the <Try> fallback must return JSX directly: (err, retry) => <p>…</p>')
    } else if (fb) node.handler = asChildren(fb)
    return node
  }

  const HOLDERS = new Set(['JSXElement', 'JSXFragment', 'QxBranch', 'QxFor', 'QxTry'])
  walk(program, (n) => {
    if (!HOLDERS.has(n.type)) return
    for (const key of ['children', 'handler']) {
      const list = n[key]
      if (Array.isArray(list)) for (let i = 0; i < list.length; i++) if (list[i].type === 'JSXElement' && kind(list[i])) list[i] = lower(list[i])
    }
  })
  // control flow as a component's whole result (`return <If when={…}>…</If>`, React's early
  // returns after migrate): the block itself is the result. Elsewhere outside JSX children (an
  // argument, a variable) it is an error: a block renders in place.
  walk(program, (n) => {
    for (const k of Object.keys(n)) {
      const v = n[k]
      const list = Array.isArray(v) && n.type === 'ArrayExpression' ? v : null
      for (const [i, x] of list ? list.entries() : [[-1, v] as const]) {
        if (!x || typeof x !== 'object' || x.type !== 'JSXElement' || !kind(x) || n.type === 'JSXElement') continue
        const result = n.type === 'ReturnStatement' || n.type === 'ParenthesizedExpression' || n.type === 'ArrayExpression' || (n.type === 'ArrowFunctionExpression' && k === 'body')
        if (!result) {
          diagnostics.push(diag('QX-CONTROL-ROOT', src, file, x.start, x.openingElement.end, { name: kind(x)! }))
          continue
        }
        const lowered = lower(x)
        // the lowered block's own children may hold control components too
        walk(lowered, (m) => {
          if (!HOLDERS.has(m.type)) return
          for (const key of ['children', 'handler']) {
            const kids = m[key]
            if (Array.isArray(kids)) for (let j = 0; j < kids.length; j++) if (kids[j].type === 'JSXElement' && kind(kids[j])) kids[j] = lower(kids[j])
          }
        })
        if (list) list[i] = lowered
        else n[k] = lowered
      }
    }
  })
}
