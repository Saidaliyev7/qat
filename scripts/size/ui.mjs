// qat/ui's sizes (9b B2): each exported component, compiled, minified and gzipped, `qat` itself
// not counted (an app has it already), each measured in its own app (D241):
//   alone — the component with everything it uses from the set: what a lone `qat add` copies
//           (reported);
//   own   — alone less its app: the shared code it builds on (the core, the components it uses),
//           exactly what of them its bundle keeps (the gate).
// The limits are on `own`: 2 kB a component; the table and data grid 5 kB; a date picker 4 kB.
// `qat add` prints the alone number of what it copies.
//
//   node scripts/size/ui.mjs [--json]      (run by `pnpm size`)
import { readFileSync, readdirSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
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

const gz = (r) => gzipSync(r.outputFiles[0].contents, { level: 9 }).length
const bundle = (contents, o = {}) => build({ stdin: { contents, resolveDir: dir, loader: 'js' }, bundle: true, minify: true, format: 'esm', write: false, plugins: [qx], logLevel: 'silent', ...o })

/** the names a module of the set exports: [name, isDefault] (functions, consts, classes; `export { … }` lists) */
const exportsIn = (src) => [
  ...[...src.matchAll(/^export (default )?(?:async )?(?:function\*?|const|let|var|class) ([\w$]+)/gm)].map((m) => [m[2], !!m[1]]),
  ...[...src.matchAll(/^export \{([^}]+)\}(?! from)/gm)].flatMap((m) => m[1].split(',').map((x) => x.trim().split(/\s+as\s+/).pop()).filter((n) => n && !n.startsWith('type ')).map((n) => [n, n === 'default'])),
]

/**
 * Every exported component's gzip size, each measured in its own app (D241):
 *   alone — the component and what it uses, qat not counted (a lone `qat add` of it);
 *   own   — alone, less that app without it: the shared code it builds on (the core, the
 *           components it uses) — exactly the exports of other files its bundle keeps, no more.
 * A component is never measured with the other components of its file. own ≤ 0 is an error: the
 * method, not the component, would be wrong.
 */
export async function sizes() {
  const rows = []
  for (const folder of readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory() && !d.name.startsWith('_'))) {
    for (const f of readdirSync(join(dir, folder.name)).filter((f) => f.endsWith('.qx'))) {
      const file = join(dir, folder.name, f)
      for (const [name, isDefault] of exportsOf(readFileSync(file, 'utf8'))) {
        const entry = `export { ${isDefault ? 'default' : name} } from ${JSON.stringify(file)}`
        const alone = gz(await bundle(entry))
        // (what of the other files survives in its bundle: read unminified, names kept, with the inputs it took)
        const plain = await bundle(entry, { minify: false, metafile: true })
        const text = new TextDecoder().decode(plain.outputFiles[0].contents)
        const deps = Object.keys(plain.metafile.inputs).map((p) => resolve(dir, '..', '..', '..', p)).filter((p) => p !== file && p.startsWith(dir) && /\.(qx|ts|js)$/.test(p))
        const kept = deps.flatMap((d) => {
          const names = exportsIn(readFileSync(d, 'utf8')).filter(([n]) => new RegExp(`\\b(?:function\\*?|class|var|let|const) ${n.replace(/\$/g, '\\$')}\\d*\\b`).test(text))
          return names.length ? [`export { ${names.map(([n, def], k) => `${def ? 'default' : n} as _${deps.indexOf(d)}_${k}`).join(', ')} } from ${JSON.stringify(d)}`] : []
        })
        const app = kept.length ? gz(await bundle(kept.join('\n'))) : 0
        const own = alone - app
        if (own <= 0) throw new Error(`qat/ui sizes: ${name} (${folder.name}/${f}) measures ${own} B over its app — the measurement is wrong`)
        rows.push({ name, file: `${folder.name}/${f}`, alone, bytes: own, limit: limitOf(name) })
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
