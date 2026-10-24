import { attr, branch, component, computed, insert, list, on, prop, signal, template, toggleClass, watch } from "/Users/saidaliyev/Desktop/qat/packages/qat/src/index.ts"
import { deep } from "/Users/saidaliyev/Desktop/qat/packages/qat/src/deep.ts"
import { mergeProps } from "/Users/saidaliyev/Desktop/qat/packages/qat/src/props.ts"
const _tpl$1 = /*#__PURE__*/ template('<button type="button" role="combobox" class="ui-control ui-select-trigger" aria-haspopup="listbox"><span class="ui-select-value"></span><svg class="ui-select-chevron" viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M5 8l5 5 5-5"></path></svg></button>')
const _tpl$2 = /*#__PURE__*/ template('<span class="ui-control ui-combobox"><!><input class="ui-input" role="combobox" aria-autocomplete="list" autocomplete="off"><!><svg class="ui-select-chevron" viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M5 8l5 5 5-5"></path></svg></span>')
const _tpl$3 = /*#__PURE__*/ template('<span class="ui-chip"><!><button type="button" class="ui-chip-remove"><svg viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><path d="M6 6l8 8M14 6l-8 8"></path></svg></button></span>')
const _tpl$4 = /*#__PURE__*/ template('<span class="ui-chip-more">+<!></span>')
const _tpl$5 = /*#__PURE__*/ template('<span class="ui-spinner" aria-hidden="true"></span>')
// <Select> and <Combobox> (qat/ui, 9b B2; design: "Select and combobox"). The trigger reads like
// an input with a chevron; the list is the menu's. Grouped; the combobox is searchable (the match
// in 500), with empty, loading and "create" rows, and multiple choice shows chips in the trigger,
// "+3" past `maxChips`. WAI-APG combobox: focus stays on the trigger or the input and the list
// follows aria-activedescendant. Keys: ↓/↑ open and move, Home/End (select), Enter picks, Esc
// closes (on:escape — inside a dialog, the list first), typing jumps (select) or filters
// (combobox), Backspace in an empty multiple input removes the last chip. A pointerdown outside
// closes it (on:outside).
//
//   <Select label="Region" placeholder="Choose a region" options={regions} bind:value={region} />
//   <Combobox label="Courier" options={couriers} creatable bind:value={courier} on:create={add} />
//   <Combobox label="Tags" multiple options={tags} bind:values={picked} />

import { step, typeahead, uid } from "/Users/saidaliyev/Desktop/qat/packages/ui/test/.out/55376-5/_core/core.mjs"
import { Field } from "/Users/saidaliyev/Desktop/qat/packages/ui/test/.out/55376-5/input/input.mjs"
import Listbox from "/Users/saidaliyev/Desktop/qat/packages/ui/test/.out/55376-5/listbox/listbox.mjs"






/** one choice from a list; the trigger is a button (select-only combobox) */
export function Select(props) {
  const emit = (type, args, options) => props['on:' + type]?.apply(options, args)
  const chosen = signal(deep(props.value))
  watch(() => props.value, (v) => (chosen.set(deep(v))))
  const open = signal(false)
  const active = signal(-1)
  let trigger
  const id = `${uid('select')}` // (a template literal: a string, not a signal)
  const find = typeahead()
  const picked = computed(() => props.options.find((o) => o.value === chosen()))
  const skip = (i) => !!props.options[i].disabled
  const show = () => {
    const at = props.options.findIndex((o) => o.value === chosen())
    active.set(at >= 0 ? at : (step('Home', 0, props.options.length, skip) ?? -1))
    open.set(true)
  }
  const pick = (i) => {
    chosen.set(deep(props.options[i].value))
    open.set(false)
    emit('update:value', [chosen()])
  }
  const key = (e) => {
    if (!open()) return (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), show())
    if (e.key === 'Enter' || e.key === ' ') return e.preventDefault(), active() >= 0 && !skip(active()) && pick(active())
    if (e.key === 'Tab') return (open.set(false))
    const next = step(e.key, active(), props.options.length, skip) ?? find(e.key, props.options.map((o) => o.label), active())
    if (next !== null) e.preventDefault(), (active.set(next))
  }
  return (
    component(Field, mergeProps(props, { id: id, children: () => [(() => {
  const _button$1 = _tpl$1();
  const _span$1 = _button$1.firstChild;
  trigger = _button$1;
  attr(_button$1, 'id', id);
  attr(_button$1, 'aria-expanded', () => open() ? 'true' : 'false');
  attr(_button$1, 'aria-controls', id + '-list');
  attr(_button$1, 'aria-activedescendant', () => open() && active() >= 0 ? `${id}-list-${active()}` : undefined);
  attr(_button$1, 'aria-invalid', () => props.error ? 'true' : undefined);
  attr(_button$1, 'aria-describedby', () => props.error || props.help ? id + '-help' : undefined);
  attr(_button$1, 'disabled', () => props.disabled);
  on(_button$1, 'click', () => (open() ? (open.set(false)) : show()));
  on(_button$1, 'keydown', key, { capture: false });
  on(_button$1, 'keydown', (e) => {
    if (!(e.key == "Escape" && !e.ctrlKey && !e.shiftKey && !e.altKey && !e.metaKey)) return;
    ((e) => open() && (e.stopPropagation(), (open.set(false))))(e);
  }, { capture: false });
  toggleClass(_span$1, 'ui-placeholder', () => !picked());
  insert(_span$1, () => picked()?.label ?? props.placeholder ?? '');
  return _button$1;
})(), branch(() => (open() ? 0 : -1), [() => component(Listbox, { id: id + '-list', get anchor() { return trigger }, get options() { return props.options }, get active() { return active() }, chosen: (o) => o.value === chosen(), pick: pick, hover: (i) => (active.set(i)), close: () => (open.set(false)) })])] }))
  )
}

/** a searchable choice — one (`value`) or several (`multiple`, `values`, shown as chips) */
export function Combobox(props) {
  const emit = (type, args, options) => props['on:' + type]?.apply(options, args)
  const chosen = signal(deep(props.value))
  watch(() => props.value, (v) => (chosen.set(deep(v))))
  const many = signal(props.values ?? [])
  watch(() => props.values, (v) => (many.set(v ?? [])))
  const labelOf = (v) => props.options.find((o) => o.value === v)?.label ?? v ?? ''
  const query = signal(deep(props.multiple ? '' : labelOf(props.value)))
  const open = signal(false)
  const active = signal(-1)
  let input
  let control
  const id = `${uid('combobox')}` // (a template literal: a string, not a signal)
  // (a single choice shows its label in the input: all options until the text changes)
  const typed = computed(() => props.multiple || query() !== labelOf(chosen()) ? query().trim() : '')
  const shown = computed(() => typed() ? props.options.filter((o) => o.label.toLowerCase().includes(typed().toLowerCase())) : props.options)
  const create = computed(() => props.creatable && typed() && !shown().some((o) => o.label.toLowerCase() === typed().toLowerCase()) ? typed() : '')
  const rows = () => shown().length + (create() ? 1 : 0)
  const skip = (i) => !!shown()[i]?.disabled
  const pick = (i) => {
    if (i === shown().length) return emit('create', [create()]), (query.set(deep(props.multiple ? '' : create()))), (open.set(false))
    const o = shown()[i]
    if (props.multiple) {
      many.set(many().includes(o.value) ? many().filter((v) => v !== o.value) : [...many(), o.value])
      emit('update:values', [many()])
      query.set('')
      return input.focus()
    }
    chosen.set(deep(o.value))
    query.set(deep(o.label))
    open.set(false)
    emit('update:value', [o.value])
  }
  const remove = (v) => {
    many.set(many().filter((x) => x !== v))
    emit('update:values', [many()])
    input.focus()
  }
  const key = (e) => {
    if (e.key === 'Backspace' && props.multiple && !query() && many().length) return remove(many()[many().length - 1])
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      if (!open()) return (open.set(true)), (active.set(step(e.key === 'ArrowUp' ? 'End' : 'Home', 0, rows(), skip) ?? -1))
      const next = step(e.key, active(), rows(), skip)
      if (next !== null) active.set(next)
      return
    }
    if (e.key === 'Enter' && open() && active() >= 0 && active() < rows() && !skip(active())) return e.preventDefault(), pick(active())
    if (e.key === 'Tab') open.set(false)
  }
  return (
    component(Field, mergeProps(props, { id: id, children: () => [(() => {
  const _span$2 = _tpl$2();
  const _mark$1 = _span$2.firstChild;
  const _input$1 = _mark$1.nextSibling;
  const _mark$2 = _input$1.nextSibling;
  control = _span$2;
  toggleClass(_span$2, 'ui-multiple', () => props.multiple);
  on(_span$2, 'click', () => input.focus());
  insert(_span$2, branch(() => (props.multiple ? 0 : -1), [() => [list(() => many().slice(0, props.maxChips ?? 2), (v) => (() => {
    const _span$3 = _tpl$3();
    const _mark$3 = _span$3.firstChild;
    const _button$2 = _mark$3.nextSibling;
    insert(_span$3, () => labelOf(v()), _mark$3);
    attr(_button$2, 'aria-label', () => `Remove ${labelOf(v())}`);
    attr(_button$2, 'disabled', () => props.disabled);
    on(_button$2, 'click', (e) => {
      e.stopPropagation();
      (() => remove(v()))(e);
    });
    return _span$3;
  })(), (v) => v), branch(() => (many().length > (props.maxChips ?? 2) ? 0 : -1), [() => (() => {
    const _span$4 = _tpl$4();
    const _mark$4 = _span$4.firstChild.nextSibling;
    insert(_span$4, () => many().length - (props.maxChips ?? 2), _mark$4);
    return _span$4;
  })()])]]), _mark$1);
  input = _input$1;
  attr(_input$1, 'id', id);
  attr(_input$1, 'aria-expanded', () => open() ? 'true' : 'false');
  attr(_input$1, 'aria-controls', id + '-list');
  attr(_input$1, 'aria-activedescendant', () => open() && active() >= 0 ? `${id}-list-${active()}` : undefined);
  attr(_input$1, 'aria-invalid', () => props.error ? 'true' : undefined);
  attr(_input$1, 'aria-describedby', () => props.error || props.help ? id + '-help' : undefined);
  prop(_input$1, 'value', query);
  attr(_input$1, 'placeholder', () => props.multiple && many().length ? '' : props.placeholder);
  attr(_input$1, 'required', () => props.required);
  attr(_input$1, 'disabled', () => props.disabled);
  on(_input$1, 'input', (e) => ((e, el, v) => {
            query.set(deep(v))
            open.set(true)
            active.set(step('Home', 0, rows(), skip) ?? -1)
          })(e, _input$1, _input$1.value));
  on(_input$1, 'keydown', key, { capture: false });
  on(_input$1, 'keydown', (e) => {
    if (!(e.key == "Escape" && !e.ctrlKey && !e.shiftKey && !e.altKey && !e.metaKey)) return;
    ((e) => open() && (e.stopPropagation(), (open.set(false))))(e);
  }, { capture: false });
  insert(_span$2, branch(() => (props.loading ? 0 : -1), [() => _tpl$5()]), _mark$2);
  return _span$2;
})(), branch(() => (open() ? 0 : -1), [() => component(Listbox, { id: id + '-list', get anchor() { return control }, get options() { return shown() }, get active() { return active() }, chosen: (o) => (props.multiple ? many().includes(o.value) : o.value === chosen()), pick: pick, hover: (i) => (active.set(i)), close: () => (open.set(false)), get multiple() { return props.multiple }, get query() { return typed() }, get loading() { return props.loading }, get empty() { return props.empty }, get create() { return create() } })])] }))
  )
}
