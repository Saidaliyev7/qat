// @vitest-environment happy-dom
// The explorer does not depend on the machine (Phase 10 A1): the twenty races, explored twenty
// times while every core is kept busy by worker threads, give the same result each time — the
// same states, sequences, walks and findings, minimized to the same steps. The bounds that decide
// a result are counts (states, walks) and the walk is seeded; time only caps a run that would not
// end, and none of these is capped.
import { cpus } from 'node:os'
import { join } from 'node:path'
import { Worker } from 'node:worker_threads'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { explore, label } from '../src/explore.js'
import { loadAll } from './harness'

const dir = join(process.cwd(), 'packages/test/test/explore')
const RACES = ['01-stuck-unmount', '02-stale-overwrite', '03-double-submit', '04-modal-closed', '05-abort-after-done', '06-session-expiry', '07-lost-response', '08-optimistic', '09-keep-pending', '10-enter-and-click', '11-combobox-active', '12-toast-timer', '13-select-value', '14-tabs-active', '15-pagination', '16-cart-qty', '17-coupon-stale', '18-double-add', '19-refresh-twice', '20-load-more']
const OPTIONS: Record<string, object> = { '09': { keep: true }, '11': { keys: ['ArrowDown'] } }
const TIMES = Number(process.env.QAT_DETERMINISM_RUNS ?? 20)

// the load: a busy loop on every core but one, for the whole file
let burners: Worker[] = []
beforeAll(() => {
  burners = Array.from({ length: Math.max(1, cpus().length - 1) }, () => new Worker('while (true) {}', { eval: true }))
})
afterAll(async () => {
  await Promise.all(burners.map((w) => w.terminate()))
})

it(`the races, explored ${TIMES}× under CPU load: the same result every time`, async () => {
  const mods = await Promise.all(RACES.map((name) => loadAll([join(dir, 'races', name + '.qx'), join(dir, 'api.js')], dir)))
  /** what a run decides: per race, its counts and its findings */
  const once = async () => {
    const out: string[] = []
    for (let i = 0; i < RACES.length; i++) {
      const [m, a] = mods[i]
      const r = await explore(m.default, { mock: { api: a.api }, walks: 20, walk: 120_000, budget: 120_000, ...OPTIONS[RACES[i].slice(0, 2)] })
      const { states, sequences, walks, complete, capped, seed, leaks } = r.stats
      out.push(JSON.stringify([RACES[i], states, sequences, walks, complete, capped, seed, leaks, r.findings.map((f) => [f.message, f.sequence.map(label), f.step, f.fix?.pattern ?? null, f.found])]))
    }
    return out
  }
  const first = await once()
  for (const line of first) expect(JSON.parse(line).slice(4, 8)).toEqual([true, null, 1, 0])
  for (let t = 1; t < TIMES; t++) expect(await once(), `run ${t + 1} of ${TIMES}`).toEqual(first)
}, 900_000)
