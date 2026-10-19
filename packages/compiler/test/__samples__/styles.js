import { fade, transition } from 'qat/transition'
import { insert, template } from 'qat'
import { css as _css$ } from 'qat/style'
const _tpl$1 = template('<span class="badge" q-1wkht1></span>')
_css$("q-1wkht1", ".badge[q-1wkht1] { color: white }\n.badge[q-1wkht1]::after { content: '!' }\n.dark .badge[q-1wkht1] { color: black }")
export default function Badge(props) {
  return (() => {
    const _span$1 = _tpl$1();
    transition(_span$1, fade);
    insert(_span$1, () => props.label);
    return _span$1;
  })()
}
Badge.props = ["label"]





