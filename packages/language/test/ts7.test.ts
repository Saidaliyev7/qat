// TypeScript 7 (D121): a project that installs TypeScript 7 is checked by the native compiler, and
// its declarations are emitted by it. The Phase 2b corpus must give the same diagnostics as with
// TypeScript 6 (file, line, column, code), and the declarations the same files.
import { cpSync, mkdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { renderDiagnostic } from '@qatjs/compiler'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { checkAll, emitDeclarations } from '../src'
import { typescriptMajor } from '../src/native'
import { ERRORS, PASSES } from './cases'

const here = process.cwd() + '/packages/language/test/'
const ts7 = realpathSync(process.cwd() + '/packages/language/node_modules/typescript-7')
const ts6 = realpathSync(process.cwd() + '/packages/language/node_modules/typescript-6')

/** a copy of the corpus with its own node_modules/typescript: TypeScript 7 with `native`, else 6 (whatever the workspace's is: CI's TS 7 job switches it) */
function corpus(dir: string, native: boolean) {
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
  cpSync(here + 'lib', dir + 'lib', { recursive: true })
  const slug = (s: string) => s.replace(/[^a-z0-9]+/gi, '-').toLowerCase()
  for (const [name, src] of Object.entries(ERRORS)) writeFileSync(dir + 'e-' + slug(name) + '.qx', src.replace('@@', ''))
  for (const [name, src] of Object.entries(PASSES)) writeFileSync(dir + 'p-' + slug(name) + '.qx', src)
  mkdirSync(dir + 'node_modules', { recursive: true })
  symlinkSync(native ? ts7 : ts6, dir + 'node_modules/typescript', 'junction')
  writeFileSync(dir + 'package.json', `{ "name": "corpus${native ? 7 : 6}", "private": true }\n`)
}

const key = (d: { file: string; line: number; col: number; code: string }) => `${d.file}:${d.line}:${d.col} ${d.code}`

describe('TypeScript 7: the native compiler', () => {
  const six = here + '.ts7-six/'
  const seven = here + '.ts7-seven/'
  corpus(six, false)
  corpus(seven, true)

  it('is detected from the project’s own install', () => {
    expect(typescriptMajor(seven)).toBe(7)
    expect(typescriptMajor(six)).toBe(6)
  })

  it('reports what TypeScript 6 reports on the corpus (100 files): same files, lines, columns and codes', async () => {
    const [a, b] = [await checkAll(six), await checkAll(seven)]
    expect(a.length).toBeGreaterThan(60)
    expect(b.map(key).sort()).toEqual(a.map(key).sort())
    // and the messages read the same where TypeScript did not reword them
    const same = b.filter((d) => a.some((x) => key(x) === key(d) && x.message === d.message)).length
    expect(same / b.length).toBeGreaterThan(0.9)
  }, 120_000)

  it('emits the same declaration files, with the components typed', () => {
    const out6 = emitDeclarations(six + 'lib', six + 'types')
    const out7 = emitDeclarations(seven + 'lib', seven + 'types')
    expect(out7).toEqual(out6)
    const toggle = readFileSync(join(seven, 'types/toggle.qx.d.ts'), 'utf8')
    expect(toggle).toContain('export default function Toggle')
    expect(toggle).toContain("'update:value': boolean")
  }, 120_000)
})

describe('QX-TS7-NO-PLUGIN', () => {
  /** a project with the tsserver plugin configured, on TypeScript `ts` */
  const project = (dir: string, ts: string) => {
    rmSync(dir, { recursive: true, force: true })
    mkdirSync(dir + 'node_modules', { recursive: true })
    symlinkSync(ts, dir + 'node_modules/typescript', 'junction')
    writeFileSync(dir + 'package.json', '{ "name": "plugin-app", "private": true }\n')
    writeFileSync(dir + 'tsconfig.json', '{\n  "compilerOptions": {\n    "strict": true,\n    "plugins": [{ "name": "@qatjs/typescript-plugin" }]\n  }\n}\n')
    writeFileSync(dir + 'app.qx', 'export default function App() {\n  return <p>hi</p>\n}\n')
  }
  it('TypeScript 7 with the plugin configured: an info at the plugin, pointing to qatjs lsp; TypeScript 6: nothing', async () => {
    project(here + '.ts7-plugin/', ts7)
    const [d] = (await checkAll(here + '.ts7-plugin/')).filter((x) => x.code === 'QX-TS7-NO-PLUGIN')
    expect(d).toMatchObject({ file: 'tsconfig.json', line: 4, col: 27, severity: 'info' })
    expect(d.message).toMatch(/TypeScript 7\.\d+\.\d+ loads no plugins/)
    // (what to use instead: the fix line, B6)
    expect(renderDiagnostic(d)).toContain('`qatjs lsp`')
    project(here + '.ts6-plugin/', ts6)
    expect((await checkAll(here + '.ts6-plugin/')).filter((x) => x.code === 'QX-TS7-NO-PLUGIN')).toEqual([])
  }, 120_000)
})
