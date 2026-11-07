// Incremental gzip cost of each qat entry point on top of the core: node scripts/size-entries.js
import { build } from 'esbuild'
import { gzipSync } from 'node:zlib'
import { readFileSync } from 'node:fs'

const dir = 'packages/qat/dist/min/'
const pkg = JSON.parse(readFileSync('packages/qat/package.json', 'utf8'))
const size = async (lines) => {
  const r = await build({ stdin: { contents: lines.join('\n'), resolveDir: '.', loader: 'js' }, bundle: true, write: false, minify: true, format: 'esm', logLevel: 'error' })
  return gzipSync(r.outputFiles[0].text, { level: 9 }).length
}
// (types-only entries like ./jsx-runtime ship no code)
const entries = Object.keys(pkg.exports).filter((k) => k !== '.' && pkg.exports[k].default.startsWith('./dist/')).map((k) => [k, './' + dir + pkg.exports[k].default.replace('./dist/', '')])
const line = (f) => (f.includes('collections') ? `import ${JSON.stringify(f)}` : `export * from ${JSON.stringify(f)}`)
const core = `export * from "./${dir}index.js"`
const base = await size([core])
console.log('qat (core)'.padEnd(26), base)
let all = [core]
for (const [name, f] of entries) {
  console.log(('@qatjs/core' + name.slice(1)).padEnd(26), '+' + ((await size([core, line(f)])) - base))
  all.push(line(f))
}
console.log('everything'.padEnd(26), await size(all))
