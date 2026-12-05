/** Shared compile state: printer, scopes, auto-imports, hoisted templates, diagnostics. */
import type { Node } from './ast'
import type { Diagnostic, FixSpec, Phrase } from './diagnostics'
import { diag, ignoredAt } from './diagnostics'
import { defaultName } from './modes'
import { type Code, Printer, gen } from './printer'
import type { ScanResult } from './scan'
import type { Binding, ScopeInfo } from './scope'

/** Reserved compiler globals in .qx/.qx.ts files (fix prompt B5). */
/** Phase 10a's output optimizations: (e) snapshot, (c) selector, (d) one effect per element, (a) const state, (f) cross-component constancy, (b) inline derived */
export type Optimization = 'snapshot' | 'selector' | 'effects' | 'constState' | 'constProps' | 'inlineDerived' | 'deferred' | 'static' | 'incremental'

export const RESERVED = [
  'state', 'derived', 'load', 'effect', 'watch', 'mount', 'unmount', 'idle', 'visible', 'resize', 'lazy', 'emits', 'emit', 'expose',
  'provide', 'inject', 'raw', 'shallow', 'ref', 'untrack', 'batch', 'defer', 'transition', 'invariant', 'static',
] as const
export const RESERVED_SET = new Set<string>(RESERVED)
/** unbound names in .qx that the compiler replaces (macros and built-in components): not user names */
const BUILTIN_GLOBALS = new Set<string>([...RESERVED, 'Portal', 'Dynamic', 'define', 'entries', 'chunked'])
/** reserved for later phases */
export const NOT_AVAILABLE = new Set(['visible', 'resize', 'lazy'])

/** runtime entry points (DECISIONS D1/D2) */
export const ENTRY = {
  core: '@qatjs/core',
  deep: '@qatjs/core/deep',
  collections: '@qatjs/core/deep/collections',
  boundary: '@qatjs/core/boundary',
  transition: '@qatjs/core/transition',
  element: '@qatjs/core/element',
  props: '@qatjs/core/props',
  spread: '@qatjs/core/spread',
  portal: '@qatjs/core/portal',
  dynamic: '@qatjs/core/dynamic',
  style: '@qatjs/core/style',
  schedule: '@qatjs/core/schedule',
  load: '@qatjs/load',
  events: '@qatjs/core/events',
  delta: '@qatjs/core/collections/delta',
} as const

/** an `invariant(cond, message)` rule of the file (9c B6) */
export interface Invariant {
  /** the component it is written in, or null at module scope (a store's rule) */
  component: string | null
  message: string
  /** the condition as written */
  expr: string
  line: number
  col: number
  /** what the condition reads that the explorer does not model (QX-INVARIANT-UNMODELED): its source text */
  unmodeled: string[]
}

/** a template as data (`compile(…, { ir: true })`, D347): what the compiled code does, without the code */
/**
 * A macro's site (the IR, stage 4: D350): a declaration (`state`, `derived`, `load`, `emits`), a
 * call (`effect`, `watch`, `mount`, `unmount`, `idle`, `provide`, `inject`, `untrack`, `batch`,
 * `raw`, `ref`, `expose`, `emit`), a `read` or a `write` of a reactive name, an `unwrap` (a name
 * that may hold a signal made elsewhere, read through `u()`).
 */
export interface MacroIR {
  kind: string
  /** the name declared, read or written */
  name?: string
  /**
   * a state: `signal`, `deep`, or `constant` (nobody writes it); a derived: `computed`, `inline`
   * (its body where its one reader stands), `incremental`, `none`; a load: `load` or `live`; a
   * read: a load's field, or `constant`; a write: `set`, `update`, `deep`
   */
  form?: string
  line: number
  col: number
}

/**
 * What stands in a content position (the IR, stage 3: D349) — an insert, a component's children, a
 * branch, a row: nothing, text, an expression, an element (its template), a component, a block, or
 * several of these in their places (`list`).
 */
export interface ContentIR {
  kind: 'none' | 'text' | 'expr' | 'element' | 'component' | 'if' | 'for' | 'switch' | 'try' | 'list'
  /** an expression: it is read again when what it reads changes (false: inserted once) */
  dynamic?: boolean
  /** an element: its template's index in `meta.ir` */
  template?: number
  /** a component: its name as written */
  name?: string
  /** a component: each prop in order, and how it is given — as it is, as a getter, a handler, a two-way binding, a ref, a spread */
  props?: { name: string; how: 'value' | 'getter' | 'event' | 'bind' | 'ref' | 'spread' }[]
  /** a component's children; a list's parts; an {if}'s or a {switch}'s branches, each its content; a {for}'s row; a {try}'s content, then its {catch}'s */
  children?: ContentIR[]
  /** a component: its named slots' content */
  slots?: Record<string, ContentIR>
}

export interface TemplateIR {
  /** the markup cloned for each instance */
  html: string
  svg: boolean
  ops: {
    kind: 'attr' | 'prop' | 'class' | 'style' | 'event' | 'bind' | 'ref' | 'spread' | 'insert' | 'outlet' | 'text' | 'transition' | 'observe'
    /** the attribute, property, event or directive ('' : the node's content) */
    name: string
    /** the node it works on: child indexes from the template's root */
    path: number[]
    /** it runs again when what it reads changes */
    dynamic: boolean
    /** it runs after its element's children's operations */
    after?: 'children'
    /** an `insert`: what stands there, and under it */
    content?: ContentIR
    line: number
    col: number
  }[]
}

export interface ComponentMeta {
  name: string
  /** export name ('default' for a default export), or null */
  exported: string | null
  /** destructured top-level prop names */
  props: string[]
  /** declared events (name → is tuple), null when emits<…>() has a non-literal type */
  emits: Map<string, boolean> | null
  hasEmits: boolean
  hasExpose: boolean
  /** it forwards every event it receives to an element (`on:*={props}`, or props spread onto one): any element event is declared */
  forwards?: boolean
}

export interface CompileOptions {
  /** used in diagnostics, the source map and the style hash */
  filename?: string
  /**
   * what the style hash (the `q-…` scope attribute) is made from, instead of `filename`: `qat
   * compress` gives the path relative to the app, so a build does not depend on where the app is
   */
  scopeKey?: string
  /** also return each template as data (`meta.ir`): its HTML and its operations, in the order they run */
  ir?: boolean
  /** dev: the URL of the file's folder (`/src/pages/`), which the relative url()s of its `<style>` are written from */
  cssBase?: string
  /** also return the components' reactive graph (`meta.graph`: `qatjs explain`, inlay hints) */
  graph?: boolean
  /**
   * also return the file's program graph (`meta.program`: its nodes and edges, with what other files
   * declare as refs — the toolchain joins them into graph.json, additions §6.3). Nothing in the
   * output changes.
   */
  program?: boolean
  /**
   * import sources that are another framework's (Phase 10 B1): a binding from one, used as a JSX tag,
   * is wrapped by its bridge (`vue(X)`, `angular(X)`, `island(X, …)`). The toolchain fills it from
   * the packages' peers and the local Angular components.
   */
  bridges?: Record<string, 'vue' | 'angular' | 'react' | 'react17'>
  /**
   * The output optimizations of Phase 10a, each on unless set to false here — for their gates (the
   * do-not-touch comparison, the model-equivalence test), not for apps: an optimization never
   * changes what the page does.
   */
  optimize?: Partial<Record<Optimization, boolean>>
  /**
   * 10a (f), D280: the components of this file that only call sites `qatjs compress` sees render, by
   * graph id, with the props some site passes a value that may change. Every other prop of theirs
   * is static: read once, never an effect
   */
  staticProps?: Record<string, { dynamic: string[] }>
  /**
   * 10b B1, D284: the imported components this file renders only where nothing is open yet (a closed
   * `{if}`, a component only such places render): `qatjs compress`'s plan. Each is loaded on first
   * render — its module, and its CSS, a chunk of their own — not with the page
   */
  deferred?: string[]
  /**
   * 10b B1, D286: the route-data paths compress left out of this page's (or layout's) seed — read only
   * as an element's innerHTML/textContent. Such a binding falls back to what the element holds: on
   * resume, what the server wrote there
   */
  domData?: string[]
  /**
   * 10b B2, D287: what each `static()` gave when the toolchain ran it, by its id (meta.statics):
   * `code`, a literal; `value`, the value itself when it is a string, number, boolean or null (the
   * branches it chooses fold)
   */
  statics?: Record<string, { code: string; value?: unknown }>
  /** also report the file's share of `qatjs check --unused`: a state nothing writes, `QX-STATE-NEVER-WRITTEN` (D279) */
  unused?: boolean
  /** dev build: extra runtime checks (children inserted once) */
  dev?: boolean
  /**
   * keep `invariant()` rules in the output (default: `dev`): what qatjs dev asserts, qat/test checks
   * and `qatjs check --explore` searches; a build without it drops each call (9c B6)
   */
  invariant?: boolean
  /** the app uses secrets (@qatjs/core/secret, a vault store: 13.1): what the markup shows is revealed there */
  secrets?: boolean
  /** lint settings from package.json#qat.lint, e.g. { 'reactive-arg': 'off' } */
  lint?: Record<string, 'off' | 'warn' | 'error'>
  /** the .env variables: enables QX-ENV-UNKNOWN and QX-ENV-PRIVATE */
  env?: import('./env').EnvNames
  /** the catalogs' keys per locale (locales/*.json): enables QX-I18N-MISSING-KEY and QX-I18N-BARE-TEXT (@qatjs/core/i18n) */
  i18n?: import('./i18n').I18nKeys
  /** the permissions policy.json declares: enables QX-POLICY-UNKNOWN on `can('…')` (@qatjs/policy) */
  policy?: readonly string[]
  /** production build: leave the scoped CSS to the bundler (`result.css`), no runtime registration */
  extractCss?: boolean
  /** dev server: emit hot-reload metadata (calls into /@qatjs/hmr.js) */
  hmr?: boolean
  /**
   * a recording build (`qatjs compress --report`, `qatjs repro`; Phase 8 §6.3): the file's path in the
   * program graph (`src/cart.qx`). The output names its state, loads, forms, handlers and bound
   * nodes by graph id, through `@qatjs/devtools/hot` — the same calls `hmr` makes into the dev client.
   */
  record?: string
  /**
   * 11b B2, D302: where a recording build's `hot` comes from: `@qatjs/core/version/live` for a live build
   * (one that can switch a newer deploy in place); `@qatjs/devtools/hot` by default
   */
  hotFrom?: string
  /** the project's global styles and Tailwind (from `check`): enables QX-CLASS-UNKNOWN and QX-TOKEN-UNKNOWN */
  styles?: import('./styles').ProjectStyles
  /** reads a file imported by the module (`.css` with `{ scope: 'component' }`); default: node:fs */
  readFile?: (path: string) => string | undefined
  /**
   * a build with server-rendered routes (Phase 7): `define()` brings `@qatjs/resume/element`; with
   * `'later'` (a page with `resume: [...]`, or island mode) components are created through
   * `@qatjs/resume/later` and pure ones are marked (`Comp.qp`)
   */
  resume?: boolean | 'later'
  /**
   * also return the file's server/client boundary facts (`meta.boundary`: browser APIs and where
   * they run, interactive syntax, module-scope state, load cache policies), for the render-mode
   * checks of `qatjs check`. Nothing in the output changes.
   */
  boundary?: boolean
}

export class Ctx {
  readonly diagnostics: Diagnostic[] = []
  /** entry → imported name → local name */
  readonly imports = new Map<string, Map<string, string>>()
  readonly sideEffectImports = new Set<string>()
  readonly hoisted: string[] = []
  readonly components = new Map<Node, ComponentMeta>()
  /** the pure components (no state, handlers, effects, loads, context, children; reads only props) */
  readonly pure = new Set<Node>()
  /** identifiers (or shorthand properties) read through `u()` — the shadow TSX mirrors them */
  readonly wrapped = new Set<Node>()
  /**
   * D329: in a function beside the JSX, `x.field()` with no argument where `x` is now read as its
   * value — a store's field called as the signal it was. `qatjs upgrade` reads these.
   */
  readonly besideCalls: { name: string; member: string; source: string | null; start: number; end: number }[] = []
  /** `query()` / `pages()` calls read as a load (11b, D298): the shadow types their fields as values */
  readonly loadLike = new Set<Node>()
  /** 10b B2: the functions of the static() calls replaced by their results (an import only they read goes) */
  readonly staticFns: Node[] = []
  /** 10b B2: each `static()` of the file, for the toolchain to run (meta.statics) */
  readonly statics: { id: string; code: string; imports: { local: string; imported: string; source: string }[]; line: number }[] = []
  /** 10b B1: the deferred imports this file loads on first render (meta.deferred) */
  readonly deferredUsed = new Set<string>()
  /** the deriveds inlined into their one reader, with their bodies (10a (b), D281) */
  readonly inlined = new Map<Binding, Node>()
  /** the states nothing writes, made constants (10a (a), D279) */
  readonly constants = new Set<Binding>()
  /**
   * 10a (f): is prop `key` of component `fn` static (no call site passes it a value that may
   * change)? Only in .qx, and only when compress said so (`staticProps`).
   */
  staticProp(fn: Node | null | undefined, key: string): boolean {
    const list = this.options.staticProps
    const meta = fn && !this.tsx && list && this.optimizing('constProps') ? this.components.get(fn) : null
    if (!meta) return false
    const s = list![meta.name === 'default' ? defaultName(this.file) : meta.name]
    if (!s || s.dynamic.includes(key)) return false
    this.optimized.add('constProps')
    return true
  }
  /** in .tsx, a read of such a constant (`x()`, its value): the identifier; else null */
  constantRead(e: Node): Node | null {
    return this.tsx && e.type === 'CallExpression' && !e.arguments.length && !e.optional && e.callee.type === 'Identifier' && this.constants.has(this.binding(e.callee)!) ? e.callee : null
  }
  /** binding names treated as plain values while printing a sub-tree (e.g. the item in a key fn) */
  readonly plain = new Set<Binding>()
  /** file has a <style>: the scope attribute to put on every element */
  scopeAttr: string | null = null
  private counters = new Map<string, number>()
  private usedNames: Set<string>

  constructor(
    readonly src: string,
    readonly file: string,
    readonly program: Node,
    readonly info: ScopeInfo,
    readonly printer: Printer,
    readonly options: CompileOptions,
    readonly scanned: ScanResult,
    /** `.tsx`/`.jsx` (additions §3): compile targets imported from `@qatjs/core` (binding → name); null for `.qx` */
    readonly tsx: Map<Binding, string> | null = null,
  ) {
    // compile targets' import bindings disappear from the output: their names are free
    this.usedNames = new Set(info.bindings.filter((b) => !tsx?.has(b)).map((b) => b.name))
    this.userNames = new Set(this.usedNames)
    // unresolved references are user names too (globals), except macros, which are ours
    for (const [id, b] of info.refs) if (id.name && !(b === null && BUILTIN_GLOBALS.has(id.name)) && !(b && tsx?.has(b))) this.userNames.add(id.name)
  }

  /**
   * The compiler-known name `id` stands for, if any: in `.qx` an unbound macro global (`state`,
   * `Portal`, …); in `.tsx` an import of a compile target from `@qatjs/core` (`state`, `If`, …).
   */
  target(id: Node | null | undefined): string | null {
    if (!id || (id.type !== 'Identifier' && id.type !== 'JSXIdentifier')) return null
    const b = this.info.refs.get(id)
    if (this.tsx) return b ? (this.tsx.get(b) ?? null) : null
    // (`static(` is written `_qstat(` by the scanner: a strict-mode reserved word, 10b B2)
    if (b === null && id.name === '_qstat') return 'static'
    return b === null && (RESERVED_SET.has(id.name) || id.name === 'Portal' || id.name === 'Dynamic' || id.name === 'define' || id.name === 'chunked') ? id.name : null
  }
  /** the local name of `import { name } from entry` in the user's code, if any */
  private userImport(entry: string, name: string): string | null {
    for (const s of this.program.body as Node[])
      if (s.type === 'ImportDeclaration' && s.source.value === entry && s.importKind !== 'type')
        for (const sp of s.specifiers)
          if (sp.type === 'ImportSpecifier' && sp.importKind !== 'type' && (sp.imported.name ?? sp.imported.value) === name && !this.isTarget(sp.local)) return sp.local.name
    return null
  }

  /** an import specifier's local name that is a `.tsx` compile target (removed from the output) */
  private isTarget(local: Node): boolean {
    const b = this.info.decls.get(local)
    return !!b && !!this.tsx?.has(b)
  }

  /** every name the user's code declares or refers to */
  private userNames: Set<string>

  /** the file's `invariant()` rules (meta.invariants: what `qatjs check --explore` reports on) */
  invariants: Invariant[] = []
  /** 10b B6: each `derived` collection chain — run in delta mode or not, and why (`qatjs check --suggest`) */
  incremental: { name: string; line: number; col: number; applied: boolean; reason: string }[] = []
  /** 10b B6: the length of each `static()` whose result is an array (a collection known large) */
  staticSizes = new Map<Node, number>()
  /** the Phase 10a optimizations this file's output used (meta.optimized: the do-not-touch gate reads it) */
  optimized = new Set<Optimization>()
  /** with `ir`: each template as data, in the order its code is written (meta.ir) */
  readonly templates: TemplateIR[] = []
  /** `ir`: each macro's site as data, in the order the passes decide them */
  readonly macros: MacroIR[] = []
  /**
   * is optimization `o` on for this compile? All are by default, but a never-written state stays a
   * signal in dev and recording builds unless asked: devtools edits and golden() write registered
   * states there, an indirect write path (D279); and a derived stays one there, devtools shows it
   * by name (D281)
   */
  optimizing(o: Optimization) {
    return this.options.optimize?.[o] ?? ((o !== 'constState' && o !== 'inlineDerived') || !this.instrumented)
  }

  error(code: string, n: { start: number; end: number }, args: Record<string, string | Phrase> = {}, fixes: FixSpec[] = []) {
    const level = this.lintLevel(code)
    if (level === 'off') return
    const d = diag(code, this.src, this.file, n.start, n.end, args, fixes)
    // (the project's level, either way: `warn` lowers a code that is an error by default — the docs
    // name off, warn and error; only error was applied, 14 D M3)
    if (level === 'error') d.severity = 'error'
    else if (level === 'warn' && d.severity === 'error') d.severity = 'warning'
    this.diagnostics.push(d)
  }

  /**
   * A diagnostic made outside `error()` (a pass with its own walk: i18n), at the project's level
   * for its code and under `qat-ignore` like any other — it was pushed as made, so
   * `"lint": { "i18n-bare-text": "off" }` did nothing (D374).
   */
  report(d: Diagnostic) {
    const level = this.lintLevel(d.code)
    if (level === 'off' || this.ignored(d.start, d.code)) return
    if (level === 'error') d.severity = 'error'
    else if (level === 'warn' && d.severity === 'error') d.severity = 'warning'
    this.diagnostics.push(d)
  }

  /**
   * Is `code` suppressed at offset `at`? A `qat-ignore` comment on that line or the line above,
   * naming the code (`QX-A11Y-NAME`) or its lint name (`a11y-name`); several may follow one another.
   */
  ignored(at: number, code: string): boolean {
    return ignoredAt(this.src, at, code)
  }

  private lintLevel(code: string): 'off' | 'warn' | 'error' | undefined {
    const name = code.replace(/^QX-/, '').toLowerCase()
    return this.options.lint?.[name]
  }

  /** request a runtime import; returns the local name (aliased when the file uses that name itself) */
  use(entry: string, name: string): string {
    let m = this.imports.get(entry)
    if (!m) this.imports.set(entry, (m = new Map()))
    let local = m.get(name)
    if (!local) {
      // the file already imports it from the same entry: reuse that binding
      const own = this.userImport(entry, name)
      if (own) return own
      m.set(name, (local = this.userNames.has(name) ? this.uid(name) : name))
    }
    return local
  }

  core(name: string) {
    return this.use(ENTRY.core, name)
  }

  /** dev (`hmr`) or a recording build (`record`): the output calls `hot.*` with graph ids */
  get instrumented(): boolean {
    return !!(this.options.hmr || this.options.record)
  }
  /** the `hot` object's import (the dev client, or @qatjs/devtools/hot in a recording build) */
  hot(): string {
    return this.use(this.options.record ? (this.options.hotFrom ?? '@qatjs/devtools/hot') : '/@qatjs/hmr.js', 'hot')
  }
  /** what names the file in `hot.*` calls: its URL in dev, its graph path in a recording build */
  get fileRef(): string {
    return this.options.record ? JSON.stringify(this.options.record) : 'import.meta.url'
  }
  /** (instrumented) the program graph's local id at a handler attribute's or an element's start */
  idsAt: Map<number, string> | null = null

  /** a fresh generated identifier like `_div$1` */
  uid(base: string): string {
    const b = '_' + base.replace(/[^\w$]/g, '') + '$'
    for (;;) {
      const k = (this.counters.get(b) ?? 0) + 1
      this.counters.set(b, k)
      const name = b + k
      if (!this.usedNames.has(name)) {
        this.usedNames.add(name)
        return name
      }
    }
  }

  /** a readable local name that does not clash with user bindings */
  local(name: string): string {
    if (!this.usedNames.has(name)) {
      this.usedNames.add(name)
      return name
    }
    return this.uid(name)
  }

  private helpers = new Map<string, string>()
  /** a module-level helper the output needs, hoisted once: its name */
  helper(name: string, code: string): string {
    if (!this.helpers.has(name)) this.helpers.set(name, code), this.hoisted.push(code)
    return name
  }
  hoist(code: string) {
    this.hoisted.push(code)
  }

  print(n: Node): Code {
    return this.printer.print(n)
  }

  gen(text: string, at: number) {
    return gen(text, at)
  }

  binding(id: Node): Binding | null {
    return this.info.refs.get(id) ?? this.info.decls.get(id) ?? null
  }

  /**
   * Is the binding certainly not reactive? (Then reads need neither `u()` nor a getter.)
   * Functions, classes, `qat` imports, consts initialized with a literal/function/object/array,
   * component props objects, and `{for}` items without a key (plain values).
   */
  staticBinding(b: Binding): boolean {
    if (b.role) return false
    if (b.kind === 'function' || b.kind === 'class' || b.kind === 'for-item') return true
    if (b.kind === 'import') {
      const src = String(b.decl.source?.value ?? '')
      return src.startsWith('@qatjs/')
    }
    if (b.kind === 'const' && b.init) {
      const t = b.init.type
      return /Literal$/.test(t) || ['ArrowFunctionExpression', 'FunctionExpression', 'ClassExpression', 'ObjectExpression', 'ArrayExpression', 'JSXElement', 'NewExpression'].includes(t)
    }
    return false
  }

  /** Is the expression certainly not reactive? (no calls or member reads: they may hit getters or proxies) */
  staticExpr(e: Node): boolean {
    switch (e.type) {
      case 'Literal':
      case 'ArrowFunctionExpression':
      case 'FunctionExpression':
        return true
      case 'TemplateLiteral':
        return e.expressions.every((x: Node) => this.staticExpr(x))
      case 'Identifier': {
        const b = this.binding(e)
        if (b?.role?.type === 'prop' && b.role.path.length === 1 && this.options.staticProps)
          return (!b.role.fallback || this.staticExpr(b.role.fallback)) && this.staticProp(b.scope.functionScope().node, b.role.path[0])
        return !!b && this.staticBinding(b)
      }
      case 'MemberExpression': {
        // (`props.label`, the component's props object read by a static prop's name)
        if (e.computed || e.optional || e.object.type !== 'Identifier' || !this.options.staticProps) return false
        const b = this.binding(e.object)
        const fn = b?.kind === 'param' ? b.scope.functionScope().node : null
        return !!fn && fn.params?.[0] === b!.id && this.staticProp(fn, e.property.name)
      }
      case 'ParenthesizedExpression':
      case 'TSAsExpression':
      case 'TSNonNullExpression':
        return this.staticExpr(e.expression)
      case 'CallExpression': {
        const id = this.constantRead(e)
        return !!id && this.staticExpr(id)
      }
      case 'UnaryExpression':
        return e.operator !== 'delete' && this.staticExpr(e.argument)
      case 'BinaryExpression':
      case 'LogicalExpression':
        return this.staticExpr(e.left) && this.staticExpr(e.right)
      case 'ConditionalExpression':
        return this.staticExpr(e.test) && this.staticExpr(e.consequent) && this.staticExpr(e.alternate)
    }
    return false
  }

  /** how a read of binding `b` compiles (by role) */
  read(b: Binding): string {
    const role = b.role
    if (!role || this.plain.has(b)) return b.name
    if (role.type === 'prop') {
      const segs = (b as any).segments as { key: string; fallback: Node | null }[]
      let expr = role.props
      for (const s of segs) {
        const access = expr + (/^[A-Za-z_$][\w$]*$/.test(s.key) ? '.' + s.key : `[${JSON.stringify(s.key)}]`)
        expr = s.fallback ? `(${access} !== undefined ? ${access} : ${this.print(s.fallback).map((x) => x.text).join('')})` : access
      }
      return expr
    }
    if (role.type === 'state' || role.type === 'derived' || role.type === 'accessor') return b.name + '()'
    return b.name
  }
}
