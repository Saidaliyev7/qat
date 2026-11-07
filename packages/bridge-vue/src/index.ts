// SPDX-License-Identifier: MIT
/**
 * `@qatjs/bridge-vue`: the shell side for Vue remotes (B3) — their exposes as Custom Elements, the
 * same element as `@qatjs/bridge-react` and `@qatjs/bridge-angular`. `federate()` imports this module on
 * every page of a shell with a Vue remote, so it loads no Vue: each remote's element loads its own
 * when it connects. A Vue component inside a Qat app: `@qatjs/bridge-vue/island` (the compiler's import).
 */
export { define, tagOf } from '../../bridge-react/src/index'
