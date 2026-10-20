// The playgrounds' Web Worker: the compiler (or the migrate converter) runs here, so typing never
// waits for it. Served as a file of its own (plugins/docs.js); the page sends
//   { init: { module, wasm } }          the engine's URL, and the parser .wasm's (as the build emitted it)
//   { id, fn, args, pick? }             a call: fn is one of the engine's exports; `pick` keeps
//                                       only those fields of its result
// and gets back { id, result, ms } or { id, error }. The engine loads on `init`, before the first call.
let engine

self.onmessage = async ({ data }) => {
  if (data.init) {
    // (the parser fetches its .wasm from here, compiled while it streams: D118)
    globalThis.__QAT_PARSER_WASM__ = data.init.wasm
    const t0 = performance.now()
    engine = import(data.init.module).then((m) => (self.postMessage({ loaded: performance.now() - t0 }), m))
    engine.catch((e) => self.postMessage({ failed: String(e?.message ?? e) }))
    return
  }
  const { id, fn, args, pick } = data
  try {
    const m = await engine
    const t = performance.now()
    const r = m[fn](...args)
    const result = pick && r ? Object.fromEntries(pick.map((k) => [k, r[k]])) : r
    self.postMessage({ id, result, ms: performance.now() - t })
  } catch (e) {
    self.postMessage({ id, error: String(e?.message ?? e) })
  }
}
