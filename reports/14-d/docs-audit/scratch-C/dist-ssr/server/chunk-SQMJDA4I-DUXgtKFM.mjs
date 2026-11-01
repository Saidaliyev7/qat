import { r as current, t as __export, u as serialize } from "./chunk-MLKGABMK-fYfkaYuw.mjs";
__export({}, {
	Head: () => Head,
	head: () => head,
	headHTML: () => headHTML,
	headKey: () => headKey,
	winners: () => winners
});
var head = [];
function Head(props) {
	current()?.head.push([props.children?.()].flat(9).filter((n) => n?.nodeType === 1));
	return null;
}
var headKey = (e) => ({
	title: "t",
	meta: e.getAttribute("name") ?? e.getAttribute("property"),
	link: e.getAttribute("rel") + e.getAttribute("href")
})[e.localName];
function winners(entries) {
	const win = /* @__PURE__ */ new Map();
	for (const els of entries) for (const e of els) {
		const k = headKey(e) ?? e;
		win.delete(k);
		win.set(k, e);
	}
	return [...win.values()];
}
var headHTML = (els) => els.map((e) => {
	const c = e.cloneNode(true);
	c.setAttribute("data-qat-head", "");
	return serialize(c);
}).join("");
export { headHTML as n, winners as r, Head as t };
