// Unformatted inputs (and the repo's own .qx files): format(format(x)) === format(x), and the
// formatted file compiles to the same program (and the same scoped CSS) as the input.
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { compiled, cssShape, errors, format, shape } from './helpers'
import { INPUTS } from './inputs'

const root = join(import.meta.dirname, '../../..')
const repoFiles = (dir: string): string[] =>
  readdirSync(join(root, dir), { withFileTypes: true, recursive: true })
    .filter((e) => e.isFile() && e.name.endsWith('.qx') && !e.parentPath.includes('node_modules'))
    .map((e) => join(e.parentPath, e.name).slice(root.length + 1))
const repo = [...repoFiles('examples'), ...repoFiles('packages/ui'), ...repoFiles('benchmarks/js-framework-benchmark/src')].sort()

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
