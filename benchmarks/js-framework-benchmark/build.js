// Builds each implementation into build/<framework>/ (minified production bundles).
import { transformAsync } from '@babel/core'
import { build } from 'esbuild'
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'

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
const frameworks = { qat: 'src/qat/main.js', solid: 'src/solid/main.jsx' }
mkdirSync('build', { recursive: true })
copyFileSync('src/shared/style.css', 'build/style.css')
for (const [name, entry] of Object.entries(frameworks)) {
  mkdirSync(`build/${name}`, { recursive: true })
  await build({
    entryPoints: [entry],
    bundle: true,
    minify: true,
    format: 'esm',
    outfile: `build/${name}/main.js`,
    conditions: ['browser', 'production'],
    define: { 'process.env.NODE_ENV': '"production"' },
    plugins: [solid],
    logLevel: 'warning',
  })
  writeFileSync(`build/${name}/index.html`, readFileSync('src/shared/index.html', 'utf8').replace('__NAME__', name))
  console.log(name, readFileSync(`build/${name}/main.js`).length, 'bytes')
}
