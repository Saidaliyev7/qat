// SPDX-License-Identifier: MIT
/**
 * `@qatjs/stack` (Phase 9a B5): an error's stack as frames, each mapped through its script's source
 * map to the line of the source it came from — a `.qx` component's line, not the compiled one.
 * `qatjs dev` inlines each module's map; a build has them with `qatjs compress --sourcemap`. A script
 * without a reachable map keeps its frame as it is (`mapped: false`). What @qatjs/report-sentry and
 * @qatjs/report-otel send.
 *
 *   const { type, message, frames } = await resolve(error)
 *   // frames[0]: { fn: 'onClick', file: '/src/pages/checkout.qx', line: 42, col: 9, mapped: true, app: true }
 */

/** one call of a stack, newest first */
export interface Frame {
  fn: string
  /** the source's path on the page's origin (`/src/pages/checkout.qx`), else its URL */
  file: string
  line: number
  col: number
  /** read through a source map */
  mapped: boolean
  /** the app's code, not a package's (`node_modules`, `/@qatjs/…`, a build's shared/ chunks) */
  app: boolean
}
export interface Resolved {
  type: string
  message: string
  frames: Frame[]
  /** the error's `cause`, resolved the same way */
  cause?: Resolved
}

const V8 = /^\s*at (?:(.+?) \()?(.+?):(\d+):(\d+)\)?$/
const GECKO = /^\s*(.*?)@(.+?):(\d+):(\d+)$/
const app = (file: string) => !/\/node_modules\/|\/@qatjs\/|\/@id\/|\/assets\/shared\//.test(file)

/** the frames of a stack (V8's `at fn (url:line:col)`, and Firefox's and Safari's `fn@url:line:col`) */
export function frames(stack = ''): Frame[] {
  const out: Frame[] = []
  for (const l of stack.split('\n')) {
    const m = V8.exec(l) || GECKO.exec(l)
    if (m) out.push({ fn: m[1] || '', file: m[2], line: +m[3], col: +m[4], mapped: false, app: app(m[2]) })
  }
  return out
}

interface Map {
  /** per generated line: [generated column, source, line, column, name or -1] */
  lines: number[][][]
  sources: string[]
  names: string[]
}
const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'

/** a source map's `mappings` (base64 VLQ), decoded; source, line, column and name run on across lines */
export function decode(mappings: string): number[][][] {
  const lines: number[][][] = []
  let s = 0
  let ol = 0
  let oc = 0
  let n = 0
  for (const line of mappings.split(';')) {
    const segs: number[][] = []
    let gc = 0
    for (const seg of line.split(',')) {
      const v: number[] = []
      let shift = 0
      let value = 0
      for (const ch of seg) {
        const d = B64.indexOf(ch)
        value += (d & 31) << shift
        if (d & 32) shift += 5
        else v.push(value & 1 ? -(value >>> 1) : value >>> 1), (value = shift = 0)
      }
      if (!v.length) continue
      gc += v[0]
      if (v.length < 4) continue
      s += v[1]
      ol += v[2]
      oc += v[3]
      if (v.length > 4) n += v[4]
      segs.push([gc, s, ol, oc, v.length > 4 ? n : -1])
    }
    lines.push(segs)
  }
  return lines
}

const cache = new globalThis.Map<string, Promise<Map | null>>()
/** a script's source map: its last `sourceMappingURL` (a file, or inline as a data: URL), fetched once */
function mapOf(url: string): Promise<Map | null> {
  let m = cache.get(url)
  if (!m)
    cache.set(
      url,
      (m = fetch(url)
        .then((r) => r.text())
        .then(async (text) => {
          const ref = /\/\/[#@] sourceMappingURL=(\S+)\s*$/.exec(text)?.[1]
          if (!ref) return null
          const at = new URL(ref, url)
          const j = await (await fetch(at)).json()
          const base = new URL(j.sourceRoot || '', at.protocol === 'data:' ? url : at)
          return { lines: decode(j.mappings), sources: j.sources.map((s: string) => new URL(s, base).href), names: j.names ?? [] }
        })
        .catch(() => null)),
    )
  return m
}

/** a URL as a frame shows it: its path on the page's own origin, else the whole URL */
const shown = (href: string) => {
  const u = new URL(href, location.href)
  return u.origin === location.origin ? u.pathname : u.href
}

/** one frame through its script's map (the segment at or before its column) */
async function map(f: Frame): Promise<Frame> {
  if (!/^https?:/.test(f.file)) return f
  const m = await mapOf(f.file)
  const segs = m?.lines[f.line - 1]
  if (!segs?.length) return { ...f, file: shown(f.file) }
  let hit = segs[0]
  for (const s of segs) if (s[0] <= f.col - 1) hit = s
  const file = shown(m!.sources[hit[1]])
  return { fn: (hit[4] >= 0 && m!.names[hit[4]]) || f.fn, file, line: hit[2] + 1, col: hit[3] + 1, mapped: true, app: app(file) }
}

/** an error (or any thrown value) as its type, message and source-mapped frames, its `cause` too (up to 4 deep) */
export async function resolve(e: unknown, depth = 0): Promise<Resolved> {
  // (a thrown non-Error has no stack: no frames, rather than the stack of an Error made here)
  // (what JSON cannot say — a BigInt, a circle — is said as a string: the resolve was rejected, the error lost, D367)
  let said
  try {
    said = JSON.stringify(e)
  } catch {}
  const err = e instanceof Error ? e : Object.assign(new Error(typeof e === 'string' ? e : (said ?? String(e))), { stack: '' })
  const out: Resolved = { type: err.name || 'Error', message: err.message, frames: await Promise.all(frames(err.stack).map(map)) }
  if (err.cause !== undefined && depth < 4) out.cause = await resolve(err.cause, depth + 1)
  return out
}

/** a resolved stack as V8 prints one, mapped (`exception.stacktrace` in OpenTelemetry) */
export const text = (r: Resolved): string => `${r.type}: ${r.message}` + r.frames.map((f) => `\n    at ${f.fn ? f.fn + ' (' : ''}${f.file}:${f.line}:${f.col}${f.fn ? ')' : ''}`).join('') + (r.cause ? '\nCaused by: ' + text(r.cause) : '')

/**
 * Phase 8's `report()` (snapshot, action log, recent errors) when @qatjs/devtools is in the page — a
 * build that records (`qatjs dev`, or `qatjs compress --report`) — else null.
 */
export function context(): Record<string, unknown> | null {
  try {
    // (with `qatjs dev --devtools` the drawer holds `__qat_devtools`; the package is then `__qat_devtools_api`)
    const G = globalThis as any
    return (G.__qat_devtools?.report ? G.__qat_devtools : G.__qat_devtools_api)?.report?.() ?? null
  } catch {
    return null
  }
}
