// SPDX-License-Identifier: MIT
/**
 * `QX-RESUME-LARGE-SEED` (Phase 7b): a page whose serialized seeds — the `<script type="qat/state">`
 * the browser parses before it resumes (route data, settled loads) — exceed 50 kB. The wrapper
 * reads the first chunk of each server-rendered page as it passes (the stream is not held), and
 * reports each path once: to `onWarn`, else as one line on stderr. `qatjs compress`'s server entry
 * wraps its handler with it, so `qatjs preview`, `node dist/server/entry.mjs` and the prerender of
 * static pages report it. Streamed data (`stream: 'deferred'` loads still pending when the page is
 * sent) is not a seed: it arrives after the page, and resume does not wait for it. A load that is
 * already resolved when the page renders is seeded, not streamed, whatever its `stream` (D187): its
 * value is in the markup. When a load is among the largest parts, the message says so.
 */

/** above this, a page's seeds are reported (bytes of JSON) */
export const SEED_MAX = 50_000

export interface SeedWarning {
  $schema: string
  version: 1
  code: 'QX-RESUME-LARGE-SEED'
  severity: 'warning'
  /** the page's path */
  route: string
  /** the seeds' size (bytes) */
  size: number
  max: number
  /** the largest parts: `route data #n` (by route loader number) or `load #id` (by position) */
  top: { what: string; size: number }[]
  message: string
}

/** the documented limit, added when a load is among the largest parts (D187) */
export const LIMIT = ". A load that is already resolved at render time is seeded, not streamed, even with `stream: 'deferred'`: only data still pending when the page is written streams (a database or network call, not a value in memory)"

const kb = (n: number) => (n / 1000).toFixed(n < 1e4 ? 1 : 0) + ' kB'
const bytes = (s: string) => new TextEncoder().encode(s).length

/** what a page's state JSON (its `qat/state` script) amounts to, or null under the limit */
export function seedWarning(route: string, state: string, max = SEED_MAX): SeedWarning | null {
  const size = bytes(state)
  if (size <= max) return null
  let s: any = {}
  try {
    s = JSON.parse(state)
  } catch {
    // (an unreadable state: reported by size only)
  }
  const top = [
    ...Object.entries(s.d ?? {}).map(([n, v]) => ({ what: `route data #${n}`, size: bytes(JSON.stringify(v)) })),
    ...Object.entries(s.l ?? {}).map(([n, v]) => ({ what: `load #${n}`, size: bytes(JSON.stringify(v)) })),
  ]
    .sort((a, b) => b.size - a.size)
    .slice(0, 3)
  const parts = top.map((t) => `${t.what} ${kb(t.size)}`).join(', ') || 'the state'
  const hint = top.some((t) => t.what.startsWith('load')) ? LIMIT : ''
  return {
    $schema: 'https://qat.dev/schemas/server-warning.v1.json',
    version: 1,
    code: 'QX-RESUME-LARGE-SEED',
    severity: 'warning',
    route,
    size,
    max,
    top,
    message: `the route \`${route}\` sends ${kb(size)} of seeds for resume (more than ${kb(max)}): ${parts}. Stream what is not needed first (\`stream: 'deferred'\`), send less (chunk or page the data), or leave per-user data to the browser (\`cache: 'user'\`)${hint}`,
  }
}

const STATE = /<script type="qat\/state" id="qat-state">([\s\S]*?)<\/script>/

/**
 * `handler`, reporting pages whose seeds exceed `max` (once per path).
 * @example export const handler = withSeedCheck(createHandler(options))
 */
export function withSeedCheck(handler: (request: Request) => Promise<Response>, o: { max?: number; onWarn?: (w: SeedWarning) => void } = {}) {
  const seen = new Set<string>()
  const warn = o.onWarn ?? ((w: SeedWarning) => console.warn(`[qat] ${w.code} ${w.message}`))
  return async (request: Request): Promise<Response> => {
    const res = await handler(request)
    const path = new URL(request.url).pathname
    if (!res.body || seen.has(path) || !res.headers.get('content-type')?.startsWith('text/html')) return res
    let head = ''
    let done = false
    const dec = new TextDecoder()
    const look = new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, c) {
        c.enqueue(chunk)
        if (done) return
        head += dec.decode(chunk, { stream: true })
        const m = STATE.exec(head)
        if (!m && head.length < 4e6) return
        done = true
        head = ''
        if (!m || seen.has(path)) return
        seen.add(path)
        const w = seedWarning(path, m[1], o.max)
        if (w) warn(w)
      },
    })
    return new Response(res.body.pipeThrough(look), { status: res.status, statusText: res.statusText, headers: res.headers })
  }
}
