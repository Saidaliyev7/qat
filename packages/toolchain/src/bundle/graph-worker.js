// The program graph's worker (bundle/program.js): joins the files' graphs and writes dist/graph.json
// and the slices while compress goes on with the rest of the build. Started early, it waits for
// its job (the modules are loaded by then).
import { parentPort } from 'node:worker_threads'
import { runGraphJob } from './program.js'

/** @type {((texts: [string, string | null][]) => void) | null} */ let answer = null
/** the graphs the job lacks: asked of compress, which has them in memory */
const need = (/** @type {string[]} */ rels) => new Promise((resolve) => ((answer = resolve), parentPort?.postMessage({ need: rels })))
parentPort?.on('message', (m) => {
  if (m.texts) return answer?.(m.texts)
  runGraphJob(m, need).then(
    (r) => parentPort?.postMessage(r),
    (e) => parentPort?.postMessage({ error: String(e?.stack ?? e) }),
  )
})
