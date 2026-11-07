// @vitest-environment happy-dom
// @qatjs/core/events (9b B3) used directly, as `.tsx` and plain modules do: the timed handler keeps the
// event's currentTarget, listeners go with their owner, a gesture ends on a cancel.
import { root } from '@qatjs/core'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { debounce, drag, listen, long, outside, pointer } from '../src/on'

afterEach(() => vi.useRealTimers())
const fire = (el: EventTarget, type: string, init: Record<string, unknown> = {}) => {
  const e = new Event(type, { bubbles: true })
  for (const [k, v] of Object.entries(init)) Object.defineProperty(e, k, { value: v })
  el.dispatchEvent(e)
  return e
}

describe('@qatjs/core/events', () => {
  it('debounce: when the call runs, currentTarget is still the element (the dispatch is over)', () => {
    vi.useFakeTimers()
    const input = document.createElement('input')
    let seen: unknown = null
    root(() => input.addEventListener('input', debounce((e) => (seen = e.currentTarget), 50)))
    fire(input, 'input')
    vi.advanceTimersByTime(50)
    expect(seen).toBe(input)
  })
  it('debounce with lead (|throttle): the first call is synchronous and leaves currentTarget alone', () => {
    const div = document.createElement('div')
    const calls: unknown[] = []
    root(() => div.addEventListener('scroll', debounce((e) => calls.push(e.currentTarget), 100, 1)))
    fire(div, 'scroll')
    expect(calls).toEqual([div])
  })
  it('listen: a signal of the last event; the listener goes with its root', () => {
    const target = new EventTarget()
    const s = root((dispose) => [listen(target, 'ping', (e) => (e as any).n as number), dispose] as const)
    expect(s[0]()).toBeUndefined()
    fire(target, 'ping', { n: 1 })
    expect(s[0]()).toBe(1)
    s[1]()
    fire(target, 'ping', { n: 2 })
    expect(s[0]()).toBe(1)
  })
  it('listen: `into` and `wrap`', () => {
    const t = new EventTarget()
    const both = root(() => listen(t, 'on', () => true, listen(t, 'off', () => false)))
    fire(t, 'off')
    expect(both()).toBe(false)
    fire(t, 'on')
    expect(both()).toBe(true)
    const wrapped = root(() => listen(t, 'k', (e) => (e as any).key, undefined, (h) => (e) => (e as any).key === 'a' && h(e)))
    fire(t, 'k', { key: 'b' })
    fire(t, 'k', { key: 'a' })
    expect(wrapped()).toBe('a')
  })
  it('pointer: down, move while down, up; a cancel ends it; nothing moves before a down', () => {
    const el = document.createElement('div')
    const log: string[] = []
    root(() => pointer(el, (p, _e, dx, dy) => log.push(`${p}:${dx},${dy}`)))
    fire(el, 'pointermove', { x: 1, y: 1 })
    fire(el, 'pointerdown', { x: 10, y: 10 })
    fire(el, 'pointermove', { x: 12, y: 15 })
    fire(el, 'pointercancel', { x: 12, y: 15 })
    fire(el, 'pointermove', { x: 20, y: 20 })
    fire(el, 'pointerup', { x: 20, y: 20 })
    expect(log).toEqual(['0:0,0', '1:2,5', '3:2,5'])
  })
  it('drag: a cancel ends the stream with phase end; the pointer is captured', () => {
    const el = document.createElement('div')
    const capture = vi.fn()
    el.setPointerCapture = capture
    const phases: string[] = []
    root(() => drag(el, (d) => phases.push(d.phase)))
    fire(el, 'pointerdown', { x: 0, y: 0, pointerId: 7 })
    fire(el, 'pointercancel', { x: 0, y: 0 })
    expect([phases, capture.mock.calls]).toEqual([['start', 'end'], [[7]]])
  })
  it('long: the pending call is dropped when the owner goes', () => {
    vi.useFakeTimers()
    const el = document.createElement('div')
    const f = vi.fn()
    const dispose = root((d) => (long(el, f, 500), d))
    fire(el, 'pointerdown', { x: 0, y: 0 })
    dispose()
    vi.advanceTimersByTime(600)
    expect(f).not.toHaveBeenCalled()
  })
  it('outside: inside does nothing, outside calls; gone with the owner', () => {
    const el = document.createElement('div')
    const inner = el.appendChild(document.createElement('b'))
    document.body.append(el)
    const f = vi.fn()
    const dispose = root((d) => (outside(el, f), d))
    fire(inner, 'pointerdown')
    fire(document.body, 'pointerdown')
    dispose()
    fire(document.body, 'pointerdown')
    expect(f).toHaveBeenCalledTimes(1)
    el.remove()
  })
})
