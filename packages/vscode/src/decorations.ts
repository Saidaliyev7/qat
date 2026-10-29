/**
 * The editor's concept colours (9b B6, D249): what a `.qx` file's macros declare, coloured as the
 * docs' code blocks colour them — `state`, `derived`, `load`, `effect` and errors (design/code.js's
 * palette, weight 500, light and dark) — the macro calls and every read of the names they declare;
 * and the gutter marks: an island's page, an invariant, an invariant the explorer cannot drive
 * (QX-INVARIANT-UNMODELED, 9c B6). Pure: offsets in, ranges out.
 */
export type Category = 'state' | 'derived' | 'load' | 'effect' | 'error' | 'island' | 'invariant' | 'unmodeled'

export const CATEGORIES: { id: Category; light: string; dark: string; gutter?: boolean }[] = [
  { id: 'state', light: '#0A66C2', dark: '#4C9BFF' },
  { id: 'derived', light: '#7A3EE6', dark: '#B49CFF' },
  { id: 'load', light: '#B86A00', dark: '#FFB84D' },
  { id: 'effect', light: '#148A5C', dark: '#5CE6A8' },
  { id: 'error', light: '#C8373F', dark: '#FF7A7A' },
  { id: 'island', light: '#0A66C2', dark: '#4C9BFF', gutter: true },
  { id: 'invariant', light: '#7A3EE6', dark: '#B49CFF', gutter: true },
  { id: 'unmodeled', light: '#B86A00', dark: '#FFB84D', gutter: true },
]

const CALLS: Record<string, Category> = { state: 'state', shallow: 'state', signal: 'state', derived: 'derived', computed: 'derived', load: 'load', effect: 'effect', watch: 'effect', mount: 'effect', unmount: 'effect' }

/** `text` with its strings, comments and template-literal text blanked out (same length: offsets hold) */
function code(text: string) {
  return text.replace(/\/\/[^\n]*|\/\*[\s\S]*?\*\/|'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"|`(?:[^`\\]|\\.)*`/g, (m) => m.replace(/[^\n]/g, ' '))
}

/**
 * each category's ranges in `text`, as [start, end] offsets; `island`: the file is an island's page;
 * `unmodeled`: the offsets of QX-INVARIANT-UNMODELED diagnostics (their rule gets that mark instead)
 */
export function decorate(text: string, island = false, unmodeled: number[] = []): Record<Category, [number, number][]> {
  const out = Object.fromEntries(CATEGORIES.map((c) => [c.id, [] as [number, number][]])) as Record<Category, [number, number][]>
  const src = code(text)
  const names = new Map<string, Category>()
  for (const m of src.matchAll(/\b(?:let|const)\s+([A-Za-z_$][\w$]*)\s*(?::[^=]+)?=\s*(state|shallow|signal|derived|computed|load)\s*[<(]/g)) names.set(m[1], CALLS[m[2]])
  // ({catch (err)}: the error a block caught)
  for (const m of src.matchAll(/\{catch\s*\(\s*([A-Za-z_$][\w$]*)/g)) names.set(m[1], 'error')
  for (const m of src.matchAll(/[A-Za-z_$][\w$]*/g)) {
    const w = m[0]
    const at = m.index!
    if (src[at - 1] === '.' ) continue
    const call = CALLS[w] && /^\s*[<(]/.test(src.slice(at + w.length, at + w.length + 3))
    const cat = call ? CALLS[w] : names.get(w)
    if (cat) out[cat].push([at, at + w.length])
  }
  // (an invariant whose condition holds an unmodeled diagnostic: its statement, up to the next one)
  const rules = [...src.matchAll(/\binvariant\s*\(/g)].map((m) => m.index!)
  rules.forEach((at, i) => {
    const end = rules[i + 1] ?? text.length
    out[unmodeled.some((u) => u >= at && u < end) ? 'unmodeled' : 'invariant'].push([at, at + 9])
  })
  if (island) out.island.push([0, 0])
  return out
}
