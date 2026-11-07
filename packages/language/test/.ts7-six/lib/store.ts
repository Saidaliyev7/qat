import { computed, signal } from '@qatjs/core'
export const count = signal(0)
export const name = signal('qat')
export const doubled = computed(() => count() * 2)
