// SPDX-License-Identifier: MIT
// `@qatjs/core/deep/collections`: deep Map and Set. Importing it installs the handler; the compiler imports
// it when a `state` initializer is a Map/Set literal or constructor (DECISIONS: D9).
import { KEYS, RAW, deep, own, raw, touch, track, useCollections } from './deep-proxy'
import { batch } from './reactive'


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
}

// iteration: keys/values/entries/[Symbol.iterator] track the key set and yield deep values
// (each a generator: the key set is tracked as the iteration starts)
for (const kind of ['keys', 'values', 'entries', Symbol.iterator] as const)
  methods[kind] = function* () {
    const t = raw(this)
    track(t, KEYS)
    // (a [key, value] pair where the iterator is the collection's `entries` — a Map's own is; a
    // value that is itself an array is that array, deep, never a copy of it)
    for (const v of t[kind]()) yield t[kind] == t.entries ? (v as unknown[]).map(deep) : deep(v)
  }

useCollections({
  get(t: Coll, key) {
    if (key === RAW) return t
    if (key === 'size') return track(t, KEYS), t.size
    return own(methods, key) && key in t ? methods[key] : Reflect.get(t, key, t)
  },
})
