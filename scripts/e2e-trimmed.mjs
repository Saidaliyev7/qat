// Core trimming (additions §6.2): every example's Playwright suite against its `qatjs compress`
// build, whose runtime core keeps only the units the app uses. Each built app's dist/core.json must
// show a trimmed core (units removed), so a suite that passes ran on the trimmed core.
//
//   node scripts/e2e-trimmed.mjs [example …]     (default: all; federation needs Node 24 on PATH)
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const root = join(import.meta.dirname, '..')
/** example → its suite against the compress build: the env that selects it, the dist/ dirs it builds */
const SUITES = {
  shop: { env: { QAT_SERVER: 'preview' }, dists: ['dist'] },
  plugins: { env: { QAT_SERVER: 'preview' }, dists: ['dist'] },
  'router-cases': { env: { QAT_SERVER: 'preview' }, dists: ['dist'] },
  'ui-gallery': { env: { QAT_SERVER: 'preview' }, dists: ['dist'] },
  docs: { env: {}, dists: ['dist'] },
  // (the full build and the officer audience's: both trimmed, the officer's further)
  'bundle-cases': { env: {}, dists: ['dist', 'dist/officer'] },
  // (the shell's core is the union of every remote's qat.json `uses`; remotes share it)
  federation: { env: {}, dists: ['shell/dist'] },
  // (the playground runs the browser compiler, not a compress build: nothing to trim)
}
const only = process.argv.slice(2)
let failed = 0
for (const [name, s] of Object.entries(SUITES)) {
  if (only.length && !only.includes(name)) continue
  const dir = join(root, 'examples', name)
  console.log(`\n== ${name}`)
  const r = spawnSync('npx', ['playwright', 'test', '--reporter=line'], { cwd: dir, stdio: 'inherit', env: { ...process.env, ...s.env }, shell: process.platform === 'win32' }) // (npx is a .cmd shim on Windows)
  for (const d of s.dists) {
    const f = join(dir, d, 'core.json')
    const core = existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : null
    if (!core?.removed?.length) {
      console.log(`${name}: ${d}/core.json shows no trimmed core${core?.note ? ` (${core.note})` : ''}`)
      failed++
    } else console.log(`${name}: core ${core.gzip} B of ${core.full} B; removed ${core.removed.join(', ')}`)
  }
  if (r.status !== 0) failed++
}
process.exit(failed ? 1 : 0)
