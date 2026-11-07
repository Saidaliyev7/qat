// SPDX-License-Identifier: MIT
/**
 * `@qatjs/core/scenario` (Phase 12 B3, D314): try a change before making it. A scenario is a branch of the
 * page's state: `s.of(orders)` is `orders` as the branch sees it — reads fall through to the real
 * value until the branch writes one (copy on write: an object by key, an array whole), and every
 * write is recorded. `s.mutate(target, apply, commit)` is a change the backend must accept: applied
 * to the branch now, its `commit` (the request) queued. Under `<App scope={s} />` (or
 * `within(s, …)`), `scoped(x)` is the branch's view, and loads have a cache of the scenario's own:
 * nothing reaches the page's. `<Compare scope={s}>` renders its children twice, as things are and
 * as the scenario would make them. `s.diff()` lists what the branch changed.
 *
 * `s.commit()` is ordered, not atomic: the conflicts first — a field the branch wrote that changed
 * meanwhile (a live push, another session) is `QX-SCENARIO-CONFLICT`, listed; a field of a shared
 * document (@qatjs/core/sync) merges instead — then each recorded step in order, a mutate through its own
 * request (the server checks it again). The first that fails stops the commit, with a report; the
 * branch stays open with the steps left. `commit({ transaction })` is reserved.
 * @example const s = scenario({ name: 'Move to courier' }); for (const o of picked) s.mutate(o, (d) => (d.status = 'On the way'), () => setStatus(o.id, 'On the way'))
 */
// (built apart: it shares no code with the core's split and must not move its bytes)
import { type Signal, batch, component, inject, insert, provide, signal, untrack } from '@qatjs/core'
import { deep, raw } from '@qatjs/core/deep'

/** a recorded step: a write [target, key, value], or a mutate */
type Step = [object, PropertyKey, unknown] | { t: object; apply: (d: any) => void; commit: () => unknown }
export interface Change {
  /** `orders[10482].status`: the root's name, an element by its `id` (else its index), the key */
  path: string
  before: unknown
  after: unknown
}
export interface CommitReport {
  ok: boolean
  /** the steps done (they are now the page's state) */
  done: number
  /** QX-SCENARIO-CONFLICT: what changed meanwhile; nothing was committed */
  code?: 'QX-SCENARIO-CONFLICT'
  fields?: string[]
  /** the step that failed, and why; those after it are still in the branch */
  failed?: { step: number; error: unknown }
  left?: number
}
export interface Scenario {
  readonly id: string
  readonly name: string
  /** 'open', 'committing', 'committed', 'conflict', 'failed', 'discarded' */
  readonly state: Signal<string>
  /** `x` as the branch sees it (`name`: what `diff()` calls it) */
  of<T>(x: T, name?: string): T
  /** run `fn` in the scenario: `scoped(x)` is the branch's view in it */
  run<T>(fn: () => T): T
  /** a change the backend must accept: `apply` on the branch now, `commit` queued for `s.commit()` */
  mutate<T extends object>(target: T, apply: (draft: T) => void, commit: () => unknown): void
  diff(): Change[]
  commit(o?: { transaction?: boolean }): Promise<CommitReport>
  discard(): void
}

const SCOPE = Symbol.for('qat.scenario')
const ALL = Symbol()
const G: any = globalThis
let running: Scenario | null = null
const MUTATORS = /^(push|pop|shift|unshift|splice|sort|reverse|fill|copyWithin)$/
const obj = (v: unknown): v is object => !!v && typeof v == 'object'

/**
 * A scenario: a branch of the page's state, written copy on write, committed in order.
 * @example const s = scenario({ name: 'Raise prices' }); s.of(products)[0].price = 12; s.diff()
 */
export function scenario(o: { name: string }): Scenario {
  type Slot = { s: Signal<unknown>; base: unknown }
  let over = new WeakMap<object, Map<PropertyKey, Slot>>()
  let written: [object, PropertyKey][] = []
  let steps: Step[] = []
  let quiet = 0
  const ver = new WeakMap<object, Signal<number>>()
  const views = new WeakMap<object, object>()
  const up = new WeakMap<object, [object | string, PropertyKey?]>()
  const state = signal('open')
  /** a target's version: read by every read of it, bumped when the branch first writes one of its keys */
  const version = (t: object) => ver.get(t) ?? (ver.set(t, signal(0)), ver.get(t)!)
  /** what the branch holds for `t`: its own copy of an array, else the target itself */
  const base = (t: any) => (over.get(t)?.get(ALL)?.s() as any) ?? deep(t)
  const write = (t: object, k: PropertyKey, v: unknown) => {
    const m = over.get(t) ?? (over.set(t, new Map()), over.get(t)!)
    const slot = m.get(k)
    if (slot) slot.s.set(v)
    else m.set(k, { s: signal(v), base: untrack(() => (deep(t) as any)[k]) }), written.push([t, k]), version(t).update((n) => n + 1)
    quiet || steps.push([t, k, raw(v)])
  }
  const path = (t: object, k?: PropertyKey): string => {
    const [p, key] = up.get(t) ?? ['?']
    const seg = (x: object, i?: PropertyKey) => (Array.isArray(x) && i !== undefined ? `[${(raw(untrack(() => (base(x) as any)[i])) as any)?.id ?? String(i)}]` : i === undefined ? '' : '.' + String(i))
    const here = typeof p == 'string' ? p : path(p as object) + seg(p as object, key)
    return k === undefined || k === ALL ? here : here + seg(t, k)
  }
  const of = <T>(x: T, name?: string): T => {
    const t = raw(x)
    if (!obj(t)) return x
    if (name) up.set(t, [name])
    let v = views.get(t)
    if (!v)
      views.set(
        t,
        (v = new Proxy(t, {
          get(t: any, k) {
            version(t)()
            if (Array.isArray(t) && typeof k == 'string' && MUTATORS.test(k))
              return (...a: unknown[]) => {
                const copy = [...untrack(() => base(t))]
                const r = (Array.prototype as any)[k].apply(copy, a)
                write(t, ALL, copy)
                return r
              }
            const slot = over.get(t)?.get(k)
            const val = slot ? slot.s() : base(t)[k]
            if (!obj(val) || typeof k == 'symbol') return val
            const r = raw(val)
            up.has(r) || up.set(r, [t, k])
            return of(r)
          },
          set: (t, k, val) => (Array.isArray(t) && k != 'length' ? (proxy(t) as any).splice(+String(k), 1, val) : write(t, k, val), true),
          deleteProperty: (t, k) => (write(t, k, undefined), true),
          has: (t, k) => (version(t)(), k in base(t)),
          ownKeys: (t) => (version(t)(), Reflect.ownKeys(base(t))),
        })),
      )
    return v as T
  }
  const proxy = (t: object) => of(t)
  const clear = () => {
    const was = written
    over = new WeakMap()
    written = []
    steps = []
    // (then what read the branch reads the page's state again)
    batch(() => was.forEach(([t]) => version(t).update((n) => n + 1)))
  }
  const s: Scenario = {
    id: o.name.replace(/\W+/g, '-').toLowerCase() + '-' + Math.random().toString(36).slice(2, 7),
    name: o.name,
    state,
    of,
    run(fn) {
      const was = running
      running = s
      try {
        return fn()
      } finally {
        running = was
      }
    },
    mutate(target, apply, commit) {
      quiet++
      try {
        batch(() => apply(of(target)))
      } finally {
        quiet--
      }
      steps.push({ t: raw(target), apply, commit })
    },
    diff: () => written.map(([t, k]) => ({ path: path(t, k), before: untrack(() => (k === ALL ? [...(deep(t) as any[])] : (deep(t) as any)[k])), after: untrack(() => over.get(t)?.get(k)?.s()) })),
    async commit(c) {
      if (c?.transaction) throw new Error('@qatjs/core/scenario: commit({ transaction }) is reserved — v1 commits in order, not atomically')
      // (a field changed meanwhile: nothing is committed; a shared document's merges)
      const fields = written.filter(([t, k]) => !G.__qat_shared?.has(t) && k !== ALL && !Object.is(untrack(() => (deep(t) as any)[k]), over.get(t)!.get(k)!.base)).map(([t, k]) => path(t, k))
      if (fields.length) return state.set('conflict'), { ok: false, done: 0, code: 'QX-SCENARIO-CONFLICT', fields }
      state.set('committing')
      let done = 0
      for (const step of steps) {
        if (Array.isArray(step)) {
          const [t, k, v] = step
          k === ALL ? (deep(t) as any[]).splice(0, (t as any[]).length, ...(v as any[])) : ((deep(t) as any)[k] = v)
        } else {
          // (the normal path: applied to the page's state, then its request; refused, put back)
          const t = deep(step.t) as any
          const before = { ...raw(t) }
          batch(() => step.apply(t))
          try {
            await step.commit()
          } catch (error) {
            batch(() => Object.assign(t, before))
            steps = steps.slice(done)
            state.set('failed')
            return { ok: false, done, failed: { step: done, error }, left: steps.length }
          }
        }
        done++
      }
      clear()
      state.set('committed')
      return { ok: true, done }
    },
    discard() {
      clear()
      state.set('discarded')
    },
  }
  return s
}

/** `x` as the current scenario sees it (`<App scope={s} />`, `within`, `s.run`); else `x` */
export function scoped<T>(x: T): T {
  const s = running ?? (inject(SCOPE) as Scenario | undefined)
  return s ? s.of(x) : x
}

/**
 * What `<App scope={s} />` compiles to: `render()` with `s` the scenario of everything under it, and
 * `cache` (@qatjs/load's token, the compiler passes it) a load cache of the scenario's own.
 */
export function within<T>(s: Scenario | null | undefined, render: () => T, cache?: symbol): T {
  // (an owner of its own: what is provided here is seen by what it renders, not by its siblings')
  return component(() => {
    if (s) {
      provide(SCOPE, s)
      if (cache) provide(cache, ((s as any).cache ??= new Map()))
    }
    return render()
  }, {})
}

/**
 * Render `children` twice: as things are, and as the scenario would make them (`data-side` 'main'
 * and 'scenario').
 * @example <Compare scope={s}>{() => <Kpi />}</Compare>
 */
export function Compare(p: { scope?: Scenario | null; children: (side: 'main' | 'scenario') => unknown }): Node[] {
  const side = (name: 'main' | 'scenario', fn: () => unknown) => {
    const d = document.createElement('div')
    d.className = 'qat-compare'
    d.dataset.side = name
    insert(d, fn() as any)
    return d
  }
  return [side('main', () => p.children('main')), side('scenario', () => within(p.scope, () => p.children('scenario')))]
}
