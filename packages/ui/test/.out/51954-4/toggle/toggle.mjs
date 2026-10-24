import { attr, insert, on as _on$1, signal, template, toggleClass, watch } from "/Users/saidaliyev/Desktop/qat/packages/qat/src/index.ts"
import { deep } from "/Users/saidaliyev/Desktop/qat/packages/qat/src/deep.ts"
const _tpl$1 = /*#__PURE__*/ template('<label class="ui-toggle"><span class="ui-toggle-label"></span><button type="button" role="switch" class="ui-toggle-track"><span class="ui-toggle-thumb"></span></button></label>')
// <Toggle> (qat/ui, 9b B2; design: "Link, segmented control, toggle"): a switch, 36×20 track with
// a 16 px thumb, accent when on — never without a label. The label is the whole row: clicking it
// switches. Keys: Space and Enter (it is a <button role="switch">).
//
//   <Toggle label="Email me on failures" bind:checked={emails} />

import { uid } from "/Users/saidaliyev/Desktop/qat/packages/ui/test/.out/51954-4/_core/core.mjs"

export default function Toggle(props) {
  const emit = (type, args, options) => props['on:' + type]?.apply(options, args)
  const on = signal(deep(!!props.checked))
  watch(() => props.checked, (v) => (on.set(!!v)))
  const id = `${uid('toggle')}` // (a template literal: the compiler then knows a string is not a signal)
  return (
    (() => {
      const _label$1 = _tpl$1();
      const _span$1 = _label$1.firstChild;
      const _button$1 = _span$1.nextSibling;
      toggleClass(_label$1, 'ui-disabled', () => props.disabled);
      attr(_span$1, 'id', id);
      insert(_span$1, () => props.label);
      attr(_button$1, 'aria-labelledby', id);
      attr(_button$1, 'aria-checked', () => on() ? 'true' : 'false');
      attr(_button$1, 'disabled', () => props.disabled);
      _on$1(_button$1, 'click', () => {
        on.set(!on())
        emit('update:checked', [on()])
      });
      return _label$1;
    })()
  )
}
