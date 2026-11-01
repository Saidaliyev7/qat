// Every ```jsx example in the docs compiles without errors (the docs cannot drift from the language).
import { readFileSync, readdirSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { parseSync } from 'oxc-parser'
import { compile, compileRoutes } from '../src/index'

const root = process.cwd() + '/'
const DOCS = ['docs/README.md', 'docs/reactivity.md', 'docs/tsx.md', 'docs/components.md', 'docs/events.md', 'docs/state.md', 'docs/load.md', 'docs/router.md', 'docs/form.md', 'docs/head.md', 'docs/collaboration.md', 'docs/secrets.md', 'docs/vault.md', 'docs/threat-model.md', 'docs/backend.md', 'docs/vitals.md', 'docs/styling.md', 'docs/dev.md', 'docs/debug.md', 'docs/testing.md', 'docs/compress.md', 'docs/optimization.md', 'docs/graph.md', 'docs/server.md', 'docs/federation.md', 'docs/migrate.md', 'docs/security.md', 'docs/runtime.md', 'docs/virtual.md', 'docs/datagrid.md', 'docs/browsers.md', 'docs/scale.md', 'docs/why.md']
// (the docs site, examples/docs, renders every docs/*.md: each one is listed here)
it('every page of docs/ is in the list', () => {
  expect(readdirSync(root + 'docs').filter((f) => f.endsWith('.md')).map((f) => 'docs/' + f).sort()).toEqual([...DOCS].sort())
})
for (const doc of DOCS) {
  const md = readFileSync(root + doc, 'utf8')
  // ```jsx blocks are .qx; ```tsx blocks are the standard .tsx surface; ```js blocks plain modules
  const blocks = [...md.matchAll(/```(jsx|tsx|js)\n([\s\S]*?)```/g)].map((m) => [m[2], m[1] === 'jsx' ? 'qx' : m[1]] as const)
  // (pages with commands only — compress.md, migrate.md — are run by packages/toolchain/test/docs-commands.test.ts)
  if (!blocks.length) continue
  describe(doc, () => {
    blocks.forEach(([code, ext], i) =>
      it(`example ${i + 1} compiles`, () => {
        if (ext === 'js') {
          // a plain module: it parses; a route table also compiles to split points and typed links
          expect(parseSync('example.js', code).errors.map((e) => e.message)).toEqual([])
          if (/\brouter\(/.test(code)) expect(compileRoutes(code).routes.length).toBeGreaterThan(0)
          return
        }
        const errors = compile(code, { filename: `example-${i + 1}.${ext}` }).diagnostics.filter((d) => d.severity === 'error')
        expect(errors.map((d) => `${d.code} ${d.line}:${d.col} ${d.message}`)).toEqual([])
      }),
    )
  })
}
