// What package.json and node_modules disagree on (14 D, quick-start Q2, Q3).
// - missingDeps: a dependency package.json lists that is not installed — `qatjs dev` serves an
//   import map without it, and the page stays blank with an error in the browser's console only.
// - undeclaredImports: a package a module imports — as compiled: `load(…)` imports @qatjs/load,
//   `form(…)` @qatjs/form — that package.json does not list. `qatjs compress` resolves it through
//   node_modules, but `qatjs dev`'s import map is made from package.json: dev and build would
//   disagree. QX-DEP-MISSING in `qatjs check`.
import { existsSync, readFileSync } from 'node:fs'
import { builtinModules } from 'node:module'
import { dirname, join, relative } from 'node:path'
import { compile } from '@qatjs/compiler'
import { parseSync } from 'oxc-parser'

/** @param {string} root */
const pkgOf = (root) => JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
/** a bare specifier's package: `@scope/name` or `name` (null for a relative, absolute, URL or `#` one) */
// (`~x`, `virtual:x`: a plugin's module, which no npm name can be)
export const packageOf = (/** @type {string} */ spec) => (/^[./#~]|^[a-z][\w+.-]*:/i.test(spec) ? null : spec.startsWith('@') ? spec.split('/').slice(0, 2).join('/') : spec.split('/')[0])
/** is `name` installed where Node would look from `root` (its node_modules, then each parent's)? */
const installed = (/** @type {string} */ root, /** @type {string} */ name) => {
  for (let d = root; ; d = dirname(d)) {
    if (existsSync(join(d, 'node_modules', name, 'package.json'))) return true
    if (dirname(d) === d) return false
  }
}

/** the dependencies (and devDependencies) of package.json that are not installed */
export function missingDeps(/** @type {string} */ root) {
  if (!existsSync(join(root, 'package.json'))) return []
  const p = pkgOf(root)
  return Object.keys({ ...p.dependencies, ...p.devDependencies }).filter((n) => !installed(root, n)).sort()
}

const BUILTIN = new Set([...builtinModules, ...builtinModules.map((m) => 'node:' + m)])

/**
 * QX-DEP-MISSING: each module's bare imports, as it compiles, whose package package.json does not
 * list (dependencies, devDependencies or peerDependencies), nor is the app itself.
 * @param {string} root
 * @param {string[]} files the app's modules (absolute): its src/, what the browser loads — not a
 *   plugin's Node code, nor a file a plugin reads as text
 * @returns {{ file: string, line: number, col: number, endLine: number, endCol: number, start: number, end: number, code: string, severity: 'warning', message: string }[]}
 */
export function undeclaredImports(root, files) {
  if (!existsSync(join(root, 'package.json'))) return []
  const p = pkgOf(root)
  const declared = new Set([p.name, ...Object.keys({ ...p.dependencies, ...p.devDependencies, ...p.peerDependencies })])
  /** @type {Map<string, { file: string, line: number, col: number }>} */ const first = new Map()
  for (const file of files) {
    let code = readFileSync(file, 'utf8')
    if (/\.(qx|tsx|jsx)$/.test(file)) {
      try {
        code = compile(code, { filename: file }).code
      } catch {
        continue // (a file that does not compile: check reports it)
      }
    }
    let program
    try {
      program = parseSync(file.replace(/\.qx$/, '.js'), code).program
    } catch {
      continue
    }
    const rel = relative(root, file).replaceAll('\\', '/')
    const lineOf = (/** @type {number} */ at) => code.slice(0, at).split('\n').length
    /** @param {any} n */
    const seen = (n) => {
      const spec = n?.type === 'Literal' && typeof n.value === 'string' ? n.value : null
      const name = spec && packageOf(spec)
      if (!name || BUILTIN.has(spec) || BUILTIN.has(name) || declared.has(name) || first.has(name)) return
      // (a compiled module's own import: no line of the source holds it, so the file is the place)
      first.set(name, { file: rel, line: /\.(qx|tsx|jsx)$/.test(file) ? 1 : lineOf(n.start), col: 1 })
    }
    for (const st of program.body) if (st.type === 'ImportDeclaration' || ((st.type === 'ExportNamedDeclaration' || st.type === 'ExportAllDeclaration') && st.source)) seen(st.source)
  }
  return [...first].map(([name, at]) => ({ ...at, endLine: at.line, endCol: at.col, start: 0, end: 0, code: 'QX-DEP-MISSING', severity: /** @type {'warning'} */ ('warning'), message: `${at.file} imports ${name}${/\.(qx|tsx|jsx)$/.test(at.file) ? ' (as it compiles)' : ''}, which package.json does not list: qatjs compress finds it in node_modules, qatjs dev's import map does not. Add it to dependencies` }))
}
