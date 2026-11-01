import { A as signal, g as computed, o as insert, w as onMount } from "./chunk-4NUU2K3Y-I1nqaecc.mjs";
import { a as prop, i as on, o as template, r as list } from "./dist-CORexwuR.mjs";
import { t as Head } from "./chunk-SQMJDA4I-DUXgtKFM.mjs";
import { n as component } from "./resume-DgvqZj0c.mjs";
import "./head-D1kukSvX.mjs";
const _tpl$1$3 = /*#__PURE__*/ template("<form id=\"search\" role=\"search\"><label>Search <input name=\"q\"></label><output class=\"echo\"></output></form>");
function Search() {
	const q = signal("");
	onMount(() => performance.mark("qat:search"));
	return (() => {
		const _form$1 = _tpl$1$3();
		const _label$1 = _form$1.firstChild;
		const _input$1 = _label$1.firstChild.nextSibling;
		const _output$1 = _label$1.nextSibling;
		on(_form$1, "submit", (e) => {
			e.preventDefault();
		});
		prop(_input$1, "value", () => q());
		on(_input$1, "input", () => q.set(_input$1.value));
		insert(_output$1, q);
		return _form$1;
	})();
}
const _tpl$1$2 = /*#__PURE__*/ template("<article class=\"card\"><h2>Card <!></h2><p>Some text for card <!>, long enough to make a page of a few thousand of them heavy to resume.</p><button type=\"button\" class=\"like\">♥ <!></button></article>");
function Card(props) {
	const likes = signal(0);
	return (() => {
		const _article$1 = _tpl$1$2();
		const _h2$1 = _article$1.firstChild;
		const _mark$1 = _h2$1.firstChild.nextSibling;
		const _p$1 = _h2$1.nextSibling;
		const _mark$2 = _p$1.firstChild.nextSibling;
		const _button$1 = _p$1.nextSibling;
		const _mark$3 = _button$1.firstChild.nextSibling;
		insert(_h2$1, () => props.id, _mark$1);
		insert(_p$1, () => props.id, _mark$2);
		on(_button$1, "click", () => likes.set(likes() + 1));
		insert(_button$1, likes, _mark$3);
		return _article$1;
	})();
}
Card.props = ["id"];
const _tpl$1$1 = /*#__PURE__*/ template("<section class=\"feed\"></section>");
function Feed(props) {
	const ids = computed(() => Array.from({ length: props.n }, (_, i) => i + 1));
	onMount(() => performance.mark("qat:feed"));
	return (() => {
		const _section$1 = _tpl$1$1();
		insert(_section$1, list(() => ids(), (id) => component(Card, { id })));
		return _section$1;
	})();
}
Feed.props = ["n"];
const _tpl$1 = /*#__PURE__*/ template("<main><!><h1>Feed</h1><!><!></main>");
const _tpl$2 = /*#__PURE__*/ template("<title></title>");
function FeedPage(props) {
	performance.mark("qat:page");
	return (() => {
		const _main$1 = _tpl$1();
		const _mark$1 = _main$1.firstChild;
		const _mark$2 = _mark$1.nextSibling.nextSibling;
		const _mark$3 = _mark$2.nextSibling;
		insert(_main$1, component(Head, { children: () => (() => {
			const _title$1 = _tpl$2();
			prop(_title$1, "textContent", () => `Feed · ${props.data.n} cards`);
			return _title$1;
		})() }), _mark$1);
		insert(_main$1, component(Search, {}), _mark$2);
		insert(_main$1, component(Feed, { get n() {
			return props.data.n;
		} }), _mark$3);
		return _main$1;
	})();
}
FeedPage.props = ["data"];
FeedPage.qp = 1;
export { FeedPage as default };
