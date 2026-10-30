/** a live invariant() rule (9c B6) */
export interface Rule {
  rule: () => unknown
  message: string
  where: string
  owned: boolean
}
export declare const rules: Set<Rule>
export declare const state: { exploring: boolean }
export declare const keyOf: (r: Rule) => string
export declare function broken(): [Rule, unknown][]
export declare function assertRules(): void
/** 10b B6: the delta-mode results that differed from the chain as written */
export declare const mismatches: { where?: string; element?: number; stage: string }[]
/** 10b B6: how many delta results were checked */
export declare const shadow: { checks: number }
/** equal values: numbers within float error, objects and arrays by their entries */
export declare function same(a: unknown, b: unknown): boolean
