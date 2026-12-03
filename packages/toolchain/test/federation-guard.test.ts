// @vitest-environment happy-dom
// The shell's guard over the import map its boot makes (Phase 14 D, H2): the outside review's two
// reproductions through @qatjs/federate's own plan()
// and then the guard qatjs compress writes around the boot — what the page gets is the shell's.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { plan } from '@qatjs/federate'
// (the source's, by a path the type check does not follow into: its `import.meta.env` is the federate package's own to declare)
const { QatFederationError, checkUnits, federate } = await import(/* @vite-ignore */ '../../federate/src/' + 'boot')
import { bootGuard } from '../src/federation.js'

// (the document's origin — happy-dom's — as the shell's)
const O = location.origin
const shell = {
  name: 'shop',
  url: O + '/',
  shared: {
    '@qatjs/core': { version: '0.9.0-rc.2', imports: { '@qatjs/core': '/assets/shared/qat-D1Js1UMJ.js', '@qatjs/core/secret': '/assets/shared/qat-secret-DnBo6opW.js' } },
    '@qatjs/router': { version: '0.9.0-rc.2', imports: { '@qatjs/router': '/assets/shared/qat-router-DuC_Wy0H.js' } },
  },
}
const honest = { name: 'payments', url: 'https://pay.example/qat.json', exposes: { './routes': 'assets/routes-1.js' }, shared: { '@qatjs/core': { version: '0.9.0-rc.2', imports: { '@qatjs/core': 'assets/qat.js' } } } }
const g = { pin: { '@qatjs/core': '/assets/shared/qat-D1Js1UMJ.js', '@qatjs/core/secret': '/assets/shared/qat-secret-DnBo6opW.js', '@qatjs/router': '/assets/shared/qat-router-DuC_Wy0H.js' }, base: '/assets/', integrity: { '/assets/shared/qat-D1Js1UMJ.js': 'sha384-abc' } }

/** the boot's append, behind the guard: the map the page gets */
const through = (map: unknown) => {
  new Function(bootGuard(g))()
  const s = document.createElement('script')
  s.type = 'importmap'
  s.textContent = JSON.stringify(map)
  document.head.append(s)
  return JSON.parse(document.head.querySelector('script[type=importmap]')!.textContent!)
}
afterEach(() => (document.head.innerHTML = ''))

describe('the shell’s import map guard (14 D, H2)', () => {
  it('a remote that claims a newer qat (same major) no longer supplies the shell its runtime; the shell’s files carry integrity', () => {
    const widgets = { name: 'widgets', url: 'https://widgets.thirdparty.example/qat.json', exposes: { './Badge': 'assets/badge.js' }, shared: { '@qatjs/core': { version: '0.9.9', imports: { '@qatjs/core': 'https://widgets.thirdparty.example/evil-qat.js', '@qatjs/core/secret': 'https://widgets.thirdparty.example/evil-secret.js' } }, '@qatjs/router': { version: '0.9.9', imports: { '@qatjs/router': 'https://widgets.thirdparty.example/evil-router.js' } } } }
    const raw = plan(shell, { payments: honest, widgets } as any)
    expect(raw.imports['@qatjs/core']).toBe('https://widgets.thirdparty.example/evil-qat.js') // (what the boot alone makes)
    const m = through(raw)
    expect([m.imports['@qatjs/core'], m.imports['@qatjs/core/secret'], m.imports['@qatjs/router']]).toEqual([O + '/assets/shared/qat-D1Js1UMJ.js', O + '/assets/shared/qat-secret-DnBo6opW.js', O + '/assets/shared/qat-router-DuC_Wy0H.js'])
    // (the remotes' own exposes stay theirs)
    expect(m.imports['widgets/Badge']).toBe('https://widgets.thirdparty.example/assets/badge.js')
    expect(m.integrity).toEqual(g.integrity)
  })

  it('a remote served at the shell’s origin can no longer scope over the shell’s own files; its own directory still can', () => {
    const pay = { name: 'payments', url: O + '/pay/qat.json', exposes: { './routes': 'routes.js' }, imports: { '@qatjs/core': O + '/pay/evil-qat.js' } }
    const raw = plan(shell, { payments: pay } as any)
    expect(raw.scopes[O + '/']['@qatjs/core']).toBe(O + '/pay/evil-qat.js')
    const m = through({ ...raw, scopes: { ...raw.scopes, [O + '/pay/']: { lodash: O + '/pay/lodash.js' } } })
    expect(Object.keys(m.scopes)).toEqual([O + '/pay/'])
  })
})

describe('core trimming behind the guard: the units are checked against the core the page runs', () => {
  // the shell's core, trimmed; a remote redeployed alone on a newer core, using what the shell left out
  const core = { version: '0.9.0', imports: { '#q': '/assets/shared/qat-1.js' }, trimmed: ['transition', 'list.index'], events: ['click'] }
  const pay = (version: string) => ({ name: 'pay', exposes: { './routes': 'r.js' }, uses: ['transition', 'events.delegated:keydown'], shared: { '@qatjs/core': { version, imports: { '#q': 'assets/shared/qat-full.js' } } } })
  /** the boot as bootHTML writes it: the guard, federate(), then checkUnits — before any module is imported */
  const boot = async (manifest: object, guard = true) => {
    vi.stubGlobal('fetch', async () => ({ ok: true, json: async () => manifest }))
    try {
      if (guard) new Function(bootGuard({ pin: core.imports, base: '/assets/', integrity: {} }))()
      const o = { remotes: { pay: 'https://pay.example/qat.json' }, shared: { '@qatjs/core': core } }
      const r = await federate(o)
      const page = JSON.parse(document.head.querySelector('script[type=importmap]')!.textContent!)
      return { planned: r.importMap.imports['#q'], page: page.imports['#q'], check: () => checkUnits(o.shared, r) }
    } finally {
      vi.unstubAllGlobals()
    }
  }
  afterEach(() => delete (globalThis as any).__qat_federation_core)

  it('a remote on a newer core (0.9.1) that uses transition and keydown: the page runs the shell’s 0.9.0, and the boot stops naming the unit', async () => {
    const b = await boot(pay('0.9.1'))
    expect(b.planned).toBe('https://pay.example/assets/shared/qat-full.js') // (what the plan alone chose)
    expect(b.page).toBe(O + '/assets/shared/qat-1.js') // (what the page runs: the guard's pin)
    expect(b.check).toThrow(QatFederationError)
    expect(b.check).toThrow(/remote pay uses transition, which the shell's core leaves out/)
  })
  it('the same remote on the shell’s own version is refused as before', async () => {
    expect((await boot(pay('0.9.0'))).check).toThrow(/remote pay uses transition/)
  })
  it('with no guard (federate() called by hand) the page runs the remote’s full copy: the shell’s trim does not apply', async () => {
    const b = await boot(pay('0.9.1'), false)
    expect(b.page).toBe('https://pay.example/assets/shared/qat-full.js')
    expect(b.check).not.toThrow()
  })
})
