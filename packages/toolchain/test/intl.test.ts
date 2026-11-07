// qat/ui's language modules (D241): @qatjs/ui/intl-<lang> is imported by a module that reads the
// registry, only when the app is configured for that language (locales/<l>.json, <html lang>).
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { intlImports, intlLocales } from '../src/intl.js'
import { createTransformer } from '../src/transform.js'

const base = join(process.cwd(), 'packages/toolchain/test/.out/intl')
const project = (name: string, files: Record<string, string>) => {
  const root = join(base, name)
  rmSync(root, { recursive: true, force: true })
  for (const [f, text] of Object.entries(files)) {
    mkdirSync(join(root, f, '..'), { recursive: true })
    writeFileSync(join(root, f), text)
  }
  return root
}
const reader = `export default function D() { return <p>{(globalThis as any).__qat_intl?.az ? 'az' : 'intl'}</p> }\n`
const env = { names: { public: [], private: [] }, client: {}, runtime: [] }

describe('qat/ui language modules', () => {
  it('the configured languages that have a module: from locales/<l>.json and <html lang>', () => {
    expect(intlLocales(project('none', { 'index.html': '<html lang="en">' }))).toEqual([])
    expect(intlLocales(project('html', { 'index.html': '<html lang="az-Latn-AZ">' }))).toEqual(['az'])
    expect(intlLocales(project('catalog', { 'index.html': '<html lang="en">', 'locales/en.json': '{}', 'locales/az.json': '{}' }))).toEqual(['az'])
  })
  it('the import goes to a module that reads the registry, at its end; no other module, and no app without the language, gets it', () => {
    expect(intlImports('const x = globalThis.__qat_intl', ['az'])).toBe(`const x = globalThis.__qat_intl\nimport '@qatjs/ui/intl-load-az';\n`)
    expect(intlImports('const x = 1', ['az'])).toBe('const x = 1')
    expect(intlImports('const x = globalThis.__qat_intl', [])).toBe('const x = globalThis.__qat_intl')
  })
  it('qatjs dev: a .qx that reads it, in an app configured for az, imports @qatjs/ui/intl-az; in an English app it does not', async () => {
    const az = project('dev-az', { 'index.html': '<html lang="az">', 'src/d.qx': reader })
    const en = project('dev-en', { 'index.html': '<html lang="en">', 'src/d.qx': reader })
    const a = await createTransformer({ root: az, env }).transform(join(az, 'src/d.qx'))
    const e = await createTransformer({ root: en, env }).transform(join(en, 'src/d.qx'))
    expect([a.code.includes(`import '@qatjs/ui/intl-load-az'`), e.code.includes('@qatjs/ui/intl-load-az')]).toEqual([true, false])
  })
})
