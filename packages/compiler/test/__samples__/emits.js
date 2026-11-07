import { insert, on, template } from '@qatjs/core'
const _tpl$1 = /*#__PURE__*/ template('<button></button>')
export default function Toggle(props) {
  const emit = (type, args, options) => props['on:' + type]?.apply(options, args)
  props.ref?.({ toggle: () => emit('update:value', [!props.value]) })
  return (() => {
    const _button$1 = _tpl$1();
    on(_button$1, 'click', () => emit('change', [!props.value, 'click']));
    insert(_button$1, () => props.value ? 'on' : 'off');
    return _button$1;
  })()
}
Toggle.props = ["value"]