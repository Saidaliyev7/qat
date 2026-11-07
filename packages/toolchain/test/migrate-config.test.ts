// `qatjs migrate --config` (Phase 7b): a webpack, Vite or Create React App config onto Qat's
// conventions — each section mapped (index.html, package.json#imports, .env, --proxy,
// qat.federate.js, package.json#qat) or marked manual; the config removed only when every section
// mapped. On examples/migrate/webpack-dashboard (a realistic webpack 5 config) and small fixtures.
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { migrateConfig } from '../src/migrate-config.js'
import { ownImports } from '../src/modules.js'
import { validate } from '@qatjs/schemas'

const out = join(process.cwd(), 'packages/toolchain/test/.out/migrate-config')
const fixture = (name: string, files: Record<string, string>) => {
  const dir = join(out, name)
  rmSync(dir, { recursive: true, force: true })
  for (const [f, text] of Object.entries(files)) mkdirSync(dirname(join(dir, f)), { recursive: true }), writeFileSync(join(dir, f), text)
  return dir
}
const read = (dir: string, f: string) => readFileSync(join(dir, f), 'utf8')
const statusOf = (r: any, section: string) => r.sections.find((s: any) => s.section === section)?.status

describe('webpack: examples/migrate/webpack-dashboard', () => {
  const copy = () => {
    const dir = join(out, 'dashboard')
    rmSync(dir, { recursive: true, force: true })
    cpSync(join(process.cwd(), 'examples/migrate/webpack-dashboard'), dir, { recursive: true })
    return dir
  }

  it('every section a row: 26 of 29 mapped, the 3 manual ones say what to do', async () => {
    const r = await migrateConfig(copy(), { config: 'webpack.config.js', dry: true })
    expect(r).toMatchObject({ $schema: 'https://qat.dev/schema/migrate-config/v1.json', version: 1, tool: 'webpack', mapped: 26, total: 29, manual: 3, removed: false, kept: true })
    // (the --json output, as @qatjs/schemas describes it)
    expect(validate(JSON.parse(JSON.stringify(r)))).toEqual([])
    expect(r.sections.filter((s) => s.status === 'manual').map((s) => s.section)).toEqual(['module.rules /\\.svg$/', 'plugins SentryWebpackPlugin', 'performance'])
    for (const s of r.sections.filter((s) => s.status === 'manual')) expect(s.note).toBeTruthy()
    expect(statusOf(r, 'optimization')).toBe('convention')
    expect(statusOf(r, 'plugins ModuleFederationPlugin')).toBe('mapped')
    // (a dry run writes nothing)
    expect(existsSync(join(out, 'dashboard/index.html'))).toBe(false)
  })

  it('writes index.html, package.json#imports and scripts, .env and qat.federate.js; rewrites the sources; keeps the config', async () => {
    const dir = copy()
    const r = await migrateConfig(dir, { config: 'webpack.config.js' })
    expect(r.written).toEqual(['index.html', 'public/index.html (removed: it is index.html now)', 'package.json', '.env', 'qat.federate.js'])
    // entry: the template with its title and the entry's module script
    const html = read(dir, 'index.html')
    expect(html).toContain('<title>Dashboard</title>')
    expect(html).toContain('<script type="module" src="/src/index.jsx"></script>')
    expect(existsSync(join(dir, 'public/index.html'))).toBe(false)
    expect(existsSync(join(dir, 'public/robots.txt'))).toBe(true)
    // alias → imports; proxy, port → the dev script; devtool → the compress script
    const pkg = JSON.parse(read(dir, 'package.json'))
    expect(pkg.imports).toEqual({ '#src/*': './src/*', '#components/*': './src/components/*' })
    expect(pkg.scripts).toEqual({ start: 'qatjs dev --port 3000 --proxy /api=http://localhost:8080', build: 'qatjs compress --sourcemap' })
    // define → .env
    expect(read(dir, '.env')).toContain('PUBLIC_API_URL=https://api.example.com\nPUBLIC_APP_VERSION=2.4.0\n')
    // Module Federation → qat.federate.js (React is the migration's; qat is always shared)
    const fed = await import(join(dir, 'qat.federate.js') + '?t=' + Date.now())
    expect(fed.default).toEqual({ name: 'dashboard', remotes: { reports: 'https://reports.example.com/qat.json' }, shared: ['date-fns'] })
    // the sources: aliases with their files' extensions, define reads as import.meta.env
    expect(read(dir, 'src/index.jsx')).toContain("import App from '#src/App.jsx'\nimport '#src/styles/app.scss'")
    expect(read(dir, 'src/App.jsx')).toContain("import Chart from '#components/Chart.jsx'")
    expect(read(dir, 'src/App.jsx')).toContain('fetch(`${import.meta.env.PUBLIC_API_URL}/api/points`)')
    expect(read(dir, 'src/App.jsx')).toContain('v{import.meta.env.PUBLIC_APP_VERSION}')
    expect(r.rewritten).toEqual({ 'src/App.jsx': 3, 'src/index.jsx': 2 })
    expect(existsSync(join(dir, 'webpack.config.js'))).toBe(true)
    // and qatjs dev's import map serves the aliases
    expect(ownImports(dir)).toEqual({ '#src/': '/src/', '#components/': '/src/components/' })
  })
})

describe('webpack: removed only when everything mapped', () => {
  it('a config with nothing manual goes', async () => {
    const dir = fixture('webpack-all', {
      'package.json': JSON.stringify({ name: 'a', scripts: { start: 'webpack serve', build: 'webpack' } }),
      'webpack.config.js': `const path = require('path')\nconst HtmlWebpackPlugin = require('html-webpack-plugin')\nmodule.exports = (env, argv) => ({\n  entry: './src/main.js',\n  output: { path: path.resolve(__dirname, 'dist'), filename: '[name].[contenthash].js' },\n  module: { rules: [{ test: /\\.css$/, use: ['style-loader', 'css-loader'] }] },\n  plugins: [new HtmlWebpackPlugin({ title: 'A' })],\n  devServer: { proxy: { '/api': 'http://localhost:9000' } },\n  optimization: { splitChunks: { chunks: 'all' } },\n})\n`,
      'src/main.js': "import './a.css'\n",
      'src/a.css': 'a { color: red }\n',
    })
    const r = await migrateConfig(dir, { config: 'webpack.config.js' })
    expect(r).toMatchObject({ mapped: 6, total: 6, removed: true })
    expect(existsSync(join(dir, 'webpack.config.js'))).toBe(false)
    expect(read(dir, 'index.html')).toContain('<title>A</title>')
    expect(read(dir, 'index.html')).toContain('<script type="module" src="/src/main.js"></script>')
    expect(JSON.parse(read(dir, 'package.json')).scripts).toEqual({ start: 'qatjs dev --proxy /api=http://localhost:9000', build: 'qatjs compress' })
  })

  it('the config is read, never run', async () => {
    const dir = fixture('webpack-side-effect', {
      'package.json': '{}',
      'webpack.config.js': `require('fs').writeFileSync(__dirname + '/ran', 'x')\nmodule.exports = { entry: './src/i.js', mode: 'production' }\n`,
      'src/i.js': '',
    })
    await migrateConfig(dir, { config: 'webpack.config.js', dry: true })
    expect(existsSync(join(dir, 'ran'))).toBe(false)
  })
})

describe('Vite', () => {
  it('plugins: React’s goes, others to package.json#qat.plugins; alias, define, proxy, build', async () => {
    const dir = fixture('vite', {
      'package.json': JSON.stringify({ name: 'v', scripts: { dev: 'vite', build: 'vite build', test: 'vitest' } }),
      'index.html': '<!doctype html><html><head><title>V</title></head><body><div id="root"></div><script type="module" src="/src/main.tsx"></script></body></html>',
      'vite.config.ts': `import { defineConfig } from 'vite'\nimport react from '@vitejs/plugin-react'\nimport icons from 'unplugin-icons/vite'\nimport { fileURLToPath } from 'node:url'\n\nexport default defineConfig(({ mode }) => ({\n  plugins: [react(), icons({ compiler: 'jsx' })],\n  resolve: { alias: [{ find: '~', replacement: '/src' }, { find: '@', replacement: fileURLToPath(new URL('./src', import.meta.url)) }] },\n  define: { __BUILD__: JSON.stringify('42') },\n  server: { port: 4000, proxy: { '/api': { target: 'http://localhost:3001', rewrite: (p) => p.replace(/^\\/api/, '') }, '/ws': 'ws://localhost:3002' } },\n  build: { outDir: 'build', sourcemap: true, rollupOptions: { output: { manualChunks: { vendor: ['react'] } } } },\n}))\n`,
      'src/main.tsx': "import { thing } from '~/thing.ts'\nconsole.log(thing, __BUILD__)\n",
      'src/thing.ts': 'export const thing = 1\n',
    })
    const r = await migrateConfig(dir, { config: 'vite.config.ts' })
    expect(r.tool).toBe('vite')
    expect(statusOf(r, 'plugins @vitejs/plugin-react')).toBe('convention')
    expect(statusOf(r, 'plugins unplugin-icons/vite')).toBe('mapped')
    expect(statusOf(r, 'resolve.alias @')).toBe('manual') // (not a literal path: fileURLToPath(…))
    expect(statusOf(r, 'server.proxy /api')).toBe('manual') // (a rewrite)
    expect(statusOf(r, 'build.rollupOptions')).toBe('convention')
    expect(r.removed).toBe(false)
    const pkg = JSON.parse(read(dir, 'package.json'))
    expect(pkg.qat.plugins).toEqual([['unplugin-icons/vite', { compiler: 'jsx' }]])
    expect(pkg.scripts).toEqual({ dev: 'qatjs dev --port 4000 --proxy /ws=ws://localhost:3002', build: 'qatjs compress --out build --sourcemap', test: 'vitest' })
    expect(read(dir, 'src/main.tsx')).toBe("import { thing } from '#src/thing.ts'\nconsole.log(thing, import.meta.env.PUBLIC_BUILD)\n")
    expect(read(dir, '.env')).toContain('PUBLIC_BUILD=42')
  })

  it('federation through the Vite plugin, base; and the file goes when all mapped', async () => {
    const dir = fixture('vite-fed', {
      'package.json': JSON.stringify({ name: 'w' }),
      'index.html': '<!doctype html><html><head></head><body><script type="module" src="/src/main.js"></script></body></html>',
      'vite.config.js': `import react from '@vitejs/plugin-react'\nimport federation from '@originjs/vite-plugin-federation'\nexport default {\n  base: '/app/',\n  plugins: [react(), federation({ name: 'widgets', filename: 'remoteEntry.js', exposes: { './Rating': './src/Rating.jsx' }, shared: ['react'] })],\n}\n`,
      'src/main.js': '',
    })
    const r = await migrateConfig(dir, { config: 'vite.config.js' })
    expect(r).toMatchObject({ mapped: 3, total: 3, removed: true })
    expect(existsSync(join(dir, 'vite.config.js'))).toBe(false)
    expect(read(dir, 'qat.federate.js')).toContain('"./Rating": "./src/Rating.jsx"')
    expect(JSON.parse(read(dir, 'package.json')).qat).toEqual({ base: '/app/' })
  })
})

describe('Create React App (react-scripts: no config file of its own)', () => {
  it('its conventions: public/index.html, REACT_APP_* → PUBLIC_*, baseUrl imports, proxy', async () => {
    const dir = fixture('cra', {
      'package.json': JSON.stringify({ name: 'c', homepage: 'https://example.com/shop', proxy: 'http://localhost:4000', scripts: { start: 'react-scripts start', build: 'react-scripts build' } }),
      'tsconfig.json': JSON.stringify({ compilerOptions: { baseUrl: 'src' } }),
      '.env': 'REACT_APP_API=https://api.example.com\n',
      'public/index.html': '<!DOCTYPE html><html><head><link rel="icon" href="%PUBLIC_URL%/favicon.ico" /><title>C</title></head><body><div id="root"></div></body></html>',
      'src/index.tsx': "import { api } from 'services/api'\nconsole.log(api, process.env.REACT_APP_API)\n",
      'src/services/api.ts': 'export const api = 1\n',
    })
    const r = await migrateConfig(dir, { config: 'react-scripts' })
    expect(r.tool).toBe('react-scripts')
    expect(r.sections.filter((s) => s.status === 'manual').map((s) => s.section)).toEqual(['proxy (package.json)'])
    expect(read(dir, 'index.html')).toContain('<link rel="icon" href="/favicon.ico" />')
    expect(read(dir, 'index.html')).toContain('<script type="module" src="/src/index.tsx"></script>')
    expect(read(dir, '.env')).toBe('PUBLIC_API=https://api.example.com\n')
    expect(read(dir, 'src/index.tsx')).toBe("import { api } from '#services/api.ts'\nconsole.log(api, import.meta.env.PUBLIC_API)\n")
    const pkg = JSON.parse(read(dir, 'package.json'))
    expect(pkg.imports).toEqual({ '#services/*': './src/services/*' })
    expect(pkg.qat).toEqual({ base: '/shop/' })
    expect(pkg.scripts).toEqual({ start: 'qatjs dev --proxy /api=http://localhost:4000', build: 'qatjs compress' })
  })

  it('an unknown config file is an error that names it', async () => {
    const dir = fixture('none', { 'package.json': '{}' })
    await expect(migrateConfig(dir, { config: 'webpack.config.js' })).rejects.toThrow(/webpack\.config\.js not found/)
  })
})
