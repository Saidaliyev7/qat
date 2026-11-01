import { attr, component, prop, template } from 'file:///Users/saidaliyev/Desktop/qat/.claude/worktrees/agent-a37efd316e24b2446/packages/qat/dist/index.js'
const _tpl$1 = /*#__PURE__*/ template('<title></title>')
const _tpl$2 = /*#__PURE__*/ template('<link rel="canonical" href="/docs">')
const _url$ = (u) => (/^(javascript|vbscript):/i.test(String(u ?? '').replace(/[\u0000-\u0020]/g, '')) ? 'about:blank#blocked' : u)
const _tpl$3 = /*#__PURE__*/ template('<link rel="canonical">')
const _tpl$4 = /*#__PURE__*/ template('<article></article>')
import { Head } from 'file:///Users/saidaliyev/Desktop/qat/.claude/worktrees/agent-a37efd316e24b2446/packages/head/dist/index.js'
export default function Doc(props) {
  return (
    [component(Head, { children: () => [(() => {
  const _title$1 = _tpl$1();
  prop(_title$1, 'textContent', () => `${props.data.title}`);
  return _title$1;
})(), (props.data.slug === 'README' ? _tpl$2() : (() => {
  const _link$2 = _tpl$3();
  attr(_link$2, 'href', () => _url$(`/${props.data.slug}`));
  return _link$2;
})())] }), (() => {
      const _article$1 = _tpl$4();
      prop(_article$1, 'innerHTML', () => props.data.html);
      return _article$1;
    })()]
  )
}
Doc.props = ["data"]