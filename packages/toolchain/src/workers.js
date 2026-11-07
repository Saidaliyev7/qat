// Web workers (Phase 7b): `new Worker(new URL('./w.js', import.meta.url), { type: 'module' })` (and
// `SharedWorker`) is the one way to write a worker, as in the browser with no build at all.
//
// - `qatjs dev` serves the worker's modules with `?worker`: a worker has no import map, so its bare
//   specifiers are resolved through the page's map on the server, and every import it makes is
//   served the same way.
// - `qatjs compress` builds each worker as its own entry: one file with everything it imports (it
//   runs in its own realm: nothing is shared with the page's chunks), minified, content-hashed
//   (`assets/w-<hash>.js`), and the URL in the importing chunk points at it. Its sha384 goes into
//   the import map's `integrity` (as every lazily loaded file's does) and into
//   `manifest.json#workers`, and csp.json gets `worker-src 'self'`. A worker without
//   `{ type: 'module' }` is a classic worker: it is built as an IIFE.
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { basename, dirname, join, relative, resolve } from 'node:path'

/** `new Worker(new URL('…', import.meta.url)` and the options object after it, if written as a literal */
export const WORKER = /\bnew\s+(Worker|SharedWorker)\s*\(\s*new\s+URL\s*\(\s*(['"`])([^'"`\n]+)\2\s*,\s*import\.meta\.url\s*\)(\s*,\s*\{[^{}]*\})?/g

const isModuleWorker = (/** @type {string | undefined} */ opts) => !!opts && /\btype\s*:\s*['"`]module['"`]/.test(opts)

/** dev: the worker URLs of a module get `?worker` (the server then serves them for a worker) */
export function devWorkers(/** @type {string} */ code) {
  if (!code.includes('Worker')) return code
  return code.replace(WORKER, (m, kind, q, spec, opts = '') => `new ${kind}(new URL(${q}${spec}${spec.includes('?') ? '&' : '?'}worker${q}, import.meta.url)${opts}`)
}

/** specifiers of static imports, dynamic imports and re-exports */
const SPECS = /(\bfrom\s*|\bimport\s*\(\s*|\bimport\s*)(['"])([^'"\n]+)\2/g

/**
 * dev: a module as a worker loads it — bare specifiers resolved through the page's import map
 * (a worker has none), and every import marked `?worker` so it is served the same way. The HMR
 * client is a page's: its state-keeping wrappers are dropped.
 * @param {string} code
 * @param {{ imports: Record<string, string> }} map
 */
export function workerModule(code, map) {
  const imports = map.imports ?? {}
  const prefixes = Object.keys(imports).filter((k) => k.endsWith('/')).sort((a, b) => b.length - a.length)
  const resolveBare = (/** @type {string} */ s) => imports[s] ?? (prefixes.find((p) => s.startsWith(p)) ? imports[/** @type {string} */ (prefixes.find((p) => s.startsWith(p)))] + s.slice(/** @type {string} */ (prefixes.find((p) => s.startsWith(p))).length) : null)
  return code
    .replace(/^import \{ hot as __qat_hot \} from '\/@qatjs\/hmr\.js';/, '')
    .replace(/__qat_hot\.(store|signal)\(import\.meta\.url, "[^"]*", (\w+), /g, '$2(')
    .replace(SPECS, (m, pre, q, spec) => {
      if (/^[a-z]+:/i.test(spec) || spec.startsWith('/@qatjs/')) return m
      const url = /^(\.{1,2})?\//.test(spec) ? spec : resolveBare(spec)
      if (!url) return m
      return `${pre}${q}${url}${url.includes('?') ? (url.includes('worker') ? '' : '&worker') : '?worker'}${q}`
    })
}

const hash8 = (/** @type {string} */ s) => createHash('sha256').update(s).digest('base64url').slice(0, 8)

/**
 * compress: a Rolldown plugin that builds every worker a module creates as its own entry.
 * `build(file, format)` bundles one worker into a single chunk (compress gives it its own options).
 * @param {{ root: string, outDir: string, build: (file: string, format: 'esm' | 'iife') => Promise<{ code: string, map?: any }> }} o
 */
export function workerPlugin({ root, outDir, build }) {
  /** @type {Map<string, Promise<{ file: string, url: string, integrity: string, format: string }>>} */
  const built = new Map()
  const one = (/** @type {string} */ file, /** @type {'esm' | 'iife'} */ format) => {
    const key = file + '\0' + format
    if (!built.has(key))
      built.set(
        key,
        build(file, format).then(({ code }) => {
          const name = `${basename(file).replace(/\.[^.]+$/, '')}-${hash8(code)}.js`
          mkdirSync(join(outDir, 'assets'), { recursive: true })
          writeFileSync(join(outDir, 'assets', name), code)
          return { file: relative(root, file).replaceAll('\\', '/'), url: '/assets/' + name, integrity: 'sha384-' + createHash('sha384').update(code).digest('base64'), format }
        }),
      )
    return /** @type {Promise<any>} */ (built.get(key))
  }
  return {
    plugin: {
      name: 'qat:worker',
      transform: {
        // (filtered in Rolldown: only modules that mention a worker reach the hook)
        filter: { code: 'Worker' },
        async handler(/** @type {string} */ code, /** @type {string} */ id) {
          if (!code.includes('Worker') || !code.includes('import.meta.url') || id.startsWith('\0')) return null
          const file = id.split('?')[0]
          const found = [...code.matchAll(WORKER)]
          if (!found.length) return null
          const urls = await Promise.all(
            found.map(async ([, , , spec, opts]) => {
              const target = spec.startsWith('/') ? join(root, spec) : resolve(dirname(file), spec.split('?')[0])
              if (!existsSync(target)) throw new Error(`${relative(root, file).replaceAll('\\', '/')}: new Worker(new URL('${spec}', import.meta.url)): ${relative(root, target)} does not exist`)
              return (await one(target, isModuleWorker(opts) ? 'esm' : 'iife')).url
            }),
          )
          let k = 0
          // (the chunk is in assets/ too: a URL next to it)
          return { code: code.replace(WORKER, (m, kind, q, spec, opts = '') => `new ${kind}(new URL(${JSON.stringify('./' + basename(urls[k++]))}, import.meta.url)${opts}`), map: null }
        },
      },
    },
    /** the workers built, for manifest.json and csp.json */
    async list() {
      return Promise.all(built.values())
    },
  }
}
