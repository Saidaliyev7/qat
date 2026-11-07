// `qatjs migrate` for the browser (the migrate playground): src/migrate-browser.js → one ESM file,
// dist/browser/qat-migrate.js, with oxc-parser.wasm next to it. As packages/compiler/build-browser.mjs
// does (its plugin is shared): the compiler's platform.browser.ts and oxc's WASM parser, compiled
// while it downloads. Node's modules are stubbed: node:path is POSIX paths in memory, node:fs throws
// (convert() and auditImports() read no file; migrateProject() and audit() are not for the browser).
import { build } from 'esbuild'
import { copyFileSync, mkdirSync, readFileSync, statSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { gzipSync } from 'node:zlib'

const here = import.meta.dirname
const compilerDir = dirname(createRequire(join(here, 'package.json')).resolve('@qatjs/compiler/package.json'))
const { browserPlatform, parserWasm } = await import(pathToFileURL(join(compilerDir, 'browser-platform.mjs')).href)
const out = join(here, 'dist/browser/qat-migrate.js')

const PATH = `
export const sep = '/'
export const isAbsolute = (p) => p.startsWith('/')
export function normalize(p) {
  const abs = isAbsolute(p)
  const out = []
  for (const s of p.split('/')) {
    if (!s || s === '.') continue
    if (s === '..' && out.length && out[out.length - 1] !== '..') out.pop()
    else if (s !== '..' || !abs) out.push(s)
  }
  return (abs ? '/' : '') + out.join('/') || (abs ? '/' : '.')
}
export const join = (...parts) => normalize(parts.filter(Boolean).join('/'))
export const resolve = (...parts) => normalize('/' + parts.reduce((a, p) => (isAbsolute(p) ? p : a + '/' + p), ''))
export const dirname = (p) => (p.includes('/') ? p.replace(/\\/+[^/]*\\/*$/, '') || '/' : '.')
export const basename = (p, ext) => {
  const b = p.replace(/\\/+$/, '').replace(/^.*\\//, '')
  return ext && b.endsWith(ext) && b !== ext ? b.slice(0, -ext.length) : b
}
export const extname = (p) => /[^./](\\.[^./]*)$/.exec(basename(p))?.[1] ?? ''
export function relative(from, to) {
  const a = resolve(from).split('/').filter(Boolean)
  const b = resolve(to).split('/').filter(Boolean)
  let i = 0
  while (i < a.length && a[i] === b[i]) i++
  return [...a.slice(i).map(() => '..'), ...b.slice(i)].join('/')
}
export const posix = { sep, isAbsolute, normalize, join, resolve, dirname, basename, extname, relative }
export default posix
`
const FS = `
const none = (name) => () => { throw new Error('qatjs migrate in the browser has no file system (' + name + '): convert() takes the source text') }
export const existsSync = () => false
export const readFileSync = none('readFileSync')
export const readdirSync = none('readdirSync')
export const statSync = none('statSync')
export const writeFileSync = none('writeFileSync')
export const rmSync = none('rmSync')
export const mkdirSync = none('mkdirSync')
export default { existsSync, readFileSync, readdirSync, statSync, writeFileSync, rmSync, mkdirSync }
`

const browser = {
  name: 'qat-migrate-browser',
  setup(/** @type {any} */ b) {
    // the compiler from its source, so that its platform.browser.ts applies
    b.onResolve({ filter: /^@qatjs\/compiler$/ }, () => ({ path: join(compilerDir, 'src/browser.ts') }))
    b.onResolve({ filter: /^(node:)?(fs|path)$/ }, (/** @type {any} */ a) => ({ path: a.path.replace(/^node:/, ''), namespace: 'node-stub' }))
    b.onLoad({ filter: /.*/, namespace: 'node-stub' }, (/** @type {any} */ a) => ({ contents: a.path === 'fs' ? FS : PATH, loader: 'js' }))
    // (`qatjs migrate --ai` talks to the running `qatjs mcp` over a socket: the CLI's, not the page's)
    // (and an Angular project, migrateProject()'s: its dynamic import put the parser's top-level
    // await in an import cycle, and the bundle's import never settled)
    b.onResolve({ filter: /^\.\.?\/migrate-ai\.js$/ }, () => ({ path: 'migrate-ai', namespace: 'cli-only' }))
    b.onResolve({ filter: /^\.\/migrate-angular\/cli\.js$/ }, () => ({ path: 'migrate-angular', namespace: 'cli-only' }))
    b.onLoad({ filter: /.*/, namespace: 'cli-only' }, (/** @type {any} */ a) => ({
      contents: a.path === 'migrate-ai'
        ? "export const proposeAll = () => { throw new Error('qatjs migrate --ai runs in the CLI') }"
        : "export const isAngular = () => false\nexport const migrateAngular = () => { throw new Error('qatjs migrate of an Angular project runs in the CLI') }",
      loader: 'js',
    }))
    // the version, read from package.json now rather than from the disk at run time
    b.onResolve({ filter: /^\.\.?\/version\.js$/ }, () => ({ path: 'version', namespace: 'version' }))
    b.onLoad({ filter: /.*/, namespace: 'version' }, () => {
      const v = JSON.parse(readFileSync(join(import.meta.dirname, 'package.json'), 'utf8')).version
      return { contents: `export const VERSION = ${JSON.stringify(v)}\nexport const RANGE = ${JSON.stringify('^' + v)}\n`, loader: 'js' }
    })
  },
}

await build({
  entryPoints: [join(here, 'src/migrate-browser.js')],
  bundle: true,
  platform: 'browser',
  conditions: ['browser'],
  format: 'esm',
  target: 'es2022',
  minify: true,
  outfile: out,
  plugins: [browser, browserPlatform],
  logLevel: 'warning',
})
const wasmOut = join(here, 'dist/browser/oxc-parser.wasm')
mkdirSync(dirname(wasmOut), { recursive: true })
copyFileSync(parserWasm(), wasmOut)
const size = (/** @type {string} */ f) => `${(statSync(f).size / 1e3).toFixed(0)} kB, ${(gzipSync(readFileSync(f)).length / 1e3).toFixed(0)} kB gzip`
console.log(`dist/browser/qat-migrate.js: ${size(out)}; dist/browser/oxc-parser.wasm: ${size(wasmOut)}`)
