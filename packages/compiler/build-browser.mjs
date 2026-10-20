// @qat/compiler for the browser (Phase 5, the playground's engine): src/browser.ts → one ESM file,
// dist/browser/qat-compiler.js, with no Node APIs (platform.browser.ts replaces platform.ts) and
// oxc's parser as its WASM build, inlined (the file needs nothing next to it).
import { build } from 'esbuild'
import { readFileSync, statSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { gzipSync } from 'node:zlib'

const here = import.meta.dirname
const require = createRequire(join(here, 'package.json'))
const wasmDir = dirname(require.resolve('@oxc-parser/binding-wasm32-wasip1/package.json'))
const out = join(here, 'dist/browser/qat-compiler.js')

const browserPlatform = {
  name: 'qat-browser',
  setup(b) {
    b.onResolve({ filter: /^\.\/platform$/ }, () => ({ path: join(here, 'src/platform.browser.ts') }))
    // the parser's loader fetches its .wasm next to itself: here the bytes come with the bundle
    b.onLoad({ filter: /parser\.wasip1-browser\.js$/ }, (args) => {
      const src = readFileSync(args.path, 'utf8')
      const from = src.indexOf('const __wasmUrl')
      const to = src.indexOf('const __wasmFile = await __wasmResponse.arrayBuffer()')
      if (from < 0 || to < 0) throw new Error('oxc-parser browser loader changed: update build-browser.mjs')
      const wasm = readFileSync(join(wasmDir, 'parser.wasm32-wasip1.wasm')).toString('base64')
      const inline = `const __wasmFile = Uint8Array.from(atob(${JSON.stringify(wasm)}), (c) => c.charCodeAt(0)).buffer`
      return { contents: src.slice(0, from) + inline + src.slice(to + 'const __wasmFile = await __wasmResponse.arrayBuffer()'.length), loader: 'js' }
    })
  },
}

await build({
  entryPoints: [join(here, 'src/browser.ts')],
  bundle: true,
  platform: 'browser',
  conditions: ['browser'],
  format: 'esm',
  target: 'es2022',
  minify: true,
  outfile: out,
  plugins: [browserPlatform],
  logLevel: 'warning',
})
const text = readFileSync(out)
console.log(`dist/browser/qat-compiler.js: ${(statSync(out).size / 1e6).toFixed(2)} MB, ${(gzipSync(text).length / 1e3).toFixed(0)} kB gzip (the parser's WASM is ${(statSync(join(wasmDir, 'parser.wasm32-wasip1.wasm')).size / 1e6).toFixed(2)} MB of it, base64)`)
