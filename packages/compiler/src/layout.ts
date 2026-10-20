/**
 * The `.qx` structure of a file for tools that rewrite its text (`@qat/prettier-plugin`): where the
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
  /** top-level `<style>` elements */
  styles: StyleBlock[]
  /**
   * results made of several roots (`return <h1 /> <p />`) or of a block (`return ({if (x)}…{/if})`):
   * the whole range, and the whitespace between adjacent roots
   */
  roots: { start: number; end: number; gaps: { start: number; end: number }[] }[]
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
    walk(parsed.program, (n) => {
      if (n.type === 'SequenceExpression' && n.expressions.every((e: Node) => e.type === 'JSXElement' || isRootBlock(e))) {
        const gaps = []
        for (let k = 1; k < n.expressions.length; k++) gaps.push({ start: n.expressions[k - 1].end, end: n.expressions[k].start })
        for (const e of n.expressions) inSequence.add(e)
        roots.push({ start: n.start, end: n.end, gaps })
      } else if (isRootBlock(n) && !inSequence.has(n)) roots.push({ start: n.start, end: n.end, gaps: [] })
      else if ((n.type === 'TemplateLiteral' || (n.type === 'Literal' && typeof n.value === 'string')) && source.slice(n.start, n.end).includes('\n'))
        literals.push({ start: n.start, end: n.end })
    })
  }
  return {
    code: scanned.code,
    blocks,
    modifiers: [...scanned.modifiers.values()].sort((a, b) => a.nameStart - b.nameStart),
    styles: scanned.styles,
    roots,
    literals,
    diagnostics,
  }
}
