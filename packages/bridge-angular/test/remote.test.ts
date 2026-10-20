// @vitest-environment happy-dom
// The Angular adapter with a stand-in for Angular's Custom Element (inputs as properties, outputs
// as CustomEvents): defined once, props in, events out (re-dispatched from the shell's element).
import { describe, expect, it } from 'vitest'
import { define, tagOf } from '../src'
import { adapter } from '../src/remote'

class FakeNgElement extends HTMLElement {
  _value = 0
  set value(v: number) {
    this._value = v
    this.textContent = `value ${v}`
  }
  get value() {
    return this._value
  }
  connectedCallback() {
    this.addEventListener('click', () => this.dispatchEvent(new CustomEvent('rate', { detail: this._value + 1 })))
  }
}

describe('bridge-angular', () => {
  it('mounts the Angular element with the props, re-dispatches its events, unmounts', async () => {
    define({ name: 'ng', exposes: { './Rating': { file: 'm.js', props: ['value'], events: ['rate'] } } }, async () => ({ default: adapter(FakeNgElement, 'ng-rating-inner') }))
    expect(tagOf('ng', './Rating')).toBe('ng-rating')
    const el = document.createElement('ng-rating') as any
    el.value = 4
    const got: unknown[] = []
    el.addEventListener('rate', (e: CustomEvent) => got.push(e.detail))
    const mounted = new Promise((r) => el.addEventListener('mount', r, { once: true }))
    document.body.append(el)
    await mounted
    const inner = el.querySelector('ng-rating-inner')
    expect(inner.textContent).toBe('value 4')
    el.value = 5
    expect(inner.textContent).toBe('value 5')
    inner.click()
    expect(got).toEqual([6])
    el.remove()
    await Promise.resolve()
    await Promise.resolve()
    expect(el.querySelector('ng-rating-inner')).toBe(null)
    expect(customElements.get('ng-rating-inner')).toBe(FakeNgElement)
  })
})
