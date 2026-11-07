// A module worker: its own entry with a hashed URL in `qatjs compress`.
self.onmessage = (e: MessageEvent<number>) => {
  let total = 0
  for (let i = 1; i <= e.data; i++) total += i
  self.postMessage(total)
}
