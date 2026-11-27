// `qatjs migrate <dir> --config <file>` (Phase 7b): a webpack or Vite config (or Create React App's,
// built into react-scripts: `--config react-scripts`) mapped onto Qat's conventions, since Qat has
// no config file (D175). The config is read, never run: its AST is evaluated as far as it is
// literal (strings, objects, arrays, `path.resolve(__dirname, …)`, `JSON.stringify(…)`, the
// plugins' constructors and their options).
//
//   section             becomes
//   entry               index.html (from HtmlWebpackPlugin's template, with the entry's module script)
//   alias               package.json#imports (and the imports in src/ rewritten to `#name`)
//   define              .env (PUBLIC_ names; the reads in src/ rewritten to import.meta.env)
//   proxy               --proxy in the package scripts (dev)
//   Module Federation   qat.federate.js
//   splitChunks         convention: delete (page() boundaries are the chunks)
//   loaders/plugins     the known ones mapped (CSS, PostCSS, Sass, assets, HTML, CSS extraction,
//                       Vite plugins into package.json#qat.plugins); the others are manual
//
// Every section is a row: `mapped` (written somewhere), `convention` (Qat does it with nothing
// written: delete it) or `manual` (what to do, by hand). The old config is removed only when no
// row is manual; it is never removed otherwise.
import { existsSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { stamp } from '@qatjs/schemas'
import { parseJSONC } from './jsonc.js'


const UNKNOWN = Symbol('unknown')
const PLUGIN = Symbol('plugin')
const FN = Symbol('function')

/** @typedef {{ section: string, value?: any, becomes: string, status: 'mapped' | 'convention' | 'manual', note?: string }} Row */

const posix = (/** @type {string} */ p) => p.replaceAll('\\', '/')
const unknown = (/** @type {string} */ text) => ({ [UNKNOWN]: text })
const isUnknown = (/** @type {any} */ v) => v != null && typeof v === 'object' && UNKNOWN in v
const isPlugin = (/** @type {any} */ v) => v != null && typeof v === 'object' && PLUGIN in v
const isFn = (/** @type {any} */ v) => v != null && typeof v === 'object' && FN in v
const plain = (/** @type {any} */ v) => v != null && typeof v === 'object' && !Array.isArray(v) && !isUnknown(v) && !isPlugin(v) && !isFn(v) && !(v instanceof RegExp)
/** is a value fully known, and one JSON can hold (no unknown part anywhere, no function, no RegExp)? */
const known = (/** @type {any} */ v) => !isUnknown(v) && !isPlugin(v) && !isFn(v) && !(v instanceof RegExp) && (Array.isArray(v) ? v.every(known) : plain(v) ? Object.values(v).every(known) : true)
const escapeHTML = (/** @type {string} */ s) => s.replace(/[&<>]/g, (c) => (c === '&' ? '&amp;' : c === '<' ? '&lt;' : '&gt;'))

/**
 * a value as the report shows it
 * @returns {any}
 */
function show(/** @type {any} */ v) {
  if (isUnknown(v)) return `‹${v[UNKNOWN]}›`
  if (isPlugin(v)) return `${v.name}(…)`
  if (isFn(v)) return '‹function›'
  if (v instanceof RegExp) return String(v)
  if (Array.isArray(v)) return v.map(show)
  if (plain(v)) return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, show(x)]))
  return v
}

// ------------------------------------------------------------------------------- the evaluator

/**
 * Evaluates a config's module as far as it is literal.
 * @param {string} code
 * @param {string} file
 */
async function readConfig(code, file) {
  const { parseSync } = await import('oxc-parser')
  const { program, errors } = parseSync(file, code, { lang: /\.m?ts$/.test(file) ? 'ts' : 'js', sourceType: 'module' })
  if (errors.length && !program.body.length) throw new Error(`${basename(file)}: ${errors[0].message}`)
  const dir = dirname(file)
  /** @type {Map<string, any>} top-level bindings: a node to evaluate, or an import */
  const scope = new Map()
  const text = (/** @type {any} */ n) => code.slice(n.start, n.end)
  /** spreads of what could not be read (`...require('./webpack.common.js')`): their sections are in no row */
  /** @type {Set<string>} */
  const unread = new Set()
  const bind = (/** @type {any} */ pattern, /** @type {any} */ init) => {
    if (pattern.type === 'Identifier') scope.set(pattern.name, { node: init })
    else if (pattern.type === 'ObjectPattern')
      for (const p of pattern.properties) {
        if (p.type !== 'Property') continue
        const key = p.key.name ?? p.key.value
        const value = p.value.type === 'AssignmentPattern' ? p.value.left : p.value
        if (value.type === 'Identifier') scope.set(value.name, { member: key, of: init })
        else if (value.type === 'ObjectPattern') bind(value, { type: '__member', object: init, key })
      }
  }
  /** @type {any} */
  let exported = null
  for (const s of program.body) {
    if (s.type === 'ImportDeclaration')
      for (const sp of s.specifiers) scope.set(sp.local.name, { import: s.source.value, name: sp.type === 'ImportDefaultSpecifier' ? 'default' : sp.type === 'ImportNamespaceSpecifier' ? '*' : (/** @type {any} */ (sp.imported).name ?? /** @type {any} */ (sp.imported).value) })
    else if (s.type === 'VariableDeclaration') for (const d of s.declarations) d.init && bind(d.id, d.init)
    else if (s.type === 'FunctionDeclaration' && s.id) scope.set(s.id.name, { node: s })
    else if (s.type === 'ExportDefaultDeclaration') exported = s.declaration
    else if (s.type === 'ExpressionStatement' && s.expression.type === 'AssignmentExpression' && /^module\.exports$|^exports\.default$/.test(text(s.expression.left))) exported = s.expression.right
  }
  /** @type {Set<string>} */
  const visiting = new Set()
  /** @returns {any} */
  function lookup(/** @type {string} */ name) {
    if (name === '__dirname') return dir
    if (name === '__filename') return file
    if (name === 'undefined') return undefined
    const b = scope.get(name)
    if (!b) return unknown(name)
    if (visiting.has(name)) return unknown(name)
    visiting.add(name)
    try {
      if (b.import) return { [PLUGIN]: true, module: b.import, name: b.name === 'default' || b.name === '*' ? name : b.name, binding: true }
      if (b.member) {
        const of = b.of.type === '__member' ? member(ev(b.of.object), b.of.key) : ev(b.of)
        return member(of, b.member)
      }
      return ev(b.node)
    } finally {
      visiting.delete(name)
    }
  }
  /** a property of a value; of a required module or a binding: a named member of it */
  function member(/** @type {any} */ obj, /** @type {string} */ key) {
    if (isPlugin(obj) && (obj.binding || obj.required)) return { [PLUGIN]: true, module: obj.module, name: key, binding: true }
    if (plain(obj) || Array.isArray(obj)) return /** @type {any} */ (obj)[key]
    if (isUnknown(obj)) return unknown(obj[UNKNOWN] + '.' + key)
    return unknown(String(key))
  }
  /** what a function returns (its first `return`, or its expression body) */
  function returns(/** @type {any} */ fn) {
    if (fn.body?.type !== 'BlockStatement') return ev(fn.body)
    const r = fn.body.body.find((/** @type {any} */ s) => s.type === 'ReturnStatement')
    if (r?.argument) return ev(r.argument)
    // (a function that builds `config` and returns it: the last variable of that name)
    return unknown(text(fn).slice(0, 40))
  }
  /** @returns {any} */
  function ev(/** @type {any} */ n) {
    if (!n) return undefined
    switch (n.type) {
      case 'Literal':
        return n.regex ? new RegExp(n.regex.pattern, n.regex.flags) : n.value
      case 'TemplateLiteral': {
        const parts = n.expressions.map(ev)
        if (!parts.every((/** @type {any} */ p) => typeof p === 'string' || typeof p === 'number')) return unknown(text(n))
        return n.quasis.map((/** @type {any} */ q, /** @type {number} */ i) => q.value.cooked + (i < parts.length ? parts[i] : '')).join('')
      }
      case 'Identifier':
        return lookup(n.name)
      case 'ParenthesizedExpression':
      case 'TSAsExpression':
      case 'TSSatisfiesExpression':
        return ev(n.expression)
      case 'ObjectExpression': {
        /** @type {Record<string, any>} */
        const o = {}
        for (const p of n.properties) {
          if (p.type === 'SpreadElement') {
            const v = ev(p.argument)
            if (plain(v)) Object.assign(o, v)
            // (`...(isProd && {…})` that is false, `...undefined`: nothing, as JavaScript has it)
            else if (v != null && v !== false) unread.add(text(p))
            continue
          }
          const key = p.computed ? ev(p.key) : (p.key.name ?? p.key.value)
          if (typeof key !== 'string' && typeof key !== 'number') continue
          o[key] = p.method ? { [FN]: true, node: p.value } : ev(p.value)
        }
        return o
      }
      case 'ArrayExpression':
        return n.elements.flatMap((/** @type {any} */ e) => (!e ? [] : e.type === 'SpreadElement' ? [].concat(ev(e.argument)) : [ev(e)]))
      case 'MemberExpression': {
        const path = text(n)
        if (/^process\.env\./.test(path)) return unknown(path)
        return member(ev(n.object), n.computed ? ev(n.property) : n.property.name)
      }
      case 'LogicalExpression': {
        const l = ev(n.left)
        // (`isProd && plugin`, `process.env.X || 'fallback'`: what the config means when it is built)
        if (isUnknown(l)) return n.operator === '&&' ? ev(n.right) : ev(n.right)
        return n.operator === '&&' ? (l ? ev(n.right) : l) : n.operator === '||' ? l || ev(n.right) : (l ?? ev(n.right))
      }
      case 'ConditionalExpression': {
        const t = ev(n.test)
        return isUnknown(t) ? ev(n.consequent) : t ? ev(n.consequent) : ev(n.alternate)
      }
      case 'ArrowFunctionExpression':
      case 'FunctionExpression':
      case 'FunctionDeclaration':
        return { [FN]: true, node: n }
      case 'NewExpression': {
        const callee = ev(n.callee)
        // (the name it is written with: `new HtmlWebpackPlugin(…)`, `new webpack.DefinePlugin(…)`; a known package by its plugin's name)
        const name = n.callee.type === 'Identifier' ? (isPlugin(callee) && callee.binding && callee.name !== n.callee.name && !callee.required ? callee.name : n.callee.name) : n.callee.type === 'MemberExpression' ? n.callee.property.name : isPlugin(callee) ? callee.name : text(n.callee)
        return { [PLUGIN]: true, module: isPlugin(callee) ? callee.module : null, name, args: n.arguments.map(ev), text: text(n) }
      }
      case 'CallExpression': {
        const c = text(n.callee)
        if (c === 'require' && n.arguments[0]?.type === 'Literal') return { [PLUGIN]: true, module: n.arguments[0].value, name: n.arguments[0].value, required: true }
        if (/^(path\.)?(resolve|join)$/.test(c) || /^path\.posix\.(resolve|join)$/.test(c)) {
          const args = n.arguments.map(ev)
          if (!args.every((/** @type {any} */ a) => typeof a === 'string')) return unknown(text(n))
          return c.endsWith('join') && !isAbsolute(args[0]) ? join(...args) : resolve(...args)
        }
        if (c === 'JSON.stringify') {
          const v = ev(n.arguments[0])
          return known(v) ? JSON.stringify(v) : unknown(text(n))
        }
        if (c === 'defineConfig') {
          const v = ev(n.arguments[0])
          return v?.[FN] ? returns(v.node) : v
        }
        // `[…].filter(Boolean)`
        if (n.callee.type === 'MemberExpression' && n.callee.property.name === 'filter' && text(n.arguments[0] ?? n) === 'Boolean') {
          const a = ev(n.callee.object)
          return Array.isArray(a) ? a.filter(Boolean) : a
        }
        const callee = ev(n.callee)
        // a plugin made by a call: `react()`, `federation({ … })`
        if (isPlugin(callee)) return { [PLUGIN]: true, module: callee.module, name: callee.name, args: n.arguments.map(ev), text: text(n), call: true }
        if (callee?.[FN]) return returns(callee.node)
        return unknown(text(n))
      }
      default:
        return unknown(text(n))
    }
  }
  if (!exported) throw new Error(`${basename(file)}: no module.exports or export default`)
  let config = ev(exported)
  if (config?.[FN]) config = returns(config.node)
  /** @type {string[]} */
  const notes = []
  if (Array.isArray(config)) notes.push(`${config.length} configurations: the first is read`), (config = config[0])
  if (!plain(config)) throw new Error(`${basename(file)}: the exported config is not an object literal Qat can read (${show(config)})`)
  return { config, notes, unread: [...unread] }
}

// ------------------------------------------------------------------------------- the mappings

/** the project's files the rewrites touch (src/, or the whole project without node_modules) */
function projectSources(/** @type {string} */ root) {
  const base = existsSync(join(root, 'src')) ? join(root, 'src') : root
  /** @type {string[]} */
  const out = []
  const walk = (/** @type {string} */ d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      if (e.name === 'node_modules' || e.name.startsWith('.') || e.name === 'dist' || e.name === 'build') continue
      const p = join(d, e.name)
      if (e.isDirectory()) walk(p)
      else if (/\.(m?[jt]sx?|qx)$/.test(e.name) && !/\.d\.ts$/.test(e.name)) out.push(p)
    }
  }
  walk(base)
  return out
}

/** an alias's `#name` (package.json#imports keys start with `#`): `@` → `#src` for src/, `~x` → `#x` */
function importName(/** @type {string} */ alias, /** @type {string} */ target, /** @type {string} */ root) {
  const bare = alias.replace(/\$$/, '').replace(/^[@~]\/?/, '').replace(/\/$/, '')
  return '#' + (bare || posix(relative(root, target)).split('/').pop() || 'src')
}

/** how a webpack loader (or a rule's `type`) maps */
function loaderRow(/** @type {string} */ name, /** @type {any} */ options, /** @type {string} */ root) {
  const n = name.replace(/^.*node_modules\//, '').replace(/\?.*$/, '').replace(/[\\/]dist[\\/].*$/, '')
  if (/^(babel|ts|esbuild|swc)-loader$/.test(n)) return { becomes: 'nothing: qat compiles JS, TS and JSX', status: 'convention' }
  if (/^(style|css)-loader$|mini-css-extract-plugin|MiniCssExtractPlugin/.test(n)) {
    if (n === 'css-loader' && options?.modules) return { becomes: 'manual', status: 'manual', note: 'CSS Modules: a <style> in the component (scoped), or the stylesheet imported `with { scope: \'component\' }`' }
    return { becomes: 'nothing: CSS imported from JS works as it is, extracted by compress', status: 'convention' }
  }
  if (n === 'postcss-loader') {
    const inline = options?.postcssOptions && !options.postcssOptions.config
    if (inline && !['js', 'cjs', 'mjs', 'json'].some((e) => existsSync(join(root, 'postcss.config.' + e)))) return { becomes: 'manual', status: 'manual', note: 'move postcssOptions into postcss.config.js: qat reads that file as it is' }
    return { becomes: 'postcss.config.* (read as it is)', status: 'mapped' }
  }
  if (/^sass-loader$/.test(n)) return { becomes: '.scss imports and <style lang="scss"> (with sass-embedded installed)', status: 'mapped' }
  if (/^(file|url)-loader$|^asset(\/resource|\/inline)?$/.test(n)) return { becomes: 'nothing: assets imported from JS are copied with a hash', status: 'convention' }
  if (n === '@svgr/webpack') return { becomes: 'manual', status: 'manual', note: 'SVGs as React components: an <img src={…}> of the import, or the SVG inline in a component' }
  if (/^(raw-loader|asset\/source)$/.test(n)) return { becomes: 'manual', status: 'manual', note: "a file's text: import.meta.glob('./x.txt', { query: '?raw', import: 'default', eager: true })" }
  if (n === 'worker-loader') return { becomes: 'manual', status: 'manual', note: "new Worker(new URL('./w.js', import.meta.url), { type: 'module' })" }
  return { becomes: 'manual', status: 'manual', note: `${n}: no Qat equivalent known` }
}

/** a webpack rule's loaders: `loader`, `use` (strings, objects, arrays), `type`, `oneOf` */
function loadersOf(/** @type {any} */ rule) {
  /** @type {{ name: string, options: any }[]} */
  const out = []
  const one = (/** @type {any} */ u) => {
    if (typeof u === 'string') out.push({ name: u, options: null })
    else if (isUnknown(u)) out.push({ name: u[UNKNOWN], options: null })
    else if (isPlugin(u)) out.push({ name: u.module ?? u.name, options: null })
    else if (plain(u)) one(typeof u.loader === 'string' || isUnknown(u.loader) || isPlugin(u.loader) ? Object.assign(typeof u.loader === 'string' ? { name: u.loader } : {}, u.loader) : u.loader), out.length && u.options && (out[out.length - 1].options = u.options)
  }
  if (rule.loader) one(typeof rule.loader === 'string' ? { loader: rule.loader, options: rule.options } : rule.loader)
  for (const u of [].concat(rule.use ?? [])) one(u)
  if (typeof rule.type === 'string' && rule.type.startsWith('asset')) out.push({ name: rule.type, options: null })
  return out.map((l) => ({ ...l, name: typeof l.name === 'string' ? l.name : String(show(l.name)) }))
}


/**
 * Map a config. Returns the rows and the changes to write (nothing is written here).
 * @param {string} root
 * @param {'webpack' | 'vite'} tool
 * @param {Record<string, any>} config
 */
function mapConfig(root, tool, config) {
  /** @type {Row[]} */
  const rows = []
  /** the changes: package.json fields, .env lines, files, source rewrites */
  const out = {
    /** @type {Record<string, string>} */ imports: {},
    /** @type {Record<string, string>} */ env: {},
    /** @type {Record<string, string>} */ envRewrites: {}, // source expression → import.meta.env.X
    /** @type {Record<string, { name: string, target: string }>} */ aliasRewrites: {}, // specifier prefix → #name and the path it stands for
    /** @type {string[]} */ dev: [], // flags for `qatjs dev`
    /** @type {string[]} */ compress: [], // flags for `qatjs compress`
    /** @type {Record<string, any>} */ qat: {}, // package.json#qat
    /** @type {any[]} */ plugins: [], // package.json#qat.plugins
    /** @type {{ entry: string | null, template: string | null, title: string | null }} */ html: { entry: null, template: null, title: null },
    /** @type {any} */ federation: null,
  }
  const row = (/** @type {Row} */ r) => rows.push(r)
  const rel = (/** @type {string} */ p) => posix(relative(root, p))

  const alias = (/** @type {any} */ a, /** @type {string} */ section) => {
    const entries = Array.isArray(a) ? a.map((x) => [x.find, x.replacement]) : Object.entries(a ?? {})
    for (const [from, to] of entries) {
      if (typeof from !== 'string' || typeof to !== 'string') {
        row({ section: `${section} ${show(from)}`, value: show(to), becomes: 'manual', status: 'manual', note: 'not a literal path: write its package.json#imports entry by hand' })
        continue
      }
      // (Vite's `/src`: from the project root, as its URLs are)
      const abs = isAbsolute(to) ? (!existsSync(to) && existsSync(join(root, to)) ? join(root, to) : to) : /^\.\.?\//.test(to) ? resolve(root, to) : null
      if (!abs) {
        row({ section: `${section} ${from}`, value: to, becomes: 'manual', status: 'manual', note: `an alias to a package (${to}): import it by its own name` })
        continue
      }
      // (by the path, not its first letters: ../app-shared is not under app)
      if (/^\.\.(\/|$)/.test(rel(abs)) || isAbsolute(rel(abs))) {
        row({ section: `${section} ${from}`, value: to, becomes: 'manual', status: 'manual', note: `an alias out of the project (${to}): package.json#imports names files under it only — a workspace package, or the files moved in` })
        continue
      }
      const name = importName(from, abs, root)
      const isDir = existsSync(abs) && statSync(abs).isDirectory()
      if (isDir) out.imports[name + '/*'] = './' + rel(abs) + '/*'
      else out.imports[name] = './' + rel(abs)
      out.aliasRewrites[from.replace(/\$$/, '')] = { name, target: abs }
      row({ section: `${section} ${from}`, value: rel(abs) || '.', becomes: `package.json#imports "${isDir ? name + '/*' : name}"`, status: 'mapped' })
    }
  }
  const define = (/** @type {Record<string, any>} */ d, /** @type {string} */ section) => {
    for (const [k, raw] of Object.entries(d ?? {})) {
      if (k === 'process.env.NODE_ENV') {
        row({ section: `${section} ${k}`, becomes: 'nothing: compress sets it; import.meta.env.MODE / PROD / DEV', status: 'convention' })
        continue
      }
      let value
      try {
        value = typeof raw === 'string' ? JSON.parse(raw) : raw
      } catch {
        value = undefined
      }
      if (!['string', 'number', 'boolean'].includes(typeof value)) {
        row({ section: `${section} ${k}`, value: show(raw), becomes: 'manual', status: 'manual', note: 'not a literal value: put it in .env (PUBLIC_…) by hand, or a module that exports it' })
        continue
      }
      const name = 'PUBLIC_' + k.replace(/^(process\.env\.|import\.meta\.env\.)/, '').replace(/^_+|_+$/g, '').replace(/[^\w]/g, '_').replace(/^(VITE|REACT_APP|PUBLIC)_/, '').toUpperCase()
      out.env[name] = String(value)
      out.envRewrites[k] = 'import.meta.env.' + name
      row({ section: `${section} ${k}`, value: String(value), becomes: `.env ${name}`, status: 'mapped' })
    }
  }
  const proxy = (/** @type {any} */ p, /** @type {string} */ section) => {
    const list = Array.isArray(p) ? p.flatMap((x) => [].concat(x.context ?? x.path ?? []).map((c) => [c, x])) : Object.entries(p ?? {})
    for (const [path, t] of list) {
      const target = typeof t === 'string' ? t : t?.target
      const rewrite = plain(t) && (t.pathRewrite || t.rewrite || t.router)
      if (typeof path !== 'string' || typeof target !== 'string' || !path.startsWith('/')) {
        row({ section: `${section} ${show(path)}`, value: show(t), becomes: 'manual', status: 'manual', note: 'not a literal path and target: qatjs dev --proxy /path=http://host' })
        continue
      }
      if (rewrite) {
        row({ section: `${section} ${path}`, value: target, becomes: 'manual', status: 'manual', note: `--proxy forwards the path as it is: ${path} with a rewrite needs the server to take ${path} itself` })
        continue
      }
      out.dev.push(`--proxy ${path.replace(/\/\*\*?$/, '')}=${target}`)
      row({ section: `${section} ${path}`, value: target, becomes: `--proxy ${path.replace(/\/\*\*?$/, '')}=${target} in the package's dev script`, status: 'mapped' })
    }
  }
  const federation = (/** @type {any} */ o, /** @type {string} */ section) => {
    if (!plain(o) || typeof o.name !== 'string') return row({ section, value: show(o), becomes: 'manual', status: 'manual', note: 'its options are not literal: write qat.federate.js by hand (docs/federation.md)' })
    /** @type {Record<string, any>} */
    const fed = { name: o.name }
    /** @type {string[]} */
    const notes = []
    const remotes = plain(o.remotes) ? o.remotes : {}
    if (Object.keys(remotes).length) {
      fed.remotes = {}
      for (const [n, u] of Object.entries(remotes)) {
        const url = typeof u === 'string' ? u.replace(/^[\w-]+@/, '') : null
        // (`promise new Promise(…)`, `app@[window.appUrl]/remoteEntry.js`: code, not an address)
        if (!url || !/^(https?:)?\/\/[^\s[\]]+$|^\.{0,2}\/[^\s[\]]*$/.test(url)) notes.push(`remote ${n}: not a literal URL`)
        // (a Qat remote publishes qat.json where webpack's published remoteEntry.js)
        else fed.remotes[n] = url.replace(/[^/]*\.js$/, 'qat.json')
      }
    }
    if (plain(o.exposes)) fed.exposes = Object.fromEntries(Object.entries(o.exposes).map(([k, v]) => [k, typeof v === 'string' ? v : (v?.import ?? show(v))]))
    const shared = Array.isArray(o.shared) ? o.shared : plain(o.shared) ? Object.keys(o.shared) : []
    // (qat and @qatjs/* are always shared singletons; React goes with the migration)
    const kept = shared.filter((/** @type {any} */ s) => typeof s === 'string' && !/^(react|react-dom|react\/jsx-runtime)$/.test(s))
    if (kept.length) fed.shared = kept
    out.federation = fed
    row({ section, value: o.name, becomes: 'qat.federate.js', status: notes.length ? 'manual' : 'mapped', ...(notes.length ? { note: notes.join('; ') } : {}) })
  }

  if (tool === 'webpack') {
    for (const [key, v] of Object.entries(config)) {
      switch (key) {
        case 'entry': {
          const entries = typeof v === 'string' ? [v] : Array.isArray(v) ? v.filter((x) => typeof x === 'string') : plain(v) ? Object.values(v).flatMap((x) => (typeof x === 'string' ? [x] : Array.isArray(x) ? x : typeof x?.import === 'string' ? [x.import] : [])) : []
          const own = entries.filter((e) => /^\.|^\/|^src\//.test(e) || isAbsolute(e))
          if (own.length === 1 && (!plain(v) || Object.keys(v).length === 1)) {
            out.html.entry = rel(resolve(root, own[0]))
            row({ section: 'entry', value: out.html.entry, becomes: 'index.html (its module script)', status: 'mapped' })
          } else row({ section: 'entry', value: show(v), becomes: 'manual', status: 'manual', note: 'several entries (pages): one app per index.html; or one entry that imports the rest' })
          break
        }
        case 'output': {
          const o = plain(v) ? v : {}
          const dir = typeof o.path === 'string' ? rel(o.path) : null
          if (dir && dir !== 'dist') out.compress.push(`--out ${dir}`)
          if (typeof o.publicPath === 'string' && o.publicPath !== '/' && o.publicPath !== 'auto' && o.publicPath !== '') out.qat.base = o.publicPath
          const extra = Object.keys(o).filter((k) => !['path', 'publicPath', 'filename', 'chunkFilename', 'assetModuleFilename', 'clean'].includes(k))
          row({ section: 'output', value: show(v), becomes: extra.length ? 'manual' : `${dir && dir !== 'dist' ? `--out ${dir}; ` : ''}${out.qat.base ? `package.json#qat.base ${out.qat.base}; ` : ''}hashed names by convention`, status: extra.length ? 'manual' : 'mapped', ...(extra.length ? { note: `output.${extra.join(', output.')}: no Qat equivalent (compress writes ESM with content hashes into dist/assets/)` } : {}) })
          break
        }
        case 'resolve': {
          const r = plain(v) ? v : {}
          if (r.alias) alias(r.alias, 'resolve.alias')
          if (r.extensions) row({ section: 'resolve.extensions', value: show(r.extensions), becomes: 'nothing: dev and compress resolve .js, .ts, .tsx, .jsx and .qx', status: 'convention' })
          for (const k of Object.keys(r).filter((k) => k !== 'alias' && k !== 'extensions')) row({ section: `resolve.${k}`, value: show(r[k]), becomes: 'manual', status: 'manual', note: k === 'fallback' ? 'Node polyfills: import a browser package instead' : `resolve.${k}: no Qat equivalent` })
          break
        }
        case 'module': {
          const rules = plain(v) && Array.isArray(v.rules) ? v.rules : []
          const flat = rules.flatMap((/** @type {any} */ r) => (Array.isArray(r?.oneOf) ? r.oneOf : [r]))
          for (const r of flat) {
            if (!plain(r)) {
              row({ section: 'module.rules', value: show(r), becomes: 'manual', status: 'manual', note: 'a rule Qat cannot read' })
              continue
            }
            const test = r.test instanceof RegExp ? String(r.test) : show(r.test ?? r.include ?? '*')
            const loaders = loadersOf(r)
            const mapped = loaders.map((l) => ({ ...loaderRow(l.name, l.options, root), name: l.name }))
            const manual = mapped.filter((m) => m.status === 'manual')
            const status = !mapped.length ? 'manual' : manual.length ? 'manual' : mapped.some((m) => m.status === 'mapped') ? 'mapped' : 'convention'
            row({ section: `module.rules ${test}`, value: loaders.map((l) => l.name).join(' + ') || show(r), becomes: status === 'manual' ? 'manual' : [...new Set(mapped.map((m) => m.becomes))].join('; '), status: /** @type {any} */ (status), ...(manual.length || !mapped.length ? { note: manual.map((m) => m.note).join('; ') || 'no loader Qat knows' } : {}) })
          }
          for (const k of Object.keys(plain(v) ? v : {}).filter((k) => k !== 'rules')) row({ section: `module.${k}`, value: show(v[k]), becomes: 'manual', status: 'manual', note: `module.${k}: no Qat equivalent` })
          break
        }
        case 'plugins':
          for (const p of [].concat(v ?? [])) webpackPlugin(p)
          break
        case 'devServer': {
          const d = plain(v) ? v : {}
          for (const [k, x] of Object.entries(d)) {
            if (k === 'proxy') proxy(x, 'devServer.proxy')
            else if (k === 'port' && typeof x === 'number') out.dev.push(`--port ${x}`), row({ section: 'devServer.port', value: x, becomes: `--port ${x} in the dev script`, status: 'mapped' })
            else if (k === 'https' || k === 'server') x && x !== 'http' ? (out.dev.push('--https'), row({ section: `devServer.${k}`, value: show(x), becomes: '--https in the dev script', status: 'mapped' })) : row({ section: `devServer.${k}`, value: show(x), becomes: 'nothing', status: 'convention' })
            else if (['historyApiFallback', 'hot', 'liveReload', 'compress', 'open', 'client', 'host', 'allowedHosts', 'headers'].includes(k)) row({ section: `devServer.${k}`, value: show(x), becomes: k === 'historyApiFallback' ? 'nothing: qatjs dev serves index.html for any other path' : k === 'hot' || k === 'liveReload' ? 'nothing: qatjs dev has HMR' : 'nothing (qatjs dev)', status: 'convention' })
            else if (k === 'static' || k === 'contentBase') {
              const dirs = /** @type {any[]} */ ([]).concat(x).map((s) => (typeof s === 'string' ? s : s?.directory)).filter(Boolean)
              const pub = dirs.every((s) => rel(resolve(root, s)) === 'public')
              row({ section: `devServer.${k}`, value: show(x), becomes: pub ? 'nothing: public/ is served at the root' : 'manual', status: pub ? 'convention' : 'manual', ...(pub ? {} : { note: 'put those files in public/' }) })
            } else row({ section: `devServer.${k}`, value: show(x), becomes: 'manual', status: 'manual', note: `devServer.${k}: no qatjs dev equivalent` })
          }
          break
        }
        case 'optimization':
          row({ section: 'optimization', value: Object.keys(plain(v) ? v : {}).join(', '), becomes: 'convention, delete: page() and remote() boundaries are the chunks; compress minifies and shares qat', status: 'convention' })
          break
        case 'mode':
        case 'context':
        case 'name':
        case 'stats':
        case 'cache':
        case 'watchOptions':
        case 'infrastructureLogging':
        case 'bail':
        case 'snapshot':
          row({ section: key, value: show(v), becomes: key === 'mode' ? 'nothing: qatjs dev is development, qatjs compress production (--mode for .env.<mode>)' : 'nothing', status: 'convention' })
          break
        case 'devtool': {
          const d = String(v)
          // (a build's map, in its own file: the flag; an inline, eval or cheap one is the dev server's)
          const flag = /^(hidden-)?(nosources-)?source-map$/.test(d) ? (d.startsWith('hidden') ? '--sourcemap hidden' : '--sourcemap') : null
          if (flag) out.compress.push(flag)
          row({ section: 'devtool', value: show(v), becomes: flag ? `${flag} in the compress script` : 'nothing: qatjs dev always has source maps', status: flag ? 'mapped' : 'convention' })
          break
        }
        case 'target':
          row({ section: 'target', value: show(v), becomes: /^(web|browserslist)/.test(String(v)) ? 'nothing: browserslist is read as it is' : 'manual', status: /^(web|browserslist)/.test(String(v)) ? 'convention' : 'manual', ...(/^(web|browserslist)/.test(String(v)) ? {} : { note: 'Qat builds for browsers' }) })
          break
        case 'performance':
          row({ section: 'performance', value: show(v), becomes: 'manual', status: 'manual', note: "a budget per route: page('./x.qx', { budget: '30kb' }) (compress fails over it)" })
          break
        default:
          row({ section: key, value: show(v), becomes: 'manual', status: 'manual', note: `${key}: no Qat equivalent` })
      }
    }
  } else {
    for (const [key, v] of Object.entries(config)) {
      switch (key) {
        case 'plugins':
          for (const p of [].concat(v ?? []).flat(Infinity)) vitePlugin(p)
          break
        case 'resolve': {
          const r = plain(v) ? v : {}
          if (r.alias) alias(r.alias, 'resolve.alias')
          for (const k of Object.keys(r).filter((k) => k !== 'alias')) row({ section: `resolve.${k}`, value: show(r[k]), becomes: k === 'extensions' ? 'nothing' : 'manual', status: k === 'extensions' ? 'convention' : 'manual', ...(k === 'extensions' ? {} : { note: `resolve.${k}: no Qat equivalent` }) })
          break
        }
        case 'define':
          define(plain(v) ? v : {}, 'define')
          break
        case 'server':
        case 'preview': {
          const s = plain(v) ? v : {}
          for (const [k, x] of Object.entries(s)) {
            if (key === 'server' && k === 'proxy') proxy(x, 'server.proxy')
            else if (key === 'server' && k === 'port' && typeof x === 'number') out.dev.push(`--port ${x}`), row({ section: 'server.port', value: x, becomes: `--port ${x} in the dev script`, status: 'mapped' })
            else if (key === 'server' && k === 'https' && x) out.dev.push('--https'), row({ section: 'server.https', value: show(x), becomes: '--https in the dev script', status: 'mapped' })
            else if (['open', 'host', 'strictPort', 'hmr', 'cors', 'headers', 'watch', 'port'].includes(k)) row({ section: `${key}.${k}`, value: show(x), becomes: 'nothing', status: 'convention' })
            else row({ section: `${key}.${k}`, value: show(x), becomes: 'manual', status: 'manual', note: `${key}.${k}: no Qat equivalent` })
          }
          break
        }
        case 'build': {
          const b = plain(v) ? v : {}
          for (const [k, x] of Object.entries(b)) {
            if (k === 'outDir' && typeof x === 'string') x !== 'dist' && out.compress.push(`--out ${x}`), row({ section: 'build.outDir', value: x, becomes: x === 'dist' ? 'nothing' : `--out ${x} in the compress script`, status: x === 'dist' ? 'convention' : 'mapped' })
            else if (k === 'sourcemap') x && out.compress.push(x === 'hidden' ? '--sourcemap hidden' : '--sourcemap'), row({ section: 'build.sourcemap', value: show(x), becomes: x ? `${x === 'hidden' ? '--sourcemap hidden' : '--sourcemap'} in the compress script` : 'nothing', status: x ? 'mapped' : 'convention' })
            else if (k === 'lib') row({ section: 'build.lib', value: show(x), becomes: 'qatjs compress --lib (src/index → ESM, .d.ts, custom-elements.json)', status: 'mapped' }), out.compress.push('--lib')
            else if (k === 'rollupOptions') {
              const ro = plain(x) ? x : {}
              const only = Object.keys(ro).every((k) => k === 'output') && Object.keys(plain(ro.output) ? ro.output : {}).every((k) => k === 'manualChunks')
              row({ section: 'build.rollupOptions', value: show(x), becomes: only ? 'convention, delete: page() and remote() boundaries are the chunks' : 'manual', status: only ? 'convention' : 'manual', ...(only ? {} : { note: 'Rollup options: Rollup-compatible plugins go to package.json#qat.plugins; the rest has no equivalent' }) })
            } else if (['target', 'minify', 'cssCodeSplit', 'cssMinify', 'assetsDir', 'chunkSizeWarningLimit', 'emptyOutDir', 'modulePreload', 'reportCompressedSize', 'manifest', 'assetsInlineLimit'].includes(k)) row({ section: `build.${k}`, value: show(x), becomes: k === 'target' ? 'nothing: browserslist is read as it is' : 'nothing (compress)', status: 'convention' })
            else row({ section: `build.${k}`, value: show(x), becomes: 'manual', status: 'manual', note: `build.${k}: no Qat equivalent` })
          }
          break
        }
        case 'base':
          if (typeof v === 'string' && v !== '/' && v !== './') out.qat.base = v
          row({ section: 'base', value: show(v), becomes: typeof v === 'string' && v !== '/' && v !== './' ? `package.json#qat.base ${v}` : 'nothing', status: typeof v === 'string' && v !== '/' && v !== './' ? 'mapped' : 'convention' })
          break
        case 'css': {
          const c = plain(v) ? v : {}
          for (const [k, x] of Object.entries(c))
            row(k === 'postcss' && typeof x === 'string' ? { section: 'css.postcss', value: x, becomes: 'postcss.config.* (read as it is)', status: 'mapped' } : k === 'devSourcemap' ? { section: 'css.devSourcemap', value: show(x), becomes: 'nothing', status: 'convention' } : { section: `css.${k}`, value: show(x), becomes: 'manual', status: 'manual', note: k === 'modules' ? "CSS Modules: a <style> in the component, or the stylesheet imported `with { scope: 'component' }`" : k === 'postcss' ? 'inline PostCSS options: move them to postcss.config.js' : `css.${k}: no Qat equivalent` })
          break
        }
        case 'publicDir':
          row({ section: 'publicDir', value: show(v), becomes: v === 'public' ? 'nothing: public/ is copied as it is' : 'manual', status: v === 'public' ? 'convention' : 'manual', ...(v === 'public' ? {} : { note: 'move those files to public/' }) })
          break
        case 'root':
          row({ section: 'root', value: show(v), becomes: v === '.' || v === undefined ? 'nothing' : `the directory: qatjs dev ${v}`, status: v === '.' ? 'convention' : 'manual', ...(v === '.' ? {} : { note: `qatjs dev ${v} / qatjs compress ${v}` }) })
          break
        case 'envPrefix':
          row({ section: 'envPrefix', value: show(v), becomes: 'manual', status: 'manual', note: 'Qat\'s public variables start with PUBLIC_: rename them in the .env files and the reads' })
          break
        case 'mode':
        case 'optimizeDeps':
        case 'clearScreen':
        case 'logLevel':
        case 'esbuild':
        case 'appType':
          row({ section: key, value: show(v), becomes: 'nothing', status: 'convention' })
          break
        case 'test':
          row({ section: 'test', value: '…', becomes: 'manual', status: 'manual', note: "Vitest's options: keep them in vitest.config.ts (Vitest's own file)" })
          break
        default:
          row({ section: key, value: show(v), becomes: 'manual', status: 'manual', note: `${key}: no Qat equivalent` })
      }
    }
  }
  return { rows, out }

  function webpackPlugin(/** @type {any} */ p) {
    if (!isPlugin(p)) return void row({ section: 'plugins', value: show(p), becomes: 'manual', status: 'manual', note: 'a plugin Qat cannot read' })
    const [opts] = p.args ?? []
    const name = p.name
    const section = `plugins ${name}`
    switch (name) {
      case 'HtmlWebpackPlugin': {
        const o = plain(opts) ? opts : {}
        if (typeof o.template === 'string') out.html.template = rel(resolve(root, o.template))
        if (typeof o.title === 'string') out.html.title = o.title
        return row({ section, value: show(o), becomes: 'index.html', status: 'mapped' })
      }
      case 'DefinePlugin':
        return define(plain(opts) ? opts : {}, `plugins DefinePlugin`)
      case 'EnvironmentPlugin': {
        // (`new EnvironmentPlugin(['A', 'B'])`, `('A', 'B')`, or `({ A: 'its default' })`)
        const listed = (p.args ?? []).flat().filter((/** @type {any} */ k) => typeof k === 'string')
        const names = plain(opts) ? opts : Object.fromEntries(listed.map((/** @type {string} */ k) => [k, '']))
        if (!Object.keys(names).length) return row({ section, value: show(opts), becomes: 'manual', status: 'manual', note: 'its names are not literal: put each in .env as PUBLIC_…, and read import.meta.env.PUBLIC_…' })
        for (const [k, d] of Object.entries(names)) {
          // (the build's own, as under DefinePlugin: renamed, every `process.env.NODE_ENV` would read an empty .env line)
          if (k === 'NODE_ENV') {
            row({ section: `${section} ${k}`, becomes: 'nothing: compress sets it; import.meta.env.MODE / PROD / DEV', status: 'convention' })
            continue
          }
          const n = 'PUBLIC_' + k.replace(/^(REACT_APP|PUBLIC)_/, '')
          out.env[n] = ['string', 'number', 'boolean'].includes(typeof d) ? String(d) : ''
          out.envRewrites['process.env.' + k] = 'import.meta.env.' + n
          row({ section: `${section} ${k}`, value: show(d), becomes: `.env ${n}`, status: 'mapped' })
        }
        return
      }
      case 'ModuleFederationPlugin':
        return federation(opts, section)
      case 'MiniCssExtractPlugin':
      case 'CleanWebpackPlugin':
      case 'HotModuleReplacementPlugin':
      case 'WebpackManifestPlugin':
      case 'CaseSensitivePathsPlugin':
      case 'ProgressPlugin':
      case 'CompressionPlugin':
      case 'TerserPlugin':
      case 'CssMinimizerPlugin':
      case 'ReactRefreshWebpackPlugin':
        return row({ section, becomes: /** @type {Record<string, string>} */ ({ MiniCssExtractPlugin: 'nothing: compress extracts CSS per chunk', CleanWebpackPlugin: 'nothing: compress starts from an empty dist/', HotModuleReplacementPlugin: 'nothing: qatjs dev has HMR', ReactRefreshWebpackPlugin: 'nothing: qatjs dev has HMR (state kept)', WebpackManifestPlugin: 'nothing: dist/manifest.json', CompressionPlugin: 'nothing: qatjs preview and your server compress', TerserPlugin: 'nothing: compress minifies', CssMinimizerPlugin: 'nothing: Lightning CSS minifies' })[name] ?? 'nothing', status: 'convention' })
      case 'CopyWebpackPlugin':
      case 'CopyPlugin': {
        const pats = plain(opts) && Array.isArray(opts.patterns) ? opts.patterns : []
        const pub = pats.length && pats.every((/** @type {any} */ x) => rel(resolve(root, typeof x === 'string' ? x : (x?.from ?? ''))).startsWith('public'))
        return row({ section, value: show(pats), becomes: pub ? 'nothing: public/ is copied as it is' : 'manual', status: pub ? 'convention' : 'manual', ...(pub ? {} : { note: 'put those files in public/: compress copies it as it is' }) })
      }
      case 'ForkTsCheckerWebpackPlugin':
        return row({ section, becomes: 'qatjs check (TypeScript and the compiler, --json for tools)', status: 'convention' })
      case 'BundleAnalyzerPlugin':
        return row({ section, becomes: 'qatjs compress --analyze', status: 'convention' })
      case 'GenerateSW':
      case 'InjectManifest':
        out.compress.push('--pwa')
        return row({ section, becomes: 'qatjs compress --pwa (a route-aware service worker)', status: 'mapped' })
      case 'ESLintPlugin':
      case 'ESLintWebpackPlugin':
      case 'StylelintPlugin':
        return row({ section, becomes: 'nothing: linting is not part of the build (run the linter as its own script; qatjs check covers the compiler and types)', status: 'convention' })
      default:
        return row({ section, value: show(opts), becomes: 'manual', status: 'manual', note: `${name}${p.module ? ` (${p.module})` : ''}: no Qat equivalent known` })
    }
  }

  function vitePlugin(/** @type {any} */ p) {
    if (!p) return
    if (!isPlugin(p)) return void row({ section: 'plugins', value: show(p), becomes: 'manual', status: 'manual', note: 'a plugin Qat cannot read' })
    const mod = String(p.module ?? p.name)
    const section = `plugins ${mod}`
    if (/^@vitejs\/plugin-react(-swc)?$|^@preact\/preset-vite$/.test(mod)) return row({ section, becomes: 'nothing: qat compiles JSX (delete with the plugin)', status: 'convention' })
    if (/^@module-federation\/vite$|^@originjs\/vite-plugin-federation$/.test(mod)) return federation(p.args?.[0], section)
    if (mod === 'vite-plugin-pwa') return out.compress.push('--pwa'), row({ section, becomes: 'qatjs compress --pwa (a route-aware service worker)', status: 'mapped' })
    if (/^vite-tsconfig-paths$/.test(mod)) return row({ section, becomes: 'manual', status: 'manual', note: 'tsconfig paths: write them as package.json#imports (#name/*), which TypeScript reads too' })
    if (/^@vitejs\/plugin-legacy$/.test(mod)) return row({ section, becomes: 'manual', status: 'manual', note: 'Qat ships modern ESM only (browserslist sets the CSS targets)' })
    if (/svgr/.test(mod)) return row({ section, becomes: 'manual', status: 'manual', note: 'SVGs as React components: an <img src={…}> of the import, or the SVG inline in a component' })
    // any other Vite plugin: qat runs Rollup-compatible Vite plugins from package.json#qat.plugins
    const args = p.args ?? []
    if (!args.every(known)) return row({ section, value: show(args), becomes: 'manual', status: 'manual', note: `its options are not literal: add ["${mod}", {…}] to package.json#qat.plugins by hand` })
    out.plugins.push(args.length ? [mod, args[0]] : mod)
    row({ section, value: args.length ? show(args[0]) : undefined, becomes: 'package.json#qat.plugins (qat runs Vite plugins)', status: 'mapped' })
  }
}

/**
 * Create React App's config, which lives in react-scripts: its sections, read from the project's
 * conventions (public/index.html, src/index.*, .env REACT_APP_*, package.json proxy and homepage,
 * src/setupProxy.js, jsconfig/tsconfig baseUrl).
 * @param {string} root
 */
function craConfig(root) {
  /** @type {Row[]} */
  const rows = []
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
  const out = { imports: /** @type {Record<string, string>} */ ({}), env: /** @type {Record<string, string>} */ ({}), envRewrites: /** @type {Record<string, string>} */ ({}), aliasRewrites: /** @type {Record<string, { name: string, target: string }>} */ ({}), dev: /** @type {string[]} */ ([]), compress: /** @type {string[]} */ ([]), qat: /** @type {Record<string, any>} */ ({}), plugins: /** @type {any[]} */ ([]), html: { entry: /** @type {string | null} */ (null), template: /** @type {string | null} */ (null), title: /** @type {string | null} */ (null) }, federation: null }
  const entry = ['src/index.tsx', 'src/index.ts', 'src/index.jsx', 'src/index.js'].find((f) => existsSync(join(root, f)))
  out.html.entry = entry ?? null
  out.html.template = existsSync(join(root, 'public/index.html')) ? 'public/index.html' : null
  // (after migrate's code step, index.html may be at the root already)
  rows.push(entry && (out.html.template || existsSync(join(root, 'index.html'))) ? { section: 'entry (src/index + public/index.html)', value: entry, becomes: 'index.html (its module script; %PUBLIC_URL% removed)', status: 'mapped' } : { section: 'entry', becomes: 'manual', status: 'manual', note: 'no src/index.* or public/index.html' })
  const hp = typeof pkg.homepage === 'string' ? new URL(pkg.homepage, 'http://x').pathname : null
  if (hp && hp !== '/') out.qat.base = hp.endsWith('/') ? hp : hp + '/'
  rows.push({ section: 'output (build/, hashed names, homepage)', value: pkg.homepage ?? 'build/', becomes: `dist/ with hashed names${out.qat.base ? `; package.json#qat.base ${out.qat.base}` : ''}`, status: out.qat.base ? 'mapped' : 'convention' })
  // absolute imports from baseUrl (CRA's only alias)
  const ts = ['tsconfig.json', 'jsconfig.json'].map((f) => join(root, f)).find(existsSync)
  let baseUrl = null
  try {
    baseUrl = ts ? parseJSONC(readFileSync(ts, 'utf8')).compilerOptions?.baseUrl : null
  } catch {}
  if (baseUrl) {
    const dir = resolve(root, baseUrl)
    const tops = existsSync(dir) ? readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name) : []
    for (const t of tops) (out.imports['#' + t + '/*'] = './' + posix(relative(root, join(dir, t))) + '/*'), (out.aliasRewrites[t] = { name: '#' + t, target: join(dir, t) })
    rows.push({ section: 'alias (baseUrl absolute imports)', value: baseUrl, becomes: tops.length ? `package.json#imports (${tops.map((t) => '#' + t + '/*').join(', ')})` : 'nothing', status: tops.length ? 'mapped' : 'convention' })
  } else rows.push({ section: 'alias', value: 'none', becomes: 'nothing (CRA sets none; no baseUrl)', status: 'convention' })
  // REACT_APP_* → PUBLIC_*
  const envFiles = readdirSync(root).filter((f) => /^\.env(\.[\w.-]+)?$/.test(f))
  const names = new Set()
  for (const f of envFiles) for (const m of readFileSync(join(root, f), 'utf8').matchAll(/^\s*(REACT_APP_\w+)\s*=/gm)) names.add(m[1])
  for (const f of projectSources(root)) for (const m of readFileSync(f, 'utf8').matchAll(/process\.env\.(REACT_APP_\w+)/g)) names.add(m[1])
  for (const n of names) out.envRewrites['process.env.' + n] = 'import.meta.env.PUBLIC_' + n.slice(10)
  const usesPublicURL = projectSources(root).some((f) => readFileSync(f, 'utf8').includes('process.env.PUBLIC_URL'))
  if (usesPublicURL) out.envRewrites['process.env.PUBLIC_URL'] = 'import.meta.env.BASE_URL'
  rows.push({ section: 'define (REACT_APP_*, NODE_ENV, PUBLIC_URL)', value: [...names].join(', ') || 'none used', becomes: names.size ? `.env PUBLIC_* (${names.size} renamed, reads rewritten)` : 'nothing: NODE_ENV is set by compress', status: names.size ? 'mapped' : 'convention' })
  // the proxy
  if (typeof pkg.proxy === 'string') {
    const t = new URL(pkg.proxy)
    out.dev.push(`--proxy /api=${t.origin}`)
    rows.push({ section: 'proxy (package.json)', value: pkg.proxy, becomes: 'manual', status: 'manual', note: `CRA proxies every unknown request; qatjs dev proxies a prefix: --proxy /api=${t.origin} (set the prefix your API uses)` })
  } else rows.push({ section: 'proxy', value: 'none', becomes: 'nothing', status: 'convention' })
  if (existsSync(join(root, 'src/setupProxy.js'))) rows.push({ section: 'proxy (src/setupProxy.js)', becomes: 'manual', status: 'manual', note: 'a middleware: qatjs dev --proxy /path=http://host per prefix' })
  rows.push({ section: 'splitChunks, runtimeChunk, minimizers', becomes: 'convention, delete: page() boundaries are the chunks; compress minifies', status: 'convention' })
  // the loaders CRA configures, by what the sources use
  const src = projectSources(root).map((f) => readFileSync(f, 'utf8')).join('\n')
  rows.push({ section: 'loaders: babel (JS, TS, JSX)', becomes: 'nothing: qat compiles them', status: 'convention' })
  rows.push({ section: 'loaders: css, postcss (autoprefixer)', becomes: 'CSS imported from JS; Lightning CSS for your browserslist', status: 'convention' })
  rows.push({ section: 'loaders: images, fonts (file/url)', becomes: 'nothing: assets imported from JS are copied with a hash', status: 'convention' })
  if (/\.module\.(css|scss|sass)['"]/.test(src)) rows.push({ section: 'loaders: CSS Modules (*.module.css)', becomes: 'manual', status: 'manual', note: "a <style> in the component, or the stylesheet imported `with { scope: 'component' }`" })
  if (/\.s[ac]ss['"]/.test(src)) rows.push({ section: 'loaders: sass', becomes: '.scss imports (with sass-embedded installed)', status: 'mapped' })
  if (/ReactComponent\s+as\s+\w+\s*\}\s*from\s*['"][^'"]+\.svg['"]/.test(src)) rows.push({ section: 'loaders: svgr (ReactComponent)', becomes: 'manual', status: 'manual', note: 'SVGs as React components: an <img src={…}> of the import, or the SVG inline in a component' })
  rows.push({ section: 'plugins: HtmlWebpackPlugin, InterpolateHtmlPlugin', becomes: 'index.html', status: 'mapped' })
  rows.push({ section: 'plugins: MiniCssExtract, WebpackManifest, ModuleScope, CaseSensitivePaths', becomes: 'nothing: compress extracts CSS and writes manifest.json', status: 'convention' })
  rows.push({ section: 'plugins: ForkTsChecker', becomes: 'qatjs check', status: 'convention' })
  rows.push({ section: 'plugins: ESLint', becomes: pkg.scripts?.lint ? 'nothing: the project has its own lint script' : 'nothing: linting is not part of the build (run ESLint as its own script)', status: 'convention' })
  if (existsSync(join(root, 'src/service-worker.js')) || existsSync(join(root, 'src/service-worker.ts'))) out.compress.push('--pwa'), rows.push({ section: 'plugins: Workbox (src/service-worker)', becomes: 'qatjs compress --pwa', status: 'mapped' })
  rows.push({ section: 'devServer (port 3000, history fallback, HTTPS env)', becomes: 'nothing: qatjs dev (port 5173; --port 3000 to keep it)', status: 'convention' })
  return { rows, out }
}

// ------------------------------------------------------------------------------- writing

/** index.html from the template (or the existing one) with the entry's module script */
function indexHTML(/** @type {string} */ root, /** @type {{ entry: string | null, template: string | null, title: string | null }} */ html) {
  if (!html.entry) return null
  // the entry as migrate's code step may have renamed it (.jsx → .tsx or .js)
  const base = html.entry.replace(/\.[^./]+$/, '')
  const entry = [html.entry, ...['.tsx', '.ts', '.js', '.jsx', '.qx'].map((e) => base + e)].find((f) => existsSync(join(root, f))) ?? html.entry
  const existing = existsSync(join(root, 'index.html')) ? readFileSync(join(root, 'index.html'), 'utf8') : null
  let page = existing ?? (html.template && existsSync(join(root, html.template)) ? readFileSync(join(root, html.template), 'utf8') : null)
  // (the title is text: `Tom & Jerry` is no entity, and a `$&` no pattern of replace())
  const title = escapeHTML(html.title ?? 'App')
  if (!page) page = `<!doctype html>\n<html lang="en">\n  <head>\n    <meta charset="utf-8" />\n    <meta name="viewport" content="width=device-width, initial-scale=1" />\n    <title>${title}</title>\n  </head>\n  <body>\n    <div id="root"></div>\n  </body>\n</html>\n`
  page = page
    .replace(/<%=\s*htmlWebpackPlugin\.options\.title\s*%>/g, () => title)
    .replace(/%PUBLIC_URL%\/?/g, '/')
  const src = '/' + posix(entry)
  if (!page.includes(`src="${src}"`)) {
    const script = `<script type="module" src="${src}"></script>`
    // (HTML may leave </body> and </html> out: the script is the page's last element then)
    if (/<\/body>/i.test(page)) page = page.replace(/<\/body>/i, () => `  ${script}\n  </body>`)
    else if (/<\/html>/i.test(page)) page = page.replace(/<\/html>/i, () => `${script}\n</html>`)
    else page = page.replace(/\n?$/, () => `\n${script}\n`)
  }
  return { page, unresolved: /<%[\s\S]*?%>/.test(page) }
}

/** the file a specifier names, with its extension (the browser needs it): as it is, `.tsx`…, `/index.*` */
function withExtension(/** @type {string} */ abs) {
  const isFile = (/** @type {string} */ f) => existsSync(f) && statSync(f).isFile()
  const exts = ['.tsx', '.ts', '.jsx', '.js', '.qx', '.mjs']
  return [abs, ...exts.map((e) => abs + e), ...exts.map((e) => join(abs, 'index' + e))].find(isFile) ?? null
}

/** rewrite alias specifiers and define reads in the project's sources; returns per-file counts */
function rewriteSources(/** @type {string} */ root, /** @type {Record<string, { name: string, target: string }>} */ aliases, /** @type {Record<string, string>} */ envs, /** @type {boolean} */ write) {
  /** @type {Record<string, number>} */
  const counts = {}
  const al = Object.entries(aliases).sort((a, b) => b[0].length - a[0].length)
  const ev = Object.entries(envs).sort((a, b) => b[0].length - a[0].length)
  if (!al.length && !ev.length) return counts
  const esc = (/** @type {string} */ s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  for (const f of projectSources(root)) {
    const code = readFileSync(f, 'utf8')
    let n = 0
    let next = code
    for (const [from, { name, target }] of al)
      next = next.replace(new RegExp(`((?:\\bfrom|\\bimport|\\bimport\\s*\\(|\\brequire\\s*\\()\\s*['"])${esc(from)}((?:/[^'"]*)?)(?=['"])`, 'g'), (m, pre, rest) => {
        // `@/App` → `#src/App.tsx`: the file it names, with its extension
        const file = withExtension(join(target, rest))
        n++
        return pre + name + (file ? posix(relative(target, file)).replace(/^(?!$)/, '/') : rest)
      })
    for (const [from, to] of ev) next = next.replace(new RegExp(`(?<![\\w$.])${esc(from)}(?![\\w$])`, 'g'), () => (n++, to))
    if (n) {
      counts[posix(relative(root, f))] = n
      if (write) writeFileSync(f, next)
    }
  }
  return counts
}

/** a package script with flags added (once each) */
function withFlags(/** @type {string | undefined} */ script, /** @type {string} */ command, /** @type {string[]} */ flags) {
  let s = script && script.includes(`qatjs ${command}`) ? script : `qatjs ${command}`
  for (const f of flags) if (!s.includes(f.split(/[ =]/)[0] + ' ' + f.split(' ')[1]) && !s.includes(f)) s += ' ' + f
  return s
}

/**
 * `qatjs migrate <dir> --config <file>`.
 * @param {string} dir
 * @param {{ config: string, dry?: boolean }} o `config`: a path (relative to dir) or `react-scripts`
 */
export async function migrateConfig(dir, { config, dry = false }) {
  const root = resolve(dir)
  /** @type {'webpack' | 'vite' | 'react-scripts'} */
  let tool
  let file = null
  /** @type {string[]} */
  let notes = []
  let mapped
  /** @type {string[]} */
  let unread = []
  if (config === 'react-scripts' || config === 'cra') {
    tool = 'react-scripts'
    mapped = craConfig(root)
  } else {
    file = resolve(root, config)
    if (!existsSync(file)) throw new Error(`qatjs migrate --config: ${config} not found in ${root}`)
    tool = /vite\.config\./.test(basename(file)) ? 'vite' : 'webpack'
    const read = await readConfig(readFileSync(file, 'utf8'), file)
    notes = read.notes
    unread = read.unread
    mapped = mapConfig(root, tool, read.config)
  }
  const { rows, out } = mapped
  // what a spread brought from where Qat does not read: said, so the config is not removed as "all mapped"
  for (const u of unread) rows.push({ section: u.length > 60 ? u.slice(0, 57) + '…' : u, becomes: 'manual', status: 'manual', note: 'a spread of something not read (another file, a call): the sections it brings are not in this report — run --config on that file too, or map them by hand' })
  /** @type {string[]} */
  const written = []
  // index.html
  const html = indexHTML(root, out.html)
  if (html && !html.unresolved) {
    if (!dry) writeFileSync(join(root, 'index.html'), html.page)
    written.push('index.html')
    // a template in public/ is now index.html: left there, compress would copy it over the built page
    if (out.html.template?.startsWith('public/') && existsSync(join(root, out.html.template))) {
      if (!dry) rmSync(join(root, out.html.template))
      written.push(`${out.html.template} (removed: it is index.html now)`)
    }
  } else if (html?.unresolved) rows.push({ section: 'index.html template', becomes: 'manual', status: 'manual', note: 'the template has EJS (<% %>) Qat does not run: write index.html by hand' })
  // package.json: imports, qat (base, plugins), scripts
  const pkgFile = join(root, 'package.json')
  const pkg = existsSync(pkgFile) ? JSON.parse(readFileSync(pkgFile, 'utf8')) : {}
  const before = JSON.stringify(pkg)
  if (Object.keys(out.imports).length) pkg.imports = { ...(pkg.imports ?? {}), ...out.imports }
  if (Object.keys(out.qat).length || out.plugins.length) pkg.qat = { ...(pkg.qat ?? {}), ...out.qat, ...(out.plugins.length ? { plugins: [...(pkg.qat?.plugins ?? []), ...out.plugins] } : {}) }
  pkg.scripts ??= {}
  const devKey = ['dev', 'start', 'serve'].find((k) => pkg.scripts[k] && /webpack|vite(?!st)|react-scripts start|qatjs dev/.test(pkg.scripts[k])) ?? 'dev'
  const buildKey = ['build', 'compress'].find((k) => pkg.scripts[k] && /webpack|vite(?!st)|react-scripts build|qatjs compress/.test(pkg.scripts[k])) ?? 'build'
  if (out.dev.length || pkg.scripts[devKey]) pkg.scripts[devKey] = withFlags(pkg.scripts[devKey], 'dev', out.dev)
  if (out.compress.length || pkg.scripts[buildKey]) pkg.scripts[buildKey] = withFlags(pkg.scripts[buildKey], 'compress', out.compress)
  if (JSON.stringify(pkg) !== before) {
    if (!dry) writeFileSync(pkgFile, JSON.stringify(pkg, null, 2) + '\n')
    written.push('package.json')
  }
  // .env (new names appended; a name already there is kept)
  if (Object.keys(out.env).length) {
    const envFile = join(root, '.env')
    const text = existsSync(envFile) ? readFileSync(envFile, 'utf8') : ''
    const add = Object.entries(out.env).filter(([k]) => !new RegExp(`^\\s*${k}\\s*=`, 'm').test(text))
    if (add.length) {
      if (!dry) writeFileSync(envFile, text + (text && !text.endsWith('\n') ? '\n' : '') + `# from ${file ? basename(file) : tool} (qatjs migrate --config)\n` + add.map(([k, v]) => `${k}=${/[\s#"']/.test(v) ? JSON.stringify(v) : v}`).join('\n') + '\n')
      written.push('.env')
    }
  }
  // CRA's REACT_APP_* names in the .env files themselves
  if (tool === 'react-scripts')
    for (const f of readdirSync(root).filter((f) => /^\.env(\.[\w.-]+)?$/.test(f))) {
      const t = readFileSync(join(root, f), 'utf8')
      const n = t.replace(/^(\s*)REACT_APP_(\w+\s*=)/gm, '$1PUBLIC_$2')
      if (n !== t) (!dry && writeFileSync(join(root, f), n), written.push(f))
    }
  // qat.federate.js
  if (out.federation) {
    if (existsSync(join(root, 'qat.federate.js'))) rows.push({ section: 'qat.federate.js', becomes: 'manual', status: 'manual', note: 'qat.federate.js exists: merge by hand' })
    else {
      if (!dry) writeFileSync(join(root, 'qat.federate.js'), `// Module Federation, from ${file ? basename(file) : tool} (qatjs migrate --config): docs/federation.md\nexport default ${JSON.stringify(out.federation, null, 2)}\n`)
      written.push('qat.federate.js')
    }
  }
  // the sources: alias specifiers and define reads
  const rewritten = rewriteSources(root, out.aliasRewrites, out.envRewrites, !dry)
  const manual = rows.filter((r) => r.status === 'manual')
  const mappedCount = rows.length - manual.length
  // the old config goes only when every section mapped
  const removed = !!file && !manual.length
  if (removed && !dry) rmSync(/** @type {string} */ (file))
  return stamp('migrate-config', {
    tool,
    config: file ? posix(relative(root, file)) : 'react-scripts (built in)',
    sections: rows,
    mapped: mappedCount,
    total: rows.length,
    coverage: rows.length ? mappedCount / rows.length : 1,
    manual: manual.length,
    removed,
    kept: !!file && !removed,
    written,
    rewritten,
    notes,
    dry,
  })
}

/** the report as text */
export function formatConfigReport(/** @type {Awaited<ReturnType<typeof migrateConfig>>} */ r) {
  const w = Math.max(...r.sections.map((s) => s.section.length), 8)
  const mark = /** @type {Record<string, string>} */ ({ mapped: 'mapped    ', convention: 'convention', manual: 'MANUAL    ' })
  const lines = [`${r.config} (${r.tool}):`]
  for (const s of r.sections) lines.push(`  ${s.section.padEnd(w)}  ${mark[s.status]}  ${s.becomes}${s.note ? ` — ${s.note}` : ''}`)
  lines.push(`${r.mapped} of ${r.total} sections mapped (${Math.round(r.coverage * 100)}%), ${r.manual} manual`)
  if (r.written.length) lines.push(`written${r.dry ? ' (dry run: nothing written)' : ''}: ${r.written.join(', ')}`)
  const rw = Object.entries(r.rewritten)
  if (rw.length) lines.push(`rewritten in the sources: ${rw.reduce((n, [, c]) => n + c, 0)} reads/imports in ${rw.length} files`)
  for (const n of r.notes) lines.push('note: ' + n)
  lines.push(r.removed ? `${r.config} removed: everything mapped${r.dry ? ' (dry run: kept)' : ''}` : r.kept ? `${r.config} kept: ${r.manual} section${r.manual === 1 ? '' : 's'} to do by hand` : "react-scripts' config is inside the package: qatjs migrate --write-package removes it")
  return lines.join('\n')
}
