// The public surface check (11b B1, D299): a pull request that removes an exported name from a
// published package's entry point, or from a qat/ui file, fails unless a ledger entry lists it
// (`exports` in packages/toolchain/upgrade-ledger.json); any change asks for the file to be written
// again, so the next one is seen. By signature too (Phase 12 A6, D309): surface-types.json holds
// each name's type, a change is printed as a `.d.ts` diff per entry point, and a name whose
// signature changed needs a ledger entry listing it, as a removed one does. Run by
// packages/toolchain/test/surface.test.ts in CI.
//
//   node scripts/upgrade/surface.mjs [--update]
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { dtsDiff, signatureChanges, signatures } from '../../packages/toolchain/src/upgrade/signatures.js'
import { changes, surface, unledgered } from '../../packages/toolchain/src/upgrade/surface.js'

const root = join(import.meta.dirname, '../..')
const file = join(root, 'packages/toolchain/surface.json')
const typesFile = join(root, 'packages/toolchain/surface-types.json')
const now = surface(root)
const types = signatures(root)
if (process.argv.includes('--update')) {
  writeFileSync(file, JSON.stringify({ $comment: 'Written by scripts/upgrade/surface.mjs --update: every public entry point and qat/ui file, and the names it exports. A name that goes needs an upgrade-ledger.json entry listing it (exports).', surface: now }, null, 1) + '\n')
  writeFileSync(typesFile, JSON.stringify({ $comment: "Written by scripts/upgrade/surface.mjs --update: each public entry point's names and their types, as TypeScript's checker writes them. A name whose type changes needs an upgrade-ledger.json entry listing it (exports): kind addition when old code still compiles.", signatures: types }, null, 1) + '\n')
  console.log(`surface.json: ${Object.keys(now).length} entries; surface-types.json: ${Object.values(types).reduce((n, x) => n + Object.keys(x).length, 0)} signatures`)
  process.exit(0)
}
const before = JSON.parse(readFileSync(file, 'utf8')).surface
const { removed, added } = changes(before, now)
const changed = signatureChanges(JSON.parse(readFileSync(typesFile, 'utf8')).signatures, types)
const ledger = JSON.parse(readFileSync(join(root, 'packages/toolchain/upgrade-ledger.json'), 'utf8'))
const missing = unledgered(removed, ledger)
const unlisted = unledgered(changed.map((x) => x.id), ledger)
if (changed.length) console.error(dtsDiff(changed) + '\n')
if (missing.length) console.error(`public names removed with no ledger entry (add one to packages/toolchain/upgrade-ledger.json, listing them in "exports", with how to adapt and its codemod):\n  ${missing.join('\n  ')}`)
if (unlisted.length) console.error(`public signatures changed with no ledger entry (list them in an entry's "exports": kind addition when old code still compiles, breaking with its codemod when it does not):\n  ${unlisted.join('\n  ')}`)
if (removed.length || added.length || changed.length) console.error(`the public surface changed (${removed.length} removed, ${added.length} added, ${changed.length} signatures changed): node scripts/upgrade/surface.mjs --update`)
process.exit(missing.length || unlisted.length || removed.length || added.length || changed.length ? 1 : 0)
