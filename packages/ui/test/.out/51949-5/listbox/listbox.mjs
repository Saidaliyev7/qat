import { attr, branch, computed, effect, insert, list as _list$1, on, onMount, template } from "/Users/saidaliyev/Desktop/qat/packages/qat/src/index.ts"
import { outside } from "/Users/saidaliyev/Desktop/qat/packages/compiler/test/.out/qat-events.ts"
const _tpl$1 = /*#__PURE__*/ template('<ul role="listbox" class="ui-menu ui-options"><!><!><!></ul>')
const _tpl$2 = /*#__PURE__*/ template('<li role="presentation" class="ui-option-note"><span class="ui-spinner" aria-hidden="true"></span>Loading</li>')
const _tpl$3 = /*#__PURE__*/ template('<li role="presentation" class="ui-option-note"></li>')
const _tpl$4 = /*#__PURE__*/ template('<li role="option" class="ui-menu-item"><span class="ui-menu-label"><!><strong class="ui-match"></strong><!></span><!></li>')
const _tpl$5 = /*#__PURE__*/ template('<svg class="ui-option-check" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 8.5l3 3 7-7"></path></svg>')
const _tpl$6 = /*#__PURE__*/ template('<li role="presentation" class="ui-menu-group"></li>')
const _tpl$7 = /*#__PURE__*/ template('<li role="separator" class="ui-menu-separator"></li>')
const _tpl$8 = /*#__PURE__*/ template('<li role="option" aria-selected="false" class="ui-menu-item ui-option-create"><svg viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><path d="M10 4v12M4 10h12"></path></svg>Create "<!>"</li>')
// <Listbox> (qat/ui, 9b B2; design: "Select and combobox", "Menu and command palette"): the list
// that <Select>, <Combobox> and the command palette show — groups and their headers, options (the
// active one by aria-activedescendant, the chosen ones checked), the match in 500, and the empty,
// loading and "create" rows — floating by its anchor; a pointerdown outside it and its anchor
// closes it (on:outside). It holds no focus: the control that opens it keeps it and its keys.
import { float } from "/Users/saidaliyev/Desktop/qat/packages/ui/test/.out/51949-5/_core/core.mjs"



/** the label split around the first match of `q`: [before, match, after] */
const parts = (label, q) => {
  const at = q ? label.toLowerCase().indexOf(q.toLowerCase()) : -1
  return at < 0 ? [label, '', ''] : [label.slice(0, at), label.slice(at, at + q.length), label.slice(at + q.length)]
}

/** the listbox: groups, options (the active one, the chosen ones), and the combobox's extra rows */
export default function Listbox(props) {
  let list
  // (the rows: a group's header before its first option)
  const rows = computed(() => props.options.flatMap((o, i) => { const row = { o, i, p: parts(o.label, props.query ?? '') }; return o.group && o.group !== props.options[i - 1]?.group ? [{ group: o.group, i: -1 }, row] : [row] }))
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
        insert(_span$1, () => r.p[0], _mark$4);
        insert(_strong$1, () => r.p[1]);
        insert(_span$1, () => r.p[2], _mark$5);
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
