// @vitest-environment happy-dom
// docs/runtime.md's ```js examples against the BUILT package (packages/qat/dist, per package.json
// exports) — what users get — instead of the sources scripts/test/docs.test.ts uses.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, it } from 'vitest'

const root = process.cwd() + '/'
const md = readFileSync(root + 'docs/runtime.md', 'utf8')
const tmp = root + 'reports/14-d/docs-audit/scratch-A/.rt/'
rmSync(tmp, { recursive: true, force: true })
mkdirSync(tmp, { recursive: true })
const exp = JSON.parse(readFileSync(root + 'packages/qat/package.json', 'utf8')).exports
const resolveQat = (m: string) => {
  const sub = m === 'qat' ? '.' : './' + m.slice(4)
  const t = exp[sub]
  if (!t) throw new Error('not exported: ' + m)
  return root + 'packages/qat/' + (typeof t === 'string' ? t : t.default).slice(2)
}
;(globalThis as any).check = (actual: unknown, expected: unknown) => {
  if (actual !== expected) throw new Error(`expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`)
}
const examples: { title: string; code: string }[] = []
let title = ''
for (const block of md.split(/^(?=### |```js\n)/m)) {
  if (block.startsWith('### ')) title = block.slice(4, block.indexOf('\n'))
  else if (block.startsWith('```js\n')) examples.push({ title, code: block.slice(6, block.indexOf('\n```')) })
}
describe('docs/runtime.md examples on dist', () => {
  const fetch0 = globalThis.fetch
  beforeEach(() => {
    document.body.innerHTML = ''
    globalThis.fetch = (async () => {
      throw new TypeError('no network')
    }) as typeof fetch
  })
  afterEach(() => void (globalThis.fetch = fetch0))
  examples.forEach(({ title, code }, i) =>
    it(`${i} ${title}`, async () => {
      const file = `${tmp}example-${i}.mjs`
      writeFileSync(file, code.replace(/(from |import )'(qat[^']*)'/g, (_, kw, m) => `${kw}${JSON.stringify(resolveQat(m))}`))
      await import(file)
    }),
  )
})
