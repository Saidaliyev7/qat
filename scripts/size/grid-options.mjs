// DataGrid's options (Phase 11a A2, D294): each module's own size — minified, gzipped, `qat` and the
// components it mounts (Menu) not counted: what an app adds by putting it in `use` — beside the
// headless core's (DataGrid's `own`, gated by ui.mjs at 5 kB). Reported, not gated (each option is
// imported only when used).
//   node scripts/size/grid-options.mjs [--json]
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { build } from 'esbuild'

const dir = join(import.meta.dirname, '../../packages/ui/components/grid')
const OPTIONS = ['reorder', 'pin', 'visibility', 'group', 'facets', 'sort', 'density', 'format', 'csv']
const rows = []
for (const name of OPTIONS) {
  const r = await build({ entryPoints: [join(dir, `${name}.ts`)], bundle: true, minify: true, format: 'esm', write: false, logLevel: 'silent', external: ['@qatjs/core', '@qatjs/core/*', '../menu/menu.qx'] })
  rows.push({ option: name, bytes: gzipSync(r.outputFiles[0].contents, { level: 9 }).length })
}
if (process.argv.includes('--json')) console.log(JSON.stringify(rows, null, 2))
else for (const r of rows) console.log(`${r.option.padEnd(11)} ${String(r.bytes).padStart(5)} B`)
