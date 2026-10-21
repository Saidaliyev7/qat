// The page side of a playground: one Web Worker running an engine (the compiler, or the migrate
// converter), started on the first focus or edit, so nothing of it loads before. Calls are
// promises; `latest(run)` keeps typing from queueing work: while one call runs, only the newest
// input waits.
import * as urls from '~docs/play'

/**
 * @param {'compiler' | 'migrate'} kind which engine (its URL comes from the build: `~docs/play`)
 */
export function createEngine(kind) {
  let worker = null
  let seq = 0
  const calls = new Map()
  /** measurements, for the page and the e2e suite (window.__playground) */
  const info = { loaded: null, error: null }
  const abs = (u) => new URL(u, location.href).href
  const fail = (message) => {
    info.error = message
    for (const c of calls.values()) c.reject(new Error(message))
    calls.clear()
  }
  function start() {
    if (worker) return
    worker = new Worker(abs(urls.worker), { type: 'module', name: 'qat-' + kind })
    worker.onmessage = ({ data }) => {
      if ('loaded' in data) return void (info.loaded = data.loaded)
      if ('failed' in data) return fail(data.failed)
      const c = calls.get(data.id)
      calls.delete(data.id)
      if (data.error) c?.reject(new Error(data.error))
      else c?.resolve(data)
    }
    worker.onerror = (e) => fail(e.message || 'the worker failed')
    worker.postMessage({ init: { module: abs(urls[kind]), wasm: abs(urls.wasm) } })
  }
  /** call one of the engine's exports: resolves with { result, ms } */
  function call(fn, args, pick) {
    start()
    if (info.error) return Promise.reject(new Error(info.error))
    return new Promise((resolve, reject) => {
      const id = ++seq
      calls.set(id, { resolve, reject })
      worker.postMessage({ id, fn, args, pick })
    })
  }
  return { start, call, info }
}

/** `run` for the newest input only: an input that arrives while one runs replaces any waiting one */
export function latest(run) {
  let busy = false
  let waiting
  let has = false
  const go = async (input) => {
    if (busy) return void ((waiting = input), (has = true))
    busy = true
    try {
      await run(input)
    } finally {
      busy = false
      if (has) {
        has = false
        go(waiting)
      }
    }
  }
  return go
}

/** the source a link carries in its #src= fragment (base64url UTF-8), or null (on the server, where there is no fragment, null) */
export function sourceFromHash(hash = typeof location === 'undefined' ? '' : location.hash) {
  const m = /[#&]src=([\w-]+)/.exec(hash)
  if (!m) return null
  try {
    const bin = atob(m[1].replace(/-/g, '+').replace(/_/g, '/'))
    return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)))
  } catch {
    return null
  }
}

/** apply a fix-it's edits (offsets into `text`) */
export function applyFix(text, fix) {
  for (const e of [...fix.edits].sort((a, b) => b.start - a.start)) text = text.slice(0, e.start) + e.text + text.slice(e.end)
  return text
}

/** the playground's numbers, for the e2e suite and the report */
export const metrics = () => (globalThis.__playground ??= {})
