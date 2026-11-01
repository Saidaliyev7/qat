// docs/load.md:195 — `retry(() => api.orders.replace(...), { write: true })()` is said to retry a PUT
import { retry } from '../../../../packages/load/dist/retry.js'
let calls = 0
// what `qat api` generates: a function carrying .idempotent (PUT → true)
const replace = Object.assign(async () => { calls++; throw new Error('500') }, { idempotent: true })
try { await retry(() => replace({ id: 1 }), { write: true, delay: 1 })() } catch {}
console.log('as documented (arrow wrapper): calls =', calls)
calls = 0
try { await retry(replace, { write: true, delay: 1 })({}) } catch {}
console.log('operation passed directly: calls =', calls)
