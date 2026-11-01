import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { extname, join, normalize, sep } from "node:path";
import { gzipSync } from "node:zlib";
import { readFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
var __defProp$1 = Object.defineProperty;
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
	for (var name in all) __defProp$1(target, name, {
		get: all[name],
		enumerable: true
	});
	if (!no_symbols) __defProp$1(target, Symbol.toStringTag, { value: "Module" });
	return target;
};
function setProp(el, k, v) {
	if (el.nodeType !== 1) return void (el[k] = v);
	if (k === "textContent" || k === "innerText") return void (el.textContent = v == null ? "" : String(v));
	if (k === "innerHTML") return void (el.innerHTML = String(v ?? ""));
	if (k === "value" || k === "defaultValue") {
		if (el.localName === "textarea") el.textContent = v == null ? "" : String(v);
		else if (el.localName === "select") for (const o of el.querySelectorAll("option")) (o.getAttribute("value") ?? o.textContent) === String(v) ? o.setAttribute("selected", "") : o.removeAttribute("selected");
		else v == null ? el.removeAttribute("value") : el.setAttribute("value", String(v));
		el.x = v;
		return;
	}
	const a = ATTR[k] ?? (SAME.has(k) ? k : null);
	if (a) {
		if (typeof v === "boolean" && a !== "spellcheck" && a !== "draggable" && a !== "contenteditable") v ? el.setAttribute(a, "") : el.removeAttribute(a);
		else v == null ? el.removeAttribute(a) : el.setAttribute(a, String(v));
	}
	el[k] = v;
}
function parse(html, svg = false) {
	const root = new SNode(11);
	let cur = root;
	let i = 0;
	const n = html.length;
	const open = (el) => {
		if (el.localName === "tr" && cur.localName === "table") {
			const tb = new SNode(1, "tbody");
			cur.appendChild(tb);
			cur = tb;
		}
		cur.appendChild(el);
	};
	while (i < n) {
		if (html[i] === "<") {
			if (html.startsWith("<!--", i)) {
				const end = html.indexOf("-->", i + 4);
				const stop2 = end < 0 ? n : end;
				cur.appendChild(comment(html.slice(i + 4, stop2)));
				i = stop2 + 3;
				continue;
			}
			if (html[i + 1] === "!" || html[i + 1] === "?") {
				const end = html.indexOf(">", i);
				const body = html.slice(i + 2, end < 0 ? n : end);
				if (!/^doctype/i.test(body)) cur.appendChild(comment(body.replace(/^-*|-*$/g, "")));
				i = (end < 0 ? n : end) + 1;
				continue;
			}
			if (html[i + 1] === "/") {
				const end = html.indexOf(">", i);
				const name = html.slice(i + 2, end).trim();
				const lname = cur.b ? name : name.toLowerCase();
				for (let p = cur; p && p !== root; p = p.parentNode) if (p.localName === lname) {
					cur = p.parentNode;
					break;
				}
				if (cur.localName === "tbody" && lname === "table") cur = cur.parentNode.parentNode ?? root;
				i = end + 1;
				continue;
			}
			const m = /^<([a-zA-Z][\w:-]*)/.exec(html.slice(i, i + 64));
			if (m) {
				const inSvg = svg || cur.b || m[1].toLowerCase() === "svg";
				const name = inSvg ? m[1] : m[1].toLowerCase();
				const el = new SNode(1, name);
				if (inSvg) el.b = true;
				i += m[0].length;
				for (;;) {
					while (i < n && /\s/.test(html[i])) i++;
					if (html[i] === ">" || html.startsWith("/>", i) || i >= n) break;
					const a = /^[^\s=>/]+/.exec(html.slice(i));
					if (!a) {
						i++;
						continue;
					}
					i += a[0].length;
					let v = "";
					while (i < n && /\s/.test(html[i])) i++;
					if (html[i] === "=") {
						i++;
						while (i < n && /\s/.test(html[i])) i++;
						const q = html[i];
						if (q === "\"" || q === "'") {
							const end = html.indexOf(q, i + 1);
							v = html.slice(i + 1, end);
							i = end + 1;
						} else {
							const u = /^[^\s>]+/.exec(html.slice(i))[0];
							v = u;
							i += u.length;
						}
					}
					el.hasAttribute(a[0]) || el.setAttribute(inSvg ? a[0] : a[0].toLowerCase(), decode(v));
				}
				const selfClose = html.startsWith("/>", i);
				i += selfClose ? 2 : 1;
				open(el);
				if (VOID.has(name) || selfClose && inSvg) continue;
				if (RAW$1.has(name) || RCDATA.has(name)) {
					const end = html.toLowerCase().indexOf(`</${name}`, i);
					const body = html.slice(i, end < 0 ? n : end);
					if (body) el.appendChild(text(RAW$1.has(name) ? body : decode(body)));
					i = end < 0 ? n : html.indexOf(">", end) + 1;
					continue;
				}
				cur = el;
				continue;
			}
		}
		const next = html.indexOf("<", i + 1);
		const stop = next < 0 ? n : next;
		const t = decode(html.slice(i, stop));
		if (cur.lastChild?.nodeType === TEXT) cur.lastChild.data += t;
		else cur.appendChild(text(t));
		i = stop;
	}
	return root;
}
function serialize(node, raw = false) {
	if (node.f || node.g) {
		const q = node.f;
		const end = node.g;
		node.f = node.g = void 0;
		const s2 = (q ? `<!--q:${q.join(":")}-->` : "") + serialize(node, raw) + (end ? "<!--/q-->" : "");
		node.f = q;
		node.g = end;
		return s2;
	}
	if (node.j != null) return node.j;
	switch (node.nodeType) {
		case TEXT: return raw ? node.data : (node.i ? "<!--,-->" : "") + escText(node.data);
		case 8: return `<!--${node.e ?? node.data}-->`;
		case 11: {
			let s2 = "";
			for (let c = node.firstChild; c; c = c.nextSibling) s2 += serialize(c, raw);
			return s2;
		}
	}
	const tag = node.localName;
	let s = `<${tag}${attrs(node)}>`;
	const inner = hook?.(node);
	if (inner !== void 0) s += inner;
	if (VOID.has(tag) && !node.b) return s;
	const r = RAW$1.has(tag) || RCDATA.has(tag);
	for (let c = node.firstChild; c; c = c.nextSibling) s += r ? RAW$1.has(tag) ? c.data : escText(c.textContent) : serialize(c);
	return s + `</${tag}>`;
}
function matches(el, sel) {
	return sel.split(",").some((part) => {
		const s = part.trim();
		const re = /([#.]?)([\w-]+)|\[([\w-]+)(?:=["']?([^"'\]]*)["']?)?\]/g;
		let m;
		let any = false;
		while (m = re.exec(s)) {
			any = true;
			if (m[3]) {
				const v = el.getAttribute(m[3]);
				if (v === null || m[4] !== void 0 && v !== m[4]) return false;
			} else if (m[1] === "#") {
				if (el.getAttribute("id") !== m[2]) return false;
			} else if (m[1] === ".") {
				if (!el.classList.contains(m[2])) return false;
			} else if (el.localName !== m[2].toLowerCase()) return false;
		}
		return any;
	});
}
var TEXT, VOID, RAW$1, RCDATA, ATTR, SAME, ClassList, Style, SNode, text, comment, ENT, decode, escText, escAttr, hook, setElementHook, attrs;
var init_chunk_X6DDIY5S = __esmMin((() => {
	TEXT = 3;
	VOID = /* @__PURE__ */ new Set([
		"area",
		"base",
		"br",
		"col",
		"embed",
		"hr",
		"img",
		"input",
		"link",
		"meta",
		"param",
		"source",
		"track",
		"wbr"
	]);
	RAW$1 = /* @__PURE__ */ new Set(["script", "style"]);
	RCDATA = /* @__PURE__ */ new Set(["textarea", "title"]);
	ATTR = {
		className: "class",
		htmlFor: "for",
		tabIndex: "tabindex",
		readOnly: "readonly",
		noValidate: "novalidate",
		autofocus: "autofocus",
		maxLength: "maxlength",
		minLength: "minlength",
		colSpan: "colspan",
		rowSpan: "rowspan",
		contentEditable: "contenteditable",
		spellcheck: "spellcheck",
		ariaLabel: "aria-label"
	};
	SAME = /* @__PURE__ */ new Set([
		"id",
		"title",
		"lang",
		"dir",
		"hidden",
		"checked",
		"selected",
		"disabled",
		"required",
		"multiple",
		"open",
		"name",
		"type",
		"placeholder",
		"href",
		"src",
		"alt",
		"min",
		"max",
		"step",
		"pattern",
		"role",
		"download",
		"target",
		"rel",
		"width",
		"height",
		"loading",
		"draggable",
		"inert",
		"autocomplete",
		"accept",
		"action",
		"method"
	]);
	ClassList = class {
		constructor(el) {
			this.el = el;
		}
		el;
		get list() {
			return (this.el.getAttribute("class") ?? "").split(/\s+/).filter(Boolean);
		}
		set(l) {
			l.length ? this.el.setAttribute("class", l.join(" ")) : this.el.removeAttribute("class");
		}
		contains(c) {
			return this.list.includes(c);
		}
		add(...cs) {
			const l = this.list;
			for (const c of cs) l.includes(c) || l.push(c);
			this.set(l);
		}
		remove(...cs) {
			this.set(this.list.filter((c) => !cs.includes(c)));
		}
		toggle(c, force) {
			const on = force ?? !this.contains(c);
			on ? this.add(c) : this.remove(c);
			return on;
		}
	};
	Style = class {
		c = /* @__PURE__ */ new Map();
		get cssText() {
			return [...this.c].map(([k, v]) => `${k}: ${v};`).join(" ");
		}
		set cssText(s) {
			this.c.clear();
			for (const d of String(s ?? "").split(";")) {
				const i = d.indexOf(":");
				if (i > 0) this.c.set(d.slice(0, i).trim(), d.slice(i + 1).trim());
			}
		}
		setProperty(k, v) {
			v == null || v === "" ? this.c.delete(k) : this.c.set(k, String(v));
		}
		removeProperty(k) {
			this.c.delete(k);
		}
		getPropertyValue(k) {
			return this.c.get(k) ?? "";
		}
	};
	SNode = class _SNode {
		nodeType;
		parentNode = null;
		firstChild = null;
		lastChild = null;
		nextSibling = null;
		previousSibling = null;
		/** element: lowercase tag (case kept inside svg) */
		localName = "";
		/** text and comments */
		data = "";
		/** comment: the protocol tag it is written with ('[', ']', '|'; '' for a template marker) */
		e;
		/** a text node created by the runtime (`text()`): written after a `,` marker */
		i;
		a;
		b;
		o;
		q;
		constructor(type, name = "") {
			this.nodeType = type;
			this.localName = name;
		}
		get tagName() {
			return this.b ? this.localName : this.localName.toUpperCase();
		}
		get nodeName() {
			return this.nodeType === 1 ? this.tagName : this.nodeType === TEXT ? "#text" : this.nodeType === 8 ? "#comment" : "#document-fragment";
		}
		get childNodes() {
			const out = [];
			for (let n = this.firstChild; n; n = n.nextSibling) out.push(n);
			return out;
		}
		get children() {
			return this.childNodes.filter((n) => n.nodeType === 1);
		}
		get isConnected() {
			let n = this;
			while (n.parentNode) n = n.parentNode;
			return !!n.t;
		}
		get style() {
			return this.o ??= new Style();
		}
		get classList() {
			return this.q ??= new ClassList(this);
		}
		get className() {
			return this.getAttribute("class") ?? "";
		}
		set className(v) {
			this.setAttribute("class", v);
		}
		get id() {
			return this.getAttribute("id") ?? "";
		}
		set id(v) {
			this.setAttribute("id", v);
		}
		get textContent() {
			if (this.nodeType === TEXT || this.nodeType === 8) return this.data;
			let s = "";
			for (let n = this.firstChild; n; n = n.nextSibling) if (n.nodeType !== 8) s += n.textContent;
			return s;
		}
		set textContent(v) {
			if (this.nodeType === TEXT || this.nodeType === 8) {
				this.data = String(v);
				return;
			}
			while (this.firstChild) this.removeChild(this.firstChild);
			if (v != null && v !== "") this.appendChild(text(String(v)));
		}
		set innerHTML(v) {
			while (this.firstChild) this.removeChild(this.firstChild);
			this.appendChild(parse(String(v ?? ""), this.b));
		}
		get innerHTML() {
			let s = "";
			for (let n = this.firstChild; n; n = n.nextSibling) s += serialize(n);
			return s;
		}
		get outerHTML() {
			return serialize(this);
		}
		getAttribute(k) {
			return this.a?.get(k) ?? null;
		}
		hasAttribute(k) {
			return !!this.a?.has(k);
		}
		setAttribute(k, v) {
			(this.a ??= /* @__PURE__ */ new Map()).set(k, String(v));
		}
		removeAttribute(k) {
			this.a?.delete(k);
		}
		getAttributeNames() {
			return [...this.a?.keys() ?? []];
		}
		/** insert `n` (a fragment: its children) before `ref` (null: at the end) */
		insertBefore(n, ref) {
			if (n.nodeType === 11) {
				for (const c of n.childNodes) this.insertBefore(c, ref);
				return n;
			}
			if (n === ref) return n;
			n.parentNode?.removeChild(n);
			const prev = ref ? ref.previousSibling : this.lastChild;
			n.parentNode = this;
			n.previousSibling = prev;
			n.nextSibling = ref;
			prev ? prev.nextSibling = n : this.firstChild = n;
			ref ? ref.previousSibling = n : this.lastChild = n;
			return n;
		}
		appendChild(n) {
			return this.insertBefore(n, null);
		}
		append(...ns) {
			for (const n of ns) this.appendChild(typeof n === "string" ? text(n) : n);
		}
		removeChild(n) {
			n.previousSibling ? n.previousSibling.nextSibling = n.nextSibling : this.firstChild = n.nextSibling;
			n.nextSibling ? n.nextSibling.previousSibling = n.previousSibling : this.lastChild = n.previousSibling;
			n.parentNode = n.previousSibling = n.nextSibling = null;
			return n;
		}
		remove() {
			this.parentNode?.removeChild(this);
		}
		replaceChildren(...ns) {
			while (this.firstChild) this.removeChild(this.firstChild);
			this.append(...ns);
		}
		cloneNode(deep) {
			const c = new _SNode(this.nodeType, this.localName);
			c.data = this.data;
			c.b = this.b;
			if (this.a) c.a = new Map(this.a);
			if (deep) for (let n = this.firstChild; n; n = n.nextSibling) c.appendChild(n.cloneNode(true));
			return c;
		}
		/** delegated-event and listener handlers: what makes an element interactive */
		get interactive() {
			if (this.u) return true;
			for (const k in this) if (k.startsWith("$$") && this[k]) return true;
			return false;
		}
		addEventListener(name) {
			(this.u ??= []).push(name);
		}
		removeEventListener() {}
		dispatchEvent() {
			return true;
		}
		focus() {}
		blur() {}
		closest(sel) {
			for (let n = this; n; n = n.parentNode) if (n.nodeType === 1 && matches(n, sel)) return n;
			return null;
		}
		matches(sel) {
			return matches(this, sel);
		}
		querySelectorAll(sel) {
			const out = [];
			const walk = (n) => {
				for (let c = n.firstChild; c; c = c.nextSibling) if (c.nodeType === 1) matches(c, sel) && out.push(c), walk(c);
			};
			walk(this);
			return out;
		}
		querySelector(sel) {
			return this.querySelectorAll(sel)[0] ?? null;
		}
	};
	text = (v) => Object.assign(new SNode(TEXT), { data: v });
	comment = (v = "") => Object.assign(new SNode(8), { data: v });
	ENT = {
		amp: "&",
		lt: "<",
		gt: ">",
		quot: "\"",
		apos: "'",
		nbsp: "\xA0",
		copy: "©",
		reg: "®",
		hellip: "…",
		mdash: "—",
		ndash: "–",
		middot: "·",
		times: "×",
		rarr: "→",
		larr: "←",
		laquo: "«",
		raquo: "»",
		bull: "•",
		euro: "€"
	};
	decode = (s) => s.indexOf("&") < 0 ? s : s.replace(/&(#x[\da-f]+|#\d+|\w+);/gi, (m, e) => e[0] === "#" ? String.fromCodePoint(e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : +e.slice(1)) : ENT[e] ?? m);
	escText = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/ /g, "&nbsp;");
	escAttr = (s) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;");
	setElementHook = (h) => hook = h;
	attrs = (el) => {
		let s = "";
		if (el.a) {
			for (const [k, v] of el.a) if (k !== "style") s += v === "" ? ` ${k}` : ` ${k}="${escAttr(v)}"`;
		}
		return s;
	};
}));
function context(url, request) {
	return {
		url,
		request,
		route: null,
		n: 0,
		loads: [],
		head: [],
		instances: [],
		stack: [],
		css: /* @__PURE__ */ new Map(),
		errors: []
	};
}
var ext, cur$1, current, setCurrent;
var init_chunk_MJDSTDO6 = __esmMin((() => {
	ext = {};
	cur$1 = null;
	current = () => cur$1;
	setCurrent = (c) => (cur$1 = c, c);
}));
var __defProp, __export;
var init_chunk_MLKGABMK = __esmMin((() => {
	__defProp = Object.defineProperty;
	__export = (target, all) => {
		for (var name in all) __defProp(target, name, {
			get: all[name],
			enumerable: true
		});
	};
}));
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
	if (n.c === DIRTY) run$1(n);
	else if (n.c === CHECK) n.c = CLEAN;
}
function run$1(n) {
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
function lookup$1(token, o) {
	for (; o; o = o.j) if (o.p?.has(token)) return o.p.get(token);
}
function handleError(e, owner) {
	const h = lookup$1(ERROR, owner);
	if (h) return h(e);
	RootHandler?.(e);
	console.error(e);
}
function onError(fn) {
	RootHandler = fn;
}
function catchErrors(owner, fn) {
	runWithOwner(owner, () => provide(ERROR, fn));
}
function provide(token, value) {
	CurrentOwner && (CurrentOwner.p ||= /* @__PURE__ */ new Map()).set(token, value);
	return value;
}
function inject(token, fallback) {
	const v = lookup$1(token, CurrentOwner);
	return v === void 0 ? fallback : v;
}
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
	run$1(node);
	if (!node.g && !node.h && !node.f) {
		const o = node.j?.h;
		o && o[o.length - 1] === node && o.pop();
	}
	return node;
}
function effect(fn) {
	const node = new Computation(fn, EFFECT);
	Hooks && Effects ? Effects.push(node) : run$1(node);
	return () => dispose(node);
}
function watch(src, fn) {
	const first = {};
	const node = renderEffect((prev) => {
		const now = src();
		prev === first || Object.is(now, prev) || untrack(() => fn(now, prev));
		return now;
	}, first);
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
function component$1(Comp, props) {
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
var CLEAN, CHECK, DIRTY, DISPOSED, Sig, add, Owner, COMPUTED, EFFECT, RENDER, Computation, CurrentOwner, Listener, Depth, Queue, Flushing, writeNode, stale, ERROR, RootHandler, SIG, Hooks, Mounts, Effects;
var init_chunk_2MMJ2SZG = __esmMin((() => {
	CLEAN = 0;
	CHECK = 1;
	DIRTY = 2;
	DISPOSED = 3;
	Sig = class {
		e;
		o;
		d;
		constructor(v) {
			this.d = v;
		}
	};
	add = (a, x) => a ? a.length < 4 ? [...a, x] : (a.push(x), a) : [x];
	Owner = class {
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
	COMPUTED = 0;
	EFFECT = 1;
	RENDER = 2;
	Computation = class extends Owner {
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
	CurrentOwner = null;
	Listener = null;
	Depth = 0;
	Queue = [];
	Flushing = false;
	writeNode = (s, v) => {
		if (!Object.is(s.d, v)) s.d = v, notify(s);
	};
	stale = (n) => n.c === CHECK || n.c === DIRTY;
	ERROR = /* @__PURE__ */ Symbol();
	SIG = /* @__PURE__ */ Symbol.for("qat");
	Hooks = null;
	Mounts = null;
	Effects = null;
}));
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
var delegated, dom, R, between;
var init_chunk_4NUU2K3Y = __esmMin((() => {
	init_chunk_2MMJ2SZG();
	delegated = /* @__PURE__ */ new Set();
	dom = {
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
	R = dom;
	between = (start, end) => start.nextSibling === end ? [] : span(start.nextSibling, end.previousSibling);
}));
function render(fn, container, options) {
	return root((d) => {
		const [s, e, f] = range();
		const o = getOwner();
		options?.onError && catchErrors(o, options.onError);
		try {
			mountScope(() => {
				fill(e, fn());
				R.insert(container, f, null);
			});
		} catch (x) {
			handleError(x, o);
		}
		return () => {
			d();
			removeNodes(span(s, e));
		};
	});
}
var init_chunk_BNWERIAG = __esmMin((() => {
	init_chunk_4NUU2K3Y();
	init_chunk_2MMJ2SZG();
}));
var dist_exports$1 = /* @__PURE__ */ __exportAll({
	SIG: () => SIG,
	attr: () => attr,
	batch: () => batch,
	branch: () => branch,
	component: () => component$1,
	computed: () => computed,
	dom: () => dom,
	dynamic: () => dynamic,
	effect: () => effect,
	getOwner: () => getOwner,
	inject: () => inject,
	insert: () => insert,
	list: () => list,
	on: () => on,
	onCleanup: () => onCleanup,
	onError: () => onError,
	onMount: () => onMount,
	prop: () => prop,
	provide: () => provide,
	render: () => render,
	report: () => handleError,
	root: () => root,
	runWithOwner: () => runWithOwner,
	selector: () => selector,
	setRenderer: () => setRenderer,
	signal: () => signal,
	style: () => style,
	template: () => template,
	toggleClass: () => toggleClass,
	u: () => u,
	untrack: () => untrack,
	watch: () => watch
});
function branch(select, branches) {
	const [s, e, f] = range();
	const index = computed(select);
	renderEffect(() => {
		const fn = branches[index()];
		untrack(() => mountScope(() => {
			clear(s, e);
			fn && runWithOwner(new Owner(), () => fill(e, fn()));
		}));
	});
	return f;
}
function bindValue(fn, write) {
	typeof fn == "function" ? renderEffect(write, NONE) : write(NONE);
}
function attr(el, name, fn) {
	bindValue(fn, (prev, v = val(fn)) => (v !== prev && R.setAttribute(el, name, str(v)), v));
}
function prop(el, name, fn) {
	bindValue(fn, (prev, v = val(fn)) => (v !== prev && R.setProperty(el, name, v), v));
}
function toggleClass(el, name, fn) {
	bindValue(fn, (prev, v = val(fn)) => {
		v = v ? typeof v == "string" ? name + "-" + v : name : "";
		v !== prev && (prev[0] && R.setClass(el, prev, false), v && R.setClass(el, v, true));
		return v;
	});
}
function style(el, name, fn) {
	bindValue(fn, (prev, v = val(fn)) => (v !== prev && R.setStyle(el, name, str(v)), v));
}
function lis(a) {
	const p = new Int32Array(a.length);
	const r = [];
	for (let i = 0; i < a.length; i++) {
		const v = a[i];
		if (v < 0) continue;
		let lo = 0;
		let hi = r.length;
		while (lo < hi) {
			const m = lo + hi >> 1;
			a[r[m]] < v ? lo = m + 1 : hi = m;
		}
		p[i] = lo ? r[lo - 1] : -1;
		r[lo] = i;
	}
	for (let k = r.length, i = r[k - 1]; k--; i = p[i]) r[k] = i;
	return r;
}
function insertRow(parent, row, before) {
	if (row.a === row.b) R.insert(parent, row.a, before);
	else for (const x of span(row.a, row.b)) R.insert(parent, x, before);
}
function list(each, map, key) {
	const [start, end, f] = range();
	const withIndex = map.length > 1;
	let rows = [];
	onCleanup(() => rows.forEach(dispose));
	function create(item, k, idx) {
		const row = new Row(k);
		const prev = swapOwner(row);
		try {
			let arg = item;
			let index;
			if (key) {
				const s = signal(item);
				row.v = s.set;
				arg = s;
			}
			if (withIndex) {
				const s = signal(idx);
				row.i = s.set;
				index = s;
			}
			const r = map(arg, index);
			if (r && r.nodeType && r.nodeType !== 11) row.a = row.b = r;
			else {
				const frag = R.fragment();
				R.insert(frag, row.a = R.comment(), null);
				for (const x of toNodes(r)) R.insert(frag, x, null);
				row.b = frag.lastChild;
			}
		} finally {
			swapOwner(prev);
		}
		return row;
	}
	function append(items, keys, from, to, out, before) {
		for (let i = from; i <= to; i++) insertRow(before.parentNode, out[i] = create(items[i], keys[i], i), before);
	}
	function clearAll(parent) {
		if (parent.firstChild === start && parent.lastChild === end && parent.nodeType === 1) {
			R.setProperty(parent, "textContent", "");
			R.insert(parent, start, null);
			R.insert(parent, end, null);
		} else clear(start, end);
	}
	renderEffect(() => {
		const vals = Array.from(each() || []);
		const keys = key ? vals.map(key) : vals;
		untrack(() => mountScope(() => reconcile(vals, keys)));
	});
	function reconcile(items, keys) {
		const parent = end.parentNode;
		const old = rows;
		const n = items.length;
		const o = old.length;
		const next = rows = new Array(n);
		let s = 0;
		let oEnd = o - 1;
		let nEnd = n - 1;
		for (;;) if (s <= oEnd && s <= nEnd && old[s].k === keys[s]) next[s] = old[s++];
		else if (s <= oEnd && s <= nEnd && old[oEnd].k === keys[nEnd]) next[nEnd--] = old[oEnd--];
		else if (s < oEnd && s < nEnd && old[s].k === keys[nEnd] && old[oEnd].k === keys[s]) {
			const a = old[s];
			const b = old[oEnd--];
			const after = b.b.nextSibling;
			insertRow(parent, b, a.a);
			insertRow(parent, a, after);
			next[s++] = b;
			next[nEnd--] = a;
		} else break;
		const len = nEnd - s + 1;
		if (len > 0 || s <= oEnd) {
			const index = /* @__PURE__ */ new Map();
			const sources = new Int32Array(len > 0 ? len : 0).fill(-1);
			const removed = [];
			let moved = false;
			let last = 0;
			let reused = 0;
			if (o) for (let i = s; i <= nEnd; i++) index.set(keys[i], i);
			for (let i = s; i <= oEnd; i++) {
				const row = old[i];
				const j = index.get(row.k);
				if (j === void 0 || next[j]) dispose(row), span(row.a, row.b, removed);
				else next[j] = row, sources[j - s] = i, reused++, j < last ? moved = true : last = j;
			}
			if (!reused && !s && oEnd === o - 1) {
				clearAll(parent);
				append(items, keys, 0, n - 1, next, end);
				return;
			}
			removeNodes(removed);
			for (let j = 0; j < len; j++) if (sources[j] < 0) next[s + j] = create(items[s + j], keys[s + j], s + j);
			const stay = moved ? lis(sources) : [];
			let k = stay.length - 1;
			let after = nEnd + 1 < n ? next[nEnd + 1].a : end;
			for (let j = len - 1; j >= 0; j--) {
				const row = next[s + j];
				let move = sources[j] < 0;
				if (!move && moved) stay[k] === j ? k-- : move = true;
				if (move) insertRow(parent, row, after);
				after = row.a;
			}
		}
		if (key || withIndex) for (let i = 0; i < n; i++) {
			const r = next[i];
			r.v && r.v(items[i]);
			r.i && r.i(i);
		}
	}
	return f;
}
function on(el, name, fn, options) {
	if (DELEGATED.test(name) && !options) {
		el["$$" + name] = fn;
		R.delegate(name);
	} else R.listen(el, name, function(e) {
		handle(fn, this, e);
	}, options);
}
function template(html, svg) {
	let t;
	return () => (t ||= R.template(html, svg))();
}
function selector(src) {
	const nodes = /* @__PURE__ */ new Map();
	const cur = renderEffect((prev) => {
		const next = src();
		if (!Object.is(prev, next)) {
			const a = nodes.get(prev);
			const b = nodes.get(next);
			a && writeNode(a, false);
			b && writeNode(b, true);
		}
		return next;
	});
	return (key) => {
		let n = nodes.get(key);
		if (!n) nodes.set(key, n = new Sig(Object.is(key, cur.d)));
		if (Listener) {
			const node = n;
			onCleanup(() => node.e.length || nodes.delete(key));
			link(node);
		}
		return n.d;
	};
}
var str, NONE, val, Row, DELEGATED;
var init_dist$1 = __esmMin((() => {
	init_chunk_BNWERIAG();
	init_chunk_4NUU2K3Y();
	init_chunk_2MMJ2SZG();
	str = (v) => v == null || v === false ? null : v === true ? "" : "" + v;
	NONE = {};
	val = (fn) => typeof fn == "function" ? fn() : fn;
	Row = class extends Owner {
		k;
		a;
		b;
		v;
		i;
		constructor(k) {
			super(getOwner(), false);
			this.k = k;
		}
	};
	DELEGATED = /^((dbl)?click|focus(in|out)|input|key(down|up)|(mouse|pointer)(down|move|out|over|up)|touch(end|move|start))$/;
}));
function nodesOf(r, out = []) {
	if (r == null || typeof r === "boolean") return out;
	if (Array.isArray(r)) {
		for (const x of r) if (!nodesOf(x, out)) return null;
		return out;
	}
	if (r instanceof Object && "nodeType" in r) {
		if (r.nodeType === 11) out.push(...r.childNodes);
		else out.push(r);
		return out;
	}
	return null;
}
function component(Comp, props) {
	const ctx = current();
	if (!ctx) return component$1(Comp, props);
	const inst = {
		comp: Comp,
		props,
		n0: ctx.n,
		n1: 0,
		kids: []
	};
	(ctx.stack[ctx.stack.length - 1]?.kids ?? ctx.instances).push(inst);
	ctx.stack.push(inst);
	let r;
	try {
		r = component$1(Comp, props);
	} finally {
		ctx.stack.pop();
	}
	inst.n1 = ctx.n;
	const nodes = nodesOf(r);
	if (nodes?.length) inst.first = nodes[0], inst.last = nodes[nodes.length - 1];
	return r;
}
var resume_exports, route$1, routeLoad, app;
var init_chunk_XLW2V6TS = __esmMin((() => {
	init_chunk_X6DDIY5S();
	init_chunk_MJDSTDO6();
	init_chunk_MLKGABMK();
	init_dist$1();
	resume_exports = {};
	__export(resume_exports, {
		app: () => app,
		component: () => component,
		route: () => route$1,
		routeLoad: () => routeLoad
	});
	route$1 = (n, loader) => Object.assign(() => loader(), { qn: n });
	routeLoad = (_n, load) => load;
	app = (r) => r;
}));
init_chunk_XLW2V6TS();
init_chunk_X6DDIY5S();
init_chunk_MJDSTDO6();
init_chunk_MLKGABMK();
var server_exports = /* @__PURE__ */ __exportAll({
	entries: () => entries$1,
	guard: () => guard,
	layout: () => layout,
	levelOf: () => levelOf,
	modeOf: () => modeOf,
	navigate: () => navigate,
	navigateHook: () => navigateHook,
	notFound: () => notFound,
	page: () => page,
	pageOf: () => pageOf,
	params: () => params,
	peek: () => peek,
	query: () => query,
	redirect: () => redirect,
	resolve: () => resolve,
	router: () => router,
	serve: () => serve
});
function query(name, fallback) {
	const s = computed(() => {
		const v = route().url.searchParams.get(name);
		return v == null ? fallback : typeof fallback == "number" ? +v : v;
	});
	s.set = s.update = () => {};
	return s;
}
function flatten(t, prefix = "", chain = [], out = []) {
	for (const p in t) {
		const d = t[p];
		const path = p == "*" ? p : (prefix + p).replace(/\/+/g, "/").replace(/(.)\/$/, "$1");
		const keys = [];
		if (typeof d.b == "object") flatten(d.b, path, [...chain, d], out);
		else out.push({
			e: path,
			m: RegExp("^" + path.replace(/:(\w+)|\/\*\*$|^\*$/g, (_, k) => (keys.push(k ?? "rest"), k ? "([^/]+)" : "(?:/(.*))?")) + "/?$"),
			j: keys,
			d: [...chain, d]
		});
	}
	return out;
}
function router(table, options = {}) {
	const toward = signal(null);
	const pending = computed(() => !!toward());
	pending.to = toward;
	const slot = (i) => () => {
		const L = cur?.levels[i];
		return L && untrack(() => {
			cur.on?.(i);
			return component$1((p) => (L.def.b && !L.err && provide(OUTLET$1, slot(i + 1)), L.comp(p)), {
				get data() {
					return L.data;
				},
				...L.err
			});
		});
	};
	const view = () => dynamic(slot(0));
	view.navigate = navigate;
	view.pending = pending;
	view.route = route;
	view.onNavigate = () => () => {};
	view.prefetch = () => {};
	view.i = table;
	view.a = options;
	return view;
}
function match(r, url) {
	const routes = r.v ??= flatten(r.i);
	const star = routes.find((x) => x.e == "*");
	for (const x of routes) {
		const m = x != star && x.m.exec(url.pathname);
		if (m) return [
			x,
			Object.fromEntries(x.j.map((k, i) => [k, decodeURIComponent(m[i + 1] ?? "")])),
			star
		];
	}
	return [
		star,
		{},
		star
	];
}
async function resolve(routes, url, signal2 = new AbortController().signal, missing = false) {
	const r = routes;
	const [m, p, star] = missing ? [
		match(r, url)[2],
		{},
		void 0
	] : match(r, url);
	const to = {
		path: m?.e ?? "",
		params: p,
		url
	};
	const chain = m?.d ?? [];
	const last = chain.length - 1;
	const status = missing || m && m == star ? 404 : 200;
	let comps;
	const data = [];
	const settled = [];
	const num = (l) => l?.qn;
	const info = chain.map((d) => ({
		n: num(d.c),
		load: !!d.a.load,
		defer: !!d.a.defer
	}));
	try {
		for (const d2 of chain) if (d2.f && !await d2.f[0]()) throw redirect(d2.f[1]);
		const d = chain[last];
		if (d?.b && typeof d.b == "function") {
			const prefix = m.e.slice(0, -3);
			const routesList = r.v;
			const k = d.b;
			const mod = await k();
			const added = flatten(d.b = mod.default, prefix, chain);
			routesList.splice(routesList.indexOf(m), 1, ...added);
			try {
				return await resolve(routes, url, signal2, missing);
			} finally {
				if (mod.once) d.b = k, routesList.splice(added.length ? routesList.indexOf(added[0]) : routesList.length, added.length, m);
			}
		}
		const mods = Promise.all(chain.map((d2) => modOf(d2.c)));
		chain.forEach((d2, i) => data[i] = (async () => d2.a.load?.({
			params: p,
			query: url.searchParams,
			signal: signal2,
			parent: () => data[i - 1]
		}))());
		data.forEach((x, i) => x.then((v) => settled[i] = [v], (e) => settled[i] = [void 0, e]));
		comps = await mods;
		const values = await Promise.all(data.map((x, i) => chain[i].a.defer ? { loading: true } : x));
		return {
			status,
			route: to,
			chain,
			info,
			levels: chain.map((d2, i) => ({
				def: d2,
				comp: comps[i],
				data: values[i],
				n: num(d2.c)
			})),
			data,
			settled
		};
	} catch (e) {
		if (e?.[TO]) return {
			status: 302,
			location: new URL(e[TO], url).href,
			route: to,
			chain,
			info,
			levels: [],
			data,
			settled
		};
		if (star && m != star && e == NOT_FOUND) return resolve(routes, url, signal2, true);
		let k = chain.length;
		while (k-- && !chain[k].a.catch);
		const loader = k < 0 ? r.a.catch : chain[k].a.catch;
		if (!loader || k > 0 && !comps) throw e;
		if (k < 0) k = 0;
		const comp = await modOf(loader);
		const levels = chain.slice(0, k).map((d, i) => ({
			def: d,
			comp: comps[i],
			data: void 0,
			n: num(d.c)
		}));
		levels.push({
			def: chain[k] ?? page(loader),
			comp,
			data: void 0,
			err: {
				error: e,
				retry: () => {}
			},
			n: num(loader)
		});
		return {
			status: 500,
			route: to,
			chain,
			info,
			levels,
			data,
			settled
		};
	}
}
function levelOf(routes, from, res) {
	const [m, p] = match(routes, from);
	const prev = m?.d ?? [];
	const last = res.chain.length - 1;
	const key = (d, params2, u) => d.a.keep?.key ? d.a.keep.key(params2) : u.pathname + u.search;
	for (let i = 0; i <= last; i++) {
		const d = res.chain[i];
		if (prev[i] !== d || i === last && prev.length - 1 !== last) return {
			k: i,
			same: false
		};
		if (i === last && key(d, p, from) !== key(d, res.route.params, res.route.url)) return {
			k: i,
			same: !d.a.keep
		};
	}
	return null;
}
function peek(routes, url) {
	const chain = match(routes, url)[0]?.d ?? [];
	const d = chain[chain.length - 1];
	const mode = modeIn(chain);
	return d && (d.b ? { mode } : {
		...d.a,
		mode: d.a.mode ?? mode
	});
}
function serve(res, fn) {
	const prev = cur;
	cur = res;
	try {
		return fn();
	} finally {
		cur = prev;
	}
}
async function entries$1(routes) {
	const out = [];
	for (const x of flatten(routes.i)) {
		const d = x.d[x.d.length - 1];
		if (x.e == "*" || x.e.endsWith("/**") || d.b) continue;
		const o = d.a;
		const list = x.j.length ? await (typeof o.paths == "function" ? o.paths() : o.paths ?? []) : [{}];
		const path = (p) => x.e.replace(/:(\w+)/g, (_, k) => {
			if (p[k] == null) throw new Error(`page(\u2026, { paths }) of ${x.e}: an entry has no ${k}`);
			return encodeURIComponent(String(p[k]));
		});
		out.push({
			pattern: x.e,
			mode: o.mode,
			guarded: x.d.some((c) => c.f),
			paths: [...new Set([...list].map(path))]
		});
	}
	return out;
}
var page, layout, guard, TO, NOT_FOUND, redirect, notFound, cur, empty, route, params, went, navigate, navigateHook, modOf, OUTLET$1, modeIn, pageOf, modeOf;
var init_server = __esmMin((() => {
	init_dist$1();
	page = (c, o = {}) => ({
		c,
		a: o
	});
	layout = (c, children, o = {}) => ({
		c,
		a: o,
		b: children
	});
	guard = (check, target, o = {}) => ({
		...target,
		f: [check, o.redirect ?? "/"]
	});
	TO = /* @__PURE__ */ Symbol.for("qat.redirect");
	NOT_FOUND = { [/* @__PURE__ */ Symbol.for("qat.notFound")]: true };
	redirect = (to) => ({ [TO]: to });
	notFound = () => NOT_FOUND;
	cur = null;
	empty = () => ({
		path: "",
		params: {},
		url: new URL("http://localhost/")
	});
	route = () => cur?.route ?? empty();
	params = () => new Proxy({}, { get: (_, k) => route().params[k] });
	navigate = (to) => (to && went?.(to), Promise.resolve());
	navigateHook = (fn) => void (went = fn);
	modOf = async (l) => {
		const m = await l();
		return m.default ?? m;
	};
	OUTLET$1 = /* @__PURE__ */ Symbol.for("qat.outlet");
	modeIn = (chain) => chain.findLast((x) => x?.a?.mode)?.a.mode;
	pageOf = (res) => res.levels[res.levels.length - 1]?.def.a;
	modeOf = (res) => pageOf(res)?.mode ?? modeIn(res.chain);
}));
function Head(props) {
	current()?.head.push([props.children?.()].flat(9).filter((n) => n?.nodeType === 1));
	return null;
}
function winners(entries) {
	const win = /* @__PURE__ */ new Map();
	for (const els of entries) for (const e of els) {
		const k = headKey(e) ?? e;
		win.delete(k);
		win.set(k, e);
	}
	return [...win.values()];
}
var head_exports, head, headKey, headHTML;
var init_chunk_SQMJDA4I = __esmMin((() => {
	init_chunk_X6DDIY5S();
	init_chunk_MJDSTDO6();
	init_chunk_MLKGABMK();
	head_exports = {};
	__export(head_exports, {
		Head: () => Head,
		head: () => head,
		headHTML: () => headHTML,
		headKey: () => headKey,
		winners: () => winners
	});
	head = [];
	headKey = (e) => ({
		title: "t",
		meta: e.getAttribute("name") ?? e.getAttribute("property"),
		link: e.getAttribute("rel") + e.getAttribute("href")
	})[e.localName];
	headHTML = (els) => els.map((e) => {
		const c = e.cloneNode(true);
		c.setAttribute("data-qat-head", "");
		return serialize(c);
	}).join("");
}));
var dist_exports = /* @__PURE__ */ __exportAll({
	LoadCache: () => LoadCache,
	createCache: () => createCache,
	createLoad: () => createLoad,
	invalidate: () => invalidate,
	keyOf: () => keyOf,
	pending: () => pending,
	prefetch: () => prefetch,
	resumeLoads: () => resumeLoads
});
function run(e, fn, retry, attempt = 0, force) {
	e.h?.abort();
	const ctrl = e.h = new AbortController();
	ctrl.signal.qatStale = e.g || 0;
	e.e.set(!!force || untrack(e.a) === void 0);
	let p;
	try {
		p = Promise.resolve(fn({ signal: ctrl.signal }));
	} catch (x) {
		p = Promise.reject(x);
	}
	e.d = p.then((v) => {
		if (ctrl.signal.aborted) return;
		e.c = Date.now();
		e.d = null;
		batch(() => (e.a.set(v), e.b.set(void 0), e.e.set(false)));
	}, (x) => {
		if (ctrl.signal.aborted) return;
		e.d = null;
		const r = retry;
		if (attempt < (r?.count ?? r ?? 0)) setTimeout(() => run(e, fn, retry, attempt + 1, force), (r?.delay ?? 300) * 2 ** attempt);
		else batch(() => (e.b.set(x), e.e.set(false)));
	});
}
function createLoad(fn, options = {}) {
	const cache = inject(LoadCache, globalCache);
	const { stale = 0, retry, dedupe = true, refetch, refetchOnFocus } = options;
	const current = signal(entry());
	let sub = null;
	let held = null;
	const seed = seeds?.(fn, options);
	let dry = seed && seed[0] < 2;
	if (seed) {
		let k = options.key;
		while (typeof k === "function") k = k();
		const id = k === void 0 ? null : keyOf(k);
		let e = id === null ? untrack(current) : cache.get(id);
		if (!e) cache.set(id, e = entry());
		if (!e.d && untrack(e.a) === void 0 && !e.c) seed[0] == 1 ? run(e, seed[1], retry) : seed[0] == 2 ? e.e.set(true) : (batch(() => (e.a.set(seed[1]), e.b.set(seed[2]))), e.c = seed[0] ? 0 : Date.now());
		current.set(e);
	}
	const release = () => {
		if (!held) return;
		held.f.delete(sub);
		if (!held.f.size && held.d) held.h?.abort(), held.d = null;
		held = null;
	};
	effect(() => {
		let k = options.key;
		while (typeof k === "function") k = k();
		const id = k === void 0 ? null : keyOf(k);
		let e = id === null ? untrack(current) : cache.get(id);
		if (!e) cache.set(id, e = entry());
		e.g = stale;
		if (e !== held) {
			release();
			held = e;
			e.f.add(sub = () => run(e, fn, retry));
			current.set(e);
		}
		if (id !== null && (e.c && Date.now() - e.c < stale || dedupe && e.d)) return;
		if (dry) {
			dry = 0;
			if (id === null) try {
				fn({ signal: AbortSignal.abort() })?.catch?.(() => {});
			} catch {}
			return;
		}
		run(e, fn, retry);
	});
	onCleanup(release);
	const again = () => run(untrack(current), fn, retry);
	if (refetch) {
		const t = setInterval(() => document.hidden || again(), refetch);
		onCleanup(() => clearInterval(t));
	}
	if (refetchOnFocus) addEventListener("focus", again), onCleanup(() => removeEventListener("focus", again));
	const loading = () => current().e();
	inject(pending)?.(loading);
	return {
		loading,
		data: () => current().a(),
		error: () => current().b(),
		reload: (o) => batch(() => {
			const e = current();
			if (o?.clear) e.a.set(void 0);
			run(e, fn, retry, 0, true);
		}),
		mutate(update, commit) {
			const e = current();
			const before = e.a();
			e.a.set(update(before));
			if (!commit) return;
			return Promise.resolve(typeof commit === "function" ? commit() : commit).then((v) => (v !== void 0 && e.a.set(v), v), (x) => {
				batch(() => (e.a.set(before), e.b.set(x)));
				throw x;
			});
		}
	};
}
function pending() {
	const busy = signal(false);
	let count = 0;
	inject(pending)?.(busy);
	provide(pending, (l) => effect(() => l() && (busy.set(!!++count), () => busy.set(!!--count))));
	return busy;
}
function invalidate(key, cache = globalCache) {
	for (const [id, e] of cache) if (key === void 0 || id === keyOf(key)) {
		e.c = 0;
		for (const reload of e.f) reload();
	}
}
function prefetch(key, fn, options = {}) {
	const cache = options.cache ?? globalCache;
	const id = keyOf(key);
	let e = cache.get(id);
	if (!e) cache.set(id, e = entry());
	e.g ??= options.stale;
	if (!(e.c && Date.now() - e.c < (options.stale ?? 0)) && !e.d) run(e, fn, void 0);
	const ent = e;
	return Promise.resolve(ent.d).then(() => ent.b() !== void 0 ? Promise.reject(ent.b()) : ent.a());
}
var seeds, resumeLoads, LoadCache, createCache, globalCache, entry, keyOf;
var init_dist = __esmMin((() => {
	init_dist$1();
	resumeLoads = (source) => seeds = source;
	LoadCache = /* @__PURE__ */ Symbol("qat.load.cache");
	createCache = () => /* @__PURE__ */ new Map();
	globalCache = createCache();
	entry = () => ({
		a: signal(void 0),
		b: signal(void 0),
		e: signal(false),
		c: 0,
		f: /* @__PURE__ */ new Set()
	});
	keyOf = (key) => JSON.stringify(key, (_, v) => (v = u(v), v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort()) : v));
}));
function container(tag = "div") {
	const el = new SNode(1, tag);
	el.t = true;
	return el;
}
function lifetime(policy) {
	if (policy === "static") return Infinity;
	const m = /^(\d+(?:\.\d+)?)(ms|s|m|h|d)$/.exec(String(policy));
	return m ? Number(m[1]) * UNIT[m[2]] : null;
}
function lookup(key, life) {
	const e = store.get(key);
	if (!e) return;
	return {
		data: e.data,
		stale: Date.now() - e.time >= life
	};
}
function save(key, data, life) {
	store.set(key, {
		data,
		time: Date.now(),
		life
	});
}
function revalidate(key, fn) {
	const e = store.get(key);
	if (!e || e.reval) return;
	e.reval = Promise.resolve().then(fn).then((v) => save(key, v, e.life), () => e.reval = null);
}
function cacheKey(ctx, o, id) {
	let k = o.key;
	while (typeof k === "function") k = k();
	return k === void 0 ? ctx.url.pathname + "#" + id : "k" + keyOf(k);
}
function pass(ctx, app) {
	setRenderer(string);
	const el = container();
	const prev = current();
	setCurrent(ctx);
	ctx.n = 0;
	ctx.forms = [];
	ctx.remotes = [];
	ctx.head = [];
	ctx.instances = [];
	ctx.stack = [];
	try {
		const run = () => component$1(() => root((dispose) => {
			ctx.dispose = dispose;
			provide(LoadCache, createCache());
			const f = string.fragment();
			const s = string.comment();
			const e = string.comment();
			string.insert(f, s, null);
			string.insert(f, e, null);
			insert(f, app(), e);
			string.insert(el, f, null);
			throw STOP;
		}), {});
		ctx.route ? serve(ctx.route, run) : run();
	} catch (x) {
		if (x !== STOP) throw x;
	} finally {
		setCurrent(prev);
	}
	return el;
}
async function renderApp(ctx, app) {
	let el = pass(ctx, app);
	const critical = ctx.loads.filter((r) => r.options.stream === "critical" && r.p && !r.done);
	if (critical.length) {
		await Promise.allSettled(critical.map((r) => r.p));
		ctx.dispose?.();
		el = pass(ctx, app);
	}
	return el;
}
function stateOf(ctx, modules, res) {
	const l = {};
	const p = [];
	ctx.loads.forEach((r, id) => {
		if (r.user) return;
		if (r.done) l[id] = settledOf(r);
		else if (r.p) p.push(id), r.late = true;
	});
	const d = {};
	const late = [];
	res?.info.forEach((def, i) => {
		const n = def.n;
		const r = res.settled[i];
		if (n === void 0 || !def.load) return;
		if (def.defer || !r) late.push(n);
		else d[n] = r.length > 1 ? [null, errorOf(r[1])] : [r[0]];
	});
	return {
		l,
		p,
		d,
		dp: late,
		m: modules
	};
}
function appHTML(el) {
	return serialize(el).replace(/^<div>|<\/div>$/g, "");
}
var last, beforeLast, made, string, store, UNIT, STOP, errorOf, settledOf;
var init_chunk_KGT36OIX = __esmMin((() => {
	init_chunk_X6DDIY5S();
	init_chunk_MJDSTDO6();
	init_dist$1();
	init_dist();
	init_server();
	last = null;
	beforeLast = null;
	made = (n) => (beforeLast = last, last = n, n);
	string = {
		template(html, svg) {
			const f = parse(svg ? `<svg>${html}</svg>` : html);
			const c = svg ? f.firstChild : f;
			const node = c.firstChild && !c.firstChild.nextSibling ? c.firstChild : c;
			if (node !== c) node.parentNode?.removeChild(node);
			else if (svg) for (const x of c.childNodes) x.b = true;
			return () => made(node.cloneNode(true));
		},
		text: (v) => made(Object.assign(text("" + v), { i: true })),
		comment() {
			const c = comment();
			if (last?.nodeType === 8 && last.e === "|" && beforeLast?.nodeType === 11) last.e = "[", c.e = "]";
			else c.e = "|";
			return made(c);
		},
		fragment: () => made(new SNode(11)),
		insert: (p, n, b) => void p.insertBefore(n, b),
		remove: (n) => n.remove(),
		setText: (n, v) => void (n.data = v),
		setAttribute: (el, k, v) => v == null ? el.removeAttribute(k) : el.setAttribute(k, v),
		setProperty: (el, k, v) => setProp(el, k, v),
		setClass: (el, k, on) => el.classList.toggle(k, on),
		setStyle: (el, k, v) => el.style.setProperty(k, v),
		listen: (el, k) => el.addEventListener(k),
		delegate: () => {}
	};
	store = /* @__PURE__ */ new Map();
	UNIT = {
		ms: 1,
		s: 1e3,
		m: 6e4,
		h: 36e5,
		d: 864e5
	};
	STOP = {};
	resumeLoads((fn, o) => {
		const ctx = current();
		if (!ctx) return;
		const id = ctx.n++;
		const r = ctx.loads[id] ??= { options: o };
		if (o.cache === "user" && ctx.mode === "static") return r.user = true, [2];
		if (r.done) return [
			0,
			r.done[0],
			r.done[1]
		];
		const life = lifetime(o.cache);
		const key = life === null ? "" : cacheKey(ctx, o, id);
		if (life !== null && !r.p) {
			const hit = lookup(key, life);
			if (hit) {
				if (hit.stale) revalidate(key, () => fn({ signal: new AbortController().signal }));
				r.done = [hit.data];
				return [
					0,
					hit.data,
					void 0
				];
			}
		}
		return [1, (c) => {
			if (r.p) return r.p;
			const p = r.p = Promise.resolve(fn(c));
			p.then((v) => {
				r.done = [v];
				if (life !== null) save(key, v, life);
				ctx.settled?.(id);
			}, (x) => {
				r.done = [void 0, x];
				ctx.settled?.(id);
			});
			return p;
		}];
	});
	errorOf = (x) => ({
		name: x?.name ?? "Error",
		message: x?.message ?? String(x)
	});
	settledOf = (r) => r.done[1] !== void 0 ? [null, errorOf(r.done[1])] : [r.done[0]];
}));
function define(tag, Comp, opts = {}) {
	defined.set(tag, [Comp, opts]);
	return class {};
}
var element_exports, defined, kebab;
var init_chunk_O7HRBRWX = __esmMin((() => {
	init_chunk_KGT36OIX();
	init_chunk_X6DDIY5S();
	init_chunk_MJDSTDO6();
	init_chunk_MLKGABMK();
	init_dist$1();
	element_exports = {};
	__export(element_exports, { define: () => define });
	defined = /* @__PURE__ */ new Map();
	kebab = (s) => s.replace(/[A-Z]/g, (c) => "-" + c.toLowerCase());
	setElementHook((el) => {
		const d = defined.get(el.localName);
		if (!d?.[1].shadow) return;
		const [Comp, opts] = d;
		const props = {};
		for (const n of opts.props || Comp.props || []) props[n] = n in el && el[n] !== void 0 ? el[n] : el.getAttribute(kebab(n)) ?? void 0;
		return `<template shadowrootmode="open">${appHTML(pass(context(new URL("http://localhost/")), () => component$1(Comp, props)))}</template>`;
	});
}));
function css(id, text) {
	current()?.css.set(id, text);
}
function Portal() {
	return null;
}
var stubs_exports;
var init_chunk_LMLCX6EZ = __esmMin((() => {
	init_chunk_MJDSTDO6();
	init_chunk_MLKGABMK();
	stubs_exports = {};
	__export(stubs_exports, {
		Portal: () => Portal,
		css: () => css
	});
}));
function node(t, key, value) {
	let m = nodes.get(t);
	m || nodes.set(t, m = /* @__PURE__ */ new Map());
	let n = m.get(key);
	n || m.set(key, n = new Sig(value));
	return n;
}
function deep(value) {
	if (!value || typeof value !== "object" || Object.isFrozen(value) || value[RAW]) return value;
	const p = Object.getPrototypeOf(value);
	const coll = collections && (p === Map.prototype || p === Set.prototype);
	if (!coll && !Array.isArray(value) && p !== Object.prototype && p !== null) return value;
	let x = proxies.get(value);
	x || proxies.set(value, x = new Proxy(value, coll ? collections : objects));
	return x;
}
function raw(value) {
	return value && value[RAW] || value;
}
var RAW, KEYS, proxies, nodes, collections, MUTATORS, own, touch, track, objects;
var init_chunk_FTJQ475E = __esmMin((() => {
	init_chunk_2MMJ2SZG();
	RAW = /* @__PURE__ */ Symbol();
	KEYS = /* @__PURE__ */ Symbol();
	proxies = /* @__PURE__ */ new WeakMap();
	nodes = /* @__PURE__ */ new WeakMap();
	MUTATORS = /^(push|pop|shift|unshift|splice|sort|reverse|fill|copyWithin)$/;
	own = Object.hasOwn;
	touch = (t, key, value, force) => {
		const n = nodes.get(t)?.get(key);
		n && (key === KEYS || force ? (n.d = value, notify(n)) : writeNode(n, value));
	};
	track = (t, key, value) => readNode(node(t, key, value));
	objects = {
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
}));
var deep_exports = /* @__PURE__ */ __exportAll({
	deep: () => deep,
	raw: () => raw
});
var init_deep = __esmMin((() => {
	init_chunk_FTJQ475E();
	init_chunk_2MMJ2SZG();
}));
function bound(spec) {
	const ns = SHARED[spec];
	if (!ns) throw new Error(`qat federation: a remote's server entry imports ${spec}, which this server does not share (share('${spec}', \u2026) in the server entry)`);
	const names = Object.keys(ns).filter((k) => k !== "default" && /^[A-Za-z_$][\w$]*$/.test(k));
	return "data:text/javascript," + encodeURIComponent(`/*${ID}*/const m=globalThis[Symbol.for('qat.server-shared')][${JSON.stringify(spec)}];export const {${names.join(",")}}=m;`);
}
async function importRemote(code) {
	const linked = code.replace(/(\bfrom\s*|\bimport\s*\(?\s*)(["'])((?:qat|@qat\/[\w-]+)(?:\/[\w./-]+)?)\2/g, (_, kw, _q, spec) => kw + JSON.stringify(bound(spec)));
	return import(
		/* @vite-ignore */
		"data:text/javascript," + encodeURIComponent(linked)
);
}
function manifest(name, timeout) {
	const href = cfg.remotes[name];
	if (!href) return Promise.reject(/* @__PURE__ */ new Error(`qat federation: no remote ${name} (the shell's qat.federate.js remotes)`));
	const hit = manifests.get(name);
	if (hit && Date.now() - hit.at < (cfg.ttl ?? 6e4)) return hit.p;
	const p = fetch(href, { signal: timed(timeout) }).then(async (r) => {
		if (!r.ok) throw new Error(`qat federation: ${href}: ${r.status}`);
		return {
			...await r.json(),
			url: r.url || href
		};
	});
	manifests.set(name, {
		at: Date.now(),
		p
	});
	p.catch(() => manifests.delete(name));
	return p;
}
function learn(m, e) {
	const abs = (f) => new URL(f, m.url).href;
	for (const [n, x] of Object.entries(e.modules ?? {})) modules.set(n, {
		file: abs(x.file),
		imports: (x.imports ?? []).map(abs),
		css: (x.css ?? []).map(abs)
	});
}
async function table(name, path, timeout) {
	const m = await manifest(name, timeout);
	const e = exposeOf(m, path);
	if (!e.server) throw new Error(`qat federation: remote ${name} has no server entry for ${path}`);
	const url = new URL(e.server, m.url).href;
	let p = entries.get(url);
	if (!p) {
		p = fetch(url, { signal: timed(timeout) }).then((r) => {
			if (!r.ok) throw new Error(`qat federation: ${url}: ${r.status}`);
			return r.text();
		}).then(importRemote);
		entries.set(url, p);
		p.catch(() => entries.delete(url));
	}
	learn(m, e);
	return (await p).default;
}
function Outlet() {
	provide(ShellEnv, current()?.shellEnv ?? cfg.env ?? {});
	const el = T();
	insert(el, inject(OUTLET));
	return el;
}
async function fragment(name, path, rest, request, timeout) {
	const t0 = Date.now();
	try {
		const m = await manifest(name, timeout);
		const e = exposeOf(m, path);
		if (!e.fragment) throw new Error(`qat federation: remote ${name} has no fragment endpoint for ${path}`);
		const url = new URL(e.fragment, m.url);
		url.searchParams.set("expose", path);
		url.searchParams.set("path", rest);
		const headers = {
			accept: "application/json",
			"qat-shell-env": JSON.stringify(cfg.env ?? {})
		};
		const lang = request?.headers.get("accept-language");
		if (lang) headers["accept-language"] = lang;
		const r = await fetch(url, {
			headers,
			signal: timed(Math.max(1, timeout - (Date.now() - t0)))
		});
		if (!r.ok) throw new Error(`qat federation: ${url}: ${r.status}`);
		const f = await r.json();
		const abs = (x) => new URL(x, m.url).href;
		return {
			html: f.html,
			n: f.n,
			l: f.l,
			d: f.d,
			m: f.m.map(([k, v]) => [k, abs(v)]),
			css: (f.css ?? []).map(abs)
		};
	} catch (x) {
		console.error(`qat federation: remote ${name} rendered in the browser (${x?.name === "TimeoutError" ? `no answer within ${timeout} ms` : x?.message})`);
		return null;
	}
}
function remote(name, path = "./routes", o = {}) {
	const stand = () => ({
		default: { "/**": page(() => Marker(name, path, o)) },
		once: o.ssr === "import"
	});
	return layout(() => Outlet, async () => {
		if (o.ssr !== "import") return stand();
		try {
			return { default: await table(name, path, o.timeout ?? 1e3) };
		} catch (x) {
			console.error(`qat federation: remote ${name} rendered in the browser (${x?.message})`);
			return stand();
		}
	}, { mode: o.ssr ? "server" : "client" });
}
function outletOf(n) {
	for (let c = n.firstChild; c; c = c.nextSibling) {
		if (c.nodeType === 1 && c.localName === "qat-outlet") return c;
		const x = outletOf(c);
		if (x) return x;
	}
	return null;
}
function fragmentHandler(o) {
	const routers = /* @__PURE__ */ new Map();
	return async (request) => {
		const url = new URL(request.url);
		if (url.pathname !== "/__qat/fragment") return null;
		const key = url.searchParams.get("expose") ?? "./routes";
		if (!o.routes[key]) return new Response("no such expose", { status: 404 });
		const target = new URL(url.searchParams.get("path") ?? "/", url);
		let env = {};
		try {
			env = JSON.parse(request.headers.get("qat-shell-env") ?? "{}");
		} catch {}
		const app = routers.get(key) ?? routers.set(key, router({ "/": layout(() => Outlet, o.routes[key]) })).get(key);
		const res = await resolve(app, target, request.signal);
		if (res.location) return Response.json({
			$schema: FRAGMENT,
			version: 1,
			redirect: res.location
		}, { status: 409 });
		const ctx = context(target, request);
		ctx.shellEnv = env;
		ctx.route = res;
		ctx.mode = "server";
		let el = await renderApp(ctx, app);
		await Promise.allSettled(res.data);
		for (let i = 0; i < 4; i++) {
			const open = ctx.loads.filter((r) => r.p && !r.done);
			if (!open.length) break;
			await Promise.allSettled(open.map((r) => r.p));
			ctx.dispose?.();
			el = pass(ctx, app);
		}
		const outlet = outletOf(el);
		let html = "";
		for (let c = outlet?.firstChild ?? null; c; c = c.nextSibling) html += serialize(c);
		const mods = [];
		const css = [];
		for (const L of res.levels) {
			const m = typeof L.n === "string" ? o.modules?.[L.n] : void 0;
			if (m) mods.push([L.n, m.file]), css.push(...m.css ?? []);
		}
		const st = stateOf(ctx, mods, res);
		ctx.dispose?.();
		return Response.json({
			$schema: FRAGMENT,
			version: 1,
			html,
			n: ctx.n,
			l: st.l,
			d: st.d,
			m: st.m,
			css
		}, { headers: { "cache-control": "no-store" } });
	};
}
var ShellEnv, cfg, SHARED, KEY, ID, manifests, entries, modules, timed, exposeOf, OUTLET, T, Marker, expose, FRAGMENT;
var init_federate = __esmMin((() => {
	init_chunk_SQMJDA4I();
	init_chunk_O7HRBRWX();
	init_chunk_KGT36OIX();
	init_chunk_XLW2V6TS();
	init_chunk_X6DDIY5S();
	init_chunk_LMLCX6EZ();
	init_chunk_MJDSTDO6();
	init_chunk_MLKGABMK();
	init_dist$1();
	init_deep();
	init_dist();
	init_server();
	ShellEnv = /* @__PURE__ */ Symbol.for("qat.shell-env");
	cfg = { remotes: {} };
	SHARED = {
		qat: dist_exports$1,
		"qat/deep": deep_exports,
		"@qat/load": dist_exports,
		"@qat/router": server_exports,
		"@qat/resume": resume_exports,
		"@qat/resume/later": resume_exports,
		"@qat/resume/delta": resume_exports,
		"@qat/resume/element": stubs_exports,
		"@qat/head": head_exports,
		"qat/element": element_exports,
		"qat/style": stubs_exports,
		"qat/portal": stubs_exports
	};
	KEY = /* @__PURE__ */ Symbol.for("qat.server-shared");
	ID = Math.random().toString(36).slice(2);
	globalThis[KEY] = SHARED;
	SHARED["@qat/federate"] = {
		ShellEnv,
		remote: (...a) => remote(...a),
		expose: (...a) => expose(...a)
	};
	manifests = /* @__PURE__ */ new Map();
	entries = /* @__PURE__ */ new Map();
	modules = /* @__PURE__ */ new Map();
	timed = (ms) => AbortSignal.timeout(ms);
	exposeOf = (m, path) => {
		const e = m.exposes[path];
		if (!e || typeof e === "string") throw new Error(`qat federation: remote ${m.name} exposes no server entry for ${path} (exposes: { '${path}': { client, server } } in its qat.federate.js)`);
		return e;
	};
	ext.module = (n) => typeof n === "string" ? modules.get(n) : void 0;
	OUTLET = /* @__PURE__ */ Symbol.for("qat.outlet");
	T = template("<qat-outlet></qat-outlet>");
	Marker = (name, path, o) => () => {
		const ctx = current();
		const node = new SNode(8);
		node.data = node.e = `qat:remote:${name}`;
		let job;
		if (o.ssr === "fragment") {
			const rest = "/" + (ctx.route?.route.params.rest ?? "") + ctx.url.search;
			const key = name + " " + path + " " + rest;
			const asked = ctx.asked ??= /* @__PURE__ */ new Map();
			job = asked.get(key) ?? asked.set(key, fragment(name, path, rest, ctx.request, o.timeout ?? 1e3)).get(key);
		}
		ctx.remotes.push({
			at: ctx.n,
			node,
			job
		});
		return node;
	};
	ext.remotes = async (ctx) => {
		const list = (ctx.remotes ?? []).slice().sort((a, b) => a.at - b.at);
		if (!list.length) return;
		const got = await Promise.all(list.map((r) => r.job ?? null));
		const more = {
			l: {},
			d: {},
			m: [],
			css: []
		};
		const steps = [];
		let shift = 0;
		let lost = Infinity;
		list.forEach((r, i) => {
			const f = got[i];
			if (!f || r.at >= lost) {
				lost = Math.min(lost, r.at);
				return;
			}
			r.node.j = f.html;
			for (const [id, v] of Object.entries(f.l)) more.l[r.at + shift + Number(id)] = v;
			Object.assign(more.d, f.d);
			more.m.push(...f.m);
			more.css.push(...f.css);
			steps.push([r.at, f.n]);
			shift += f.n;
		});
		const ids = ctx.ids = (id) => {
			if (id >= lost) return null;
			let s = 0;
			for (const [at, n] of steps) if (id >= at) s += n;
			return id + s;
		};
		ctx.fix = (st, css) => {
			const l = { ...more.l };
			for (const [n, v] of Object.entries(st.l)) {
				const id = ids(+n);
				if (id !== null) l[id] = v;
			}
			st.l = l;
			st.p = st.p.flatMap((n) => {
				const id = ids(n);
				if (id === null) ctx.loads[n].late = false;
				return id === null ? [] : [id];
			});
			Object.assign(st.d, more.d);
			st.m.push(...more.m);
			css.push(...more.css);
		};
	};
	ext.state = (ctx, st, css) => ctx.fix?.(st, css);
	expose = async (name, path) => {
		const m = await manifest(name, 1e4);
		const e = exposeOf(m, path);
		if (!e.server) throw new Error(`qat federation: remote ${name} has no server entry for ${path}`);
		return importRemote(await (await fetch(new URL(e.server, m.url))).text());
	};
	FRAGMENT = "https://qat.dev/schema/fragment/v1.json";
}));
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
	init_dist$1();
	init_federate();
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
	init_dist$1();
	_tpl$1 = /*#__PURE__*/ template("<section class=\"receipt\"><h1>Receipt <!></h1><p>Total $<!></p></section>");
	Receipt.props = ["data"];
	Receipt.qp = 1;
}));
init_server();
var routes_default = {
	"/": page(route$1("payments:0", () => Promise.resolve().then(() => (init_checkout(), checkout_exports))), { load: routeLoad("payments:0", void 0, 0) }),
	"/:id": page(route$1("payments:1", () => Promise.resolve().then(() => (init_receipt(), receipt_exports))), { load: routeLoad("payments:1", ({ params }) => ({
		id: params.id,
		total: 42
	}), 0) })
};
init_chunk_MLKGABMK();
var TYPES = {
	".html": "text/html; charset=utf-8",
	".js": "text/javascript",
	".mjs": "text/javascript",
	".css": "text/css",
	".json": "application/json",
	".svg": "image/svg+xml",
	".png": "image/png",
	".jpg": "image/jpeg",
	".jpeg": "image/jpeg",
	".gif": "image/gif",
	".webp": "image/webp",
	".avif": "image/avif",
	".woff2": "font/woff2",
	".woff": "font/woff",
	".ico": "image/x-icon",
	".map": "application/json",
	".txt": "text/plain",
	".xml": "application/xml",
	".wasm": "application/wasm"
};
var ZIP = /\.(html|m?js|css|json|svg|map|txt|xml|wasm)$/;
function serveStatic(dir, exclude = (p) => p === "/index.html" || p.startsWith("/server/")) {
	const zipped = /* @__PURE__ */ new Map();
	return async (request) => {
		if (request.method !== "GET" && request.method !== "HEAD") return null;
		let path;
		try {
			path = decodeURIComponent(new URL(request.url).pathname);
		} catch {
			return null;
		}
		if (exclude(path)) return null;
		const file = normalize(join(dir, path));
		if (!file.startsWith(normalize(dir + sep).replace(/[\\/]+$/, "") + sep)) return null;
		const s = await stat(file).catch(() => null);
		if (!s?.isFile()) return null;
		const headers = {
			"content-type": TYPES[extname(file)] ?? "application/octet-stream",
			"cache-control": /-[\w-]{8}\.\w+$/.test(file) ? "public, max-age=31536000, immutable" : "no-cache",
			vary: "accept-encoding",
			"access-control-allow-origin": "*"
		};
		let body = await readFile(file);
		if (ZIP.test(file) && /\bgzip\b/.test(request.headers.get("accept-encoding") ?? "")) {
			const key = file + "\0" + s.mtimeMs;
			body = zipped.get(key) ?? zipped.set(key, gzipSync(body)).get(key);
			headers["content-encoding"] = "gzip";
		}
		return new Response(request.method === "HEAD" ? null : body, { headers });
	};
}
function listen(handler, port = Number(process.env.PORT ?? 3e3)) {
	const server = createServer(async (req, res) => {
		try {
			const url = `http://${req.headers.host ?? "localhost"}${req.url}`;
			const ctrl = new AbortController();
			res.on("close", () => ctrl.abort());
			const body = req.method === "GET" || req.method === "HEAD" ? void 0 : await new Promise((r) => {
				const parts = [];
				req.on("data", (b) => parts.push(b)).on("end", () => r(Buffer.concat(parts)));
			});
			const response = await handler(new Request(url, {
				method: req.method,
				headers: req.headers,
				body,
				signal: ctrl.signal,
				...body ? { duplex: "half" } : {}
			}));
			res.writeHead(response.status, Object.fromEntries(response.headers));
			if (!response.body) return res.end();
			const reader = response.body.getReader();
			for (;;) {
				const { done, value } = await reader.read();
				if (done) break;
				res.write(value);
			}
			res.end();
		} catch (e) {
			console.error(e);
			res.headersSent || res.writeHead(500, { "content-type": "text/plain" });
			res.end("Internal Server Error");
		}
	});
	return new Promise((r) => server.listen(port, () => {
		const a = server.address();
		r({
			server,
			url: `http://localhost:${a.port}`,
			close: () => new Promise((d) => server.close(() => d()))
		});
	}));
}
init_federate();
const dist = fileURLToPath(new URL("..", import.meta.url));
const meta = JSON.parse(readFileSync(dist + "server/routes.json", "utf8"));
const fragments = fragmentHandler({
	routes: { "./routes": routes_default },
	modules: meta.modules
});
const files = serveStatic(dist, (p) => p === "/server/entry.mjs");
const handler = async (request) => await fragments(request) ?? await files(request) ?? new Response("Not Found", { status: 404 });
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) listen(handler).then(({ url }) => console.log("qat remote server on " + url));
export { handler };
