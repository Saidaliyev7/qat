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
// (an entry that imports the package's own name is built on its own: it is over the package, not
// a part of it, and joining the split would move the other entries' bytes — `@qatjs/core/i18n`,
// `@qatjs/form/contract`)
// (an import statement, not a comment's example: `@qatjs/server`'s docs mention its own name)
const own = (f) => new RegExp(`^import [^\\n]* from '${pkg.name.replace(/[/@]/g, '\\$&')}'`, 'm').test(readFileSync(f, 'utf8'))
// (and an entry that says so on a line of its own — `// (built apart: …)` — is built alone: it shares
// no code, and in the split build its text would still change how the shared chunks are minified —
// a byte of the core for a name in `@qatjs/core/invariant`, Phase 10 A2)
const leaf = (f) => /^\/\/ \(built apart: /m.test(readFileSync(f, 'utf8'))
const apart = entries.filter((f) => own(f) || leaf(f))
const common = {
  entryPoints: entries.filter((f) => !own(f) && !leaf(f)),
  bundle: true,
  splitting: true,
  format: 'esm',
  target: 'es2022',
  platform: 'neutral',
  mangleProps: /^_[a-z]/,
  // (an entry importing the package's own name keeps it external: `@qatjs/form/contract` adds no byte to `@qatjs/form`)
  // (and its dependencies: a server package's — `ws` for @qatjs/sync-server — are installed with it)
  external: [...Object.keys({ ...pkg.peerDependencies, ...pkg.dependencies }).flatMap((d) => [d, d + '/*']), pkg.name, 'node:*'],
  logLevel: 'warning',
}
// core trimming (packages/qat/units.json): dist/ and dist/min/ are the full core (every unit flag
// at its full value, folded away); dist/units/ keeps the flags free for `qatjs compress` to define
const flags = existsSync(dir + 'units.json') ? JSON.parse(readFileSync(dir + 'units.json', 'utf8')).flags : null
const full = Object.fromEntries(Object.entries(flags ?? {}).map(([k, v]) => [k, JSON.stringify(v)]))
rmSync(dir + 'dist', { recursive: true, force: true })
await build({ ...common, outdir: dir + 'dist', define: full })
// what ships: dev-only branches (`import.meta.env.DEV`) are removed
await build({ ...common, outdir: dir + 'dist/min', minify: true, define: { ...full, 'import.meta.env.DEV': 'false' } })
for (const f of apart) {
  await build({ ...common, entryPoints: [f], splitting: false, outdir: dir + 'dist', define: full })
  await build({ ...common, entryPoints: [f], splitting: false, outdir: dir + 'dist/min', minify: true, define: { ...full, 'import.meta.env.DEV': 'false' } })
  if (flags) await build({ ...common, entryPoints: [f], splitting: false, outdir: dir + 'dist/units' })
}
if (flags) await build({ ...common, outdir: dir + 'dist/units' })
