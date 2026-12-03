// Core trimming (additions §6.2): `qatjs compress` keeps only the runtime units an app uses.
//
// The catalogue is the runtime's own (`qat/units.json`, shipped with the version it describes):
// units with `exports`/`entry` drop out by tree shaking, unit `flags` are build-time constants that
// remove an algorithm inside the modules that stay. The trimmed core is built from `qat/dist/units/`
// (the same modules as `dist/`, flags left free) with the flags defined from what the app uses.
//
// What an app uses is read from the compiled modules (standard ESM calling the public runtime API,
// so `.qx`, `.tsx`, plain `.js`/`.ts` and packages are read the same way): each call of a runtime
// export, with the arguments that pick an algorithm (`on`'s event type and options, `list`'s key and
// index, `template`'s svg flag, `render`'s options). Anything the reader cannot follow (a namespace
// import, a CommonJS `require`, a runtime export passed around as a value, an event type that is not a literal) keeps
// everything it could reach: trimming errs on the side of the full core, never the other way.
import { existsSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { parseSync } from 'oxc-parser'
import { packageDir } from './modules.js'
import { toURLPath } from './paths.js'

/** @typedef {{ file: string, line: number, col: number }} At */
/** @typedef {{ unit: string, at: At, syntax: string, type?: string }} Finding */
/** @typedef {{ dir: string, units: Record<string, any>, flags: Record<string, unknown>, renderer?: Record<string, string>, delegated: RegExp, exports: Record<string, string>, names: string[], version: string }} Catalogue */

/**
 * The runtime's unit catalogue, or null when the installed qat has none (then nothing is trimmed).
 * @param {string} root
 * @returns {Catalogue | null}
 */
export function catalogue(root) {
  const dir = packageDir('@qatjs/core', root) ?? packageDir('@qatjs/core', join(import.meta.dirname, '..'))
  if (!dir || !existsSync(join(dir, 'units.json')) || !existsSync(join(dir, 'dist/units/index.js'))) return null
  const c = JSON.parse(readFileSync(join(dir, 'units.json'), 'utf8'))
  const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'))
  /** @type {Record<string, string>} specifier → its file in dist/units */
  const exports = {}
  for (const [sub, e] of Object.entries(pkg.exports ?? {})) {
    const file = typeof e === 'string' ? e : /** @type {any} */ (e).default
    if (typeof file === 'string' && file.startsWith('./dist/')) exports[sub === '.' ? '@qatjs/core' : '@qatjs/core' + sub.slice(1)] = join(dir, 'dist/units', file.slice('./dist/'.length))
  }
  // the `qat` entry's exports (the last export clause of the built entry)
  const index = readFileSync(exports['@qatjs/core'], 'utf8')
  const clause = [...index.matchAll(/export\s*\{([^}]*)\}/g)].pop()?.[1] ?? ''
  const names = clause.split(',').map((x) => x.trim().split(/\s+as\s+/).pop() ?? '').filter(Boolean)
  return { dir, units: c.units, flags: c.flags, renderer: c.renderer, delegated: new RegExp(`^(${c.delegated})$`), exports, names, version: pkg.version }
}

/** every flag at its full value: the full core (what `dist/` is) */
export const fullDefine = (/** @type {Catalogue} */ cat) => Object.fromEntries(Object.entries(cat.flags).map(([k, v]) => [k, JSON.stringify(v)]))

/** the unit of a runtime export (`qat` entry) or of a secondary entry */
function unitsOf(/** @type {Catalogue} */ cat, /** @type {string} */ spec, /** @type {string} */ name) {
  const out = []
  for (const [u, d] of Object.entries(cat.units)) if (spec === '@qatjs/core' ? d.exports?.includes(name) : d.entry === spec) out.push(u)
  return out
}

// ------------------------------------------------------------------ source positions

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
/** a v3 source map's mappings as [genLine][] = [genCol, srcLine, srcCol][] */
function decode(/** @type {string} */ mappings) {
  const lines = []
  let sl = 0
  let sc = 0
  for (const line of mappings.split(';')) {
    const segs = []
    let gc = 0
    for (const seg of line.split(',')) {
      if (!seg) continue
      const v = []
      for (let i = 0, n = 0, shift = 0; i < seg.length; i++) {
        const d = B64.indexOf(seg[i])
        n += (d & 31) << shift
        if (d & 32) shift += 5
        else v.push(n & 1 ? -(n >>> 1) : n >>> 1), (n = 0), (shift = 0)
      }
      gc += v[0]
      if (v.length >= 4) (sl += v[2]), (sc += v[3]), segs.push([gc, sl, sc])
    }
    lines.push(segs)
  }
  return lines
}

/** offset → 1-based { line, col } in `code`, through `map` (compiled modules) to the source */
function locator(/** @type {string} */ code, /** @type {any} */ map) {
  const starts = [0]
  for (let i = 0; i < code.length; i++) if (code.charCodeAt(i) === 10) starts.push(i + 1)
  const lines = map?.mappings ? decode(map.mappings) : null
  return (/** @type {number} */ off) => {
    let lo = 0
    let hi = starts.length - 1
    while (lo < hi) {
      const m = (lo + hi + 1) >> 1
      starts[m] <= off ? (lo = m) : (hi = m - 1)
    }
    const col = off - starts[lo]
    if (!lines) return { line: lo + 1, col: col + 1 }
    // the last segment at or before the column; else the line's first, else the nearest line above
    for (let l = lo; l >= 0; l--) {
      const segs = lines[l] ?? []
      if (!segs.length) continue
      const s = l === lo ? (segs.findLast((x) => x[0] <= col) ?? segs[0]) : segs[segs.length - 1]
      return { line: s[1] + 1, col: s[2] + 1 }
    }
    return { line: lo + 1, col: col + 1 }
  }
}

// ------------------------------------------------------------------ reading a module

const isQat = (/** @type {unknown} */ s) => typeof s === 'string' && (s === '@qatjs/core' || s.startsWith('@qatjs/core/'))
/** is this callee `require`: require(…), module.require(…) — require.resolve(…) is not */
const required = (/** @type {any} */ c) => (c.type === 'Identifier' && c.name === 'require') || (c.type === 'MemberExpression' && !c.computed && c.property.name === 'require')
const literal = (/** @type {any} */ n) => n && (n.type === 'Literal' || n.type === 'StringLiteral') && typeof n.value === 'string'
const absent = (/** @type {any} */ n) => !n || (n.type === 'Identifier' && n.name === 'undefined') || (n.type === 'UnaryExpression' && n.operator === 'void')
const falsy = (/** @type {any} */ n) => absent(n) || ((n.type === 'Literal' || n.type === 'BooleanLiteral') && !n.value)

/**
 * What one module uses of the runtime. `map` is the compiler's source map (positions are reported
 * in the source); `file` is relative to the app root in the findings.
 * @param {Catalogue} cat
 * @param {string} code
 * @param {{ file: string, lang?: 'js' | 'ts' | 'jsx' | 'tsx', map?: any, names?: Set<string> }} options
 *   (`names` collects what the module imports from the `qat` entry; `*` for a namespace import)
 * @returns {Finding[]}
 */
export function scanModule(cat, code, { file, lang = 'js', map = null, names = new Set() }) {
  if (!/@qatjs\/core/.test(code)) return []
  let program
  try {
    program = /** @type {any} */ (parseSync('m.' + lang, code, { lang }).program)
  } catch {
    return []
  }
  const where = locator(code, map)
  /** @type {Finding[]} */
  const out = []
  const at = (/** @type {any} */ node) => ({ file, ...where(node.start) })
  const add = (/** @type {string} */ unit, /** @type {any} */ node, /** @type {string} */ syntax, /** @type {string} */ type = '') => out.push({ unit, at: at(node), syntax, ...(type ? { type } : {}) })
  /** everything (the reader cannot follow this use) */
  const all = (/** @type {any} */ node, /** @type {string} */ why) => add('*', node, why)
  /** @type {Map<string, { spec: string, name: string }>} local binding → runtime export */
  const bound = new Map()
  /** entries imported for their side effect or used through a binding: reported once, at the first use */
  const entryNode = new Map()

  for (const s of program.body) {
    if (s.type === 'ImportDeclaration' && isQat(s.source.value)) {
      const spec = s.source.value
      if (s.importKind === 'type') continue
      if (spec !== '@qatjs/core') entryNode.set(spec, s)
      for (const x of s.specifiers) {
        if (x.importKind === 'type') continue
        if (x.type === 'ImportSpecifier') {
          const name = x.imported.name ?? x.imported.value
          bound.set(x.local.name, { spec, name })
          if (spec === '@qatjs/core') names.add(name)
        } else all(x, `import * from '${spec}'`), names.add('*')
      }
    } else if ((s.type === 'ExportAllDeclaration' || s.type === 'ExportNamedDeclaration') && isQat(s.source?.value) && s.exportKind !== 'type') {
      if (s.type === 'ExportAllDeclaration') all(s, `export * from '${s.source.value}'`), names.add('*')
      else
        for (const x of s.specifiers) {
          const name = x.local.name ?? x.local.value
          if (s.source.value === '@qatjs/core') names.add(name)
          use(s.source.value, name, null, s, `export { ${name} } from '${s.source.value}'`)
        }
    }
  }

  /**
   * The `dom` renderer used directly: `dom.setStyle(…)` is its method's unit, and the renderer as
   * a value (an argument, `dom[name]`) is every unit a method of it belongs to — what could be
   * called through it. Not the whole core, as it once was: no method of the renderer reaches
   * `{for}`'s reconciliation, a transition or a boundary. A renderer made from it,
   * `{ ...dom, text(v) { … } }`, is no use of a unit at all: a method a flag removed is not in the
   * copy either, and what calls it is the unit that flag belongs to — there when the app uses it.
   * (`@qatjs/resume`'s claim renderer is made so: a build that resumes kept the whole core for
   * every app, and told a federation shell it used every delegated event.) (`method`: the
   * member's name.)
   */
  function renderer(/** @type {any} */ node, /** @type {string} */ method) {
    /** @type {Record<string, string> | undefined} method → unit, from the runtime's own catalogue */
    const of = cat.renderer
    // (a runtime from before its catalogue said: everything, as before)
    if (!of) return all(node, 'the `dom` renderer used directly')
    const units = method ? (of[method] ? [of[method]] : []) : [...new Set(Object.values(of))]
    for (const u of units) add(u, node, method ? `\`dom.${method}()\`` : 'the `dom` renderer used as a value', u === 'events.delegated' ? '*' : '')
  }

  /** a use of runtime export `name` of `spec`: a call (`call` set) or anything else */
  function use(/** @type {string} */ spec, /** @type {string} */ name, /** @type {any} */ call, /** @type {any} */ node, /** @type {string} */ syntax = '') {
    if (spec !== '@qatjs/core') {
      const units = unitsOf(cat, spec, name)
      if (entryNode.has(spec)) entryNode.delete(spec)
      for (const u of units) add(u, node, cat.units[u].syntax)
      return
    }
    const args = call?.arguments
    const spread = args?.some((/** @type {any} */ a) => a.type === 'SpreadElement')
    if (!call || spread) {
      // passed as a value (or spread arguments): every algorithm behind it
      if (name === 'dom') return renderer(node, '')
      if (name === 'on') return add('events.direct', node, syntax || '`on` used as a value'), add('events.delegated', node, syntax || '`on` used as a value', '*')
      if (name === 'list') return add('list', node, syntax || '`list` used as a value'), add('list.key', node, syntax || '`list` used as a value'), add('list.index', node, syntax || '`list` used as a value')
      if (name === 'template') add('svg', node, syntax || '`template` used as a value')
      if (name === 'render') add('boundary', node, syntax || '`render` used as a value')
      for (const u of unitsOf(cat, '@qatjs/core', name)) add(u, node, syntax || `\`${name}\` used as a value`)
      return
    }
    switch (name) {
      case 'on': {
        const [, type, , options] = args
        if (!literal(type)) return add('events.direct', node, 'on:… with a computed event type'), add('events.delegated', node, 'on:… with a computed event type', '*')
        const t = type.value
        if (!absent(options)) return add('events.direct', node, `on:${t} with |capture or |passive`)
        return cat.delegated.test(t) ? add('events.delegated', node, `on:${t}`, t) : add('events.direct', node, `on:${t}`)
      }
      case 'list': {
        add('list', node, '{for}')
        if (!absent(args[2])) add('list.key', node, '{for} with key={…}')
        const map = args[1]
        const fn = map && (map.type === 'ArrowFunctionExpression' || map.type === 'FunctionExpression')
        if (!fn || map.params.length > 1 || map.params.some((/** @type {any} */ p) => p.type === 'RestElement')) add('list.index', node, fn ? '{for} with an index' : '{for} with a map function the reader cannot see')
        return
      }
      case 'template':
        if (!falsy(args[1])) add('svg', node, '<svg> template')
        return
      case 'render': {
        const o = args[2]
        const noHandler = absent(o) || (o.type === 'ObjectExpression' && o.properties.every((/** @type {any} */ p) => p.type === 'Property' && !p.computed && (p.key.name ?? p.key.value) !== 'onError'))
        if (!noHandler) add('boundary', node, 'render(…, { onError })')
        return
      }
      case 'toggleClass':
        return add('class', node, literal(args[1]) ? `class:${args[1].value}` : 'class:…')
      case 'style':
        return add('style', node, literal(args[1]) ? `style:${args[1].value}` : 'style:…')
      case 'attr':
      case 'flag':
        return add('attr', node, literal(args[1]) ? `${args[1].value}={…}` : 'an attribute binding')
      case 'prop':
        return add('prop', node, literal(args[1]) ? `the ${args[1].value} property` : 'a property binding')
      case 'dom':
        return renderer(node, '')
    }
    for (const u of unitsOf(cat, '@qatjs/core', name)) add(u, node, cat.units[u].syntax)
  }

  /** the `dom` of a `{ ...dom }` */
  const copied = new Set()
  // every reference to an imported runtime binding
  const walk = (/** @type {any} */ n, /** @type {any} */ parent, /** @type {string} */ key) => {
    if (!n || typeof n !== 'object') return
    if (Array.isArray(n)) {
      for (const x of n) walk(x, parent, key)
      return
    }
    if (n.type === 'ImportDeclaration' || (n.type === 'ExportNamedDeclaration' && n.source) || n.type === 'ExportAllDeclaration') return
    if (n.type === 'ImportExpression' && isQat(n.source?.value)) all(n, `import('${n.source.value}')`)
    // (CommonJS: what `require` returns is the namespace, and nothing here follows where it goes —
    // the bundler resolves it to this same core, so a call through it met a core without its unit.
    // `require(…)` and `module.require(…)`)
    if (n.type === 'CallExpression' && isQat(n.arguments[0]?.value) && required(n.callee)) all(n, `require('${n.arguments[0].value}')`), names.add('*')
    // (`{ ...dom, … }`: a renderer made from the DOM renderer, see renderer())
    if (n.type === 'ObjectExpression') for (const p of n.properties) if (p.type === 'SpreadElement' && p.argument.type === 'Identifier' && bound.get(p.argument.name)?.name === 'dom' && bound.get(p.argument.name)?.spec === '@qatjs/core') copied.add(p.argument)
    if (n.type === 'Identifier' && bound.has(n.name) && !copied.has(n)) {
      const skip = (parent?.type === 'MemberExpression' && key === 'property' && !parent.computed) || (parent?.type === 'Property' && key === 'key' && !parent.computed && !parent.shorthand) || key === 'label'
      if (!skip) {
        const b = /** @type {{ spec: string, name: string }} */ (bound.get(n.name))
        // (`dom.method`: the member, by its name)
        if (b.spec === '@qatjs/core' && b.name === 'dom' && parent?.type === 'MemberExpression' && key === 'object' && !parent.computed) return renderer(parent, parent.property.name)
        use(b.spec, b.name, parent?.type === 'CallExpression' && key === 'callee' ? parent : null, parent?.type === 'CallExpression' && key === 'callee' ? parent : n)
      }
      return
    }
    for (const k in n) if (k !== 'type' && k !== 'start' && k !== 'end' && k !== 'range' && k !== 'loc') walk(n[k], n, k)
  }
  walk(program.body, program, 'body')
  // entries imported but never referenced (`import '@qatjs/core/deep/collections'`): the import is the use
  for (const [spec, node] of entryNode) for (const u of unitsOf(cat, spec, '')) add(u, node, cat.units[u].syntax)
  return out
}

// ------------------------------------------------------------------ deciding

/**
 * @typedef {{
 *   full: boolean,
 *   kept: Map<string, Finding[]>,
 *   removed: string[],
 *   events: string[] | null,
 *   define: Record<string, string>,
 *   uses: string[],
 * }} Trim
 */

/**
 * The kept units and the flag values for a set of findings (and remotes' declared `uses`).
 * @param {Catalogue} cat
 * @param {Finding[]} findings
 * @returns {Trim}
 */
export function decide(cat, findings) {
  /** @type {Map<string, Finding[]>} */
  const kept = new Map([['core', []]])
  const keep = (/** @type {string} */ u, /** @type {Finding} */ f) => {
    if (!cat.units[u]) return
    if (!kept.has(u)) kept.set(u, [])
    kept.get(u)?.push(f)
    for (const n of cat.units[u].needs ?? []) keep(n, f)
  }
  /** @type {Set<string> | null} */
  let types = new Set()
  let full = false
  for (const f of findings) {
    if (f.unit === '*') {
      full = true
      for (const u of Object.keys(cat.units)) keep(u, f)
      continue
    }
    keep(f.unit, f)
    if (f.unit === 'events.delegated') f.type === '*' ? (types = null) : types?.add(/** @type {string} */ (f.type))
  }
  if (full) types = null
  /** @type {Record<string, string>} */
  const define = {}
  for (const [flag, value] of Object.entries(cat.flags)) {
    if (typeof value !== 'boolean') continue
    define[flag] = String([...kept.keys()].some((u) => cat.units[u].flags?.includes(flag)))
  }
  const events = types && kept.has('events.delegated') ? [...types].sort() : null
  define.__QAT_EVENTS__ = JSON.stringify(events ? events.join('|') : '')
  const removed = Object.keys(cat.units).filter((u) => !kept.has(u))
  const uses = [...kept.keys()].filter((u) => u !== 'core').flatMap((u) => (u === 'events.delegated' ? (events ? events.map((t) => `${u}:${t}`) : [`${u}:*`]) : [u])).sort()
  return { full, kept, removed, events, define, uses }
}

/** a remote's declared `uses` (qat.json) as findings */
export function usesFindings(/** @type {string[]} */ uses, /** @type {string} */ who) {
  return uses.map((u) => {
    const [unit, type] = u.split(':')
    return { unit, at: { file: who, line: 0, col: 0 }, syntax: 'declared in its qat.json `uses`', ...(unit === 'events.delegated' ? { type: type ?? '*' } : {}) }
  })
}

/** units whose flags this trim turns off (what a shared copy built with it lacks), for qat.json */
export function trimmedOf(/** @type {Catalogue} */ cat, /** @type {Trim} */ t) {
  return t.removed.filter((u) => cat.units[u].flags?.length)
}

// ------------------------------------------------------------------ Rolldown plugins

/**
 * Resolve `qat` and `qat/*` to dist/units (where the flags are free), and record what every other
 * module uses. `compiled` gives a compiled module's source map (positions in the source).
 * @param {Catalogue} cat
 * @param {string} root
 * @param {Map<string, any>} [compiled]
 */
export function trimPlugins(cat, root, compiled = new Map()) {
  /** @type {Finding[]} */
  const findings = []
  /** what the app imports from the `qat` entry */
  const names = new Set()
  const inQat = (/** @type {string} */ id) => toURLPath(id).startsWith(toURLPath(cat.dir) + '/')
  return {
    findings,
    names,
    resolve: {
      name: 'qat:units',
      // (filtered in Rolldown: the hook is called for `@qatjs/core` and `@qatjs/core/…` only, not every import)
      resolveId: {
        filter: { id: /^@qatjs\/core(\/|$)/ },
        handler: (/** @type {string} */ id) => (isQat(id) ? (cat.exports[id] ?? null) : null),
      },
    },
    scan: {
      name: 'qat:units-scan',
      transform(/** @type {string} */ code, /** @type {string} */ id) {
        const file = id.split('?')[0]
        if (inQat(file) || !/\.(m?[jt]sx?|qx)$/.test(file) || id.startsWith('\0')) return null
        const c = compiled.get(file)
        const lang = c ? 'js' : /\.tsx?$/.test(file) ? (file.endsWith('x') ? 'tsx' : 'ts') : file.endsWith('x') ? 'jsx' : 'js'
        findings.push(...scanModule(cat, code, { file: toURLPath(relative(root, file)), lang, map: c?.map, names }))
        return null
      },
    },
  }
}

// ------------------------------------------------------------------ sizes and the report

/**
 * gzip size of the core a trim keeps (the `qat` entry, the exports the app imports), built as
 * `compress` builds it; and of the full core by the same method, for comparison.
 * @param {Catalogue} cat
 * @param {Trim | null} trim
 * @param {string[] | null} names (null: every export)
 */
export async function coreSize(cat, trim, names) {
  const { rolldown } = await import('rolldown')
  const { gzipSync } = await import('node:zlib')
  const define = trim ? trim.define : fullDefine(cat)
  const entry = names ? `export { ${names.join(', ')} } from '@qatjs/core'` : `export * from '@qatjs/core'`
  const b = await rolldown({
    input: '\0core',
    plugins: [{ name: 'core', resolveId: (id) => (id === '\0core' ? id : isQat(id) ? (cat.exports[id] ?? null) : null), load: (id) => (id === '\0core' ? entry : null) }],
    transform: { define: { ...define, 'import.meta.env.DEV': 'false' } },
    logLevel: 'silent',
  })
  const out = await b.generate({ format: 'esm', minify: true })
  await b.close()
  return gzipSync(out.output[0].code).length
}

/**
 * --analyze: each unit, kept or removed, and why (the first use; how many more).
 * @param {Catalogue} cat
 * @param {Trim} t
 * @param {{ size?: number, fullSize?: number, note?: string }} [sizes]
 */
export function analysisText(cat, t, { size, fullSize, note } = {}) {
  const kB = (/** @type {number} */ n) => (n / 1000).toFixed(2) + ' kB'
  const lines = ['', `core units${size != null && fullSize != null ? ` — core ${kB(size)} gzip (the full core: ${kB(fullSize)})` : ''}${t.full ? ' — full core (see *)' : ''}`]
  if (note) lines.push(`  (${note}: the core shipped is the full one; below, what this app uses)`)
  const pos = (/** @type {Finding} */ f) => (f.at.line ? `${f.at.file}:${f.at.line}:${f.at.col}` : f.at.file)
  const star = t.kept.get('core')?.filter((f) => f.unit === '*') ?? []
  for (const u of Object.keys(cat.units)) {
    const fs = (t.kept.get(u) ?? []).filter((f) => f.unit !== '*' || u === 'core')
    if (u === 'core') {
      lines.push(`  kept     ${'core'.padEnd(17)} ${cat.units.core.syntax}`)
      continue
    }
    if (!t.kept.has(u)) {
      lines.push(`  removed  ${u.padEnd(17)} nothing uses ${cat.units[u].syntax}`)
      continue
    }
    const first = fs[0] ?? star[0]
    const more = fs.length > 1 ? ` (+${fs.length - 1} more)` : ''
    const table = u === 'events.delegated' ? ` — table: ${t.events ? t.events.join(', ') : 'all delegated types'}` : ''
    lines.push(`  kept     ${u.padEnd(17)} ${first ? `${first.syntax} at ${pos(first)}${more}` : ''}${table}`)
  }
  if (star.length) lines.push(`  * full core: ${star[0].syntax} at ${pos(star[0])}`)
  return lines.join('\n')
}
