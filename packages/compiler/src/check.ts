/**
 * Project-level checks (`qatjs check`): compile every file, then validate component usages across
 * files — events, `bind:` and `ref` on components against the child's `emits`/`expose` (SPEC §6) —
 * and, when the route table names render modes, the server/client boundary (modes.ts).
 */
import type { CompileOptions } from './context'
import { type Diagnostic, diag } from './diagnostics'
import { type EnvNames, checkEnv } from './env'
import { checkPolicy } from './policy'
import { type CompileResult, compile } from './index'
import { moduleCandidates, moduleEdges } from './boundary'
import { hasServerRoutes, isRoutesFile, renderModeDiagnostics, routeTables } from './modes'
import { audienceDiagnostics } from './audience'
import { moduleBundleFacts } from './facts'
import { secretDiagnostics, usesSecrets } from './secrets'

export interface CheckOptions {
  /** package.json#qat.lint */
  lint?: CompileOptions['lint']
  /** the project's global styles and Tailwind: enables the class and token checks */
  styles?: CompileOptions['styles']
  /** reads files the sources import (component stylesheets of .tsx files) */
  readFile?: CompileOptions['readFile']
  /**
   * the app's other modules (`.js`, `.ts`: the route table, stores, helpers), path → source: the
   * render-mode checks follow imports through them, and `env` checks them
   */
  modules?: Record<string, string>
  /**
   * the .env variables: QX-ENV-UNKNOWN and QX-ENV-PRIVATE in every compiled file and every module
   * the browser loads (as `qatjs dev` and `qatjs compress` report them)
   */
  env?: EnvNames
  /** the catalogs' keys per locale: QX-I18N-MISSING-KEY and QX-I18N-BARE-TEXT */
  i18n?: import('./i18n').I18nKeys
  /** the permissions policy.json declares: QX-POLICY-UNKNOWN in components and modules */
  policy?: readonly string[]
  /** `--strict-secrets` (13.1): where a secret goes unverified is an error, not a warning */
  strictSecrets?: boolean
  /** the app's entry modules (index.html's module scripts), as keys of `modules` */
  entries?: string[]
  /**
   * the mode of a page without a literal `mode` (the toolchain passes `QAT_MODE`, as `qatjs compress`
   * reads it; absent: client): the render-mode checks use each page's effective mode (routeMode)
   */
  mode?: string | null
  /** the render-mode checks report a fault in a shared file for every route it reaches, not once (`mode: 'auto'` asks so) */
  perRoute?: boolean
}

const dirname = (f: string) => (f.includes('/') ? f.slice(0, f.lastIndexOf('/')) : '.')
function resolve(from: string, spec: string): string {
  const parts = (dirname(from) + '/' + spec).split('/')
  const out: string[] = []
  for (const p of parts) {
    if (p === '..') out.pop()
    else if (p !== '.' && p !== '') out.push(p)
  }
  return (from.startsWith('/') ? '/' : '') + out.join('/')
}

/** check a set of files (path → source); returns all diagnostics, sorted by file and position */
export function check(files: Record<string, string>, options: CheckOptions = {}): Diagnostic[] {
  const modules = options.modules ?? {}
  // render modes: only when a route table names one (an all-client app does no more work than before)
  const tables = routeTables(modules, options.mode)
  const server = hasServerRoutes(tables, options.mode)
  const results = new Map<string, CompileResult>()
  for (const [file, src] of Object.entries(files))
    results.set(file, compile(src, { filename: file, lint: options.lint, styles: options.styles, readFile: options.readFile, env: options.env, policy: options.policy, i18n: options.i18n, ...(server ? { boundary: true, graph: true } : {}) }))
  const out: Diagnostic[] = []
  for (const [file, r] of results) {
    out.push(...r.diagnostics)
    for (const use of r.meta.usages) {
      const imp = r.meta.imports.find((i) => i.specifiers.some((s) => s.local === use.name))
      if (!imp || !imp.source.startsWith('.')) continue
      const target = [resolve(file, imp.source), resolve(file, imp.source) + '.qx'].find((f) => results.has(f))
      if (!target) continue
      const exported = imp.specifiers.find((s) => s.local === use.name)!.imported
      const child = results.get(target)!.meta.components.find((c) => c.exported === exported)
      if (!child) continue
      const src = files[file]
      // reported on the attribute
      const at = (code: string, key: string, args: Record<string, string>) => {
        const a = use.attrs.find((x) => x.key === key) ?? use
        out.push(diag(code, src, file, a.start, a.end, { component: use.name, file: target, ...args }))
      }
      for (const ev of use.events)
        if (!child.forwards && (!child.hasEmits || (child.emits && !child.emits.has(ev)))) at('QX-EVENT-UNDECLARED', 'on:' + ev, { name: ev })
      for (const b of use.binds)
        if (!child.hasEmits || (child.emits && !child.emits.has('update:' + b))) at('QX-BIND-UNDECLARED', 'bind:' + b, { name: b })
      if (use.ref && !child.hasExpose) at('QX-REF-NO-EXPOSE', 'ref', {})
    }
  }
  // env in the plain modules the browser loads: those the components, the route tables and the
  // entries import (a Node script next to the app may read what it likes)
  if (options.env) for (const file of browserModules(files, modules, results, options.entries ?? [])) out.push(...checkEnv(modules[file], file, options.env))
  if (options.policy) for (const [file, src] of Object.entries(modules)) out.push(...checkPolicy(src, file, options.policy))
  if (tables.length) {
    const compiled = new Map([...results].map(([f, r]) => [f, { boundary: r.meta.boundary, graph: r.meta.graph, components: r.meta.components }]))
    out.push(...renderModeDiagnostics({ sources: { ...modules, ...files }, tables, mode: options.mode, compiled, lint: options.lint, perRoute: options.perRoute }))
  }
  // audience builds: a link from what one audience's build ships to a route it does not have
  if (Object.entries(modules).some(([f, src]) => isRoutesFile(f) && /\baudience\s*:/.test(src))) {
    const graph = new Map<string, { imports: string[]; facts: import('./facts').BundleFacts | null }>()
    for (const [f, r] of results) graph.set(f, { imports: [...r.meta.imports.map((i) => i.source), ...(r.meta.facts?.dynamic ?? [])], facts: r.meta.facts ?? null })
    for (const [f, src] of Object.entries(modules)) {
      const facts = moduleBundleFacts(f, src)
      graph.set(f, { imports: [...moduleEdges(f, src).map((e) => e.spec), ...(facts?.dynamic ?? [])], facts })
    }
    out.push(...audienceDiagnostics({ sources: { ...modules, ...files }, modules: graph, entries: options.entries ?? [], lint: options.lint }))
  }
  // secrets (13.1): where each one flows, across the app's modules — only when the app has one
  const all = { ...modules, ...files }
  if (usesSecrets(all)) out.push(...secretDiagnostics(all, { lint: options.lint, strict: options.strictSecrets }))
  return out.sort((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : a.start - b.start))
}

/** the plain modules reachable from the compiled files, the route tables and the entries */
function browserModules(files: Record<string, string>, modules: Record<string, string>, results: Map<string, CompileResult>, entries: string[]): string[] {
  const seen = new Set<string>()
  const todo = [...Object.keys(files), ...Object.keys(modules).filter(isRoutesFile), ...entries]
  while (todo.length) {
    const f = todo.pop()!
    if (seen.has(f)) continue
    seen.add(f)
    const specs = results.has(f) ? (results.get(f)!.meta.boundary?.edges ?? results.get(f)!.meta.imports.map((i) => ({ spec: i.source }))) : f in modules ? moduleEdges(f, modules[f]) : []
    for (const { spec } of specs) {
      if (!spec.startsWith('.')) continue
      const t = moduleCandidates(resolve(f, spec.split('?')[0])).find((c) => c in modules || c in files)
      if (t && !seen.has(t)) todo.push(t)
    }
  }
  return [...seen].filter((f) => f in modules)
}
