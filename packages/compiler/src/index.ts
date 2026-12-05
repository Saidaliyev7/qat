/**
 * @qatjs/compiler — compiles `.qx` (SPEC.md) to readable ESM with a source map.
 *
 * Pipeline: scan (same-length placeholders for .qx syntax) → oxc parse → block restructuring →
 * scope analysis → script transforms (macros, references, lints, TS erasure) → JSX codegen → print
 * (edit-based, so untouched code is copied verbatim) → source map.
 */
import { parseSync } from 'oxc-parser'
import { dirname, readFile, resolve, stripTypes } from './platform'
import { parse, settle, unsettle } from './ast'
import { type ComponentGraph, reactiveGraph } from './graph'
import { type ComponentMeta, type CompileOptions, type ContentIR, Ctx, ENTRY, type Invariant, type MacroIR, RESERVED, type TemplateIR } from './context'
import { hash, scopeCSS } from './css'
import { type Diagnostic, DIAGNOSTICS, diag, toJSON } from './diagnostics'
import { assignBlockRoles, transformJSX } from './jsx'
import { transformScript } from './macros'
import { type Code, Printer, type SourceMap, gen, sourceMap } from './printer'
import { type ScanResult, scan } from './scan'
import { analyze } from './scope'
import { isTsx, lowerControlFlow, tsxTargets } from './tsx'
import { checkStyles, indexCSS } from './styles'
import { envDiagnostics } from './env'
import { policyDiagnostics } from './policy'
import { i18nDiagnostics, stripI18nIgnore } from './i18n'
import { bridgeImports } from './bridge'
import { checkA11y, checkForKeyFocus } from './a11y'
import { checkScenarios } from './scenario'
import { type BoundaryFacts, boundaryFacts, knownImport } from './boundary'
import { defaultName } from './modes'
import { type BundleFacts, bundleFacts } from './facts'
import type { Node } from './ast'
import { type FileGraph, collectSites, programGraph } from './program'

export { DIAGNOSTICS, RESERVED, ENTRY, toJSON, hash }
export { render as renderDiagnostic } from './diagnostics'
export { AZ as DIAGNOSTICS_AZ } from './messages-az'
export { check, type CheckOptions } from './check'
export { qx2tsx, QX_ENV, type Shadow, type CodeMapping } from './qx2tsx'
export { isTsx, TSX_TARGETS } from './tsx'
export { reactAttr } from './react-names'
export { compileRoutes, parseSize, type RouteInfo, type RoutesResult } from './routes'
export { coldStores, vaultStores, versionStores } from './cold'
export { usesVault, vaultInShell, vaultPage } from './vault'
export { secretDiagnostics, secretFlows, usesSecrets, type SecretFlow, type SecretOptions } from './secrets'
export { declaredTokens, focusRingRemoved, indexCSS, tokensUnknown, type CssIndex, type ProjectStyles } from './styles'
export { checkEnv, envUses, type EnvNames } from './env'
export { checkPolicy, nearest, policyUses } from './policy'
export { tUses, type I18nKeys } from './i18n'
export { BROWSER_GLOBALS, MODULE_EXTENSIONS, moduleCandidates, moduleEdges, moduleFacts, type BoundaryFacts, type DomUse, type GlobalState, type Interactive, type LoadPolicy, type ModuleEdge, type ServerPlace } from './boundary'
export { SERVER_MODES, renderModeDiagnostics, routeTables, type RouteTable } from './modes'
export { RENDER_MODES, routeMode, type RouteSite } from './routes'
export { bundleFacts, moduleBundleFacts, type BundleFacts, type CallFact, type Constant, type LinkFact, type MessageFact } from './facts'
export { audienceDiagnostics, audienceLinkDiagnostic, audienceTable, audienceTables, audienceValueDiagnostics, brokenLink, inAudience, linkTargets, stripAudience, type AudienceInput, type AudiencePage, type AudienceTable } from './audience'
export { summary as graphSummary, type ComponentGraph, type Reactive, type Reader, type ReaderKind } from './graph'
export { appSpec, moduleGraph, routesGraph, type Domain, type EdgeKind, type Endpoint, type FileEdge, type FileGraph, type FileNode, type NodeKind, type Ref, type Span } from './program'
export { layout, type QxLayout, type BlockTag, type Modifier, type StyleBlock } from './layout'
export type { CompileOptions, ComponentMeta, ContentIR, Diagnostic, MacroIR, SourceMap, TemplateIR }

export interface CompileResult {
  /** the compiled module ('' when there are errors) */
  code: string
  map: SourceMap | null
  diagnostics: Diagnostic[]
  /** scoped CSS of the file's <style>, if any */
  css: string | null
  meta: {
    components: ComponentMeta[]
    /** import specifiers of the file, and the local names imported from each */
    imports: { source: string; specifiers: { local: string; imported: string }[]; start: number; end: number }[]
    /** components used in JSX: local name → occurrences with attributes, for cross-file checks */
    usages: { name: string; start: number; end: number; events: string[]; binds: string[]; ref: boolean; attrs: { key: string; start: number; end: number }[] }[]
    /** with `graph: true`: what each state, derived, load and prop of each component is read by */
    graph?: ComponentGraph[]
    /** with `boundary: true`: what matters when a route renders the file on the server (`qatjs check`) */
    boundary?: BoundaryFacts
    /** D329: `x.field()` in a function beside the JSX, `x` read as its value there: the `()` from `start` to `end` (`qatjs upgrade`) */
    beside?: { name: string; member: string; source: string | null; start: number; end: number }[]
    /** what `qatjs compress` reads beyond imports: package calls with constant arguments, `t()` keys, links (facts.ts) */
    facts?: BundleFacts
    /** the file's `invariant()` rules, when it has any (9c B6: what `qatjs check --explore` reports on) */
    invariants?: Invariant[]
    /** 10b B6: each `derived` collection chain — whether it runs in delta mode, and why (`qatjs check --suggest`) */
    incremental?: { name: string; line: number; col: number; applied: boolean; reason: string }[]
    /** with `ir: true`: each template as data — its HTML and its operations in the order they run (D347) */
    ir?: TemplateIR[]
    /** with `ir`: each macro's site as data — what was declared, called, read and written, and the form it took */
    macros?: MacroIR[]
    /** the Phase 10a output optimizations this file used, when any (the do-not-touch gate's list) */
    optimized?: string[]
    /** 10b B1: the imported components loaded on first render (the plan's `deferred`) */
    deferred?: string[]
    /** 10b B2: each `static()` — its id, its function's code, the imports it reads — for the toolchain to run */
    statics?: { id: string; code: string; imports: { local: string; imported: string; source: string }[]; line: number }[]
    /** with `program: true`: the file's program graph (program.ts; the toolchain joins the files into graph.json) */
    program?: FileGraph
  }
}


/**
 * The passes' diagnostics in the order of the source (D349): by where each starts, then where it
 * ends, then its code and its words — whatever order the passes found them in. A reader goes down
 * the file once, and the order is no longer a fact about the compiler's inside. (The scanner's and
 * the parser's come first, as found: there the cause stands before what follows from it.)
 */
const inSourceOrder = (a: Diagnostic, b: Diagnostic) =>
  a.start - b.start || a.end - b.end || (a.code < b.code ? -1 : a.code > b.code ? 1 : a.message < b.message ? -1 : a.message > b.message ? 1 : 0)

/** the boundary facts of a compiled file: macros and qat imports are known by the compile */
function fileBoundary(ctx: Ctx): BoundaryFacts {
  const known = (c: Node) => {
    if (c.type !== 'Identifier') return null
    const t = ctx.target(c)
    if (t) return t
    const b = ctx.info.refs.get(c)
    return b === null ? (c.name === 'static' ? 'static' : null) : knownImport(b)
  }
  const components = new Map([...ctx.components].map(([fn, m]) => [fn, m.name === 'default' ? defaultName(ctx.file) : m.name]))
  // (.tsx: `mount` is an import from qat, when there is one)
  const mount = ctx.tsx ? ([...ctx.tsx].find(([, name]) => name === 'mount')?.[0].name ?? null) : 'mount'
  return { ...boundaryFacts({ program: ctx.program, info: ctx.info, src: ctx.src, known, components, mount }), pure: [...ctx.pure].map((fn) => components.get(fn)!) }
}

export function compile(source: string, options: CompileOptions = {}): CompileResult {
  try {
    return compileFile(source, options)
  } finally {
    unsettle()
  }
}

function compileFile(source: string, options: CompileOptions): CompileResult {
  // (a recording build's path names graph ids: one module path on every OS, `/` and not `\\`, 14 D)
  if (options.record?.includes('\\')) options = { ...options, record: options.record.replaceAll('\\', '/') }
  const file = options.filename ?? 'input.qx'
  // .tsx/.jsx (additions §3): standard TSX, no .qx syntax to scan
  const tsx = isTsx(file)
  const scanned: ScanResult = tsx ? { code: source, blocks: new Map(), styles: [], modifiers: new Map(), diagnostics: [], rootBlocks: new Set() } : scan(source, file)
  const parsed = parse(source, scanned, file)
  const early = [...scanned.diagnostics, ...parsed.diagnostics]
  const empty: CompileResult['meta'] = { components: [], imports: [], usages: [] }
  if (early.some((d) => d.severity === 'error')) return { code: '', map: null, diagnostics: early, css: null, meta: empty }

  const program = parsed.program
  lowerControlFlow(program, source, file, tsx, early)
  settle(program)
  const info = analyze(program)
  const facts = bundleFacts(program)
  // the printer copies from the source with <style> blanked (block tags and modifiers only occur
  // inside JSX, which codegen replaces)
  let printSrc = source
  for (const st of scanned.styles) printSrc = printSrc.slice(0, st.start) + source.slice(st.start, st.end).replace(/[^\n]/g, ' ') + printSrc.slice(st.end)
  const printer = new Printer(printSrc, program)
  const ctx = new Ctx(source, file, program, info, printer, options, scanned, tsx ? tsxTargets(program, info) : null)
  let css: string | null = null
  let cssAt = 0
  /** the file's own stylesheet, for the class/token checks, and where its offsets are reported */
  let local: { text: string; at: (o: number, n: number) => { start: number; end: number } } | null = null
  // the scope attribute depends on the component's path, not its extension: card.qx and card.tsx agree
  const scopeAttr = () => 'q-' + hash((options.scopeKey ?? file).replace(/\.(qx|[jt]sx)$/, ''))
  if (scanned.styles.length) {
    const st = scanned.styles[0]
    ctx.scopeAttr = scopeAttr()
    css = scopeCSS(source.slice(st.contentStart, st.contentEnd), ctx.scopeAttr, st.attrs.scope === 'native')
    cssAt = st.start
    local = { text: source.slice(st.contentStart, st.contentEnd), at: (o, n) => ({ start: st.contentStart + o, end: st.contentStart + o + n }) }
  }
  // .tsx: import './card.css' with { scope: 'component' } is the file's scoped stylesheet
  if (tsx)
    for (const s of program.body as any[]) {
      if (s.type !== 'ImportDeclaration' || !s.attributes?.some((a: any) => (a.key.name ?? a.key.value) === 'scope' && a.value.value === 'component')) continue
      const path = resolve(dirname(file), String(s.source.value))
      let text: string | undefined
      try {
        text = options.readFile ? options.readFile(path) : readFile(path)
      } catch {
        text = undefined
      }
      if (text === undefined) {
        ctx.error('QX-STYLE-IMPORT', s.source, { path: String(s.source.value) })
        continue
      }
      ctx.scopeAttr = scopeAttr()
      css = scopeCSS(text, ctx.scopeAttr, false)
      cssAt = s.start
      local = { text, at: () => ({ start: s.source.start, end: s.source.end }) }
      printer.replace(s, '')
      break
    }

  assignBlockRoles(ctx)
  const components = transformScript(ctx)
  // dev and recording builds (§6.3): handlers and bound nodes are named by their graph ids, which
  // the JSX output passes to `hot.h`/`hot.d` (the graph of the same analysis; nothing else changes)
  if (ctx.instrumented && !ctx.diagnostics.some((d) => d.severity === 'error')) programGraph(ctx, facts.dynamic, (ctx.idsAt = new Map()))
  // (i18n-ignore marks text for QX-I18N-BARE-TEXT; it is not an attribute of the page)
  if (options.i18n) for (const d of i18nDiagnostics(program, source, file, options.i18n)) ctx.report(d)
  stripI18nIgnore(program)
  transformJSX(ctx, components)
  bridgeImports(ctx)
  checkA11y(ctx)
  checkForKeyFocus(ctx)
  checkScenarios(ctx)
  checkStyles(ctx, local && indexCSS(local.text), local?.at ?? (() => ({ start: 0, end: 0 })), options.styles)
  if (options.env) ctx.diagnostics.push(...envDiagnostics(program, source, file, options.env))
  if (options.policy) ctx.diagnostics.push(...policyDiagnostics(program, source, file, options.policy))
  const boundary = options.boundary ? fileBoundary(ctx) : undefined
  // the whole file, not just the program's range (which starts at the first token)
  const body = printer.slice(0, source.length, program)

  // header: auto-imports (D2), hoisted templates, styles
  const header: Code = []
  const used = body.map((p) => p.text).join('') + ctx.hoisted.join('\n')
  // (entries in a fixed order — the core first, then by name — not in order of first use, so the
  // same program written in .qx or .tsx imports the same way)
  const entries = [...ctx.imports].sort(([a], [b]) => (a === ENTRY.core ? -1 : b === ENTRY.core ? 1 : a < b ? -1 : a > b ? 1 : 0))
  for (const [entry, names] of entries) {
    const list = [...names]
      // (the end of the name by what follows it, not `\b`: after a `$` and before `(` there is no word boundary, and an import written `signal as sig$` went, D345)
      .filter(([, local]) => new RegExp(`(^|[^\\w$.])${local.replace(/\$/g, '\\$')}(?![\\w$])`).test(used))
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([name, local]) => (name === local ? name : `${name} as ${local}`))
    if (list.length) header.push(gen(`import { ${list.join(', ')} } from '${entry}'\n`, 0))
  }
  for (const entry of ctx.sideEffectImports) header.push(gen(`import '${entry}'\n`, 0))
  // dev: the sheet is added by script, so a url() relative to the file would be read against the
  // page's address — written from the root instead (`cssBase`, the file's folder as a URL), D346
  if (css !== null && options.cssBase)
    css = css.replace(/url\(\s*(['"]?)([^'")]+)\1\s*\)/g, (m, q: string, u: string) => (/^(data:|[a-z][\w+.-]*:|\/|#)/i.test(u) ? m : `url(${q}${new URL(u, 'http://q' + options.cssBase).pathname}${u.includes('#') ? u.slice(u.indexOf('#')) : ''}${q})`))
  const register = css !== null && !options.extractCss
  // dev: the HMR client registers the sheet, so an edit to <style> replaces it in place
  if (register && options.hmr) header.push(gen(`import { hot as _hot$css } from '/@qatjs/hmr.js'\n`, 0))
  else if (register) header.push(gen(`import { css as _css$ } from '${ENTRY.style}'\n`, 0))
  for (const h of ctx.hoisted) header.push(gen(h + '\n', 0))
  if (register) header.push(gen(`${options.hmr ? '_hot$css.css' : '_css$'}(${JSON.stringify(ctx.scopeAttr)}, ${JSON.stringify(css)})\n`, cssAt))
  // the blanked <style> region keeps only its newlines (pieces are split so the map stays exact)
  // (and the braces of a comment that stood among the roots: the scanner took them, the source has them)
  const cut = [...scanned.styles, ...(scanned.gone ?? []).map((at) => ({ start: at, end: at + 1 }))].sort((a, b) => a.start - b.start)
  const code: Code = [...header, ...withoutStyle(body, cut)]
  let text = code.map((p) => p.text).join('')
  const diagnostics = [...early, ...ctx.diagnostics.sort(inSourceOrder)]

  // safety net: erase any TypeScript the printer did not (class modifiers, …), keeping positions
  // (with errors the output is discarded: no point reporting what they broke)
  if (!diagnostics.some((d) => d.severity === 'error') && parseSync('out.js', text, { lang: 'js' }).errors.length) {
    try {
      text = stripTypes(text)
    } catch (e) {
      diagnostics.push(diag('QX-TS-UNSUPPORTED', source, file, 0, 0, { what: String((e as Error).message).split('\n')[0] }))
    }
  }

  const meta: CompileResult['meta'] = {
    components: [...ctx.components.values()],
    imports: importsOf(program),
    usages: usagesOf(ctx),
    ...(options.graph ? { graph: reactiveGraph(ctx) } : {}),
    ...(boundary ? { boundary } : {}),
    facts,
    ...(ctx.invariants.length ? { invariants: ctx.invariants } : {}),
    ...(ctx.besideCalls.length ? { beside: ctx.besideCalls } : {}),
    ...(ctx.incremental.length ? { incremental: ctx.incremental } : {}),
    ...(ctx.optimized.size ? { optimized: [...ctx.optimized].sort() } : {}),
    ...(options.ir ? { ir: ctx.templates, macros: ctx.macros } : {}),
    ...(ctx.deferredUsed.size ? { deferred: [...ctx.deferredUsed].sort() } : {}),
    ...(ctx.statics.length ? { statics: ctx.statics } : {}),
    ...(options.program && !diagnostics.some((d) => d.severity === 'error') ? { program: programGraph(ctx, facts.dynamic) } : {}),
  }
  const failed = diagnostics.some((d) => d.severity === 'error')
  return {
    code: failed && !(options as any).keepOnError ? '' : text,
    map: failed ? null : sourceMap(code, source, file, file + '.js'),
    diagnostics,
    css,
    meta,
  }
}

function withoutStyle(body: Code, styles: { start: number; end: number }[]): Code {
  if (!styles.length) return body
  const out: Code = []
  for (const p of body) {
    if (!('orig' in p)) {
      out.push(p)
      continue
    }
    let piece = p
    for (const st of styles) {
      const a = Math.max(st.start, piece.orig)
      const b = Math.min(st.end, piece.orig + piece.text.length)
      if (a >= b) continue
      const cut1 = a - piece.orig
      const cut2 = b - piece.orig
      if (cut1) out.push({ text: piece.text.slice(0, cut1), orig: piece.orig })
      out.push(gen(piece.text.slice(cut1, cut2).replace(/[^\n]/g, ''), a))
      piece = { text: piece.text.slice(cut2), orig: b }
    }
    if (piece.text) out.push(piece)
  }
  return out
}

function importsOf(program: any): CompileResult['meta']['imports'] {
  return program.body
    .filter((s: any) => s.type === 'ImportDeclaration')
    .map((s: any) => ({
      source: String(s.source.value),
      specifiers: s.specifiers.map((x: any) => ({
        local: x.local.name,
        imported: x.type === 'ImportDefaultSpecifier' ? 'default' : x.type === 'ImportNamespaceSpecifier' ? '*' : (x.imported.name ?? x.imported.value),
      })),
      start: s.start,
      end: s.end,
    }))
}

/** the components used in JSX, from the compile's one walk of its tree (program.ts) */
function usagesOf(ctx: Ctx): CompileResult['meta']['usages'] {
  return collectSites(ctx).usages
}
