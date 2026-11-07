// Additions §3.3: `.qx` and `.tsx` compile to the same output; the `.tsx` half type-checks with
// plain TypeScript (no Qat tooling: no plugin, no shadow files).
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { transformSync } from 'esbuild'
// (TypeScript 6's program API: a test utility; TypeScript 7 has no JavaScript API)
import ts from 'typescript-6'
import { describe, expect, it } from 'vitest'
import { compile } from '../../src/index'
import { LIB, PAIRS } from './pairs'

const dir = process.cwd() + '/packages/compiler/test/.out/parity/'
const slug = (s: string) => s.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase()
/** "after formatting": esbuild reprints both with the same layout and quotes */
const format = (code: string) => transformSync(code, { format: 'esm', loader: 'js' }).code
// (the compiler resolves with the platform's paths: on Windows `D:\\x\\a.css` for `/x/a.css`)
const norm = (p: string) => p.replaceAll('\\', '/').replace(/^[A-Za-z]:/, '')
const readFile = (path: string) => LIB[norm(path).slice(norm(dir).length)]

const errors = (r: ReturnType<typeof compile>) => r.diagnostics.filter((d) => d.severity === 'error').map((d) => `${d.code} ${d.line}:${d.col} ${d.message}`)

describe(`${Object.keys(PAIRS).length} .qx/.tsx pairs compile to byte-identical output`, () => {
  for (const [name, [qx, tsx]] of Object.entries(PAIRS))
    it(name, () => {
      const a = compile(qx, { filename: dir + slug(name) + '.qx' })
      const b = compile(tsx, { filename: dir + slug(name) + '.tsx', readFile })
      expect(errors(a)).toEqual([])
      expect(errors(b)).toEqual([])
      expect(format(b.code)).toBe(format(a.code))
    })
})

describe('the .tsx half type-checks with plain tsc --noEmit', () => {
  it('no diagnostics', () => {
    rmSync(dir, { recursive: true, force: true })
    for (const [f, src] of Object.entries(LIB)) {
      mkdirSync(dirname(dir + f), { recursive: true })
      writeFileSync(dir + f, src)
    }
    const files = Object.entries(PAIRS).map(([name, [, tsx]]) => {
      writeFileSync(dir + slug(name) + '.tsx', tsx)
      return dir + slug(name) + '.tsx'
    })
    writeFileSync(dir + 'css.d.ts', `declare module '*.css' {}\n`)
    const options: ts.CompilerOptions = {
      strict: true,
      noEmit: true,
      jsx: ts.JsxEmit.Preserve,
      jsxImportSource: '@qatjs/core',
      module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      target: ts.ScriptTarget.ES2022,
      lib: ['lib.es2023.d.ts', 'lib.dom.d.ts', 'lib.dom.iterable.d.ts'],
      types: [],
      noUnusedLocals: true,
    }
    const program = ts.createProgram([...files, dir + 'css.d.ts', ...Object.keys(LIB).filter((f) => /\.tsx?$/.test(f)).map((f) => dir + f)], options)
    const ds = ts.getPreEmitDiagnostics(program).map((d) => {
      const pos = d.file && d.start !== undefined ? d.file.getLineAndCharacterOfPosition(d.start) : null
      return `${d.file?.fileName.slice(dir.length) ?? ''}:${pos ? pos.line + 1 + ':' + (pos.character + 1) : ''} TS${d.code} ${ts.flattenDiagnosticMessageText(d.messageText, '\n').split('\n')[0]}`
    })
    expect(ds.join("\n")).toBe("")
  }, 30_000) // a full tsc program: seconds under a parallel run
})

describe('the benchmark app (additions §3.3)', () => {
  it('compiled from .tsx it is the .qx build (only the heading text differs)', async () => {
    const { readFileSync } = await import('node:fs')
    const bench = process.cwd() + '/benchmarks/js-framework-benchmark/src/'
    for (const [qxFile, tsxFile] of [['qat-qx/app.qx', 'qat-tsx/app.tsx'], ['qat-qx/button.qx', 'qat-tsx/button.tsx']]) {
      const a = compile(readFileSync(bench + qxFile, 'utf8'), { filename: bench + qxFile }).code
      const b = compile(readFileSync(bench + tsxFile, 'utf8'), { filename: bench + tsxFile }).code
      const same = (c: string) => format(c).replace('(.tsx)', '(.qx)').replace(/"\.\/button(\.qx)?"/, '"./button"').replace(/^\/\/.*\n/gm, '')
      expect(same(b)).toBe(same(a))
    }
  })
})
