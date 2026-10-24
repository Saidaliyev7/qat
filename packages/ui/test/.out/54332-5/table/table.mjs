import { attr, branch, computed, effect, insert, list, on, prop, signal, style, template, toggleClass, watch } from "/Users/saidaliyev/Desktop/qat/packages/qat/src/index.ts"
const _tpl$1 = /*#__PURE__*/ template('<div><table class="ui-table"><caption class="ui-sr-only"></caption><thead><tr><!><!><!></tr></thead><tbody></tbody></table><!></div>')
const _tpl$2 = /*#__PURE__*/ template('<th scope="col" class="ui-col-check"><input type="checkbox" class="ui-table-check" aria-label="Select all rows"></th>')
const _tpl$3 = /*#__PURE__*/ template('<th scope="col"></th>')
const _tpl$4 = /*#__PURE__*/ template('<button type="button" class="ui-sort"><!><svg viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M6 12l4-4 4 4"></path></svg></button>')
const _tpl$5 = /*#__PURE__*/ template('<th scope="col" class="ui-col-actions"><span class="ui-sr-only"></span></th>')
const _tpl$6 = /*#__PURE__*/ template('<tr class="ui-skeleton-row"><td><span class="ui-skeleton"></span></td></tr>')
const _tpl$7 = /*#__PURE__*/ template('<tr><td class="ui-table-state"></td></tr>')
const _tpl$8 = /*#__PURE__*/ template('<tr><td class="ui-table-state"></td></tr>')
const _tpl$9 = /*#__PURE__*/ template('<tr><!><!><!></tr>')
const _tpl$10 = /*#__PURE__*/ template('<td class="ui-col-check"><input type="checkbox" class="ui-table-check"></td>')
const _tpl$11 = /*#__PURE__*/ template('<td></td>')
const _tpl$12 = /*#__PURE__*/ template('<td class="ui-row-actions"></td>')
const _tpl$13 = /*#__PURE__*/ template('<p class="ui-table-foot" role="status"><!> selected</p>')
// <Table> (qat/ui, 9b B2; design: "Table"): the table core. Header 13/500 in text-2, rows 44 px
// (compact 36), hairlines between rows only, numbers right-aligned in mono; hover surface-2,
// selected accent-soft. Row actions show on hover and focus, always on touch. A click on a row
// selects it (with `selectable`: a checkbox per row and a header checkbox, all / some / none); a
// sortable header is a button (aria-sort). Loading shows skeleton rows; empty and error states
// fill the body; on a phone each row is a card.
//
//   <Table label="Orders" columns={[{ key: 'id', label: 'Order', mono: true }, { key: 'total', label: 'Total', align: 'end', mono: true, sortable: true }]}
//          rows={orders} rowKey={(o) => o.id} selectable bind:selected={picked} actions={(o) => <Button label="Edit" … />} />





const compare = (a, b) => (typeof a === 'number' && typeof b === 'number' ? a - b : String(a ?? '').localeCompare(String(b ?? '')))

export default function Table(props) {
  const emit = (type, args, options) => props['on:' + type]?.apply(options, args)
  const picked = signal(props.selected ?? [])
  watch(() => props.selected, (v) => (picked.set(v ?? [])))
  const order = signal(props.sort ?? null)
  watch(() => props.sort, (v) => (order.set(v ?? null)))
  const shown = computed(() => !order() || props.manualSort ? props.rows : [...props.rows].sort((a, b) => compare(a[order().key], b[order().key]) * (order().dir === 'asc' ? 1 : -1)))
  const all = computed(() => shown().length > 0 && shown().every((r) => picked().includes(props.rowKey(r))))
  const some = computed(() => !all() && shown().some((r) => picked().includes(props.rowKey(r))))
  let head
  effect(() => head && (head.indeterminate = some()))
  const span = () => props.columns.length + (props.selectable ? 1 : 0) + (props.actions ? 1 : 0)
  const pick = (next) => {
    picked.set(next)
    emit('update:selected', [next])
  }
  const toggle = (k) => pick(picked().includes(k) ? picked().filter((x) => x !== k) : [...picked(), k])
  const sortBy = (key) => {
    order.set(order()?.key === key && order().dir === 'asc' ? { key, dir: 'desc' } : { key, dir: 'asc' })
    emit('update:sort', [order()])
  }
  return (
    (() => {
      const _div$1 = _tpl$1();
      const _table$1 = _div$1.firstChild;
      const _caption$1 = _table$1.firstChild;
      const _thead$1 = _caption$1.nextSibling;
      const _tr$1 = _thead$1.firstChild;
      const _mark$1 = _tr$1.firstChild;
      const _mark$2 = _mark$1.nextSibling;
      const _mark$3 = _mark$2.nextSibling;
      const _tbody$1 = _thead$1.nextSibling;
      const _mark$4 = _table$1.nextSibling;
      prop(_div$1, 'className', () => `ui-table-wrap ui-density-${props.density ?? 'comfortable'}`);
      attr(_table$1, 'aria-busy', () => props.loading ? 'true' : undefined);
      insert(_caption$1, () => props.label);
      insert(_tr$1, branch(() => (props.selectable ? 0 : -1), [() => (() => {
        const _th$1 = _tpl$2();
        const _input$1 = _th$1.firstChild;
        head = _input$1;
        prop(_input$1, 'checked', all);
        on(_input$1, 'change', (e) => ((e, el, v) => pick(v ? shown().map(props.rowKey) : []))(e, _input$1, _input$1.checked));
        return _th$1;
      })()]), _mark$1);
      insert(_tr$1, list(() => props.columns, (c) => (() => {
        const _th$2 = _tpl$3();
        toggleClass(_th$2, 'ui-num', () => c.align === 'end');
        style(_th$2, 'width', () => c.width);
        attr(_th$2, 'aria-sort', () => c.sortable ? (order()?.key === c.key ? (order().dir === 'asc' ? 'ascending' : 'descending') : 'none') : undefined);
        insert(_th$2, branch(() => (c.sortable ? 0 : 1), [() => (() => {
          const _button$1 = _tpl$4();
          const _mark$5 = _button$1.firstChild;
          const _svg$1 = _mark$5.nextSibling;
          on(_button$1, 'click', () => sortBy(c.key));
          insert(_button$1, () => c.label, _mark$5);
          toggleClass(_svg$1, 'ui-sort-desc', () => order()?.key === c.key && order().dir === 'desc');
          toggleClass(_svg$1, 'ui-sort-off', () => order()?.key !== c.key);
          return _button$1;
        })(), () => () => c.label]));
        return _th$2;
      })()), _mark$2);
      insert(_tr$1, branch(() => (props.actions ? 0 : -1), [() => (() => {
        const _th$3 = _tpl$5();
        const _span$1 = _th$3.firstChild;
        insert(_span$1, () => props.actionsLabel ?? 'Actions');
        return _th$3;
      })()]), _mark$3);
      insert(_tbody$1, branch(() => (props.loading ? 0 : props.error ? 1 : !shown().length ? 2 : 3), [() => list(() => [0, 1, 2], (n) => (() => {
        const _tr$2 = _tpl$6();
        const _td$1 = _tr$2.firstChild;
        attr(_td$1, 'colspan', span);
        return _tr$2;
      })(), (n) => n), () => (() => {
        const _tr$3 = _tpl$7();
        const _td$2 = _tr$3.firstChild;
        attr(_td$2, 'colspan', span);
        insert(_td$2, () => props.error);
        return _tr$3;
      })(), () => (() => {
        const _tr$4 = _tpl$8();
        const _td$3 = _tr$4.firstChild;
        attr(_td$3, 'colspan', span);
        insert(_td$3, () => props.empty ?? 'Nothing here yet');
        return _tr$4;
      })(), () => list(() => shown(), (row) => (() => {
        const _tr$5 = _tpl$9();
        const _mark$6 = _tr$5.firstChild;
        const _mark$7 = _mark$6.nextSibling;
        const _mark$8 = _mark$7.nextSibling;
        attr(_tr$5, 'data-selected', () => picked().includes(props.rowKey(row())) ? '' : undefined);
        on(_tr$5, 'click', (e) => props.selectable && !(e.target).closest('a, button, input, select, textarea') && toggle(props.rowKey(row())));
        insert(_tr$5, branch(() => (props.selectable ? 0 : -1), [() => (() => {
          const _td$4 = _tpl$10();
          const _input$2 = _td$4.firstChild;
          attr(_input$2, 'aria-label', () => `Select ${String(row()[props.columns[0]?.key] ?? props.rowKey(row()))}`);
          prop(_input$2, 'checked', () => picked().includes(props.rowKey(row())));
          on(_input$2, 'change', () => toggle(props.rowKey(row())));
          return _td$4;
        })()]), _mark$6);
        insert(_tr$5, list(() => props.columns, (c) => (() => {
          const _td$5 = _tpl$11();
          toggleClass(_td$5, 'ui-num', () => c.align === 'end');
          toggleClass(_td$5, 'ui-mono', () => c.mono);
          attr(_td$5, 'data-label', () => c.label);
          insert(_td$5, () => c.cell ? c.cell(row()) : String(row()[c.key] ?? ''));
          return _td$5;
        })()), _mark$7);
        insert(_tr$5, branch(() => (props.actions ? 0 : -1), [() => (() => {
          const _td$6 = _tpl$12();
          insert(_td$6, () => props.actions(row()));
          return _td$6;
        })()]), _mark$8);
        return _tr$5;
      })(), (row) => props.rowKey(row))]));
      insert(_div$1, branch(() => (props.selectable && picked().length ? 0 : -1), [() => (() => {
        const _p$1 = _tpl$13();
        const _mark$9 = _p$1.firstChild;
        insert(_p$1, () => picked().length, _mark$9);
        return _p$1;
      })()]), _mark$4);
      return _div$1;
    })()
  )
}
