// A module worker: it imports a package (qat's signals) and a file of its own.
import { computed, signal } from '@qatjs/core'
import { isPrime } from './math.ts'

const limit = signal(0)
const found = computed(() => Array.from({ length: limit() }, (_, i) => i).filter(isPrime))

self.onmessage = (e: MessageEvent<number>) => {
  limit.set(e.data)
  self.postMessage(found())
}
