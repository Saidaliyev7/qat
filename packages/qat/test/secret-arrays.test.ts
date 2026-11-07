// An array secret (14 D, owner's decision, D324): its own methods see its elements (the wrapper's
// `has` trap, a security exception of 13 B), it still prints and serializes as [secret], and
// whatever an operation derives from it is refused at every sink by the compiler — the first line
// of defense; the wrapper is the second.
import { describe, expect, it } from 'vitest'
import { secretDiagnostics } from '../../compiler/src/index'
import { reveal, secret } from '../src/secret'

const ops: [string, string][] = [
  ['map', `fetch('/x?' + cards.map((x) => x).join())`],
  ['filter', `fetch('/x?' + cards.filter(() => true)[0])`],
  ['forEach', `cards.forEach((x) => fetch('/x?' + x))`],
  ['spread', `fetch('/x?' + [...cards][0])`],
  ['for-of', `for (const x of cards) fetch('/x?' + x)`],
  ['Array.from', `fetch('/x?' + Array.from(cards)[0])`],
  ['JSON.stringify', `fetch('/x', { method: 'POST', body: JSON.stringify(cards) })`],
  ['destructuring', `const [first] = cards\nfetch('/x?' + first)`],
]

describe('an array secret', () => {
  // (untyped here: what the run-time wrapper does; to TypeScript each element is a Secret<string>)
  const cards = () => secret(['4111', '5500', '3400']) as any
  it('map, filter and forEach see its elements', () => {
    expect(cards().map((x: string) => x.slice(0, 2))).toEqual(['41', '55', '34'])
    expect(cards().filter((x: string) => x > '4')).toEqual(['4111', '5500'])
    const seen: string[] = []
    cards().forEach((x: string) => seen.push(x))
    expect(seen).toEqual(['4111', '5500', '3400'])
  })
  it('spread, for-of, Array.from and destructuring read through it; `in` answers for the value', () => {
    const c = cards() as any
    const loop: string[] = []
    for (const x of c) loop.push(x)
    const [a, b] = c
    expect([[...c], loop, Array.from(c), [a, b], 0 in c, 3 in c]).toEqual([['4111', '5500', '3400'], ['4111', '5500', '3400'], ['4111', '5500', '3400'], ['4111', '5500'], true, false])
  })
  it('it still prints, serializes and spreads into an object as [secret], and reveal() gives it back', () => {
    const c = cards() as any
    expect([JSON.stringify(c), `${c}`, JSON.stringify({ ...c }), reveal(c)]).toEqual(['"[secret]"', '[secret]', '"[secret]"', ['4111', '5500', '3400']])
  })
  for (const [name, code] of ops)
    it(`${name}: what it derives is refused at the sink (QX-SECRET-TO-SERVER)`, () => {
      const d = secretDiagnostics({ 'src/a.js': `import { secret } from '@qatjs/core/secret'\nconst cards = secret(['4111', '5500'])\n${code}\n` })
      expect(d.map((x) => x.code)).toContain('QX-SECRET-TO-SERVER')
    })
})
