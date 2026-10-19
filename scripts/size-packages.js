// gzip size of first-party packages on top of the qat runtime (qat and other packages external):
// node scripts/size-packages.js [load store router …]
import { build } from 'esbuild'
import { existsSync, readFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'

const names = process.argv.slice(2).length ? process.argv.slice(2) : ['load', 'store', 'router', 'form', 'head']
for (const name of names) {
  const dir = `packages/${name}/`
  if (!existsSync(dir + 'package.json')) continue
  const pkg = JSON.parse(readFileSync(dir + 'package.json', 'utf8'))
  for (const [sub, e] of Object.entries(pkg.exports)) {
    const file = dir + 'dist/min/' + e.default.replace('./dist/', '')
    const r = await build({ entryPoints: [file], bundle: true, minify: true, format: 'esm', write: false, external: ['qat', 'qat/*', '@qat/*'], logLevel: 'error' })
    console.log((pkg.name + sub.slice(1)).padEnd(24), gzipSync(r.outputFiles[0].text, { level: 9 }).length, 'B')
  }
}
