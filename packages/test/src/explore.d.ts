// qat/test's explore() (9c B6): the event orders that break a component's invariant() rules.

/** one step of a sequence (v1): an event, a mocked call's answer, a timer, the unmount */
export interface Step {
  kind: 'event' | 'response' | 'wait' | 'unmount'
  event?: string
  target?: string
  value?: unknown
  key?: string
  load?: string
  outcome?: 'ok' | 'error' | 'abort'
  nth?: number
  ms?: number
}

export interface Finding {
  rule: string
  message: string
  /** where the rule is written: `src/pages/checkout.qx:14 Checkout` */
  where: string
  /** the minimized sequence that breaks it */
  sequence: Step[]
  /** the step after which it does not hold (0: on mount) */
  step: number
  threw: string | null
  /** why, in signal terms: the signals that changed and since which step, what was waiting */
  reason: string
  fix: { pattern: 'missing-cleanup' | 'stale-response' | 'no-reset' | 'stale-timer' | 'double-submit'; message: string } | null
  found: 'search' | 'walk'
  depth: number
}

export interface ExploreOptions {
  props?: Record<string, unknown> | (() => Record<string, unknown> | Promise<Record<string, unknown>>)
  /** the objects whose functions become calls the explorer answers (`{ api }`) */
  mock?: Record<string, object> | (() => Record<string, object> | Promise<Record<string, object>>)
  /** per mocked object, only these calls (`{ api: ['orders.create'] }`): the rest stays itself */
  only?: Record<string, string[]>
  /** what an answered call returns, by name (`'api.search': (args) => …`) */
  answers?: Record<string, unknown>
  /** a call answered ok without an `answers` entry gets what the app's own function returns, called then (default: null) — `qatjs check --explore` sets it */
  through?: boolean
  /** the values typed into a field, by selector (default: '' and a value its type accepts) */
  inputs?: Record<string, unknown[]>
  /** the keys pressed on a field with a keydown handler (default: Enter, Escape) */
  keys?: string[]
  /** the bounded search's depth (5) */
  depth?: number
  /** the random walk's runs (2000): with the seed, what decides the walk */
  walks?: number
  /** the most time the walk may take, in ms (10 000): past it the report says `capped: 'time'` */
  walk?: number
  /** the most time for the component in all, in ms (15 000): past it the report says `capped: 'time'` */
  budget?: number
  seed?: number
  /** add the suspend and the restore of a kept page */
  keep?: boolean
  /** each run starts from the store state before the first, with empty storage */
  reset?: boolean
  maxStates?: number
  name?: string
  /**
   * Return the model: each observable state (the page, its fields, what waits — not the signals) and
   * the event leading from one to another, by the bounded search alone (no walk). Two builds of a
   * component that behave the same have the same model (Phase 10a's equivalence gate).
   */
  model?: boolean
}

export interface ExploreReport {
  component: string
  findings: Finding[]
  rules: { where: string; message: string }[]
  /** `complete`: the search reached its depth; `capped`: a bound stopped it ('states', or 'time': then the result depends on the machine) */
  stats: { sequences: number; states: number; walks: number; complete: boolean; capped: null | 'states' | 'time' | 'unmocked'; depth: number; seed: number; ms: number; unhandled: number; leaks: number; hashErrors: string[]; unmocked?: string[] }
  /** with `model: true`: the observable states and the transitions between them */
  model?: { states: string[]; edges: [string, string, string][] }
}

/** search the event orders that break the component's rules (a component, or `{ load }` returning a fresh one) */
export function explore(target: unknown, options?: ExploreOptions): Promise<ExploreReport>
/** replay a sequence: the rules broken on the way, and the steps the state no longer offered (skipped) */
/** a step as a JSON file reads it (`import sequence from './x.json' with { type: 'json' }`): its
 * `kind` and `outcome` are strings to TypeScript; a step of another kind is skipped, and listed in
 * `skipped` (14 D, Q12) */
export type StepJSON = Omit<Step, 'kind' | 'outcome'> & { kind: string; outcome?: string }
export function replay(target: unknown, sequence: { steps: readonly (Step | StepJSON)[] }, options?: ExploreOptions): Promise<{ broken: string[]; skipped: string[] }>
/** a finding as a sequence (v1), with the rule it breaks under `expect` */
export function toSequence(f: Finding, url?: string): { $schema: string; version: 1; start: null; url: string; steps: (Step & { at: number })[]; expect: { invariant: { message: string; where: string } } }
/** a step as the report shows it: `click .save`, `response api.save ok` */
export function label(s: Step): string
/** the shortest selector naming `el` alone */
export function short(el: Element): string
/** load the component to explore: a request its modules make as they load is refused, and the exploration stops on it (QX-EXPLORE-UNMOCKED) */
export declare function loading<T>(fn: () => Promise<T>): Promise<T>
