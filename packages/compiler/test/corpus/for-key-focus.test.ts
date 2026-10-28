// @vitest-environment happy-dom
// Corpus: QX-FOR-KEY-FOCUS (9c B1, D243) — a {for} over values (no key, or key={item}) whose rows
// change their own value while they hold the focus: a changed value draws its row again and the
// focus is lost (the slider thumbs and the OTP cells of 9b). A list of distinct values that rows only
// add or remove is keyed right by value. The fix-it keys the rows by index; with it the focus stays.
import { describe, expect, it } from 'vitest'
import type { Diagnostic } from '../../src/diagnostics'
import { app, codes, qx } from '../harness'

const one = (body: string) => `export default function A(props) { ${body} }`
const apply = (src: string, d: Diagnostic) => [...d.fix!.edits].sort((a, b) => b.start - a.start).reduce((s, e) => s.slice(0, e.start) + e.text + s.slice(e.end), src)
/** the OTP cells of 9b, keyed by their value */
const OTP = one(`let digits = state(['', '', '', '']); return <div>{for (const d of digits)}<input value={d} on:input={(e) => (digits[digits.indexOf(d)] = e.currentTarget.value)} />{/for}</div>`)

describe('QX-FOR-KEY-FOCUS: positive', () => {
  it.each([
    ['inputs, no key (the OTP cells)', OTP],
    ['buttons keyed by the value that the arrow keys change (the slider thumbs)', one('let vs = state([20, 80]); return <div>{for (const v of vs)}<button key={v} aria-label="Thumb" on:keydown={() => vs[vs.indexOf(v)]++}>{v}</button>{/for}</div>')],
    ['an element made focusable with tabindex, its value set in place', one('let ns = state([1, 2]); return <ul>{for (const n of ns)}<li tabindex="0" on:click={() => (ns[ns.indexOf(n)] = n * 2)}>{n}</li>{/for}</ul>')],
    ['an input bound to the value itself', one('let words = state(["a", "b"]); return <div>{for (const w of words)}<input value={w} on:change={(e) => (words[words.indexOf(w)] = e.currentTarget.value)} />{/for}</div>')],
  ])('%s', (_, src) => expect(codes(src)).toContain('QX-FOR-KEY-FOCUS'))
  it('the message names the value and the element; az has its own sentence', () => {
    const d = qx(OTP).warnings.find((w) => w.code === 'QX-FOR-KEY-FOCUS')!
    expect(d.message).toBe('This {for} keys its rows by their value (`d`), so a changed value draws its row again and the <input> in it loses the focus')
  })
})

describe('QX-FOR-KEY-FOCUS: negative', () => {
  it.each([
    ['keyed by index (entries)', 'let vs = state([1, 2]); return <div>{for (const [i, v] of entries(vs))}<input key={i} value={v} />{/for}</div>'],
    ['objects (a row keeps its identity when a field changes)', 'let rows = state([{ id: 1, name: "a" }]); return <div>{for (const r of rows)}<input value={r.name} />{/for}</div>'],
    ['keyed by an id field', 'let rows = state([{ id: 1 }]); return <div>{for (const r of rows)}<button key={r.id}>x</button>{/for}</div>'],
    ['nothing focusable in the row', 'let vs = state([1, 2]); return <ul>{for (const v of vs)}<li>{v}</li>{/for}</ul>'],
    ['distinct values the rows only remove (chips): keyed right by value', 'let tags = state(["a", "b"]); return <ul>{for (const t of tags)}<li>{t} <button on:click={() => (tags = tags.filter((x) => x !== t))}>x</button></li>{/for}</ul>'],
    ['a link per value, nothing written back', 'let tags = state(["a", "b"]); return <ul>{for (const t of tags)}<li><a href={"/t/" + t}>{t}</a></li>{/for}</ul>'],
    ['a destructured item', 'let rows = state([{ a: 1 }]); return <div>{for (const { a } of rows)}<input value={a} />{/for}</div>'],
    ['ignored where it is meant', 'let vs = state([1, 2]); return <div>\n{/* qat-ignore QX-FOR-KEY-FOCUS — the list never changes while focused */}\n{for (const v of vs)}<button>{v}</button>{/for}</div>'],
  ])('%s', (_, body) => expect(codes(one(body))).not.toContain('QX-FOR-KEY-FOCUS'))
})

describe('QX-FOR-KEY-FOCUS: the fix-it, round trip', () => {
  it('keyed by index: the warning gone, and the focused cell keeps the focus while its value changes', async () => {
    const d = qx(OTP).warnings.find((w) => w.code === 'QX-FOR-KEY-FOCUS')!
    const fixed = apply(OTP, d)
    expect(fixed).toContain('{for (const [i, d] of entries(digits))}<input key={i}')
    expect(codes(fixed)).not.toContain('QX-FOR-KEY-FOCUS')
    // before: the cell whose value changed is a new element, and the focus is gone
    const before = await app(OTP)
    let cell = before.q('input') as HTMLInputElement
    cell.focus()
    cell.value = '4'
    cell.dispatchEvent(new Event('input', { bubbles: true }))
    expect(document.activeElement).not.toBe(before.q('input'))
    before.dispose?.()
    // after: the same element, still focused
    const after = await app(fixed.replace('digits[digits.indexOf(d)]', 'digits[i]'))
    cell = after.q('input') as HTMLInputElement
    cell.focus()
    cell.value = '4'
    cell.dispatchEvent(new Event('input', { bubbles: true }))
    expect(document.activeElement).toBe(after.q('input'))
    expect((after.q('input') as HTMLInputElement).value).toBe('4')
  })
})
