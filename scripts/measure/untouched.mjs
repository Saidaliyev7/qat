// Phase 10a's do-not-touch gate over the repository: every component module of examples/* and of
// the scale app, compiled as `qatjs compress` compiles it, hashed. Snapshot with the compiler before an
// optimization; compare after it: a module whose output changed must be one where the compiler says
// it used that optimization (`meta.optimized`) — anything else is a change outside the corpus.
//
//   node scripts/measure/untouched.mjs snapshot <file.json>
//   node scripts/measure/untouched.mjs compare <file.json> <optimization>
import { createHash } from 'node:crypto'
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { compile } from '../../packages/compiler/dist/index.js'

const repo = join(import.meta.dirname, '../..')
const ROOTS = [...readdirSync(join(repo, 'examples')).map((d) => join(repo, 'examples', d)), join(repo, 'benchmarks/scale/app'), join(repo, 'packages/ui/components')]

function modules() {
  /** @type {string[]} */ const out = []
  const walk = (/** @type {string} */ d) => {
    for (const e of readdirSync(d)) {
      if (/^(node_modules|dist|test-results|\.out|\.qat)$/.test(e) || e.startsWith('.')) continue
      const p = join(d, e)
      if (statSync(p).isDirectory()) walk(p)
      else if (/\.(qx|tsx|jsx)$/.test(e) && !/\.react\.[jt]sx$/.test(e)) out.push(p)
    }
  }
  for (const r of ROOTS) if (statSync(r, { throwIfNoEntry: false })?.isDirectory()) walk(r)
  return out.sort()
}

/** each module's output hash, and the optimizations it used */
function hashes() {
  /** @type {Record<string, { hash: string, optimized: string[] }>} */ const out = {}
  for (const f of modules()) {
    const r = compile(readFileSync(f, 'utf8'), { filename: f, scopeKey: relative(repo, f), extractCss: true, program: true })
    if (r.diagnostics.some((d) => d.severity === 'error')) continue
    out[relative(repo, f)] = { hash: createHash('sha256').update(r.code).update('\0').update(r.css ?? '').digest('hex'), optimized: r.meta.optimized ?? [] }
  }
  return out
}

const [cmd, file, item] = process.argv.slice(2)
if (cmd === 'snapshot') {
  const h = hashes()
  writeFileSync(file, JSON.stringify(h, null, 1))
  console.log(`${Object.keys(h).length} modules hashed → ${file}`)
} else if (cmd === 'compare') {
  const before = JSON.parse(readFileSync(file, 'utf8'))
  const now = hashes()
  const changed = Object.keys(now).filter((f) => before[f] && before[f].hash !== now[f].hash)
  const outside = changed.filter((f) => !now[f].optimized.includes(item))
  const added = Object.keys(now).filter((f) => !before[f])
  console.log(`${Object.keys(now).length} modules: ${changed.length} changed by ${item} (the corpus in the repository), ${Object.keys(now).length - changed.length} untouched${added.length ? `, ${added.length} new` : ''}`)
  for (const f of changed) console.log(`  ${outside.includes(f) ? 'OUTSIDE' : 'changed'} ${f}`)
  if (outside.length) {
    console.error(`${outside.length} module(s) changed without ${item}: the do-not-touch gate fails`)
    process.exit(1)
  }
} else {
  console.error('usage: untouched.mjs snapshot <file> | compare <file> <optimization>')
  process.exit(2)
}
