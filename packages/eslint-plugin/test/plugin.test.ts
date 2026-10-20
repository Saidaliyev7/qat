// qat/check through ESLint's own API (Linter and ESLint, on ESLint 10 and 9): positions, codes,
// severities, fixes (--fix with outputFixes), suggestions, package.json#qat.lint, cross-file
// checks, and .tsx files that import qat.
import { cpSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import * as eslint10 from 'eslint'
import * as eslint9 from 'eslint-v9'
import tseslint from 'typescript-eslint'
import { afterAll, describe, expect, it } from 'vitest'
import qat, { diagnose, isQatFile } from '../src/index'

const fixtures = fileURLToPath(new URL('./fixtures/', import.meta.url))
const read = (f: string) => readFileSync(join(fixtures, f), 'utf8')
const tsx = { files: ['**/*.tsx'], languageOptions: { parser: tseslint.parser as any } }

const temps: string[] = []
afterAll(() => temps.forEach((d) => rmSync(d, { recursive: true, force: true })))

describe.each([
  ['ESLint 10', eslint10],
  ['ESLint 9', eslint9 as unknown as typeof eslint10],
])('%s', (_, { ESLint, Linter }) => {
  const linter = new Linter({ cwd: fixtures, configType: 'flat' } as any)
  const config = [tsx, ...qat.configs.recommended]
  const lint = (file: string, cfg: any[] = config) => linter.verify(read(file), cfg, { filename: join(fixtures, file) })

  it('reports compiler diagnostics on .qx with positions, codes and fixes', () => {
    const messages = lint('counter.qx')
    expect(messages.map((m) => [m.ruleId, m.severity, m.line, m.column, m.endLine, m.endColumn, m.message])).toEqual([
      ['qat/check', 2, 3, 18, 3, 27, 'QX-REACT-ATTR: `className` is React syntax; in Qat write `class`'],
      ['qat/check', 2, 3, 34, 3, 41, 'QX-REACT-ATTR: `onClick` is React syntax; in Qat write `on:click`'],
    ])
    const src = read('counter.qx')
    expect(messages[0].fix).toEqual({ range: [src.indexOf('className'), src.indexOf('className') + 9], text: 'class' })
    expect(messages[1].suggestions?.map((s) => s.desc)).toEqual(['use on:click'])
  })

  it('applies the fix-its (verifyAndFix)', () => {
    const r = linter.verifyAndFix(read('counter.qx'), config, { filename: join(fixtures, 'counter.qx') })
    expect(r.fixed).toBe(true)
    expect(r.messages).toEqual([])
    expect(r.output).toContain('<button class="btn" on:click={() => count++}>')
    expect(r.output).toContain('<style>') // the rest of the file is untouched
  })

  it('maps severity from the diagnostic; the rule level is the ceiling', () => {
    const messages = lint('warn.qx')
    expect(messages.map((m) => [m.severity, m.line, m.column, m.message.split(':')[0]])).toEqual([[1, 5, 9, 'QX-REACTIVE-ARG']])
    // the compiler's further fix-its are suggestions
    expect(messages[0].suggestions?.map((s) => s.desc)).toEqual(['pass the signal: ref(n)', 'pass a getter: () => n'])
    const asWarnings = [...qat.configs.recommended, { files: ['**/*.qx'], rules: { 'qat/check': 'warn' } }]
    expect(lint('counter.qx', asWarnings).map((m) => m.severity)).toEqual([1, 1])
  })

  it('reads package.json#qat.lint (key-outside-for is off in the fixtures)', () => {
    expect(lint('warn.qx').some((m) => m.message.startsWith('QX-KEY-OUTSIDE-FOR'))).toBe(false)
    // the same source in a project without that setting
    const outside = new Linter({ cwd: join(fixtures, '..'), configType: 'flat' } as any)
    const elsewhere = outside.verify(read('warn.qx'), config, { filename: join(fixtures, '../warn.qx') })
    expect(elsewhere.map((m) => m.message.split(':')[0])).toContain('QX-KEY-OUTSIDE-FOR')
  })

  it('reports structural errors at the opening location (no fix)', () => {
    const messages = lint('unclosed.qx')
    expect(messages.map((m) => [m.severity, m.line, m.column, m.message, !!m.fix])).toEqual([[2, 3, 5, 'QX-BLOCK-UNCLOSED: {if} is never closed; add {/if}', false]])
  })

  it('checks components across files (events against the child emits)', () => {
    const messages = lint('list.qx')
    expect(messages.map((m) => [m.line, m.message.split(':')[0]])).toEqual([[7, 'QX-EVENT-UNDECLARED']])
    expect(messages[0].message).toContain('`drop`')
    expect(lint('card.qx')).toEqual([])
  })

  it('lints .tsx files that import qat, and leaves React files alone', () => {
    const messages = lint('counter.tsx')
    expect(messages.map((m) => [m.ruleId, m.line, m.column, m.message.split(':')[0]])).toEqual([['qat/check', 5, 18, 'QX-REACT-ATTR']])
    expect(lint('react.tsx')).toEqual([])
  })

  it('other rules see an empty module in .qx files', () => {
    const all = [{ rules: { 'no-undef': 'error', 'no-unused-vars': 'error' } }, tsx, ...qat.configs.recommended] as any[]
    expect(lint('card.qx', all)).toEqual([])
    expect(lint('counter.qx', all).every((m) => m.ruleId === 'qat/check')).toBe(true)
  })

  it('eslint --fix: ESLint.outputFixes writes the fixed files', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'qat-eslint-'))
    temps.push(dir)
    cpSync(fixtures, dir, { recursive: true })
    const engine = new ESLint({ cwd: dir, fix: true, overrideConfigFile: true, overrideConfig: config as any })
    const results = await engine.lintFiles(['counter.qx', 'counter.tsx', 'warn.qx'])
    await ESLint.outputFixes(results)
    expect(readFileSync(join(dir, 'counter.qx'), 'utf8')).toContain('<button class="btn" on:click={() => count++}>')
    expect(readFileSync(join(dir, 'counter.tsx'), 'utf8')).toContain('<button class="btn" on:click=')
    // a warning's fix is applied too; the source now passes `ref(n)`
    expect(readFileSync(join(dir, 'warn.qx'), 'utf8')).toContain('track(ref(n))')
    const after = await new ESLint({ cwd: dir, overrideConfigFile: true, overrideConfig: config as any }).lintFiles(['*.qx', '*.tsx'])
    expect(after.flatMap((r) => r.messages.map((m) => `${r.filePath.slice(dir.length + 1)} ${m.message}`))).toEqual([
      'list.qx QX-EVENT-UNDECLARED: <Card> does not declare the event `drop` (in card.qx); add it to emits<…>()',
      'unclosed.qx QX-BLOCK-UNCLOSED: {if} is never closed; add {/if}',
    ])
  })
})

describe('helpers', () => {
  it('isQatFile: .qx always; .tsx/.jsx when they import qat', () => {
    expect(isQatFile('a.qx', '')).toBe(true)
    expect(isQatFile('a.tsx', "import { state } from 'qat'")).toBe(true)
    expect(isQatFile('a.jsx', 'import { link } from "qat/router"')).toBe(true)
    expect(isQatFile('a.tsx', '/** @jsxImportSource qat */')).toBe(true)
    expect(isQatFile('a.tsx', "import React from 'react'")).toBe(false)
    expect(isQatFile('a.ts', "import { signal } from 'qat'")).toBe(false)
  })

  it('diagnose is check() on the file and the components it imports', () => {
    expect(diagnose(join(fixtures, 'list.qx'), read('list.qx')).map((d) => d.code)).toEqual(['QX-EVENT-UNDECLARED'])
  })
})
