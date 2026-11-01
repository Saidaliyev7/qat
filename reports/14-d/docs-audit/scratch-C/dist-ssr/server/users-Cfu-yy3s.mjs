import { A as signal, b as inject, o as insert } from "./chunk-4NUU2K3Y-I1nqaecc.mjs";
import { i as on, o as template, r as list, s as toggleClass, t as attr } from "./dist-CORexwuR.mjs";
const _tpl$1 = /*#__PURE__*/ template("<div class=\"users\"><nav class=\"people\"><!><a href=\"/teams/7\">Team 7</a><a class=\"broken\" href=\"/users/broken\">A broken page</a></nav><button class=\"wide\"></button><section class=\"outlet\"><qat-outlet></qat-outlet></section></div>");
const _url$ = (u) => /^(javascript|vbscript):/i.test(String(u ?? "").replace(/[\u0000-\u0020]/g, "")) ? "about:blank#blocked" : u;
const _tpl$2 = /*#__PURE__*/ template("<a></a>");
function Users(props) {
	const wide = signal(false);
	return (() => {
		const _div$1 = _tpl$1();
		const _nav$1 = _div$1.firstChild;
		const _mark$1 = _nav$1.firstChild;
		const _button$1 = _nav$1.nextSibling;
		const _section$1 = _button$1.nextSibling;
		const _qatoutlet$1 = _section$1.firstChild;
		insert(_nav$1, list(() => props.data, (u) => {
			const _a$1 = _tpl$2();
			attr(_a$1, "href", () => _url$(`/users/${u().id}`));
			insert(_a$1, () => u().name);
			return _a$1;
		}, (u) => u.id), _mark$1);
		on(_button$1, "click", () => wide.set(!wide()));
		insert(_button$1, () => wide() ? "narrow" : "wide");
		toggleClass(_section$1, "wide", wide);
		insert(_qatoutlet$1, inject(Symbol.for("qat.outlet")));
		return _div$1;
	})();
}
Users.props = ["data"];
export { Users as default };
