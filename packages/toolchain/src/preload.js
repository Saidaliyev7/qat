// `qatjs dev`: <link rel="modulepreload"> for the first page's module set (D119). Without it the
// browser discovers the graph one level at a time: the entry, then what it imports, then the
// route's page once the router runs, then its components… — a waterfall as deep as the component
// tree. The set comes from the route table (which page and layouts render at this URL) and each
// module's static imports. The hints only make the browser ask sooner; a wrong or missing one costs
// a request, never correctness. No bundling: every module is still its own request.
import { existsSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { urlPathOf } from './paths.js'

/** static `import … from '…'`, `import '…'`, `export … from '…'` (not `import type`) */
const STATIC = /(?:^|[\n;}])\s*(?:import(?!\s+type\b)\s*(?:[\w$*{}\s,]+?\s*from\s*)?|export\s*(?:\*|\{[^}]*\})\s*from\s*)(['"])([^'"\n]+)\1/g
/** most hints a page gets (beyond this the graph is not one page's) */
const MAX = 600

/**
 * The route table's entry for `path`: its page and layouts (specifiers resolved to files).
 * @param {{ path: string, file: string, layouts?: string[] }[]} routes
 * @param {string} routesFile
 * @param {string} path
 */
export function matchRoute(routes, routesFile, path) {
  const pattern = (/** @type {string} */ p) =>
    p === '*' ? /^/ : new RegExp('^' + p.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\/\\\*\\\*$|\/\*\*$/, '(?:/.*)?').replace(/:\w+/g, '[^/]+') + '/?$')
  const hit = routes.filter((r) => r.path !== '*').find((r) => pattern(r.path).test(path)) ?? routes.find((r) => r.path === '*')
  if (!hit) return []
  const at = (/** @type {string} */ spec) => resolve(dirname(routesFile), spec)
  return [...(hit.layouts ?? []).map(at), at(hit.file)]
}

/**
 * URLs of the static import closure of `files`, as the browser will request them.
 * @param {string} root
 * @param {string[]} files absolute module files to start from
 * @param {{ imports: Record<string, string> }} map the dev import map
 * @param {(url: string) => string | null} moduleFile a /@modules/ URL → its file
 * @param {(file: string) => string | null} [code] a module's code when already transformed (else its source)
 */
export function moduleSet(root, files, map, moduleFile, code = () => null) {
  /** @type {Set<string>} */
  const urls = new Set()
  /** @type {[string, string][]} */
  const queue = files.filter((f) => existsSync(f)).map((f) => [f, urlPathOf(root, f)])
  while (queue.length && urls.size < MAX) {
    const [file, url] = /** @type {[string, string]} */ (queue.shift())
    if (urls.has(url)) continue
    urls.add(url)
    let text
    try {
      text = code(file) ?? readFileSync(file, 'utf8')
    } catch {
      continue
    }
    const specs = [...text.matchAll(STATIC)].map((m) => m[2])
    // a component's compiled output imports the runtime, which its source does not mention
    if (/\.(qx|tsx|jsx)$/.test(file) && !code(file)) specs.push('@qatjs/core')
    for (const spec of specs) {
      if (/\.(css|scss|sass|svg|png|jpe?g|gif|webp|avif|woff2?|ttf|json|txt)$/.test(spec) || spec.startsWith('/@qatjs/')) continue
      if (spec.startsWith('.') || spec.startsWith('/')) {
        const target = spec.startsWith('/') && !spec.startsWith('/@modules/') ? join(root, spec) : spec.startsWith('/@modules/') ? moduleFile(spec) : resolve(dirname(file), spec)
        if (!target || !existsSync(target) || !statSync(target).isFile()) continue
        const u = spec.startsWith('/@modules/') ? spec : url.startsWith('/@modules/') ? new URL(spec, 'http://x' + url).pathname : urlPathOf(root, target)
        if (!urls.has(u)) queue.push([target, u])
        continue
      }
      const mapped = map.imports[spec]
      if (!mapped || !mapped.startsWith('/@modules/')) continue
      const f = moduleFile(mapped)
      if (f && !urls.has(mapped)) queue.push([f, mapped])
    }
  }
  return [...urls]
}

/** the hints, placed after the import map (a module fetch before it would make the map ignored) */
export function preloadHTML(/** @type {string} */ html, /** @type {string[]} */ urls) {
  if (!urls.length) return html
  const links = urls.map((u) => `<link rel="modulepreload" href="${u.replace(/"/g, '&quot;')}">`).join('\n')
  return html.replace(/(<script type="importmap">[\s\S]*?<\/script>)/, (m) => m + '\n' + links)
}
