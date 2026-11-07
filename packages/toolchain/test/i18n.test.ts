// @qatjs/core/i18n (Phase 9a B4): ICU messages compiled at build (packages/toolchain/src/icu.js) and walked
// by the runtime (packages/qat/src/i18n.ts) — plural, selectordinal, select, number, `#`, offsets,
// exact matches, quoting — with the plural rules of az, en, ru and tr from Intl.PluralRules; the
// dev catalog and a locale switch.
// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest'
import { argsOf, compileDictionary, compileMessage } from '../src/icu.js'

describe('compileMessage: ICU to the runtime form', () => {
  it('plain text stays a string; arguments, plural, select, number become parts', () => {
    expect(compileMessage('Hello')).toBe('Hello')
    expect(compileMessage('Hi {name}!')).toEqual(['Hi ', ['name'], '!'])
    expect(compileMessage('{count, plural, one {# item} other {# items}}')).toEqual([['count', 'cardinal', { one: [['#'], ' item'], other: [['#'], ' items'] }]])
    expect(compileMessage('{n, selectordinal, one {#st} two {#nd} few {#rd} other {#th}}')).toEqual([['n', 'ordinal', { one: [['#'], 'st'], two: [['#'], 'nd'], few: [['#'], 'rd'], other: [['#'], 'th'] }]])
    expect(compileMessage('{role, select, admin {Admin} other {User}}')).toEqual([['role', 's', { admin: 'Admin', other: 'User' }]])
    expect(compileMessage('Total: {sum, number}')).toEqual(['Total: ', ['sum', 'n']])
    expect(compileMessage('{n, plural, offset:1 =0 {nobody} one {you} other {you and # others}}')).toEqual([['n', 'cardinal', { '=0': 'nobody', one: 'you', other: ['you and ', ['#'], ' others'] }, 1]])
  })
  it("quoting: '' is a quote, '{…}' is literal text", () => {
    expect(compileMessage("It''s {name}")).toEqual(["It's ", ['name']])
    expect(compileMessage("'{literal}' and {x}")).toEqual(['{literal} and ', ['x']])
  })
  it('a malformed message: QX-I18N-SYNTAX with where; compileDictionary collects instead of throwing', () => {
    expect(() => compileMessage('{count, plural, one {# item}}', 'cart.items')).toThrow(/QX-I18N-SYNTAX 'cart\.items': \{count, plural\} needs an 'other' case/)
    expect(() => compileMessage('{a, plural, other {x}', 'k')).toThrow(/QX-I18N-SYNTAX 'k': an unclosed/)
    const d = compileDictionary({ ok: 'fine', bad: '{x, wat}', n: 3 })
    expect(d.messages.ok).toBe('fine')
    expect(d.errors).toEqual([{ key: 'bad', message: expect.stringMatching(/unknown argument type 'wat'/) }])
  })
  it("argsOf: t()'s params — plural and number are numbers, a select its cases", () => {
    expect(argsOf(compileMessage('{name} has {count, plural, one {# item} other {# items}} as {role, select, admin {an admin} other {a user}}'))).toEqual({ name: 'string | number', count: 'number', role: '"admin" | string' })
    expect(argsOf(compileMessage('Hello'))).toEqual({})
  })
})

describe('the runtime: t(), the locale, plural rules', () => {
  const catalogs: Record<string, Record<string, unknown>> = {
    en: { items: '{count, plural, one {# item} other {# items}}', place: '{n, selectordinal, one {#st} two {#nd} few {#rd} other {#th}}', hi: 'Hello, {name}', big: '{n, number} views' },
    az: { items: '{count, plural, one {# məhsul} other {# məhsul}}', hi: 'Salam, {name}', big: '{n, number} baxış' },
    ru: { items: '{count, plural, one {# товар} few {# товара} many {# товаров} other {# товара}}' },
    tr: { items: '{count, plural, one {# ürün} other {# ürün}}' },
  }
  it('dev: the compiled catalog of the active locale; a switch fetches the other; plurals per locale', async () => {
    vi.stubGlobal('fetch', async (url: string) => {
      const l = /\/@qatjs\/i18n\/(\w+)\.json$/.exec(String(url))![1]
      return { json: async () => ({ locale: l, messages: compileDictionary(catalogs[l]).messages }) }
    })
    const { t, locale, ready, setLocale } = await import('../../qat/src/i18n')
    await ready
    expect(locale()).toBe('en')
    expect([t('items', { count: 1 }), t('items', { count: 2 })]).toEqual(['1 item', '2 items'])
    expect([1, 2, 3, 4, 11, 21, 22, 103].map((n) => t('place', { n }))).toEqual(['1st', '2nd', '3rd', '4th', '11th', '21st', '22nd', '103rd'])
    expect(t('hi', { name: 'Ada' })).toBe('Hello, Ada')
    expect(t('big', { n: 1234567 })).toBe('1,234,567 views')
    expect(t('missing.key')).toBe('missing.key')
    await setLocale('ru')
    expect([1, 2, 5, 11, 21, 22, 25].map((count) => t('items', { count }))).toEqual(['1 товар', '2 товара', '5 товаров', '11 товаров', '21 товар', '22 товара', '25 товаров'])
    await setLocale('az')
    expect([t('items', { count: 1 }), t('items', { count: 7 }), t('hi', { name: 'Leyla' })]).toEqual(['1 məhsul', '7 məhsul', 'Salam, Leyla'])
    expect(t('big', { n: 1234567 })).toBe(`${new Intl.NumberFormat('az').format(1234567)} baxış`)
    expect(document.documentElement.lang).toBe('az')
    await setLocale('tr')
    expect([t('items', { count: 1 }), t('items', { count: 3 })]).toEqual(['1 ürün', '3 ürün'])
    // (the plural categories each locale has: what the catalogs must name)
    expect(new Intl.PluralRules('az').resolvedOptions().pluralCategories.sort()).toEqual(['one', 'other'])
    expect(new Intl.PluralRules('ru').resolvedOptions().pluralCategories.sort()).toEqual(['few', 'many', 'one', 'other'])
    expect(new Intl.PluralRules('tr').resolvedOptions().pluralCategories.sort()).toEqual(['one', 'other'])
    vi.unstubAllGlobals()
  })
})
