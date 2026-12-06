// node_modules for the browser in `qatjs dev` (main spec §9): an import map over the project's
// dependency graph. ESM packages are served as they are; CommonJS packages are pre-converted once
// (esbuild, with splitting so shared code is not duplicated) and cached in node_modules/.qat/deps.
import { existsSync, mkdirSync, readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, posix, relative } from 'node:path'
import { createHash } from 'node:crypto'
import { fileOfURL } from './paths.js'

/** the directory of package `name` as resolved from `from` (walks up node_modules) */
export function packageDir(/** @type {any} */ name, /** @type {any} */ from) {
  for (let dir = from; ; dir = dirname(dir)) {
    const p = join(dir, 'node_modules', name, 'package.json')
    if (existsSync(p)) return realpathSync(dirname(p))
    if (dirname(dir) === dir) return null
  }
}

const read = (/** @type {any} */ f) => JSON.parse(readFileSync(f, 'utf8'))

/** the file an `exports` target resolves to for the browser (browser > import > module > default) */
function target(/** @type {any} */ t) {
  if (typeof t === 'string') return t
  if (Array.isArray(t)) return target(t[0])
  if (t && typeof t === 'object') for (const c of ['browser', 'import', 'module', 'default']) if (c in t) return target(t[c])
  return null
}

/** subpath → file of a package (from `exports`, else `module`/`main`) */
export function entriesOf(/** @type {any} */ pkg) {
  /** @type {Record<string, any>} */
  const out = {}
  const ex = pkg.exports
  if (typeof ex === 'string' || Array.isArray(ex) || (ex && Object.keys(ex)[0]?.[0] !== '.')) out['.'] = target(ex)
  // (patterns and old folder mappings, `./sub/`, are not single files)
  else if (ex) for (const [k, v] of Object.entries(ex)) if (!k.includes('*') && !k.endsWith('/')) out[k] = target(v)
  // (`browser` may be a map of file replacements rather than a file: only a string is an entry)
  const str = (/** @type {any} */ v) => (typeof v === 'string' ? v : undefined)
  if (!out['.']) out['.'] = str(pkg.module) || str(pkg.browser) || str(pkg.main) || 'index.js'
  return Object.fromEntries(Object.entries(out).filter(([, v]) => typeof v === 'string' && v && !v.endsWith('.d.ts')))
}

/** `f` within `dir` as Node resolves a legacy entry: the file, else f.js, f/index.js */
function fileOf(/** @type {string} */ dir, /** @type {string} */ f) {
  const is = (/** @type {string} */ p) => existsSync(join(dir, p)) && statSync(join(dir, p)).isFile()
  if (is(f)) return f
  for (const c of [f + '.js', f.replace(/\/?$/, '/index.js'), f + '.json']) if (is(c)) return c.startsWith('./') || !f.startsWith('./') ? c : './' + c
  return f
}

/** does an ESM entry import a relative path without an extension (`from './internal/Subject'`)? */
function bareRelative(/** @type {string} */ dir, /** @type {string} */ file) {
  const src = existsSync(join(dir, file)) ? readFileSync(join(dir, file), 'utf8') : ''
  return /\bfrom\s*['"]\.\.?\/[^'"]*['"]/.test(src) && [...src.matchAll(/\bfrom\s*['"](\.\.?\/[^'"]*)['"]/g)].some((m) => !/\.(m?js|json|css)$/.test(m[1]))
}

/** is a package (entry file) CommonJS? */
function isCJS(/** @type {string} */ dir, /** @type {any} */ pkg, /** @type {string} */ file) {
  if (file.endsWith('.mjs')) return false
  if (file.endsWith('.cjs')) return true
  if (pkg.type === 'module') return false
  if (pkg.module && pkg.module === file) return false
  if (typeof pkg.exports === 'object' && JSON.stringify(pkg.exports).includes('"import"')) return false
  const src = existsSync(join(dir, file)) ? readFileSync(join(dir, file), 'utf8') : ''
  return /\b(module\.exports|exports\.\w+|require\s*\()/.test(src) && !/^\s*(import|export)\s/m.test(src)
}

/**
 * The project's packages: name → { dir, version, entries, cjs }. Walks `dependencies` (and the
 * dependencies and peers of each) from the project's package.json, and @qatjs/devtools when it is a
 * devDependency.
 */
export function scanPackages(/** @type {string} */ root) {
  const pkgs = new Map()
  const visit = (/** @type {any} */ name, /** @type {any} */ from) => {
    if (pkgs.has(name) || name.startsWith('@types/')) return // (types only: nothing for the browser)
    // (a @qatjs/* package: the app's copy, whoever depends on it — one copy, the one a build takes, D373)
    const dir = (name.startsWith('@qatjs/') && packageDir(name, root)) || packageDir(name, from)
    if (!dir) return
    const pkg = read(join(dir, 'package.json'))
    // an entry as Node finds it: `lib` is lib.js or lib/index.js (old `main` fields say so)
    const entries = Object.fromEntries(Object.entries(entriesOf(pkg)).map(([k, f]) => [k, fileOf(dir, f)]))
    // without `exports`, the subpaths compiled JSX and React's client import (react/jsx-runtime,
    // react-dom/client) are files at the package's root
    if (!pkg.exports) for (const sub of ['jsx-runtime', 'jsx-dev-runtime', 'client']) if (existsSync(join(dir, sub + '.js'))) entries['./' + sub] = './' + sub + '.js'
    const cjs = Object.values(entries).some((f) => isCJS(dir, pkg, f.replace(/^\.\//, '')))
    // (ESM a browser cannot load as it is: relative imports without an extension — rxjs's esm5 —
    // bundled once like CommonJS, its exports re-exported; Phase 10 B1)
    const loose = !cjs && Object.values(entries).some((f) => bareRelative(dir, f.replace(/^\.\//, '')))
    pkgs.set(name, { name, dir, version: pkg.version, entries, cjs: cjs || loose, esm: loose })
    for (const d of Object.keys({ ...pkg.dependencies, ...pkg.peerDependencies })) visit(d, dir)
  }
  const pkg = read(join(root, 'package.json'))
  for (const d of Object.keys(pkg.dependencies ?? {})) visit(d, root)
  // (@qatjs/devtools as a devDependency: `qatjs dev` serves it to the page, Phase 8 §6.3)
  if (pkg.devDependencies?.['@qatjs/devtools']) visit('@qatjs/devtools', root)
  return pkgs
}

/**
 * The import map: `name` and `name/sub` for every export of every package, plus a `name/` prefix
 * for deep imports. ESM files are served under /@modules/<name>/…, CommonJS ones from the cache.
 */
export async function importMap(/** @type {string} */ root, pkgs = scanPackages(root)) {
  /** @type {Record<string, any>} */
  const imports = {}
  const cjs = [...pkgs.values()].filter((p) => p.cjs)
  const cache = cjs.length ? await prebundle(root, cjs) : {}
  for (const p of pkgs.values()) {
    if (p.cjs) {
      for (const sub of Object.keys(p.entries)) imports[subpathSpec(p.name, sub)] = cache[subpathSpec(p.name, sub)]
      continue
    }
    for (const [sub, file] of Object.entries(p.entries)) imports[sub === '.' ? p.name : p.name + sub.slice(1)] = `/@modules/${p.name}/${file.replace(/^\.\//, '')}`
    imports[p.name + '/'] = `/@modules/${p.name}/`
  }
  Object.assign(imports, ownImports(root))
  return { imports }
}

/**
 * The app's own aliases, `package.json#imports` (main spec §9: the one place for them), as import
 * map entries: `"#x": "./src/x.js"` as it is, `"#x/*": "./src/x/*"` as the prefix `#x/`. (A
 * pattern with text after its `*` has no import-map form; Rolldown resolves every form in compress.)
 * @param {string} root
 * @returns {Record<string, string>}
 */
export function ownImports(root) {
  /** @type {Record<string, string>} */
  const out = {}
  let map
  try {
    map = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).imports
  } catch {}
  if (!map || typeof map !== 'object') return out
  for (const [key, value] of Object.entries(map)) {
    const t = target(value)
    if (!key.startsWith('#') || typeof t !== 'string' || !t.startsWith('./')) continue
    const url = '/' + t.slice(2)
    if (!key.includes('*')) out[key] = url
    else if (key.endsWith('/*') && url.endsWith('/*')) out[key.slice(0, -1)] = url.slice(0, -1)
  }
  return out
}

/** CommonJS packages → ESM, once per lockfile state: node_modules/.qat/deps/<name>.js (+ chunks) */
async function prebundle(/** @type {string} */ root, /** @type {any} */ cjs) {
  const out = join(root, 'node_modules', '.qat', 'deps')
  const lock = ['pnpm-lock.yaml', 'package-lock.json', 'yarn.lock'].map((f) => join(root, f)).find(existsSync)
  const stamp = createHash('sha1')
    // ('2': the wrappers' form — a cache made by an earlier toolchain is made again, D375)
    .update('2' + JSON.stringify(cjs.map((/** @type {any} */ p) => [p.name, p.version, p.entries, !!p.esm])) + (lock ? statSync(lock).mtimeMs : ''))
    .digest('hex')
  const metaFile = join(out, '_meta.json')
  if (existsSync(metaFile) && read(metaFile).stamp === stamp) return read(metaFile).map
  mkdirSync(out, { recursive: true })
  const { build } = await import('esbuild')
  const require = createRequire(join(root, 'package.json'))
  // a wrapper per entry gives the CommonJS module named exports (read by loading it in Node)
  /** @type {Record<string, any>} */
  const entryPoints = {}
  /** @type {Record<string, any>} */
  const map = {}
  /** @type {Record<string, any>} */
  const manifests = {}
  for (const p of cjs)
    for (const [sub, file] of Object.entries(p.entries)) {
      const spec = subpathSpec(p.name, sub)
      const abs = join(p.dir, file)
      const id = spec.replace(/[^\w]+/g, '_')
      const wrapper = join(out, '_' + id + '.entry.js')
      if (p.esm) {
        // (ESM, bundled only for its extensionless imports: its own exports, as they are)
        writeFileSync(wrapper, `export * from ${JSON.stringify(abs)}\n`)
        entryPoints[id] = wrapper
        map[spec] = `/@deps/${id}.js`
        continue
      }
      // (each entry as what it is, D375: a package with one CommonJS entry had all of them wrapped
      // as CommonJS — its ESM entries then had no default to take the names from, and the page
      // failed at load: "Cannot destructure property 'Observable' of 'm'". An ESM entry keeps its
      // own exports, and its default when it has one)
      if (/\.m?js$/.test(file) && !isCJS(p.dir, (manifests[p.dir] ??= read(join(p.dir, 'package.json'))), file.replace(/^\.\//, ''))) {
        const hasDefault = /\bexport\s+default\b|\bas\s+default\b/.test(readFileSync(abs, 'utf8'))
        writeFileSync(wrapper, `export * from ${JSON.stringify(abs)}\n${hasDefault ? `export { default } from ${JSON.stringify(abs)}\n` : ''}`)
        entryPoints[id] = wrapper
        map[spec] = `/@deps/${id}.js`
        continue
      }
      /** @type {any} */ let names = []
      try {
        names = Object.keys(require(abs)).filter((n) => /^[A-Za-z_$][\w$]*$/.test(n) && n !== 'default')
      } catch {}
      // (a module compiled from ESM, `__esModule`, has its exports on the namespace and maybe no
      // default; one with neither — what Node's require() gave names for, read as a namespace — is its namespace)
      writeFileSync(wrapper, `import * as ns from ${JSON.stringify(abs)}\nconst m = ns.__esModule ? ns : (ns.default ?? ns)\nexport default ns.__esModule ? (ns.default ?? ns) : ns.default\nexport const { ${names.join(', ')} } = m\n`)
      entryPoints[id] = wrapper
      map[spec] = `/@deps/${id}.js`
    }
  const options = { bundle: true, splitting: true, format: /** @type {const} */ ('esm'), outdir: out, platform: /** @type {const} */ ('browser'), define: { 'process.env.NODE_ENV': '"development"' }, logLevel: /** @type {const} */ ('silent') }
  try {
    await build({ entryPoints, ...options })
  } catch {
    // a dependency the browser cannot use (Node built-ins: one that reaches the page only through
    // another package's `browser` swap) must not stop the rest: one by one, without it
    // another package's `browser` swap) must not stop the rest: find those (built alone, not
    // written), then build the others together — one batch, so they share one copy of each
    // dependency (two Reacts break hooks)
    /** @type {string[]} */ const skipped = []
    for (const [id, wrapper] of Object.entries(entryPoints))
      try {
        await build({ entryPoints: { [id]: wrapper }, ...options, write: false })
      } catch {
        skipped.push(id)
        delete entryPoints[id]
        for (const [spec, url] of Object.entries(map)) if (url === `/@deps/${id}.js`) delete map[spec]
      }
    if (Object.keys(entryPoints).length) await build({ entryPoints, ...options })
    // (said for what a page could ask for; an export that is a `.cjs` file by name — lib0's
    // `./dist/performance.cjs` — is Node's own way in, which no browser import names: left out
    // without a word, where it read as the app's fault, D375)
    const said = skipped.filter((id) => !/_cjs$/.test(id))
    if (said.length) console.warn(`qatjs dev: not served to the browser (they need Node): ${said.join(', ')}`)
  }
  writeFileSync(metaFile, JSON.stringify({ stamp, map }))
  return map
}

/** `react` + `./jsx-runtime` → `react/jsx-runtime` (an import-map key: `/` on every platform) */
export const subpathSpec = (/** @type {string} */ name, /** @type {string} */ sub) => posix.join(name, sub).replace(/\/\.$/, '')

/** the file behind /@modules/<name>/<path> */
export function moduleFile(/** @type {any} */ pkgs, /** @type {string} */ url) {
  const m = /^\/@modules\/((?:@[^/]+\/)?[^/]+)\/(.*)$/.exec(url)
  if (!m) return null
  const p = pkgs.get(m[1])
  // (null when the rest leaves the package's folder: `..%2F..%2F`)
  return p ? fileOfURL(p.dir, m[2]) : null
}

export const relativeTo = (/** @type {string} */ root, /** @type {any} */ f) => relative(root, f)
