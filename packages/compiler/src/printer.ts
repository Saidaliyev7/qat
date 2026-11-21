/**
 * Edit-based printer. A node prints as its original source text, except that descendants with a
 * replacement are substituted. Untouched code is therefore byte-identical to the input, and every
 * output character knows where it came from, which gives the source map.
 */
import { type Node, childNodes, walk } from './ast'

/** a piece of output: copied source (`orig` = offset of its first char) or generated text (`at` = anchor offset) */
export type Piece = { text: string; orig: number } | { text: string; at: number }
export type Code = Piece[]
export type Replacement = (p: Printer) => Code

export const gen = (text: string, at: number): Piece => ({ text, at })

export class Printer {
  private replacements = new Map<Node, Replacement>()
  private dirty = new Set<Node>()
  private parent = new Map<Node, Node | null>()

  constructor(
    readonly src: string,
    readonly root: Node,
  ) {
    walk(root, (n, p) => void this.parent.set(n, p))
  }

  /** register a node created after construction (e.g. block heads) with its parent */
  adopt(n: Node, parent: Node) {
    walk(n, (x, p) => void this.parent.set(x, p ?? parent))
  }

  parentOf(n: Node): Node | null {
    return this.parent.get(n) ?? null
  }

  replace(n: Node, r: Replacement | string) {
    this.replacements.set(n, typeof r === 'string' ? () => [gen(r, n.start)] : r)
    for (let x: Node | null | undefined = this.parent.get(n); x && !this.dirty.has(x); x = this.parent.get(x)) this.dirty.add(x)
  }

  hasReplacement(n: Node) {
    return this.replacements.has(n)
  }

  /**
   * put code around a node, whatever it prints as — its source, or a replacement another pass gave
   * it before or gives it after. (A replacement that printed its own node to wrap it ran itself
   * again without end; and one given to the same node later took the wrapping away, D350.)
   */
  wrap(n: Node, w: (inner: Code) => Code) {
    this.wrappers.set(n, w)
    for (let x: Node | null | undefined = this.parent.get(n); x && !this.dirty.has(x); x = this.parent.get(x)) this.dirty.add(x)
  }
  private wrappers = new Map<Node, (inner: Code) => Code>()

  /** print a node */
  print(n: Node): Code {
    const r = this.replacements.get(n)
    const inner = r ? r(this) : this.slice(n.start, n.end, n)
    const w = this.wrappers.get(n)
    return w ? w(inner) : inner
  }

  /** print the source range [start, end), substituting edited descendants of `within` */
  slice(start: number, end: number, within?: Node): Code {
    if (!within || !this.dirty.has(within)) return start < end ? [{ text: this.src.slice(start, end), orig: start }] : []
    const out: Code = []
    let at = start
    for (const c of childNodes(within)) {
      if (c.end <= start || c.start >= end) continue
      if (!this.replacements.has(c) && !this.wrappers.has(c) && !this.dirty.has(c)) continue
      if (c.start > at) out.push({ text: this.src.slice(at, c.start), orig: at })
      out.push(...this.print(c))
      at = Math.max(at, c.end)
    }
    if (at < end) out.push({ text: this.src.slice(at, end), orig: at })
    return out
  }
}

export const text = (code: Code) => code.map((p) => p.text).join('')

// ------------------------------------------------------------------ source maps

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
function vlq(n: number): string {
  let v = n < 0 ? (-n << 1) | 1 : n << 1
  let s = ''
  do {
    let d = v & 31
    v >>>= 5
    if (v) d |= 32
    s += B64[d]
  } while (v)
  return s
}

export interface SourceMap {
  version: 3
  file: string
  sources: string[]
  sourcesContent: string[]
  names: string[]
  mappings: string
}

/** Build a v3 source map: a segment at the start of each piece and of each line inside it. */
export function sourceMap(code: Code, src: string, file: string, out: string): SourceMap {
  const lineStarts = [0]
  for (let k = 0; k < src.length; k++) if (src.charCodeAt(k) === 10) lineStarts.push(k + 1)
  const pos = (off: number): [number, number] => {
    let lo = 0
    let hi = lineStarts.length - 1
    while (lo < hi) {
      const m = (lo + hi + 1) >> 1
      if (lineStarts[m] <= off) lo = m
      else hi = m - 1
    }
    return [lo, off - lineStarts[lo]]
  }
  const lines: string[] = []
  let seg: string[] = []
  let col = 0
  let prevCol = 0
  let pLine = 0
  let pCol = 0
  const add = (origOff: number) => {
    const [l, c] = pos(origOff)
    seg.push(vlq(col - prevCol) + 'A' + vlq(l - pLine) + vlq(c - pCol))
    prevCol = col
    pLine = l
    pCol = c
  }
  for (const p of code) {
    const base = 'orig' in p ? p.orig : p.at
    let k = 0
    add(base)
    for (;;) {
      const nl = p.text.indexOf('\n', k)
      if (nl < 0) {
        col += p.text.length - k
        break
      }
      lines.push(seg.join(','))
      seg = []
      col = 0
      prevCol = 0
      k = nl + 1
      if (k < p.text.length) add('orig' in p ? base + k : base)
    }
  }
  lines.push(seg.join(','))
  return { version: 3, file: out, sources: [file], sourcesContent: [src], names: [], mappings: lines.join(';') }
}
