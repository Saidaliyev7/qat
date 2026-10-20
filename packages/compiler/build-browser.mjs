// @qat/compiler for the browser (the playground's engine): src/browser.ts → one ESM file,
// dist/browser/qat-compiler.js, with no Node APIs (platform.browser.ts replaces platform.ts), and
// oxc's parser as its WASM build next to it, dist/browser/oxc-parser.wasm, compiled while it
// downloads (WebAssembly.compileStreaming; the browser caches the file and its compiled code).
import { build } from 'esbuild'
import { copyFileSync, mkdirSync, readFileSync, statSync } from 'node:fs'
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
    // the parser's loader fetches its .wasm next to itself as an ArrayBuffer: here it is compiled
    // as it streams, from `globalThis.__QAT_PARSER_WASM__` when set (a URL, bytes or a compiled
    // WebAssembly.Module: a page that serves it elsewhere, or a test), else ./oxc-parser.wasm
    b.onLoad({ filter: /parser\.wasip1-browser\.js$/ }, (args) => {
      const src = readFileSync(args.path, 'utf8')
      const from = src.indexOf('const __wasmUrl')
      const end = 'const __wasmFile = await __wasmResponse.arrayBuffer()'
      const to = src.indexOf(end)
      if (from < 0 || to < 0 || !src.includes('__emnapiInstantiateNapiModuleSync(__wasmFile')) throw new Error('oxc-parser browser loader changed: update build-browser.mjs')
      const load = `const __wasmFile = await (async (w) => {
  if (w instanceof WebAssembly.Module) return w
  if (w && typeof w !== 'string' && !(w instanceof URL)) return WebAssembly.compile(w)
  const url = String(w ?? new URL('./oxc-parser.wasm', import.meta.url))
  const res = fetch(url).then((r) => { if (!r.ok) throw new Error('qat compiler: cannot load the parser (' + url + '): ' + r.status); return r })
  // streaming needs application/wasm; a server that sends another type gets the buffered path
  try { return await WebAssembly.compileStreaming(res) } catch { return WebAssembly.compile(await (await res).clone().arrayBuffer()) }
})(globalThis.__QAT_PARSER_WASM__)`
      return { contents: src.slice(0, from) + load + src.slice(to + end.length), loader: 'js' }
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
const wasmOut = join(here, 'dist/browser/oxc-parser.wasm')
mkdirSync(dirname(wasmOut), { recursive: true })
copyFileSync(join(wasmDir, 'parser.wasm32-wasip1.wasm'), wasmOut)
const size = (f) => `${(statSync(f).size / 1e3).toFixed(0)} kB, ${(gzipSync(readFileSync(f)).length / 1e3).toFixed(0)} kB gzip`
console.log(`dist/browser/qat-compiler.js: ${size(out)}; dist/browser/oxc-parser.wasm: ${size(wasmOut)}`)
