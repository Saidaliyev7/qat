// SPDX-License-Identifier: MIT
// `@qatjs/load/retry` (Phase 11a A3, D295): a load's function retried — `count` times, after an
// exponential (×2 from `delay`) or a fixed backoff, each wait jittered (half to all of it, so many
// clients do not retry in step), only while `when(err)` says so, and never once the load's signal
// is aborted (a wait in progress ends with it). A write is retried only when it is idempotent:
// `idempotent: true`, or a `qatjs api` operation marked so (`fn.idempotent`).
//   load(retry(({ signal }) => api.orders.list({ signal }), { count: 4 }))
//   retry(() => api.orders.cancel({ id }), { idempotent: true })   (a mutate's commit)
// (built apart: it shares nothing with @qatjs/load's core and must not move its bytes)

export interface RetryOptions {
  /** retries after the first failure; default 3 */
  count?: number
  /** `'exponential'` (default: delay × 2ⁿ) or a fixed delay in ms */
  backoff?: 'exponential' | number
  /** the first wait, ms; default 300 */
  delay?: number
  /** retry this error? default: every error but an abort */
  when?: (err: unknown, attempt: number) => boolean
  /** a write that may run twice with one effect (PUT, DELETE, an idempotency key) */
  idempotent?: boolean
  /** a write: retried only when idempotent */
  write?: boolean
}

/** `fn`, retried as `o` says; its first argument's `signal` (a load's) stops it */
export function retry<A extends { signal?: AbortSignal } | undefined, T>(fn: ((ctx: A) => T | Promise<T>) & { idempotent?: boolean }, o: RetryOptions = {}): (ctx: A) => Promise<T> {
  const { count = 3, backoff = 'exponential', delay = 300, when = () => true } = o
  const may = !(o.write ?? fn.idempotent === false) || o.idempotent || fn.idempotent
  return async (ctx) => {
    const signal = ctx?.signal
    for (let n = 0; ; n++)
      try {
        return await fn(ctx)
      } catch (e) {
        if (!may || n >= count || signal?.aborted || (e as Error)?.name === 'AbortError' || !when(e, n + 1)) throw e
        const ms = (backoff === 'exponential' ? delay * 2 ** n : backoff) * (0.5 + Math.random() / 2)
        await new Promise<void>((ok, no) => {
          const t = setTimeout(ok, ms)
          signal?.addEventListener('abort', () => (clearTimeout(t), no(signal.reason)), { once: true })
        })
      }
  }
}
