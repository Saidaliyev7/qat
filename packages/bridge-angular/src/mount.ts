// SPDX-License-Identifier: MIT
/**
 * The remote side of `@qatjs/bridge-angular` for a remote qat builds (Phase 10 B3): an expose exports
 * `adapter(Component)`, behind the bridge contract the shell's `define` mounts. The Angular runtime
 * is the page's one copy (the import map's, shared by every Angular remote), and so is the
 * application: one zoneless Angular app for every Angular remote on the page.
 *
 *   export default adapter(OrdersTableComponent)
 *
 * A prop the component declares as an input is set as one (`setInput`); each output is passed to
 * the shell as a CustomEvent. The component is created in an element of its selector's tag, inside
 * the shell's element, when Angular is ready.
 */
import { type ApplicationRef, type ComponentRef, type Type, createComponent, provideZonelessChangeDetection, reflectComponentType } from '@angular/core'
import { createApplication } from '@angular/platform-browser'

export interface Mounted {
  update(props: Record<string, unknown>): void
  unmount(): void
}

let app: Promise<ApplicationRef> | undefined

export function adapter(Component: Type<unknown>) {
  const meta = reflectComponentType(Component)!
  const inputs = new Set(meta.inputs.map((i) => i.templateName))
  const tag = /^[a-z][\w]*-[\w-]*/.exec(meta.selector)?.[0] ?? 'qat-ng'
  return {
    mount(host: Element, props: Record<string, unknown>, emit: (type: string, detail: unknown) => void): Mounted {
      const el = host.appendChild(document.createElement(tag))
      let ref: ComponentRef<any> | undefined
      let alive = true
      const set = (p: Record<string, unknown>) => {
        for (const k in p) inputs.has(k) && ref!.setInput(k, p[k])
        ref!.changeDetectorRef.detectChanges()
      }
      ;(app ??= createApplication({ providers: [provideZonelessChangeDetection()] })).then((a) => {
        if (!alive) return
        ref = createComponent(Component, { environmentInjector: a.injector, hostElement: el })
        for (const o of meta.outputs) ref.instance[o.propName]?.subscribe?.((v: unknown) => emit(o.templateName, v))
        a.attachView(ref.hostView)
        set(props)
      })
      return {
        update: (p) => (Object.assign(props, p), ref && set(p)),
        unmount: () => ((alive = false), ref?.destroy(), el.remove()),
      }
    },
  }
}
