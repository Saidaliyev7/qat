import { A as signal, C as onCleanup, E as readNode, N as untrack, P as writeNode, S as notify, m as batch, p as Sig, v as effect } from "./chunk-4NUU2K3Y-I1nqaecc.mjs";
var RAW = /* @__PURE__ */ Symbol();
var KEYS = /* @__PURE__ */ Symbol();
var proxies = /* @__PURE__ */ new WeakMap();
var nodes = /* @__PURE__ */ new WeakMap();
var MUTATORS = /^(push|pop|shift|unshift|splice|sort|reverse|fill|copyWithin)$/;
var own = Object.hasOwn;
function node(t, key, value) {
	let m = nodes.get(t);
	m || nodes.set(t, m = /* @__PURE__ */ new Map());
	let n = m.get(key);
	n || m.set(key, n = new Sig(value));
	return n;
}
var touch = (t, key, value, force) => {
	const n = nodes.get(t)?.get(key);
	n && (key === KEYS || force ? (n.d = value, notify(n)) : writeNode(n, value));
};
var track = (t, key, value) => readNode(node(t, key, value));
var objects = {
	get(t, key, receiver) {
		if (key === RAW) return t;
		const v = Reflect.get(t, key, receiver);
		if (typeof key === "symbol") return v;
		if (typeof v === "function") return Array.isArray(t) && MUTATORS.test(key) ? function(...args) {
			let r;
			batch(() => r = untrack(() => v.apply(this, args)));
			return r;
		} : own(t, key) ? (track(t, key, v), v) : v;
		track(t, key, v);
		return deep(v);
	},
	set(t, key, value, receiver) {
		const v = raw(value);
		const had = own(t, key);
		const old = t[key];
		const len = t.length;
		const ok = Reflect.set(t, key, v, receiver);
		if (!had || !Object.is(old, v)) batch(() => {
			touch(t, key, v);
			for (let i = t.length; i < len; i++) touch(t, "" + i);
			len === void 0 || touch(t, "length", t.length);
			had || touch(t, KEYS);
		});
		return ok;
	},
	deleteProperty(t, key) {
		const had = own(t, key);
		const ok = Reflect.deleteProperty(t, key);
		had && batch(() => (touch(t, key), touch(t, KEYS)));
		return ok;
	},
	has(t, key) {
		typeof key === "symbol" || track(t, key, t[key]);
		return Reflect.has(t, key);
	},
	ownKeys(t) {
		Array.isArray(t) ? track(t, "length", t.length) : track(t, KEYS);
		return Reflect.ownKeys(t);
	}
};
function deep(value) {
	if (!value || typeof value !== "object" || Object.isFrozen(value) || value[RAW]) return value;
	const p = Object.getPrototypeOf(value);
	if (!Array.isArray(value) && p !== Object.prototype && p !== null) return value;
	let x = proxies.get(value);
	x || proxies.set(value, x = new Proxy(value, objects));
	return x;
}
function raw(value) {
	return value && value[RAW] || value;
}
var ATTRS = [
	"required",
	"min",
	"max",
	"step",
	"minLength",
	"maxLength",
	"pattern"
];
var FLAGS = [
	"valueMissing",
	"typeMismatch",
	"patternMismatch",
	"tooLong",
	"tooShort",
	"rangeUnderflow",
	"rangeOverflow",
	"stepMismatch",
	"badInput",
	"customError"
];
var server;
var serverForms = (fn) => void (server = fn);
function form(schema, options = {}) {
	const names = Object.keys(schema);
	const initial = () => Object.fromEntries(names.map((k) => [k, options.initial?.[k] ?? schema[k].value ?? (schema[k].type === "checkbox" ? false : schema[k].type === "number" ? void 0 : "")]));
	const values = deep(initial());
	const messages = deep(Object.fromEntries(names.map((k) => [k, ""])));
	const forced = deep({});
	const touched = deep(Object.fromEntries(names.map((k) => [k, false])));
	const attempted = signal(false);
	const submitting = signal(false);
	const els = /* @__PURE__ */ new Map();
	const bad = (k) => messages[k] || forced[k];
	const check = (name) => {
		const el = els.get(name);
		const rule = schema[name];
		if (!el) return;
		const custom = rule.validate?.(values[name], values);
		el.setCustomValidity(typeof custom === "string" ? custom : custom === false ? "invalid" : "");
		let msg = "";
		if (!el.validity.valid) {
			const m = rule.message;
			const flag = FLAGS.find((f) => el.validity[f]) ?? "";
			msg = typeof custom === "string" && el.validity.customError ? custom : typeof m === "string" ? m : m?.[flag] || el.validationMessage || "invalid";
		}
		messages[name] = msg;
		el.setAttribute("aria-invalid", String(!!bad(name)));
	};
	const self = {
		values,
		errors: new Proxy(messages, { get: (m, k) => forced[k] || (touched[k] || attempted() ? m[k] : "") }),
		touched,
		get valid() {
			return !names.some(bad);
		},
		get submitting() {
			return submitting();
		},
		field: (name) => (el) => {
			const rule = schema[name];
			els.set(name, el);
			const box = el.type === "checkbox";
			if (rule.type && el.localName == "input" && !el.getAttribute("type")) el.type = rule.type;
			el.name ||= name;
			for (const a of ATTRS) {
				const v = rule[a];
				if (v !== void 0 && v !== false) el.setAttribute(a.toLowerCase(), v instanceof RegExp ? v.source : v === true ? "" : String(v));
			}
			const read = () => el.type === "checkbox" ? el.checked : el.type === "number" ? el.valueAsNumber : el.value;
			const onInput = () => {
				const v = read();
				values[name] = typeof v === "number" && isNaN(v) ? void 0 : v;
				forced[name] = "";
			};
			const onBlur = () => touched[name] = true;
			if (box ? el.checked != el.defaultChecked : el.value != (el.defaultValue ?? el.value)) onInput();
			const type = box || el.tagName === "SELECT" ? "change" : "input";
			el.addEventListener(type, onInput);
			el.addEventListener("blur", onBlur);
			effect(() => {
				const v = values[name];
				if (box) el.checked = !!v;
				else if (read() !== v) el.value = v ?? "";
				for (const k of names) values[k];
				check(name);
			});
			onCleanup(() => {
				el.removeEventListener(type, onInput);
				el.removeEventListener("blur", onBlur);
				els.delete(name);
			});
		},
		submit: (handler) => (self.qh = handler, async (event) => {
			event?.preventDefault();
			if (submitting()) return;
			attempted.set(true);
			names.forEach(check);
			const first = names.find(bad);
			if (first) return els.get(first)?.focus();
			submitting.set(true);
			try {
				await handler(JSON.parse(JSON.stringify(raw(values))));
			} finally {
				submitting.set(false);
			}
		}),
		setError: (name, message) => void (forced[name] = message),
		reset() {
			Object.assign(values, initial());
			for (const k of names) touched[k] = false, forced[k] = "";
			attempted.set(false);
		}
	};
	server?.(self, schema, values, messages, forced, attempted, els);
	return self;
}
export { serverForms as n, form as t };
