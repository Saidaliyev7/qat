// `.d.ts` output (fix prompt B2): emitted declarations type a plain TypeScript consumer, no plugin.
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
// (TypeScript 6's program API: a test utility; TypeScript 7 has no JavaScript API)
import ts from 'typescript-6'
import { describe, expect, it } from 'vitest'
import { emitDeclarations } from '../src'

const dir = process.cwd() + '/packages/language/test/.dts/'
rmSync(dir, { recursive: true, force: true })
mkdirSync(dir + 'src', { recursive: true })
cpSync(process.cwd() + '/packages/language/test/lib', dir + 'src', { recursive: true })
const written = emitDeclarations(dir + 'src', dir + 'types')

describe('qatjs dts', () => {
  it('writes <name>.qx.d.ts for every component, and the .ts modules\' declarations', () => {
    expect(written).toEqual(['../types/card.qx.d.ts', '../types/editor.qx.d.ts', '../types/plain.qx.d.ts', '../types/store.d.ts', '../types/table.qx.d.ts', '../types/tabs.qx.d.ts', '../types/toggle.qx.d.ts', '../types/types.d.ts'])
  })

  it('a component declaration carries its props, handle and events', () => {
    expect(readFileSync(dir + 'types/toggle.qx.d.ts', 'utf8')).toMatchInlineSnapshot(`
      "/** @jsxImportSource @qatjs/core */
      export default function Toggle({ value, label }: {
          value: boolean;
          label?: string;
      }): import("@qatjs/core").QatComponentResult<never, {
          'update:value': boolean;
          change: [value: boolean, source: string];
      }>;
      "
    `)
    expect(readFileSync(dir + 'types/editor.qx.d.ts', 'utf8')).toContain('QatComponentResult<{\n    focus: () => void | undefined;\n    getValue: () => string;\n}, never>')
    for (const f of written) expect(readFileSync(dir + 'src/' + f, 'utf8')).not.toMatch(/qx-env|__qx_/)
  })

  it('plain tsc type-checks a .tsx consumer against them', () => {
    writeFileSync(
      dir + 'types/app.tsx',
      `import Toggle from './toggle.qx'
import Editor from './editor.qx'
import Card from './card.qx'
import type { Expose } from '@qatjs/core/jsx-runtime'
let on = false
let ed: Expose<typeof Editor> | undefined
export const ok = <div>
  <Toggle bind:value={on} on:change={(v, src) => String(v) + src.length} />
  <Editor ref={(h) => (ed = h)} />
  <Card title="t">{() => 'body'}</Card>
</div>
export const bad = <Toggle value={1} />
export const focus = () => ed?.focus()
`,
    )
    const options: ts.CompilerOptions = { strict: true, noEmit: true, jsx: ts.JsxEmit.Preserve, jsxImportSource: '@qatjs/core', module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.Bundler, target: ts.ScriptTarget.ES2022, lib: ['lib.es2023.d.ts', 'lib.dom.d.ts'], skipLibCheck: true }
    const p = ts.createProgram([dir + 'types/app.tsx'], options)
    const ds = ts.getPreEmitDiagnostics(p).map((d) => {
      const { line, character } = d.file!.getLineAndCharacterOfPosition(d.start!)
      return `${d.file!.fileName.slice(dir.length)}:${line + 1}:${character + 1} TS${d.code}`
    })
    expect(ds).toEqual(['types/app.tsx:12:28 TS2322'])
  })
})
