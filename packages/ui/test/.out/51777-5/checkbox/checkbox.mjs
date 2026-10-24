import { attr, branch, effect, insert, list, on as _on$1, prop, signal, template, toggleClass, watch } from "/Users/saidaliyev/Desktop/qat/packages/qat/src/index.ts"
import { deep } from "/Users/saidaliyev/Desktop/qat/packages/qat/src/deep.ts"
const _tpl$1 = /*#__PURE__*/ template('<label class="ui-check"><input type="checkbox" class="ui-check-input"><span class="ui-check-box" aria-hidden="true"><svg class="ui-check-mark" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 8.5l3 3 7-7"></path></svg><svg class="ui-check-bar" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 8h8"></path></svg></span><span class="ui-check-text"><span></span><!></span></label>')
const _tpl$2 = /*#__PURE__*/ template('<span class="ui-check-desc"></span>')
const _tpl$3 = /*#__PURE__*/ template('<fieldset><legend class="ui-field-label"></legend><!></fieldset>')
const _tpl$4 = /*#__PURE__*/ template('<label class="ui-check ui-radio"><input type="radio" class="ui-check-input"><span class="ui-radio-dot" aria-hidden="true"></span><span class="ui-check-text"><span class="ui-radio-label"></span><!></span></label>')
const _tpl$5 = /*#__PURE__*/ template('<span class="ui-check-desc"></span>')
// <Checkbox> and <RadioGroup> (qat/ui, 9b B2; design: "Checkbox, radio, chips, …"). Native
// inputs, drawn by the theme: an 18 px box (accent when checked, a bar when indeterminate) or a
// dot, the label beside it, an optional line of description; the card variant makes the whole
// card the control. Keys are the browser's: Space checks; in a group, the arrows move and choose.
//
//   <Checkbox label="Show archived" bind:checked={archived} />
//   <RadioGroup label="Delivery" options={[{ value: 'std', label: 'Standard, 2–3 days' }, …]} bind:value={speed} />

import { uid } from "/Users/saidaliyev/Desktop/qat/packages/ui/test/.out/51777-5/_core/core.mjs"

export function Checkbox(props) {
  const emit = (type, args, options) => props['on:' + type]?.apply(options, args)
  const on = signal(deep(!!props.checked))
  watch(() => props.checked, (v) => (on.set(!!v)))
  let input
  effect(() => (input.indeterminate = !!props.indeterminate))
  return (
    (() => {
      const _label$1 = _tpl$1();
      const _input$1 = _label$1.firstChild;
      const _span$1 = _input$1.nextSibling.nextSibling;
      const _span$2 = _span$1.firstChild;
      const _mark$1 = _span$2.nextSibling;
      toggleClass(_label$1, 'ui-disabled', () => props.disabled);
      input = _input$1;
      attr(_input$1, 'name', () => props.name);
      prop(_input$1, 'value', () => props.value);
      prop(_input$1, 'checked', on);
      attr(_input$1, 'disabled', () => props.disabled);
      _on$1(_input$1, 'change', (e) => ((e, el, v) => {
          on.set(deep(v))
          emit('update:checked', [v])
        })(e, _input$1, _input$1.checked));
      insert(_span$2, () => props.label);
      insert(_span$1, branch(() => (props.description ? 0 : -1), [() => (() => {
        const _span$3 = _tpl$2();
        insert(_span$3, () => props.description);
        return _span$3;
      })()]), _mark$1);
      return _label$1;
    })()
  )
}



export function RadioGroup(props) {
  const emit = (type, args, options) => props['on:' + type]?.apply(options, args)
  const chosen = signal(deep(props.value))
  watch(() => props.value, (v) => (chosen.set(deep(v))))
  const name = `${props.name ?? uid('radio')}` // (a template literal: a string, not a signal)
  return (
    (() => {
      const _fieldset$1 = _tpl$3();
      const _legend$1 = _fieldset$1.firstChild;
      const _mark$2 = _legend$1.nextSibling;
      prop(_fieldset$1, 'className', () => `ui-radio-group ui-radio-${props.variant ?? 'list'}`);
      attr(_fieldset$1, 'disabled', () => props.disabled);
      insert(_legend$1, () => props.label);
      insert(_fieldset$1, list(() => props.options, (o) => (() => {
        const _label$2 = _tpl$4();
        const _input$2 = _label$2.firstChild;
        const _span$4 = _input$2.nextSibling.nextSibling;
        const _span$5 = _span$4.firstChild;
        const _mark$3 = _span$5.nextSibling;
        toggleClass(_label$2, 'ui-disabled', () => o().disabled);
        attr(_input$2, 'name', name);
        prop(_input$2, 'value', () => o().value);
        prop(_input$2, 'checked', () => o().value === chosen());
        attr(_input$2, 'disabled', () => o().disabled);
        _on$1(_input$2, 'change', () => {
              chosen.set(deep(o().value))
              emit('update:value', [o().value])
            });
        insert(_span$5, () => o().label);
        insert(_span$4, branch(() => (o().description ? 0 : -1), [() => (() => {
          const _span$6 = _tpl$5();
          insert(_span$6, () => o().description);
          return _span$6;
        })()]), _mark$3);
        return _label$2;
      })(), (o) => o.value), _mark$2);
      return _fieldset$1;
    })()
  )
}
