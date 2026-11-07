// The public surface (11b B1, D299): every name each entry point of every published package exports
// (`qat`, `@qatjs/core/deep`, `@qatjs/load/pages`, …), and every name each qat/ui file `qatjs add` copies
// exports (`@qatjs/ui:date/date.qx`). surface.json keeps it; a change that removes a name needs a
// ledger entry that lists it in `exports` (its codemod, or how to adapt), and the file is written
// again (`node scripts/upgrade/surface.mjs --update`). CI runs the check (test/surface.test.ts).
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { parseSync } from 'oxc-parser'
import { exportsOf } from './index.js'

const EXT = ['', '.ts', '.tsx', '.js', '.mjs', '/index.ts', '/index.js']

/** the names a module exports, `export *` followed inside the package (a package's star: `*:<name>`) */
function namesOf(/** @type {string} */ file, /** @type {Set<string>} */ seen = new Set()) {
  /** @type {Set<string>} */ const names = new Set()
  if (seen.has(file)) return names
  seen.add(file)
  const text = readFileSync(file, 'utf8')
  if (file.endsWith('.qx')) return exportsOf(text)
  const { module } = parseSync(file, text)
  for (const e of module.staticExports)
    for (const x of e.entries) {
      if (x.exportName.kind === 'Name') names.add(/** @type {string} */ (x.exportName.name))
      else if (x.exportName.kind === 'Default') names.add('default')
      else if (x.importName.kind === 'AllButDefault' && x.moduleRequest) {
        const spec = x.moduleRequest.value
        const next = spec.startsWith('.') ? EXT.map((e) => resolve(dirname(file), spec.replace(/\.js$/, '')) + e).find((f) => existsSync(f) && !f.endsWith('/')) : null
        if (next) for (const n of namesOf(next, seen)) names.add(n)
        else names.add(`*:${spec}`)
      }
    }
  return names
}

/** an export's source file: `./dist/x.js` built from `src/x.ts` (scripts/build.js), else the path itself */
const sourceOf = (/** @type {string} */ dir, /** @type {string} */ path) => {
  if (!path.startsWith('./dist/')) return join(dir, path)
  const base = join(dir, 'src', path.slice('./dist/'.length).replace(/\.js$/, ''))
  return ['.ts', '.js', '.tsx'].map((e) => base + e).find((f) => existsSync(f)) ?? null
}

/** every published package's entry points at `root`: entry → its source file */
export function entryFiles(/** @type {string} */ root) {
  /** @type {Record<string, string>} */ const out = {}
  const packages = join(root, 'packages')
  for (const name of readdirSync(packages).sort()) {
    const file = join(packages, name, 'package.json')
    if (!existsSync(file)) continue
    const pkg = JSON.parse(readFileSync(file, 'utf8'))
    if (pkg.private || !pkg.exports) continue
    const exp = typeof pkg.exports === 'string' ? { '.': pkg.exports } : pkg.exports
    for (const [key, v] of Object.entries(exp)) {
      const path = typeof v === 'string' ? v : (v.default ?? v.import)
      if (typeof path !== 'string' || !/\.(m?js|tsx?|qx)$/.test(path) || key.includes('*')) continue
      const src = sourceOf(join(packages, name), path)
      if (src) out[key === '.' ? pkg.name : pkg.name + key.slice(1)] = src
    }
  }
  return out
}

/** the surface of the repository at `root`: entry → sorted names */
export function surface(/** @type {string} */ root) {
  /** @type {Record<string, string[]>} */ const out = {}
  for (const [entry, src] of Object.entries(entryFiles(root))) out[entry] = [...namesOf(src)].sort()
  const packages = join(root, 'packages')
  // qat/ui's copied files: each one's own exports (an app imports them by path)
  const components = join(packages, 'ui/components')
  for (const folder of readdirSync(components, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort())
    for (const f of readdirSync(join(components, folder)).filter((f) => /\.(qx|tsx|ts)$/.test(f)).sort()) out[`@qatjs/ui:${folder}/${f}`] = [...exportsOf(readFileSync(join(components, folder, f), 'utf8'))].sort()
  return Object.fromEntries(Object.keys(out).sort().map((k) => [k, out[k]]))
}

/**
 * `now` against `before`: the names that went (each `entry#name`, and the entries that went whole)
 * and those that came
 * @param {Record<string, string[]>} before @param {Record<string, string[]>} now
 */
export function changes(before, now) {
  /** @type {string[]} */ const removed = []
  /** @type {string[]} */ const added = []
  for (const [entry, names] of Object.entries(before)) {
    const has = new Set(now[entry] ?? [])
    for (const n of names) if (!has.has(n)) removed.push(`${entry}#${n}`)
  }
  for (const [entry, names] of Object.entries(now)) {
    const had = new Set(before[entry] ?? [])
    for (const n of names) if (!had.has(n)) added.push(`${entry}#${n}`)
  }
  return { removed, added }
}

/** the names that went without a ledger entry listing them */
export function unledgered(/** @type {string[]} */ removed, /** @type {{ entries: { exports?: string[] }[] }} */ ledger) {
  const listed = new Set(ledger.entries.flatMap((e) => e.exports ?? []))
  // (an entry written before the @qatjs scope lists the names as they were: qat#x, @qat/x#y, 14 D)
  const formerly = (/** @type {string} */ id) => id.replace(/^@qatjs\/core(?=[/#])/, 'qat').replace(/^@qatjs\//, '@qat/')
  return removed.filter((r) => !listed.has(r) && !listed.has(formerly(r)))
}
