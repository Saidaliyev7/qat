import { ref, watchEffect } from 'vue'

/** data for a component: loading until it arrives; asked again when what `fn` reads changes */
const cache = new Map()
export function useLoad(key, fn) {
  const data = ref()
  const loading = ref(true)
  watchEffect(async (onCleanup) => {
    const k = key()
    if (cache.has(k)) return void ((data.value = cache.get(k)), (loading.value = false))
    const ctrl = new AbortController()
    onCleanup(() => ctrl.abort())
    loading.value = true
    try {
      const v = await fn({ signal: ctrl.signal })
      cache.set(k, v)
      data.value = v
      loading.value = false
    } catch (e) {
      if (!ctrl.signal.aborted) loading.value = false
    }
  })
  return { data, loading }
}
