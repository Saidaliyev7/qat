/**
 * Parsing and AST utilities. The scanner's output is valid TSX (same offsets as the source); block
 * placeholders in JSX children are turned into structured `Qx*` nodes here, with their heads parsed
 * separately at their original offsets.
 */
import { type ParserOptions, parseSync, rawTransferSupported } from 'oxc-parser'

// oxc's raw transfer: the AST is read from the parser's memory instead of a JSON string (about
// twice as fast to deserialize); not in the browser build (WASM), not in Electron
/** oxc's options with its experimental ones (not in its types yet) */
export type OxcOptions = ParserOptions & { experimentalRawTransfer?: boolean }
export let RAW = (() => {
  try {
    // (not in Electron — VS Code's language server and tsserver: its V8 refuses the buffer)
    // (QAT_OXC_RAW=0 turns it off: the parse through JSON, the same AST)
    return !(globalThis as any).process?.versions?.electron && (globalThis as any).process?.env?.QAT_OXC_RAW !== '0' && rawTransferSupported()
  } catch {
    return false
  }
})()

/**
 * oxc's `parseSync`, with raw transfer while it works: the buffer it reserves can be refused (a
 * Windows machine's commit limit, several parser threads at once), and then this process parses
 * through JSON from there on — slower, the same AST.
 */
export function oxcParse(file: string, code: string, options: OxcOptions): ReturnType<typeof parseSync> {
  if (options.experimentalRawTransfer)
    try {
      return parseSync(file, code, options)
    } catch (e) {
      if (!(e instanceof RangeError)) throw e
      RAW = false
    }
  return parseSync(file, code, { ...options, experimentalRawTransfer: false } as OxcOptions)
}
import type { Diagnostic } from './diagnostics'
import { diag } from './diagnostics'
import type { BlockTag, ScanResult } from './scan'

export type Node = { type: string; start: number; end: number; [k: string]: any }

const SKIP = new Set(['type', 'start', 'end', 'range', 'loc', 'parent'])

// While a compile's tree is settled (parsed, control flow lowered: nothing replaces a node after
// that), each node's child list is computed once and reused by every later walk; a compile walks
// its program a dozen times.
// (kept on the node itself, under a symbol — no `for…in` sees it — where a WeakMap's lookup was a
// tenth of a compile)
const KIDS = Symbol()
let settled = false
// A settled tree is also laid out flat, in the order a depth-first walk visits it: each node, its
// parent, and where its subtree ends. A walk over it is then a loop — no recursion, no child list
// — and skipping a subtree is a jump. (A walk was a quarter of a compile: the dozen passes each
// recursed through the whole program.) A node's place in the layout is kept on it, under a symbol.
const AT = Symbol()
let flat: Node[] = []
let flatParent: (Node | null)[] = []
let flatEnd: number[] = []
/** the tree under `root` is final from here on; `unsettle()` when the compile is done */
export const settle = (root?: Node) => {
  settled = true
  flat = []
  flatParent = []
  flatEnd = []
  if (root) layout(root, null)
}
function layout(n: Node, parent: Node | null) {
  const at = flat.length
  ;(n as any)[AT] = at
  flat.push(n)
  flatParent.push(parent)
  flatEnd.push(0)
  const kids = childNodes(n)
  for (let i = 0; i < kids.length; i++) layout(kids[i], n)
  flatEnd[at] = flat.length
}
export const unsettle = () => {
  settled = false
  flat = flatParent = flatEnd = [] as any
}

/**
 * child nodes of `n`, in source order. The fields of a node type come in a fixed order, and that
 * order is almost always source order, so the list is sorted only when it is not (the walk is the
 * compiler's hottest path: 40% of a component's compile before this).
 */
export function childNodes(n: Node): Node[] {
  if (settled) {
    const hit = (n as any)[KIDS]
    if (hit) return hit
  }
  const out: Node[] = []
  let ordered = true
  let last = -1
  for (const k in n) {
    if (SKIP.has(k)) continue
    const v = n[k]
    if (!v || typeof v !== 'object') continue
    if (Array.isArray(v)) {
      for (const x of v)
        if (x && typeof x.type === 'string') {
          if (x.start < last) ordered = false
          last = x.start
          out.push(x)
        }
    } else if (typeof v.type === 'string') {
      if (v.start < last) ordered = false
      last = v.start
      out.push(v)
    }
  }
  if (!ordered) out.sort((a, b) => a.start - b.start || a.end - b.end)
  if (settled) (n as any)[KIDS] = out
  return out
}

/** depth-first walk; return false from `enter` to skip a subtree */
export function walk(n: Node, enter: (n: Node, parent: Node | null) => boolean | void, parent: Node | null = null) {
  if (enter(n, parent) === false) return
  // (a node of the settled tree: its subtree is a range of the flat layout)
  const at: number | undefined = settled ? (n as any)[AT] : undefined
  if (at !== undefined && flat[at] === n) {
    // (the layout is read through locals: a nested compile — none today — could not swap it mid-walk)
    const nodes = flat
    const up = flatParent
    const ends = flatEnd
    const end = ends[at]
    for (let i = at + 1; i < end; ) i = enter(nodes[i], up[i]) === false ? ends[i] : i + 1
    return
  }
  const kids = childNodes(n)
  for (let i = 0; i < kids.length; i++) walk(kids[i], enter, n)
}

export function parents(root: Node): Map<Node, Node | null> {
  const m = new Map<Node, Node | null>()
  walk(root, (n, p) => void m.set(n, p))
  return m
}

/** Qx block nodes (children-level structures) */
export interface QxBranch extends Node {
  type: 'QxBranch'
  /** if/elseif test, case value; null for else/default */
  test: Node | null
  children: Node[]
}
export interface QxIf extends Node {
  type: 'QxIf'
  branches: QxBranch[]
}
export interface QxSwitch extends Node {
  type: 'QxSwitch'
  discriminant: Node
  cases: QxBranch[]
}
export interface QxFor extends Node {
  type: 'QxFor'
  /** the declared item pattern (Identifier / ObjectPattern / ArrayPattern) */
  item: Node
  /** `entries()` index binding, if any */
  index: Node | null
  iterable: Node
  children: Node[]
}
export interface QxTry extends Node {
  type: 'QxTry'
  children: Node[]
  /** catch params: [err?, retry?] */
  params: Node[]
  handler: Node[]
  /** offset of the {catch} tag (for diagnostics) */
  catchStart: number
}

export interface Parsed {
  program: Node
  diagnostics: Diagnostic[]
  comments: { type: string; value: string; start: number; end: number }[]
}

/** parse `code` (the scanner output); restructure block placeholders */
export function parse(src: string, scanned: ScanResult, file: string): Parsed {
  const diagnostics: Diagnostic[] = []
  const r = oxcParse(file.replace(/\.qx$/, '.tsx').replace(/\.qx\.(ts|js)$/, '.$1'), scanned.code, {
    lang: /\.qx\.js$|\.js$/.test(file) ? 'jsx' : 'tsx',
    preserveParens: true,
    experimentalRawTransfer: RAW,
  } as OxcOptions)
  for (const e of r.errors as any[]) {
    const label = e.labels?.[0]
    const start = label ? label.start : 0
    diagnostics.push(diag('QX-PARSE', src, file, start, label ? label.end : start, { message: e.message }))
  }
  const program = r.program as unknown as Node
  if (!r.errors.length) restructure(program, src, scanned, file, diagnostics)
  return { program, diagnostics, comments: r.comments as any }
}

/** parse `text` (a slice of `src` at `offset`) as an expression wrapped by `pre`/`post`, keeping offsets */
function parseAt(src: string, offset: number, pre: string, text: string, post: string, file: string, diagnostics: Diagnostic[]): Node | null {
  const padding = offset - pre.length
  if (padding < 0) return null
  const code = ' '.repeat(padding) + pre + text + post
  const r = parseSync('head.tsx', code, { lang: 'tsx', preserveParens: true })
  if (r.errors.length) {
    const e = r.errors[0] as any
    const at = e.labels?.[0]?.start ?? offset
    diagnostics.push(diag('QX-PARSE', src, file, Math.min(Math.max(at, offset), offset + text.length), offset + text.length, { message: e.message }))
    return null
  }
  return r.program.body[0] as unknown as Node
}

function restructure(program: Node, src: string, scanned: ScanResult, file: string, diagnostics: Diagnostic[]) {
  const tagAt = (n: Node): BlockTag | undefined =>
    n.type !== 'JSXExpressionContainer'
      ? undefined
      : n.expression?.type === 'Literal' && n.expression.value === 0
        ? scanned.blocks.get(n.start)
        : // (a root block's closing tag is an empty container: scan.ts rootBlock)
          n.expression?.type === 'JSXEmptyExpression' && scanned.blocks.get(n.start)?.kind.startsWith('/')
          ? scanned.blocks.get(n.start)
          : undefined

  const expr = (tag: BlockTag): Node | null => {
    const stmt = parseAt(src, tag.headStart, '(', src.slice(tag.headStart, tag.headEnd), ')', file, diagnostics)
    if (!stmt) return null
    let e = stmt.expression as Node
    if (e?.type === 'ParenthesizedExpression') e = e.expression
    return e
  }

  /**
   * Turn a flat children list into a nested one with Qx nodes. Cursor protocol: `block()` is called
   * with `k` on an item and returns with `k` on the last item it consumed (an opening tag's closer);
   * the caller then does `k++`. `until()` stops with `k` on the closer it found (not consumed).
   */
  const build = (list: Node[]): Node[] => {
    const out: Node[] = []
    let k = 0
    const until = (closers: string[]): [Node[], BlockTag | null] => {
      const items: Node[] = []
      while (k < list.length) {
        const c = list[k]
        const t = tagAt(c)
        if (t && closers.includes(t.kind)) return [items, t]
        items.push(...block(c, t))
        k++
      }
      return [items, null]
    }
    const block = (c: Node, t: BlockTag | undefined): Node[] => {
      if (!t) {
        visitJSX(c)
        return [c]
      }
      k++
      if (t.kind === 'if') {
        const node: QxIf = { type: 'QxIf', start: t.start, end: t.end, branches: [] }
        let test = expr(t)
        let tagStart = t.start
        for (;;) {
          const [items, closer] = until(['elseif', 'else', '/if'])
          node.branches.push({ type: 'QxBranch', start: tagStart, end: closer ? closer.start : list[list.length - 1]?.end ?? t.end, test, children: items })
          if (!closer) break
          node.end = closer.end
          if (closer.kind === '/if') break
          k++
          tagStart = closer.start
          test = closer.kind === 'elseif' ? expr(closer) : null
        }
        return [node]
      }
      if (t.kind === 'switch') {
        const disc = expr(t)
        const node: QxSwitch = { type: 'QxSwitch', start: t.start, end: t.end, discriminant: disc!, cases: [] }
        // content before the first case is ignored if it is whitespace-only text
        const [before, first] = until(['case', 'default', '/switch'])
        void before
        let closer = first
        while (closer && closer.kind !== '/switch') {
          k++
          const test = closer.kind === 'case' ? expr(closer) : null
          const caseStart = closer.start
          const [items, next] = until(['case', 'default', '/switch'])
          node.cases.push({ type: 'QxBranch', start: caseStart, end: next ? next.start : node.end, test, children: items })
          closer = next
        }
        if (closer) node.end = closer.end
        return disc ? [node] : []
      }
      if (t.kind === 'for') {
        const head = src.slice(t.headStart, t.headEnd)
        const stmt = parseAt(src, t.headStart, 'for (', head, ') ;', file, diagnostics)
        const [items, closer] = until(['/for'])
        const node: QxFor = { type: 'QxFor', start: t.start, end: closer ? closer.end : t.end, item: null!, index: null, iterable: null!, children: items }
        if (!stmt) return []
        if (stmt.type !== 'ForOfStatement' || stmt.left.type !== 'VariableDeclaration' || stmt.left.declarations.length !== 1) {
          diagnostics.push(diag('QX-FOR-HEAD', src, file, t.start, t.end))
          return []
        }
        let pattern = stmt.left.declarations[0].id as Node
        let iterable = stmt.right as Node
        if (iterable.type === 'CallExpression' && iterable.callee.type === 'Identifier' && iterable.callee.name === 'entries') {
          if (pattern.type !== 'ArrayPattern' || pattern.elements.length !== 2 || iterable.arguments.length !== 1) {
            diagnostics.push(diag('QX-FOR-HEAD', src, file, t.start, t.end))
            return []
          }
          node.index = pattern.elements[0]
          pattern = pattern.elements[1]
          iterable = iterable.arguments[0]
        }
        // (D358) a number or a record written there is no list: the page said the engine's own
        // sentence of the runtime's own names, "(each || []) is not iterable", or drew nothing
        if ((iterable.type === 'Literal' && typeof iterable.value !== 'string') || iterable.type === 'ObjectExpression')
          diagnostics.push(diag('QX-FOR-NOT-LIST', src, file, iterable.start, iterable.end, { what: src.slice(iterable.start, iterable.end) }))
        node.item = pattern
        node.iterable = iterable
        return [node]
      }
      if (t.kind === 'try') {
        const [body, catchTag] = until(['catch', '/try'])
        const node: QxTry = { type: 'QxTry', start: t.start, end: t.end, children: body, params: [], handler: [], catchStart: catchTag?.start ?? t.start }
        let closer = catchTag
        if (catchTag && catchTag.kind === 'catch') {
          if (catchTag.headEnd > catchTag.headStart) {
            const arrow = parseAt(src, catchTag.headStart, '(', src.slice(catchTag.headStart, catchTag.headEnd), ') => 0', file, diagnostics)
            const fn = arrow?.expression
            if (fn?.type === 'ArrowFunctionExpression') node.params = fn.params
          }
          k++
          const [handler, end] = until(['/try'])
          node.handler = handler
          closer = end
        }
        if (closer) node.end = closer.end
        return [node]
      }
      return [] // stray tags were reported by the scanner
    }
    while (k < list.length) {
      out.push(...block(list[k], tagAt(list[k])))
      k++
    }
    return out
  }

  const visitJSX = (n: Node) => {
    walk(n, (x) => {
      if ((x.type === 'JSXElement' || x.type === 'JSXFragment') && x.children) {
        x.children = build(x.children)
        // children are already visited by build(); visit the opening element's attributes only
        if (x.openingElement) for (const a of x.openingElement.attributes) visitJSX(a)
        return false
      }
    })
  }
  visitJSX(program)
}
