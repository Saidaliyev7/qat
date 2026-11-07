// @vitest-environment happy-dom
// Core trimming at boot (additions §6.2): a shell's trimmed qat refuses a remote whose qat.json
// `uses` a unit it left out, naming the remote and the unit; another party's (full) copy, or a
// remote within the union, boots.
import { describe, expect, it } from 'vitest'
import { type Remote, type Shared, QatFederationError, checkUnits, plan } from '../src/boot'

const shellQat: Shared = { version: '1.0.0', imports: { '@qat/core': '/assets/shared/qat-1.js' }, trimmed: ['transition', 'list.index'], events: ['click', 'input'] }
const remote = (uses: string[], qat?: Shared): Record<string, Remote> => ({ pay: { name: 'pay', url: 'https://pay.example/qat.json', exposes: {}, uses, ...(qat ? { shared: { '@qat/core': qat } } : {}) } })
const run = (remotes: Record<string, Remote>) => checkUnits({ qat: shellQat }, { remotes, importMap: plan({ name: 'shell', shared: { '@qat/core': shellQat }, url: location.href }, remotes) })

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
  it('when the boot picks another party’s copy (a newer qat), the shell’s trim does not apply', () => {
    expect(() => run(remote(['transition'], { version: '1.2.0', imports: { '@qat/core': 'q.js' } }))).not.toThrow()
  })
  it('a full shell copy (no `trimmed`), or a remote without `uses`, is never refused', () => {
    const remotes = remote(['transition'])
    expect(() => checkUnits({ qat: { ...shellQat, trimmed: undefined } }, { remotes, importMap: plan({ name: 'shell', shared: { '@qat/core': shellQat } }, remotes) })).not.toThrow()
    expect(() => run({ pay: { name: 'pay', url: 'https://pay.example/qat.json', exposes: {} } })).not.toThrow()
    expect(() => checkUnits(['@qat/core'], { remotes, importMap: { imports: {}, scopes: {} } })).not.toThrow() // (qat dev: names only)
  })
})
