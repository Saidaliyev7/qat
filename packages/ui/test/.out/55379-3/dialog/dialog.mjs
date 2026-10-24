import { attr, branch, component, insert, on, onCleanup, onMount, prop, signal, template, watch } from "/Users/saidaliyev/Desktop/qat/packages/qat/src/index.ts"
import { deep } from "/Users/saidaliyev/Desktop/qat/packages/qat/src/deep.ts"
import { outside } from "/Users/saidaliyev/Desktop/qat/packages/compiler/test/.out/qat-events.ts"
const _tpl$1 = /*#__PURE__*/ template('<dialog aria-modal="true"><div class="ui-dialog-panel"><header class="ui-dialog-head"><h2 class="ui-dialog-title"></h2><!></header><div class="ui-dialog-body"></div><!></div></dialog>')
const _tpl$2 = /*#__PURE__*/ template('<button type="button" class="ui-dialog-close"><svg viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><path d="M5 5l10 10M15 5L5 15"></path></svg></button>')
const _tpl$3 = /*#__PURE__*/ template('<footer class="ui-dialog-actions"></footer>')
const _tpl$4 = /*#__PURE__*/ template('<span class="ui-dialog-buttons"><button type="button" class="ui-button ui-button-secondary ui-size-md" autofocus></button><button type="button"></button></span>')
// <Dialog>, <Confirm> (qat/ui, 9b B2; design: "Dialog, confirm, sheet"). Widths 480 / 640 / 880,
// radius 14, inset 32, title 20/500, close top-right, actions on the right with the primary last.
// A native modal <dialog>: the top layer, the page behind it inert, focus kept inside — and given
// back to what had it when the dialog closes. Esc and a pointerdown outside close it (on:escape,
// on:outside; the browser's own cancel is held back, so `open` stays the one truth). A confirm is
// an alertdialog whose safe button has the focus, never the destructive one. On a phone, or with
// `variant="sheet"`, it is a sheet from the bottom.
//
//   <Dialog title="Edit delivery window" bind:open={editing}>…<div slot="actions"><Button>Cancel</Button><Button variant="primary">Save</Button></div></Dialog>
//   <Confirm title="Cancel order 10482?" confirm="Cancel order" cancel="Keep order" danger bind:open={asking} on:confirm={cancelOrder}>The customer is refunded…</Confirm>

import { keepFocus, trapTab, uid } from "/Users/saidaliyev/Desktop/qat/packages/ui/test/.out/55379-3/_core/core.mjs"

/** the open dialog: shown modal on mount, focus given back on unmount */
function Panel(props) {
  let dialog
  const back = keepFocus()
  const title = `${uid('dialog')}` // (a template literal: a string, not a signal)
  const dismiss = () => props.dismissible !== false && props.close()
  onMount(() => (dialog.showModal ? dialog.showModal() : dialog.setAttribute('open', '')))
  // (closed first: while it is modal the page is inert, and the focus could not go back)
  onCleanup(() => (dialog.open && dialog.close?.(), back()))
  return (
    (() => {
      const _dialog$1 = _tpl$1();
      const _div$1 = _dialog$1.firstChild;
      const _header$1 = _div$1.firstChild;
      const _h2$1 = _header$1.firstChild;
      const _mark$1 = _h2$1.nextSibling;
      const _div$2 = _header$1.nextSibling;
      const _mark$2 = _div$2.nextSibling;
      dialog = _dialog$1;
      prop(_dialog$1, 'className', () => `ui-dialog ui-dialog-${props.size ?? 'sm'} ui-dialog-${props.variant ?? 'dialog'}`);
      attr(_dialog$1, 'role', () => props.alert ? 'alertdialog' : undefined);
      attr(_dialog$1, 'aria-labelledby', title);
      on(_dialog$1, 'cancel', (e) => {
        e.preventDefault();
        (() => {})(e);
      });
      outside(_div$1, dismiss);
      on(_div$1, 'keydown', (e) => {
        if (!(e.key == "Escape" && !e.ctrlKey && !e.shiftKey && !e.altKey && !e.metaKey)) return;
        dismiss(e);
      }, { capture: false });
      on(_div$1, 'keydown', (e) => ((e, el) => trapTab(e, el))(e, _div$1), { capture: false });
      attr(_h2$1, 'id', title);
      insert(_h2$1, () => props.title);
      insert(_header$1, branch(() => (props.dismissible !== false && !props.alert ? 0 : -1), [() => (() => {
        const _button$1 = _tpl$2();
        attr(_button$1, 'aria-label', () => props.closeLabel ?? 'Close');
        on(_button$1, 'click', () => props.close());
        return _button$1;
      })()]), _mark$1);
      insert(_div$2, () => props.children);
      insert(_div$1, branch(() => (props.actions ? 0 : -1), [() => (() => {
        const _footer$1 = _tpl$3();
        insert(_footer$1, () => props.actions);
        return _footer$1;
      })()]), _mark$2);
      return _dialog$1;
    })()
  )
}

/** a dialog: its title, a body that scrolls, actions (`slot="actions"`); `bind:open` */
export function Dialog(props) {
  const emit = (type, args, options) => props['on:' + type]?.apply(options, args)
  const shown = signal(deep(!!props.open))
  watch(() => props.open, (v) => (shown.set(!!v)))
  const close = () => {
    shown.set(false)
    emit('update:open', [false])
    emit('close', [undefined])
  }
  return (
    branch(() => (shown() ? 0 : -1), [() => component(Panel, { get title() { return props.title }, get size() { return props.size }, get variant() { return props.variant }, get dismissible() { return props.dismissible }, get closeLabel() { return props.closeLabel }, close: close, get actions() { return props.actions }, children: () => () => props.children })])
  )
}

/** a confirmation: the question, what follows, the safe answer (focused) and the confirming one */
export function Confirm(props) {
  const emit = (type, args, options) => props['on:' + type]?.apply(options, args)
  const shown = signal(deep(!!props.open))
  watch(() => props.open, (v) => (shown.set(!!v)))
  const answer = (yes) => {
    shown.set(false)
    emit('update:open', [false])
    yes ? emit('confirm', [undefined]) : emit('cancel', [undefined])
  }
  return (
    branch(() => (shown() ? 0 : -1), [() => component(Panel, { get title() { return props.title }, size: 'sm', alert: true, close: () => answer(false), get actions() { return (() => {
            const _span$1 = _tpl$4();
            const _button$2 = _span$1.firstChild;
            const _button$3 = _button$2.nextSibling;
            on(_button$2, 'click', () => answer(false));
            insert(_button$2, () => props.cancel ?? 'Cancel');
            prop(_button$3, 'className', () => `ui-button ui-size-md ${props.danger ? 'ui-button-danger' : 'ui-button-primary'}`);
            on(_button$3, 'click', () => answer(true));
            insert(_button$3, () => props.confirm);
            return _span$1;
          })() }, children: () => () => props.children })])
  )
}
