// SPDX-License-Identifier: MIT
/**
 * The shell side of `@qatjs/bridge-angular` (main spec §8, DECISIONS D68): the same contract and the
 * same element as `@qatjs/bridge-react` — `federate()` imports this module for a remote with
 * `framework: 'angular'` and calls `define(remote)`; each expose becomes `<remote>-<expose>`, which
 * mounts the remote's module (./remote.ts). No Angular here: the remote carries its own.
 */
export { define, tagOf } from '../../bridge-react/src/index'
