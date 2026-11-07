// `qatjs explain <file> [component]` (additions §6.1): a component's reactive graph as text — each
// state, derived, load and prop, and what reads it: DOM positions, derived values, effects and
// watches, child components' props. Handlers are listed apart: they read a value when they run,
// they do not re-run when it changes. The compiler computes the graph (meta.graph); nothing runs.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { compile, graphSummary } from '@qatjs/compiler'
import { relativeURL } from './paths.js'

const LABEL = /** @type {Record<string, string>} */ ({ text: 'text in', attribute: 'attribute', block: 'block', derived: 'derived', load: 'load', effect: 'effect', watch: 'watch', prop: 'prop of', handler: 'handler', setup: 'read once at setup' })

/**
 * @param {string} file
 * @param {{ component?: string | null, root?: string }} [options]
 * @returns {import('@qatjs/compiler').ComponentGraph[]}
 */
export function explainFile(file, { component = null, root = process.cwd() } = {}) {
  const r = compile(readFileSync(resolve(root, file), 'utf8'), { filename: relativeURL(root, resolve(root, file)), graph: true })
  const errors = r.diagnostics.filter((d) => d.severity === 'error')
  if (errors.length) throw new Error(`qatjs explain: ${file} does not compile:\n${errors.map((d) => `  ${d.line}:${d.col} ${d.code} ${d.message}`).join('\n')}`)
  const graph = r.meta.graph ?? []
  if (component && !graph.some((g) => g.name === component)) throw new Error(`qatjs explain: no component ${component} in ${file} (${graph.map((g) => g.name).join(', ') || 'none'})`)
  return component ? graph.filter((g) => g.name === component) : graph
}

/** the text `qatjs explain` prints */
export function formatExplain(/** @type {import('@qatjs/compiler').ComponentGraph[]} */ graph, /** @type {string} */ file) {
  const lines = []
  for (const c of graph) {
    lines.push(`${c.name}  ${file}:${c.line}`)
    if (!c.reactive.length) lines.push('  (nothing reactive: it renders once)')
    for (const r of c.reactive) {
      const s = graphSummary(r)
      const counts = [s.nodes && `${s.nodes} node${s.nodes > 1 ? 's' : ''}`, s.derived && `${s.derived} derived`, s.components && `${s.components} component${s.components > 1 ? 's' : ''}`, s.effects && `${s.effects} effect${s.effects > 1 ? 's' : ''}`].filter(Boolean).join(' · ')
      lines.push(`  ${r.kind} ${r.name}  ${r.line}:${r.col}${counts ? '  — ' + counts : ''}`)
      const reactive = r.readers.filter((x) => x.kind !== 'handler' && x.kind !== 'setup')
      const later = r.readers.filter((x) => x.kind === 'handler')
      const once = r.readers.filter((x) => x.kind === 'setup')
      for (const x of reactive) lines.push(`    → ${LABEL[x.kind]}${x.target ? ' ' + x.target : ''}${x.name ? ' ' + x.name : ''}  ${x.line}:${x.col}`)
      for (const x of later) lines.push(`    · ${x.name ?? 'handler'}${x.target ? ' on ' + x.target : ''} (read when it runs)  ${x.line}:${x.col}`)
      for (const x of once) lines.push(`    · read once at setup  ${x.line}:${x.col}`)
      if (!r.readers.length) lines.push('    (nothing reads it)')
    }
    lines.push('')
  }
  return lines.join('\n')
}
