// @vitest-environment happy-dom
// A `validate` that answers later (D376): a rule that asks the server — is this name taken? —
// returned a promise, which is neither a message nor `false`, so the field passed whatever the
// server would say. It is awaited: the field is `checking` meanwhile and the form is not valid;
// what an older input started is dropped (and its signal aborted); submit waits for the answer.
import { root } from '@qatjs/core'
import { afterEach, describe, expect, it } from 'vitest'
import { form } from '../src'

afterEach(() => (document.body.innerHTML = ''))
const input = () => (document.body.insertAdjacentHTML('beforeend', '<input>'), document.body.lastElementChild as HTMLInputElement)
const type = (el: HTMLInputElement, v: string) => ((el.value = v), el.dispatchEvent(new Event('input')))
const tick = async (n = 4) => {
  for (let i = 0; i < n; i++) await Promise.resolve()
}

/** a rule whose answers the test gives: `answer(value, result)` */
const asked = () => {
  const open = new Map<string, { ok: (r: unknown) => void; no: (e: unknown) => void; signal?: AbortSignal }>()
  const calls: string[] = []
  const rule = (v: string, _all: unknown, signal: AbortSignal) => (calls.push(v), new Promise<string | boolean | undefined>((ok, no) => open.set(v, { ok: ok as (r: unknown) => void, no, signal })))
  return { rule, calls, open, answer: (v: string, r: unknown) => open.get(v)!.ok(r), fail: (v: string, e: unknown) => open.get(v)!.no(e) }
}

describe('form(): a validate that returns a promise', () => {
  it('checking while it waits; its message, or valid, when it answers', async () => {
    const a = asked()
    const f = form({ name: { validate: a.rule } })
    const el = input()
    root(() => f.field('name')(el))
    type(el, 'ada')
    el.dispatchEvent(new Event('blur'))
    expect([f.checking.name, f.valid, f.errors.name]).toEqual([true, false, ''])
    a.answer('ada', 'That name is taken')
    await tick()
    expect([f.checking.name, f.valid, f.errors.name, el.validity.customError, el.getAttribute('aria-invalid')]).toEqual([false, false, 'That name is taken', true, 'true'])
    type(el, 'grace')
    a.answer('grace', true)
    await tick()
    expect([f.checking.name, f.valid, f.errors.name, el.validity.valid]).toEqual([false, true, '', true])
  })
  it('an answer to what was typed before is dropped, and its signal aborted; the rule is asked once a value', async () => {
    const a = asked()
    const f = form({ name: { validate: a.rule }, other: {} })
    const el = input()
    const other = input()
    root(() => (f.field('name')(el), f.field('other')(other)))
    type(el, 'a')
    type(el, 'ab')
    expect(a.open.get('a')!.signal!.aborted).toBe(true)
    a.answer('a', 'old answer')
    await tick()
    expect([f.checking.name, f.errors.name]).toEqual([true, ''])
    // (another field's input checks every field again: the rule is not asked again for the same value)
    type(other, 'x')
    // ('' is the field as it was made)
    expect(a.calls).toEqual(['', 'a', 'ab'])
    a.answer('ab', false)
    await tick()
    el.dispatchEvent(new Event('blur'))
    expect([f.checking.name, f.errors.name]).toEqual([false, 'invalid'])
  })
  it('submit waits for the answer: the handler runs only when it is valid', async () => {
    const a = asked()
    const f = form({ name: { validate: a.rule } })
    const el = input()
    root(() => f.field('name')(el))
    const sent: unknown[] = []
    type(el, 'taken')
    const first = f.submit((v) => void sent.push(v))()
    await tick()
    expect([sent, f.submitting]).toEqual([[], true])
    a.answer('taken', 'That name is taken')
    await first
    expect([sent, f.submitting, f.errors.name]).toEqual([[], false, 'That name is taken'])
    type(el, 'free')
    const second = f.submit((v) => void sent.push(v))()
    a.answer('free', undefined)
    await second
    expect(sent).toEqual([{ name: 'free' }])
  })
  it('a check that fails — the network — is the field’s error, with what it said', async () => {
    const a = asked()
    const f = form({ name: { validate: a.rule } })
    const el = input()
    root(() => f.field('name')(el))
    type(el, 'x')
    a.fail('x', new Error('Could not reach the server'))
    await tick()
    el.dispatchEvent(new Event('blur'))
    expect([f.valid, f.errors.name]).toEqual([false, 'Could not reach the server'])
  })
  it('a rule that answers at once is as before: no checking, no promise', () => {
    const f = form({ a: { validate: (v: string) => v === 'ok' || 'Not ok' } })
    const el = input()
    root(() => f.field('a')(el))
    type(el, 'no')
    el.dispatchEvent(new Event('blur'))
    expect([f.checking.a, f.valid, f.errors.a]).toEqual([false, false, 'Not ok'])
    type(el, 'ok')
    expect([f.checking.a, f.valid]).toEqual([false, true])
  })
})
