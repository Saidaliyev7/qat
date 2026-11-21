// The repository's own components through its own formatter (D346): `node scripts/format.mjs`
// writes them, `--check` only says which are not as the formatter would write them (exit 1).
// The examples, qat/ui and the templates `qatjs init` copies — what a reader of Qat reads as Qat.
// Not the tests' fixtures and corpora (written as they are on purpose), nor the benchmarks' sources.
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'

const root = join(import.meta.dirname, '..')
const prettier = createRequire(join(root, 'packages/prettier-plugin/'))('prettier')
const plugin = await import(join(root, 'packages/prettier-plugin/dist/index.js'))
/** the repository's style: no semicolons, single quotes, lines to 120 */
export const STYLE = { semi: false, singleQuote: true, printWidth: 120 }
const all = new Set(execFileSync('git', ['ls-files', '--', 'packages/ui'], { cwd: root, encoding: 'utf8', maxBuffer: 1 << 28 }).split('\n'))
export const files = () =>
  execFileSync('git', ['ls-files', '--', 'examples', 'packages/ui', 'packages/toolchain/templates'], { cwd: root, encoding: 'utf8', maxBuffer: 1 << 28 })
    .split('\n')
    // (and qat/ui's .tsx twins: the same component on the other surface, through Prettier's own TypeScript printer)
    // (not the landing page's exhibit: its lines are counted on the page, beside React's)
    .filter((f) => f !== 'examples/docs/src/home/Bill.qx')
    .filter((f) => f.endsWith('.qx') || (/^packages\/ui\/components\/.*\.tsx$/.test(f) && all.has(f.replace(/\.tsx$/, '.qx'))))

if (process.argv[1] === import.meta.filename) {
  const check = process.argv.includes('--check')
  let changed = 0
  for (const f of files()) {
    const source = readFileSync(join(root, f), 'utf8')
    const out = await prettier.format(source, f.endsWith('.qx') ? { ...STYLE, parser: 'qx', plugins: [plugin], filepath: f } : { ...STYLE, parser: 'typescript', filepath: f })
    if (out === source) continue
    changed++
    if (check) console.log(f)
    else writeFileSync(join(root, f), out)
  }
  console.log(check ? `${changed} of ${files().length} files are not formatted` : `formatted ${changed} of ${files().length} files`)
  if (check && changed) process.exitCode = 1
}
