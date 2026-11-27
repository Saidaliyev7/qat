// A lazy chunk's stylesheet is named by its text before it is finished, and what is written is
// the finished text: for the build's browsers, its public/ URLs under the build's base. "A file
// whose name carries its hash, with the same size, is the same file" then kept the sheet of the
// build before — `--base /en/` after `--base /az/` left url(/az/…) in it (D351).
import { mkdirSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { expect, it } from 'vitest'
import { compress } from '../src/compress.js'

const dir = join(process.cwd(), 'packages/toolchain/test/.out/compress-base-css')
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64')

it('a lazy chunk’s sheet follows --base from one build to the next', async () => {
  rmSync(dir, { recursive: true, force: true })
  const files: Record<string, string | Uint8Array> = {
    'package.json': JSON.stringify({ name: 'compress-base-css', private: true, type: 'module', dependencies: { '@qatjs/core': '*' }, qat: { retain: 0 } }),
    'index.html': '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>t</title></head><body><div id="app"></div><script type="module" src="/src/main.js"></script></body></html>',
    'public/img/bg.png': PNG,
    'src/main.js': "import { render } from '@qatjs/core'\nimport App from './app.qx'\nrender(App, document.getElementById('app'))\n",
    'src/app.qx': "export default function App() {\n  let n = state(0)\n  return <button on:click={async () => (n = (await import('./late.qx')).default)}>{n}</button>\n}\n",
    'src/late.qx': 'export default function Late() {\n  return <i class="late">late</i>\n}\n<style>\n.late { background: url(/img/bg.png) }\n</style>\n',
  }
  for (const [f, text] of Object.entries(files)) mkdirSync(dirname(join(dir, f)), { recursive: true }), writeFileSync(join(dir, f), text)
  mkdirSync(join(dir, 'node_modules/@qatjs'), { recursive: true })
  symlinkSync(join(process.cwd(), 'packages/qat'), join(dir, 'node_modules/@qatjs/core'), 'junction')
  const sheets = () => readdirSync(join(dir, 'dist/assets')).filter((f) => f.endsWith('.css')).map((f) => readFileSync(join(dir, 'dist/assets', f), 'utf8')).join('\n')
  await compress({ root: dir, base: '/az/', log: null })
  expect(sheets()).toContain('url(/az/img/bg.png)')
  await compress({ root: dir, base: '/en/', log: null })
  expect(sheets()).toContain('url(/en/img/bg.png)')
  expect(sheets()).not.toContain('/az/')
}, 60_000)
