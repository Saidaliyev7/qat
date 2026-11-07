// The two loads by another name, typed as their packages type them (fields as functions): in .qx
// their `loading`, `data`, `error` read as values (11b, D298).
declare module '@qatjs/tanstack-query' {
  export function query<T>(fn: (ctx: { signal?: AbortSignal }) => T | Promise<T>, options?: { key?: unknown }): { loading(): boolean; data(): T | undefined; error(): unknown; reload(): void }
}
declare module '@qatjs/load/pages' {
  export function pages<T, C = unknown>(key: unknown, fetch: (cursor: C | undefined) => Promise<{ items: T[]; next?: C | null }>): { items: T[]; loading(): boolean; data(): unknown; error(): unknown; hasNext(): boolean; next(): Promise<void> }
}
