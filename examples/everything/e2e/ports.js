// The servers' ports, picked once per run (scripts/test/free-port.mjs): the shell and the remotes.
import { freePort } from '../../../scripts/test/free-port.mjs'

/** @type {Record<string, number>} */
export const port = Object.fromEntries(['shell', 'payments', 'ng-orders', 'vue-widgets', 'notes'].map((app) => [app, freePort(`everything_${app}`)]))
