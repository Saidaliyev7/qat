// qat/test's effect counter: what a component compiled for a test imports instead of qat's own
// effect() and watch() (transform.js rewrites the import) — the same functions, each run counted.
// Never in a build: only the test transform names this module.
import { effect as qatEffect, watch as qatWatch } from 'qat'

/** effect and watch runs since the start (render() and each action read the difference) */
export const runs = { n: 0 }

/** qat's effect(), its runs counted */
export const effect = (/** @type {() => any} */ fn) => qatEffect(() => (runs.n++, fn()))

/** qat's watch(), its callback's runs counted (it does not run initially) */
export const watch = (/** @type {() => any} */ src, /** @type {(now: any, before: any) => any} */ fn) => qatWatch(src, (now, before) => (runs.n++, fn(now, before)))
