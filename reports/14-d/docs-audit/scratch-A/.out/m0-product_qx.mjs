import { attr, component, insert, prop, template } from 'file:///Users/saidaliyev/Desktop/qat/.claude/worktrees/agent-a37efd316e24b2446/packages/qat/dist/index.js'
const _tpl$1 = /*#__PURE__*/ template('<article><!><h1></h1></article>')
const _tpl$2 = /*#__PURE__*/ template('<title></title>')
const _tpl$3 = /*#__PURE__*/ template('<meta name="description">')
const _url$ = (u) => (/^(javascript|vbscript):/i.test(String(u ?? '').replace(/[\u0000-\u0020]/g, '')) ? 'about:blank#blocked' : u)
const _tpl$4 = /*#__PURE__*/ template('<link rel="canonical">')
import { Head } from 'file:///Users/saidaliyev/Desktop/qat/.claude/worktrees/agent-a37efd316e24b2446/packages/head/dist/index.js'
export default function Product(props) {
  return (
    (() => {
      const _article$1 = _tpl$1();
      const _mark$1 = _article$1.firstChild;
      const _h1$1 = _mark$1.nextSibling;
      insert(_article$1, component(Head, { children: () => [(() => {
        const _title$1 = _tpl$2();
        prop(_title$1, 'textContent', () => `${props.data.name} · Shop`);
        return _title$1;
      })(), (() => {
        const _meta$1 = _tpl$3();
        attr(_meta$1, 'content', () => props.data.blurb);
        return _meta$1;
      })(), (() => {
        const _link$1 = _tpl$4();
        attr(_link$1, 'href', () => _url$(`https://shop.example/p/${props.data.id}`));
        return _link$1;
      })()] }), _mark$1);
      insert(_h1$1, () => props.data.name);
      return _article$1;
    })()
  )
}
Product.props = ["data"]