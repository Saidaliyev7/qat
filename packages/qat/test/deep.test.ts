import { describe, expect, it, vi } from 'vitest'
import { SIG, computed, effect, getOwner, root, signal, u } from '../src'
import { deep, raw } from '../src/deep'
import '../src/deep-collections'

describe('deep', () => {
  it('tracks object properties individually', () => {
    const o = deep({ a: 1, b: 1 })
    const fa = vi.fn(() => o.a)
    const fb = vi.fn(() => o.b)
    effect(fa)
    effect(fb)
    o.a = 2
    expect(fa).toHaveBeenCalledTimes(2)
    expect(fb).toHaveBeenCalledTimes(1)
  })
  it('tracks nested objects lazily, with stable proxy identity', () => {
    const o = deep({ user: { name: 'ada' } })
    expect(o.user).toBe(o.user)
    const seen: string[] = []
    effect(() => {
      seen.push(o.user.name)
    })
    o.user.name = 'grace'
    expect(seen).toEqual(['ada', 'grace'])
  })
  it('replacing a nested object notifies its readers', () => {
    const o = deep({ user: { name: 'ada' } })
    const seen: string[] = []
    effect(() => {
      seen.push(o.user.name)
    })
    o.user = { name: 'linus' }
    expect(seen).toEqual(['ada', 'linus'])
  })
  it('array mutators mutate in place and notify once (batched)', () => {
    const list = deep([1, 2, 3])
    const target = raw(list)
    const fn = vi.fn(() => list.length)
    effect(fn)
    list.push(4, 5)
    expect(fn).toHaveBeenCalledTimes(2)
    expect(raw(list)).toBe(target)
    expect(target).toEqual([1, 2, 3, 4, 5])
  })
  it('array iteration re-runs on structural change', () => {
    const list = deep([{ t: 'a' }, { t: 'b' }])
    const seen: string[] = []
    effect(() => {
      seen.push(list.map((x) => x.t).join(','))
    })
    list.splice(0, 1)
    list.push({ t: 'c' })
    list[0].t = 'B'
    expect(seen).toEqual(['a,b', 'b', 'b,c', 'B,c'])
  })
  it('notifies at the property level for index writes', () => {
    const list = deep([0, 0, 0])
    const f0 = vi.fn(() => list[0])
    const f2 = vi.fn(() => list[2])
    effect(f0)
    effect(f2)
    list[2] = 1
    expect(f0).toHaveBeenCalledTimes(1)
    expect(f2).toHaveBeenCalledTimes(2)
  })
  it('mutators called inside an effect do not subscribe it (no loops)', () => {
    const list = deep<number[]>([])
    const trigger = signal(0)
    effect(() => {
      list.push(trigger())
    })
    trigger.set(1)
    expect(raw(list)).toEqual([0, 1])
  })
  it('shrinking length notifies removed indices', () => {
    const list = deep([1, 2, 3])
    const f = vi.fn(() => list[2])
    effect(f)
    list.length = 1
    expect(f).toHaveBeenCalledTimes(2)
  })
  it('adding/deleting keys notifies key iteration', () => {
    const o = deep<Record<string, number>>({ a: 1 })
    const keys = computed(() => Object.keys(o).join())
    expect(keys()).toBe('a')
    o.b = 2
    expect(keys()).toBe('a,b')
    delete o.a
    expect(keys()).toBe('b')
  })
  it('`in` is tracked', () => {
    const o = deep<Record<string, number>>({})
    const has = computed(() => 'x' in o)
    expect(has()).toBe(false)
    o.x = 1
    expect(has()).toBe(true)
  })
  it('`in` follows a key added or deleted with the value undefined, and an array\'s length', () => {
    const o = deep<Record<string, unknown>>({})
    const seen: boolean[] = []
    effect(() => void seen.push('x' in o))
    o.x = undefined
    delete o.x
    expect(seen).toEqual([false, true, false])
    const a = deep([1, 2, 3])
    const has: boolean[] = []
    effect(() => void has.push(2 in a))
    a.length = 1
    a.push(5, 6)
    expect(has).toEqual([true, false, true])
  })
  it('a Map or Set value that is an array is that array when iterated, not a copy', () => {
    const m = deep(new Map<string, number[]>([['a', [1]]]))
    for (const v of m.values()) v.push(2)
    expect(m.get('a')).toEqual([1, 2])
    const s = deep(new Set<number[]>([[1]]))
    for (const v of s) expect(s.has(v)).toBe(true)
    for (const v of s.keys()) expect(s.has(v)).toBe(true)
    // (pairs stay pairs: a Map's own iterator and entries(), a Set's entries())
    expect([...m][0][0]).toBe('a')
    expect([...m.entries()][0][1]).toBe(m.get('a'))
    const [x, y] = [...s.entries()][0]
    expect(x).toBe(y)
    const seen: number[] = []
    effect(() => void seen.push([...m.keys()].length))
    m.set('b', [])
    expect(seen).toEqual([1, 2])
  })
  it('does not proxy class instances, Date, WeakMap, functions, DOM-like objects', () => {
    const d = new Date()
    const w = new WeakMap()
    class K {}
    const k = new K()
    const f = () => 1
    class MyMap extends Map {}
    const sub = new MyMap()
    for (const v of [d, w, k, f, sub]) expect(deep(v)).toBe(v)
    const o = deep({ d, k })
    expect(o.d).toBe(d)
    expect(o.k).toBe(k)
  })
  it('stores raw values when assigning proxies', () => {
    const a = deep({ x: 1 })
    const b = deep<{ ref?: { x: number } }>({})
    b.ref = a
    expect(raw(b).ref).toBe(raw(a))
    expect(b.ref).toBe(a)
  })
  it('equal writes do not notify', () => {
    const o = deep({ a: 1 })
    const fn = vi.fn(() => o.a)
    effect(fn)
    o.a = 1
    expect(fn).toHaveBeenCalledTimes(1)
  })
  it('signal(deep(x)): replacing the whole value notifies, in-place edits notify readers', () => {
    const todos = signal(deep([{ done: false }]))
    const seen: string[] = []
    effect(() => {
      seen.push(todos().map((t) => (t.done ? 'x' : 'o')).join(''))
    })
    todos()[0].done = true
    todos.set(deep([{ done: false }, { done: false }]))
    todos().push({ done: true })
    expect(seen).toEqual(['o', 'x', 'oo', 'oox'])
  })

  // ---- B4: cache identity, raw, path-level tracking
  it('caches proxies: the same raw object always yields the same proxy; raw() returns it', () => {
    const inner = { n: 1 }
    const o = { a: inner, b: inner }
    const p = deep(o)
    expect(deep(o)).toBe(p)
    expect(deep(p)).toBe(p)
    expect(p.a).toBe(p.b)
    expect(raw(p)).toBe(o)
    expect(raw(p.a)).toBe(inner)
    expect(raw(p.a)).toBe(raw(p.b))
    expect(raw(42)).toBe(42)
  })
  it('tracks at the path level: list[3].name re-runs only for that path, length or identity', () => {
    const list = deep(Array.from({ length: 5 }, (_, i) => ({ name: 'n' + i })))
    const fn = vi.fn(() => list[3].name)
    effect(fn)
    list[2].name = 'x'
    list[4].name = 'y'
    expect(fn).toHaveBeenCalledTimes(1)
    list[3].name = 'z'
    expect(fn).toHaveBeenCalledTimes(2)
    list[3] = { name: 'w' }
    expect(fn).toHaveBeenCalledTimes(3)
  })
  it('push notifies length and the new index only', () => {
    const list = deep([1, 2])
    const first = vi.fn(() => list[0])
    const len = vi.fn(() => list.length)
    const third = vi.fn(() => list[2])
    effect(first)
    effect(len)
    effect(third)
    list.push(3)
    expect(first).toHaveBeenCalledTimes(1)
    expect(len).toHaveBeenCalledTimes(2)
    expect(third).toHaveBeenCalledTimes(2)
  })
  it('writes through raw() are not tracked', () => {
    const o = deep({ a: 1 })
    const fn = vi.fn(() => o.a)
    effect(fn)
    raw(o).a = 2
    expect(fn).toHaveBeenCalledTimes(1)
    expect(o.a).toBe(2)
  })
  it('JSON.stringify works on proxies; structuredClone needs raw()', () => {
    const o = deep({ a: [1, { b: 2 }], m: 'x' })
    expect(JSON.stringify(o)).toBe('{"a":[1,{"b":2}],"m":"x"}')
    expect(structuredClone(raw(o))).toEqual({ a: [1, { b: 2 }], m: 'x' })
  })

  // ---- B4: Map and Set are deep
  it('Map: get/has are tracked per key, set/delete notify that key', () => {
    const m = deep(new Map<string, number>([['a', 1]]))
    const a = vi.fn(() => m.get('a'))
    const hasB = vi.fn(() => m.has('b'))
    effect(a)
    effect(hasB)
    m.set('a', 1)
    expect(a).toHaveBeenCalledTimes(1)
    m.set('a', 2)
    expect(a).toHaveBeenCalledTimes(2)
    expect(hasB).toHaveBeenCalledTimes(1)
    m.set('b', 0)
    expect(hasB).toHaveBeenCalledTimes(2)
    m.delete('a')
    expect(a).toHaveBeenCalledTimes(3)
    expect(m.get('a')).toBeUndefined()
  })
  it('Map: size and iteration track the key set and values; values come back deep', () => {
    const m = deep(new Map<string, { n: number }>([['x', { n: 1 }]]))
    const seen: string[] = []
    effect(() => {
      seen.push([...m].map(([k, v]) => k + v.n).join() + '/' + m.size)
    })
    m.set('y', { n: 2 })
    m.get('x')!.n = 5
    m.clear()
    expect(seen).toEqual(['x1/1', 'x1,y2/2', 'x5,y2/2', '/0'])
    const v = { n: 1 }
    m.set('z', v)
    expect(raw(m.get('z'))).toBe(v)
    expect(m.get('z')).toBe(m.get('z'))
  })
  it('Map: forEach/keys/values/entries are tracked', () => {
    const m = deep(new Map([[1, 'a']]))
    const fn = vi.fn(() => {
      m.forEach(() => {})
      ;[...m.keys(), ...m.values(), ...m.entries()]
    })
    effect(fn)
    m.set(2, 'b')
    expect(fn).toHaveBeenCalledTimes(2)
  })
  it('Map: proxied objects work as keys', () => {
    const key = deep({ id: 1 })
    const m = deep(new Map())
    m.set(key, 'v')
    expect(m.get(raw(key))).toBe('v')
    expect(m.has(key)).toBe(true)
  })
  it('Set: add/has/delete/size/iteration are reactive', () => {
    const s = deep(new Set<string>())
    const has = vi.fn(() => s.has('a'))
    const size = vi.fn(() => s.size)
    effect(has)
    effect(size)
    s.add('a')
    s.add('a')
    expect(has).toHaveBeenCalledTimes(2)
    expect(size).toHaveBeenCalledTimes(2)
    s.add('b')
    expect(has).toHaveBeenCalledTimes(2)
    expect(size).toHaveBeenCalledTimes(3)
    s.delete('a')
    expect(has).toHaveBeenCalledTimes(3)
    expect([...s]).toEqual(['b'])
    expect((s as any).get).toBeUndefined()
  })
  it('Set: values come back deep', () => {
    const item = { done: false }
    const s = deep(new Set([item]))
    const fn = vi.fn(() => [...s][0].done)
    effect(fn)
    ;[...s][0].done = true
    expect(fn).toHaveBeenCalledTimes(2)
  })
})

describe('u (B1)', () => {
  it('reads signals and computeds (tracked) and passes everything else through', () => {
    const s = signal(1)
    const c = computed(() => s() * 10)
    const plainFn = () => 99
    expect(u(s)).toBe(1)
    expect(u(c)).toBe(10)
    expect(u(plainFn)).toBe(plainFn)
    expect(u('x')).toBe('x')
    expect(u(null)).toBe(null)
    const fn = vi.fn(() => u(s) + u(c))
    effect(fn)
    s.set(2)
    expect(fn).toHaveBeenCalledTimes(2)
  })
  it('signals and computeds carry the SIG tag', () => {
    expect((signal(0) as any)[SIG]).toBeTruthy()
    expect((computed(() => 0) as any)[SIG]).toBeTruthy()
    expect(SIG).toBe(Symbol.for('qat'))
  })
})

describe('raw API: the deep-capable pattern (D13 revised)', () => {
  it('signal(null), set(deep(obj)), then mutating a field notifies', () => {
    const user = signal<{ name: string } | null>(null)
    const seen: string[] = []
    effect(() => {
      seen.push(user()?.name ?? 'none')
    })
    user.set(deep({ name: 'Ada' }))
    user()!.name = 'Grace'
    expect(seen).toEqual(['none', 'Ada', 'Grace'])
  })
})

describe('a list’s keys are not its length (D365)', () => {
  const seen = (read: () => unknown) => {
    const out: unknown[] = []
    root(() => effect(() => void out.push(read())))
    return out
  }
  it('`i in list`, Object.keys and for…in follow a deleted place and a filled one', () => {
    const a: any = deep([10, 20, 30])
    const has = seen(() => 1 in a)
    const keys = seen(() => Object.keys(a).join())
    const forIn = seen(() => {
      let n = 0
      for (const k in a) n += k ? 1 : 0
      return n
    })
    delete a[1]
    expect([has, keys, forIn]).toEqual([[true, false], ['0,1,2', '0,2'], [3, 2]])
    a[1] = undefined // (filled with no value: there again)
    expect([has, keys, forIn]).toEqual([[true, false, true], ['0,1,2', '0,2', '0,1,2'], [3, 2, 3]])
  })
  it('map and forEach over a list with an empty place see it filled, and a place with no value deleted', () => {
    const a: any = deep([10, , 30])
    const mapped = seen(() => JSON.stringify(a.map((x: number) => x * 2)))
    a[1] = 5
    expect(mapped).toEqual(['[20,null,60]', '[20,10,60]'])
    const b: any = deep([undefined, 1])
    const count = seen(() => {
      let n = 0
      b.forEach(() => n++)
      return n
    })
    delete b[0]
    expect(count).toEqual([2, 1])
  })
  it('a place past the end, a list cut short, and a name of its own', () => {
    const a: any = deep([undefined, undefined, undefined])
    const has = seen(() => 2 in a)
    a.length = 1
    a.push(undefined, undefined)
    expect(has).toEqual([true, false, true])
    const keys = seen(() => Object.keys(a).join())
    a.note = 1
    expect(keys).toEqual(['0,1,2', '0,1,2,note'])
  })
  it('a write of an equal value still runs nothing; map reads each item through one link', () => {
    const a: any = deep([1, 2, 3])
    const has = seen(() => 1 in a)
    a[1] = 2
    a[0] = 9
    expect(has).toEqual([true])
    const big: any = deep(Array.from({ length: 100 }, (_, i) => i))
    let node: any
    root(() => effect(() => ((node = getOwner()), void big.map((x: number) => x))))
    // (the length, then each item once: it was two links an item)
    expect((Object.values(node).find((v) => Array.isArray(v) && v.length > 50) as unknown[]).length).toBe(101)
  })
})
