// @qatjs/server/live in workerd (Phase 12 B2, D313), through miniflare: the hub, bundled into a worker
// with nodejs_compat (its AsyncLocalStorage) and kept in a Durable Object, opens a Server-Sent
// Events session, takes the page's keys by POST, and pushes a change — the same endpoint as on Node.
import { build } from 'esbuild'
import { Miniflare } from 'miniflare'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

describe('@qatjs/server/live on workerd', () => {
  it('a session, its keys, a push', async () => {
    // (workerd keeps each request's I/O to itself: a stream one request opened cannot be written by
    // another. The hub lives in a Durable Object, whose requests share its context; the worker
    // passes /__qat/live to it.)
    const worker = `import { live } from ${JSON.stringify(join(import.meta.dirname, '../../../packages/server/src/live.ts'))}
export class Live {
  constructor() {
    this.n = 1
    this.hub = live({ resolve: { n: () => this.n } })
  }
  async fetch(req) {
    if (new URL(req.url).pathname == '/change') return (this.n++, this.hub.changed('n'), new Response('ok'))
    return (await this.hub.handle(req)) ?? new Response('not found', { status: 404 })
  }
}
export default {
  fetch: (req, env) => env.LIVE.get(env.LIVE.idFromName('live')).fetch(req),
}`
    const out = await build({ stdin: { contents: worker, resolveDir: import.meta.dirname, loader: 'ts' }, bundle: true, format: 'esm', write: false, platform: 'neutral', external: ['node:*'] })
    const mf = new Miniflare({ modules: true, script: out.outputFiles[0].text, compatibilityDate: '2026-07-30', compatibilityFlags: ['nodejs_compat'], durableObjects: { LIVE: 'Live' } })
    try {
      const res = await mf.dispatchFetch('http://x/__qat/live', { headers: { accept: 'text/event-stream' } })
      expect(res.headers.get('content-type')).toBe('text/event-stream')
      const reader = res.body!.getReader()
      const dec = new TextDecoder()
      // (an event at a time: chunks may split or join them)
      let buf = ''
      const next = async (): Promise<any> => {
        for (;;) {
          const m = /^data: (.*)\n\n/m.exec(buf)
          if (m) return (buf = buf.slice(m.index + m[0].length)), JSON.parse(m[1])
          const { value, done } = await reader.read()
          if (done) throw new Error('the stream ended: ' + buf)
          buf += dec.decode(value, { stream: true })
        }
      }
      const { s } = await next()
      expect((await mf.dispatchFetch(`http://x/__qat/live?s=${s}`, { method: 'POST', body: JSON.stringify(['["n"]']) })).status).toBe(204)
      expect(await next()).toEqual([['["n"]', 1]])
      await mf.dispatchFetch('http://x/change')
      expect(await next()).toEqual([['["n"]', 2]])
      await reader.cancel()
    } finally {
      await mf.dispose()
    }
  }, 20_000)
})
