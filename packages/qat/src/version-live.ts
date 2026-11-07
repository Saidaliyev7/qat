// SPDX-License-Identifier: MIT
// `@qatjs/core/version/live` (11b B2 level 1, D302): a newer deploy switched into the open page, in place,
// when that is provably safe — production HMR at a version boundary. A build that uses it (it is
// imported, or a store says `version:`) is compiled as a recording build is, its `hot.*` calls
// into this module: each component behind a wrapper between two markers, each state by name and
// kind. When @qatjs/core/version finds a newer build, the switch is decided from versions.json:
//   - the changed modules: those whose chunk name changed (a name carries its content's hash);
//   - every running component in one keeps its state signature (the graph's: its state, load, form,
//     derived and prop names, kinds and domains); the runtime's chunk is the same (two cores would be
//     two reactive graphs); the route table's paths are the same; every running `qatjs api`
//     operation is in the newer build unchanged (an added one is fine).
// It then waits for a quiet moment — no request in flight, no focused input, no running animation,
// the browser idle — imports the newer chunks of the changed component and store modules (the
// variants the build wrote for the running build: their imports point at the files themselves, as
// the page's import map cannot change), so their components register their newer implementations
// and their stores take the running state, migrated; re-creates the mounted instances of those
// components with their state; and points a changed stylesheet's link at the newer file. Any check failing keeps the running
// build until the session moves on: its next navigation loads the newer build. The reason is in
// `__qat.explain('version')`.
// (built apart: it shares no code with the core's split and must not move its bytes)
import { component, dynamic, effect, getOwner, onCleanup, onMount, root, runWithOwner } from '@qatjs/core'
import { outdated } from '@qatjs/core/version'

type Rec = { impl: (p: any) => any; next?: (p: any) => any; inst: Set<Inst> }
type Inst = { rec: Rec; states: Map<string, { tag: string; v: unknown }>; prev?: Map<string, { tag: string; v: unknown }>; start: Comment; end: Comment; render(place?: (n: Node[]) => void): Node[]; dispose?: () => void }
const G: any = globalThis
const meta = G.document?.querySelector('meta[name=qat-version]') as HTMLMetaElement | null
const reg = new Map<string, Rec>()
const stores = new Map<string, any>()
const kept = new Map<string, { tag: string; v: unknown }>()
let cur: Inst | null = null
let switching = false
/** where the switch stands, and why (`__qat.explain('version')`) */
export const status: { running: string | undefined; newest: string | null; state: 'running' | 'waiting' | 'switched' | 'kept'; reason: string | null } = { running: meta?.content, newest: null, state: 'running', reason: null }

const nodesOf = (v: any, out: Node[] = []): Node[] => {
  if (v == null || v === false || v === true) return out
  if (Array.isArray(v)) v.forEach((x) => nodesOf(x, out))
  else if (typeof v == 'function') out.push(...dynamic(v).childNodes)
  else if (v.nodeType == 11) out.push(...v.childNodes)
  else out.push(v.nodeType ? v : document.createTextNode('' + v))
  return out
}

/** what a live build's compiled code calls (the recording build's names) */
export const hot = {
  /** a component, behind a wrapper whose implementation a switch replaces */
  c(file: string, name: string, impl: (p: any) => any): any {
    const key = file + '#' + name
    const had = reg.get(key)
    // (a newer chunk registering during a switch; an older chunk loaded later, by the router, is not taken)
    if (had) return switching && (had.next = impl), (had as any).w
    const rec: Rec = { impl, inst: new Set() }
    const w = (props: any) => {
      const owner = getOwner()
      const inst: Inst = {
        rec,
        states: new Map(),
        start: document.createComment(''),
        end: document.createComment(''),
        render: (place) =>
          runWithOwner(owner, () =>
            root((d) => {
              inst.dispose = d
              return component((p: any) => {
                const outer = cur
                cur = inst
                inst.prev = inst.states
                inst.states = new Map()
                try {
                  const nodes = nodesOf(rec.impl(p))
                  place?.(nodes)
                  return nodes
                } finally {
                  cur = outer
                }
              }, props) as any
            }),
          ) as any,
      }
      rec.inst.add(inst)
      onCleanup(() => (rec.inst.delete(inst), inst.dispose?.()))
      const nodes = inst.render()
      // (resumed, 12 A1: the server's nodes stay where they are, and fresh markers go elsewhere — at
      // mount they are put around the instance's nodes)
      const a = nodes[0] as ChildNode | undefined
      onMount(() => a?.parentNode && inst.start.nextSibling != a && (a.before(inst.start), (nodes[nodes.length - 1] as ChildNode).after(inst.end)))
      return [inst.start, ...nodes, inst.end]
    }
    Object.assign(w, impl)
    ;(rec as any).w = w
    reg.set(key, rec)
    return w
  },
  /** a component's state: kept across a switch by name while its kind is the same */
  s<T>(name: string, tag: string, make: () => T): T {
    if (!cur) return make()
    const old = cur.prev?.get(name)
    const e = old && old.tag == tag ? old : { tag, v: make() }
    cur.states.set(name, e)
    return e.v as T
  },
  /** module-scope state, by file and name */
  m<T>(file: string, name: string, tag: string, make: () => T): T {
    const k = file + '#' + name
    const old = kept.get(k)
    const e = old && old.tag == tag ? old : { tag, v: make() }
    kept.set(k, e)
    return e.v as T
  },
  /** `export const x = signal(…)` in a plain module: a newer module takes the running value */
  signal(file: string, name: string, fn: (...a: any[]) => any, ...args: unknown[]): any {
    const k = file + '#' + name
    const s = fn(...args)
    if (kept.has(k)) s.set((kept.get(k)!.v as any)())
    kept.set(k, { tag: 'signal', v: s })
    return s
  },
  /** `export const s = store({ … })`: a newer module's store takes the running state (a versioned one, migrated) */
  store(file: string, name: string, fn: (def: any) => any, def: any): any {
    const k = file + '#' + name
    const old = stores.get(k)
    const state = old && Object.fromEntries(Object.keys(old.def.state).map((f) => [f, old.s[f]()]))
    const key = 'qat:' + (def.name ?? 'store')
    if (old) (G.__qat_handoff ??= {})[key] = { state, version: old.def.version ?? 1 }
    const s = fn(def)
    if (old) {
      delete G.__qat_handoff[key]
      // (a store without `version`: the fields both have, as they were)
      if (!def.version) for (const f in def.state) if (f in state) s[f].set(state[f])
    }
    stores.set(k, { s, def })
    return s
  },
  scoped: (_f: string, _n: string, fn: (def: any) => any, def: any) => fn(def),
  /**
   * a component's load: re-created by a switch, its first answer is the running one's data, its
   * function called with an aborted signal for what it reads (12 A1: as resume seeds a load)
   */
  l(name: string, create: (fn: any, o?: any) => any, fn: any, o?: any): any {
    const d = (cur?.prev?.get(name)?.v as any)?.data?.()
    let first = d !== undefined
    const l = create((c: any) => (first ? ((first = false), fn({ signal: AbortSignal.abort() })?.catch?.(() => {}), d) : fn(c)), o)
    cur?.states.set(name, { tag: 'l', v: l })
    return l
  },
  n: <T>(_n: string, _k: string, v: T) => v,
  h: (_f: string, _i: string, fn: any) => fn,
  d() {},
  r: <R>(_f: string, router: R) => router,
  rl: <F>(_f: string, _i: string, fn: F) => fn,
  k: () => null,
  w: <T>(_a: unknown, v: T) => v,
}

// (requests in flight: a load, a mutate and a form submit all fetch)
let inflight = 0
if (G.fetch) {
  const f = G.fetch
  G.fetch = (...a: any[]) => (inflight++, f(...a).finally(() => inflight--))
}
/** what the switch waits for, or '' at a quiet moment */
const busy = () => (inflight ? 'a request in flight' : document.activeElement?.matches('input,textarea,select,[contenteditable]') ? 'an input has the focus' : document.getAnimations?.().length ? 'an animation runs' : '')

/** the newest build's changed modules, and the chunks a switch imports (those of its components and stores) */
const plan = (old: any, now: any) => {
  // (`code`: a remote's modules by their code, not their chunks' names — 12 A2)
  const changed = Object.keys(now.modules).filter((m) => old.modules[m] && (old.code?.[m] ?? old.modules[m]) != (now.code?.[m] ?? now.modules[m]))
  const holds = (m: string) => [...Object.keys(now.components), ...Object.keys(now.stores)].some((k) => k.startsWith(m + '#'))
  return { changed, chunks: new Set(changed.filter(holds).map((m) => now.modules[m] as string)) }
}

/** why `v`'s newest build cannot be switched into this page (running build `running`: the app's, or a remote's), or null */
export function refusal(v: any, running = status.running): string | null {
  const old = v.previous.find((e: any) => e.id == running)
  if (!old) return 'the running build is not among the ones versions.json keeps'
  const now = v.current
  if (!now.live?.[old.id]) return 'nothing to switch: not a live build, or nothing changed'
  const core = (e: any) => e.chunks.find((c: string) => /\/qat-[\w-]{8}\.js$/.test(c))
  if (core(old) != core(now)) return 'the runtime changed'
  if (old.routes.join() != now.routes.join()) return 'the route table changed'
  for (const op in old.api ?? {}) if (now.api?.[op] != old.api[op]) return `the api operation ${op} changed`
  const { changed, chunks } = plan(old, now)
  for (const c in old.components) if (changed.includes(c.split('#')[0]) && now.components[c] != old.components[c]) return `${c}: its state changed`
  // (a server-rendered build, 12 A1: a component still to claim the server's HTML, and the server's
  // next pages, need the markup it was rendered with)
  for (const m of changed) if (old.markup?.[m] != now.markup?.[m]) return `${m}: its markup changed`
  // (a changed module no switched chunk holds: what imports it would keep its running version)
  for (const m of changed) if (!chunks.has(now.modules[m]) && !/\.css$/.test(now.modules[m])) return `${m} changed, and no component or store a switch re-creates holds it`
  return null
}

/** switch into `v`'s newest build: its changed chunks imported (their variants for build `running`, under `base`), their mounted components re-created */
async function live(v: any, base: string, running: string) {
  const old = v.previous.find((e: any) => e.id == running)
  const now = v.current
  const { changed, chunks } = plan(old, now)
  switching = true
  try {
    for (const c of chunks) await import(/* @vite-ignore */ `${base}assets/live/${old.id}/${c.slice(7)}`)
  } finally {
    switching = false
  }
  // (styles switch with the modules: a changed stylesheet's link points at the newer file)
  for (const m of changed)
    if (/\.css$/.test(now.modules[m])) for (const l of document.querySelectorAll<HTMLLinkElement>(`link[href$="${old.modules[m]}"]`)) l.href = base + now.modules[m]
  for (const rec of reg.values()) {
    if (!rec.next) continue
    rec.impl = rec.next
    delete rec.next
    for (const inst of rec.inst) {
      const parent = inst.start.parentNode
      if (!parent) continue
      inst.dispose?.()
      while (inst.start.nextSibling && inst.start.nextSibling != inst.end) inst.start.nextSibling.remove()
      inst.render((nodes) => nodes.forEach((n) => parent.insertBefore(n, inst.end)))
    }
  }
}

/**
 * Switch `v`'s newest build in at a quiet moment — the app's (`base` its BASE_URL), or a federation
 * remote's (`base` its directory, @qatjs/federate/live): the refusal, or null once switched. `wait`
 * hears what the switch waits for.
 */
export function into(v: any, base: string, running: string, wait: (why: string | null) => void = () => {}): Promise<string | null> {
  const why = refusal(v, running)
  return why
    ? Promise.resolve(why)
    : new Promise((done) => {
        // (a switch that fails half-way keeps the running build, and says why)
        const go = () => (wait(busy() || null), busy() ? setTimeout(go, 500) : live(v, base, running).then(() => done(null), (e) => done('the switch failed: ' + e.message)))
        // (idle, or within 2 s: a page that is never idle still switches at a quiet moment)
        G.requestIdleCallback ? G.requestIdleCallback(go, { timeout: 2e3 }) : setTimeout(go)
      })
}

const decide = (v: any) => {
  status.newest = v.current.id
  status.state = 'waiting'
  into(v, (import.meta as any).env?.BASE_URL ?? '/', status.running!, (why) => (status.reason = why)).then((why) => {
    if (why) return void Object.assign(status, { state: 'kept', reason: why })
    Object.assign(status, { running: v.current.id, state: 'switched', reason: null })
    if (meta) meta.content = v.current.id
    outdated.set(null)
  })
}
let seen: string | null = null
if (meta) {
  // (read on each newer build @qatjs/core/version finds)
  const check = () => {
    const v = outdated()
    if (v && v.current.id != seen) (seen = v.current.id), decide(v)
  }
  root(() => effect(check))
  // (kept: the session's next navigation loads the newer build)
  const push = history.pushState
  history.pushState = function (this: History, s: any, t: string, u?: string | URL | null) {
    return status.state == 'kept' && u ? location.assign(u) : push.call(this, s, t, u)
  }
  const q = (G.__qat ??= {})
  const explain = q.explain
  q.explain = (what: unknown, ...a: unknown[]) => (what == 'version' ? { ...status } : explain?.(what, ...a))
}
