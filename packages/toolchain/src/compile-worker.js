// A compile worker of compile-pool.js: the compiler, behind a message port.
import { parentPort } from 'node:worker_threads'
import { compile } from '@qatjs/compiler'

parentPort?.on('message', (/** @type {{ id: number, code: string, options: any }} */ m) => {
  try {
    const r = compile(m.code, m.options)
    parentPort?.postMessage({ id: m.id, result: { code: r.code, meta: r.meta, css: r.css, diagnostics: r.diagnostics } })
  } catch (e) {
    const x = /** @type {Error} */ (e)
    parentPort?.postMessage({ id: m.id, error: { message: x.message, stack: x.stack } })
  }
})
// warm the compiler before saying so: the first compile is otherwise the slow one (JIT)
try {
  compile('export default function W() {\n  let n = state(0)\n  return <p on:click={() => n++}>{n}</p>\n}\n', { filename: 'warm.qx', dev: true, hmr: true })
} catch {}
parentPort?.postMessage({ ready: true })
