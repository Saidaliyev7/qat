// The framework footprint of this app (Phase 3 DoD): the runtime code the shop's compiled modules
// import, bundled and gzipped on its own — core + deep + router + store + load (with what they
// pull in, e.g. @qatjs/core/schedule), and the rest of the first-party packages it uses.
import { compile, compileRoutes } from '@qatjs/compiler'
import { build } from 'esbuild'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'

const files = (d, out = []) => {
  for (const n of readdirSync(d)) {
    const p = join(d, n)
    statSync(p).isDirectory() ? files(p, out) : /\.(qx|tsx|js)$/.test(n) && !n.endsWith('.d.ts') && out.push(p)
  }
  return out
}
const used = new Map() // specifier → names
for (const f of files('src')) {
  const src = readFileSync(f, 'utf8')
  const code = /\.(qx|tsx)$/.test(f) ? compile(src, { filename: f }).code : f.endsWith('routes.js') ? compileRoutes(src, { filename: f }).code : src
  for (const m of code.matchAll(/^import\s+(?:\{([^}]*)\}\s+from\s+)?['"]((?:qat|@qatjs\/[\w-]+)(?:\/[\w/-]+)?)['"]/gm)) {
    const names = used.get(m[2]) ?? new Set()
    for (const n of (m[1] ?? '').split(',').map((x) => x.trim().split(/\s+as\s+/)[0]).filter(Boolean)) names.add(n)
    used.set(m[2], names)
  }
}
const size = async (specs) => {
  // (a name two entries both export, `form` from @qatjs/form and @qatjs/form/offline, is re-exported under an alias the second time)
  const seen = new Set()
  const as = (x) => (seen.has(x) ? `${x} as ${x}_${seen.size}` : (seen.add(x), x))
  const lines = specs.filter((s) => used.has(s)).map((s) => (used.get(s).size ? `export { ${[...used.get(s)].map(as).join(', ')} } from '${s}'` : `import '${s}'`))
  const r = await build({ stdin: { contents: lines.join('\n'), resolveDir: process.cwd(), loader: 'js' }, bundle: true, minify: true, format: 'esm', write: false, logLevel: 'error' })
  return gzipSync(r.outputFiles[0].text, { level: 9 }).length
}
const typical = ['@qatjs/core', '@qatjs/core/deep', '@qatjs/core/deep/collections', '@qatjs/router', '@qatjs/store', '@qatjs/load']
const all = [...used.keys()]
for (const s of all) console.log(`  ${s.padEnd(22)} ${[...used.get(s)].join(', ')}`)
console.log(`typical app footprint (core + deep + router + store + load): ${(await size(typical)) / 1000} kB (budget 11 kB)`)
console.log(`everything the shop uses (+ form, head, …): ${(await size(all)) / 1000} kB (budget 15 kB)`)
