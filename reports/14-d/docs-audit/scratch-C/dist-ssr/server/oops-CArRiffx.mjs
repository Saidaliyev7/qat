import { o as insert } from "./chunk-4NUU2K3Y-I1nqaecc.mjs";
import { o as template } from "./dist-CORexwuR.mjs";
const _tpl$1 = /*#__PURE__*/ template("<p class=\"oops\">Could not load: <!></p>");
function Oops(props) {
	return (() => {
		const _p$1 = _tpl$1();
		const _mark$1 = _p$1.firstChild.nextSibling;
		insert(_p$1, () => props.error.message, _mark$1);
		return _p$1;
	})();
}
Oops.props = ["error"];
Oops.qp = 1;
export { Oops as default };
