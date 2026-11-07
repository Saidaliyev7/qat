// @qatjs/report-sentry and @qatjs/report-otel (Phase 9a B5) in Chrome: an error thrown in boom.qx
// reaches both, each frame at the .qx line — in `qatjs dev` (inline maps; report() from
// @qatjs/devtools attached) and in a `qatjs compress --sourcemap` build (no devtools: nothing attached).
import { expect, test } from '@playwright/test'

const dev = (process.env.QAT_SERVER ?? 'dev') === 'dev'

/** the envelopes Sentry would get, and the OTLP bodies the collector would */
async function capture(page) {
  const sentry = []
  const otel = []
  await page.route('**/api/42/envelope/**', async (r) => {
    sentry.push({ url: r.request().url(), items: r.request().postData().trimEnd().split('\n') })
    await r.fulfill({ status: 200, body: '{}' })
  })
  await page.route('**/otel/v1/logs', async (r) => {
    otel.push(r.request().postDataJSON())
    await r.fulfill({ status: 200, body: '{}' })
  })
  return { sentry, otel }
}
const attrs = (body) => Object.fromEntries(body.resourceLogs[0].scopeLogs[0].logRecords[0].attributes.map((a) => [a.key, a.value.stringValue]))

test('a click handler’s error: Sentry’s frames and OpenTelemetry’s stack point at boom.qx', async ({ page }) => {
  const { sentry, otel } = await capture(page)
  await page.goto('/')
  await page.locator('button.boom').click()
  await expect.poll(() => sentry.length + otel.length).toBe(2)

  const [header, type, event, ...rest] = sentry[0].items.map((l) => JSON.parse(l))
  expect(sentry[0].url).toMatch(/\/api\/42\/envelope\/\?sentry_key=publickey&sentry_version=7/)
  expect(header).toMatchObject({ event_id: event.event_id, dsn: expect.stringContaining('publickey@') })
  expect(type).toEqual({ type: 'event' })
  expect(event).toMatchObject({ platform: 'javascript', level: 'error', release: 'report-cases@1', sdk: { name: 'qat.report-sentry' } })
  const [value] = event.exception.values
  expect(value).toMatchObject({ type: 'Error', value: 'boom after 1 clicks', mechanism: { type: 'onerror', handled: false } })
  // (Sentry's order: oldest first; the throw is the last frame)
  const top = value.stacktrace.frames.at(-1)
  expect(top).toMatchObject({ filename: '/src/boom.qx', lineno: 6, in_app: true })
  expect(value.stacktrace.frames.some((f) => f.filename === '/src/boom.qx' && f.lineno === 11)).toBe(true)

  const a = attrs(otel[0])
  expect(a).toMatchObject({ 'exception.type': 'Error', 'exception.message': 'boom after 1 clicks', 'code.filepath': '/src/boom.qx', 'code.lineno': '6' })
  expect(a['exception.stacktrace']).toMatch(/^Error: boom after 1 clicks\n {4}at .*\/src\/boom\.qx:6:\d+/)
  expect(otel[0].resourceLogs[0].resource.attributes).toContainEqual({ key: 'service.name', value: { stringValue: 'report-cases' } })
  expect(otel[0].resourceLogs[0].scopeLogs[0].logRecords[0]).toMatchObject({ severityNumber: 17, severityText: 'ERROR' })

  // report() from @qatjs/devtools: with each event in dev (the attachment, `qat.report`), absent in the build
  if (dev) {
    expect(rest[0]).toMatchObject({ type: 'attachment', filename: 'qat-report.json', content_type: 'application/json' })
    expect(rest[1]).toMatchObject({ version: expect.any(Number), instances: expect.any(Array), sequence: expect.any(Object) })
    // (the component's state as it was when the handler threw: one click)
    const boom = rest[1].instances.find((i) => i.component === 'src/boom.qx#Boom')
    expect(boom.signals['src/boom.qx#Boom.count']).toBe(1)
    expect(JSON.parse(a['qat.report']).instances).toEqual(rest[1].instances)
  } else {
    expect(rest).toEqual([])
    expect(a['qat.report']).toBeUndefined()
  }
})

test('an error in mount, with a cause: both errors, each at its .qx line', async ({ page }) => {
  const { sentry, otel } = await capture(page)
  await page.goto('/#mount')
  await expect.poll(() => sentry.length + otel.length).toBe(2)
  const event = JSON.parse(sentry[0].items[2])
  // (the chain, cause first)
  expect(event.exception.values.map((v) => [v.type, v.value, v.mechanism.type])).toEqual([
    ['Error', 'the cause', 'chained'],
    ['TypeError', 'mount failed', 'onerror'],
  ])
  expect(event.exception.values[1].stacktrace.frames.at(-1)).toMatchObject({ filename: '/src/boom.qx', lineno: 14 })
  expect(event.exception.values[1].stacktrace.frames.some((f) => f.filename === '/src/boom.qx' && f.lineno === 9)).toBe(true)
  expect(attrs(otel[0])['exception.stacktrace']).toMatch(/TypeError: mount failed\n {4}at .*\/src\/boom\.qx:14:\d+[\s\S]*\nCaused by: Error: the cause\n {4}at .*\/src\/boom\.qx:14:\d+/)
})
