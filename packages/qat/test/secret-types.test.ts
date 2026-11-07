// Secret<T> is a branded type (13.1, D318): a secret is not its value to TypeScript — passing one
// where a string goes (`fetch`, `localStorage.setItem`) is a type error, in .ts and .tsx alike (and
// in .qx, whose shadow TSX imports the same types); `reveal` is the one function from Secret<T> to T.
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// (TypeScript's classic API, a program per case: @qatjs/language's copy, which the TS 7 job leaves on
// TS 6 — TS 7 has no such API; its checker is the job's typecheck and scripts/ci/ts7.mjs, 14)
const ts: typeof import('typescript') = createRequire(join(import.meta.dirname, '../../language/package.json'))('typescript')

// (TypeScript names files with `/` on every OS: the case's own name, and the import, so, 14 D)
const posix = (p: string) => p.replaceAll('\\', '/')
const src = posix(join(import.meta.dirname, '../src/secret.ts'))
const errorsOf = (code: string, file = 'case.ts') => {
  const host = ts.createCompilerHost({})
  const name = posix(join(import.meta.dirname, file))
  const read = host.readFile
  host.readFile = (f) => (posix(f) === name ? code : read(f))
  const exists = host.fileExists
  host.fileExists = (f) => posix(f) === name || exists(f)
  const program = ts.createProgram([name], { strict: true, noEmit: true, lib: ['lib.es2023.d.ts', 'lib.dom.d.ts'], jsx: ts.JsxEmit.Preserve, module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.Bundler, target: ts.ScriptTarget.ES2022, types: [] }, host)
  return ts.getPreEmitDiagnostics(program).filter((d) => posix(d.file?.fileName ?? '') === name).map((d) => ts.flattenDiagnosticMessageText(d.messageText, '\n').split('\n')[0])
}
const I = `import { secret, reveal, type Secret } from ${JSON.stringify(src.replace(/\.ts$/, ''))}\n`

describe('Secret<T>, typed', () => {
  it('a secret is not a string to TypeScript; reveal() is', () => {
    expect(errorsOf(I + `const t = secret('x')\nfetch(t)`)).toEqual([expect.stringMatching(/not assignable to parameter of type 'RequestInfo \| URL'/)])
    expect(errorsOf(I + `const t = secret('x')\nlocalStorage.setItem('k', t)`)).toEqual([expect.stringMatching(/not assignable to parameter of type 'string'/)])
    expect(errorsOf(I + `const t = secret('x')\nfetch(reveal(t))\nconst s: Secret<string> = t\nconst v: string = reveal(s)\nvoid v`)).toEqual([])
  }, 30_000) // (a TypeScript program per case: seconds under a loaded suite)
  it('a secret object’s fields are secrets too; .tsx alike', () => {
    expect(errorsOf(I + `const u = secret({ email: 'a' })\nconst e: string = u.email`)).toEqual([expect.stringMatching(/not assignable to type 'string'/)])
    expect(errorsOf(I + `const u = secret({ email: 'a' })\nconst e: string = reveal(u.email)\nvoid e`, 'case.tsx')).toEqual([])
  }, 30_000)
})
