// @vitest-environment happy-dom
// A React component behind the bridge: props ↔ properties and attributes, events ↔ CustomEvent,
// unmounted with the element; the React copy comes from the remote's module, not the shell.
import { createElement, useState, version } from 'react'
import { createRoot } from 'react-dom/client'
import { act } from 'react'
import { describe, expect, it } from 'vitest'
import { define, tagOf } from '../src'
import { adapter } from '../src/remote'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

function Rating({ value = 0, label = 'rate', onRate }: { value?: number; label?: string; onRate?: (n: number) => void }) {
  const [hover, setHover] = useState(false)
  return createElement('button', { 'data-hover': hover, onMouseEnter: () => setHover(true), onClick: () => onRate?.(value + 1) }, `${label}: ${value} (react ${version})`)
}
const loaded: string[] = []
define({ name: 'widgets', exposes: { './Rating': { file: 'r.js', props: ['value', 'label'], events: ['rate'] } } }, async (spec) => (loaded.push(spec), { default: adapter(Rating, { createElement, createRoot }) }))
const mounted = (el: Element) => new Promise((r) => el.addEventListener('mount', r, { once: true }))

describe('bridge-react', () => {
  it('names the element after the remote and the expose', () => {
    expect(tagOf('widgets', './Rating')).toBe('widgets-rating')
    expect(tagOf('crm', './forms/SignUp')).toBe('crm-forms-sign-up')
  })

  it('renders the component with properties (any value) and attributes (strings), and updates in place', async () => {
    const el = document.createElement('widgets-rating') as any
    el.value = 3
    el.setAttribute('label', 'stars')
    const m = mounted(el)
    await act(async () => (document.body.append(el), await m))
    expect(loaded).toEqual(['widgets/Rating'])
    expect(el.textContent).toBe(`stars: 3 (react ${version})`)
    await act(async () => (el.value = 4))
    expect(el.textContent).toBe(`stars: 4 (react ${version})`)
    const button = el.querySelector('button')
    await act(async () => el.setAttribute('label', 'votes'))
    expect(el.querySelector('button')).toBe(button) // React reconciled; same DOM
    expect(el.textContent).toContain('votes: 4')
    await act(async () => el.remove()) // (the unmount is a React update too)
  })

  it('declared events are CustomEvents on the element (detail = the callback’s argument)', async () => {
    const el = document.createElement('widgets-rating') as any
    el.value = 1
    const got: unknown[] = []
    el.addEventListener('rate', (e: CustomEvent) => got.push(e.detail))
    const m = mounted(el)
    await act(async () => (document.body.append(el), await m))
    await act(async () => el.querySelector('button').click())
    expect(got).toEqual([2])
    await act(async () => el.remove())
  })

  it('removing the element unmounts the React root; a move keeps it', async () => {
    const el = document.createElement('widgets-rating') as any
    const m = mounted(el)
    await act(async () => (document.body.append(el), await m))
    const other = document.createElement('div')
    document.body.append(other)
    await act(async () => other.append(el)) // a move: disconnect + connect
    await act(async () => await Promise.resolve())
    expect(el.textContent).toContain('rate: 0')
    await act(async () => el.remove())
    await act(async () => await Promise.resolve())
    expect(el.textContent).toBe('')
  })
})
