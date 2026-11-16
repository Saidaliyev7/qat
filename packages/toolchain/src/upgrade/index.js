// `qatjs upgrade` (11b B1, D299): a project moved from its version to the toolchain's, by the codemods
// of the ledger (upgrade-ledger.json) between the two, in its order. It edits only what it can
// prove: a qat/ui copy byte for byte one qat/ui shipped, an import of a name that moved to exactly
// one place, a script that names the old flag. Everything else is left for review, with what to do.
// The report says changed / needs review / unchanged, and what the new version adds.
//
//   qatjs upgrade [dir] [--from <version>] [--dry] [--json]
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { relativeUnder } from '../paths.js'
import { fileURLToPath } from 'node:url'
import { stamp } from '@qatjs/schemas'
import { uiRoot } from '../add.js'
import { compare, versionOf } from './semver.js'
import { compile } from '@qatjs/compiler'
import { parseSync } from 'oxc-parser'

const here = dirname(fileURLToPath(import.meta.url))
const LEDGER = join(here, '../../upgrade-ledger.json')
const UI_INDEX = join(here, '../../upgrade-ui.json')
const own = () => JSON.parse(readFileSync(join(here, '../../package.json'), 'utf8')).version
/** the packages a project declares that move with the toolchain (one version for all) */
// (and their names before 0.9.0-rc.2's scoped-packages: qat, @qat/*, create-qat)
const OURS = (/** @type {string} */ name) => name === 'qat' || name === 'create-qat' || name === 'create-qatjs' || name.startsWith('@qat/') || name.startsWith('@qatjs/')
/** a project that still names the packages as they were before the @qatjs scope (whatever its version) */
const oldNames = (/** @type {any} */ pkg) => Object.keys({ ...pkg.dependencies, ...pkg.devDependencies }).some((n) => n === 'qat' || n === 'create-qat' || n.startsWith('@qat/'))

/**
 * @typedef {{ file: string, codemod: string, what: string }} Item
 * @typedef {{
 *   root: string, codemod: string, ui: string,
 *   read(file: string): Buffer | null, text(file: string): string | null, write(file: string, data: string | Buffer): void,
 *   sources(): string[], pending(): string[], changed(file: string, what: string): void, review(file: string, what: string): void, unchanged(file: string): void,
 * }} Ctx
 */

/** the version a project is on: the oldest of its qat packages' ranges, else what node_modules has */
export function projectVersion(/** @type {string} */ root) {
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
  const named = Object.entries({ ...pkg.dependencies, ...pkg.devDependencies }).filter(([n]) => OURS(n)).map(([, r]) => versionOf(r)).filter((v) => v !== null)
  if (named.length) return /** @type {string} */ (named.sort(compare)[0])
  const installed = [join(root, 'node_modules/@qatjs/core/package.json'), join(root, 'node_modules/@qat/core/package.json'), join(root, 'node_modules/qat/package.json')].find(existsSync)
  return installed ? JSON.parse(readFileSync(installed, 'utf8')).version : null
}

/** a project's own files: everything under src/ but its qat/ui copies, and index.html */
function sourcesOf(/** @type {string} */ root) {
  /** @type {string[]} */ const out = []
  const walk = (/** @type {string} */ d) => {
    if (!existsSync(d)) return
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name)
      if (e.name === 'node_modules' || e.name.startsWith('.')) continue
      if (e.isDirectory()) p !== join(root, 'src/ui') && walk(p)
      else if (/\.(qx|tsx|ts|jsx|js|mjs|css)$/.test(e.name)) out.push(p)
    }
  }
  walk(join(root, 'src'))
  if (existsSync(join(root, 'index.html'))) out.push(join(root, 'index.html'))
  return out.sort()
}

/** relative imports of a module or stylesheet: `from '…'`, `import '…'`, `import('…')`, `@import '…'`, `href="…"` */
const importsOf = (/** @type {string} */ text) => [...text.matchAll(/(?:from\s*|import\s*\(?\s*|@import\s+(?:url\()?|href=)["'](\.{0,2}\/[^"']+)["']/g)].map((m) => m[1])

/** the names a module exports: declarations, `export { … }` (from too), `export type { … }` */
export function exportsOf(/** @type {string} */ text) {
  const names = new Set([...text.matchAll(/^export\s+(?:declare\s+)?(?:async\s+)?(?:function\*?|const|let|var|class|interface|type|enum)\s+([\w$]+)/gm)].map((m) => m[1]))
  for (const m of text.matchAll(/^export\s+(?:type\s+)?\{([^}]*)\}/gm)) for (const part of m[1].split(',')) {
    const name = part.trim().replace(/^type\s+/, '').split(/\s+as\s+/).pop()?.trim()
    if (name) names.add(name)
  }
  if (/^export\s+default\b/m.test(text)) names.add('default')
  return names
}

// ---------------------------------------------------------------- codemods

/** 0.9/check-json-envelope: `qatjs check --json=0` in package.json scripts and CI files → `--json` */
function checkJsonEnvelope(/** @type {Ctx} */ c) {
  const OLD = /(qat\s+check\b[^\n&|;]*?)--json=0\b/g
  const files = ['package.json', ...(existsSync(join(c.root, '.github/workflows')) ? readdirSync(join(c.root, '.github/workflows')).filter((f) => /\.ya?ml$/.test(f)).map((f) => `.github/workflows/${f}`) : [])]
  for (const f of files) {
    const text = c.text(join(c.root, f))
    if (text === null || !OLD.test(text)) continue
    c.write(join(c.root, f), text.replace(OLD, '$1--json'))
    c.changed(f, '`qatjs check --json=0` → `--json`')
    c.review(f, 'what reads `qatjs check --json` here gets { $schema, version, diagnostics } now: read `.diagnostics`')
  }
}

/** 0.9/ui-copies: qat/ui copies (src/ui/) updated when they are one qat/ui shipped */
function uiCopies(/** @type {Ctx} */ c) {
  const dir = join(c.root, 'src/ui')
  if (!existsSync(dir)) return
  /** @type {{ files: Record<string, Record<string, string>> }} */
  const index = JSON.parse(readFileSync(UI_INDEX, 'utf8'))
  const qatFile = (/** @type {string} */ rel) => (rel.startsWith('theme/') ? join(c.ui, rel) : join(c.ui, 'components', rel))
  const sha = (/** @type {Buffer} */ b) => createHash('sha256').update(b).digest('hex')
  /** @type {string[]} */ const copies = []
  const walk = (/** @type {string} */ d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) (e.isDirectory() ? walk(join(d, e.name)) : copies.push(relative(dir, join(d, e.name)).replaceAll('\\', '/')))
  }
  walk(dir)
  /** @type {Set<string>} */ const current = new Set()
  for (const rel of copies.sort()) {
    const mine = /** @type {Buffer} */ (c.read(join(dir, rel)))
    const theirs = existsSync(qatFile(rel)) ? readFileSync(qatFile(rel)) : null
    const shipped = index.files[rel]?.[sha(mine)]
    if (theirs?.equals(mine)) (c.unchanged(`src/ui/${rel}`), current.add(rel))
    else if (theirs && shipped) (c.write(join(dir, rel), theirs), c.changed(`src/ui/${rel}`, `updated (it was qat/ui's file as of ${shipped})`), current.add(rel))
    else if (theirs) c.review(`src/ui/${rel}`, `you changed it: \`qatjs add ${rel.split('/')[0]} --update\` shows how it differs from the current qat/ui`)
    else if (shipped) c.review(`src/ui/${rel}`, 'qat/ui no longer has this file: remove it once nothing imports it')
  }
  // (what an updated copy imports now that the project has not: added, and what that imports — date's calendar)
  addImported(c, [...current].map((rel) => join(dir, rel)))
  // (a copy nothing imports: left as it is, and said — an import graph can miss a file named some other way)
  const reached = new Set()
  /** @type {string[]} */ const queue = []
  const reach = (/** @type {string} */ from, /** @type {string} */ spec) => {
    const target = resolve(dirname(from), spec.split('?')[0])
    if (relativeUnder(dir, target) && !reached.has(target)) reached.add(target), queue.push(target)
  }
  for (const s of c.sources()) for (const spec of importsOf(c.text(s) ?? '')) reach(s, spec)
  while (queue.length) {
    const f = /** @type {string} */ (queue.pop())
    for (const spec of importsOf(c.text(f) ?? '')) reach(f, spec)
  }
  const used = new Set([...reached].map((f) => relative(dir, f).split(/[\\/]/)[0]))
  for (const f of [...new Set(copies.map((r) => r.split('/')[0]))].sort()) if (!used.has(f)) c.review(`src/ui/${f}`, `nothing in src/ or index.html imports it: remove src/ui/${f} if nothing uses it another way`)
}

/**
 * qat/ui files the given copies import (relatively) that the project has not: copied from the current
 * qat/ui, with what they import in turn
 * @param {Ctx} c @param {string[]} files
 */
function addImported(c, files) {
  const dir = join(c.root, 'src/ui')
  const queue = [...files]
  while (queue.length) {
    const f = /** @type {string} */ (queue.pop())
    for (const spec of importsOf(c.text(f) ?? '')) {
      const target = resolve(dirname(f), spec)
      const rel = relative(dir, target).replaceAll('\\', '/')
      if (rel.startsWith('..') || c.read(target) || !existsSync(join(c.ui, 'components', rel))) continue
      c.write(target, readFileSync(join(c.ui, 'components', rel)))
      c.changed(`src/ui/${rel}`, `added: ${relative(dir, f).replaceAll('\\', '/')} imports it now`)
      queue.push(target)
    }
  }
}

/** 0.9/ui-calendar-combobox-moved: an import of a name its qat/ui copy no longer exports, pointed at the one that does */
function movedExports(/** @type {Ctx} */ c) {
  const dir = join(c.root, 'src/ui')
  if (!existsSync(dir)) return
  /** @type {Map<string, Set<string>>} */ const exported = new Map()
  const walk = (/** @type {string} */ d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name)
      if (e.isDirectory()) walk(p)
      else if (/\.(qx|tsx|ts)$/.test(e.name)) exported.set(p, exportsOf(c.text(p) ?? ''))
    }
  }
  walk(dir)
  // (the copies a codemod before this one added: date's calendar)
  for (const p of c.pending()) if (relativeUnder(dir, p) && /\.(qx|tsx|ts)$/.test(p)) exported.set(p, exportsOf(c.text(p) ?? ''))
  /** a name no copy exports: the one current qat/ui file of that surface that does, copied in (with what it imports), or null */
  const fetch = (/** @type {string} */ name, /** @type {string} */ ext) => {
    const base = join(c.ui, 'components')
    const found = readdirSync(base, { withFileTypes: true }).filter((d) => d.isDirectory()).flatMap((d) => readdirSync(join(base, d.name)).filter((f) => f.endsWith('.' + ext)).map((f) => `${d.name}/${f}`)).filter((rel) => exportsOf(readFileSync(join(base, rel), 'utf8')).has(name))
    if (found.length !== 1) return null
    const target = join(dir, found[0])
    if (!c.read(target)) {
      c.write(target, readFileSync(join(base, found[0])))
      c.changed(`src/ui/${found[0]}`, `added: ${name} is there now`)
      addImported(c, [target])
    }
    exported.set(target, exportsOf(c.text(target) ?? ''))
    return target
  }
  const IMPORT = /^import\s+(type\s+)?\{([^}]*)\}\s*from\s*(['"])(\.{1,2}\/[^'"]+)\3;?[ \t]*$/gm
  for (const s of c.sources().filter((f) => /\.(qx|tsx|ts|jsx|js)$/.test(f))) {
    const text = c.text(s) ?? ''
    let changed = false
    const next = text.replace(IMPORT, (line, type, names, q, spec) => {
      const target = resolve(dirname(s), spec)
      const has = exported.get(target)
      if (!has) return line
      const keep = []
      /** @type {Map<string, string[]>} */ const moved = new Map()
      for (const part of names.split(',').map((/** @type {string} */ x) => x.trim()).filter(Boolean)) {
        const name = part.replace(/^type\s+/, '').split(/\s+as\s+/)[0]
        if (has.has(name)) { keep.push(part); continue }
        // (the same surface as the import: .qx from .qx, .tsx from .tsx)
        const ext = spec.split('.').pop()
        let where = [...exported].filter(([f, n]) => f !== target && n.has(name) && (f.endsWith('.' + ext) || f.endsWith('.ts'))).map(([f]) => f)
        if (!where.length) where = [fetch(name, ext)].filter((f) => f !== null)
        if (where.length !== 1) { keep.push(part); c.review(relative(c.root, s), `\`${name}\` is not exported by ${spec} any more${where.length ? `; ${where.length} copies export it` : ''}: import it from where it is now`); continue }
        let to = relative(dirname(s), where[0]).replaceAll('\\', '/')
        if (!to.startsWith('.')) to = './' + to
        moved.set(to, [...(moved.get(to) ?? []), part])
      }
      if (!moved.size) return line
      changed = true
      for (const [to, parts] of moved) c.changed(relative(c.root, s), `${parts.join(', ')}: imported from ${to} (moved out of ${spec})`)
      return [...(keep.length ? [`import ${type ?? ''}{ ${keep.join(', ')} } from ${q}${spec}${q}`] : []), ...[...moved].map(([to, parts]) => `import ${type ?? ''}{ ${parts.join(', ')} } from ${q}${to}${q}`)].join('\n')
    })
    if (changed) c.write(s, next)
  }
}

/** 1.0/bridge-vue-island: `vue` imported from @qatjs/bridge-vue, now from @qatjs/bridge-vue/island (14 C, D322) */
function bridgeVueIsland(/** @type {Ctx} */ c) {
  const IMPORT = /^import\s+\{([^}]*)\}\s*from\s*(['"])@qatjs\/bridge-vue\2;?[ \t]*$/gm
  for (const s of c.sources().filter((f) => /\.(qx|tsx|ts|jsx|js)$/.test(f))) {
    const text = c.text(s) ?? ''
    const next = text.replace(IMPORT, (line, names, q) => {
      const parts = names.split(',').map((/** @type {string} */ x) => x.trim()).filter(Boolean)
      const island = parts.filter((/** @type {string} */ x) => x.split(/\s+as\s+/)[0] === 'vue')
      if (!island.length) return line
      const rest = parts.filter((/** @type {string} */ x) => !island.includes(x))
      return [...(rest.length ? [`import { ${rest.join(', ')} } from ${q}@qatjs/bridge-vue${q}`] : []), `import { ${island.join(', ')} } from ${q}@qatjs/bridge-vue/island${q}`].join('\n')
    })
    if (next !== text) c.write(s, next), c.changed(relative(c.root, s), '`vue`: imported from @qatjs/bridge-vue/island (moved out of @qatjs/bridge-vue)')
  }
}

/**
 * 0.9/scoped-packages: the packages are @qatjs (the name qat on npm and the @qat scope are not
 * ours): the runtime qat → @qatjs/core (each entry beside it), @qat/<x> → @qatjs/<x>, create-qat →
 * create-qatjs, and the command qat → qatjs. In every import under src/ (the qat/ui copies too)
 * and in the project's root modules and index.html; package.json's dependencies and scripts;
 * tsconfig's jsxImportSource; a federation's shared list; CI workflows (14 D, D324)
 */
function scopedPackages(/** @type {Ctx} */ c) {
  const SPEC = /(\bfrom\s*|\bimport\s*\(\s*|\bimport\s+|\brequire\(\s*|\bresolve\(\s*|\bvi\.(?:mock|doMock|importActual)\(\s*)(['"`])(qat|@qat\/[\w-]+)((?:\/[\w.-]+)*)\2/g
  const renamed = (/** @type {string} */ name) => (name === 'qat' || name === '@qat/core' ? '@qatjs/core' : name.replace(/^@qat\//, '@qatjs/'))
  const CMD = /(?<![@/\w.$-])(npx )?qat(?= (?:add|api|budget|check|compare|compress|dev|dts|env|explain|federate|graph|i18n|init|lsp|mcp|migrate|preview|replay|repro|test|upgrade|verify)\b)/g
  /** @type {string[]} */ const files = []
  const walk = (/** @type {string} */ d) => {
    if (!existsSync(d)) return
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name)
      if (e.name === 'node_modules' || e.name.startsWith('.') || e.name === 'dist') continue
      if (e.isDirectory()) walk(p)
      else if (/\.(qx|tsx|ts|jsx|js|mjs|cjs|mts|html|md)$/.test(e.name)) files.push(p)
    }
  }
  walk(join(c.root, 'src'))
  for (const e of readdirSync(c.root, { withFileTypes: true })) if (e.isFile() && /\.(js|mjs|cjs|ts|mts|html)$/.test(e.name)) files.push(join(c.root, e.name))
  for (const f of files) {
    const text = c.text(f) ?? ''
    let next = text.replace(SPEC, (/** @type {string} */ _, /** @type {string} */ pre, /** @type {string} */ q, /** @type {string} */ name, /** @type {string} */ sub) => `${pre}${q}${renamed(name)}${sub}${q}`)
    // (a federation's shared list names the packages: `shared: ['qat', '@qat/router']`)
    next = next.replace(/(\bshared\s*:\s*\[)([^\]]*)\]/g, (/** @type {string} */ _m, /** @type {string} */ head, /** @type {string} */ list) => `${head}${list.replace(/(['"])(qat|@qat\/[\w-]+)((?:\/[\w.-]+)*)\1/g, (/** @type {string} */ _x, /** @type {string} */ q, /** @type {string} */ name, /** @type {string} */ sub) => `${q}${renamed(name)}${sub}${q}`)}]`)
    if (next !== text) c.write(f, next), c.changed(relative(c.root, f), 'imports of `qat` and `@qat/*` → `@qatjs/core` and `@qatjs/*` (the packages were renamed)')
  }
  const pkgFile = join(c.root, 'package.json')
  const pkg = c.text(pkgFile)
  if (pkg) {
    // (by text, its formatting kept: a dependency is `"<name>": "<range>"`; `"qat": { … }` is the
    // project's settings, and stays; the scripts' command is qatjs)
    let next = pkg.replace(/(^\s*|[{,]\s*)"(qat|create-qat|@qat\/[\w-]+)"(\s*:\s*")/gm, (/** @type {string} */ _, /** @type {string} */ pre, /** @type {string} */ name, /** @type {string} */ post) => `${pre}"${name === 'create-qat' ? 'create-qatjs' : renamed(name)}"${post}`)
    next = next.replace(/("scripts"\s*:\s*\{)([^}]*)\}/, (/** @type {string} */ _, /** @type {string} */ head, /** @type {string} */ body) => `${head}${body.replace(CMD, (/** @type {string} */ _m, /** @type {string} */ npx) => `${npx ?? ''}qatjs`)}}`)
    if (next !== pkg) c.write(pkgFile, next), c.changed('package.json', 'the dependencies `qat`, `@qat/*` → `@qatjs/core`, `@qatjs/*`, and the scripts\' `qat` → `qatjs` (then install)')
  }
  for (const name of readdirSync(c.root).filter((n) => /^tsconfig[\w.-]*\.json$/.test(n))) {
    const f = join(c.root, name)
    const text = c.text(f) ?? ''
    const next = text.replace(/("jsxImportSource"\s*:\s*")(?:qat|@qat\/core)(")/g, '$1@qatjs/core$2')
    if (next !== text) c.write(f, next), c.changed(name, 'jsxImportSource → `@qatjs/core`')
  }
  const wf = join(c.root, '.github/workflows')
  for (const name of existsSync(wf) ? readdirSync(wf).filter((n) => /\.ya?ml$/.test(n)) : []) {
    const f = join(wf, name)
    const text = c.text(f) ?? ''
    const next = text.replace(CMD, (/** @type {string} */ _m, /** @type {string} */ npx) => `${npx ?? ''}qatjs`)
    if (next !== text) c.write(f, next), c.changed(`.github/workflows/${name}`, 'the command `qat` → `qatjs`')
  }
}

/** the shipped codemods, by ledger id */
/**
 * the fields of the store a module exports as `name` — its `state` and `derived` keys — or null
 * when the module does not make it with a `store({ … })` literal
 */
function storeFields(/** @type {string} */ text, /** @type {string} */ name) {
  /** @type {any} */ let program
  try {
    program = parseSync('store.ts', text).program
  } catch {
    return null
  }
  for (const s of program.body) {
    const decl = s.type === 'ExportNamedDeclaration' ? s.declaration : s
    for (const d of decl?.type === 'VariableDeclaration' ? decl.declarations : []) {
      const call = d.init
      const callee = call?.type === 'CallExpression' ? call.callee : null
      const isStore = callee?.type === 'Identifier' ? callee.name === 'store' : callee?.type === 'MemberExpression' && callee.object.name === 'store'
      if (d.id.name !== name || !isStore || call.arguments[0]?.type !== 'ObjectExpression') continue
      /** @type {string[]} */ const fields = []
      for (const p of call.arguments[0].properties)
        if (p.type === 'Property' && ['state', 'derived'].includes(p.key.name ?? p.key.value)) {
          // (`state: { … }`, or with its type: `state: { … } as State`)
          let v = p.value
          while (v && v.type !== 'ObjectExpression' && v.expression) v = v.expression
          if (v?.type !== 'ObjectExpression') return null
          for (const f of v.properties) f.type === 'Property' && fields.push(String(f.key.name ?? f.key.value))
        }
      return fields
    }
  }
  return null
}

/**
 * 1.0/beside-values (D329): in a function beside the JSX, an imported store is read as its values,
 * as inside the JSX. `cart.count()` there — the field called as the signal it was — is `cart.count`.
 * Changed where the store's module says `count` is a field of its state or its derived; a call
 * on a constant a call gave (an injected store) is left for review.
 */
function besideValues(/** @type {Ctx} */ c) {
  for (const s of c.sources().filter((f) => f.endsWith('.qx'))) {
    const text = c.text(s) ?? ''
    /** @type {any} */ let meta
    try {
      meta = compile(text, { filename: s }).meta
    } catch {
      continue
    }
    /** @type {{ name: string, member: string, start: number, end: number }[]} */ const cut = []
    /** @type {Map<string, string[] | null>} */ const stores = new Map()
    for (const b of meta.beside ?? []) {
      const key = b.name + '\0' + b.source
      if (!stores.has(key)) {
        const base = b.source?.startsWith('.') ? resolve(dirname(s), b.source) : null
        const file = base && [base, base + '.ts', base + '.js'].find((f) => existsSync(f) && statSync(f).isFile())
        stores.set(key, file ? storeFields(c.text(file) ?? '', b.name) : null)
      }
      const fields = stores.get(key)
      if (fields?.includes(b.member)) cut.push(b)
      // (a constant a call gave — an injected store — cannot be looked up: for review; a name
      // imported from a module that makes no store of it — `to.done()`, a typed link — is not one)
      else if (!fields && !b.source) c.review(relative(c.root, s), `\`${b.name}.${b.member}()\` in a function beside the JSX: \`${b.name}\` is read as its value there now — if \`${b.member}\` is a field of a store, write \`${b.name}.${b.member}\``)
    }
    if (!cut.length) continue
    let next = text
    for (const b of cut.sort((x, y) => y.start - x.start)) next = next.slice(0, b.start) + next.slice(b.end)
    c.write(s, next)
    c.changed(relative(c.root, s), `${[...new Set(cut.map((b) => `\`${b.name}.${b.member}()\``))].join(', ')}: a store's field in a function beside the JSX is its value, as in the JSX (the call removed)`)
  }
}

export const CODEMODS = /** @type {Record<string, (c: Ctx & { pending(): string[] }) => void>} */ ({
  'beside-values': besideValues,
  'check-json-envelope': checkJsonEnvelope,
  'ui-copies': uiCopies,
  'ui-calendar-combobox-moved': movedExports,
  'bridge-vue-island': bridgeVueIsland,
  'scoped-packages': scopedPackages,
})

/**
 * Upgrade the project at `root`: the ledger's codemods from its version to the toolchain's.
 * @param {string} root
 * @param {{ from?: string, to?: string, dry?: boolean }} [o]
 */
export function upgrade(root, o = {}) {
  root = resolve(root)
  const from = o.from ?? projectVersion(root)
  if (!from) throw new Error('qatjs upgrade: no qat package in package.json, nor in node_modules — which version is this project on? Give it: --from <version>')
  const to = o.to ?? own()
  const ledger = JSON.parse(readFileSync(LEDGER, 'utf8'))
  /** @type {any[]} */ const due = compare(from, to) < 0 ? ledger.entries.filter((/** @type {any} */ e) => compare(from, e.to) < 0 && compare(e.to, to) <= 0) : []
  // (the names decide scoped-packages, not the version: a project on 0.9.0-rc.2 written before the
  // @qatjs scope still names qat and @qat/*)
  const scoped = ledger.entries.find((/** @type {any} */ e) => e.id === 'scoped-packages')
  if (scoped && !due.includes(scoped) && compare(scoped.to, to) <= 0 && oldNames(JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')))) due.splice(due.findIndex((/** @type {any} */ e) => compare(e.to, scoped.to) > 0) === -1 ? due.length : due.findIndex((/** @type {any} */ e) => compare(e.to, scoped.to) > 0), 0, scoped)
  /** @type {Map<string, Buffer>} */ const writes = new Map()
  /** @type {Item[]} */ const changed = []
  /** @type {Item[]} */ const review = []
  /** @type {Set<string>} */ const unchanged = new Set()
  let codemod = ''
  const ui = uiRoot(root)
  const read = (/** @type {string} */ f) => writes.get(f) ?? (existsSync(f) && statSync(f).isFile() ? readFileSync(f) : null)
  const ctx = {
    root,
    ui,
    get codemod() {
      return codemod
    },
    read,
    text: (/** @type {string} */ f) => read(f)?.toString('utf8') ?? null,
    write: (/** @type {string} */ f, /** @type {string | Buffer} */ d) => void writes.set(f, Buffer.isBuffer(d) ? d : Buffer.from(d)),
    pending: () => [...writes.keys()],
    sources: () => sourcesOf(root),
    // (a file as the app names it: `/` on every OS, 14 D)
    changed: (/** @type {string} */ file, /** @type {string} */ what) => void changed.push({ file: file.replaceAll('\\', '/'), codemod, what }),
    review: (/** @type {string} */ file, /** @type {string} */ what) => void review.push({ file: file.replaceAll('\\', '/'), codemod, what }),
    unchanged: (/** @type {string} */ file) => void unchanged.add(file.replaceAll('\\', '/')),
  }
  /** @type {string[]} */ const ran = []
  for (const e of due) {
    if (e.kind === 'addition' || e.codemod.status !== 'shipped') continue
    codemod = e.codemod.id
    CODEMODS[e.id](/** @type {any} */ (ctx))
    ran.push(codemod)
  }
  // (and the project's ranges: one version for all qat packages)
  if (due.length) {
    codemod = 'versions'
    const pkg = JSON.parse(/** @type {string} */ (ctx.text(join(root, 'package.json'))))
    const moved = []
    for (const field of ['dependencies', 'devDependencies'])
      for (const [n, r] of Object.entries(pkg[field] ?? {}))
        if (OURS(n) && /^[\^~]?\d/.test(String(r)) && compare(/** @type {string} */ (versionOf(r)), to) < 0) (pkg[field][n] = `^${to}`), moved.push(n)
    if (moved.length) (ctx.write(join(root, 'package.json'), JSON.stringify(pkg, null, 2) + '\n'), ctx.changed('package.json', `${moved.join(', ')} → ^${to} (then install)`))
  }
  if (!o.dry) for (const [f, d] of writes) mkdirSync(dirname(f), { recursive: true }), writeFileSync(f, d)
  for (const i of changed) unchanged.delete(i.file)
  return /** @type {any} */ (
    stamp('upgrade', {
      from,
      to,
      ...(o.dry && { dry: true }),
      codemods: ran,
      changed,
      review,
      unchanged: [...unchanged].sort(),
      additions: due.filter((e) => e.kind === 'addition').map((e) => ({ id: e.id, changed: e.changed, decision: e.decision })),
    })
  )
}

/** the report, for a terminal */
export function formatUpgrade(/** @type {ReturnType<typeof upgrade>} */ r) {
  if (compare(r.from, r.to) >= 0) return `qatjs upgrade: the project is on ${r.from}, the toolchain is ${r.to} — nothing to do`
  const lines = [`qatjs upgrade ${r.from} → ${r.to}${r.dry ? ' (dry run: nothing written)' : ''}: ${r.codemods.join(', ') || 'no codemod'}`]
  const list = (/** @type {Item[]} */ items) => items.map((i) => `  ${i.file}: ${i.what}  [${i.codemod}]`)
  lines.push(`changed (${r.changed.length}):`, ...list(r.changed))
  lines.push(`needs review (${r.review.length}):`, ...(r.review.length ? list(r.review) : ['  nothing']))
  lines.push(`unchanged: ${r.unchanged.length} files`)
  if (r.additions.length) lines.push(`new in ${r.to} (nothing to adapt):`, ...r.additions.map((/** @type {any} */ a) => `  ${a.id}: ${a.changed}`))
  return lines.join('\n')
}
