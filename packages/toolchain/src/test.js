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
  try {
    vitest = await load('vitest/node')
    plugin = await load('@qatjs/test/vitest')
  } catch {
    log(`qatjs test: Vitest and @qatjs/test are not installed in ${root} (npm i -D vitest happy-dom @qatjs/test)`)
    return 1
  }
  // (a project's own vitest.config.* is its choice: qatjs test then only adds the plugin)
  const own = ['ts', 'js', 'mts', 'mjs'].some((x) => existsSync(join(root, `vitest.config.${x}`)))
  const ctx = await vitest.startVitest('test', [], { root, watch: !!o.watch, run: !o.watch, ...(o.update ? { update: true } : {}), ...(own ? {} : { config: false }) }, { root, plugins: [plugin.qat()] }) // (root here too: the plugin reads the app's locales/ from it)
  if (!o.watch) await ctx?.close()
  return process.exitCode ? Number(process.exitCode) : 0
}
