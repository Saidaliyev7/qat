// The import map federate() computes (main spec §8, fix prompt B7).
import { describe, expect, it } from 'vitest'
import { type Remote, QatFederationError, plan } from '../src/boot'

const qat = (version: string, dir: string) => ({ version, imports: { '@qatjs/core': `${dir}/qat.js`, '@qatjs/core/deep': `${dir}/deep.js` } })
const remote = (name: string, origin: string, shared: Remote['shared'] = {}, more: Partial<Remote> = {}): Remote => ({ name, url: `${origin}/qat.json`, exposes: { './routes': 'assets/routes-1.js' }, shared, ...more })

describe('plan', () => {
  it('exposes are mapped as <remote>/<path>, resolved against the manifest', () => {
    const map = plan({ name: 'shell', shared: {}, url: 'https://shop.example/' }, { pay: remote('pay', 'https://pay.example/v2') })
    expect(map.imports).toEqual({ 'pay/routes': 'https://pay.example/v2/assets/routes-1.js' })
  })

  it('qat.json v1 ($schema, version, a signature) and the unversioned v0 give the same map', () => {
    const shared = { '@qatjs/core': qat('1.2.0', 'shared') }
    const v0 = plan({ name: 'shell', shared: {}, url: 'https://shop.example/' }, { pay: remote('pay', 'https://pay.example', shared) })
    const v1 = plan({ name: 'shell', shared: {}, url: 'https://shop.example/' }, { pay: remote('pay', 'https://pay.example', shared, { $schema: 'https://qat.dev/schema/qat/v1.json', version: 1, signature: { alg: 'ed25519', key: 'k', value: 'v' } }) })
    expect(v1).toEqual(v0)
  })

  it('qat is a singleton: same major → the highest version, loaded once for everyone', () => {
    const map = plan({ name: 'shell', shared: { '@qatjs/core': qat('1.3.0', '/s') }, url: 'https://shop.example/' }, {
      a: remote('a', 'https://a.example', { '@qatjs/core': qat('1.2.0', 'shared') }),
      b: remote('b', 'https://b.example', { '@qatjs/core': qat('1.5.0', 'shared') }),
    })
    expect(map.imports['@qatjs/core']).toBe('https://b.example/shared/qat.js')
    expect(map.imports['@qatjs/core/deep']).toBe('https://b.example/shared/deep.js')
    expect(map.scopes).toEqual({})
  })

  it('different majors of qat → QatFederationError naming each party and version', () => {
    const run = () => plan({ name: 'shop', shared: { '@qatjs/core': qat('1.5.0', '/s') } }, { pay: remote('pay', 'https://pay.example', { '@qatjs/core': qat('2.0.1', 'x') }), crm: remote('crm', 'https://crm.example', { '@qatjs/core': qat('1.2.0', 'x') }) })
    expect(run).toThrow(QatFederationError)
    expect(run).toThrow('@qatjs/core must have one major version, found shop @qatjs/core@1.5.0, pay @qatjs/core@2.0.1, crm @qatjs/core@1.2.0. The app was not started.')
    try {
      run()
    } catch (e: any) {
      expect(e.conflicts['@qatjs/core']).toEqual([['shop', '1.5.0'], ['pay', '2.0.1'], ['crm', '1.2.0']])
    }
  })

  it('every @qatjs/* package is a singleton too; below 1.0 the minor is the major (semver caret)', () => {
    expect(() => plan({ name: 'shell', shared: { '@qatjs/router': { version: '0.3.1', imports: {} } } }, { a: remote('a', 'https://a.example', { '@qatjs/router': { version: '0.4.0', imports: {} } }) })).toThrow(/@qatjs\/router must have one major version, found shell @qatjs\/router@0.3.1, a @qatjs\/router@0.4.0/)
  })

  it('non-singletons: the shell’s major for everyone on it; another major is scoped to its remote', () => {
    const map = plan({ name: 'shell', shared: { dayjs: { version: '2.1.0', imports: { dayjs: '/s/dayjs.js' } } }, url: 'https://shop.example/' }, {
      a: remote('a', 'https://a.example/app', { dayjs: { version: '2.4.0', imports: { dayjs: 'shared/dayjs.js' } } }),
      b: remote('b', 'https://b.example', { dayjs: { version: '1.11.0', imports: { dayjs: 'shared/dayjs.js' } } }),
    })
    expect(map.imports.dayjs).toBe('https://a.example/app/shared/dayjs.js')
    expect(map.scopes).toEqual({ 'https://b.example/': { dayjs: 'https://b.example/shared/dayjs.js' } })
  })

  it('a non-qat package that declares singleton: true conflicts like qat does', () => {
    expect(() => plan({ name: 'shell', shared: { store: { version: '1.0.0', imports: {}, singleton: true } } }, { a: remote('a', 'https://a.example', { store: { version: '2.0.0', imports: {} } }) })).toThrow(QatFederationError)
  })

  it('the shell’s copies already in an import map (qatjs dev) stay; versions are still checked', () => {
    const map = plan({ name: 'shell', shared: { '@qatjs/core': { version: '1.0.0', imports: {} } } }, { a: remote('a', 'https://a.example', { '@qatjs/core': qat('1.4.0', 'shared') }) })
    expect(map.imports['@qatjs/core']).toBeUndefined()
    expect(() => plan({ name: 'shell', shared: { '@qatjs/core': { version: '1.0.0', imports: {} } } }, { a: remote('a', 'https://a.example', { '@qatjs/core': qat('2.0.0', 'x') }) })).toThrow(QatFederationError)
  })

  it('a framework remote shares what its qat.json declares (B3): its runtime, a singleton — one Vue for two Vue remotes; one built by its own tooling declares none', () => {
    const vue = (v: string, dir: string) => ({ version: v, imports: { vue: `${dir}/vue.js` }, singleton: true })
    const stars = { framework: 'vue' as const, exposes: { './Stars': { file: 'assets/stars.js', props: ['value'], events: ['rate'] } } }
    const map = plan({ name: 'shell', shared: { '@qatjs/core': qat('1.0.0', '/s') }, url: 'https://shop.example/' }, {
      a: remote('a', 'https://a.example', { vue: vue('3.5.44', 'assets/shared') }, stars),
      b: remote('b', 'https://b.example', { vue: vue('3.5.40', 'assets/shared') }, { ...stars, exposes: { './Picker': 'assets/picker.js' } }),
      w: remote('w', 'https://w.example', {}, { framework: 'react', exposes: { './Rating': { file: 'assets/rating.js', props: ['value'], events: ['rate'] } } }),
    })
    // (the highest version's copy, for both: the page loads one Vue)
    expect(map.imports.vue).toBe('https://a.example/assets/shared/vue.js')
    expect(map.scopes).toEqual({})
    expect(map.imports['w/Rating']).toBe('https://w.example/assets/rating.js')
    expect(Object.keys(map.imports).filter((k) => /react/.test(k))).toEqual([])
    // (another major of a singleton: the boot stops, naming each party)
    expect(() => plan({ name: 'shell', shared: {} }, { a: remote('a', 'https://a.example', { vue: vue('3.5.44', 'x') }, stars), b: remote('b', 'https://b.example', { vue: vue('4.0.0', 'y') }, stars) })).toThrow('vue must have one major version, found a vue@3.5.44, b vue@4.0.0')
  })

  it('an unavailable remote is left out', () => {
    expect(plan({ name: 'shell', shared: {} }, { a: remote('a', 'https://a.example', {}, { error: new Error('down') }) }).imports).toEqual({})
  })
  describe('what nobody writes on purpose (D356)', () => {
    const shell = (version = '1.2.0') => ({ name: 'shell', url: 'https://shell.example/', shared: { '@qatjs/core': { version, imports: { '@qatjs/core': '/q.js' } } } })
    const pay = (version: unknown) => ({ pay: { name: 'pay', url: 'https://pay.example/qat.json', exposes: {}, shared: { '@qatjs/core': { version: version as string, imports: { '@qatjs/core': 'own.js' } } } } })
    it('a version written as a range or with a v (^1.2.0, ~1.2.0, v1.2.0), or as a number, is its numbers: it was major 0, and the app was not started', () => {
      for (const v of ['^1.2.0', '~1.2.0', 'v1.2.0', '>=1.0.0 <2', 1, 1.2]) expect(plan(shell(), pay(v)).imports['@qatjs/core']).toBe('https://shell.example/q.js')
      expect(plan(shell(), pay('^1.10.0')).imports['@qatjs/core']).toBe('https://pay.example/own.js')
      // (another major is still refused, however it is written)
      expect(() => plan(shell(), pay('^2.0.0'))).toThrow(QatFederationError)
    })
    it('a version that says no number (latest, workspace:*) is not known, like none: no conflict', () => {
      for (const v of ['latest', 'workspace:*', '*']) expect(plan(shell(), pay(v)).imports['@qatjs/core']).toBe('https://shell.example/q.js')
    })
    it('an expose written without ./ is the same expose (routes was mapped as payoutes)', () => {
      const r = { pay: { name: 'pay', url: 'https://pay.example/qat.json', exposes: { routes: 'a.js', '/cart': 'b.js', './deep/x': 'c.js', '.': 'd.js' } } }
      expect(Object.keys(plan({ name: 'shell', shared: {} }, r).imports)).toEqual(['pay/routes', 'pay/cart', 'pay/deep/x', 'pay'])
    })
  })
})
