// SPDX-License-Identifier: MIT
/**
 * An Angular standalone component inside a Qat app (Phase 10 B1). The compiler wraps it for you: a
 * component imported from an Angular package (its `@angular/core` peer) and used as a JSX tag
 * becomes `angular(Component)`, a Qat component that creates it with the app's Angular — one
 * zoneless application for the page, the component attached to it — in its own host element (its
 * selector's tag).
 *
 *   - a prop the component declares as an input is set as one (`setInput`: signal inputs and
 *     `@Input` alike); any other prop is an attribute of the host (class, aria-*, role);
 *   - `on:select={fn}` subscribes to its `select` output: `fn` gets the value, and the host
 *     dispatches `CustomEvent('select', { detail })`;
 *   - `bind:value={x}` is two-way: a `model()` input `value` with its `valueChange`, or, on a
 *     ControlValueAccessor (Angular Material's controls), `writeValue` and `registerOnChange`;
 *   - children are projected (`ng-content`); with several `select`ors, each child goes to the
 *     first that matches it.
 *
 * Angular's application starts once, asynchronously: the host is in the page at once and the
 * component appears in it when Angular is ready. Removed with its owner, the component is
 * destroyed.
 *
 *   import { OrdersTable } from './orders-table.component'
 *   <OrdersTable rows={orders} on:select={(o) => (open = o.id)} />
 */
// (JIT: a local component's template, and a library's partial declarations, compile on the page —
// v1; build-time linking is a carry-over, D268)
import '@angular/compiler'
import { type ApplicationRef, ChangeDetectorRef, type ComponentRef, type EnvironmentProviders, type Provider, type Type, createComponent, provideZonelessChangeDetection, reflectComponentType } from '@angular/core'
import { createApplication } from '@angular/platform-browser'
import { effect, getOwner, onCleanup, runWithOwner, template, untrack } from '@qatjs/core'

type Props = Record<string, any>

let shared: Promise<ApplicationRef> | undefined
/** the page's Angular application (zoneless); its own one when the component brings providers */
const app = (providers?: (Provider | EnvironmentProviders)[]) =>
  providers ? createApplication({ providers: [provideZonelessChangeDetection(), ...providers] }) : (shared ??= createApplication({ providers: [provideZonelessChangeDetection()] }))

/** Qat content as a list of nodes */
const nodes = (c: any): Node[] => (c == null || c === false ? [] : Array.isArray(c) ? c.flatMap(nodes) : c.nodeType == 11 ? [...c.childNodes] : [c.nodeType ? c : document.createTextNode('' + c)])

export function angular(Component: Type<unknown>, providers?: (Provider | EnvironmentProviders)[]) {
  const meta = reflectComponentType(Component)!
  const inputs = new Set(meta.inputs.map((i) => i.templateName))
  const tag = /^[a-z][\w]*-[\w-]*/.exec(meta.selector)?.[0] ?? 'qat-ng'
  const HOST = template(`<${tag} aria-busy="true" data-qat-island="angular"></${tag}>`)
  return function Angular(props: Props = {}) {
    // (from a template, as the server's: on a resumed page the server's empty host is claimed, and
    // Angular renders in it; busy until it has)
    const host = HOST() as HTMLElement
    const owner = getOwner()
    const kids = nodes(props.children && untrack(props.children))
    // each child to the first ng-content selector it matches, else to the catch-all one
    // (with no catch-all it is dropped, as Angular drops it: it went to the first slot, D367)
    const sel = meta.ngContentSelectors
    const projectableNodes = sel.map(() => [] as Node[])
    for (const n of kids) {
      const i = sel.findIndex((s) => s != '*' && (n as Element).matches?.(s))
      projectableNodes[i < 0 ? sel.indexOf('*') : i]?.push(n)
    }
    let ref: ComponentRef<any> | undefined
    let alive = true
    app(providers).then((a) => {
      if (!alive) return
      // (what the server wrote in the host — its placeholder — is Angular's to replace)
      host.textContent = ''
      const r = (ref = createComponent(Component, { environmentInjector: a.injector, hostElement: host, projectableNodes }))
      const i: any = r.instance
      const cva = typeof i.writeValue == 'function' && typeof i.registerOnChange == 'function'
      a.attachView(r.hostView)
      host.removeAttribute('aria-busy')
      const out = (name: string, v: unknown) => (host.dispatchEvent(new CustomEvent(name, { detail: v })), untrack(() => props['on:' + name]?.(v)))
      // outputs: `select` → on:select; a model's `valueChange` → bind:value's on:update:value
      for (const o of meta.outputs) i[o.propName]?.subscribe?.((v: unknown) => (out(o.templateName, v), o.templateName.endsWith('Change') && out('update:' + o.templateName.slice(0, -6), v)))
      if (cva) i.registerOnChange((v: unknown) => out('update:value', v))
      // props: inputs set as inputs, the value of a ControlValueAccessor written, the rest attributes
      const apply = () => {
        for (const k in props) {
          if (k == 'children' || k.startsWith('on:')) continue
          const v = props[k]
          if (inputs.has(k)) r.setInput(k, v)
          // (marked for check: a component that is OnPush — Angular's default now — does not see a
          // field writeValue sets, unless it marks itself, as Angular Material's controls do)
          else if (cva && k == 'value') i.writeValue(v), r.injector.get(ChangeDetectorRef).markForCheck()
          else v == null || v === false ? host.removeAttribute(k) : host.setAttribute(k, v === true ? '' : '' + v)
        }
        r.changeDetectorRef.detectChanges()
      }
      runWithOwner(owner, () => effect(apply))
    })
    onCleanup(() => {
      alive = false
      ref?.destroy()
    })
    return host
  }
}
