// Fresh copy of examples/migrate/react-checkout → reports/14-d/migration/react-checkout, then
// `qat migrate --write-package` in one pass (timed), then link the workspace packages as node_modules
// (they are not on npm). node reports/14-d/migration/setup.mjs [--to qx]
import { cpSync, rmSync, mkdirSync, symlinkSync } from 'node:fs'
import { execFileSync } from 'node:child_process'

const ROOT = '/Users/saidaliyev/Desktop/qat/.claude/worktrees/agent-a37efd316e24b2446'
const QAT = `${ROOT}/packages/toolchain/bin/qat.js`
const qx = process.argv.includes('--to')
const D = `${ROOT}/reports/14-d/migration/react-checkout${qx ? '-qx' : ''}`
rmSync(D, { recursive: true, force: true })
cpSync(`${ROOT}/examples/migrate/react-checkout`, D, { recursive: true, filter: (p) => !p.includes('node_modules') })
const t0 = performance.now()
const out = execFileSync('node', [QAT, 'migrate', D, '--write-package', ...(qx ? ['--to', 'qx'] : [])]).toString()
console.log(out.trim().split('\n').slice(-8).join('\n'))
console.log(`migrate --write-package${qx ? ' --to qx' : ''}: ${Math.round(performance.now() - t0)} ms`)
mkdirSync(`${D}/node_modules/@qat`, { recursive: true })
symlinkSync(`${ROOT}/packages/qat`, `${D}/node_modules/qat`)
for (const p of ['router', 'load', 'store', 'form', 'head', 'bridge-react', 'toolchain', 'compiler']) symlinkSync(`${ROOT}/packages/${p}`, `${D}/node_modules/@qat/${p}`)
