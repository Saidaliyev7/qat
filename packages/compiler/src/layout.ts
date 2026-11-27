/**
 * The `.qx` structure of a file for tools that rewrite its text (`@qatjs/prettier-plugin`): where the
 * syntax that is not TSX sits (block tags, `|modifiers`, `<style>`), which expressions are adjacent
 * roots or a block as a result, and which literals span lines. Nothing here compiles anything.
 */
import { type Node, parse, walk } from './ast'
import type { Diagnostic } from './diagnostics'
import { type BlockTag, type Modifier, type ScanResult, type StyleBlock, scan } from './scan'
import { isTsx } from './tsx'

export type { BlockTag, Modifier, StyleBlock }

export interface QxLayout {
  /** the scanner's output: valid TSX with the source's offsets (see scan.ts) */
  code: string
  /** block tags in source order (a block that is a result starts at its own `{`, as in the source) */
  blocks: BlockTag[]
  /** event modifiers (`on:click|prevent`), in source order */
  modifiers: Modifier[]
  /**
   * every name of the event layer the scanner wrote as TSX (9b B3), in source order: an attribute's
   * name with its modifiers (`on:click|prevent`, `on:*`, `on:swipe:left|once`), or an event as a
   * signal in JS (`on:scroll|throttle:100`, `js`); `end` is the end of the name and modifiers
   */
  events: { start: number; end: number; js: boolean }[]
  /** top-level `<style>` elements */
  styles: StyleBlock[]
  /**
   * results made of several roots (`return <h1 /> <p />`) or of a block (`return ({if (x)}…{/if})`):
   * the whole range, the whitespace between adjacent roots, and (`exprs`) the roots that are an
   * expression in braces — in `code` its braces are parentheses
   */
  roots: { start: number; end: number; gaps: { start: number; end: number }[]; exprs?: { start: number; end: number }[] }[]
  /** string and template literals that span lines: their text must not be re-indented */
  literals: { start: number; end: number }[]
  /** syntax errors (scanner and parser); the other fields are partial when there are any */
  diagnostics: Diagnostic[]
}

/** the layout of a `.qx` file (or of plain TSX, when `filename` ends in `.tsx`/`.jsx`) */
export function layout(source: string, filename = 'input.qx'): QxLayout {
  const tsx = isTsx(filename)
  const scanned: ScanResult = tsx
    ? { code: source, blocks: new Map(), styles: [], modifiers: new Map(), diagnostics: [], rootBlocks: new Set() }
    : scan(source, filename)
  const parsed = parse(source, scanned, filename)
  const diagnostics = [...scanned.diagnostics, ...parsed.diagnostics].filter((d) => d.severity === 'error')
  const blocks = [...scanned.blocks.values()].map((t) =>
    // scan.ts writes a synthetic `<>` over a result block's first two characters
    scanned.rootBlocks.has(t.start - 2) ? { ...t, start: t.start - 2 } : t,
  )
  blocks.sort((a, b) => a.start - b.start)
  const roots: QxLayout['roots'] = []
  const literals: QxLayout['literals'] = []
  if (!parsed.diagnostics.length) {
    const inSequence = new Set<Node>()
    const isRootBlock = (e: Node) => e.type === 'JSXFragment' && scanned.rootBlocks.has(e.start)
    // (an expression among the roots, `<h1/> {count}`: the scanner wrote its braces as parentheses.
    // Without it here the roots were, to the formatter, JavaScript's comma expression — and were
    // written back as one, whose value is its last part: D351)
    const isRootExpr = (e: Node) => e.type === 'ParenthesizedExpression' && !!scanned.rootExprs?.has(e.start)
    walk(parsed.program, (n) => {
      if (n.type === 'SequenceExpression' && n.expressions.every((e: Node) => e.type === 'JSXElement' || isRootBlock(e) || isRootExpr(e))) {
        const gaps = []
        for (let k = 1; k < n.expressions.length; k++) gaps.push({ start: n.expressions[k - 1].end, end: n.expressions[k].start })
        for (const e of n.expressions) inSequence.add(e)
        roots.push({ start: n.start, end: n.end, gaps, exprs: n.expressions.filter(isRootExpr).map((e: Node) => ({ start: e.start, end: e.end })) })
      } else if (isRootBlock(n) && !inSequence.has(n)) roots.push({ start: n.start, end: n.end, gaps: [] })
      else if ((n.type === 'TemplateLiteral' || (n.type === 'Literal' && typeof n.value === 'string')) && source.slice(n.start, n.end).includes('\n'))
        literals.push({ start: n.start, end: n.end })
    })
  }
  return {
    code: scanned.code,
    blocks,
    modifiers: [...scanned.modifiers.values()].sort((a, b) => a.nameStart - b.nameStart),
    events: eventSpans(scanned),
    styles: scanned.styles,
    roots,
    literals,
    diagnostics,
  }
}

/** the event layer's names in `scanned` (QxLayout.events): a name with modifiers is one span */
function eventSpans(scanned: ScanResult): QxLayout['events'] {
  const at = new Map<number, { start: number; end: number; js: boolean }>()
  const add = (start: number, end: number, js: boolean) => at.set(start, { start, end: Math.max(end, at.get(start)?.end ?? end), js })
  for (const [start, name] of scanned.eventNames ?? []) add(start, start + name.length, false)
  for (const m of scanned.modifiers.values()) add(m.nameStart, m.modsStart + 1 + m.mods.join('|').length, false)
  for (const e of scanned.eventSignals?.values() ?? []) add(e.start, e.end, true)
  return [...at.values()].sort((a, b) => a.start - b.start)
}
