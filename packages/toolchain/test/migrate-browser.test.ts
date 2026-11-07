// The migrate playground's engine: auditImports() (the audit's tables on import specifiers, pure),
// importsOf(), and the browser build of convert() (dist/browser/qat-migrate.js, `pnpm build` first),
// which converts exactly what the Node build converts, with no Node API and no file read.
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { parseSync } from 'oxc-parser'
import { describe, expect, it } from 'vitest'
import { audit, auditImports, convert, importsOf, packageOf } from '../src/migrate.js'

const sample = join(process.cwd(), 'examples/migrate/react-checkout')
const file = join(process.cwd(), 'packages/toolchain/dist/browser/qat-migrate.js')
const wasm = join(process.cwd(), 'packages/toolchain/dist/browser/oxc-parser.wasm')

describe('auditImports', () => {
  it('reduces specifiers to packages, once each, in order; skips relative, absolute, #imports and URLs', () => {
    expect(['react', 'react-dom/client', './a.js', '../b', '/c.js', '#lib', 'node:fs', 'https://x.dev/m.js', '@mui/material/Button', 'react', '@mui/material'].map(packageOf)).toEqual(['react', 'react-dom', null, null, null, null, null, null, '@mui/material', 'react', '@mui/material'])
    expect(auditImports(['react', 'react-dom/client', './App', 'react']).map((r) => r.name)).toEqual(['react', 'react-dom'])
  })

  it('uses the dictionary tables and the keep-via-bridge-react rule', () => {
    const rows = Object.fromEntries(auditImports(['react', 'react-router-dom', '@tanstack/react-query', 'redux', 'next/link', '@mui/material/Button', 'recharts', 'date-fns/format', '@types/react', 'some-react', 'lodash']).map((r) => [r.name, [r.verdict, r.detail]]))
    expect(rows.react).toEqual(['replaced by', 'qat'])
    expect(rows['react-router-dom']).toEqual(['replaced by', '@qatjs/router'])
    expect(rows['@tanstack/react-query']).toEqual(['replaced by', '@qatjs/load'])
    expect(rows.redux[0]).toBe('works as is')
    expect(rows.redux[1]).toContain('@qatjs/store')
    expect(rows.next[0]).toBe('no equivalent')
    expect(rows['@mui/material'][0]).toBe('keep via bridge-react')
    expect(rows.recharts[0]).toBe('keep via bridge-react')
    expect(rows['some-react'][0]).toBe('keep via bridge-react')
    expect(rows['date-fns']).toEqual(['works as is', 'framework-independent'])
    expect(rows.lodash).toEqual(['works as is', 'framework-independent'])
    expect(rows['@types/react'][1]).toContain('Qat ships its types')
  })

  it('a package’s own metadata decides when it is given (as audit() reads it from node_modules)', () => {
    const metadata = (name: string) => (name === 'widgets' ? { peerDependencies: { react: '^19' } } : name === 'react-like-name' ? { dependencies: {} } : null)
    const rows = Object.fromEntries(auditImports(['widgets', 'react-like-name'], { metadata }).map((r) => [r.name, r.verdict]))
    expect(rows).toEqual({ widgets: 'keep via bridge-react', 'react-like-name': 'works as is' })
  })

  it('audit() is auditImports() over package.json, with the ranges', () => {
    const pkg = JSON.parse(readFileSync(join(sample, 'package.json'), 'utf8'))
    const deps = { ...pkg.dependencies, ...pkg.devDependencies }
    const rows = audit(sample)
    expect(rows.map((r) => r.name)).toEqual(Object.keys(deps))
    expect(rows.map(({ range, ...r }) => (expect(range).toBe(deps[r.name]), r))).toEqual(auditImports(Object.keys(deps)))
  })

  it('importsOf: static, dynamic, re-exports and require', () => {
    const src = "import React, { useState } from 'react'\nimport type { X } from './types'\nexport * from 'zustand'\nexport { a } from '@mui/material/Button'\nconst m = import('recharts')\nconst c = require('classnames')\nexport function A() { return <p /> }\n"
    expect(importsOf(src, 'App.tsx')).toEqual(['react', './types', 'zustand', '@mui/material/Button', 'recharts', 'classnames'])
  })
})

describe.skipIf(!existsSync(file))('qat-migrate.js (the browser build)', () => {
  it('imports nothing: no Node built-ins, no packages; the parser .wasm is fetched next to it', () => {
    const text = readFileSync(file, 'utf8')
    const { program } = parseSync('qat-migrate.js', text)
    expect(program.body.filter((s: any) => s.type === 'ImportDeclaration' || (s.type.startsWith('Export') && s.source)).map((s: any) => s.source.value)).toEqual([])
    expect(text).not.toMatch(/\bnode:(fs|path|net|os|child_process)\b/)
    expect(text).toContain('oxc-parser.wasm')
    expect(existsSync(wasm)).toBe(true)
  })

  it('converts every file of the React sample exactly as the Node build does, both targets; the audit too', async () => {
    ;(globalThis as any).__QAT_PARSER_WASM__ = readFileSync(wasm)
    const browser = await import(/* @vite-ignore */ file)
    const files: string[] = []
    const walk = (d: string) => readdirSync(d, { withFileTypes: true }).forEach((e) => (e.isDirectory() ? walk(join(d, e.name)) : /\.(jsx|js)$/.test(e.name) && files.push(join(d, e.name))))
    walk(join(sample, 'src'))
    expect(files.length).toBeGreaterThan(5)
    let converted = 0
    for (const f of files) {
      const source = readFileSync(f, 'utf8')
      for (const to of ['tsx', 'qx']) {
        // (the browser build's paths are POSIX, as a page's are; Node's take either)
        const a = browser.convert(source, { file: f.replaceAll('\\', '/'), to })
        const b = convert(source, { file: f.replaceAll('\\', '/'), to })
        expect(a).toEqual(b)
        if (a) converted++
      }
      expect(browser.importsOf(source, f)).toEqual(importsOf(source, f))
      expect(browser.auditImports(browser.importsOf(source, f))).toEqual(auditImports(importsOf(source, f)))
    }
    expect(converted).toBeGreaterThan(10)
  })
})
