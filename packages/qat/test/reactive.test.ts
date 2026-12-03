import { describe, expect, it, vi } from 'vitest'
import {
  batch,
  computed,
  effect,
  getOwner,
  inject,
  onCleanup,
  onError,
  provide,
  root,
  runWithOwner,
  selector,
  signal,
  untrack,
  watch,
} from '../src'

describe('signal', () => {
  it('reads, sets, updates', () => {
    const s = signal(1)
    expect(s()).toBe(1)
    s.set(2)
    expect(s()).toBe(2)
    s.update((v) => v + 1)
    expect(s()).toBe(3)
  })
  it('does not notify on equal writes (Object.is)', () => {
    const s = signal(NaN)
    const fn = vi.fn(() => s())
    effect(fn)
    s.set(NaN)
    expect(fn).toHaveBeenCalledTimes(1)
  })
  it('set/update can be detached from the signal', () => {
    const s = signal(0)
    const { set, update } = s
    set(5)
    update((v) => v * 2)
    expect(s()).toBe(10)
  })
})

describe('computed', () => {
  it('is lazy', () => {
    const s = signal(1)
    const fn = vi.fn(() => s() * 2)
    const c = computed(fn)
    expect(fn).not.toHaveBeenCalled()
    expect(c()).toBe(2)
    s.set(2)
    s.set(3)
    expect(fn).toHaveBeenCalledTimes(1)
    expect(c()).toBe(6)
    expect(fn).toHaveBeenCalledTimes(2)
  })
  it('is memoized', () => {
    const s = signal(1)
    const fn = vi.fn(() => s())
    const c = computed(fn)
    c()
    c()
    expect(fn).toHaveBeenCalledTimes(1)
  })
  it('receives the previous value', () => {
    const s = signal(1)
    const c = computed<number>((prev) => (prev ?? 0) + s())
    expect(c()).toBe(1)
    s.set(2)
    expect(c()).toBe(3)
  })
  it('is glitch-free in a diamond and recomputes once per batch', () => {
    const a = signal(1)
    const b = computed(() => a() + 1)
    const c = computed(() => a() * 2)
    const dFn = vi.fn(() => b() + c())
    const d = computed(dFn)
    const seen: number[] = []
    effect(() => {
      seen.push(d())
    })
    batch(() => {
      a.set(2)
      a.set(3)
    })
    expect(seen).toEqual([4, 10])
    expect(dFn).toHaveBeenCalledTimes(2)
  })
  it('stops propagation when the value is unchanged', () => {
    const a = signal(1)
    const parity = computed(() => a() % 2)
    const fn = vi.fn(() => parity())
    effect(fn)
    a.set(3)
    a.set(5)
    expect(fn).toHaveBeenCalledTimes(1)
    a.set(4)
    expect(fn).toHaveBeenCalledTimes(2)
  })
  it('effects run after all computeds settle', () => {
    const a = signal(1)
    const log: string[] = []
    const c = computed(() => {
      log.push('c')
      return a()
    })
    effect(() => {
      log.push('e1:' + a())
    })
    effect(() => {
      log.push('e2:' + c())
    })
    log.length = 0
    a.set(2)
    expect(log).toEqual(['e1:2', 'c', 'e2:2'])
  })
  it('rethrows errors from fn and retries on next read', () => {
    const s = signal(0)
    const c = computed(() => {
      if (s() === 0) throw new Error('zero')
      return s()
    })
    expect(() => c()).toThrow('zero')
    s.set(1)
    expect(c()).toBe(1)
  })
})

describe('effect', () => {
  it('runs immediately outside components and on change', () => {
    const s = signal(1)
    const seen: number[] = []
    effect(() => {
      seen.push(s())
    })
    s.set(2)
    expect(seen).toEqual([1, 2])
  })
  it('runs cleanup before each re-run and on dispose', () => {
    const s = signal(1)
    const log: string[] = []
    const stop = effect(() => {
      const v = s()
      log.push('run' + v)
      return () => log.push('clean' + v)
    })
    s.set(2)
    stop()
    s.set(3)
    expect(log).toEqual(['run1', 'clean1', 'run2', 'clean2'])
  })
  it('tracks dependencies dynamically', () => {
    const flag = signal(true)
    const a = signal('a')
    const b = signal('b')
    const fn = vi.fn(() => (flag() ? a() : b()))
    effect(fn)
    b.set('b2')
    expect(fn).toHaveBeenCalledTimes(1)
    flag.set(false)
    expect(fn).toHaveBeenCalledTimes(2)
    a.set('a2')
    expect(fn).toHaveBeenCalledTimes(2)
    b.set('b3')
    expect(fn).toHaveBeenCalledTimes(3)
  })
  it('disposes nested effects on re-run', () => {
    const outer = signal(0)
    const inner = signal(0)
    const innerRuns = vi.fn()
    effect(() => {
      outer()
      effect(() => {
        inner()
        innerRuns()
      })
    })
    outer.set(1)
    outer.set(2)
    innerRuns.mockClear()
    inner.set(1)
    expect(innerRuns).toHaveBeenCalledTimes(1)
  })
  it('runs a stale parent before its children (no stale reads in disposed branches)', () => {
    const user = signal<{ name: string } | null>({ name: 'ada' })
    const names: string[] = []
    effect(() => {
      if (!user()) return
      effect(() => {
        names.push(user()!.name)
      })
    })
    expect(() => user.set(null)).not.toThrow()
    expect(names).toEqual(['ada'])
  })
  it('handles writes inside effects', () => {
    const a = signal(1)
    const b = signal(0)
    effect(() => b.set(a() * 10))
    a.set(2)
    expect(b()).toBe(20)
  })
  it('an effect error does not stop the flush; it reaches onError, then console.error (A9)', () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const seen: string[] = []
    onError((e) => seen.push('onError:' + (e as Error).message))
    const s = signal(0)
    const ok = vi.fn()
    effect(() => {
      if (s() === 1) throw new Error('boom')
    })
    effect(() => {
      s()
      ok()
    })
    s.set(1)
    expect(ok).toHaveBeenCalledTimes(2)
    expect(seen).toEqual(['onError:boom'])
    expect(log).toHaveBeenCalledWith(expect.objectContaining({ message: 'boom' }))
    onError(() => {})
    log.mockRestore()
  })
})

describe('watch', () => {
  it('does not run initially and receives (now, before)', () => {
    const s = signal(1)
    const fn = vi.fn()
    watch(s, fn)
    expect(fn).not.toHaveBeenCalled()
    s.set(2)
    s.set(5)
    expect(fn.mock.calls).toEqual([
      [2, 1],
      [5, 2],
    ])
  })
  it('only fires when the source value changes', () => {
    const s = signal(1)
    const fn = vi.fn()
    watch(() => s() > 5, fn)
    s.set(2)
    s.set(6)
    s.set(7)
    expect(fn.mock.calls).toEqual([[true, false]])
  })
  it('does not track inside the callback', () => {
    const s = signal(1)
    const other = signal(0)
    const fn = vi.fn(() => other())
    watch(s, fn)
    s.set(2)
    other.set(1)
    expect(fn).toHaveBeenCalledTimes(1)
  })
  it('an effect or a watch stopped alone leaves its owner’s list; the others go on, and go with the owner (D364)', () => {
    const s = signal(0)
    const seen: string[] = []
    let o: any
    const dispose = root((d) => {
      o = getOwner()
      effect(() => void seen.push('a' + s()))
      return d
    })
    const owned = () => Object.values(o).find(Array.isArray) as unknown[]
    for (let i = 0; i < 100; i++) runWithOwner(o, () => (i % 2 ? effect(() => void s()) : watch(s, () => {})))()
    expect(owned().length).toBe(1)
    const stopB = runWithOwner(o, () => effect(() => (seen.push('b' + s()), () => seen.push('b gone'))))
    const stopC = runWithOwner(o, () => effect(() => void seen.push('c' + s())))
    stopB()
    stopB() // (twice: nothing more)
    expect(owned().length).toBe(2)
    s.set(1)
    expect(seen).toEqual(['a0', 'b0', 'c0', 'b gone', 'a1', 'c1'])
    dispose()
    stopC() // (after its owner went)
    s.set(2)
    expect(seen.length).toBe(6)
  })
  it('stops when disposed', () => {
    const s = signal(1)
    const fn = vi.fn()
    const stop = watch(s, fn)
    stop()
    s.set(2)
    expect(fn).not.toHaveBeenCalled()
  })
})

describe('untrack / batch', () => {
  it('untrack reads without subscribing', () => {
    const a = signal(1)
    const b = signal(1)
    const fn = vi.fn(() => a() + untrack(b))
    effect(fn)
    b.set(2)
    expect(fn).toHaveBeenCalledTimes(1)
    a.set(2)
    expect(fn).toHaveBeenCalledTimes(2)
  })
  it('batch defers effects to the end, and nests', () => {
    const a = signal(1)
    const b = signal(1)
    const fn = vi.fn(() => a() + b())
    effect(fn)
    batch(() => {
      a.set(2)
      batch(() => b.set(2))
      expect(fn).toHaveBeenCalledTimes(1)
    })
    expect(fn).toHaveBeenCalledTimes(2)
  })
  it('reads inside a batch see fresh computed values', () => {
    const a = signal(1)
    const c = computed(() => a() * 2)
    batch(() => {
      a.set(5)
      expect(c()).toBe(10)
    })
  })
})

describe('root / ownership', () => {
  it('disposes everything created inside', () => {
    const s = signal(0)
    const fn = vi.fn(() => s())
    const dispose = root((d) => {
      effect(fn)
      return d
    })
    dispose()
    s.set(1)
    expect(fn).toHaveBeenCalledTimes(1)
  })
  it('disposes children before parents, in reverse creation order', () => {
    const log: string[] = []
    root((d) => {
      onCleanup(() => log.push('root-1'))
      effect(() => {
        onCleanup(() => log.push('a'))
        effect(() => () => log.push('a.child'))
      })
      effect(() => () => log.push('b'))
      onCleanup(() => log.push('root-2'))
      d()
    })
    expect(log).toEqual(['b', 'a.child', 'a', 'root-2', 'root-1'])
  })
  it('a nested root outlives its parent scope but keeps its context', () => {
    const fn = vi.fn()
    const T = Symbol()
    let inner!: () => void
    root((d) => {
      provide(T, 'ctx')
      root((d2) => {
        inner = d2
        expect(inject(T)).toBe('ctx')
        onCleanup(fn)
      })
      d()
    })
    expect(fn).not.toHaveBeenCalled()
    inner()
    expect(fn).toHaveBeenCalled()
  })
  it('is untracked', () => {
    const s = signal(0)
    const fn = vi.fn()
    effect(() => {
      fn()
      root(() => s())
    })
    s.set(1)
    expect(fn).toHaveBeenCalledTimes(1)
  })
  it('runWithOwner resumes ownership after await', async () => {
    const fn = vi.fn()
    let dispose!: () => void
    let owner: ReturnType<typeof getOwner>
    root((d) => {
      dispose = d
      owner = getOwner()
    })
    await Promise.resolve()
    runWithOwner(owner!, () => onCleanup(fn))
    dispose()
    expect(fn).toHaveBeenCalled()
  })
})

describe('provide / inject', () => {
  it('looks up the owner tree', () => {
    const Theme = Symbol('theme')
    root(() => {
      provide(Theme, 'dark')
      effect(() => {
        expect(inject(Theme)).toBe('dark')
        root(() => {
          provide(Theme, 'light')
          expect(inject(Theme)).toBe('light')
        })
        expect(inject(Theme)).toBe('dark')
      })
    })
  })
  it('returns the fallback when nothing is provided', () => {
    root(() => {
      expect(inject('missing', 42)).toBe(42)
      expect(inject('missing')).toBeUndefined()
    })
  })
})

describe('selector', () => {
  it('only re-runs observers of the old and new key', () => {
    const sel = signal(1)
    root(() => {
      const is = selector(sel)
      const runs = [0, 0, 0, 0]
      for (let k = 0; k < 4; k++)
        effect(() => {
          is(k)
          runs[k]++
        })
      sel.set(2)
      expect(runs).toEqual([1, 2, 2, 1])
      sel.set(3)
      expect(runs).toEqual([1, 2, 3, 2])
    })
  })
  it('returns correct values', () => {
    const sel = signal('a')
    root(() => {
      const is = selector(sel)
      const v = computed(() => is('b'))
      expect(v()).toBe(false)
      sel.set('b')
      expect(v()).toBe(true)
      expect(is('b')).toBe(true)
    })
  })
})

describe('dev: an effect that writes what it reads', () => {
  it('is stopped with an error that says so, instead of running without end', () => {
    const n = signal(0)
    const errors: string[] = []
    onError((e) => errors.push((e as Error).message))
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const stop = effect(() => void n.set(n() + 1))
    log.mockRestore()
    onError(() => {})
    expect(errors.some((m) => /keeps writing what it reads/.test(m))).toBe(true)
    // (the graph is usable afterwards)
    const a = signal(1)
    const seen: number[] = []
    effect(() => void seen.push(a()))
    a.set(2)
    expect(seen).toEqual([1, 2])
    stop?.()
  })
})

describe('what throws does not break what follows (D332)', () => {
  it('a cleanup that throws is reported; the cleanups before it still run, and the write that disposed it does not throw', () => {
    const errors: string[] = []
    onError((e) => errors.push((e as Error).message))
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const ran: string[] = []
    const n = signal(0)
    const stop = effect(() => {
      n()
      onCleanup(() => ran.push('first'))
      onCleanup(() => {
        throw new Error('cleanup')
      })
      onCleanup(() => ran.push('last'))
    })
    expect(() => n.set(1)).not.toThrow()
    expect(ran).toEqual(['last', 'first'])
    expect(() => stop()).not.toThrow()
    expect(ran).toEqual(['last', 'first', 'last', 'first'])
    expect(errors).toEqual(['cleanup', 'cleanup'])
    log.mockRestore()
    onError(() => {})
  })
  it('a derived that threw is computed again when what it read changes: its readers follow', () => {
    const errors: string[] = []
    onError((e) => errors.push((e as Error).message))
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const text = signal('{"n":1}')
    const parsed = computed(() => JSON.parse(text()) as { n: number })
    const shown: number[] = []
    const caught: string[] = []
    // (one reader lets the error out, as a binding does; one catches it)
    const a = effect(() => void shown.push(parsed().n))
    const b = effect(() => {
      try {
        caught.push('' + parsed().n)
      } catch {
        caught.push('error')
      }
    })
    text.set('{"n":')
    text.set('{"n":2}')
    expect(shown).toEqual([1, 2])
    expect(caught).toEqual(['1', 'error', '2'])
    expect(errors.length).toBe(1)
    // (and again: a second failure, a second recovery)
    text.set('nope')
    text.set('{"n":3}')
    expect(shown).toEqual([1, 2, 3])
    expect(caught).toEqual(['1', 'error', '2', 'error', '3'])
    a()
    b()
    log.mockRestore()
    onError(() => {})
  })
})

describe('a long chain of derived values (D354: it was evaluated and marked by recursion, a call per link)', () => {
  const N = 50_000
  /** base → c[0] → … → c[N-1], each read once in order, as a list's rows read their running totals */
  const chain = () => {
    const base = signal(1)
    const cs: (() => number)[] = []
    for (let i = 0; i < N; i++) {
      const prev = i ? cs[i - 1] : base
      cs.push(computed(() => prev() + 1))
      cs[i]()
    }
    return { base, cs }
  }
  it('a write at its start reaches its end: read there, the new value', () => {
    const { base, cs } = chain()
    expect(cs[N - 1]()).toBe(N + 1)
    base.set(2)
    expect(cs[N - 1]()).toBe(N + 2)
    expect(cs[0]()).toBe(3)
    // (and one that changes nothing leaves every link as it was)
    base.set(2)
    expect(cs[N - 1]()).toBe(N + 2)
  })
  it('an effect at its end runs once per write, with the new value', () => {
    const { base, cs } = chain()
    const seen: number[] = []
    const stop = root((dispose) => (effect(() => void seen.push(cs[N - 1]())), dispose))
    base.set(5)
    base.set(6)
    expect(seen).toEqual([N + 1, N + 5, N + 6])
    stop()
  })
  it('a link that stops the change stops it there: nothing after it runs', () => {
    const base = signal(1)
    let runs = 0
    const cs: (() => number)[] = []
    for (let i = 0; i < N; i++) {
      const prev = i ? cs[i - 1] : base
      cs.push(i === 10 ? computed(() => (prev(), 0)) : computed(() => (runs++, prev() + 1)))
      cs[i]()
    }
    runs = 0
    base.set(2)
    expect(cs[N - 1]()).toBe(N - 11)
    expect(runs).toBe(10)
  })
  it('a link that throws: the error is its reader’s, and the chain works again once it does not', () => {
    const base = signal(1)
    const cs: (() => number)[] = []
    for (let i = 0; i < N; i++) {
      const prev = i ? cs[i - 1] : base
      cs.push(computed(() => { const v = prev(); if (i === 5 && v > 100) throw new Error('too much'); return v + 1 }))
      cs[i]()
    }
    base.set(200)
    expect(() => cs[N - 1]()).toThrow('too much')
    base.set(3)
    expect(cs[N - 1]()).toBe(N + 3)
  })
  it('a wide graph on a long chain: every reader of every link', () => {
    const { base, cs } = chain()
    const sums = [0, 1, 2].map((k) => computed(() => cs[N - 1 - k]() + cs[k]()))
    expect(sums.map((s) => s())).toEqual([N + 3, N + 3, N + 3])
    base.set(11)
    expect(sums.map((s) => s())).toEqual([N + 23, N + 23, N + 23])
  })
  it('a derived given its last value: after it threw there is none (it was handed the graph’s own node)', () => {
    const src = signal(0)
    const seen: unknown[] = []
    const c = computed<number>((prev) => {
      seen.push(prev)
      if (src() === 1) throw new Error('one')
      return src() + 10
    })
    expect(c()).toBe(10)
    src.set(1)
    expect(() => c()).toThrow('one')
    src.set(2)
    expect(c()).toBe(12)
    src.set(3)
    expect(c()).toBe(13)
    expect(seen).toEqual([undefined, 10, undefined, 12])
  })
})

describe('derived values that read each other (D357)', () => {
  it('is said — each was the other’s value before it had one: NaN, without a word; and under an effect, when the circle closed later, a million runs', () => {
    const a: any = computed(() => b() + 1)
    const b: any = computed(() => a() + 1)
    expect(() => a()).toThrow('a derived reads what reads it')
    expect(() => b()).toThrow('a derived reads what reads it')
    const self: any = computed(() => self() + 1)
    expect(() => self()).toThrow('a derived reads what reads it')
    // (a circle that closes when a state changes)
    const n = signal(1)
    const x: any = computed(() => (n() > 1 ? y() : 1))
    const y: any = computed(() => x() + 1)
    let runs = 0
    const errors: unknown[] = []
    onError((e) => errors.push(e))
    const dispose = root((d) => (effect(() => void (runs++, x(), y())), d))
    n.set(2)
    onError((e) => console.error(e))
    expect([runs < 10, String(errors[0])]).toEqual([true, expect.stringContaining('a derived reads what reads it')])
    // (and out of it again: the values are right)
    n.set(1)
    expect([x(), y()]).toEqual([1, 2])
    dispose()
  })
  it('a derived value read again by what it reads, when that is not itself, is as before: a diamond, and a value written while it runs', () => {
    const s = signal(1)
    const left = computed(() => s() + 1)
    const right = computed(() => s() * 2)
    const both = computed(() => left() + right() + left())
    expect(both()).toBe(6)
    s.set(2)
    expect(both()).toBe(10)
  })
})

