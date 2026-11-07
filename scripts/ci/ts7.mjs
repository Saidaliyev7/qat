// The TypeScript 7 dimension of CI (D121): a user project on TypeScript 7 is checked by the native
// compiler. The repository itself builds with TypeScript 6 (tsc for declarations; @qatjs/language
// depends on typescript-6), so "TS 7" here means examples/shop as a TS 7 project:
//
//   1. `qatjs check examples/shop --json` with the shop's own TypeScript 6 — the reference
//   2. examples/shop/node_modules/typescript pointed at TypeScript 7.0.2 — the copy the lockfile
//      already pins for @qatjs/language (devDependency `typescript-7`), as
//      packages/language/test/ts7.test.ts links it. No `pnpm add`: nothing is downloaded or
//      re-resolved, package.json and the lockfile stay as they are, and the same TS 7 is used
//      on every run and every platform.
//   3. `qatjs check` again: the shop must resolve TypeScript 7, and report what TypeScript 6 reported
//      (it is clean: none), and a copy with one type error must get the same error, file, line,
//      column and code from both — so the native path is shown to find errors, not just none.
//   4. the shop's TypeScript 6 link is put back, whatever happened.
//
// Usage (after `pnpm install && pnpm build`): node scripts/ci/ts7.mjs
import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, realpathSync, renameSync, rmSync, rmdirSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const repo = join(import.meta.dirname, '../..')
const qat = join(repo, 'packages/toolchain/bin/qatjs.js')
const shop = join(repo, 'examples/shop')
const link = join(shop, 'node_modules/typescript')
const saved = link + '.ts6'
const ts7 = realpathSync(join(repo, 'packages/language/node_modules/typescript-7'))
// a copy of the shop with one type error (examples/shop/.out is ignored by git; its node_modules
// resolve from examples/shop's, so it sees whichever TypeScript the shop has)
const probe = join(shop, '.out/ts7-probe')

/** the major version of the TypeScript `dir` resolves (in a child process: this one's resolution cache would answer from before the switch) */
const major = (/** @type {string} */ dir) =>
  Number(execFileSync(process.execPath, ['-e', `process.stdout.write(require(require.resolve('typescript/package.json', { paths: [${JSON.stringify(dir)}] })).version)`], { encoding: 'utf8' }).split('.')[0])
/** `qatjs check --json` → "file:line:col code" per diagnostic (exit code 1 = errors found, still JSON) */
function check(/** @type {string} */ dir) {
  let out
  try {
    out = execFileSync(process.execPath, [qat, 'check', dir, '--json'], { encoding: 'utf8', maxBuffer: 64 << 20 })
  } catch (e) {
    out = /** @type {any} */ (e).stdout
    if (!out) throw e
  }
  // (v1: `{ $schema, version, diagnostics }`; v0 was the array)
  const json = JSON.parse(out.includes('"$schema"') ? out.slice(out.indexOf('{')) : out.slice(out.indexOf('[')))
  return (Array.isArray(json) ? json : json.diagnostics)
    .map((/** @type {any} */ d) => `${d.file}:${d.line}:${d.col} ${d.code}`)
    .sort()
}
/** remove a directory link (a junction on Windows) without following it */
function unlink(/** @type {string} */ p) {
  try {
    unlinkSync(p)
  } catch {
    rmdirSync(p)
  }
}
const same = (/** @type {string[]} */ a, /** @type {string[]} */ b) => a.length === b.length && a.every((x, i) => x === b[i])

rmSync(probe, { recursive: true, force: true })
mkdirSync(probe, { recursive: true })
for (const f of ['package.json', 'tsconfig.json', 'index.html', 'src']) if (existsSync(join(shop, f))) cpSync(join(shop, f), join(probe, f), { recursive: true })
writeFileSync(join(probe, 'src/ts7-probe.qx'), `export default function Probe() {\n  let n: number = 'not a number'\n  return <p>{n}</p>\n}\n`)

const failures = []
if (major(shop) !== 6) throw new Error(`examples/shop should start on TypeScript 6, it resolves ${major(shop)}`)
const shop6 = check(shop)
const probe6 = check(probe)
console.log(`TypeScript 6: shop ${shop6.length} diagnostics; probe ${probe6.join(', ') || 'none'}`)
if (!probe6.some((d) => d.includes('ts7-probe.qx') && d.endsWith('TS2322'))) failures.push(`TypeScript 6 did not report the probe's TS2322: ${probe6.join(', ')}`)

renameSync(link, saved)
try {
  symlinkSync(ts7, link, 'junction') // ('junction': a directory link Windows creates without admin rights; ignored elsewhere)
  if (major(shop) !== 7) throw new Error(`examples/shop resolves TypeScript ${major(shop)} after the switch, not 7`)
  const shop7 = check(shop)
  const probe7 = check(probe)
  console.log(`TypeScript 7: shop ${shop7.length} diagnostics; probe ${probe7.join(', ') || 'none'}`)
  if (!same(shop7, shop6)) failures.push(`examples/shop: TypeScript 7 reports\n  ${shop7.join('\n  ')}\nTypeScript 6 reports\n  ${shop6.join('\n  ')}`)
  if (!same(probe7, probe6)) failures.push(`probe: TypeScript 7 reports ${probe7.join(', ')}; TypeScript 6 ${probe6.join(', ')}`)
} finally {
  if (existsSync(link)) unlink(link)
  renameSync(saved, link)
  rmSync(probe, { recursive: true, force: true })
}
if (major(shop) !== 6) failures.push('examples/shop was not put back on TypeScript 6')
if (failures.length) {
  console.error('\nts7: ' + failures.join('\n\n'))
  process.exit(1)
}
console.log('ts7: qatjs check on examples/shop agrees under TypeScript 6 and 7')
