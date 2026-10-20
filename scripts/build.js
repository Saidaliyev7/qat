// Builds every entry of packages/<name>: src/<entry>.ts → dist/<entry>.js (ESM, readable, internal
// `_props` mangled consistently) and dist/<entry>.min.js (what size-limit measures).
// Entries are read from package.json "exports". Shared code is split into chunks.
import { build } from 'esbuild'
import { readFileSync, rmSync } from 'node:fs'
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
  external: [...Object.keys(pkg.peerDependencies || {}).flatMap((d) => [d, d + '/*']), 'node:*'],
  logLevel: 'warning',
}
rmSync(dir + 'dist', { recursive: true, force: true })
await build({ ...common, outdir: dir + 'dist' })
// what ships: dev-only branches (`import.meta.env.DEV`) are removed
await build({ ...common, outdir: dir + 'dist/min', minify: true, define: { 'import.meta.env.DEV': 'false' } })
