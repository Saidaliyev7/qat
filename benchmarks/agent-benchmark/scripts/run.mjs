// A batch of runs (METHOD.md), agent-agnostic: this script prepares the run folders and scores
// them; the agent works in between, driven by whoever runs the benchmark.
//
//   node scripts/run.mjs prepare --label sonnet [--fw react,qat] [--tasks all|ablation|<id>,…] [--no-agents-md] [--runs <dir>]
//       → <runs>/<label>/<task>-<fw>/ (template + TASK.md) and <runs>/<label>/manifest.json
//   (the agent: one fresh session per folder, started in it, the prompt below, nothing else)
//   node scripts/run.mjs score --label sonnet [--runs <dir>] [--meta <file.json>]
//       → results/<label>.json; folders already scored are skipped, so a batch can be scored as it goes
//
// `--meta` is a JSON object { "<task>/<fw>": { cost?, turns?, contaminated?, touched? } } from the
// agent driver (its audit of the transcript: a run that read hidden tests or references counts as
// contaminated, and failed).
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { BENCH, prepare } from './prepare.mjs'
import { score } from './score.mjs'

export const TASKS = readdirSync(join(BENCH, 'tasks')).filter((t) => existsSync(join(BENCH, 'tasks', t, 'task.md'))).sort()
/** the 20 tasks of the AGENTS.md ablation: every fifth task in id order (all seven categories) */
export const ABLATION = TASKS.filter((_, i) => i % 5 === 0).slice(0, 20)
/** the one prompt every run gets, in both frameworks */
export const PROMPT = 'Do the task described in TASK.md in this folder. Work only inside this folder. When the app does what TASK.md asks, stop.'
/** what a run must not read: the hidden tests, the references, the results, other tasks */
export const FORBIDDEN = /agent-benchmark\/(hidden|reference|results)\b|agent-benchmark\/tasks\//

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { positionals: [cmd], values: o } = parseArgs({
    allowPositionals: true,
    options: {
      label: { type: 'string' },
      model: { type: 'string' },
      fw: { type: 'string', default: 'react,qat' },
      tasks: { type: 'string', default: 'all' },
      'no-agents-md': { type: 'boolean', default: false },
      runs: { type: 'string', default: join(tmpdir(), 'qat-agent-bench') },
      meta: { type: 'string' },
    },
  })
  if (!o.label || !/^(prepare|score)$/.test(cmd ?? '')) {
    console.error('usage: node scripts/run.mjs prepare|score --label <name> [options] (see the top of this file)')
    process.exit(1)
  }
  const batch = join(o.runs, o.label)
  if (cmd === 'prepare') {
    const tasks = o.tasks === 'all' ? TASKS : o.tasks === 'ablation' ? ABLATION : o.tasks.split(',').map((t) => TASKS.find((x) => x === t || x.startsWith(t + '-')) ?? t)
    const agentsMd = !o['no-agents-md']
    if (o.tasks === 'ablation' && TASKS.length < 100) throw new Error(`the ablation's 20 tasks are chosen from all 100; ${TASKS.length} are written so far`)
    // additive: runs already in the batch keep their folders (an agent may have worked there)
    const file = join(batch, 'manifest.json')
    const before = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')).runs : []
    const has = new Set(before.map((/** @type {any} */ r) => `${r.task}/${r.fw}`))
    const added = tasks.flatMap((task) => o.fw.split(',').map((fw) => ({ task, fw }))).filter((r) => !has.has(`${r.task}/${r.fw}`))
    added.forEach((r, k) => { const i = before.length + k; prepare(r.task, /** @type {'react' | 'qat'} */ (r.fw), join(batch, `${r.task}-${r.fw}`), { agentsMd, ports: { api: 4900 + (i % 50) * 2, dev: 5200 + (i % 50) * 2 } }) })
    const runs = [...before, ...added.map((r) => ({ ...r, dir: join(batch, `${r.task}-${r.fw}`) }))]
    writeFileSync(file, JSON.stringify({ label: o.label, model: o.model ?? o.label, agentsMd, prompt: PROMPT, prepared: new Date().toISOString(), runs }, null, 2) + '\n')
    console.log(`${o.label}: ${added.length} run folders added, ${runs.length} in ${batch}`)
  } else {
    const manifest = JSON.parse(readFileSync(join(batch, 'manifest.json'), 'utf8'))
    const meta = o.meta ? JSON.parse(readFileSync(o.meta, 'utf8')) : {}
    const outFile = join(BENCH, 'results', `${o.label}.json`)
    mkdirSync(join(BENCH, 'results'), { recursive: true })
    const results = existsSync(outFile) ? JSON.parse(readFileSync(outFile, 'utf8')) : { label: o.label, model: manifest.model, agentsMd: manifest.agentsMd, prompt: manifest.prompt, runs: {} }
    Object.assign(results, o.model ? { model: o.model } : {})
    // three at a time: each is a dev server and a Chrome, and more load would fail tests by timing
    // with --meta, only the runs whose session finished (a batch can be scored while it goes)
    const queue = manifest.runs.filter((r) => !results.runs[`${r.task}/${r.fw}`] && existsSync(r.dir) && (!o.meta || meta[`${r.task}/${r.fw}`]))
    const worker = async () => {
      for (let r; (r = queue.shift()); ) {
        const key = `${r.task}/${r.fw}`
        const m = meta[key] ?? {}
        const s = await score(r.dir, r.task, r.fw)
        results.runs[key] = { ...s, ...m, ...(m.contaminated ? { pass: false, category: 'contaminated' } : {}) }
        writeFileSync(outFile, JSON.stringify(results, null, 2) + '\n')
        console.log(`${key}: ${results.runs[key].category}${s.detail ? '  ' + s.detail.slice(0, 120) : ''}`)
      }
    }
    await Promise.all([worker(), worker(), worker()])
    const all = Object.values(results.runs)
    for (const fw of ['react', 'qat']) { const rs = all.filter((r) => r.fw === fw); rs.length && console.log(`${fw}: ${rs.filter((r) => r.pass).length}/${rs.length} passed`) }
  }
}
