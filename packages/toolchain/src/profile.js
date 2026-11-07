// The local build profile (10b B4, D289): `qatjs dev --count` writes it (qat.profile.json, profile/v1),
// `qatjs compress --profile <file>` reads it. What a build decides from it — and from the program graph
// alone, without one — goes into dist/report.json as `decisions`, each with the reason: the 10a (f)
// plan's static props, 10b B1's deferred components and route data left out of the seed, and the
// profile's own (the likely next route, the components rarely seen, the routes visited together).
// Qat never sends a profile anywhere: it is a file of the project's own, counters only.
import { readFileSync } from 'node:fs'
import { relative } from 'node:path'
import { compile } from '@qatjs/compiler'
import { findUnused, modules } from './unused.js'
import { readManifest } from '@qatjs/schemas'

/** @typedef {{ by: 'plan' | 'profile' | 'graph', kind: string, target: string, applied: boolean, reason: string, file?: string, routes?: string[] }} Decision */

/** a profile file, checked against profile/v1 */
export function readProfile(/** @type {string} */ file) {
  return readManifest(JSON.parse(readFileSync(file, 'utf8')), 'profile')
}

/**
 * What a build decided and why.
 * @param {string} root
 * @param {{ plan: Map<string, Record<string, { dynamic: string[] }>>, deferred: Map<string, string[]>, dataOmit: Map<string, string[]> }} plan
 * @param {any} profile profile/v1, or null
 * @returns {Decision[]}
 */
export function decisions(root, plan, profile) {
  const rel = (/** @type {string} */ f) => relative(root, f).replaceAll('\\', '/')
  /** @type {Decision[]} */ const out = []
  for (const [f, comps] of plan.plan)
    for (const [c, { dynamic }] of Object.entries(comps)) out.push({ by: 'plan', kind: 'static-props', target: `${rel(f)}#${c}`, file: rel(f), applied: true, reason: dynamic.length ? `every prop but ${dynamic.join(', ')} is passed values that never change at every call site (10a (f))` : 'no call site passes a changing value (10a (f))' })
  for (const [f, names] of plan.deferred) out.push({ by: 'plan', kind: 'deferred', target: `${rel(f)}: ${names.join(', ')}`, file: rel(f), applied: true, reason: 'rendered only where nothing is open yet: loaded on first render (10b B1)' })
  for (const [f, paths] of plan.dataOmit) out.push({ by: 'plan', kind: 'seed-omit', target: `${rel(f)}: data.${paths.join(', data.')}`, file: rel(f), applied: true, reason: 'read only as an element\'s innerHTML/textContent: the server\'s DOM holds it, the seed does not (10b B1)' })
  if (!profile) return out
  const visits = profile.routes?.visits ?? {}
  const transitions = Object.entries(profile.routes?.transitions ?? {}).map(([k, n]) => [...k.split(' -> '), Number(n)])
  // the likely next route: most of a route's navigations go there
  /** @type {Map<string, [string, number][]>} */ const from = new Map()
  for (const [a, b, n] of transitions) from.set(String(a), [...(from.get(String(a)) ?? []), [String(b), Number(n)]])
  for (const [a, list] of from) {
    const all = list.reduce((s, [, n]) => s + n, 0)
    for (const [b, n] of list)
      if (n / all >= 0.5) out.push({ by: 'profile', kind: 'prefetch', target: `${a} -> ${b}`, routes: [a, b], applied: false, reason: `${Math.round((100 * n) / all)} % of ${all} navigation(s) from ${a} go to ${b}; the router already fetches a link's route on hover and in view — prefetching it at idle is proposed, not applied (it would load on routes the profile has not seen)` })
  }
  // the components rarely seen: rendered, mostly outside the viewport ("below the fold", B1)
  for (const [c, { rendered, visible }] of Object.entries(profile.components ?? {}))
    if (/** @type {number} */ (rendered) >= 4 && /** @type {number} */ (visible) / /** @type {number} */ (rendered) < 0.5)
      out.push({ by: 'profile', kind: 'lazy-visible', target: c, file: c.split('#')[0], applied: false, reason: `${visible} of ${rendered} rendered were ever in the viewport: a candidate to load when it is about to be seen (lazy on visible) — proposed, not applied: a server-rendered component is resumed where the server wrote it` })
  // the routes visited together: each the other's next most of the time
  for (const [a, b, n] of transitions) {
    const back = transitions.find(([x, y]) => x === b && y === a)
    if (back && Number(n) >= 2 && Number(back[2]) >= 2) out.push({ by: 'profile', kind: 'merge', target: `${a} + ${b}`, routes: [String(a), String(b)], applied: false, reason: `${n} navigations ${a} → ${b} and ${back[2]} back: one chunk would save a request, proposed, not applied (each route's first load would carry the other's code)` })
  }
  const seen = Object.keys(visits).length
  out.push({ by: 'profile', kind: 'routes', target: `${seen} route(s)`, applied: true, reason: `the profile (${profile.source ?? 'unknown source'}) counted ${Object.values(visits).reduce((s, n) => s + Number(n), 0)} visit(s); routes it has not seen keep the graph's defaults` })
  return out
}

/**
 * `qatjs check --suggest` (D289): what could be cheaper — from the graph (a state nothing writes:
 * QX-STATE-NEVER-WRITTEN's fix-it, `const`), and, with a profile, from what the sessions did (a
 * component mostly unseen; a state the sessions never wrote).
 * @param {string} root
 * @param {string | null} profileFile
 * @returns {{ kind: string, target: string, reason: string, fix?: string }[]}
 */
export function suggest(root, profileFile) {
  /** @type {{ kind: string, target: string, reason: string, fix?: string }[]} */ const out = []
  for (const p of findUnused(root).packages)
    for (const u of p.unused)
      if (u.kind === 'state') out.push({ kind: 'const', target: `${u.file}:${u.line} ${u.name}`, reason: 'nothing writes it: the build makes it a constant already', fix: /** @type {any} */ (u).fixes?.[0]?.message })
  // 10b B6, D291: a derived collection chain left as written, and why (what delta mode needs)
  for (const f of modules(root).filter((x) => x.endsWith('.qx')))
    for (const c of compile(readFileSync(f, 'utf8'), { filename: f }).meta.incremental ?? [])
      if (!c.applied) out.push({ kind: 'incremental', target: `${relative(root, f).replaceAll('\\', '/')}:${c.line} ${c.name}`, reason: `left as written: ${c.reason}` })
  if (!profileFile) return out
  const profile = readProfile(profileFile)
  for (const d of decisions(root, { plan: new Map(), deferred: new Map(), dataOmit: new Map() }, profile)) if (d.kind === 'lazy-visible') out.push({ kind: 'lazy-visible', target: d.target, reason: d.reason.replace(/ — proposed.*$/, '') })
  for (const [id, n] of Object.entries(profile.signals ?? {})) if (Number(n) === 0) out.push({ kind: 'never-written', target: id, reason: 'the profiled sessions never wrote it', fix: 'make it a `const`' })
  return out
}
