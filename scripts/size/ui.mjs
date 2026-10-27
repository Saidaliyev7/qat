// qat/ui's sizes (9b B2): each exported component, compiled, minified and gzipped, `qat` itself
// not counted (an app has it already). Two numbers (D239):
//   alone — the component with everything it imports from the set: what a lone `qat add` copies;
//   own   — what it adds over the qat/ui code it imports: the shared core (_core, paid once by an
//           app, as qat is) and the components it builds on (each on its own line).
// The limits are on `own`: 2 kB a component; the table and data grid 5 kB; a date picker 4 kB.
// `qat add` prints the alone number of what it copies.
//
//   node scripts/size/ui.mjs [--json]      (run by `pnpm size`)
import { readFileSync, readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { build } from 'esbuild'

const root = join(import.meta.dirname, '../..')
const dir = join(root, 'packages/ui/components')
const { compile } = await import(join(root, 'packages/compiler/dist/index.js'))

/** the limit of a component by name (bytes, gzip) */
export const limitOf = (name) => (/^(Table|DataGrid)$/.test(name) ? 5000 : /Picker$/.test(name) ? 4000 : 2000)

/** the exports of a component file (from its .qx source) */
const exportsOf = (src) => [...src.matchAll(/^export (?:default )?function ([A-Z]\w*)/gm)].map((m) => [m[1], /^export default/.test(m[0])])

/** esbuild over .qx: compiled by @qat/compiler, CSS left out, qat external */
const qx = {
  name: 'qx',
  setup(b) {
    b.onResolve({ filter: /^qat(\/|$)/ }, (a) => ({ path: a.path, external: true }))
    b.onResolve({ filter: /\.css$/ }, () => ({ path: 'css', namespace: 'empty' }))
    b.onLoad({ filter: /.*/, namespace: 'empty' }, () => ({ contents: '', loader: 'js' }))
    b.onLoad({ filter: /\.qx$/ }, (a) => ({ contents: compile(readFileSync(a.path, 'utf8'), { filename: a.path }).code, loader: 'js', resolveDir: dirname(a.path) }))
  },
}

/** every exported component's gzip size: [{ name, file, bytes, limit }] */
export async function sizes() {
  const rows = []
  for (const folder of readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory() && !d.name.startsWith('_'))) {
    for (const f of readdirSync(join(dir, folder.name)).filter((f) => f.endsWith('.qx'))) {
      const file = join(dir, folder.name, f)
      for (const [name, isDefault] of exportsOf(readFileSync(file, 'utf8'))) {
        const r = await build({
          stdin: { contents: `export { ${isDefault ? 'default' : name} } from ${JSON.stringify(file)}`, resolveDir: dir, loader: 'js' },
          bundle: true,
          minify: true,
          format: 'esm',
          write: false,
          plugins: [qx],
          logLevel: 'silent',
        })
        const alone = gzipSync(r.outputFiles[0].contents, { level: 9 }).length
        // (what it imports from the set, alone: the same names from the same files)
        const deps = [...readFileSync(file, 'utf8').matchAll(/^import (\w+)?,? ?(?:\{([^}]+)\})? from '(\.\.?\/[^']+)'/gm)].flatMap(([, def, names = '', from]) => {
          const list = [def ? `default as _${def}` : '', ...names.split(',').map((n) => n.trim()).filter((n) => n && !n.startsWith('type '))].filter(Boolean)
          return list.length ? [`export { ${list.join(', ')} } from ${JSON.stringify(join(dirname(file), from))}`] : []
        })
        const base = deps.length ? await build({ stdin: { contents: deps.join('\n'), resolveDir: dir, loader: 'js' }, bundle: true, minify: true, format: 'esm', write: false, plugins: [qx], logLevel: 'silent' }) : null
        const shared = base ? gzipSync(base.outputFiles[0].contents, { level: 9 }).length : 0
        rows.push({ name, file: `${folder.name}/${f}`, alone, bytes: alone - shared, limit: limitOf(name) })
      }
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
