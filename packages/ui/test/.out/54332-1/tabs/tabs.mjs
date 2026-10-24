import { attr, branch, component, insert, list as _list$1, on, onMount, prop, signal, template, watch } from "/Users/saidaliyev/Desktop/qat/packages/qat/src/index.ts"
import { deep } from "/Users/saidaliyev/Desktop/qat/packages/qat/src/deep.ts"
const _tpl$1 = /*#__PURE__*/ template('<div><div role="tablist" class="ui-tablist"><!><!></div><div role="tabpanel" class="ui-tab-panel" tabindex="0"></div></div>')
const _tpl$2 = /*#__PURE__*/ template('<button type="button" role="tab" class="ui-tab"><!><!></button>')
const _tpl$3 = /*#__PURE__*/ template('<span class="ui-tab-count"></span>')
const _tpl$4 = /*#__PURE__*/ template('<span class="ui-tab-more"></span>')
const _tpl$5 = /*#__PURE__*/ template('<svg viewBox="0 0 20 20" aria-hidden="true" fill="currentColor"><circle cx="5" cy="10" r="1.25"></circle><circle cx="10" cy="10" r="1.25"></circle><circle cx="15" cy="10" r="1.25"></circle></svg>')
// <Tabs> (qat/ui, 9b B2; design: "Navigation"): underline or enclosed, an optional count, the
// chosen tab's panel below. Keys (WAI-APG tabs, automatic activation): ←/→ choose, Home/End
// jump; one Tab stop, then the panel. Tabs that do not fit go into a "More tabs" menu.
//
//   <Tabs label="Order" items={[{ id: 'details', label: 'Details' }, { id: 'history', label: 'History', count: 3 }]} bind:value={tab}>
//     {(id) => (id === 'details' ? <Details /> : <History />)}
//   </Tabs>

import { step, uid } from "/Users/saidaliyev/Desktop/qat/packages/ui/test/.out/54332-1/_core/core.mjs"
import { Menu } from "/Users/saidaliyev/Desktop/qat/packages/ui/test/.out/54332-1/menu/menu.mjs"



export default function Tabs(props) {
  const emit = (type, args, options) => props['on:' + type]?.apply(options, args)
  const current = signal(deep(props.value ?? props.items.find((t) => !t.disabled)?.id))
  watch(() => props.value, (v) => (current.set(deep(v))))
  const fit = signal(deep(props.items.length))
  let list
  const id = `${uid('tabs')}` // (a template literal: a string, not a signal)
  const tabs = () => [...list.querySelectorAll('[role=tab]')]
  const choose = (i, focus) => {
    current.set(deep(props.items[i].id))
    emit('update:value', [current()])
    if (focus) tabs()[i]?.focus()
  }
  const key = (e) => {
    const at = props.items.findIndex((t) => t.id === current())
    const next = step(e.key, at, Math.min(fit(), props.items.length), (i) => !!props.items[i].disabled, 'x')
    if (next !== null) e.preventDefault(), choose(next, true)
  }
  // (what fits: every tab shown, measured, the rest moved to the menu)
  onMount(() => {
    if (typeof ResizeObserver === 'undefined') return
    const measure = () => {
      fit.set(deep(props.items.length))
      // (the room is the tabs' container: an enclosed list is only as wide as its tabs; the
      // "More tabs" button takes 40 px only when they do not all fit)
      const room = (list.parentElement ?? list).clientWidth
      const widths = tabs().map((t) => t.offsetWidth + 4)
      let used = 0
      const n = widths.findIndex((w) => (used += w) > room - 40)
      fit.set(deep(n < 0 || widths.reduce((a, b) => a + b, 0) <= room ? props.items.length : n))
    }
    const ro = new ResizeObserver(measure)
    ro.observe(list.parentElement ?? list)
    return () => ro.disconnect()
  })
  return (
    (() => {
      const _div$1 = _tpl$1();
      const _div$2 = _div$1.firstChild;
      const _mark$1 = _div$2.firstChild;
      const _mark$2 = _mark$1.nextSibling;
      const _div$3 = _div$2.nextSibling;
      prop(_div$1, 'className', () => `ui-tabs ui-tabs-${props.variant ?? 'underline'}`);
      list = _div$2;
      attr(_div$2, 'aria-label', () => props.label);
      on(_div$2, 'keydown', key);
      insert(_div$2, _list$1(() => props.items, (t, i) => (() => {
        const _button$1 = _tpl$2();
        const _mark$3 = _button$1.firstChild;
        const _mark$4 = _mark$3.nextSibling;
        attr(_button$1, 'id', () => `${id}-${t.id}`);
        attr(_button$1, 'aria-selected', () => t.id === current() ? 'true' : 'false');
        attr(_button$1, 'aria-controls', id + '-panel');
        attr(_button$1, 'tabindex', () => t.id === current() ? 0 : -1);
        attr(_button$1, 'disabled', () => t.disabled);
        attr(_button$1, 'hidden', () => i() >= fit());
        on(_button$1, 'click', () => choose(i(), false));
        insert(_button$1, () => t.label, _mark$3);
        insert(_button$1, branch(() => (t.count !== undefined ? 0 : -1), [() => (() => {
          const _span$1 = _tpl$3();
          insert(_span$1, () => t.count);
          return _span$1;
        })()]), _mark$4);
        return _button$1;
      })()), _mark$1);
      insert(_div$2, branch(() => (fit() < props.items.length ? 0 : -1), [() => (() => {
        const _span$2 = _tpl$4();
        insert(_span$2, component(Menu, { ariaLabel: 'More tabs', plain: true, size: 'md', get label() { return _tpl$5() }, get items() { return props.items.slice(fit()).map((t, k) => ({ label: t.label, disabled: t.disabled, checked: t.id === current() ? true : undefined, onSelect: () => choose(fit() + k, false) })) } }));
        return _span$2;
      })()]), _mark$2);
      attr(_div$3, 'id', id + '-panel');
      attr(_div$3, 'aria-labelledby', () => `${id}-${current()}`);
      insert(_div$3, () => props.children?.(current() ?? ''));
      return _div$1;
    })()
  )
}
