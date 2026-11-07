// @vitest-environment happy-dom
// B8 in compiled code: defer, transition (and transition.pending), chunked — from @qatjs/core/schedule.
import { afterEach, describe, expect, it } from 'vitest'
import { app, qx } from '../harness'

afterEach(() => {
  document.body.innerHTML = ''
  delete (globalThis as any).scheduler
})
let tasks: (() => void)[] = []
const fakeScheduler = () => {
  tasks = []
  ;(globalThis as any).scheduler = { postTask: (f: () => void) => void tasks.push(f) }
}
const runTasks = () => {
  while (tasks.length) tasks.shift()!()
}

describe('scheduling in .qx', () => {
  it('auto-imports @qatjs/core/schedule by syntax', () => {
    const code = qx(`export default function A() { let n = state(0); return <p on:click={() => defer(() => (n = 1))}>{n}{transition.pending ? '…' : ''}</p> }`).code
    expect(code).toContain("import { defer, transition } from '@qatjs/core/schedule'")
    expect(code).toContain('transition.pending()')
  })
  it('defer: the DOM updates after the background flush', async () => {
    fakeScheduler()
    const t = await app(`export default function A() { let n = state(0); return <p on:click={() => defer(() => n++)}>{n}</p> }`)
    t.q('p').click()
    expect(t.text()).toBe('0')
    runTasks()
    await Promise.resolve()
    expect(t.text()).toBe('1')
  })
  it('transition.pending reads as a value', async () => {
    fakeScheduler()
    const t = await app(`export default function A() { let n = state(0); return <p on:click={() => transition(() => n++)}>{n}{transition.pending ? ' pending' : ''}</p> }`)
    t.q('p').click()
    expect(t.text()).toBe('0 pending')
    runTasks()
    await new Promise((r) => setTimeout(r, 0))
    expect(t.text()).toBe('1')
  })
  it('{for} over chunked(): first chunk now, the rest in background tasks', async () => {
    fakeScheduler()
    const t = await app(`export default function A() { let rows = shallow(Array.from({ length: 50 }, (_, i) => i)); return <ul>{for (const r of chunked(rows, 20))}<li>{r}</li>{/for}</ul> }`)
    expect(t.all('li').length).toBe(20)
    runTasks()
    expect(t.all('li').length).toBe(50)
  })
})

describe('watch options', () => {
  it('with options, .qx imports watch from @qatjs/core/schedule; without, from qat', () => {
    expect(qx(`export default function A() { let n = state(0); watch(n, (v) => v, { debounce: 200 }); return <p>{n}</p> }`).code).toContain("import { watch } from '@qatjs/core/schedule'")
    expect(qx(`export default function A() { let n = state(0); watch(n, (v) => v); return <p>{n}</p> }`).code).toMatch(/import \{[^}]*watch[^}]*\} from '@qatjs\/core'/)
  })
  it('.tsx too', () => {
    const r = qx(`import { state, watch } from '@qatjs/core'\nexport default function A() { const n = state(0); watch(() => n(), (v) => v, { throttle: 50 }); return <p>{n()}</p> }`, { filename: 'a.tsx' })
    expect(r.code).toContain("import { watch } from '@qatjs/core/schedule'")
    expect(r.code).toContain('watch(() => n(), (v) => v, { throttle: 50 })')
  })
})

describe('scheduling in .tsx', () => {
  it('compile targets from qat', async () => {
    fakeScheduler()
    const t = await app({
      'main.tsx': `import { shallow, chunked, transition, For } from '@qatjs/core'
export default function A() {
  const rows = shallow(Array.from({ length: 30 }, (_, i) => i))
  return <ul on:click={() => transition(() => rows.set([]))}><For each={chunked(rows(), 10)}>{(r) => <li>{r}</li>}</For>{transition.pending() ? 'p' : ''}</ul>
}`,
    })
    expect(t.all('li').length).toBe(10)
    runTasks()
    expect(t.all('li').length).toBe(30)
    t.q('ul').click()
    expect(t.text()!.endsWith('p')).toBe(true)
    runTasks()
    await new Promise((r) => setTimeout(r, 0))
    expect(t.all('li').length).toBe(0)
  })
})
