// @qatjs/report-otel (Phase 9a B5): exception.* attributes, the OTLP/HTTP JSON log body, and the
// tracer path (an `exception` span with the event of that name).
import { describe, expect, it } from 'vitest'
import { attributes, capture, logs, otel } from '../src/index'

const r = { type: 'Error', message: 'boom', frames: [{ fn: 'f', file: '/node_modules/qat/x.js', line: 1, col: 1, mapped: false, app: false }, { fn: 'explode', file: '/src/boom.qx', line: 6, col: 11, mapped: true, app: true }] }

describe('@qatjs/report-otel', () => {
  it('attributes: the semantic conventions’ exception.* and code.* (the app’s first frame), qat.report when present', () => {
    const a = attributes(r, { version: 1 })
    expect(a).toMatchObject({ 'exception.type': 'Error', 'exception.message': 'boom', 'code.filepath': '/src/boom.qx', 'code.lineno': '6', 'code.function': 'explode', 'qat.report': '{"version":1}' })
    expect(a['exception.stacktrace']).toBe('Error: boom\n    at f (/node_modules/qat/x.js:1:1)\n    at explode (/src/boom.qx:6:11)')
    expect(attributes(r, null)['qat.report']).toBeUndefined()
  })

  it('logs: one ERROR record under the service, attributes as OTLP key/values', () => {
    const body: any = logs({ 'exception.message': 'boom' }, 'shop')
    const rl = body.resourceLogs[0]
    expect(rl.resource.attributes).toContainEqual({ key: 'service.name', value: { stringValue: 'shop' } })
    expect(rl.scopeLogs[0].logRecords[0]).toMatchObject({ severityNumber: 17, severityText: 'ERROR', body: { stringValue: 'boom' }, attributes: [{ key: 'exception.message', value: { stringValue: 'boom' } }] })
    expect(rl.scopeLogs[0].logRecords[0].timeUnixNano).toMatch(/^\d+$/)
  })

  it('a tracer: a span `exception`, its event, status ERROR, ended; neither endpoint nor tracer throws', async () => {
    const calls: unknown[] = []
    const tracer = { startSpan: (name: string) => (calls.push(['start', name]), { addEvent: (n: string, a: any) => calls.push(['event', n, a['exception.message']]), setStatus: (s: any) => calls.push(['status', s.code]), end: () => calls.push(['end']) }) }
    await capture(new Error('late'), { tracer, report: false })
    expect(calls).toEqual([['start', 'exception'], ['event', 'exception', 'late'], ['status', 2], ['end']])
    expect(() => otel({})).toThrow(/an endpoint .* or a tracer/)
  })
})
