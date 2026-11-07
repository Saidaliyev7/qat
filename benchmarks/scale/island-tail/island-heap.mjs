// heap after N requests of /p500 (forced GC), island vs server: retained or growing?
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
const app = '/Users/saidaliyev/Desktop/qat/benchmarks/scale/app', mode = process.argv[2]
process.env.QAT_MODE = mode
const { execFileSync } = await import('node:child_process')
execFileSync(process.execPath, [join(app, '../../../packages/toolchain/bin/qatjs.js'), 'compress', app], { env: { ...process.env, QAT_MODE: mode }, stdio: 'ignore' })
const { handler } = await import(pathToFileURL(join(app, 'dist/server/entry.mjs')).href)
const mb = () => (global.gc(), global.gc(), +(process.memoryUsage().heapUsed / 2 ** 20).toFixed(1))
const row = { 0: mb() }
let n = 0
for (const k of [50, 200, 400, 800]) { for (; n < k; n++) await (await handler(new Request('http://localhost/p500'))).text(); row[k] = mb() }
console.log(mode, JSON.stringify(row))
