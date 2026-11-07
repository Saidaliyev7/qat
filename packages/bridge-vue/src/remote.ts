// SPDX-License-Identifier: MIT
/**
 * The remote side of `@qatjs/bridge-vue` (Phase 10 B3): what a Vue remote's expose exports, behind
 * the bridge contract the shell's `define` mounts (the same as React's and Angular's). `qatjs compress`
 * writes it for each expose of a `framework: 'vue'` remote; `vue` is the page's one copy (the import
 * map's, shared by every Vue remote).
 *
 *   export default adapter(DatePicker)
 *
 * Props are reactive (`update` changes them in place); each declared event is the component's
 * emit (`select` → `onSelect`, `update:modelValue` → `onUpdate:modelValue`), passed to the shell
 * as a CustomEvent.
 */
import { createApp, h, shallowReactive } from 'vue'

export interface Mounted {
  update(props: Record<string, unknown>): void
  unmount(): void
}

export function adapter(Component: unknown) {
  return {
    mount(host: Element, props: Record<string, unknown>, emit: (type: string, detail: unknown) => void, events: string[]): Mounted {
      const state = shallowReactive({ ...props })
      const on = Object.fromEntries(events.map((e) => ['on' + e[0].toUpperCase() + e.slice(1), (v: unknown) => emit(e, v)]))
      const app = createApp({ render: () => h(Component as any, { ...state, ...on }) })
      app.mount(host)
      return { update: (p) => Object.assign(state, p), unmount: () => app.unmount() }
    },
  }
}
