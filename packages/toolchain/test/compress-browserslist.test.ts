// The incremental cache and the browsers a build is for (D351). Finished CSS is remembered by its
// text; what finishes it is Lightning CSS for the project's browserslist — which browserslist finds
// in the app's folder *or any folder above it* (a monorepo's one .browserslistrc), in a file named
// `browserslist`, or in BROWSERSLIST. The cache knew the app's own package.json and
// .browserslistrc only: after the list changed anywhere else, a build gave the old browsers' CSS
// until the cache was deleted.
import { mkdirSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { compress } from '../src/compress.js'

const base = join(process.cwd(), 'packages/toolchain/test/.out/compress-browserslist')
function app(name: string, more: Record<string, string> = {}) {
  const dir = join(base, name, 'app')
  rmSync(join(base, name), { recursive: true, force: true })
  const files: Record<string, string> = {
    'package.json': JSON.stringify({ name: 'compress-browserslist', private: true, type: 'module', dependencies: { '@qatjs/core': '*' } }),
    'index.html': '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>t</title></head><body><div id="app"></div><script type="module" src="/src/main.js"></script></body></html>',
    'src/main.js': "import { render } from '@qatjs/core'\nimport App from './app.qx'\nrender(App, document.getElementById('app'))\n",
    'src/app.qx': 'export default function App() {\n  return <main class="app">a</main>\n}\n<style>\n.app { user-select: none }\n</style>\n',
    ...more,
  }
  for (const [f, text] of Object.entries(files)) mkdirSync(dirname(join(dir, f)), { recursive: true }), writeFileSync(join(dir, f), text)
  mkdirSync(join(dir, 'node_modules/@qatjs'), { recursive: true })
  symlinkSync(join(process.cwd(), 'packages/qat'), join(dir, 'node_modules/@qatjs/core'), 'junction')
  return dir
}
/** every byte of CSS the build wrote: the page's own and the sheets' */
const css = (dir: string) => readFileSync(join(dir, 'dist/index.html'), 'utf8') + readdirSync(join(dir, 'dist/assets')).filter((f) => f.endsWith('.css')).map((f) => readFileSync(join(dir, 'dist/assets', f), 'utf8')).join('')
const OLD = 'chrome 40\n'
const NEW = 'chrome 120\n'

describe('a build from the cache is for the browsers the list names now', () => {
  afterEach(() => void delete process.env.BROWSERSLIST)

  it('a .browserslistrc in a folder above the app', async () => {
    const dir = app('above')
    writeFileSync(join(dir, '../.browserslistrc'), OLD)
    await compress({ root: dir, log: null })
    expect(css(dir)).toContain('-webkit-user-select')
    writeFileSync(join(dir, '../.browserslistrc'), NEW)
    await compress({ root: dir, log: null })
    expect(css(dir)).not.toContain('-webkit-user-select')
  }, 60_000)

  it('a file named browserslist in the app', async () => {
    const dir = app('file', { browserslist: OLD })
    await compress({ root: dir, log: null })
    expect(css(dir)).toContain('-webkit-user-select')
    writeFileSync(join(dir, 'browserslist'), NEW)
    await compress({ root: dir, log: null })
    expect(css(dir)).not.toContain('-webkit-user-select')
  }, 60_000)

  it('BROWSERSLIST in the environment', async () => {
    const dir = app('env')
    process.env.BROWSERSLIST = 'chrome 40'
    await compress({ root: dir, log: null })
    expect(css(dir)).toContain('-webkit-user-select')
    process.env.BROWSERSLIST = 'chrome 120'
    await compress({ root: dir, log: null })
    expect(css(dir)).not.toContain('-webkit-user-select')
  }, 60_000)
})
