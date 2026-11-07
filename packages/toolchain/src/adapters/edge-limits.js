// What an edge build leaves to the browser (info, `qatjs preview --target edge`), by the build's
// target (`package.json#qat.adapter`, D207):
//
//   QX-EDGE-NO-ALS   (`edge` only) per-request context for progressive forms uses AsyncLocalStorage
//                    (`node:async_hooks`), which the `edge` build does not import (no Node API,
//                    D184): a form on a server-rendered route is rendered as the browser renders it
//                    (no `method`/`action`/`name` from the server); it works once the page resumes,
//                    and a native POST without JavaScript is not answered. `edge-cloudflare` imports
//                    it (`nodejs_compat`) and answers those posts.
//   QX-EDGE-NO-EVAL  (both) `remote(…, { ssr: 'import' })` runs the remote's server entry, loaded
//                    from a string (`import('data:…')`), which Workers refuse under every flag: the
//                    browser resolves the remote, as for a mount without `ssr`. `ssr: 'fragment'`
//                    needs only `fetch` and is rendered on the server by both targets.
//
// The routes are read from the build: the route table (src/routes.js|ts) for each page's mode and
// each `remote(…, { ssr })`, dist/report.json for the routes whose set holds @qatjs/form, and
// dist/server/routes.json for the default mode.
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseSync } from 'oxc-parser'

export const CODE = 'QX-EDGE-NO-ALS'
export const NO_EVAL = 'QX-EDGE-NO-EVAL'

/**
 * @typedef {{ path: string, feature: 'form' | 'federation', remote?: string, ssr?: string }} EdgeLimit
 * @typedef {{ code: 'QX-EDGE-NO-ALS' | 'QX-EDGE-NO-EVAL', severity: 'info', routes: EdgeLimit[], message: string }} EdgeNote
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
 * What `root`'s edge build (in `dir`) leaves to the browser: one note per cause, none when nothing
 * is affected.
 * @param {string} root the app
 * @param {string} dir its dist/
 * @param {string} [target] `edge` (default) or `edge-cloudflare`
 * @returns {EdgeNote[]}
 */
export function edgeLimits(root, dir, target = 'edge') {
  const file = ['src/routes.js', 'src/routes.ts'].map((f) => join(root, f)).find((f) => existsSync(f))
  if (!file) return []
  const read = (/** @type {string} */ f) => {
    try {
      return JSON.parse(readFileSync(join(dir, f), 'utf8'))
    } catch {
      return null
    }
  }
  const fallback = process.env.QAT_MODE || read('server/routes.json')?.mode || 'client'
  const { pages, remotes } = tableFacts(readFileSync(file, 'utf8'), file)
  /** @type {EdgeNote[]} */
  const notes = []
  const these = (/** @type {unknown[]} */ l) => (l.length === 1 ? 'this route works' : 'these routes work')
  if (target !== 'edge-cloudflare') {
    const rendered = new Set(pages.filter((p) => SERVER.has(p.mode ?? fallback)).map((p) => p.path))
    /** @type {EdgeLimit[]} */
    const forms = []
    for (const r of read('report.json')?.routes ?? [])
      if (rendered.has(r.path) && (r.dependencies ?? []).some((/** @type {string} */ d) => d.startsWith('@qatjs/form@'))) forms.push({ path: r.path, feature: 'form' })
    if (forms.length)
      notes.push({
        code: CODE,
        severity: 'info',
        routes: forms,
        message: `the edge build has no AsyncLocalStorage (node:async_hooks), so ${these(forms)} as in the browser on edge: ${forms.map((r) => `${r.path} (a form: rendered in the browser; a POST without JavaScript is not answered)`).join('; ')}. Where a route must work without JavaScript, deploy with the edge-cloudflare adapter (nodejs_compat) or the node adapter (docs/server.md#edge)`,
      })
  }
  /** @type {EdgeLimit[]} */
  const imports = remotes.filter((r) => r.ssr === 'import').map((r) => ({ path: r.path, feature: /** @type {const} */ ('federation'), remote: r.remote, ssr: r.ssr }))
  if (imports.length)
    notes.push({
      code: NO_EVAL,
      severity: 'info',
      routes: imports,
      message: `Workers refuse code loaded from a string (import('data:…'), new Function), so ssr: 'import' cannot run a remote's server entry on ${target}, and ${these(imports)} as without ssr: ${imports.map((r) => `${r.path} (remote ${r.remote}: resolved in the browser)`).join('; ')}. Use ssr: 'fragment' (the remote's own server renders it) or the node adapter (docs/server.md#edge)`,
    })
  return notes
}
