// `pnpm -C packages/vscode package` (or `vsix`): dist/qat-vscode-<version>.vsix, self-contained (nothing from the
// pnpm workspace is resolved at run time). What it holds:
//   dist/extension.cjs          the client, with vscode-languageclient           (build.mjs)
//   dist/server/server.mjs      @qatjs/language's server with the compiler, Volar  (build.mjs)
//   dist/types/qx-env.d.ts      the macro typings the compiler references
//   node_modules/oxc-parser (+ @oxc-project/types, the native binding of this platform)
//   node_modules/@qatjs/typescript-plugin   one CommonJS file; tsserver loads plugins from the
//                                         extension's node_modules by package name
//   node_modules/@qatjs/compiler            only qx-env.d.ts, which that plugin resolves
// The native binding makes it a platform package (vsce --target, this machine's platform).
// The extension is packaged from a staging folder with a package.json that lists only those
// packages, so vsce's own dependency walk (npm list) finds exactly them.
import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import { electronOxc } from './oxc-plugin.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const require = createRequire(import.meta.url)
const pkg = JSON.parse(readFileSync(join(here, 'package.json'), 'utf8'))
const stage = join(here, 'dist/vsix-stage')
const out = join(here, 'dist', `${pkg.name}-${pkg.version}.vsix`)
const target = `${process.platform === 'linux' && isMusl() ? 'alpine' : process.platform}-${process.arch}`

function isMusl() {
  try {
    return readFileSync('/usr/bin/ldd', 'utf8').includes('musl')
  } catch {
    return false
  }
}
const json = (file, value) => (mkdirSync(dirname(file), { recursive: true }), writeFileSync(file, JSON.stringify(value, null, 2) + '\n'))
const packageDir = (from, name) => dirname(createRequire(join(from, 'package.json')).resolve(`${name}/package.json`))

// 1. the extension and its server
execFileSync(process.execPath, ['build.mjs'], { cwd: here, stdio: 'inherit' })

rmSync(stage, { recursive: true, force: true })
mkdirSync(stage, { recursive: true })
for (const f of ['README.md', 'LICENSE', 'language-configuration.json', 'syntaxes', 'dist/extension.cjs', 'dist/server', 'dist/types']) cpSync(join(here, f), join(stage, f), { recursive: true })
// (the icon: @qatjs/brand's extension icon, 256 px — 9b B1)
cpSync(join(here, '../brand/png/extension-256.png'), join(stage, 'images/icon.png'))
// (the gutter marks, B6: an island's page, an invariant)
for (const g of ['gutter-island.svg', 'gutter-invariant.svg', 'file-light.svg', 'file-dark.svg']) cpSync(join(here, 'images', g), join(stage, 'images', g))

// 2. node_modules: oxc-parser with this platform's binding
const modules = join(stage, 'node_modules')
const oxc = dirname(require.resolve('oxc-parser/package.json'))
const oxcPkg = JSON.parse(readFileSync(join(oxc, 'package.json'), 'utf8'))
// (the .wasm files are for browsers and workerd)
cpSync(oxc, join(modules, 'oxc-parser'), { recursive: true, filter: (src) => !/\.wasm|workerd/.test(relative(oxc, src)) })
for (const dep of Object.keys(oxcPkg.dependencies ?? {})) cpSync(packageDir(oxc, dep), join(modules, dep), { recursive: true })
const bindings = Object.keys(oxcPkg.optionalDependencies ?? {}).filter((name) => {
  try {
    return !name.includes('wasm') && !!packageDir(oxc, name)
  } catch {
    return false
  }
})
if (!bindings.length) throw new Error(`no native oxc-parser binding installed for ${process.platform}-${process.arch}`)
for (const name of bindings) cpSync(packageDir(oxc, name), join(modules, name), { recursive: true })

// 3. the TypeScript server plugin as one CommonJS file. It is built from the plugin's sources with
// @qatjs/language's plugin module only: the package index also has `qatjs check`'s type checker,
// which loads `typescript` itself (tsserver gives the plugin its own TypeScript instead)
const tsPlugin = packageDir(here, '@qatjs/typescript-plugin')
const languageSrc = join(dirname(dirname(require.resolve('@qatjs/language/server'))), 'src')
await build({
  entryPoints: [join(tsPlugin, 'src/index.ts')],
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node20',
  outfile: join(modules, '@qatjs/typescript-plugin/index.cjs'),
  external: ['typescript', '@qatjs/compiler/qx-env.d.ts'],
  plugins: [electronOxc, { name: 'language-plugin-only', setup: (b) => b.onResolve({ filter: /^@qatjs\/language$/ }, () => ({ path: join(languageSrc, 'plugin.ts') })) }],
  // the bundled compiler computes a default path from import.meta.url at load; give it one
  define: { 'import.meta.url': '__qat_url' },
  banner: { js: "const __qat_url = require('node:url').pathToFileURL(__filename).href;" },
  logLevel: 'warning',
})
const pluginPkg = JSON.parse(readFileSync(join(tsPlugin, 'package.json'), 'utf8'))
json(join(modules, '@qatjs/typescript-plugin/package.json'), { name: pluginPkg.name, version: pluginPkg.version, license: pluginPkg.license, main: './index.cjs' })
const compiler = packageDir(dirname(dirname(require.resolve('@qatjs/language/server'))), '@qatjs/compiler')
const compilerPkg = JSON.parse(readFileSync(join(compiler, 'package.json'), 'utf8'))
cpSync(join(compiler, 'types/qx-env.d.ts'), join(modules, '@qatjs/compiler/types/qx-env.d.ts'))
json(join(modules, '@qatjs/compiler/package.json'), { name: compilerPkg.name, version: compilerPkg.version, license: compilerPkg.license, exports: { './qx-env.d.ts': './types/qx-env.d.ts' } })

// 4. the manifest: only what VS Code reads, and the packages above as its dependencies
const version = (dir) => JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')).version
const manifest = { ...pkg }
// (`private` keeps the workspace from publishing it to npm: the Marketplace's manifest has no use for it)
for (const k of ['scripts', 'devDependencies', 'dependencies', 'private']) delete manifest[k]
json(join(stage, 'package.json'), {
  ...manifest,
  files: ['dist', 'syntaxes', 'language-configuration.json', 'images', 'node_modules', 'LICENSE'],
  dependencies: {
    'oxc-parser': oxcPkg.version,
    '@qatjs/typescript-plugin': pluginPkg.version,
    '@qatjs/compiler': compilerPkg.version,
    ...Object.fromEntries(bindings.map((name) => [name, version(join(modules, name))])),
  },
})

// 5. vsce (dependencies: npm list in the staging folder)
mkdirSync(dirname(out), { recursive: true })
rmSync(out, { force: true })
// (vsce's own script, through node: node_modules/.bin/vsce is a .cmd shim on Windows)
const vsce = join(packageDir(here, '@vscode/vsce'), 'vsce')
execFileSync(process.execPath, [vsce, 'package', '--target', target, '--out', out], { cwd: stage, stdio: 'inherit' })
if (!existsSync(out)) throw new Error('vsce wrote no ' + out)
console.log(`${relative(process.cwd(), out)} (${target}): ${(statSync(out).size / 1024).toFixed(0)} kB`)
