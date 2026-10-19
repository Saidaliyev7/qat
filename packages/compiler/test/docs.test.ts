// Every ```jsx example in the docs compiles without errors (the docs cannot drift from the language).
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { compile } from '../src/index'

const root = process.cwd() + '/'
for (const doc of ['docs/README.md', 'docs/reactivity.md', 'docs/tsx.md']) {
  const md = readFileSync(root + doc, 'utf8')
  // ```jsx blocks are .qx; ```tsx blocks are the standard .tsx surface
  const blocks = [...md.matchAll(/```(jsx|tsx)\n([\s\S]*?)```/g)].map((m) => [m[2], m[1] === 'jsx' ? 'qx' : 'tsx'] as const)
  describe(doc, () => {
    blocks.forEach(([code, ext], i) =>
      it(`example ${i + 1} compiles`, () => {
        const errors = compile(code, { filename: `example-${i + 1}.${ext}` }).diagnostics.filter((d) => d.severity === 'error')
        expect(errors.map((d) => `${d.code} ${d.line}:${d.col} ${d.message}`)).toEqual([])
      }),
    )
  })
}
