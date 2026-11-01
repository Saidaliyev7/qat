import { route, routeLoad } from "@qat/resume/delta";
import { page } from "@qat/router";
import { inject, insert, on, onMount, signal, template, u } from "qat";
import { ShellEnv } from "@qat/federate";
var __defProp = Object.defineProperty;
var __esmMin = (fn, res, err) => () => {
	if (err) throw err[0];
	try {
		return fn && (res = fn(fn = 0)), res;
	} catch (e) {
		throw err = [e], e;
	}
};
var __exportAll = (all, no_symbols) => {
	let target = {};
	for (var name in all) __defProp(target, name, {
		get: all[name],
		enumerable: true
	});
	if (!no_symbols) __defProp(target, Symbol.toStringTag, { value: "Module" });
	return target;
};
var checkout_exports = /* @__PURE__ */ __exportAll({ default: () => Checkout });
function Checkout() {
	const user = inject(Symbol.for("shop.user"));
	const shell = inject(ShellEnv);
	const tips = signal(0);
	onMount(() => globalThis.__checkoutMounts = (globalThis.__checkoutMounts ?? 0) + 1);
	return (() => {
		const _section$1 = _tpl$1$1();
		const _p$1 = _section$1.firstChild.nextSibling;
		const _mark$1 = _p$1.firstChild.nextSibling;
		const _p$2 = _p$1.nextSibling;
		const _span$1 = _p$2.firstChild;
		const _span$2 = _span$1.nextSibling.nextSibling;
		const _button$1 = _p$2.nextSibling.firstChild;
		const _span$3 = _button$1.nextSibling.nextSibling;
		insert(_p$1, user, _mark$1);
		insert(_span$1, () => u(shell).PUBLIC_API_URL);
		insert(_span$2, () => "pk_test_payments_51");
		on(_button$1, "click", () => tips.set(tips() + 1));
		insert(_span$3, tips);
		return _section$1;
	})();
}
var _tpl$1$1;
var init_checkout = __esmMin((() => {
	_tpl$1$1 = /*#__PURE__*/ template("<section class=\"checkout\" q-1in2cp><h1 q-1in2cp>Checkout</h1><p class=\"payer\" q-1in2cp>Paying as <!></p><p class=\"env\" q-1in2cp><span class=\"api\" q-1in2cp></span> <span class=\"key\" q-1in2cp></span></p><p class=\"tip\" q-1in2cp><button q-1in2cp>Add tip</button> <span class=\"tips\" q-1in2cp></span></p><a href=\"/pay/7\" q-1in2cp>See receipt 7</a></section>");
}));
var receipt_exports = /* @__PURE__ */ __exportAll({ default: () => Receipt });
function Receipt(props) {
	return (() => {
		const _section$1 = _tpl$1();
		const _h1$1 = _section$1.firstChild;
		const _mark$1 = _h1$1.firstChild.nextSibling;
		const _p$1 = _h1$1.nextSibling;
		const _mark$2 = _p$1.firstChild.nextSibling;
		insert(_h1$1, () => props.data.id, _mark$1);
		insert(_p$1, () => props.data.total, _mark$2);
		return _section$1;
	})();
}
var _tpl$1;
var init_receipt = __esmMin((() => {
	_tpl$1 = /*#__PURE__*/ template("<section class=\"receipt\"><h1>Receipt <!></h1><p>Total $<!></p></section>");
	Receipt.props = ["data"];
	Receipt.qp = 1;
}));
var routes_default = {
	"/": page(route("payments:0", () => Promise.resolve().then(() => (init_checkout(), checkout_exports))), { load: routeLoad("payments:0", void 0, 0) }),
	"/:id": page(route("payments:1", () => Promise.resolve().then(() => (init_receipt(), receipt_exports))), { load: routeLoad("payments:1", ({ params }) => ({
		id: params.id,
		total: 42
	}), 0) })
};
/** typed links, generated from the route table (`to.users.detail({ id })`) */
const to = {
	"checkout": () => `/`,
	"receipt": (p) => `/${encodeURIComponent(p.id)}`
};
export { routes_default as default, to };
