// @vitest-environment happy-dom
// Golden state tests for every qat/ui component (9c B3): each state its graph names — every
// state signal with a finite domain (open or closed, a union's member, null) — rendered and held to
// a snapshot named by its state. This is qat/ui's visual-state coverage: no stories.
// (`npx vitest run packages/test/test/ui-golden.test.ts -u` accepts a reviewed change.)
import { join } from 'node:path'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { golden } from '../src/index.js'
import { CASES, signals } from './cases'
import { load } from './harness'

const root = join(process.cwd(), 'packages/ui')
afterEach(() => (document.body.innerHTML = ''))
// (today, fixed: a calendar marks it, and a snapshot taken on another day would differ)
beforeAll(() => vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-10-28T12:00:00') }))
afterAll(() => vi.useRealTimers())

describe.each(Object.entries(CASES))('%s', (key, c) => {
  it('every state it can be in, each one a snapshot', async () => {
    const m = await load(join(root, 'components', c.file), root)
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const g = await golden(m[c.name ?? 'default'], { name: key, props: c.props?.(signals(), m) ?? {} })
    warn.mockRestore()
    if (process.env.QAT_PROBE) console.log(`GOLDEN ${key}: ${g.count} states over ${JSON.stringify(g.dimensions)}`)
    expect(g.count).toBeGreaterThan(0)
  })
})
