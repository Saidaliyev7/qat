import { Sig, batch, notify, readNode, untrack, writeNode } from './reactive'

/*
 * Deep reactivity (DECISIONS: B4). Plain objects, arrays, Maps and Sets are wrapped in a cached
 * Proxy that tracks reads per path segment and notifies per segment on write:
 *  - only plain objects (proto Object.prototype or null), arrays, and exact Map/Set instances are
 *    proxied; class instances, Date, DOM nodes, functions and frozen objects pass through;
 *  - nested values are proxied lazily on read; the same raw object always yields the same proxy;
 *  - array mutators run batched and untracked; `push` notifies the new indices and `length`;
 *  - iteration (`for…of`, `map`, `Object.keys`, Map/Set iterators, `size`) tracks the key set;
 *  - writes of an `Object.is`-equal value notify nothing; writes through `raw(x)` are not tracked.
 */

const RAW = Symbol()
const KEYS = Symbol()
const proxies = new WeakMap<object, object>()
const nodes = new WeakMap<object, Map<unknown, Sig>>()
const MUTATORS = /^(push|pop|shift|unshift|splice|sort|reverse|fill|copyWithin)$/
const own = Object.hasOwn

/** the node for `key` of `target`; `value` seeds it when created */
function node(t: object, key: unknown, value?: unknown): Sig {
  let m = nodes.get(t)
  m || nodes.set(t, (m = new Map()))
  let n = m.get(key)
  n || m.set(key, (n = new Sig(value)))
  return n
}

/** write `key`'s node if anyone ever read it; `force` notifies even for an equal value */
const touch = (t: object, key: unknown, value?: unknown, force?: boolean) => {
  const n = nodes.get(t)?.get(key)
  n && (key === KEYS || force ? ((n._value = value), notify(n)) : writeNode(n, value))
}

const track = (t: object, key: unknown, value?: unknown) => readNode(node(t, key, value))

const objects: ProxyHandler<any> = {
  get(t, key, receiver) {
    if (key === RAW) return t
    const v = Reflect.get(t, key, receiver)
    if (typeof key === 'symbol') return v
    if (typeof v === 'function')
      return Array.isArray(t) && MUTATORS.test(key)
        ? function (this: unknown, ...args: unknown[]) {
            let r: unknown
            batch(() => (r = untrack(() => v.apply(this, args))))
            return r
          }
        : own(t, key)
          ? (track(t, key, v), v)
          : v
    track(t, key, v)
    return deep(v)
  },
  set(t, key, value, receiver) {
    const v = raw(value)
    const had = own(t, key)
    const old = t[key]
    const len = t.length
    const ok = Reflect.set(t, key, v, receiver)
    if (!had || !Object.is(old, v))
      batch(() => {
        touch(t, key, v)
        // arrays: shrinking clears the dropped indices; any change may move `length`
        for (let i = t.length; i < len; i++) touch(t, '' + i)
        len === undefined || touch(t, 'length', t.length)
        had || touch(t, KEYS)
      })
    return ok
  },
  deleteProperty(t, key) {
    const had = own(t, key)
    const ok = Reflect.deleteProperty(t, key)
    had && batch(() => (touch(t, key), touch(t, KEYS)))
    return ok
  },
  has(t, key) {
    typeof key === 'symbol' || track(t, key, t[key])
    return Reflect.has(t, key)
  },
  ownKeys(t) {
    Array.isArray(t) ? track(t, 'length', t.length) : track(t, KEYS)
    return Reflect.ownKeys(t)
  },
}

type Coll = Map<unknown, unknown> & Set<unknown>

/** Map/Set methods, called with `this` = the proxy */
const methods: Record<PropertyKey, (this: Coll, ...a: any[]) => unknown> = {
  get(key) {
    const t = raw(this)
    const k = raw(key)
    track(t, k, t.get(k))
    return deep(t.get(k))
  },
  has(key) {
    const t = raw(this)
    const k = raw(key)
    track(t, k, t.get?.(k))
    return t.has(k)
  },
  set(key, value) {
    const t = raw(this)
    const k = raw(key)
    const v = raw(value)
    const had = t.has(k)
    const old = t.get(k)
    t.set(k, v)
    // a Map's iteration reads its values too, so any change re-runs iterators
    ;(!had || !Object.is(old, v)) && batch(() => (touch(t, k, v, !had), touch(t, KEYS)))
    return this
  },
  add(value) {
    const t = raw(this)
    const v = raw(value)
    t.has(v) || (t.add(v), batch(() => (touch(t, v, undefined, true), touch(t, KEYS))))
    return this
  },
  delete(key) {
    const t = raw(this)
    const k = raw(key)
    const had = t.delete(k)
    had && batch(() => (touch(t, k, undefined, true), touch(t, KEYS)))
    return had
  },
  clear() {
    const t = raw(this)
    const keys = [...t.keys()]
    t.clear()
    keys.length && batch(() => (keys.forEach((k) => touch(t, k, undefined, true)), touch(t, KEYS)))
  },
  forEach(fn, self) {
    const t = raw(this)
    track(t, KEYS)
    t.forEach((v, k) => fn.call(self, deep(v), deep(k), this))
  },
  keys() {
    return iterate(this, 'keys')
  },
  values() {
    return iterate(this, 'values')
  },
  entries() {
    return iterate(this, 'entries')
  },
  [Symbol.iterator]() {
    return iterate(this, Symbol.iterator)
  },
}

function iterate(p: Coll, kind: 'keys' | 'values' | 'entries' | typeof Symbol.iterator) {
  const t = raw(p)
  track(t, KEYS)
  const it = t[kind]()
  return {
    next() {
      const r = it.next()
      if (!r.done) r.value = Array.isArray(r.value) ? r.value.map(deep) : deep(r.value)
      return r
    },
    [Symbol.iterator]() {
      return this
    },
  }
}

const collections: ProxyHandler<Coll> = {
  get(t, key) {
    if (key === RAW) return t
    if (key === 'size') return track(t, KEYS), t.size
    return own(methods, key) && key in t ? methods[key] : Reflect.get(t, key, t)
  },
}

/**
 * Wrap a plain object, array, Map or Set in a deep-reactive proxy (identity for anything else).
 * Compiled from `state(init)`; proxies are cached per raw object.
 * @example const todos = deep([{ done: false }]); effect(() => log(todos[0].done)); todos[0].done = true
 */
export function deep<T>(value: T): T {
  if (!value || typeof value !== 'object' || Object.isFrozen(value) || (value as any)[RAW]) return value
  const p = Object.getPrototypeOf(value)
  const coll = p === Map.prototype || p === Set.prototype
  if (!coll && !Array.isArray(value) && p !== Object.prototype && p !== null) return value
  let x = proxies.get(value)
  x || proxies.set(value, (x = new Proxy(value, coll ? (collections as ProxyHandler<any>) : objects)))
  return x as T
}

/**
 * The plain object behind a deep proxy (identity for anything else). Pass it to `structuredClone`,
 * `postMessage` and third-party code that mutates; writes through it are not tracked.
 * @example structuredClone(raw(todos))
 */
export function raw<T>(value: T): T {
  return (value && (value as any)[RAW]) || value
}
