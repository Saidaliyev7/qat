// @vitest-environment happy-dom
// @qatjs/federate/live (Phase 12 A2, D311): each remote's newer deploy, decided alone — switched
// through @qatjs/core/version/live, kept when its contract changed or it is a framework remote, not
// switched when the shell pins it — and a remote that is kept does not hold the others back.
// (The switch itself, in Chrome: examples/federation/e2e/live.spec.js.)
import { beforeEach, describe, expect, it, vi } from 'vitest'

const into = vi.fn<(v: any, base: string, running: string, wait?: unknown) => Promise<string | null>>(async () => null)
vi.mock('@qatjs/core/version/live', () => ({ into: (...a: [any, string, string, unknown]) => into(...a) }))
const { check, remotes } = await import('../src/live')

let files: Record<string, unknown> = {}
const fetched: string[] = []
beforeEach(() => {
  into.mockClear()
  fetched.length = 0
  for (const k in remotes) delete remotes[k]
  vi.stubGlobal('fetch', async (u: string | URL) => (fetched.push(String(u)), { json: async () => files[String(u)] }))
})
const remote = (name: string, o: object = {}) => ({ name, url: `https://${name}.example/qat.json`, exposes: {}, build: 'aaaaaaaaaaaa', ...o })
const boot = (...rs: any[]) => ((globalThis as any).__qat_federation = Object.fromEntries(rs.map((r) => [r.name, r])))
const versions = (id: string) => ({ current: { id }, previous: [{ id: 'aaaaaaaaaaaa' }] })

describe('@qatjs/federate/live', () => {
  it('a newer build of a remote: decided by @qatjs/core/version/live from its versions.json, its directory the base; switched', async () => {
    boot(remote('payments'))
    files = { 'https://payments.example/qat.json': remote('payments', { build: 'bbbbbbbbbbbb' }), 'https://payments.example/versions.json': versions('bbbbbbbbbbbb') }
    await check()
    expect(into).toHaveBeenCalledWith(versions('bbbbbbbbbbbb'), 'https://payments.example/', 'aaaaaaaaaaaa', expect.any(Function))
    expect(remotes.payments).toEqual({ running: 'bbbbbbbbbbbb', newest: 'bbbbbbbbbbbb', state: 'switched', reason: null })
    expect((globalThis as any).__qat_federation.payments.build).toBe('bbbbbbbbbbbb')
    // (the same build seen again: nothing read but its qat.json)
    fetched.length = 0
    await check()
    expect(fetched).toEqual(['https://payments.example/qat.json'])
  })

  it('a contract change keeps that remote only; the other switches', async () => {
    boot(remote('payments', { contract: 'c1c1c1c1c1c1' }), remote('account'))
    files = {
      'https://payments.example/qat.json': remote('payments', { build: 'bbbbbbbbbbbb', contract: 'c2c2c2c2c2c2' }),
      'https://account.example/qat.json': remote('account', { build: 'bbbbbbbbbbbb' }),
      'https://account.example/versions.json': versions('bbbbbbbbbbbb'),
    }
    await check()
    expect(remotes.payments).toMatchObject({ running: 'aaaaaaaaaaaa', state: 'kept', reason: 'its contract changed (custom-elements.json)' })
    expect(remotes.account).toMatchObject({ running: 'bbbbbbbbbbbb', state: 'switched' })
    expect(into).toHaveBeenCalledTimes(1)
  })

  it('a pinned remote is not read; a framework remote, or a refusal, is kept with the reason', async () => {
    ;(globalThis as any).__qat_federation_pin = ['payments']
    boot(remote('payments'), remote('widgets', { framework: 'react' }), remote('account'))
    files = {
      'https://widgets.example/qat.json': remote('widgets', { framework: 'react', build: 'bbbbbbbbbbbb' }),
      'https://account.example/qat.json': remote('account', { build: 'bbbbbbbbbbbb' }),
      'https://account.example/versions.json': versions('bbbbbbbbbbbb'),
    }
    into.mockResolvedValueOnce('src/pages/profile.qx#Profile: its state changed')
    await check()
    expect(remotes.payments).toMatchObject({ state: 'pinned', reason: 'the shell pins it' })
    expect(fetched).not.toContain('https://payments.example/qat.json')
    expect(remotes.widgets).toMatchObject({ state: 'kept', reason: 'a react remote switches at the next full load' })
    expect(remotes.account).toMatchObject({ running: 'aaaaaaaaaaaa', state: 'kept', reason: 'src/pages/profile.qx#Profile: its state changed' })
    expect((globalThis as any).__qat.explain('remotes')).toEqual(remotes)
    delete (globalThis as any).__qat_federation_pin
  })

  it('a build that uses a unit the shell’s trimmed core leaves out is kept, naming it; the other remote switches, and one within the core does', async () => {
    ;(globalThis as any).__qat_federation_core = { version: '0.9.0', imports: {}, trimmed: ['transition', 'list.index'], events: ['click'] }
    try {
      boot(remote('payments'), remote('admin'), remote('crm'))
      files = {
        'https://payments.example/qat.json': remote('payments', { build: 'bbbbbbbbbbbb', uses: ['list', 'transition'] }),
        'https://admin.example/qat.json': remote('admin', { build: 'cccccccccccc', uses: ['events.delegated:keydown'] }),
        'https://crm.example/qat.json': remote('crm', { build: 'dddddddddddd', uses: ['list', 'events.delegated:click'] }),
        'https://crm.example/versions.json': versions('dddddddddddd'),
      }
      await check()
      expect(remotes.payments).toEqual({ running: 'aaaaaaaaaaaa', newest: 'bbbbbbbbbbbb', state: 'kept', reason: "it uses transition, which the shell's core leaves out (rebuild the shell)" })
      expect(remotes.admin).toMatchObject({ running: 'aaaaaaaaaaaa', state: 'kept', reason: "it uses events.delegated:keydown, which the shell's core leaves out (rebuild the shell)" })
      expect(remotes.crm).toMatchObject({ running: 'dddddddddddd', state: 'switched' })
      expect(into).toHaveBeenCalledTimes(1)
      expect((globalThis as any).__qat_federation.payments.build).toBe('aaaaaaaaaaaa')
    } finally {
      delete (globalThis as any).__qat_federation_core
    }
  })
})
