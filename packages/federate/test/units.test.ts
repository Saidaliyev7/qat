// @vitest-environment happy-dom
// Core trimming at boot (additions §6.2): a shell's trimmed qat refuses a remote whose qat.json
// `uses` a unit it left out, naming the remote and the unit; another party's (full) copy, or a
// remote within the union, boots.
import { afterEach, describe, expect, it } from 'vitest'
import { type Remote, type Shared, QatFederationError, checkUnits, plan } from '../src/boot'

const shellQat: Shared = { version: '1.0.0', imports: { '#q': '/assets/shared/qat-1.js' }, trimmed: ['transition', 'list.index'], events: ['click', 'input'] }
const remote = (uses: string[], qat?: Shared): Record<string, Remote> => ({ pay: { name: 'pay', url: 'https://pay.example/qat.json', exposes: {}, uses, ...(qat ? { shared: { '@qatjs/core': qat } } : {}) } })
const run = (remotes: Record<string, Remote>) => checkUnits({ '@qatjs/core': shellQat }, { remotes, importMap: plan({ name: 'shell', shared: { '@qatjs/core': shellQat }, url: location.href }, remotes) })
/** the import map in the page, as federate() appends it */
const inPage = (map: unknown) => {
  const s = document.createElement('script')
  s.type = 'importmap'
  s.textContent = JSON.stringify(map)
  document.head.append(s)
}
afterEach(() => ((document.head.innerHTML = ''), delete (globalThis as any).__qat_federation_core))

describe('checkUnits', () => {
  it('a remote within the shell’s units boots', () => {
    expect(() => run(remote(['list', 'events.delegated:click', 'branch']))).not.toThrow()
  })
  it('a unit the shell trimmed is a QatFederationError naming the remote and the unit', () => {
    expect(() => run(remote(['branch', 'transition']))).toThrow(QatFederationError)
    expect(() => run(remote(['branch', 'transition']))).toThrow(/remote pay uses transition, which the shell's core leaves out/)
  })
  it('a delegated event type outside the shell’s table, or an unknown one, too', () => {
    expect(() => run(remote(['events.delegated:keydown']))).toThrow(/uses events\.delegated:keydown/)
    expect(() => run(remote(['events.delegated:*']))).toThrow(/uses events\.delegated:\*/)
  })
  it('where the page really runs another party’s copy (a newer qat, nothing pinning the shell’s), the shell’s trim does not apply', () => {
    expect(() => run(remote(['transition'], { version: '1.2.0', imports: { '#q': 'q.js' } }))).not.toThrow()
    // (and with the map in the page as the plan made it: the same)
    const remotes = remote(['transition'], { version: '1.2.0', imports: { '#q': 'q.js' } })
    const importMap = plan({ name: 'shell', shared: { '@qatjs/core': shellQat }, url: location.href }, remotes)
    inPage(importMap)
    expect(() => checkUnits({ '@qatjs/core': shellQat }, { remotes, importMap })).not.toThrow()
    expect((globalThis as any).__qat_federation_core).toBeUndefined()
  })
  it('where the shell’s copy is pinned (the map in the page has it, whatever the plan chose), a remote that claims a newer qat is checked like any other', () => {
    // (the plan picks the remote's copy; the page's map — what a shell's guard leaves of it — has the shell's)
    const remotes = remote(['transition'], { version: '1.2.0', imports: { '#q': 'q.js' } })
    const importMap = plan({ name: 'shell', shared: { '@qatjs/core': shellQat }, url: location.href }, remotes)
    expect(importMap.imports['#q']).toBe('https://pay.example/q.js')
    inPage({ ...importMap, imports: { ...importMap.imports, '#q': new URL('/assets/shared/qat-1.js', location.href).href } })
    expect(() => checkUnits({ '@qatjs/core': shellQat }, { remotes, importMap })).toThrow(/remote pay uses transition, which the shell's core leaves out/)
    // (within the shell's units it boots, and the trim that applies is kept for @qatjs/federate/live)
    expect(() => checkUnits({ '@qatjs/core': shellQat }, { remotes: remote(['list', 'events.delegated:click'], { version: '1.2.0', imports: { '#q': 'q.js' } }), importMap })).not.toThrow()
    expect((globalThis as any).__qat_federation_core).toBe(shellQat)
  })
  it('a full shell copy (no `trimmed`), or a remote without `uses`, is never refused', () => {
    const remotes = remote(['transition'])
    expect(() => checkUnits({ '@qatjs/core': { ...shellQat, trimmed: undefined } }, { remotes, importMap: plan({ name: 'shell', shared: { '@qatjs/core': shellQat } }, remotes) })).not.toThrow()
    expect(() => run({ pay: { name: 'pay', url: 'https://pay.example/qat.json', exposes: {} } })).not.toThrow()
    expect(() => checkUnits(['@qatjs/core'], { remotes, importMap: { imports: {}, scopes: {} } })).not.toThrow() // (qatjs dev: names only)
  })
})
