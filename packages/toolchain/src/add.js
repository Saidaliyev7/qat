// `qat add` (9b B2): qat/ui is installed by copy. A component's folder goes into the project
// (src/ui/<name>/), in the project's surface — its .qx, or its .tsx twin — with its theme CSS and
// every folder its imports reach (the shared _core, the components it builds on); the theme
// (tokens, fonts) once, into src/ui/theme/. From then on the code is the project's: a file you
// changed is never overwritten. `--update` shows how yours differ from the current version;
// `--force` replaces them. It prints the size it copied (gzip, qat not counted).
//
//   qat add select menu [--qx | --tsx] [--to src/ui] [--update | --force]
//   qat add --list
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, relative } from 'node:path'
import { gzipSync } from 'node:zlib'

/**
 * where @qat/ui is: the project's own, else the one beside the toolchain
 * @param {string} root
 */
export function uiRoot(root) {
  for (const from of [join(root, 'package.json'), import.meta.filename]) {
    try {
      return dirname(createRequire(from).resolve('@qat/ui/package.json'))
    } catch {}
  }
  throw new Error('qat add: @qat/ui is not installed (it carries the components)')
}

/** the components there: folder names, without the shared ones (`_core`) */
export const available = (/** @type {string} */ ui) => readdirSync(join(ui, 'components'), { withFileTypes: true }).filter((d) => d.isDirectory() && !d.name.startsWith('_')).map((d) => d.name).sort()

/**
 * the project's surface: .qx unless it has .tsx files and no .qx
 * @param {string} root
 * @returns {'qx' | 'tsx'}
 */
function surfaceOf(root) {
  let qx = 0
  let tsx = 0
  const walk = (/** @type {string} */ d, /** @type {number} */ depth) => {
    if (depth > 6 || !existsSync(d)) return
    for (const e of readdirSync(d, { withFileTypes: true })) {
      if (e.name === 'node_modules' || e.name.startsWith('.') || e.name === 'dist') continue
      if (e.isDirectory()) walk(join(d, e.name), depth + 1)
      else if (e.name.endsWith('.qx')) qx++
      else if (e.name.endsWith('.tsx')) tsx++
    }
  }
  walk(join(root, 'src'), 0)
  return tsx && !qx ? 'tsx' : 'qx'
}

/** a folder's files for a surface: its CSS, its helpers (.ts), and the components in that surface */
const filesOf = (/** @type {string} */ ui, /** @type {string} */ folder, /** @type {string} */ surface) =>
  readdirSync(join(ui, 'components', folder)).filter((f) => f.endsWith('.css') || f.endsWith('.ts') || f.endsWith('.' + surface))

/**
 * the files `names` need (relative to components/): their folders' files, and every file their imports name
 * @param {string} ui
 * @param {string[]} names
 * @param {string} surface
 */
function closure(ui, names, surface) {
  const base = join(ui, 'components')
  /** @type {Set<string>} */
  const seen = new Set()
  const visit = (/** @type {string} */ rel) => {
    if (seen.has(rel)) return
    seen.add(rel)
    for (const [, spec] of readFileSync(join(base, rel), 'utf8').matchAll(/(?:from |import )'(\.\.?\/[^']+)'/g)) visit(relative(base, join(base, dirname(rel), spec)).replaceAll('\\', '/'))
  }
  for (const n of names) for (const f of filesOf(ui, n, surface)) visit(`${n}/${f}`)
  return [...seen].sort()
}

/**
 * a line diff of `a` (yours) against `b` (the current version), unified, three lines of context
 * @param {string} a
 * @param {string} b
 * @param {string} name
 */
export function diff(a, b, name) {
  const x = a.split('\n')
  const y = b.split('\n')
  // (the longest common subsequence, by dynamic programming: these files are small)
  const L = Array.from({ length: x.length + 1 }, () => new Uint32Array(y.length + 1))
  for (let i = x.length - 1; i >= 0; i--) for (let j = y.length - 1; j >= 0; j--) L[i][j] = x[i] === y[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1])
  /** @type {[string, string][]} */
  const ops = []
  let i = 0
  let j = 0
  while (i < x.length || j < y.length) {
    if (i < x.length && j < y.length && x[i] === y[j]) ops.push([' ', x[i++]]), j++
    // (on a tie, the removal first: as a unified diff reads)
    else if (j < y.length && (i === x.length || L[i][j + 1] > L[i + 1][j])) ops.push(['+', y[j++]])
    else ops.push(['-', x[i++]])
  }
  const out = [`--- ${name} (yours)`, `+++ ${name} (qat/ui)`]
  const changed = ops.map((o, k) => (o[0] !== ' ' ? k : -1)).filter((k) => k >= 0)
  for (let k = 0; k < changed.length; ) {
    const start = Math.max(0, changed[k] - 3)
    let end = changed[k]
    while (k < changed.length && changed[k] <= end + 6) end = changed[k++]
    out.push(`@@ ${start + 1} @@`, ...ops.slice(start, Math.min(ops.length, end + 4)).map(([s, l]) => s + l))
  }
  return out.join('\n')
}

/**
 * the gzip size of what a component needs, compiled and bundled (qat not counted)
 * @param {string} ui
 * @param {string} folder
 * @param {string} surface
 */
async function sizeOf(ui, folder, surface) {
  const { build } = await import('esbuild')
  const { compile } = await import('@qat/compiler')
  const file = join(ui, 'components', folder, `${folder}.${surface}`)
  if (!existsSync(file)) return null
  /** @type {import('esbuild').Plugin} */
  const plugin = {
    name: 'qat',
    setup(b) {
      b.onResolve({ filter: /^qat(\/|$)/ }, (a) => ({ path: a.path, external: true }))
      b.onResolve({ filter: /\.css$/ }, () => ({ path: 'css', namespace: 'empty' }))
      b.onLoad({ filter: /.*/, namespace: 'empty' }, () => ({ contents: '' }))
      b.onLoad({ filter: /\.(qx|tsx)$/ }, (a) => ({ contents: compile(readFileSync(a.path, 'utf8'), { filename: a.path }).code, loader: 'js', resolveDir: dirname(a.path) }))
    },
  }
  const r = await build({ entryPoints: [file], bundle: true, minify: true, format: 'esm', write: false, plugins: [plugin], logLevel: 'silent' })
  return gzipSync(r.outputFiles[0].contents, { level: 9 }).length
}

/**
 * Copy (or, with `update`, compare) components into `root`.
 * @param {string} root the project
 * @param {string[]} names component folders (`select`, `menu`, …)
 * @param {{ surface?: 'qx' | 'tsx', to?: string, update?: boolean, force?: boolean, log?: (s: string) => void }} [o]
 * @returns {Promise<{ copied: string[], unchanged: string[], kept: string[], diffs: string[] }>}
 */
export async function add(root, names, o = {}) {
  const log = o.log ?? console.log
  const ui = uiRoot(root)
  const known = available(ui)
  const unknown = names.filter((n) => !known.includes(n))
  if (unknown.length) throw new Error(`qat add: no component ${unknown.join(', ')} (there are ${known.join(', ')})`)
  const surface = o.surface ?? surfaceOf(root)
  const to = join(root, o.to ?? 'src/ui')
  const files = closure(ui, names, surface)
  const folders = [...new Set(files.map((f) => f.split('/')[0]))]
  /** @type {{ copied: string[], unchanged: string[], kept: string[], diffs: string[] }} */
  const r = { copied: [], unchanged: [], kept: [], diffs: [] }
  /** @returns {unknown} */
  const put = (/** @type {string} */ from, /** @type {string} */ dest) => {
    const rel = relative(root, dest)
    const now = readFileSync(from)
    if (existsSync(dest)) {
      const mine = readFileSync(dest)
      if (mine.equals(now)) return r.unchanged.push(rel)
      if (o.update) return r.diffs.push(diff(mine.toString('utf8'), now.toString('utf8'), rel))
      if (!o.force) return r.kept.push(rel)
    } else if (o.update) return r.diffs.push(`${rel}: new in qat/ui (qat add ${names.join(' ')} copies it)`)
    mkdirSync(dirname(dest), { recursive: true })
    copyFileSync(from, dest)
    r.copied.push(rel)
  }
  for (const f of files) put(join(ui, 'components', f), join(to, f))
  // the theme, once
  const theme = join(ui, 'theme')
  /** @type {(d: string) => string[]} */
  const walk = (d) => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : [join(d, f)]))
  for (const f of walk(theme).filter((f) => !f.endsWith('.js'))) put(f, join(to, 'theme', relative(theme, f)))
  if (o.update) {
    log(r.diffs.length ? r.diffs.join('\n\n') : `qat add --update: ${names.join(', ')} as in qat/ui`)
    return r
  }
  for (const n of names) {
    const bytes = await sizeOf(ui, n, surface)
    log(`qat add ${n}: ${folders.filter((f) => f !== n).length ? `with ${folders.filter((f) => f !== n).join(', ')}, ` : ''}${bytes === null ? '' : `${(bytes / 1000).toFixed(1)} kB gzip (qat not counted)`}`)
  }
  log(`  ${r.copied.length} copied into ${relative(root, to) || '.'}${r.unchanged.length ? `, ${r.unchanged.length} already there` : ''}${surface === 'tsx' ? ' (.tsx)' : ''}`)
  if (r.kept.length) log(`  kept as you changed them (qat add --update ${names.join(' ')} shows how; --force replaces): ${r.kept.join(', ')}`)
  if (r.copied.some((f) => f.includes(`${join('theme', 'tokens.css')}`)))
    log(`  the theme: import '${relative(join(root, 'src'), join(to, 'theme/fonts.css')).replaceAll('\\', '/')}' and '${relative(join(root, 'src'), join(to, 'theme/tokens.css')).replaceAll('\\', '/')}' once, from your global CSS or main module`)
  return r
}

/**
 * `qat add --list`: the components and their size
 * @param {string} root
 * @param {{ surface?: 'qx' | 'tsx', log?: (s: string) => void }} [o]
 */
export async function list(root, o = {}) {
  const log = o.log ?? console.log
  const ui = uiRoot(root)
  const surface = o.surface ?? surfaceOf(root)
  for (const n of available(ui)) {
    const bytes = await sizeOf(ui, n, surface)
    log(`${n.padEnd(12)} ${bytes === null ? '' : `${(bytes / 1000).toFixed(1)} kB`}`)
  }
}
