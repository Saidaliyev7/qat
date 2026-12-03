// SPDX-License-Identifier: MIT
import { Sig, batch, notify, readNode, untrack, writeNode } from './reactive'

/*
 * Deep reactivity (DECISIONS: B4). Plain objects and arrays — and Maps/Sets once
 * `@qatjs/core/deep/collections` is loaded — are wrapped in a cached Proxy that tracks reads per path
 * segment and notifies per segment on write:
 *  - only plain objects (proto Object.prototype or null), arrays, and exact Map/Set instances are
 *    proxied; class instances, Date, DOM nodes, functions and frozen objects pass through;
 *  - nested values are proxied lazily on read; the same raw object always yields the same proxy;
 *  - array mutators run batched and untracked; `push` notifies the new indices and `length`;
 *  - iteration (`for…of`, `map`, `Object.keys`, Map/Set iterators, `size`) tracks the key set;
 *  - writes of an `Object.is`-equal value notify nothing; writes through `raw(x)` are not tracked.
 */

/** @internal */
export const RAW = Symbol()
/** @internal the key-set node of a target */
export const KEYS = Symbol()
const proxies = new WeakMap<object, object>()
const nodes = new WeakMap<object, Map<unknown, Sig>>()
/** @internal Map/Set handler, installed by `@qatjs/core/deep/collections` */
let collections: ProxyHandler<any> | undefined
/** @internal */
export const useCollections = (h: ProxyHandler<any>) => void (collections = h)
const MUTATORS = /^(push|pop|shift|unshift|splice|sort|reverse|fill|copyWithin)$/
/** @internal */
export const own = Object.hasOwn

/** the node for `key` of `target`; `value` seeds it when created */
function node(t: object, key: unknown, value?: unknown): Sig {
  let m = nodes.get(t)
  m || nodes.set(t, (m = new Map()))
  let n = m.get(key)
  n || m.set(key, (n = new Sig(value)))
  return n
}

/** @internal write `key`'s node if anyone ever read it; `force` notifies even for an equal value */
export const touch = (t: object, key: unknown, value?: unknown, force?: boolean) => {
  const n = nodes.get(t)?.get(key)
  n && (key === KEYS || force ? ((n._value = value), notify(n)) : writeNode(n, value))
}

/** @internal */
export const track = (t: object, key: unknown, value?: unknown) => readNode(node(t, key, value))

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
        // (a key that was not there: told whatever its value — `i in list` asked about it, and
        // an empty place filled with `undefined` changes that answer and no value)
        touch(t, key, v, !had)
        // arrays: shrinking clears the dropped indices; any change may move `length`
        for (let i = t.length; i < len; i++) touch(t, '' + i, undefined, true)
        len === undefined || touch(t, 'length', t.length)
        had || touch(t, KEYS)
      })
    return ok
  },
  deleteProperty(t, key) {
    const had = own(t, key)
    const ok = delete t[key]
    had && batch(() => (touch(t, key, undefined, true), touch(t, KEYS)))
    return ok
  },
  // (`key in x` is a question about the key set, as iteration is: a key added or deleted with the
  // value `undefined` changes its answer and no value)
  // (a list: about that one place — its keys are not its length. `delete list[1]` and an empty
  // place filled leave the length as it was, and `1 in list`, `Object.keys(list)`, `for…in` and a
  // `map` over a list with an empty place were not run again, D365. The place's own node, which
  // the read that follows in `map` and `forEach` asks for too: one link for each item, not two)
  has(t, key) {
    typeof key === 'symbol' || (Array.isArray(t) ? track(t, key, t[key as any]) : track(t, KEYS))
    return key in t
  },
  ownKeys(t) {
    Array.isArray(t) && track(t, 'length', t.length)
    track(t, KEYS)
    return Reflect.ownKeys(t)
  },
}

/**
 * Wrap a plain object or array (or Map/Set, with `@qatjs/core/deep/collections`) in a deep-reactive proxy
 * (identity for anything else).
 * Compiled from `state(init)`; proxies are cached per raw object.
 * @example const todos = deep([{ done: false }]); effect(() => log(todos[0].done)); todos[0].done = true
 */
export function deep<T>(value: T): T {
  if (!value || typeof value !== 'object' || Object.isFrozen(value) || (value as any)[RAW]) return value
  const p = Object.getPrototypeOf(value)
  const coll = collections && (p === Map.prototype || p === Set.prototype)
  if (!coll && !Array.isArray(value) && p !== Object.prototype && p !== null) return value
  let x = proxies.get(value)
  x || proxies.set(value, (x = new Proxy(value, coll ? collections! : objects)))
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
