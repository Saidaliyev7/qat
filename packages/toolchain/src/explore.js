// `qatjs check --explore` (9c B6, additions §6.4): every component with `invariant()` rules, explored
// by @qatjs/test's explore() in the app's Vitest (happy-dom, the real runtime): the event orders that
// break a rule, minimized, each as QX-INVARIANT-VIOLATED with a generated test
// (tests/explore/<component>-<n>.test.ts) and a replay file (the sequence, v1) beside it. Rules that
// read what no event changes are QX-INVARIANT-UNMODELED: reported, never passed silently.
//
// What a component is explored with comes from the app, not a config file:
//   - its mocked calls: what it awaits from the app's modules (and what its loads and forms call);
//   - a route page's props: its route's `load` from routes.js, run as the route would (`{ data }`);
//     `keep: true` adds the suspend and the restore;
//   - each run starts from the same store state (the devtools snapshot) and empty storage.
//
//   qatjs check --explore [dir] [--depth 5] [--walks 2000] [--seed 1] [--walk 10] [--json] [--only <file>]
//
// The result is the same on any machine for the same seed: the bounds are counts (states, walks);
// time only caps a run that would not end, and the report says so (`capped: 'time'`).
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { basename, dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { compile } from '@qatjs/compiler'
import { parseSync } from 'oxc-parser'

const posix = (/** @type {string} */ p) => p.split('\\').join('/')
const EXT = ['', '.js', '.ts', '.jsx', '.tsx', '.qx', '.mjs', '/index.js', '/index.ts']

/** the app's source files (.qx, .tsx, .jsx) */
function sources(/** @type {string} */ dir) {
  /** @type {string[]} */ const out = []
  const walk = (/** @type {string} */ d) => {
    for (const f of readdirSync(d)) {
      if (f === 'node_modules' || f.startsWith('.')) continue
      const p = join(d, f)
      if (statSync(p).isDirectory()) walk(p)
      else if (/\.(qx|tsx|jsx)$/.test(f) && !/\.(test|spec)\./.test(f)) out.push(p)
    }
  }
  if (existsSync(dir)) walk(dir)
  return out
}

/** a relative import of `from`, resolved to a file */
function resolveSpec(/** @type {string} */ from, /** @type {string} */ spec) {
  if (!spec.startsWith('.')) return null
  const base = resolve(dirname(from), spec)
  for (const x of EXT) if (existsSync(base + x) && statSync(base + x).isFile()) return base + x
  return null
}

/** policy.json's roles (role → its permissions, `*` for every one), or null when the app has none */
export function policyRoles(/** @type {string} */ root) {
  const f = join(root, 'policy.json')
  if (!existsSync(f)) return null
  const roles = JSON.parse(readFileSync(f, 'utf8')).roles
  return roles && typeof roles === 'object' && Object.keys(roles).length ? /** @type {Record<string, string[]>} */ (roles) : null
}

/** does `file`, or a module it imports from the app (relatively, at any depth), ask @qatjs/policy? */
export function usesPolicy(/** @type {string} */ file, seen = new Set()) {
  if (seen.has(file)) return false
  seen.add(file)
  const code = readFileSync(file, 'utf8')
  if (/from\s*['"]@qatjs\/policy['"]/.test(code)) return true
  for (const m of code.matchAll(/(?:from|import)\s*\(?\s*['"](\.{1,2}\/[^'"]+)['"]/g)) {
    const to = resolveSpec(file, m[1])
    if (to && usesPolicy(to, seen)) return true
  }
  return false
}

/** walk an oxc AST */
function walk(/** @type {any} */ n, /** @type {(n: any, parent: any) => void} */ f, /** @type {any} */ parent = null) {
  if (!n || typeof n !== 'object') return
  if (Array.isArray(n)) return n.forEach((x) => walk(x, f, parent))
  if (typeof n.type === 'string') f(n, parent)
  for (const k in n) if (k !== 'parent' && n[k] && typeof n[k] === 'object') walk(n[k], f, n.type ? n : parent)
}

/**
 * The calls a file waits on from the app's own modules — `await api.pay()`, a `load(() => api.get())`,
 * a `form(api.orders.create)` — by the imported binding: what explore() answers for it.
 * @returns {{ local: string, paths: string[], file: string, name: string }[]}
 */
export function awaitedImports(/** @type {string} */ file, /** @type {string} */ code) {
  // (a .qx file's top-level <style> is no TSX: blanked, its lines kept — a file with one was read as
  // empty, and none of its calls was mocked: the explorer drove the app's real API, 14 D Q10)
  code = code.replace(/^<style\b[\s\S]*?^<\/style>/gm, (m) => m.replace(/[^\n]/g, ' '))
  const ast = parseSync(file.replace(/\.qx$/, '.tsx'), code, { sourceType: 'module', lang: file.endsWith('.ts') ? 'ts' : 'tsx' }).program
  /** @type {Map<string, { file: string, name: string }>} */ const imports = new Map()
  for (const st of ast.body)
    if (st.type === 'ImportDeclaration' && st.importKind !== 'type') {
      const target = resolveSpec(file, String(st.source.value))
      if (target)
        for (const sp of /** @type {any[]} */ (st.specifiers)) if (sp.type !== 'ImportNamespaceSpecifier') imports.set(sp.local.name, { file: target, name: sp.type === 'ImportDefaultSpecifier' ? 'default' : (sp.imported.name ?? sp.imported.value) })
    }
  /** @type {Map<string, Set<string>>} */ const used = new Map()
  // (the binding a member chain starts from, and its path: `api.orders.create` → api, orders.create)
  const rootOf = (/** @type {any} */ e) => {
    /** @type {string[]} */ const path = []
    while (e?.type === 'MemberExpression' && !e.computed) path.unshift(e.property.name), (e = e.object)
    return e?.type === 'Identifier' ? { name: e.name, path: path.join('.') } : null
  }
  const use = (/** @type {{ name: string, path: string } | null} */ r) => r && r.path && imports.has(r.name) && used.set(r.name, new Set([...(used.get(r.name) ?? []), r.path]))
  walk(ast, (n) => {
    // await x.y(…), load(() => x.y(…)), form(x.y)
    if (n.type === 'AwaitExpression' && n.argument?.type === 'CallExpression') use(rootOf(n.argument.callee))
    if (n.type === 'CallExpression' && n.callee.type === 'Identifier' && (n.callee.name === 'load' || n.callee.name === 'form')) {
      const a = n.arguments[0]
      if (a?.type === 'MemberExpression') use(rootOf(a))
      else walk(a, (m) => m.type === 'CallExpression' && use(rootOf(m.callee)))
    }
  })
  return [...used].map(([local, paths]) => ({ local, paths: [...paths], .../** @type {{ file: string, name: string }} */ (imports.get(local)) }))
}

/**
 * A route page's props and options from routes.js: `page('./pages/x.qx', { load, keep })` — the load's
 * source (run with the route's arguments), its imports, and `keep`.
 * @returns {Map<string, { load: string | null, keep: boolean, imports: string[] }>} page file → its route
 */
export function routePages(/** @type {string} */ root) {
  /** @type {Map<string, { load: string | null, keep: boolean, imports: string[] }>} */ const out = new Map()
  const file = ['src/routes.js', 'src/routes.ts'].map((f) => join(root, f)).find(existsSync)
  if (!file) return out
  const code = readFileSync(file, 'utf8')
  const ast = parseSync(file, code, { sourceType: 'module', lang: file.endsWith('.ts') ? 'ts' : 'js' }).program
  // (the imports the loads may read, with their paths made absolute)
  const imports = ast.body
    .filter((/** @type {any} */ s) => s.type === 'ImportDeclaration' && s.specifiers.length && String(s.source.value).startsWith('.'))
    .map((/** @type {any} */ s) => {
      const target = resolveSpec(file, String(s.source.value))
      return target ? code.slice(s.start, s.end).replace(/(['"])[^'"]+\1\s*;?$/, JSON.stringify(pathToFileURL(target).href)) : null
    })
    .filter(Boolean)
  walk(ast, (n) => {
    if (n.type !== 'CallExpression' || n.callee.type !== 'Identifier' || n.callee.name !== 'page') return
    const [spec, opts] = n.arguments
    if (spec?.type !== 'Literal' || typeof spec.value !== 'string') return
    const page = resolveSpec(file, spec.value)
    if (!page) return
    const prop = (/** @type {string} */ k) => opts?.type === 'ObjectExpression' ? opts.properties.find((/** @type {any} */ p) => p.type === 'Property' && (p.key.name ?? p.key.value) === k) : null
    const load = prop('load')
    const src = load ? code.slice(load.value.start, load.value.end) : null
    const keep = !!prop('keep')
    // (a route whose load only redirects or throws is not the page's data: another route's is)
    const prev = out.get(page)
    if (prev && (!src || /\bredirect\(|\bthrow\b|Promise\.reject/.test(src))) return
    out.set(page, { load: src && !/\bredirect\(|Promise\.reject/.test(src) ? src : null, keep: keep || !!prev?.keep, imports: /** @type {string[]} */ (imports) })
  })
  return out
}

/**
 * Explore the app's components that have rules.
 * @param {string} dir the app
 * @param {{ depth?: number, walk?: number, walks?: number, seed?: number, only?: string | null, write?: boolean, log?: (s: string) => void }} [o]
 */
export async function exploreApp(dir, o = {}) {
  const root = resolve(dir)
  const log = o.log ?? console.error
  const src = join(root, 'src')
  /** @type {any[]} */ const unmodeled = []
  /** @type {any[]} */ const targets = []
  const routes = routePages(root)
  // (a page that asks the policy is explored once per role: what a clerk may do is not what a
  // viewer may, and one role's run proves nothing of the others' — 14, owner)
  const roles = policyRoles(root)
  // (the app's router, created before any page: query(), params() and navigate() read it)
  const routesFile = ['src/routes.js', 'src/routes.ts'].map((f) => join(root, f)).find(existsSync) ?? null
  for (const file of sources(src)) {
    if (o.only && !posix(file).endsWith(posix(o.only))) continue
    const code = readFileSync(file, 'utf8')
    if (!/\binvariant\s*\(/.test(code)) continue
    const rel = posix(relative(root, file))
    const r = compile(code, { filename: file, record: rel, invariant: true })
    const rules = /** @type {any[]} */ (r.meta.invariants ?? [])
    if (!rules.length) continue
    for (const d of r.diagnostics) if (d.code === 'QX-INVARIANT-UNMODELED') unmodeled.push({ file: rel, line: d.line, col: d.col, code: d.code, severity: 'warning', message: d.message, fix: d.fix ?? null })
    const comps = /** @type {any[]} */ (r.meta.components).filter((c) => c.exported && rules.some((x) => x.component === c.name))
    const route = routes.get(file)
    const asRoles = roles && usesPolicy(file) ? Object.entries(roles) : [[null, null]]
    for (const c of comps)
      for (const [role, allowed] of asRoles)
        targets.push({ id: `${rel}#${c.name}${role ? ` as ${role}` : ''}`, file, rel, export: c.exported, name: c.name, role, allowed, rules: rules.filter((x) => x.component === c.name), mocks: awaitedImports(file, code), route: route ?? null })
  }
  if (!targets.length) {
    // (say why nothing ran: the scope is src/, and a component is explored for its invariant() rules, 14 D Q9)
    log(`explored 0 components: no component under the app's src/ has invariant() rules${existsSync(src) ? '' : ` (${posix(relative(process.cwd(), root)) || '.'} has no src/ folder)`}`)
    return { schema: 1, seed: o.seed ?? 1, components: [], diagnostics: unmodeled, written: [] }
  }

  // the run: one generated spec in the app's Vitest, with @qatjs/test's plugin
  const req = createRequire(join(root, 'package.json'))
  /** @type {any} */ let vitest
  /** @type {any} */ let plugin
  try {
    vitest = await import(pathToFileURL(req.resolve('vitest/node')).href)
    plugin = await import(pathToFileURL(req.resolve('@qatjs/test/vitest')).href)
  } catch {
    throw new Error(`qatjs check --explore: Vitest and @qatjs/test are not installed in ${root} (npm i -D vitest happy-dom @qatjs/test)`)
  }
  const work = join(root, 'node_modules/.qat/explore')
  rmSync(work, { recursive: true, force: true })
  mkdirSync(work, { recursive: true })
  const reportFile = join(work, 'report.json')
  const spec = join(work, 'explore.test.js')
  writeFileSync(spec, specOf(targets, { depth: o.depth ?? 5, walk: o.walk ?? 10_000, walks: o.walks ?? 2000, seed: o.seed ?? 1, reportFile, routesFile }))
  const ctx = await vitest.startVitest('test', [spec], { root, watch: false, run: true, config: false, include: [posix(relative(root, spec))], reporters: [{ onInit() {} }], testTimeout: 0, hookTimeout: 0, fsModuleCache: false /* (a spec written for this run: nothing to keep, and the app's own Vitest cache — which a run of its tests may be writing — is left alone, D345) */ }, { root, plugins: [plugin.qat()], test: { include: [posix(relative(root, spec))], exclude: [] } })
  await ctx?.close()
  if (!existsSync(reportFile)) throw new Error('qatjs check --explore: the exploration did not finish (see the Vitest output above)')
  const results = JSON.parse(readFileSync(reportFile, 'utf8'))

  // the findings: diagnostics, generated tests and replay files
  /** @type {any[]} */ const diagnostics = [...unmodeled]
  /** @type {string[]} */ const written = []
  const tests = join(root, 'tests/explore')
  for (const res of results) {
    const t = targets.find((x) => x.id === res.id)
    if (res.error) {
      diagnostics.push({ file: t.rel, line: 1, col: 1, code: 'QX-INVARIANT-UNMODELED', severity: 'warning', message: `${t.name} could not be explored: ${res.error}`, fix: null })
      continue
    }
    // (what reached the network outside a run — a request at import, or after a run ended: refused,
    // never sent, and the exploration stopped there; 14 D, the owner)
    if (res.stats?.unmocked?.length)
      diagnostics.push({ file: t.rel, line: 1, col: 1, code: 'QX-EXPLORE-UNMOCKED', severity: 'error', message: `${t.name}${t.role ? ` as ${t.role}` : ''}: the exploration stopped — ${res.stats.unmocked.join(', ')} reached the network outside a run (refused, not sent). A run answers fetch, XMLHttpRequest, WebSocket and EventSource; a request made when a module loads, or after its component is gone, is no run's`, fix: null })
    res.findings.forEach((/** @type {any} */ f, /** @type {number} */ i) => {
      const line = Number(/:(\d+)/.exec(f.where)?.[1] ?? 1)
      const base = `${t.name.toLowerCase()}${t.role ? '-' + t.role.toLowerCase().replace(/\W+/g, '-') : ''}-${i + 1}`
      const steps = f.sequence.map((/** @type {any} */ s) => s.label).join(' → ') || '(on mount)'
      diagnostics.push({
        file: t.rel,
        line,
        col: 1,
        code: 'QX-INVARIANT-VIOLATED',
        severity: 'error',
        message: `${t.role ? `as ${t.role}: ` : ''}'${f.message}' breaks after ${steps}: ${f.reason}`,
        sequence: f.sequence.map((/** @type {any} */ s) => s.step),
        fix: f.fix ? { message: f.fix.message, pattern: f.fix.pattern } : null,
        test: o.write === false ? null : posix(relative(root, join(tests, base + '.test.ts'))),
      })
      if (o.write === false) return
      mkdirSync(tests, { recursive: true })
      writeFileSync(join(tests, base + '.json'), JSON.stringify(f.replay, null, 2) + '\n')
      writeFileSync(join(tests, base + '.test.ts'), testOf(t, f, base, tests, routesFile))
      written.push(posix(relative(root, join(tests, base + '.test.ts'))), posix(relative(root, join(tests, base + '.json'))))
    })
  }
  log(`explored ${results.length} component${results.length === 1 ? '' : 's'}`)
  return { schema: 1, seed: o.seed ?? 1, components: results.map((/** @type {any} */ r) => ({ id: r.id, rules: r.rules, findings: (r.findings ?? []).length, stats: r.stats, error: r.error ?? null })), diagnostics, written }
}

/** the spec that runs explore() on each target and writes the report */
function specOf(/** @type {any[]} */ targets, /** @type {{ depth: number, walk: number, walks: number, seed: number, reportFile: string, routesFile: string | null }} */ o) {
  const url = (/** @type {string} */ f) => JSON.stringify(pathToFileURL(f).href)
  const imports = [...new Set(targets.flatMap((t) => t.route?.load ? t.route.imports : []))]
  const items = targets.map(
    (t) => `  {
    id: ${JSON.stringify(t.id)},
    load: async () => (await import(${url(t.file)}))[${JSON.stringify(t.export)}],
    mock: async () => ({ ${t.mocks.map((/** @type {any} */ m) => `${JSON.stringify(m.local)}: (await import(${url(m.file)}))[${JSON.stringify(m.name)}]`).join(', ')} }),
    props: ${t.route?.load ? `async () => ({ data: await (${t.route.load})({ params: {}, query: {}, signal: new AbortController().signal, parent: async () => ({}) }) })` : 'async () => ({})'},
    only: ${JSON.stringify(Object.fromEntries(t.mocks.map((/** @type {any} */ m) => [m.local, m.paths])))},
    keep: ${!!t.route?.keep},${t.allowed ? `\n    allowed: ${JSON.stringify(t.allowed)},` : ''}
  },`,
  )
  return `// Generated by qatjs check --explore: each component with invariant() rules, explored. Not for editing.
import { writeFileSync } from 'node:fs'
import { it } from 'vitest'
import { explore, label, loading, toSequence } from '@qatjs/test/explore'
${targets.some((t) => t.allowed) ? "import { providePolicy } from '@qatjs/policy'\n" : ''}${imports.join('\n')}

const targets = [
${items.join('\n')}
]

it('explore', async () => {
${o.routesFile ? `  await import(${url(o.routesFile)})
` : ''}  const out = []
  for (const t of targets) {
    try {
      // (the role's resolver, for code outside any component — a page rendered alone reads it)
      if (t.allowed) providePolicy((p) => t.allowed.includes('*') || t.allowed.includes(p))
      // (a request its modules make as they load: refused, and the exploration stops on it)
      const Comp = await loading(t.load)
      // (through: a call answered ok gets what the app's own function returns)
      const r = await explore(Comp, { mock: t.mock, only: t.only, props: t.props, keep: t.keep, through: true, depth: ${o.depth}, walk: ${o.walk}, walks: ${o.walks}, seed: ${o.seed}, name: t.id, reset: true })
      out.push({ id: t.id, rules: r.rules, stats: r.stats, findings: r.findings.map((f) => ({ ...f, sequence: f.sequence.map((s) => ({ step: s, label: label(s) })), replay: toSequence(f) })) })
    } catch (e) {
      out.push({ id: t.id, error: String(e?.stack ?? e).split('\\n').slice(0, 3).join(' ') })
    }
  }
  writeFileSync(${JSON.stringify(o.reportFile)}, JSON.stringify(out))
})
`
}

/** the generated test for one finding: replays its sequence; passes once the rule holds */
function testOf(/** @type {any} */ t, /** @type {any} */ f, /** @type {string} */ base, /** @type {string} */ dir, /** @type {string | null} */ routesFile = null) {
  const rel = (/** @type {string} */ p) => {
    const r = posix(relative(dir, p))
    return r.startsWith('.') ? r : './' + r
  }
  const steps = f.sequence.map((/** @type {any} */ s) => s.label).join(' → ') || '(on mount)'
  return `// Generated by qatjs check --explore (${new Date().toISOString().slice(0, 10)}): '${f.message}' (${f.where}) breaks after
// ${steps}.
// ${f.reason}
${f.fix ? `// Fix: ${f.fix.message}\n` : ''}// This test replays that sequence (${base}.json, which qatjs replay also opens) and passes once the rule holds.
import { expect, it } from 'vitest'
import { replay } from '@qatjs/test/explore'
${t.allowed ? "import { providePolicy } from '@qatjs/policy'\n" : ''}import sequence from './${base}.json' with { type: 'json' }
${t.route?.load ? t.route.imports.map((/** @type {string} */ s) => s.replace(/"file:\/\/[^"]+"/, (m) => JSON.stringify(rel(fileURLToPath(JSON.parse(m)))))).join('\n') + '\n' : ''}
it(${JSON.stringify(`${t.name}${t.role ? ` as ${t.role}` : ''}: ${f.message}`)}, async () => {
${t.allowed ? `  // (as ${t.role}: policy.json's permissions for the role)\n  providePolicy((p) => ${JSON.stringify(t.allowed)}.includes('*') || ${JSON.stringify(t.allowed)}.includes(p))\n` : ''}${routesFile ? `  await import(${JSON.stringify(rel(routesFile))})
` : ''}  const { [${JSON.stringify(t.export)}]: Comp } = await import(${JSON.stringify(rel(t.file))})
  const r = await replay(Comp, sequence, {
    mock: async () => ({ ${t.mocks.map((/** @type {any} */ m) => `${JSON.stringify(m.local)}: (await import(${JSON.stringify(rel(m.file))}))[${JSON.stringify(m.name)}]`).join(', ')} }),
    only: ${JSON.stringify(Object.fromEntries(t.mocks.map((/** @type {any} */ m) => [m.local, m.paths])))},
    props: ${t.route?.load ? `async () => ({ data: await (${t.route.load})({ params: {}, query: {}, signal: new AbortController().signal, parent: async () => ({}) }) })` : 'async () => ({})'},${t.route?.keep ? '\n    keep: true,' : ''}
    through: true,
  })
  expect(r.broken).not.toContain(${JSON.stringify(f.message)})
})
`
}

/** the findings as `qatjs check` prints them */
export function printExplore(/** @type {any} */ r) {
  const lines = []
  for (const d of r.diagnostics) {
    lines.push(`${d.file}:${d.line}:${d.col} ${d.severity} ${d.code} ${d.message}`)
    if (d.fix) lines.push(`  fix: ${d.fix.message}`)
    if (d.test) lines.push(`  test: ${d.test}`)
  }
  for (const c of r.components) lines.push(`${c.id}: ${c.rules.length} rule${c.rules.length === 1 ? '' : 's'}, ${c.findings} finding${c.findings === 1 ? '' : 's'}${c.stats ? ` — ${c.stats.states} states, ${c.stats.sequences} sequences, ${c.stats.walks} walks, depth ${c.stats.depth}${c.stats.capped ? ` (capped: ${c.stats.capped})` : ''}, ${(c.stats.ms / 1000).toFixed(1)} s` : ''}`)
  lines.push(`seed ${r.seed} (the same seed explores the same way); an absence of findings is bounded by the depth and the walks, not a proof`)
  return lines.join('\n')
}

export { basename }
