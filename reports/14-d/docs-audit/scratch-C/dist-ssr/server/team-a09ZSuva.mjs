import { A as signal, o as insert } from "./chunk-4NUU2K3Y-I1nqaecc.mjs";
import { i as on, o as template } from "./dist-CORexwuR.mjs";
const _tpl$1 = /*#__PURE__*/ template("<section class=\"team\"><h1></h1><p class=\"size\"><!> people</p><button class=\"cheer\">cheers <!></button></section>");
function Team(props) {
	const cheers = signal(0);
	return (() => {
		const _section$1 = _tpl$1();
		const _h1$1 = _section$1.firstChild;
		const _p$1 = _h1$1.nextSibling;
		const _mark$1 = _p$1.firstChild;
		const _button$1 = _p$1.nextSibling;
		const _mark$2 = _button$1.firstChild.nextSibling;
		insert(_h1$1, () => props.data.title);
		insert(_p$1, () => props.data.size, _mark$1);
		on(_button$1, "click", () => cheers.set(cheers() + 1));
		insert(_button$1, cheers, _mark$2);
		return _section$1;
	})();
}
Team.props = ["data"];
export { Team as default };
