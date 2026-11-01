// Compile a snippet: node c.mjs <file> [filename]  — prints code + diagnostics
import { readFileSync } from 'node:fs'
const m = await import('../../../../packages/compiler/dist/index.js')
const src = readFileSync(process.argv[2], 'utf8')
const r = m.compile(src, { filename: process.argv[3] ?? process.argv[2] })
if (!process.argv.includes('--quiet')) console.log(r.code)
console.log('DIAG', JSON.stringify(r.diagnostics.map((d) => ({ code: d.code, sev: d.severity, msg: d.message, line: d.line ?? d.loc?.line })), null, 1))
if (r.css) console.log('CSS', r.css)
