// A small stylesheet named by index.html is written into the page (D362): as a file it is one
// more round trip before anything is painted — on a slow connection 150 ms, for half a kilobyte.
// A large one stays a file, cached apart from the page; so does one for another medium.
import { mkdirSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { expect, it } from 'vitest'
import { compress } from '../src/compress.js'

const dir = join(process.cwd(), 'packages/toolchain/test/.out/compress-inline-sheet')
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64')
const page = (links: string) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>t</title>${links}</head><body><div id="app"></div><script type="module" src="/src/main.js"></script></body></html>`

async function build(links: string, sheets: Record<string, string>, base?: string) {
  rmSync(dir, { recursive: true, force: true })
  const files: Record<string, string | Uint8Array> = {
    'package.json': JSON.stringify({ name: 'compress-inline-sheet', private: true, type: 'module', dependencies: { '@qatjs/core': '*' }, qat: { retain: 0 } }),
    'index.html': page(links),
    'public/img/bg.png': PNG,
    'src/main.js': "import { render } from '@qatjs/core'\nimport App from './app.qx'\nrender(App, document.getElementById('app'))\n",
    'src/app.qx': 'export default function App() {\n  return <p class="a">a</p>\n}\n',
    ...sheets,
  }
  for (const [f, text] of Object.entries(files)) mkdirSync(dirname(join(dir, f)), { recursive: true }), writeFileSync(join(dir, f), text)
  mkdirSync(join(dir, 'node_modules/@qatjs'), { recursive: true })
  symlinkSync(join(process.cwd(), 'packages/qat'), join(dir, 'node_modules/@qatjs/core'), 'junction')
  await compress({ root: dir, log: null, ...(base ? { base } : {}) })
  return { html: readFileSync(join(dir, 'dist/index.html'), 'utf8'), css: readdirSync(join(dir, 'dist/assets')).filter((f) => f.endsWith('.css')), csp: JSON.parse(readFileSync(join(dir, 'dist/csp.json'), 'utf8')) }
}

it('a small sheet is in the page: no file, no request', async () => {
  const r = await build('<link rel="stylesheet" href="/src/app.css">', { 'src/app.css': '.a { color: red }\n.b::after { content: "$& </p>" }\n' })
  expect(r.html).not.toMatch(/rel=["']?stylesheet/)
  expect(r.html).toMatch(/<style[^>]*>[^<]*\.a\{color:red\}/)
  // (the sheet's text is text: a `$&` in it is not a pattern of the replacement)
  expect(r.html).toContain('content:"$& </p>"')
  expect(r.css).toEqual([])
  // (and the page's policy lets the inline style in, as it does the entry's)
  expect(JSON.stringify(r.csp)).toMatch(/style-src[^"]*(nonce|sha256)/)
}, 60_000)

it('its public/ URLs are the page’s base, not the assets folder’s', async () => {
  const r = await build('<link rel="stylesheet" href="/src/app.css">', { 'src/app.css': '.a { background: url(/img/bg.png) }\n' }, '/az/')
  expect(r.html).toContain('url(/az/img/bg.png)')
}, 60_000)

it('a large sheet stays a file, and so does one for another medium', async () => {
  const big = Array.from({ length: 400 }, (_, i) => `.c${i} { color: rgb(${i % 255}, 0, 0) }`).join('\n')
  const r = await build('<link rel="stylesheet" href="/src/app.css"><link rel="stylesheet" media="print" href="/src/print.css">', { 'src/app.css': big, 'src/print.css': '.a { color: black }\n' })
  expect(r.html.match(/<link\b[^>]*rel=["']?stylesheet/g)).toHaveLength(2)
  expect(r.css).toHaveLength(2)
}, 60_000)

it('a sheet that would end the style element stays a file', async () => {
  const r = await build('<link rel="stylesheet" href="/src/app.css">', { 'src/app.css': '.a::after { content: "</style>" }\n' })
  expect(r.css).toHaveLength(1)
}, 60_000)
