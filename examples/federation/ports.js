// The federation tests' servers, each on a port the system picks (9c A1): picked once per run
// (scripts/test/free-port.mjs) and kept in the environment as QAT_TEST_PORT_FED_<APP>, where the
// servers Playwright starts, build.js and the shell's qat.federate.js read them. Outside a test run
// every app keeps its documented port (the shell 4300, payments 4301, widgets 4302, account 4303,
// angular-widgets 4304, vue-widgets 4305, vue-dates 4306, ng-orders 4307).
import { freePort } from '../../scripts/test/free-port.mjs'

/** @type {Record<string, number>} */
export const port = Object.fromEntries(['shell', 'payments', 'widgets', 'account', 'angular-widgets', 'vue-widgets', 'vue-dates', 'ng-orders', 'vue-widgets-dev', 'shell-dev', 'payments-dev', 'payments-local', 'devtools'].map((app) => [app, freePort(`fed_${app}`)]))

/** `http://localhost:<port>` of a test server */
export const origin = (/** @type {string} */ app) => `http://localhost:${port[app]}`
