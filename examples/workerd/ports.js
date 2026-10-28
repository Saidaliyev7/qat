// The workerd tests' servers, each on a port the system picks (9c A1): picked once per run
// (scripts/test/free-port.mjs) and kept in the environment as QAT_TEST_PORT_WORKERD_<NAME>, where
// serve.mjs and shell/qat.federate.js read them.
import { freePort } from '../../scripts/test/free-port.mjs'

/** @type {Record<string, number>} */
export const port = Object.fromEntries(['ssr', 'edge', 'edge-cloudflare', 'account'].map((name) => [name, freePort(`workerd_${name}`)]))

/** `http://localhost:<port>` of a test server */
export const origin = (/** @type {string} */ name) => `http://localhost:${port[name]}`
