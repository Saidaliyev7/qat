// SPDX-License-Identifier: MIT
/**
 * The remote side of `@qatjs/bridge-react`: what an exposed module of a `framework: 'react'` remote
 * exports. `qatjs federate` generates it for each expose; written by hand it is:
 *
 *   import { createElement } from 'react'
 *   import { createRoot } from 'react-dom/client'
 *   import { adapter } from '@qatjs/bridge-react/remote'
 *   import Rating from './Rating.jsx'
 *   export default adapter(Rating, { createElement, createRoot })
 *
 * The React copy is the remote's: nothing of it is shared with the shell.
 */
export interface Mounted {
  update(props: Record<string, unknown>): void
  unmount(): void
}
export interface RemoteModule {
  /** render into `el`; each event is passed as an `on<Event>` callback prop that calls `emit` */
  mount(el: Element, props: Record<string, unknown>, emit: (type: string, detail: unknown) => void, events: string[]): Mounted
}
interface ReactLike {
  createElement(type: unknown, props: Record<string, unknown>): unknown
  createRoot(el: Element): { render(node: unknown): void; unmount(): void }
}

const handler = (e: string) => 'on' + e[0].toUpperCase() + e.slice(1)

/** a React component as a bridge module (`rate` → the `onRate` prop) */
export function adapter(Component: unknown, react: ReactLike): RemoteModule {
  return {
    mount(el, props, emit, events) {
      const root = react.createRoot(el)
      const on = Object.fromEntries(events.map((e) => [handler(e), (detail: unknown) => emit(e, detail)]))
      const render = (p: Record<string, unknown>) => root.render(react.createElement(Component, { ...p, ...on }))
      render(props)
      return { update: render, unmount: () => root.unmount() }
    },
  }
}
