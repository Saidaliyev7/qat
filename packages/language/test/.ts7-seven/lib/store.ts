import { computed, signal } from '@qat/core'
export const count = signal(0)
export const name = signal('qat')
export const doubled = computed(() => count() * 2)
