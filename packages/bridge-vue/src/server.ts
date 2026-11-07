// SPDX-License-Identifier: MIT
/**
 * `@qatjs/bridge-vue/island` on the server (Phase 10 B1; the server build aliases the bridge to it): the Vue
 * component rendered with Vue's own SSR (`renderToString`) into its `<qat-vue>` host. The render is
 * a `stream: 'critical'` load, so the server's second pass, once it has settled, writes the HTML;
 * the browser's bridge makes the same load at the same place (the loads are matched by position)
 * and renders the island again with Vue when the page resumes. Props are read once; events and
 * Qat children are the browser's (streaming is not supported inside a bridged subtree).
 */
import { createSSRApp, h } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { template } from '@qatjs/core'
import { createLoad } from '@qatjs/load'

export function vue(Component: unknown) {
  return function Vue(props: Record<string, any> = {}) {
    const values: Record<string, unknown> = {}
    for (const k in props) if (k != 'children' && !k.startsWith('on:')) values[k] = props[k]
    const html = createLoad(() => renderToString(createSSRApp({ render: () => h(Component as any, values) })), { stream: 'critical' })
    // (the server pass's renderer parses the template: the host and Vue's HTML in it, as one node —
    // no import of @qatjs/server, whose second copy in a server bundle would not see the pass)
    const d = html.data()
    // (`<qat-kids>` first: what the browser's pass claims for the island's children stops at it, never
    // at Vue's nodes or past the host)
    return template(`<qat-vue data-qat-island="vue"><qat-kids hidden></qat-kids>${typeof d == 'string' ? d : ''}</qat-vue>`)() as Node
  }
}
