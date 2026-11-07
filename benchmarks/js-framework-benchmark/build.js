// Builds each implementation into build/<framework>/ (minified production bundles). The Qat apps get
// the core `qatjs compress` would ship them (core trimming, additions §6.2): a first pass reads what
// they use of the runtime, the build then takes the core from qat/dist/units with only those units
// (`--full-core`: the whole core, as before).
import { transformAsync } from '@babel/core'
import { build } from 'esbuild'
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { relative } from 'node:path'
import { catalogue, decide, fullDefine, scanModule } from '../../packages/toolchain/src/units.js'

const require = createRequire(import.meta.url)
const solid = {
  name: 'solid',
  setup(b) {
    b.onLoad({ filter: /\.jsx$/ }, async (args) => {
      const src = readFileSync(args.path, 'utf8')
      const r = await transformAsync(src, { filename: args.path, presets: [[require.resolve('babel-preset-solid'), {}]] })
      return { contents: r.code, loader: 'js' }
    })
  },
}
// .qx (Phase 2) and Qat .tsx (Phase 2b) files are compiled by @qatjs/compiler (`options`: more
// compile options — qat-qx-10a-off turns every Phase 10a output optimization off)
const qxWith = (options = {}) => ({
  name: 'qx',
  setup(b) {
    b.onLoad({ filter: /\.(qx|tsx)$/ }, async (args) => {
      const { compile } = await import('@qatjs/compiler')
      const r = compile(readFileSync(args.path, 'utf8'), { filename: args.path, ...options })
      const errors = r.diagnostics.filter((d) => d.severity === 'error')
      if (errors.length) return { errors: errors.map((d) => ({ text: `${d.code} ${d.message}`, location: { file: args.path, line: d.line, column: d.col - 1 } })) }
      scan?.(r.code, args.path, r.map)
      return { contents: r.code, loader: 'js', resolveDir: args.path.replace(/\/[^/]*$/, '') }
    })
    b.onLoad({ filter: /[\\/]src[\\/].*\.js$/ }, (args) => {
      const code = readFileSync(args.path, 'utf8')
      scan?.(code, args.path)
      return { contents: code, loader: 'js' }
    })
  },
})
const qx = qxWith()
/** the same .qx app with every Phase 10a optimization off: what each one changes, measured against it */
const OFF = { optimize: { snapshot: false, selector: false, effects: false, constState: false, constProps: false, inlineDerived: false } }

// core trimming: qat and qat/* from dist/units, with the unit flags of what the app uses
const cat = process.argv.includes('--full-core') ? null : catalogue(import.meta.dirname)
/** @type {((code: string, file: string, map?: any) => void) | null} */
let scan = null
const units = (define) => ({
  name: 'qat-units',
  setup(b) {
    b.onResolve({ filter: /^@qatjs\/core(\/.*)?$/ }, (args) => (cat.exports[args.path] ? { path: cat.exports[args.path] } : undefined))
    b.initialOptions.define = { ...b.initialOptions.define, ...define }
  },
})
const frameworks = { qat: 'src/qat/main.js', 'qat-qx': 'src/qat-qx/main.js', 'qat-qx-10a-off': 'src/qat-qx/main.js', 'qat-tsx': 'src/qat-tsx/main.js', 'qat-chunked': 'src/qat-chunked/main.js', solid: 'src/solid/main.jsx' }
mkdirSync('build', { recursive: true })
copyFileSync('src/shared/style.css', 'build/style.css')
for (const [name, entry] of Object.entries(frameworks)) {
  mkdirSync(`build/${name}`, { recursive: true })
  const own = name === 'qat-qx-10a-off' ? qxWith(OFF) : qx
  const options = {
    entryPoints: [entry],
    bundle: true,
    minify: true,
    // (QAT_BENCH_NAMES=1: identifiers kept, for heap.js's per-type split — never for timed runs)
    ...(process.env.QAT_BENCH_NAMES ? { minifyIdentifiers: false, keepNames: true } : {}),
    format: 'esm',
    outfile: `build/${name}/main.js`,
    conditions: ['browser', 'production'],
    define: { 'process.env.NODE_ENV': '"production"' },
    plugins: [solid, own],
    logLevel: 'warning',
  }
  let trimmed = null
  if (cat && name.startsWith('qat')) {
    const findings = []
    scan = (code, file, map) => findings.push(...scanModule(cat, code, { file: relative(import.meta.dirname, file), map }))
    await build({ ...options, write: false, plugins: [solid, own, units(fullDefine(cat))] })
    scan = null
    trimmed = decide(cat, findings)
    options.plugins = [solid, own, units(trimmed.define)]
  }
  await build(options)
  writeFileSync(`build/${name}/index.html`, readFileSync('src/shared/index.html', 'utf8').replace('__NAME__', name))
  console.log(name, readFileSync(`build/${name}/main.js`).length, 'bytes' + (trimmed ? `; core units: ${[...trimmed.kept.keys()].join(', ')}` : ''))
}
