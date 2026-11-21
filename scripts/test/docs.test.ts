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
  '@qatjs/core': src('index.ts'),
  '@qatjs/core/deep': src('deep.ts'),
  '@qatjs/core/deep/collections': src('deep-collections.ts'),
  '@qatjs/core/boundary': src('boundary.ts'),
  '@qatjs/core/transition': src('transitions.ts'),
  '@qatjs/core/element': src('element.ts'),
  '@qatjs/core/props': src('props.ts'),
  '@qatjs/core/portal': src('portal.ts'),
  '@qatjs/core/dynamic': src('dynamic.ts'),
  '@qatjs/core/style': src('style.ts'),
  '@qatjs/core/keep': src('keep.ts'),
  '@qatjs/core/schedule': src('schedule.ts'),
  '@qatjs/core/version': src('version.ts'),
  '@qatjs/core/version/live': src('version-live.ts'),
  '@qatjs/core/sync': src('sync.ts'),
  '@qatjs/core/live': src('live.ts'),
  '@qatjs/core/scenario': src('scenario.ts'),
  '@qatjs/core/secret': src('secret.ts'),
  '@qatjs/core/spread': tmp + 'qat-spread.ts',
}
// (@qatjs/core/spread imports `@qatjs/core`: its copy here imports the runtime sources, one core for both)
writeFileSync(tmp + 'qat-spread.ts', readFileSync(src('spread.ts'), 'utf8').replace(/from '@qatjs\/core'/, `from ${JSON.stringify(src('index.ts'))}`))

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
  // (the examples never reach a network: @qatjs/core/version's check() reads versions.json, which this page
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
      writeFileSync(file, code.replace(/(from |import )'(@qatjs\/core[^']*)'/g, (_, kw, m) => `${kw}${JSON.stringify(ENTRIES[m])}`))
      await import(file)
    }),
  )
  it('covers every public export', async () => {
    const exported = Object.keys(await import(ENTRIES['@qatjs/core']))
      .concat(...(await Promise.all(Object.values(ENTRIES).slice(1).map(async (e) => Object.keys(await import(e))))))
    const missing = exported.filter((name) => !md.includes('`' + name))
    if (missing.length) throw new Error('undocumented: ' + missing.join(', '))
  })
})
