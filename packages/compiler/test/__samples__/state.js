import { insert, on, signal, template } from '@qatjs/core'
import { deep } from '@qatjs/core/deep'
const _tpl$1 = /*#__PURE__*/ template('<button><!> / <!></button>')
export default function Counter() {
  const count = signal(0)
  const todos = signal(deep([{ text: 'milk', done: false }]))
  return (
    (() => {
      const _button$1 = _tpl$1();
      const _mark$1 = _button$1.firstChild;
      const _mark$2 = _mark$1.nextSibling.nextSibling;
      on(_button$1, 'click', () => count.set(count() + 1));
      insert(_button$1, count, _mark$1);
      insert(_button$1, () => todos().length, _mark$2);
      return _button$1;
    })()
  )
}