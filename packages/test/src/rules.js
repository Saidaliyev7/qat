// The live `invariant()` rules (9c B6): what a component compiled with its rules registers through
// @qatjs/core/invariant (`globalThis.__qat_invariant`). A rule written in a component lives as long as the
// component (it leaves with the unmount); one at module scope (a store's) stays. qat/test checks
// them after each action; `explore()` after each step of each sequence.
import { getOwner, onCleanup, untrack } from '@qatjs/core'

/**
 * @typedef {{ rule: () => unknown, message: string, where: string, owned: boolean, gone?: boolean }} Rule
 */

/** @type {Set<Rule>} */
export const rules = new Set()
/** while explore() runs, a broken rule is its finding, not an error */
export const state = { exploring: false }

const G = /** @type {any} */ (globalThis)
G.__qat_invariant = (/** @type {any} */ rule, /** @type {string} */ message, /** @type {string} */ where = '') => {
  if (typeof rule !== 'function') rule = (/** @type {any} */ (v) => () => v)(rule)
  /** @type {Rule} */ const r = { rule, message, where, owned: !!getOwner() }
  rules.add(r)
  // (while explore() runs, a rule outlives its component by one check: the state after the unmount —
  // "no timer outlives the component" is a rule of that state; each run drops the rules of the last, 14 D Q11)
  if (r.owned) onCleanup(() => void (state.exploring ? (r.gone = true) : rules.delete(r)))
}

/** a rule's identity across runs: where it is written, and what it says */
export const keyOf = (/** @type {Rule} */ r) => `${r.where}\u0000${r.message}`

/** the rules that do not hold now: [rule, the error its condition threw, if any] */
export function broken() {
  /** @type {[Rule, unknown][]} */ const out = []
  for (const r of rules) {
    try {
      if (!untrack(r.rule)) out.push([r, null])
    } catch (e) {
      out.push([r, e])
    }
  }
  return out
}

/**
 * 10b B6: a collection chain in delta mode (`@qatjs/core/collections/delta`) checks each result against the
 * chain as written through `globalThis.__qat_shadow`; a mismatch is kept here, and the check after
 * the action throws QX-INCREMENTAL-MISMATCH (the chain's own result is what the component shows).
 * @type {{ where?: string, element?: number, stage: string }[]}
 */
export const mismatches = []
/** how many delta results were checked (a gate asserts the delta mode ran at all) */
export const shadow = { checks: 0 }
G.__qat_shadow = (/** @type {unknown} */ got, /** @type {unknown} */ want, /** @type {{ where?: string, element?: number, stage: string }} */ at) => (shadow.checks++, same(got, want) || (mismatches.push(at), false))

/** equal values: numbers within float error (a sum taken in another order), objects and arrays by their entries */
export function same(/** @type {any} */ a, /** @type {any} */ b) {
  if (typeof a === 'number' && typeof b === 'number') return Object.is(a, b) || Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b))
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return Object.is(a, b)
  const ka = Object.keys(a)
  const kb = Object.keys(b)
  return ka.length === kb.length && ka.every((k, i) => k === kb[i] && same(a[k], b[k]))
}

/** qat/test's check after an action: a broken rule throws QX-INVARIANT (as qatjs dev does) */
export function assertRules() {
  if (state.exploring) return
  const m = mismatches.shift()
  if (m) throw new Error(`QX-INCREMENTAL-MISMATCH ${m.where ?? ''}: delta mode gave another result than the chain as written, at ${m.stage}, element ${m.element}`)
  const [first] = broken()
  if (first) throw new Error(`QX-INVARIANT ${first[0].where}: ${first[0].message}${first[1] ? ` (the condition threw: ${String(first[1])})` : ''}`)
}
