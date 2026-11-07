// SPDX-License-Identifier: MIT
/**
 * `@qatjs/devtools/hot` (Phase 8 §6.3): what a recording build calls (`qatjs compress --report`,
 * `qatjs repro`). The compiler emits the same calls it emits for `qatjs dev`'s client — `hot.s` for a
 * component's state, `hot.store` for a store, `hot.h` for a handler, `hot.d` for a bound node — with
 * the file's graph path instead of its URL, so the action log and `snapshot()` name everything by
 * program-graph id in production too. Nothing is swapped: a component is called as it is.
 */
import { type Act, type InstanceRef, active, dom, handler, loadFn, register, resume, routeLoad, useRouter } from './index'

/** the component whose setup is running (what its state, loads and forms belong to) */
let current: InstanceRef | null = null
const loc = () => (typeof location === 'undefined' ? '/' : location.pathname + location.search)

export const hot = {
  /** a component: its setup runs as the current instance */
  c<P, R>(file: string, name: string, impl: (props: P) => R): (props: P) => R {
    const id = `${file}#${name}`
    const wrapper = function (props: P) {
      const outer = current
      current = { ref: {}, id, at: loc() }
      try {
        return impl(props)
      } finally {
        current = outer
      }
    }
    return Object.assign(wrapper, impl)
  },
  /** a component's state: `hot.s("count", "number", () => signal(0))` */
  s<T>(name: string, _tag: string, make: () => T): T {
    const v = make()
    if (current) register('state', `${current.id}.${name}`, v, current)
    return v
  },
  /** module-scope state in a `.qx` file */
  m<T>(file: string, name: string, _tag: string, make: () => T): T {
    const v = make()
    register('signal', `${file}#${name}`, v)
    return v
  },
  /** `export const x = signal(…)` in a plain module */
  signal(file: string, name: string, fn: (...a: any[]) => any, ...args: unknown[]): any {
    const v = fn(...args)
    register('signal', `${file}#${name}`, v)
    return v
  },
  /** `export const cart = store({ … })` */
  store(file: string, name: string, fn: (def: any) => any, def: any): any {
    const s = fn(def)
    register('store', `${file}#${name}`, s, null, def)
    return s
  },
  /** `store.scoped({ … })` inside `name`: one instance per calling component */
  scoped(file: string, name: string, fn: (def: any) => any, def: any): any {
    const s = fn(def)
    register('store', `${file}#${name}`, s, current, def)
    return s
  },
  /** a component's load: `hot.l("user", createLoad, fn, options)` (its function answers a restore, and carries its event) */
  l(name: string, create: (fn: any, o?: any) => any, fn: any, options?: any): any {
    const w = typeof fn === 'function' ? loadFn(fn) : null
    const l = create(w ? w.fn : fn, options)
    w?.own(l)
    if (current) register('load', `${current.id}.${name}`, l, current, options ?? {})
    return l
  },
  /** a route's load in routes.js: `load: hot.rl(file, "/products/:id", fn)` */
  rl: <F>(file: string, id: string, fn: F): F => routeLoad(`${file}#${id}`, fn),
  /** before an `await`: the attribution it carries — `await x` is `hot.w(hot.k(), await x)` */
  k: (): Act | null => active(),
  /** after an `await`: its continuation runs in the attribution it carried */
  w: <T>(a: Act | null, v: T): T => resume(a, v) as T,
  /** a component's form (or another named value): `hot.n("f", "form", form(…))` */
  n<T>(name: string, kind: 'form', v: T): T {
    if (current) register(kind, `${current.id}.${name}`, v, current)
    return v
  },
  /** a handler named by its graph id */
  h: (file: string, id: string, fn: any): any => handler(`${file}#${id}`, fn),
  /** a bound node */
  d: (file: string, id: string, el: Element): void => dom(`${file}#${id}`, el),
  /** the app's router */
  r: <R>(file: string, router: R): R => useRouter(file, router),
}
