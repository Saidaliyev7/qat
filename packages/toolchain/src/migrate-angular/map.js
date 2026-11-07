// `qatjs migrate --map` for Angular (Phase 10 B2): before converting, the app's DI graph — its
// services (root or provided by a component), who injects them, what each holds (state: a
// BehaviorSubject, signals; requests: HttpClient) — its injection tokens, its interceptors, and the
// Qat-shaped proposals it leads to:
//
//   - a root service holding state → a store module (its subjects signals, its derived streams computed)
//   - a root service of requests only → an API module (`qatjs api` from the OpenAPI spec when there is one)
//   - a service a component provides → `provide` there, `inject` below
//   - an InjectionToken with a root factory → a module constant; any other → a `provide` key
//   - a stateless service one component injects → its functions in that component
//   - an HTTP interceptor → `http.base` / `http.headers` in qat-migrate/http.js
//
// `safe` proposals change no behavior; migrate makes them, so `--apply-map` is the conversion with
// them listed (nothing to edit in the Angular source first: migrate writes Qat directly).
import { readFileSync, readdirSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { indexProject, sourceRoot } from './index.js'
import { serviceStreams } from './streams.js'

const posix = (/** @type {string} */ p) => p.split(sep).join('/')
const camel = (/** @type {string} */ s) => s[0].toLowerCase() + s.slice(1)

/** OpenAPI specs in the repository (not node_modules): `qatjs api`'s input */
function openapiSpecs(/** @type {string} */ dir) {
  /** @type {string[]} */ const out = []
  const walk = (/** @type {string} */ d, depth = 0) => {
    if (depth > 6) return
    for (const e of readdirSync(d, { withFileTypes: true })) {
      if (/^(node_modules|dist|build|target|\.)/.test(e.name)) continue
      const p = join(d, e.name)
      if (e.isDirectory()) walk(p, depth + 1)
      else if (/\.(ya?ml|json)$/.test(e.name) && /openapi|swagger|api\.ya?ml$/i.test(e.name)) {
        const head = readFileSync(p, 'utf8').slice(0, 400)
        if (/\b(openapi|swagger)\s*["']?\s*:/.test(head)) out.push(posix(relative(dir, p)))
      }
    }
  }
  walk(dir)
  return out
}

/** the classes a class injects: `inject(X)` anywhere in it, and its constructor's parameter types */
function injectsOf(/** @type {any} */ cls) {
  /** @type {Set<string>} */ const out = new Set()
  const walk = (/** @type {any} */ n) => {
    if (!n || typeof n !== 'object') return
    if (Array.isArray(n)) return n.forEach(walk)
    if (n.type === 'CallExpression' && n.callee?.type === 'Identifier' && n.callee.name === 'inject' && n.arguments[0]?.type === 'Identifier') out.add(n.arguments[0].name)
    if (n.type === 'MethodDefinition' && n.kind === 'constructor')
      for (const p of n.value.params) {
        const t = (p.type === 'TSParameterProperty' ? p.parameter : p).typeAnnotation?.typeAnnotation?.typeName?.name
        if (t) out.add(t)
      }
    for (const k in n) if (k !== 'parent' && n[k] && typeof n[k] === 'object') walk(n[k])
  }
  walk(cls.body)
  return out
}

/** a component's `providers: [...]` (class names and `{ provide: X }` keys) */
function providersOf(/** @type {any} */ meta) {
  const list = meta?.properties?.find((/** @type {any} */ p) => p.key?.name === 'providers')?.value
  if (list?.type !== 'ArrayExpression') return []
  return list.elements.map((/** @type {any} */ e) => (e.type === 'Identifier' ? e.name : e.type === 'ObjectExpression' ? e.properties.find((/** @type {any} */ p) => p.key?.name === 'provide')?.value?.name : null)).filter(Boolean)
}

/**
 * @typedef {{ id: string, kind: 'store' | 'api' | 'provide-inject' | 'token' | 'inline' | 'interceptor', safe: boolean, title: string, files: string[], detail: any }} Proposal
 * @param {string} dir
 */
export function mapAngular(dir) {
  const src = sourceRoot(dir)
  const project = indexProject(src)
  project.singletons = new Map([...project.classes.values()].filter((c) => c.kind === 'service').map((c) => [camel(c.name), c.name]))
  const streams = serviceStreams(project)
  const rel = (/** @type {string} */ f) => posix(relative(dir, f))
  /** @type {Map<string, { name: string, file: string, root: boolean, states: string[], requests: string[], injectedBy: string[], providedBy: string[] }>} */ const services = new Map()
  for (const c of project.classes.values())
    if (c.kind === 'service') {
      const s = /** @type {any} */ (streams.get(c.name))
      services.set(c.name, { name: c.name, file: rel(c.file), root: c.root, states: [...s.states.keys()], requests: [...s.requests], injectedBy: [], providedBy: [] })
    }
  /** @type {{ id: string, file: string, name: string, kind: string, injects: string[], providers: string[] }[]} */ const classes = []
  for (const c of project.classes.values()) {
    const id = `${rel(c.file)}#${c.name}`
    const injects = [...injectsOf(c.node)].filter((n) => services.has(n) || /Token$|TOKEN|^[A-Z_]+$/.test(n))
    const providers = c.kind === 'component' ? providersOf(c.meta) : []
    classes.push({ id, file: rel(c.file), name: c.name, kind: c.kind, injects, providers })
    for (const n of injects) services.get(n)?.injectedBy.push(id)
    for (const n of providers) services.get(n)?.providedBy.push(id)
  }
  // injection tokens and interceptors: by their declarations
  /** @type {{ name: string, file: string, factory: boolean }[]} */ const tokens = []
  /** @type {string[]} */ const interceptors = []
  for (const [file, { text }] of project.parsed) {
    for (const m of text.matchAll(/export const ([\w$]+)\s*=\s*new InjectionToken\b[^(]*\(([^;]*)\)/g)) tokens.push({ name: m[1], file: rel(file), factory: /\bfactory\s*:/.test(m[2]) })
    if (/HttpInterceptorFn|implements HttpInterceptor\b/.test(text)) interceptors.push(rel(file))
  }
  const specs = openapiSpecs(dir)
  /** @type {Proposal[]} */ const proposals = []
  for (const s of services.values()) {
    if (s.providedBy.length) {
      proposals.push({ id: `provide-inject:${s.name}`, kind: 'provide-inject', safe: true, title: `${s.name} is provided by ${s.providedBy.map((p) => p.split('#')[1]).join(', ')} → \`provide(${s.name}, new ${s.name}())\` there, \`inject(${s.name})\` below`, files: [s.file, ...s.providedBy.map((p) => p.split('#')[0])], detail: { service: s.name, providers: s.providedBy } })
      continue
    }
    if (s.states.length) proposals.push({ id: `store:${s.name}`, kind: 'store', safe: true, title: `${s.name} holds state (${s.states.join(', ')}) → a store module: its BehaviorSubjects signals, what derives from them computed, one instance for the app`, files: [s.file], detail: { service: s.name, states: s.states, readers: s.injectedBy } })
    else if (s.requests.length)
      proposals.push(
        specs.length
          ? { id: `api:${s.name}`, kind: 'api', safe: false, title: `${s.name} is requests only (${s.requests.join(', ')}) → \`qatjs api ${specs[0]}\` writes a typed client for them (review: its names are the spec's)`, files: [s.file, specs[0]], detail: { service: s.name, requests: s.requests, spec: specs[0] } }
          : { id: `api:${s.name}`, kind: 'api', safe: true, title: `${s.name} is requests only (${s.requests.join(', ')}) → an API module: each method a promise, \`load\`/\`mutate\` in the components`, files: [s.file], detail: { service: s.name, requests: s.requests } },
      )
    else if (s.injectedBy.length === 1 && !s.requests.length) proposals.push({ id: `inline:${s.name}`, kind: 'inline', safe: false, title: `${s.name} holds nothing and only ${s.injectedBy[0].split('#')[1]} injects it → its functions in ${s.injectedBy[0].split('#')[1]} (review: it may be meant for more)`, files: [s.file, s.injectedBy[0].split('#')[0]], detail: { service: s.name, reader: s.injectedBy[0] } })
  }
  for (const t of tokens) proposals.push(t.factory ? { id: `token:${t.name}`, kind: 'token', safe: true, title: `The token ${t.name} has a root factory → a module constant, its value`, files: [t.file], detail: { token: t.name } } : { id: `token:${t.name}`, kind: 'token', safe: false, title: `The token ${t.name} → a \`provide\` key: \`provide(${t.name}, value)\` where the app provided it`, files: [t.file], detail: { token: t.name } })
  for (const f of interceptors) proposals.push({ id: `interceptor:${f}`, kind: 'interceptor', safe: false, title: `An HTTP interceptor (${f}) → \`http.base\` / \`http.headers\` in qat-migrate/http.js, or a wrapper of \`http.request\``, files: [f], detail: { file: f } })
  return { root: dir, services, classes, tokens, interceptors, specs, proposals }
}

/** the map as Markdown, with a Mermaid graph of who injects what */
export function mapAngularMarkdown(/** @type {ReturnType<typeof mapAngular>} */ m) {
  const comps = m.classes.filter((c) => c.kind === 'component').length
  const L = [`# DI graph of ${posix(m.root).replace(/^.*\//, '')}`, '', `${comps} components, ${m.services.size} services (${[...m.services.values()].filter((s) => s.root).length} root), ${m.tokens.length} tokens, ${m.interceptors.length} interceptors${m.specs.length ? `, OpenAPI: ${m.specs.join(', ')}` : ''}. Proposals: ${m.proposals.length} (${m.proposals.filter((p) => p.safe).length} safe: \`qatjs migrate --apply-map\`).`, '']
  for (const p of m.proposals) L.push(`- ${p.safe ? '**safe** ' : ''}${p.title} — ${p.files.map((f) => `[${f}](${f})`).join(', ')}`)
  const node = (/** @type {string} */ id) => id.replace(/[^A-Za-z0-9_]/g, '_')
  L.push('', '```mermaid', 'graph LR')
  for (const s of m.services.values()) L.push(`  ${node(s.name)}[("${s.name}${s.states.length ? ' · state' : ''}${s.requests.length ? ' · http' : ''}")]`)
  for (const c of m.classes) {
    if (c.kind === 'service' || (!c.injects.length && !c.providers.length)) continue
    L.push(`  ${node(c.id)}["${c.name}"]`)
    for (const s of c.injects) if (m.services.has(s)) L.push(`  ${node(s)} -. inject .-> ${node(c.id)}`)
    for (const s of c.providers) L.push(`  ${node(c.id)} -- provides --> ${node(s)}`)
  }
  for (const c of m.classes) if (c.kind === 'service') for (const s of c.injects) if (m.services.has(s)) L.push(`  ${node(s)} -. inject .-> ${node(c.name)}`)
  L.push('```', '')
  return L.join('\n')
}

/** the map as JSON */
export function mapAngularJSON(/** @type {ReturnType<typeof mapAngular>} */ m) {
  return { schema: 1, framework: 'angular', services: [...m.services.values()], classes: m.classes, tokens: m.tokens, interceptors: m.interceptors, openapi: m.specs, proposals: m.proposals }
}
