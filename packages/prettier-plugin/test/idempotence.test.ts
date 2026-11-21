// Unformatted inputs (and the repo's own .qx files): format(format(x)) === format(x), and the
// formatted file compiles to the same program (and the same scoped CSS) as the input.
import { execFileSync } from 'node:child_process'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { compiled, cssShape, errors, format, shape } from './helpers'
import { INPUTS } from './inputs'

const root = join(import.meta.dirname, '../../..')
// (node_modules is not entered: a recursive readdir followed workspace links into other packages'
// test output, which their tests delete while this one reads — ENOENT, now and then; nor are build
// and test outputs — dist, .out, test-results — which other tests write and delete meanwhile)
const repoFiles = (dir: string, out: string[] = []): string[] => {
  for (const e of readdirSync(join(root, dir), { withFileTypes: true })) {
    if (e.isDirectory() && !/^(node_modules|dist|\.out|test-results)$/.test(e.name)) repoFiles(join(dir, e.name), out)
    else if (e.isFile() && e.name.endsWith('.qx')) out.push(join(dir, e.name))
  }
  return out
}
// (the files git tracks, where there is a repository: the walk also found what other tests and the
// examples' servers write there for a moment — a deterministic build's copy, a gallery's copy of
// qat/ui — and read a file that was gone, D345)
const tracked = (): string[] | null => {
  try {
    const out = execFileSync('git', ['ls-files', '--', 'examples', 'packages/ui', 'benchmarks/js-framework-benchmark/src'], { cwd: root, encoding: 'utf8', maxBuffer: 1 << 28 })
    const list = out.split('\n').filter((f) => f.endsWith('.qx'))
    return list.length ? list : null
  } catch {
    return null
  }
}
const repo = (tracked() ?? [...repoFiles('examples'), ...repoFiles('packages/ui'), ...repoFiles('benchmarks/js-framework-benchmark/src')]).sort()

const cases: [string, () => string][] = [
  ...Object.entries(INPUTS).map(([name, src]) => [name, () => src] as [string, () => string]),
  ...repo.map((f) => [f, () => readFileSync(join(root, f), 'utf8')] as [string, () => string]),
]

const OPTION_SETS: Record<string, object> = {
  defaults: {},
  'tabs, single quotes, no semicolons, width 100': { useTabs: true, singleQuote: true, jsxSingleQuote: true, semi: false, printWidth: 100 },
  'width 40, tab width 4, trailing commas none': { printWidth: 40, tabWidth: 4, trailingComma: 'none', bracketSameLine: true, arrowParens: 'avoid' },
}

describe('idempotence and same program', () => {
  it('covers the inputs and the repo files', () => {
    expect(Object.keys(INPUTS).length).toBeGreaterThanOrEqual(40)
    expect(repo.length).toBeGreaterThanOrEqual(15)
  })
  for (const [label, options] of Object.entries(OPTION_SETS))
    describe(label, () => {
      for (const [name, read] of cases)
        it(name, async () => {
          const input = read()
          expect(errors(input)).toEqual([])
          const once = await format(input, options)
          expect(await format(once, options)).toBe(once)
          expect(errors(once)).toEqual([])
          const a = compiled(input)
          const b = compiled(once)
          expect(shape(b.code)).toEqual(shape(a.code))
          expect(await cssShape(b.css)).toBe(await cssShape(a.css))
        })
    })
})
