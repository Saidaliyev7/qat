// `qatjs check --unused` (additions §6.1, D140): dead code at the app level, reported, never deleted.
// - components no entry or route reaches (or that nothing imports);
// - module stores and signals nothing imports or reads;
// - states nothing writes (QX-STATE-NEVER-WRITTEN, Phase 10a (a): the build makes them constants),
//   with the compiler's fix-its;
// - declared events (emits) no parent listens to;
// - a remote's exposes no shell in the workspace imports;
// - rules in global stylesheets whose classes no file's markup uses (the per-file case is
//   QX-CSS-UNUSED already).
// Each entry is `certain` (static reachability says so) or `likely` (something dynamic — a
// component passed as a value, as to <Dynamic>; a class name built at runtime; a shell outside
// the workspace — could still reach it). Grouped by package; JSON with --json.
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { basename, dirname, join, relative, resolve, sep } from 'node:path'
import { compile, compileRoutes, indexCSS, moduleCandidates, moduleEdges } from '@qatjs/compiler'
import { parseSync } from 'oxc-parser'
import { toURLPath } from './paths.js'

const MODULE = /\.(qx|tsx|jsx|ts|js|mjs)$/
// (build outputs are not the app's modules: dist/, compress --out builds, test reports)
const SKIP = new Set(['node_modules', 'dist', 'build', '.git', '.qat', 'test-results', 'playwright-report', 'coverage'])

/** the project's modules (not tests, not declarations) */
export function modules(/** @type {string} */ dir, /** @type {string[]} */ out = []) {
  // (a directory removed while it is walked — another tool's output — is skipped, not a crash)
  let entries
  try {
    entries = readdirSync(dir, { withFileTypes: true })
  } catch {
    return out
  }
  for (const e of entries) {
    const p = join(dir, e.name)
    if (e.isDirectory()) !SKIP.has(e.name) && !/^dist-/.test(e.name) && !e.name.startsWith('.') && e.name !== 'e2e' && e.name !== 'test' && modules(p, out)
    else if (MODULE.test(e.name) && !/\.d\.ts$|\.(test|spec)\.[jt]sx?$|\.config\.[jt]s$|^qat\.federate\.js$/.test(e.name)) out.push(p)
  }
  return out
}

/** `./x` from `from` → the file (extension and index resolution, .qx included: the compiler's order) */
export function resolveFile(/** @type {string} */ from, /** @type {string} */ spec) {
  if (!spec.startsWith('.') && !spec.startsWith('/')) return null
  const base = resolve(dirname(from), spec.split('?')[0])
  for (const c of moduleCandidates(base, sep)) if (existsSync(c) && statSync(c).isFile()) return c
  return null
}

/** what one module imports, exports, renders and declares */
function scan(/** @type {string} */ file) {
  let text = ''
  try {
    text = readFileSync(file, 'utf8')
  } catch {} // (gone since it was listed: nothing in it)
  // the edges are the compiler's (`moduleEdges`): imports, re-exports and literal `import()`s,
  // the same ones the render-mode checks of `qatjs check` follow
  /** @type {{ spec: string, names: { local: string, imported: string }[], dynamic: boolean }[]} */ const imports = moduleEdges(file, text)
  /** @type {Set<string>} */ const exports = new Set()
  /** @type {{ name: string, exported: string | null, line: number, emits: string[] }[]} */ let components = []
  /** @type {{ name: string, events: string[], binds: string[] }[]} */ let usages = []
  /** @type {{ name: string, kind: string, line: number }[]} */ const states = []
  /** @type {{ name: string, line: number, fixes: any[] }[]} */ const neverWritten = []
  const lineOf = (/** @type {number} */ at) => text.slice(0, at).split('\n').length
  // (an island's React original, `x.react.tsx`, is React: its components are not Qat's to judge)
  if (/\.(qx|tsx|jsx)$/.test(file) && !/\.react\.[jt]sx$/.test(file)) {
    const r = compile(text, { filename: file, unused: true })
    for (const d of r.diagnostics) if (d.code === 'QX-STATE-NEVER-WRITTEN') neverWritten.push({ name: d.args?.name ?? '', line: d.line, fixes: [d.fix, ...(d.fixes ?? [])].filter(Boolean) })
    components = r.meta.components.map((c) => ({ name: c.name, exported: c.exported, line: lineOf(text.search(new RegExp(`function\\s+${c.name}\\b|const\\s+${c.name}\\b`))) || 1, emits: c.emits ? [...c.emits.keys()] : [] }))
    usages = r.meta.usages
    for (const c of r.meta.components) if (c.exported) exports.add(c.exported)
    for (const m of text.matchAll(/^export\s+(?:const|let|function|class)\s+([\w$]+)/gm)) exports.add(m[1])
  } else {
    let program
    try {
      program = /** @type {any} */ (parseSync(file, text, { lang: /\.tsx?$/.test(file) ? 'ts' : 'js' }).program)
    } catch {
      return { file, text, imports, exports, components, usages, states, neverWritten }
    }
    for (const st of program.body) {
      if (st.type === 'ExportDefaultDeclaration') exports.add('default')
      if (st.type === 'ExportNamedDeclaration' && st.declaration) {
        const d = st.declaration
        const decls = d.type === 'VariableDeclaration' ? d.declarations : [d]
        for (const v of decls) {
          const name = v.id?.name
          if (!name) continue
          exports.add(name)
          const callee = v.init?.type === 'CallExpression' && v.init.callee.type === 'Identifier' ? v.init.callee.name : null
          if (callee && /^(store|signal|computed)$/.test(callee)) states.push({ name, kind: callee === 'store' ? 'store' : 'signal', line: lineOf(v.start) })
        }
      }
      if (st.type === 'ExportNamedDeclaration' && !st.declaration && !st.source) for (const s of st.specifiers) exports.add(s.exported.name)
    }
  }
  return { file, text, imports, exports, components, usages, states, neverWritten }
}

/** class names a file's markup can produce: static, class:, and the string literals of class={…} */
function classesUsed(/** @type {string} */ text) {
  const used = new Set()
  let dynamic = false
  for (const m of text.matchAll(/\bclass(?:Name)?=["']([^"']*)["']/g)) for (const c of m[1].split(/\s+/)) c && used.add(c)
  for (const m of text.matchAll(/\bclass:([\w-]+)/g)) used.add(m[1])
  for (const m of text.matchAll(/\bclass(?:Name)?=\{([^}]*)\}/g)) {
    for (const s of m[1].matchAll(/(['"`])([^'"`$]*)\1/g)) for (const c of s[2].split(/\s+/)) c && used.add(c)
    if (/\$\{|\+/.test(m[1])) dynamic = true
  }
  return { used, dynamic }
}

/**
 * @param {string} root the project
 * @returns {{ packages: { name: string, dir: string, unused: { kind: string, name: string, file: string, line: number, confidence: 'certain' | 'likely', reason: string, fixes?: any[] }[] }[] }}
 */
export function findUnused(root) {
  root = resolve(root)
  const files = modules(root)
  const info = new Map(files.map((f) => [f, scan(f)]))
  /** @type {{ kind: string, name: string, file: string, line: number, confidence: 'certain' | 'likely', reason: string, fixes?: any[] }[]} */
  const unused = []
  const rel = (/** @type {string} */ f) => toURLPath(relative(root, f))

  // ---- reachability: from index.html's scripts, the route tables (each page and layout a split
  // point), and a remote's exposes
  /** @type {string[]} */ const roots = []
  const html = join(root, 'index.html')
  if (existsSync(html)) for (const m of readFileSync(html, 'utf8').matchAll(/<script\b[^>]*\bsrc=["']\/?([^"']+)["']/g)) if (existsSync(join(root, m[1]))) roots.push(join(root, m[1]))
  const fed = join(root, 'qat.federate.js')
  const fedText = existsSync(fed) ? readFileSync(fed, 'utf8') : ''
  const exposes = [...fedText.matchAll(/(['"])(\.\/[^'"]+)\1\s*:\s*(['"])(\.\/[^'"]+)\3/g)].map((m) => ({ key: m[2], file: resolveFile(fed, m[4]) }))
  for (const e of exposes) e.file && roots.push(e.file)
  const reached = new Set()
  /** @type {Map<string, Set<string>>} */ const routeTargets = new Map() // routes.js → the page/layout files it names
  const visit = (/** @type {string} */ f) => {
    if (reached.has(f) || !info.has(f)) return
    reached.add(f)
    const m = /** @type {any} */ (info.get(f))
    for (const i of m.imports) {
      const t = resolveFile(f, i.spec)
      if (t) visit(t)
    }
    if (/(^|[\\/])routes\.js$/.test(f) || /\bpage\(\s*['"]/.test(m.text)) {
      /** @type {Set<string>} */ const targets = new Set()
      try {
        // (every split point of the table: pages, layouts, catch: — what the render-mode checks start from)
        for (const s of compileRoutes(m.text, { filename: f }).lazy) {
          const t = resolveFile(f, s)
          if (t) targets.add(t)
        }
      } catch {}
      // (also catch:, lazy tables, guard targets: every string the route compiler would make lazy)
      for (const s of m.text.matchAll(/\b(?:page|layout|catch\s*:)\s*\(?\s*(['"])(\.[^'"]+)\1/g)) {
        const t = resolveFile(f, s[2])
        if (t) targets.add(t)
      }
      routeTargets.set(f, targets)
      for (const t of targets) visit(t)
    }
  }
  for (const r of roots) visit(r)
  const routed = new Set([...routeTargets.values()].flatMap((s) => [...s]))

  // who imports what: file → name → importers (local names)
  /** @type {Map<string, Map<string, { file: string, local: string }[]>>} */
  const importedBy = new Map()
  for (const [f, m] of info)
    for (const i of m.imports) {
      const t = resolveFile(f, i.spec)
      if (!t) continue
      const names = importedBy.get(t) ?? new Map()
      importedBy.set(t, names)
      for (const n of i.names) names.set(n.imported, [...(names.get(n.imported) ?? []), { file: f, local: n.local }])
      if (i.dynamic) names.set('*', [...(names.get('*') ?? []), { file: f, local: '*' }])
    }
  /** is `local` read in `file` beyond its import (and, in the file that declares it, beyond its declaration)? */
  const read = (/** @type {string} */ file, /** @type {string} */ local, declared = false) => {
    const text = info.get(file)?.text ?? ''
    const body = text.replace(/^\s*import[^;\n]*(?:;|\n)/gm, '')
    const hits = body.match(new RegExp(`(^|[^\\w$.])${local.replace(/\$/g, '\\$')}(?![\\w$])`, 'g'))?.length ?? 0
    return hits > (declared ? 1 : 0)
  }

  // ---- components
  for (const [f, m] of info)
    for (const c of m.components) {
      const where = { file: rel(f), line: c.line, name: c.name }
      if (!reached.has(f)) {
        unused.push({ kind: 'component', ...where, confidence: 'certain', reason: 'no entry, route or expose reaches its module' })
        continue
      }
      if (routed.has(f) || roots.includes(f) || !c.exported) {
        // a page or layout (the router renders it), or a component used inside its own file
        if (!c.exported && !m.usages.some((/** @type {any} */ u) => u.name === c.name || u.name.startsWith(c.name + '.')) && !read(f, c.name, true)) unused.push({ kind: 'component', ...where, confidence: 'certain', reason: 'defined, never rendered or referenced' })
        continue
      }
      const users = importedBy.get(f)?.get(c.exported) ?? []
      if (!users.length && !importedBy.get(f)?.has('*')) unused.push({ kind: 'component', ...where, confidence: 'certain', reason: 'exported, imported nowhere' })
      else if (users.length && users.every((u) => !info.get(u.file)?.usages.some((/** @type {any} */ x) => x.name === u.local || x.name.startsWith(u.local + '.'))))
        unused.push({ kind: 'component', ...where, confidence: 'likely', reason: `imported, never rendered as a tag (${users.map((u) => rel(u.file)).join(', ')}): perhaps passed on as a value (<Dynamic>, lazy)` })
    }

  // ---- stores and signals in plain modules
  for (const [f, m] of info)
    for (const s of m.states) {
      const users = importedBy.get(f)?.get(s.name) ?? []
      const where = { kind: s.kind, name: s.name, file: rel(f), line: s.line }
      if (!users.length && !read(f, s.name, true)) unused.push({ ...where, confidence: 'certain', reason: 'exported, imported nowhere' })
      else if (users.length && users.every((u) => !read(u.file, u.local)) && !read(f, s.name, true)) unused.push({ ...where, confidence: 'certain', reason: `imported by ${users.map((u) => rel(u.file)).join(', ')}, never read` })
    }

  // ---- states nothing writes (the compiler's analysis; reached or not, the file says it)
  for (const [f, m] of info)
    for (const s of m.neverWritten) unused.push({ kind: 'state', name: s.name, file: rel(f), line: s.line, confidence: 'certain', reason: 'nothing writes it: the build makes it a constant (QX-STATE-NEVER-WRITTEN)', fixes: s.fixes })

  // ---- events nobody listens to
  for (const [f, m] of info)
    for (const c of m.components) {
      if (!c.emits.length || !c.exported) continue
      const users = importedBy.get(f)?.get(c.exported) ?? []
      const tags = users.flatMap((u) => info.get(u.file)?.usages.filter((/** @type {any} */ x) => x.name === u.local) ?? [])
      if (!tags.length) continue // (the component itself is unused: reported above)
      const asValue = users.some((u) => read(u.file, u.local) && !info.get(u.file)?.usages.some((/** @type {any} */ x) => x.name === u.local))
      for (const ev of c.emits) {
        const bound = ev.startsWith('update:') && tags.some((/** @type {any} */ t) => t.binds.includes(ev.slice(7)))
        if (!bound && !tags.some((/** @type {any} */ t) => t.events.includes(ev))) unused.push({ kind: 'event', name: `${c.name} ${ev}`, file: rel(f), line: c.line, confidence: asValue ? 'likely' : 'certain', reason: `declared in emits, no use of <${c.name}> listens (on:${ev})` })
      }
    }

  // ---- exposes no shell in the workspace imports
  const remoteName = /\bname\s*:\s*(['"])([^'"]+)\1/.exec(fedText)?.[2]
  if (exposes.length && remoteName) {
    let ws = root
    // (the nearest workspace above the project)
    for (let d = dirname(root); d !== dirname(d); d = dirname(d))
      if (existsSync(join(d, 'pnpm-workspace.yaml')) || (existsSync(join(d, 'package.json')) && /"workspaces"/.test(readFileSync(join(d, 'package.json'), 'utf8')))) {
        ws = d
        break
      }
    /** @type {string[]} */ const shells = []
    const find = (/** @type {string} */ d, depth = 0) => {
      if (depth > 4) return
      for (const e of readdirSync(d, { withFileTypes: true }))
        if (e.isDirectory() && !SKIP.has(e.name) && !e.name.startsWith('.')) find(join(d, e.name), depth + 1)
        else if (e.name === 'qat.federate.js' && d !== root && new RegExp(`\\b${remoteName}\\s*:`).test(readFileSync(join(d, e.name), 'utf8'))) shells.push(d)
    }
    if (ws !== root) find(ws)
    const shellText = shells.map((d) => modules(d).map((f) => readFileSync(f, 'utf8')).join('\n')).join('\n')
    for (const e of exposes) {
      const sub = e.key.slice(2)
      const used = new RegExp(`(remote|expose)\\(\\s*['"]${remoteName}['"]\\s*,\\s*['"]\\./${sub}['"]|['"]${remoteName}/${sub}['"]`).test(shellText)
      if (!used) unused.push({ kind: 'expose', name: `${remoteName} ${e.key}`, file: 'qat.federate.js', line: 1, confidence: shells.length ? 'certain' : 'likely', reason: shells.length ? `no shell in the workspace imports it (${shells.map((d) => toURLPath(relative(ws, d))).join(', ')})` : 'no shell in this workspace uses this remote: one elsewhere may' })
    }
  }

  // ---- global CSS rules no markup matches
  /** @type {string[]} */ const sheets = []
  if (existsSync(html)) for (const m of readFileSync(html, 'utf8').matchAll(/<link\b[^>]*rel=["']stylesheet["'][^>]*href=["']\/?([^"':]+)["']/g)) existsSync(join(root, m[1])) && sheets.push(join(root, m[1]))
  // (and stylesheets imported from modules — not a `.tsx` component's own, `with { scope: 'component' }`)
  for (const [f, m] of info)
    for (const i of m.imports) {
      if (!/\.css$/.test(i.spec) || new RegExp(`['"]${i.spec.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}['"]\\s*with\\s*\\{\\s*scope`).test(m.text)) continue
      const t = resolve(dirname(f), i.spec)
      if (existsSync(t) && !sheets.includes(t)) sheets.push(t)
    }
  if (sheets.length) {
    const used = new Set()
    let dynamic = false
    for (const m of info.values()) {
      const c = classesUsed(m.text)
      for (const x of c.used) used.add(x)
      dynamic ||= c.dynamic
    }
    for (const sheet of sheets) {
      const css = readFileSync(sheet, 'utf8')
      for (const r of indexCSS(css).rules) {
        const classes = r.selectors.flatMap((/** @type {string} */ s) => [...s.matchAll(/\.([\w-]+)/g)].map((m) => m[1]))
        if (!classes.length || r.selectors.some((/** @type {string} */ s) => !/\.([\w-]+)/.test(s))) continue // (element/root selectors always apply)
        if (classes.some((c) => used.has(c))) continue
        const line = css.slice(0, r.start).split('\n').length
        unused.push({ kind: 'css', name: r.selectors.join(', '), file: rel(sheet), line, confidence: dynamic ? 'likely' : 'certain', reason: dynamic ? 'no markup uses its classes (some class names are built at runtime)' : 'no markup uses its classes' })
      }
    }
  }

  // ---- grouped by package
  /** @type {Map<string, { name: string, dir: string, unused: typeof unused }>} */
  const groups = new Map()
  for (const u of unused) {
    let d = dirname(join(root, u.file))
    while (d.startsWith(root) && d !== root && !existsSync(join(d, 'package.json'))) d = dirname(d)
    const pj = join(d, 'package.json')
    const name = existsSync(pj) ? (JSON.parse(readFileSync(pj, 'utf8')).name ?? basename(d)) : basename(d)
    const g = groups.get(d) ?? { name, dir: toURLPath(relative(root, d)) || '.', unused: /** @type {typeof unused} */ ([]) }
    g.unused.push(u)
    groups.set(d, g)
  }
  return { packages: [...groups.values()] }
}

/** the text `qatjs check --unused` prints */
export function formatUnused(/** @type {ReturnType<typeof findUnused>} */ r) {
  const all = r.packages.flatMap((p) => p.unused)
  if (!all.length) return 'qatjs check --unused: nothing unused found'
  const lines = []
  for (const p of r.packages) {
    lines.push(`${p.name} (${p.dir})`)
    for (const u of p.unused) lines.push(`  ${u.kind.padEnd(9)} ${u.name}  ${u.file}:${u.line}  ${u.confidence} — ${u.reason}`)
  }
  const certain = all.filter((u) => u.confidence === 'certain').length
  lines.push(`${all.length} unused (${certain} certain, ${all.length - certain} likely); nothing was deleted`)
  return lines.join('\n')
}
