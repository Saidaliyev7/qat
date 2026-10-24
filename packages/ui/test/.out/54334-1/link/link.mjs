import { attr, branch, insert, on, template } from "/Users/saidaliyev/Desktop/qat/packages/qat/src/index.ts"
const _url$ = (u) => (/^(javascript|vbscript):/i.test(String(u ?? '').replace(/[\u0000-\u0020]/g, '')) ? 'about:blank#blocked' : u)
const _tpl$1 = /*#__PURE__*/ template('<a class="ui-link"><!><!></a>')
const _tpl$2 = /*#__PURE__*/ template('<svg viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M11 4h5v5M16 4l-7 7M15 11v5H4V5h5"></path></svg>')
const _tpl$3 = /*#__PURE__*/ template('<span class="ui-sr-only"> (opens in a new tab)</span>')
// <Link> (qat/ui, 9b B2; design: "Link, segmented control, toggle"). Rest, hover underline, and
// external: a new tab, `rel="noopener noreferrer"`, an arrow, and "(opens in a new tab)" for
// screen readers. Every on: handler it receives goes onto the <a>.
//
//   <Link href="/docs">Read the docs</Link>   <Link href="https://github.com/…" external>GitHub</Link>


export default function Link(props) {
  return (
    (() => {
      const _a$1 = _tpl$1();
      const _mark$1 = _a$1.firstChild;
      const _mark$2 = _mark$1.nextSibling;
      attr(_a$1, 'href', () => _url$(props.href));
      attr(_a$1, 'target', () => props.external ? '_blank' : undefined);
      attr(_a$1, 'rel', () => props.external ? 'noopener noreferrer' : undefined);
      const _props$1 = props;
      for (const _k$1 in _props$1) /^on:[^:]+$/.test(_k$1) && on(_a$1, _k$1.slice(3), (e) => _props$1[_k$1](e));
      insert(_a$1, () => props.children, _mark$1);
      insert(_a$1, branch(() => (props.external ? 0 : -1), [() => [_tpl$2(), _tpl$3()]]), _mark$2);
      return _a$1;
    })()
  )
}
