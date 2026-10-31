// The public surface check (11b B1, D299): a pull request that removes an exported name from a
// published package's entry point, or from a qat/ui file, fails unless a ledger entry lists it
// (`exports` in packages/toolchain/upgrade-ledger.json); any change asks for the file to be written
// again, so the next one is seen. Run by packages/toolchain/test/surface.test.ts in CI.
//
//   node scripts/upgrade/surface.mjs [--update]
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { changes, surface, unledgered } from '../../packages/toolchain/src/upgrade/surface.js'

const root = join(import.meta.dirname, '../..')
const file = join(root, 'packages/toolchain/surface.json')
const now = surface(root)
if (process.argv.includes('--update')) {
  writeFileSync(file, JSON.stringify({ $comment: 'Written by scripts/upgrade/surface.mjs --update: every public entry point and qat/ui file, and the names it exports. A name that goes needs an upgrade-ledger.json entry listing it (exports).', surface: now }, null, 1) + '\n')
  console.log(`surface.json: ${Object.keys(now).length} entries`)
  process.exit(0)
}
const before = JSON.parse(readFileSync(file, 'utf8')).surface
const { removed, added } = changes(before, now)
const missing = unledgered(removed, JSON.parse(readFileSync(join(root, 'packages/toolchain/upgrade-ledger.json'), 'utf8')))
if (missing.length) console.error(`public names removed with no ledger entry (add one to packages/toolchain/upgrade-ledger.json, listing them in "exports", with how to adapt and its codemod):\n  ${missing.join('\n  ')}`)
if (removed.length || added.length) console.error(`the public surface changed (${removed.length} removed, ${added.length} added): node scripts/upgrade/surface.mjs --update`)
process.exit(missing.length || removed.length || added.length ? 1 : 0)
