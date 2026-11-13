// @qatjs/core/i18n: two setLocale calls close together — the older request finishing last must not
// put its language's messages over the current one's.
import { describe, expect, it, vi } from 'vitest'

describe('setLocale', () => {
  it('the locale asked for last wins, whichever file arrives last', async () => {
    const waits: Record<string, number> = { en: 0, az: 30, de: 5 }
    vi.stubGlobal('fetch', (url: string) => {
      const l = /(\w+)\.json$/.exec(String(url))![1]
      return new Promise((ok) => setTimeout(() => ok({ json: async () => ({ messages: { hello: 'hello-' + l } }) }), waits[l]))
    })
    const { ready, setLocale, t, locale } = await import('../src/i18n')
    await ready
    expect((t as any)('hello')).toBe('hello-en')
    const slow = setLocale('az')
    const fast = setLocale('de')
    await Promise.all([slow, fast])
    expect([locale(), (t as any)('hello')]).toEqual(['de', 'hello-de'])
    vi.unstubAllGlobals()
  })
})
