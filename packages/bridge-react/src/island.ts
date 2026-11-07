// SPDX-License-Identifier: MIT
/**
 * A React component inside a Qat app, as a Qat component (`qatjs migrate --keep-unconverted`, D122):
 * it renders into its own element with the app's React (React 18+: `createRoot`; 17: `render`),
 * and re-renders when a prop it was given changes. Props are passed as they are (callbacks too:
 * one page, one realm); Qat children are not passed. Removed with its owner, it unmounts.
 *
 *   import { createElement } from 'react'
 *   import { createRoot } from 'react-dom/client'
 *   import { island } from '@qatjs/bridge-react/island'
 *   import { Header as ReactHeader } from './Header.react.tsx'
 *   export const Header = island(ReactHeader, { createElement, createRoot })
 */
import { effect, onCleanup } from '@qatjs/core'

interface ReactDOMLike {
  createElement(type: unknown, props: Record<string, unknown>): unknown
  /** React 18+ */
  createRoot?(el: Element): { render(node: unknown): void; unmount(): void }
  /** React 17 */
  render?(node: unknown, el: Element): void
  unmountComponentAtNode?(el: Element): void
}

export function island(Component: unknown, react: ReactDOMLike) {
  return function Island(props: Record<string, unknown> = {}) {
    const el = document.createElement('qat-island')
    el.style.display = 'contents'
    const root = react.createRoot ? react.createRoot(el) : { render: (node: unknown) => react.render!(node, el), unmount: () => react.unmountComponentAtNode!(el) }
    // reading every prop (the spread) subscribes to each: a change renders React again
    effect(() => root.render(react.createElement(Component, { ...props })))
    onCleanup(() => root.unmount())
    return el
  }
}
