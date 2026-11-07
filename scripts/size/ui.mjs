// qat/ui's sizes (9b B2): each exported component, compiled, minified and gzipped, `qat` itself
// not counted (an app has it already), each measured in its own app (D241):
//   alone — the component with everything it uses from the set: what a lone `qatjs add` copies
//           (reported);
//   own   — alone less its app: the shared code it builds on (the core, the components it uses),
//           exactly what of them its bundle keeps (the gate).
// The limits are on `own`: 2 kB a component; the table and data grid 5 kB; a date picker 4 kB.
// `qatjs add` prints both, from the same function (`measure`, packages/toolchain/src/add.js).
//
//   node scripts/size/ui.mjs [--json]      (run by `pnpm size`)
import { readdirSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const root = join(import.meta.dirname, '../..')
const dir = join(root, 'packages/ui/components')

/** the limit of a component by name (bytes, gzip) */
export const limitOf = (name) => (/^(Table|DataGrid)$/.test(name) ? 5000 : /Picker$/.test(name) ? 4000 : 2000)

/** every exported component's sizes (own, the gate; alone, reported), measured as `qatjs add` prints them (D241) */
export async function sizes() {
  const { measure } = await import(pathToFileURL(join(root, 'packages/toolchain/src/add.js')).href)
  const rows = []
  for (const folder of readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory() && !d.name.startsWith('_'))) {
    for (const f of readdirSync(join(dir, folder.name)).filter((f) => f.endsWith('.qx'))) {
      for (const m of await measure(join(dir, folder.name, f))) rows.push({ name: m.name, file: `${folder.name}/${f}`, alone: m.alone, bytes: m.own, limit: limitOf(m.name) })
    }
  }
  return rows
}

if (process.argv[1] === import.meta.filename) {
  const rows = await sizes()
  if (process.argv.includes('--json')) console.log(JSON.stringify(rows, null, 2))
  else for (const r of rows) console.log(`${r.name.padEnd(16)} own ${String(r.bytes).padStart(5)} B / ${r.limit} B   alone ${String(r.alone).padStart(5)} B   ${r.file}`)
  const over = rows.filter((r) => r.bytes > r.limit)
  if (over.length) {
    console.error(`qat/ui: over its limit (gzip, own code, qat not counted):\n${over.map((r) => `  ${r.name}: ${r.bytes} B > ${r.limit} B`).join('\n')}`)
    process.exit(1)
  }
}
