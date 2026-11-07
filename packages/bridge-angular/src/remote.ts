// SPDX-License-Identifier: MIT
/**
 * The remote side of `@qatjs/bridge-angular`: what an Angular remote's expose exports. Angular makes
 * the Custom Element (`createCustomElement` from @angular/elements: inputs as properties, outputs
 * as `CustomEvent`s with the value as `detail`); the adapter puts it behind the bridge contract.
 *
 *   const app = await createApplication({ providers: [provideZonelessChangeDetection()] })
 *   export default adapter(createCustomElement(RatingComponent, { injector: app.injector }), 'widgets-rating-ng')
 */
export interface Mounted {
  update(props: Record<string, unknown>): void
  unmount(): void
}

/** `element`: Angular's Custom Element class; `tag`: the name it is defined under (once) */
export function adapter(element: CustomElementConstructor, tag: string) {
  return {
    mount(host: Element, props: Record<string, unknown>, emit: (type: string, detail: unknown) => void, events: string[]): Mounted {
      customElements.get(tag) || customElements.define(tag, element)
      const el: any = document.createElement(tag)
      Object.assign(el, props)
      for (const e of events) el.addEventListener(e, (ev: CustomEvent) => (ev.stopPropagation(), emit(e, ev.detail)))
      host.append(el)
      return { update: (p) => Object.assign(el, p), unmount: () => el.remove() }
    },
  }
}
