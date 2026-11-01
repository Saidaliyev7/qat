import { d as setElementHook, n as context, r as current, t as __export } from "./chunk-MLKGABMK-fYfkaYuw.mjs";
import { A as signal, h as component, o as insert } from "./chunk-4NUU2K3Y-I1nqaecc.mjs";
import { i as on, o as template } from "./dist-CORexwuR.mjs";
import { o as pass, t as appHTML } from "./chunk-KGT36OIX-BGyQqHXK.mjs";
__export({}, { define: () => define });
var defined = /* @__PURE__ */ new Map();
var kebab = (s) => s.replace(/[A-Z]/g, (c) => "-" + c.toLowerCase());
function define(tag, Comp, opts = {}) {
	defined.set(tag, [Comp, opts]);
	return class {};
}
setElementHook((el) => {
	const d = defined.get(el.localName);
	if (!d?.[1].shadow) return;
	const [Comp, opts] = d;
	const props = {};
	for (const n of opts.props || Comp.props || []) props[n] = n in el && el[n] !== void 0 ? el[n] : el.getAttribute(kebab(n)) ?? void 0;
	const shadow = pass(context(new URL("http://localhost/")), () => component(Comp, props));
	return `<template shadowrootmode="open">${appHTML(shadow)}</template>`;
});
__export({}, {
	Portal: () => Portal,
	css: () => css
});
function css(id, text) {
	current()?.css.set(id, text);
}
function Portal() {
	return null;
}
const _tpl$1$1 = /*#__PURE__*/ template("<button type=\"button\"><!>: <!></button>");
function Counter(props) {
	const n = signal(0);
	return (() => {
		const _button$1 = _tpl$1$1();
		const _mark$1 = _button$1.firstChild;
		const _mark$2 = _mark$1.nextSibling.nextSibling;
		on(_button$1, "click", () => n.set(n() + 1));
		insert(_button$1, () => props.label, _mark$1);
		insert(_button$1, n, _mark$2);
		return _button$1;
	})();
}
Counter.props = ["label"];
const _tpl$1 = /*#__PURE__*/ template("<main><h1>Elements</h1><x-counter label=\"apples\"></x-counter><x-counter label=\"pears\"></x-counter></main>");
define("x-counter", Counter, { shadow: true });
function Elements() {
	return _tpl$1();
}
Elements.qp = 1;
export { Elements as default };
