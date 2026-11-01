// SPDX-License-Identifier: MIT
/**
 * `@qat/bridge-vue`: the shell side for Vue remotes (B3) — their exposes as Custom Elements, the
 * same element as `@qat/bridge-react` and `@qat/bridge-angular`. `federate()` imports this module on
 * every page of a shell with a Vue remote, so it loads no Vue: each remote's element loads its own
 * when it connects. A Vue component inside a Qat app: `@qat/bridge-vue/island` (the compiler's import).
 */
export { define, tagOf } from '../../bridge-react/src/index'
