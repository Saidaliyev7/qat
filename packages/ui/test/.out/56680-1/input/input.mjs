import { attr, branch, component, insert, on, prop, signal, template, toggleClass, watch } from "/Users/saidaliyev/Desktop/qat/packages/qat/src/index.ts"
import { deep } from "/Users/saidaliyev/Desktop/qat/packages/qat/src/deep.ts"
import { mergeProps } from "/Users/saidaliyev/Desktop/qat/packages/qat/src/props.ts"
const _tpl$1 = /*#__PURE__*/ template('<div><!><!><!></div>')
const _tpl$2 = /*#__PURE__*/ template('<label class="ui-field-label"><!><!></label>')
const _tpl$3 = /*#__PURE__*/ template('<span class="ui-required" aria-hidden="true">*</span>')
const _tpl$4 = /*#__PURE__*/ template('<span class="ui-field-error"><svg viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><circle cx="10" cy="10" r="7"></circle><path d="M7.5 7.5l5 5M12.5 7.5l-5 5"></path></svg><!></span>')
const _tpl$5 = /*#__PURE__*/ template('<span class="ui-field-help"></span>')
const _tpl$6 = /*#__PURE__*/ template('<span class="ui-control"><!><input class="ui-input"><!><!><!></span>')
const _tpl$7 = /*#__PURE__*/ template('<span class="ui-affix"></span>')
const _tpl$8 = /*#__PURE__*/ template('<span class="ui-affix ui-suffix"></span>')
const _tpl$9 = /*#__PURE__*/ template('<span class="ui-affix ui-counter"><!> / <!></span>')
const _tpl$10 = /*#__PURE__*/ template('<button type="button" class="ui-clear" aria-label="Clear"><svg viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><path d="M6 6l8 8M14 6l-8 8"></path></svg></button>')
const _tpl$11 = /*#__PURE__*/ template('<span class="ui-control ui-control-area"><textarea class="ui-input"></textarea><!></span>')
const _tpl$12 = /*#__PURE__*/ template('<span class="ui-counter ui-counter-corner"><!> / <!></span>')
const _tpl$13 = /*#__PURE__*/ template('<span class="ui-control ui-control-number"><input class="ui-input ui-mono" type="number"><!><span class="ui-stepper"><button type="button" tabindex="-1" aria-label="Increase"><svg viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M6 12l4-4 4 4"></path></svg></button><button type="button" tabindex="-1" aria-label="Decrease"><svg viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M6 8l4 4 4-4"></path></svg></button></span></span>')
const _tpl$14 = /*#__PURE__*/ template('<span class="ui-affix ui-suffix"></span>')
const _tpl$15 = /*#__PURE__*/ template('<span class="ui-control"><input class="ui-input"><button type="button" class="ui-clear" aria-label="Show password"><svg viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M2 10s3-5.5 8-5.5S18 10 18 10s-3 5.5-8 5.5S2 10 2 10z"></path><circle cx="10" cy="10" r="2.5"></circle></svg></button></span>')
const _tpl$16 = /*#__PURE__*/ template('<span aria-hidden="true"><i></i><i></i><i></i><i></i></span>')
const _tpl$17 = /*#__PURE__*/ template('<span class="ui-field-help" role="status"></span>')
const _tpl$18 = /*#__PURE__*/ template('<span><span class="ui-control ui-control-search"><svg viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><circle cx="9" cy="9" r="5.5"></circle><path d="M13 13l4 4"></path></svg><input class="ui-input" type="search"><!></span></span>')
const _tpl$19 = /*#__PURE__*/ template('<kbd class="ui-kbd"></kbd>')
// The input family (qat/ui, 9b B2; design: "Text input" and "Textarea, number, password,
// search"). Anatomy: label 15/500, the control (8 px radius, a line-strong hairline), help 13 in
// text-2, an error 13 in danger with its icon; prefix and suffix, clear, counter. Height 36 (sm 28,
// lg 44). The label is a real <label for>; help and error are the control's description; an error
// sets aria-invalid.
//
//   <TextField label="Email" type="email" required help="We only use it for the receipt." bind:value={email} />
//   <TextArea label="Note to the courier" maxLength={200} bind:value={note} />
//   <NumberField label="Weight" unit="kg" step={0.1} bind:value={kg} />
//   <PasswordField label="New password" strength={2} strengthText="Fair. Add a number or a symbol." bind:value={pw} />
//   <SearchField label="Search orders" hint="⌘K" bind:value={q} />

import { uid } from "/Users/saidaliyev/Desktop/qat/packages/ui/test/.out/56680-1/_core/core.mjs"



/** the label, the control (children), the help or the error (the other field components use it too) */
export function Field(props) {
  return (
    (() => {
      const _div$1 = _tpl$1();
      const _mark$1 = _div$1.firstChild;
      const _mark$2 = _mark$1.nextSibling;
      const _mark$3 = _mark$2.nextSibling;
      prop(_div$1, 'className', () => `ui-field ui-size-${props.size ?? 'md'}`);
      toggleClass(_div$1, 'ui-invalid', () => !!props.error);
      toggleClass(_div$1, 'ui-disabled', () => props.disabled);
      insert(_div$1, branch(() => (props.label ? 0 : -1), [() => (() => {
        const _label$1 = _tpl$2();
        const _mark$4 = _label$1.firstChild;
        const _mark$5 = _mark$4.nextSibling;
        attr(_label$1, 'for', () => props.id);
        insert(_label$1, () => props.label, _mark$4);
        insert(_label$1, branch(() => (props.required ? 0 : -1), [() => _tpl$3()]), _mark$5);
        return _label$1;
      })()]), _mark$1);
      insert(_div$1, () => props.children, _mark$2);
      insert(_div$1, branch(() => (props.error ? 0 : props.help ? 1 : -1), [() => (() => {
        const _span$2 = _tpl$4();
        const _mark$6 = _span$2.firstChild.nextSibling;
        attr(_span$2, 'id', () => props.id + '-help');
        insert(_span$2, () => props.error, _mark$6);
        return _span$2;
      })(), () => (() => {
        const _span$3 = _tpl$5();
        attr(_span$3, 'id', () => props.id + '-help');
        insert(_span$3, () => props.help);
        return _span$3;
      })()]), _mark$3);
      return _div$1;
    })()
  )
}

const described = (p, id) => (p.error || p.help ? id + '-help' : undefined)

/** one line of text: label, help or error, prefix/suffix, clear, a counter when `maxLength` is set */
export function TextField(props) {
  const emit = (type, args, options) => props['on:' + type]?.apply(options, args)
  const text = signal(deep(props.value ?? ''))
  watch(() => props.value, (v) => (text.set(deep(v ?? ''))))
  let input
  const id = `${uid('field')}` // (a template literal: the compiler then knows a string is not a signal)
  const set = (v) => {
    text.set(deep(v))
    emit('update:value', [v])
  }
  return (
    component(Field, mergeProps(props, { id: id, children: () => (() => {
  const _span$4 = _tpl$6();
  const _mark$7 = _span$4.firstChild;
  const _input$1 = _mark$7.nextSibling;
  const _mark$8 = _input$1.nextSibling;
  const _mark$9 = _mark$8.nextSibling;
  const _mark$10 = _mark$9.nextSibling;
  insert(_span$4, branch(() => (props.prefix ? 0 : -1), [() => (() => {
    const _span$5 = _tpl$7();
    insert(_span$5, () => props.prefix);
    return _span$5;
  })()]), _mark$7);
  input = _input$1;
  attr(_input$1, 'id', id);
  attr(_input$1, 'type', () => props.type ?? 'text');
  prop(_input$1, 'value', text);
  attr(_input$1, 'name', () => props.name);
  attr(_input$1, 'placeholder', () => props.placeholder);
  attr(_input$1, 'autocomplete', () => props.autocomplete);
  attr(_input$1, 'inputmode', () => props.inputmode);
  attr(_input$1, 'maxlength', () => props.maxLength);
  attr(_input$1, 'required', () => props.required);
  attr(_input$1, 'disabled', () => props.disabled);
  attr(_input$1, 'readonly', () => props.readonly);
  attr(_input$1, 'aria-invalid', () => props.error ? 'true' : undefined);
  attr(_input$1, 'aria-describedby', () => described(props, id));
  on(_input$1, 'input', (e) => ((e, el, v) => set(v))(e, _input$1, _input$1.value));
  insert(_span$4, branch(() => (props.suffix ? 0 : -1), [() => (() => {
    const _span$6 = _tpl$8();
    insert(_span$6, () => props.suffix);
    return _span$6;
  })()]), _mark$8);
  insert(_span$4, branch(() => (props.maxLength ? 0 : -1), [() => (() => {
    const _span$7 = _tpl$9();
    const _mark$11 = _span$7.firstChild;
    const _mark$12 = _mark$11.nextSibling.nextSibling;
    insert(_span$7, () => text().length, _mark$11);
    insert(_span$7, () => props.maxLength, _mark$12);
    return _span$7;
  })()]), _mark$9);
  insert(_span$4, branch(() => (props.clearable && text() && !props.disabled && !props.readonly ? 0 : -1), [() => (() => {
    const _button$1 = _tpl$10();
    on(_button$1, 'click', () => (set(''), input.focus()));
    return _button$1;
  })()]), _mark$10);
  return _span$4;
})() }))
  )
}

/** several lines: grows with its text from `rows` (3), a counter when `maxLength` is set */
export function TextArea(props) {
  const emit = (type, args, options) => props['on:' + type]?.apply(options, args)
  const text = signal(deep(props.value ?? ''))
  watch(() => props.value, (v) => (text.set(deep(v ?? ''))))
  const id = `${uid('field')}` // (a template literal: the compiler then knows a string is not a signal)
  const grow = (el) => {
    el.style.height = 'auto'
    el.style.height = el.scrollHeight + 2 + 'px'
  }
  return (
    component(Field, mergeProps(props, { id: id, children: () => (() => {
  const _span$8 = _tpl$11();
  const _textarea$1 = _span$8.firstChild;
  const _mark$13 = _textarea$1.nextSibling;
  attr(_textarea$1, 'id', id);
  attr(_textarea$1, 'rows', () => props.rows ?? 3);
  prop(_textarea$1, 'value', text);
  attr(_textarea$1, 'name', () => props.name);
  attr(_textarea$1, 'placeholder', () => props.placeholder);
  attr(_textarea$1, 'maxlength', () => props.maxLength);
  attr(_textarea$1, 'required', () => props.required);
  attr(_textarea$1, 'disabled', () => props.disabled);
  attr(_textarea$1, 'readonly', () => props.readonly);
  attr(_textarea$1, 'aria-invalid', () => props.error ? 'true' : undefined);
  attr(_textarea$1, 'aria-describedby', () => described(props, id));
  on(_textarea$1, 'input', (e) => ((e, el, v) => {
            text.set(deep(v))
            grow(el)
            emit('update:value', [v])
          })(e, _textarea$1, _textarea$1.value));
  insert(_span$8, branch(() => (props.maxLength ? 0 : -1), [() => (() => {
    const _span$9 = _tpl$12();
    const _mark$14 = _span$9.firstChild;
    const _mark$15 = _mark$14.nextSibling.nextSibling;
    insert(_span$9, () => text().length, _mark$14);
    insert(_span$9, () => props.maxLength, _mark$15);
    return _span$9;
  })()]), _mark$13);
  return _span$8;
})() }))
  )
}

/** a number with its unit and a stepper; ↑/↓ step too. `value` is a number, or null when empty */
export function NumberField(props) {
  const emit = (type, args, options) => props['on:' + type]?.apply(options, args)
  let input
  const id = `${uid('field')}` // (a template literal: the compiler then knows a string is not a signal)
  const changed = (el) => emit('update:value', [el.value === '' ? null : el.valueAsNumber])
  const by = (up) => {
    up ? input.stepUp() : input.stepDown()
    changed(input)
  }
  return (
    component(Field, mergeProps(props, { id: id, children: () => (() => {
  const _span$10 = _tpl$13();
  const _input$2 = _span$10.firstChild;
  const _mark$16 = _input$2.nextSibling;
  const _span$11 = _mark$16.nextSibling;
  const _button$2 = _span$11.firstChild;
  const _button$3 = _button$2.nextSibling;
  input = _input$2;
  attr(_input$2, 'id', id);
  prop(_input$2, 'value', () => props.value ?? '');
  attr(_input$2, 'name', () => props.name);
  attr(_input$2, 'min', () => props.min);
  attr(_input$2, 'max', () => props.max);
  attr(_input$2, 'step', () => props.step ?? 1);
  attr(_input$2, 'placeholder', () => props.placeholder);
  attr(_input$2, 'required', () => props.required);
  attr(_input$2, 'disabled', () => props.disabled);
  attr(_input$2, 'readonly', () => props.readonly);
  attr(_input$2, 'aria-invalid', () => props.error ? 'true' : undefined);
  attr(_input$2, 'aria-describedby', () => described(props, id));
  on(_input$2, 'input', (e) => ((e, el) => changed(el))(e, _input$2));
  insert(_span$10, branch(() => (props.unit ? 0 : -1), [() => (() => {
    const _span$12 = _tpl$14();
    insert(_span$12, () => props.unit);
    return _span$12;
  })()]), _mark$16);
  attr(_button$2, 'disabled', () => props.disabled || props.readonly);
  on(_button$2, 'click', () => by(true));
  attr(_button$3, 'disabled', () => props.disabled || props.readonly);
  on(_button$3, 'click', () => by(false));
  return _span$10;
})() }))
  )
}

/** a password with show and hide, and an optional strength meter (0–4) with its words */
export function PasswordField(props) {
  const emit = (type, args, options) => props['on:' + type]?.apply(options, args)
  const shown = signal(false)
  const id = `${uid('field')}` // (a template literal: the compiler then knows a string is not a signal)
  return (
    component(Field, mergeProps(props, { id: id, children: () => [(() => {
  const _span$13 = _tpl$15();
  const _input$3 = _span$13.firstChild;
  const _button$4 = _input$3.nextSibling;
  attr(_input$3, 'id', id);
  attr(_input$3, 'type', () => shown() ? 'text' : 'password');
  prop(_input$3, 'value', () => props.value ?? '');
  attr(_input$3, 'name', () => props.name);
  attr(_input$3, 'autocomplete', () => props.autocomplete ?? 'current-password');
  attr(_input$3, 'placeholder', () => props.placeholder);
  attr(_input$3, 'required', () => props.required);
  attr(_input$3, 'disabled', () => props.disabled);
  attr(_input$3, 'aria-invalid', () => props.error ? 'true' : undefined);
  attr(_input$3, 'aria-describedby', () => described(props, id));
  on(_input$3, 'input', (e) => ((e, el, v) => emit('update:value', [v]))(e, _input$3, _input$3.value));
  attr(_button$4, 'aria-pressed', () => shown() ? 'true' : 'false');
  attr(_button$4, 'disabled', () => props.disabled);
  on(_button$4, 'click', () => (shown.set(!shown())));
  return _span$13;
})(), branch(() => (props.strength !== undefined ? 0 : -1), [() => [(() => {
  const _span$14 = _tpl$16();
  prop(_span$14, 'className', () => `ui-strength ui-strength-${props.strength}`);
  return _span$14;
})(), branch(() => (props.strengthText ? 0 : -1), [() => (() => {
  const _span$15 = _tpl$17();
  insert(_span$15, () => props.strengthText);
  return _span$15;
})()])]])] }))
  )
}

/** a search box: its icon, and a shortcut hint (`hint="⌘K"`); `label` names it (there is no visible label) */
export function SearchField(props) {
  const emit = (type, args, options) => props['on:' + type]?.apply(options, args)
  return (
    (() => {
      const _span$16 = _tpl$18();
      const _span$17 = _span$16.firstChild;
      const _input$4 = _span$17.firstChild.nextSibling;
      const _mark$17 = _input$4.nextSibling;
      prop(_span$16, 'className', () => `ui-field ui-size-${props.size ?? 'md'}`);
      attr(_input$4, 'aria-label', () => props.label);
      prop(_input$4, 'value', () => props.value ?? '');
      attr(_input$4, 'placeholder', () => props.placeholder);
      attr(_input$4, 'disabled', () => props.disabled);
      on(_input$4, 'input', (e) => ((e, el, v) => emit('update:value', [v]))(e, _input$4, _input$4.value));
      insert(_span$17, branch(() => (props.hint ? 0 : -1), [() => (() => {
        const _kbd$1 = _tpl$19();
        insert(_kbd$1, () => props.hint);
        return _kbd$1;
      })()]), _mark$17);
      return _span$16;
    })()
  )
}
