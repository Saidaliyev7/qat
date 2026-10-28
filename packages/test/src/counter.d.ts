/** effect and watch runs since the start */
export const runs: { n: number }
export function effect(fn: () => unknown): () => void
export function watch<T>(src: () => T, fn: (now: T, before: T) => void): () => void
