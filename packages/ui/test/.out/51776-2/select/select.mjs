import { attr, branch, component, computed, effect, insert, list as _list$1, on, onMount, prop, signal, template, toggleClass, watch } from "/Users/saidaliyev/Desktop/qat/packages/qat/src/index.ts"
import { deep } from "/Users/saidaliyev/Desktop/qat/packages/qat/src/deep.ts"
import { outside } from "/Users/saidaliyev/Desktop/qat/packages/compiler/test/.out/qat-events.ts"
import { mergeProps } from "/Users/saidaliyev/Desktop/qat/packages/qat/src/props.ts"
const _tpl$1 = /*#__PURE__*/ template('<ul role="listbox" class="ui-menu ui-options"><!><!><!></ul>')
const _tpl$2 = /*#__PURE__*/ template('<li role="presentation" class="ui-option-note"><span class="ui-spinner" aria-hidden="true"></span>Loading</li>')
const _tpl$3 = /*#__PURE__*/ template('<li role="presentation" class="ui-option-note"></li>')
const _tpl$4 = /*#__PURE__*/ template('<li role="option" class="ui-menu-item"><span class="ui-menu-label"><!><strong class="ui-match"></strong><!></span><!></li>')
const _tpl$5 = /*#__PURE__*/ template('<svg class="ui-option-check" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 8.5l3 3 7-7"></path></svg>')
const _tpl$6 = /*#__PURE__*/ template('<li role="presentation" class="ui-menu-group"></li>')
const _tpl$7 = /*#__PURE__*/ template('<li role="separator" class="ui-menu-separator"></li>')
const _tpl$8 = /*#__PURE__*/ template('<li role="option" aria-selected="false" class="ui-menu-item ui-option-create"><svg viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><path d="M10 4v12M4 10h12"></path></svg>Create "<!>"</li>')
const _tpl$9 = /*#__PURE__*/ template('<button type="button" role="combobox" class="ui-control ui-select-trigger" aria-haspopup="listbox"><span class="ui-select-value"></span><svg class="ui-select-chevron" viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M5 8l5 5 5-5"></path></svg></button>')
const _tpl$10 = /*#__PURE__*/ template('<span class="ui-control ui-combobox"><!><input class="ui-input" role="combobox" aria-autocomplete="list" autocomplete="off"><!><svg class="ui-select-chevron" viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M5 8l5 5 5-5"></path></svg></span>')
const _tpl$11 = /*#__PURE__*/ template('<span class="ui-chip"><!><button type="button" class="ui-chip-remove"><svg viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><path d="M6 6l8 8M14 6l-8 8"></path></svg></button></span>')
const _tpl$12 = /*#__PURE__*/ template('<span class="ui-chip-more">+<!></span>')
const _tpl$13 = /*#__PURE__*/ template('<span class="ui-spinner" aria-hidden="true"></span>')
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

import { float, step, typeahead, uid } from "/Users/saidaliyev/Desktop/qat/packages/ui/test/.out/51776-2/_core/core.mjs"
import { Field } from "/Users/saidaliyev/Desktop/qat/packages/ui/test/.out/51776-2/input/input.mjs"





/** the label split around the first match of `q`: [before, match, after] */
const parts = (label, q) => {
  const at = q ? label.toLowerCase().indexOf(q.toLowerCase()) : -1
  return at < 0 ? [label, '', ''] : [label.slice(0, at), label.slice(at, at + q.length), label.slice(at + q.length)]
}

/** the listbox: groups, options (the active one, the chosen ones), and the combobox's extra rows */
function Options(props) {
  let list
  // (the rows: a group's header before its first option)
  const rows = computed(() => props.options.flatMap((o, i) => (o.group && o.group !== props.options[i - 1]?.group ? [{ group: o.group, i: -1 }, { o, i }] : [{ o, i }])))
  onMount(() => float(list, props.anchor, { gap: 4 }))
  effect(() => props.active >= 0 && list.querySelector('[data-active]')?.scrollIntoView?.({ block: 'nearest' }))
  return (
    (() => {
      const _ul$1 = _tpl$1();
      const _mark$1 = _ul$1.firstChild;
      const _mark$2 = _mark$1.nextSibling;
      const _mark$3 = _mark$2.nextSibling;
      list = _ul$1;
      attr(_ul$1, 'id', () => props.id);
      attr(_ul$1, 'aria-label', () => props.label);
      attr(_ul$1, 'aria-multiselectable', () => props.multiple ? 'true' : undefined);
      outside(_ul$1, (e) => !props.anchor.contains(e.target) && props.close());
      on(_ul$1, 'pointerdown', (e) => {
        e.preventDefault();
        (() => {})(e);
      });
      insert(_ul$1, branch(() => (props.loading ? 0 : !props.options.length && !props.create ? 1 : -1), [() => _tpl$2(), () => (() => {
        const _li$2 = _tpl$3();
        insert(_li$2, () => props.empty ?? 'No match');
        return _li$2;
      })()]), _mark$1);
      insert(_ul$1, _list$1(() => rows(), (r) => branch(() => (r.o ? 0 : 1), [() => (() => {
        const _li$3 = _tpl$4();
        const _span$1 = _li$3.firstChild;
        const _mark$4 = _span$1.firstChild;
        const _strong$1 = _mark$4.nextSibling;
        const _mark$5 = _strong$1.nextSibling;
        const _mark$6 = _span$1.nextSibling;
        attr(_li$3, 'id', () => `${props.id}-${r.i}`);
        attr(_li$3, 'aria-selected', () => props.chosen(r.o) ? 'true' : 'false');
        attr(_li$3, 'aria-disabled', () => r.o.disabled ? 'true' : undefined);
        attr(_li$3, 'data-active', () => props.active === r.i ? '' : undefined);
        on(_li$3, 'click', () => !r.o.disabled && props.pick(r.i));
        on(_li$3, 'pointermove', () => props.active !== r.i && props.hover(r.i));
        insert(_span$1, () => parts(r.o.label, props.query ?? '')[0], _mark$4);
        insert(_strong$1, () => parts(r.o.label, props.query ?? '')[1]);
        insert(_span$1, () => parts(r.o.label, props.query ?? '')[2], _mark$5);
        insert(_li$3, branch(() => (props.chosen(r.o) ? 0 : -1), [() => _tpl$5()]), _mark$6);
        return _li$3;
      })(), () => (() => {
        const _li$4 = _tpl$6();
        insert(_li$4, () => r.group);
        return _li$4;
      })()])), _mark$2);
      insert(_ul$1, branch(() => (props.create ? 0 : -1), [() => [branch(() => (props.options.length ? 0 : -1), [() => _tpl$7()]), (() => {
        const _li$6 = _tpl$8();
        const _mark$7 = _li$6.firstChild.nextSibling.nextSibling;
        attr(_li$6, 'id', () => `${props.id}-${props.options.length}`);
        attr(_li$6, 'data-active', () => props.active === props.options.length ? '' : undefined);
        on(_li$6, 'click', () => props.pick(props.options.length));
        on(_li$6, 'pointermove', () => props.hover(props.options.length));
        insert(_li$6, () => props.create, _mark$7);
        return _li$6;
      })()]]), _mark$3);
      return _ul$1;
    })()
  )
}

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
  const _button$1 = _tpl$9();
  const _span$2 = _button$1.firstChild;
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
  toggleClass(_span$2, 'ui-placeholder', () => !picked());
  insert(_span$2, () => picked()?.label ?? props.placeholder ?? '');
  return _button$1;
})(), branch(() => (open() ? 0 : -1), [() => component(Options, { id: id + '-list', get anchor() { return trigger }, get options() { return props.options }, get active() { return active() }, chosen: (o) => o.value === chosen(), pick: pick, hover: (i) => (active.set(i)), close: () => (open.set(false)) })])] }))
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
  const _span$3 = _tpl$10();
  const _mark$8 = _span$3.firstChild;
  const _input$1 = _mark$8.nextSibling;
  const _mark$9 = _input$1.nextSibling;
  control = _span$3;
  toggleClass(_span$3, 'ui-multiple', () => props.multiple);
  on(_span$3, 'click', () => input.focus());
  insert(_span$3, branch(() => (props.multiple ? 0 : -1), [() => [_list$1(() => many().slice(0, props.maxChips ?? 2), (v) => (() => {
    const _span$4 = _tpl$11();
    const _mark$10 = _span$4.firstChild;
    const _button$2 = _mark$10.nextSibling;
    insert(_span$4, () => labelOf(v()), _mark$10);
    attr(_button$2, 'aria-label', () => `Remove ${labelOf(v())}`);
    attr(_button$2, 'disabled', () => props.disabled);
    on(_button$2, 'click', (e) => {
      e.stopPropagation();
      (() => remove(v()))(e);
    });
    return _span$4;
  })(), (v) => v), branch(() => (many().length > (props.maxChips ?? 2) ? 0 : -1), [() => (() => {
    const _span$5 = _tpl$12();
    const _mark$11 = _span$5.firstChild.nextSibling;
    insert(_span$5, () => many().length - (props.maxChips ?? 2), _mark$11);
    return _span$5;
  })()])]]), _mark$8);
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
  insert(_span$3, branch(() => (props.loading ? 0 : -1), [() => _tpl$13()]), _mark$9);
  return _span$3;
})(), branch(() => (open() ? 0 : -1), [() => component(Options, { id: id + '-list', get anchor() { return control }, get options() { return shown() }, get active() { return active() }, chosen: (o) => (props.multiple ? many().includes(o.value) : o.value === chosen()), pick: pick, hover: (i) => (active.set(i)), close: () => (open.set(false)), get multiple() { return props.multiple }, get query() { return typed() }, get loading() { return props.loading }, get empty() { return props.empty }, get create() { return create() } })])] }))
  )
}
