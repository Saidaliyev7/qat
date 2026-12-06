// qat/test's Vitest plugin (9c B2): what `qatjs test` runs an app's tests with — no config file.
// `.qx`, `.tsx` and `.jsx` compiled for a test (recording: graph ids; effects counted; invariant()
// rules kept), routes.js through compileRoutes, `qat/test` and `qat/test/explore` resolved to this
// package, happy-dom as the environment.
//
//   // (qatjs test does this; a project with its own vitest.config.ts may add it itself)
//   import { qat } from '@qatjs/test/vitest'
//   export default { plugins: [qat()] }
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { compileRoutes } from '@qatjs/compiler'
import { compileForTest } from './transform.js'

const self = fileURLToPath(new URL('./index.js', import.meta.url))
const explorer = fileURLToPath(new URL('./explore.js', import.meta.url))
const counter = fileURLToPath(new URL('./counter.js', import.meta.url))
const setup = fileURLToPath(new URL('./setup.js', import.meta.url))
// (the recording hooks a component compiled for a test calls: this package's @qatjs/devtools, the one qat/test reads)
const own = createRequire(import.meta.url)
const devtools = { hot: own.resolve('@qatjs/devtools/hot'), index: own.resolve('@qatjs/devtools') }

/** the app's locales/ compiled (as qatjs dev serves them), through the app's own @qatjs/toolchain; null without */
async function catalogs(/** @type {string} */ root) {
  if (!existsSync(join(root, 'locales'))) return null
  try {
    const req = createRequire(join(root, 'package.json'))
    const [{ readLocales }, { compileDictionary }] = await Promise.all([import(pathToFileURL(req.resolve('@qatjs/toolchain/src/bundle/locale.js')).href), import(pathToFileURL(req.resolve('@qatjs/toolchain/src/icu.js')).href)]) // (a file URL: a Windows path is not one, and the catalogs were silently none, 14 D)
    return Object.fromEntries(Object.entries(readLocales(root) ?? {}).map(([l, d]) => [l, compileDictionary(/** @type {any} */ (d)).messages]))
  } catch {
    return null
  }
}

// (this package and its @qatjs/devtools go through Vite, not Node's own import: what they import
// of @qatjs/* is then resolved by the plugin below, as the app resolves it)
const OWN = /[\\/]@qatjs[\\/](test|devtools)[\\/]/

/**
 * One copy of each @qatjs/* package in a run, the app's (as a build resolves them, D373): an alias
 * for every export of every @qatjs/* package the app at `root` resolves, to the file it resolves —
 * whoever imports it. @qatjs/test hoisted above an app that has its own @qatjs/core rendered with
 * one core a component written with the other: the component's `unmount` and `inject` found no
 * owner. (Aliases, not a `resolveId`: Vitest's runner resolves a bare import without asking a plugin.)
 * @param {string} root
 * @returns {{ find: RegExp, replacement: string }[]}
 */
function same(root) {
  const req = createRequire(join(root, 'package.json'))
  /** @type {Map<string, string>} */ const out = new Map()
  for (let dir = root; ; dir = dirname(dir)) {
    const scope = join(dir, 'node_modules/@qatjs')
    for (const e of existsSync(scope) ? readdirSync(scope) : []) {
      // (this package is `qat/test` above, and what a test imports by name: the app's, as it is)
      if (e.startsWith('.') || e === 'test') continue
      try {
        const pkg = JSON.parse(readFileSync(join(scope, e, 'package.json'), 'utf8'))
        const subs = typeof pkg.exports === 'object' && pkg.exports ? Object.keys(pkg.exports).filter((k) => k.startsWith('.') && !k.includes('*')) : ['.']
        for (const k of subs) {
          const spec = '@qatjs/' + e + k.slice(1)
          try {
            if (!out.has(spec)) out.set(spec, req.resolve(spec))
          } catch {
            // (an export Node does not resolve — types only, a stylesheet: left as it is)
          }
        }
      } catch {
        // (no package.json: not a package)
      }
    }
    if (dirname(dir) === dir) break
  }
  return [...out].filter(([, file]) => /\.[cm]?js$/.test(file)).map(([spec, file]) => ({ find: new RegExp('^' + spec.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '$'), replacement: file }))
}

/** @returns {any} a Vite/Vitest plugin */
export function qat() {
  let root = process.cwd()
  return {
    name: 'qat-test',
    enforce: 'pre',
    // (the catalogs reach the setup file through Vitest's provide: a define does not reach it)
    config: async (/** @type {any} */ c) => ({ test: { environment: 'happy-dom', setupFiles: [setup], provide: { qatCatalogs: await catalogs(c.root ?? process.cwd()) }, server: { deps: { inline: [OWN] } } }, resolve: { alias: [{ find: /^qat\/test$/, replacement: self }, { find: /^qat\/test\/explore$/, replacement: explorer }, { find: /^@qatjs\/test\/counter$/, replacement: counter }, { find: /^@qatjs\/devtools\/hot$/, replacement: devtools.hot }, { find: /^@qatjs\/devtools$/, replacement: devtools.index }, ...same(c.root ?? process.cwd())] } }),
    configResolved(/** @type {any} */ c) {
      root = c.root
    },
    transform(/** @type {string} */ code, /** @type {string} */ id) {
      const file = id.split('?')[0]
      if (file.includes('/node_modules/')) return null
      if (/\.(qx|tsx|jsx)$/.test(file)) return compileForTest(code, file, relative(root, file))
      if (/(^|[\\/])routes\.[jt]s$/.test(file)) {
        const r = compileRoutes(code, { filename: file, record: relative(root, file) })
        return { code: r.code, map: r.map ?? null }
      }
      return null
    },
  }
}
