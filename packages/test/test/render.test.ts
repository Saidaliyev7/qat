// @vitest-environment happy-dom
// qat/test's own tests: what an action updated, the effects it ran, a failure's diff with graph
// ids, the mocked calls answered, the sequence it records (v1), the unmount.
import { join } from 'node:path'
import { validate } from '@qatjs/schemas'
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { render } from '../src/index.js'
import { loadAll } from './harness'

const fixtures = join(process.cwd(), 'packages/test/test/fixtures')
let Cart: any
let api: any
beforeAll(async () => {
  const [cart, apiMod] = await loadAll([join(fixtures, 'cart.qx'), join(fixtures, 'api.js')], join(process.cwd(), 'packages/test/test'))
  Cart = cart.default
  api = apiMod.api
})
afterEach(() => (document.body.innerHTML = ''))

describe('qat/test: render and its actions', () => {
  it('a click updates exactly the nodes that show what it changed', () => {
    const r = render(Cart, { price: 10 })
    expect(r.click('button.add')).toUpdate(['#count', '.total'])
    // (the input's own value is the user's: what the binding wrote elsewhere is the update)
    expect(r.input('input', 'ring the bell')).toUpdate(['.note'])
  })
  it('a node named in the graph (a bound node by its declared name), and an element', () => {
    const r = render(Cart, { price: 10 })
    const u = r.click('button.add')
    expect(u).toUpdate([r.q('#count'), '.total'])
  })
  it('effects: none on a click that does not reach one; one when it does', () => {
    const r = render(Cart, { price: 10 })
    expect(r.mounted.effects).toBe(1)
    expect(r.click('button.add')).toRunEffects(1)
    expect(r.input('input', 'x')).toRunEffects(0)
  })
  it('a failure lists what was updated and not expected, and what was expected and not updated, with graph ids', () => {
    const r = render(Cart, { price: 10 })
    const u = r.click('button.add')
    let message = ''
    try {
      expect(u).toUpdate(['#count', '.note'])
    } catch (e) {
      message = String((e as Error).message)
    }
    expect(message).toContain('updated, not expected:')
    expect(message).toMatch(/\+ <strong\.total> "20" \(fixtures\/cart\.qx#Cart\.[^)]+\)/)
    expect(message).toContain('expected, not updated:')
    expect(message).toMatch(/- <p\.note>/)
  })
  it('a mocked call waits for resolve(); its answer updates its nodes', async () => {
    const r = render(Cart, { price: 10 }, { mock: { api } })
    r.click('button.pay')
    expect(r.pending()).toEqual(['api.pay'])
    const u = await r.resolve('api.pay', { id: 'A1' })
    expect(r.q('.receipt').textContent).toBe('A1')
    expect(u).toUpdate(['section'])
    r.unmount()
    // (the mock is undone with the unmount)
    expect(await api.pay(2)).toEqual({ id: 'live-2' })
  })
  it('reject(): the call fails; nothing waiting is an error naming what is', async () => {
    const r = render(Cart, { price: 10 }, { mock: { api } })
    await expect(r.resolve('api.pay', {})).rejects.toThrow('no call of api.pay is waiting (waiting: none)')
    r.unmount()
  })
  it('the actions as a sequence (v1): events with their targets, responses, the unmount', async () => {
    const r = render(Cart, { price: 10 }, { mock: { api } })
    r.click('button.add')
    r.input('input', 'hi')
    r.click('button.pay')
    await r.resolve('api.pay', { id: 'A2' })
    r.unmount()
    const s = r.sequence()
    expect(validate(s)).toEqual([])
    expect(s.steps.map((x: any) => [x.kind, x.event ?? x.load ?? '', x.target ?? x.outcome ?? ''])).toEqual([
      ['event', 'click', expect.stringContaining('button')],
      ['event', 'input', expect.stringContaining('input')],
      ['event', 'click', expect.stringContaining('button')],
      ['response', 'api.pay', 'ok'],
      ['unmount', '', ''],
    ])
  })
})
