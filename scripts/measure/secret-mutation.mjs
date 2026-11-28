// Secret<T>'s mutation test (Phase 14 B): every sink the analysis reports (each `report(m, SINK.…)`
// in packages/compiler/src/secrets.ts) removed in turn — that report made a no-op — and the corpus
// (packages/compiler/test/corpus/secrets.test.ts: 87 flows, the clean cases, the examples) run
// against the mutant. A mutant the corpus does not kill (no test fails) is a sink no case covers:
// the case is added. Writes benchmarks/gates/secret-mutation.json.
//   node scripts/measure/secret-mutation.mjs [--only <index,…>]
import { spawnSync } from 'node:child_process'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const repo = join(import.meta.dirname, '../..')
const file = join(repo, 'packages/compiler/src/secrets.ts')
const mutant = join(repo, 'packages/compiler/src/secrets.mutant.ts')
const src = readFileSync(file, 'utf8')
const only = process.argv.includes('--only') ? process.argv[process.argv.indexOf('--only') + 1].split(',').map(Number) : null
const sites = [...src.matchAll(/\breport\(m, SINK\.(\w+)/g)].map((m, i) => ({ i, at: m.index, sink: m[1], line: src.slice(0, m.index).split('\n').length }))
const results = []
try {
  for (const s of sites.filter((s) => !only || only.includes(s.i))) {
    // (the report a no-op: `report(` → `(() => {})(`, the arguments still evaluated)
    writeFileSync(mutant, src.slice(0, s.at) + '(() => {})' + src.slice(s.at + 'report'.length))
    const out = join(repo, `node_modules/.qat/mutation-${s.i}.json`)
    mkdirSync(join(repo, 'node_modules/.qat'), { recursive: true })
    spawnSync(process.execPath, [join(repo, 'node_modules/vitest/vitest.mjs'), 'run', '--config', 'scripts/measure/mutation.config.mjs', 'packages/compiler/test/corpus/secrets.test.ts', '--reporter=json', `--outputFile=${out}`], { cwd: repo, env: { ...process.env, QAT_MUTANT: mutant }, encoding: 'utf8' })
    const r = JSON.parse(readFileSync(out, 'utf8'))
    const failed = r.testResults.flatMap((t) => t.assertionResults).filter((a) => a.status === 'failed').map((a) => a.title)
    results.push({ ...s, killed: failed.length > 0, failed: failed.length, by: failed.slice(0, 3) })
    console.log(`${String(s.i).padStart(2)} line ${s.line} ${s.sink.padEnd(10)} ${failed.length ? `killed by ${failed.length}` : 'SURVIVED'}`)
    rmSync(out, { force: true })
  }
} finally {
  rmSync(mutant, { force: true })
}
const survived = results.filter((r) => !r.killed)
mkdirSync(join(repo, 'benchmarks/14'), { recursive: true })
if (!only) writeFileSync(join(repo, 'benchmarks/gates/secret-mutation.json'), JSON.stringify({ schema: 1, sites: results.length, killed: results.length - survived.length, survived: survived.map((s) => ({ i: s.i, line: s.line, sink: s.sink })), results }, null, 2) + '\n')
console.log(`\n${results.length - survived.length} of ${results.length} mutants killed${survived.length ? `; survived: ${survived.map((s) => `#${s.i} (line ${s.line}, ${s.sink})`).join(', ')}` : ''}`)
