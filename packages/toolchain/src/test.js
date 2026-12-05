// `qatjs test` (main spec §9; 9c B2): the app's tests in Vitest, with no config file — @qatjs/test's
// plugin compiles `.qx`/`.tsx` for a test (graph ids, effects counted), resolves `qat/test`, and
// runs in happy-dom. Vitest and @qatjs/test are the app's own dev dependencies.
//
//   qatjs test [dir] [--watch] [--update]   (--update: golden snapshots accept what they render now)
import { existsSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

/**
 * @param {string} dir the app
 * @param {{ watch?: boolean, update?: boolean, log?: (s: string) => void }} [o]
 * @returns {Promise<number>} the exit code
 */
export async function runTests(dir, o = {}) {
  const root = resolve(dir)
  const log = o.log ?? console.error
  const req = createRequire(join(root, 'package.json'))
  /** @param {string} spec */
  const load = async (spec) => import(pathToFileURL(req.resolve(spec)).href)
  /** @type {any} */ let vitest
  /** @type {any} */ let plugin
  // (which of the two is not installed, said by name; one that is installed and does not load —
  // Vitest without its peer `vite` — says what it could not find, not that it is missing)
  const missing = ['vitest', '@qatjs/test'].filter((name) => {
    try {
      return !req.resolve(name + '/package.json')
    } catch (e) {
      return /** @type {any} */ (e)?.code === 'MODULE_NOT_FOUND'
    }
  })
  if (missing.length) {
    log(`qatjs test: ${missing.join(' and ')} ${missing.length > 1 ? 'are' : 'is'} not installed in ${root} (npm i -D vitest happy-dom @qatjs/test)`)
    return 1
  }
  try {
    vitest = await load('vitest/node')
    plugin = await load('@qatjs/test/vitest')
  } catch (e) {
    const err = /** @type {any} */ (e)
    const what = /Cannot find (?:package|module) '([^']+)'/.exec(String(err?.message))?.[1]
    const pkg = what && !what.startsWith('.') && !what.startsWith('/') ? what.split('/').slice(0, what.startsWith('@') ? 2 : 1).join('/') : null
    log(pkg ? `qatjs test: Vitest is installed in ${root} but could not load: it needs \`${pkg}\`, which is not installed (npm i -D ${pkg})` : `qatjs test: Vitest is installed in ${root} but could not load: ${String(err?.message ?? err).split('\n')[0]}`)
    return 1
  }
  // (a project's own vitest.config.* is its choice: qatjs test then only adds the plugin)
  const own = ['ts', 'js', 'mts', 'mjs'].some((x) => existsSync(join(root, `vitest.config.${x}`)))
  // (without one, e2e/ is Playwright's — its specs are not Vitest tests — beside Vitest's own excludes)
  const exclude = ['**/node_modules/**', '**/.git/**', 'e2e/**']
  const ctx = await vitest.startVitest('test', [], { root, watch: !!o.watch, run: !o.watch, ...(o.update ? { update: true } : {}), ...(own ? {} : { config: false, exclude }) }, { root, plugins: [plugin.qat()] }) // (root here too: the plugin reads the app's locales/ from it)
  if (!o.watch) await ctx?.close()
  return process.exitCode ? Number(process.exitCode) : 0
}
