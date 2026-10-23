// Builds every entry of packages/<name>: src/<entry>.ts → dist/<entry>.js (ESM, readable, internal
// `_props` mangled consistently) and dist/<entry>.min.js (what size-limit measures).
// Entries are read from package.json "exports". Shared code is split into chunks.
import { build } from 'esbuild'
import { existsSync, readFileSync, rmSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const name = process.argv[2]
const dir = fileURLToPath(new URL(`../packages/${name}/`, import.meta.url))
const pkg = JSON.parse(readFileSync(dir + 'package.json', 'utf8'))
const entries = Object.values(pkg.exports)
  .filter((e) => e.default.startsWith('./dist/')) // types-only entries (jsx-runtime) are not built
  .map((e) => dir + 'src/' + e.default.replace('./dist/', '').replace(/\.js$/, '.ts'))
const common = {
  entryPoints: entries,
  bundle: true,
  splitting: true,
  format: 'esm',
  target: 'es2022',
  platform: 'neutral',
  mangleProps: /^_[a-z]/,
  // (an entry importing the package's own name keeps it external: `@qat/form/contract` adds no byte to `@qat/form`)
  external: [...Object.keys(pkg.peerDependencies || {}).flatMap((d) => [d, d + '/*']), pkg.name, 'node:*'],
  logLevel: 'warning',
}
// core trimming (packages/qat/units.json): dist/ and dist/min/ are the full core (every unit flag
// at its full value, folded away); dist/units/ keeps the flags free for `qat compress` to define
const flags = existsSync(dir + 'units.json') ? JSON.parse(readFileSync(dir + 'units.json', 'utf8')).flags : null
const full = Object.fromEntries(Object.entries(flags ?? {}).map(([k, v]) => [k, JSON.stringify(v)]))
rmSync(dir + 'dist', { recursive: true, force: true })
await build({ ...common, outdir: dir + 'dist', define: full })
// what ships: dev-only branches (`import.meta.env.DEV`) are removed
await build({ ...common, outdir: dir + 'dist/min', minify: true, define: { ...full, 'import.meta.env.DEV': 'false' } })
if (flags) await build({ ...common, outdir: dir + 'dist/units' })
