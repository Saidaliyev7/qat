// The esbuild plugin that makes a bundle of the compiler run in the browser (D99, D118), shared by
// build-browser.mjs (@qatjs/compiler/browser) and packages/toolchain/build-browser.mjs (the migrate
// playground's engine): src/platform.ts → src/platform.browser.ts, and oxc's WASM parser loaded
// from its own .wasm, compiled while it downloads.
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'

const here = import.meta.dirname

export const browserPlatform = {
  name: 'qat-browser',
  setup(/** @type {any} */ b) {
    b.onResolve({ filter: /^\.\/platform$/ }, (/** @type {any} */ args) => (args.importer.startsWith(join(here, 'src')) ? { path: join(here, 'src/platform.browser.ts') } : undefined))
    // the parser's loader fetches its .wasm next to itself as an ArrayBuffer: here it is compiled
    // as it streams, from `globalThis.__QAT_PARSER_WASM__` when set (a URL, bytes or a compiled
    // WebAssembly.Module: a page that serves it elsewhere, or a test), else ./oxc-parser.wasm
    b.onLoad({ filter: /parser\.wasip1-browser\.js$/ }, (/** @type {any} */ args) => {
      const src = readFileSync(args.path, 'utf8')
      const from = src.indexOf('const __wasmUrl')
      const end = 'const __wasmFile = await __wasmResponse.arrayBuffer()'
      const to = src.indexOf(end)
      if (from < 0 || to < 0 || !src.includes('__emnapiInstantiateNapiModuleSync(__wasmFile')) throw new Error('oxc-parser browser loader changed: update browser-platform.mjs')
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

/** the parser's .wasm, as installed (copied next to a browser bundle as oxc-parser.wasm) */
export const parserWasm = () => join(dirname(createRequire(join(here, 'package.json')).resolve('@oxc-parser/binding-wasm32-wasip1/package.json')), 'parser.wasm32-wasip1.wasm')
