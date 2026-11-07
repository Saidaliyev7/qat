// HMR on the server side (additions §2, fix prompt B11): a file change is re-transformed and the
// update kind decided from the diff of the previous and new output:
//   style      only the <style> of a .qx changed → its sheet is replaced, nothing re-renders
//   component  a module with hot components → it re-executes and swaps them in place
//   module     a module absorbed by the nearest boundaries up the import graph (component modules,
//              routes.js, store/signal modules) → those re-execute with the new version below them
//   routes     routes.js (or a module only it absorbs) → the route table is swapped and re-matched
//   css        a stylesheet → replaced
//   error      a transform error → overlay; the previous version keeps running
//   reload     index.html, .env, package.json, qat.federate.js, or no boundary absorbs the change
import { existsSync, statSync, watch } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { TransformError, isModule } from './transform.js'

const RELOAD = /(^|[\\/])(index\.html|package\.json|qat\.federate\.js|\.env(\.[\w.-]+)?)$/
const ROUTES = /(^|[\\/])routes\.js$/
/** relative and root-relative import specifiers (static, dynamic, side-effect) */
const SPEC = /(\bfrom\s*|\bimport\s*\(\s*|\bimport\s*)(['"])((?:\.{1,2}\/|\/(?!@))[^'"\n]+)\2/g
/** the dev CSS registration of a .qx (index.ts: `_hot$css.css(attr, css)`) */
const CSS = /_hot\$css\.css\(("[^"]+"), ("(?:[^"\\]|\\.)*")\)/
/** why a change needs a full reload (shown in the overlay after it) */
const reasonOf = (/** @type {string} */ file, /** @type {any} */ app) =>
  (app ? `${app}: ` : '') +
  (/qat\.federate\.js$/.test(file)
    ? 'qat.federate.js changed — exposes and shared packages are part of the import map, which cannot change in place'
    : /\.env/.test(file)
      ? `${file.replace(/^.*[\\/]/, '')} changed — env values are inlined into every module`
      : `${file.replace(/^.*[\\/]/, '')} changed`)
const statMs = (/** @type {any} */ f) => (existsSync(f) ? statSync(f).mtimeMs : 0)
const MAP = /\n\/\/# sourceMappingURL=\S+\s*$/

export function createHMR(/** @type {any} */ { root, tx, send: post, hmr, reloadEnv, name = () => null, decorate = (/** @type {string} */ f, /** @type {string} */ c) => c }) {
  const versions = new Map() // file → time of its latest version
  const importers = new Map() // file → files that import it
  const served = new Map() // module file → the code the page last got
  const sheets = new Set() // stylesheets the page uses
  const stamps = new Map() // stylesheet → mtime of the version sent
  const deps = new Map() // file → stylesheets a plugin built from it (Tailwind scans sources: addWatchFile)
  const rel = (/** @type {any} */ f) => f.slice(root.length).replaceAll('\\', '/')
  const target = (/** @type {string} */ spec, /** @type {any} */ from) => (spec.startsWith('/') ? join(root, spec) : resolve(dirname(from), spec)).split('?')[0]
  let queue = Promise.resolve()
  // the files the page uses are watched directly too: the recursive watcher (FSEvents on macOS)
  // coalesces quick successive writes into ~40 ms batches; a file watch reports at once
  const watchers = new Map()
  function follow(/** @type {string} */ file) {
    if (!hmr || watchers.has(file)) return
    try {
      const w = watch(file, (/** @type {any} */ event) => {
        change(file)
        // an editor's atomic save replaces the file: watch the new one
        if (event === 'rename') w.close(), watchers.delete(file), setTimeout(() => existsSync(file) && follow(file), 20)
      })
      watchers.set(file, w)
    } catch {}
  }

  /** a module was served: remember its code and what it imports */
  function record(/** @type {string} */ file, /** @type {string} */ code) {
    served.set(file, code)
    follow(file)
    for (const [, , , spec] of code.matchAll(SPEC)) {
      const t = target(spec, file)
      if (!importers.has(t)) importers.set(t, new Set())
      importers.get(t).add(file)
    }
  }

  /** the code as the page gets it: imports of updated modules point at their latest version */
  const versioned = (/** @type {string} */ file, /** @type {string} */ code) =>
    versions.size ? code.replace(SPEC, (/** @type {any} */ m, /** @type {any} */ pre, /** @type {any} */ q, /** @type {string} */ spec) => (versions.has(target(spec, file)) ? `${pre}${q}${spec}${spec.includes('?') ? '&' : '?'}t=${versions.get(target(spec, file))}${q}` : m)) : code

  /** does a module absorb changes below it? */
  const absorbs = (/** @type {string} */ file, /** @type {string} */ code) =>
    // (a bridged remote's expose component swaps its mounted instances itself: B3)
    code.includes('globalThis.__qat_bridged') ||
    /\.c\(import\.meta\.url, /.test(code) || ROUTES.test(file) || (code.includes('__qat_hot.') && (code.match(/\bexport\b/g)?.length ?? 0) === (code.match(/__qat_hot\.\w+\(import\.meta\.url/g)?.length ?? 0))

  /** the boundaries that absorb a change of `file`, and every module between (null: none, reload) */
  function plan(/** @type {string} */ file) {
    const boundaries = new Set()
    const chain = new Set()
    const visit = (/** @type {any} */ f) => {
      if (chain.has(f)) return true
      chain.add(f)
      if (absorbs(f, served.get(f) ?? '')) return boundaries.add(f), true
      const up = importers.get(f)
      return !!up?.size && [...up].every(visit)
    }
    return visit(file) ? { boundaries: [...boundaries], chain: [...chain] } : null
  }

  async function update(/** @type {string} */ file, /** @type {any} */ t, /** @type {number} */ p0 = performance.now()) {
    // (messages name the app they come from: a shell listens to its remotes' servers too; `t` is the
    // wall clock the client measures the whole update from, `server` the server's part, to 0.1 ms)
    const send = (/** @type {any} */ m) => post({ t, remote: name(), ...m, server: Math.round((performance.now() - p0) * 10) / 10 })
    if (RELOAD.test(file)) {
      if (/\.env/.test(file)) reloadEnv()
      return send({ kind: 'reload', file: rel(file), reason: reasonOf(file, name()) })
    }
    // a stylesheet generated from this file (its classes) is rebuilt
    for (const sheet of deps.get(file) ?? []) if (sheet !== file && sheets.has(sheet)) versions.set(sheet, t), send({ kind: 'css', file: rel(sheet), t })
    if (sheets.has(file)) {
      const m = statMs(file)
      if (stamps.get(file) === m) return
      stamps.set(file, m)
      return versions.set(file, t), send({ kind: 'css', file: rel(file), t })
    }
    if (!isModule(file) || !served.has(file)) return // not part of the page
    let result
    try {
      result = await tx.transform(file)
    } catch (e) {
      if (e instanceof TransformError) return send({ kind: 'error', file: rel(file), diagnostics: e.diagnostics, t })
      throw e
    }
    const prev = served.get(file)
    const code = decorate(file, result.code)
    if (prev === code) return // the same output (a second event for one write)
    record(file, code)
    const strip = (/** @type {any} */ c) => c.replace(MAP, '').replace(CSS, '$1')
    const css = CSS.exec(code)
    if (css && strip(prev) === strip(code)) return send({ kind: 'style', file: rel(file), id: JSON.parse(css[1]), css: JSON.parse(css[2]), t })
    const p = plan(file)
    if (!p) return send({ kind: 'reload', file: rel(file), reason: `nothing above ${rel(file)} (a component, a store, a route table) can take the change` })
    for (const f of p.chain) versions.set(f, t)
    const kind = p.boundaries.length === 1 && p.boundaries[0] === file && !ROUTES.test(file) ? (code.includes('__qat_hot.') || code.includes('globalThis.__qat_bridged') ? 'module' : 'component') : p.boundaries.some((b) => ROUTES.test(b)) ? 'routes' : 'module'
    send({ kind, file: rel(file), files: p.boundaries.map(rel), affected: p.chain.map(rel), t })
  }

  return {
    record,
    versioned,
    sheet: (/** @type {string} */ file) => (sheets.add(file), follow(file)),
    depend(/** @type {any} */ dep, /** @type {string} */ id) {
      const sheet = id?.split('?')[0]
      if (!sheet || !/\.(css|scss|sass)$/.test(sheet) || !existsSync(dep)) return
      if (!deps.has(dep)) deps.set(dep, new Set())
      deps.get(dep).add(sheet)
    },
    change,
    close: () => watchers.forEach((w) => w.close()),
  }

  function change(/** @type {string} */ file) {
    const t = Date.now()
    const p0 = performance.now()
    if (!hmr) return tx.invalidate(file), post({ kind: 'reload', file: rel(file) })
    queue = queue.then(() => update(file, t, p0)).catch((e) => post({ kind: 'error', file: rel(file), diagnostics: [{ code: 'qatjs dev', message: String(e?.stack ?? e), line: 0, col: 0 }], t }))
  }
}
