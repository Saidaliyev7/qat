// The live `invariant()` rules (9c B6): what a component compiled with its rules registers through
// qat/invariant (`globalThis.__qat_invariant`). A rule written in a component lives as long as the
// component (it leaves with the unmount); one at module scope (a store's) stays. qat/test checks
// them after each action; `explore()` after each step of each sequence.
import { getOwner, onCleanup, untrack } from 'qat'

/**
 * @typedef {{ rule: () => unknown, message: string, where: string, owned: boolean }} Rule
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
  if (r.owned) onCleanup(() => void rules.delete(r))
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

/** qat/test's check after an action: a broken rule throws QX-INVARIANT (as qat dev does) */
export function assertRules() {
  if (state.exploring) return
  const [first] = broken()
  if (first) throw new Error(`QX-INVARIANT ${first[0].where}: ${first[0].message}${first[1] ? ` (the condition threw: ${String(first[1])})` : ''}`)
}
