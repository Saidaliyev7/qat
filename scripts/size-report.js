// Per-module size report for a package: node scripts/size-report.js qat
import { build } from 'esbuild'
import { readdirSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import { fileURLToPath } from 'node:url'

const dir = fileURLToPath(new URL(`../packages/${process.argv[2]}/src/`, import.meta.url))
const mods = readdirSync(dir).filter((f) => f.endsWith('.ts') && f !== 'index.ts')
let total = 0
for (const m of mods) {
  const r = await build({
    entryPoints: [dir + m],
    bundle: true,
    write: false,
    minify: true,
    format: 'esm',
    mangleProps: /^_[a-z]/,
    plugins: [{ name: 'ext', setup: (b) => b.onResolve({ filter: /^\.\// }, (a) => (a.importer.endsWith(m) ? { path: a.path, external: true } : undefined)) }],
  })
  const code = r.outputFiles[0].text
  const gz = gzipSync(code, { level: 9 }).length
  total += gz
  console.log(m.padEnd(16), String(code.length).padStart(6), String(gz).padStart(6))
}
console.log('sum (gz, separately)'.padEnd(23), String(total).padStart(6))
