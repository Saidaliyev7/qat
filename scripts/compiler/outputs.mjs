// The compiler's output for every component of the repository, under the option sets the
// toolchain compiles with (D347): what a change to the compiler's inside must leave as it was.
//
//   node scripts/compiler/outputs.mjs --write <file>     the outputs, as one JSON file
//   node scripts/compiler/outputs.mjs --against <file>   compile again and compare: the files that differ
//
// Tracked .qx files and the .tsx/.jsx files that import @qatjs/core — examples, qat/ui, templates,
// benchmarks, the tests' fixtures: about nine hundred sources, each under five option sets.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const root = join(import.meta.dirname, '../..')
const { compile } = await import(join(root, 'packages/compiler/dist/index.js'))
const SETS = {
  build: {},
  dev: { dev: true, hmr: true, program: true },
  resume: { resume: true, extractCss: true, program: true },
  later: { resume: 'later', extractCss: true },
  record: { record: 'src/x.qx', secrets: true, graph: true },
}
const files = execFileSync('git', ['ls-files', '--', '*.qx', '*.tsx', '*.jsx'], { cwd: root, encoding: 'utf8', maxBuffer: 1 << 28 })
  .split('\n')
  .filter(Boolean)
  .filter((f) => f.endsWith('.qx') || /@qatjs\/core/.test(readFileSync(join(root, f), 'utf8')))

function outputs() {
  /** @type {Record<string, string>} */ const out = {}
  for (const f of files) {
    const source = readFileSync(join(root, f), 'utf8')
    for (const [set, options] of Object.entries(SETS)) {
      let text
      try {
        const r = compile(source, { filename: f, ...options })
        text = JSON.stringify([r.code, r.css, r.map?.mappings ?? null, r.diagnostics.map((d) => [d.code, d.severity, d.start, d.end, d.message])])
      } catch (e) {
        text = 'THROWS ' + /** @type {Error} */ (e).message
      }
      out[`${f} [${set}]`] = createHash('sha256').update(text).digest('hex').slice(0, 16)
    }
  }
  return out
}

const [mode, file] = process.argv.slice(2)
const now = outputs()
if (mode === '--write') {
  writeFileSync(file, JSON.stringify(now))
  console.log(`${Object.keys(now).length} outputs of ${files.length} files written`)
} else if (mode === '--against') {
  const before = JSON.parse(readFileSync(file, 'utf8'))
  const keys = new Set([...Object.keys(before), ...Object.keys(now)])
  const differ = [...keys].filter((k) => before[k] !== now[k])
  for (const k of differ.slice(0, 40)) console.log('differs:', k)
  console.log(`${differ.length} of ${keys.size} outputs differ`)
  if (differ.length) process.exitCode = 1
} else console.log('usage: outputs.mjs --write <file> | --against <file>')
