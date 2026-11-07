// @vitest-environment happy-dom
// D210 in plain modules (9c B1): a store's async function in a plain .js module carries the event
// that called it across each `await`, and a `for await` loop gets it back at each iteration — the
// toolchain's instrument() writes that in dev, --report and repro builds (here applied to the
// module's source as `qatjs dev` serves it). Two overlapping clicks stay apart.
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { on } from '@qatjs/core'
import { describe, expect, it } from 'vitest'
import { type Entry, actions } from '../src/index'
import { hot } from '../src/hot'

// (the toolchain's transform, a JavaScript module of another package: typed here by what is used)
const { instrument } = (await import('../../toolchain/src/transform.js' as string)) as { instrument: (code: string, record?: string) => string }
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms))
function gate<T = void>() {
  let open!: (v: T) => void
  const p = new Promise<T>((r) => (open = r))
  return Object.assign(p, { open })
}
const entriesOf = (id: string): Entry[] => actions().filter((e) => e.signal === id)
function button(file: string, id: string, fn: () => void) {
  const b = document.createElement('button')
  on(b, 'click', hot.h(file, id, fn))
  document.body.append(b)
  return b
}

const SOURCE = `import { store } from '@qatjs/store'
export const cart = store({ name: 'plain-aw', state: { items: [] }, actions: { add(s, v) { s.items = [...s.items, v] } } })
/** a store's async action: what it writes after the await is the caller's */
export async function addLater(wait, v) {
  await wait
  cart.add(v)
}
/** values arriving one by one: each written under the click that started the loop */
export async function addEach(source) {
  for await (const v of source) cart.add(v)
}
`

/** the module as a dev / --report build serves it */
async function load() {
  const code = instrument(SOURCE, 'src/plain-aw.js').replace(`'@qatjs/devtools/hot'`, JSON.stringify(join(process.cwd(), 'packages/devtools/src/hot.ts')))
  const dir = join(process.cwd(), 'packages/devtools/test/.out')
  mkdirSync(dir, { recursive: true })
  const file = join(dir, `plain-aw-${process.pid}-${Date.now()}.mjs`)
  writeFileSync(file, code)
  return import(/* @vite-ignore */ file)
}

describe('a write after an await in a plain module', () => {
  it('the instrumented source: each await carries its event, the loop gets it back', () => {
    const code = instrument(SOURCE, 'src/plain-aw.js')
    expect(code).toContain('__qat_hot.w(__qat_hot.k(), await wait)')
    expect(code).toContain('for await (const [v, __qat_k] of __qat_pair(source)) { __qat_hot.w(__qat_k); cart.add(v) }')
    // (the first line holds the import and the helper: line numbers do not move)
    expect(code.split('\n').length).toBe(SOURCE.split('\n').length)
  })

  it('two overlapping clicks: each write after the await is under its own click', async () => {
    const m = await load()
    const gates = [gate(), gate()]
    let i = 0
    const b = button('src/p.qx', 'P.on:click<button>', () => void m.addLater(gates[i], `v${i++}`))
    b.click()
    await tick(2)
    b.click()
    await tick(2)
    gates[1].open()
    await tick(2)
    gates[0].open()
    await tick(5)
    const writes = entriesOf('src/plain-aw.js#cart.items')
    const second = writes.find((w) => JSON.stringify(w.value) === '["v1"]')!
    const first = writes.find((w) => JSON.stringify(w.value) === '["v1","v0"]')!
    expect(second).toMatchObject({ async: true })
    expect(first).toMatchObject({ async: true })
    const seqs = [...new Set(writes.map((w) => w.seq))]
    expect(seqs.length).toBe(2)
    expect(first.seq).not.toBe(second.seq)
    b.remove()
  })

  it('a for await loop: every value it writes is under the click that started it', async () => {
    const m = await load()
    async function* values() {
      yield 'a'
      await tick(1)
      yield 'b'
    }
    const b = button('src/p.qx', 'P.on:click<button>#each', () => void m.addEach(values()))
    const before = entriesOf('src/plain-aw.js#cart.items').length
    b.click()
    await tick(10)
    const writes = entriesOf('src/plain-aw.js#cart.items').slice(before)
    expect(writes.length).toBe(2)
    expect(writes.every((w) => w.from === 'click' && w.async)).toBe(true)
    expect(writes[0].seq).toBe(writes[1].seq)
    b.remove()
  })
})
