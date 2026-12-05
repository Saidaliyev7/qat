/**
 * TypeScript 7 (the native compiler, D121). It has no JavaScript compiler API: `qatjs check` talks
 * to it through its API server (`typescript/unstable/sync`), serving each `.qx` file's shadow
 * TSX from memory as `<name>.qx.tsx` — which is also what `import './x.qx'` resolves to — and maps
 * the diagnostics back to the `.qx` source. Declarations come from its `tsc`, run on a mirror of
 * the project with the shadows written out (the API server does not emit).
 */
import { type Diagnostic, QX_ENV, qx2tsx, type Shadow } from '@qatjs/compiler'
import { spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, relative } from 'node:path'
import { pathToFileURL } from 'node:url'
import ts from './ts'
import type * as TS from 'typescript-6'
import type { Project } from './typecheck'
import { relativePosix, toPosix } from './paths'
import { letThrough, plain } from './plain'

/** the major version of the TypeScript the project at `root` resolves (null: none installed) */
export function typescriptMajor(root: string): number | null {
  try {
    const pkg = createRequire(join(root, 'package.json')).resolve('typescript/package.json')
    return Number(JSON.parse(readFileSync(pkg, 'utf8')).version.split('.')[0])
  } catch {
    return null
  }
}

/** compiler options as tsconfig.json writes them (the reverse of TypeScript's own parsing) */
function optionsJSON(options: TS.CompilerOptions): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  const decls = (ts as any).optionDeclarations as { name: string; type: unknown; element?: { type: unknown } }[]
  for (const [k, v] of Object.entries(options)) {
    if (v === undefined || k === 'configFilePath' || k === 'allowNonTsExtensions' || k === 'pathsBasePath') continue
    const d = decls.find((x) => x.name === k)
    const enumName = (type: unknown, value: unknown) => (type instanceof Map ? [...type].find(([, n]) => n === value)?.[0] ?? value : value)
    if (k === 'lib') out.lib = (v as string[]).map((l) => l.replace(/^lib\./, '').replace(/\.d\.ts$/, ''))
    else if (d && d.type instanceof Map) out[k] = enumName(d.type, v)
    else if (d && d.type === 'list' && d.element?.type instanceof Map) out[k] = (v as unknown[]).map((x) => enumName(d.element!.type, x))
    else out[k] = v
  }
  return out
}

/**
 * The config the native compiler opens: the project's options as `qatjs check` reads them (its
 * tsconfig.json over Qat's defaults, D30), written out, with the shadows as the files.
 */
function virtualConfig(project: Project, files: string[], extra: Record<string, unknown> = {}): string {
  return JSON.stringify({ compilerOptions: { ...optionsJSON(project.options), noEmit: true, ...extra }, files: [...files, QX_ENV] })
}

/** shadow offset → source offset (null: generated code, nothing to report there) */
function toSource(shadow: Shadow, at: number): number | null {
  for (const m of shadow.mappings) {
    if (!m.data.verification) continue
    for (let i = 0; i < m.generatedOffsets.length; i++) {
      const g = m.generatedOffsets[i]
      if (at >= g && at <= g + m.lengths[i]) return m.sourceOffsets[i] + (at - g)
    }
  }
  return null
}

function lineCol(text: string, at: number): [number, number] {
  let line = 1
  let last = -1
  for (let k = 0; k < at; k++) if (text.charCodeAt(k) === 10) (line++, (last = k))
  return [line, at - last]
}

interface NativeDiagnostic {
  fileName?: string
  pos: number
  end: number
  code: number
  category: number
  text: string
  messageChain?: readonly NativeDiagnostic[]
}
/** TypeScript's chained message, as `flattenDiagnosticMessageText` writes it */
const flatten = (d: NativeDiagnostic, depth = 0): string => [d.text, ...(d.messageChain ?? []).map((c) => '\n' + '  '.repeat(depth + 1) + flatten(c, depth + 1))].join('')

/** `qatjs check`'s type diagnostics through TypeScript 7 */
export async function nativeTypeDiagnostics(project: Project, root: string): Promise<Diagnostic[]> {
  const req = createRequire(join(root, 'package.json'))
  const { API } = await import(pathToFileURL(req.resolve('typescript/unstable/sync')).href)
  const shadows = new Map<string, Shadow>()
  const shadowOf = (p: string): Shadow | undefined => {
    if (!p.endsWith('.qx.tsx')) return undefined
    const qx = p.slice(0, -4)
    if (!shadows.has(p)) {
      if (!existsSync(qx)) return undefined
      shadows.set(p, qx2tsx(readFileSync(qx, 'utf8'), { filename: qx }))
    }
    return shadows.get(p)
  }
  const files = project.rootNames.map((f) => (f.endsWith('.qx') ? f + '.tsx' : f))
  // (with `/`: the native compiler asks for its files by `/`-separated paths on Windows too)
  const config = toPosix(join(root, '__qat_check__.tsconfig.json'))
  const text = virtualConfig(project, files)
  const api = new API({
    cwd: root,
    fs: {
      readFile: (p: string) => (toPosix(p) === config ? text : shadowOf(p)?.code),
      fileExists: (p: string) => (toPosix(p) === config || shadowOf(p) ? true : undefined),
    },
  })
  try {
    const program = api.updateSnapshot({ openProjects: [config] }).getProject(config).program
    const all: NativeDiagnostic[] = [...program.getSyntacticDiagnostics(), ...program.getSemanticDiagnostics(), ...program.getProgramDiagnostics()]
    const out: Diagnostic[] = []
    for (const d of all) {
      if (!d.fileName || /[\\/]node_modules[\\/]/.test(d.fileName) || d.fileName.endsWith('.d.ts')) continue
      const shadow = shadowOf(d.fileName)
      const file = shadow ? d.fileName.slice(0, -4) : d.fileName
      const start = shadow ? toSource(shadow, d.pos) : d.pos
      if (start === null) continue
      const end = shadow ? (toSource(shadow, d.end) ?? start) : d.end
      const source = readFileSync(file, 'utf8')
      if (letThrough(d.code, flatten(d), source, start)) continue
      const [line, col] = lineCol(source, start)
      const [endLine, endCol] = lineCol(source, end)
      out.push({ file: relativePosix(root, file), line, col, endLine, endCol, start, end, code: 'TS' + d.code, severity: d.category === 1 ? 'error' : 'warning', message: plain(d.code, flatten(d)) })
    }
    return out
  } finally {
    api.close()
  }
}

/**
 * Declarations through TypeScript 7's `tsc`: a mirror of `root` in node_modules/.qat/dts-mirror,
 * each `.qx` as its shadow `<name>.qx.tsx` (so it emits `<name>.qx.d.ts`), other sources copied.
 * Returns the declaration files, mirror-relative.
 */
export function nativeEmitDeclarations(project: Project, root: string): { dir: string; files: string[] } {
  const mirror = join(root, 'node_modules/.qat/dts-mirror')
  const out = join(mirror, '__out__')
  rmSync(mirror, { recursive: true, force: true })
  const files: string[] = []
  for (const f of project.rootNames) {
    const rel = relative(root, f)
    if (rel.startsWith('..')) continue
    const target = join(mirror, f.endsWith('.qx') ? rel + '.tsx' : rel)
    mkdirSync(dirname(target), { recursive: true })
    if (f.endsWith('.qx')) writeFileSync(target, qx2tsx(readFileSync(f, 'utf8'), { filename: f }).code)
    else copyFileSync(f, target)
    files.push(target)
  }
  // what the sources import besides code (JSON, declarations next to them) comes along
  const walk = (d: string) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name)
      if (e.isDirectory()) {
        if (!/^(node_modules|dist|\.git)$/.test(e.name)) walk(p)
      } else if (/\.(json|d\.ts)$/.test(e.name) && !e.name.startsWith('__qat')) {
        const target = join(mirror, relative(root, p))
        if (!existsSync(target)) mkdirSync(dirname(target), { recursive: true }), copyFileSync(p, target)
      }
    }
  }
  walk(root)
  const config = join(mirror, 'tsconfig.json')
  writeFileSync(config, virtualConfig(project, files, { noEmit: false, declaration: true, emitDeclarationOnly: true, rootDir: mirror, outDir: out, declarationDir: out }))
  const tsc = join(dirname(createRequire(join(root, 'package.json')).resolve('typescript/package.json')), 'bin/tsc')
  // (type errors do not stop declarations: noEmitOnError is off; `qatjs check` reports them)
  spawnSync(process.execPath, [tsc, '-p', config], { cwd: root, encoding: 'utf8' })
  const emitted: string[] = []
  const collect = (d: string) => {
    if (!existsSync(d)) return
    for (const e of readdirSync(d)) {
      const p = join(d, e)
      statSync(p).isDirectory() ? collect(p) : emitted.push(relative(out, p))
    }
  }
  collect(out)
  return { dir: out, files: emitted }
}
