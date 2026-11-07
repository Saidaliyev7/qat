// `qatjs add` (9b B2): qat/ui is installed by copy. A component's folder goes into the project
// (src/ui/<name>/), in the project's surface — its .qx, or its .tsx twin — with its theme CSS and
// every folder its imports reach (the shared _core, the components it builds on); the theme
// (tokens, fonts) once, into src/ui/theme/. From then on the code is the project's: a file you
// changed is never overwritten. `--update` shows how yours differ from the current version;
// `--force` replaces them. It prints each component's two sizes (gzip, qat not counted): own — what
// it adds once the app has what it builds on, the number `pnpm size` gates — and as the first
// component, everything it copies; the gap is the sharing.
//
//   qatjs add select menu [--qx | --tsx] [--to src/ui] [--update | --force]
//   qatjs add --list
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, relative, resolve } from 'node:path'
import { gzipSync } from 'node:zlib'

/** a path as the app's files name it: `/` on every OS (what --update lists, what the log says, 14 D) */
const shown = (/** @type {string} */ from, /** @type {string} */ to) => relative(from, to).replaceAll('\\', '/')

/**
 * where @qatjs/ui is: the project's own, else the one beside the toolchain
 * @param {string} root
 */
export function uiRoot(root) {
  for (const from of [join(root, 'package.json'), import.meta.filename]) {
    try {
      return dirname(createRequire(from).resolve('@qatjs/ui/package.json'))
    } catch {}
  }
  throw new Error('qatjs add: @qatjs/ui is not installed (it carries the components)')
}

/** the components there: folder names, without the shared ones (`_core`) */
export const available = (/** @type {string} */ ui) => readdirSync(join(ui, 'components'), { withFileTypes: true }).filter((d) => d.isDirectory() && !d.name.startsWith('_')).map((d) => d.name).sort()

/**
 * the project's surface: .qx unless it has .tsx files and no .qx
 * @param {string} root
 * @returns {'qx' | 'tsx'}
 */
export function surfaceOf(root) {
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
export function closure(ui, names, surface) {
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

/** the names a module of the set exports: [name, isDefault] (functions, consts, classes; `export { … }` lists) */
const exportsIn = (/** @type {string} */ src) => [
  ...[...src.matchAll(/^export (default )?(?:async )?(?:function\*?|const|let|var|class) ([\w$]+)/gm)].map((m) => /** @type {[string, boolean]} */ ([m[2], !!m[1]])),
  ...[...src.matchAll(/^export \{([^}]+)\}(?! from)/gm)].flatMap((m) => m[1].split(',').map((x) => /** @type {string} */ (x.trim().split(/\s+as\s+/).pop()))).filter((n) => n && !n.startsWith('type ')).map((n) => /** @type {[string, boolean]} */ ([n, n === 'default'])),
]

/**
 * Each component a file exports, measured in its own app (D241), gzip, qat not counted:
 *   alone — the component with all it uses from the set: what it costs as an app's first one;
 *   own   — alone less the shared code it builds on (the core, the components it uses), exactly what
 *           of them its bundle keeps: what it adds once an app has those (`pnpm size` gates this).
 * A component is never measured with the other components of its file.
 * @param {string} file a component file (.qx or .tsx) of qat/ui's set
 * @returns {Promise<{ name: string, own: number, alone: number }[]>}
 */
export async function measure(file) {
  const { build } = await import('esbuild')
  const { compile } = await import('@qatjs/compiler')
  const dir = resolve(dirname(file), '..')
  /** @type {import('esbuild').Plugin} */
  const plugin = {
    name: 'qat',
    setup(b) {
      b.onResolve({ filter: /^@qatjs\/core(\/|$)/ }, (a) => ({ path: a.path, external: true }))
      b.onResolve({ filter: /\.css$/ }, () => ({ path: 'css', namespace: 'empty' }))
      b.onLoad({ filter: /.*/, namespace: 'empty' }, () => ({ contents: '', loader: 'js' }))
      b.onLoad({ filter: /\.(qx|tsx)$/ }, (a) => ({ contents: compile(readFileSync(a.path, 'utf8'), { filename: a.path }).code, loader: 'js', resolveDir: dirname(a.path) }))
    },
  }
  const bundle = (/** @type {string} */ contents, /** @type {Record<string, unknown>} */ o = {}) => build({ stdin: { contents, resolveDir: dir, loader: 'js' }, bundle: true, minify: true, format: 'esm', write: false, plugins: [plugin], logLevel: 'silent', absWorkingDir: dir, ...o })
  const gz = (/** @type {any} */ r) => gzipSync(r.outputFiles[0].contents, { level: 9 }).length
  const rows = []
  for (const [name, isDefault] of exportsIn(readFileSync(file, 'utf8')).filter(([n]) => /^[A-Z]/.test(n))) {
    const entry = `export { ${isDefault ? 'default' : name} } from ${JSON.stringify(file)}`
    const alone = gz(await bundle(entry))
    // (what of the other files survives in its bundle: read unminified, names kept, with the inputs it took)
    const plain = /** @type {any} */ (await bundle(entry, { minify: false, metafile: true }))
    const text = new TextDecoder().decode(plain.outputFiles[0].contents)
    const deps = Object.keys(plain.metafile.inputs).map((p) => resolve(dir, p)).filter((p) => p !== file && p.startsWith(dir) && /\.(qx|tsx|ts|js)$/.test(p))
    const kept = deps.flatMap((d) => {
      const names = exportsIn(readFileSync(d, 'utf8')).filter(([n]) => new RegExp(`\\b(?:function\\*?|class|var|let|const) ${n.replace(/\$/g, '\\$')}\\d*\\b`).test(text))
      return names.length ? [`export { ${names.map(([n, def], k) => `${def ? 'default' : n} as _${deps.indexOf(d)}_${k}`).join(', ')} } from ${JSON.stringify(d)}`] : []
    })
    const own = alone - (kept.length ? gz(await bundle(kept.join('\n'))) : 0)
    if (own <= 0) throw new Error(`qat/ui sizes: ${name} (${file}) measures ${own} B over its app — the measurement is wrong`)
    rows.push({ name, own, alone })
  }
  return rows
}

const kB = (/** @type {number} */ n) => `${(n / 1000).toFixed(1)} kB`

/**
 * Copy (or, with `update`, compare) components into `root`.
 * @param {string} root the project
 * @param {string[]} names component folders (`select`, `menu`, …)
 * @param {{ surface?: 'qx' | 'tsx', to?: string, update?: boolean, force?: boolean, log?: (s: string) => void }} [o]
 * @returns {Promise<{ copied: string[], unchanged: string[], kept: string[], diffs: string[], moved?: string[] }>} `moved`: with `update`, the exports that left one of your files for another
 */
export async function add(root, names, o = {}) {
  const log = o.log ?? console.log
  const ui = uiRoot(root)
  const known = available(ui)
  const unknown = names.filter((n) => !known.includes(n))
  if (unknown.length) throw new Error(`qatjs add: no component ${unknown.join(', ')} (there are ${known.join(', ')})`)
  const surface = o.surface ?? surfaceOf(root)
  const to = join(root, o.to ?? 'src/ui')
  const files = closure(ui, names, surface)
  const folders = [...new Set(files.map((f) => f.split('/')[0]))]
  /** @type {{ copied: string[], unchanged: string[], kept: string[], diffs: string[], moved?: string[] }} */
  const r = { copied: [], unchanged: [], kept: [], diffs: [] }
  /** @returns {unknown} */
  const put = (/** @type {string} */ from, /** @type {string} */ dest) => {
    const rel = shown(root, dest)
    const now = readFileSync(from)
    if (existsSync(dest)) {
      const mine = readFileSync(dest)
      if (mine.equals(now)) return r.unchanged.push(rel)
      if (o.update) return r.diffs.push(diff(mine.toString('utf8'), now.toString('utf8'), rel))
      if (!o.force) return r.kept.push(rel)
    } else if (o.update) return r.diffs.push(`${rel}: new in qat/ui (qatjs add ${names.join(' ')} copies it)`)
    mkdirSync(dirname(dest), { recursive: true })
    copyFileSync(from, dest)
    r.copied.push(rel)
  }
  for (const f of files) put(join(ui, 'components', f), join(to, f))
  // (an export that left one of your files for another: named, with where it went — your imports of it
  // change, D285)
  /** @type {string[]} */ const moved = []
  if (o.update) {
    const exported = (/** @type {string} */ text) => new Set([...text.matchAll(/^export (?:async )?(?:function|const|let|class) ([\w$]+)/gm)].map((m) => m[1]))
    const nowOf = new Map(files.map((f) => [f, exported(readFileSync(join(ui, 'components', f), 'utf8'))]))
    for (const f of files) {
      const dest = join(to, f)
      if (!existsSync(dest)) continue
      const gone = [...exported(readFileSync(dest, 'utf8'))].filter((n) => !nowOf.get(f)?.has(n))
      for (const n of gone) {
        const where = files.find((g) => g !== f && nowOf.get(g)?.has(n))
        if (where) moved.push(`${n}: moved from ${shown(root, dest)} to ${shown(root, join(to, where))} — import it from there`)
      }
    }
  }
  // the theme, once
  const theme = join(ui, 'theme')
  /** @type {(d: string) => string[]} */
  const walk = (d) => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : [join(d, f)]))
  for (const f of walk(theme).filter((f) => !f.endsWith('.js'))) put(f, join(to, 'theme', relative(theme, f)))
  if (o.update) {
    moved.sort()
    log(r.diffs.length ? [...moved, ...r.diffs].join('\n\n') : `qatjs add --update: ${names.join(', ')} as in qat/ui`)
    return { ...r, moved }
  }
  // (both numbers: what each adds once an app has what it builds on, and what it costs as the first)
  for (const n of names) {
    const file = join(ui, 'components', n, `${n}.${surface}`)
    log(`qatjs add ${n}${folders.filter((f) => f !== n).length ? `: with ${folders.filter((f) => f !== n).join(', ')}` : ''} (gzip, qat not counted)`)
    if (existsSync(file)) for (const m of await measure(file)) log(`  ${m.name.padEnd(16)} ${kB(m.own)} own, ${kB(m.alone)} as the first component`)
  }
  log(`  ${r.copied.length} copied into ${shown(root, to) || '.'}${r.unchanged.length ? `, ${r.unchanged.length} already there` : ''}${surface === 'tsx' ? ' (.tsx)' : ''}`)
  if (r.kept.length) log(`  kept as you changed them (qatjs add --update ${names.join(' ')} shows how; --force replaces): ${r.kept.join(', ')}`)
  if (r.copied.some((f) => f.includes('theme/tokens.css')))
    log(`  the theme: import '${shown(join(root, 'src'), join(to, 'theme/fonts.css'))}' and '${shown(join(root, 'src'), join(to, 'theme/tokens.css'))}' once, from your global CSS or main module`)
  return r
}

/**
 * `qatjs add --list`: the components and their sizes, own and as the first
 * @param {string} root
 * @param {{ surface?: 'qx' | 'tsx', log?: (s: string) => void }} [o]
 */
export async function list(root, o = {}) {
  const log = o.log ?? console.log
  const ui = uiRoot(root)
  const surface = o.surface ?? surfaceOf(root)
  for (const n of available(ui)) {
    const file = join(ui, 'components', n, `${n}.${surface}`)
    const rows = existsSync(file) ? await measure(file) : []
    log(`${n.padEnd(12)} ${rows.map((m) => `${m.name} ${kB(m.own)} own (${kB(m.alone)} first)`).join(', ')}`)
  }
}
