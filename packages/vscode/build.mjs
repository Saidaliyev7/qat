// The extension host loads extensions with require(): one CommonJS bundle. The language server is
// a separate process: @qatjs/language's server bundled as one ES module (workspace packages, Volar,
// vscode-languageserver), with only oxc-parser (native) and TypeScript (VS Code's, through tsdk)
// left outside. The compiler finds its macro typings next to the bundle: dist/types/qx-env.d.ts.
import { build } from 'esbuild'
import { cpSync, mkdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { electronOxc } from './oxc-plugin.mjs'

const require = createRequire(import.meta.url)
const server = require.resolve('@qatjs/language/server') // (dist/server.js)
const language = dirname(dirname(server))
const compiler = dirname(createRequire(join(language, 'package.json')).resolve('@qatjs/compiler/package.json'))

await build({
  entryPoints: ['src/extension.ts'],
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node20',
  outfile: 'dist/extension.cjs',
  external: ['vscode'],
  sourcemap: true,
  logLevel: 'warning',
})

await build({
  entryPoints: [server],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
  outfile: 'dist/server/server.mjs',
  external: ['typescript'],
  plugins: [electronOxc],
  // CommonJS dependencies inside an ES module call require() for Node's built-ins
  banner: { js: "import { createRequire as __qatRequire } from 'node:module'; const require = __qatRequire(import.meta.url);" },
  logLevel: 'warning',
})
mkdirSync('dist/types', { recursive: true })
cpSync(join(compiler, 'types/qx-env.d.ts'), 'dist/types/qx-env.d.ts')

// the Explain webview (B6): qat/ui's tokens and the components it uses, and its own few rules
const ui = dirname(require.resolve('@qatjs/ui/package.json'))
mkdirSync('dist/webview', { recursive: true })
cpSync(join(ui, 'theme/tokens.css'), 'dist/webview/tokens.css')
for (const [from, to] of [['_core/core.css', 'core.css'], ['badge/badge.css', 'badge.css'], ['table/table.css', 'table.css']]) cpSync(join(ui, 'components', from), 'dist/webview/' + to)
cpSync('src/explain.css', 'dist/webview/explain.css')
