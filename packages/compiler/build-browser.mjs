// @qatjs/compiler for the browser (the playground's engine): src/browser.ts → one ESM file,
// dist/browser/qat-compiler.js, with no Node APIs (platform.browser.ts replaces platform.ts), and
// oxc's parser as its WASM build next to it, dist/browser/oxc-parser.wasm, compiled while it
// downloads (WebAssembly.compileStreaming; the browser caches the file and its compiled code).
import { build } from 'esbuild'
import { copyFileSync, mkdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { browserPlatform, parserWasm } from './browser-platform.mjs'

const here = import.meta.dirname
const out = join(here, 'dist/browser/qat-compiler.js')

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
const wasmOut = join(here, 'dist/browser/oxc-parser.wasm')
mkdirSync(dirname(wasmOut), { recursive: true })
copyFileSync(parserWasm(), wasmOut)
const size = (f) => `${(statSync(f).size / 1e3).toFixed(0)} kB, ${(gzipSync(readFileSync(f)).length / 1e3).toFixed(0)} kB gzip`
console.log(`dist/browser/qat-compiler.js: ${size(out)}; dist/browser/oxc-parser.wasm: ${size(wasmOut)}`)
