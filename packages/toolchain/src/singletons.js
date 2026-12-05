// One copy of each @qatjs/* package in an app (D373). A package of Qat holds state in its module —
// the core its reactive graph and its renderer, the router its current route, a load its cache —
// so two copies in one build are two of each: the server set the string renderer on one core and
// the pages rendered with the other ("document is not defined"), a signal of one is not tracked
// by an effect of the other.
//
// - `resolveQat`: how a build resolves a `@qatjs/*` import — as the app resolves it, whoever
//   imports it (a package of the toolchain's own install, a library hoisted above the app).
// - `duplicatePackages`: what a build still holds twice (QX-COMPRESS-DUPLICATE, `qatjs compress`).
// - `checkInstall`: what is installed twice where the app and the toolchain find it
//   (QX-INSTALL-DUPLICATE, `qatjs check`).
import { existsSync, readFileSync, readdirSync, realpathSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, isAbsolute, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { packageDir } from './modules.js'

const QAT = /^@qatjs\//
const here = dirname(fileURLToPath(import.meta.url))
const posix = (/** @type {string} */ p) => p.replaceAll('\\', '/')

/**
 * The file `spec` (`@qatjs/server/resume`) names as the app at `root` resolves it; null when the
 * app has no such package (the caller then takes the toolchain's own).
 * @param {string} root
 * @param {string} spec
 * @returns {string | null}
 */
export function fromApp(root, spec) {
  try {
    return createRequire(join(root, 'package.json')).resolve(spec)
  } catch {
    return null
  }
}

/**
 * A Rolldown `resolveId` body for `@qatjs/*` imports: the app's copy, for every importer. Null:
 * the app resolves none (the import then resolves from where it is written, as before).
 * @param {any} ctx the plugin context (`this`)
 * @param {string} id
 * @param {string | undefined} importer
 * @param {string} root
 */
export async function resolveQat(ctx, id, importer, root) {
  if (!QAT.test(id) || !importer) return null
  const from = join(root, 'package.json')
  if (importer === from) return null
  return (await ctx.resolve(id, from, { skipSelf: true })) ?? null
}

/** @type {Map<string, { name: string, version: string, dir: string } | null>} */
const owners = new Map()
/** the package a file belongs to: the nearest package.json with a name, above it */
function packageOf(/** @type {string} */ file) {
  /** @type {string[]} */ const walked = []
  let found = null
  for (let dir = dirname(file); ; dir = dirname(dir)) {
    if (owners.has(dir)) {
      found = owners.get(dir) ?? null
      break
    }
    walked.push(dir)
    const p = join(dir, 'package.json')
    if (existsSync(p)) {
      try {
        const pkg = JSON.parse(readFileSync(p, 'utf8'))
        // (a package.json without a name — `{ "type": "module" }` in a dist folder — is not a package)
        if (pkg.name) {
          found = { name: String(pkg.name), version: String(pkg.version ?? ''), dir: realpathSync(dir) }
          break
        }
      } catch {}
    }
    if (dirname(dir) === dir) break
  }
  for (const d of walked) owners.set(d, found)
  return found
}

/**
 * The @qatjs/* packages a build's modules come from more than one directory of.
 * @param {string[]} ids module ids of one build (its chunks' `moduleIds`)
 * @returns {{ name: string, dirs: string[], versions: string[] }[]}
 */
export function duplicatePackages(ids) {
  /** @type {Map<string, Map<string, string>>} */ const seen = new Map()
  for (const raw of ids) {
    const id = raw.split('?')[0]
    if (!isAbsolute(id)) continue
    const p = packageOf(id)
    if (!p || !QAT.test(p.name)) continue
    seen.set(p.name, (seen.get(p.name) ?? new Map()).set(p.dir, p.version))
  }
  return [...seen]
    .filter(([, dirs]) => dirs.size > 1)
    .map(([name, dirs]) => ({ name, dirs: [...dirs.keys()], versions: [...dirs.values()] }))
    .sort((a, b) => (a.name < b.name ? -1 : 1))
}

const copies = (/** @type {string} */ root, /** @type {{ dirs: string[], versions: string[] }} */ d) => d.dirs.map((dir, i) => `${posix(relative(root, dir)) || '.'} (${d.versions[i] || 'no version'})`).join(' and ')
const WHY = 'two copies share no state (signals, the renderer, the router’s route)'

/**
 * QX-COMPRESS-DUPLICATE, one line a package, for the modules of one build (`what`: the browser's
 * or the server's).
 * @param {string[]} ids
 * @param {string} root
 * @param {string} [what]
 * @returns {string[]}
 */
export function duplicateErrors(ids, root, what = 'build') {
  return duplicatePackages(ids).map((d) => `package.json QX-COMPRESS-DUPLICATE ${d.name} is in this ${what} ${d.dirs.length === 2 ? 'twice' : d.dirs.length + ' times'}: ${copies(root, d)} — ${WHY}; install one copy, in a node_modules every importer of it resolves`)
}

/**
 * `qatjs check`: a @qatjs/* package installed more than once where the app at `root` and the
 * toolchain find it — in a node_modules above the app (its own, its workspace's) and in what the
 * toolchain itself resolves. A build takes the app's copy for every import; the others are what an
 * import outside a build (a script, a test, a tool) gets. An error a package when their versions
 * differ: the toolchain's @qatjs/server then renders with a core it was not released with. The
 * same version: one note (`info`) for the whole install.
 * @param {string} root
 * @returns {{ file: string, line: number, col: number, endLine: number, endCol: number, start: number, end: number, code: string, severity: 'error' | 'info', message: string }[]}
 */
export function checkInstall(root) {
  /** @type {Map<string, Map<string, string>>} name → directory → version, the nearest to the app first */
  const found = new Map()
  const add = (/** @type {string} */ name, /** @type {string} */ link) => {
    try {
      const dir = realpathSync(link)
      const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'))
      if (!found.get(name)?.has(dir)) found.set(name, (found.get(name) ?? new Map()).set(dir, String(pkg.version ?? '')))
    } catch {}
  }
  for (let dir = root; ; dir = dirname(dir)) {
    const scope = join(dir, 'node_modules/@qatjs')
    if (existsSync(scope)) for (const e of readdirSync(scope)) if (!e.startsWith('.')) add('@qatjs/' + e, join(scope, e))
    if (dirname(dir) === dir) break
  }
  // (and the toolchain's own copy of each the app has: what @qatjs/server, the toolchain's, was installed with)
  for (const name of [...found.keys()]) {
    const dir = packageDir(name, here)
    if (dir) add(name, dir)
  }
  const twice = [...found].filter(([, dirs]) => dirs.size > 1).sort(([a], [b]) => (a < b ? -1 : 1))
  const at = { file: 'package.json', line: 1, col: 1, endLine: 1, endCol: 1, start: 0, end: 0, code: 'QX-INSTALL-DUPLICATE' }
  const skewed = twice.filter(([, dirs]) => new Set(dirs.values()).size > 1)
  const same = twice.filter(([, dirs]) => new Set(dirs.values()).size === 1)
  const KEEP = 'Keep one: depend on it in one place of the workspace (one install, one lockfile)'
  /** @type {ReturnType<typeof checkInstall>} */
  const out = skewed.map(([name, dirs]) => {
    const d = { dirs: [...dirs.keys()], versions: [...dirs.values()] }
    return { ...at, severity: /** @type {const} */ ('error'), message: `${name} is installed ${d.dirs.length === 2 ? 'twice' : d.dirs.length + ' times'}, at different versions: ${copies(root, d)} — ${WHY}, and the toolchain’s packages run with a copy they were not released with. ${KEEP}` }
  })
  // (the same version twice: a build takes the app's copy for every import, so it is one note for
  // the whole install — a line a package was seven warnings for one fact)
  if (same.length) {
    const places = [...new Set(same.flatMap(([name, dirs]) => [...dirs.keys()].map((dir) => posix(relative(root, dir.slice(0, dir.length - name.length - 1))) || '.')))]
    out.push({ ...at, severity: 'info', message: `${same.length === 1 ? same[0][0] + ' is' : same.length + ' @qatjs/* packages are'} installed more than once, at the same version${same.length === 1 ? '' : ` (${same.map(([n]) => n).join(', ')})`}: in ${places.join(' and ')}. A build takes the app’s copy for every import, so the app is right; a script or a test outside a build may get another copy. One install for the workspace (one lockfile) removes it` })
  }
  return out
}
