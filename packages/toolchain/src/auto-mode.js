// `mode: 'auto'` (10b B5, D290): `qatjs compress` chooses a route's render mode, at build, by what the
// render-mode checks of `qatjs check` say of it — never a mode they fail:
//   - behind a guard: 'client' (what the guard protects is the browser's to fetch);
//   - else 'server' when every check passes for the route, else 'client' (the codes that failed are
//     the decision's reason).
// Under the static adapter (package.json#qat.adapter, no server at run time) 'server' is 'static':
// the page is rendered at build. The checks run once, route by route (check's perRoute: a fault in
// a file several routes reach fails every one of them, not the first). 'island' is never chosen: on
// the admin's orders page it cost 783 B more JS than 'server' (D290) — it is a hand choice.
// The choice is written in the route table in place of 'auto' (the router and the server build see
// it as if written so), and it goes into dist/report.json with its reason. A route that names its
// mode keeps it (`mode: 'server'` pins it). Nothing changes at run time.
import { readFileSync } from 'node:fs'
import { check, routeTables } from '@qatjs/compiler'
import { adapterOf } from './adapters/index.js'
import { modules } from './unused.js'

/** does this route table have a route `mode: 'auto'`? */
export const hasAuto = (/** @type {string} */ src) => /\bmode\s*:\s*(['"])auto\1/.test(src)

/**
 * The modes of a table's `auto` routes, and why each.
 * @param {string} root the app
 * @param {string} routesFile
 * @param {string} [source] the table's source (default: the file's; the gate's script asks with every route `auto`)
 * @returns {{ modes: Record<string, string>, decisions: { by: 'graph', kind: 'mode', target: string, applied: true, reason: string }[] }}
 */
export function autoModes(root, routesFile, source = readFileSync(routesFile, 'utf8')) {
  // (the compiler names files with `/`, as the import specifiers it resolves between them: on
  // Windows too, 14 D)
  const posix = (/** @type {string} */ f) => f.replaceAll('\\', '/')
  const table0 = posix(routesFile)
  const auto = (routeTables({ [table0]: source })[0]?.sites ?? []).filter((s) => s.mode === 'auto')
  /** @type {Record<string, string>} */ const modes = {}
  /** @type {{ by: 'graph', kind: 'mode', target: string, applied: true, reason: string }[]} */ const decisions = []
  if (!auto.length) return { modes, decisions }
  const rendered = adapterOf(root).adapter === 'static' ? 'static' : 'server'
  /** @type {Record<string, string>} */ const files = {}
  /** @type {Record<string, string>} */ const mods = {}
  for (const f of modules(root)) (/\.(qx|tsx|jsx)$/.test(f) ? files : mods)[posix(f)] = readFileSync(f, 'utf8')
  const table = source.replace(/\bmode\s*:\s*(['"])auto\1/g, `mode: '${rendered}'`)
  const errors = check(files, { modules: { ...mods, [table0]: table }, perRoute: true }).filter((d) => d.severity === 'error')
  // (an error the checks tie to no route, in the table itself: it fails every route)
  const all = errors.filter((d) => !d.args?.route && d.file === table0)
  for (const s of auto) {
    const codes = [...new Set([...all, ...errors.filter((d) => d.args?.route === s.path)].map((d) => d.code))]
    const [mode, reason] = s.guarded
      ? ['client', 'behind a guard: what it protects is the browser’s to fetch']
      : codes.length
        ? ['client', `the ${rendered} checks fail for it (${codes.join(', ')}): rendered in the browser`]
        : [rendered, `every check of a ${rendered} route passes for it`]
    modes[s.path] = mode
    decisions.push({ by: 'graph', kind: 'mode', target: `${s.path} → ${mode}`, applied: true, reason })
  }
  return { modes, decisions }
}
