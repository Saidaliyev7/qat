// @vitest-environment happy-dom
// `qatjs migrate`, on React written the ways people write it (D343): each case converted, compiled
// and — where the conversion was silently wrong — run. A setter passed down, a setter below an
// early return, a fragment at the root, a functional update whose parameter is also a property.
import { describe, expect, it } from 'vitest'
import { compile } from '../../compiler/src/index'
import { app } from '../../compiler/test/harness'
import { convert } from '../src/migrate.js'

const qx = (src: string): string => convert(src, { file: 'a.jsx', to: 'qx' }).code
const errors = (code: string) => compile(code, { filename: 'a.qx' }).diagnostics.filter((d) => d.severity === 'error').map((d) => d.code)

describe('qatjs migrate: cases', () => {
  it('a setter given to a child sets the state — also when the state is called `value`', async () => {
    const code = qx(`import { useState } from 'react'
function Child({ onPick }) { return <button onClick={() => onPick(3)}>pick</button> }
export default function Parent({ initial = 1 }) {
  const [value, setValue] = useState(initial)
  return <div><Child onPick={setValue} /><span>{value * 2}</span></div>
}`)
    expect(code).not.toContain('(value) => (value = value)')
    expect(errors(code)).toEqual([])
    const t = await app(code)
    expect(t.q('span').textContent).toBe('2')
    t.q('button').click()
    expect(t.q('span').textContent).toBe('6')
  })

  it('a setter below an early return is still a setter', async () => {
    const code = qx(`import { useState } from 'react'
export default function Box({ loading }) {
  const [open, setOpen] = useState(false)
  if (loading) return <p>Loading</p>
  return <div><button onClick={() => setOpen(!open)}>toggle</button><i>{String(open)}</i></div>
}`)
    expect(code).not.toContain('setOpen')
    expect(errors(code)).toEqual([])
    const t = await app(code)
    t.q('button').click()
    expect(t.q('i').textContent).toBe('true')
  })

  it('a fragment at the root is several roots, apart, in the parentheses a `return` needs', async () => {
    const code = qx(`export default function Two() {
  return <><input value="a" /><p>b</p></>
}`)
    expect(errors(code)).toEqual([])
    const t = await app(code)
    expect([t.all('input').length, t.q('p').textContent]).toEqual([1, 'b'])
  })

  it('a functional update whose parameter is also a property’s name keeps the property', async () => {
    const code = qx(`import { useState } from 'react'
export default function List() {
  const [items, setItems] = useState([{ x: 1 }, { x: 2 }, { x: 3 }])
  return <button onClick={() => setItems((x) => x.filter((i) => i.x !== 2))}>{items.map((i) => i.x).join(',')}</button>
}`)
    expect(code).not.toContain('i.items')
    expect(errors(code)).toEqual([])
    const t = await app(code)
    t.q('button').click()
    expect(t.q('button').textContent).toBe('1,3')
  })
})
