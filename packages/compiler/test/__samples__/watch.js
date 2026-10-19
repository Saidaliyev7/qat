import { on, prop, signal, template, watch } from 'qat'
const _tpl$1 = template('<input>')
export default function Search() {
  const query = signal('')
  watch(() => query(), (now, before) => console.log(before, '→', now))
  return (() => {
    const _input$1 = _tpl$1();
    prop(_input$1, 'value', () => query())
      on(_input$1, 'input', (e) => query.set(e.target.value));
    return _input$1;
  })()
}