// Builds the apps (qatjs federate): the remotes' qat.json and assets, the shell's dist/.
import { execFileSync, spawn } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'

const qat = join(import.meta.dirname, '../../packages/toolchain/bin/qatjs.js') // (URL.pathname is /C:/… on Windows)
// the Angular remote is built by the Angular CLI first; qatjs federate only writes its qat.json
execFileSync(process.execPath, [join(import.meta.dirname, 'angular-widgets/node_modules/@angular/cli/bin/ng.js'), 'build'], { cwd: join(import.meta.dirname, 'angular-widgets'), stdio: 'inherit', env: { ...process.env, NG_CLI_ANALYTICS: 'false' } })
for (const app of ['payments', 'account', 'widgets', 'angular-widgets', 'vue-widgets', 'vue-dates', 'ng-orders']) execFileSync(process.execPath, [qat, 'federate', app], { cwd: import.meta.dirname, stdio: 'inherit' })

// The shell's core is trimmed to the union of its own units and every remote's qat.json `uses`, so
// `qatjs federate shell` reads the remotes' manifests at their URLs (as a deployed shell would): here,
// while the shell builds, each remote's qat.json is served on its port (unless its preview server
// already is).
// (the federation tests pick each remote's port: QAT_TEST_PORT_FED_<APP>, ports.js)
const at = (app, port) => Number(process.env[`QAT_TEST_PORT_FED_${app.toUpperCase().replace(/\W/g, '_')}`] ?? port)
const remotes = { payments: at('payments', 4301), widgets: at('widgets', 4302), account: at('account', 4303), 'angular-widgets': at('angular-widgets', 4304), 'vue-widgets': at('vue-widgets', 4305), 'vue-dates': at('vue-dates', 4306), 'ng-orders': at('ng-orders', 4307) }
const servers = await Promise.all(
  Object.entries(remotes).map(
    ([app, port]) =>
      new Promise((resolve) => {
        const s = createServer((req, res) => {
          // (and its custom-elements.json beside it: the shell's qat.json records the contract it was built against)
          const f = join(import.meta.dirname, app, 'dist', req.url === '/custom-elements.json' ? 'custom-elements.json' : 'qat.json')
          if ((req.url !== '/qat.json' && req.url !== '/custom-elements.json') || !existsSync(f)) return res.writeHead(404).end()
          res.writeHead(200, { 'content-type': 'application/json' }).end(readFileSync(f))
        })
        s.once('error', () => resolve(null)) // (the port is taken: its preview server answers instead)
        s.listen(port, 'localhost', () => resolve(s))
      }),
  ),
)
try {
  // (spawned, not execFileSync: this process answers the manifest requests meanwhile)
  const code = await new Promise((resolve) => spawn(process.execPath, [qat, 'federate', 'shell'], { cwd: import.meta.dirname, stdio: 'inherit' }).on('exit', resolve))
  if (code) process.exitCode = Number(code)
} finally {
  for (const s of servers) s?.close()
}
