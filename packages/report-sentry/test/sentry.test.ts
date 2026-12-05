// @qatjs/report-sentry (Phase 9a B5): the DSN's envelope URL, the event's exception chain, the
// envelope's items (report() as an attachment, its length in bytes), beforeSend.
import { describe, expect, it } from 'vitest'
import { capture, endpoint, envelope, exception, sentry } from '../src/index'

const dsn = 'https://k3y@o1.ingest.example.io/42'

describe('@qatjs/report-sentry', () => {
  it('endpoint: the project’s envelope URL; a path prefix is kept; a bad DSN throws', () => {
    expect(endpoint(dsn)).toBe('https://o1.ingest.example.io/api/42/envelope/?sentry_key=k3y&sentry_version=7&sentry_client=qat.report-sentry/0.9.0')
    expect(endpoint('https://k@sentry.example/prefix/7')).toMatch(/^https:\/\/sentry\.example\/prefix\/api\/7\/envelope\//)
    expect(() => sentry({ dsn: 'https://sentry.example/7' })).toThrow(/not a DSN/)
  })

  it('exception: the cause first, each stack oldest frame first', () => {
    const frame = (fn: string, line: number) => ({ fn, file: '/src/a.qx', line, col: 1, mapped: true, app: true })
    const ex = exception({ type: 'TypeError', message: 'top', frames: [frame('inner', 2), frame('outer', 9)], cause: { type: 'Error', message: 'why', frames: [] } })
    expect(ex.values.map((v) => [v.type, v.mechanism.type])).toEqual([
      ['Error', 'chained'],
      ['TypeError', 'onerror'],
    ])
    expect(ex.values[1].stacktrace.frames.map((f) => f.function)).toEqual(['outer', 'inner'])
  })

  it('envelope: header, event, and report() as an attachment whose length is its UTF-8 bytes', () => {
    const e: any = { event_id: 'a'.repeat(32), sdk: { name: 'qat.report-sentry', version: '0.9.0' } }
    const lines = envelope(e, dsn, { note: 'Ödəniş' }).trimEnd().split('\n')
    expect(JSON.parse(lines[0])).toMatchObject({ event_id: e.event_id, dsn })
    expect(JSON.parse(lines[1])).toEqual({ type: 'event' })
    expect(JSON.parse(lines[3])).toMatchObject({ type: 'attachment', filename: 'qat-report.json', length: new TextEncoder().encode(lines[4]).length })
    expect(lines[4].length).toBeLessThan(JSON.parse(lines[3]).length)
    expect(envelope(e, dsn, null).trimEnd().split('\n')).toHaveLength(3)
  })

  it('beforeSend as Sentry has it: the returned event is the one sent, null or nothing drops it, a promise is awaited, the hint has the error (D375)', async () => {
    const sent: any[] = []
    const real = globalThis.fetch
    globalThis.fetch = (async (_: any, o: any) => (sent.push(JSON.parse(o.body.split('\n')[2])), new Response('{}'))) as any
    try {
      const error = new Error('x')
      let hint: any
      const id = await capture(error, { dsn, beforeSend: async (e, h) => ((hint = h), { ...e, environment: 'changed' }) })
      expect(id).toMatch(/^[0-9a-f]{32}$/)
      expect(sent[0]).toMatchObject({ event_id: id, environment: 'changed' })
      expect(hint.originalException).toBe(error)
      expect(await capture(error, { dsn, beforeSend: async () => null })).toBeNull()
      expect(await capture(error, { dsn, beforeSend: () => undefined })).toBeNull()
      expect(sent).toHaveLength(1)
    } finally {
      globalThis.fetch = real
    }
  })

  it('capture: posts the envelope; beforeSend can drop it', async () => {
    const sent: any[] = []
    const real = globalThis.fetch
    globalThis.fetch = (async (u: any, o: any) => (sent.push([String(u), o]), new Response('{}'))) as any
    try {
      expect(await capture(new Error('x'), { dsn, beforeSend: () => null })).toBeNull()
      expect(sent).toHaveLength(0)
      const id = await capture(new Error('x'), { dsn, release: '1' })
      expect(id).toMatch(/^[0-9a-f]{32}$/)
      expect(sent[0][0]).toBe(endpoint(dsn))
      expect(sent[0][1]).toMatchObject({ method: 'POST', headers: { 'Content-Type': 'application/x-sentry-envelope' } })
      expect(JSON.parse(sent[0][1].body.split('\n')[2])).toMatchObject({ event_id: id, release: '1', exception: { values: [{ type: 'Error', value: 'x' }] } })
    } finally {
      globalThis.fetch = real
    }
  })
})
