// `qat compress` (main spec §9, Phase 4): the production build on Rolldown. `page()`/`remote()`
// boundaries are dynamic imports, so each becomes a chunk (the hook for `lazy()` is the same);
// qat and @qat/* are one shared chunk; minified, content-hashed; CSS extracted per chunk with the
// entry route's CSS inlined into index.html; a modulepreload manifest; dev-only code stripped.
import { createHash } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { basename, dirname, extname, join, relative, resolve } from 'node:path'
import { gzipSync } from 'node:zlib'
import { loadEnv } from './env.js'

const hash8 = (s) => createHash('sha256').update(s).digest('base64url').slice(0, 8)
const ASSET = /\.(svg|png|jpe?g|gif|webp|avif|woff2?|ttf|ico|txt)$/

/** the module scripts and stylesheets of index.html */
function htmlEntries(html) {
  const scripts = [...html.matchAll(/<script\b[^>]*type=["']module["'][^>]*src=["']([^"']+)["'][^>]*><\/script>/gi)].map((m) => ({ tag: m[0], src: m[1] }))
  const styles = [...html.matchAll(/<link\b[^>]*rel=["']?stylesheet["']?[^>]*href=["']([^"']+)["'][^>]*>/gi)].map((m) => ({ tag: m[0], href: m[1] }))
  return { scripts, styles }
}

export async function compress({ root = process.cwd(), out = 'dist', mode = 'production', sourcemap = false, analyze = false, log = console.log } = {}) {
  const t0 = performance.now()
  root = resolve(root)
  const outDir = resolve(root, out)
  const env = loadEnv(root, mode)
  const { compile, compileRoutes, checkEnv } = await import('@qat/compiler')
  const { css: processCSS, finish: finishCSS } = await import('./css.js')
  const { createPlugins } = await import('./plugins.js')
  const user = await createPlugins(root, { command: 'build', mode })
  const html = readFileSync(join(root, 'index.html'), 'utf8')
  const { scripts, styles } = htmlEntries(html)
  const input = Object.fromEntries(scripts.map((s, i) => [basename(s.src).replace(/\.\w+$/, '') + (i ? i : ''), join(root, s.src)]))
  const moduleCSS = new Map() // module id → its CSS
  const errors = []
  const fail = (file, ds) => errors.push(...ds.map((d) => `${relative(root, file)}:${d.line}:${d.col} ${d.code} ${d.message}`))

  const qat = {
    name: 'qat',
    async load(id) {
      const file = id.split('?')[0]
      if (/\.(css|scss|sass)$/.test(file)) {
        moduleCSS.set(file, await processCSS(readFileSync(file, 'utf8'), file, { root, build: true, plugins: user }))
        return { code: 'export default undefined', moduleSideEffects: true }
      }
      if (ASSET.test(file)) {
        const ref = this.emitFile({ type: 'asset', name: basename(file), source: readFileSync(file) })
        return `export default import.meta.ROLLUP_FILE_URL_${ref}`
      }
      let code = (await user.load(file)) ?? (existsSync(file) ? readFileSync(file, 'utf8') : null)
      if (code === null) return null
      if (/\.(qx|tsx|jsx)$/.test(file) || /\.qx\.(ts|js)$/.test(file)) {
        code = await preprocessStyle(code, file)
        const r = compile(code, { filename: file, env: env.names, extractCss: true })
        const bad = r.diagnostics.filter((d) => d.severity === 'error')
        if (bad.length) return fail(file, bad), 'export {}'
        if (r.css) moduleCSS.set(file, r.css)
        code = r.code
      } else if (/(^|[\\/])routes\.js$/.test(file)) {
        const bad = checkEnv(code, file, env.names)
        if (bad.length) return fail(file, bad), 'export {}'
        code = compileRoutes(code, { filename: file }).code
      } else if (/\.(m?js|ts)$/.test(file) && !file.includes('node_modules')) {
        const bad = checkEnv(code, file, env.names)
        if (bad.length) return fail(file, bad), 'export {}'
        if (file.endsWith('.ts')) return { code, moduleType: 'ts' }
      } else return null
      return { code, moduleType: 'js' }
    },
    async transform(code, id) {
      return (await user.transform(code, id.split('?')[0])) ?? null
    },
    // per chunk: its modules' CSS as one hashed file; a lazy chunk loads its own
    renderChunk(code, chunk) {
      const css = chunk.moduleIds.map((m) => moduleCSS.get(m.split('?')[0])).filter(Boolean).join('\n')
      if (!css) return null
      const name = `assets/${chunk.name}-${hash8(css)}.css`
      // (file names are not final yet here: keyed by the chunk's modules)
      chunkCSS.set(chunkKey(chunk), { name, css })
      if (chunk.isEntry) return null // inlined into index.html
      return `(function(h){if(!document.querySelector('link[href="'+h+'"]')){var l=document.createElement('link');l.rel='stylesheet';l.href=h;document.head.append(l)}})(${JSON.stringify('/' + name)});\n` + code
    },
  }
  const chunkCSS = new Map()
  const chunkKey = (c) => c.moduleIds.join('\n')
  const cssOf = (c) => chunkCSS.get(chunkKey(c))

  /** <style lang="scss|postcss"> and Tailwind @apply: preprocess before the compiler scopes it */
  async function preprocessStyle(code, file) {
    const m = /<style\b([^>]*)>([^]*?)<\/style>/.exec(code)
    if (!m || (!/lang=/.test(m[1]) && !m[2].includes('@apply'))) return code
    const lang = /lang=["']?(\w+)/.exec(m[1])?.[1]
    const css = await processCSS(m[2], file, { root, lang, build: true, plugins: user })
    return code.slice(0, m.index) + `<style${m[1].replace(/\s*lang=["']?\w+["']?/, '')}>${css}</style>` + code.slice(m.index + m[0].length)
  }

  rmSync(outDir, { recursive: true, force: true })
  const { rolldown } = await import('rolldown')
  const define = { 'import.meta.env': JSON.stringify(env.client) }
  for (const [k, v] of Object.entries(env.client)) define['import.meta.env.' + k] = JSON.stringify(v)
  const bundle = await rolldown({
    input,
    cwd: root,
    plugins: [...user.rollup, qat],
    platform: 'browser',
    transform: { define },
    resolve: { conditionNames: ['browser', 'import', 'module', 'default'] },
    logLevel: 'silent',
  })
  if (errors.length) throw new Error('qat compress: \n' + errors.join('\n'))
  const result = await bundle.write({
    dir: join(outDir, 'assets'),
    format: 'esm',
    minify: true,
    sourcemap: sourcemap === 'hidden' ? 'hidden' : !!sourcemap,
    entryFileNames: '[name]-[hash].js',
    chunkFileNames: '[name]-[hash].js',
    assetFileNames: '[name]-[hash][extname]',
    codeSplitting: { groups: [{ name: 'qat', test: /[\\/]node_modules[\\/](qat|@qat)[\\/]|[\\/]packages[\\/](qat|router|store|load|form|head)[\\/]/ }] },
  })
  await bundle.close()
  if (errors.length) throw new Error('qat compress: \n' + errors.join('\n'))

  const chunks = result.output.filter((o) => o.type === 'chunk')
  for (const { name, css } of chunkCSS.values()) {
    mkdirSync(dirname(join(outDir, name)), { recursive: true })
    writeFileSync(join(outDir, name), await finishCSS(css))
  }

  // index.html: hashed entry, modulepreload for what it imports, the entry route's CSS inlined, global sheets hashed
  let page = html
  const manifest = {}
  for (const c of chunks) manifest[c.facadeModuleId ? relative(root, c.facadeModuleId) : c.fileName] = { file: 'assets/' + c.fileName, imports: c.imports.map((i) => 'assets/' + i), dynamicImports: c.dynamicImports.map((i) => 'assets/' + i), css: cssOf(c)?.name }
  for (const s of scripts) {
    const chunk = chunks.find((c) => c.isEntry && c.facadeModuleId === join(root, s.src))
    if (!chunk) continue
    const preload = chunk.imports.map((i) => `<link rel="modulepreload" href="/assets/${i}">`).join('')
    const inline = cssOf(chunk)
    page = page.replace(s.tag, `${inline ? `<style>${await finishCSS(inline.css)}</style>` : ''}${preload}<script type="module" src="/assets/${chunk.fileName}"></script>`)
  }
  for (const st of styles) {
    if (/^\w+:/.test(st.href)) continue
    const file = join(root, st.href)
    if (!existsSync(file)) continue
    const css = await finishCSS(await processCSS(readFileSync(file, 'utf8'), file, { root, build: true, plugins: user }))
    const name = `assets/${basename(file, extname(file))}-${hash8(css)}.css`
    writeFileSync(join(outDir, name), css)
    page = page.replace(st.tag, st.tag.replace(st.href, '/' + name))
  }
  page = await user.html(page, '/')
  writeFileSync(join(outDir, 'index.html'), page)
  writeFileSync(join(outDir, 'manifest.json'), JSON.stringify(manifest, null, 2))
  // public/ is copied as it is
  if (existsSync(join(root, 'public'))) copyDir(join(root, 'public'), outDir)

  const report = sizes(outDir, chunks, cssOf, manifest, root)
  const ms = performance.now() - t0
  log?.(`qat compress → ${relative(root, outDir) || '.'}/ in ${(ms / 1000).toFixed(2)} s: ${chunks.length} chunks, initial JS ${(report.initial / 1000).toFixed(2)} kB gzip`)
  if (analyze) log?.(analysis(report))
  return { ...report, ms, outDir }
}

/** gzip sizes per chunk, the initial route's JS, and which packages each chunk holds */
function sizes(outDir, chunks, cssOf, manifest, root) {
  const gz = (file) => gzipSync(readFileSync(join(outDir, 'assets', file))).length
  const rows = chunks.map((c) => ({
    file: c.fileName,
    entry: c.isEntry,
    route: c.facadeModuleId && !c.isEntry ? relative(root, c.facadeModuleId) : null,
    gzip: gz(c.fileName),
    css: cssOf(c)?.name ?? null,
    packages: [...new Set(c.moduleIds.map((m) => /node_modules[\\/]((?:@[^\\/]+[\\/])?[^\\/]+)|packages[\\/]([^\\/]+)[\\/]/.exec(m)).filter(Boolean).map((m) => (m[1] ?? (m[2] === 'qat' ? 'qat' : '@qat/' + m[2])).replace('\\', '/')))],
    imports: c.imports,
  }))
  const entry = rows.filter((r) => r.entry)
  const initialFiles = new Set(entry.flatMap((e) => [e.file, ...e.imports]))
  const initial = rows.filter((r) => initialFiles.has(r.file)).reduce((n, r) => n + r.gzip, 0)
  void manifest
  return { chunks: rows, initial }
}

function analysis({ chunks, initial }) {
  const lines = ['', 'chunk                                  gzip   route / packages']
  for (const c of [...chunks].sort((a, b) => b.gzip - a.gzip))
    lines.push(`${c.file.padEnd(38)} ${(c.gzip / 1000).toFixed(2).padStart(5)} kB  ${c.entry ? '(entry)' : c.route ?? '(shared)'}${c.packages.length ? '  ← ' + c.packages.join(', ') : ''}`)
  lines.push(`initial route JS: ${(initial / 1000).toFixed(2)} kB gzip`)
  return lines.join('\n')
}

function copyDir(from, to) {
  const { readdirSync, statSync } = require_fs()
  for (const n of readdirSync(from)) {
    const a = join(from, n)
    const b = join(to, n)
    if (statSync(a).isDirectory()) mkdirSync(b, { recursive: true }), copyDir(a, b)
    else copyFileSync(a, b)
  }
}
import * as fs from 'node:fs'
const require_fs = () => fs
