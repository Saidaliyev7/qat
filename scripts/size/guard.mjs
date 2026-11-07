// The frozen-size guard before a push (D324): builds the packages frozen.json names — from the
// size-limit entries that measure them — and runs frozen.mjs on them. A frozen package that grew
// stops the push, so it cannot reach main and be found there after the fact. scripts/hooks/pre-push
// runs it; `pnpm hooks` points git at that folder (`pnpm install` does it too).
//
//   node scripts/size/guard.mjs
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const repo = join(import.meta.dirname, '../..')
const frozen = Object.keys(JSON.parse(readFileSync(join(import.meta.dirname, 'frozen.json'), 'utf8')).sizes)
const checks = JSON.parse(readFileSync(join(repo, 'package.json'), 'utf8'))['size-limit']
/** the package folder an entry measures (scripts/size/qat-all.js: the qat package's every entry) */
const dirOf = (/** @type {string} */ path) => (path.startsWith('scripts/size/') ? 'qat' : /^packages\/([^/]+)\//.exec(path)?.[1])
const dirs = [...new Set(frozen.map((n) => dirOf(checks.find((/** @type {any} */ c) => c.name === n)?.path ?? '')))]
if (dirs.some((d) => !d)) throw new Error('guard.mjs: a frozen entry without a package path in package.json#size-limit')
const pnpm = process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm'
execFileSync(pnpm, ['-s', ...dirs.flatMap((d) => ['--filter', `./packages/${d}`]), 'build'], { cwd: repo, stdio: ['ignore', 'ignore', 'inherit'], shell: process.platform === 'win32' })
try {
  execFileSync(process.execPath, [join(import.meta.dirname, 'frozen.mjs')], { cwd: repo, stdio: ['ignore', 'inherit', 'inherit'] })
} catch {
  // (frozen.mjs has said which package grew, and by how much)
  console.error('guard: the push is stopped — a frozen package grew')
  process.exit(1)
}
