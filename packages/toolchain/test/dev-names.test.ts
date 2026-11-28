// File names a URL reads another way (D355). `qatjs dev` serves each module at its own path, and
// an import is a URL there: in `./icon #1.svg` the browser took `#1.svg` for a fragment and asked
// for `./icon ` — the page did not start. `qatjs compress` resolves paths, and built the same app.
import { mkdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { dev } from '../src/dev.js'
import { checkFileCase } from '../src/check-names.js'

const root = join(process.cwd(), 'packages/toolchain/test/.out/dev-names')
const WINDOWS = process.platform === 'win32'
const SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>'
const FILES: Record<string, string> = {
  'package.json': JSON.stringify({ name: 'dev-names', private: true, type: 'module', dependencies: { '@qatjs/core': '*' } }),
  'index.html': '<!doctype html><html lang="en"><head><title>t</title></head><body><div id="app"></div><script type="module" src="/src/main.js"></script></body></html>',
  'src/main.js': `import { a } from './a#b.js'\n${WINDOWS ? 'const q = "nece?"' : "import { a as q } from './nece?.js'"}\nimport { p } from './50% off.js'\nimport icon from './icon #1.svg'\nimport Card from './kart #2.qx'\nexport { x } from './a#b.js'\nconst later = () => import('./gec #3.js')\nconsole.log(a, p, icon, Card, later)\n`,
  'src/a#b.js': 'export const a = "a#b"\nexport const x = 1\n',
  'src/50% off.js': 'export const p = "50% off"\n',
  'src/gec #3.js': 'export const g = "gec #3"\n',
  // (D358: a `?` that is the file's own — the file is there under that name — and not a query's.
  // Not on Windows, where no file can be named so)
  ...(WINDOWS ? {} : { 'src/nece?.js': 'export const a = "nece?"\n' }),
  'src/icon #1.svg': SVG,
  'src/kart #2.qx': 'export default function Card() {\n  return <p>kart</p>\n}\n',
  // (names every URL already reads as written: unchanged)
  'src/səbət faylı.js': 'export const s = 1\n',
}
let server: Awaited<ReturnType<typeof dev>>
beforeAll(async () => {
  rmSync(root, { recursive: true, force: true })
  for (const [f, text] of Object.entries(FILES)) mkdirSync(dirname(join(root, f)), { recursive: true }), writeFileSync(join(root, f), text)
  mkdirSync(join(root, 'node_modules/@qatjs'), { recursive: true })
  symlinkSync(join(process.cwd(), 'packages/qat'), join(root, 'node_modules/@qatjs/core'), 'junction')
  server = await dev({ root, port: 0, log: null })
}, 60_000)
afterAll(async () => void (await (server as any)?.close?.()))

/** what a browser gets for `spec` written in the module at `from` */
const ask = async (spec: string, from = '/src/main.js') => {
  const r = await fetch(new URL(spec, server.url + from))
  return [r.status, r.headers.get('content-type')?.split(';')[0], await r.text()] as const
}

it('every import of main.js, asked for as the browser asks, is its file', async () => {
  const [, , main] = await ask('/src/main.js')
  const specs = [...main.matchAll(/(?:from\s*|import\s*\(\s*)["'](\.\/[^"']+)["']/g)].map((m) => m[1])
  expect(specs.length).toBe(WINDOWS ? 6 : 7)
  for (const spec of specs) {
    const [status, type, body] = await ask(spec)
    expect([spec, status, type], spec).toEqual([spec, 200, 'text/javascript'])
    expect(body, spec).toMatch(/export const (a|p|g) = |template\(|export default "/)
  }
})
it('an imported image’s URL names the image', async () => {
  const [, , main] = await ask('/src/main.js')
  const spec = /from\s*["'](\.\/icon[^"']+)["']/.exec(main)![1]
  const url = /export default "([^"]+)"/.exec((await ask(spec))[2])![1]
  const [status, type, body] = await ask(url)
  expect([status, type, body]).toEqual([200, 'image/svg+xml', SVG])
})
it('a name any URL reads as written is not touched', async () => {
  const [status, , body] = await ask('./səbət faylı.js')
  expect([status, body]).toEqual([200, FILES['src/səbət faylı.js']])
})
it('a component file whose extension is in capitals is said by qatjs check (D358: it was not compiled, and nothing said why)', () => {
  mkdirSync(join(root, 'src/parts'), { recursive: true })
  writeFileSync(join(root, 'src/parts/Card.QX'), 'export default function Card() {\n  return <p>kart</p>\n}\n')
  expect(checkFileCase(root).map((d) => [d.file, d.code, d.severity, d.message])).toEqual([['src/parts/Card.QX', 'QX-FILE-CASE', 'error', "Card.QX is not read as a component: its extension is written .QX, and a component's is .qx (rename it to Card.qx)"]])
  rmSync(join(root, 'src/parts'), { recursive: true })
  expect(checkFileCase(root)).toEqual([])
})
