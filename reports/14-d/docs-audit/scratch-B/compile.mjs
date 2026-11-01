// Compile a snippet file: node compile.mjs <file> [--code]
import { readFileSync } from 'node:fs'
import { basename } from 'node:path'
const { compile } = await import(new URL('../../../../packages/compiler/dist/index.js', import.meta.url).href)
const file = process.argv[2]
const r = compile(readFileSync(file, 'utf8'), { filename: basename(file) })
for (const d of r.diagnostics) console.log('DIAG', d.severity, d.code, `${d.line}:${d.col}`, d.message.slice(0, 200))
if (process.argv.includes('--code')) console.log(r.code)
