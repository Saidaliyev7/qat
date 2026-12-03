// orders(): the helper the async packages' `orders.test.ts` use (D370). Every order of a few steps
// is run; a rule broken by one order is found, and said by the least of that order; a search that
// has more orders than its bound says so, and goes on at random, seeded.
import { describe, expect, it } from 'vitest'
import { orders, replay, said, type Scenario } from './orders'

describe('orders()', () => {
  it('runs every order of the steps: n! of n that are free', async () => {
    const seen = new Set<string>()
    const r = await orders((s) => {
      for (const n of ['a', 'b', 'c', 'd']) s.step(n, () => {})
      s.atEnd('seen', () => void seen.add(s.taken.join('')))
    })
    expect([r.runs, r.capped, r.failure, seen.size]).toEqual([24, false, null, 24])
  })
  it('a wait ends one way or the other, and a step declared by a step is offered from then on', async () => {
    const seen = new Set<string>()
    const r = await orders((s) => {
      s.step('ask', () => {
        s.defer('answer', 1).then(
          () => s.step('use', () => {}),
          () => {},
        )
      })
      s.step('other', () => {})
      s.atEnd('seen', () => void seen.add(s.taken.join(' → ')))
    })
    expect(r.failure).toBeNull()
    expect([...seen].sort()).toEqual([
      'ask → answer fails → other',
      'ask → answer ok → other → use',
      'ask → answer ok → use → other',
      'ask → other → answer fails',
      'ask → other → answer ok → use',
      'other → ask → answer fails',
      'other → ask → answer ok → use',
    ])
  })
  /** a late answer written over a newer one: the class the helper is for */
  const stale = (s: Scenario) => {
    let shown = ''
    let asked = ''
    const ask = (q: string) => ((asked = q), s.defer(`the answer for ${q}`, q).then((v) => (shown = v), () => {}))
    s.step('ask for a', () => void ask('a'))
    s.step('ask for b', () => void ask('b'))
    s.step('something else', () => {})
    s.atEnd('what is shown is what was asked last', () => expect(shown || asked).toBe(asked))
  }
  it('finds the order that breaks a rule, and says the least of it', async () => {
    const r = await orders(stale)
    // (b's answer out of the way first — refused, here — and the rest as declared: a's answer comes last)
    expect(r.failure).toMatchObject({ rule: 'what is shown is what was asked last', minimal: ['ask for a', 'ask for b', 'the answer for b fails'] })
    expect(said(r)).toContain('minimal: ask for a → ask for b → the answer for b fails')
    expect((await replay(stale, ['ask for a', 'ask for b', 'the answer for b ok', 'the answer for a ok'])).failure?.rule).toBe(r.failure!.rule)
    // (and that order, kept as a test, breaks it again)
    expect((await replay(stale, r.failure!.minimal)).failure?.rule).toBe(r.failure!.rule)
    expect((await replay(stale, ['ask for a', 'the answer for a ok'])).failure).toBeNull()
  })
  it('a rule of every step is checked after each, and the order is cut there', async () => {
    const r = await orders((s) => {
      let n = 0
      for (const k of ['a', 'b', 'c']) s.step(k, () => void (k == 'c' ? (n = -n) : n++))
      s.always('never negative', () => n >= 0)
    })
    // (the order as declared breaks it: nothing has to be taken first; and it is cut at c, wherever c is)
    expect(r.failure).toMatchObject({ rule: 'never negative', error: 'false', minimal: [], order: ['a', 'b', 'c'], step: 3 })
    expect((await replay((s) => {
      let n = 0
      for (const k of ['a', 'b', 'c']) s.step(k, () => void (k == 'c' ? (n = -n) : n++))
      s.always('never negative', () => n >= 0)
    }, ['a', 'c'])).failure).toMatchObject({ order: ['a', 'c'], step: 2 })
  })
  it('more orders than `max`: capped, then the seeded walk — the same orders each time', async () => {
    const run = async () => {
      const seen: string[] = []
      const r = await orders(
        (s) => {
          for (const n of ['a', 'b', 'c', 'd', 'e']) s.step(n, () => {})
          s.atEnd('seen', () => void seen.push(s.taken.join('')))
        },
        { max: 10, walks: 20, seed: 7 },
      )
      return [r.runs, r.capped, seen.join()]
    }
    const first = await run()
    expect(first.slice(0, 2)).toEqual([30, true])
    expect(await run()).toEqual(first)
  })
  it('a step offered while a condition holds, some times over; an order longer than `depth` is capped', async () => {
    let fired = 0
    const r = await orders((s) => {
      let waiting = 2
      s.step('timer', () => void (waiting--, fired++), { when: () => waiting > 0, times: 5 })
    })
    expect([r.runs, r.capped, fired]).toEqual([1, false, 2])
    const endless = await orders((s) => s.step('again', () => {}, { times: Infinity }), { depth: 6 })
    expect(endless).toEqual({ runs: 1, capped: true, failure: null })
  })
})
