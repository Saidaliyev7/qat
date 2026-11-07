// `static(() => …)` at build (10b B2, D287; static.js is `--static`'s prerender): each call the compiler found (meta.statics) runs here, in
// Node — its function with the file's imports, bundled (esbuild), in a worker that is stopped after
// 5 s — and its result comes back as a literal the compiler puts in place of the call: JSON, Map, Set,
// Date, typed arrays. Anything else (a function, a class's instance, a cycle) is QX-STATIC-VALUE,
// naming where it is. A result is kept by the hash of what ran (the function and everything it
// imports): unchanged code does not run again.
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { Worker } from 'node:worker_threads'
import { compile } from '@qatjs/compiler'

/** what a worker runs: the module, its value checked and written as a literal */
const WORKER = `
const { parentPort, workerData } = require('node:worker_threads')
const NAMES = ['Int8Array', 'Uint8Array', 'Uint8ClampedArray', 'Int16Array', 'Uint16Array', 'Int32Array', 'Uint32Array', 'Float32Array', 'Float64Array', 'BigInt64Array', 'BigUint64Array']
class Bad extends Error { constructor(what, path) { super(what); this.what = what; this.path = path } }
function lit(v, path, seen) {
  if (v === null) return 'null'
  if (v === undefined) return 'undefined'
  const t = typeof v
  if (t === 'number') return Object.is(v, -0) ? '-0' : Number.isNaN(v) ? 'NaN' : v === Infinity ? 'Infinity' : v === -Infinity ? '-Infinity' : String(v)
  if (t === 'string' || t === 'boolean') return JSON.stringify(v)
  if (t === 'bigint') return v + 'n'
  if (t !== 'object') throw new Bad(t === 'function' ? 'a function' : 'a ' + t, path)
  if (seen.has(v)) throw new Bad('a cycle', path)
  seen.add(v)
  try {
    if (Array.isArray(v)) return '[' + Array.from(v, (x, i) => lit(x, path + '[' + i + ']', seen)).join(', ') + ']'
    if (v instanceof Date) return 'new Date(' + v.getTime() + ')'
    if (v instanceof Map) return 'new Map([' + [...v].map(([k, x], i) => '[' + lit(k, path + '<key ' + i + '>', seen) + ', ' + lit(x, path + '.get(' + i + ')', seen) + ']').join(', ') + '])'
    if (v instanceof Set) return 'new Set([' + [...v].map((x, i) => lit(x, path + '<' + i + '>', seen)).join(', ') + '])'
    const tn = NAMES.find((n) => v instanceof globalThis[n])
    if (tn) return 'new ' + tn + '([' + Array.from(v, (x) => lit(x, path, seen)).join(', ') + '])'
    const proto = Object.getPrototypeOf(v)
    if (proto !== Object.prototype && proto !== null) throw new Bad('an instance of ' + (proto?.constructor?.name || 'a class'), path)
    return '{ ' + Object.keys(v).map((k) => JSON.stringify(k) + ': ' + lit(v[k], path + '.' + k, seen)).join(', ') + ' }'
  } finally {
    seen.delete(v)
  }
}
import(workerData.url).then(
  (m) => {
    const v = m.default
    try {
      const code = lit(v, 'the result', new Set())
      const primitive = v === null || ['string', 'number', 'boolean'].includes(typeof v)
      parentPort.postMessage(primitive ? { code, value: v } : { code })
    } catch (e) {
      parentPort.postMessage(e instanceof Bad ? { bad: e.what, path: e.path } : { error: String(e && e.stack || e) })
    }
  },
  (e) => parentPort.postMessage({ error: String((e && e.stack) || e) }),
)
`

/** the time a static() may run */
export const STATIC_MS = 5000

/** results by the hash of what ran (one build's, and across builds when `cache` is given) */
const memo = new Map()

/**
 * Run a file's static() calls.
 * @param {string} file the module (its imports resolve from it)
 * @param {{ id: string, code: string, imports: { local: string, imported: string, source: string }[], line: number }[]} statics
 * @param {{ root: string, cache?: { get: (k: string) => any, set: (k: string, v: any) => void } }} o
 * @returns {Promise<{ results: Record<string, { code: string, value?: unknown }>, errors: { line: number, code: string, args: Record<string, string>, message: string }[] }>}
 */
export async function runStatics(file, statics, o) {
  const esbuild = createRequire(import.meta.url)('esbuild')
  /** @type {Record<string, { code: string, value?: unknown }>} */ const results = {}
  /** @type {{ line: number, code: string, args: Record<string, string>, message: string }[]} */ const errors = []
  for (const s of statics) {
    const entry = [
      ...s.imports.map((imp, i) => `import ${imp.imported === '*' ? `* as __i${i}` : imp.imported === 'default' ? `__i${i}` : `{ ${JSON.stringify(imp.imported).slice(1, -1)} as __i${i} }`} from ${JSON.stringify(imp.source)}`),
      ...s.imports.map((imp, i) => `const ${imp.local} = __i${i}`),
      `export default (${s.code})()`,
    ].join('\n')
    let bundled
    try {
      const r = await esbuild.build({
        stdin: { contents: entry, resolveDir: dirname(file), loader: 'ts', sourcefile: `${file}#static` },
        bundle: true,
        platform: 'node',
        format: 'esm',
        packages: 'external',
        write: false,
        logLevel: 'silent',
        plugins: [qxPlugin],
      })
      bundled = r.outputFiles[0].text
    } catch (e) {
      errors.push({ line: s.line, code: 'QX-STATIC-VALUE', args: { what: 'an error while it was built', path: String(/** @type {any} */ (e).errors?.[0]?.text ?? e) }, message: `static() could not be built: ${/** @type {any} */ (e).errors?.[0]?.text ?? e}` })
      continue
    }
    const key = createHash('sha256').update(bundled).digest('base64url')
    const known = memo.get(key) ?? o.cache?.get(key)
    if (known) {
      memo.set(key, known)
      results[s.id] = known
      continue
    }
    // (the module where its packages resolve: in the app's node_modules/.qat)
    const dir = join(o.root, 'node_modules', '.qat', 'static')
    mkdirSync(dir, { recursive: true })
    const at = join(dir, `${key}.mjs`)
    writeFileSync(at, bundled)
    const got = await run(pathToFileURL(at).href)
    if ('code' in got) {
      const r = 'value' in got ? { code: got.code, value: got.value } : { code: got.code }
      memo.set(key, r)
      o.cache?.set(key, r)
      results[s.id] = r
    } else if ('bad' in got) errors.push({ line: s.line, code: 'QX-STATIC-VALUE', args: { what: got.bad, path: got.path }, message: `static() gave ${got.bad} at \`${got.path}\`, which a build cannot write as a literal` })
    else errors.push({ line: s.line, code: 'QX-STATIC-VALUE', args: { what: got.timeout ? `no result in ${STATIC_MS / 1000} s` : 'an error', path: got.timeout ? 'the result' : String(got.error).split('\n')[0] }, message: got.timeout ? `static() ran for more than ${STATIC_MS / 1000} s` : `static() threw: ${String(got.error).split('\n')[0]}` })
  }
  return { results, errors }
}

/** @param {string} url @returns {Promise<any>} */
function run(url) {
  return new Promise((done) => {
    const w = new Worker(WORKER, { eval: true, workerData: { url } })
    const timer = setTimeout(() => (w.terminate(), done({ timeout: true })), STATIC_MS)
    w.once('message', (m) => (clearTimeout(timer), w.terminate(), done(m)))
    w.once('error', (e) => (clearTimeout(timer), done({ error: String(e?.stack ?? e) })))
  })
}

/** a .qx (or Qat .tsx) module a static() imports: compiled, its own static() calls run in the browser's way (called) */
const qxPlugin = {
  name: 'qat-static-qx',
  setup(/** @type {any} */ b) {
    b.onLoad({ filter: /\.qx$/ }, (/** @type {any} */ args) => {
      const r = compile(readFileSync(args.path, 'utf8'), { filename: args.path })
      return { contents: r.code, loader: 'js', resolveDir: dirname(args.path) }
    })
  },
}

/**
 * A compile with its static() calls run: compiled once to find them, run, and compiled again with
 * their results (an error of one is the compile's).
 * @template {import('@qatjs/compiler').CompileResult} R
 * @param {string} file
 * @param {(statics?: Record<string, { code: string, value?: unknown }>) => R | Promise<R>} compileWith
 * @param {{ root: string, cache?: { get: (k: string) => any, set: (k: string, v: any) => void } }} o
 * @returns {Promise<R>}
 */
export async function withStatics(file, compileWith, o) {
  const first = await compileWith()
  const statics = /** @type {any} */ (first.meta)?.statics
  if (!statics?.length || first.diagnostics.some((d) => d.severity === 'error')) return first
  const { results, errors } = await runStatics(file, statics, o)
  if (errors.length) {
    for (const e of errors) first.diagnostics.push(/** @type {any} */ ({ file, line: e.line, col: 1, endLine: e.line, endCol: 1, code: e.code, severity: 'error', message: e.message, args: e.args }))
    return first
  }
  return compileWith(results)
}
