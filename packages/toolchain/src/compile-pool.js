// `qatjs dev` compiles in worker threads when a project is large (D119): a first page that needs
// hundreds of modules is otherwise one thread compiling them one after another. Each worker holds
// its own copy of the compiler; the result is the same `compile()` result, structured-cloned.
// Small projects (the shop) get no pool: compiling inline is faster than a message round trip.
import { availableParallelism } from 'node:os'
import { Worker } from 'node:worker_threads'

/** files per worker below which a worker is not worth its start-up (~40 ms, ~15 MB) */
const FILES_PER_WORKER = 50
/**
 * Measured on the scale app (300 components, 11-core Apple Silicon): 1 worker 317 ms, 2 → 168,
 * 4 → 132, 8 → 174. Beyond four each compile slows down (3.9 ms instead of 1.05: the efficiency
 * cores, shared memory bandwidth), so more workers do not help.
 */
const MAX_WORKERS = 4

/**
 * @param {{ files: number, max?: number }} options the project's module count decides the size
 * @returns {{ size: number, compile: (code: string, options: any) => Promise<any> | null, close: () => Promise<void> }}
 */
export function createCompilePool({ files, max = MAX_WORKERS }) {
  const size = Math.max(0, Math.min(max, availableParallelism() - 1, Math.floor(files / FILES_PER_WORKER)))
  /** @type {{ w: Worker, ready: boolean, busy: number }[]} */
  const workers = []
  /** @type {Map<number, { resolve: (v: any) => void, reject: (e: any) => void, slot: any }>} */
  const pending = new Map()
  let id = 0
  for (let i = 0; i < size; i++) {
    const w = new Worker(new URL('./compile-worker.js', import.meta.url))
    const slot = { w, ready: false, busy: 0 }
    w.on('message', (/** @type {any} */ m) => {
      if (m.ready) return void (slot.ready = true)
      const p = pending.get(m.id)
      if (!p) return
      pending.delete(m.id)
      if (--slot.busy === 0) w.unref() // (idle workers do not keep the process alive)
      m.error ? p.reject(Object.assign(new Error(m.error.message), { stack: m.error.stack })) : p.resolve(m.result)
    })
    // (a worker that failed left its jobs waiting for ever: they are rejected, D367)
    const fail = (/** @type {any} */ e) => {
      slot.ready = false
      for (const [n, p] of pending) if (p.slot === slot) pending.delete(n), p.reject(e)
      if (slot.busy) (slot.busy = 0), w.unref()
    }
    w.on('error', fail)
    w.on('exit', (code) => code && fail(new Error(`qatjs dev: a compile worker stopped (exit code ${code})`)))
    w.unref()
    workers.push(slot)
  }
  return {
    size,
    /** a worker's compile, or null when none is ready (compile inline then) */
    compile(code, options) {
      let slot = null
      for (const s of workers) if (s.ready && (!slot || s.busy < slot.busy)) slot = s
      if (!slot) return null
      const n = ++id
      if (slot.busy++ === 0) slot.w.ref()
      const s = slot
      return new Promise((resolve, reject) => {
        pending.set(n, { resolve, reject, slot: s })
        s.w.postMessage({ id: n, code, options })
      })
    },
    close: async () => void (await Promise.all(workers.map((s) => s.w.terminate()))),
  }
}
