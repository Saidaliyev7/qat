// @vitest-environment happy-dom
// Async errors (owner, carry-over 2): rejections of async event handlers reach onError (then
// console.error) and are never unhandled rejections; watch with debounce/throttle.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { on, onError, report, signal, template } from '../src'
import { watch } from '../src/schedule'

const flush = () => new Promise((r) => setTimeout(r, 0))
let unhandled: unknown[] = []
const track = (e: PromiseRejectionEvent | any) => unhandled.push(e.reason ?? e)
// (what reaches onError is logged after it, by design: captured here, so the test log stays clean)
let logged: unknown[] = []
beforeEach(() => {
  unhandled = []
  logged = []
  vi.spyOn(console, 'error').mockImplementation((e) => void logged.push(e))
  process.on('unhandledRejection', track)
})
afterEach(() => {
  vi.mocked(console.error).mockRestore()
  process.off('unhandledRejection', track)
  onError(undefined as any)
  document.body.innerHTML = ''
})

describe('async handlers', () => {
  it('a delegated async handler’s rejection goes to onError, not unhandled', async () => {
    const seen: unknown[] = []
    onError((e) => seen.push(e))
    const el = template('<button></button>')() as HTMLElement
    document.body.append(el)
    on(el, 'click', async () => {
      await 0
      throw new Error('late')
    })
    el.click()
    await flush()
    expect(seen.map((e) => (e as Error).message)).toEqual(['late'])
    expect(logged).toEqual(seen) // (then console.error, the same error)
    expect(unhandled).toEqual([])
  })
  it('a directly attached handler (submit) too, for throws and rejections', async () => {
    const seen: string[] = []
    onError((e) => seen.push((e as Error).message))
    const form = template('<form></form>')() as HTMLFormElement
    document.body.append(form)
    on(form, 'submit', async () => Promise.reject(new Error('rejected')))
    on(form, 'reset', () => {
      throw new Error('thrown')
    })
    form.dispatchEvent(new Event('submit'))
    form.dispatchEvent(new Event('reset'))
    await flush()
    expect(seen.sort()).toEqual(['rejected', 'thrown'])
    expect(unhandled).toEqual([])
  })
  it('without onError the error is logged with console.error', async () => {
    const el = template('<button></button>')() as HTMLElement
    document.body.append(el)
    on(el, 'click', () => Promise.reject(new Error('logged')))
    el.click()
    await flush()
    expect(logged).toEqual([expect.objectContaining({ message: 'logged' })])
  })
  it('report(error) routes an error the same way', () => {
    const seen: unknown[] = []
    onError((e) => seen.push(e))
    report('x')
    expect(seen).toEqual(['x'])
  })
})

describe('watch options', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())
  it('debounce: once, after the changes stop', () => {
    const n = signal(0)
    const calls: [number, number][] = []
    const stop = watch(n, (now, before) => calls.push([now, before]), { debounce: 100 })
    n.set(1)
    vi.advanceTimersByTime(50)
    n.set(2)
    vi.advanceTimersByTime(50)
    n.set(3)
    expect(calls).toEqual([])
    vi.advanceTimersByTime(100)
    expect(calls).toEqual([[3, 2]])
    stop()
  })
  it('throttle: at once, then at most once per interval (the last value)', () => {
    const n = signal(0)
    const calls: number[] = []
    watch(n, (now) => calls.push(now), { throttle: 100 })
    n.set(1)
    n.set(2)
    n.set(3)
    expect(calls).toEqual([1])
    vi.advanceTimersByTime(100)
    expect(calls).toEqual([1, 3])
  })
  it('no options: the core watch (synchronous, not initially)', () => {
    const n = signal(0)
    const calls: number[] = []
    watch(n, (now) => calls.push(now), {})
    n.set(1)
    expect(calls).toEqual([1])
  })
})
