// The event layer's types (9b B3), in both surfaces: the gestures, `on:drag`'s stream, React's
// names on elements, forwarding (`on:*` / `.tsx` `on:_`) typed against the element's events,
// parameterized modifiers in `withModifiers`, and events as signals (`on:scroll(window, map)` in
// `.qx`, `listen` from `@qatjs/core/events` in `.tsx`).
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { checkAll } from '../src'

const root = process.cwd() + '/packages/language/test/.events/'
rmSync(root, { recursive: true, force: true })
mkdirSync(root, { recursive: true })

/** files with one intended error at `@@` (the place TypeScript reports it) or none */
const FILES: Record<string, string> = {
  'p-gestures.qx': `export default function A() {
  let log = state<string[]>([])
  return <div on:swipe:left={(e) => log.push(String(e.clientX))} on:outside={(e) => log.push(e.type)} on:drag={(d) => log.push(d.phase + d.dx)} on:escape={(e) => log.push(e.key)} on:long|long:800={(e) => log.push(String(e.pointerId))} on:doubletap={() => log.push('2')} />
}
`,
  'p-modifiers.qx': `export default function A() {
  let q = state('')
  return <input aria-label="q" on:input|debounce:300={(e) => (q = e.currentTarget.value)} on:keydown|key:Ctrl+K|prevent={(e) => e.key} />
}
`,
  'p-react.qx': `export default function A() {
  let n = state(0)
  return <button onClick={(e) => (n = e.clientX)} onKeyDown={(e) => e.key}>x</button>
}
`,
  'p-forward.qx': `export default function Btn(props: { label: string; 'on:click'?: (e: MouseEvent) => void }) {
  return <button on:*={props}>{props.label}</button>
}
`,
  'p-signal.qx': `export default function A() {
  let y = on:scroll|throttle:100(window, () => scrollY)
  let online = on:online(window, () => true, on:offline(window, () => false))
  const n: number | undefined = y
  const b: boolean | undefined = online
  return <p>{n}{String(b)}</p>
}
`,
  'p-field-value.qx': `export default function A() {
  let n = state(0)
  let on = state(false)
  let q = state('')
  return <form>
    <input type="number" aria-label="n" on:input={(e, el, v) => (n = v)} />
    <input type="checkbox" aria-label="c" on:change={(e, el, v) => (on = v)} />
    <input aria-label="q" on:input|debounce:300={(e, el, v) => (q = v + el.value)} />
    <div on:drag={(d, el) => el.focus()} />
  </form>
}
`,
  'e-field-value.qx': `export default function A() {
  let n = state(0)
  return <input type="checkbox" aria-label="c" on:change={(e, el, v) => (@@n = v)} />
}
`,
  'e-drag.qx': `export default function A() {
  return <div on:drag={(d) => d.@@phas} />
}
`,
  'e-react.qx': `export default function A() {
  return <button onClick={(e) => e.@@key}>x</button>
}
`,
  'e-signal.qx': `export default function A() {
  let y = on:scroll(window, () => scrollY)
  const @@s: string = y
  return <p>{s}</p>
}
`,
  'e-signal-map.qx': `export default function A() {
  let k = on:keydown(window, (e) => e.@@clientX)
  return <p>{k}</p>
}
`,
  'p-surface.tsx': `import { state, withModifiers } from '@qatjs/core'
import { listen } from '@qatjs/core/events'
export default function A(props: { 'on:click'?: (e: MouseEvent) => void }) {
  const q = state('')
  const y = listen(window, 'scroll', () => scrollY)
  const n: number | undefined = y()
  return <div on:swipe-left={(e) => e.clientX} on:drag={(d) => d.dy}>
    <input aria-label="q" on:input={withModifiers((e) => q.set(e.currentTarget.value), ['debounce:300'])} />
    <button on:_={props} onClick={(e) => e.clientX}>{n}</button>
  </div>
}
`,
  'p-surface-value.tsx': `import { state } from '@qatjs/core'
export default function A() {
  const q = state('')
  return <input aria-label="q" on:input={(e, el, v) => q.set(el.value + String(v))} />
}
`,
  'e-surface.tsx': `export default function A() {
  return <div on:swipe-left={(e) => e.@@key} />
}
`,
}
const expected = new Map<string, { line: number; col: number }>()
for (const [name, src] of Object.entries(FILES)) {
  const at = src.indexOf('@@')
  const clean = src.replace('@@', '')
  if (at >= 0) {
    const before = clean.slice(0, at)
    expected.set(name, { line: before.split('\n').length, col: at - before.lastIndexOf('\n') })
  }
  writeFileSync(root + name, clean)
}
writeFileSync(root + 'tsconfig.json', JSON.stringify({ compilerOptions: { jsx: 'preserve', jsxImportSource: '@qatjs/core', strict: true, module: 'esnext', moduleResolution: 'bundler', target: 'es2022', noEmit: true, lib: ['es2022', 'dom', 'dom.iterable'] } }))

const all = await checkAll(root)
const show = (ds: typeof all) => ds.map((d) => `${d.line}:${d.col} ${d.code} ${d.message.split('\n')[0]}`)

describe('the event layer’s types, .qx and .tsx', () => {
  for (const name of Object.keys(FILES)) {
    const mine = all.filter((d) => d.file === name && d.severity === 'error')
    const want = expected.get(name)
    if (!want) it(`${name}: no error`, () => expect(show(mine)).toEqual([]))
    else
      it(`${name}: the one error, where it is written`, () => {
        expect(mine.length, show(mine).join('\n') || 'no errors').toBeGreaterThan(0)
        expect(show(mine).filter((s) => !s.startsWith(`${want.line}:${want.col} `))).toEqual([])
      })
  }
})
