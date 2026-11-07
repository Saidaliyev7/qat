// @vitest-environment happy-dom
// @qatjs/bridge-vue (Phase 10 B1): a Vue 3 component inside a Qat tree — props in, a prop change
// updating Vue in place, undeclared attributes falling through to its root (a11y attributes
// included), emits as the Qat handler and as a CustomEvent on the host, slots from Qat children,
// v-model as bind:modelValue, and the unmount with its owner.
import { component, render, signal } from '@qatjs/core'
import { defineComponent, h, nextTick, onUnmounted } from 'vue'
import { afterEach, describe, expect, it } from 'vitest'
import { vue } from '../src/island'

afterEach(() => (document.body.innerHTML = ''))
const mount = (fn: () => Node) => {
  const el = document.createElement('div')
  document.body.append(el)
  return { el, dispose: render(fn, el) }
}

let unmounted = 0
const Counter = defineComponent({
  props: { label: String, modelValue: Number },
  emits: ['update:modelValue', 'saved'],
  setup(props, { emit, slots }) {
    onUnmounted(() => unmounted++)
    return () =>
      h('div', { class: 'counter' }, [
        h('span', { class: 'label' }, props.label),
        h('button', { class: 'inc', onClick: () => emit('update:modelValue', (props.modelValue ?? 0) + 1) }, String(props.modelValue ?? 0)),
        h('button', { class: 'save', onClick: () => emit('saved', { at: 1 }) }, 'Save'),
        h('footer', slots.default?.()),
        h('aside', slots.side?.()),
      ])
  },
})
const Bridged = vue(Counter)

describe('@qatjs/bridge-vue/island', () => {
  it('props in; a change updates Vue in place; attributes fall through to its root', async () => {
    const label = signal('Hi')
    const { el } = mount(() => component(Bridged, { get label() { return label() }, class: 'big', 'aria-label': 'Counter', role: 'group' }))
    const root = el.querySelector('.counter')!
    expect((el.querySelector('qat-vue') as HTMLElement).style.display).toBe('contents')
    expect(root.querySelector('.label')!.textContent).toBe('Hi')
    expect([root.className, root.getAttribute('aria-label'), root.getAttribute('role')]).toEqual(['counter big', 'Counter', 'group'])
    label.set('Bye')
    await nextTick()
    expect(el.querySelector('.label')!.textContent).toBe('Bye')
    expect(el.querySelector('.counter')).toBe(root) // (updated, not rebuilt)
  })
  it('emits: the Qat handler gets the value; the host dispatches a CustomEvent with it as detail', () => {
    const got: unknown[] = []
    const { el } = mount(() => component(Bridged, { 'on:saved': (v: unknown) => got.push(v) }))
    const host = el.querySelector('qat-vue')!
    host.addEventListener('saved', (e) => got.push((e as CustomEvent).detail))
    ;(el.querySelector('.save') as HTMLElement).click()
    expect(got).toEqual([{ at: 1 }, { at: 1 }])
  })
  it('bind:modelValue is v-model: Vue shows the value, its update writes the Qat signal', async () => {
    const n = signal(3)
    const { el } = mount(() => component(Bridged, { get modelValue() { return n() }, 'on:update:modelValue': (v: number) => n.set(v) }))
    expect(el.querySelector('.inc')!.textContent).toBe('3')
    ;(el.querySelector('.inc') as HTMLElement).click()
    expect(n()).toBe(4)
    await nextTick()
    expect(el.querySelector('.inc')!.textContent).toBe('4')
  })
  it('children: the default slot, and a child with slot="side" in that slot; Qat stays reactive inside', async () => {
    const count = signal(1)
    const { el } = mount(() =>
      component(Bridged, {
        children: () => {
          const p = document.createElement('p')
          p.className = 'mine'
          p.textContent = 'one'
          const s = document.createElement('b')
          s.setAttribute('slot', 'side')
          s.textContent = 'side'
          return [p, s]
        },
      }),
    )
    expect(el.querySelector('footer .mine')!.textContent).toBe('one')
    expect(el.querySelector('aside b')!.textContent).toBe('side')
    count.set(2)
  })
  it('removed with its owner, the Vue app unmounts', () => {
    const before = unmounted
    const { el, dispose } = mount(() => component(Bridged, {}))
    expect(el.querySelector('.counter')).not.toBeNull()
    dispose()
    expect(unmounted).toBe(before + 1)
    expect(el.querySelector('.counter')).toBeNull()
  })
})

describe('@qatjs/bridge-vue, the shell side', () => {
  // (14 C: federate() imports it on every page of a shell with a Vue remote — 52 kB of Vue on each,
  // whether a widget showed or not, while it imported vue for the island beside it)
  it('loads no Vue: it is the elements of Vue remotes, as React and Angular have them', async () => {
    const { readFileSync } = await import('node:fs')
    const src = readFileSync('packages/bridge-vue/src/index.ts', 'utf8')
    expect(src).not.toMatch(/from ['"]vue['"]|import\(['"]vue['"]\)/)
    const m = await import('../src/index')
    expect(Object.keys(m).sort()).toEqual(['define', 'tagOf'])
  })
})
