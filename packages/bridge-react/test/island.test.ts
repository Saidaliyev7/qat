// @vitest-environment happy-dom
// island() (D122): a React component inside a Qat app as a Qat component — rendered with the
// app's React, re-rendered when a prop it reads changes, callbacks passed as they are, unmounted
// with its owner. React 18+ (createRoot) and 17 (render) both.
import { act, createElement, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { component, render, signal } from '@qatjs/core'
import { describe, expect, it } from 'vitest'
import { island } from '../src/island'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

function Counter({ label, start = 0, onChange }: { label: string; start?: number; onChange?: (n: number) => void }) {
  const [n, setN] = useState(start)
  return createElement('button', { onClick: () => (setN(n + 1), onChange?.(n + 1)) }, `${label}: ${n}`)
}

describe('island', () => {
  it('renders with React, follows a prop that changes, passes callbacks, unmounts with its owner', async () => {
    const Island = island(Counter, { createElement, createRoot })
    const label = signal('clicks')
    const seen: number[] = []
    const host = document.createElement('div')
    document.body.append(host)
    let dispose!: () => void
    await act(async () => {
      dispose = render(() => component(Island, { get label() { return label() }, onChange: (n: number) => seen.push(n) }), host)
    })
    expect(host.textContent).toBe('clicks: 0')
    await act(async () => host.querySelector('button')!.click())
    expect([host.textContent, seen]).toEqual(['clicks: 1', [1]])
    await act(async () => label.set('taps'))
    expect(host.textContent).toBe('taps: 1') // React's own state survives the re-render
    await act(async () => dispose())
    expect(host.innerHTML).toBe('')
  })

  it('React 17: render and unmountComponentAtNode', async () => {
    const calls: string[] = []
    const Island = island(Counter, {
      createElement,
      render: (node: any, el: Element) => (calls.push('render'), (el.textContent = `${node.props.label}`)),
      unmountComponentAtNode: () => (calls.push('unmount'), true),
    } as any)
    const host = document.createElement('div')
    const dispose = render(() => component(Island, { label: 'old react' }), host)
    expect(host.textContent).toBe('old react')
    dispose()
    expect(calls).toEqual(['render', 'unmount'])
  })
})
