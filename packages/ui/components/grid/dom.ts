// The grid options' small UI (Phase 11a A2): an element from its HTML — parsed once per shape, as
// compiled templates are, so it renders on a server too — its events, and its content (a value, or
// a function of signals that keeps it current). Options are plain modules, one surface for .qx and
// .tsx apps alike; menus are qat/ui's Menu, mounted with `component`.
import { attr, insert, on, template } from '@qatjs/core'

const shapes = new Map<string, () => Node>()

/** `el('<button type="button" class="x"></button>', { click }, () => label(), { 'aria-pressed': () => on() })` */
export function el(html: string, events: Record<string, (e: any) => void> = {}, content?: unknown, attrs: Record<string, unknown> = {}): HTMLElement {
  let make = shapes.get(html)
  if (!make) shapes.set(html, (make = template(html)))
  const n = make() as HTMLElement
  for (const k in events) on(n, k, events[k])
  for (const k in attrs) attr(n, k, attrs[k])
  if (content !== undefined) insert(n, content as any)
  return n
}
