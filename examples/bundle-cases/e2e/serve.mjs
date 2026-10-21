// The e2e servers: the full build (dist/) on 4190, the officer audience's (dist/officer/) on 4191,
// and `qat dev` on 4192.
import { compress } from '../../../packages/toolchain/src/compress.js'
import { dev } from '../../../packages/toolchain/src/dev.js'
import { preview } from '../../../packages/toolchain/src/preview.js'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
await compress({ root })
await compress({ root, audience: 'officer' })
await preview({ root, port: 4190 })
await dev({ root, port: 4192, hmr: false })
await preview({ root, out: 'dist/officer', port: 4191 })
