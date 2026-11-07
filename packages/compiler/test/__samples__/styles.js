import { insert, template } from '@qatjs/core'
import { fade, transition } from '@qatjs/core/transition'
import { css as _css$ } from '@qatjs/core/style'
const _tpl$1 = /*#__PURE__*/ template('<span class="badge" q-1ebd87></span>')
_css$("q-1ebd87", ".badge[q-1ebd87] { color: white }\n.badge[q-1ebd87]::after { content: '!' }\n.dark .badge[q-1ebd87] { color: black }")
export default function Badge(props) {
  return (() => {
    const _span$1 = _tpl$1();
    transition(_span$1, fade);
    insert(_span$1, () => props.label);
    return _span$1;
  })()
}
Badge.props = ["label"]





