// The module graph of a `qatjs compress` build, read from Rolldown when its build phase ends, and the
// chunk plan made from it (plan.js) handed to Rolldown's code splitting: every module gets the
// chunk the plan names (`null` leaves a root's own modules with the root).
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, realpathSync } from 'node:fs'
import * as nodePath from 'node:path'
import { dirname, join } from 'node:path'
import { relativeUnder, toURLPath } from '../paths.js'
import { PLAN_VERSION, plan } from './plan.js'

/**
 * An app's own file (under root, not in a node_modules inside it): its path from root with `/`,
 * else null. Either separator, and either drive-letter case on Windows (relativeUnder).
 */
export const ownFile = (/** @type {string} */ root, /** @type {string} */ file, path = nodePath) => {
  const rel = relativeUnder(root, file, path)
  return rel !== null && !/(^|\/)node_modules\//.test(rel) ? rel : null
}

/** a file's real path (links resolved), cached; the path itself when it does not exist (a virtual module) */
const reals = new Map()
const real = (/** @type {string} */ f) => {
  let r = reals.get(f)
  if (r === undefined) {
    try {
      r = realpathSync(f)
    } catch {
      r = f
    }
    reals.set(f, r)
  }
  return r
}

/** the package a module belongs to (the nearest package.json's name; null for the app's own files) */
export function packageOf(/** @type {string} */ root) {
  /** @type {Map<string, string | null>} */ const byDir = new Map()
  const rootDir = toURLPath(root)
  /** @type {(dir: string) => string | null} */
  const of = (dir) => {
    if (byDir.has(dir)) return /** @type {string | null} */ (byDir.get(dir))
    let name = null
    if (dir === rootDir || dirname(dir) === dir) name = null
    else if (existsSync(join(dir, 'package.json'))) {
      try {
        name = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')).name ?? null
      } catch {}
      // (a package.json without a name, as some subfolders have, does not end the walk)
      if (!name) name = of(dirname(dir))
    } else name = of(dirname(dir))
    byDir.set(dir, name)
    return name
  }
  return (/** @type {string} */ id) => {
    if (id.startsWith('\0') || !/^([a-zA-Z]:)?[\\/]/.test(id)) return null
    // (the real path: Rolldown names a module by its path through node_modules' links on Windows,
    // by its real path elsewhere — and the package found must not depend on which)
    const file = toURLPath(real(id.split('?')[0]))
    // (an app's own files under root are not a package, even with a nested package.json)
    if (ownFile(root, file) !== null) return null
    return of(dirname(file))
  }
}

/**
 * A module's name in what compress writes (report.json, core.json): its path in the app, or
 * `<package>/<path in the package>` outside it — never a path that depends on where the app or the
 * packages are on this machine (the output is the same in any directory).
 */
export function moduleLabel(/** @type {string} */ root) {
  /** @type {Map<string, { name: string, dir: string } | null>} */ const byDir = new Map()
  /** @type {(dir: string) => { name: string, dir: string } | null} */
  const pkg = (dir) => {
    if (byDir.has(dir)) return /** @type {any} */ (byDir.get(dir))
    let v = null
    if (dirname(dir) !== dir) {
      try {
        const name = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')).name
        v = name ? { name, dir: toURLPath(dir) } : pkg(dirname(dir))
      } catch {
        v = pkg(dirname(dir))
      }
    }
    byDir.set(dir, v)
    return v
  }
  return (/** @type {string} */ id) => {
    if (id.startsWith('\0')) return id.slice(1)
    const file = toURLPath(id.split('?')[0])
    const own = ownFile(root, file)
    if (own !== null) return own
    const p = pkg(dirname(id.split('?')[0]))
    return p ? `${p.name}/${file.slice(p.dir.length + 1)}` : file.split('/').slice(-2).join('/')
  }
}

/** qat and the @qatjs/* packages are one package for chunking: they are released and cached together */
export const vendorKey = (/** @type {string | null} */ pkg) => (pkg && pkg.startsWith('@qatjs/') ? 'qat' : pkg)

/**
 * Minified size of one module's code, alone (before tree shaking): what the 3 kB rule compares.
 * Cached by content (the incremental cache keeps it across builds).
 */
export function sizer(/** @type {Map<string, number>} */ cache = new Map()) {
  /** @type {any} */ let utils
  return async (/** @type {string} */ id, /** @type {string} */ code) => {
    const key = createHash('sha1').update(code).digest('base64url')
    const hit = cache.get(key)
    if (hit !== undefined) return hit
    utils ??= await import('rolldown/utils')
    let n
    try {
      let js = code
      if (/\.(m|c)?tsx?$/.test(id.split('?')[0])) js = utils.transformSync(id.split('?')[0], code).code
      // (the async minify runs on Rolldown's threads: a build's modules are measured in parallel)
      n = (await utils.minify('m.js', js, { compress: true, mangle: true })).code.length
    } catch {
      n = code.length
    }
    cache.set(key, n)
    return n
  }
}

/**
 * The plugin that reads the graph when Rolldown's build phase ends and makes the plan, and the
 * code-splitting option that applies it. `state.plan` and `state.modules` are set for the caller.
 * @param {{ root: string, sizes?: Map<string, number>, small?: number, label?: (id: string) => string, under?: () => { under: Map<string, string[]>, always: string[] } | undefined, cache?: { key: (...p: any[]) => string, get: (k: string) => any, set: (k: string, v: any) => void }, codeKeyOf?: (id: string) => string | undefined }} o
 *   `cache`: the incremental cache (a graph seen before gets its plan back); `codeKeyOf`: what
 *   identifies a module's code, when the caller knows it (its size is then found without the code);
 *   `under`: the route tables' pages and layouts, each with the layouts it is never loaded without
 *   (`layoutsOver`), asked for when the graph is read
 */
export function chunking({ root, sizes = new Map(), small, label, cache, codeKeyOf, under }) {
  const pkgOf = packageOf(root)
  const size = sizer(sizes)
  /** @type {{ plan: import('./plan.js').Plan | null, modules: import('./plan.js').PlanModule[] }} */
  const state = { plan: null, modules: [] }
  const plugin = {
    name: 'qat:chunks',
    /** @this {any} */
    async buildEnd(/** @type {any} */ error) {
      if (error) return
      /** @type {import('./plan.js').PlanModule[]} */ const modules = []
      const infos = [...this.getModuleIds()].sort().map((id) => /** @type {[string, any]} */ ([id, this.getModuleInfo(id)])).filter(([id, info]) => info && !info.isExternal && !id.startsWith('\0'))
      const known = /** @type {any} */ (sizes)
      const measured = await Promise.all(
        infos.map(async ([id, info]) => {
          const key = codeKeyOf?.(id)
          const hit = key ? known.get('code:' + key) : undefined
          if (hit !== undefined) return hit
          const code = info.code
          if (code == null) return 0
          const n = await size(id, code)
          if (key) known.set('code:' + key, n)
          return n
        }),
      )
      for (const [i, [id, info]] of infos.entries()) {
        modules.push({
          id,
          size: measured[i],
          imports: info.importedIds.filter((/** @type {string} */ i) => !i.startsWith('\0')),
          dynamicImports: info.dynamicallyImportedIds.filter((/** @type {string} */ i) => !i.startsWith('\0')),
          entry: info.isEntry,
          pkg: vendorKey(pkgOf(id)),
          package: pkgOf(id),
        })
      }
      state.modules = modules
      // (the same graph as last time, its sizes within the plan's margin: the same plan, from the cache)
      // (the planner's version too: a changed planner makes its plans again)
      const over = under?.()
      const key = cache?.key('plan', PLAN_VERSION, small ?? null, modules.map((m) => ({ ...m, size: 0 })), over ? [[...over.under].sort(), over.always] : null)
      const stored = key ? cache?.get(key) : null
      const hit = stored ? reuse(stored, modules) : null
      const made = hit ? { ...hit, nameOf: (/** @type {string} */ id) => hit.units[hit.placement.get(id)?.unit]?.name ?? null } : plan(modules, { small, label, ...over })
      state.plan = made
      if (key && !hit) cache?.set(key, { units: made.units, placement: made.placement, sets: new Map(), sizes: modules.map((m) => m.size), margin: made.margin })
    },
  }
  const codeSplitting = {
    includeDependenciesRecursively: false,
    groups: [{ name: (/** @type {string} */ id) => state.plan?.nameOf(id) ?? null }],
  }
  return { state, plugin, codeSplitting }
}

/**
 * What each page and layout of the route tables is never loaded without: a page's layouts, a
 * layout's outer ones (plan.js's `under`; a file that two routes hold has what both chains share),
 * and the layouts every route is under (`always`).
 * @param {{ file: string, routes: { file?: string, layouts?: string[] }[] }[]} tables
 */
export function layoutsOver(tables) {
  /** @type {Map<string, string[]>} */ const under = new Map()
  /** @type {string[] | null} what every route of every table is under */ let always = null
  for (const t of tables)
    for (const r of t.routes) {
      const at = (/** @type {string} */ spec) => join(dirname(t.file), spec)
      const layouts = (r.layouts ?? []).map(at)
      always = always ? always.filter((l) => layouts.includes(l)) : layouts
      const chain = [...layouts, ...(r.file ? [at(r.file)] : [])]
      chain.forEach((f, i) => {
        const outer = chain.slice(0, i)
        const had = under.get(f)
        under.set(f, had ? had.filter((l) => outer.includes(l)) : outer)
      })
    }
  return { under, always: always ?? [] }
}

/**
 * A stored plan for these modules (the same graph), if their sizes moved by no more than its margin
 * in all: every decision of plan.js comes out the same, so it is that plan with the units' sizes
 * summed again. Null: plan again.
 * @param {any} stored
 * @param {import('./plan.js').PlanModule[]} modules
 */
function reuse(stored, modules) {
  if (!Array.isArray(stored.sizes) || stored.sizes.length !== modules.length || typeof stored.margin !== 'number') return null
  let moved = 0
  for (let i = 0; i < modules.length; i++) moved += Math.abs(modules[i].size - stored.sizes[i])
  if (moved > stored.margin) return null
  if (!moved) return stored
  const size = new Map(modules.map((m) => [m.id, m.size]))
  return { ...stored, units: stored.units.map((/** @type {any} */ u) => ({ ...u, size: u.modules.reduce((/** @type {number} */ n, /** @type {string} */ id) => n + (size.get(id) ?? 0), 0) })), margin: stored.margin - moved }
}

/**
 * Did Rolldown place every module as planned? Each unit is one chunk and each chunk one unit;
 * the result lists the exceptions (an empty list: the chunks are the plan).
 * @param {import('./plan.js').Plan} p
 * @param {{ fileName: string, moduleIds: string[] }[]} chunks
 */
export function verify(p, chunks) {
  /** @type {Map<number, Set<string>>} */ const where = new Map()
  /** @type {string[]} */ const problems = []
  for (const c of chunks) {
    const units = new Set()
    for (const id of c.moduleIds) {
      const at = p.placement.get(id)
      if (!at) continue
      units.add(at.unit)
      where.set(at.unit, (where.get(at.unit) ?? new Set()).add(c.fileName))
    }
    if (units.size > 1) problems.push(`${c.fileName} holds ${units.size} planned chunks: ${[...units].map((u) => p.units[u].name ?? p.units[u].root).join(', ')}`)
  }
  for (const [u, files] of where) if (files.size > 1) problems.push(`${p.units[u].name ?? p.units[u].root} is split over ${[...files].join(', ')}`)
  return problems
}
