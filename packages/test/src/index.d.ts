// qat/test (9c B2): reactive-graph tests in Vitest with happy-dom. See index.js.

/** what one action did: the elements whose text, attributes or children changed, the effects that ran, the step recorded */
export interface Update {
  updated: Element[]
  effects: number
  step: unknown
  describe(): string
}

/** a target: a CSS selector, a bound node's name in the graph (`total`), or an element */
export type Target = string | Element

export interface Rendered {
  host: HTMLElement
  /** the effects that ran while it mounted */
  mounted: { effects: number }
  q(selector: string): HTMLElement
  all(selector: string): HTMLElement[]
  click(t: Target): Update
  input(t: Target, value: string): Update
  change(t: Target, value: string | boolean): Update
  keydown(t: Target, key: string, init?: KeyboardEventInit): Update
  focus(t: Target): Update
  submit(t: Target): Update
  /** a change the test makes itself */
  act(fn: () => void): Update
  /** what async work changed since the last action */
  settle(): Promise<Update>
  /** the mocked calls waiting, by name (`api.pay`) */
  pending(): string[]
  resolve(name: string, value?: unknown): Promise<Update>
  reject(name: string, error: unknown): Promise<Update>
  navigate(path: string): Promise<Update>
  unmount(): Update
  /** the actions so far, as a sequence (v1) for qatjs replay and qatjs repro */
  sequence(): { $schema: string; version: 1; start: null; url: string; steps: unknown[]; expect: Record<string, unknown> }
}

/** mount `Comp` (or a function that renders, `() => <Cart />`) in the test's document */
export function render(Comp: (props: any) => any, props?: Record<string, unknown>, options?: { mock?: Record<string, object> }): Rendered
/** answer @qatjs/core/i18n's dev request for a locale's catalog with these compiled messages (call it before importing a component that reads t()) */
export function messages(catalogs: Record<string, Record<string, unknown>>): void
/** golden state tests: every reachable state (from the graph's value domains) rendered and held to a snapshot */
export function golden(
  Comp: (props: any) => any,
  options?: { props?: Record<string, unknown>; states?: 'auto' | Record<string, unknown>[]; extra?: Record<string, unknown>[]; limit?: number; mock?: Record<string, object>; answers?: Record<string, unknown>; name?: string },
): Promise<{ states: Record<string, unknown>[]; count: number; dimensions: string[] }>
/** the HTML a golden snapshot keeps */
export function normalize(html: string): string
/** the elements a target names */
export function resolveTarget(t: Target): Element[]
/** a short CSS selector for an element */
export function selectorOf(el: Element): string

declare module 'vitest' {
  interface Assertion<T = any> {
    /** the action updated exactly these nodes */
    toUpdate(expected: Target[]): T
    /** the action ran `n` effects (and watch callbacks) */
    toRunEffects(n: number): T
  }
}
