// SPDX-License-Identifier: MIT
// `@qatjs/core/collections` (10b B6, additions §6.5): the reducers and operators of a collection chain. Plain
// functions anywhere; in a `derived` over a deep store that is known large, the compiler recognizes
// them by identity and runs the chain in delta mode (`@qatjs/core/collections/delta`).
// (built apart: plain functions, it shares nothing with the core and must not move its bytes)

/**
 * The total: `xs.reduce(sum, 0)`. Invertible: in delta mode a changed element costs one subtraction.
 * @example derived(cart.items.map((i) => i.price * i.qty).reduce(sum, 0))
 */
export const sum = (a: number, b: number): number => a + b

/**
 * How many: `xs.reduce(count, 0)`.
 * @example derived(orders.filter((o) => o.open).reduce(count, 0))
 */
export const count = (a: number): number => a + 1

/**
 * The mean: `xs.reduce(avg, 0)` (`0`, the initial value, for none).
 * @example derived(rows.map((r) => r.price).reduce(avg, 0))
 */
export const avg = (a: number, x: number, _i: number, xs: readonly unknown[]): number => a + x / xs.length

const cmp = (a: any, b: any) => (a < b ? -1 : a > b ? 1 : 0)

/**
 * A copy sorted by `key(x)`, ascending; equal keys keep their order.
 * @example derived(sortBy(rows.filter((r) => r.open), (r) => r.price))
 */
export const sortBy = <T>(xs: readonly T[], key: (x: T) => unknown): T[] =>
  xs
    .map((x, i) => [key(x), i, x] as const)
    .sort((a, b) => cmp(a[0], b[0]) || a[1] - b[1])
    .map((e) => e[2])

/**
 * The elements by `key(x)`: `{ [key]: [x, …] }`, a null-prototype object, keys in first-seen order
 * (as `Object.groupBy`).
 * @example derived(groupBy(rows, (r) => r.category))
 */
export const groupBy = <T>(xs: readonly T[], key: (x: T) => PropertyKey): Record<PropertyKey, T[]> => {
  const o: Record<PropertyKey, T[]> = Object.create(null)
  for (const x of xs) (o[key(x)] ??= []).push(x)
  return o
}

/** @internal the order sortBy uses (the delta mode keeps a sorted index with it) */
export { cmp }
