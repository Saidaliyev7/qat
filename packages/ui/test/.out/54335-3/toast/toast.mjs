import { attr, branch, component, insert, list, on, onCleanup, onMount, prop, signal, style, template, watch } from "/Users/saidaliyev/Desktop/qat/packages/qat/src/index.ts"
const _tpl$1 = /*#__PURE__*/ template('<div><!><span class="ui-toast-text"><span class="ui-toast-title"></span><!></span><!><button type="button" class="ui-toast-dismiss" aria-label="Dismiss"><svg viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><path d="M5 5l10 10M15 5L5 15"></path></svg></button><!></div>')
const _tpl$2 = /*#__PURE__*/ template('<span class="ui-spinner" aria-hidden="true"></span>')
const _tpl$3 = /*#__PURE__*/ template('<svg viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="10" cy="10" r="7"></circle><path d="M6.5 10.5l2.5 2.5 4.5-5"></path></svg>')
const _tpl$4 = /*#__PURE__*/ template('<svg viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><circle cx="10" cy="10" r="7"></circle><path d="M7.5 7.5l5 5M12.5 7.5l-5 5"></path></svg>')
const _tpl$5 = /*#__PURE__*/ template('<span class="ui-toast-body"></span>')
const _tpl$6 = /*#__PURE__*/ template('<button type="button" class="ui-toast-action"></button>')
const _tpl$7 = /*#__PURE__*/ template('<span class="ui-toast-progress" aria-hidden="true"></span>')
const _tpl$8 = /*#__PURE__*/ template('<section class="ui-toaster"><div class="ui-toast-list" aria-live="polite"></div></section>')
// toast() and <Toaster> (qat/ui, 9b B2; design: "Toast, banner, callout"). Toasts stack to
// three at the bottom right (full width on a phone), go after 5 s — paused while the pointer or
// focus is on one — and carry an icon by kind, an optional action, and a dismiss button. A pending
// toast stays until it is updated or dismissed. One <Toaster /> per app, a polite live region; an
// error toast is an alert.
//
//   const t = toast({ title: 'Exporting 1,240 orders', kind: 'pending' })
//   t.update({ title: 'Export ready', kind: 'success', action: { label: 'Open', run: openExport } })
//   <Toaster />   (once, near the root)




const items = signal([])
let next = 0

/** show a toast; returns its handle (update it, or dismiss it now) */
export function toast(o) {
  const id = ++next
  items.set([...items(), { ...o, id }])
  return {
    update: (patch) => (items.set(items().map((t) => (t.id === id ? { ...t, ...patch } : t)))),
    dismiss: () => (items.set(items().filter((t) => t.id !== id))),
  }
}

/** one toast: its own timer, paused while hovered or focused */
function One(props) {
  let left = props.t.duration ?? 5000
  let started = 0
  let timer
  const go = () => (items.set(items().filter((x) => x.id !== props.t.id)))
  const run = () => {
    clearTimeout(timer)
    if (props.t.kind === 'pending') return
    started = Date.now()
    timer = setTimeout(go, left)
  }
  const pause = () => (clearTimeout(timer), (left -= Date.now() - started))
  onMount(run)
  watch(() => props.t.kind, run)
  onCleanup(() => clearTimeout(timer))
  return (
    (() => {
      const _div$1 = _tpl$1();
      const _mark$1 = _div$1.firstChild;
      const _span$1 = _mark$1.nextSibling;
      const _span$2 = _span$1.firstChild;
      const _mark$2 = _span$2.nextSibling;
      const _mark$3 = _span$1.nextSibling;
      const _button$1 = _mark$3.nextSibling;
      const _mark$4 = _button$1.nextSibling;
      prop(_div$1, 'className', () => `ui-toast ui-toast-${props.t.kind ?? 'info'}`);
      attr(_div$1, 'role', () => props.t.kind === 'error' ? 'alert' : 'status');
      style(_div$1, '--ui-toast-ms', () => `${props.t.duration ?? 5000}ms`);
      on(_div$1, 'pointerenter', pause);
      on(_div$1, 'pointerleave', run);
      on(_div$1, 'focusin', pause);
      on(_div$1, 'focusout', run);
      insert(_div$1, branch(() => (props.t.kind === 'pending' ? 0 : props.t.kind === 'success' ? 1 : props.t.kind === 'error' ? 2 : -1), [() => _tpl$2(), () => _tpl$3(), () => _tpl$4()]), _mark$1);
      insert(_span$2, () => props.t.title);
      insert(_span$1, branch(() => (props.t.body ? 0 : -1), [() => (() => {
        const _span$4 = _tpl$5();
        insert(_span$4, () => props.t.body);
        return _span$4;
      })()]), _mark$2);
      insert(_div$1, branch(() => (props.t.action ? 0 : -1), [() => (() => {
        const _button$2 = _tpl$6();
        on(_button$2, 'click', () => (props.t.action?.run(), go()));
        insert(_button$2, () => props.t.action?.label);
        return _button$2;
      })()]), _mark$3);
      on(_button$1, 'click', go);
      insert(_div$1, branch(() => (props.t.kind !== 'pending' ? 0 : -1), [() => _tpl$7()]), _mark$4);
      return _div$1;
    })()
  )
}

/** where the toasts show: the last three, the newest at the bottom */
export function Toaster(props) {
  return (
    (() => {
      const _section$1 = _tpl$8();
      const _div$2 = _section$1.firstChild;
      attr(_section$1, 'aria-label', () => props.label ?? 'Notifications');
      insert(_div$2, list(() => items().slice(-3), (t) => component(One, { get t() { return t() } }), (t) => t.id));
      return _section$1;
    })()
  )
}
