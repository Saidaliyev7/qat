import { effect, insert, template } from '@qatjs/core'
const _tpl$1 = /*#__PURE__*/ template('<h1></h1>')
export default function Title(props) {
  effect(() => {
    document.title = props.text
  })
  return (() => {
    const _h1$1 = _tpl$1();
    insert(_h1$1, () => props.text);
    return _h1$1;
  })()
}
Title.props = ["text"]