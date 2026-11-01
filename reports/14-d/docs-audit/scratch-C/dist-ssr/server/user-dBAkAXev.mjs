import { A as signal, o as insert } from "./chunk-4NUU2K3Y-I1nqaecc.mjs";
import { i as on, n as branch, o as template, r as list } from "./dist-CORexwuR.mjs";
import { r as createLoad } from "./dist-u0SWLawT.mjs";
import { t as posts } from "./data-CNsSH2Gm.mjs";
const _tpl$1 = /*#__PURE__*/ template("<article class=\"user\"><h1></h1><p class=\"email\">Mail: <!></p><p class=\"joined\">Joined in <!></p><p class=\"about\">Every value on this page comes from the server; the markup around them stays.</p><button class=\"like\">likes <!></button><!></article>");
const _tpl$2 = /*#__PURE__*/ template("<p class=\"skeleton\">Loading notes…</p>");
const _tpl$3 = /*#__PURE__*/ template("<ul class=\"notes\"></ul>");
const _tpl$4 = /*#__PURE__*/ template("<li></li>");
function User(props) {
	const likes = signal(0);
	const notes = createLoad(() => posts(props.data.id), { key: () => ["posts", props.data.id] });
	return (() => {
		const _article$1 = _tpl$1();
		const _h1$1 = _article$1.firstChild;
		const _p$1 = _h1$1.nextSibling;
		const _mark$1 = _p$1.firstChild.nextSibling;
		const _p$2 = _p$1.nextSibling;
		const _mark$2 = _p$2.firstChild.nextSibling;
		const _button$1 = _p$2.nextSibling.nextSibling;
		const _mark$3 = _button$1.firstChild.nextSibling;
		const _mark$4 = _button$1.nextSibling;
		insert(_h1$1, () => props.data.name);
		insert(_p$1, () => props.data.email, _mark$1);
		insert(_p$2, () => props.data.joined, _mark$2);
		on(_button$1, "click", () => likes.set(likes() + 1));
		insert(_button$1, likes, _mark$3);
		insert(_article$1, branch(() => notes.loading() ? 0 : 1, [() => _tpl$2(), () => {
			const _ul$1 = _tpl$3();
			insert(_ul$1, list(() => notes.data() ?? [], (n) => {
				const _li$1 = _tpl$4();
				insert(_li$1, () => n().title);
				return _li$1;
			}, (n) => n.id));
			return _ul$1;
		}]), _mark$4);
		return _article$1;
	})();
}
User.props = ["data"];
export { User as default };
