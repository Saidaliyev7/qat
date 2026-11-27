// Files whose names a URL reads another way, and URLs that say more than a file (D355). Built by
// `qatjs compress` and served by `qatjs dev`, in Chrome: an image named `icon #1.svg` or `50%
// off.svg`, imported by a module, was written into dist/ under its name — and its URL then ended
// at the `#`, or was no URL; a stylesheet's `url(./sprite.svg#home)` lost its `#home`, the one
// part that says which picture of the file is meant.
import { mkdirSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { chromium, type Browser } from 'playwright-core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { compress } from '../src/compress.js'
import { dev } from '../src/dev.js'
import { preview } from '../src/preview.js'

const root = join(process.cwd(), 'packages/toolchain/test/.out/asset-names')
const SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><symbol id="home" viewBox="0 0 10 10"><rect width="10" height="10"/></symbol><rect width="10" height="10" fill="red"/></svg>'
const FILES: Record<string, string> = {
  'package.json': JSON.stringify({ name: 'asset-names', private: true, type: 'module', dependencies: { '@qatjs/core': '*' } }),
  'index.html': '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>t</title><link rel="stylesheet" href="/src/global.css"></head><body><div id="app"></div><script type="module" src="/src/main.js"></script></body></html>',
  'src/global.css': '.sprite { background: url(./sprite.svg#home) }\n.query { background: url("./sprite.svg?v=2#home") }\n',
  'src/sprite.svg': SVG,
  'src/icon #1.svg': SVG,
  'src/50% off.svg': SVG,
  'src/şəkil faylı.svg': SVG,
  'src/main.js': "import { render } from '@qatjs/core'\nimport App from './app.qx'\nrender(App, document.getElementById('app'))\n",
  'src/app.qx': `import a from './icon #1.svg'
import b from './50% off.svg'
import c from './şəkil faylı.svg'
export default function App() {
  return <main><img id="a" alt="" src={a} /><img id="b" alt="" src={b} /><img id="c" alt="" src={c} /><p class="sprite" id="s">s</p><p class="query" id="q">q</p><i class="own" id="o">o</i></main>
}
<style>
.own { background: url(./sprite.svg#home) }
</style>
`,
}
let browser: Browser
const servers: { close?: () => Promise<void> }[] = []
beforeAll(async () => {
  rmSync(root, { recursive: true, force: true })
  for (const [f, text] of Object.entries(FILES)) mkdirSync(dirname(join(root, f)), { recursive: true }), writeFileSync(join(root, f), text)
  mkdirSync(join(root, 'node_modules/@qatjs'), { recursive: true })
  symlinkSync(join(process.cwd(), 'packages/qat'), join(root, 'node_modules/@qatjs/core'), 'junction')
  browser = await chromium.launch({ channel: 'chrome' })
}, 60_000)
afterAll(async () => {
  await browser?.close()
  for (const s of servers) await s.close?.()
})

describe.each(['qatjs compress', 'qatjs dev'])('%s', (mode) => {
  it('the three images show, and each stylesheet’s sprite is the picture it names', async () => {
    const server = mode === 'qatjs dev' ? await dev({ root, port: 0, log: null }) : (await compress({ root, log: null }), await preview({ root, port: 0, log: null }))
    servers.push(server as any)
    const page = await browser.newPage()
    await page.goto((server as any).url + '/')
    await page.waitForSelector('#a')
    await page.waitForTimeout(500)
    const seen = await page.evaluate(() => ({
      widths: ['a', 'b', 'c'].map((id) => (document.getElementById(id) as HTMLImageElement).naturalWidth),
      sprites: ['s', 'q', 'o'].map((id) => /\.svg(\?[^"#]*)?#home"\)$/.test(getComputedStyle(document.getElementById(id)!).backgroundImage)),
    }))
    expect(seen).toEqual({ widths: [10, 10, 10], sprites: [true, true, true] })
    await page.close()
  }, 60_000)
})
it('what the build wrote is named so that its URL is its name', () => {
  for (const f of readdirSync(join(root, 'dist/assets'))) expect(f, f).toMatch(/^[\p{L}\p{N}._-]+$/u)
})
