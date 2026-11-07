// SPDX-License-Identifier: MIT
// `@qatjs/core/invariant` (9c B6, additions §6.4): a rule about the state, `invariant(cond, message)`.
// (built apart: dev-only, it shares nothing with the core and must not move its bytes)

/**
 * A rule that holds in every state: `invariant(!saving || save.pending, 'saving only while a
 * request is out')`. In a `.qx`/`.tsx` component it is a macro: the compiler passes the condition
 * as a function (`() => cond`), with where it is written; `qatjs compress` removes the call. The
 * checking is not here: `qatjs dev` asserts it after each change (a `QX-INVARIANT` error in the
 * overlay), qat/test checks it after each action, and `qatjs check --explore` searches for event
 * orders that break it. With none of them on the page, this does nothing.
 * In a plain `.js` store, pass the condition as a function yourself.
 * @example invariant(() => !cart.saving() || cart.pending() > 0, 'saving only while a request is out')
 */
export const invariant = (rule: unknown, message: string, where?: string): void => (globalThis as any).__qat_invariant?.(rule, message, where)
