import { on, prop, signal, template, watch } from '@qatjs/core'
const _tpl$1 = /*#__PURE__*/ template('<input>')
export default function Search() {
  const query = signal('')
  watch(() => query(), (now, before) => console.log(before, '→', now))
  return (() => {
    const _input$1 = _tpl$1();
    prop(_input$1, 'value', () => query())
      on(_input$1, 'input', () => query.set(_input$1.value));
    return _input$1;
  })()
}