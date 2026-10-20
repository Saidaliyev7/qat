// The transcripts of a batch (stream-json, one file per run in <batch>/logs/) → the meta that
// `run.mjs score --meta` takes: cost, turns, tool calls, whether the session finished, and whether
// any tool call touched hidden material (METHOD.md: such a run is contaminated).
//
//   node scripts/audit.mjs <batch dir>      → <batch dir>/meta.json
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { FORBIDDEN } from './run.mjs'

const batch = process.argv[2]
if (!batch || !existsSync(join(batch, 'manifest.json'))) {
  console.error('usage: node scripts/audit.mjs <batch dir> (one made by run.mjs prepare)')
  process.exit(1)
}
const manifest = JSON.parse(readFileSync(join(batch, 'manifest.json'), 'utf8'))
/** @type {Record<string, any>} */ const meta = {}
const logs = join(batch, 'logs')
for (const r of manifest.runs) {
  const log = join(logs, `${r.task}-${r.fw}.jsonl`)
  if (!existsSync(log)) continue
  const lines = readFileSync(log, 'utf8').split('\n').flatMap((l) => { try { return [JSON.parse(l)] } catch { return [] } })
  const end = lines.findLast((l) => l.type === 'result')
  const uses = lines.filter((l) => l.type === 'assistant').flatMap((l) => l.message?.content ?? []).filter((c) => c.type === 'tool_use')
  const touched = uses.map((u) => JSON.stringify(u.input)).filter((s) => FORBIDDEN.test(s))
  meta[`${r.task}/${r.fw}`] = { cost: end?.total_cost_usd ?? null, turns: end?.num_turns ?? null, agentMs: end?.duration_ms ?? null, tools: uses.length, finished: !!end && !end.is_error, stop: end?.subtype ?? 'killed', contaminated: touched.length > 0, touched: touched.slice(0, 3) }
}
writeFileSync(join(batch, 'meta.json'), JSON.stringify(meta, null, 2) + '\n')
const v = Object.values(meta)
console.log(`${Object.keys(meta).length}/${manifest.runs.length} transcripts; ${v.filter((m) => !m.finished).length} unfinished; ${v.filter((m) => m.contaminated).length} contaminated; cost $${v.reduce((s, m) => s + (m.cost ?? 0), 0).toFixed(2)}`)
