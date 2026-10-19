// Stylesheets (additions §5.3): `<style lang="scss">` through `sass-embedded` (optional: a clear
// error names it when it is missing), `lang="postcss"` through the project's postcss config, Tailwind
// `@apply` (v4, no `@reference` needed: it is injected) — all before scoping, so mixins and nesting
// scope correctly. `qat compress` always finishes with Lightning CSS (minify, prefixes from the
// project's browserslist).
import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const fromProject = (root, id) => createRequire(join(root, 'package.json')).resolve(id)
const importFrom = async (root, id) => import(pathToFileURL(fromProject(root, id)).href)

export class CSSError extends Error {}

/** preprocess one stylesheet (or a component's <style>) */
export async function css(text, file, { root, lang = /\.(scss|sass)$/.exec(file)?.[1], plugins } = {}) {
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
  if (plugins) out = (await plugins.transformCSS?.(out, file)) ?? out
  return out
}

async function postcss(root, text, file) {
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
async function tailwindApply(root, text, file) {
  let tw
  try {
    tw = await importFrom(root, 'tailwindcss')
  } catch {
    return text // no Tailwind: leave @apply to whatever processes the CSS later
  }
  const req = createRequire(join(root, 'package.json'))
  const compiler = await (tw.compile ?? tw.default.compile)('@reference "tailwindcss";\n' + text, {
    base: dirname(file),
    loadStylesheet: async (id, base) => {
      const path = id === 'tailwindcss' ? req.resolve('tailwindcss/index.css') : id.startsWith('.') ? resolve(base, id) : req.resolve(id)
      return { path, base: dirname(path), content: readFileSync(path, 'utf8') }
    },
  })
  return compiler.build([])
}

let targets
/** minify and prefix (Lightning CSS), for production */
export async function finish(text) {
  const { transform, browserslistToTargets } = await import('lightningcss')
  if (targets === undefined) {
    try {
      const browserslist = (await import('browserslist')).default
      targets = browserslistToTargets(browserslist(undefined, { path: process.cwd() }))
    } catch {
      targets = null
    }
  }
  return transform({ filename: 'out.css', code: Buffer.from(text), minify: true, targets: targets ?? undefined }).code.toString()
}
