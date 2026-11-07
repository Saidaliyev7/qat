// @vitest-environment happy-dom
// State exploration (9c B6): the corpus. Twenty known races and stuck states — the additions'
// ten and ten from qat/ui and the shop — each found by explore() at depth ≤ 5, minimized, with the
// pattern its fix names; and their fixed twins (and the components they mirror), with no finding.
// The walk is short here (50 runs: the search finds each of them); `qatjs check --explore` walks 2000.
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { explore, label, replay, toSequence } from '../src/explore.js'
import { loadAll } from './harness'

const dir = join(process.cwd(), 'packages/test/test/explore')
const OPTIONS: Record<string, object> = { '09': { keep: true }, '11': { keys: ['ArrowDown'] } }
/** the race → the pattern its finding is (null: no known pattern, the rule's own logic) */
const RACES: Record<string, string | null> = {
  '01-stuck-unmount': 'missing-cleanup',
  '02-stale-overwrite': 'stale-response',
  '03-double-submit': 'double-submit',
  '04-modal-closed': 'stale-response',
  '05-abort-after-done': null,
  '06-session-expiry': 'stale-timer',
  '07-lost-response': 'no-reset',
  '08-optimistic': 'no-reset',
  '09-keep-pending': 'stale-response',
  '10-enter-and-click': 'double-submit',
  '11-combobox-active': 'stale-response',
  '12-toast-timer': 'stale-timer',
  '13-select-value': null,
  '14-tabs-active': null,
  '15-pagination': null,
  '16-cart-qty': null,
  '17-coupon-stale': 'stale-response',
  '18-double-add': null,
  '19-refresh-twice': 'double-submit',
  '20-load-more': 'double-submit',
}
const run = async (kind: string, name: string) => {
  const [m, a] = await loadAll([join(dir, kind, name + '.qx'), join(dir, 'api.js')], dir)
  const o = { mock: { api: a.api }, walks: 50, walk: 60_000, ...OPTIONS[name.slice(0, 2)] }
  return { r: await explore(m.default, o), Comp: m.default, o }
}

describe('the races: each found at depth ≤ 5, minimized, its pattern named', () => {
  it('the corpus has twenty', () => expect(readdirSync(join(dir, 'races')).length).toBe(20))
  for (const [name, pattern] of Object.entries(RACES))
    it(name, async () => {
      const { r, Comp, o } = await run('races', name)
      expect(r.stats.hashErrors, name).toEqual([])
      expect(r.findings, `${name}: ${JSON.stringify(r.stats)}`).toHaveLength(1)
      expect(r.stats).toMatchObject({ capped: null, leaks: 0, seed: 1, walks: 50, hashErrors: [] })
      const f = r.findings[0]
      expect(f.found).toBe('search')
      expect(f.sequence.length).toBeLessThanOrEqual(5)
      expect(f.fix?.pattern ?? null).toBe(pattern)
      // the rule is the file's own, and the reason says what changed
      expect(readFileSync(join(dir, 'races', name + '.qx'), 'utf8')).toContain(`'${f.message}'`)
      expect(f.reason).toMatch(/^at step \d+ \(/)
      // the minimized sequence breaks the rule again when replayed, and is a sequence (v1)
      expect((await replay(Comp, { steps: f.sequence }, o)).broken).toContain(f.message)
      const seq = toSequence(f)
      expect(seq).toMatchObject({ version: 1, expect: { invariant: { message: f.message } } })
      expect(seq.steps.every((s) => ['event', 'response', 'wait', 'unmount'].includes(s.kind) && typeof s.at === 'number')).toBe(true)
    })
})

describe('the fixed twins: no finding', () => {
  const clean = readdirSync(join(dir, 'clean')).map((f) => f.replace(/\.qx$/, ''))
  it('at least ten', () => expect(clean.length).toBeGreaterThanOrEqual(10))
  for (const name of clean)
    it(name, async () => {
      const { r } = await run('clean', name)
      expect(r.findings.map((f) => `${f.message}: ${f.sequence.map(label).join(' → ')}`)).toEqual([])
      expect(r.stats.complete).toBe(true)
    })
})

describe('the runs do not add up', () => {
  it("each run's job ends before the next: a WeakRef made in one keeps nothing alive for the rest (14 C)", async () => {
    const v8 = await import('node:v8')
    const vm = await import('node:vm')
    v8.setFlagsFromString('--expose-gc')
    const gc = vm.runInNewContext('gc') as () => void
    // (what @qatjs/devtools does with each bound element: a WeakRef — kept by V8 until the job ends)
    const refs: WeakRef<object>[] = []
    let most = 0
    const Comp = () => {
      gc()
      most = Math.max(most, refs.filter((r) => r.deref()).length)
      refs.push(new WeakRef({ lines: new Array(1000).fill(0) }))
      const b = document.createElement('button')
      b.textContent = 'ok'
      return b
    }
    await explore(Comp, { walks: 30, depth: 1 })
    // (a search that only awaited promises was one job: every run's state alive until the heap ran out)
    expect(refs.length).toBeGreaterThan(30)
    expect(most).toBeLessThanOrEqual(1)
  })
})

describe('the network: every run answers it; nothing reaches a server (14 D, the owner)', () => {
  const net = join(process.cwd(), 'packages/test/test/explore/network')
  it('a plain fetch is a call the explorer answers: the stale overwrite found, no module mocked', async () => {
    const [m] = await loadAll([join(net, 'fetch-stale.qx')], net)
    const r = await explore(m.default, { walks: 50, walk: 60_000 })
    expect(r.findings.map((f) => f.sequence.map(label).join(' → '))[0]).toMatch(/response fetch GET \/api\/search/)
    expect(r.stats.capped).not.toBe('unmocked')
  })
  it('a request a module makes as it loads is refused, not sent; the exploration stops: unmocked', async () => {
    const { loading } = await import('../src/explore.js')
    const [m] = await loading(() => loadAll([join(net, 'config.qx'), join(net, 'fetch-on-load.js')], net))
    const r = await explore(m.default, { walks: 50, walk: 60_000 })
    expect([r.stats.capped, r.stats.complete, r.stats.unmocked]).toEqual(['unmocked', false, [expect.stringMatching(/^fetch .*\/api\/config$/)]])
  })
})

describe('the outside reviewer’s races the explorer missed (14 D Q10, Q11)', () => {
  const dir = join(process.cwd(), 'packages/test/test/explore/outside')
  it('through: a call answered ok gets what the app’s own function returns — the rename that lands after a cancel', async () => {
    const [m, a] = await loadAll([join(dir, 'rename.qx'), join(dir, 'api.js')], dir)
    const plain = await explore(m.default, { mock: { extra: a.extra }, walks: 50, walk: 60_000 })
    expect(plain.findings).toEqual([]) // (answered null, `r.title` throws: no title is ever set)
    const r = await explore(m.default, { mock: { extra: a.extra }, through: true, walks: 50, walk: 60_000 })
    expect(r.findings.map((f) => f.sequence.map(label).join(' → '))).toEqual([expect.stringMatching(/^click button\.rename → click button\.cancel → response extra\.rename ok/)])
  })
  it('a rule is checked once more after the unmount: the toast’s timer outlives its component', async () => {
    const [m] = await loadAll([join(dir, 'toast.qx')], dir)
    const r = await explore(m.default, { walks: 50, walk: 60_000 })
    expect(r.findings.map((f) => [f.message, f.sequence.map(label).join(' → ')])).toEqual([['no timer outlives the component', 'click button.save → unmount']])
  })
})
