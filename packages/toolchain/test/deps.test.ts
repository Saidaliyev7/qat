// What package.json and node_modules disagree on (14 D, quick-start Q2, Q3): a dependency not
// installed (qatjs dev says so at start), and a package the app imports — as it compiles — that
// package.json does not list (QX-DEP-MISSING in qatjs check: dev's import map would not have it).
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { missingDeps, packageOf, undeclaredImports } from '../src/deps.js'

const app = join(import.meta.dirname, '.out/deps-app')
const setup = (deps: Record<string, string>, files: Record<string, string>) => {
  rmSync(app, { recursive: true, force: true })
  mkdirSync(join(app, 'src'), { recursive: true })
  writeFileSync(join(app, 'package.json'), JSON.stringify({ name: 'deps-app', type: 'module', dependencies: deps }))
  for (const [f, code] of Object.entries(files)) writeFileSync(join(app, f), code)
  return Object.keys(files).map((f) => join(app, f))
}

describe('package.json against node_modules', () => {
  it('a package name from a specifier; relative, #, ~, URL and node: ones are none', () => {
    expect(['@qatjs/load/pages', 'lodash/get', './x.js', '#src/a', '~docs', 'virtual:x', 'https://a/b.js', 'node:fs'].map(packageOf)).toEqual(['@qatjs/load', 'lodash', null, null, null, null, null, null])
  })
  it('a dependency listed and not installed (the repository resolves @qatjs/core from its own node_modules)', () => {
    setup({ '@qatjs/core': '*', 'left-pad-never-installed': '1.0.0' }, {})
    expect(missingDeps(app)).toEqual(['left-pad-never-installed'])
  })
  it('QX-DEP-MISSING: load() compiles to an import of @qatjs/load, which package.json lacks; a builtin, the app itself and a listed one are fine', () => {
    const files = setup({ '@qatjs/core': '*' }, {
      'src/page.qx': "export default function Page() {\n  let r = load(() => fetch('/api').then((x) => x.json()))\n  return <p>{r.data}</p>\n}\n",
      'src/util.js': "import { readFileSync } from 'node:fs'\nimport { x } from 'deps-app/x'\nimport { signal } from '@qatjs/core'\nexport { readFileSync, x, signal }\n",
    })
    expect(undeclaredImports(app, files).map((d) => [d.file, d.code, d.severity, d.message.split(',')[0]])).toEqual([['src/page.qx', 'QX-DEP-MISSING', 'warning', 'src/page.qx imports @qatjs/load (as it compiles)']])
    writeFileSync(join(app, 'package.json'), JSON.stringify({ name: 'deps-app', dependencies: { '@qatjs/core': '*', '@qatjs/load': '*' } }))
    expect(undeclaredImports(app, files)).toEqual([])
  })
})
