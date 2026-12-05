// `let el` + `ref={el}` in the type check (D375). The compiler assigns the element to the variable;
// TypeScript, given the source as written, saw a read: "used before being assigned" for
// `let el: HTMLDivElement`, and "focus does not exist on type never" for one that starts as null.
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { checkAll } from '../src'

const dir = process.cwd() + '/packages/language/test/.reftypes/'
rmSync(dir, { recursive: true, force: true })
mkdirSync(dir, { recursive: true })
writeFileSync(dir + 'ok.qx', `export default function Ok() {
  let el
  let typed: HTMLDivElement
  let maybe: HTMLInputElement | undefined
  let nul: HTMLElement | null = null
  mount(() => { el.focus(); typed.focus(); maybe?.focus(); nul?.focus() })
  return <div ref={el}><div ref={typed} /><input aria-label="x" ref={maybe} /><section ref={nul} /></div>
}
`)
writeFileSync(dir + 'wrong.qx', `export default function Wrong() {
  let field: HTMLInputElement
  mount(() => field.select())
  return <div ref={field} />
}
`)
const ds = (await checkAll(dir)).filter((d) => d.severity === 'error')

describe('ref={variable} in the type check', () => {
  it('a variable of the element’s type, with or without a start value, is assigned by the element', () => {
    expect(ds.filter((d) => d.file === 'ok.qx')).toEqual([])
  })
  it('a variable of another element’s type is still an error, at the ref', () => {
    const wrong = ds.filter((d) => d.file === 'wrong.qx')
    expect(wrong.map((d) => d.line)).toEqual([4])
    expect(['TS2322', 'TS2740', 'TS2739']).toContain(wrong[0].code)
    expect(wrong[0].message).toMatch(/HTMLDivElement.*HTMLInputElement/s)
  })
})
