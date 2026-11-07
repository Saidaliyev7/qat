// The frozen packages (DECISIONS D188): from Phase 8 on, core, the qat package, the router,
// @qatjs/resume, @qatjs/server and @qatjs/head accept only net-zero-or-negative changes. This compares
// size-limit's numbers with the baseline in frozen.json and fails on any byte added; a smaller
// number is fine, and `--update` lowers the baseline to it (it never raises one).
//
//   node scripts/size/frozen.mjs [--update]      (run by `pnpm size`, after size-limit)
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { measure } from './size.mjs'

const file = join(import.meta.dirname, 'frozen.json')
const base = JSON.parse(readFileSync(file, 'utf8'))
// (size.mjs's numbers: size-limit's, with every ignored package imported by a fixed short id
// — what a package's own code weighs, whatever the packages are called, D324)
const { config } = await measure({ cwd: join(import.meta.dirname, '../..') })
const now = Object.fromEntries(config.checks.map((/** @type {any} */ e) => [e.name, e.size]))
const grew = []
for (const [name, size] of Object.entries(base.sizes)) {
  if (!(name in now)) throw new Error(`frozen.mjs: no size-limit entry named "${name}"`)
  if (now[name] > size) grew.push(`  ${name}: ${size} → ${now[name]} B (+${now[name] - size})`)
  else if (process.argv.includes('--update')) base.sizes[name] = now[name]
}
if (grew.length) {
  console.error(`A frozen package grew (D188: core, qat, router, @qatjs/resume, @qatjs/server and @qatjs/head take only net-zero-or-negative changes):\n${grew.join('\n')}\nPay for the bytes in the same package, or move the feature to a new entry point. If neither works, stop and report: no budget is borrowed.`)
  process.exit(1)
}
if (process.argv.includes('--update')) writeFileSync(file, JSON.stringify(base, null, 2) + '\n')
console.log(`frozen packages: none grew (${Object.keys(base.sizes).length} checked)`)
