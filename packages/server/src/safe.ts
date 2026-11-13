// SPDX-License-Identifier: MIT
/**
 * What every server of Qat's does with a request before anything else, in one place: the path a
 * URL names, the file it may be under a folder, the origin an answer may go to, a body within a
 * limit. `@qatjs/server/node` (the static files, `listen`) and the toolchain's `qatjs dev` and
 * `qatjs preview` read a request through these — each had its own copy, and each copy its own hole
 * (D325, D327): a path spelled `//server/x` or `..%2F..%2F`, a malformed %-escape that ended the
 * server, `.env` served, a body read without a limit, an answer allowed to every origin.
 */
import type { IncomingMessage } from 'node:http'
import * as nodePath from 'node:path'

/**
 * The path a request's URL names, decoded. A malformed %-escape names no file: the path as written
 * is returned (it matches nothing, so the page's own `*` route answers), never a throw.
 */
export function pathOf(url: string | undefined): string {
  const pathname = new URL(url ?? '/', 'http://x').pathname
  try {
    return decodeURIComponent(pathname)
  } catch {
    return pathname
  }
}

/** is `file` `dir` itself or inside it? (Not a sibling that shares its prefix: /app and /app2.) */
export function inside(dir: string, file: string, path: typeof nodePath = nodePath): boolean {
  const rel = path.relative(dir, file)
  return rel === '' || (!/^\.\.([\\/]|$)/.test(rel) && !path.isAbsolute(rel))
}

/**
 * The file a decoded URL path names under `dir`, or null when it points outside it: `..`,
 * `..%2F..%2F` once decoded, `%5C..` that Windows reads as a separator, a NUL.
 */
export function fileUnder(dir: string, urlPath: string, path: typeof nodePath = nodePath): string | null {
  if (urlPath.includes('\0')) return null
  const file = path.normalize(path.join(dir, urlPath))
  return inside(dir, file, path) ? file : null
}

/** `file`, a file under `dir`, as the URL path that names it: `/server/entry.mjs` — however the request spelled it */
export const servedAs = (dir: string, file: string, path: typeof nodePath = nodePath): string => '/' + path.relative(dir, file).split(path.sep).join('/')

/** a path with a dot file or folder in it (`.env`, `.git/config`); `.well-known` is not one */
export const hidden = (urlPath: string): boolean => /(^|[\\/])\.(?!well-known([\\/]|$))[^\\/]/.test(urlPath)

/**
 * The origin a request may be answered to across origins, or '': this machine's own pages
 * (localhost, a name under it, 127.0.0.1, [::1], any port) and the host the request itself names (a
 * phone on the LAN). For a development server: any other site open in the browser gets no
 * permission to read what it serves.
 */
export function localOrigin(origin: unknown, host: unknown): string {
  if (!origin) return ''
  try {
    const o = new URL(String(origin))
    const name = o.hostname.replace(/^\[|\]$/g, '')
    return name === 'localhost' || name.endsWith('.localhost') || name === '127.0.0.1' || name === '::1' || (!!host && o.hostname === new URL('http://' + host).hostname) ? o.origin : ''
  } catch {
    return ''
  }
}

/**
 * A request's body, whole: null when it is larger than `max` bytes (by its Content-Length, or as it
 * arrives); a request that fails or is cut short rejects — it never waits forever.
 */
export function bodyOf(req: IncomingMessage, max: number): Promise<Buffer | null> {
  return new Promise((ok, fail) => {
    const parts: Buffer[] = []
    let size = 0
    if (Number(req.headers['content-length']) > max) return ok(null)
    req
      .on('data', (b: Buffer) => ((size += b.length) > max ? (ok(null), req.removeAllListeners('data'), req.resume()) : parts.push(b)))
      .on('end', () => ok(Buffer.concat(parts)))
      .on('error', fail)
      .on('close', () => req.complete || fail(new Error('request aborted')))
  })
}

/** the largest body a server takes unless told otherwise: 10 MiB */
export const MAX_BODY = 10 * 1024 * 1024
