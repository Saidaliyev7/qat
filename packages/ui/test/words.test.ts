// @vitest-environment happy-dom
// qat/ui's own words (9c B1): every user-facing string of a component goes through say(), whose
// English is the catalog intl/en.js (generated); intl/az.js has every key, with the same holes; an
// az page reads Azerbaijani, any other page the English written at the call.
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { say } from '../components/_core/core'
import { source, words } from '../scripts/words.mjs'
import az from '../intl/az.js'

const here = join(import.meta.dirname, '..')
const holes = (t: string) => [...t.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort()

describe('qat/ui words', () => {
  afterEach(() => (document.documentElement.lang = ''))
  it('intl/en.js is the components’ say() calls (node scripts/words.mjs)', () => {
    expect(readFileSync(join(here, 'intl/en.js'), 'utf8')).toBe(source(words()))
  })
  it('each .tsx twin says the same keys as its .qx', () => {
    const keys = (f: string) => [...readFileSync(f, 'utf8').matchAll(/\bsay\(\s*'(\w+)'/g)].map((m) => m[1]).sort()
    const dir = join(here, 'components')
    for (const c of readdirSync(dir).filter((d) => !d.includes('.') && !d.startsWith('_')))
      for (const f of readdirSync(join(dir, c)).filter((f) => f.endsWith('.qx'))) expect(keys(join(dir, c, f.replace(/\.qx$/, '.tsx'))), f).toEqual(keys(join(dir, c, f)))
  })
  it('intl/az.js has every key, with the same holes, and nothing else', () => {
    const en = words()
    expect(Object.keys(az.words!).sort()).toEqual(Object.keys(en).sort())
    for (const [k, v] of Object.entries(en)) expect(holes(az.words![k]), k).toEqual(holes(v))
  })
  it('say(): the page’s language from the registry, else the English at the call, holes filled', () => {
    expect(say('selected', '{n} selected', { n: 3 })).toBe('3 selected')
    document.documentElement.lang = 'az-AZ'
    expect(say('selected', '{n} selected', { n: 3 })).toBe('3 seçilib')
    expect(say('close', 'Close')).toBe('Bağla')
    document.documentElement.lang = 'de'
    expect(say('close', 'Close')).toBe('Close')
  })
})
