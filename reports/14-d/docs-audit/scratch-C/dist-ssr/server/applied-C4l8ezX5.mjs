import { o as insert } from "./chunk-4NUU2K3Y-I1nqaecc.mjs";
import { n as branch, o as template } from "./dist-CORexwuR.mjs";
import { t as Head } from "./chunk-SQMJDA4I-DUXgtKFM.mjs";
import { n as component } from "./resume-DgvqZj0c.mjs";
import "./head-D1kukSvX.mjs";
const _tpl$1 = /*#__PURE__*/ template("<main q-1r48hc><!><!><p q-1r48hc><a href=\"/apply\" q-1r48hc>Apply again</a></p></main>");
const _tpl$2 = /*#__PURE__*/ template("<title q-1r48hc>Application received</title>");
const _tpl$3 = /*#__PURE__*/ template("<h1 q-1r48hc>Application received</h1>");
const _tpl$4 = /*#__PURE__*/ template("<p class=\"receipt\" q-1r48hc>Thank you, <!>: your <!> permit application (age <!>) is filed.</p>");
const _tpl$5 = /*#__PURE__*/ template("<h1 q-1r48hc>No such application</h1>");
function Applied(props) {
	return (() => {
		const _main$1 = _tpl$1();
		const _mark$1 = _main$1.firstChild;
		const _mark$2 = _mark$1.nextSibling;
		insert(_main$1, component(Head, { children: () => _tpl$2() }), _mark$1);
		insert(_main$1, branch(() => props.data ? 0 : 1, [() => [_tpl$3(), (() => {
			const _p$1 = _tpl$4();
			const _mark$3 = _p$1.firstChild.nextSibling;
			const _mark$4 = _mark$3.nextSibling.nextSibling;
			const _mark$5 = _mark$4.nextSibling.nextSibling;
			insert(_p$1, () => props.data.name, _mark$3);
			insert(_p$1, () => props.data.permit, _mark$4);
			insert(_p$1, () => props.data.age, _mark$5);
			return _p$1;
		})()], () => _tpl$5()]), _mark$2);
		return _main$1;
	})();
}
Applied.qp = 1;
export { Applied as default };
