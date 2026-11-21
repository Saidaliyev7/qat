// @vitest-environment happy-dom
// `qatjs migrate`, on React written the ways people write it (D343): each case converted, compiled
// and — where the conversion was silently wrong — run. A setter passed down, a setter below an
// early return, a fragment at the root, a functional update whose parameter is also a property.
import { describe, expect, it } from 'vitest'
import { compile } from '../../compiler/src/index'
import { app } from '../../compiler/test/harness'
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { convert, migrateProject } from '../src/migrate.js'

/** (the harness links the files of a case by their single-quoted specifiers) */
const single = (code: string) => code.replace(/"(\.\/[^"]+)"/g, "'$1'")
/** a project of `files` migrated to .qx: its files as they are afterwards */
function project(files: Record<string, string>): Record<string, string> {
  const dir = mkdtempSync(join(tmpdir(), 'qat-migrate-cases-'))
  mkdirSync(join(dir, 'src'))
  writeFileSync(join(dir, 'package.json'), '{ "name": "m", "dependencies": { "react": "^19.0.0" } }')
  for (const [name, src] of Object.entries(files)) writeFileSync(join(dir, 'src', name), src)
  const r = migrateProject(dir, { to: 'qx' })
  return Object.fromEntries(r.files.map((f: any) => [f.out.split(/[\\/]/).pop(), readFileSync(join(dir, f.out), 'utf8')]))
}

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

  // D344: a whole-repository check found these, each converted "automatically" and wrong
  it('a hook that returns a tuple gives its state as the signal it is: useToggle works', async () => {
    const out = project({
      'useToggle.js': `import { useState, useCallback } from 'react'
export function useToggle(initial = false) {
  const [on, setOn] = useState(initial)
  const toggle = useCallback(() => setOn((v) => !v), [])
  return [on, toggle]
}`,
      'Box.jsx': `import { useToggle } from './useToggle'
export default function Box() {
  const [open, toggle] = useToggle(true)
  const [other] = useToggle()
  return <button aria-expanded={open} onClick={toggle}>{open ? 'open' : 'closed'}/{String(other)}</button>
}`,
    })
    const hook = out['useToggle.js']
    expect(hook).toContain('initial = () => false') // (the default is an accessor, as the argument is)
    expect(hook).toContain('signal(initial())')
    expect(hook).toContain('on.update((v) => !v)') // (`set` would store the function)
    expect(hook).toContain('return [on, toggle]') // (not `on()`: the value once)
    expect(errors(out['Box.qx'])).toEqual([])
    const t = await app({ 'main.qx': single(out['Box.qx']), 'useToggle.js': hook })
    expect(t.q('button').textContent).toBe('open/false')
    expect(t.q('button').getAttribute('aria-expanded')).toBe('true')
    t.q('button').click()
    expect(t.q('button').textContent).toBe('closed/false')
    expect(t.q('button').getAttribute('aria-expanded')).toBe('false')
  })

  it('a hook that returns an object written out: its states are read as signals', async () => {
    const out = project({
      'useCounter.js': `import { useState, useMemo } from 'react'
export function useCounter(step) {
  const [count, setCount] = useState(0)
  const double = useMemo(() => count * 2, [count])
  const inc = () => setCount(count + step)
  return { count, double, inc }
}`,
      'Box.jsx': `import { useCounter } from './useCounter'
export default function Box() {
  const { count, double: twice, inc } = useCounter(5)
  return <button onClick={inc}>{count}:{twice}</button>
}`,
    })
    expect(errors(out['Box.qx'])).toEqual([])
    const t = await app({ 'main.qx': single(out['Box.qx']), 'useCounter.js': out['useCounter.js'] })
    t.q('button').click()
    expect(t.q('button').textContent).toBe('5:10')
  })

  it('a value the body computes from state is a derived, not the first value for good', async () => {
    const code = qx(`import { useState, useEffect } from 'react'
export default function Todos() {
  const [todos, setTodos] = useState([{ done: false }, { done: true }])
  const left = todos.filter((t) => !t.done).length
  const label = \`\${left} left\`
  const onAll = () => setTodos(todos.map((t) => ({ ...t, done: true })))
  useEffect(() => { document.title = label })
  return <div><button onClick={onAll}>all</button><b>{left}</b><p dangerouslySetInnerHTML={{ __html: \`<i>\${label}</i>\` }} /></div>
}`)
    expect(code).toContain('let left = derived(')
    expect(code).toContain('const onAll') // (a function is not a value to derive)
    expect(errors(code)).toEqual([])
    const t = await app(code)
    expect([t.q('b').textContent, t.q('i').textContent, document.title]).toEqual(['1', '1 left', '1 left'])
    t.q('button').click()
    expect([t.q('b').textContent, t.q('i').textContent, document.title]).toEqual(['0', '0 left', '0 left'])
  })

  it('React.lazy is an import, and <Suspense> its children', () => {
    const r = convert(`import { lazy, Suspense } from 'react'
const Chart = lazy(() => import('./Chart'))
const Named = lazy(() => import('./charts').then((m) => ({ default: m.Pie })))
export default function Page() {
  return <main><Suspense fallback={<p>…</p>}><Chart /><Named /></Suspense></main>
}`, { file: 'a.jsx', to: 'qx' })
    expect(r.code).toMatch(/import Chart from ['"]\.\/Chart/)
    expect(r.code).toMatch(/import \{ Pie as Named \} from ['"]\.\/charts/)
    expect(r.code).not.toMatch(/lazy\(|Suspense/)
    expect(errors(r.code).filter((c) => c !== 'QX-IMPORT')).toEqual([])
  })
})
