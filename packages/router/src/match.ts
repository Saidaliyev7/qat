// SPDX-License-Identifier: MIT
/**
 * A route table as a list of patterns, and the route a path matches — the one implementation the
 * browser's router and the server's share (D331: each had its own copy, and each fix was made
 * twice: a malformed %-escape, a path's characters taken for a pattern).
 *
 *   '/users/:id'    a param: one segment, decoded
 *   '/admin/**'     the rest of the path, as `rest` (a layout whose children load on the first visit)
 *   '*'             what no other route matches
 *
 * Every other character of a path is itself: '/v1.0/x' does not match '/v1X0/x'.
 */
import type { Def, Table } from './index'

/** one route of a flattened table: its pattern, and the layouts around its page (outermost first) */
export interface Compiled {
  _path: string
  _re: RegExp
  _keys: string[]
  _chain: Def[]
}

/** a path as a URL spells it (its escapes in capitals, as the browser writes them); '*' is itself */
const spelled = (path: string) => {
  try {
    return path == '*' ? path : new URL('http://x' + path).pathname.replace(/%../g, (x) => x.toUpperCase())
  } catch {
    return path
  }
}

/** the routes of `table`, each with the chain of layouts above it; a layout's own children follow its prefix */
export function flatten(table: Table, prefix = '', chain: Def[] = [], out: Compiled[] = []): Compiled[] {
  for (const p in table) {
    const def = table[p]
    // ('/a//b/' → '/a/b'; the root stays '/')
    const path = p == '*' ? p : (prefix + p).replace(/\/+/g, '/').replace(/(.)\/$/, '$1')
    if (typeof def._k == 'object') {
      flatten(def._k, path, [...chain, def], out)
      continue
    }
    // the path as a pattern: its params' names, in order, and the expression that captures them
    const keys: string[] = []
    // (as the browser spells it: a path's letters outside ASCII are percent-encoded in
    // `location.pathname`, always — `/haqqımızda`, written so, was a route nobody could open, D355)
    // (what is not a word character, a slash, a param or the wildcard is literal — a `*` too, where
    // it is not the whole route or its `/**` end: `/a*b` was the expression a*b, and `/x/**/y` one
    // that does not compile, thrown as the table was made, D358)
    const source = spelled(path).replace(/:(\w+)|\/\*\*$|^\*$|[^\w/-]/g, (m, name) => (name ? (keys.push(name), '([^/]+)') : m[1] == '*' || path == '*' ? (keys.push('rest'), '(?:/(.*))?') : '\\' + m))
    out.push({ _path: path, _re: RegExp('^' + source + '/?$'), _keys: keys, _chain: [...chain, def] })
  }
  return out
}

/**
 * The route `pathname` matches and its params, or the `*` route (`star`) with none: when nothing
 * matches, and when a param is not a valid %-escape — such a URL names no route.
 */
export function matchPath(routes: Compiled[], star: Compiled | undefined, pathname: string): [Compiled | undefined, Record<string, string>] {
  // (an escape typed in small letters, `%c4%b1`, is the same character)
  pathname = pathname.replace(/%../g, (x) => x.toUpperCase())
  for (const route of routes) {
    const m = route != star && route._re.exec(pathname)
    if (!m) continue
    try {
      return [route, Object.fromEntries(route._keys.map((key, i) => [key, decodeURIComponent(m[i + 1] ?? '')]))]
    } catch {
      break
    }
  }
  return [star, {}]
}
