// SPDX-License-Identifier: MIT
/**
 * `store()` (main spec §6, additions §4.1): a convention over signals, not a second system. Every
 * `state` field is a signal, every `derived` entry a computed, every action a function run in
 * `batch`. Use it when you need `persist`, `devtools` or named actions; otherwise a module-scope
 * `signal`/`computed` is the same thing with less ceremony.
 *
 * The store is itself a (tagged) signal whose value is a live view of its fields: `.qx` reads it
 * through `u()` like any imported signal, so `cart.total` is the value and `cart.count = 5` writes;
 * in `.ts`, `cart.total()` reads the computed and `const { items } = cart` yields the signal.
 */
import { type Computed, type Signal, SIG, batch, computed, effect, onCleanup, report, signal } from '@qatjs/core'
import { deep } from '@qatjs/core/deep'

/** where `persist` keeps the state: `localStorage`, `sessionStorage`, or anything Storage-shaped */
export interface Adapter {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

export interface StoreDef<S, D, A> {
  /** names the store in devtools and in its persist key (`qat:<name>`); default 'store' */
  name?: string
  state: S
  /** the one place `derived` is a function of an argument: it receives the state */
  derived?: D & { [K in keyof D]: (state: S) => unknown }
  /** synchronous actions run batched; async actions are ordinary async functions */
  actions?: A & { [K in keyof A]: (state: S & Values<D>, ...args: any[]) => unknown }
  /**
   * `'vault'` (Phase 13.2): device-encrypted, server-blind — the compiler routes such a store to
   * `@qatjs/vault`'s `vaultStore` (this package's bytes do not change); write it in the literal
   */
  persist?: 'local' | 'session' | 'vault' | Adapter
  /** with `persist: 'vault'`: shared by the user's devices, its operations sealed (`@qatjs/vault/sync`) */
  sync?: boolean
  /** log actions and snapshots to `window.__QAT_DEVTOOLS__` */
  devtools?: boolean
  /**
   * 10b B3: fields nothing reads for `after` ms (default 60 s) go to IndexedDB and are released,
   * and come back on their next read. The compiler routes such a store to `@qatjs/core/cold`'s `coldStore`
   * (this package's bytes do not change); write it in the `store({ … })` literal.
   */
  cold?: boolean | { after?: number }
  /**
   * 11b B2: the state's version (1 by default). Raised with a written `migrate[version]` when the
   * build cannot migrate an older state by itself (QX-STORE-MIGRATION-NEEDED); the compiler routes
   * such a store to `@qatjs/store/version` (this package's bytes do not change)
   */
  version?: number
  /** a function per version: the state of the version before it, as this version has it */
  migrate?: Record<number, (state: any) => any>
  /**
   * state fields whose values never leave the page: @qatjs/devtools' `snapshot()`, `report()` and its
   * action log list their ids in `redacted` instead (read by the devtools only: 0 B here)
   */
  redact?: (keyof S & string)[]
}

type Values<D> = { readonly [K in keyof D]: D[K] extends (...a: any[]) => infer R ? R : never }
type Actions<A> = { [K in keyof A]: A[K] extends (state: any, ...args: infer P) => infer R ? (...args: P) => R : never }

/** what `.qx` sees (and `cart()` returns): values, writable state, actions */
export type StoreView<S, D, A> = S & Values<D> & Actions<A>
export type Store<S, D = object, A = object> = Signal<StoreView<S, D, A>> & { [K in keyof S]: Signal<S[K]> } & { [K in keyof D]: Computed<Values<D>[K]> } & Actions<A>

/**
 * What is kept, as text and back (D357): a Date in it is a Date when it is read. JSON has none — a
 * kept Date came back a text, and at the top of the state, where a Date was expected, was not
 * taken at all. Marked on the way out with a private-use character (U+E000 before its ISO text), as
 * a server's page marks one; a text that starts with that character is written with it twice.
 */
const DATE = '\uE000'
/** @internal */
export const keep = (v: unknown) =>
  JSON.stringify(v, function (this: any, k, x) {
    // (a text of the state's own that starts with the mark is marked too — twice, then — so it is
    // not read as a Date: it came back an invalid one, D375)
    return this[k] instanceof Date || (typeof x == 'string' && x[0] == DATE) ? DATE + x : x
  })
/** @internal */
export const kept = (text: string) => JSON.parse(text, (_, x) => (typeof x == 'string' && x[0] == DATE ? (x[1] == DATE ? x.slice(1) : new Date(x.slice(1))) : x))

const HOOKS = Symbol()
/**
 * Read a persisted store's storage again and take what is kept there, as at its creation: for
 * what was put in storage after the store's module was imported (a test's setup, a login that
 * writes the saved state). Fields the storage has not, or has of another kind, stay as they are.
 * @example localStorage.setItem('qat:cart', saved); hydrate(cart)
 */
export const hydrate = (s: Store<any, any, any>): void => void (s as any)[HOOKS][0]()
/**
 * Let a module-scope store go: its listener for another tab's writes is removed and it stops
 * saving. A store made in a component (`store.scoped`) is let go with its owner; one made at
 * module scope lives as long as the page unless this is called (a test's teardown, a micro-app
 * that leaves the page).
 * @example dispose(cart)
 */
export const dispose = (s: Store<any, any, any>): void => void (s as any)[HOOKS][1]()

export function store<S extends object, D = object, A = object>(def: StoreDef<S, D, A>): Store<S, D, A> {
  const name = def.name ?? 'store'
  const view: any = {}
  // (the store itself, a function that reads the view, holds the fields: defined, not assigned —
  // a function's own `name` and `length` are read-only, so a state field `name` could not be set)
  const fields: any = () => view
  const field = (k: string, f: any, set?: (v: unknown) => void) => {
    Object.defineProperty(fields, k, { value: f, enumerable: true })
    Object.defineProperty(view, k, { get: f, set, enumerable: true })
  }
  // (a server render has no storage: the store starts from its state, the browser restores it on resume)
  const g: any = globalThis
  // ('local' → localStorage, 'session' → sessionStorage; anything else is an adapter)
  // (a browser that refuses storage — a sandboxed frame, storage blocked — throws at the read of
  // `localStorage` itself: the store then keeps nothing, and works. It threw as the store was
  // made, and the app did not start, D355)
  let storage: Adapter | undefined
  const key = 'qat:' + name
  // (what was saved may not parse — written by something else, cut short: the store starts from its state)
  let saved: any
  try {
    storage = typeof def.persist == 'string' ? g[def.persist + 'Storage'] : def.persist
    saved = storage && kept(storage.getItem(key)!)
  } catch {}
  // (nor is it this store's to trust when it parses: a text or a number is no record — `k in
  // saved` threw on it — and a field of another kind than the state's, an older version's, is
  // not taken: an action that pushes to a list would find a record there)
  const kind = (v: unknown) => (Array.isArray(v) ? 1 : typeof v)
  // (null is of every kind: a field may have been set to it, and a field that starts as it takes anything)
  const takes = (k: string) => saved && typeof saved == 'object' && k in saved && (saved[k] == null || (def.state as any)[k] == null || kind(saved[k]) == kind((def.state as any)[k]))
  for (const k in def.state) {
    const s: any = signal(deep(takes(k) ? saved[k] : def.state[k]))
    // deep-capable: objects written later are proxied too
    const set = s.set
    s.set = (v: unknown) => set(deep(v))
    field(k, s, s.set)
  }
  for (const k in def.derived) field(k, computed(() => (def.derived as any)[k](view)))
  const state = () => Object.fromEntries(Object.keys(def.state).map((k) => [k, fields[k]()]))
  const snapshot = () => JSON.parse(JSON.stringify(state()))
  const tools = def.devtools && g.window ? (g.__QAT_DEVTOOLS__ ??= { log: [], stores: {} }) : null
  if (tools) tools.stores[name] = snapshot
  for (const k in def.actions) {
    const act = (...args: unknown[]) => {
      let r: unknown
      batch(() => (r = (def.actions as any)[k](view, ...args)))
      tools?.log.push({ store: name, action: k, args, state: snapshot() })
      // an async action's rejection goes to onError (the caller can still await and catch it)
      ;(r as any)?.catch?.(report)
      return r
    }
    // (an action is assigned: one named `name` or `length` would meet the function's own, D307)
    fields[k] = view[k] = act
  }
  // (another tab's write is this store's state too, D357: the tab that wrote next put back what
  // it had, and the other's change was gone. Taken as a kept value is, and not written back)
  let taking = 0
  /** what is kept, taken as the state (another tab's write; `hydrate`) and not written back */
  const take = (text: string | null) => {
    // (a key removed is null: no record, and nothing is taken)
    try {
      saved = kept(text!)
      taking = 1
      batch(() => {
        for (const k in def.state) takes(k) && fields[k].set(saved[k])
      })
    } catch {}
    taking = 0
  }
  const other = (e: StorageEvent) => e.key == key && take(e.newValue)
  const tabs = def.persist == 'local' && g.window
  if (tabs) addEventListener('storage', other), onCleanup(() => removeEventListener('storage', other))
  let stop: (() => void) | undefined
  // (`hydrate` and `dispose`, D376: the storage read again, and the store's hold on the page let go)
  fields[HOOKS] = [() => storage && take(storage.getItem(key)), () => (tabs && removeEventListener('storage', other), stop?.())]
  if (storage)
    stop = effect(() => {
      const text = keep(state())
      // (a storage that is full keeps nothing more, and the store goes on: every write was an error, D357)
      try {
        taking || storage!.setItem(key, text)
      } catch {}
    })
  fields[SIG] = true
  return fields
}

/**
 * A store owned by the calling component (additions §4.2): one instance per owner tree, disposed
 * with it. `provide(Cart, store.scoped(def))` in the root of a tree, `inject(Cart)` below it.
 */
store.scoped = <S extends object, D = object, A = object>(def: StoreDef<S, D, A>): Store<S, D, A> => store(def)
