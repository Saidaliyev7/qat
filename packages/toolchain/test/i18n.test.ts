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
    const d = compileDictionary({ ok: 'fine', bad: '{x, wat}' })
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

describe('what nobody writes on purpose (D356)', () => {
  const start = async (catalog: Record<string, unknown>, lang = 'en') => {
    vi.resetModules()
    document.documentElement.lang = lang
    document.documentElement.removeAttribute('dir')
    vi.stubGlobal('fetch', async () => ({ json: async () => ({ messages: compileDictionary(catalog).messages }) }))
    const m = (await import('../../qat/src/i18n')) as any
    await m.ready
    return m
  }
  it('{d, date}, {d, time} and a number’s style are compiled, not dropped: a date was shown as its milliseconds, a percent as its fraction', async () => {
    expect(compileMessage('{d, date, long}')).toEqual([['d', 'd', { dateStyle: 'long' }]])
    expect(compileMessage('{d, date}')).toEqual([['d', 'd', { dateStyle: 'medium' }]])
    expect(compileMessage('{d, time, short}')).toEqual([['d', 'd', { timeStyle: 'short' }]])
    expect(compileMessage('{n, number}')).toEqual([['n', 'n']])
    expect(compileMessage('{n, number, percent}')).toEqual([['n', 'n', { style: 'percent' }]])
    expect(compileMessage('{n, number, integer}')).toEqual([['n', 'n', { maximumFractionDigits: 0 }]])
    expect(compileMessage('{n, number, ::currency/AZN}')).toEqual([['n', 'n', { style: 'currency', currency: 'AZN' }]])
    // (a style this compiler does not know is said: it was accepted, and ignored)
    expect(() => compileMessage('{n, number, ::scale/100}', 'k')).toThrow(/QX-I18N-SYNTAX 'k': unknown number style '::scale\/100'/)
    expect(() => compileMessage('{d, date, ::yMMMd}', 'k')).toThrow(/unknown date style/)
    expect(argsOf(compileMessage('{d, date} {n, number, percent}'))).toEqual({ d: 'Date | number | string', n: 'number' })
    const { t } = await start({ on: 'On {d, date, long}', at: '{d, time, short}', pct: '{n, number, percent}', price: '{n, number, ::currency/USD}' })
    const d = new Date(Date.UTC(2026, 10, 28, 9, 5))
    expect(t('on', { d })).toBe('On November 28, 2026')
    expect(t('on', { d: d.getTime() })).toBe('On November 28, 2026')
    expect(t('on', { d: d.toISOString() })).toBe('On November 28, 2026')
    expect(t('at', { d })).toBe(new Intl.DateTimeFormat('en', { timeStyle: 'short' }).format(d))
    expect([t('pct', { n: 0.5 }), t('price', { n: 5 })]).toEqual(['50%', '$5.00'])
    // (a date that is not there yet — a load's — is no text, and no RangeError in the page)
    expect([t('on', { d: undefined }), t('on', { d: null }), t('on', { d: 'soon' })]).toEqual(['On ', 'On ', 'On '])
    vi.unstubAllGlobals()
  })
  it('a select’s value, and a key, that every object has (constructor, toString, __proto__) is a value like another: it threw "m is not iterable" in the page', async () => {
    const { t } = await start({ who: '{role, select, admin {Admin} other {User}}', n: '{n, plural, one {one} other {many}}' })
    for (const role of ['constructor', 'toString', '__proto__', 'hasOwnProperty']) expect(t('who', { role })).toBe('User')
    for (const key of ['constructor', 'toString', '__proto__']) expect(t(key)).toBe(key)
    expect(t('n', { n: 'constructor' })).toBe('many')
    vi.unstubAllGlobals()
  })
  it('a locale written en_US is en-US, and one that is none is refused before the page changes: every plural and number threw a RangeError after it', async () => {
    const { t, locale, setLocale } = await start({ items: '{count, plural, one {# item} other {# items}}' }, 'en_GB')
    expect([locale(), t('items', { count: 2 })]).toEqual(['en-GB', '2 items'])
    await setLocale('en_US')
    expect([locale(), document.documentElement.lang, t('items', { count: 1 })]).toEqual(['en-US', 'en-US', '1 item'])
    await expect(setLocale('not a locale')).rejects.toThrow(RangeError)
    expect([locale(), t('items', { count: 1 })]).toEqual(['en-US', '1 item'])
    vi.unstubAllGlobals()
  })
  it('a switch to a language written from the right turns the page: dir follows lang', async () => {
    const { setLocale } = await start({})
    await setLocale('ar-EG')
    expect(document.documentElement.dir).toBe('rtl')
    await setLocale('az')
    expect(document.documentElement.dir).toBe('ltr')
    for (const l of ['he', 'fa', 'ur']) {
      await setLocale(l)
      expect(document.documentElement.dir).toBe('rtl')
    }
    document.documentElement.removeAttribute('dir')
    vi.unstubAllGlobals()
  })
  it('compileDictionary: a message that is no text (a number, a list, null) is an error, not a key that shows itself', () => {
    const d = compileDictionary({ year: 2026, list: ['a'], none: null, ok: 'fine' } as any)
    expect(d.errors.map((e) => e.key)).toEqual(['year', 'list', 'none'])
    expect(d.errors[0].message).toMatch(/QX-I18N-SYNTAX 'year': a message is a text, not a number/)
  })
})
