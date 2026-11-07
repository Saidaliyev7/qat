import { branch, insert, template } from '@qat/core'
import { createLoad } from '@qat/load'
const _tpl$1 = /*#__PURE__*/ template('<p></p>')
export default function User(props) {
  const user = createLoad(({ signal }) => fetch('/api/users/' + props.id, { signal }).then((r) => r.json()))
  return (() => {
    const _p$1 = _tpl$1();
    insert(_p$1, branch(() => (user.loading() ? 0 : 1), [() => 'Loading…', () => () => user.data().name]));
    return _p$1;
  })()
}
User.props = ["id"]