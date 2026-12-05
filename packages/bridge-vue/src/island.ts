// SPDX-License-Identifier: MIT
/**
 * `@qatjs/bridge-vue/island`: a Vue 3 component inside a Qat app (Phase 10 B1). The compiler wraps it for
 * you: a component imported from a Vue package (its `vue` peer) and used as a JSX tag becomes
 * `vue(Component)` from here, a Qat component that renders it with the app's Vue into
 * `<qat-vue style="display:contents">`. (Its own entry, apart from the shell side, since 14 C: a
 * federation shell imports `@qatjs/bridge-vue` on every page for its Vue remotes, and that must not
 * load Vue.)
 *
 *   - props (any value) pass as Vue props; what Vue does not declare falls through as attributes
 *     (class, aria-*, role) onto its root, as in Vue;
 *   - `on:closed={fn}` is Vue's `onClosed`: `fn` gets the emitted value, and the host element
 *     dispatches `CustomEvent('closed', { detail })`;
 *   - `bind:modelValue={x}` is `v-model`;
 *   - children are the default slot; a child with `slot="name"` goes to that slot.
 *
 * A change of a prop updates Vue's props in place (Vue re-renders what reads it). Removed with its
 * owner, the app unmounts. On a server-rendered page, the server writes Vue's own SSR of it
 * (`@qatjs/bridge-vue/server`) and the island renders again when the page resumes.
 *
 *   import DatePicker from '@vuepic/vue-datepicker'
 *   <DatePicker bind:modelValue={day} on:closed={() => saved = true} />
 */
import { createApp, defineComponent, h, onMounted, ref, shallowReactive } from 'vue'
import { effect, onCleanup, template, untrack } from '@qatjs/core'
import { createLoad } from '@qatjs/load'

type Props = Record<string, any>

/** Qat's event prop → Vue's: `on:closed` → `onClosed`, `on:update:modelValue` → `onUpdate:modelValue` */
const key = (k: string) => (k[2] == ':' && k[0] == 'o' ? 'on' + k[3].toUpperCase() + k.slice(4) : k)

/** Qat content as a list of nodes (a node, a fragment, an array, text) */
const nodes = (c: any): Node[] => (c == null || c === false ? [] : Array.isArray(c) ? c.flatMap(nodes) : c.nodeType == 11 ? [...c.childNodes] : [c.nodeType ? c : document.createTextNode('' + c)])

/** Vue's side of a slot: an element the Qat nodes are moved into once it is mounted */
const Put = defineComponent({
  props: ['n'],
  setup(p: { n: Node[] }) {
    const el = ref<Element>()
    onMounted(() => el.value!.append(...p.n))
    return () => h('qat-slot', { ref: el, style: 'display:contents' })
  },
})

// (no style attribute in it: the server writes none — styles come back through the CSSOM, D132 —
// and a claimed template must match the server's static attributes)
const HOST = template('<qat-vue data-qat-island="vue"></qat-vue>')

export function vue(Component: unknown) {
  return function Vue(props: Props = {}) {
    // (a page the server rendered: the server's render of it was a load — Vue's renderToString,
    // @qatjs/bridge-vue/server — and a resumed page's loads are matched to the server's by their
    // position. This one stands at that position and takes the server's value, so the loads after
    // it keep theirs; its own source is empty on purpose: nothing is fetched, and the island
    // renders again with Vue. Without it every later load of the page would take its neighbour's value.)
    if (document.getElementById('qat-state')) createLoad(() => '', { stream: 'critical' })
    // (from a template, as the server's: on a resumed page the server's host is claimed — its
    // place among the nodes kept — and Vue renders the island in it again)
    const host = HOST() as HTMLElement
    host.style.display = 'contents'
    const state = shallowReactive<Props>({})
    // every prop read in one effect: a change in any is a change of Vue's props
    const apply = () => {
      for (const k in props)
        if (k != 'children') {
          const v = props[k]
          state[key(k)] = k[2] == ':' && k[0] == 'o' ? (d: unknown, ...a: unknown[]) => (host.dispatchEvent(new CustomEvent(k.slice(3), { detail: d })), v(d, ...a)) : v
        }
    }
    untrack(apply)
    effect(apply)
    const slots: Record<string, () => unknown> = {}
    for (const n of nodes(props.children && untrack(props.children))) {
      const name = (n as Element).getAttribute?.('slot') || 'default'
      const prev = slots[name]
      const list: Node[] = prev ? (prev as any).n : []
      list.push(n)
      slots[name] = Object.assign(() => h(Put, { n: list }), { n: list })
    }
    const app = createApp({ render: () => h(Component as any, state, slots) })
    app.mount(host)
    onCleanup(() => app.unmount())
    return host
  }
}
