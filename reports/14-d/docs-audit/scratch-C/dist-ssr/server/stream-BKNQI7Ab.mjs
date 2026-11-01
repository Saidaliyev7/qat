import { o as insert } from "./chunk-4NUU2K3Y-I1nqaecc.mjs";
import { n as branch, o as template } from "./dist-CORexwuR.mjs";
import { r as createLoad } from "./dist-u0SWLawT.mjs";
const _tpl$1 = /*#__PURE__*/ template("<main><h1>Stream</h1><!></main>");
const _tpl$2 = /*#__PURE__*/ template("<p class=\"skeleton\">Loading the quote…</p>");
const _tpl$3 = /*#__PURE__*/ template("<blockquote></blockquote>");
const wait = (ms, signal) => new Promise((r) => setTimeout(r, ms, signal));
function Stream() {
	const quote = createLoad(async ({ signal }) => {
		if (signal.aborted) return null;
		globalThis.__runs = (globalThis.__runs ?? 0) + 1;
		await wait(600, signal);
		return { text: "Simplicity is prerequisite for reliability." };
	});
	return (() => {
		const _main$1 = _tpl$1();
		const _mark$1 = _main$1.firstChild.nextSibling;
		insert(_main$1, branch(() => quote.loading() ? 0 : 1, [() => _tpl$2(), () => {
			const _blockquote$1 = _tpl$3();
			insert(_blockquote$1, () => quote.data()?.text);
			return _blockquote$1;
		}]), _mark$1);
		return _main$1;
	})();
}
export { Stream as default };
