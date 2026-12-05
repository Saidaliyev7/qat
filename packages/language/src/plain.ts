// A TypeScript message, said plainly where Qat knows what it means. TypeScript's own text for a
// link to no route is the whole route table three times (each path, with a query, with a
// fragment): on an app of forty routes, a screen of it, and the one fact — this is not a route —
// nowhere in it. The code stays TypeScript's (`TS2322`): what reads `check --json` matches on it.

/** the edits between two strings (Levenshtein), for the nearest route */
function edits(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    const next = [i]
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
    row = next
  }
  return row[b.length]
}

/** how far `path` is from a route written as its type: `/users/${string}` (a parameter matches anything) */
function distance(path: string, route: string): number {
  const a = path.split('/')
  const b = route.split('/')
  let n = Math.abs(a.length - b.length) * 3
  for (let i = 0; i < Math.min(a.length, b.length); i++) n += b[i] === '${string}' ? 0 : edits(a[i], b[i])
  return n
}

/**
 * `message`, TypeScript's for diagnostic `code`, as `qatjs check` gives it.
 *
 * @example
 * plain(2322, `Type '"/userz/7"' is not assignable to type '"/" | \`/users/\${string}\` | … '.`)
 * // → '"/userz/7" is not a route of this app. The nearest is /users/:param. (routes.d.ts lists them; an external link starts with its scheme: https://…; a link to what is no route — a folder of public/, another app here — takes `data-no-router`)'
 */
export function plain(code: number, message: string): string {
  // A link's type is the app's routes, each also with a query and with a fragment, plus the
  // external URL, `${string}:${string}` (jsx.d.ts' QatHref). TypeScript cuts a long union short
  // ("... 20 more ..."), so the routes with a query are what is always there to know it by; with
  // a near match of its own it says TS2820 and "Did you mean".
  const m = (code === 2322 || code === 2820) && /^Type '"([^"]*)"' is not assignable to type '(.*)'\.(?: Did you mean '"([^"]*)"'\?)?$/s.exec(message)
  if (!m || !/\?\$\{string\}`|\$\{string\}:\$\{string\}/.test(m[2])) return message
  const [, path, type, meant] = m
  const routes = [...type.matchAll(/"([^"]*)"|`([^`]*)`/g)].map((r) => r[1] ?? r[2]).filter((r) => r.startsWith('/') && !/[?#]\$\{string\}$/.test(r) && r !== '//${string}')
  let near: string | undefined = meant
  let best = meant ? 0 : 4
  for (const r of routes) {
    const n = distance(path.replace(/[?#].*/, ''), r)
    if (n < best) (best = n), (near = r)
  }
  let i = 0
  const shown = near?.replace(/\$\{string\}/g, () => ':' + (++i > 1 ? 'param' + i : 'param'))
  return `"${path}" is not a route of this app.${shown ? ` The nearest is ${shown}.` : ''} (routes.d.ts lists them; an external link starts with its scheme: https://…; a link to what is no route — a folder of public/, another app here — takes \`data-no-router\`)`
}

/** is `type` (in TypeScript's message) what a link takes: the app's routes and the external URL */
const HREF = /\?\$\{string\}`|\$\{string\}:\$\{string\}/

/**
 * Is this diagnostic a link `qatjs check` lets through (D374)? A link's type is the app's routes,
 * so TypeScript also refuses what no route can be checked against:
 * - a string that is not a literal (`href={item.url}`, a list of links typed `string`);
 * - with `source` and `start` (where the diagnostic is): any address on a link the router leaves
 *   to the browser — an `<a>` with `data-no-router`, `download` or `target`.
 * A literal that matches no route, on a link the router takes, stays an error (`plain` says it).
 *
 * @example
 * letThrough(2322, "Type 'string' is not assignable to type '\"/\" | `/?${string}` | `${string}:${string}`'.") // → true
 */
export function letThrough(code: number, message: string, source?: string, start?: number): boolean {
  if (code !== 2322 && code !== 2820) return false
  const m = /^Type '(.*?)' is not assignable to type '(.*)'\./s.exec(message)
  if (!m || !HREF.test(m[2])) return false
  if (m[1] === 'string') return true
  if (source === undefined || start === undefined) return false
  // the tag the attribute is in: from the `<` before it to its `>`, past strings and `{…}`
  const open = source.lastIndexOf('<', start)
  if (open < 0) return false
  let depth = 0
  let quote = ''
  let end = open
  for (; end < source.length; end++) {
    const c = source[end]
    if (quote) quote = c === quote ? '' : quote
    else if (c === '"' || c === "'" || c === '`') quote = c
    else if (c === '{') depth++
    else if (c === '}') depth--
    else if (c === '>' && depth === 0) break
  }
  return /^<a\s/.test(source.slice(open, open + 3)) && /\s(data-no-router|download|target)(?=[\s=>/])/.test(source.slice(open, end + 1))
}
