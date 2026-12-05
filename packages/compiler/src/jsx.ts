/**
 * JSX → DOM code (SPEC §4–§6). Static structure becomes one hoisted `template()` per root element;
 * dynamic attributes, events, bindings and children become runtime binder calls on nodes reached
 * with `firstChild`/`nextSibling`. Components become `component()` calls; blocks become `branch`,
 * `list` and `tryCatch`.
 */
import { type Node, walk } from './ast'
import { type ContentIR, type Ctx, ENTRY } from './context'
import type { ComponentInfo } from './macros'
import { type Code, gen } from './printer'
import { patternIds } from './scope'
import { type Mods, GESTURES, SWIPE, handlerLint, keyTest, modifierInName, parseMods, reactEvent } from './events'
import { phrase } from './diagnostics'
import { reactAttr } from './react-names'
import type { Binding } from './scope'
import { dataOmitSites } from './program'
import { virtualFor } from './virtual'

/** never in a snapshot's initializer: what may call, create, or hand back a function */
const NOT_A_VALUE = /^(CallExpression|NewExpression|ArrowFunctionExpression|FunctionExpression|ClassExpression|JSXElement|JSXFragment|AwaitExpression|YieldExpression|TaggedTemplateExpression|AssignmentExpression|UpdateExpression|ImportExpression|ChainExpression|SequenceExpression)$/

/**
 * A `const` holding a value taken once (10a (e)): its initializer only reads, computes and chooses
 * (identifiers, literals, member reads, operators, conditions, templates) — no call, no function, no
 * JSX — so what it holds is the same value for as long as the binding lives.
 */
function snapshotConst(b: Binding | null | undefined): boolean {
  if (!b || b.kind !== 'const' || b.role || !b.init || b.id.type !== 'Identifier') return false
  let value = true
  walk(b.init, (n: Node) => {
    if (NOT_A_VALUE.test(n.type) || (n.type === 'UnaryExpression' && n.operator === 'delete')) return (value = false), false
  })
  return value
}

const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr'])
/** attributes whose value is a URL the browser may navigate to or load */
const URL_ATTRS = new Set(['href', 'src', 'action', 'formaction', 'xlink:href', 'poster', 'cite'])
/** the attributes that are there or are not (HTML's boolean attributes, and `hidden`, which also takes a word) */
const FLAGS = /^(allowfullscreen|async|autofocus|autoplay|checked|controls|default|defer|disabled|formnovalidate|hidden|inert|ismap|itemscope|loop|multiple|muted|nomodule|novalidate|open|playsinline|readonly|required|reversed|selected)$/
const PROPS = new Set(['value', 'checked', 'selected', 'muted', 'indeterminate', 'textContent', 'innerHTML', 'innerText', 'defaultValue', 'defaultChecked'])
const SVG_ONLY = new Set([
  'circle', 'rect', 'path', 'g', 'line', 'polyline', 'polygon', 'ellipse', 'defs', 'use', 'symbol', 'linearGradient', 'radialGradient', 'stop', 'clipPath', 'mask', 'pattern', 'tspan', 'foreignObject', 'marker', 'filter',
])
const BLOCKS = new Set(['QxIf', 'QxFor', 'QxSwitch', 'QxTry'])
/** the start tags that close an open <p> (HTML's parser, "in body") */
const P_CLOSERS = /^(address|article|aside|blockquote|center|details|dialog|dir|div|dl|dd|dt|fieldset|figcaption|figure|footer|form|h[1-6]|header|hgroup|hr|li|listing|main|menu|nav|ol|p|pre|search|section|summary|table|ul|xmp)$/
const TABLE_PARTS = /^(table|thead|tbody|tfoot|tr)$/
/** attributes whose boolean is written as its word, "true" or "false": ARIA's states and properties that take one, HTML's enumerated ones */
const WORDED = /^(aria-(atomic|busy|checked|current|disabled|expanded|grabbed|haspopup|hidden|invalid|modal|multiline|multiselectable|pressed|readonly|required|selected)|draggable|spellcheck|contenteditable)$/
/** an attribute value that could be `true` or `false`: not a string, a number, a template, `String(…)`, `undefined` or `null` */
function mayBeBoolean(e: Node): boolean {
  while (e.type === 'ParenthesizedExpression' || e.type === 'TSAsExpression' || e.type === 'TSNonNullExpression' || e.type === 'TSSatisfiesExpression') e = e.expression
  if (e.type === 'Literal') return typeof e.value === 'boolean'
  if (e.type === 'TemplateLiteral') return false
  if (e.type === 'Identifier') return e.name !== 'undefined'
  if (e.type === 'ConditionalExpression') return mayBeBoolean(e.consequent) || mayBeBoolean(e.alternate)
  if (e.type === 'CallExpression') return !(e.callee.type === 'Identifier' && e.callee.name === 'String')
  if (e.type === 'BinaryExpression') return !['+', '-', '*', '/', '%', '**'].includes(e.operator)
  return true
}

const escText = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const escAttr = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;')
const quote = (s: string) => "'" + s.replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\n/g, '\\n') + "'"
const kebab = (s: string) => (s.startsWith('--') ? s : s.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase()))

const ENTITIES: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0', copy: '©', reg: '®', trade: '™', hellip: '…', mdash: '—',
  ndash: '–', laquo: '«', raquo: '»', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', times: '×', divide: '÷', middot: '·',
  bull: '•', deg: '°', plusmn: '±', para: '¶', sect: '§', euro: '€', pound: '£', yen: '¥', cent: '¢', larr: '←', rarr: '→',
  uarr: '↑', darr: '↓', harr: '↔', check: '✓', hearts: '♥', star: '☆', infin: '∞', ne: '≠', le: '≤', ge: '≥', shy: '\u00ad',
  zwj: '\u200d', zwnj: '\u200c', ensp: '\u2002', emsp: '\u2003', thinsp: '\u2009',
}

/** a numeric character reference's character; one that names none (past U+10FFFF) stays as written — `String.fromCodePoint` threw, out of compile() itself (D355) */
const codePoint = (n: number, written: string) => (n <= 0x10ffff ? String.fromCodePoint(n) : written)

/** JSX text and attribute strings decode HTML entities (unknown named ones stay as written) */
export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]*);/gi, (m, e: string) =>
    e[0] === '#' ? codePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : +e.slice(1), m) : (ENTITIES[e] ?? m),
  )
}

/** React's JSX whitespace rules */
export function cleanText(raw: string): string {
  const lines = raw.split(/\r\n|\n|\r/)
  let out = ''
  lines.forEach((line, i) => {
    let l = line.replace(/\t/g, ' ')
    if (i > 0) l = l.replace(/^[ ]+/, '')
    if (i < lines.length - 1) l = l.replace(/[ ]+$/, '')
    if (!l) return
    out += (out ? ' ' : '') + l
  })
  return out
}

const isComponentName = (n: Node) =>
  n.type === 'JSXMemberExpression' || (n.type === 'JSXIdentifier' && /^[A-Z_$]/.test(n.name) && !n.name.includes('-'))
const tagOf = (el: Node) => el.openingElement.name

type Item =
  | { kind: 'text'; text: string; node: Node }
  | { kind: 'element'; node: Node }
  | { kind: 'component'; node: Node }
  | { kind: 'block'; node: Node }
  | { kind: 'expr'; node: Node; expr: Node }

/** normalized children */
function items(ctx: Ctx, children: Node[]): Item[] {
  const out: Item[] = []
  for (const c of children) {
    if (c.type === 'JSXText') {
      const t = decodeEntities(cleanText(c.value))
      if (t) out.push({ kind: 'text', text: t, node: c })
    } else if (c.type === 'JSXExpressionContainer') {
      const e = c.expression
      if (e.type === 'JSXEmptyExpression') continue
      const lit = staticText(e, ctx)
      if (lit !== null) out.push({ kind: 'text', text: lit, node: c })
      else out.push({ kind: 'expr', node: c, expr: e })
    } else if (c.type === 'JSXElement') out.push({ kind: isComponentName(tagOf(c)) ? 'component' : 'element', node: c })
    else if (BLOCKS.has(c.type)) out.push({ kind: 'block', node: c })
    else if (c.type === 'JSXFragment') ctx.error('QX-FRAGMENT', c)
    else if (c.type === 'JSXSpreadChild') ctx.error('QX-PARSE', c, { message: 'A spread cannot stand as a child: write the values as children' })
  }
  // merge adjacent text
  const merged: Item[] = []
  for (const it of out) {
    const last = merged[merged.length - 1]
    if (it.kind === 'text' && last?.kind === 'text') last.text += it.text
    else merged.push(it.kind === 'text' ? { ...it } : it)
  }
  return merged
}

/** text of a compile-time constant string or number (folded into the template), else null */
function staticText(e: Node, ctx?: Ctx): string | null {
  if (e.type === 'Literal' && (typeof e.value === 'string' || typeof e.value === 'number')) return String(e.value)
  if (e.type === 'TemplateLiteral' && !e.expressions.length) return e.quasis[0].value.cooked
  const c = ctx && constant(ctx, e)
  return c && (typeof c.v === 'string' || typeof c.v === 'number') ? String(c.v) : null
}

const BINARY: Partial<Record<string, (a: any, b: any) => unknown>> = {
  '+': (a, b) => a + b,
  '-': (a, b) => a - b,
  '*': (a, b) => a * b,
  '/': (a, b) => a / b,
  '%': (a, b) => a % b,
  '<': (a, b) => a < b,
  '>': (a, b) => a > b,
  '<=': (a, b) => a <= b,
  '>=': (a, b) => a >= b,
  '===': (a, b) => a === b,
  '!==': (a, b) => a !== b,
}

/**
 * The value of an expression known at compile time: literals, `const` bindings initialized with
 * one (`const SIZE = 3`), and arithmetic, comparison, unary, conditional and template combinations.
 */
function constant(ctx: Ctx, e: Node, depth = 0): { v: unknown } | null {
  if (depth > 8) return null
  const k = (x: Node) => constant(ctx, x, depth + 1)
  switch (e.type) {
    case 'Literal':
      return e.regex || typeof e.value === 'bigint' ? null : { v: e.value }
    case 'ParenthesizedExpression':
    case 'TSAsExpression':
    case 'TSSatisfiesExpression':
      return k(e.expression)
    case 'Identifier': {
      const b = ctx.binding(e)
      if (!b || b.role || b.kind !== 'const' || !b.init || b.decl?.id !== b.id) return null
      return k(b.init)
    }
    case 'CallExpression': {
      const id = ctx.constantRead(e)
      return id ? k(id) : null
    }
    case 'TemplateLiteral': {
      let v = e.quasis[0].value.cooked
      for (let i = 0; i < e.expressions.length; i++) {
        const x = k(e.expressions[i])
        if (!x || (typeof x.v !== 'string' && typeof x.v !== 'number')) return null
        v += String(x.v) + e.quasis[i + 1].value.cooked
      }
      return { v }
    }
    case 'UnaryExpression': {
      const x = ['-', '+', '!'].includes(e.operator) && k(e.argument)
      if (!x) return null
      return { v: e.operator === '!' ? !x.v : e.operator === '-' ? -(x.v as number) : +(x.v as number) }
    }
    case 'BinaryExpression': {
      const op = BINARY[e.operator]
      const l = op && k(e.left)
      const r = l && k(e.right)
      if (!l || !r || ![l.v, r.v].every((v) => typeof v === 'string' || typeof v === 'number')) return null
      if (!['+', '===', '!=='].includes(e.operator) && (typeof l.v !== 'number' || typeof r.v !== 'number')) return null
      return { v: op!(l.v, r.v) }
    }
    case 'ConditionalExpression': {
      const t = k(e.test)
      return t && k(t.v ? e.consequent : e.alternate)
    }
  }
  return null
}

const isFunction = (e: Node) => e.type === 'ArrowFunctionExpression' || e.type === 'FunctionExpression'
const unparen = (e: Node): Node => (e.type === 'ParenthesizedExpression' ? unparen(e.expression) : e)

// ------------------------------------------------------------------ entry

/** roles for `{for}` items/indices and `{catch}` params, before references are rewritten */
export function assignBlockRoles(ctx: Ctx) {
  walk(ctx.program, (n) => {
    if (n.type === 'QxFor') {
      // .tsx: <For key={(item) => …}> (the function itself); .qx: key={…} on the single child
      // (Phase 11a: a `{for}` over a virtual is its recycler; its item an accessor, as a keyed row's)
      const recycled = virtualFor(n.iterable, ctx.info)
      ;(n as any).virtual = recycled
      const key = recycled ? null : (forKey(n) ?? (n as any).keyFn ?? null)
      ;(n as any).key = key
      const ids = patternIds(n.item)
      if (key || recycled) {
        if (n.item.type === 'Identifier') {
          const b = ctx.info.decls.get(n.item)
          if (b) b.role = { type: 'accessor' }
        } else {
          const param = ctx.uid('item')
          ;(n as any).param = param
          // destructured keyed item: each binding reads through the accessor
          const visit = (pat: Node, path: { key: string; fallback: Node | null }[]) => {
            if (pat.type === 'ObjectPattern')
              for (const prop of pat.properties) {
                if (prop.type === 'RestElement') continue
                const k = prop.key.type === 'Identifier' ? prop.key.name : String(prop.key.value)
                let v = prop.value
                let fb: Node | null = null
                if (v.type === 'AssignmentPattern') (fb = v.right), (v = v.left)
                if (v.type === 'Identifier') {
                  const b = ctx.info.decls.get(v)
                  if (b) {
                    b.role = { type: 'prop', path: [], fallback: fb, props: param + '()' }
                    ;(b as any).segments = [...path, { key: k, fallback: fb }]
                  }
                } else visit(v, [...path, { key: k, fallback: fb }])
              }
            else if (pat.type === 'ArrayPattern')
              pat.elements.forEach((el: Node | null, i: number) => {
                if (!el) return
                if (el.type === 'Identifier') {
                  const b = ctx.info.decls.get(el)
                  if (b) {
                    b.role = { type: 'prop', path: [], fallback: null, props: param + '()' }
                    ;(b as any).segments = [...path, { key: String(i), fallback: null }]
                  }
                } else visit(el, [...path, { key: String(i), fallback: null }])
              })
          }
          visit(n.item, [])
          void ids
        }
      }
      if (n.index) for (const id of patternIds(n.index)) {
        const b = ctx.info.decls.get(id)
        if (b) b.role = { type: 'accessor' }
      }
    } else if (n.type === 'QxTry' && n.params[0]) {
      const b = ctx.info.decls.get(n.params[0])
      if (b) b.role = { type: 'accessor' }
    }
  })
}

/** the `key={…}` attribute of the single direct child of a `{for}`, if any */
function forKey(n: Node): Node | null {
  const kids = n.children.filter((c: Node) => !(c.type === 'JSXText' && !cleanText(c.value)) && !(c.type === 'JSXExpressionContainer' && c.expression.type === 'JSXEmptyExpression'))
  if (kids.length !== 1 || kids[0].type !== 'JSXElement') return null
  return kids[0].openingElement.attributes.find((a: Node) => a.type === 'JSXAttribute' && a.name.type === 'JSXIdentifier' && a.name.name === 'key') ?? null
}

export function transformJSX(ctx: Ctx, components: Map<Node, ComponentInfo>) {
  const p = ctx.printer
  const isRoot = (n: Node) => {
    const par = p.parentOf(n)
    if (!par) return true
    if (par.type === 'JSXElement' || par.type === 'JSXFragment' || BLOCKS.has(par.type) || par.type === 'QxBranch') return false
    if (par.type === 'SequenceExpression' && multiRoot(par)) return false
    return true
  }
  /** an expression that stands among the roots (`<h1/> {children}`): the scanner wrote its braces as parentheses */
  const rootExpr = (e: Node) => e.type === 'ParenthesizedExpression' && !!ctx.scanned.rootExprs?.has(e.start)
  const multiRoot = (s: Node) => s.expressions.every((e: Node) => e.type === 'JSXElement' || e.type === 'JSXFragment' || rootExpr(e))
  // a tag with a namespace (`<svg:rect />`, `<foo:bar>`): HTML has none, and the compiler threw
  // on it — `base.replace is not a function`, from compile() itself (D355)
  walk(ctx.program, (n) => {
    if (n.type === 'JSXOpeningElement' && n.name.type === 'JSXNamespacedName') ctx.error('QX-TAG-NAMESPACE', n.name, { name: `${n.name.namespace.name}:${n.name.name.name}`, local: n.name.name.name })
  })
  walk(ctx.program, (n) => {
    if (n.type === 'SequenceExpression' && multiRoot(n) && isRoot(n)) {
      p.replace(n, () => {
        const out: Code = [gen('[', n.start)]
        n.expressions.forEach((e: Node, i: number) => {
          if (i) out.push(gen(', ', e.start))
          // (an expression among the roots is what it is among an element's children: read again when it changes)
          out.push(...(rootExpr(e) ? emitValue(valueOf({ kind: 'expr', node: e, expr: e.expression })) : root(e)))
        })
        out.push(gen(']', n.end))
        return out
      })
    } else if ((n.type === 'JSXElement' || n.type === 'JSXFragment') && isRoot(n)) p.replace(n, () => root(n))
    // a block as a component's result (.tsx `return <If …>`): the block node is the result
    else if (BLOCKS.has(n.type) && isRoot(n)) p.replace(n, () => emitValue(blockValue(n)))
  })

  function root(n: Node): Code {
    // a block that is the result (`return ({if (x)}…{/if})`): its synthetic fragment renders its content
    if (n.type === 'JSXFragment' && ctx.scanned.rootBlocks?.has(n.start)) return emitValue(contentValue(items(ctx, n.children), n))
    if (n.type === 'JSXFragment') {
      ctx.error('QX-FRAGMENT', { start: n.start, end: n.start + 2 })
      return [gen('null', n.start)]
    }
    // (`<svg:rect />`: said below, where every tag is looked at — and nothing is made of it here)
    if (tagOf(n).type === 'JSXNamespacedName') return [gen('null', n.start)]
    return isComponentName(tagOf(n)) ? emitValue(componentValue(n)) : element(n, indentAt(n.start))
  }

  // ---------------------------------------------------------------- elements

  interface TNode {
    /** index among its parent's DOM children */
    index: number
    tag?: string
    el?: Node
    children: TNode[]
    /** needs a variable */
    ref: boolean
    varName?: string
    marker?: boolean
  }

  /** `ind`: indentation of generated lines (roots take it from their source line; nested elements are re-indented by their parent) */
  /** the codes element() made: an IIFE each, whole */
  const iifes = new WeakSet<Code>()
  function element(rootEl: Node, ind = ''): Code {
    const ops: Code[] = []
    const queue: Queue = []
    if (rowNext) rowQueues.add(queue), (rowNext = false)
    const rootTag = (tagOf(rootEl) as Node).name as string
    const svg = SVG_ONLY.has(rootTag)
    const rootT: TNode = { index: 0, children: [], ref: false, tag: rootTag, el: rootEl }
    tables(rootEl)
    nesting(rootEl, {})
    const html = build(rootEl, rootT, rootTag === 'svg' || svg, queue)
    const tplName = ctx.uid('tpl')
    // (pure: a component nobody imports takes its templates with it when a bundler shakes the file)
    ctx.hoist(`const ${tplName} = /*#__PURE__*/ ${ctx.core('template')}(${quote(html)}${svg ? ', true' : ''})`)
    // fill in ops (needs var names) — build() queued closures
    const names = new Map<TNode, string>()
    const decls: string[] = []
    const rootVar = ctx.uid(rootTag)
    names.set(rootT, rootVar)
    decls.push(`const ${rootVar} = ${tplName}()`)
    const declare = (t: TNode, parentVar: string) => {
      let prevVar = ''
      let prevIndex = -1
      for (const c of t.children) {
        if (!c.ref && !needsAny(c)) continue
        const v = ctx.uid(c.marker ? 'mark' : (c.tag ?? 'node'))
        const expr = prevVar ? prevVar + '.nextSibling'.repeat(c.index - prevIndex) : parentVar + '.firstChild' + '.nextSibling'.repeat(c.index)
        decls.push(`const ${v} = ${expr}`)
        names.set(c, v)
        prevVar = v
        prevIndex = c.index
        if (needsAny(c, true)) declare(c, v)
      }
    }
    const needsAny = (t: TNode, childrenOnly = false): boolean => (!childrenOnly && t.ref) || t.children.some((c) => needsAny(c))
    declare(rootT, rootVar)
    for (const q of queue) {
      const op = emitOp(q, names)
      if (op.length) ops.push(op)
    }
    if (ctx.options.ir) {
      const paths = new Map<TNode, number[]>([[rootT, []]])
      const walkT = (t: TNode) => t.children.forEach((c) => (paths.set(c, [...paths.get(t)!, c.index]), walkT(c)))
      walkT(rootT)
      const where = (at: number) => {
        const before = ctx.src.slice(0, at)
        const line = before.split('\n').length
        return { line, col: at - before.lastIndexOf('\n') }
      }
      templateOf.set(rootEl, ctx.templates.length)
      ctx.templates.push({ html, svg, ops: queue.map((q) => ({ kind: q.kind, name: q.name, path: paths.get(q.t) ?? [], dynamic: q.dynamic, ...(q.after ? { after: q.after } : {}), ...(q.code.do === 'insert' && q.code.value ? { content: describe(q.code.value) } : {}), ...where(q.at) })) })
    }
    // dev and recording builds (§6.3): each element the program graph names (a bound node) is
    // registered under its id, `hot.d(file, id, el)`, so a replay can assert on what a handler touched
    if (ctx.instrumented && ctx.idsAt)
      for (const [t, v] of names) {
        const id = t.el && ctx.idsAt.get(t.el.start)
        if (id) ops.push([gen(`${ctx.hot()}.d(${ctx.fileRef}, ${JSON.stringify(id)}, ${v})`, t.el!.start)])
      }
    if (!ops.length && decls.length === 1) return [gen(tplName + '()', rootEl.start)]
    // statements end with `;`: generated lines may start with `(`
    const out: Code = [gen('(() => {\n' + decls.map((d) => ind + '  ' + d + ';\n').join(''), rootEl.start)]
    for (const op of ops) out.push(gen(ind + '  ', rootEl.start), ...indent(op, ind + '  '), gen(';\n', rootEl.start))
    out.push(gen(`${ind}  return ${rootVar};\n${ind}})()`, rootEl.end))
    iifes.add(out)
    return out
  }

  /** each element's template, by its place in `ctx.templates` (for a value that is an element) */
  const templateOf = new Map<Node, number>()
  const HOW = { true: 'value', literal: 'value', static: 'value', getter: 'getter', ref: 'ref', event: 'event', bind: 'bind', spread: 'spread' } as const
  /** a value as the IR shows it: what stands there, and under it */
  const describe = (v: Value): ContentIR => {
    switch (v.is) {
      case 'none':
      case 'text':
        return { kind: v.is }
      case 'expr':
        return { kind: 'expr', dynamic: v.how !== 'once' }
      case 'element':
        return { kind: 'element', template: templateOf.get(v.node) }
      case 'many':
        return { kind: 'list', children: v.parts.map(describe) }
      case 'component': {
        const k = v.kids
        const children = !k ? [] : 'render' in k ? [{ kind: 'expr' as const, dynamic: false }] : k.rest ? [describe(k.rest.value)] : []
        const slots = k && !('render' in k) && k.slots.length ? Object.fromEntries(k.slots.map((x) => [x.name, describe(x.value)])) : null
        return {
          kind: 'component',
          name: ctx.src.slice(v.name.start, v.name.end),
          ...(v.props.length ? { props: v.props.map((x) => ({ name: x.how === 'event' ? 'on:' + x.name : x.name, how: HOW[x.how] })) } : {}),
          ...(children.length ? { children } : {}),
          ...(slots ? { slots } : {}),
        }
      }
      case 'if':
      case 'switch':
        return v.fold ? describe(v.fold) : { kind: v.is, children: v.branches.map((b) => describe(b.body)) }
      case 'for':
      case 'virtual':
        return { kind: 'for', children: [describe(v.body)] }
      case 'try':
        return { kind: 'try', children: [describe(v.body), describe(v.handler)] }
    }
  }

  /**
   * The code of one operation, from its data alone (D348): the one place a template's operations
   * become text. `names`: the variable of each node.
   */
  function emitOp(q: Op, names: Map<TNode, string>): Code {
    const el = names.get(q.t)!
    const c = q.code
    switch (c.do) {
      case 'event':
        return eventOp(el, c.event, c.handler, c.mods, c.a, c.native)
      case 'forward':
        return forwardOp(el, c.props, c.a)
      case 'ref':
        return [...refAssign(c.expr, el), gen('', c.a.end)]
      case 'styleText':
        return [gen(`${el}.style.cssText = ${quote(c.text)}`, c.a.start)]
      case 'styleObject':
        return styleAttr(el, c.expr)
      case 'styleSet':
        return [gen(`${el}.style.setProperty(${quote(c.prop)}, ${quote(c.text)})`, c.at)]
      case 'styleBind':
        return [gen(`${ctx.core('style')}(${el}, ${quote(c.prop)}, () => `, c.start), ...p.print(c.value), gen(')', c.end)]
      case 'setProperty':
        return [gen(`${el}[${quote(c.name)}] = ${JSON.stringify(c.value)}`, c.a.start)]
      case 'attrWord':
        return [gen(`${ctx.core('attr')}(${el}, ${quote(c.name)}, () => ${c.word}(`, c.a.start), ...p.print(c.expr), gen('))', c.a.end)]
      case 'attrUrl':
        return [gen(`${ctx.core(c.binder)}(${el}, ${quote(c.name)}, () => ${c.safe}(`, c.a.start), ...p.print(c.expr), gen('))', c.a.end)]
      case 'attrNamespaced':
        return [gen(`${ctx.core('attr')}(${el}, ${quote(c.name)}, `, c.a.start), ...binderArg(c.expr, c.a.start), gen(')', c.a.end)]
      case 'insertOnce':
        return [gen(`${ctx.core('insert')}(${el}, `, c.a.start), ...p.print(c.expr), gen(')', c.a.end)]
      case 'classAdd':
        return [gen(`${el}.classList.add(${quote(c.cls)})`, c.a.start)]
      case 'bind':
        return bindOp(el, c.what, c.target, c.tag, c.a)
      case 'transition':
        return c.expr ? [gen(`${c.use}(${el}, ${c.fn}, `, c.a.start), ...p.print(c.expr), gen(')', c.a.end)] : [gen(`${c.use}(${el}, ${c.fn})`, c.a.start)]
      case 'binder':
        return emitBinder(c.bound, c.queue, names)
      case 'spread':
        return [gen(`${ctx.use(ENTRY.spread, 'spread')}(${el}, `, c.a.start), ...thunk(c.arg, c.a.start), gen(c.later.length ? `, [${c.later.map(quote).join(', ')}])` : ')', c.a.end)]
      case 'selectValue':
        return c.expr ? [gen(`${ctx.core('prop')}(${el}, 'value', `, c.a.start), ...binderArg(c.expr, c.a.start), gen(')', c.a.end)] : [gen(`${el}.value = ${quote(c.text)}`, c.a.start)]
      case 'observe':
        return [gen(`typeof MutationObserver == 'function' && new MutationObserver(() => (${el}.value = `, c.a.start), ...(c.bind ? bindRead(c.expr) : p.print(c.expr)), gen(`)).observe(${el}, { childList: true, subtree: true })`, c.a.end)]
      case 'outlet':
        return [gen(`${ctx.core('insert')}(${el}, ${ctx.core('inject')}(Symbol.for('qat.outlet')))`, c.el.start)]
      case 'text': {
        const out: Code = [gen(`${ctx.core('prop')}(${el}, 'textContent', () => \``, c.el.start)]
        for (const k of c.kids)
          if (k.kind === 'text') out.push(gen(k.text.replace(/[`\\]|\$\{/g, (x) => '\\' + x), k.node.start))
          else if (k.kind === 'expr') out.push(gen('${', k.expr.start), ...p.print(k.expr), gen('}', k.expr.end))
          else ctx.error('QX-PARSE', k.node, { message: `<${c.tag}> contains text only` })
        return [...out, gen('`)', c.el.end)]
      }
      case 'insert':
        return [gen(`${ctx.core('insert')}(${el}, `, c.item.node.start), ...emitValue((c.value = valueOf(c.item))), gen(c.marker ? `, ${names.get(c.marker)})` : ')', c.item.node.end)]
    }
  }

  /**
   * An arrow's body: an element's `(() => { …; return el })()` as the block `{ …; return el }` —
   * the same statements, one closure fewer each time the arrow runs (Phase 14 A: a `{for}` row and
   * a branch are such arrows, one per row)
   */
  function arrowBody(code: Code): Code {
    if (!iifes.has(code)) return code
    const first = code[0]
    const last = code[code.length - 1]
    return [{ ...first, text: '{' + first.text.slice('(() => {'.length) }, ...code.slice(1, -1), { ...last, text: last.text.slice(0, -'})()'.length) + '}' }]
  }

  function indentAt(at: number): string {
    const lineStart = ctx.src.lastIndexOf('\n', at - 1) + 1
    return /^[ \t]*/.exec(ctx.src.slice(lineStart, at))![0]
  }

  /** re-indent the generated (not copied) lines of `code`; copied user code keeps its own layout */
  function indent(code: Code, ind: string): Code {
    let bol = false
    return code.map((x) => {
      let t = x.text
      if ('at' in x) {
        if (bol && t) t = ind + t
        t = t.replace(/\n(?=.)/g, '\n' + ind)
      }
      if (t) bol = t.endsWith('\n')
      return { ...x, text: t }
    })
  }

  /**
   * A template as the compiler holds it between reading the markup and writing code (D347): its
   * HTML, the tree of the nodes that need a variable (TNode), and its operations — what is bound
   * to which node, in the order it runs. An operation is data — its kind, its node, the attribute,
   * event or property it is for, where it was written, whether it runs again — and `emit`, the
   * code it becomes once the nodes have their variables. What decides (what is static, what is a
   * binding, what must wait for the children) is done when the operation is made; `order()` and
   * `element()` only read them.
   */
  type OpKind = 'attr' | 'prop' | 'class' | 'style' | 'event' | 'bind' | 'ref' | 'spread' | 'insert' | 'outlet' | 'text' | 'transition' | 'observe'
  interface Op {
    kind: OpKind
    /** the node it works on */
    t: TNode
    /** the attribute, property, event or directive it is for ('' : the node's content) */
    name: string
    /** where it was written (an offset in the source) */
    at: number
    /** it runs again when what it reads changes (an effect); else once, as the element is made */
    dynamic: boolean
    /** it runs after the operations of its element's children (a `<select>`'s value is one of its options) */
    after?: 'children'
    /** what it does, as data: `emitOp` writes its code from this alone */
    code: OpCode
  }
  /**
   * What an operation does (stage 2 of D347, D348): the form of the code and its operands — nodes of
   * the source, names, constants. Nothing here is code yet, and nothing is a function.
   */
  type OpCode =
    | { do: 'event'; event: string; handler: Node; mods: Mods; a: Node; native: boolean }
    | { do: 'forward'; props: Node; a: Node }
    | { do: 'ref'; expr: Node; a: Node }
    | { do: 'styleText'; text: string; a: Node }
    | { do: 'styleObject'; expr: Node }
    | { do: 'styleSet'; prop: string; text: string; at: number }
    | { do: 'styleBind'; prop: string; value: Node; start: number; end: number }
    | { do: 'setProperty'; name: string; value: unknown; a: Node }
    | { do: 'attrWord'; name: string; expr: Node; word: string; a: Node }
    | { do: 'attrUrl'; binder: 'prop' | 'attr'; name: string; expr: Node; safe: string; a: Node }
    | { do: 'attrNamespaced'; name: string; expr: Node; a: Node }
    | { do: 'insertOnce'; expr: Node; a: Node }
    | { do: 'classAdd'; cls: string; a: Node }
    | { do: 'bind'; what: string; target: Node; tag: string; a: Node }
    | { do: 'transition'; use: string; fn: string; expr: Node | null; a: Node }
    | { do: 'binder'; bound: Bound; queue: Queue }
    | { do: 'spread'; arg: Node; later: string[]; a: Node }
    | { do: 'selectValue'; expr: Node | null; text: string; a: Node }
    | { do: 'observe'; expr: Node; bind: boolean; a: Node }
    | { do: 'outlet'; el: Node }
    | { do: 'text'; kids: Item[]; el: Node; tag: string }
    | { do: 'insert'; item: Item; marker: TNode | null; value?: Value }
  type Queue = Op[]

  /**
   * dev and recording builds (§6.3): a handler named by its graph id, `hot.h(file, id, fn)` (the
   * action log knows which handler wrote a signal); elsewhere the handler as it is
   */
  function named(a: Node, handler: Code, at: number, end: number): Code {
    const id = ctx.idsAt?.get(a.start)
    if (!ctx.instrumented || !id) return handler
    return [gen(`${ctx.hot()}.h(${ctx.fileRef}, ${JSON.stringify(id)}, `, at), ...handler, gen(')', end)]
  }

  /** a custom element's attributes that stay attributes whatever their value (global HTML ones) */
  const CE_ATTRS = new Set(['id', 'class', 'slot', 'part', 'hidden', 'title', 'lang', 'dir', 'tabindex', 'role', 'is', 'style', 'key', 'exportparts', 'inert', 'popover', 'translate'])

  /** does `n` put a `<tr>` where it stands: a row, or a block whose content is rows */
  const rows = (n: Node): boolean =>
    n.type === 'JSXElement'
      ? tagOf(n).type === 'JSXIdentifier' && tagOf(n).name === 'tr'
      : n.type === 'QxFor'
        ? n.children.some(rows)
        : n.type === 'QxIf'
          ? n.branches.some((b: Node) => b.children.some(rows))
          : n.type === 'QxSwitch'
            ? n.cases.some((b: Node) => b.children.some(rows))
            : false
  /**
   * A `<table>`'s rows stand in a `<tbody>` (D346): HTML puts one around a `<tr>` written directly
   * in a `<table>`, so the compiler writes it — the template then is what the browser would make of
   * it, on the server's page too, and the rows are where the compiled code reaches for them. (D344
   * refused it; the markup is HTML's own, and everyone writes it.) Each run of rows — elements, and
   * `{for}`/`{if}` blocks of them — between the table's own parts gets one.
   */
  function tables(el: Node) {
    const name = tagOf(el)
    for (const c of el.children as Node[]) if (c.type === 'JSXElement') tables(c)
    if (name.type !== 'JSXIdentifier' || name.name !== 'table') return
    const part = (c: Node) => c.type === 'JSXElement' && tagOf(c).type === 'JSXIdentifier' && /^(caption|colgroup|thead|tbody|tfoot)$/.test(tagOf(c).name)
    const out: Node[] = []
    let run: Node[] = []
    const flush = () => {
      if (run.some(rows)) {
        const first = run.find((c) => c.type !== 'JSXText')!
        const at = { start: first.start, end: first.start }
        out.push({ type: 'JSXElement', start: first.start, end: run[run.length - 1].end, openingElement: { type: 'JSXOpeningElement', ...at, name: { type: 'JSXIdentifier', name: 'tbody', ...at }, attributes: [], selfClosing: false }, closingElement: null, children: run } as unknown as Node)
      } else out.push(...run)
      run = []
    }
    for (const c of el.children as Node[]) part(c) ? (flush(), out.push(c)) : run.push(c)
    flush()
    el.children = out
  }

  /**
   * Markup the browser's parser would not keep as written (D344). A template is parsed as HTML: a
   * `<div>` in a `<p>` closes the `<p>`, an `<a>` in an `<a>` closes the outer one, a `<tr>` in a
   * `<table>` gets a `<tbody>` around it — the nodes are then not where the compiled code reaches
   * for them, and the component threw as it was made, or bound the wrong node. Within one template
   * only: what a component or a block renders is inserted as nodes, which nothing moves.
   */
  function nesting(el: Node, open: { p?: Node; a?: Node; button?: Node; form?: Node }) {
    const n = tagOf(el)
    if (n.type !== 'JSXIdentifier') return
    const tag = n.name as string
    if (tag === 'svg' || tag === 'math') return
    // (what the parser's "scope" ends at: an open <p>, <a> or <button> above these is not closed from inside)
    if (/^(button|td|th|caption|object|template|marquee)$/.test(tag)) open = { form: open.form, button: tag === 'button' ? el : undefined }
    else open = { ...open }
    if (tag === 'p') open.p = el
    if (tag === 'a') open.a = el
    if (tag === 'form') open.form = el
    // an element that has no content, given some: the parser keeps none of it — `<br>text</br>`
    // was a <br>, and what was bound in it was bound to nothing (D355)
    const kids = items(ctx, el.children).filter((k) => k.kind !== 'text' || k.text.trim())
    if (VOID.has(tag) && kids.length) ctx.error('QX-HTML-NESTING', kids[0].node, { child: 'Content', parent: tag, fix: phrase('This element has no content: write it beside the element') })
    // an element whose whole content a property writes, with children too: one writes over the
    // other — with `innerHTML` the component threw as it was made (D355)
    const whole = (el.openingElement.attributes as Node[]).find((a) => a.type === 'JSXAttribute' && a.name.type === 'JSXIdentifier' && /^(innerHTML|textContent|innerText)$/.test(a.name.name))
    if (whole && kids.length) ctx.error('QX-CONTENT-TWICE', whole, { name: whole.name.name, tag })
    for (const k of items(ctx, el.children)) {
      if (k.kind === 'text') {
        if (TABLE_PARTS.test(tag) && k.text.trim()) ctx.error('QX-HTML-NESTING', k.node, { child: 'Text', parent: tag, fix: phrase('Put it in a cell, <td> or <th>') })
        continue
      }
      if (k.kind !== 'element') continue
      const cn = tagOf(k.node)
      if (cn.type !== 'JSXIdentifier') continue
      const c = cn.name as string
      const bad = (parent: string, fix: ReturnType<typeof phrase>) => ctx.error('QX-HTML-NESTING', k.node.openingElement, { child: `<${c}>`, parent, fix })
      // (the page's own elements: in a template the parser drops them and keeps their content)
      if (/^(html|head|body)$/.test(c)) bad(tag, phrase('These are the page’s own, in index.html: write what is in them here'))
      else if (open.p && P_CLOSERS.test(c)) bad('p', phrase('Make the <p> a <div>, or the element inside it a <span>'))
      else if (c === 'a' && open.a) bad('a', phrase('Put the links side by side, not one in the other'))
      else if (c === 'button' && open.button) bad('button', phrase('Put the buttons side by side, not one in the other'))
      else if (c === 'form' && open.form) bad('form', phrase('Put the forms side by side, not one in the other'))
      else if (/^h[1-6]$/.test(c) && /^h[1-6]$/.test(tag)) bad(tag, phrase('Close the heading before the next one'))
      else if ((c === 'li' && tag === 'li') || (/^d[dt]$/.test(c) && /^d[dt]$/.test(tag)) || (c === 'option' && tag === 'option')) bad(tag, phrase('Close the <{tag}> before the next one, or put a list between them', { tag }))
      else if (tag === 'table' && !/^(caption|colgroup|thead|tbody|tfoot|template|script|style)$/.test(c)) bad('table', phrase('A table holds <caption>, <colgroup>, <thead>, <tbody> and <tfoot>'))
      else if (/^(thead|tbody|tfoot)$/.test(tag) && !/^(tr|template|script|style)$/.test(c)) bad(tag, phrase('It holds rows, <tr>'))
      else if (tag === 'tr' && !/^(td|th|template|script|style)$/.test(c)) bad('tr', phrase('A row holds cells, <td> and <th>'))
      else if (c === 'tr' && !/^(thead|tbody|tfoot)$/.test(tag)) bad(tag, phrase('A row stands in a <tbody>, <thead> or <tfoot>'))
      else if (/^(td|th)$/.test(c) && tag !== 'tr') bad(tag, phrase('A cell stands in a row, <tr>'))
      else if (/^(thead|tbody|tfoot|caption|colgroup)$/.test(c) && tag !== 'table') bad(tag, phrase('It stands directly in a <table>'))
      nesting(k.node, open)
    }
  }

  /** `value` or `bind:value` of a `<select>` */
  const selectValue = (a: Node): 'value' | 'bind' | null =>
    a.type !== 'JSXAttribute' ? null : a.name.type === 'JSXNamespacedName' ? (a.name.namespace.name === 'bind' && a.name.name.name === 'value' ? 'bind' : null) : a.name.name === 'value' && a.value ? 'value' : null
  /** children that are not all markup: a block, an expression or a component somewhere below */
  const dynamicBelow = (children: Node[]): boolean => items(ctx, children).some((k) => (k.kind === 'element' ? dynamicBelow(k.node.children) : k.kind !== 'text'))

  /**
   * build the template HTML of `el` into `t`, queueing dynamic ops. A `<select>`'s value is one of
   * its options: it is set after them (D344) — set before, there was no option to select and the
   * first one showed — and again when they change (a `{for}` over a load's data, which arrives later).
   */
  function build(el: Node, t: TNode, svg: boolean, queue: Queue): string {
    const from = queue.length
    const html = build0(el, t, svg, queue)
    // order: this element's operations that wait for its children go after everything made for it
    const late = queue.slice(from).filter((q) => q.t === t && q.after)
    if (late.length) {
      for (const q of late) queue.splice(queue.indexOf(q), 1)
      queue.push(...late)
      const a = (el.openingElement.attributes as Node[]).find(selectValue)!
      const e = a.value.type === 'JSXExpressionContainer' ? a.value.expression : null
      if (e && dynamicBelow(el.children))
        queue.push({ kind: 'observe', t, name: 'value', at: a.start, dynamic: false, code: { do: 'observe', expr: e, bind: selectValue(a) === 'bind', a } })
    }
    return html
  }

  function build0(el: Node, t: TNode, svg: boolean, queue: Queue): string {
    const name = tagOf(el)
    const tag = name.type === 'JSXNamespacedName' ? `${name.namespace.name}:${name.name.name}` : (name.name as string)
    const custom = tag.includes('-')
    let attrs = ''
    for (const a of el.openingElement.attributes as Node[]) {
      const sel = tag === 'select' ? selectValue(a) : null
      if (sel === 'value') {
        // (a <select> has no `value` attribute: its property, a literal's too)
        const e = a.value.type === 'JSXExpressionContainer' ? a.value.expression : null
        if (a.value.type === 'JSXExpressionContainer' && e.type === 'JSXEmptyExpression') continue
        t.ref = true
        queue.push({ kind: 'prop', t, name: 'value', at: a.start, dynamic: !!e && !ctx.staticExpr(e), after: 'children', code: { do: 'selectValue', expr: e, text: e ? '' : decodeEntities(String(a.value.value)), a } })
      } else {
        const n = queue.length
        attrs += attribute(a, t, tag, custom, svg, queue)
        if (sel) for (const q of queue.slice(n)) q.after = 'children'
      }
    }
    if (ctx.scopeAttr) attrs += ' ' + ctx.scopeAttr
    let html = `<${tag}${attrs}>`
    if (VOID.has(tag)) return html
    const kids = items(ctx, el.children)
    // a layout's outlet fills itself with what its layout provides (the router's level below),
    // wherever it is rendered — inside a block too, or later
    if (tag === 'qat-outlet' && !kids.length) {
      t.ref = true
      queue.push({ kind: 'outlet', t, name: '', at: el.start, dynamic: true, code: { do: 'outlet', el } })
      return html + `</${tag}>`
    }
    const inSvg = svg || tag === 'svg'
    // <title>/<textarea> content is text only (RCDATA): no markers, one textContent binding
    if ((tag === 'title' || tag === 'textarea') && kids.some((k) => k.kind !== 'text')) {
      t.ref = true
      queue.push({
        kind: 'text',
        t,
        name: 'textContent',
        at: el.start,
        dynamic: true,
        code: { do: 'text', kids, el, tag },
      })
      return html + `</${tag}>`
    }
    if (kids.length === 1 && kids[0].kind !== 'text' && kids[0].kind !== 'element') {
      // the only child is dynamic: it becomes the element's whole content
      t.ref = true
      const it = kids[0]
      queue.push({ kind: 'insert', t, name: '', at: it.node.start, dynamic: true, code: { do: 'insert', item: it, marker: null } })
      return html + `</${tag}>`
    }
    let index = 0
    for (const it of kids) {
      if (it.kind === 'text') {
        html += escText(it.text)
        t.children.push({ index: index++, children: [], ref: false })
      } else if (it.kind === 'element') {
        const child: TNode = { index: index++, children: [], ref: false, tag: (tagOf(it.node) as Node).name, el: it.node }
        t.children.push(child)
        html += build(it.node, child, inSvg, queue)
      } else {
        const m: TNode = { index: index++, children: [], ref: true, marker: true }
        t.children.push(m)
        t.ref = true
        html += '<!>'
        queue.push({ kind: 'insert', t, name: '', at: it.node.start, dynamic: true, code: { do: 'insert', item: it, marker: m } })
      }
    }
    return html + `</${tag}>`
  }

  /**
   * `() => expr` for a binder — or just the function when the thunk would only call it: a state,
   * derived or keyed item (`() => n()` ≡ `n`), or `() => f()` where `f` can never be reassigned.
   * Saves a closure per binding.
   */
  function thunk(expr: Node, at: number): Code {
    const e = unparen(expr)
    const fixed = (id: Node) => {
      const b = ctx.binding(id)
      if (!b) return false
      if (b.role) return !ctx.inlined.has(b) && (b.role.type === 'state' || b.role.type === 'derived' || b.role.type === 'accessor')
      return ['const', 'function', 'import', 'for-item', 'for-index'].includes(b.kind)
    }
    if (e.type === 'Identifier') {
      const b = ctx.binding(e)
      if (b?.role && fixed(e) && !ctx.plain.has(b)) return [gen(e.name, e.start)]
    } else if (e.type === 'CallExpression' && !e.arguments.length && !e.optional && e.callee.type === 'Identifier' && fixed(e.callee) && explicitRead(e.callee))
      return [gen(e.callee.name, e.start)]
    // (an expression that begins with `{`, an object literal: in parentheses, or `() => {` opens a block)
    const body = p.print(expr)
    return body.map((c) => c.text).join('').trimStart().startsWith('{') ? [gen('() => (', at), ...body, gen(')', expr.end)] : [gen('() => ', at), ...body]
  }

  /**
   * A binder's argument (D35): a value that cannot change is passed as it is (set once, no effect);
   * anything else as a getter. A value that is or may be a function stays a getter, since binders
   * treat a function as one; `known` (props of custom elements) passes only values that are
   * certainly not functions.
   */
  function binderArg(expr: Node, at: number, known = false): Code {
    const e = unparen(expr)
    const shown = revealed(expr, at)
    if (shown) return shown
    if (!ctx.staticExpr(expr) || isFunction(e)) return thunk(expr, at)
    if (e.type === 'Identifier') {
      const b = ctx.binding(e)!
      const fn = b.kind === 'function' || b.kind === 'class' || (b.kind === 'const' && b.init && /Function|Class/.test(b.init.type))
      if (fn || (known && b.kind !== 'const')) return thunk(expr, at)
    }
    if (known && /Logical|Conditional/.test(e.type)) return thunk(expr, at)
    return p.print(expr)
  }

  /** `f()` may be passed as `f`: a plain binding, or in .tsx an explicit read of a signal (`n()`) */
  function explicitRead(callee: Node): boolean {
    const role = ctx.binding(callee)?.role
    return !role || (!!ctx.tsx && (role.type === 'state' || role.type === 'derived' || role.type === 'accessor'))
  }

  /** is this expression shown through `reveal` (an app that uses secrets; not a function, an element or a literal) */
  function reveals(expr: Node): boolean {
    if (!ctx.options.secrets) return false
    const e = unparen(expr)
    return !(isFunction(e) || e.type === 'JSXElement' || e.type === 'JSXFragment' || e.type === 'Literal')
  }

  /**
   * 13.1, D318: in an app that uses secrets (`secrets`), what the markup shows is revealed there —
   * its own view is where a secret may be seen — as a getter, `() => reveal(x)`
   */
  function revealed(expr: Node, at: number): Code | null {
    if (!reveals(expr)) return null
    return [gen(`() => ${ctx.use('@qatjs/core/secret', 'reveal')}(`, at), ...p.print(expr), gen(')', expr.end)]
  }

  // ---------------------------------------------------------------- 10a (d): one effect per element
  type Bound = { kind: string; name: string; expr: Node; a: Node; at: number; deps: string | null; group?: Bound[]; t: TNode; thunked: boolean; special: boolean; known: boolean }
  /** each element's binder bindings, in order (filled while its attributes are read) */
  const bound = new Map<TNode, Bound[]>()
  /** the signals an expression reads, when they are all it reads (states, deriveds, props, by declaration): its effect's set; null when not known */
  const depsOf = (e: Node): string | null => {
    const names = new Set<string>()
    let known = true
    walk(e, (x: Node) => {
      if (!known) return false
      if (/^(ParenthesizedExpression|BinaryExpression|LogicalExpression|ConditionalExpression|UnaryExpression|TemplateLiteral|TemplateElement|Literal)$/.test(x.type)) return
      const read = ctx.tsx ? tsxRead(x) : null
      if (read) {
        names.add(read.name + '@' + read.id.start)
        return false
      }
      if (x.type === 'Identifier') {
        const b = ctx.binding(x)
        if (!ctx.tsx && b?.role && ['state', 'derived', 'prop'].includes(b.role.type) && !ctx.plain.has(b)) names.add(b.name + '@' + b.id.start)
        else if (!b || b.role || !ctx.staticBinding(b)) known = false
        return
      }
      return void (known = false)
    })
    return known && names.size ? [...names].sort().join(' ') : null
  }
  /** a value that is never a function (a binder takes a function for a getter) */
  const notFunction = (e: Node): boolean => {
    e = unparen(e)
    if (/^(BinaryExpression|UnaryExpression|TemplateLiteral|Literal)$/.test(e.type)) return true
    if (e.type === 'ConditionalExpression') return notFunction(e.consequent) && notFunction(e.alternate)
    if (e.type === 'LogicalExpression') return notFunction(e.left) && notFunction(e.right)
    return false
  }
  /**
   * A binder binding (attr, prop, class:, style:) of element `t`. Adjacent bindings of one element
   * that read the same signals are one effect (10a (d)): the last one's binder, whose getter first
   * computes the others and writes each through its own binder with the plain value, only when it
   * changed (the `prev` record): written in source order, as before. `class:` is only ever the last
   * (a plain call cannot take its previous class off); the others never hold a function.
   */
  function binding(t: TNode, queue: Queue, kind: string, name: string, expr: Node, a: Node, known = false, special = false) {
    const thunked = !ctx.staticExpr(expr) && !isFunction(unparen(expr))
    const b: Bound = { kind, name, expr, a, at: queue.length, deps: thunked && ctx.optimizing('effects') ? depsOf(expr) : null, t, thunked, special, known }
    const list = bound.get(t) ?? []
    bound.set(t, list)
    list.push(b)
    const all = templateBound.get(queue) ?? []
    templateBound.set(queue, all)
    all.push(b)
    t.ref = true
    queue.push({ kind: kind === 'toggleClass' ? 'class' : kind === 'flag' ? 'attr' : (kind as OpKind), t, name, at: a.start, dynamic: thunked, code: { do: 'binder', bound: b, queue } })
  }

  /** a binder binding's code: its own call, or — the last of a group, a row's host — the group's one effect */
  function emitBinder(b: Bound, queue: Queue, names: Map<TNode, string>): Code {
    const { kind, name, expr, a, t } = b
    const list = bound.get(t)!
    // (10b B1, D286: a value the seed left out is what the server wrote into the element)
    const arg = (el: string): Code => (b.special ? [gen('() => (', a.start), ...p.print(expr), gen(`) ?? ${el}.${name}`, a.end)] : binderArg(expr, a.start, b.known))
    const el = names.get(t)!
    const row = rowGroup(queue)
    if (row) {
      if (!row.includes(b)) return [gen(`${ctx.core(kind)}(${el}, ${quote(name)}, `, a.start), ...arg(el), gen(')', a.end)]
      // (the row's one effect: the class toggle hosts it — a plain toggle cannot take its class
      // off — else the last binding; the others are computed in its getter and written, through
      // their own binders, only when they changed)
      const host = row.find((x) => x.kind === 'toggleClass') ?? row[row.length - 1]
      if (b !== host) return []
      ctx.optimized.add('effects')
      const rest = row.filter((x) => x !== host)
      // (the previous values: one `let` each in the row's own scope, from one shared sentinel)
      const prev = rest.map(() => ctx.uid('prev'))
      const out: Code = [gen(`let ${prev.map((v) => `${v} = ${unset()}`).join(', ')}\n`, a.start), gen(`${ctx.core(kind)}(${el}, ${quote(name)}, () => {\n`, a.start)]
      rest.forEach((r, i) => {
        // (a value that may be a function stays a value: a binder takes a function for a getter)
        const value = notFunction(r.expr) ? `${prev[i]} = v${i}` : `${prev[i]} = v${i}, typeof v${i} == 'function' ? () => v${i} : v${i}`
        out.push(gen(`  const v${i} = `, r.a.start), ...p.print(r.expr), gen(`\n  if (v${i} !== ${prev[i]}) ${ctx.core(r.kind)}(${names.get(r.t)!}, ${quote(r.name)}, (${value}))\n`, r.a.end))
      })
      out.push(gen('  return ', a.start), ...p.print(expr), gen('\n})', a.end))
      return out
    }
    if (b === list[0]) {
      // (grouped when the element's first binding is emitted: all of them are known by then)
      let run: Bound[] = []
      const close = () => void (run.length > 1 && run.forEach((y) => (y.group = run)))
      for (const x of list) {
        const prev = run[run.length - 1]
        if (!(prev && x.deps && x.deps === prev.deps && x.at === prev.at + 1 && prev.kind !== 'toggleClass' && notFunction(prev.expr))) {
          close()
          run = []
        }
        if (x.deps) run.push(x)
      }
      close()
    }
    if (!b.group) return [gen(`${ctx.core(kind)}(${el}, ${quote(name)}, `, a.start), ...arg(el), gen(')', a.end)]
    const last = b.group[b.group.length - 1]
    if (last !== b) return []
    ctx.optimized.add('effects')
    const rest = b.group.slice(0, -1)
    const prev = ctx.uid('prev')
    const out: Code = [gen(`const ${prev} = [${rest.map(() => '{}').join(', ')}]\n`, a.start), gen(`${ctx.core(kind)}(${el}, ${quote(name)}, () => {\n`, a.start)]
    rest.forEach((r, i) => {
      out.push(gen(`  const v${i} = `, r.a.start), ...p.print(r.expr), gen(`\n  if (v${i} !== ${prev}[${i}]) ${ctx.core(r.kind)}(${el}, ${quote(r.name)}, (${prev}[${i}] = v${i}))\n`, r.a.end))
    })
    out.push(gen('  return ', a.start), ...p.print(expr), gen('\n})', a.end))
    return out
  }

  // ---------------------------------------------------------------- Phase 14 A: one effect per row
  /** every binder binding of a template, by its queue */
  const templateBound = new WeakMap<Queue, Bound[]>()
  /** the templates that are a `{for}` row's */
  const rowQueues = new WeakSet<Queue>()
  /** the next element() is a row's template */
  let rowNext = false
  const rowGroups = new WeakMap<Queue, Bound[] | null>()
  let unsetName: string | null = null
  /** the module's "no value yet" sentinel (hoisted once) */
  const unset = () => unsetName ?? (ctx.hoist(`const ${(unsetName = ctx.uid('unset'))} = {}`), unsetName)
  /** a read that costs nothing to repeat: names, plain member chains, getter calls without arguments, operators, literals */
  const cheapRead = (e: Node): boolean => {
    let ok = true
    walk(e, (x: Node) => {
      if (!ok) return false
      if (/^(Identifier|ParenthesizedExpression|BinaryExpression|LogicalExpression|ConditionalExpression|TemplateLiteral|TemplateElement|Literal)$/.test(x.type)) return
      if (x.type === 'UnaryExpression' && x.operator !== 'delete') return
      if (x.type === 'MemberExpression' && (!x.computed || x.property.type === 'Literal')) return
      if (x.type === 'CallExpression' && !x.arguments.length && (x.callee.type === 'Identifier' || (x.callee.type === 'MemberExpression' && !x.callee.computed))) return
      return void (ok = false)
    })
    return ok
  }
  /**
   * A `{for}` row's bindings (attr, prop, style, at most one class toggle) are one effect when each
   * is a cheap read (Phase 14 A, run-memory; Solid's rows are the same): one Computation and one
   * closure per row instead of one per binding. A row binding re-runs with the others, so only
   * reads that cost nothing to repeat join; each is written only when its value changed. Not in a
   * secrets build (its view reveals each value), nor a binding the server's DOM fills.
   */
  function rowGroup(queue: Queue): Bound[] | null {
    if (!rowQueues.has(queue) || ctx.options.secrets || !ctx.optimizing('effects')) return null
    if (rowGroups.has(queue)) return rowGroups.get(queue)!
    const ok = (x: Bound) => x.thunked && !x.special && !x.t.tag?.includes('-') && cheapRead(x.expr)
    const own = (x: Bound) => bound.get(x.t)!
    // (whole elements only, so each element's attributes are first written in source order, as
    // before: one that has a binding which cannot join, a spread or a `bind:` stays out)
    const plain = (t: TNode) => !(t.el?.openingElement?.attributes as Node[] | undefined)?.some((a) => a.type === 'JSXSpreadAttribute' || (a.name?.type === 'JSXNamespacedName' && a.name.namespace.name === 'bind'))
    let list = (templateBound.get(queue) ?? []).filter((x) => plain(x.t) && own(x).every(ok))
    // (a class toggle hosts the effect only as the last binding of its element; any other toggle's element stays out)
    const toggles = list.filter((x) => x.kind === 'toggleClass')
    const host = toggles.length === 1 && own(toggles[0]).at(-1) === toggles[0] ? toggles[0] : null
    const out = new Set(toggles.filter((x) => x !== host).map((x) => x.t))
    list = list.filter((x) => !out.has(x.t))
    const g = list.length > 1 ? list : null
    rowGroups.set(queue, g)
    return g
  }

  /** one attribute: returns static HTML, or queues an op and marks the node */
  function attribute(a: Node, t: TNode, tag: string, custom: boolean, svg: boolean, queue: Queue): string {
    if (a.type === 'JSXSpreadAttribute') {
      // props spread onto an element (D344): each key the binding it would be written out; the
      // attributes written after it win — the spread leaves those keys alone
      const all = (p.parentOf(a)!.attributes as Node[])
      const later = all.slice(all.indexOf(a) + 1).flatMap((x) => (x.type === 'JSXAttribute' ? [x.name.type === 'JSXNamespacedName' ? `${x.name.namespace.name}:${x.name.name.name}` : (x.name.name as string)] : []))
      // (its component takes any element event: what is spread carries the handlers it was given)
      for (let x: Node | null = a; x; x = p.parentOf(x) ?? null) {
        const meta = ctx.components.get(x)
        if (meta) meta.forwards = true
      }
      t.ref = true
      queue.push({ kind: 'spread', t, name: '', at: a.start, dynamic: true, code: { do: 'spread', arg: a.argument, later, a } })
      return ''
    }
    const n = a.name
    const ns = n.type === 'JSXNamespacedName' ? n.namespace.name : null
    const name = ns ? n.name.name : n.name
    const value = a.value as Node | null
    let expr = value?.type === 'JSXExpressionContainer' ? (value.expression.type === 'JSXEmptyExpression' ? null : value.expression) : null
    let mods = ctx.scanned.modifiers.get(n.start)?.mods ?? []
    // .tsx: on:click={withModifiers(fn, ['prevent'])} is on:click|prevent={fn}
    if (ns === 'on' && expr?.type === 'CallExpression' && ctx.target(expr.callee) === 'withModifiers') {
      const [h, list] = expr.arguments as Node[]
      if (!h || list?.type !== 'ArrayExpression' || !list.elements.every((x: Node | null) => x?.type === 'Literal' && typeof x.value === 'string')) {
        ctx.error('QX-TSX-MODIFIERS', expr)
        return ''
      }
      mods = list.elements.map((x: Node) => x.value as string)
      expr = h
    }
    const op = (kind: OpKind, of: string, code: OpCode, dynamic = false) => {
      t.ref = true
      queue.push({ kind, t, name: of, at: a.start, dynamic, code })
    }
    if (!ns) {
      if (name === 'key') {
        if (!isForKey(a)) ctx.error('QX-KEY-OUTSIDE-FOR', a)
        return ''
      }
      // React's name for an attribute HTML or SVG spells another way (`className`, `strokeWidth`,
      // `ariaLabel`, `defaultValue`): markup would carry it as written, and nothing reads it there
      const repl = custom ? (name === 'className' || name === 'htmlFor' ? reactAttr(name) : null) : reactAttr(name)
      if (repl) {
        ctx.error('QX-REACT-ATTR', n, { name, replacement: repl }, [{ message: `use ${repl}`, edits: [{ start: n.start, end: n.end, text: repl }] }])
        return ''
      }
      if (name === 'dangerouslySetInnerHTML' && !custom) {
        ctx.error('QX-REACT-ATTR', n, { name, replacement: 'innerHTML={html}' })
        return ''
      }
      // React's names on an element are its events (9b B3): `onClick` is `on:click`, without modifiers
      const alias = reactEvent(name)
      if (alias) {
        const written = ctx.scanned.modifiers.get(n.start)
        if (written) {
          const repl = `on:${alias}|${written.mods.join('|')}`
          ctx.error('QX-EVENT-ALIAS', { start: n.start, end: written.modsStart + 1 + written.mods.join('|').length }, { name, replacement: repl }, [{ message: `write ${repl}`, edits: [{ start: n.start, end: written.modsStart + 1 + written.mods.join('|').length, text: repl }] }])
          return ''
        }
        if (!expr) {
          ctx.error('QX-ON-HANDLER', a, { event: alias })
          return ''
        }
        op('event', alias, { do: 'event', event: alias, handler: expr, mods: { plain: [] }, a, native: true })
        return ''
      }
      if (name === 'ref') {
        if (!expr) return ''
        op('ref', '', { do: 'ref', expr, a })
        return ''
      }
      // static
      if (!value) return ' ' + name
      // style: through the CSSOM, never an inline style attribute — a strict CSP (style-src without
      // 'unsafe-inline') blocks those, in markup and in setAttribute alike (D134)
      const styleText = name === 'style' ? (value.type === 'Literal' ? decodeEntities(String(value.value)) : expr ? staticText(expr, ctx) : null) : null
      if (styleText !== null) {
        op('style', '', { do: 'styleText', text: styleText, a })
        return ''
      }
      // a custom element's static value under a camelCase name (HTML lowercases attribute names: it
      // would reach no property) or one that is not a string (a number, a boolean): its property,
      // typed, as dynamic values already are (B3: `<vuedates-picker autoApply={true} max={5}>`) —
      // and its attribute too (kebab-case), which the server writes and a bridge observes
      if (custom && !/^(aria-|data-)/.test(name) && !CE_ATTRS.has(name)) {
        const k = value.type === 'Literal' ? { v: decodeEntities(String(value.value)) } : expr ? constant(ctx, expr) : null
        if (k && (/[A-Z]/.test(name) || typeof k.v !== 'string')) {
          op('prop', name, { do: 'setProperty', name, value: k.v, a })
          return k.v === false || k.v == null ? '' : ` ${kebab(name)}="${escAttr(k.v === true ? '' : String(k.v))}"`
        }
      }
      if (value.type === 'Literal') return ` ${name}="${escAttr(decodeEntities(String(value.value)))}"`
      if (!expr) return ''
      const known = constant(ctx, expr)
      // an attribute that is there or is not, of a value the compiler knows: 0, '' and NaN are
      // "not" — `disabled={0}` was written `disabled="0"` into the template (D355; a value
      // that may change goes to the runtime's `flag` binder, below)
      if (known && !custom && !svg && FLAGS.test(name)) return known.v ? (typeof known.v === 'string' ? ` ${name}="${escAttr(known.v)}"` : ' ' + name) : ''
      const lit = staticText(expr, ctx)
      if (lit !== null && name !== 'value') return ` ${name}="${escAttr(lit)}"`
      // a state attribute's boolean is its word (D344): `aria-expanded={open}` is "true" or "false"
      // — an empty value or none says nothing there — and so are `draggable`, `spellcheck`, `contenteditable`
      const worded = !custom && WORDED.test(name)
      if (known && typeof known.v === 'boolean') return worded ? ` ${name}="${known.v}"` : known.v ? ' ' + name : ''
      if (worded && mayBeBoolean(expr)) {
        const word = ctx.helper('_word$', `const _word$ = (v) => (v === true || v === false ? '' + v : v)`)
        op('attr', name, { do: 'attrWord', name, expr, word, a }, true)
        return ''
      }
      if (name === 'style' && unparen(expr).type === 'ObjectExpression') {
        for (const prop of unparen(expr).properties as Node[]) {
          if (prop.type !== 'Property' || prop.computed) {
            op('style', '', { do: 'styleObject', expr }, true)
            return ''
          }
        }
        for (const prop of unparen(expr).properties as Node[]) {
          const k = prop.key.type === 'Identifier' ? prop.key.name : String(prop.key.value)
          const lit2 = staticText(prop.value, ctx)
          if (lit2 !== null) {
            op('style', kebab(k), { do: 'styleSet', prop: kebab(k), text: lit2, at: prop.start })
            continue
          }
          op('style', kebab(k), { do: 'styleBind', prop: kebab(k), value: prop.value, start: prop.start, end: prop.end }, true)
        }
        return ''
      }
      if (name === 'style') {
        op('style', '', { do: 'styleObject', expr }, true)
        return ''
      }
      // (10b B1, D286: route data the seed left out — what the server wrote there is the value)
      const fromDom = (prop: string) => (prop === 'innerHTML' || prop === 'textContent') && domData().has(unparen(expr!))
      const bind = (kind: string, prop: string, known = false) =>
        binding(t, queue, kind, prop, expr!, a, known, kind === 'prop' && fromDom(prop))
      // textContent with a value that cannot change on an empty element: insert it once (no effect)
      if (name === 'textContent' && ctx.staticExpr(expr) && !items(ctx, (p.parentOf(p.parentOf(a)!) as Node).children).length) {
        op('insert', 'textContent', { do: 'insertOnce', expr, a })
        return ''
      }
      // a URL from data must not be script: `javascript:` (and vbscript:) URLs are refused, by a
      // helper this module carries (the runtime has no check to pay for; D135)
      if ((URL_ATTRS.has(name) || (name === 'data' && tag === 'object')) && !staticText(expr, ctx)) {
        const safe = ctx.helper('_url$', `const _url$ = (u) => (/^(javascript|vbscript):/i.test(String(u ?? '').replace(/[\\u0000-\\u0020]/g, '')) ? 'about:blank#blocked' : u)`)
        op(PROPS.has(name) || custom ? 'prop' : 'attr', name, { do: 'attrUrl', binder: PROPS.has(name) || custom ? 'prop' : 'attr', name, expr, safe, a }, true)
        return ''
      }
      // (an iframe's srcdoc is a whole document from markup, scripts and all: the same warning)
      if ((name === 'innerHTML' || name === 'srcdoc') && !staticText(expr, ctx) && !ctx.ignored(a.start, 'QX-HTML')) ctx.error('QX-HTML', a, { name })
      if (name === 'class') bind(svg ? 'attr' : 'prop', svg ? 'class' : 'className')
      else if (PROPS.has(name) || (custom && !/^(aria-|data-)/.test(name))) bind('prop', name, custom && !PROPS.has(name))
      // (an attribute that is there or is not: its own binder, for which 0 and '' are "not", D355)
      else bind(!svg && FLAGS.test(name) ? 'flag' : 'attr', name)
      return ''
    }
    // namespaced
    switch (ns) {
      case 'on': {
        // (as written: `on:swipe:left` and `on:*` are scanned as `on:swipe-left` and `on:_`)
        const written = ctx.scanned.eventNames?.get(n.start) ?? `on:${name}`
        if (written === 'on:*' || (ctx.tsx && written === 'on:_')) {
          if (!expr || mods.length) ctx.error('QX-EVENT-FORWARD', a, { why: phrase('on:* forwards the handlers a component received, as they are: on:*={props}') })
          else op('event', '*', { do: 'forward', props: expr, a })
          return ''
        }
        // .tsx writes a gesture's direction with a dash (`on:swipe-left`): TSX names have one colon
        const event = ctx.tsx ? written.slice(3).replace(/^swipe-/, 'swipe:') : written.slice(3)
        if (!expr) {
          ctx.error('QX-ON-HANDLER', a, { event })
          return ''
        }
        const inName = modifierInName(event)
        if (inName) {
          ctx.error('QX-EVENT-FORM', n, { written, fixed: inName.fixed }, [{ message: `write ${inName.fixed}`, edits: [{ start: n.start, end: n.end, text: inName.fixed }] }])
          return ''
        }
        if (event.startsWith('swipe') && !GESTURES.has(event)) {
          ctx.error('QX-EVENT-GESTURE', n, { name: event })
          return ''
        }
        const modsStart = ctx.scanned.modifiers.get(n.start)?.modsStart ?? n.end
        const parsed = parseMods(mods, modsStart, event, (code, at, args, fixes) => ctx.error(code, at, args, fixes))
        if (!parsed) return ''
        if (GESTURES.has(event)) {
          // (`escape` and `enter` are keys, not pointer gestures: they take |window)
          const opt = parsed.plain.find((m) => m === 'capture' || m === 'passive' || (m === 'window' && event !== 'escape' && event !== 'enter'))
          if (opt) {
            ctx.error('QX-MODIFIER-PLACE', a, { mod: opt, event, hint: phrase(': a gesture listens on its own') })
            return ''
          }
        }
        lint(event, expr, parsed, a, modsStart + (mods.length ? 1 + mods.join('|').length : 0))
        op('event', event, { do: 'event', event, handler: expr, mods: parsed, a, native: false })
        return ''
      }
      case 'class': {
        if (!expr) return ' class="' + escAttr(name) + '"'
        const known = constant(ctx, expr)
        // a string is a variant (class:size={'lg'} → size-lg), true the bare class (additions §5.2)
        const cls = known && known.v ? (typeof known.v === 'string' ? `${name}-${known.v}` : name) : ''
        if (known) cls && op('class', cls, { do: 'classAdd', cls, a })
        else binding(t, queue, 'toggleClass', name, expr, a)
        return ''
      }
      case 'style': {
        // (`style:position="relative"`, a literal value: set once, as `style:position={'relative'}` is)
        const lit = expr ? staticText(expr, ctx) : value?.type === 'Literal' ? String(value.value) : null
        if (!expr && lit === null) return ''
        if (lit !== null) op('style', kebab(name), { do: 'styleSet', prop: kebab(name), text: lit, at: a.start })
        else binding(t, queue, 'style', kebab(name), expr, a)
        return ''
      }
      case 'bind':
        if (!expr) {
          ctx.error('QX-BIND-TARGET', a, { what: name })
          return ''
        }
        if (!assignable(expr)) {
          ctx.error('QX-BIND-TARGET', expr, { what: name })
          return ''
        }
        op('bind', name, { do: 'bind', what: name, target: expr, tag, a }, true)
        return ''
      case 'transition': {
        const fnName = ctx.binding(n.name) ? name : ['fade', 'slide'].includes(name) ? ctx.use(ENTRY.transition, name) : null
        if (!fnName) {
          ctx.error('QX-TRANSITION', a, { name })
          return ''
        }
        const tr = ctx.use(ENTRY.transition, 'transition')
        op('transition', name, { do: 'transition', use: tr, fn: fnName, expr: expr ?? null, a })
        return ''
      }
    }
    // other namespaced attributes (xlink:href, …) are plain attributes
    const full = `${ns}:${name}`
    if (!value) return ' ' + full
    if (value.type === 'Literal') return ` ${full}="${escAttr(String(value.value))}"`
    if (expr) op('attr', full, { do: 'attrNamespaced', name: full, expr, a }, !ctx.staticExpr(expr))
    return ''
  }

  function styleAttr(el: string, expr: Node): Code {
    const v = ctx.uid('v')
    return [
      gen(`${ctx.core('prop')}(${el}.style, 'cssText', () => {\n    const ${v} = `, expr.start),
      ...p.print(expr),
      gen(`\n    return ${v} && typeof ${v} === 'object' ? Object.entries(${v}).map(([k, x]) => (k.startsWith('--') ? k : k.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase())) + ': ' + x).join('; ') : (${v} ?? '')\n  })`, expr.end),
    ]
  }

  /**
   * An `on:` handler (9b B3): the plain modifiers in a wrapper, `|key:` as a test in it, `|debounce`
   * and `|throttle` around the handler (after the wrapper's checks, which run at the event: a
   * `preventDefault` cannot wait), and the gestures through `@qatjs/core/events` — or, for a swipe and a
   * double tap, a test over `pointer` (D237).
   */
  function eventOp(el: string, event: string, handler: Node, mods: Mods, a: Node, native = false): Code {
    const on = ctx.core('on')
    // (the generated wrappers' parameters: `e`, `p`, `x`, `y`, unless the handler reads an outer
    // variable of that name — the item of a {for}, say — then a fresh one, so neither hides the other)
    const h0 = unparen(handler)
    const free = (name: string) => {
      let hit = false
      walk(h0, (n) => {
        if (n.type !== 'Identifier' || n.name !== name) return
        const b = ctx.binding(n)
        if (b && (b.id.start < h0.start || b.id.start >= h0.end)) hit = true
      })
      return hit
    }
    const name = (n: string) => (free(n) ? ctx.uid(n) : n)
    const E = name('e')
    const ev = (name: string) => ctx.use(ENTRY.events, name)
    const options = mods.plain.filter((m) => m === 'capture' || m === 'passive')
    const dom = event === 'escape' || event === 'enter' ? 'keydown' : event
    // a delegated event has one handler per element: two for one event (on:escape and on:enter,
    // or two |key: handlers) listen directly, so neither replaces the other
    const shared = (p.parentOf(a)!.attributes as Node[]).filter((x) => domEventOf(x) === dom).length > 1
    const opts = options.length ? `, { ${options.map((m) => m + ': true').join(', ')} }` : shared ? ', { capture: false }' : ''
    const key = event === 'escape' ? { key: 'Escape', mask: 0, text: 'Escape' } : event === 'enter' ? { key: 'Enter', mask: 0, text: 'Enter' } : mods.key
    const timed = mods.debounce !== undefined ? ['debounce', mods.debounce] : mods.throttle !== undefined ? ['throttle', mods.throttle] : null
    const lines: string[] = []
    const pre: string[] = []
    if (mods.plain.includes('self')) lines.push(`if (${E}.target !== ${E}.currentTarget) return;`)
    if (key) lines.push(`if (!(${keyTest(key, E)})) return;`)
    if (mods.plain.includes('once')) {
      const once = ctx.uid('once')
      pre.push(`let ${once} = false;`)
      lines.push(`if (${once}) return;`, `${once} = true;`)
    }
    if (mods.plain.includes('prevent')) lines.push(`${E}.preventDefault();`)
    if (mods.plain.includes('stop')) lines.push(`${E}.stopPropagation();`)
    // dev: two mounted handlers of one |key: combination are a warning naming both components
    if (mods.key && ctx.options.hmr) pre.push(`${ctx.core('onCleanup')}(${ctx.use('/@qatjs/hmr.js', 'hot')}.shortcut(${quote(mods.key.text)}, ${quote(componentName(a))}));`)
    const h = unparen(handler)
    // (e, el, value) (9b B3): a handler that takes more than the event gets the element — bound
    // here, never currentTarget — and, for input/change, the field's typed value; none otherwise
    const arity = handlerArity(h)
    const value = arity >= 3 ? fieldValue(el, event, p.parentOf(a)!) : null
    const extra = arity >= 2 ? `, ${el}${value ? ', ' + value : ''}` : ''
    // (a handler made by a call — `f.submit(() => navigate('/'))` — is made once, at setup, as when it
    // is passed as it is: a wrapper calls the handler it made, never makes one per event)
    const made = (h.type === 'CallExpression' || h.type === 'NewExpression' || (h.type === 'ChainExpression' && h.expression.type === 'CallExpression')) && (!!extra || lines.length > 0)
    const hv = made ? ctx.uid('handler') : ''
    const hoisted: Code = made ? [gen(`const ${hv} = `, handler.start), ...p.print(handler), gen(';\n', handler.end)] : []
    const printed: Code = extra
      ? isFunction(h)
        ? [gen(`(${E}) => (`, handler.start), ...p.print(handler), gen(`)(${E}${extra})`, handler.end)]
        : [gen(`(${E}) => ${made ? hv : ''}`, handler.start), ...(made ? [] : p.print(handler)), gen(`(${E}${extra})`, handler.end)]
      : made
        ? [gen(hv, handler.start)]
        : p.print(handler)
    const fnLike = isFunction(h) || !!extra
    // the handler, timed: `debounce(handler, 300)`
    // (|throttle is debounce's leading form: `debounce(handler, 100, /* throttle */ 1)`)
    const timedOf = (): Code => [gen(`${ev('debounce')}(`, handler.start), ...printed, gen(`, ${timed![1]}${timed![0] === 'throttle' ? ', /* throttle */ 1' : ''})`, handler.end)]
    let fn: Code
    let decl: Code = []
    if (!lines.length) fn = timed ? timedOf() : printed
    else {
      let call: Code
      if (timed) {
        // (declared before the listener, once per element: the wrapper's checks run at the event)
        const t = ctx.uid(timed[0] as string)
        decl = [gen(`const ${t} = `, a.start), ...timedOf(), gen(';\n', a.start)]
        call = [gen(`${t}(${E});`, handler.end)]
      } else call = fnLike ? [gen('(', handler.start), ...printed, gen(`)(${E});`, handler.end)] : [...printed, gen(`(${E});`, handler.end)]
      fn = [gen(`(${E}) => {\n  ${lines.join('\n  ')}\n  `, a.start), ...call, gen('\n}', a.end)]
    }
    return [gen(pre.map((l) => l + '\n').join(''), a.start), ...hoisted, ...decl, ...listen(fn)]

    /** the listener for `event`, its handler `fn` named (dev) */
    function listen(fn: Code): Code {
      const named$ = named(a, fn, a.start, a.end)
      const callOf = (e: string): Code => (fn === printed && !fnLike ? [...named$, gen(`(${e})`, a.end)] : [gen('(', a.start), ...named$, gen(`)(${e})`, a.end)])
      switch (native ? '' : event) {
        case 'drag':
          // (|threshold:8: the drag starts once the pointer has moved 8 px — a press that moves less is
          // a click, and no drag event fires; tested inline, so @qatjs/core/events stays as it is)
          if (mods.threshold) {
            const [st, dh, D] = [ctx.uid('drag'), ctx.uid('dh'), name('d')]
            return [
              gen(`let ${st} = 0;\nconst ${dh} = `, a.start),
              ...named$,
              gen(`;\n${ev('drag')}(${el}, (${D}) => ${D}.phase == 'start' ? (${st} = 0) : (${st} || (${D}.phase != 'end' && ${D}.dx * ${D}.dx + ${D}.dy * ${D}.dy >= ${mods.threshold ** 2} && ((${st} = 1), ${dh}({ ...${D}, phase: 'start' }), 1))) && ${dh}(${D}))`, a.end),
            ]
          }
          return [gen(`${ev(event)}(${el}, `, a.start), ...named$, gen(')', a.end)]
        case 'outside':
          // (a listener on the document: set up in the mount phase, so a server render, which runs no
          // mount, never reaches for the document — 9c B1)
          return [gen(`${ctx.core('onMount')}(() => ${ev(event)}(${el}, `, a.start), ...named$, gen('))', a.end)]
        case 'long':
          return [gen(`${ev('long')}(${el}, `, a.start), ...named$, gen(`, ${mods.long ?? 500})`, a.end)]
        case 'doubletap': {
          const at = ctx.uid('tap')
          const P = name('p')
          return [gen(`let ${at} = -300;\n${ev('pointer')}(${el}, (${P}, ${E}) => ${P} == 2 && (${E}.timeStamp - ${at} < 300 ? ((${at} = -300), `, a.start), ...callOf(E), gen(`) : (${at} = ${E}.timeStamp)))`, a.end)]
        }
        case 'swipe:left':
        case 'swipe:right':
        case 'swipe:up':
        case 'swipe:down':
          const [P, X, Y] = ['p', 'x', 'y'].map(name)
          return [gen(`${ev('pointer')}(${el}, (${P}, ${E}, ${X}, ${Y}) => ${P} == 2 && ${SWIPE[event.slice(6)].replace(/\bx\b/g, X).replace(/\by\b/g, Y)} && `, a.start), ...callOf(E), gen(')', a.end)]
        default:
          // (|window: on the window from mount to the owner's end — in the mount phase, so a server
          // render never reaches for the window; `self` there is "the window itself")
          if (mods.plain.includes('window')) {
            const w = ctx.uid('onWindow')
            const o = options.length ? `, { ${options.map((m) => m + ': true').join(', ')} }` : ''
            return [gen(`const ${w} = `, a.start), ...named$, gen(`;\n${ctx.core('onMount')}(() => (addEventListener(${quote(dom)}, ${w}${o}), () => removeEventListener(${quote(dom)}, ${w}${o})))`, a.end)]
          }
          return [gen(`${on}(${el}, ${quote(dom)}, `, a.start), ...named$, gen(opts + ')', a.end)]
      }
    }
  }

  /**
   * How many arguments a handler takes: an inline function's parameters, a named function's (in
   * this file); 3 when it cannot be seen (a prop, an import: it gets everything)
   */
  function handlerArity(h: Node): number {
    let f: Node | null | undefined = isFunction(h) ? h : null
    if (!f && h.type === 'Identifier') {
      const b = ctx.binding(h)
      f = b?.decl?.type === 'FunctionDeclaration' ? b.decl : b?.init && isFunction(unparen(b.init)) ? unparen(b.init) : null
      if (!f) return 3
    }
    if (!f) return 3
    return f.params.some((x: Node) => x.type === 'RestElement') ? 3 : f.params.length
  }

  /** an input/change handler's third argument: the field's value, typed by its literal `type` */
  function fieldValue(el: string, event: string, opening: Node): string | null {
    if (event !== 'input' && event !== 'change') return null
    const tag = opening.name.type === 'JSXIdentifier' ? opening.name.name : ''
    if (tag === 'textarea') return `${el}.value`
    if (tag === 'select') return opening.attributes.some((x: Node) => x.type === 'JSXAttribute' && x.name.name === 'multiple') ? `[...${el}.selectedOptions].map((o) => o.value)` : `${el}.value`
    if (tag !== 'input') return null
    const type = attrValue(opening, 'type')
    return type === 'checkbox' || type === 'radio' ? `${el}.checked` : type === 'number' || type === 'range' ? `${el}.valueAsNumber` : type === 'file' ? `${el}.files` : `${el}.value`
  }

  /** the DOM event an attribute listens to through `on()` (null for a gesture or another attribute) */
  function domEventOf(x: Node): string | null {
    if (x.type !== 'JSXAttribute') return null
    if (x.name.type === 'JSXIdentifier') return reactEvent(x.name.name) /* (onDrag: the native drag) */
    if (x.name.namespace.name !== 'on') return null
    const written = ctx.scanned.eventNames?.get(x.name.start) ?? `on:${x.name.name.name}`
    const event = ctx.tsx ? written.slice(3).replace(/^swipe-/, 'swipe:') : written.slice(3)
    return event === 'escape' || event === 'enter' ? 'keydown' : GESTURES.has(event) || event === '*' ? null : event
  }

  /** `on:*={props}`: every `on:<event>` handler the component received, on this element */
  function forwardOp(el: string, props: Node, a: Node): Code {
    const k = ctx.uid('k')
    const src = ctx.uid('props')
    return [
      gen(`const ${src} = `, a.start),
      ...p.print(props),
      gen(`;\nfor (const ${k} in ${src}) /^on:[^:]+$/.test(${k}) && ${ctx.core('on')}(${el}, ${k}.slice(3), (e) => ${src}[${k}](e))`, a.end),
    ]
  }

  /** the component an attribute is in (its name, for the dev shortcut warning) */
  function componentName(a: Node): string {
    for (let n: Node | null = a; n; n = p.parentOf(n)) {
      const c = components.get(n)
      if (c) return c.meta.name
    }
    return 'anonymous'
  }

  /** QX-EVENT-UNDEBOUNCED / QX-EVENT-UNTHROTTLED, with the fix-it that adds the modifier at `end` */
  function lint(event: string, handler: Node, mods: Mods, a: Node, end: number) {
    let h = unparen(handler)
    if (h.type === 'Identifier') {
      const b = ctx.binding(h)
      const init = b?.decl?.type === 'FunctionDeclaration' ? b.decl : b?.init
      if (!init || !(isFunction(init) || init.type === 'FunctionDeclaration')) return
      h = init
    }
    if (!isFunction(h) && h.type !== 'FunctionDeclaration') return
    const code = handlerLint(event, h.body, mods, {
      isState: (id) => ctx.binding(id)?.role?.type === 'state',
      isLoad: (id) => ctx.binding(id)?.role?.type === 'load',
      readByLoad: (id) => loadReads().has(ctx.binding(id)!),
      bindingOf: (id) => ctx.binding(id),
    }, walk)
    if (!code || ctx.ignored(a.start, code)) return
    const add = code === 'QX-EVENT-UNDEBOUNCED' ? '|debounce:300' : '|throttle:100'
    ctx.error(code, a, { event, what: code === 'QX-EVENT-UNDEBOUNCED' ? phrase('starts a request') : phrase('measures layout or writes several signals') }, [{ message: `add ${add}`, edits: [{ start: end, end, text: add }] }])
  }

  /** the state bindings some `load` of this file reads */
  let loadReadsOf: Set<unknown> | null = null
  function loadReads(): Set<unknown> {
    if (loadReadsOf) return loadReadsOf
    loadReadsOf = new Set()
    for (const b of ctx.info.bindings)
      if (b.role?.type === 'load' && b.init?.type === 'CallExpression')
        for (const arg of b.init.arguments as Node[]) walk(arg, (n) => {
          if (n.type === 'Identifier' && ctx.binding(n)?.role?.type === 'state') loadReadsOf!.add(ctx.binding(n))
        })
    return loadReadsOf
  }

  function assignable(e: Node): boolean {
    const x = unparen(e)
    if (x.type === 'Identifier') {
      const b = ctx.binding(x)
      return !!b && (b.role?.type === 'state' || (!b.role && (b.kind === 'let' || b.kind === 'var' || heldSignal(b))))
    }
    return x.type === 'MemberExpression'
  }

  /**
   * a `const` made by a call, or an import, may be a signal (`const q = query('q', '')`, a module's
   * exported signal): `bind:` reads it and writes it with its `set` (D344) — it was refused, and
   * the same line with `let` was taken
   */
  const heldSignal = (b: Binding) => !ctx.tsx && (b.kind === 'import' || (b.kind === 'const' && !!b.init && unparen(b.init).type === 'CallExpression'))

  /** `target = <value>` with the usual state rewriting */
  function assignTo(target: Node, value: string, at: number): Code {
    const x = unparen(target)
    if (x.type === 'Identifier') {
      const b = ctx.binding(x)
      if (b?.role?.type === 'state') {
        const deep = (b.role as any).deep
        return [gen(`${x.name}.set(${deep ? ctx.use(ENTRY.deep, 'deep') + '(' + value + ')' : value})`, at)]
      }
      return [gen(`${x.name} = ${value}`, at)]
    }
    return [...p.print(target), gen(` = ${value}`, at)]
  }

  function refAssign(expr: Node, el: string): Code {
    const x = unparen(expr)
    if (x.type === 'Identifier' || x.type === 'MemberExpression') {
      const b = x.type === 'Identifier' ? ctx.binding(x) : null
      if (x.type === 'Identifier' && (!b || (b.role && b.role.type !== 'state'))) return [...p.print(expr), gen(`(${el})`, expr.end)]
      return assignTo(expr, el, expr.start)
    }
    return [gen('(', expr.start), ...p.print(expr), gen(`)(${el})`, expr.end)]
  }

  function bindOp(el: string, what: string, target: Node, tag: string, a: Node): Code {
    const prop = ctx.core('prop')
    const on = ctx.core('on')
    const typeAttr = attrValue(p.parentOf(a)!, 'type')
    const read = (): Code => bindRead(target)
    // a delegated event has one handler slot per element: when the element also has its own
    // `on:<event>`, the binding listens directly (`on`'s options), so neither replaces the other
    const opening = p.parentOf(a)!
    const own = (event: string) =>
      opening.attributes?.some((x: Node) => x !== a && x.type === 'JSXAttribute' && x.name.type === 'JSXNamespacedName' && x.name.namespace.name === 'on' && String(x.name.name.name).split('|')[0] === event)
    const close = (event: string) => (own(event) ? ', {})' : ')')
    // (the listeners read the element, not `e.target`: no parameter to hide a variable `e` the target reads)
    if (what === 'value') {
      const numeric = typeAttr === 'number' || typeAttr === 'range'
      const event = tag === 'select' ? 'change' : 'input'
      return [
        gen(`${prop}(${el}, 'value', () => `, a.start),
        ...read(),
        gen(`)\n  ${on}(${el}, '${event}', `, a.start),
        ...named(a, [gen('() => ', a.start), ...bindTo(target, numeric ? `${el}.valueAsNumber` : `${el}.value`, a.start)], a.start, a.start),
        gen(close(event), a.end),
      ]
    }
    if (what === 'checked')
      return [gen(`${prop}(${el}, 'checked', () => `, a.start), ...read(), gen(`)\n  ${on}(${el}, 'change', `, a.start), ...named(a, [gen('() => ', a.start), ...bindTo(target, `${el}.checked`, a.start)], a.start, a.start), gen(close('change'), a.end)]
    if (what === 'files') return [gen(`${on}(${el}, 'change', `, a.start), ...named(a, [gen('() => ', a.start), ...bindTo(target, `${el}.files`, a.start)], a.start, a.start), gen(close('change'), a.end)]
    if (what === 'group') {
      if (typeAttr === 'checkbox') {
        const v = ctx.uid('v')
        return [
          gen(`${prop}(${el}, 'checked', () => `, a.start),
          ...read(),
          gen(`.includes(${el}.value))\n  ${on}(${el}, 'change', `, a.start),
          ...named(a, [gen(`() => {\n    const ${v} = `, a.start), ...read(), gen(`\n    `, a.start), ...bindTo(target, `${el}.checked ? [...${v}, ${el}.value] : ${v}.filter((x) => x !== ${el}.value)`, a.start), gen('\n  }', a.end)], a.start, a.end),
          gen(')', a.end),
        ]
      }
      return [gen(`${prop}(${el}, 'checked', () => `, a.start), ...read(), gen(` === ${el}.value)\n  ${on}(${el}, 'change', `, a.start), ...named(a, [gen('() => ', a.start), ...bindTo(target, `${el}.value`, a.start)], a.start, a.start), gen(')', a.end)]
    }
    ctx.error('QX-BIND-UNKNOWN', a, { what })
    return []
  }

  /** the current value of a bind: target; .tsx binds the signal itself (bind:value={name}), read as name() */
  function bindRead(target: Node): Code {
    const x = unparen(target)
    if (ctx.tsx && x.type === 'Identifier' && ctx.binding(x)?.role?.type === 'state') return [gen(x.name + '()', x.start)]
    // (a plain variable may hold a signal — `let q = query('q', '')`: read as one, or as it is)
    if (maySignal(x)) return [gen(`${ctx.core('u')}(${x.name})`, x.start)]
    return p.print(target)
  }

  /** a plain `let`/`var` (no state, no prop): what it holds may be a signal someone made */
  const maySignal = (x: Node) => x.type === 'Identifier' && !ctx.tsx && !!ctx.binding(x) && !ctx.binding(x)!.role

  /**
   * a `bind:`'s write. To a plain variable that holds a signal it is the signal's `set` — the
   * variable assigned instead lost the signal, and the binding with it, without a word.
   */
  function bindTo(target: Node, value: string, at: number): Code {
    const x = unparen(target)
    // (a const or an import cannot be assigned: its `set`, or nothing)
    if (maySignal(x) && heldSignal(ctx.binding(x)!)) return [gen(`${x.name}.set?.(${value})`, at)]
    if (maySignal(x)) return [gen(`(typeof ${x.name} == 'function' && ${x.name}.set ? ${x.name}.set(${value}) : (${x.name} = ${value}))`, at)]
    return assignTo(target, value, at)
  }

  function attrValue(opening: Node, name: string): string | null {
    const a = opening.attributes?.find((x: Node) => x.type === 'JSXAttribute' && x.name.type === 'JSXIdentifier' && x.name.name === name)
    return a?.value?.type === 'Literal' ? String(a.value.value) : null
  }

  function isForKey(a: Node): boolean {
    const opening = p.parentOf(a)
    const el = opening && p.parentOf(opening)
    const par = el && p.parentOf(el)
    return par?.type === 'QxFor' && (par as any).key === a
  }

  // ---------------------------------------------------------------- components

  // ---------------------------------------------------------------- 10b B1: route data from the DOM
  let domNodes: Set<Node> | null = null
  /** the `data` reads (whole innerHTML/textContent values) whose path compress left out of the seed */
  function domData(): Set<Node> {
    if (domNodes) return domNodes
    domNodes = new Set()
    const want = ctx.options.domData
    if (want?.length) for (const [key, nodes] of dataOmitSites(ctx)) if (want.includes(key)) for (const n of nodes) domNodes.add(n)
    return domNodes
  }

  // ---------------------------------------------------------------- 10b B1: a component loaded on first render
  /** the imports compress deferred whose every use here is a tag (rewritten now, before printing) */
  const deferrable = new Set<Binding>()
  /** each deferred import's loader (by binding): its module, fetched once, as a signal */
  const loaders = new Map<Binding, string>()
  /** imports only resolved static() calls read (10b B2): they go with the calls */
  const staticOnly = new Set<Binding>()
  if (ctx.staticFns.length)
    for (const b of ctx.info.root.bindings.values())
      if (b.kind === 'import' && b.decl.type === 'ImportDeclaration' && b.references.length && b.references.every((r) => ctx.staticFns.some((f) => r.start >= f.start && r.end <= f.end))) staticOnly.add(b)
  if ((ctx.options.deferred?.length && !ctx.tsx && ctx.optimizing('deferred')) || staticOnly.size) {
    const decls = new Set<Node>([...staticOnly].map((b) => b.decl))
    for (const name of (!ctx.tsx && ctx.optimizing('deferred') && ctx.options.deferred) || []) {
      const b = ctx.info.root.bindings.get(name)
      if (!b || b.kind !== 'import' || b.decl.type !== 'ImportDeclaration' || !b.references.length || !b.references.every((r) => r.type === 'JSXIdentifier')) continue
      deferrable.add(b)
      decls.add(b.decl)
    }
    // (the static import goes — what is left of it stays: its other names, its side effect)
    for (const decl of decls) {
      // (a type-only name is no value: kept, it would leave a side-effect import that loads the module)
      const keep = (decl.specifiers as Node[]).filter((sp) => !deferrable.has(ctx.info.decls.get(sp.local)!) && !staticOnly.has(ctx.info.decls.get(sp.local)!) && sp.importKind !== 'type')
      const text = (sp: Node) => ctx.src.slice(sp.start, sp.end)
      const def = keep.filter((sp) => sp.type === 'ImportDefaultSpecifier').map(text)
      const ns = keep.filter((sp) => sp.type === 'ImportNamespaceSpecifier').map(text)
      const named = keep.filter((sp) => sp.type === 'ImportSpecifier').map(text)
      const parts = [...def, ...ns, ...(named.length ? [`{ ${named.join(', ')} }`] : [])]
      p.replace(decl, parts.length ? `import ${parts.join(', ')} from ${quote(String(decl.source.value))}` : '')
    }
  }
  /** the loader of a deferred import (made on its first use) */
  function deferredLoader(b: Binding | null | undefined): string | null {
    if (!b || !deferrable.has(b)) return null
    const known = loaders.get(b)
    if (known) return known
    const loader = ctx.uid('lazy')
    ctx.hoist(`const ${loader} = /*#__PURE__*/ (() => { let p; const s = ${ctx.core('signal')}(); return () => (p ??= import(${quote(String(b.decl.source.value))}).then((m) => s.set(m)), s()) })()`)
    loaders.set(b, loader)
    ctx.deferredUsed.add(b.name)
    ctx.optimized.add('deferred')
    return loader
  }

  /** inside `<Head>` from @qatjs/head: its children are read once, for their elements */
  let inHead = false
  function isHead(name: Node): boolean {
    const b = name.type === 'JSXIdentifier' ? ctx.binding(name) : null
    if (b?.kind !== 'import' || b.decl.source?.value !== '@qatjs/head') return false
    const sp = (b.decl.specifiers as Node[]).find((x) => x.local === b.id)
    return sp?.type === 'ImportSpecifier' && (sp.imported.name ?? sp.imported.value) === 'Head'
  }

  /** a component's call as data: what is called, each prop and how it is given, its children */
  function componentValue(el: Node): ComponentValue {
    const name = tagOf(el)
    const builtin = ctx.target(name)
    const b = name.type === 'JSXIdentifier' ? ctx.binding(name) : null
    // a component held in a state, a derived or a prop may be another one later: `<W />` is
    // `<Dynamic component={W} />` (D344) — called once, the first one stayed, without a word
    // (not a {for}'s item: a keyed row is made for its item, and stays a plain call)
    const held = builtin !== 'Portal' && builtin !== 'Dynamic' && !!b?.role && b.kind !== 'for-item' && ['state', 'derived', 'prop'].includes(b.role.type) && !ctx.plain.has(b) && !ctx.inlined.has(b)
    const props: Prop[] = []
    // (12 B3, D314: `<App scope={s} />` in a file that uses @qatjs/core/scenario — the component under the
    // scenario `s`, its loads in the scenario's own cache)
    let scope: Node | null = null
    for (const a of el.openingElement.attributes as Node[]) {
      if (a.type === 'JSXSpreadAttribute') props.push({ how: 'spread', a, name: '', value: a.argument })
      else if (a.name?.type === 'JSXIdentifier' && a.name.name === 'scope' && a.value?.type === 'JSXExpressionContainer' && usesScenario() && !fromScenario(name)) scope = a.value.expression
      else {
        const prop = propOf(a)
        if (prop) props.push(prop)
      }
    }
    const kids = items(ctx, el.children)
    return { is: 'component', node: el, name, builtin, b, held, props, scope, kids: kids.length ? kidsOf(kids, el) : null, head: isHead(name) }
  }

  function emitComponent(v: ComponentValue): Code {
    const { node: el, name, builtin, b } = v
    let callee: Code
    let held: Code | null = null
    if (builtin === 'Portal' || builtin === 'Dynamic') // (a build that resumes: `<Portal>` from @qatjs/resume, which makes its content without claiming the server's nodes for it)
      callee = [gen(ctx.use(builtin === 'Portal' ? (ctx.options.resume ? '@qatjs/resume' : ENTRY.portal) : ENTRY.dynamic, builtin), name.start)]
    else {
      if (v.held) held = [gen(`get component() { return ${ctx.read(b!)} }`, name.start)]
      callee = held ? [gen(ctx.use(ENTRY.dynamic, 'Dynamic'), name.start)] : b?.role ? [gen(ctx.read(b), name.start)] : [{ text: ctx.src.slice(name.start, name.end), orig: name.start }]
    }
    const groups: Code[] = []
    let current: Code[] = held ? [held] : []
    const flush = () => {
      if (current.length) groups.push(joinProps(current, el.start))
      current = []
    }
    for (const prop of v.props) {
      if (prop.how === 'spread') {
        flush()
        groups.push(p.print(prop.value!))
      } else current.push(...emitProp(prop))
    }
    // (Phase 12 A5: inside @qatjs/head's <Head>, blocks are plain values — Head keeps the elements its
    // children give, once, on the server and in the browser, D308)
    const outer = inHead
    inHead = v.head
    if (v.kids) current.push(...emitKids(v.kids, el))
    inHead = outer
    flush()
    // (a resumable build with prioritized resume or islands, Phase 7: components the server left for
    // later are claimed by @qatjs/resume/later)
    const cc = ctx.options.resume === 'later' ? ctx.use('@qatjs/resume/later', 'component') : ctx.core('component')
    let props: Code
    if (!groups.length) props = [gen('{}', el.start)]
    else if (groups.length === 1 && !v.props.some((x) => x.how === 'spread')) props = groups[0]
    else {
      const merge = ctx.use(ENTRY.props, 'mergeProps')
      props = [gen(merge + '(', el.start)]
      groups.forEach((g, i) => {
        if (i) props.push(gen(', ', el.start))
        props.push(...g)
      })
      props.push(gen(')', el.end))
    }
    // (a deferred import: the component once its module is here — until then, nothing)
    const loader = !builtin ? deferredLoader(b) : null
    if (loader) {
      const sp = (b!.decl.specifiers as Node[]).find((x) => x.local === b!.id)!
      const imported = sp.type === 'ImportDefaultSpecifier' ? 'default' : (sp.imported.name ?? sp.imported.value)
      const m = ctx.uid('m')
      // (made untracked: its props are getters, read by the component — not by this content)
      return [gen(`() => { const ${m} = ${loader}(); return ${m} && ${ctx.core('untrack')}(() => ${cc}(${m}[${quote(imported)}], `, el.start), ...props, gen(')) }', el.end)]
    }
    const call: Code = [gen(cc + '(', el.start), ...callee, gen(', ', el.start), ...props, gen(')', el.end)]
    if (!v.scope) return call
    const cache = ctx.imports.has(ENTRY.load) || ctx.program.body.some((x: Node) => x.type === 'ImportDeclaration' && x.source.value === ENTRY.load) ? `, ${ctx.use(ENTRY.load, 'LoadCache')}` : ''
    return [gen(`${ctx.use('@qatjs/core/scenario', 'within')}(`, el.start), ...p.print(v.scope), gen(', () => ', el.start), ...call, gen(`${cache})`, el.end)]
  }

  /** a component of @qatjs/core/scenario itself (`<Compare scope={s}>` takes its scope as a prop) */
  function fromScenario(name: Node) {
    const b = name.type === 'JSXIdentifier' ? ctx.binding(name) : null
    return b?.kind === 'import' && b.decl.source?.value === '@qatjs/core/scenario'
  }

  /** does this file import @qatjs/core/scenario (a `scope` prop is the scenario's then) */
  function usesScenario() {
    return (ctx.program.body as Node[]).some((x) => x.type === 'ImportDeclaration' && x.source.value === '@qatjs/core/scenario')
  }

  function joinProps(entries: Code[], at: number): Code {
    const out: Code = [gen('{ ', at)]
    entries.forEach((e, i) => {
      if (i) out.push(gen(', ', at))
      out.push(...e)
    })
    out.push(gen(' }', at))
    return out
  }

  const keyText = (k: string) => (/^[A-Za-z_$][\w$]*$/.test(k) ? k : quote(k))

  /** a component's prop as data: its name and how it is given (null: not a prop — a key, or an error said) */
  function propOf(a: Node): Prop | null {
    const n = a.name
    const ns = n.type === 'JSXNamespacedName' ? n.namespace.name : null
    const name = ns ? n.name.name : n.name
    const value = a.value as Node | null
    const expr = value?.type === 'JSXExpressionContainer' ? (value.expression.type === 'JSXEmptyExpression' ? null : value.expression) : null
    if (!ns) {
      if (name === 'key') {
        if (!isForKey(a)) ctx.error('QX-KEY-OUTSIDE-FOR', a)
        return null
      }
      if (name === 'ref') return expr ? { how: 'ref', a, name, value: expr } : null
      if (!value) return { how: 'true', a, name }
      if (value.type === 'Literal') return { how: 'literal', a, name, text: decodeEntities(String(value.value)) }
      if (value.type === 'JSXElement') return { how: 'getter', a, name, value }
      if (!expr) return null
      // values that cannot change are passed as is; everything else is a getter (lazy, reactive)
      return { how: ctx.staticExpr(expr) ? 'static' : 'getter', a, name, value: expr }
    }
    if (ns === 'on') {
      if (ctx.scanned.eventNames?.get(n.start) === 'on:*' || (ctx.tsx && name === '_')) {
        ctx.error('QX-EVENT-FORWARD', a, { why: phrase('on:* forwards to an element; a component takes each handler as a prop: on:click={props["on:click"]}') })
        return null
      }
      if (!expr) {
        ctx.error('QX-ON-HANDLER', a, { event: name })
        return null
      }
      const mods = ctx.scanned.modifiers.get(n.start)?.mods
      if (mods?.length) ctx.error('QX-MODIFIER', a, { mod: mods[0] })
      if (expr.type === 'CallExpression' && ctx.target(expr.callee) === 'withModifiers') ctx.error('QX-MODIFIER', expr, { mod: 'withModifiers' })
      // (as written: `on:update:open` is scanned as `on:update-open`, TSX names having one colon)
      return { how: 'event', a, name: ctx.scanned.eventNames?.get(n.start)?.slice(3) ?? name, value: expr }
    }
    if (ns === 'bind') {
      if (!expr || !assignable(expr)) {
        ctx.error('QX-BIND-TARGET', expr ?? a, { what: name })
        return null
      }
      return { how: 'bind', a, name, value: expr }
    }
    ctx.error('QX-MACRO-ARGS', a, { name: `${ns}:${name}`, expected: phrase('an element (directives do not apply to components)') })
    return null
  }

  /** a prop's entries in the props object (a binding is two: its getter and its `on:update:`) */
  function emitProp(prop: Prop): Code[] {
    const { a, name } = prop
    const value = prop.value!
    switch (prop.how) {
      case 'ref': {
        const v = ctx.uid('v')
        return [[gen(`ref: (${v}) => `, a.start), ...refValue(value, v)]]
      }
      case 'true':
        return [[gen(`${keyText(name)}: true`, a.start)]]
      case 'literal':
        return [[gen(`${keyText(name)}: ${quote(prop.text!)}`, a.start)]]
      case 'static':
        return [[gen(`${keyText(name)}: `, a.start), ...p.print(value)]]
      case 'getter':
        return [[gen(`get ${keyText(name)}() { return `, a.start), ...p.print(value), gen(' }', a.end)]]
      case 'event':
        return [[gen(`${quote('on:' + name)}: `, a.start), ...named(a, p.print(value), a.start, value.end)]]
      case 'bind': {
        const v = ctx.uid('v')
        return [
          [gen(`get ${keyText(name)}() { return `, a.start), ...bindRead(value), gen(' }', a.end)],
          [gen(`${quote('on:update:' + name)}: `, a.start), ...named(a, [gen(`(${v}) => `, a.start), ...bindTo(value, v, a.start)], a.start, a.start)],
        ]
      }
    }
    return []
  }

  function refValue(expr: Node, v: string): Code {
    const x = unparen(expr)
    if (x.type === 'Identifier') {
      const b = ctx.binding(x)
      if (b && (!b.role || b.role.type === 'state')) return assignTo(expr, v, expr.start)
    } else if (x.type === 'MemberExpression') return assignTo(expr, v, expr.start)
    return [gen('(', expr.start), ...p.print(expr), gen(`)(${v})`, expr.end)]
  }

  /** a component's children as data: a render function, or what stands there — the rest, and each named slot's */
  function kidsOf(kids: Item[], el: Node): Kids {
    // render prop: a single function child
    if (kids.length === 1 && kids[0].kind === 'expr' && isFunction(unparen(kids[0].expr))) return { render: kids[0].expr, at: kids[0].node }
    const slots = new Map<string, Item[]>()
    const rest: Item[] = []
    for (const it of kids) {
      const slot = it.kind === 'element' || it.kind === 'component' ? slotOf(it.node) : null
      if (slot) {
        if (!slots.has(slot)) slots.set(slot, [])
        slots.get(slot)!.push(it)
      } else rest.push(it)
    }
    return {
      rest: rest.length ? { at: rest[0].node, value: contentValue(rest, el) } : null,
      slots: [...slots].map(([name, its]) => ({ name, at: its[0].node, value: contentValue(its, el) })),
    }
  }

  function emitKids(k: Kids, el: Node): Code[] {
    if ('render' in k) return [[gen('children: ', k.at.start), ...p.print(k.render)]]
    const out: Code[] = []
    if (k.rest) out.push([gen('children: ', k.rest.at.start), ...lazy(emitValue(k.rest.value), el)])
    if (k.slots.length) {
      const s: Code = [gen('slots: { ', el.start)]
      k.slots.forEach((slot, i) => {
        if (i) s.push(gen(', ', el.start))
        s.push(gen(`${keyText(slot.name)}: `, slot.at.start), ...lazy(emitValue(slot.value), el))
      })
      s.push(gen(' }', el.start))
      out.push(s)
    }
    return out
  }

  /** a children getter; in dev it throws when evaluated twice */
  function lazy(code: Code, el: Node): Code {
    if (!ctx.options.dev) return [gen('() => ', el.start), ...code]
    const n = ctx.uid('n')
    return [
      gen(`((${n}) => () => {\n    if (${n}++) throw new Error('children can be inserted once; use a render prop to repeat them')\n    return `, el.start),
      ...code,
      gen('\n  })(0)', el.end),
    ]
  }

  function slotOf(el: Node): string | null {
    const attrs = el.openingElement.attributes as Node[]
    const i = attrs.findIndex((a) => a.type === 'JSXAttribute' && a.name.type === 'JSXIdentifier' && a.name.name === 'slot' && a.value?.type === 'Literal')
    if (i < 0) return null
    const name = String(attrs[i].value.value)
    // strip the attribute: the element is printed without it
    attrs.splice(i, 1)
    return name
  }

  // ---------------------------------------------------------------- values (the IR, stage 3: D349)

  /**
   * What stands in a content position — a component's children, a branch, a row, an insert — as
   * data: made from the source alone (`valueOf`, `contentValue`, `blockValue`, `componentValue`),
   * and turned to text in one place (`emitValue`). The data names no variable and no import:
   * those are the emitter's, made in the order the text is written.
   */
  type Value =
    | { is: 'none'; node: Node }
    | { is: 'text'; node: Node; text: string }
    /** `how`: through `reveal`, as it is (it cannot change, or is a function), or as a getter */
    | { is: 'expr'; node: Node; expr: Node; how: 'reveal' | 'once' | 'thunk' }
    | { is: 'element'; node: Node }
    | { is: 'many'; node: Node; parts: Value[] }
    | ComponentValue
    /** `fold`: the tests are known at build — the chosen branch's content stands there, with no block */
    | { is: 'if' | 'switch'; node: Node; fold?: Value; branches: Branch[] }
    /** `row`: the row is one element — its template is a row's (one effect for its bindings) */
    | { is: 'for'; node: Node; body: Value; row: boolean }
    | { is: 'virtual'; node: Node; body: Value }
    | { is: 'try'; node: Node; body: Value; handler: Value }
  type Branch = { node: Node; test: Node | null; body: Value }
  type Prop = { how: 'true' | 'literal' | 'static' | 'getter' | 'ref' | 'event' | 'bind' | 'spread'; a: Node; name: string; value?: Node; text?: string }
  type Kids = { render: Node; at: Node } | { rest: { at: Node; value: Value } | null; slots: { name: string; at: Node; value: Value }[] }
  type ComponentValue = {
    is: 'component'
    node: Node
    name: Node
    /** a built-in it names (Portal, Dynamic, …) */
    builtin: string | null | undefined
    b: Binding | null
    /** held in a state, a derived or a prop: called through Dynamic */
    held: boolean
    props: Prop[]
    scope: Node | null
    kids: Kids | null
    /** @qatjs/head's <Head>: the blocks in its children are plain values */
    head: boolean
  }

  /** what `its` are, together: nothing, the one, or each in its place */
  function contentValue(its: Item[], at: Node): Value {
    if (!its.length) return { is: 'none', node: at }
    const parts = its.map(valueOf)
    return parts.length === 1 ? parts[0] : { is: 'many', node: at, parts }
  }

  function valueOf(it: Item): Value {
    if (it.kind === 'component') return componentValue(it.node)
    if (it.kind === 'block') return blockValue(it.node)
    if (it.kind === 'element') return { is: 'element', node: it.node }
    if (it.kind === 'text') return { is: 'text', node: it.node, text: it.text }
    const e = unparen(it.expr)
    let how: 'reveal' | 'once' | 'thunk' = 'thunk'
    if (reveals(it.expr)) how = 'reveal'
    // functions are reactive content already; values that cannot change are inserted once
    else if (isFunction(e) || e.type === 'JSXElement' || ctx.staticExpr(it.expr)) how = 'once'
    // (10a (e): a snapshot `const` — a value taken once, `const snap = n * 2` — is inserted once too:
    // its thunk could only ever return that value)
    else if (e.type === 'Identifier' && ctx.optimizing('snapshot') && snapshotConst(ctx.binding(e))) {
      ctx.optimized.add('snapshot')
      how = 'once'
    }
    return { is: 'expr', node: it.node, expr: it.expr, how }
  }

  /** 10b B2: the branch a block's compile-time-constant tests choose (null: none; undefined: not constant) */
  function chosen(branches: Node[], hit: (b: Node) => { v: unknown } | null | 'else'): Node | null | undefined {
    for (const b of branches) {
      const t = hit(b)
      if (t === 'else') return b
      if (!t) return undefined
      if (t.v) return b
    }
    return null
  }

  function blockValue(n: Node): Value {
    const body = (b: Node) => contentValue(items(ctx, b.children), b)
    const branches = (list: Node[]): Branch[] => list.map((b) => ({ node: b, test: b.test ?? null, body: body(b) }))
    // (every test up to the chosen branch known at build — a static() value, a literal const: that
    // branch, inserted once; no branch() and no effect, 10b B2)
    const folded = (fold: Node | null): Value => (fold ? body(fold) : { is: 'none', node: n })
    switch (n.type) {
      case 'QxIf': {
        const fold = chosen(n.branches, (b) => (b.test ? constant(ctx, b.test) : 'else'))
        return fold !== undefined ? { is: 'if', node: n, fold: folded(fold), branches: [] } : { is: 'if', node: n, branches: branches(n.branches) }
      }
      case 'QxSwitch': {
        const d = constant(ctx, n.discriminant)
        const fold = d
          ? chosen(n.cases, (c) => {
              if (!c.test) return 'else'
              const t = constant(ctx, c.test)
              return t && { v: t.v === d.v }
            })
          : undefined
        return fold !== undefined ? { is: 'switch', node: n, fold: folded(fold), branches: [] } : { is: 'switch', node: n, branches: branches(n.cases) }
      }
      case 'QxFor': {
        const rows = items(ctx, n.children)
        if (!(n as any).virtual) return { is: 'for', node: n, body: contentValue(rows, n), row: rows.length === 1 && rows[0].kind === 'element' }
        // (Phase 11a A1: each item is one element, placed and recycled by the virtual: a block or text is not)
        // (a component's row is its own: what it renders is not known here)
        if (rows.length !== 1 || (rows[0].kind !== 'element' && rows[0].kind !== 'component'))
          ctx.error('QX-VIRTUAL-ROW', n, { found: phrase(!rows.length ? 'nothing' : rows.length > 1 ? `${rows.length} parts` : rows[0].kind === 'block' ? 'a block' : 'text') })
        return { is: 'virtual', node: n, body: contentValue(rows, n) }
      }
    }
    return { is: 'try', node: n, body: contentValue(items(ctx, n.children), n), handler: contentValue(items(ctx, n.handler), n) }
  }

  /** the code of a value, from its data alone: the one place content becomes text */
  function emitValue(v: Value): Code {
    const n = v.node
    switch (v.is) {
      case 'none':
        return [gen('null', n.start)]
      case 'text':
        return [gen(quote(v.text), n.start)]
      case 'expr':
        return v.how === 'reveal' ? revealed(v.expr, v.expr.start)! : v.how === 'once' ? p.print(v.expr) : thunk(v.expr, v.expr.start)
      case 'element':
        return element(n)
      case 'component':
        return emitComponent(v)
      case 'many': {
        const codes = v.parts.map(emitValue)
        // A build that resumes (D333): the browser claims the server's nodes in the order it makes its
        // own, and of several pieces of content a string and a value were made last — when the array
        // was flattened, after the elements, components and blocks around them. `<b/> text <C/>`
        // then claimed `<C/>`'s element where the text's marker was. Each is made in its place.
        const inOrder = ctx.options.resume ? ctx.use(ENTRY.dynamic, 'toNodes') : null
        const out: Code = [gen('[', v.parts[0].node.start)]
        codes.forEach((c, i) => {
          const part = v.parts[i]
          if (i) out.push(gen(', ', part.node.start))
          if (inOrder && (part.is === 'text' || part.is === 'expr')) out.push(gen(inOrder + '(', part.node.start), ...c, gen(')', part.node.end))
          else out.push(...c)
        })
        out.push(gen(']', v.parts[v.parts.length - 1].node.end))
        return out
      }
      case 'if': {
        if (v.fold) return emitValue(v.fold)
        if (inHead) {
          const out: Code = [gen('(', n.start)]
          let hasElse = false
          for (const b of v.branches) {
            if (b.test) out.push(...p.print(b.test), gen(' ? ', b.test.end), ...emitValue(b.body), gen(' : ', b.node.end))
            else (hasElse = true), out.push(...emitValue(b.body))
          }
          if (!hasElse) out.push(gen('null', n.end))
          return [...out, gen(')', n.end)]
        }
        const sel: Code = [gen(`${ctx.core('branch')}(() => (`, n.start)]
        let hasElse = false
        v.branches.forEach((b, i) => {
          if (b.test) sel.push(gen('', b.node.start), ...p.print(b.test), gen(` ? ${i} : `, b.test.end))
          else {
            hasElse = true
            sel.push(gen(String(i), b.node.start))
          }
        })
        if (!hasElse) sel.push(gen('-1', n.end))
        sel.push(gen('), ', n.start))
        return [...sel, ...branchArray(v.branches), gen(')', n.end)]
      }
      case 'switch': {
        if (v.fold) return emitValue(v.fold)
        if (inHead) {
          const out: Code = [gen('(() => {\n  switch (', n.start), ...p.print(n.discriminant), gen(') {\n', n.discriminant.end)]
          for (const c of v.branches) out.push(...(c.test ? [gen('    case ', c.node.start), ...p.print(c.test), gen(': ', c.test.end)] : [gen('    default: ', c.node.start)]), gen('return ', c.node.start), ...emitValue(c.body), gen('\n', c.node.end))
          return [...out, gen('  }\n  return null\n})()', n.end)]
        }
        const out: Code = [gen(`${ctx.core('branch')}(() => {\n  switch (`, n.start), ...p.print(n.discriminant), gen(') {\n', n.discriminant.end)]
        v.branches.forEach((c, i) => {
          if (c.test) out.push(gen('    case ', c.node.start), ...p.print(c.test), gen(`: return ${i}\n`, c.test.end))
          else out.push(gen(`    default: return ${i}\n`, c.node.start))
        })
        out.push(gen('  }\n  return -1\n}, ', n.start), ...branchArray(v.branches), gen(')', n.end))
        return out
      }
      case 'for':
        return emitFor(v.node, v.body, v.row)
      case 'virtual':
        return emitVirtual(v.node, v.body)
      case 'try': {
        const tc = ctx.use(ENTRY.boundary, 'tryCatch')
        const params = n.params.map((x: Node) => x.name).join(', ')
        return [gen(`${tc}(() => `, n.start), ...emitValue(v.body), gen(`, (${params}) => `, n.catchStart), ...emitValue(v.handler), gen(')', n.end)]
      }
    }
  }

  function branchArray(branches: Branch[]): Code {
    const out: Code = [gen('[', branches[0]?.node.start ?? 0)]
    branches.forEach((b, i) => {
      if (i) out.push(gen(', ', b.node.start))
      out.push(gen('() => ', b.node.start), ...arrowBody(emitValue(b.body)))
    })
    out.push(gen(']', branches[branches.length - 1]?.node.end ?? 0))
    return out
  }

  function emitFor(n: Node, body: Value, row: boolean): Code {
    const list = ctx.core('list')
    const key = (n as any).key as Node | null
    const param = (n as any).param as string | undefined
    const itemText = param ?? (n.item.type === 'Identifier' ? n.item.name : null)
    const itemCode: Code = itemText ? [gen(itemText, n.item.start)] : p.print(n.item)
    const indexCode: Code = n.index ? [gen(', ', n.index.start), ...p.print(n.index)] : []
    const out: Code = [gen(`${list}(() => `, n.start), ...p.print(n.iterable), gen(', (', n.start), ...itemCode, ...indexCode, gen(') => ', n.start)]
    // (10a (c): a row's `sel === item.id` is a selector's — made once for the list, O(1) per change)
    const selectors = ctx.optimizing('selector') ? rowSelectors(n) : []
    // (a row that is one element: its template is a row's — one effect for its bindings)
    rowNext = row
    try {
      out.push(...arrowBody(emitValue(body)))
    } finally {
      rowNext = false
    }
    if (key && (n as any).keyFn === key) out.push(gen(', ', key.start), ...p.print(key))
    else if (key) {
      const keyExpr = key.value?.type === 'JSXExpressionContainer' ? key.value.expression : key.value
      // inside the key function the item and the index are plain values (list() passes both: key(item, index))
      const bindings = [...patternIds(n.item), ...(n.index ? [n.index] : [])].map((id) => ctx.info.decls.get(id)!).filter(Boolean)
      for (const b of bindings) ctx.plain.add(b)
      const keyCode = p.print(keyExpr)
      for (const b of bindings) ctx.plain.delete(b)
      // (the index only when the key reads it: key={i})
      let readsIndex = false
      if (n.index) walk(keyExpr, (x) => void (x.type === 'Identifier' && ctx.info.refs.get(x) === ctx.info.decls.get(n.index) && (readsIndex = true)))
      const indexParam: Code = readsIndex ? [gen(', ', n.index.start), gen(n.index.name, n.index.start)] : []
      out.push(gen(', (', key.start), ...(n.item.type === 'Identifier' ? [gen(n.item.name, n.item.start)] : [{ text: ctx.src.slice(n.item.start, n.item.end), orig: n.item.start }]), ...indexParam, gen(') => ', key.start), ...keyCode)
    }
    out.push(gen(')', n.end))
    return withSelectors(n, selectors, out)
  }

  /** Phase 11a A1: `{for (const row of v)}` over a virtual — `v.list((row, i) => …)`, the pool's recycler */
  function emitVirtual(n: Node, body: Value): Code {
    const param = (n as any).param as string | undefined
    const itemCode: Code = param ? [gen(param, n.item.start)] : n.item.type === 'Identifier' ? [gen(n.item.name, n.item.start)] : p.print(n.item)
    const indexCode: Code = n.index ? [gen(', ', n.index.start), ...p.print(n.index)] : []
    const selectors = ctx.optimizing('selector') ? rowSelectors(n) : []
    const out: Code = [...p.print(n.iterable), gen('.list((', n.start), ...itemCode, ...indexCode, gen(') => ', n.start), ...arrowBody(emitValue(body)), gen(')', n.end)]
    return withSelectors(n, selectors, out)
  }

  /** (the selectors are made where the list is: once per list, owned by it) */
  function withSelectors(n: Node, selectors: { name: string; source: Node }[], out: Code): Code {
    if (!selectors.length) return out
    return [
      gen('(() => {\n', n.start),
      ...selectors.flatMap((x) => [gen(`  const ${x.name} = ${ctx.core('selector')}(() => `, n.start), ...p.print(x.source), gen(')\n', n.start)]),
      gen('  return ', n.start),
      ...out,
      gen('\n})()', n.end),
    ]
  }

  /**
   * A row's conditions that compare a signal with the row's item (10a (c)): an element's attribute,
   * `class:`/`style:` value, or an `{if}` condition that is exactly `sel === item.id` (either order,
   * `!==` too; the item itself, a part destructured from it, or a member chain of it). Each becomes a
   * call of one selector per signal, made for the list: a change of `sel` touches the two rows whose
   * answer changes, not every row.
   */
  /** in .tsx, a signal's explicit read (`n()`: a state, derived or accessor called with nothing): its binding */
  function tsxRead(x: Node): Binding | null {
    if (x.type !== 'CallExpression' || x.arguments.length || x.optional || x.callee.type !== 'Identifier') return null
    const b = ctx.binding(x.callee)
    return b?.role && ['state', 'derived', 'accessor'].includes(b.role.type) ? b : null
  }

  function rowSelectors(n: Node): { name: string; source: Node }[] {
    const item = new Set(patternIds(n.item).map((id: Node) => ctx.info.decls.get(id)).filter(Boolean))
    const made = new Map<Binding, { name: string; source: Node }>()
    /** the signal side: a state, a derived or a prop, by its name (in .tsx, read: `sel()`) */
    const signal = (x: Node) => {
      const b = ctx.tsx ? tsxRead(x) : x.type === 'Identifier' ? ctx.binding(x) : null
      return b?.role && ['state', 'derived', 'prop', 'accessor'].includes(b.role.type) && !item.has(b) ? b : null
    }
    /** the item side: the item, a part of it, or a plain member chain of one (in .tsx the item may be read: `r().id`) */
    const key = (x: Node): boolean => {
      while (x.type === 'MemberExpression' && !x.computed && !x.optional) x = x.object
      if (ctx.tsx && x.type === 'CallExpression' && !x.arguments.length && !x.optional) x = x.callee
      return x.type === 'Identifier' && item.has(ctx.binding(x)!)
    }
    const test = (e: Node | null | undefined) => {
      const x = e && unparen(e)
      if (x?.type !== 'BinaryExpression' || (x.operator !== '===' && x.operator !== '!==')) return
      const [s, k] = signal(x.left) && key(x.right) ? [x.left, x.right] : signal(x.right) && key(x.left) ? [x.right, x.left] : []
      if (!s) return
      const b = signal(s)!
      const sel = made.get(b) ?? { name: ctx.uid('sel'), source: s }
      made.set(b, sel)
      const not = x.operator === '!=='
      p.replace(x, (pp) => [gen(`${not ? '!' : ''}${sel.name}(`, x.start), ...pp.print(k), gen(')', x.end)])
      ctx.optimized.add('selector')
    }
    const visit = (c: Node) => {
      if (c.type === 'JSXElement') {
        const tag = c.openingElement.name
        if (tag.type === 'JSXIdentifier' && /^[a-z]/.test(tag.name))
          for (const a of c.openingElement.attributes as Node[]) {
            if (a.type !== 'JSXAttribute' || a.value?.type !== 'JSXExpressionContainer') continue
            const ns = a.name.type === 'JSXNamespacedName' ? a.name.namespace.name : null
            const nm = ns ? a.name.name.name : a.name.name
            if ((ns && ns !== 'class' && ns !== 'style') || (!ns && /^(ref|key|on[A-Z])/.test(nm))) continue
            test(a.value.expression)
          }
        c.children.forEach(visit)
      } else if (c.type === 'QxIf') for (const b of c.branches) test(b.test), b.children.forEach(visit)
      else if (c.type === 'QxSwitch') for (const k of c.cases) k.children.forEach(visit)
      else if (c.type === 'QxTry') c.children.forEach(visit), c.handler.forEach(visit)
    }
    n.children.forEach(visit)
    return [...made.values()]
  }

  void components
}
