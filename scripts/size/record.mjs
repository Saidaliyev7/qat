// The measured sizes of the main entries, written to sizes.json: a record, read by the docs site
// (examples/docs/plugins/docs.js) — not a gate. The gate is size-limit's budgets in package.json
// (`pnpm size`). Until D353 these fourteen entries were "frozen": any byte added failed the
// build and the push, and a fix had to be golfed in or raised by hand; a budget with room says
// what the freeze was for — the sizes stay small — without making a fix cost more than a feature.
//
//   node scripts/size/record.mjs      (pnpm size:record; after a change that moved a size)
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { measure } from './size.mjs'

const file = join(import.meta.dirname, 'sizes.json')
const record = JSON.parse(readFileSync(file, 'utf8'))
const { config } = await measure({ cwd: join(import.meta.dirname, '../..') })
const now = Object.fromEntries(config.checks.map((/** @type {any} */ e) => [e.name, e.size]))
for (const name of Object.keys(record.sizes)) {
  if (!(name in now)) throw new Error(`record.mjs: no size-limit entry named "${name}"`)
  if (now[name] !== record.sizes[name]) console.log(`${name}: ${record.sizes[name]} → ${now[name]} B`)
  record.sizes[name] = now[name]
}
writeFileSync(file, JSON.stringify(record, null, 2) + '\n')
