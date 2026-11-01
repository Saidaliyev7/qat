// node compile.mjs <file.qx|tsx> [more…]: compiles each with packages/compiler and prints code + diagnostics
import { readFileSync } from 'node:fs'
import { pkg } from './setup.mjs'
const { compile } = await import(pkg('compiler/dist/index.js'))
for (const f of process.argv.slice(2)) {
  const src = readFileSync(f, 'utf8')
  const r = compile(src, { filename: f.split('/').pop() })
  console.log('=====', f)
  if (!process.env.QUIET) console.log(r.code)
  console.log('diagnostics:', JSON.stringify(r.diagnostics.map((d) => ({ code: d.code, severity: d.severity, line: d.line, message: d.message })), null, 1))
}
