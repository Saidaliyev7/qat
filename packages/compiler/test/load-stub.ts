// Stand-in for @qatjs/load (Phase 3) so compiled `load()` can run in Phase 2 tests.
import { onCleanup, signal } from '../../qat/src/index'

export function createLoad<T>(fn: (o: { signal: AbortSignal }) => Promise<T>) {
  const loading = signal(true)
  const data = signal<T | undefined>(undefined)
  const error = signal<unknown>(undefined)
  const ctrl = new AbortController()
  onCleanup(() => ctrl.abort())
  const run = () => {
    loading.set(true)
    fn({ signal: ctrl.signal }).then(
      (v) => (data.set(v), loading.set(false)),
      (e) => (error.set(e), loading.set(false)),
    )
  }
  run()
  return { loading, data, error, reload: run, mutate: (f: (v: T | undefined) => T) => data.set(f(data())), aborted: () => ctrl.signal.aborted }
}
