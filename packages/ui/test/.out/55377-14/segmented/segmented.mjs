import { attr, insert, list, on, signal, template, watch } from "/Users/saidaliyev/Desktop/qat/packages/qat/src/index.ts"
import { deep } from "/Users/saidaliyev/Desktop/qat/packages/qat/src/deep.ts"
const _tpl$1 = /*#__PURE__*/ template('<div role="radiogroup" class="ui-segmented"></div>')
const _tpl$2 = /*#__PURE__*/ template('<button type="button" role="radio" class="ui-segmented-option"></button>')
// <Segmented> (qat/ui, 9b B2; design: "Link, segmented control, toggle"): 2–5 options in a
// radiogroup, 36 px, the chosen one a surface thumb with a hairline on a surface-2 track. Keys
// (WAI-APG radio group): ←/→ (and ↑/↓) move and choose, Home/End jump; one Tab stop.
//
//   <Segmented label="Target" options={[{ value: 'static', label: 'Static' }, …]} bind:value={target} />
import { step } from "/Users/saidaliyev/Desktop/qat/packages/ui/test/.out/55377-14/_core/core.mjs"



export default function Segmented(props) {
  const emit = (type, args, options) => props['on:' + type]?.apply(options, args)
  const chosen = signal(deep(props.value ?? props.options[0]?.value))
  watch(() => props.value, (v) => (chosen.set(deep(v))))
  let group
  const choose = (i) => {
    chosen.set(deep(props.options[i].value))
    emit('update:value', [chosen()])
    ;(group.children[i])?.focus()
  }
  const move = (e) => {
    const at = props.options.findIndex((o) => o.value === chosen())
    const skip = (i) => !!props.options[i].disabled
    const next = step(e.key, at, props.options.length, skip, 'x') ?? step(e.key, at, props.options.length, skip, 'y')
    if (next !== null && !props.disabled) e.preventDefault(), choose(next)
  }
  return (
    (() => {
      const _div$1 = _tpl$1();
      group = _div$1;
      attr(_div$1, 'aria-label', () => props.label);
      attr(_div$1, 'aria-disabled', () => props.disabled ? 'true' : undefined);
      on(_div$1, 'keydown', move);
      insert(_div$1, list(() => props.options, (o) => (() => {
        const _button$1 = _tpl$2();
        attr(_button$1, 'aria-checked', () => o().value === chosen() ? 'true' : 'false');
        attr(_button$1, 'tabindex', () => o().value === chosen() ? 0 : -1);
        attr(_button$1, 'disabled', () => props.disabled || o().disabled);
        on(_button$1, 'click', () => choose(props.options.findIndex((x) => x.value === o().value)));
        insert(_button$1, () => o().label);
        return _button$1;
      })(), (o) => o.value));
      return _div$1;
    })()
  )
}
