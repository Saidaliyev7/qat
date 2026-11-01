// @vitest-environment happy-dom
// Runs every ```js example in docs/runtime.md against the runtime sources.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { afterAll, afterEach, beforeEach, describe, it } from 'vitest'

const root = process.cwd() + '/' // vitest runs from the repo root
const md = readFileSync(root + 'docs/runtime.md', 'utf8')
const tmp = root + 'scripts/test/.docs/'
rmSync(tmp, { recursive: true, force: true })
mkdirSync(tmp, { recursive: true })
const src = (entry: string) => root + 'packages/qat/src/' + entry
const ENTRIES: Record<string, string> = {
  qat: src('index.ts'),
  'qat/deep': src('deep.ts'),
  'qat/deep/collections': src('deep-collections.ts'),
  'qat/boundary': src('boundary.ts'),
  'qat/transition': src('transitions.ts'),
  'qat/element': src('element.ts'),
  'qat/props': src('props.ts'),
  'qat/portal': src('portal.ts'),
  'qat/dynamic': src('dynamic.ts'),
  'qat/style': src('style.ts'),
  'qat/keep': src('keep.ts'),
  'qat/schedule': src('schedule.ts'),
  'qat/version': src('version.ts'),
  'qat/version/live': src('version-live.ts'),
  'qat/sync': src('sync.ts'),
  'qat/live': src('live.ts'),
  'qat/scenario': src('scenario.ts'),
  'qat/secret': src('secret.ts'),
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

describe('docs/runtime.md examples', () => {
  // (the examples never reach a network: qat/version's check() reads versions.json, which this page
  // has none of — refused at once, instead of happy-dom trying the default local server)
  const fetch0 = globalThis.fetch
  beforeEach(() => {
    document.body.innerHTML = ''
    globalThis.fetch = (async () => {
      throw new TypeError('no network in the docs examples')
    }) as typeof fetch
  })
  afterEach(() => void (globalThis.fetch = fetch0))
  afterAll(() => rmSync(tmp, { recursive: true, force: true }))
  examples.forEach(({ title, code }, i) =>
    it(title, async () => {
      const file = `${tmp}example-${i}.ts`
      writeFileSync(file, code.replace(/(from |import )'(qat[^']*)'/g, (_, kw, m) => `${kw}${JSON.stringify(ENTRIES[m])}`))
      await import(file)
    }),
  )
  it('covers every public export', async () => {
    const exported = Object.keys(await import(ENTRIES.qat))
      .concat(...(await Promise.all(Object.values(ENTRIES).slice(1).map(async (e) => Object.keys(await import(e))))))
    const missing = exported.filter((name) => !md.includes('`' + name))
    if (missing.length) throw new Error('undocumented: ' + missing.join(', '))
  })
})
