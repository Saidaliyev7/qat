// Builds the four apps (qat federate): the remotes' qat.json and assets, the shell's dist/.
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'

const qat = new URL('../../packages/toolchain/bin/qat.js', import.meta.url).pathname
// the Angular remote is built by the Angular CLI first; qat federate only writes its qat.json
execFileSync(process.execPath, [join(import.meta.dirname, 'angular-widgets/node_modules/@angular/cli/bin/ng.js'), 'build'], { cwd: join(import.meta.dirname, 'angular-widgets'), stdio: 'inherit', env: { ...process.env, NG_CLI_ANALYTICS: 'false' } })
for (const app of ['payments', 'account', 'widgets', 'angular-widgets', 'shell']) execFileSync(process.execPath, [qat, 'federate', app], { cwd: import.meta.dirname, stdio: 'inherit' })
