// The tests' servers: the three remotes of examples/federation (`qatjs federate`, then `qatjs preview`,
// each on the port ports.js picks), then this shell built in QAT_MODE's mode (`qatjs compress`: it
// reads the remotes' qat.json) and served by `qatjs preview`, with its live hub and its relay; and
// the vault's notes (examples/vault-notes), on an origin of their own.
import { execFileSync, spawn } from 'node:child_process'
import { join } from 'node:path'
import { port } from './ports.js'

const here = join(import.meta.dirname, '..')
const fed = join(here, '../federation')
const qat = join(here, '../../packages/toolchain/bin/qatjs.js')
const REMOTES = { payments: 'PAYMENTS', 'ng-orders': 'NG_ORDERS', 'vue-widgets': 'VUE_WIDGETS' }
const env = { ...process.env, QAT_PUBLIC_NOTES_URL: `http://localhost:${port.notes}/`, ...Object.fromEntries(Object.entries(REMOTES).map(([app, key]) => [`QAT_TEST_PORT_FED_${key}`, String(port[app])])) }
for (const app of Object.keys(REMOTES)) execFileSync(process.execPath, [qat, 'federate', app], { cwd: fed, stdio: 'inherit', env })
const children = Object.keys(REMOTES).map((app) => spawn(process.execPath, [qat, 'preview', app, '--port', String(port[app])], { cwd: fed, stdio: 'inherit', env }))
// (the shell's build reads the remotes' manifests: they answer first)
for (const app of Object.keys(REMOTES))
  for (let i = 0; i < 100; i++) {
    const ok = await fetch(`http://localhost:${port[app]}/qat.json`).then((r) => r.ok, () => false)
    if (ok) break
    await new Promise((r) => setTimeout(r, 200))
  }
// (qat/ui by copy, as `npm run ui` does: src/ui is not kept in git)
execFileSync(process.execPath, [qat, 'add', 'button', 'shell', 'table', 'virtual', '--qx', '--force'], { cwd: here, stdio: 'inherit' })
execFileSync(process.execPath, [qat, 'compress', here], { stdio: 'inherit', env })
children.push(spawn(process.execPath, [qat, 'preview', here, '--port', String(port.shell)], { stdio: 'inherit', env }))
// (the vault's notes: an app of their own, on their own origin)
const notes = join(here, '../vault-notes')
execFileSync(process.execPath, [join(notes, 'copy-ui.js')], { stdio: 'inherit' })
// (in the browser only, whatever the shell's mode: a vault opens there)
const { QAT_MODE, ...clientEnv } = process.env
execFileSync(process.execPath, [qat, 'compress', notes], { stdio: 'inherit', env: clientEnv })
children.push(spawn(process.execPath, [qat, 'preview', notes, '--port', String(port.notes)], { stdio: 'inherit', env: clientEnv }))
const stop = () => children.forEach((c) => c.kill())
process.on('SIGTERM', stop)
process.on('SIGINT', stop)
