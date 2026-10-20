// node_modules for the browser in `qat dev` (main spec §9): an import map over the project's
// dependency graph. ESM packages are served as they are; CommonJS packages are pre-converted once
// (esbuild, with splitting so shared code is not duplicated) and cached in node_modules/.qat/deps.
import { existsSync, mkdirSync, readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, relative } from 'node:path'
import { createHash } from 'node:crypto'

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
  else if (ex) for (const [k, v] of Object.entries(ex)) if (!k.includes('*')) out[k] = target(v)
  if (!out['.']) out['.'] = pkg.module ?? pkg.browser ?? pkg.main ?? 'index.js'
  return Object.fromEntries(Object.entries(out).filter(([, v]) => v && !v.endsWith('.d.ts')))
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
 * dependencies and peers of each) from the project's package.json.
 */
export function scanPackages(/** @type {string} */ root) {
  const pkgs = new Map()
  const visit = (/** @type {any} */ name, /** @type {any} */ from) => {
    if (pkgs.has(name)) return
    const dir = packageDir(name, from)
    if (!dir) return
    const pkg = read(join(dir, 'package.json'))
    const entries = entriesOf(pkg)
    const cjs = Object.values(entries).some((f) => isCJS(dir, pkg, f.replace(/^\.\//, '')))
    pkgs.set(name, { name, dir, version: pkg.version, entries, cjs })
    for (const d of Object.keys({ ...pkg.dependencies, ...pkg.peerDependencies })) visit(d, dir)
  }
  const pkg = read(join(root, 'package.json'))
  for (const d of Object.keys(pkg.dependencies ?? {})) visit(d, root)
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
      for (const sub of Object.keys(p.entries)) imports[join(p.name, sub).replace(/\/\.$/, '')] = cache[join(p.name, sub).replace(/\/\.$/, '')]
      continue
    }
    for (const [sub, file] of Object.entries(p.entries)) imports[sub === '.' ? p.name : p.name + sub.slice(1)] = `/@modules/${p.name}/${file.replace(/^\.\//, '')}`
    imports[p.name + '/'] = `/@modules/${p.name}/`
  }
  return { imports }
}

/** CommonJS packages → ESM, once per lockfile state: node_modules/.qat/deps/<name>.js (+ chunks) */
async function prebundle(/** @type {string} */ root, /** @type {any} */ cjs) {
  const out = join(root, 'node_modules', '.qat', 'deps')
  const lock = ['pnpm-lock.yaml', 'package-lock.json', 'yarn.lock'].map((f) => join(root, f)).find(existsSync)
  const stamp = createHash('sha1')
    .update(JSON.stringify(cjs.map((/** @type {any} */ p) => [p.name, p.version, p.entries])) + (lock ? statSync(lock).mtimeMs : ''))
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
  for (const p of cjs)
    for (const [sub, file] of Object.entries(p.entries)) {
      const spec = join(p.name, sub).replace(/\/\.$/, '')
      const abs = join(p.dir, file)
      /** @type {any} */ let names = []
      try {
        names = Object.keys(require(abs)).filter((n) => /^[A-Za-z_$][\w$]*$/.test(n) && n !== 'default')
      } catch {}
      const id = spec.replace(/[^\w]+/g, '_')
      const wrapper = join(out, '_' + id + '.entry.js')
      writeFileSync(wrapper, `import m from ${JSON.stringify(abs)}\nexport default m\nexport const { ${names.join(', ')} } = m\n`)
      entryPoints[id] = wrapper
      map[spec] = `/@deps/${id}.js`
    }
  await build({ entryPoints, bundle: true, splitting: true, format: 'esm', outdir: out, platform: 'browser', define: { 'process.env.NODE_ENV': '"development"' }, logLevel: 'error' })
  writeFileSync(metaFile, JSON.stringify({ stamp, map }))
  return map
}

/** the file behind /@modules/<name>/<path> */
export function moduleFile(/** @type {any} */ pkgs, /** @type {string} */ url) {
  const m = /^\/@modules\/((?:@[^/]+\/)?[^/]+)\/(.*)$/.exec(url)
  if (!m) return null
  const p = pkgs.get(m[1])
  return p ? join(p.dir, m[2]) : null
}

export const relativeTo = (/** @type {string} */ root, /** @type {any} */ f) => relative(root, f)
