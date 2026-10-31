// The Vercel Edge test's server, on a port the system picks (scripts/test/free-port.mjs), kept in the
// environment for serve.mjs and the suite.
import { freePort } from '../../scripts/test/free-port.mjs'

export const port = freePort('vercel_edge')
export const origin = `http://localhost:${port}`
