var CLEAN = 0;
var CHECK = 1;
var DIRTY = 2;
var DISPOSED = 3;
var Sig = class {
	e;
	o;
	d;
	constructor(v) {
		this.d = v;
	}
};
var add = (a, x) => a ? a.length < 4 ? [...a, x] : (a.push(x), a) : [x];
var Owner = class {
	j;
	h;
	f;
	p;
	c = CLEAN;
	constructor(owner = CurrentOwner, attach = true) {
		this.j = owner;
		if (attach && owner) owner.h = add(owner.h, this);
	}
};
var COMPUTED = 0;
var EFFECT = 1;
var RENDER = 2;
var Computation = class extends Owner {
	e;
	o;
	g;
	l;
	d;
	r;
	m;
	constructor(fn, kind) {
		super();
		this.r = fn;
		this.m = kind;
		this.c = DIRTY;
	}
};
var CurrentOwner = null;
var Listener = null;
var Depth = 0;
var Queue = [];
var Flushing = false;
function link(s) {
	const l = Listener;
	const src = l.g;
	if (src && src[src.length - 1] === s) return;
	const i = src ? src.length : 0;
	l.g = add(src, s);
	l.l = add(l.l, s.e ? s.e.length : 0);
	s.e = add(s.e, l);
	s.o = add(s.o, i);
}
function unlink(n) {
	const src = n.g;
	for (let i = src.length - 1; i >= 0; i--) {
		const s = src[i];
		const obs = s.e;
		const slots = s.o;
		const idx = n.l[i];
		const last = obs.pop();
		const lastSlot = slots.pop();
		if (idx < obs.length) obs[idx] = last, slots[idx] = lastSlot, last.l[lastSlot] = idx;
	}
	n.g = n.l = null;
}
function mark(n, state) {
	if (n.c < state) {
		if (!n.c) {
			if (n.m) Queue.push(n);
			const obs = n.e;
			if (obs) for (let i = 0; i < obs.length; i++) mark(obs[i], CHECK);
		}
		n.c = state;
	}
}
function markAll(s) {
	const obs = s.e;
	if (obs) for (let i = 0; i < obs.length; i++) mark(obs[i], DIRTY);
}
var writeNode = (s, v) => {
	if (!Object.is(s.d, v)) s.d = v, notify(s);
};
function notify(s) {
	if (s.e && s.e.length) batch(() => markAll(s));
}
function readNode(s) {
	if (s.c) update(s);
	if (Listener) link(s);
	return s.d;
}
function update(n) {
	if (n.c === CHECK) try {
		for (const s of n.g) {
			if (s.c) update(s);
			if (n.c === DIRTY) break;
		}
	} catch {
		n.c = DIRTY;
	}
	if (n.c === DIRTY) run(n);
	else if (n.c === CHECK) n.c = CLEAN;
}
function run(n) {
	clean(n);
	const o = CurrentOwner;
	const l = Listener;
	CurrentOwner = Listener = n;
	n.c = CLEAN;
	try {
		const v = n.r(n.d);
		if (n.m === RENDER) n.d = v;
		else if (n.m) typeof v === "function" && (n.f = add(n.f, v));
		else if (!Object.is(v, n.d)) n.d = v, markAll(n);
	} catch (e) {
		if (!n.m) throw n.c = DIRTY, e;
		handleError(e, n);
	} finally {
		CurrentOwner = o;
		Listener = l;
	}
}
function clean(n) {
	if (n.g) unlink(n);
	const owned = n.h;
	const cleanups = n.f;
	n.h = n.f = null;
	if (owned) for (let i = owned.length - 1; i >= 0; i--) dispose(owned[i]);
	if (cleanups) for (let i = cleanups.length - 1; i >= 0; i--) cleanups[i]();
}
function dispose(n) {
	if (n.c !== DISPOSED) clean(n), n.c = DISPOSED, n.p = null;
}
var stale = (n) => n.c === CHECK || n.c === DIRTY;
function runTop(n) {
	const chain = [n];
	for (let o = n.j; o; o = o.j) if (stale(o)) chain.push(o);
	for (let i = chain.length - 1; i >= 0; i--) if (stale(chain[i])) update(chain[i]);
}
function flush() {
	if (Flushing) return;
	Flushing = true;
	let error;
	for (let i = 0; i < Queue.length; i++) try {
		stale(Queue[i]) && runTop(Queue[i]);
	} catch (e) {
		error ||= [e];
	}
	Queue = [];
	Flushing = false;
	if (error) throw error[0];
}
var ERROR = /* @__PURE__ */ Symbol();
function lookup(token, o) {
	for (; o; o = o.j) if (o.p?.has(token)) return o.p.get(token);
}
function handleError(e, owner) {
	const h = lookup(ERROR, owner);
	if (h) return h(e);
	RootHandler?.(e);
	console.error(e);
}
var RootHandler;
function provide(token, value) {
	CurrentOwner && (CurrentOwner.p ||= /* @__PURE__ */ new Map()).set(token, value);
	return value;
}
function inject(token, fallback) {
	const v = lookup(token, CurrentOwner);
	return v === void 0 ? fallback : v;
}
var SIG = /* @__PURE__ */ Symbol.for("qat");
function signal(initial) {
	const node = new Sig(initial);
	const s = (() => {
		if (Listener) link(node);
		return node.d;
	});
	s.set = (v) => writeNode(node, v);
	s.update = (fn) => writeNode(node, fn(node.d));
	s[SIG] = node;
	return s;
}
function u(x) {
	return typeof x === "function" && x[SIG] ? x() : x;
}
function computed(fn) {
	const node = new Computation(fn, COMPUTED);
	const c = (() => readNode(node));
	c[SIG] = node;
	return c;
}
function renderEffect(fn, init) {
	const node = new Computation(fn, RENDER);
	node.d = init;
	run(node);
	if (!node.g && !node.h && !node.f) {
		const o = node.j?.h;
		o && o[o.length - 1] === node && o.pop();
	}
	return node;
}
function effect(fn) {
	const node = new Computation(fn, EFFECT);
	Hooks && Effects ? Effects.push(node) : run(node);
	return () => dispose(node);
}
function untrack(fn) {
	const l = Listener;
	Listener = null;
	try {
		return fn();
	} finally {
		Listener = l;
	}
}
function batch(fn) {
	Depth++;
	try {
		fn();
	} finally {
		--Depth || flush();
	}
}
function root(fn) {
	const o = new Owner(CurrentOwner, false);
	return runWithOwner(o, () => fn(() => dispose(o)));
}
function onCleanup(fn) {
	CurrentOwner && (CurrentOwner.f = add(CurrentOwner.f, fn));
}
function swapOwner(o) {
	const p = CurrentOwner;
	CurrentOwner = o;
	return p;
}
function getOwner() {
	return CurrentOwner;
}
function runWithOwner(owner, fn) {
	const o = CurrentOwner;
	CurrentOwner = owner;
	try {
		return untrack(fn);
	} finally {
		CurrentOwner = o;
	}
}
var Hooks = null;
var Mounts = null;
var Effects = null;
function onMount(fn) {
	const o = CurrentOwner;
	const hook = () => runWithOwner(o, () => {
		try {
			const c = fn();
			typeof c === "function" && onCleanup(c);
		} catch (e) {
			handleError(e, o);
		}
	});
	(Hooks || Mounts)?.push(hook) ?? hook();
}
function mountScope(fn) {
	if (Mounts) return fn();
	const m = Mounts = [];
	const e = Effects = [];
	let r;
	try {
		r = fn();
	} finally {
		Mounts = Effects = null;
	}
	batch(() => {
		m.forEach((h) => h());
		e.forEach((x) => x.c === DIRTY && runTop(x));
	});
	return r;
}
function component(Comp, props) {
	return mountScope(() => {
		const prev = Hooks;
		const hooks = Hooks = [];
		try {
			const r = runWithOwner(new Owner(), () => Comp(props || {}));
			if (r?.then) throw Error("async");
			Mounts.push(...hooks);
			return r;
		} finally {
			Hooks = prev;
		}
	});
}
var delegated = /* @__PURE__ */ new Set();
function handle(h, self, e) {
	try {
		h.call(self, e)?.catch?.((x) => handleError(x, null));
	} catch (x) {
		handleError(x, null);
	}
}
function dispatch(e) {
	let node;
	Object.defineProperty(e, "currentTarget", {
		configurable: true,
		get: () => node
	});
	for (node of e.composedPath()) {
		const h = node["$$" + e.type];
		if (h && !node.disabled) {
			handle(h, node, e);
			if (e.cancelBubble) break;
		}
	}
}
var R = {
	template(html, svg) {
		const t = document.createElement("template");
		t.innerHTML = svg ? `<svg>${html}</svg>` : html;
		const c = svg ? t.content.firstChild : t.content;
		const node = c.childNodes.length === 1 ? c.firstChild : c;
		return () => node.cloneNode(true);
	},
	text: (v) => document.createTextNode(v),
	comment: () => document.createComment(""),
	fragment: () => document.createDocumentFragment(),
	insert: (p, n, b) => p.insertBefore(n, b),
	remove: (n) => n.remove(),
	setText: (n, v) => n.data = v,
	setAttribute: (el, k, v) => v == null ? el.removeAttribute(k) : el.setAttribute(k, v),
	setProperty: (el, k, v) => el[k] = v,
	setClass: (el, k, on) => el.classList.toggle(k, on),
	setStyle: (el, k, v) => el.style[v == null ? "removeProperty" : "setProperty"](k, v),
	listen: (el, k, fn, o) => el.addEventListener(k, fn, o),
	delegate: (k) => delegated.has(k) || (delegated.add(k), document.addEventListener(k, dispatch))
};
function setRenderer(r) {
	R = r;
}
function toNodes(v, out = []) {
	if (typeof v === "function") out.push(dynamic(v));
	else if (Array.isArray(v)) for (const x of v) toNodes(x, out);
	else if (v != null && typeof v !== "boolean") out.push(typeof v === "object" ? v : R.text(v));
	return out;
}
function fill(before, v) {
	for (const n of toNodes(v)) R.insert(before.parentNode, n, before);
}
function span(a, b, out = []) {
	for (let n = a; n; n = n.nextSibling) if (out.push(n), n === b) break;
	return out;
}
var between = (start, end) => start.nextSibling === end ? [] : span(start.nextSibling, end.previousSibling);
function clear(start, end) {
	removeNodes(between(start, end));
}
function removeNodes(nodes) {
	for (const n of nodes) {
		const leave = n.$$leave;
		n.$$leave = null;
		leave ? leave(() => R.remove(n)) : R.remove(n);
	}
}
function range() {
	const f = R.fragment();
	const s = R.comment();
	const e = R.comment();
	R.insert(f, s, null);
	R.insert(f, e, null);
	return [
		s,
		e,
		f
	];
}
function bind(start, end, fn) {
	renderEffect(() => mountScope(() => {
		const v = fn();
		const t = start.nextSibling;
		if ((typeof v === "string" || typeof v === "number") && t.nodeType === 3 && t.nextSibling === end) return t.data !== "" + v && R.setText(t, "" + v);
		clear(start, end);
		fill(end, v);
	}));
}
function insert(parent, value, marker) {
	if (marker) return fill(marker, value);
	if (typeof value !== "function") return void toNodes(value).forEach((n) => R.insert(parent, n, null));
	renderEffect(() => mountScope(() => {
		const v = value();
		const t = parent.firstChild;
		if ((typeof v === "string" || typeof v === "number") && t && !t.nextSibling && t.nodeType === 3) return t.data !== "" + v && R.setText(t, "" + v);
		t && removeNodes(span(t, null));
		for (const n of toNodes(v)) R.insert(parent, n, null);
	}));
}
function dynamic(fn) {
	const [s, e, f] = range();
	bind(s, e, fn);
	return f;
}
export { signal as A, onCleanup as C, renderEffect as D, readNode as E, u as M, untrack as N, root as O, writeNode as P, notify as S, provide as T, dispose as _, handle as a, inject as b, removeNodes as c, toNodes as d, Owner as f, computed as g, component as h, fill as i, swapOwner as j, runWithOwner as k, setRenderer as l, batch as m, clear as n, insert as o, Sig as p, dynamic as r, range as s, R as t, span as u, effect as v, onMount as w, mountScope as x, getOwner as y };
