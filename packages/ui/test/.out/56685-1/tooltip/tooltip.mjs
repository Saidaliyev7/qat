import { attr, effect, insert, on, onCleanup, onMount, signal, template } from "/Users/saidaliyev/Desktop/qat/packages/qat/src/index.ts"
const _tpl$1 = /*#__PURE__*/ template('<span class="ui-tooltip-anchor"><!><span role="tooltip" class="ui-tooltip" popover="manual"></span></span>')
// <Tooltip> (qat/ui, 9b B2; design: "Drawer, popover, tooltip"): inverted, 13 px, shown 400 ms
// after the pointer rests or focus arrives, gone when either leaves or on Esc (on:escape) —
// never interactive. Its text is the trigger's description (aria-describedby), there before it
// shows. Wrap one focusable element; an icon-only button still needs its own label.
//
//   <Tooltip text="Copy order number"><Button label="Copy order number" icon={<CopyIcon />} /></Tooltip>

import { float, uid } from "/Users/saidaliyev/Desktop/qat/packages/ui/test/.out/56685-1/_core/core.mjs"

export default function Tooltip(props) {
  const open = signal(false)
  let wrap
  let tip
  const id = `${uid('tooltip')}` // (a template literal: a string, not a signal)
  let timer
  const show = () => (clearTimeout(timer), (timer = setTimeout(() => (open.set(true)), props.delay ?? 400)))
  const hide = () => (clearTimeout(timer), (open.set(false)))
  onMount(() => wrap.firstElementChild?.setAttribute('aria-describedby', id))
  onCleanup(() => clearTimeout(timer))
  effect(() => {
    if (open()) return float(tip, wrap.firstElementChild ?? wrap, { side: 'above' })
  })
  return (
    (() => {
      const _span$1 = _tpl$1();
      const _mark$1 = _span$1.firstChild;
      const _span$2 = _mark$1.nextSibling;
      wrap = _span$1;
      on(_span$1, 'pointerenter', show);
      on(_span$1, 'pointerleave', hide);
      on(_span$1, 'focusin', show);
      on(_span$1, 'focusout', hide);
      on(_span$1, 'keydown', (e) => {
        if (!(e.key == "Escape" && !e.ctrlKey && !e.shiftKey && !e.altKey && !e.metaKey)) return;
        ((e) => open() && (e.stopPropagation(), hide()))(e);
      });
      insert(_span$1, () => props.children, _mark$1);
      tip = _span$2;
      attr(_span$2, 'id', id);
      attr(_span$2, 'data-open', () => open() ? '' : undefined);
      insert(_span$2, () => props.text);
      return _span$1;
    })()
  )
}
