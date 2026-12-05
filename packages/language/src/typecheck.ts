/**
 * Type checking with the TypeScript compiler API over shadow files (fix prompt B2): a program
 * proxied by @volar/typescript sees each `.qx` as its shadow `.tsx` and reports diagnostics at
 * `.qx` locations. Also emits `<name>.qx.d.ts`.
 */
import { proxyCreateProgram } from '@volar/typescript'
import { DIAGNOSTICS, type Diagnostic, type EnvNames, check as compilerCheck, compileRoutes, declaredTokens, focusRingRemoved, tokensUnknown } from '@qatjs/compiler'
import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { availableParallelism } from 'node:os'
import { dirname, join, relative } from 'node:path'
import { Worker } from 'node:worker_threads'
import { externalStylesheets, projectStyles } from './styles'
import ts from './ts'
import type * as TS from 'typescript-6'
import { createQatLanguagePlugin } from './plugin'
import { nativeEmitDeclarations, nativeTypeDiagnostics, typescriptMajor } from './native'
import { inside, relativePosix } from './paths'
import { letThrough, plain } from './plain'

/** defaults when the project has no tsconfig.json (DECISIONS D30) */
export const DEFAULT_OPTIONS: TS.CompilerOptions = {
  strict: true,
  noImplicitAny: false,
  jsx: ts.JsxEmit.Preserve,
  jsxImportSource: '@qatjs/core',
  module: ts.ModuleKind.ESNext,
  moduleResolution: ts.ModuleResolutionKind.Bundler,
  target: ts.ScriptTarget.ES2022,
  lib: ['lib.es2023.d.ts', 'lib.dom.d.ts', 'lib.dom.iterable.d.ts'],
  allowJs: true,
  skipLibCheck: true,
  noEmit: true,
  allowImportingTsExtensions: true,
}

const QX_EXT = [{ extension: 'qx', isMixedContent: true, scriptKind: ts.ScriptKind.Deferred }]

export interface Project {
  rootNames: string[]
  options: TS.CompilerOptions
}

/** read tsconfig.json under `dir` (including .qx files), or fall back to every source under `dir` */
export function loadProject(dir: string, files?: string[]): Project {
  const config = ts.findConfigFile(dir, ts.sys.fileExists)
  // (TypeScript's paths use `/` on Windows too: `C:/app/tsconfig.json` is inside `C:\app`)
  if (config && inside(dir, dirname(config))) {
    const parsed = ts.parseJsonConfigFileContent(ts.readConfigFile(config, ts.sys.readFile).config, ts.sys, dirname(config), undefined, config, undefined, QX_EXT)
    return { rootNames: files ?? parsed.fileNames, options: { ...DEFAULT_OPTIONS, ...parsed.options, noEmit: true } }
  }
  const rootNames = files ?? ts.sys.readDirectory(dir, ['.qx', '.ts', '.tsx'], ['**/node_modules/**', '**/dist/**'], undefined)
  return { rootNames, options: DEFAULT_OPTIONS }
}

const createProgram = proxyCreateProgram(ts, ts.createProgram, () => [createQatLanguagePlugin<string>((id) => id)])

export function program(project: Project, extra: TS.CompilerOptions = {}) {
  // allowNonTsExtensions (internal): accept .qx root files; Volar serves their shadow TSX
  const options = { ...project.options, ...extra, allowNonTsExtensions: true } as TS.CompilerOptions
  return createProgram({ rootNames: project.rootNames, options, host: ts.createCompilerHost(options) })
}

function lineCol(text: string, at: number): [number, number] {
  let line = 1
  let last = -1
  for (let k = 0; k < at; k++) if (text.charCodeAt(k) === 10) (line++, (last = k))
  return [line, at - last]
}

/**
 * TS diagnostics of the project's .qx (and .ts/.tsx) files, as Qat diagnostics. With `only`, the
 * whole program is built but only those files are checked (a shard of a parallel check; the
 * global diagnostics come with `global`).
 */
export function typeDiagnostics(project: Project, root: string, shard: { only?: string[]; global?: boolean } = {}): Diagnostic[] {
  // a shard's program is rooted at its own files (and the project's declarations): TypeScript
  // loads what they import, not the whole project
  const p = program(shard.only ? { ...project, rootNames: [...shard.only, ...project.rootNames.filter((f) => f.endsWith('.d.ts') && !shard.only!.includes(f))] } : project)
  const out: Diagnostic[] = []
  const only = shard.only && new Set(shard.only)
  const files = only ? p.getSourceFiles().filter((f) => only.has(f.fileName)) : undefined
  const all = files
    ? [...files.flatMap((f) => [...p.getSyntacticDiagnostics(f), ...p.getSemanticDiagnostics(f)]), ...(shard.global ? p.getGlobalDiagnostics() : [])]
    : [...p.getSyntacticDiagnostics(), ...p.getSemanticDiagnostics(), ...p.getGlobalDiagnostics()]
  for (const d of all) {
    if (!d.file || d.start === undefined) continue
    const file = d.file.fileName
    if (/[\\/]node_modules[\\/]/.test(file) || file.endsWith('.d.ts')) continue
    const text = file.endsWith('.qx') ? readFileSync(file, 'utf8') : d.file.text
    const said = ts.flattenDiagnosticMessageText(d.messageText, '\n')
    if (letThrough(d.code, said, text, d.start)) continue
    const [line, col] = lineCol(text, d.start)
    const [endLine, endCol] = lineCol(text, d.start + (d.length ?? 0))
    out.push({
      file: relativePosix(root, file),
      line,
      col,
      endLine,
      endCol,
      start: d.start,
      end: d.start + (d.length ?? 0),
      code: 'TS' + d.code,
      severity: d.category === ts.DiagnosticCategory.Error ? 'error' : 'warning',
      message: plain(d.code, said),
    })
  }
  return out
}

/**
 * TypeScript is single-threaded and checking dominates `qatjs check` on a large app (Phase 5 scale
 * test: 70% of the time, in the checker). A project of more than 200 files is checked in worker
 * threads: each builds the program (parsing and binding are cheap) and checks every n-th file.
 * `QAT_CHECK_WORKERS` sets the count (1: in process).
 */
export async function typeDiagnosticsParallel(project: Project, root: string): Promise<Diagnostic[]> {
  const files = project.rootNames
  const env = Number(process.env.QAT_CHECK_WORKERS)
  const n = env > 0 ? env : files.length > 200 ? Math.min(Math.max(availableParallelism() - 1, 1), Math.ceil(files.length / 150), 8) : 1
  if (n <= 1) return typeDiagnostics(project, root)
  // (from the sources, as in this package's tests, the worker is the built one)
  const worker = new URL(import.meta.url.endsWith('.ts') ? '../dist/check-worker.js' : './check-worker.js', import.meta.url)
  const shards = Array.from({ length: n }, (_, i) => files.filter((_, k) => k % n === i))
  const results = await Promise.all(
    shards.map(
      (only, i) =>
        new Promise<Diagnostic[]>((done, fail) => {
          const w = new Worker(worker, { workerData: { project, root, only, global: i === 0 } })
          w.once('message', done)
          w.once('error', fail)
        }),
    ),
  )
  return results.flat()
}

/** typed routes: write `routes.d.ts` next to every `routes.js` under `root`; returns the files written */
export function generateRoutes(root: string): string[] {
  const out: string[] = []
  for (const f of ts.sys.readDirectory(root, ['.js'], ['**/node_modules/**', '**/dist/**'], undefined)) {
    if (!/(^|\/)routes\.js$/.test(f)) continue
    const { dts, routes } = compileRoutes(readFileSync(f, 'utf8'), { filename: f })
    if (!routes.length) continue
    const target = f.replace(/\.js$/, '.d.ts')
    if (!ts.sys.fileExists(target) || ts.sys.readFile(target) !== dts) ts.sys.writeFile(target, dts)
    out.push(target)
  }
  return out
}

/**
 * The app's plain modules under `root` (`.js`, `.mjs`, `.ts`: not .qx/.tsx, declarations, tests or
 * config files), as `qatjs check --unused` finds them.
 */
export function appModules(root: string): string[] {
  return ts.sys
    .readDirectory(root, ['.js', '.mjs', '.ts'], ['**/node_modules/**', '**/dist/**'], undefined)
    .filter((f) => !/\.d\.ts$|\.qx\.[jt]s$|\.(test|spec)\.[jt]s$|\.config\.[jt]s$|(^|\/)qat\.federate\.js$|(^|\/)(\.[^/]+|e2e|test)\//.test(relativePosix(root, f)))
}

/** index.html's module scripts, relative to `root` */
export function htmlEntries(root: string): string[] {
  const html = join(root, 'index.html')
  if (!existsSync(html)) return []
  return [...readFileSync(html, 'utf8').matchAll(/<script\b[^>]*\bsrc=["']\/?([^"':]+)["']/g)].map((m) => m[1]).filter((f) => existsSync(join(root, f)))
}

/**
 * `qatjs check`: compiler diagnostics (syntax, macros, lints, protocol, styles) + TypeScript,
 * deduplicated. The class and token checks run when the project has an `index.html` (its global
 * stylesheets are found from it).
 */
export async function checkAll(
  root: string,
  options: {
    lint?: Record<string, 'off' | 'warn' | 'error'>
    files?: string[]
    /** the .env variables (`qatjs check` loads them): QX-ENV-UNKNOWN and QX-ENV-PRIVATE in every module */
    env?: EnvNames
    /** a page's mode when its `mode` is not a literal (`qatjs check` passes QAT_MODE): the render-mode checks */
    mode?: string | null
    /** the permissions policy.json declares: QX-POLICY-UNKNOWN (@qatjs/policy) */
    policy?: readonly string[]
    /** the catalogs' keys per locale: QX-I18N-MISSING-KEY and QX-I18N-BARE-TEXT (@qatjs/core/i18n) */
    i18n?: { keys: Record<string, readonly string[]> }
    /** `--strict-secrets` (13.1): where a secret goes unverified is an error */
    strictSecrets?: boolean
  } = {},
): Promise<Diagnostic[]> {
  generateRoutes(root)
  const project = loadProject(root, options.files)
  const qx = project.rootNames.filter((f) => /\.qx$|\.[jt]sx$/.test(f) && !/\.d\.ts$/.test(f) && !/\.react\.[jt]sx$/.test(f)) // (React islands: TypeScript checks them, the compiler does not)
  const sources = Object.fromEntries(qx.map((f) => [relativePosix(root, f), readFileSync(f, 'utf8')]))
  // the other modules (the route table, stores): render modes follow imports through them, env checks them
  const modules = Object.fromEntries(appModules(root).map((f) => [relativePosix(root, f), readFileSync(f, 'utf8')]))
  // (a stylesheet from elsewhere — a CDN — defines classes no file here shows: no class/token checks then)
  const styles = existsSync(join(root, 'index.html')) && !externalStylesheets(root).length ? await projectStyles(root, sources) : undefined
  // TypeScript 7 (native) when the project has it, else the API in worker threads; either starts while the compiler checks
  const typesPending = (typescriptMajor(root) ?? 0) >= 7 ? nativeTypeDiagnostics(project, root) : typeDiagnosticsParallel(project, root)
  const own = compilerCheck(sources, { lint: options.lint, styles, modules, env: options.env, policy: options.policy, i18n: options.i18n, entries: htmlEntries(root), mode: options.mode, strictSecrets: options.strictSecrets, readFile: (p) => readFileSync(join(root, relative(process.cwd(), p)), 'utf8') }) // (check compiles with root-relative names)
  const errorsAt = own.filter((d) => d.severity === 'error')
  // a TS error inside the span of a compiler error is the same problem seen twice
  const types = (await typesPending).filter((t) => !errorsAt.some((e) => e.file === t.file && t.start >= e.start && t.start <= e.end))
  // files with compiler errors have no usable shadow semantics beyond them; keep both kinds otherwise
  return [...own, ...types, ...ts7Plugin(root), ...focusRings(root, options.lint), ...(styles ? cssTokens(root, styles.vars, options.lint) : [])].sort((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : a.start - b.start))
}

/**
 * QX-UI-FOCUS-REMOVED over the project's own stylesheets (9b B2): a rule that takes the focus
 * outline away with no ring in its place. Lint key `ui-focus-removed` (off | warn | error).
 */
function focusRings(root: string, lint?: Record<string, 'off' | 'warn' | 'error'>): Diagnostic[] {
  const level = lint?.['ui-focus-removed']
  if (level === 'off') return []
  const out = projectSheets(root).flatMap((f) => focusRingRemoved(readFileSync(f, 'utf8'), relativePosix(root, f)))
  if (level === 'warn') for (const d of out) d.severity = 'warning'
  return out
}

/** the project's own stylesheets (not node_modules, dist or a dot-directory) */
// (build output is not source: dist/, and the other outputs a build names dist-<something>, as `--pwa`'s dist-pwa/)
const projectSheets = (root: string) => ts.sys.readDirectory(root, ['.css'], ['**/node_modules/**', '**/dist/**', '**/dist-*/**'], undefined).filter((f) => !/(^|\/)\.[^/]+\//.test(relativePosix(root, f)))

/**
 * QX-TOKEN-UNKNOWN over the project's own stylesheets (9b B4): each `var(--name)` without a fallback
 * is declared by some stylesheet — the global ones (`vars`, from index.html and the import graph,
 * a package's theme included) or one of the project's. Lint key `token-unknown`.
 */
function cssTokens(root: string, vars: Set<string>, lint?: Record<string, 'off' | 'warn' | 'error'>): Diagnostic[] {
  if (lint?.['token-unknown'] === 'off') return []
  const sheets = projectSheets(root).map((f) => [f, readFileSync(f, 'utf8')] as const)
  const declared = new Set(vars)
  for (const [, css] of sheets) for (const t of declaredTokens(css)) declared.add(t)
  const out = sheets.flatMap(([f, css]) => tokensUnknown(css, relativePosix(root, f), declared))
  if (lint?.['token-unknown'] === 'error') for (const d of out) d.severity = 'error'
  return out
}

/**
 * QX-TS7-NO-PLUGIN (info): tsconfig.json names @qatjs/typescript-plugin while the project resolves
 * TypeScript 7, whose native tsserver loads no plugins (D233) — the editor's .qx support is `qatjs lsp`.
 */
function ts7Plugin(root: string): Diagnostic[] {
  const major = typescriptMajor(root)
  const file = join(root, 'tsconfig.json')
  if ((major ?? 0) < 7 || !existsSync(file)) return []
  const text = readFileSync(file, 'utf8')
  const at = text.search(/["']@qatjs\/typescript-plugin["']/)
  if (at < 0) return []
  const before = text.slice(0, at).split('\n')
  const line = before.length
  const col = before[before.length - 1].length + 1
  const version = JSON.parse(readFileSync(createRequire(join(root, 'package.json')).resolve('typescript/package.json'), 'utf8')).version
  return [{ file: 'tsconfig.json', line, col, endLine: line, endCol: col + '"@qatjs/typescript-plugin"'.length, code: 'QX-TS7-NO-PLUGIN', severity: 'info', message: DIAGNOSTICS['QX-TS7-NO-PLUGIN'][1].replace('{version}', version), start: at, end: at + '"@qatjs/typescript-plugin"'.length }]
}

/**
 * Declarations: `<name>.qx.d.ts` for every .qx file (TypeScript resolves `import './x.qx'` to
 * `x.qx.d.ts` without any plugin). Next to the sources by default (only the `.qx` ones); with
 * `outDir`, every declaration of the project. Returns the written paths, relative to `root`.
 */
export function emitDeclarations(root: string, outDir?: string): string[] {
  const project = loadProject(root)
  const written: string[] = []
  const out = outDir ?? root
  if ((typescriptMajor(root) ?? 0) >= 7) {
    // TypeScript 7: its tsc on a mirror with the shadows (native.ts); the same files land in the same places
    const emitted = nativeEmitDeclarations(project, root)
    for (const f of emitted.files) {
      if (!outDir && !/\.qx\.d\.ts$/.test(f)) continue
      const target = join(out, f)
      ts.sys.writeFile(target, readFileSync(join(emitted.dir, f), 'utf8'))
      written.push(target)
    }
    return written.map((f) => relativePosix(root, f)).sort()
  }
  const p = program(project, { noEmit: false, declaration: true, emitDeclarationOnly: true, outDir: out, rootDir: root, declarationDir: out })
  p.emit(undefined, (fileName, text) => {
    if (!outDir && !/\.qx\.d\.ts$/.test(fileName)) return
    ts.sys.writeFile(fileName, text)
    written.push(fileName)
  })
  return written.map((f) => relativePosix(root, f)).sort()
}
