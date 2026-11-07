// `qatjs compress --base <path>` (7b §9), or `package.json#qat.base`: the URL path the app is served
// from, so a build runs from a subdirectory. Every URL compress writes goes through here:
//
//   '/'        the default: root-absolute URLs, as before (`/assets/main-x.js`)
//   '/shop/'   base-prefixed (`/shop/assets/main-x.js`); the route table is prefixed at compile
//              time (compileRoutes' `base`), so the router itself carries no base code
//   './'       relative (`./assets/main-x.js`): the page works wherever its directory is served;
//              the route prefix is read in the browser from the routes chunk's own URL
//
// What changes: index.html's scripts, modulepreloads, stylesheets and import map, its root-absolute
// links to files of public/, CSS `url(/…)` naming a file of public/, the federation boot's shared
// imports, SRI (and the import map's integrity keys), the server build (route modules, static
// assets, prerendered pages) and, with --pwa, the worker's registration, scope and manifest.
// Chunks import each other relatively (dynamic imports included), so they do not change.
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

export const RELATIVE = './'

/**
 * The build's base: `--base`, else `package.json#qat.base`, else '/'. A base is a path: '/shop'
 * and '/shop/' are the same; '', '.' and './' are relative.
 * @param {string} root
 * @param {string | undefined} [given]
 */
export function baseOf(root, given) {
  let b = given
  if (b === undefined && existsSync(join(root, 'package.json'))) b = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).qat?.base
  if (b === undefined || b === null) return '/'
  if (typeof b !== 'string') throw new Error(`qatjs compress: package.json#qat.base must be a string (a path: "/shop/", or "./")`)
  b = b.trim()
  if (b === '' || b === '.' || b === './') return RELATIVE
  if (/^[a-z][\w+.-]*:|^\/\//i.test(b)) throw new Error(`qatjs compress: base ${b}: a base is a path on the page's own origin ("/shop/", or "./" for relative URLs), not a URL`)
  if (!b.startsWith('/')) throw new Error(`qatjs compress: base ${b}: start it with / ("/${b.replace(/^\.?\/*/, '')}"), or use "./" for relative URLs`)
  if (/[\s"'<>`?#\\]|(^|\/)\.\.?(\/|$)/.test(b)) throw new Error(`qatjs compress: base ${b}: only path segments (no quotes, spaces, ?, #, \\, . or ..)`)
  return (b + '/').replace(/\/{2,}/g, '/')
}

/** the URL of a file of dist/ (`assets/main-x.js`) as index.html references it */
export const urlOf = (/** @type {string} */ base, /** @type {string} */ file) => base + file.replace(/^\//, '')

/** the file of dist/ a URL of index.html names under the base (`assets/main-x.js`), or null */
export function fileOf(/** @type {string} */ base, /** @type {string} */ url) {
  if (!url.startsWith(base) || (base === '/' && url.startsWith('//'))) return null
  return url.slice(base.length).split(/[?#]/)[0] || null
}

/**
 * What compileRoutes prefixes the route table with: '' at the root, '/shop' under /shop/, and for a
 * relative base an expression the browser evaluates — the directory above the routes chunk
 * (`dist/assets/`), which is the base.
 * @returns {string | { code: string } | undefined}
 */
export function routeBase(/** @type {string} */ base) {
  if (base === '/') return undefined
  if (base === RELATIVE) return { code: `new URL('..', import.meta.url).pathname.slice(0, -1)` }
  return base.slice(0, -1)
}

/** a root-absolute URL naming a file of public/ (copied to dist/ as it is): `/icon.svg` */
const publicFile = (/** @type {string} */ publicDir, /** @type {string} */ url) => /^\/(?!\/)/.test(url) && existsSync(join(publicDir, decodeURIComponent(url.split(/[?#]/)[0])))

/**
 * index.html (or any page at dist/'s top): `src`/`href` values naming a file of public/ by its
 * root-absolute URL get the base. Other root-absolute URLs (an API, another app on the origin, a
 * stylesheet the server provides) are left as written.
 */
export function publicURLs(/** @type {string} */ html, /** @type {string} */ base, /** @type {string} */ publicDir) {
  if (base === '/' || !existsSync(publicDir)) return html
  return html.replace(/(\s(?:src|href)=)(["'])(\/[^"']*)\2/gi, (m, attr, q, url) => (publicFile(publicDir, url) ? `${attr}${q}${urlOf(base, url)}${q}` : m))
}

/**
 * CSS `url(/…)` naming a file of public/ gets the base. A relative base resolves from the
 * stylesheet's own directory (`at`: '' for index.html's inline style, 'assets/' for a file).
 */
export function cssURLs(/** @type {string} */ css, /** @type {string} */ base, /** @type {string} */ publicDir, at = 'assets/') {
  if (base === '/' || !existsSync(publicDir)) return css
  const to = base === RELATIVE ? (at ? '../'.repeat(at.split('/').filter(Boolean).length) : './') : base
  return css.replace(/url\(\s*(["']?)(\/(?!\/)[^"')\s]*)\1\s*\)/g, (m, q, url) => (publicFile(publicDir, url) ? `url(${q}${to}${url.slice(1)}${q})` : m))
}

/**
 * `qatjs preview`: the base a build was made with, read from its index.html (the entry script's
 * URL, `<base>assets/…`). A relative build is served at the root.
 */
export function baseOfBuild(/** @type {string} */ html) {
  const src = /<script\b[^>]*\btype=["']?module["']?[^>]*\bsrc=["']([^"']*?)assets\/[^"']+["']/i.exec(html)?.[1]
    // (a page with runtime env imports its entry from an inline loader instead)
    ?? /\bimport\(["']([^"']*?)assets\/[^"']+["']\)/.exec(html)?.[1]
  return src && src.startsWith('/') ? src : '/'
}
