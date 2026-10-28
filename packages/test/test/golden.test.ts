// @vitest-environment happy-dom
// golden() (9c B3) on a fixture: the states from the graph's domains (a boolean × a union × a call
// pending, answered, failed = 12), each rendered and held to a snapshot named by its state; extra
// states by name; the limit and its warning.
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { golden } from '../src/index.js'
import { loadAll } from './harness'

const root = join(process.cwd(), 'packages/test/test')
afterEach(() => (document.body.innerHTML = ''))

describe('golden()', () => {
  it('every combination of the finite domains and the mocked call, each its own snapshot', async () => {
    const [panel, api] = await loadAll([join(root, 'fixtures/panel.qx'), join(root, 'fixtures/stats.js')], root)
    const g = await golden(panel.default, { name: 'Panel', props: { title: 'Stats' }, mock: { api: api.api }, answers: { 'api.stats': { n: 7 } } })
    expect(g.dimensions).toEqual(['open', 'tone', 'api.stats'])
    expect(g.count).toBe(12)
    expect(g.states).toContainEqual({ open: true, tone: 'danger', 'api.stats': 'error' })
  })
  it('a limit: the first combinations, and a warning naming how many there were', async () => {
    const [panel, api] = await loadAll([join(root, 'fixtures/panel.qx'), join(root, 'fixtures/stats.js')], root)
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const g = await golden(panel.default, { name: 'Panel (limited)', props: { title: 'Stats' }, mock: { api: api.api }, limit: 4, extra: [{ open: true, tone: 'danger' }] })
    expect(g.count).toBe(5)
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('12 state combinations; the first 4'))
    warn.mockRestore()
  })
})
