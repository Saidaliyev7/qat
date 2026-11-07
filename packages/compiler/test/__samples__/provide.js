import { inject, insert, prop, provide, template, u } from '@qatjs/core'
const _tpl$1 = /*#__PURE__*/ template('<main></main>')
export const Theme = Symbol('theme')
export default function App(props) {
  provide(Theme, 'dark')
  const theme = inject(Theme)
  return (() => {
    const _main$1 = _tpl$1();
    prop(_main$1, 'className', () => u(theme));
    insert(_main$1, () => props.children);
    return _main$1;
  })()
}
App.props = ["children"]