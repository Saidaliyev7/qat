/**
 * Federation boot (main spec §8, fix prompt B7). `federate()` fetches each remote's `qat.json`,
 * computes one import map and injects it before the app's modules run, so a remote's code imports
 * `qat` and gets the shell's runtime. This module imports nothing: `qat dev` and `qat compress`
 * inline it into index.html ahead of the entry, from the shell's `qat.federate.js`.
 *
 * Shared packages: `qat`, `qat/*` and `@qat/*` are singletons (forced): every party's version must
 * have the same major, and the highest is loaded once for everyone; different majors throw
 * `QatFederationError` naming each party and version, and the shell does not boot. Other shared
 * packages are singletons when they say so; otherwise the highest version per major is used, and a
 * remote whose major differs from the shell's gets its own copy through import-map `scopes`.
 * Remotes of another framework (`react`, `angular`, `vue`) share nothing but the bridge contract:
 * `@qat/bridge-<framework>` defines their exposes as Custom Elements.
 */

/** a shared package as one party provides it: its version and the URL of each entry point */
export interface Shared {
  version: string
  /** specifier → URL (relative to the manifest), e.g. { qat: 'assets/shared/qat-3f2a.js', 'qat/deep': … } */
  imports: Record<string, string>
  singleton?: boolean
}

export interface Expose {
  file: string
  /** a framework remote's component: its props (properties, kebab-case attributes) and events */
  props?: string[]
  events?: string[]
}

/** `qat.json`, written by `qat federate` */
export interface Manifest {
  name: string
  framework?: 'qat' | 'react' | 'angular' | 'vue'
  /** './routes' → its built file (relative to the manifest) */
  exposes: Record<string, string | Expose>
  shared?: Record<string, Shared>
}

export interface Remote extends Manifest {
  /** the manifest's URL (exposes and shared files resolve against it) */
  url: string
  /** set when the manifest could not be loaded (its routes then fail like any failed import) */
  error?: unknown
}

export interface ImportMap {
  imports: Record<string, string>
  scopes: Record<string, Record<string, string>>
}

export interface FederateOptions {
  /** remote name → the URL of its qat.json */
  remotes: Record<string, string>
  /**
   * The shell's shared packages: names (already in an import map, as in `qat dev`), or versions and
   * URLs (what `qat compress` writes into the bootstrap).
   */
  shared?: string[] | Record<string, Shared>
  /** the shell's name in error messages (default 'shell') */
  name?: string
}

/** two parties need different majors of a singleton: lists each party and its version */
export class QatFederationError extends Error {
  constructor(
    message: string,
    /** package → [party, version][] */
    public conflicts: Record<string, [string, string][]> = {},
  ) {
    super(message)
    this.name = 'QatFederationError'
  }
}

const num = (v: string) => v.split(/[.+-]/).map((x) => +x || 0)
/** the compatibility key of a version: its major (or `0.minor` below 1.0, as semver's caret) */
const major = (v: string) => {
  const [a, b] = num(v)
  return a ? '' + a : '0.' + b
}
const newer = (a: string, b: string) => {
  const x = num(a)
  const y = num(b)
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return (x[i] || 0) > (y[i] || 0)
  return false
}
const forced = (name: string) => name === 'qat' || name.startsWith('qat/') || name.startsWith('@qat/')
const exposeFile = (e: string | Expose) => (typeof e === 'string' ? e : e.file)

/**
 * The import map for a shell and its remotes (pure: what `federate()` injects).
 * @example plan({ name: 'shell', shared: { qat: { version: '1.5.0', imports: { qat: '/q.js' } } } }, { pay: { name: 'pay', url: 'https://pay.example/qat.json', exposes: { './routes': 'r.js' } } })
 */
export function plan(shell: { name: string; shared: Record<string, Shared>; url?: string }, remotes: Record<string, Remote>): ImportMap {
  const imports: Record<string, string> = {}
  const scopes: Record<string, Record<string, string>> = {}
  const base = shell.url ?? (typeof location == 'object' ? location.href : 'http://localhost/')
  type Party = { who: string; base: string; shared: Shared; shell?: boolean }
  const packages = new Map<string, Party[]>()
  const add = (who: string, at: string, shared: Record<string, Shared> = {}, isShell = false) => {
    for (const [name, s] of Object.entries(shared)) {
      if (!packages.has(name)) packages.set(name, [])
      packages.get(name)!.push({ who, base: at, shared: s, shell: isShell })
    }
  }
  add(shell.name, base, shell.shared, true)
  for (const [name, r] of Object.entries(remotes)) if (!r.error && (r.framework ?? 'qat') === 'qat') add(name, r.url, r.shared)

  const conflicts: Record<string, [string, string][]> = {}
  for (const [name, parties] of packages) {
    const known = parties.filter((p) => p.shared.version)
    const groups = new Map<string, Party[]>()
    for (const p of known) groups.set(major(p.shared.version), [...(groups.get(major(p.shared.version)) ?? []), p])
    const singleton = forced(name) || parties.some((p) => p.shared.singleton)
    if (singleton && groups.size > 1) {
      conflicts[name] = known.map((p) => [p.who, p.shared.version])
      continue
    }
    const highest = (list: Party[]) => list.reduce((a, b) => (newer(b.shared.version, a.shared.version) ? b : a))
    const shellParty = parties.find((p) => p.shell)
    // the major everyone gets: the shell's, else the highest any party has
    const top = [...groups.keys()].reduce((a, b) => (!a || newer(highest(groups.get(b)!).shared.version, highest(groups.get(a)!).shared.version) ? b : a), '')
    const mainKey = shellParty?.shared.version ? major(shellParty.shared.version) : top
    const chosen = groups.get(mainKey) && highest(groups.get(mainKey)!)
    // a shell copy already in an import map (qat dev: no URLs given) stays; a later map cannot remap it
    const mapped = shellParty && !Object.keys(shellParty.shared.imports).length
    if (chosen && !mapped) for (const [spec, url] of Object.entries(chosen.shared.imports)) imports[spec] = new URL(url, chosen.base).href
    // other majors (non-singletons only): each remote keeps its own copy, scoped to its directory
    for (const [key, list] of groups)
      if (key !== mainKey) for (const p of list) for (const [spec, url] of Object.entries(p.shared.imports)) (scopes[new URL('./', p.base).href] ??= {})[spec] = new URL(url, p.base).href
  }
  const names = Object.keys(conflicts)
  if (names.length)
    throw new QatFederationError(
      `qat federation: ${names.map((n) => `${n} must have one major version, found ${conflicts[n].map(([w, v]) => `${w} ${n}@${v}`).join(', ')}`).join('; ')}. The app was not started.`,
      conflicts,
    )
  for (const [name, r] of Object.entries(remotes)) if (!r.error) for (const [key, e] of Object.entries(r.exposes)) imports[name + key.slice(1)] = new URL(exposeFile(e), r.url).href
  return { imports, scopes }
}

/** fetch the manifests, inject the import map, define framework remotes' elements */
export async function federate(options: FederateOptions): Promise<{ remotes: Record<string, Remote>; importMap: ImportMap }> {
  const shared = Array.isArray(options.shared) || !options.shared ? Object.fromEntries((options.shared ?? []).map((n) => [n, { version: '', imports: {} }])) : options.shared
  const remotes: Record<string, Remote> = {}
  await Promise.all(
    Object.entries(options.remotes).map(async ([name, href]) => {
      const url = new URL(href, location.href).href
      try {
        const r = await fetch(url)
        if (!r.ok) throw Error(`${url}: ${r.status}`)
        remotes[name] = { ...(await r.json()), name, url }
      } catch (error) {
        // the shell boots; this remote's routes fail where they are used (the router's catch)
        console.error(`qat federation: remote ${name} is unavailable`, error)
        remotes[name] = { name, url, exposes: {}, error }
      }
    }),
  )
  const importMap = plan({ name: options.name ?? 'shell', shared }, remotes)
  const s = document.createElement('script')
  s.type = 'importmap'
  s.textContent = JSON.stringify(importMap)
  document.head.append(s)
  ;(globalThis as any).__qat_federation = remotes
  for (const fw of new Set(Object.values(remotes).map((r) => r.framework ?? 'qat')))
    if (fw !== 'qat') {
      const bridge = await import(/* @vite-ignore */ '@qat/bridge-' + fw).catch((e) => {
        throw new QatFederationError(`qat federation: ${fw} remotes need @qat/bridge-${fw} in the shell (${e.message})`)
      })
      for (const r of Object.values(remotes)) if (r.framework === fw) bridge.define(r)
    }
  return { remotes, importMap }
}
