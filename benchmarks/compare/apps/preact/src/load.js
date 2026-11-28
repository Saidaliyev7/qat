import { useEffect } from 'preact/hooks'
import { useSignal } from '@preact/signals'

/** data for a component: loading until it arrives; asked again when `key` changes, the old request stopped */
const cache = new Map()
export function useLoad(key, fn) {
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
