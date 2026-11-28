import { defineStore } from 'pinia'
import { computed, ref, watch } from 'vue'

export const useFavs = defineStore('favs', () => {
  const read = () => {
    try {
      return JSON.parse(localStorage.getItem('favs') ?? '[]')
    } catch {
      return []
    }
  }
  const ids = ref(read())
  const count = computed(() => ids.value.length)
  const toggle = (id) => (ids.value = ids.value.includes(id) ? ids.value.filter((x) => x !== id) : [...ids.value, id])
  watch(ids, (v) => localStorage.setItem('favs', JSON.stringify(v)))
  return { ids, count, toggle }
})
