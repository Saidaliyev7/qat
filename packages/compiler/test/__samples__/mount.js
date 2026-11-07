import { onCleanup, onMount, template } from '@qatjs/core'
const _tpl$1 = /*#__PURE__*/ template('<input>')
export default function Focus() {
  let input
  onMount(() => input.focus())
  onCleanup(() => console.log('bye'))
  onMount(() => (globalThis.requestIdleCallback ?? setTimeout)(() => console.log('idle')))
  return (() => {
    const _input$1 = _tpl$1();
    input = _input$1;
    return _input$1;
  })()
}