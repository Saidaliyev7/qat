// Audience builds in `qatjs compress` (additions §6.2.1; the mechanism of Phase 7, which Phase 9's
// @qatjs/policy binds to `can()`): `qatjs compress --audience officer` writes `dist/officer/`, a build
// without the pages whose `page(p, { audience })` does not name `officer`.
//
// - The route table is cut before it is compiled (`strip`), so the removed pages' modules are never
//   imported: their components, stores, styles and runtime units (core trimming reads the same
//   graph), their paths and their `to` helpers are absent from the output, not hidden.
// - Every module the build does reach is read for links (`href`, `navigate`, `to.…()`, the
//   compiler's facts); one into a removed page is QX-AUDIENCE-LINK and fails the build.
// - The rest of compress runs as for any build into `dist/<name>/`: its own index.html with SRI,
//   csp.json, audit.json, and `audience.json`: the routes it has, and how many it does not. (Not
//   their paths, nor the other audiences' names: nothing of what was removed is in the output.)
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { stamp } from '@qatjs/schemas'
import { toURLPath } from '../paths.js'

const IGNORE = new Set(['node_modules', 'dist', '.git'])

/** the route tables under `root` (routes.js / routes.ts), path relative to root → source */
function tableSources(/** @type {string} */ root, /** @type {string} */ dir = root, /** @type {Record<string, string>} */ out = {}) {
  for (const name of readdirSync(dir)) {
    if (IGNORE.has(name) || name.startsWith('.')) continue
    const p = join(dir, name)
    if (statSync(p).isDirectory()) tableSources(root, p, out)
    else if (/^routes\.[jt]s$/.test(name)) out[toURLPath(relative(root, p))] = readFileSync(p, 'utf8')
  }
  return out
}

/**
 * What `compress --audience <name>` needs: the table cut, the link check, audience.json.
 * @param {string} root
 * @param {string} audience
 * @param {{ compiled: Map<string, any>, fail: (file: string, ds: any[]) => void }} build
 *   (`compiled`: compress's compile results, by file; `fail`: how compress collects errors)
 */
export async function audienceBuild(root, audience, { compiled, fail }) {
  const { audienceTables, audienceLinkDiagnostic, audienceValueDiagnostics, brokenLink, moduleBundleFacts, stripAudience } = await import('@qatjs/compiler')
  const tables = audienceTables(tableSources(root))
  const named = [...new Set(tables.flatMap((t) => t.audiences))].sort()
  if (!/^[\w-]+$/.test(audience)) throw new Error(`qatjs compress --audience ${audience}: an audience is a name (letters, digits, - and _)`)
  if (!named.includes(audience))
    throw new Error(`qatjs compress --audience ${audience}: no route names it. The route tables name ${named.length ? named.map((a) => `'${a}'`).join(', ') : 'no audience'} (page(p, { audience: [...] }))`)
  const invalid = tables.flatMap((t) => audienceValueDiagnostics(t, readFileSync(join(root, t.file), 'utf8')))
  if (invalid.length) throw new Error('qatjs compress: \n' + invalid.map((/** @type {any} */ d) => `${d.file}:${d.line}:${d.col} ${d.code} ${d.message}`).join('\n'))
  /** @type {{ table: string, included: string[], excluded: string[] }[]} */
  const cut = []
  /** what a link check has already looked at (the probe pass and the build read the same modules) */
  const seen = new Set()
  return {
    audience,
    /** the route table as this audience's build has it */
    strip(/** @type {string} */ code, /** @type {string} */ file) {
      const r = stripAudience(code, toURLPath(relative(root, file)), audience)
      const table = toURLPath(relative(root, file))
      if (!cut.some((c) => c.table === table) && (r.included.length || r.excluded.length)) cut.push({ table, included: r.included, excluded: r.excluded })
      return r.code
    },
    /** reads every module the build reaches for links into a page it does not have */
    plugin: {
      name: 'qat:audience',
      transform(/** @type {string} */ code, /** @type {string} */ id) {
        const file = id.split('?')[0]
        if (id.startsWith('\0') || file.includes('node_modules') || !/\.(m?[jt]sx?|qx)$/.test(file) || seen.has(file)) return null
        seen.add(file)
        const c = compiled.get(file)
        const facts = c ? c.meta.facts : moduleBundleFacts(file, code)
        if (!facts?.links.length) return null
        const src = c ? readFileSync(file, 'utf8') : code
        const rel = toURLPath(relative(root, file))
        const bad = []
        for (const link of facts.links) {
          const targets = brokenLink(link, tables, audience)
          const d = targets && audienceLinkDiagnostic(rel, src, link, targets, [audience])
          if (d && d.severity === 'error') bad.push(d)
        }
        if (bad.length) fail(file, bad)
        return null
      },
    },
    /** dist/<name>/audience.json */
    write(/** @type {string} */ outDir) {
      const report = stamp('audience', { audience, tables: cut.map((c) => ({ table: c.table, routes: c.included, removed: c.excluded.length })) })
      writeFileSync(join(outDir, 'audience.json'), JSON.stringify(report, null, 2) + '\n')
      return report
    },
  }
}
