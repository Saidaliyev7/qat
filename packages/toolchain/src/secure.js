// `qatjs compress`, security outputs (additions §6.1, D132):
// - `integrity` (SRI, sha384) on every script and stylesheet/preload link index.html references,
//   and an import map `integrity` section for the chunks loaded later (lazy routes);
// - dist/csp.json: a strict Content-Security-Policy for the build — 'self' plus the hashes of
//   each inline script (bootstraps, the import map) and inline style (the entry route's critical
//   CSS), and the same policy with a nonce placeholder for servers that set one per response;
// - dist/audit.json: every package in the bundle, its version and license, and the chunks it is in.
import { createHash } from 'node:crypto'
import { existsSync, lstatSync, readFileSync, readdirSync, realpathSync, statSync } from 'node:fs'
import { dirname, join, relative, sep } from 'node:path'
import { stamp } from '@qatjs/schemas'
import { fileOf, urlOf } from './base.js'

export const NONCE = '__QAT_CSP_NONCE__'
const digest = (/** @type {string} */ alg, /** @type {string | Buffer} */ data) => `${alg}-${createHash(alg).update(data).digest('base64')}`

/**
 * SRI on the page's own references, and an integrity map for the other chunks (lazily imported).
 * @param {string} html
 * @param {string} outDir
 * @param {{ importMap?: boolean, base?: string, imports?: Record<string, string> | null, known?: { get(k: string): any, set(k: string, v: any): any }, skip?: Set<string> }} [options]
 *   `importMap` false for a federated shell (its import map is built at boot); `base`: the
 *   build's (base.js), which the URLs start with; `imports`, the chunks' stable URLs → their
 *   content-addressed files (they go into the same import map); `known`, hashes of
 *   content-addressed files already computed (by name); `skip`, files (paths in dist) left out of
 *   the map: the chunks of the earlier builds versions.json keeps, and their variants
 */
export function addIntegrity(html, outDir, { importMap = true, base = '/', imports = null, known, skip } = {}) {
  /** sha384 of a file, remembered by name when the name carries the content's hash */
  const sri384 = (/** @type {string} */ path) => {
    // (by name and size: the name's hash leaves the source map's comment out, so a chunk built
    // with --sourcemap and then without has one name and two contents — remembered by name alone,
    // the page asked for the other build's bytes and the browser refused the script, D346)
    const named = known && /-[\w-]{8}\.js$/.test(path) ? `sri:${path.slice(path.lastIndexOf('/') + 1)}:${statSync(path).size}` : null
    const hit = named && known?.get(named)
    if (hit) return hit
    const v = digest('sha384', readFileSync(path))
    if (named) known?.set(named, v)
    return v
  }
  /** @type {Set<string>} */
  const referenced = new Set()
  const sri = (/** @type {string} */ url) => {
    const rel = fileOf(base, url)
    const file = rel && join(outDir, rel)
    if (!file || !existsSync(file)) return null
    referenced.add(url)
    return sri384(file)
  }
  html = html.replace(/<(script|link)\b([^>]*?)\s(src|href)="([^"]+)"([^>]*)>/g, (m, tag, a, attr, url, b) => {
    if (/\bintegrity=/.test(m) || (tag === 'link' && !/\brel="(stylesheet|modulepreload)"/.test(m))) return m
    const h = sri(url)
    // (a void element written `<link … />` keeps its slash last)
    const [, rest, slash] = /^([\s\S]*?)(\s*\/)?$/.exec(b) ?? [b, b, '']
    return h ? `<${tag}${a} ${attr}="${url}"${rest} integrity="${h}"${slash ?? ''}>` : m
  })
  if (!importMap) return html
  /** @type {Record<string, string>} */
  const integrity = {}
  const assets = join(outDir, 'assets')
  const walk = (/** @type {string} */ d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name)
      if (e.isDirectory()) walk(p)
      else if (e.name.endsWith('.js')) {
        const rel = relative(outDir, p).split(sep).join('/')
        // (not an earlier build's chunk, kept for its sessions: it is not this page's)
        if (skip?.has(rel)) continue
        const url = urlOf(base, rel)
        if (!referenced.has(url)) integrity[url] = sri384(p)
      }
    }
  }
  if (existsSync(assets)) walk(assets)
  if (!Object.keys(integrity).length && !imports) return html
  // (before any module script: an import map after one would be ignored; after <meta charset>,
  // which must come within the first 1024 bytes)
  const map = `<script type="importmap">${JSON.stringify(imports ? { imports, integrity } : { integrity })}</script>`
  const charset = /<head[^>]*>\s*<meta\s+charset=["']?[\w-]+["']?\s*\/?>/i
  if (charset.test(html)) return html.replace(charset, (h) => h + map)
  return /<head[^>]*>/i.test(html) ? html.replace(/<head[^>]*>/i, (h) => h + map) : map + html
}

/**
 * Every script of the build (dist/assets, its earlier builds' left out), URL → sha384: what a
 * federation shell's boot puts in the import map it makes, so the shell's own files and shared
 * packages are checked as a page's own references are (14 D, H2).
 * @param {string} outDir @param {string} base @param {Set<string>} [skip] paths in dist left out
 */
export function integrityOf(outDir, base, skip) {
  /** @type {Record<string, string>} */
  const out = {}
  const walk = (/** @type {string} */ d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name)
      if (e.isDirectory()) walk(p)
      else if (e.name.endsWith('.js')) {
        const rel = relative(outDir, p).split(sep).join('/')
        if (!skip?.has(rel)) out[urlOf(base, rel)] = digest('sha384', readFileSync(p))
      }
    }
  }
  if (existsSync(join(outDir, 'assets'))) walk(join(outDir, 'assets'))
  return out
}

/** the inline scripts and styles of a page that a CSP must allow: their contents, as they are */
function inline(/** @type {string} */ html) {
  const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)].filter(([, attrs]) => !/\bsrc=/.test(attrs) && !/type=["']application\/json["']/.test(attrs)).map(([, attrs, body]) => ({ type: /importmap/.test(attrs) ? 'import map' : 'script', body }))
  const styles = [...html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)].map(([, body]) => ({ type: 'style', body }))
  return [...scripts, ...styles]
}

/** each inline script and style gets the nonce placeholder (a server that sets nonces replaces it per response) */
export const addNonce = (/** @type {string} */ html) => html.replace(/<(script|style)\b(?![^>]*\bsrc=)(?![^>]*application\/json)([^>]*)>/gi, (m, tag, a) => (/\bnonce=/.test(a) ? m : `<${tag}${a} nonce="${NONCE}">`))

/**
 * dist/csp.json for the page: a hash-based policy (one artifact, every deployment: the hashes do
 * not change when #qat-env is filled — it is JSON, not script) and a nonce-based variant.
 * @param {string} html the final index.html
 * @param {{ remotes?: string[], workers?: boolean }} [options] federation remotes' origins (their modules and styles); `workers`: the build has workers (`worker-src 'self'`)
 */
export function cspOf(html, { remotes = [], workers = false } = {}) {
  const items = inline(html).map((i) => ({ type: i.type, sha256: digest('sha256', i.body) }))
  const origins = [...new Set(remotes.map((u) => new URL(u).origin))]
  const scripts = items.filter((i) => i.type !== 'style').map((i) => `'${i.sha256}'`)
  const styles = items.filter((i) => i.type === 'style').map((i) => `'${i.sha256}'`)
  /** @type {(s: string[], st: string[]) => Record<string, string[]>} */
  const directives = (s, st) => ({
    'default-src': ["'self'"],
    'script-src': ["'self'", ...origins, ...s],
    'style-src': ["'self'", ...origins, ...st],
    'img-src': ["'self'", 'data:'],
    'font-src': ["'self'"],
    'connect-src': ["'self'", ...origins],
    ...(workers ? { 'worker-src': ["'self'"] } : {}),
    'object-src': ["'none'"],
    'base-uri': ["'self'"],
    'form-action': ["'self'"],
    'frame-ancestors': ["'none'"],
  })
  const policy = (/** @type {Record<string, string[]>} */ d) =>
    Object.entries(d)
      .map(([k, v]) => `${k} ${v.join(' ')}`)
      .join('; ')
  const hashed = directives(scripts, styles)
  const nonced = directives([`'nonce-${NONCE}'`], [`'nonce-${NONCE}'`])
  return stamp('csp', {
    policy: policy(hashed),
    directives: hashed,
    inline: items,
    nonce: { placeholder: NONCE, policy: policy(nonced), how: `replace ${NONCE} in index.html and in this policy with a fresh random value for each response` },
    note: 'Add the origins of your API to connect-src, and of images and fonts you load from elsewhere to img-src / font-src.',
  })
}

/**
 * dist/audit.json: the packages in the bundle (from the chunks' module ids), with version and license.
 * @param {{ fileName: string, moduleIds: string[] }[]} chunks
 * @param {string} root
 */
export function auditOf(chunks, root) {
  /** @type {Map<string, { name: string, version: string, license: string | null, chunks: Set<string>, modules: number }>} */
  const found = new Map()
  const realRoot = realpathSync(root)
  // a module's real folder: its folder's real path, once per folder (a module that is itself a link
  // is resolved on its own; lstat is far cheaper than realpath, which a thousand modules feel)
  /** @type {Map<string, string>} */ const realDirs = new Map()
  const realDir = (/** @type {string} */ file) => {
    if (lstatSync(file).isSymbolicLink()) return dirname(realpathSync(file))
    const d = dirname(file)
    let r = realDirs.get(d)
    if (r === undefined) realDirs.set(d, (r = realpathSync(d)))
    return r
  }
  /** @type {Map<string, any>} folder → the package.json above it (read once per folder) */
  const above = new Map()
  const packageAbove = (/** @type {string} */ dir) => {
    if (above.has(dir)) return above.get(dir)
    let d = dir
    while (d !== dirname(d) && !existsSync(join(d, 'package.json'))) d = dirname(d)
    const v = d === root || d === realRoot || !existsSync(join(d, 'package.json')) ? null : JSON.parse(readFileSync(join(d, 'package.json'), 'utf8'))
    above.set(dir, v)
    return v
  }
  for (const c of chunks)
    for (const id of c.moduleIds) {
      const file = id.split('?')[0].replace(/^\0/, '')
      // (a missing file throws)
      let dir
      try {
        dir = realDir(file)
      } catch {
        continue
      }
      // the nearest package.json above the module (node_modules or a workspace package)
      const pkg = packageAbove(dir)
      if (!pkg?.name) continue
      const key = pkg.name + '@' + pkg.version
      const row = found.get(key) ?? { name: pkg.name, version: pkg.version, license: typeof pkg.license === 'string' ? pkg.license : (pkg.license?.type ?? null), chunks: new Set(), modules: 0 }
      row.chunks.add(c.fileName)
      row.modules++
      found.set(key, row)
    }
  return stamp('audit', {
    packages: [...found.values()].sort((a, b) => a.name.localeCompare(b.name)).map((r) => ({ ...r, chunks: [...r.chunks].sort() })),
  })
}
