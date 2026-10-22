// QX-EDGE-NO-ALS (info, `qat preview --target edge`): what the edge build leaves to the browser.
// Per-request context on the server uses AsyncLocalStorage (`node:async_hooks`), which the edge
// build does not import (it is self-contained, with no Node API: D184), so two server features are
// not in it:
//
//   - progressive forms: a form on a server-rendered route is rendered as the browser renders it
//     (no `method`/`action`/`name` from the server); it works once the page resumes, and a native
//     POST without JavaScript is not answered;
//   - federation SSR: a `remote(…, { ssr })` mount is not rendered on the server; the browser
//     resolves the remote, as for a mount without `ssr`.
//
// The routes are read from the build: the route table (src/routes.js|ts) for each page's mode and
// each `remote(…, { ssr })`, dist/report.json for the routes whose set holds @qat/form, and
// dist/server/routes.json for the default mode.
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseSync } from 'oxc-parser'

export const CODE = 'QX-EDGE-NO-ALS'

/**
 * @typedef {{ path: string, feature: 'form' | 'federation', remote?: string, ssr?: string }} EdgeLimit
 * @typedef {{ code: 'QX-EDGE-NO-ALS', severity: 'info', routes: EdgeLimit[], message: string }} EdgeNote
 */

const SERVER = new Set(['server', 'static', 'island'])
const join2 = (/** @type {string} */ a, /** @type {string} */ b) => (b === '*' ? b : (a + b).replace(/\/+/g, '/').replace(/(.)\/$/, '$1'))

/**
 * The pages (path, mode) and the `remote(…, { ssr })` mounts of a route table's source.
 * @param {string} source
 * @param {string} [filename]
 */
export function tableFacts(source, filename = 'routes.js') {
  const program = /** @type {any} */ (parseSync(filename, source, { lang: /\.ts$/.test(filename) ? 'ts' : 'js' }).program)
  /** @type {{ path: string, mode: string | null }[]} */
  const pages = []
  /** @type {{ path: string, remote: string, ssr: string }[]} */
  const remotes = []
  const str = (/** @type {any} */ n) => (n?.type === 'Literal' && typeof n.value === 'string' ? n.value : null)
  const option = (/** @type {any} */ o, /** @type {string} */ name) =>
    o?.type === 'ObjectExpression' ? o.properties.find((/** @type {any} */ p) => p.type === 'Property' && (p.key.name ?? p.key.value) === name)?.value : undefined
  const table = (/** @type {any} */ obj, /** @type {string} */ prefix) => {
    for (const p of obj.properties) if (p.type === 'Property') def(p.value, join2(prefix, p.key.type === 'Literal' ? String(p.key.value) : p.key.name))
  }
  const def = (/** @type {any} */ call, /** @type {string} */ path) => {
    if (call?.type !== 'CallExpression' || call.callee.type !== 'Identifier') return
    const [a, b, c] = call.arguments
    const fn = call.callee.name
    if (fn === 'guard') return def(b, path)
    if (fn === 'remote') {
      const ssr = str(option(c, 'ssr'))
      if (ssr) remotes.push({ path, remote: str(a) ?? '?', ssr })
      return
    }
    if (fn === 'page') pages.push({ path, mode: str(option(b, 'mode')) })
    if (fn === 'layout' && b?.type === 'ObjectExpression') table(b, path)
  }
  /** @param {any} n */
  const walk = (n) => {
    if (!n || typeof n !== 'object') return
    if (n.type === 'CallExpression' && n.callee?.type === 'Identifier' && n.callee.name === 'router' && n.arguments[0]?.type === 'ObjectExpression') return table(n.arguments[0], '')
    for (const k in n) if (k !== 'parent') (Array.isArray(n[k]) ? n[k].forEach(walk) : n[k] && typeof n[k] === 'object' && walk(n[k]))
  }
  walk(program)
  return { pages, remotes }
}

/**
 * The routes of `root`'s edge build (in `dir`) that the browser takes over, or null when none.
 * @param {string} root the app
 * @param {string} dir its dist/
 * @returns {EdgeNote | null}
 */
export function edgeLimits(root, dir) {
  const file = ['src/routes.js', 'src/routes.ts'].map((f) => join(root, f)).find((f) => existsSync(f))
  if (!file) return null
  const read = (/** @type {string} */ f) => {
    try {
      return JSON.parse(readFileSync(join(dir, f), 'utf8'))
    } catch {
      return null
    }
  }
  const fallback = process.env.QAT_MODE || read('server/routes.json')?.mode || 'client'
  const { pages, remotes } = tableFacts(readFileSync(file, 'utf8'), file)
  const rendered = new Set(pages.filter((p) => SERVER.has(p.mode ?? fallback)).map((p) => p.path))
  /** @type {EdgeLimit[]} */
  const routes = []
  for (const r of read('report.json')?.routes ?? [])
    if (rendered.has(r.path) && (r.dependencies ?? []).some((/** @type {string} */ d) => d.startsWith('@qat/form@'))) routes.push({ path: r.path, feature: 'form' })
  for (const r of remotes) routes.push({ path: r.path, feature: 'federation', remote: r.remote, ssr: r.ssr })
  if (!routes.length) return null
  const list = routes.map((r) => (r.feature === 'form' ? `${r.path} (a form: rendered in the browser; a POST without JavaScript is not answered)` : `${r.path} (remote ${r.remote}, ssr: '${r.ssr}': resolved in the browser)`))
  return {
    code: CODE,
    severity: 'info',
    routes,
    message: `the edge build has no AsyncLocalStorage (node:async_hooks), so ${routes.length === 1 ? 'this route works' : 'these routes work'} as in the browser on edge: ${list.join('; ')}. Where a route must work without JavaScript, deploy with the node adapter (docs/server.md#edge)`,
  }
}
