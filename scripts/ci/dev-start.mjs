// `qatjs dev`'s start, alone, in a process of its own (D235): the dev server on the app at argv[2],
// started, ready, closed. With `--profile <file>`, a CPU profile of exactly what `ready` measures —
// dev() from its call to ready, the inspector's profiler started just before it — for
// .github/workflows/profile.yml (read by profile-shares.mjs).
import { writeFileSync } from 'node:fs'
import { Session } from 'node:inspector/promises'
import { resolve } from 'node:path'
import { dev } from '../../packages/toolchain/src/dev.js'

const at = process.argv.indexOf('--profile')
const out = at > 0 ? process.argv[at + 1] : null
const session = out ? new Session() : null
if (session) session.connect(), await session.post('Profiler.enable'), await session.post('Profiler.setSamplingInterval', { interval: 100 }), await session.post('Profiler.start')
const s = await dev({ root: resolve(process.argv[2] ?? 'examples/shop'), port: 0, log: null })
if (session) writeFileSync(/** @type {string} */ (out), JSON.stringify((await session.post('Profiler.stop')).profile))
console.log(`ready ${s.ready.toFixed(1)} ms`)
await s.close()
process.exit(0)
