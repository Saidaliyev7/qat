// The frozen packages (DECISIONS D188): from Phase 8 on, core, the qat package, the router,
// @qatjs/resume, @qatjs/server and @qatjs/head accept only net-zero-or-negative changes. This compares
// size-limit's numbers with the baseline in frozen.json and fails on any byte added; a smaller
// number is fine, and `--update` lowers the baseline to it (it never raises one).
//
// A bug fix is the one exception (D326): when a fix, with its test, cannot be paid for in its
// package, `--raise "<name>" --reason "<what it fixes>"` raises that package's baseline to its
// size now and records it under `raised` in frozen.json — who reads the file sees every byte
// a fix added and why. It raises nothing else, and never for a feature.
//
//   node scripts/size/frozen.mjs [--update]      (run by `pnpm size`, after size-limit)
//   node scripts/size/frozen.mjs --raise "@qatjs/router" --reason "four routing fixes" 
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { measure } from './size.mjs'

const file = join(import.meta.dirname, 'frozen.json')
const base = JSON.parse(readFileSync(file, 'utf8'))
// (size.mjs's numbers: size-limit's, with every ignored package imported by a fixed short id
// — what a package's own code weighs, whatever the packages are called, D324)
const { config } = await measure({ cwd: join(import.meta.dirname, '../..') })
const now = Object.fromEntries(config.checks.map((/** @type {any} */ e) => [e.name, e.size]))
const arg = (/** @type {string} */ flag) => (process.argv.includes(flag) ? process.argv[process.argv.indexOf(flag) + 1] : undefined)
const raise = arg('--raise')
if (raise) {
  const reason = arg('--reason')
  if (!(raise in base.sizes)) throw new Error(`frozen.mjs --raise: no frozen package named "${raise}"`)
  if (!reason || reason.startsWith('--')) throw new Error('frozen.mjs --raise: give --reason "<the fix>" (a raise is for a bug fix with its test, never a feature)')
  if (now[raise] > base.sizes[raise]) {
    ;(base.raised ??= []).push({ name: raise, from: base.sizes[raise], to: now[raise], reason, date: new Date().toISOString().slice(0, 10) })
    base.sizes[raise] = now[raise]
    writeFileSync(file, JSON.stringify(base, null, 2) + '\n')
    console.log(`frozen.mjs: ${raise} raised to ${now[raise]} B for a fix: ${reason}`)
  } else console.log(`frozen.mjs: ${raise} did not grow (${now[raise]} B): nothing raised`)
}
const grew = []
for (const [name, size] of Object.entries(base.sizes)) {
  if (!(name in now)) throw new Error(`frozen.mjs: no size-limit entry named "${name}"`)
  if (now[name] > size) grew.push(`  ${name}: ${size} → ${now[name]} B (+${now[name] - size})`)
  else if (process.argv.includes('--update')) base.sizes[name] = now[name]
}
if (grew.length) {
  console.error(`A frozen package grew (D188: core, qat, router, @qatjs/resume, @qatjs/server and @qatjs/head take only net-zero-or-negative changes):\n${grew.join('\n')}\nPay for the bytes in the same package, or move the feature to a new entry point. If neither works, stop and report: no budget is borrowed. (A bug fix with its test that cannot be paid for: --raise with --reason, D326.)`)
  process.exit(1)
}
if (process.argv.includes('--update')) writeFileSync(file, JSON.stringify(base, null, 2) + '\n')
console.log(`frozen packages: none grew (${Object.keys(base.sizes).length} checked)`)
