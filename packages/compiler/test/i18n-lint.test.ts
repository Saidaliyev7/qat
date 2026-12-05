// The i18n checks at the project's level (package.json#qat.lint) and under `qat-ignore`: they are
// made by a pass of their own and were pushed as made, so `"i18n-bare-text": "off"` did nothing —
// an app that is not translated yet had a warning for every line of text (D374).
import { describe, expect, it } from 'vitest'
import { compile } from '../src/index'

const i18n = { keys: { en: ['home.title'] } }
const src = `import { t } from '@qatjs/core/i18n'
export default function Home() {
  return <main><h1>{t('home.title')}</h1><p>Orders this week</p><p>{t('home.gone')}</p></main>
}
`
const codes = (lint?: Record<string, 'off' | 'warn' | 'error'>, source = src) => compile(source, { filename: 'home.qx', i18n, lint }).diagnostics.filter((d) => d.code.startsWith('QX-I18N-')).map((d) => `${d.code} ${d.severity}`).sort().reverse()

describe('the i18n checks and package.json#qat.lint', () => {
  it('as made, without a level', () => {
    expect(codes()).toEqual(['QX-I18N-MISSING-KEY error', 'QX-I18N-BARE-TEXT warning'])
  })
  it('off, warn and error for each code', () => {
    expect(codes({ 'i18n-bare-text': 'off' })).toEqual(['QX-I18N-MISSING-KEY error'])
    expect(codes({ 'i18n-bare-text': 'error', 'i18n-missing-key': 'warn' })).toEqual(['QX-I18N-MISSING-KEY warning', 'QX-I18N-BARE-TEXT error'])
    expect(codes({ 'i18n-bare-text': 'off', 'i18n-missing-key': 'off' })).toEqual([])
  })
  it('qat-ignore on the line above', () => {
    const ignored = src.replace('  return <main>', '  // qat-ignore i18n-bare-text, i18n-missing-key\n  return <main>')
    expect(codes(undefined, ignored)).toEqual([])
  })
})
