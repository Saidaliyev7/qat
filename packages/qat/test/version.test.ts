// @vitest-environment happy-dom
// @qatjs/core/version (11b B2 level 0, D300): the page's build is its <meta name="qat-version">; at a
// navigation and when the tab comes back, versions.json is read, and a newer build sets `outdated`
// (to that file) — nothing reloads. A path only the newer build routes loads it, as a full navigation.
import { afterAll, describe, expect, it, vi } from 'vitest'

const flush = async () => {
  for (let i = 0; i < 4; i++) await new Promise((r) => setTimeout(r, 0))
}
let deployed = { current: { id: 'aaaaaaaaaaaa', added: {} as Record<string, string> }, previous: [] as any[] }
const fetches: string[] = []
globalThis.fetch = vi.fn(async (u: any) => (fetches.push(String(u)), new Response(JSON.stringify(deployed)))) as any
const meta = document.createElement('meta')
meta.name = 'qat-version'
meta.content = 'aaaaaaaaaaaa'
document.head.append(meta)
const { check, outdated } = await import('../src/version')
afterAll(() => meta.remove())

describe('@qatjs/core/version', () => {
  it('the same build: not outdated; versions.json read past any cache', async () => {
    await check()
    expect(outdated()).toBe(null)
    expect(fetches[0]).toMatch(/^\/versions\.json\?\d+$/)
  })
  it('read at a navigation and when the tab comes back; a newer build sets outdated to its versions.json, the page stays', async () => {
    deployed = { current: { id: 'bbbbbbbbbbbb', added: { aaaaaaaaaaaa: '(?:^/new/[^/]+/?$)' } }, previous: [{ id: 'aaaaaaaaaaaa' }] }
    const n = fetches.length
    history.pushState(null, '', '/a')
    await flush()
    expect(fetches.length).toBe(n + 1)
    expect(outdated()?.current.id).toBe('bbbbbbbbbbbb')
    expect(location.pathname).toBe('/a')
    document.dispatchEvent(new Event('visibilitychange'))
    window.dispatchEvent(new Event('visibilitychange'))
    await flush()
    expect(fetches.length).toBeGreaterThan(n + 1)
  })
  it('outdated: a path only the newer build routes is a full navigation; others stay in place', async () => {
    const assign = vi.fn()
    const was = window.location.assign
    Object.defineProperty(window.location, 'assign', { value: assign, configurable: true })
    history.pushState(null, '', '/b')
    expect([assign.mock.calls.length, location.pathname]).toEqual([0, '/b'])
    history.pushState(null, '', '/new/7')
    expect(assign.mock.calls).toEqual([['/new/7']])
    Object.defineProperty(window.location, 'assign', { value: was, configurable: true })
  })
})
