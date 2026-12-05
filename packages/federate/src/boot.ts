// SPDX-License-Identifier: MIT
/**
 * Federation boot (main spec §8, fix prompt B7). `federate()` fetches each remote's `qat.json`,
 * computes one import map and injects it before the app's modules run, so a remote's code imports
 * `qat` and gets the shell's runtime. This module imports no package (only ./units, one pure rule): `qatjs dev` and `qatjs compress`
 * inline it into index.html ahead of the entry, from the shell's `qat.federate.js`.
 *
 * Shared packages: `qat`, `qat/*` and `@qatjs/*` are singletons (forced): every party's version must
 * have the same major, and the highest is loaded once for everyone; different majors throw
 * `QatFederationError` naming each party and version, and the shell does not boot. Other shared
 * packages are singletons when they say so; otherwise the highest version per major is used, and a
 * remote whose major differs from the shell's gets its own copy through import-map `scopes`.
 * Remotes of another framework (`react`, `angular`, `vue`): `@qatjs/bridge-<framework>` (imported by its key, `#bridge-<framework>`) defines their
 * exposes as Custom Elements. A remote qat builds shares its framework's runtime as a singleton
 * (B3), so the page loads one copy for every remote of that framework; one built by its own tooling
 * (the Angular CLI, a React remote) carries its own.
 */

import { leftOut } from './units'

/** a shared package as one party provides it: its version and the URL of each entry point */
export interface Shared {
  version: string
  /** specifier → URL (relative to the manifest), e.g. { '@qatjs/core': 'assets/shared/qat-3f2a.js', '@qatjs/core/deep': … } */
  imports: Record<string, string>
  singleton?: boolean
  /** a trimmed `qat` (core trimming): the units this copy leaves out, and its delegated event types */
  trimmed?: string[]
  events?: string[]
}

export interface Expose {
  /** the module (a framework remote's component, or a Qat remote's client entry when there is no `client`) */
  file?: string
  /**
   * A Qat remote with server rendering (additions §6.2.0): its client entry, its server entry (an
   * ES module the shell's server imports, its qat/@qatjs imports bare), the path of its own
   * fragment endpoint, and its route modules by loader number (`'payments:0'`).
   */
  client?: string
  server?: string
  fragment?: string
  modules?: Record<string, { file: string; imports?: string[]; css?: string[] }>
  /** a framework remote's component: its props (properties, kebab-case attributes) and events */
  props?: string[]
  events?: string[]
}

/**
 * `qat.json`, written by `qatjs federate`. The boot reads v1 (with `$schema` and `version`) and the
 * unversioned v0 alike: it uses only the fields below and ignores the rest (@qatjs/schemas `qat`).
 */
export interface Manifest {
  /** `https://qat.dev/schema/qat/v1.json` (absent in v0) */
  $schema?: string
  /** the format's version, 1 (absent in v0) */
  version?: number
  /** `qatjs federate --sign`: ed25519 over the rest (the boot does not check it; `qatjs verify` does) */
  signature?: { alg: 'ed25519'; key: string; value: string }
  name: string
  framework?: 'qat' | 'react' | 'angular' | 'vue'
  /** './routes' → its built file (relative to the manifest) */
  exposes: Record<string, string | Expose>
  shared?: Record<string, Shared>
  /** names the remote expects from the shell's `env` (`qatjs check` reports a shell that lacks one) */
  env?: string[]
  /** the runtime units its code uses (`events.delegated:click` names a delegated type) */
  uses?: string[]
  /** the build's id, and a hash of its custom-elements.json (`@qatjs/federate/live`) */
  build?: string
  contract?: string
}

/** a remote served by `qatjs dev` (its manifest in dev form) */
export interface DevManifest extends Manifest {
  dev: true
  /** its HMR socket: the shell's dev client connects to it */
  hmr: string
  /** its own packages (its dev server's import map, minus the shared ones), scoped to its origin */
  imports?: Record<string, string>
}

export interface Remote extends Manifest {
  dev?: boolean
  hmr?: string
  imports?: Record<string, string>
  /** where the URL came from when it is not the configured one ('override': ?__qat_remote=, 'env': PUBLIC_QAT_REMOTE_*) */
  source?: 'override' | 'env'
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
   * The shell's shared packages: names (already in an import map, as in `qatjs dev`), or versions and
   * URLs (what `qatjs compress` writes into the bootstrap).
   */
  shared?: string[] | Record<string, Shared>
  /** the shell's name in error messages (default 'shell') */
  name?: string
  /**
   * Accept remote URL overrides on this page (`qatjs dev --shell`): only when `token` matches the
   * `?__qat_override=` parameter (then kept in localStorage; `?__qat_override=off` clears it), each
   * `?__qat_remote=payments=http://localhost:5174/qat.json` replaces that remote's URL. The token
   * is a switch, not a secret (it is in the page), so an override may only name this machine
   * (`http://localhost:…`, `127.0.0.1`, `[::1]`) or an origin listed in `origins`
   * (`['https://staging.pay.example']`). Without this option overrides are ignored.
   */
  overrides?: { token?: string; origins?: string[] }
  /**
   * Values the shell gives its remotes (`{ PUBLIC_API_URL }`): a remote reads them with
   * `inject(ShellEnv)`, never from its own `import.meta.env`. A `null` value is read from the
   * page's runtime env (#qat-env).
   */
  env?: Record<string, unknown>
  /**
   * Remotes a newer deploy of which is never switched into an open page (`@qatjs/federate/live`, 12 A2):
   * the page keeps the build it booted with, and its next full load has the newer one. (The inline
   * boot `qatjs dev` and `qatjs compress` write keeps it for @qatjs/federate/live, as `__qat_federation_pin`.)
   */
  pin?: string[]
  /**
   * how long a remote's manifest is waited for, in ms (5,000): a remote that does not answer is
   * unavailable, as one that answers with an error is — the shell does not wait for it to start
   */
  timeout?: number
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

// (a version's numbers, however it is written — ^1.2.0, v1.2.0, the number 1: each was major 0, and
// a singleton's "two majors" stopped the app, D356)
const num = (v: string) => ('' + v).replace(/^\D+/, '').split(/[.+-]/).map((x) => +x || 0)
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
const forced = (name: string) => name.startsWith('@qatjs/')
const exposeFile = (e: string | Expose) => (typeof e === 'string' ? e : (e.file ?? e.client)!)
/** the specifier of a remote's expose: `payments/routes` for `./routes` — and for `routes`, `/routes` (it was `paymentsoutes`, D356) */
export const specifier = (name: string, key: string) => (key == '.' ? name : name + '/' + key.replace(/^\.?\//, ''))

/**
 * The import map for a shell and its remotes (pure: what `federate()` injects).
 * @example plan({ name: 'shell', shared: { '@qatjs/core': { version: '1.5.0', imports: { '@qatjs/core': '/q.js' } } } }, { pay: { name: 'pay', url: 'https://pay.example/qat.json', exposes: { './routes': 'r.js' } } })
 */
export function plan(shell: { name: string; shared: Record<string, Shared>; url?: string }, remotes: Record<string, Remote>): ImportMap {
  const imports: Record<string, string> = {}
  const scopes: Record<string, Record<string, string>> = {}
  const base = shell.url ?? (typeof location == 'object' ? (location as any) : 'http://localhost/')
  type Party = { who: string; base: string; shared: Shared; shell?: boolean }
  const packages = new Map<string, Party[]>()
  const add = (who: string, at: string, shared: Record<string, Shared> = {}, isShell = false) => {
    for (const [name, s] of Object.entries(shared)) {
      if (!packages.has(name)) packages.set(name, [])
      packages.get(name)!.push({ who, base: at, shared: s, shell: isShell })
    }
  }
  add(shell.name, base, shell.shared, true)
  // (a framework remote shares its runtime, a singleton: one Vue, one Angular for every remote of it)
  for (const [name, r] of Object.entries(remotes)) if (!r.error) add(name, r.url, r.shared)

  const conflicts: Record<string, [string, string][]> = {}
  for (const [name, parties] of packages) {
    // (a version that says no number — none, `latest`, `workspace:*` — is not known)
    const known = parties.filter((p) => /\d/.test(p.shared.version))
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
    // a shell copy already in an import map (qatjs dev: no URLs given) stays; a later map cannot remap it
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
  for (const [name, r] of Object.entries(remotes)) {
    if (r.error) continue
    for (const [key, e] of Object.entries(r.exposes)) imports[specifier(name, key)] = new URL(exposeFile(e), r.url).href
    // a remote in dev: its own packages from its server, for its modules only
    if (r.imports) Object.assign((scopes[new URL('/', r.url).href] ??= {}), r.imports)
  }
  return { imports, scopes }
}

/**
 * Core trimming: a shell whose `qat` copy is trimmed (`shared['@qatjs/core'].trimmed`, written by `qatjs compress`)
 * refuses a remote whose qat.json `uses` a unit that copy left out. Called by the inline boot after
 * `federate()`, before any app module runs.
 *
 * It is checked against the copy the page runs: the import map as it stands in the page, not the
 * plan. (What `qatjs compress` writes around the boot keeps the shell's own packages the shell's: a
 * remote that claims a newer core does not replace it — and the plan, which names the remote's
 * copy, passed the check for a core the page never loaded.) Only where the page's map really has
 * another party's copy (a full one: a remote shares the full core) does the shell's trim not apply.
 * The trim that applies is kept for `@qatjs/federate/live`, which checks a remote's newer build
 * against it before switching it in.
 * @example checkUnits(options.shared, await federate(options))
 */
export function checkUnits(shell: FederateOptions['shared'], { remotes, importMap }: { remotes: Record<string, Remote>; importMap: ImportMap }): void {
  // (the core is shared under its import-map key, #q: qatjs compress writes it so, D324)
  const own = (shell as Record<string, Shared> | undefined)?.['@qatjs/core']
  // (the map federate() appended, as the page has it; without a document, or called before it, the one given)
  const tag = typeof document == 'object' && [...document.head.querySelectorAll('script[type=importmap]')].pop()
  const map: ImportMap = tag ? JSON.parse(tag.textContent!) : importMap
  if (!own?.trimmed || map.imports['#q'] != new URL(own.imports['#q'], location as any).href) return
  ;(globalThis as any).__qat_federation_core = own
  for (const r of Object.values(remotes))
    for (const u of (!r.error && r.uses) || [])
      if (leftOut(own, u))
        throw new QatFederationError(
          `qat federation: remote ${r.name} uses ${u}, which the shell's core leaves out (qatjs compress trimmed it to what the shell and its remotes used at build time; rebuild the shell). The app was not started.`,
        )
}

/** fetch the manifests, inject the import map, define framework remotes' elements */
/** remote URL overrides: `PUBLIC_QAT_REMOTE_<NAME>` in dev, and `?__qat_override=` when the shell accepts it */
function overridden(options: FederateOptions): [Record<string, string>, Record<string, Remote['source']>] {
  const urls = { ...options.remotes }
  const source: Record<string, Remote['source']> = {}
  if (import.meta.env?.DEV)
    for (const name in urls) {
      const v = (import.meta.env as any)['PUBLIC_QAT_REMOTE_' + name.toUpperCase().replace(/-/g, '_')]
      if (v) (urls[name] = v), (source[name] = 'env')
    }
  const token = options.overrides?.token
  if (!token) return [urls, source]
  const q = new URLSearchParams(location.search)
  const KEY = 'qat:override'
  let saved: { token?: string; remotes?: Record<string, string> } | null = null
  try {
    if (q.get('__qat_override') === 'off') localStorage.removeItem(KEY)
    saved = JSON.parse(localStorage.getItem(KEY) || 'null')
  } catch {}
  const given = q.get('__qat_override')
  if ((given ?? saved?.token) !== token) return [urls, source]
  const list = { ...(given === saved?.token || !given ? saved?.remotes : {}), ...Object.fromEntries(q.getAll('__qat_remote').map((s) => s.split(/=(.*)/).slice(0, 2))) }
  try {
    localStorage.setItem(KEY, JSON.stringify({ token, remotes: list }))
  } catch {}
  // (an override names this machine — what `qatjs dev --shell` gives it — or an origin the shell
  // lists: the token is in the page, so with it alone a link could point a remote at any server,
  // and the browser kept that; D375)
  for (const name in list)
    if (name in urls && (/^https?:\/\/(localhost|127\.0\.0\.1|\[::1])(:\d+)?\//.test(list[name]) || options.overrides!.origins?.some((o) => list[name].startsWith(o + '/')))) (urls[name] = list[name]), (source[name] = 'override')
  return [urls, source]
}

export async function federate(options: FederateOptions): Promise<{ remotes: Record<string, Remote>; importMap: ImportMap }> {
  const shared = Array.isArray(options.shared) || !options.shared ? Object.fromEntries((options.shared ?? []).map((n) => [n, { version: '', imports: {} }])) : options.shared
  const remotes: Record<string, Remote> = {}
  const [urls, source] = overridden(options)
  await Promise.all(
    Object.entries(urls).map(async ([name, href]) => {
      let url = href
      // (in the configured order, whichever answers first: messages name the remotes in that order)
      remotes[name] = 0 as any
      try {
        url = new URL(href, location as any).href
        const r = await fetch(url, { signal: AbortSignal.timeout(options.timeout ?? 5e3) })
        if (!r.ok) throw Error(`${url}: ${r.status}`)
        const manifest = await r.json()
        // (what answered is not a manifest: unavailable too — its missing `exposes` ended the boot)
        if (!manifest?.exposes) throw Error(`${url}: not a manifest`)
        const remote = { ...manifest, name, url, ...(source[name] ? { source: source[name] } : {}) }
        // (a manifest not of its shape — a shared package with no `imports`, an expose that is null —
        // is unavailable too: planned alone it throws here what it would have thrown for everyone,
        // and the shell did not boot, D356)
        plan({ name: '', shared: {} }, { [name]: remote })
        remotes[name] = remote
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
  const runtime = (globalThis as any).__qat_env ?? {}
  ;(globalThis as any).__qat_shell_env = Object.freeze(Object.fromEntries(Object.entries(options.env ?? {}).map(([k, v]) => [k, v ?? runtime[k]])))
  for (const fw of new Set(Object.values(remotes).map((r) => r.framework ?? 'qat')))
    if (fw != 'qat') {
      // (by its import-map key, #bridge-<framework>, as the shell's build shares it: D324)
      const bridge = await import(/* @vite-ignore */ '#bridge-' + fw).catch((e) => {
        throw new QatFederationError(`qat federation: ${fw} remotes need @qatjs/bridge-${fw} in the shell (${e.message})`)
      })
      for (const r of Object.values(remotes)) if (r.framework === fw) bridge.define(r)
    }
  if (import.meta.env?.DEV && Object.values(remotes).some((r) => r.source || r.dev)) panel(remotes)
  return { remotes, importMap }
}

/** dev builds only: a small floating panel naming each remote and where it is served from */
function panel(remotes: Record<string, Remote>) {
  const el = document.createElement('qat-remotes')
  el.setAttribute('style', 'position:fixed;left:8px;bottom:8px;z-index:2147483646;background:#1e1e1e;color:#eee;font:12px/1.4 ui-monospace,monospace;padding:6px 8px;border-radius:4px;opacity:.85')
  el.innerHTML =
    Object.values(remotes)
      .map((r) => `<div data-remote="${r.name}"><b>${r.name}</b> ${r.error ? 'unavailable' : r.dev ? 'dev' : 'built'} · ${new URL(r.url).host}${r.source ? ` (${r.source})` : ''}</div>`)
      .join('') + (Object.values(remotes).some((r) => r.source === 'override') ? '<button>clear overrides</button>' : '')
  el.querySelector('button')?.addEventListener('click', () => ((location.search = '?__qat_override=off'), undefined))
  document.body ? document.body.append(el) : addEventListener('DOMContentLoaded', () => document.body.append(el))
}
