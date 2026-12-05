// `qatjs compress` and a dependency written for Node (14 D, HospitalRun): PouchDB imports `events`,
// `stream`, `util` and reads `process.nextTick`, which webpack 4 filled in. A bare import nothing
// resolves is an error (Rolldown left it in the output, and the built app failed in the browser);
// a built-in is its browser package when that is installed; `process` likewise.
import { spawnSync } from 'node:child_process'
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { compress, readsProcess } from '../src/compress.js'

const app = (name: string, deps: Record<string, string>, main: string) => {
  const root = join(process.cwd(), `packages/toolchain/test/.out/node-deps-${name}`)
  rmSync(root, { recursive: true, force: true })
  mkdirSync(join(root, 'src'), { recursive: true })
  writeFileSync(join(root, 'package.json'), JSON.stringify({ name, private: true, type: 'module', dependencies: { '@qatjs/core': '*' } }))
  writeFileSync(join(root, 'index.html'), '<!doctype html><html><head></head><body><script type="module" src="/src/main.js"></script></body></html>')
  writeFileSync(join(root, 'src/main.js'), main)
  for (const [pkg, code] of Object.entries(deps)) {
    mkdirSync(join(root, 'node_modules', pkg), { recursive: true })
    writeFileSync(join(root, 'node_modules', pkg, 'package.json'), JSON.stringify({ name: pkg, version: '1.0.0', type: 'module', main: 'index.js' }))
    writeFileSync(join(root, 'node_modules', pkg, 'index.js'), code)
  }
  return root
}
const js = (root: string) => readdirSync(join(root, 'dist/assets')).filter((f) => f.endsWith('.js')).map((f) => readFileSync(join(root, 'dist/assets', f), 'utf8')).join('\n')

describe('qatjs compress: a dependency written for Node', () => {
  it('a bare import nothing resolves stops the build, one line a package, naming the browser package of a built-in', async () => {
    const root = app('missing', { 'uses-events': "import { EventEmitter } from 'events'\nimport left from 'left-pad-gone'\nexport const E = [EventEmitter, left]\n", 'also-events': "import 'events'\nexport const x = 1\n" }, "import { E } from 'uses-events'\nimport { x } from 'also-events'\nimport { y } from '@qatjs/not-installed'\nconsole.log(E, x, y)\n")
    const err = await compress({ root, log: null, cache: false }).then(() => null, (e) => String(e.message))
    expect(err).toMatch(/QX-COMPRESS-UNRESOLVED "events" is imported but nothing resolves it: a Node built-in, which the browser has none of — install its browser package: npm i events/)
    expect(err).toContain('(and 1 more)')
    expect(err).toMatch(/QX-COMPRESS-UNRESOLVED "left-pad-gone" is imported but nothing resolves it: add it to package\.json and install it/)
    expect(err).toMatch(/QX-COMPRESS-UNRESOLVED "@qatjs\/not-installed" is imported but nothing resolves it: a Qat package the compiled code uses .*: npm i @qatjs\/not-installed/)
    // (the CLI says it and exits 1, without the toolchain's stack)
    const cli = spawnSync(process.execPath, [join(process.cwd(), 'packages/toolchain/bin/qatjs.js'), 'compress'], { cwd: root, encoding: 'utf8' })
    expect(cli.status).toBe(1)
    expect(cli.stderr).toContain('QX-COMPRESS-UNRESOLVED "events"')
    expect(cli.stderr).not.toMatch(/^\s+at /m)
  }, 60_000)

  it('a built-in is its browser package when installed (stream → stream-browserify); process is the `process` package', async () => {
    const lib = "import { Readable } from 'stream'\nexport const go = (f) => process.nextTick(f)\nexport const R = Readable\n"
    const without = app('without-process', { 'node-lib': lib, 'stream-browserify': 'export const Readable = "stream-browserify-here"\n' }, "import { go, R } from 'node-lib'\ngo(() => console.log(R))\n")
    const said: string[] = []
    await compress({ root: without, log: (s: string) => said.push(s), cache: false })
    expect(js(without)).toContain('stream-browserify-here')
    expect(js(without)).not.toMatch(/from\s*["']stream["']/)
    expect(said.join('\n')).toMatch(/warn QX-COMPRESS-NODE-GLOBAL Node's `process` is read by .+, and the browser has none of it — install it, `npm i process`/)

    const withIt = app('with-process', { 'node-lib': lib, 'stream-browserify': 'export const Readable = 1\n', process: 'export default { nextTick: (f) => queueMicrotask(f), browser: "process-package-here" }\n' }, "import { go } from 'node-lib'\ngo(() => {})\n")
    const said2: string[] = []
    await compress({ root: withIt, log: (s: string) => said2.push(s), cache: false })
    expect(js(withIt)).toContain('process-package-here')
    expect(said2.join('\n')).not.toContain('QX-COMPRESS-NODE-GLOBAL')
  }, 60_000)
})

describe('QX-COMPRESS-NODE-GLOBAL: a read of `process` that asks first is not one (D375)', () => {
  it('lib0’s forms, minified: guarded by typeof process in the same expression', () => {
    expect(readsProcess('const n=typeof process<"u"&&process.release&&/node|io\\.js/.test(process.release.name);const m=typeof process>"u"?/Mac/.test(navigator.platform):process.platform==="darwin";')).toBe(false)
    expect(readsProcess('var isNode = typeof process !== "undefined" && process.version && process.platform')).toBe(false)
  })
  it('a read with no test before it, and one whose test was in another statement, still are', () => {
    expect(readsProcess('function go(f){process.nextTick(f)}')).toBe(true)
    expect(readsProcess('const has=typeof process<"u";function p(){return process.platform}')).toBe(true)
    expect(readsProcess('myprocess.platform;x.process.cwd()')).toBe(false)
  })
})
