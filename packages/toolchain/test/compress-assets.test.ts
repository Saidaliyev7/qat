// `qatjs compress`, built again and again (D346): found by building one app with and without
// source maps, and by giving it an image a module imports and its stylesheets show.
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { compress } from '../src/compress.js'

const dir = join(process.cwd(), 'packages/toolchain/test/.out/compress-assets')
const write = (f: string, text: string | Uint8Array) => (mkdirSync(join(dir, f, '..'), { recursive: true }), writeFileSync(join(dir, f), text))
// (a 1×1 PNG)
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64')

function app() {
  rmSync(dir, { recursive: true, force: true })
  write('package.json', JSON.stringify({ name: 'compress-assets', private: true, type: 'module', dependencies: { '@qatjs/core': '*' }, qat: { retain: 0 } }))
  write('index.html', '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>t</title><link rel="stylesheet" href="/src/global.css"></head><body><div id="app"></div><script type="module" src="/src/main.js"></script></body></html>')
  write('src/img/pic.png', PNG)
  write('src/global.css', '.bg { background: url(./img/pic.png) }\n.none { background: url(./img/missing.png) }\n')
  write('src/main.js', "import { render } from '@qatjs/core'\nimport App from './app.qx'\nrender(App, document.getElementById('app'))\n")
  write('src/app.qx', "import pic from './img/pic.png'\nexport default function App() {\n  let n = state(0)\n  const more = async () => (await import('./more.js')).more\n  return <main class=\"app\"><img alt=\"p\" src={pic} /><button on:click={async () => (n = await more())}>{n}</button></main>\n}\n<style>\n.app { background: url('./img/pic.png') }\n</style>\n")
  write('src/more.js', 'export const more = 7\n')
  mkdirSync(join(dir, 'node_modules/@qatjs'), { recursive: true })
  symlinkSync(join(process.cwd(), 'packages/qat'), join(dir, 'node_modules/@qatjs/core'), 'junction')
}
const dist = (f = '') => join(dir, 'dist', f)
const html = () => readFileSync(dist('index.html'), 'utf8')
/** every integrity the page states, against the bytes of the file it names: the names that do not match */
function refused(): string[] {
  const bad: string[] = []
  const check = (url: string, sri: string) => {
    const [alg, ...rest] = sri.split('-')
    if (createHash(alg).update(readFileSync(dist(url))).digest('base64') !== rest.join('-')) bad.push(url)
  }
  for (const m of html().matchAll(/(?:href|src)="(\/assets\/[^"]+)"[^>]*integrity="([^"]+)"/g)) check(m[1], m[2])
  const map = /<script type="importmap">(.*?)<\/script>/s.exec(html())
  for (const [url, sri] of Object.entries((map ? JSON.parse(map[1]).integrity : {}) as Record<string, string>)) check(url, sri)
  return bad
}
const assets = () => readdirSync(dist('assets'))
const sheets = () => assets().filter((f) => f.endsWith('.css')).map((f) => readFileSync(dist('assets/' + f), 'utf8')).join('\n') + html()

describe('qatjs compress: one app built several ways', () => {
  it('with source maps, then without, then with: the page asks for the bytes that are there', async () => {
    app()
    for (const sourcemap of [true, false, 'hidden', false, true] as const) {
      await compress({ root: dir, log: null, sourcemap })
      expect([sourcemap, refused()]).toEqual([sourcemap, []])
    }
  }, 120_000)

  it('a build from the cache with --sourcemap gives the source as the source, as a clean one does', async () => {
    const maps = () =>
      Object.fromEntries(
        assets()
          .filter((f) => f.endsWith('.js.map'))
          .map((f) => [f, JSON.parse(readFileSync(dist('assets/' + f), 'utf8'))] as const)
          .flatMap(([f, m]) => (m.sources as string[]).map((s, i) => [`${f}:${s}`, m.sourcesContent[i]])),
      )
    rmSync(join(dir, 'node_modules/.qat'), { recursive: true, force: true })
    rmSync(dist(), { recursive: true, force: true })
    await compress({ root: dir, log: null, sourcemap: true })
    const clean = maps()
    const qx = Object.keys(clean).find((k) => k.endsWith('app.qx'))!
    expect(clean[qx]).toContain('let n = state(0)')
    await compress({ root: dir, log: null, sourcemap: true })
    expect(maps()).toEqual(clean)
  }, 120_000)

  it('an image a module imports and a sheet, a component’s style among them, shows: one file, named by its content', async () => {
    await compress({ root: dir, log: null })
    const pngs = assets().filter((f) => f.endsWith('.png'))
    expect(pngs).toHaveLength(1)
    // (the linked sheet's own url(), and the component's: both name the emitted file)
    expect(sheets().match(new RegExp(`url\\(/assets/${pngs[0].replace('.', '\\.')}\\)`, 'g'))?.length).toBe(2)
    expect(sheets()).not.toMatch(/url\(['"]?\.\/img\/pic\.png/)
    // (a file that is not there stays as written: the browser's 404 names it)
    expect(sheets()).toContain('./img/missing.png')
    expect(existsSync(dist('assets/assets'))).toBe(false)
  }, 120_000)
})
