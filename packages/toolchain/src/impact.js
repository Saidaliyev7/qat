// `qatjs check --impact <base-ref>` (9c B4, additions §6.4): what a change reaches, for review. Both
// sides are built (`qatjs compress`, statically when the app's adapter is static): the base in a git
// worktree, the head in the working tree (or `--head <ref>`, in another worktree). Then, per changed
// file of the app, from the head's program graph (@qatjs/graph): the components that render it, the
// parents that listen to its events, the readers of its signals and store fields, the modules and
// federation exposes that import it. Per route, from the two report.json: the chunk set and its size
// when either changed; per page of a static build, the stylesheets and scripts it links. A change
// outside the app (its toolchain, a package) shows there: in what the routes and pages are built to.
// Reach, not breakage: `qatjs check` reports breakage.
//
//   qatjs check --impact main            Markdown (a PR comment: .github/actions/impact)
//   qatjs check --impact main --json     { schema: 1, … }
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, symlinkSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { readGraph } from '@qatjs/graph'

const git = (/** @type {string} */ cwd, /** @type {string[]} */ args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
/** a built asset's name without its content hash (`checkbox-AbC12.css` → `checkbox.css`) */
const plain = (/** @type {string} */ f) => f.replace(/^.*\//, '').replace(/-[\w-]{8}(\.\w+)$/, '$1')
const posix = (/** @type {string} */ p) => p.split(sep).join('/')

/**
 * @typedef {{ graph: import('@qatjs/graph').Graph | null, report: any, pages: Map<string, Set<string>> }} Side
 * @typedef {{ file: string, components: string[], renderedBy: string[], listeners: string[], readers: string[], importedBy: string[], exposes: string[] }} FileReach
 * @typedef {{ path: string, added: string[], removed: string[], before: number | null, after: number | null }} RouteChange
 * @typedef {{ path: string, added: string[], removed: string[] }} PageChange
 */

/**
 * What changed between `base` and the head (the working tree, or `head`), and what it reaches.
 * @param {string} dir the app
 * @param {string} base a git ref
 * @param {{ head?: string | null, log?: (s: string) => void }} [o]
 */
export async function impact(dir, base, o = {}) {
  const root = realpathSync(resolve(dir))
  const top = realpathSync(git(root, ['rev-parse', '--show-toplevel']))
  const app = posix(relative(top, root))
  const head = o.head ?? null
  // the toolchain that builds each side: the repository's own at that ref when it lives in the
  // repository (a monorepo: a change to it is part of the change), else the app's installed one
  const installed = realpathSync(dirname(createRequire(join(root, 'package.json')).resolve('@qatjs/toolchain/package.json')))
  const toolchain = installed.startsWith(top + sep) ? posix(relative(top, installed)) : null
  const changed = git(top, ['diff', '--name-only', base, ...(head ? [head] : [])]).split('\n').filter(Boolean)
  // (the app may be the repository itself: then every changed file is the app's)
  const inApp = (/** @type {string} */ f) => !app || f.startsWith(app + '/')
  const appFiles = changed.filter(inApp).map((f) => (app ? f.slice(app.length + 1) : f))
  const outside = changed.filter((f) => !inApp(f) && (!toolchain || f.startsWith(toolchain + '/') || /^packages\//.test(f)))
  const isStatic = (() => {
    try {
      return JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).qat?.adapter === 'static'
    } catch {
      return false
    }
  })()
  o.log?.(`qatjs check --impact: building ${base} and ${head ?? 'the working tree'}`)
  const [before, after] = [await side(top, app, toolchain, base, isStatic), await side(top, app, toolchain, head, isStatic)]
  const files = appFiles.map((f) => reach(after.graph, f))
  const routes = routeChanges(before.report, after.report)
  // the frameworks the bridges pull in, before and after: their runtime and the components using them (Phase 10 B1)
  const bridges = bridgeChanges(before.report, after.report)
  const pages = pageChanges(before.pages, after.pages)
  return { schema: 1, base, head: head ?? 'working tree', app, changed: appFiles, outside, files, routes, pages, bridges }
}

/** one side, built: its graph, its report, its pages' links */
async function side(/** @type {string} */ top, /** @type {string} */ app, /** @type {string | null} */ toolchain, /** @type {string | null} */ ref, /** @type {boolean} */ isStatic) {
  const outRoot = mkdtempSync(join(tmpdir(), 'qat-impact-out-'))
  const out = join(outRoot, 'dist')
  /** @type {string | null} */ let tree = null
  try {
    let where = top
    if (ref) {
      tree = mkdtempSync(join(tmpdir(), 'qat-impact-tree-'))
      git(top, ['worktree', 'add', '--detach', '--force', tree, ref])
      linkModules(top, tree)
      where = tree
    }
    // (a ref from before the command was qatjs has bin/qat.js, and its toolchain as @qat/toolchain)
    const binOf = (/** @type {string} */ d) => [join(d, 'bin/qatjs.js'), join(d, 'bin/qat.js')].find(existsSync) ?? join(d, 'bin/qatjs.js')
    const bin = toolchain ? binOf(join(where, toolchain)) : binOf(dirname(createRequire(join(top, app, 'package.json')).resolve('@qatjs/toolchain/package.json')))
    // (the server modules a static build renders with resolve from the app's node_modules: a ref
    // whose toolchain runs on this checkout's built packages imports them by today's names, 14 D)
    // (the app's packages, and the toolchain's — @qatjs/resume comes with it)
    mergeLinks(join(outRoot, 'node_modules'), [join(where, app, 'node_modules'), join(dirname(dirname(bin)), 'node_modules')])
    const r = spawnSync(process.execPath, [bin, 'compress', join(where, app), '--out', out, '--no-cache', ...(isStatic ? ['--static'] : [])], { encoding: 'utf8' })
    if (r.status) throw new Error(`qatjs check --impact: the build at ${ref ?? 'the working tree'} failed:\n${(r.stderr || r.stdout).slice(-2000)}`)
    const read = (/** @type {string} */ f) => (existsSync(join(out, f)) ? JSON.parse(readFileSync(join(out, f), 'utf8')) : null)
    const g = read('graph.json')
    return { graph: g ? readGraph(g) : null, report: read('report.json'), pages: pagesOf(out) }
  } finally {
    rmSync(outRoot, { recursive: true, force: true })
    if (tree) {
      try {
        git(top, ['worktree', 'remove', '--force', tree])
      } catch {
        rmSync(tree, { recursive: true, force: true })
      }
    }
  }
}

/**
 * `from`, a node_modules folder of the checkout (real path `topReal`), at `to` in worktree `tree`: each
 * entry linked — but a workspace package, a link into the checkout's packages/, to the worktree's own,
 * so the past is built with its own packages (D285: the docs at a past ref copy qat/ui's components
 * from @qatjs/ui, which must be that ref's)
 */
function linkInto(/** @type {string} */ from, /** @type {string} */ to, /** @type {string} */ topReal, /** @type {string} */ tree) {
  mkdirSync(to, { recursive: true })
  const packages = join(topReal, 'packages') + sep
  for (const e of readdirSync(from, { withFileTypes: true })) {
    const src = join(from, e.name)
    const dest = join(to, e.name)
    if (existsSync(dest)) continue
    if (e.name.startsWith('@') && e.isDirectory()) {
      linkInto(src, dest, topReal, tree)
      continue
    }
    let target = src
    try {
      const real = realpathSync(src)
      const own = real.startsWith(packages) ? join(tree, 'packages', real.slice(packages.length)) : null
      if (own && existsSync(own)) target = own
    } catch {} // (a dangling link: linked as it is)
    symlinkSync(target, dest, existsSync(target) && statSync(target).isDirectory() ? 'dir' : 'file')
  }
}

/** `dest`, a folder of links: every package of each of `dirs` (the first that has one wins), scopes merged */
function mergeLinks(/** @type {string} */ dest, /** @type {string[]} */ dirs) {
  for (const d of dirs) {
    if (!existsSync(d)) continue
    for (const e of readdirSync(d, { withFileTypes: true })) {
      if (e.name.startsWith('.')) continue
      const src = join(d, e.name)
      const link = (/** @type {string} */ from, /** @type {string} */ to) => {
        try {
          if (!existsSync(to)) symlinkSync(realpathSync(from), to, 'dir')
        } catch {} // (a dangling link: left out)
      }
      mkdirSync(dest, { recursive: true })
      if (e.name.startsWith('@')) {
        mkdirSync(join(dest, e.name), { recursive: true })
        for (const p of readdirSync(src)) link(join(src, p), join(dest, e.name, p))
      } else link(src, join(dest, e.name))
    }
  }
}

/** the checkout's installed dependencies, in a worktree (node_modules is not in git): each node_modules folder, linked */
function linkModules(/** @type {string} */ top, /** @type {string} */ tree) {
  const walk = (/** @type {string} */ rel, /** @type {number} */ depth) => {
    const at = join(top, rel)
    for (const e of readdirSync(at, { withFileTypes: true })) {
      if (!e.isDirectory() || e.name.startsWith('.') || e.name === 'dist') continue
      const sub = join(rel, e.name)
      if (e.name === 'node_modules') {
        if (existsSync(join(tree, rel)) && !existsSync(join(tree, sub))) linkInto(join(top, sub), join(tree, sub), realpathSync(top), tree)
        // (a ref from before the @qatjs scope imports `qat` and `@qat/<x>`: the same packages, under
        // both names, 14 D)
        const scope = join(tree, sub, '@qatjs')
        if (existsSync(scope)) {
          const core = join(scope, 'core')
          if (existsSync(core) && !existsSync(join(tree, sub, 'qat'))) symlinkSync(realpathSync(core), join(tree, sub, 'qat'), 'dir')
          const old = join(tree, sub, '@qat')
          mkdirSync(old, { recursive: true })
          for (const p of readdirSync(scope)) if (!existsSync(join(old, p))) symlinkSync(realpathSync(join(scope, p)), join(old, p), 'dir')
        }
        continue
      }
      if (depth < 3) walk(sub, depth + 1)
    }
  }
  walk('', 0)
  // (a package's built files are not in git either: the checkout's, so the toolchain at the ref runs
  // with them — but a ref whose packages have other names, from before the @qatjs scope, builds its
  // own: today's would import names its toolchain does not know, 14 D)
  const nameOf = (/** @type {string} */ d) => (existsSync(join(d, 'packages/qat/package.json')) ? JSON.parse(readFileSync(join(d, 'packages/qat/package.json'), 'utf8')).name : null)
  if (nameOf(tree) !== nameOf(top)) {
    const r = spawnSync('pnpm', ['-r', '--filter', './packages/**', '--workspace-concurrency=4', 'run', 'build'], { cwd: tree, encoding: 'utf8', shell: process.platform === 'win32' })
    if (r.status) throw new Error(`qatjs check --impact: the packages at this ref did not build:\n${(r.stderr || r.stdout).slice(-2000)}`)
    return
  }
  for (const p of existsSync(join(top, 'packages')) ? readdirSync(join(top, 'packages')) : []) {
    const d = join('packages', p, 'dist')
    if (existsSync(join(top, d)) && existsSync(join(tree, 'packages', p)) && !existsSync(join(tree, d))) symlinkSync(join(top, d), join(tree, d), 'dir')
  }
}

/** a static build's pages: route → the stylesheets and scripts it links (by name, without hashes) */
function pagesOf(/** @type {string} */ out) {
  /** @type {Map<string, Set<string>>} */ const pages = new Map()
  const walk = (/** @type {string} */ rel) => {
    for (const e of readdirSync(join(out, rel), { withFileTypes: true })) {
      if (e.isDirectory()) {
        if (e.name !== 'assets' && e.name !== 'server') walk(join(rel, e.name))
        continue
      }
      if (e.name !== 'index.html') continue
      const html = readFileSync(join(out, rel, e.name), 'utf8')
      const links = [...html.matchAll(/<(?:link[^>]*rel="(?:stylesheet|modulepreload)"[^>]*href|script[^>]*src)="([^"]+)"/g)].map((m) => plain(m[1]))
      pages.set('/' + posix(rel), new Set(links))
    }
  }
  if (existsSync(out) && statSync(out).isDirectory()) walk('')
  return pages
}

/** what a changed file of the app reaches in the head's graph */
function reach(/** @type {import('@qatjs/graph').Graph | null} */ g, /** @type {string} */ file) {
  /** @type {FileReach} */ const r = { file, components: [], renderedBy: [], listeners: [], readers: [], importedBy: [], exposes: [] }
  if (!g) return r
  const owner = (/** @type {string} */ id) => {
    for (let n = g.node(id); n; n = n.in ? g.node(n.in) : undefined) if (n.kind === 'component' || n.kind === 'route') return n.id
    return id
  }
  const mine = g.nodes.filter((n) => n.id.startsWith(file + '#'))
  const add = (/** @type {string[]} */ list, /** @type {string} */ id) => !id.startsWith(file + '#') && !list.includes(id) && list.push(id)
  for (const n of mine) {
    if (n.kind === 'component') {
      r.components.push(n.id)
      for (const [from] of g.in(n.id, 'renders')) add(r.renderedBy, owner(from))
    }
    if (/\.emit:/.test(n.id)) for (const [, , to] of g.out(n.id, 'emits')) add(r.listeners, owner(to))
    if (n.kind === 'state' || n.kind === 'derived' || n.kind === 'store' || n.kind === 'load') for (const x of g.readers(n.id)) add(r.readers, owner(x))
  }
  for (const [from] of g.in(file, 'imports')) {
    const n = g.node(from)
    if (n?.kind === 'expose') add(r.exposes, from)
    else add(r.importedBy, from)
  }
  return r
}

/** the routes whose chunk set (by name) or size changed */
function routeChanges(/** @type {any} */ a, /** @type {any} */ b) {
  /** @type {RouteChange[]} */ const out = []
  const of = (/** @type {any} */ r) => new Map((r?.routes ?? []).map((/** @type {any} */ x) => [x.path, x]))
  const ra = of(a)
  const rb = of(b)
  for (const path of [...new Set([...ra.keys(), ...rb.keys()])].sort()) {
    const x = ra.get(path)
    const y = rb.get(path)
    const ca = new Set((x?.chunks ?? []).map(plain))
    const cb = new Set((y?.chunks ?? []).map(plain))
    const added = [...cb].filter((c) => !ca.has(c))
    const removed = [...ca].filter((c) => !cb.has(c))
    if (added.length || removed.length || x?.gzip !== y?.gzip) out.push({ path, added, removed, before: x?.gzip ?? null, after: y?.gzip ?? null })
  }
  return out
}

/** each framework a bridge pulls in, in either build: its runtime before and after, its components now */
function bridgeChanges(/** @type {any} */ a, /** @type {any} */ b) {
  const of = (/** @type {any} */ r) => new Map((r?.bridges ?? []).map((/** @type {any} */ x) => [x.framework, x]))
  const ba = of(a)
  const bb = of(b)
  return [...new Set([...ba.keys(), ...bb.keys()])].sort().map((fw) => ({ framework: fw, before: ba.get(fw)?.runtime ?? null, after: bb.get(fw)?.runtime ?? null, components: bb.get(fw)?.components ?? [], only: bb.get(fw)?.only ?? [] }))
}

/** the static pages whose linked stylesheets or scripts changed */
function pageChanges(/** @type {Map<string, Set<string>>} */ a, /** @type {Map<string, Set<string>>} */ b) {
  /** @type {PageChange[]} */ const out = []
  for (const path of [...new Set([...a.keys(), ...b.keys()])].sort()) {
    const x = a.get(path) ?? new Set()
    const y = b.get(path) ?? new Set()
    const added = [...y].filter((f) => !x.has(f))
    const removed = [...x].filter((f) => !y.has(f))
    if (added.length || removed.length) out.push({ path, added, removed })
  }
  return out
}

const kB = (/** @type {number | null} */ n) => (n === null ? '—' : `${(n / 1000).toFixed(2)} kB`)
const delta = (/** @type {number | null} */ a, /** @type {number | null} */ b) => (a === null || b === null ? '' : ` (${b - a >= 0 ? '+' : ''}${b - a} B)`)

/** the result as a PR comment */
export function markdown(/** @type {Awaited<ReturnType<typeof impact>>} */ r) {
  const lines = [`### Impact: \`${r.base}\` → ${r.head === 'working tree' ? 'this change' : `\`${r.head}\``}`, '', 'What the change reaches (reach, not breakage: `qatjs check` reports breakage).', '']
  if (!r.changed.length && !r.outside.length) lines.push('No file of the app changed.')
  for (const f of r.files) {
    const parts = [
      f.components.length && `components ${f.components.map((c) => `\`${c.split('#')[1]}\``).join(', ')}`,
      f.renderedBy.length && `rendered by ${f.renderedBy.map((x) => `\`${x}\``).join(', ')}`,
      f.listeners.length && `events heard by ${f.listeners.map((x) => `\`${x}\``).join(', ')}`,
      f.readers.length && `read by ${f.readers.map((x) => `\`${x}\``).join(', ')}`,
      f.importedBy.length && `imported by ${f.importedBy.map((x) => `\`${x}\``).join(', ')}`,
      f.exposes.length && `exposed as ${f.exposes.map((x) => `\`${x}\``).join(', ')}`,
    ].filter(Boolean)
    lines.push(`- **\`${f.file}\`**${parts.length ? ': ' + parts.join('; ') : ': nothing else reads it'}`)
  }
  if (r.outside.length) lines.push(`- Outside the app: ${r.outside.length} file${r.outside.length > 1 ? 's' : ''} (${r.outside.slice(0, 5).map((f) => `\`${f}\``).join(', ')}${r.outside.length > 5 ? ', …' : ''})`)
  if (r.routes.length) {
    lines.push('', '| Route | Chunks added | Chunks removed | Size |', '|---|---|---|---|')
    for (const x of r.routes) lines.push(`| \`${x.path}\` | ${x.added.join(', ') || '—'} | ${x.removed.join(', ') || '—'} | ${kB(x.before)} → ${kB(x.after)}${delta(x.before, x.after)} |`)
  }
  if (r.bridges?.length) {
    lines.push('', '| Bridged framework | Runtime | Components |', '|---|---|---|')
    for (const x of r.bridges) lines.push(`| ${x.framework} | ${kB(x.before)} → ${kB(x.after)}${delta(x.before, x.after)} | ${x.components.map((/** @type {string} */ c) => `\`${c}\``).join(', ') || '—'}${x.only.length ? ` (only interactive content of ${x.only.map((/** @type {string} */ p) => `\`${p}\``).join(', ')}: QX-BRIDGE-ONLY)` : ''} |`)
  }
  if (r.pages.length) {
    lines.push('', `**Pages whose links changed (${r.pages.length}):**`, '', '| Page | Added | Removed |', '|---|---|---|')
    for (const p of r.pages) lines.push(`| \`${p.path}\` | ${p.added.join(', ') || '—'} | ${p.removed.join(', ') || '—'} |`)
  }
  return lines.join('\n') + '\n'
}
