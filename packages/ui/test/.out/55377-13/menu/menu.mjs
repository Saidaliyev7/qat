import { attr, branch, component, insert, list as _list$1, on, onMount, prop, signal, template, toggleClass } from "/Users/saidaliyev/Desktop/qat/packages/qat/src/index.ts"
import { outside } from "/Users/saidaliyev/Desktop/qat/packages/compiler/test/.out/qat-events.ts"
const _tpl$1 = /*#__PURE__*/ template('<ul role="menu" class="ui-menu"></ul>')
const _tpl$2 = /*#__PURE__*/ template('<li role="separator" class="ui-menu-separator"></li>')
const _tpl$3 = /*#__PURE__*/ template('<li role="presentation" class="ui-menu-group"></li>')
const _tpl$4 = /*#__PURE__*/ template('<li tabindex="-1" class="ui-menu-item"><!><span class="ui-menu-label"></span><!><!></li>')
const _tpl$5 = /*#__PURE__*/ template('<span class="ui-menu-check" aria-hidden="true"></span>')
const _tpl$6 = /*#__PURE__*/ template('<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 8.5l3 3 7-7"></path></svg>')
const _tpl$7 = /*#__PURE__*/ template('<kbd class="ui-menu-kbd"></kbd>')
const _tpl$8 = /*#__PURE__*/ template('<svg class="ui-menu-chevron" viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M8 5l5 5-5 5"></path></svg>')
const _tpl$9 = /*#__PURE__*/ template('<span class="ui-menu-anchor"><button type="button" aria-haspopup="menu"><!><!></button><!></span>')
const _tpl$10 = /*#__PURE__*/ template('<svg viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M5 8l5 5 5-5"></path></svg>')
const _tpl$11 = /*#__PURE__*/ template('<div class="ui-context-area"><!><!></div>')
// <Menu> and <ContextMenu> (qat/ui, 9b B2; design: "Menu and command palette"). Items 36 px,
// groups with 13 px headers, separators, checkable items with a check column, a destructive item
// in danger, a submenu with its chevron, shortcuts on the right. Keys (WAI-APG menu button): ↑/↓
// move, Home/End jump, Enter and Space pick, → opens a submenu and ← closes it, Esc closes and
// returns focus, typing jumps, Tab closes. A pointerdown outside it and its trigger closes it. The context menu is
// the same list, opened at the pointer (or by the ContextMenu key and Shift+F10).
//
//   <Menu label="Actions" items={[{ group: 'Order 10482' }, { label: 'Edit', shortcut: 'E', onSelect: edit }, 'separator', { label: 'Cancel order', danger: true, onSelect: cancel }]} />

import { float, keepFocus, step, typeahead, uid } from "/Users/saidaliyev/Desktop/qat/packages/ui/test/.out/55377-13/_core/core.mjs"




const isItem = (e) => e !== 'separator' && !('group' in e)

/** the list: one level of a menu (a submenu is another), floating next to its anchor */
function MenuList(props) {
  let list
  const sub = signal(null)
  const find = typeahead()
  const rows = () => [...list.children].filter((c) => c.getAttribute('role')?.startsWith('menuitem'))
  const focus = (i) => rows()[i]?.focus()
  const pick = (e, i, el) => {
    if (e.disabled) return
    if (e.items) sub.set({ i, el })
    else e.onSelect?.(), props.close(true)
  }
  onMount(() => {
    float(list, props.anchor, { gap: 4, at: props.at, side: props.side })
    focus(0)
  })
  const key = (k) => {
    // (Tab closes every level; the other keys belong to this one, not to the menu around it)
    if (k.key === 'Tab') return props.close(false)
    k.stopPropagation()
    const all = rows()
    const at = all.indexOf(document.activeElement)
    const next = step(k.key, at, all.length, (i) => all[i].getAttribute('aria-disabled') === 'true') ?? find(k.key, all.map((r) => r.textContent ?? ''), at)
    if (next !== null) return k.preventDefault(), focus(next)
    // (read once: an items prop written as a literal is a fresh array at each read)
    const items = props.items
    const entry = items.filter(isItem)[at]
    if (entry && (k.key === 'Enter' || k.key === ' ' || (k.key === 'ArrowRight' && entry.items))) return k.preventDefault(), pick(entry, items.indexOf(entry), all[at])
    if (k.key === 'ArrowLeft' && props.side === 'right') k.preventDefault(), props.close(false)
  }
  return (
    (() => {
      const _ul$1 = _tpl$1();
      list = _ul$1;
      attr(_ul$1, 'aria-label', () => props.label);
      outside(_ul$1, (e) => (props.at || !props.anchor.contains(e.target)) && props.close(false));
      on(_ul$1, 'keydown', (e) => {
        if (!(e.key == "Escape" && !e.ctrlKey && !e.shiftKey && !e.altKey && !e.metaKey)) return;
        e.stopPropagation();
        (() => props.close(true))(e);
      }, { capture: false });
      on(_ul$1, 'keydown', key, { capture: false });
      insert(_ul$1, _list$1(() => props.items, (e, i) => branch(() => (e === 'separator' ? 0 : !isItem(e) ? 1 : 2), [() => _tpl$2(), () => (() => {
        const _li$2 = _tpl$3();
        insert(_li$2, () => e.group);
        return _li$2;
      })(), () => (() => {
        const _li$3 = _tpl$4();
        const _mark$1 = _li$3.firstChild;
        const _span$1 = _mark$1.nextSibling;
        const _mark$2 = _span$1.nextSibling;
        const _mark$3 = _mark$2.nextSibling;
        attr(_li$3, 'role', () => e.checked === undefined ? 'menuitem' : 'menuitemcheckbox');
        toggleClass(_li$3, 'ui-danger', () => e.danger);
        attr(_li$3, 'aria-checked', () => e.checked === undefined ? undefined : String(e.checked));
        attr(_li$3, 'aria-disabled', () => e.disabled ? 'true' : undefined);
        attr(_li$3, 'aria-haspopup', () => e.items ? 'menu' : undefined);
        attr(_li$3, 'aria-expanded', () => e.items ? String(sub()?.i === i()) : undefined);
        on(_li$3, 'click', (_e$1) => {
          _e$1.stopPropagation();
          ((_e$1) => ((ev, el) => pick(e, i(), el))(_e$1, _li$3))(_e$1);
        });
        on(_li$3, 'pointerenter', (_e$2) => ((ev, el) => {
              el.focus()
              sub.set(e.items ? { i: i(), el } : null)
            })(_e$2, _li$3));
        insert(_li$3, branch(() => (e.checked !== undefined ? 0 : -1), [() => (() => {
          const _span$2 = _tpl$5();
          insert(_span$2, branch(() => (e.checked ? 0 : -1), [() => _tpl$6()]));
          return _span$2;
        })()]), _mark$1);
        insert(_span$1, () => e.label);
        insert(_li$3, branch(() => (e.shortcut ? 0 : -1), [() => (() => {
          const _kbd$1 = _tpl$7();
          insert(_kbd$1, () => e.shortcut);
          return _kbd$1;
        })()]), _mark$2);
        insert(_li$3, branch(() => (e.items ? 0 : -1), [() => [_tpl$8(), branch(() => (sub()?.i === i() ? 0 : -1), [() => component(MenuList, { get items() { return e.items }, get anchor() { return sub().el }, side: 'right', get label() { return e.label }, close: (back) => {
                    if (back) return props.close(true)
                    const el = sub()?.el
                    sub.set(null)
                    el?.focus()
                  } })])]]), _mark$3);
        return _li$3;
      })()])));
      return _ul$1;
    })()
  )
}

/** a menu button: the trigger reads like a secondary button with a chevron; ↓/↑ on it open the menu */
export function Menu(props) {
  const open = signal(false)
  let trigger
  const id = `${uid('menu')}` // (a template literal: a string, not a signal)
  let back = () => {}
  const show = () => ((back = keepFocus()), (open.set(true)))
  return (
    (() => {
      const _span$3 = _tpl$9();
      const _button$1 = _span$3.firstChild;
      const _mark$4 = _button$1.firstChild;
      const _mark$5 = _mark$4.nextSibling;
      const _mark$6 = _button$1.nextSibling;
      trigger = _button$1;
      prop(_button$1, 'className', () => `ui-button ui-button-secondary ui-menu-trigger ui-size-${props.size ?? 'md'}`);
      attr(_button$1, 'aria-label', () => props.ariaLabel);
      attr(_button$1, 'aria-expanded', () => open() ? 'true' : 'false');
      attr(_button$1, 'aria-controls', () => open() ? id : undefined);
      attr(_button$1, 'disabled', () => props.disabled);
      on(_button$1, 'click', () => (open() ? (open.set(false)) : show()));
      on(_button$1, 'keydown', (e) => (e.key === 'ArrowDown' || e.key === 'ArrowUp') && (e.preventDefault(), show()));
      insert(_button$1, () => props.label, _mark$4);
      insert(_button$1, branch(() => (!props.plain ? 0 : -1), [() => _tpl$10()]), _mark$5);
      insert(_span$3, branch(() => (open() ? 0 : -1), [() => component(MenuList, { get items() { return props.items }, get anchor() { return trigger }, close: (b) => {
            open.set(false)
            if (b) back()
          } })]), _mark$6);
      return _span$3;
    })()
  )
}

/** the same list, opened at the pointer over `children` (or by the ContextMenu key and Shift+F10 when it has focus) */
export function ContextMenu(props) {
  const at = signal(null)
  let area
  let back = () => {}
  const show = (x, y) => ((back = keepFocus()), (at.set({ x, y })))
  return (
    (() => {
      const _div$1 = _tpl$11();
      const _mark$7 = _div$1.firstChild;
      const _mark$8 = _mark$7.nextSibling;
      area = _div$1;
      on(_div$1, 'contextmenu', (e) => {
        e.preventDefault();
        ((e) => show(e.clientX, e.clientY))(e);
      });
      on(_div$1, 'keydown', (e) => ((e, el) => {
        if (e.key !== 'ContextMenu' && !(e.shiftKey && e.key === 'F10')) return
        e.preventDefault()
        const r = el.getBoundingClientRect()
        show(r.left + 8, r.top + 8)
      })(e, _div$1));
      insert(_div$1, () => props.children, _mark$7);
      insert(_div$1, branch(() => (at() ? 0 : -1), [() => component(MenuList, { get items() { return props.items }, get anchor() { return area }, get at() { return at() }, get label() { return props.label }, close: (b) => {
            at.set(null)
            if (b) back()
          } })]), _mark$8);
      return _div$1;
    })()
  )
}
