/** effect and watch runs since the start */
export const runs: { n: number }
export function effect(fn: () => unknown): () => void
export function watch<T>(src: () => T, fn: (now: T, before: T) => void): () => void
/** graph id → node (kind, domain) of every file compiled for a test */
export const graphs: Map<string, { id: string; kind: string; domain?: 'opaque' | string[] }>
export function graph(file: string, nodes: { id: string; kind: string; domain?: unknown }[]): void
