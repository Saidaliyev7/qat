// qat/ui (9b B2): every component is written twice, `.qx` and `.tsx`, and both compile to the
// same output — byte for byte after the same formatting (as the compiler's own pairs test).
import { readFileSync, readdirSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { transformSync } from 'esbuild'
import { describe, expect, it } from 'vitest'
import { compile } from '../../compiler/src/index'

const dir = join(process.cwd(), 'packages/ui/components')
// (without its whitespace: esbuild's printer keeps an object literal on the lines it was written on, and
// the two surfaces are formatted each in its own width — the tokens are what is compared, D346)
const format = (code: string) => transformSync(code, { format: 'esm', loader: 'js', minifyWhitespace: true }).code
const errors = (r: ReturnType<typeof compile>) => r.diagnostics.filter((d) => d.severity === 'error').map((d) => `${d.code} ${d.line}:${d.col} ${d.message}`)
const pairs = readdirSync(dir, { withFileTypes: true })
  .filter((d) => d.isDirectory() && !d.name.startsWith('_'))
  .flatMap((d) => readdirSync(join(dir, d.name)).filter((f) => f.endsWith('.qx')).map((f) => join(d.name, f)))

describe('every qat/ui component: .qx and .tsx compile to the same output', () => {
  it('each .qx has its .tsx twin', () => {
    expect(pairs.filter((f) => !existsSync(join(dir, f.replace(/\.qx$/, '.tsx'))))).toEqual([])
  })
  for (const f of pairs)
    it(f, () => {
      const a = compile(readFileSync(join(dir, f), 'utf8'), { filename: join(dir, f) })
      const tsx = f.replace(/\.qx$/, '.tsx')
      const b = compile(readFileSync(join(dir, tsx), 'utf8'), { filename: join(dir, tsx) })
      expect(errors(a)).toEqual([])
      expect(errors(b)).toEqual([])
      // (a comment at the top names the surface; the code is what is compared)
      // (a twin imports its sibling's twin: `../input/input.qx` here is `../input/input.tsx` there)
      const same = (code: string) => format(code).replace(/\.(qx|tsx)(["'])/g, '.twin$2')
      expect(same(b.code)).toBe(same(a.code))
    })
})
