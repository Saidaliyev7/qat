// The e2e servers: the full build (dist/), the officer audience's (dist/officer/) and `qatjs dev`, each
// on the port playwright.config.js picked (scripts/test/free-port.mjs).
import { compress } from '../../../packages/toolchain/src/compress.js'
import { dev } from '../../../packages/toolchain/src/dev.js'
import { preview } from '../../../packages/toolchain/src/preview.js'
import { fileURLToPath } from 'node:url'
import { freePort } from '../../../scripts/test/free-port.mjs'

const root = fileURLToPath(new URL('..', import.meta.url))
await compress({ root })
await compress({ root, audience: 'officer' })
await preview({ root, port: freePort('bundle-full') })
await dev({ root, port: freePort('bundle-dev'), hmr: false })
await preview({ root, out: 'dist/officer', port: freePort('bundle-officer') })
