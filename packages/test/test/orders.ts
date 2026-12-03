// The orders of a scenario (D370): for what is no component — a relay, a store, a socket, a hub —
// where `explore()` does not fit. A scenario is built fresh for each run and declares its steps:
// what may happen next, in any order (a store answers or refuses, a socket closes, a timer fires, a
// second operation arrives, close() is called). `orders()` runs it once per order — depth first,
// every order when there are few, `max` of them and then `walks` seeded random ones when there are
// many (the report then says `capped`) — checks the `always` rules after each step and the `atEnd`
// rules once no step is left, and for the first order that breaks one says the least of it that
// still does: `minimal`, the steps that had to be taken first, in that order (the rest as declared).
//
//   const r = await orders((s) => {
//     const store = gated(s)                       // a stand-in whose answers are steps
//     s.step('a writes', () => a.message(…))
//     s.step('a closes', () => a.close())
//     s.atEnd('what was taken is in the store', async () => expect(await store.read()).toEqual(taken))
//   })
//   expect(said(r)).toBe('')                       // (said(): the rule, the minimal order, the order as it ran)
//   expect(said(await replay(scenario, ['a closes', 'save 1 fails']))).toBe('')   // an order found, kept as a test
//
// `QAT_ORDERS=1` prints how many orders each search ran, and whether it was capped.
//
// A test helper, not a part of @qatjs/test (the package publishes `src` only): the tests of the
// async packages import it by its path. Its bounds are counts and its walk is seeded: an order
// that fails fails again, on any machine.

/** (the platform's, kept before a test fakes its timers: a step's promises are waited out on it) */
const immediate = setImmediate

export interface StepOptions {
  /** offered only while this holds (a timer: while one waits) */
  when?: () => boolean
  /** how many times it may be taken (default 1) */
  times?: number
}

export interface Scenario {
  /** something that may happen from now on, at any point of the order: `run` is called when it does */
  step(name: string, run: () => unknown, o?: StepOptions): void
  /**
   * A wait that ends one of two ways: a promise, and the two steps that end it — `<name> ok`
   * (resolved with `value`, or what it returns then) and `<name> fails` (rejected); an order takes
   * one of them. `{ fails: false }`: it can only resolve.
   */
  defer<T = void>(name: string, value?: T | (() => T), o?: { fails?: boolean }): Promise<T>
  /** a rule that holds after every step: it throws (an `expect`), or returns false, when broken */
  always(name: string, rule: () => unknown): void
  /** a rule of the end, when no step is left (after `end`, when the scenario returned one) */
  atEnd(name: string, rule: () => unknown): void
  /** the steps taken so far, in order */
  readonly taken: readonly string[]
}

export interface OrdersOptions {
  /** the most orders the depth-first search runs (default 2000) */
  max?: number
  /** the random orders run after a search that was capped (default 300) */
  walks?: number
  /** the most steps of one order (default 40): a scenario whose timers never end stops there */
  depth?: number
  seed?: number
  /** the search's name in what `QAT_ORDERS=1` prints */
  name?: string
  /** wait for what a step started (default: three turns of the event loop, on the real clock) */
  settle?: () => Promise<void>
}

export interface Failure {
  /** the order as it ran, whole */
  order: string[]
  /** the least of it that still breaks the rule: these steps first, in this order, then the rest as declared */
  minimal: string[]
  /** the rule's name */
  rule: string
  /** what it threw (or `false`) */
  error: string
  /** after which step of `order` it broke (its length: at the end) */
  step: number
}

export interface OrdersReport {
  /** the orders run (the search's and the walk's) */
  runs: number
  /** true: there were more orders than `max` (the search stopped and `walks` random ones ran), or an order longer than `depth` */
  capped: boolean
  failure: Failure | null
}

type Step = { name: string; run: () => unknown; when?: () => boolean; left: number; group?: string }
type End = void | (() => unknown)

const settled = async () => {
  for (let i = 0; i < 3; i++) await new Promise((r) => immediate(r))
}

/** a seeded random (mulberry32, as explore()'s) */
function random(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** the runs of a scenario: one by a chooser, one with given steps first */
function runner(scenario: (s: Scenario) => End | Promise<End>, o: OrdersOptions) {
  const depth = o.depth ?? 40
  const settle = o.settle ?? settled
  let deep = false
  /** one run: `pick` chooses among the names offered; the order, what was offered at each point, the rule broken first */
  const run = async (pick: (offered: string[], at: number) => string) => {
    const steps: Step[] = []
    const always: [string, () => unknown][] = []
    const atEnd: [string, () => unknown][] = []
    const taken: string[] = []
    const add = (st: Step) => {
      if (steps.some((x) => x.name === st.name && x.left > 0)) throw new Error(`orders: two steps named "${st.name}" wait at once`)
      steps.push(st)
    }
    const s: Scenario = {
      step: (name, fn, so = {}) => add({ name, run: fn, when: so.when, left: so.times ?? 1 }),
      defer: (name, value, so = {}) =>
        new Promise((ok, no) => {
          add({ name: name + ' ok', group: name, left: 1, run: () => ok(typeof value == 'function' ? (value as () => any)() : (value as any)) })
          if (so.fails !== false) add({ name: name + ' fails', group: name, left: 1, run: () => no(new Error(name + ' failed')) })
        }),
      always: (name, rule) => void always.push([name, rule]),
      atEnd: (name, rule) => void atEnd.push([name, rule]),
      taken,
    }
    const offers: string[][] = []
    let broke: { rule: string; error: string; step: number } | null = null
    const check = async (list: [string, () => unknown][]) => {
      for (const [name, rule] of list) {
        try {
          if ((await rule()) === false) throw new Error('false')
        } catch (e) {
          return (broke = { rule: name, error: String((e as Error)?.message ?? e), step: taken.length })
        }
      }
      return null
    }
    const end = await scenario(s)
    await settle()
    if (!(await check(always)))
      for (;;) {
        const offered = steps.filter((x) => x.left > 0 && (!x.when || x.when())).map((x) => x.name)
        if (!offered.length) break
        if (taken.length >= depth) {
          deep = true
          break
        }
        offers.push(offered)
        const name = pick(offered, taken.length)
        const st = steps.find((x) => x.name === name && x.left > 0)!
        st.left--
        // (the other way a deferred wait could have ended goes with it)
        if (st.group) for (const x of steps) if (x.group === st.group) x.left = 0
        taken.push(name)
        try {
          await st.run()
        } catch (e) {
          broke = { rule: `the step "${name}" threw`, error: String((e as Error)?.message ?? e), step: taken.length }
          break
        }
        await settle()
        if (await check(always)) break
      }
    if (!broke) {
      try {
        if (typeof end == 'function') await end()
        await settle()
      } catch (e) {
        broke = { rule: 'the end threw', error: String((e as Error)?.message ?? e), step: taken.length }
      }
      if (!broke) await check(atEnd)
    }
    return { order: taken, offers, broke: broke as { rule: string; error: string; step: number } | null }
  }
  /** these steps first, in this order (one not offered then is passed over), then the rest as declared */
  const forced = (first: string[]) => {
    const rest = [...first]
    return run((offered) => {
      while (rest.length) {
        const n = rest.shift()!
        if (offered.includes(n)) return n
      }
      return offered[0]
    })
  }
  return { run, forced, deep: () => deep }
}
type Ran = Awaited<ReturnType<ReturnType<typeof runner>['run']>>

/**
 * One order, said by the steps it takes first (the rest as declared; a step not offered then is
 * passed over): a failing order kept as a test of its own.
 */
export async function replay(scenario: (s: Scenario) => End | Promise<End>, first: string[], o: OrdersOptions = {}): Promise<OrdersReport> {
  const r = await runner(scenario, o).forced(first)
  return { runs: 1, capped: false, failure: r.broke ? { order: r.order, minimal: first, ...r.broke } : null }
}

/** run `scenario` under each order of its steps; the first order that breaks a rule, minimized */
export async function orders(scenario: (s: Scenario) => End | Promise<End>, o: OrdersOptions = {}): Promise<OrdersReport> {
  const max = o.max ?? 2000
  const { run, forced, deep } = runner(scenario, o)
  const report = async (r: Ran, runs: number, capped: boolean): Promise<OrdersReport> => {
    const broke = r.broke!
    // (the least of it: each step taken out in turn, as long as the same rule still breaks)
    let minimal = r.order.slice(0, broke.step)
    for (let i = minimal.length - 1; i >= 0; i--) {
      const less = [...minimal.slice(0, i), ...minimal.slice(i + 1)]
      const again = await forced(less)
      runs++
      if (again.broke?.rule === broke.rule) (minimal = less), (i = Math.min(i, minimal.length))
    }
    return { runs, capped, failure: { order: r.order, minimal, ...broke } }
  }

  // depth first: the path so far, and at each point what was offered and which of them was taken
  let runs = 0
  let path: { offered: string[]; i: number }[] = []
  for (;;) {
    const r = await run((offered, at) => {
      const p = path[at]
      // (a scenario that offers other steps the second time is not one scenario)
      if (p && p.offered.join('\u0000') !== offered.join('\u0000')) throw new Error(`orders: the scenario is not the same each run (after ${at} steps it offered ${offered.join(', ')}, and before ${p.offered.join(', ')})`)
      if (!p) path[at] = { offered, i: 0 }
      return offered[path[at].i]
    })
    runs++
    if (r.broke) return said_(o, await report(r, runs, false))
    path = path.slice(0, r.order.length)
    while (path.length && path[path.length - 1].i + 1 >= path[path.length - 1].offered.length) path.pop()
    if (!path.length) return said_(o, { runs, capped: deep(), failure: null })
    path[path.length - 1].i++
    if (runs >= max) break
  }
  // more orders than `max`: the search covered the orders that begin as declared; the walk, seeded, the rest
  const rnd = random(o.seed ?? 1)
  for (let w = 0; w < (o.walks ?? 300); w++) {
    const r = await run((offered) => offered[Math.floor(rnd() * offered.length)])
    runs++
    if (r.broke) return said_(o, await report(r, runs, true))
  }
  return said_(o, { runs, capped: true, failure: null })
}

/** (`QAT_ORDERS=1`: each search says how many orders it ran, and whether it was capped) */
const said_ = (o: OrdersOptions, r: OrdersReport) => (process.env.QAT_ORDERS && console.log(`orders${o.name ? ` (${o.name})` : ''}: ${r.runs} runs${r.capped ? ', capped' : ''}${r.failure ? ', a rule broken' : ''}`), r)

/** a failure as a test's message says it */
export const said = (r: OrdersReport): string => (r.failure ? `${r.failure.rule}: ${r.failure.error}\n  minimal: ${r.failure.minimal.join(' → ') || '(as declared)'}\n  order: ${r.failure.order.join(' → ')}` : '')
