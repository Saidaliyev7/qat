// Compile the fenced code block of a docs page that opens at (or after) a line.
// node snip.mjs <docs/page.md> <line> [--wrap] [--file name.qx] [--code]
// --wrap puts the block inside `export default function C() { ...; return <div/> }`
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
const root = new URL('../../../../', import.meta.url).pathname
const { compile } = await import(join(root, 'packages/compiler/dist/index.js'))
const [doc, lineArg] = process.argv.slice(2)
const lines = readFileSync(join(root, doc), 'utf8').split('\n')
let i = Number(lineArg) - 1
while (i < lines.length && !/^\s*```/.test(lines[i])) i++
const body = []
for (i++; i < lines.length && !/^\s*```/.test(lines[i]); i++) body.push(lines[i])
let src = body.join('\n')
const fi = process.argv.indexOf('--file')
let file = fi > 0 ? process.argv[fi + 1] : (/^\/\/\s*(\S+\.(?:qx|tsx|ts|js))/m.exec(src)?.[1] ?? 'snippet.qx')
if (process.argv.includes('--wrap')) src = `export default function C() {\n${src}\nreturn <div />\n}`
const out = join(root, 'reports/14-d/docs-audit/scratch-B/snips')
mkdirSync(out, { recursive: true })
writeFileSync(join(out, `${doc.replace(/\W/g, '_')}_${lineArg}_${file.split('/').pop()}`), src)
const r = compile(src, { filename: file.split('/').pop() })
console.log(`# ${doc}:${lineArg} as ${file}: ${r.diagnostics.length} diagnostics`)
for (const d of r.diagnostics) console.log('DIAG', d.severity, d.code, `${d.line}:${d.col}`, d.message.slice(0, 220))
if (process.argv.includes('--code')) console.log(r.code)
