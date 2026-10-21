// The worker, written as the browser takes it: its own entry in `qat compress`, served for a worker in `qat dev`.
export function primes(n: number): Promise<number[]> {
  const worker = new Worker(new URL('./workers/primes.ts', import.meta.url), { type: 'module' })
  return new Promise((resolve, reject) => {
    worker.onmessage = (e: MessageEvent<number[]>) => (resolve(e.data), worker.terminate())
    worker.onerror = (e) => (reject(new Error(e.message)), worker.terminate())
    worker.postMessage(n)
  })
}
