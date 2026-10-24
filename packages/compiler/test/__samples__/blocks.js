import { branch, insert, list, signal, template, toggleClass } from 'qat'
import { deep } from 'qat/deep'
const _tpl$1 = /*#__PURE__*/ template('<ul></ul>')
const _tpl$2 = /*#__PURE__*/ template('<li></li>')
export default function List() {
  const todos = signal(deep([{ id: 1, text: 'milk', done: false }]))
  const filter = signal('all')
  return (
    (() => {
      const _ul$1 = _tpl$1();
      insert(_ul$1, list(() => todos(), (todo) => (() => {
        const _li$1 = _tpl$2();
        toggleClass(_li$1, 'done', () => todo().done);
        insert(_li$1, branch(() => {
          switch (filter()) {
            case 'all': return 0
            default: return 1
          }
          return -1
        }, [() => () => todo().text, () => '…']));
        return _li$1;
      })(), (todo) => todo.id));
      return _ul$1;
    })()
  )
}