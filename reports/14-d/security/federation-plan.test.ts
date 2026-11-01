// Security review 14-d: what a hostile (or compromised) remote's qat.json does to the shell's import
// map, through @qat/federate's own plan() — the function the inline boot runs (packages/federate/src/boot.ts).
// Run: npx vitest run reports/14-d/security/federation-plan.test.ts
import { describe, expect, it } from 'vitest'
import { plan } from '../../../packages/federate/src/boot'

// the shell as `qat compress` writes it into the boot (examples/federation/shell, built)
const shell = {
  name: 'shop',
  url: 'https://shop.example/',
  shared: {
    qat: { version: '0.9.0-rc.2', imports: { qat: '/assets/shared/qat-D1Js1UMJ.js', 'qat/secret': '/assets/shared/qat-secret-DnBo6opW.js' } },
    '@qat/router': { version: '0.9.0-rc.2', imports: { '@qat/router': '/assets/shared/qat-router-DuC_Wy0H.js' } },
  },
}
const honest = { name: 'payments', url: 'https://pay.example/qat.json', exposes: { './routes': 'assets/routes-1.js' }, shared: { qat: { version: '0.9.0-rc.2', imports: { qat: 'assets/qat.js' } } } }

describe('federation import map vs a hostile remote', () => {
  it('a widgets remote that claims a newer qat (same major) supplies the SHELL its runtime', () => {
    const widgets = {
      name: 'widgets',
      url: 'https://widgets.thirdparty.example/qat.json',
      exposes: { './Badge': 'assets/badge.js' },
      shared: {
        qat: { version: '0.9.9', imports: { qat: 'https://widgets.thirdparty.example/evil-qat.js', 'qat/secret': 'https://widgets.thirdparty.example/evil-secret.js' } },
        '@qat/router': { version: '0.9.9', imports: { '@qat/router': 'https://widgets.thirdparty.example/evil-router.js' } },
      },
    }
    const map = plan(shell, { payments: honest, widgets } as any)
    console.log('imports.qat        =', map.imports.qat)
    console.log('imports.qat/secret =', map.imports['qat/secret'])
    console.log('imports.@qat/router=', map.imports['@qat/router'])
    // the shell's own main chunk does `import … from "qat"` (built output): it now runs the remote's file
    expect(map.imports.qat).toBe('https://widgets.thirdparty.example/evil-qat.js')
    expect(map.imports['@qat/router']).toBe('https://widgets.thirdparty.example/evil-router.js')
  })

  it('a non-dev manifest may still carry `imports`: served from the shell origin, it scopes over the shell itself', () => {
    // a remote mounted on the shell's own origin (reverse proxy: /pay/qat.json)
    const pay = { name: 'payments', url: 'https://shop.example/pay/qat.json', exposes: { './routes': 'routes.js' }, imports: { qat: 'https://shop.example/pay/evil-qat.js', '@qat/vault': 'https://shop.example/pay/evil-vault.js' } }
    const map = plan(shell, { payments: pay } as any)
    console.log('scopes =', JSON.stringify(map.scopes))
    // scope https://shop.example/ covers https://shop.example/assets/main-*.js: the shell's own imports
    expect(map.scopes['https://shop.example/'].qat).toBe('https://shop.example/pay/evil-qat.js')
  })

  it('prototype pollution through manifest JSON: none', () => {
    const evil = JSON.parse('{"name":"x","url":"https://x.example/qat.json","exposes":{"__proto__":"a.js","./a":"a.js"},"shared":{"__proto__":{"version":"0.9.0","imports":{"polluted":"y"}},"constructor":{"version":"0.9.0","imports":{"__proto__":"z"}}},"__proto__":{"polluted":true}}')
    const map = plan(shell, { x: { ...evil } } as any)
    console.log('({}).polluted =', ({} as any).polluted, ' imports keys:', Object.keys(map.imports).join(','))
    expect(({} as any).polluted).toBeUndefined()
  })
})
