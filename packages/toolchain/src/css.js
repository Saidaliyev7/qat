// Stylesheets (additions §5.3): `<style lang="scss">` through `sass-embedded` (optional: a clear
// error names it when it is missing), `lang="postcss"` through the project's postcss config, Tailwind
// `@apply` (v4, no `@reference` needed: it is injected) — all before scoping, so mixins and nesting
// scope correctly. `qat compress` always finishes with Lightning CSS (minify, prefixes from the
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
    out = (await (sass.compileStringAsync ?? sass.default.compileStringAsync)(out, { syntax: lang === 'sass' ? 'indented' : 'scss', loadPaths: [dirname(file)], url: pathToFileURL(file) })).css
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

const targetsOf = new Map()
/** minify and prefix (Lightning CSS) for the project's browserslist (package.json or .browserslistrc; else its defaults) */
/**
 * @param {string} text
 * @param {string} [root]
 * @returns {Promise<string>}
 */
export async function finish(text, root = process.cwd()) {
  const { transform, browserslistToTargets } = await import('lightningcss')
  if (!targetsOf.has(root)) {
    let t = null
    try {
      const browserslist = (await import('browserslist')).default
      t = browserslistToTargets(browserslist(undefined, { path: root }))
    } catch {}
    targetsOf.set(root, t)
  }
  return transform({ filename: 'out.css', code: Buffer.from(text), minify: true, targets: targetsOf.get(root) ?? undefined }).code.toString()
}
