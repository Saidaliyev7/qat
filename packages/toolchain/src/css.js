// Stylesheets (additions §5.3): `<style lang="scss">` through `sass-embedded` (optional: a clear
// error names it when it is missing), `lang="postcss"` through the project's postcss config, Tailwind
// `@apply` (v4, no `@reference` needed: it is injected) — all before scoping, so mixins and nesting
// scope correctly. `qatjs compress` always finishes with Lightning CSS (minify, prefixes from the
// project's browserslist).
import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

import { packageDir } from './modules.js'

/** an optional dependency, from the project's own node_modules only (not NODE_PATH or global folders) */
function fromProject(/** @type {string} */ root, /** @type {string} */ id) {
  if (!packageDir(id.replace(/^((?:@[^/]+\/)?[^/]+).*$/, '$1'), root)) throw Object.assign(new Error(`Cannot find ${id} from ${root}`), { code: 'MODULE_NOT_FOUND' })
  return createRequire(join(root, 'package.json')).resolve(id)
}
const importFrom = async (/** @type {string} */ root, /** @type {string} */ id) => import(pathToFileURL(fromProject(root, id)).href)

export class CSSError extends Error {}

/** preprocess one stylesheet (or a component's <style>) */
/**
 * @param {string} text
 * @param {string} file
 * @param {import('./types').CssOptions} [options]
 * @returns {Promise<string>}
 */
export async function css(text, file, { root = process.cwd(), lang = /\.(scss|sass)$/.exec(file)?.[1], plugins } = {}) {
  let out = text
  if (lang === 'scss' || lang === 'sass') {
    let sass
    try {
      sass = await importFrom(root, 'sass-embedded')
    } catch {
      throw new CSSError(`${file}: <style lang="${lang}"> needs the optional dependency sass-embedded (npm i -D sass-embedded)`)
    }
    // (a package's stylesheet by its name — `@use '@angular/material' as mat` — from the project's
    // node_modules, as the Angular CLI and webpack's sass-loader find it; `pkg:` URLs too, 14 D ng-matero)
    const S = sass.compileStringAsync ? sass : sass.default
    try {
      out = (await S.compileStringAsync(out, { syntax: lang === 'sass' ? 'indented' : 'scss', loadPaths: [dirname(file), join(root, 'node_modules')], url: pathToFileURL(file), ...(S.NodePackageImporter ? { importers: [new S.NodePackageImporter(root)] } : {}) })).css
    } catch (e) {
      // (Sass's own message, with its excerpt: not a crash with the compiler's stack)
      throw new CSSError(`${file}: ${String(/** @type {any} */ (e)?.sassMessage ?? /** @type {any} */ (e)?.message ?? e)}${/** @type {any} */ (e)?.span ? ` (line ${/** @type {any} */ (e).span.start.line + 1})` : ''}`)
    }
  } else if (lang === 'postcss') out = await postcss(root, out, file)
  if (out.includes('@apply')) out = await tailwindApply(root, out, file)
  if (plugins) out = await plugins.css(out, file)
  return out
}

/**
 * A component's `<style lang="scss|postcss">` (or one using `@apply`): preprocessed to plain CSS in
 * place, before the compiler scopes it (B6), so nesting and mixins scope correctly. Line count is
 * kept where the output allows it (source maps of the module's code are unaffected either way).
 */
/**
 * @param {string} code
 * @param {string} file
 * @param {import('./types').CssOptions} opts
 * @returns {Promise<string>}
 */
export async function preprocessStyle(code, file, opts) {
  const m = /<style\b([^>]*)>([^]*?)<\/style>/.exec(code)
  if (!m || (!/\blang=/.test(m[1]) && !m[2].includes('@apply'))) return code
  const lang = /\blang=["']?(\w+)/.exec(m[1])?.[1]
  if (lang && !['scss', 'sass', 'postcss', 'css'].includes(lang)) throw new CSSError(`${file}: <style lang="${lang}"> is not supported (scss, sass, postcss)`)
  const out = await css(m[2], file, { ...opts, lang })
  return code.slice(0, m.index) + `<style${m[1].replace(/\s*\blang=["']?\w+["']?/, '')}>${out}</style>` + code.slice(m.index + m[0].length)
}

async function postcss(/** @type {string} */ root, /** @type {string} */ text, /** @type {string} */ file) {
  const config = ['postcss.config.js', 'postcss.config.mjs', 'postcss.config.cjs'].map((f) => join(root, f)).find(existsSync)
  if (!config) throw new CSSError(`${file}: <style lang="postcss"> needs a postcss.config.js in the project`)
  const pc = (await importFrom(root, 'postcss')).default
  const conf = (await import(pathToFileURL(config).href)).default
  const list = Array.isArray(conf.plugins)
    ? conf.plugins
    : await Promise.all(Object.entries(conf.plugins ?? {}).map(async ([name, opts]) => (await importFrom(root, name)).default(opts)))
  return (await pc(list).process(text, { from: file })).css
}

/** `@apply` with Tailwind v4: compiled against the project's Tailwind (the reference is injected) */
async function tailwindApply(/** @type {string} */ root, /** @type {string} */ text, /** @type {string} */ file) {
  let tw
  try {
    tw = await importFrom(root, 'tailwindcss')
  } catch {
    return text // no Tailwind: leave @apply to whatever processes the CSS later
  }
  const req = { resolve: (/** @type {string} */ id) => fromProject(root, id) }
  const compiler = await (tw.compile ?? tw.default.compile)('@reference "tailwindcss";\n' + text, {
    base: dirname(file),
    loadStylesheet: async (/** @type {string} */ id, /** @type {any} */ base) => {
      const path = id === 'tailwindcss' ? req.resolve('tailwindcss/index.css') : id.startsWith('.') ? resolve(base, id) : req.resolve(id)
      return { path, base: dirname(path), content: readFileSync(path, 'utf8') }
    },
  })
  // (the license banner belongs to the stylesheet that imports Tailwind, not to every component)
  return compiler.build([]).replace(/^\/\*! tailwindcss[^*]*\*\/\s*/, '')
}

/**
 * What browserslist reads for `root`, as text: its environment and the first folder, from `root`
 * up, that holds a config (`.browserslistrc`, `browserslist`, a package.json with the key). The
 * incremental cache's fingerprint holds it, and the targets below are remembered by it: finished
 * CSS is for these browsers, wherever the list is written (D351 — a monorepo's one .browserslistrc
 * above the app, changed, left every later build with the old browsers' CSS).
 * @param {string} root
 */
export function browsersKey(root) {
  const env = process.env
  const parts = [env.BROWSERSLIST ?? '', env.BROWSERSLIST_ENV ?? '', env.NODE_ENV ?? '', env.BROWSERSLIST_CONFIG ?? '']
  const text = (/** @type {string} */ f) => {
    try {
      return readFileSync(f, 'utf8')
    } catch {
      return null
    }
  }
  if (env.BROWSERSLIST_CONFIG) parts.push(text(resolve(env.BROWSERSLIST_CONFIG)) ?? '')
  for (let d = resolve(root); ; d = dirname(d)) {
    const found = ['.browserslistrc', 'browserslist'].map((f) => text(join(d, f))).filter((t) => t !== null)
    const pkg = text(join(d, 'package.json'))
    try {
      const list = pkg && JSON.parse(pkg).browserslist
      if (list) found.push(JSON.stringify(list))
    } catch {}
    if (found.length) {
      parts.push(d, ...found)
      break
    }
    if (dirname(d) === d) break
  }
  return parts.join('\0')
}

const targetsOf = new Map()
/** minify and prefix (Lightning CSS) for the project's browserslist (package.json or .browserslistrc; else its defaults) */
/**
 * @param {string} text
 * @param {string} [root]
 * @returns {Promise<string>}
 */
export async function finish(text, root = process.cwd()) {
  const { transform, browserslistToTargets } = await import('lightningcss')
  // (by what browserslist reads, not by the folder alone: a second build of one process — a
  // test, a tool that calls compress() — after the list changed is for the new list)
  const key = browsersKey(root)
  if (!targetsOf.has(key)) {
    let t = null
    try {
      const browserslist = (await import('browserslist')).default
      browserslist.clearCaches?.()
      t = browserslistToTargets(browserslist(undefined, { path: root }))
    } catch {}
    targetsOf.set(key, t)
  }
  return transform({ filename: 'out.css', code: Buffer.from(text), minify: true, targets: targetsOf.get(key) ?? undefined }).code.toString()
}

// A stylesheet's @import (9b B1: an app links `@import '@qatjs/ui/theme/tokens.css'`): a bare
// specifier is a package's file, a relative one a file beside the sheet. Media and layer
// conditions are not followed: such an @import is left as it is.
const IMPORT = /@import\s+(?:url\(\s*)?(['"])([^'"]+)\1\s*\)?\s*;/g
const bare = (/** @type {string} */ s) => !/^(\.{0,2}\/|[a-z][\w+.-]*:)/i.test(s)

/** index.html's `<link rel="preload" href="pkg/file">` that names a package's file (a theme's font, 9b B1): [tag, spec] */
export const preloadsOf = (/** @type {string} */ html) => [...html.matchAll(/<link\b[^>]*\brel=["']?preload["']?[^>]*>/gi)].map((m) => [m[0], /\bhref=["']([^"']+)["']/.exec(m[0])?.[1] ?? '']).filter(([, s]) => s && bare(s))

/** `qatjs dev`: a package's CSS import becomes the URL the dev server serves the package's file at */
export const devImports = (/** @type {string} */ text) => text.replace(IMPORT, (m, q, spec) => (bare(spec) ? `@import ${q}/@modules/${spec}${q};` : m))

/**
 * A build: every CSS import inlined, recursively (each file once); a url() of an inlined file is
 * relative to that file, so each becomes a placeholder `url(__QAT_ASSET_<n>__)` and its absolute
 * path is returned to be emitted. The sheet's own url()s are left as they are (public/ files).
 * @returns {{ css: string, assets: string[] }}
 */
export function inlineImports(/** @type {string} */ text, /** @type {string} */ file, /** @type {string} */ root) {
  const require = createRequire(join(root, 'package.json'))
  /** @type {string[]} */ const assets = []
  const seen = new Set([resolve(file)])
  /** @type {(css: string, from: string, own: boolean) => string} */
  const inline = (css, from, own) => {
    let out = css.replace(IMPORT, (m, _q, spec) => {
      const target = bare(spec) ? require.resolve(spec) : resolve(dirname(from), spec)
      if (seen.has(target)) return ''
      seen.add(target)
      return inline(readFileSync(target, 'utf8'), target, false)
    })
    // (the sheet's own too: the build writes it into assets/ under another name, and a url() relative
    // to where it was written — `url(./img/bg.png)` in src/global.css — named nothing there, D346)
    void own
    out = out.replace(/url\(\s*(['"]?)([^'")]+)\1\s*\)/g, (m, _q, u) => {
      // (absolute, data: or a fragment stays; so does a placeholder of a file imported deeper)
      if (/^(data:|[a-z][\w+.-]*:|\/|#|__QAT_ASSET_)/i.test(u)) return m
      const target = resolve(dirname(from), u.split(/[?#]/)[0])
      // (a file that is not there is left as written: the browser's 404 names it)
      if (!existsSync(target)) return m
      assets.push(target)
      return `url(__QAT_ASSET_${assets.length - 1}__${fragment(u)})`
    })
    return out
  }
  return { css: inline(text, file, true), assets }
}

/**
 * The part of a url() that says which picture of its file is meant — `sprite.svg#home`, a mask, a
 * filter: kept after the file's new name. It was dropped, and the sheet showed the whole file or
 * nothing (D355). (A query is dropped: the name carries the file's hash.)
 */
const fragment = (/** @type {string} */ u) => (u.includes('#') ? u.slice(u.indexOf('#')) : '')

/**
 * A component's `<style>` (its scoped CSS, as compiled): the files its relative url()s name, as
 * placeholders — the same as a sheet's own.
 * @param {string} css @param {string} file the component's file
 */
export function styleAssets(css, file) {
  /** @type {string[]} */ const assets = []
  const out = css.replace(/url\(\s*(['"]?)([^'")]+)\1\s*\)/g, (m, _q, u) => {
    if (/^(data:|[a-z][\w+.-]*:|\/|#|__QAT_ASSET_)/i.test(u)) return m
    const target = resolve(dirname(file), u.split(/[?#]/)[0])
    if (!existsSync(target)) return m
    assets.push(target)
    return `url(__QAT_ASSET_${assets.length - 1}__${fragment(u)})`
  })
  return { css: out, assets }
}
