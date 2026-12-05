// @vitest-environment happy-dom
// federate() in a page: manifests fetched, the import map injected, and remote URL overrides —
// accepted only with the shell's token, ignored without the `overrides` option.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { federate } from '../src/boot'

const manifests: Record<string, object> = {
  'https://pay.example/qat.json': { name: 'payments', exposes: { './routes': 'assets/routes.js' }, shared: {} },
  'http://localhost:5174/qat.json': { name: 'payments', exposes: { './routes': 'src/routes.js' }, shared: {}, dev: true, hmr: 'ws://localhost:5174/__qat/hmr', imports: { dayjs: 'http://localhost:5174/@modules/dayjs/index.js' } },
}
const fetched: string[] = []
beforeEach(() => {
  fetched.length = 0
  localStorage.clear()
  document.head.innerHTML = ''
  vi.stubGlobal('fetch', async (url: string) => (fetched.push(url), { ok: true, json: async () => manifests[url] }))
})
afterEach(() => vi.unstubAllGlobals())
const at = (search: string) => history.replaceState(null, '', '/' + search)
const local = '?__qat_override=t0k&__qat_remote=payments%3Dhttp%3A%2F%2Flocalhost%3A5174%2Fqat.json'

describe('federate()', () => {
  it('injects one import map with the exposes', async () => {
    at('')
    const { importMap } = await federate({ remotes: { payments: 'https://pay.example/qat.json' } })
    expect(importMap.imports).toEqual({ 'payments/routes': 'https://pay.example/assets/routes.js' })
    expect(JSON.parse(document.querySelector('script[type=importmap]')!.textContent!)).toEqual(importMap)
  })

  it('a remote that does not answer, or answers with what is not a manifest, is unavailable: the shell boots with the others', async () => {
    at('')
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.stubGlobal('fetch', (url: string, init?: { signal?: AbortSignal }) =>
      url.includes('slow')
        ? new Promise((_, no) => init?.signal?.addEventListener('abort', () => no(init.signal!.reason)))
        : Promise.resolve({ ok: true, json: async () => (url.includes('odd') ? { hello: 'world' } : manifests[url]) }),
    )
    const started = Date.now()
    const { remotes, importMap } = await federate({ remotes: { payments: 'https://pay.example/qat.json', slow: 'https://slow.example/qat.json', odd: 'https://odd.example/qat.json' }, timeout: 50 })
    expect(Date.now() - started).toBeLessThan(2000)
    expect([!!remotes.slow.error, !!remotes.odd.error, remotes.payments.error]).toEqual([true, true, undefined])
    expect(importMap.imports).toEqual({ 'payments/routes': 'https://pay.example/assets/routes.js' })
    log.mockRestore()
  })

  it('a dev remote: its own packages are scoped to its origin', async () => {
    at('')
    const { importMap, remotes } = await federate({ remotes: { payments: 'http://localhost:5174/qat.json' } })
    expect(importMap.scopes).toEqual({ 'http://localhost:5174/': { dayjs: 'http://localhost:5174/@modules/dayjs/index.js' } })
    expect(remotes.payments).toMatchObject({ dev: true, hmr: 'ws://localhost:5174/__qat/hmr' })
  })

  it('overrides: with the token, ?__qat_remote= replaces the URL (and is kept until ?__qat_override=off)', async () => {
    at(local)
    const r = await federate({ remotes: { payments: 'https://pay.example/qat.json' }, overrides: { token: 't0k' } })
    expect(fetched).toEqual(['http://localhost:5174/qat.json'])
    expect(r.remotes.payments.source).toBe('override')
    at('')
    await federate({ remotes: { payments: 'https://pay.example/qat.json' }, overrides: { token: 't0k' } })
    expect(fetched.at(-1)).toBe('http://localhost:5174/qat.json')
    at('?__qat_override=off')
    await federate({ remotes: { payments: 'https://pay.example/qat.json' }, overrides: { token: 't0k' } })
    expect(fetched.at(-1)).toBe('https://pay.example/qat.json')
  })

  it('overrides: an address of another origin is ignored — this machine, or an origin the shell lists (D375)', async () => {
    const to = (url: string) => '?__qat_override=t0k&__qat_remote=' + encodeURIComponent('payments=' + url)
    const shell = (origins?: string[]) => federate({ remotes: { payments: 'https://pay.example/qat.json' }, overrides: { token: 't0k', ...(origins ? { origins } : {}) } })
    for (const evil of ['https://evil.example/qat.json', 'http://localhost.evil.example/qat.json', 'https://pay.example.evil.test/qat.json', 'javascript:alert(1)//http://localhost/']) {
      at(to(evil))
      const r = await shell(['https://staging.pay.example'])
      expect([evil, fetched.at(-1), r.remotes.payments.source]).toEqual([evil, 'https://pay.example/qat.json', undefined])
      at('?__qat_override=off')
      await shell()
    }
    for (const ok of ['http://127.0.0.1:5174/qat.json', 'http://[::1]:5174/qat.json', 'https://staging.pay.example/qat.json']) {
      at(to(ok))
      await shell(['https://staging.pay.example'])
      expect(fetched.at(-1)).toBe(ok)
      at('?__qat_override=off')
      await shell()
    }
    // (an origin not listed: ignored)
    at(to('https://staging.pay.example/qat.json'))
    await shell()
    expect(fetched.at(-1)).toBe('https://pay.example/qat.json')
    at('?__qat_override=off')
    await shell()
  })

  it('overrides: a wrong token, or a remote the shell does not have, is ignored', async () => {
    at(local.replace('t0k', 'guess') + '&__qat_remote=evil%3Dhttps%3A%2F%2Fevil.example%2Fqat.json')
    await federate({ remotes: { payments: 'https://pay.example/qat.json' }, overrides: { token: 't0k' } })
    expect(fetched).toEqual(['https://pay.example/qat.json'])
    at(local + '&__qat_remote=evil%3Dhttps%3A%2F%2Fevil.example%2Fqat.json')
    const r = await federate({ remotes: { payments: 'https://pay.example/qat.json' }, overrides: { token: 't0k' } })
    expect(Object.keys(r.remotes)).toEqual(['payments'])
  })

  it('a shell without the `overrides` option ignores override attempts entirely', async () => {
    at(local)
    localStorage.setItem('qat:override', JSON.stringify({ token: 't0k', remotes: { payments: 'http://localhost:5174/qat.json' } }))
    await federate({ remotes: { payments: 'https://pay.example/qat.json' } })
    expect(fetched).toEqual(['https://pay.example/qat.json'])
  })

  it('env: only the names the shell passes reach remotes; a null one is read from the page\'s runtime env', async () => {
    at('')
    ;(globalThis as any).__qat_env = { MODE: 'production', PUBLIC_API_URL: 'https://api.staging.example', PUBLIC_SHELL_ONLY: 'x' }
    await federate({ remotes: { payments: 'https://pay.example/qat.json' }, env: { PUBLIC_API_URL: null, PUBLIC_REGION: 'eu' } })
    const given = (globalThis as any).__qat_shell_env
    expect(given).toEqual({ PUBLIC_API_URL: 'https://api.staging.example', PUBLIC_REGION: 'eu' })
    expect(Object.isFrozen(given)).toBe(true)
    delete (globalThis as any).__qat_env
    await federate({ remotes: { payments: 'https://pay.example/qat.json' } })
    expect((globalThis as any).__qat_shell_env).toEqual({})
  })

  it('a remote whose manifest is not of its shape, or whose URL is none, is unavailable: the shell boots with the others (D356: a TypeError ended the boot)', async () => {
    at('')
    const said = vi.spyOn(console, 'error').mockImplementation(() => {})
    const bad: object[] = [
      { exposes: {}, shared: null },
      { exposes: {}, shared: { react: { version: '18.2.0' } } },
      { exposes: {}, shared: { react: null } },
      { exposes: {}, shared: { react: { version: '18.2.0', imports: { react: 'http://[bad' } } } },
      { exposes: { './a': null } },
    ]
    for (const m of bad) {
      manifests['https://odd.example/qat.json'] = m
      document.head.innerHTML = ''
      const { remotes, importMap } = await federate({ remotes: { odd: 'https://odd.example/qat.json', payments: 'https://pay.example/qat.json' } })
      expect([!!remotes.odd.error, importMap.imports]).toEqual([true, { 'payments/routes': 'https://pay.example/assets/routes.js' }])
    }
    const { remotes, importMap } = await federate({ remotes: { odd: 'http://[bad', payments: 'https://pay.example/qat.json' } })
    expect([!!remotes.odd.error, Object.keys(importMap.imports)]).toEqual([true, ['payments/routes']])
    said.mockRestore()
  })
})
