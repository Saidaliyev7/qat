// After `pnpm build` in every workflow (D232): every package with a build script has the files its
// `exports` name, so a build that matched nothing — or skipped a package — fails the job instead of
// passing green (the first Windows runs built no package and exited 0: cmd.exe kept the filter's
// quotes). Prints "built N packages".
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

const repo = join(import.meta.dirname, '../..')
const missing = []
let n = 0
for (const name of readdirSync(join(repo, 'packages'))) {
  const file = join(repo, 'packages', name, 'package.json')
  if (!existsSync(file)) continue
  const pkg = JSON.parse(readFileSync(file, 'utf8'))
  if (!pkg.scripts?.build) continue
  n++
  /** every file an `exports` entry names under dist/ (types and code alike) */
  const files = new Set()
  const walk = (/** @type {unknown} */ e) => (typeof e === 'string' ? e.startsWith('./dist/') && !e.includes('*') && files.add(e) : e && typeof e === 'object' && Object.values(e).forEach(walk))
  walk(pkg.exports ?? {})
  if (!files.size && !existsSync(join(repo, 'packages', name, 'dist'))) missing.push(`${pkg.name}: no dist/`)
  for (const f of files) if (!existsSync(join(repo, 'packages', name, f))) missing.push(`${pkg.name}: ${f}`)
}
if (!n) missing.push('no package has a build script (wrong directory?)')
if (missing.length) {
  console.error(`built.mjs: the build is incomplete —\n  ${missing.join('\n  ')}`)
  process.exit(1)
}
console.log(`built ${n} packages`)
