// @qatjs/core/sync's merge cost (Phase 14 A, the Phase 12 gate): 1,000 operations from three clients —
// inserts into a shared list, writes to the list items' fields, removals — delivered to a fresh
// replica in a shuffled order (an operation whose element has not arrived waits for it), timed
// from the first delivery to the last. Gate: ≤ 50 ms, here and on the CI runner. Median of --runs,
// each a new seed; the documents are checked equal to one built in order.
//   node scripts/measure/crdt-merge.mjs [--runs 5] [--ops 1000] [--out benchmarks/gates/crdt-merge.json]
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { loadavg } from 'node:os'
import { replica } from '../../packages/qat/dist/sync.js'

const arg = (n, d) => (process.argv.includes(n) ? process.argv[process.argv.indexOf(n) + 1] : d)
const RUNS = Number(arg('--runs', 5))
const OPS = Number(arg('--ops', 1000))
const out = arg('--out', null)

/** a seeded PRNG (mulberry32) */
const rng = (seed) => () => {
  seed |= 0
  seed = (seed + 0x6d2b79f5) | 0
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}

/** `n` operations from three clients on `{ items: [] }`: as @qatjs/core/sync writes them ([id, kind, node, a, b]) */
function history(n, random) {
  const ops = []
  const elems = []
  let clock = 0
  for (let i = 0; ops.length < n; i++) {
    const me = 'abc'[i % 3]
    const id = `${++clock}.${me}`
    const r = random()
    if (!elems.length || r < 0.5) {
      // insert after a random element (or at the start): its value an object, a node of its own
      const after = elems.length && random() < 0.9 ? elems[Math.floor(random() * elems.length)] : ''
      ops.push([id, 1, '0./items', after, { text: 't' + i, done: false }])
      elems.push(id)
    } else if (r < 0.85) {
      // a field of an item written: the item's node is derived from its insert's id
      const e = elems[Math.floor(random() * elems.length)]
      ops.push([id, 0, e, random() < 0.5 ? 'done' : 'text', random() < 0.5 ? true : 'x' + i])
    } else {
      ops.push([id, 2, '0./items', elems[Math.floor(random() * elems.length)]])
    }
  }
  return ops
}

const median = (a) => [...a].sort((x, y) => x - y)[a.length >> 1]
const times = []
for (let run = 0; run < RUNS; run++) {
  const random = rng(1 + run)
  const ops = history(OPS, random)
  const shuffled = [...ops].sort(() => random() - 0.5)
  const inOrder = replica({ items: [] })
  inOrder.recv(ops)
  const fresh = replica({ items: [] })
  const t0 = performance.now()
  // (delivered as a relay would: in batches of 20)
  for (let i = 0; i < shuffled.length; i += 20) fresh.recv(shuffled.slice(i, i + 20))
  times.push(performance.now() - t0)
  if (JSON.stringify(fresh.root) !== JSON.stringify(inOrder.root)) throw new Error(`crdt-merge: run ${run}: the shuffled delivery built another document`)
}
const result = { schema: 1, ops: OPS, runs: RUNS, ms: Math.round(median(times) * 100) / 100, samples: times.map((t) => Math.round(t * 100) / 100), gate: 50, load: loadavg().map((l) => Math.round(l * 100) / 100), node: process.version }
console.log(`crdt merge of ${OPS} ops: ${result.ms} ms (median of ${RUNS}; gate ≤ 50 ms; load ${result.load.join(' ')})`)
if (out) mkdirSync(dirname(out), { recursive: true }), writeFileSync(out, JSON.stringify(result, null, 2) + '\n')
