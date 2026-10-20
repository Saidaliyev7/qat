// File paths and URLs. A file path uses the platform's separator (`\` on Windows); a URL path, an
// import specifier, an import-map key and a manifest key always use `/`. These helpers are where
// one becomes the other. Each takes the `node:path` flavour as its last argument (the platform's
// by default), so the Windows behaviour is tested on any machine with `path.win32`.
import * as nodePath from 'node:path'

/** a file path with `/` separators; on POSIX unchanged (a `\` there is part of a name) */
export const toURLPath = (/** @type {string} */ p, path = nodePath) => (path.sep === '\\' ? p.replaceAll('\\', '/') : p)

/** `to` relative to `from`, with `/` separators */
export const relativeURL = (/** @type {string} */ from, /** @type {string} */ to, path = nodePath) => toURLPath(path.relative(from, to), path)

/** a relative import specifier from directory `fromDir` to `to`: `./x.qx`, `../lib/x.js` */
export function specifier(/** @type {string} */ fromDir, /** @type {string} */ to, path = nodePath) {
  const rel = relativeURL(fromDir, to, path)
  return /^\.\.?(\/|$)/.test(rel) ? rel : './' + rel
}

/** the URL path of `file`, a file under `root` (`/src/app.qx`) */
export const urlPathOf = (/** @type {string} */ root, /** @type {string} */ file, path = nodePath) => toURLPath(file.slice(root.length), path)

/** is `file` `dir` itself or inside it? (Not a sibling that shares its prefix: /app and /app2.) */
export function inside(/** @type {string} */ dir, /** @type {string} */ file, path = nodePath) {
  const rel = path.relative(dir, file)
  return rel === '' || (!/^\.\.([\\/]|$)/.test(rel) && !path.isAbsolute(rel))
}

/**
 * The file a URL path names under `root`, or null when it points outside (`..`, or `%5C..` that
 * Windows reads as a separator). The URL path is already decoded.
 */
export function fileOfURL(/** @type {string} */ root, /** @type {string} */ urlPath, path = nodePath) {
  const file = path.normalize(path.join(root, urlPath))
  return inside(root, file, path) ? file : null
}

/**
 * A module id (a plugin's resolved id: `/` or `\` separators, either on Windows) as the URL path
 * the dev server serves it at, when it is a file under `root`; else null.
 */
export function servedPath(/** @type {string} */ root, /** @type {string} */ id, path = nodePath) {
  const r = toURLPath(root, path)
  const i = toURLPath(id, path)
  return i.startsWith(r + '/') ? i.slice(r.length) : null
}
