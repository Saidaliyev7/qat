import { useEffect } from 'preact/hooks'
import { useSignal } from '@preact/signals'

/** what the build rendered the page from, sent with it (`<script id="prerender-data">`) */
const sent = typeof document !== 'undefined' && document.getElementById('prerender-data')
export const cache = new Map(sent ? Object.entries(JSON.parse(sent.textContent)) : [])
const pending = new Map()

/** data for a component: loading until it arrives; asked again when `key` changes, the old request stopped */
export function useLoad(key, fn) {
  // (at build the page waits for its data: thrown, as Suspense reads it, and rendered again)
  if (typeof document === 'undefined' && !cache.has(key)) {
    if (!pending.has(key)) pending.set(key, fn({}).then((data) => cache.set(key, data)))
    throw pending.get(key)
  }
  const state = useSignal({ loading: !cache.has(key), data: cache.get(key), error: undefined })
  useEffect(() => {
    if (cache.has(key)) return void (state.value = { loading: false, data: cache.get(key) })
    const ctrl = new AbortController()
    state.value = { loading: true }
    fn({ signal: ctrl.signal }).then(
      (data) => (cache.set(key, data), (state.value = { loading: false, data })),
      (error) => ctrl.signal.aborted || (state.value = { loading: false, error }),
    )
    return () => ctrl.abort()
  }, [key])
  return state.value
}
