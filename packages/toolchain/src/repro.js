// `qatjs repro` (Phase 8 §6.3): a recorded sequence replayed in the pure runtime — happy-dom, no
// browser, no Playwright. The app is bundled as a recording build (the compiler names its state,
// handlers and nodes by graph id through @qatjs/devtools/hot, as `qatjs compress --report` does), the
// page starts in the sequence's start state, the steps run with their timing, and the result holds
// the signals' final values (summaries, as the action log writes them) for the test to compare
// with `sequence.expect`.
//
//   import { repro } from '@qatjs/toolchain/src/repro.js'
//   const r = await repro(new URL('../..', import.meta.url), bug)   // in a happy-dom test
//   expect(r.values).toEqual(bug.sequence.expect)
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { loadEnv } from './env.js'
import { relativeURL } from './paths.js'
import { instrument } from './transform.js'
import { bridgesOf } from './bridges.js'

/** the app's page entries (index.html's module scripts) */
function entries(/** @type {string} */ root) {
  const html = readFileSync(join(root, 'index.html'), 'utf8')
  return [...html.matchAll(/<script\b[^>]*type=["']module["'][^>]*src=["']\/?([^"':]+)["']/g)].map((m) => join(root, m[1]))
}

/**
 * The app as one recording ES module (cached by its sources' hash under node_modules/.qat/repro).
 * @param {string} root
 * @returns {Promise<string>} the bundle's path
 */
export async function bundleRecording(root) {
  root = resolve(root)
  const [{ build }, { compile, compileRoutes }] = await Promise.all([import('esbuild'), import('@qatjs/compiler')])
  const env = loadEnv(root, 'test', { command: 'build' })
  const hash = createHash('sha1')
  /** @type {import('esbuild').Plugin} */
  const qat = {
    name: 'qat-record',
    setup(b) {
      b.onLoad({ filter: /\.(css|scss|sass|svg|png|jpe?g|gif|webp|avif|woff2?)$/ }, () => ({ contents: 'export default ""', loader: 'js' }))
      b.onLoad({ filter: /\.(qx|tsx|jsx|m?js|ts)$/ }, (args) => {
        if (args.path.includes('node_modules') || !args.path.startsWith(root)) return null
        const src = readFileSync(args.path, 'utf8')
        hash.update(args.path).update(src)
        const path = relativeURL(root, args.path)
        if (/\.(qx|tsx|jsx)$/.test(args.path)) {
          const r = compile(src, { filename: args.path, scopeKey: path, record: path, extractCss: true, env: env.names, bridges: bridgesOf(args.path, src) })
          const errors = r.diagnostics.filter((d) => d.severity === 'error')
          if (errors.length) return { errors: errors.map((d) => ({ text: `${d.code} ${d.message}`, location: { file: args.path, line: d.line, column: d.col - 1 } })) }
          return { contents: r.code, loader: 'js', resolveDir: dirname(args.path) }
        }
        if (/(^|[\\/])routes\.[jt]s$/.test(args.path)) return { contents: compileRoutes(src, { filename: args.path, record: path }).code, loader: args.path.endsWith('.ts') ? 'ts' : 'js', resolveDir: dirname(args.path) }
        return { contents: instrument(src, path), loader: args.path.endsWith('.ts') ? 'ts' : 'js', resolveDir: dirname(args.path) }
      })
    },
  }
  /** @type {Record<string, string>} */
  const define = { 'import.meta.env': JSON.stringify({ ...env.client, BASE_URL: '/', DEV: false, PROD: true, MODE: 'test' }), 'import.meta.env.DEV': 'false', 'import.meta.env.BASE_URL': '"/"', 'process.env.NODE_ENV': '"test"' }
  // @qatjs/devtools first (it sees every registration), its replay, then the page's entries
  // (then, with locales/, the catalogs — a build's, in one piece — before the app imports @qatjs/core/i18n)
  const { i18nPrelude } = await import('./i18n.js')
  const stdin = ["import '@qatjs/devtools'", "import '@qatjs/devtools/replay'", i18nPrelude(root), ...entries(root).map((f) => `await import(${JSON.stringify('./' + relative(root, f).replace(/\\/g, '/'))})`)].join('\n')
  const r = await build({ stdin: { contents: stdin, resolveDir: root, sourcefile: 'repro-entry.js' }, bundle: true, format: 'esm', platform: 'browser', target: 'es2022', write: false, plugins: [qat], define, logLevel: 'silent' })
  const dir = join(root, 'node_modules/.qat/repro')
  mkdirSync(dir, { recursive: true })
  const file = join(dir, hash.digest('hex').slice(0, 12) + '-' + process.pid + '-' + Date.now().toString(36) + '.mjs')
  writeFileSync(file, r.outputFiles[0].text)
  return file
}

/**
 * Replay `bug` (a report: `snapshot` v1 with a `sequence`, or a `sequence` v1) against the app at
 * `root`, in the current happy-dom document.
 * @param {string | URL} root
 * @param {any} bug
 * @param {{ timing?: 'recorded' | 'fast' }} [o]
 * @returns {Promise<{ values: Record<string, unknown>, errors: string[], missing?: { step: number, target: string }, done: number }>}
 */
export async function repro(root, bug, o = {}) {
  root = typeof root === 'string' ? resolve(root) : fileURLToPath(root)
  const seq = bug.sequence ?? bug
  const G = /** @type {any} */ (globalThis)
  if (typeof document === 'undefined') throw new Error('repro(): run it in a happy-dom (or jsdom) test: // @vitest-environment happy-dom')
  // the page: index.html's body, at the sequence's URL, in its start state
  const html = readFileSync(join(root, 'index.html'), 'utf8')
  document.body.innerHTML = /<body[^>]*>([\s\S]*?)<\/body>/i.exec(html)?.[1].replace(/<script[\s\S]*?<\/script>/gi, '') ?? ''
  history.replaceState(null, '', seq.start?.url ?? seq.url ?? '/')
  // (a fresh @qatjs/devtools for this bundle: it installs itself when these are free)
  delete G.__qat_devtools
  delete G.__qat_dev_reg
  if (seq.start) G.__qat_restore = seq.start
  else delete G.__qat_restore
  const file = await bundleRecording(root)
  /** @type {string[]} */ const errors = []
  try {
    await import(/* @vite-ignore */ pathToFileURL(file).href)
    const dt = G.__qat_devtools
    const off = dt.onErrorEntry((/** @type {any} */ e) => errors.push(e.message))
    await dt.ready
    const ids = Object.keys(seq.expect ?? {})
    const before = Math.max(0, ...dt.actions().map((/** @type {any} */ e) => e.seq))
    const r = await dt.replay(seq, { noRestore: true, continueOnError: true, timing: o.timing ?? 'recorded' })
    off()
    // a signal whose instance is gone by the end (a page navigated away from, as `expect` was
    // recorded) has no live value: what the replay last wrote to it is its final value
    /** @type {Record<string, unknown>} */ const written = {}
    for (const e of dt.actions()) if (e.seq > before && ids.includes(e.signal) && 'value' in e) written[e.signal] = e.value
    return { done: r.done, values: { ...written, ...dt.values(ids) }, errors, ...(r.missing ? { missing: r.missing } : {}) }
  } finally {
    if (!process.env.QAT_KEEP_OUT && existsSync(file)) (await import('node:fs')).rmSync(file, { force: true })
  }
}
