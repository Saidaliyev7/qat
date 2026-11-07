// SPDX-License-Identifier: MIT
/**
 * `@qatjs/report-otel` (Phase 9a B5): errors no `{try}` caught, to OpenTelemetry, with the stack at
 * its `.qx` lines (@qatjs/stack), under the semantic conventions' `exception.*` attributes. Either
 * straight to a collector — an OTLP/HTTP JSON log record — or as an `exception` event on a span of
 * the tracer the app already has (@opentelemetry/api's, or anything with `startSpan`).
 *
 *   import { onError } from '@qatjs/core'
 *   import { otel } from '@qatjs/report-otel'
 *   onError(otel({ endpoint: 'https://collector.example/v1/logs', service: 'shop' }))
 *   // or, with the app's own SDK: onError(otel({ tracer: trace.getTracer('shop') }))
 *
 * With @qatjs/devtools in the page, Phase 8's `report()` goes with each record as `qat.report` (JSON).
 */
import { context, resolve, text, type Resolved } from '@qatjs/stack'

/** the part of an OpenTelemetry tracer this adapter uses */
export interface Tracer {
  startSpan(name: string, options?: { attributes?: Record<string, string> }): {
    addEvent(name: string, attributes?: Record<string, string>): unknown
    setStatus(status: { code: number; message?: string }): unknown
    end(): void
  }
}
export interface OtelOptions {
  /** an OTLP/HTTP collector's logs endpoint (`…/v1/logs`); or */
  endpoint?: string
  /** a tracer: each error is a span `exception` with the event of that name */
  tracer?: Tracer
  /** `service.name` of the records (default 'qat-app') */
  service?: string
  /** headers for the collector (an API key) */
  headers?: Record<string, string>
  /** attach `report()` when @qatjs/devtools is present (default true) */
  report?: boolean
}

const VERSION = '0.9.0'

/** an error's attributes, as the semantic conventions name them (its stack source-mapped) */
export function attributes(r: Resolved, report: Record<string, unknown> | null): Record<string, string> {
  const top = r.frames.find((f) => f.app) ?? r.frames[0]
  return {
    'exception.type': r.type,
    'exception.message': r.message,
    'exception.stacktrace': text(r),
    ...(top ? { 'code.filepath': top.file, 'code.lineno': String(top.line), 'code.function': top.fn } : {}),
    ...(typeof location === 'undefined' ? {} : { 'url.full': location.href }),
    ...(report ? { 'qat.report': JSON.stringify(report) } : {}),
  }
}

/** an OTLP/HTTP JSON body: one log record, severity ERROR, its attributes */
export function logs(attrs: Record<string, string>, service = 'qat-app'): object {
  const kv = (o: Record<string, string>) => Object.entries(o).map(([key, v]) => ({ key, value: { stringValue: v } }))
  return {
    resourceLogs: [
      {
        resource: { attributes: kv({ 'service.name': service, 'telemetry.sdk.name': '@qatjs/report-otel', 'telemetry.sdk.version': VERSION }) },
        scopeLogs: [{ scope: { name: '@qatjs/report-otel', version: VERSION }, logRecords: [{ timeUnixNano: String(Date.now() * 1e6), severityNumber: 17, severityText: 'ERROR', body: { stringValue: attrs['exception.message'] }, attributes: kv(attrs) }] }],
      },
    ],
  }
}

/** send one error: to the collector, or as a span of the tracer */
export async function capture(error: unknown, o: OtelOptions): Promise<void> {
  const attrs = attributes(await resolve(error), o.report === false ? null : context())
  if (o.tracer) {
    const span = o.tracer.startSpan('exception', { attributes: { 'service.name': o.service ?? 'qat-app' } })
    span.addEvent('exception', attrs)
    span.setStatus({ code: 2, message: attrs['exception.message'] })
    span.end()
  }
  if (o.endpoint) {
    const body = JSON.stringify(logs(attrs, o.service))
    await fetch(o.endpoint, { method: 'POST', body, keepalive: body.length < 60_000, headers: { 'Content-Type': 'application/json', ...o.headers } })
  }
}

/**
 * A handler for `onError`: each error to OpenTelemetry. A failed send is logged, never thrown (the
 * error still reaches `console.error` from the runtime).
 */
export function otel(o: OtelOptions): (error: unknown) => void {
  if (!o.endpoint && !o.tracer) throw new Error('@qatjs/report-otel: give an endpoint (OTLP/HTTP logs) or a tracer')
  return (error) => void capture(error, o).catch((x) => console.warn('@qatjs/report-otel: not sent', x))
}
