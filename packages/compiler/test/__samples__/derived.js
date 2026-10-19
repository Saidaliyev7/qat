import { computed, insert, template, u } from 'qat'
const _tpl$1 = template('<p>Total: <!></p>')
export default function Total(props) {
  const sum = computed(() => props.items.reduce((a, x) => u(a) + u(x).price, 0))
  return (() => {
    const _p$1 = _tpl$1();
    const _mark$1 = _p$1.firstChild.nextSibling;
    insert(_p$1, () => sum(), _mark$1);
    return _p$1;
  })()
}
Total.props = ["items"]