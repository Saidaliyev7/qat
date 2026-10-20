// results/*.json → examples/docs/data/agents.json, the leaderboard's data (METHOD.md):
// per model and framework the pass rate, the failure categories and the pass rate per task
// category; the AGENTS.md ablation (Qat, the same 20 tasks with and without it); the cost.
//
//   node scripts/report.mjs [--out <file>]
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { parseArgs } from 'node:util'
import { BENCH } from './prepare.mjs'
import { ABLATION, TASKS } from './run.mjs'

const { values: o } = parseArgs({ options: { out: { type: 'string', default: join(BENCH, '../../examples/docs/data/agents.json') } } })

const CATEGORIES = ['crud', 'form', 'route', 'data', 'a11y', 'style', 'migrate']
const FAILURES = ['not-done', 'build', 'runtime', 'behaviour', 'contaminated']
const categoryOf = (/** @type {string} */ task) => task.split('-')[0]
const rate = (/** @type {number} */ pass, /** @type {number} */ total) => (total ? Math.round((pass / total) * 1000) / 10 : null)

/** pass rate, failures and per-category rates of a set of runs */
function summarize(/** @type {any[]} */ runs) {
  const pass = runs.filter((r) => r.pass).length
  return {
    pass,
    total: runs.length,
    rate: rate(pass, runs.length),
    failures: Object.fromEntries(FAILURES.map((f) => [f, runs.filter((r) => r.category === f).length])),
    byCategory: Object.fromEntries(CATEGORIES.map((c) => { const rs = runs.filter((r) => categoryOf(r.task) === c); return [c, { pass: rs.filter((r) => r.pass).length, total: rs.length }] })),
    cost: Math.round(runs.reduce((s, r) => s + (r.cost ?? 0), 0) * 100) / 100,
  }
}

const dir = join(BENCH, 'results')
const files = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => JSON.parse(readFileSync(join(dir, f), 'utf8'))) : []
const main = files.filter((r) => r.agentsMd !== false)
const ablated = files.filter((r) => r.agentsMd === false)

const report = {
  generated: new Date().toISOString(),
  harness: 'benchmarks/agent-benchmark',
  method: 'benchmarks/agent-benchmark/METHOD.md',
  tasks: TASKS.length,
  categories: Object.fromEntries(CATEGORIES.map((c) => [c, TASKS.filter((t) => categoryOf(t) === c).length])),
  failureCategories: FAILURES,
  models: main.map((r) => {
    const runs = Object.values(r.runs)
    return { model: r.model, label: r.label, agent: r.agent ?? null, agentVersion: r.agentVersion ?? null, react: summarize(runs.filter((x) => x.fw === 'react')), qat: summarize(runs.filter((x) => x.fw === 'qat')) }
  }),
  ablation: {
    tasks: ABLATION,
    results: ablated.map((r) => {
      const withIt = Object.values(main.find((m) => m.model === r.model)?.runs ?? {}).filter((x) => x.fw === 'qat' && ABLATION.includes(x.task))
      const without = Object.values(r.runs).filter((x) => x.fw === 'qat' && ABLATION.includes(x.task))
      return { model: r.model, withAgentsMd: summarize(withIt), withoutAgentsMd: summarize(without) }
    }),
  },
  // per task, for the table that lists which tasks each run passed
  perTask: TASKS.map((task) => ({ task, category: categoryOf(task), runs: Object.fromEntries(main.flatMap((r) => ['react', 'qat'].map((fw) => [`${r.model}/${fw}`, r.runs[`${task}/${fw}`]?.category ?? null]))) })),
}

mkdirSync(dirname(o.out), { recursive: true })
writeFileSync(o.out, JSON.stringify(report, null, 2) + '\n')
for (const m of report.models) console.log(`${m.model}: React ${m.react.pass}/${m.react.total} (${m.react.rate}%), Qat ${m.qat.pass}/${m.qat.total} (${m.qat.rate}%)`)
for (const a of report.ablation.results) console.log(`${a.model} ablation: with AGENTS.md ${a.withAgentsMd.pass}/${a.withAgentsMd.total}, without ${a.withoutAgentsMd.pass}/${a.withoutAgentsMd.total}`)
console.log(`→ ${o.out}`)
