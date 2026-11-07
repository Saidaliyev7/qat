// @qatjs/policy in the toolchain (Phase 9a B3, additions §6.4): the permissions read from policy.json
// (or, without one, from the OpenAPI security schemes `qatjs api` wrote), policy.d.ts written so
// `can()` is typed, and `qatjs check --policy`: per route and per component, which permissions are
// used, which declared ones are unused, which routes are reachable without any — from the program
// graph (route and component nodes' `permissions`, route → component → component `renders` edges).
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

/**
 * @typedef {{ source: string, names: string[], descriptions: Record<string, string>, roles: Record<string, string[]> }} Policy
 *   `roles`: what each role may do ('*': everything), for the audit's per-role reach
 */

/** policy.json (`{ permissions: { name: description } | name[], roles?: { role: name[] } }`), else `qatjs api`'s scopes */
export function loadPolicy(/** @type {string} */ root) {
  const file = join(root, 'policy.json')
  /** @type {any} */ let data = null
  let source = 'policy.json'
  if (existsSync(file)) data = JSON.parse(readFileSync(file, 'utf8'))
  else {
    const pkg = existsSync(join(root, 'package.json')) ? JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) : {}
    const out = pkg.qat?.api?.out
    const scopes = out && join(root, out, 'permissions.json')
    if (scopes && existsSync(scopes)) (data = JSON.parse(readFileSync(scopes, 'utf8'))), (source = `${out}/permissions.json`)
  }
  if (!data) return null
  const perms = data.permissions ?? {}
  /** @type {Record<string, string>} */ const descriptions = Array.isArray(perms) ? Object.fromEntries(perms.map((/** @type {string} */ p) => [p, ''])) : perms
  return /** @type {Policy} */ ({ source, names: Object.keys(descriptions), descriptions, roles: data.roles ?? {} })
}

/** policy.d.ts: `can()` typed against the declared permissions (written when it changes) */
export function writePolicyTypes(/** @type {string} */ root, /** @type {Policy} */ policy) {
  const text = `// Written by qat (from ${policy.source}): the permissions can() accepts. Do not edit.\nexport {}\ndeclare module '@qatjs/policy' {\n  interface Permissions {\n${policy.names.map((n) => `    /** ${(policy.descriptions[n] || n).replace(/\*\//g, '* /')} */\n    ${JSON.stringify(n)}: true`).join('\n')}\n  }\n}\n`
  const file = join(root, 'policy.d.ts')
  if (existsSync(file) && readFileSync(file, 'utf8') === text) return false
  writeFileSync(file, text)
  return true
}

/** the scopes of an OpenAPI document's security schemes (oauth2 flows), as `qatjs api` records them */
export function scopesOf(/** @type {any} */ doc) {
  /** @type {Record<string, string>} */ const out = {}
  for (const s of Object.values(doc.components?.securitySchemes ?? {}))
    for (const f of Object.values(/** @type {any} */ (s).flows ?? {})) for (const [k, v] of Object.entries(/** @type {any} */ (f).scopes ?? {})) out[k] ??= String(v)
  return out
}

/**
 * The audit: per route its required permissions (its guards' and loads' `can()`), what the
 * components it renders ask for, whether it is reachable without any permission, and which roles
 * reach it; per component its permissions; the declared ones nothing uses.
 * @param {{ nodes: any[], edges: [string, string, string][] }} g @param {Policy} policy
 */
export function audit(g, policy) {
  const byId = new Map(g.nodes.map((n) => [n.id, n]))
  /** @type {Map<string, string[]>} */ const renders = new Map()
  for (const [a, k, b] of g.edges) if (k === 'renders') renders.set(a, [...(renders.get(a) ?? []), b])
  /** a route's component tree (components and what they render, transitively) */
  const tree = (/** @type {string} */ id) => {
    const seen = new Set()
    const stack = [...(renders.get(id) ?? [])]
    while (stack.length) {
      const x = /** @type {string} */ (stack.pop())
      if (seen.has(x)) continue
      seen.add(x)
      stack.push(...(renders.get(x) ?? []))
    }
    return [...seen].filter((x) => byId.get(x)?.kind === 'component')
  }
  const reach = (/** @type {string[]} */ required) => Object.entries(policy.roles).filter(([, ps]) => ps.includes('*') || required.every((p) => ps.includes(p))).map(([r]) => r)
  const routes = g.nodes
    .filter((n) => n.kind === 'route')
    .map((n) => {
      const required = n.permissions ?? []
      const components = tree(n.id)
      const used = [...new Set(components.flatMap((c) => byId.get(c)?.permissions ?? []))]
      return { route: n.path ?? n.id, id: n.id, required, used, open: !required.length, roles: reach(required) }
    })
  const components = g.nodes.filter((n) => n.kind === 'component' && n.permissions?.length).map((n) => ({ id: n.id, permissions: n.permissions }))
  const usedAll = new Set([...routes.flatMap((r) => r.required), ...components.flatMap((c) => c.permissions)])
  return {
    source: policy.source,
    declared: policy.names,
    roles: policy.roles,
    routes,
    components,
    unused: policy.names.filter((p) => !usedAll.has(p)),
    open: routes.filter((r) => r.open).map((r) => r.route),
  }
}

/** the audit as Markdown (for a review or a pull request) */
export function formatAudit(/** @type {ReturnType<typeof audit>} */ a) {
  const roles = Object.keys(a.roles)
  const lines = [`# Permissions (${a.source})`, '', `${a.declared.length} declared, ${a.unused.length} unused, ${a.open.length} of ${a.routes.length} routes reachable without any permission.`, '', '## Routes', '']
  lines.push(`| route | requires | its components ask for |${roles.map((r) => ` ${r} |`).join('')}`, `|---|---|---|${roles.map(() => '---|').join('')}`)
  for (const r of a.routes) lines.push(`| \`${r.route}\` | ${r.required.map((/** @type {string} */ p) => `\`${p}\``).join(', ') || '— (open)'} | ${r.used.map((/** @type {string} */ p) => `\`${p}\``).join(', ') || '—'} |${roles.map((x) => ` ${r.roles.includes(x) ? 'yes' : 'no'} |`).join('')}`)
  lines.push('', '## Components', '')
  for (const c of a.components) lines.push(`- \`${c.id}\`: ${c.permissions.map((/** @type {string} */ p) => `\`${p}\``).join(', ')}`)
  if (!a.components.length) lines.push('- (none asks for a permission)')
  lines.push('', '## Declared but unused', '', ...(a.unused.length ? a.unused.map((p) => `- \`${p}\``) : ['- (none)']), '')
  return lines.join('\n')
}
