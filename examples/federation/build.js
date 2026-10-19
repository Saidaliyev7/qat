// Builds the four apps (qat federate): the remotes' qat.json and assets, the shell's dist/.
import { execFileSync } from 'node:child_process'

const qat = new URL('../../packages/toolchain/bin/qat.js', import.meta.url).pathname
for (const app of ['payments', 'account', 'widgets', 'shell']) execFileSync(process.execPath, [qat, 'federate', app], { cwd: import.meta.dirname, stdio: 'inherit' })
