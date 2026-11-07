// qat/test's effect counter: what a component compiled for a test imports instead of qat's own
// effect() and watch() (transform.js rewrites the import) — the same functions, each run counted.
// Never in a build: only the test transform names this module.
import { effect as qatEffect, watch as qatWatch } from '@qatjs/core'

/** effect and watch runs since the start (render() and each action read the difference) */
export const runs = { n: 0 }

/** qat's effect(), its runs counted */
export const effect = (/** @type {() => any} */ fn) => qatEffect(() => (runs.n++, fn()))

/** qat's watch(), its callback's runs counted (it does not run initially) */
export const watch = (/** @type {() => any} */ src, /** @type {(now: any, before: any) => any} */ fn) => qatWatch(src, (now, before) => (runs.n++, fn(now, before)))

/** each file's graph nodes with their value domains (golden() enumerates states from them): graph id → node */
export const graphs = new Map()

/** what the test transform appends to a component compiled for a test: its nodes, by graph id */
export const graph = (/** @type {string} */ file, /** @type {{ id: string, kind: string, domain?: unknown }[]} */ nodes) => {
  // (a file loaded again registers again, last: golden() takes a component's latest)
  for (const n of nodes) graphs.delete(`${file}#${n.id}`), graphs.set(`${file}#${n.id}`, n)
}

/** `hot.h()`, its handler tagged with its graph id: explore() takes one row of a list per handler, not each */
export const h = (/** @type {any} */ hot, /** @type {string} */ file, /** @type {string} */ id, /** @type {any} */ fn) => {
  const w = hot.h(file, id, fn)
  if (typeof w === 'function') w.qatHandler = `${file}#${id}`
  return w
}
