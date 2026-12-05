// SPDX-License-Identifier: MIT
/**
 * `@qatjs/report-sentry` (Phase 9a B5): errors no `{try}` caught, to Sentry, with each frame at its
 * `.qx` line (@qatjs/stack) — no Sentry SDK, its envelope endpoint directly.
 *
 *   import { onError } from '@qatjs/core'
 *   import { sentry } from '@qatjs/report-sentry'
 *   onError(sentry({ dsn: import.meta.env.PUBLIC_SENTRY_DSN, release: '1.4.0' }))
 *
 * With @qatjs/devtools in the page (`qatjs dev`, `qatjs compress --report`) and `report: true`, Phase 8's
 * `report()` — snapshot, action log, the last errors — goes with each event as the attachment
 * `qat-report.json`. It is the page's state: opt in only where your Sentry may hold it.
 */
import { context, resolve, type Resolved } from '@qatjs/stack'

export interface SentryOptions {
  /** the project's DSN: `https://<key>@<host>/<project id>` */
  dsn: string
  release?: string
  environment?: string
  /** attach `report()` when @qatjs/devtools is present (default false: the page's state, which a third party then holds — 14 D, H1) */
  report?: boolean
  /**
   * Change the event, or drop it, before it is sent — Sentry's contract: the event that is
   * returned is the one sent; `null` (or nothing) drops it; a promise of either is awaited. The
   * second argument is Sentry's hint, with the error as it was thrown.
   */
  beforeSend?: (event: SentryEvent, hint: { originalException: unknown }) => SentryEvent | null | undefined | void | Promise<SentryEvent | null | undefined | void>
}
/** the event as Sentry's envelope carries it (the fields this adapter sets) */
export interface SentryEvent {
  event_id: string
  timestamp: number
  platform: 'javascript'
  level: 'error'
  release?: string
  environment?: string
  sdk: { name: string; version: string }
  request?: { url: string; headers: Record<string, string> }
  exception: { values: { type: string; value: string; stacktrace: { frames: SentryFrame[] }; mechanism: { type: string; handled: boolean } }[] }
  tags?: Record<string, string>
}
export interface SentryFrame {
  filename: string
  function: string
  lineno: number
  colno: number
  in_app: boolean
}

const VERSION = '0.9.0'

/** the envelope URL and key of a DSN (a path before the project id is kept: self-hosted under a prefix) */
export function endpoint(dsn: string): string {
  const u = new URL(dsn)
  const at = u.pathname.lastIndexOf('/')
  const project = u.pathname.slice(at + 1)
  if (!u.username || !project) throw new Error(`@qatjs/report-sentry: not a DSN: ${dsn} (https://<key>@<host>/<project id>)`)
  return `${u.protocol}//${u.host}${u.pathname.slice(0, at)}/api/${project}/envelope/?sentry_key=${u.username}&sentry_version=7&sentry_client=qat.report-sentry/${VERSION}`
}

/** an error resolved, as Sentry's exception values: the cause chain first, each stack oldest frame first */
export function exception(r: Resolved): SentryEvent['exception'] {
  const values: SentryEvent['exception']['values'] = []
  for (let x: Resolved | undefined = r; x; x = x.cause)
    values.unshift({
      type: x.type,
      value: x.message,
      stacktrace: { frames: x.frames.map((f) => ({ filename: f.file, function: f.fn || '?', lineno: f.line, colno: f.col, in_app: f.app })).reverse() },
      mechanism: { type: x === r ? 'onerror' : 'chained', handled: false },
    })
  return { values }
}

const id = () => (globalThis.crypto?.randomUUID?.() ?? Math.random().toString(16).slice(2) + Date.now().toString(16)).replace(/-/g, '').padEnd(32, '0').slice(0, 32)

/** the event of an error (its stack source-mapped), not sent */
export async function event(error: unknown, o: Omit<SentryOptions, 'dsn' | 'beforeSend'> = {}): Promise<SentryEvent> {
  const r = await resolve(error)
  const page = typeof location === 'undefined' ? undefined : location.href
  return {
    event_id: id(),
    timestamp: Date.now() / 1000,
    platform: 'javascript',
    level: 'error',
    ...(o.release ? { release: o.release } : {}),
    ...(o.environment ? { environment: o.environment } : {}),
    sdk: { name: 'qat.report-sentry', version: VERSION },
    ...(page ? { request: { url: page, headers: { 'User-Agent': globalThis.navigator?.userAgent ?? '' } } } : {}),
    exception: exception(r),
    tags: { framework: 'qat' },
  }
}

/** the envelope: its header, the event, and `report()` as an attachment when there is one */
export function envelope(e: SentryEvent, dsn: string, report: Record<string, unknown> | null): string {
  const items = [JSON.stringify({ event_id: e.event_id, dsn, sent_at: new Date().toISOString(), sdk: e.sdk }), JSON.stringify({ type: 'event' }), JSON.stringify(e)]
  if (report) {
    const body = JSON.stringify(report)
    items.push(JSON.stringify({ type: 'attachment', length: new TextEncoder().encode(body).length, filename: 'qat-report.json', content_type: 'application/json', attachment_type: 'event.attachment' }), body)
  }
  return items.join('\n') + '\n'
}

/** send one error; resolves to its event id (null when beforeSend dropped it) */
export async function capture(error: unknown, o: SentryOptions): Promise<string | null> {
  let e: SentryEvent | null = await event(error, o)
  // (awaited: a beforeSend that is async — Sentry takes one — gave a promise, which was sent as the event, D375)
  if (o.beforeSend) e = (await o.beforeSend(e, { originalException: error })) ?? null
  if (!e) return null
  const body = envelope(e, o.dsn, o.report ? context() : null)
  // (keepalive: an error on the way out of the page still arrives; it caps the body at 64 kB)
  await fetch(endpoint(o.dsn), { method: 'POST', body, keepalive: body.length < 60_000, headers: { 'Content-Type': 'application/x-sentry-envelope' } })
  return e.event_id
}

/**
 * A handler for `onError`: each error to Sentry. A failed send is logged, never thrown (the error
 * still reaches `console.error` from the runtime).
 */
export function sentry(o: SentryOptions): (error: unknown) => void {
  endpoint(o.dsn)
  return (error) => void capture(error, o).catch((x) => console.warn('@qatjs/report-sentry: not sent', x))
}
