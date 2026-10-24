import { attr, branch, insert, on, prop, template, toggleClass } from "/Users/saidaliyev/Desktop/qat/packages/qat/src/index.ts"
const _tpl$1 = /*#__PURE__*/ template('<button><!><!><!></button>')
const _tpl$2 = /*#__PURE__*/ template('<span class="ui-spinner" aria-hidden="true"></span>')
// <Button> (qat/ui, 9b B2; design: UI Actions and Inputs, "Button"). Anatomy: container, label,
// optional leading or trailing icon, spinner slot. Loading keeps the width and swaps the icon for
// a spinner; the button stays focusable and its clicks are held back. Enter and Space activate
// (it is a <button>). Every on: handler it receives goes onto the <button>.
//
//   <Button variant="primary" on:click={save}>Save order</Button>
//   <Button label="More actions" icon={<DotsIcon />} />        (icon only: `label` names it)


export default function Button(props) {
  return (
    (() => {
      const _button$1 = _tpl$1();
      const _mark$1 = _button$1.firstChild;
      const _mark$2 = _mark$1.nextSibling;
      const _mark$3 = _mark$2.nextSibling;
      attr(_button$1, 'type', () => props.type ?? 'button');
      prop(_button$1, 'className', () => `ui-button ui-button-${props.variant ?? 'secondary'} ui-size-${props.size ?? 'md'}`);
      toggleClass(_button$1, 'ui-icon-only', () => !props.children);
      attr(_button$1, 'disabled', () => props.disabled);
      attr(_button$1, 'aria-label', () => props.label);
      attr(_button$1, 'aria-disabled', () => props.loading ? 'true' : undefined);
      attr(_button$1, 'aria-busy', () => props.loading ? 'true' : undefined);
      on(_button$1, 'click', (e) => props.loading && (e.preventDefault(), e.stopPropagation()), { capture: true });
      const _props$1 = props;
      for (const _k$1 in _props$1) /^on:[^:]+$/.test(_k$1) && on(_button$1, _k$1.slice(3), (e) => _props$1[_k$1](e));
      insert(_button$1, branch(() => (props.loading ? 0 : 1), [() => _tpl$2(), () => () => props.icon]), _mark$1);
      insert(_button$1, () => props.children, _mark$2);
      insert(_button$1, () => props.iconEnd, _mark$3);
      return _button$1;
    })()
  )
}
