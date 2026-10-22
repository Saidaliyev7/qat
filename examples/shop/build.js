// Builds the shop into dist/ (Phase 4's `qat compress` does this without a script): .qx and .tsx
// through @qat/compiler, routes.js through compileRoutes (split points, typed links, routes.d.ts),
// page() chunks, the global stylesheet and public/ copied.
import { compile, compileRoutes } from '@qat/compiler'
import { build } from 'esbuild'
import { copyFileSync, cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'

const qat = {
  name: 'qat',
  setup(b) {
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
  define: { 'import.meta.env.BASE_URL': '"/"', 'import.meta.env.DEV': 'false' }, // (qat dev and qat compress set it: the path the app is served from)
  logLevel: 'warning',
})
mkdirSync('dist/src', { recursive: true })
copyFileSync('src/global.css', 'dist/src/global.css')
cpSync('public', 'dist', { recursive: true }) // (served at the root, as qat dev and qat compress do)
const main = Object.keys(result.metafile.outputs).find((o) => result.metafile.outputs[o].entryPoint === 'src/main.js')
writeFileSync('dist/index.html', readFileSync('index.html', 'utf8').replace('/src/main.js', '/' + main.replace(/^dist\//, '')))
writeFileSync('dist/meta.json', JSON.stringify(result.metafile))
console.log('built', Object.keys(result.metafile.outputs).filter((o) => o.endsWith('.js')).length, 'chunks')
