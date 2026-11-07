// SPDX-License-Identifier: MIT
/**
 * `@qatjs/bridge-angular/island` on the server (Phase 10 B1; the server build aliases the island to
 * it): the component's host, empty and busy — Angular renders it in the browser when the page
 * resumes, as a client island. (Angular's own server rendering of a component with its inputs is a
 * carry-over, D268.) Attributes it was given are on the host already, so its role and label are in
 * the server's HTML.
 */
import '@angular/compiler' // (the component's metadata, compiled JIT on the server too)
import { reflectComponentType, type Type } from '@angular/core'
import { template } from '@qatjs/core'

export function angular(Component: Type<unknown>) {
  const meta = reflectComponentType(Component)!
  const inputs = new Set(meta.inputs.map((i) => i.templateName))
  const tag = /^[a-z][\w]*-[\w-]*/.exec(meta.selector)?.[0] ?? 'qat-ng'
  return function Angular(props: Record<string, any> = {}) {
    // (the server pass's renderer: no import of @qatjs/server, whose second copy would not see the pass)
    // (`<qat-kids>`: what the browser's pass claims for the island's children stops at it, instead of
    // reaching past the empty host into the nodes after it)
    const host: any = template(`<${tag} aria-busy="true" data-qat-island="angular"><qat-kids hidden></qat-kids></${tag}>`)()
    for (const k in props) {
      const v = props[k]
      if (k != 'children' && !k.startsWith('on:') && !inputs.has(k) && v != null && v !== false) host.setAttribute(k, v === true ? '' : '' + v)
    }
    return host
  }
}
