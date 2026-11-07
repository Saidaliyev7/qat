// `pnpm size`'s measurement (D324): size-limit on package.json's "size-limit" checks, as its CLI
// runs them, with one step more — what a check ignores (its externals: the core, a sibling package)
// is imported by a fixed short id in the measured bundle, `qa`, `qb`, … in the order the bundle
// first imports them. A package's number is then its own code: never the length of a package's
// name, which survives in size-limit's output (an external import keeps its specifier) and in no
// built app (the bundler resolves it). So a rename moves no budget, and no budget hides a byte.
//
//   node scripts/size/size.mjs [--json]      (pnpm size; frozen.mjs reads measure())
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'

const dir = dirname(createRequire(import.meta.url).resolve('size-limit/package.json'))
const mod = async (/** @type {string} */ f) => (await import(pathToFileURL(join(dir, f)).href)).default

/** an esbuild plugin: each import of one of `ignored` (the specifier, or a path under it) external as a fixed id */
export function shortExternals(/** @type {string[]} */ ignored) {
  /** @type {Map<string, string>} */ const ids = new Map()
  const hit = (/** @type {string} */ p) => ignored.some((i) => p === i || p.startsWith(i.endsWith('/') ? i : i + '/'))
  return {
    name: 'qat-size-short-externals',
    setup(/** @type {any} */ b) {
      b.onResolve({ filter: /^[^./]/ }, (/** @type {any} */ a) => {
        if (!hit(a.path)) return undefined
        // (`q` and a letter: with a letter alone, gzip weighs @qatjs/load 1 B more than the
        // package names did, on the tree before the rename as on this one; `qa`, `qb`, … weigh no
        // frozen package more than its baseline — a fixed id either way, no package's name)
        if (!ids.has(a.path)) ids.set(a.path, 'q' + String.fromCharCode(97 + (ids.size % 26)) + (ids.size >= 26 ? Math.floor(ids.size / 26) : ''))
        return { path: ids.get(a.path), external: true }
      })
    },
  }
}

/**
 * The checks measured: [{ name, size, sizeLimit, passed }]
 * @param {{ argv?: string[], cwd?: string }} [o]
 */
export async function measure(o = {}) {
  const readPkgUp = await mod('read-pkg-up.js')
  const loadPlugins = await mod('load-plugins.js')
  const parseArgs = await mod('parse-args.js')
  const getConfig = await mod('get-config.js')
  const calc = await mod('calc.js')
  const proc = { ...process, argv: o.argv ?? ['node', 'size-limit', '--json'], cwd: () => o.cwd ?? process.cwd() }
  const pkg = await readPkgUp(proc.cwd())
  const plugins = await loadPlugins(pkg)
  const config = await getConfig(plugins, proc, parseArgs(plugins, proc.argv), pkg)
  for (const check of config.checks) {
    // (a package's name: what the plugin rewrites; a relative or wildcard pattern — `./words-*` —
    // stays an esbuild external as size-limit writes it)
    const ignored = (check.ignore ?? []).filter((/** @type {string} */ i) => /^[^./]/.test(i) && !i.includes('*'))
    if (!ignored.length) continue
    const before = check.modifyEsbuildConfig
    check.modifyEsbuildConfig = (/** @type {any} */ c) => {
      const next = before ? before(c) : c
      // (the ignored ones resolved by the plugin, as externals by a fixed id; the rest as they were)
      return { ...next, external: (next.external ?? []).filter((/** @type {string} */ e) => !ignored.includes(e)), plugins: [shortExternals(ignored), ...(next.plugins ?? [])] }
    }
  }
  await calc(plugins, config, null)
  return { plugins, config }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const json = process.argv.includes('--json')
  const createReporter = await mod('create-reporter.js')
  const reporter = createReporter(process, json, false)
  try {
    const { plugins, config } = await measure({ argv: process.argv })
    reporter.results(plugins, config)
    if (config.failed || config.missed) process.exit(1)
  } catch (e) {
    reporter.error(e)
    process.exit(1)
  }
}
