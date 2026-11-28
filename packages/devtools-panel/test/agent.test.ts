// @vitest-environment happy-dom
// The in-page agent over the real runtime (from source, its fields unmangled): it finds the
// graph's fields with the public API, attributes resources to the owner that made them, warns
// QX-RESOURCE-GROWTH when an owner's disposals leave more open each time, and explains an element
// from the DOM writes of its effects down to a form field's constraint. The HMR client's dev view
// is stood in for by a few lines (instances, owners, modules).
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
// (the built runtime, as the page has it — @qatjs/form imports the same copy — its fields mangled)
import { SIG, attr, computed, dom, getOwner, onCleanup, root, runWithOwner, setRenderer, signal, untrack } from '@qatjs/core'
import { form } from '@qatjs/form'

const G = globalThis as any
const owners = new WeakMap<object, any>()
const live = new Set<any>()
const modules = new Map<string, any>()
let agent: any
const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})

beforeAll(async () => {
  G.__qat_hmr_client = {
    dev: { instances: () => [...live], owners, modules, graphId: (k: string) => k.replace(/^\//, ''), summary: (v: any) => (typeof v === 'function' ? untrack(v) : v), qat: { SIG, computed, dom, getOwner, onCleanup, root, runWithOwner, setRenderer, signal, untrack } },
  }
  // (a classic script, not a module: imported for its effect)
  const file = '../src/agent.js'
  await import(/* @vite-ignore */ file)
  agent = G.__qat_devtools_agent
})
afterAll(() => {
  setRenderer(dom)
  warn.mockRestore()
})

const rec = (name: string) => ({ name, file: `/src/${name.toLowerCase()}.qx`, line: 1, instances: new Set<any>() })
/** an instance as the HMR client keeps it: its owner, its state; `setup` runs in its owner (setup and mount alike) */
function mount(r: any, setup: (inst: any) => void) {
  let inst: any
  root((dispose) => {
    const owner = getOwner()
    inst = { rec: r, owner, states: new Map(), dispose }
    owners.set(owner!, inst)
    r.instances.add(inst)
    live.add(inst)
    setup(inst)
  })
  return inst
}
function unmount(inst: any) {
  inst.dispose()
  inst.rec.instances.delete(inst)
  live.delete(inst)
  agent.disposed(inst)
}

describe('the agent', () => {
  it('finds the reactive graph’s fields (mangled in the build) through the public API', () => {
    const k = agent.keys()
    for (const f of ['value', 'cvalue', 'obs', 'src', 'fn', 'parent', 'cleanups', 'owned']) expect(k[f], f).toMatch(/^\w+$/)
    expect(new Set([k.obs, k.src, k.fn, k.parent, k.cleanups, k.owned]).size).toBe(6)
    // (a signal read in a computed: its node lists the computed as an observer, under the found name)
    const s = signal(1)
    const c = computed(() => s() + 1)
    c()
    expect((s as any)[SIG][k.obs]).toContain((c as any)[SIG])
    expect((c as any)[SIG][k.src]).toContain((s as any)[SIG])
  })

  it('attributes timers, listeners, observers to the owner that made them; released ones leave the count', () => {
    const r = rec('Clean')
    const el = document.body.appendChild(document.createElement('div'))
    const inst = mount(r, () => {
      const id = setInterval(() => {}, 1000)
      const t = setTimeout(() => {}, 60_000)
      const on = () => {}
      document.addEventListener('keydown', on)
      el.addEventListener('click', on)
      const mo = new MutationObserver(() => {})
      mo.observe(el, { childList: true })
      onCleanup(() => (clearInterval(id), clearTimeout(t), document.removeEventListener('keydown', on), mo.disconnect()))
    })
    const mine = agent.call('resources').owners.find((o: any) => o.owner === 'src/clean.qx#Clean')
    expect(mine.resources.map((x: any) => x.detail).sort()).toEqual(['<div> click', 'MutationObserver', 'document keydown', 'interval 1000 ms', 'timeout 60000 ms'])
    unmount(inst)
    // (the element's listener goes with the element: counted while it is in the document)
    el.remove()
    expect(agent.call('resources').owners.filter((o: any) => o.id === 'src/clean.qx#Clean')).toEqual([])
    expect(warn).not.toHaveBeenCalled()
  })

  it('the runtime’s own listeners (delegation) and code outside any owner are not counted', () => {
    const before = agent.call('resources').total
    setTimeout(() => {}, 60_000)
    document.addEventListener('scroll', () => {})
    expect(agent.call('resources').total).toBe(before)
  })

  it('QX-RESOURCE-GROWTH: the count left open rises across three disposals', () => {
    const r = rec('Leaky')
    for (let i = 1; i <= 3; i++) {
      expect(warn).not.toHaveBeenCalled()
      unmount(mount(r, () => (setInterval(() => {}, 500), document.addEventListener('visibilitychange', () => {}))))
    }
    expect(warn).toHaveBeenCalledTimes(1)
    expect(warn.mock.calls[0][0]).toMatch(/^QX-RESOURCE-GROWTH \/src\/leaky\.qx:1 Leaky leaves 6 resources open after its last 3 unmounts \(interval 500 ms, document visibilitychange\)/)
    expect(agent.call('resources').warnings).toMatchObject([{ code: 'QX-RESOURCE-GROWTH', id: 'src/leaky.qx#Leaky', count: 6 }])
    // (once per component)
    unmount(mount(r, () => setInterval(() => {}, 500)))
    expect(warn).toHaveBeenCalledTimes(1)
  })

  it('explains an element: the effect that wrote it, what it reads, down to a form field’s constraint', () => {
    const r = rec('Signup')
    const button = document.body.appendChild(document.createElement('button'))
    const input = document.body.appendChild(document.createElement('input'))
    mount(r, () => {
      const f = form({ zip: { required: true } })
      f.field('zip')(input)
      attr(button, 'disabled', () => (f.valid ? null : ''))
    })
    const e = agent.call('explain', button)
    expect(e.element).toMatchObject({ label: '<button>', disabled: true })
    const [t] = e.touched
    expect(t).toMatchObject({ what: 'attr:disabled', value: '', effect: { component: 'Signup', id: 'src/signup.qx#Signup' } })
    const zip = t.reads.find((n: any) => n.id === 'src/signup.qx#Signup.form#0.errors.zip')
    expect(zip).toMatchObject({ kind: 'form error', label: 'Signup.form#0.errors.zip' })
    expect(zip.value).not.toBe('')
    const [c] = zip.children
    expect(c).toMatchObject({ kind: 'constraint', failing: true, constraint: { name: 'zip', valid: false, failing: ['valueMissing'], constraints: { required: '' } } })
    expect(c.constraint.validationMessage).toBe(input.validationMessage)
    // fixed: the binding wrote again, and reads a valid field
    input.value = '12345'
    input.dispatchEvent(new Event('input'))
    const again = agent.call('explain', button)
    expect(again.element.disabled).toBe(false)
    expect(again.touched[0].reads.find((n: any) => n.id.endsWith('errors.zip')).children[0].failing).toBe(false)
  })

  it('the local action log: component state writes and store actions; snapshot, patch, restore', () => {
    const r = rec('Counter')
    let n: any
    mount(r, (inst) => {
      n = signal(1)
      const entry = { tag: 'number', value: n, history: [] }
      inst.states.set('n', entry)
      agent.state(inst, 'n', entry)
    })
    const first = agent.call('snapshot')
    n.set(5)
    expect(agent.call('actions').at(-1)).toMatchObject({ signal: 'src/counter.qx#Counter.n', value: 5 })
    expect(agent.call('lastWriter', 'src/counter.qx#Counter.n')).toMatchObject({ value: 5 })
    agent.call('patch', 'src/counter.qx#Counter.n', 9)
    expect(untrack(n)).toBe(9)
    agent.call('restore', first)
    expect(untrack(n)).toBe(1)
    // (restoring is not an action)
    expect(agent.call('actions').filter((a: any) => a.signal === 'src/counter.qx#Counter.n')).toHaveLength(1)
  })

  it('a logged state still answers what it was given: `a = b = 0` is a.set(b.set(0)), and with the devtools on the page a became undefined (D356)', () => {
    const r = rec('Chain')
    let a: any
    let b: any
    mount(r, (inst) => {
      a = signal(1)
      b = signal(2)
      for (const [name, s] of [['a', a], ['b', b]] as const) {
        const entry = { tag: 'number', value: s, history: [] }
        inst.states.set(name, entry)
        agent.state(inst, name, entry)
      }
    })
    expect([a.set(b.set(0)), untrack(a), b.update((n: number) => n + 7), a.set(a.update((n: number) => n + 2))]).toEqual([0, 0, 7, 2])
  })

  it('a state with no JSON — a cycle, a BigInt — is named in the snapshot; the others are there', () => {
    const r = rec('Odd')
    mount(r, (inst) => {
      const loop: any = { name: 'a' }
      loop.self = loop
      for (const [name, v] of [['loop', loop], ['big', 10n], ['fine', 'ok']] as const) {
        const entry = { tag: 'object', value: signal<any>(v), history: [] }
        inst.states.set(name, entry)
        agent.state(inst, name, entry)
      }
    })
    const snap = agent.call('snapshot')
    expect(snap.state['src/odd.qx#Odd.fine']).toBe('ok')
    expect(snap.state['src/odd.qx#Odd.loop']).toMatch(/^\[not JSON: /)
    expect(snap.state['src/odd.qx#Odd.big']).toMatch(/^\[not JSON: /)
  })

  it('time travel: each frame names the action that made it and what it changed from the frame before', () => {
    const r = rec('Stepper')
    let n: any
    mount(r, (inst) => {
      n = signal(1)
      const entry = { tag: 'number', value: n, history: [] }
      inst.states.set('n', entry)
      agent.state(inst, 'n', entry)
    })
    const start = agent.call('record')
    n.set(5)
    n.set(7)
    const frames = agent.call('frames')
    expect(frames.length).toBe(start + 2)
    const last = agent.call('frame', frames.length - 1)
    expect(last.entry).toMatchObject({ signal: 'src/stepper.qx#Stepper.n' })
    expect(last.changes).toEqual([{ id: 'src/stepper.qx#Stepper.n', before: 5, after: 7 }])
    // (the first frame is the start: nothing before it to differ from)
    expect(agent.call('frame', 0)).toMatchObject({ entry: null, changes: [] })
    expect(agent.call('frame', frames.length)).toBe(null)
  })

  it('signals: named by instance, with their subscribers; cold when nothing reads them', () => {
    const r = rec('Shown')
    const p = document.body.appendChild(document.createElement('p'))
    mount(r, (inst) => {
      const shown = signal('hi')
      const unused = signal(0)
      inst.states.set('shown', { tag: 'string', value: shown, history: [] })
      inst.states.set('unused', { tag: 'number', value: unused, history: [] })
      attr(p, 'title', () => shown())
    })
    const list = agent.call('signals')
    expect(list.find((s: any) => s.id === 'src/shown.qx#Shown.shown')).toMatchObject({ subscribers: 1, cold: false, readers: [{ kind: 'dom', name: '<p> attr:title' }] })
    expect(list.find((s: any) => s.id === 'src/shown.qx#Shown.unused')).toMatchObject({ subscribers: 0, cold: true })
  })

  it('sync: each shared room — its status, version, operations, pending writes and who else is in it (12 B1)', () => {
    const r = { status: () => 'offline', pending: () => 2, others: () => ({ b1: { name: 'Bob' } }), me: 'a1' }
    G.__qat_rooms = { todos: [r, [['1.a1'], ['2.a1'], ['3.b1']], 1] }
    expect(agent.call('sync')).toEqual([{ room: 'todos', status: 'offline', version: 1, ops: 3, pending: 2, others: 1, me: 'a1' }])
    delete G.__qat_rooms
  })
})
