// `import.meta.glob` (Phase 7b): a set of modules by pattern, expanded at transform time into plain
// imports, the same way in `qatjs dev` (transform.js) and `qatjs compress` (a Rolldown plugin):
//
//   import.meta.glob('./pages/*.qx')                           { './pages/a.qx': () => import('./pages/a.qx'), … }
//   import.meta.glob('./pages/*.qx', { eager: true })          { './pages/a.qx': <the module>, … }  (static imports)
//   import.meta.glob('./pages/*.qx', { import: 'default' })    { './pages/a.qx': () => import(…).then((m) => m.default) }
//   import.meta.glob('./notes/*.md', { query: '?raw', … })     the file's text (`{ default: text }`, or the text with `import: 'default'`)
//
// Patterns are relative to the file (`./`, `../`) or to the project (`/src/…`); `!` excludes; an
// array takes several. Keys are the patterns' own form, sorted; the importer itself is left out,
// and so is node_modules unless the pattern names it. Types: `glob.d.ts` (writeGlobTypes) gives
// each literal pattern its exact record, as `routes.d.ts` does for the route table.
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import * as nodePath from 'node:path'

const QUERIES = new Set(['?raw'])
const OPTIONS = new Set(['eager', 'import', 'query'])

export class GlobError extends Error {
  constructor(/** @type {string} */ message, /** @type {number} */ line, /** @type {number} */ col) {
    super(message)
    this.code = 'QX-GLOB'
    this.line = line
    this.col = col
  }
}

/** a glob pattern (`*`, `**`, `?`, `{a,b}`, `[…]`) as a regular expression over `/` paths */
export function globRegExp(/** @type {string} */ glob) {
  let re = ''
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i]
    if (c === '*' && glob[i + 1] === '*') {
      // `**/` matches any number of directories (also none); a trailing `**` anything
      i++
      if (glob[i + 1] === '/') i++, (re += '(?:[^/]*(?:/|$))*')
      else re += '.*'
    } else if (c === '*') re += '[^/]*'
    else if (c === '?') re += '[^/]'
    else if (c === '{') {
      const end = glob.indexOf('}', i)
      if (end < 0) re += '\\{'
      else re += '(?:' + glob.slice(i + 1, end).split(',').map((p) => globRegExp(p).source.slice(1, -1)).join('|') + ')', (i = end)
    } else if (c === '[') {
      const end = glob.indexOf(']', i)
      if (end < 0) re += '\\['
      else re += '[' + glob.slice(i + 1, end).replace(/^!/, '^').replace(/\\/g, '\\\\') + ']', (i = end)
    } else re += c.replace(/[.+^$()|\\]/g, '\\$&')
  }
  return new RegExp('^' + re + '$')
}

/** the directory a pattern can be read from: its part before the first glob character */
const baseOf = (/** @type {string} */ abs) => {
  const parts = abs.split('/')
  const k = parts.findIndex((p) => /[*?{[]/.test(p))
  return k < 0 ? dirname(abs) : parts.slice(0, k).join('/') || '/'
}

function walk(/** @type {string} */ dir, /** @type {boolean} */ modules, /** @type {string[]} */ out = [], /** @type {Set<string> | null} */ skip = null) {
  let names
  try {
    names = readdirSync(dir, { withFileTypes: true })
  } catch {
    return out
  }
  for (const e of names) {
    if (e.name === '.git' || (!modules && e.name === 'node_modules')) continue
    const p = dir + '/' + e.name
    if (e.isDirectory()) {
      if (!skip?.has(e.name)) walk(p, modules, out, skip)
    } else out.push(p)
  }
  return out
}

const posix = (/** @type {string} */ p) => p.replaceAll('\\', '/')

/**
 * The files a glob call matches: `[key, absolute file]`, sorted by key.
 * @param {string | string[]} patterns
 * @param {string} importer
 * @param {string} root
 */
export function globFiles(patterns, importer, root) {
  const list = Array.isArray(patterns) ? patterns : [patterns]
  const abs = (/** @type {string} */ p) => posix(p.startsWith('/') ? join(root, p) : resolve(dirname(importer), p))
  const include = list.filter((p) => !p.startsWith('!'))
  const exclude = list.filter((p) => p.startsWith('!')).map((p) => globRegExp(abs(p.slice(1))))
  /** @type {Map<string, string>} */
  const found = new Map()
  for (const p of include) {
    if (!/^(\.{1,2}\/|\/)/.test(p)) throw new Error(`import.meta.glob: '${p}' must start with ./, ../ or / (the project root)`)
    const full = abs(p)
    const re = globRegExp(full)
    for (const f of walk(baseOf(full), p.includes('node_modules'))) {
      if (!re.test(f) || exclude.some((x) => x.test(f)) || f === posix(importer)) continue
      // the key keeps the pattern's form: relative to the importer, or from the root
      const key = p.startsWith('/') ? '/' + posix(relative(root, f)) : (posix(relative(dirname(importer), f)).replace(/^(?!\.\.?\/)/, './'))
      found.set(key, f)
    }
  }
  return [...found].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
}

/** the literal value of an argument node (strings, arrays of strings, objects of literals) */
function literal(/** @type {any} */ n) {
  if (n.type === 'Literal') return n.value
  if (n.type === 'TemplateLiteral' && !n.expressions.length) return n.quasis[0].value.cooked
  if (n.type === 'ArrayExpression') return n.elements.map(literal)
  if (n.type === 'ObjectExpression')
    return Object.fromEntries(
      n.properties.map((/** @type {any} */ p) => {
        if (p.type !== 'Property' || p.computed) throw new Error('import.meta.glob: options must be a literal object')
        return [p.key.name ?? p.key.value, literal(p.value)]
      }),
    )
  if (n.type === 'TSAsExpression' || n.type === 'TSSatisfiesExpression') return literal(n.expression)
  throw new Error('import.meta.glob: its arguments must be literals (a pattern, or an array of them, and an options object)')
}

/** every `import.meta.glob(…)` call of a module: its span and literal arguments */
export async function findGlobs(/** @type {string} */ code, /** @type {string} */ file) {
  if (!code.includes('import.meta.glob')) return []
  const { parseSync } = await import('oxc-parser')
  const lang = /\.tsx?$|\.mts$/.test(file) ? (file.endsWith('x') ? 'tsx' : 'ts') : 'jsx'
  const { program } = parseSync(file.replace(/\.qx$/, '.jsx'), code, { lang })
  /** @type {{ start: number, end: number, patterns: string | string[], options: any }[]} */
  const calls = []
  const visit = (/** @type {any} */ n) => {
    if (!n || typeof n !== 'object') return
    if (Array.isArray(n)) return n.forEach(visit)
    const c = n.callee
    if (n.type === 'CallExpression' && c?.type === 'MemberExpression' && !c.computed && c.property.name === 'glob' && c.object.type === 'MetaProperty' && c.object.meta.name === 'import') {
      const at = lineCol(code, n.start)
      try {
        const patterns = literal(n.arguments[0] ?? { type: 'Literal', value: undefined })
        const options = n.arguments[1] ? literal(n.arguments[1]) : {}
        if (!(typeof patterns === 'string' || (Array.isArray(patterns) && patterns.length && patterns.every((p) => typeof p === 'string')))) throw new Error('import.meta.glob: the first argument is a pattern string or an array of them')
        for (const k of Object.keys(options)) if (!OPTIONS.has(k)) throw new Error(`import.meta.glob: unknown option ${k} (eager, import, query)`)
        if (options.query != null && !QUERIES.has(options.query)) throw new Error(`import.meta.glob: query ${JSON.stringify(options.query)} is not supported ('?raw')`)
        calls.push({ start: n.start, end: n.end, patterns, options })
      } catch (e) {
        throw new GlobError(/** @type {Error} */ (e).message, ...at)
      }
      return
    }
    for (const k in n) if (k !== 'parent' && typeof n[k] === 'object') visit(n[k])
  }
  visit(program.body)
  return calls
}

function lineCol(/** @type {string} */ text, /** @type {number} */ at) {
  const before = text.slice(0, at).split('\n')
  return /** @type {[number, number]} */ ([before.length, before[before.length - 1].length + 1])
}

/**
 * Expand every `import.meta.glob` of a module into imports. Returns the new code (unchanged when
 * there is none) and the patterns it used (dev re-transforms the module when a matching file
 * appears or goes).
 * @param {string} code
 * @param {string} file the module's path
 * @param {{ root: string, spec?: (file: string, key: string) => string }} o `spec`: the import specifier for a matched file (default: the key, or a path from the importer for `/…` keys)
 */
export async function expandGlobs(code, file, { root, spec }) {
  const calls = await findGlobs(code, file)
  if (!calls.length) return { code, globs: [] }
  /** @type {string[]} */
  const head = []
  let out = ''
  let last = 0
  const specOf = (/** @type {string} */ f, /** @type {string} */ key) => spec?.(f, key) ?? (key.startsWith('./') || key.startsWith('../') ? key : posix(relative(dirname(file), f)).replace(/^(?!\.\.?\/)/, './'))
  for (const [i, c] of calls.entries()) {
    const files = globFiles(c.patterns, file, root)
    const { eager = false, import: name, query } = c.options
    const entries = files.map(([key, f], j) => {
      const s = JSON.stringify(specOf(f, key))
      if (query === '?raw') {
        const text = JSON.stringify(readFileSync(f, 'utf8'))
        const value = name === 'default' ? text : `{ default: ${text} }`
        return `${JSON.stringify(key)}: ${eager ? value : `() => Promise.resolve(${value})`}`
      }
      if (eager) {
        const local = `__qat_glob_${i}_${j}`
        head.push(name === 'default' ? `import ${local} from ${s}` : name ? `import { ${name} as ${local} } from ${s}` : `import * as ${local} from ${s}`)
        return `${JSON.stringify(key)}: ${local}`
      }
      return `${JSON.stringify(key)}: () => import(${s})${name ? `.then((m) => m${/^[A-Za-z_$][\w$]*$/.test(name) ? '.' + name : `[${JSON.stringify(name)}]`})` : ''}`
    })
    out += code.slice(last, c.start) + `/* import.meta.glob(${JSON.stringify(c.patterns).replaceAll('*/', '*\\/')}) */ ({${entries.length ? ' ' + entries.join(', ') + ' ' : ''}})`
    last = c.end
  }
  out += code.slice(last)
  // (the static imports go on the first line: line numbers below do not move)
  return { code: head.length ? head.join('; ') + '; ' + out : out, globs: calls.map((c) => ({ patterns: c.patterns, options: c.options })) }
}

/** does a file (added or removed) match one of a module's glob calls? (`path`: the `node:path` flavour, win32 in tests) */
export function matchesGlob(/** @type {{ patterns: string | string[] }[]} */ globs, /** @type {string} */ importer, /** @type {string} */ root, /** @type {string} */ changed, path = nodePath) {
  const f = posix(changed)
  const abs = (/** @type {string} */ p) => posix(p.startsWith('/') ? path.join(root, p) : path.resolve(path.dirname(importer), p))
  return globs.some((g) => {
    const list = Array.isArray(g.patterns) ? g.patterns : [g.patterns]
    return list.some((p) => !p.startsWith('!') && globRegExp(abs(p)).test(f)) && !list.some((p) => p.startsWith('!') && globRegExp(abs(p.slice(1))).test(f))
  })
}

/** a Rolldown plugin: `import.meta.glob` in `qatjs compress` (after compress's own load) */
export function globPlugin(/** @type {{ root: string, onGlobs?: (file: string, globs: any[]) => void }} */ { root, onGlobs }) {
  return {
    name: 'qat:glob',
    transform: {
      // (filtered in Rolldown: only modules that mention it reach the hook)
      filter: { code: 'import.meta.glob' },
      async handler(/** @type {string} */ code, /** @type {string} */ id) {
        const file = id.split('?')[0]
        if (!code.includes('import.meta.glob') || id.startsWith('\0')) return null
        try {
          const r = await expandGlobs(code, file, { root })
          if (!r.globs.length) return null
          onGlobs?.(file, r.globs)
          return { code: r.code, map: null }
        } catch (e) {
          const x = /** @type {any} */ (e)
          throw new Error(`${relative(root, file).replaceAll('\\', '/')}:${x.line ?? 1}:${x.col ?? 1} QX-GLOB ${x.message}`)
        }
      },
    },
  }
}

// ---------------------------------------------------------------------------------- types

/** the app's sources that may call import.meta.glob (not node_modules, dist or declarations) */
function sources(/** @type {string} */ root) {
  // (dist, .qat and Playwright's test-results folders, at any depth, are not walked: not the app's sources)
  return walk(posix(root), false, [], new Set(['dist', '.qat', 'test-results'])).filter((f) => /\.(m?[jt]sx?|qx)$/.test(f) && !/\.d\.ts$/.test(f))
}

/**
 * `glob.d.ts`: the record each literal pattern gives, from the files it matches now (`qatjs dev`,
 * `qatjs check` and `qatjs compress` write it when the app calls import.meta.glob). A pattern written
 * the same in two folders gets both folders' keys.
 * @param {string} root
 * @param {{ read?: (file: string) => string }} [options] `read`: a file's text (compress passes the
 *   sources its build has read already)
 * @returns {Promise<string | null>} the text written, or null (no glob in the app: no file)
 */
export async function writeGlobTypes(root, { read = (f) => readFileSync(f, 'utf8') } = {}) {
  root = resolve(root)
  /** @type {Map<string, Map<string, string | null>>} */
  const byPattern = new Map()
  for (const f of sources(root)) {
    // (a file removed since the folder was read — a test's copy, an editor's temp file — is not one)
    let code
    try {
      code = read(f)
    } catch (e) {
      if (/** @type {any} */ (e)?.code === 'ENOENT') continue
      throw e
    }
    if (!code.includes('import.meta.glob')) continue
    let calls
    try {
      // (.qx: its blocks are not JSX — the calls are found in the compiled output's terms by a scan instead)
      calls = /\.qx$/.test(f) ? scanCalls(code) : await findGlobs(code, f)
    } catch {
      continue
    }
    for (const c of calls) {
      if (typeof c.patterns !== 'string') continue
      const m = byPattern.get(c.patterns) ?? new Map()
      byPattern.set(c.patterns, m)
      for (const [key, file] of globFiles(c.patterns, f, root)) m.set(key, typeSpec(root, file))
    }
  }
  const target = join(root, 'glob.d.ts')
  if (!byPattern.size) return null
  const rows = [...byPattern].sort(([a], [b]) => (a < b ? -1 : 1)).map(([p, m]) => `  ${JSON.stringify(p)}: {${[...m].map(([k, s]) => `\n    ${JSON.stringify(k)}: ${s ? `typeof import(${JSON.stringify(s)})` : 'unknown'}`).join('')}${m.size ? '\n  ' : ''}}`)
  const text = `// Generated by qat from the app's import.meta.glob calls: do not edit.
interface QatGlobOptions { eager?: boolean; import?: string; query?: '?raw' }
/** each literal pattern of the app → the modules it matches, by key */
interface QatGlobs {
${rows.join('\n')}
}
type QatGlobValue<M, O> = O extends { query: '?raw' } ? (O extends { import: 'default' } ? string : { default: string }) : O extends { import: infer I extends string } ? (I extends keyof M ? M[I] : never) : M
type QatGlobRecord<R, O> = { [K in keyof R]: O extends { eager: true } ? QatGlobValue<R[K], O> : () => Promise<QatGlobValue<R[K], O>> }
interface ImportMeta {
  glob<const P extends keyof QatGlobs, const O extends QatGlobOptions = {}>(pattern: P, options?: O): QatGlobRecord<QatGlobs[P], O>
  glob<M = unknown>(pattern: string | string[], options?: QatGlobOptions): Record<string, M>
}
`
  if (!existsSync(target) || readFileSync(target, 'utf8') !== text) writeFileSync(target, text)
  return text
}

/** a .qx source: its literal glob calls by a plain scan (the compiler keeps them as they are) */
function scanCalls(/** @type {string} */ code) {
  return [...code.matchAll(/import\.meta\.glob\s*(?:<[^>]*>)?\(\s*(['"`])([^'"`]+)\1\s*(?:,\s*(\{[^}]*\}))?\s*\)/g)].map((m) => ({ patterns: m[2], options: {} }))
}

/** the specifier glob.d.ts imports a matched file by (from the root; `.ts` written without it), null for a file that is not a module (`?raw` text) */
function typeSpec(/** @type {string} */ root, /** @type {string} */ file) {
  const r = './' + posix(relative(root, file))
  if (!/\.(m?[jt]sx?|qx|json)$/.test(r)) return null
  return /\.(m?ts|tsx)$/.test(r) && !/\.d\.ts$/.test(r) ? r.replace(/\.(m?ts|tsx)$/, '') : r
}

