// dist/report.json and the regression gate (additions §6.2.1): per route, its chunk set, sizes,
// runtime units, dependencies, i18n keys and env names; `--compare prev/report.json` (by default
// the last build's) prints what changed, and `--fail-on size|deps|budget` turns it into an exit code.
//
// report.json v1 ($schema https://qat.dev/schema/report/v1.json):
//   { $schema, version: 1, toolchain,
//     totals: { js, css, chunks, routes }                       (bytes: gzip)
//     chunks: [{ name, file, gzip, bytes, rule, modules }]       (name: the stable name, the import
//                                                                map's key; file: the hashed file)
//     routes: [{ path, chunks: [name], gzip, budget, over, units: [unit], dependencies: ["pkg@v"],
//                i18n: [key], env: [NAME] }]
//     modules: { "src/x.qx": { chunk, rule, into? } } }
// Nothing in it depends on the machine or the time: it is part of the deterministic output.
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { toURLPath } from '../paths.js'
import { moduleLabel, ownFile } from './graph.js'

/** @type {Map<string, string>} */ const stable = new Map()
/** a chunk's stable name (its import map key) from its file name: `tabs-Ab3dE9xY.js` → `tabs.js` */
export const stableName = (/** @type {string} */ file) => {
  let v = stable.get(file)
  if (v === undefined) stable.set(file, (v = file.replace(/-[\w-]{8}(\.js)$/, '$1')))
  return v
}

/** name@version of the package a module is in (the nearest package.json with a name), or null for the app */
function dependencyOf(/** @type {string} */ root) {
  /** @type {Map<string, string | null>} */ const byDir = new Map()
  const r = toURLPath(root)
  /** @type {(dir: string) => string | null} */
  const of = (dir) => {
    if (byDir.has(dir)) return /** @type {string | null} */ (byDir.get(dir))
    let v = null
    if (toURLPath(dir) === r || dirname(dir) === dir) v = null
    else if (existsSync(join(dir, 'package.json'))) {
      try {
        const p = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'))
        v = p.name ? `${p.name}@${p.version ?? '0.0.0'}` : of(dirname(dir))
      } catch {
        v = of(dirname(dir))
      }
    } else v = of(dirname(dir))
    byDir.set(dir, v)
    return v
  }
  return (/** @type {string} */ id) => {
    const file = id.split('?')[0]
    if (file.startsWith('\0') || ownFile(root, file) !== null) return null
    return of(dirname(file))
  }
}

/**
 * @param {{
 *   root: string,
 *   version: string,
 *   chunks: { fileName: string, moduleIds: string[], imports: string[], isEntry: boolean, facadeModuleId: string | null }[],
 *   gzipOf: (file: string) => number,
 *   bytesOf: (file: string) => number,
 *   css: { name: string, gzip: number }[],
 *   routes: { path: string, gzip: number, budget: number | null, files: string[] }[],
 *   plan: import('./plan.js').Plan | null,
 *   facts: Map<string, import('./incremental.js').Facts>,
 *   units: ((findings: any[]) => string[]) | null,
 *   known?: { get(k: string): any, set(k: string, v: any): any },
 *   unitsKey?: string,
 * }} o
 */
export function makeReport(o) {
  const rel = moduleLabel(o.root)
  const dep = dependencyOf(o.root)
  /** @type {any} */ const modules = {}
  if (o.plan)
    for (const c of o.chunks)
      for (const id of c.moduleIds) {
        const p = o.plan.placement.get(id)
        if (!p) continue
        modules[rel(id)] = { chunk: stableName(c.fileName), rule: p.rule, ...(p.into ? { into: rel(p.into) } : {}) }
      }
  const ruleOf = (/** @type {any} */ c) => {
    const u = o.plan && c.moduleIds.map((/** @type {string} */ id) => o.plan?.placement.get(id)).find(Boolean)
    return u && o.plan ? o.plan.units[u.unit].rule : c.isEntry ? 'entry' : c.facadeModuleId ? 'split' : null
  }
  const chunks = o.chunks
    .map((c) => ({ name: stableName(c.fileName), file: 'assets/' + c.fileName, gzip: o.gzipOf(c.fileName), bytes: o.bytesOf(c.fileName), rule: ruleOf(c), modules: c.moduleIds.filter((id) => !id.startsWith('\0')).length }))
    .sort((a, b) => (a.name < b.name ? -1 : 1))
  // (what each chunk holds, once: a route is the union of its chunks)
  // (each chunk's facts by an id, one per distinct value: a thousand routes have a few dozen
  // distinct combinations, each united once)
  /** @type {Map<string, number>} */ const ids = new Map()
  /** @type {{ units: string[], deps: string[], i18n: string[], env: string[] }[]} */ const values = []
  /** @type {Map<string, number>} chunk file → its facts' id */ const per = new Map()
  for (const c of o.chunks) {
    // (remembered by file name, which carries the chunk's content hash)
    const key = 'chunk-facts:' + c.fileName + ':' + (o.unitsKey ?? !!o.units)
    let v = o.known?.get(key)
    if (!v) {
      const facts = c.moduleIds.map((id) => o.facts.get(id)).filter(Boolean)
      v = {
        units: o.units ? o.units(facts.flatMap((f) => /** @type {any} */ (f).findings)) : [],
        deps: [...new Set(/** @type {string[]} */ (c.moduleIds.map(dep).filter(Boolean)))],
        i18n: [...new Set(facts.flatMap((f) => /** @type {any} */ (f).i18n))],
        env: [...new Set(facts.flatMap((f) => /** @type {any} */ (f).env))],
      }
      o.known?.set(key, v)
    }
    const text = JSON.stringify([v.units, v.deps, v.i18n, v.env])
    let id = ids.get(text)
    if (id === undefined) ids.set(text, (id = values.length)), values.push(v)
    per.set(c.fileName, id)
  }
  /** @type {Map<string, { units: string[], dependencies: string[], i18n: string[], env: string[] }>} */ const united = new Map()
  const facts = (/** @type {string[]} */ files) => {
    const of = [...new Set(files.map((f) => per.get(f) ?? -1))].sort((a, b) => a - b)
    const key = of.join(',')
    let v = united.get(key)
    if (!v) {
      const union = (/** @type {'units' | 'deps' | 'i18n' | 'env'} */ k) => {
        const out = new Set()
        for (const i of of) for (const x of values[i]?.[k] ?? []) out.add(x)
        return /** @type {string[]} */ ([...out].sort())
      }
      united.set(key, (v = { units: union('units'), dependencies: union('deps'), i18n: union('i18n'), env: union('env') }))
    }
    return v
  }
  const routes = o.routes.map((r) => {
    const f = facts(r.files)
    return {
      path: r.path,
      chunks: r.files.map(stableName).sort(),
      gzip: r.gzip,
      budget: r.budget,
      over: r.budget != null && r.gzip > r.budget,
      units: [...f.units],
      dependencies: [...f.dependencies],
      i18n: [...f.i18n],
      env: [...f.env],
    }
  })
  return {
    toolchain: o.version,
    totals: { js: chunks.reduce((n, c) => n + c.gzip, 0), css: o.css.reduce((n, c) => n + c.gzip, 0), chunks: chunks.length, routes: routes.length },
    chunks,
    routes,
    modules,
  }
}

// ---------------------------------------------------------------- the diff

/**
 * What changed between two reports.
 * @param {any} prev
 * @param {any} next
 * @param {{ unitCost?: (unit: string) => number | null }} [options] the gzip bytes a runtime unit adds
 */
export function diffReports(prev, next, { unitCost = () => null } = {}) {
  const before = new Map((prev?.routes ?? []).map((/** @type {any} */ r) => [r.path, r]))
  const after = new Map((next?.routes ?? []).map((/** @type {any} */ r) => [r.path, r]))
  /** @type {{ path: string, before: number | null, after: number | null, delta: number }[]} */ const sizes = []
  /** @type {Map<string, string[]>} dependency → routes it enters */ const deps = new Map()
  /** @type {Map<string, string[]>} unit → routes it enters */ const units = new Map()
  /** @type {Map<string, string[]>} unit → routes it leaves */ const unitsGone = new Map()
  /** @type {{ path: string, gzip: number, budget: number, was: boolean }[]} */ const budgets = []
  /** @type {{ path: string, keys: string[] }[]} */ const i18n = []
  const add = (/** @type {Map<string, string[]>} */ m, /** @type {string} */ k, /** @type {string} */ path) => m.set(k, [...(m.get(k) ?? []), path])
  for (const [path, r] of after) {
    const p = before.get(path)
    if (!p || p.gzip !== r.gzip) sizes.push({ path, before: p?.gzip ?? null, after: r.gzip, delta: r.gzip - (p?.gzip ?? 0) })
    if (!p) continue
    for (const d of r.dependencies ?? []) if (!(p.dependencies ?? []).includes(d)) add(deps, d, path)
    for (const u of r.units ?? []) if (!(p.units ?? []).includes(u)) add(units, u, path)
    for (const u of p.units ?? []) if (!(r.units ?? []).includes(u)) add(unitsGone, u, path)
    if (r.over && !p.over) budgets.push({ path, gzip: r.gzip, budget: r.budget, was: false })
    const lost = (p.i18n ?? []).filter((/** @type {string} */ k) => !(r.i18n ?? []).includes(k))
    if (lost.length) i18n.push({ path, keys: lost })
  }
  for (const [path, p] of before) if (!after.has(path)) sizes.push({ path, before: p.gzip, after: null, delta: -p.gzip })
  sizes.sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta) || (a.path < b.path ? -1 : 1))
  const over = [...after.values()].filter((r) => r.over).map((r) => ({ path: r.path, gzip: r.gzip, budget: r.budget, was: !!before.get(r.path)?.over }))
  return {
    totals: { before: prev?.totals ?? null, after: next?.totals ?? null, js: (next?.totals?.js ?? 0) - (prev?.totals?.js ?? 0) },
    sizes,
    dependencies: [...deps].map(([dependency, routes]) => ({ dependency, routes })),
    units: [...units].map(([unit, routes]) => ({ unit, routes, bytes: unitCost(unit) })),
    unitsRemoved: [...unitsGone].map(([unit, routes]) => ({ unit, routes })),
    budgets: { crossed: budgets, over },
    i18n,
    changed: sizes.length > 0 || deps.size > 0 || units.size > 0 || unitsGone.size > 0 || budgets.length > 0 || i18n.length > 0,
  }
}

/** which `--fail-on` conditions a diff meets: 'size' (a route grew), 'deps' (a new dependency), 'budget' (a route over its budget) */
export function failures(/** @type {ReturnType<typeof diffReports>} */ d, /** @type {string[]} */ on) {
  const out = []
  if (on.includes('size') && d.sizes.some((s) => s.delta > 0)) out.push(`size: ${d.sizes.filter((s) => s.delta > 0).length} route(s) grew`)
  if (on.includes('deps') && d.dependencies.length) out.push(`deps: ${d.dependencies.map((x) => x.dependency).join(', ')} new`)
  if (on.includes('budget') && d.budgets.over.length) out.push(`budget: ${d.budgets.over.map((x) => x.path).join(', ')} over budget`)
  return out
}

const kB = (/** @type {number} */ n) => (Math.abs(n) >= 1000 ? (n / 1000).toFixed(2) + ' kB' : n + ' B')
const signed = (/** @type {number} */ n) => (n > 0 ? '+' : n < 0 ? '−' : '±') + kB(Math.abs(n))
const few = (/** @type {string[]} */ a, n = 4) => a.slice(0, n).join(', ') + (a.length > n ? ` (+${a.length - n} more)` : '')

/**
 * The diff as text (the terminal) or Markdown (a PR comment).
 * @param {ReturnType<typeof diffReports>} d
 * @param {{ markdown?: boolean, top?: number }} [options]
 */
export function formatDiff(d, { markdown = false, top = 15 } = {}) {
  const L = []
  const h = (/** @type {string} */ t) => L.push(markdown ? `#### ${t}` : t)
  const item = (/** @type {string} */ t) => L.push(markdown ? `- ${t}` : `  ${t}`)
  const code = (/** @type {string} */ t) => (markdown ? '`' + t + '`' : t)
  if (markdown) L.push('### qatjs compress: what this change does to the build', '')
  if (!d.changed && !d.totals.js) return markdown ? L.concat('No change in any route.').join('\n') : 'report: no change from the last build'
  L.push(`${markdown ? '**JavaScript in total:** ' : 'report: JavaScript in total '}${signed(d.totals.js)} gzip (${kB(d.totals.after?.js ?? 0)})`)
  if (d.sizes.length) {
    h(`routes whose JavaScript changed (${d.sizes.length})`)
    if (markdown) L.push('', '| route | before | after | change |', '|---|---:|---:|---:|')
    for (const s of d.sizes.slice(0, top))
      markdown ? L.push(`| ${code(s.path)} | ${s.before == null ? '—' : kB(s.before)} | ${s.after == null ? 'removed' : kB(s.after)} | ${signed(s.delta)} |`) : item(`${s.path.padEnd(28)} ${s.before == null ? 'new'.padStart(9) : kB(s.before).padStart(9)} → ${s.after == null ? 'removed' : kB(s.after).padStart(9)}  ${signed(s.delta)}`)
    if (d.sizes.length > top) item(`… ${d.sizes.length - top} more`)
    if (markdown) L.push('')
  }
  for (const u of d.units) item(`this change brings ${code(u.unit)} into ${u.routes.length} route${u.routes.length > 1 ? 's' : ''}${u.bytes ? `, +${kB(u.bytes)} each` : ''}: ${few(u.routes)}`)
  for (const u of d.unitsRemoved) item(`${code(u.unit)} leaves ${u.routes.length} route${u.routes.length > 1 ? 's' : ''}: ${few(u.routes)}`)
  for (const x of d.dependencies) item(`new dependency ${code(x.dependency)} in ${x.routes.length} route${x.routes.length > 1 ? 's' : ''}: ${few(x.routes)}`)
  for (const b of d.budgets.crossed) item(`budget crossed: ${code(b.path)} is ${kB(b.gzip)}, its budget ${kB(b.budget)}`)
  for (const i of d.i18n) item(`i18n keys lost on ${code(i.path)}: ${few(i.keys.map(code), 8)}`)
  return L.join('\n')
}

/** --analyze: every route's exact set, then each chunk with the rule that placed each module */
export function analyzeRoutes(/** @type {any} */ report) {
  const kB = (/** @type {number} */ n) => (n / 1000).toFixed(2) + ' kB'
  const L = ['', 'route sets (each route loads exactly these chunks)', 'route                          gzip       chunks']
  for (const r of report.routes) L.push(`${r.path.padEnd(30)} ${kB(r.gzip).padStart(9)}  ${r.chunks.length}: ${r.chunks.map((/** @type {string} */ c) => c.replace(/\.js$/, '')).join(', ')}`)
  /** @type {Map<string, [string, any][]>} */ const byChunk = new Map()
  for (const [m, p] of Object.entries(report.modules ?? {})) byChunk.set(p.chunk, [...(byChunk.get(p.chunk) ?? []), [m, p]])
  L.push('', 'chunks, and the rule that placed each module (entry · split · own · merged · route-set · package)')
  for (const c of report.chunks) {
    const mods = byChunk.get(c.name) ?? []
    L.push(`${c.name.replace(/\.js$/, '').padEnd(30)} ${kB(c.gzip).padStart(9)}  ${c.rule ?? ''}`)
    const pkgs = mods.filter(([, p]) => p.rule === 'package')
    for (const [m, p] of mods.filter(([, p]) => p.rule !== 'package')) L.push(`    ${p.rule.padEnd(9)} ${m}${p.into ? `  → into ${p.into}` : ''}`)
    if (pkgs.length) L.push(`    package   ${pkgs.length} module${pkgs.length > 1 ? 's' : ''} of ${[...new Set(pkgs.map(([m]) => (/node_modules\/((?:@[^/]+\/)?[^/]+)/.exec(m)?.[1] ?? m.split('/').slice(0, -2).join('/'))))].join(', ')}`)
  }
  // (10b B4, B5: what the build decided from the graph, the plan and a profile, and why)
  if (report.decisions?.length) {
    L.push('', 'decisions (applied or proposed · by · kind · what — why)')
    for (const d of report.decisions) L.push(`${d.applied ? 'applied ' : 'proposed'} ${d.by.padEnd(7)} ${d.kind.padEnd(12)} ${d.target} — ${d.reason}`)
  }
  return L.join('\n')
}
