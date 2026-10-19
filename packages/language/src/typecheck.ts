/**
 * Type checking with the TypeScript compiler API over shadow files (fix prompt B2): a program
 * proxied by @volar/typescript sees each `.qx` as its shadow `.tsx` and reports diagnostics at
 * `.qx` locations. Also emits `<name>.qx.d.ts`.
 */
import { proxyCreateProgram } from '@volar/typescript'
import { type Diagnostic, check as compilerCheck, compileRoutes } from '@qat/compiler'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { projectStyles } from './styles'
import ts from 'typescript'
import { createQatLanguagePlugin } from './plugin'

/** defaults when the project has no tsconfig.json (DECISIONS D30) */
export const DEFAULT_OPTIONS: ts.CompilerOptions = {
  strict: true,
  noImplicitAny: false,
  jsx: ts.JsxEmit.Preserve,
  jsxImportSource: 'qat',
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
  options: ts.CompilerOptions
}

/** read tsconfig.json under `dir` (including .qx files), or fall back to every source under `dir` */
export function loadProject(dir: string, files?: string[]): Project {
  const config = ts.findConfigFile(dir, ts.sys.fileExists)
  if (config && dirname(config).startsWith(dir)) {
    const parsed = ts.parseJsonConfigFileContent(ts.readConfigFile(config, ts.sys.readFile).config, ts.sys, dirname(config), undefined, config, undefined, QX_EXT)
    return { rootNames: files ?? parsed.fileNames, options: { ...DEFAULT_OPTIONS, ...parsed.options, noEmit: true } }
  }
  const rootNames = files ?? ts.sys.readDirectory(dir, ['.qx', '.ts', '.tsx'], ['**/node_modules/**', '**/dist/**'], undefined)
  return { rootNames, options: DEFAULT_OPTIONS }
}

const createProgram = proxyCreateProgram(ts, ts.createProgram, () => [createQatLanguagePlugin<string>((id) => id)])

export function program(project: Project, extra: ts.CompilerOptions = {}) {
  // allowNonTsExtensions (internal): accept .qx root files; Volar serves their shadow TSX
  const options = { ...project.options, ...extra, allowNonTsExtensions: true } as ts.CompilerOptions
  return createProgram({ rootNames: project.rootNames, options, host: ts.createCompilerHost(options) })
}

function lineCol(text: string, at: number): [number, number] {
  let line = 1
  let last = -1
  for (let k = 0; k < at; k++) if (text.charCodeAt(k) === 10) (line++, (last = k))
  return [line, at - last]
}

/** TS diagnostics of the project's .qx (and .ts/.tsx) files, as Qat diagnostics */
export function typeDiagnostics(project: Project, root: string): Diagnostic[] {
  const p = program(project)
  const out: Diagnostic[] = []
  const all = [...p.getSyntacticDiagnostics(), ...p.getSemanticDiagnostics(), ...p.getGlobalDiagnostics()]
  for (const d of all) {
    if (!d.file || d.start === undefined) continue
    const file = d.file.fileName
    if (/[\\/]node_modules[\\/]/.test(file) || file.endsWith('.d.ts')) continue
    const text = file.endsWith('.qx') ? readFileSync(file, 'utf8') : d.file.text
    const [line, col] = lineCol(text, d.start)
    const [endLine, endCol] = lineCol(text, d.start + (d.length ?? 0))
    out.push({
      file: relative(root, file),
      line,
      col,
      endLine,
      endCol,
      start: d.start,
      end: d.start + (d.length ?? 0),
      code: 'TS' + d.code,
      severity: d.category === ts.DiagnosticCategory.Error ? 'error' : 'warning',
      message: ts.flattenDiagnosticMessageText(d.messageText, '\n'),
    })
  }
  return out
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
 * `qat check`: compiler diagnostics (syntax, macros, lints, protocol, styles) + TypeScript,
 * deduplicated. The class and token checks run when the project has an `index.html` (its global
 * stylesheets are found from it).
 */
export async function checkAll(root: string, options: { lint?: Record<string, 'off' | 'warn' | 'error'>; files?: string[] } = {}): Promise<Diagnostic[]> {
  generateRoutes(root)
  const project = loadProject(root, options.files)
  const qx = project.rootNames.filter((f) => /\.qx$|\.[jt]sx$/.test(f) && !/\.d\.ts$/.test(f))
  const sources = Object.fromEntries(qx.map((f) => [relative(root, f), readFileSync(f, 'utf8')]))
  const styles = existsSync(join(root, 'index.html')) ? await projectStyles(root, sources) : undefined
  const own = compilerCheck(sources, { lint: options.lint, styles, readFile: (p) => readFileSync(join(root, relative(process.cwd(), p)), 'utf8') }) // (check compiles with root-relative names)
  const errorsAt = own.filter((d) => d.severity === 'error')
  // a TS error inside the span of a compiler error is the same problem seen twice
  const types = typeDiagnostics(project, root).filter((t) => !errorsAt.some((e) => e.file === t.file && t.start >= e.start && t.start <= e.end))
  // files with compiler errors have no usable shadow semantics beyond them; keep both kinds otherwise
  return [...own, ...types].sort((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : a.start - b.start))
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
  const p = program(project, { noEmit: false, declaration: true, emitDeclarationOnly: true, outDir: out, rootDir: root, declarationDir: out })
  p.emit(undefined, (fileName, text) => {
    if (!outDir && !/\.qx\.d\.ts$/.test(fileName)) return
    ts.sys.writeFile(fileName, text)
    written.push(fileName)
  })
  return written.map((f) => relative(root, f)).sort()
}
