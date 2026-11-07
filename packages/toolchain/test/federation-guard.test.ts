// @vitest-environment happy-dom
// The shell's guard over the import map its boot makes (Phase 14 D, H2): the outside review's two
// reproductions (reports/14-d/security/federation-plan.test.ts) through @qatjs/federate's own plan()
// and then the guard qatjs compress writes around the boot — what the page gets is the shell's.
import { afterEach, describe, expect, it } from 'vitest'
import { plan } from '@qatjs/federate'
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
