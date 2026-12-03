// @vitest-environment happy-dom
// @qatjs/bridge-angular/island (Phase 10 B1): an Angular standalone component inside a Qat tree —
// zoneless, compiled JIT here — signal inputs in and updated, other props as host attributes (a11y
// included), outputs as the Qat handler and as a CustomEvent, children projected by ng-content
// selector, bind:value as a model() and as a ControlValueAccessor, destroyed with its owner.
import '@angular/compiler'
import { Component, DestroyRef, Input, Output, inject, input, model, output } from '@angular/core'
import { component, render, signal } from '@qatjs/core'
import { afterEach, describe, expect, it } from 'vitest'
import { angular } from '../src/island'

afterEach(() => (document.body.innerHTML = ''))
const mount = (fn: () => Node) => {
  const el = document.createElement('div')
  document.body.append(el)
  return { el, dispose: render(fn, el) }
}
/** Angular is ready: its application started, the component created and rendered */
const ready = async (el: Element, sel: string) => {
  for (let i = 0; i < 100 && !el.querySelector(sel); i++) await new Promise((r) => setTimeout(r, 5))
}

/** what the toolchain's JIT transform (Angular's own, angularJitApplicationTransform) adds to a
 * class for its signal inputs, models and outputs, which JIT cannot see in field initializers */
const jit = (C: any, o: { inputs?: string[]; models?: string[]; outputs?: string[] }) => {
  for (const k of [...(o.inputs ?? []), ...(o.models ?? [])]) Input({ isSignal: true, alias: k, required: false } as any)(C.prototype, k)
  for (const k of o.models ?? []) Output(k + 'Change')(C.prototype, k)
  for (const k of o.outputs ?? []) Output(k)(C.prototype, k)
  return C
}

let destroyed = 0
const Card = Component({
  selector: 'app-card',
  template: `<h2 class="t">{{ title() }}</h2><button class="go" (click)="picked.emit(title())">go</button><button class="inc" (click)="count.set(count() + 1)">{{ count() }}</button><div class="body"><ng-content /></div><aside><ng-content select="[slot=side]" /></aside>`,
})(
  jit(class Card {
    title = input('')
    picked = output<string>()
    count = model(0)
    constructor() {
      inject(DestroyRef).onDestroy(() => destroyed++)
    }
  }, { inputs: ['title'], models: ['count'], outputs: ['picked'] }),
)
const Text = Component({ selector: 'app-text', template: `<input class="field" [value]="v" (input)="change($any($event.target).value)" />` })(
  class Text {
    v = ''
    fn: (v: unknown) => void = () => {}
    writeValue(v: string) {
      this.v = v ?? ''
    }
    registerOnChange(fn: (v: unknown) => void) {
      this.fn = fn
    }
    registerOnTouched() {}
    change(v: string) {
      this.fn(v)
    }
  },
)
const Pick = Component({ selector: 'app-pick', template: `<div class="slot"><ng-content select="[selected]" /></div>` })(class Pick {})
const BCard = angular(Card as any)
const BPick = angular(Pick as any)
const BText = angular(Text as any)

describe('@qatjs/bridge-angular/island', () => {
  it('inputs in and updated; other props are host attributes; the host is the selector’s tag', async () => {
    const title = signal('Orders')
    const { el } = mount(() => component(BCard, { get title() { return title() }, class: 'wide', 'aria-label': 'Orders card', role: 'region' }))
    await ready(el, '.t')
    const host = el.querySelector('app-card')!
    expect(host.querySelector('.t')!.textContent).toBe('Orders')
    expect([host.getAttribute('class'), host.getAttribute('aria-label'), host.getAttribute('role')]).toEqual(['wide', 'Orders card', 'region'])
    title.set('Refunds')
    expect(host.querySelector('.t')!.textContent).toBe('Refunds')
  })
  it('outputs: the Qat handler and a CustomEvent on the host, with the value', async () => {
    const got: unknown[] = []
    const { el } = mount(() => component(BCard, { title: 'X', 'on:picked': (v: unknown) => got.push(v) }))
    await ready(el, '.go')
    el.querySelector('app-card')!.addEventListener('picked', (e) => got.push((e as CustomEvent).detail))
    ;(el.querySelector('.go') as HTMLElement).click()
    expect(got).toEqual(['X', 'X'])
  })
  it('bind:value on a model(): Angular shows the value; its change writes the Qat signal', async () => {
    const n = signal(5)
    const { el } = mount(() => component(BCard, { get count() { return n() }, 'on:update:count': (v: number) => n.set(v) }))
    await ready(el, '.inc')
    expect(el.querySelector('.inc')!.textContent).toBe('5')
    ;(el.querySelector('.inc') as HTMLElement).click()
    expect(n()).toBe(6)
    n.set(9)
    expect(el.querySelector('.inc')!.textContent).toBe('9')
  })
  it('bind:value on a ControlValueAccessor: writeValue in, registerOnChange out', async () => {
    const text = signal('a')
    const { el } = mount(() => component(BText, { get value() { return text() }, 'on:update:value': (v: string) => text.set(v) }))
    await ready(el, '.field')
    const input = el.querySelector('.field') as HTMLInputElement
    expect(input.value).toBe('a')
    input.value = 'abc'
    input.dispatchEvent(new Event('input'))
    expect(text()).toBe('abc')
    text.set('z')
    expect((el.querySelector('.field') as HTMLInputElement).value).toBe('z')
  })
  it('children projected: the default ng-content, and slot="side" to its select', async () => {
    const { el } = mount(() =>
      component(BCard, {
        children: () => {
          const p = document.createElement('p')
          p.className = 'mine'
          const s = document.createElement('b')
          s.setAttribute('slot', 'side')
          return [p, s]
        },
      }),
    )
    await ready(el, '.body')
    expect(el.querySelector('.body .mine')).not.toBeNull()
    expect(el.querySelector('aside b')).not.toBeNull()
  })
  it('no catch-all ng-content: a child that matches no select is dropped, as Angular drops it (D367)', async () => {
    const { el } = mount(() =>
      component(BPick, {
        children: () => {
          const a = document.createElement('b')
          a.setAttribute('selected', '')
          return [a, document.createElement('i')]
        },
      }),
    )
    await ready(el, '.slot')
    expect([el.querySelector('.slot')!.innerHTML, el.querySelector('i')]).toEqual(['<b selected=""></b>', null])
  })
  it('removed with its owner, the component is destroyed', async () => {
    const before = destroyed
    const { el, dispose } = mount(() => component(BCard, {}))
    await ready(el, '.t')
    dispose()
    expect(destroyed).toBe(before + 1)
  })
})
