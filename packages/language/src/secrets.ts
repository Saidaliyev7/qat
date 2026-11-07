/**
 * The hover over a secret (Phase 13.1, D318): a `Secret<T>` reference shows where it came from —
 * `token → build() → payload` — from the compiler's provenance over the app's modules (the
 * document's own text as the editor has it).
 */
import { readFileSync, readdirSync } from 'node:fs'
import { join, relative } from 'node:path'
import { secretFlows, usesSecrets } from '@qatjs/compiler'
import { card } from './cards'

const DOCS = 'https://github.com/Saidaliyev7/qat/blob/main/docs/secrets.md'
let last: { key: string; flows: ReturnType<typeof secretFlows> } | null = null

/** the app's modules under src/ */
function sources(dir: string): Record<string, string> {
  const out: Record<string, string> = {}
  const walk = (d: string) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      if (e.name === 'node_modules' || e.name.startsWith('.')) continue
      const p = join(d, e.name)
      if (e.isDirectory()) walk(p)
      else if (/\.(qx|tsx?|jsx?|mjs)$/.test(e.name) && !e.name.endsWith('.d.ts')) out[relative(dir, p).split('\\').join('/')] = readFileSync(p, 'utf8')
    }
  }
  try {
    walk(join(dir, 'src'))
  } catch {
    // (no src/)
  }
  return out
}

/** the hover card for a secret at `at` in `file` (its text `text`), or null */
export function secretHover(dir: string, file: string, text: string, at: number): string | null {
  const rel = relative(dir, file).split('\\').join('/')
  const all = { ...sources(dir), [rel]: text }
  if (!usesSecrets(all)) return null
  const key = rel + '\0' + text.length + '\0' + text
  if (last?.key !== key) last = { key, flows: secretFlows(all) }
  const f = last.flows.find((x) => x.file === rel && at >= x.start && at <= x.end)
  return f ? card({ name: f.name, kind: '🔒 secret', table: { head: ['From', 'Path'], rows: [['secret(…)', f.path.join(' → ')]] }, links: [['Docs', DOCS]] }) : null
}
