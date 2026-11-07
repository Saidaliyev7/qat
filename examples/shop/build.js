// Builds the shop into dist/ (Phase 4's `qatjs compress` does this without a script): .qx and .tsx
// through @qatjs/compiler, routes.js through compileRoutes (split points, typed links, routes.d.ts),
// page() chunks, the global stylesheet and public/ copied.
import { compile, compileRoutes } from '@qatjs/compiler'
import { build } from 'esbuild'
import { copyFileSync, cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'

/** the stylesheets the components import (qat/ui's, copied into src/ui): one file, linked from index.html */
const sheets = new Set()
const qat = {
  name: 'qat',
  setup(b) {
    b.onLoad({ filter: /\.css$/ }, (args) => (sheets.add(args.path), { contents: '', loader: 'js' }))
    b.onLoad({ filter: /\.(qx|tsx)$/ }, (args) => {
      const r = compile(readFileSync(args.path, 'utf8'), { filename: args.path })
      const errors = r.diagnostics.filter((d) => d.severity === 'error')
      if (errors.length) return { errors: errors.map((d) => ({ text: `${d.code} ${d.message}`, location: { file: args.path, line: d.line, column: d.col - 1 } })) }
      return { contents: r.code, loader: 'js', resolveDir: dirname(args.path) }
    })
    b.onLoad({ filter: /[\\/]routes\.js$/ }, (args) => {
      const r = compileRoutes(readFileSync(args.path, 'utf8'), { filename: args.path })
      writeFileSync(args.path.replace(/\.js$/, '.d.ts'), r.dts)
      return { contents: r.code, loader: 'js', resolveDir: dirname(args.path) }
    })
  },
}

rmSync('dist', { recursive: true, force: true })
const result = await build({
  entryPoints: ['src/main.js'],
  bundle: true,
  splitting: true,
  format: 'esm',
  minify: true,
  outdir: 'dist/assets',
  entryNames: '[name]-[hash]',
  chunkNames: 'chunk-[hash]',
  metafile: true,
  plugins: [qat],
  define: { 'import.meta.env.BASE_URL': '"/"', 'import.meta.env.DEV': 'false' }, // (qatjs dev and qatjs compress set it: the path the app is served from)
  logLevel: 'warning',
})
mkdirSync('dist/src', { recursive: true })
copyFileSync('src/global.css', 'dist/src/global.css')
writeFileSync('dist/src/ui.css', [...sheets].map((f) => readFileSync(f, 'utf8')).join('\n'))
cpSync('public', 'dist', { recursive: true }) // (served at the root, as qatjs dev and qatjs compress do)
const main = Object.keys(result.metafile.outputs).find((o) => result.metafile.outputs[o].entryPoint === 'src/main.js')
// @qatjs/core/i18n: the catalogs ICU compiled, one file per locale, registered on its protocol before the
// app runs (`qatjs compress` splits them per chunk; this build keeps one file a locale)
const { readLocales } = await import('@qatjs/toolchain/src/bundle/locale.js')
const { compileDictionary } = await import('@qatjs/toolchain/src/icu.js')
const files = {}
mkdirSync('dist/assets/i18n', { recursive: true })
for (const [l, d] of Object.entries(readLocales('.') ?? {})) {
  writeFileSync(`dist/assets/i18n/${l}.json`, JSON.stringify({ locale: l, messages: compileDictionary(d).messages }))
  files[l] = [`/assets/i18n/${l}.json`, '']
}
const boot = `<script>globalThis.__qat_i18n = [[location.origin + '/', ${JSON.stringify(files)}]]</script>`
const link = '<link rel="stylesheet" href="/src/ui.css" />'
writeFileSync('dist/index.html', readFileSync('index.html', 'utf8').replace('/src/main.js', '/' + main.replace(/^dist\//, '')).replace('</head>', link + boot + '</head>'))
writeFileSync('dist/meta.json', JSON.stringify(result.metafile))
console.log('built', Object.keys(result.metafile.outputs).filter((o) => o.endsWith('.js')).length, 'chunks')
