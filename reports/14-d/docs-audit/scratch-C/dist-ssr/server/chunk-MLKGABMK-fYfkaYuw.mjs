var TEXT = 3;
var VOID = /* @__PURE__ */ new Set([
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
var RAW = /* @__PURE__ */ new Set(["script", "style"]);
var RCDATA = /* @__PURE__ */ new Set(["textarea", "title"]);
var ATTR = {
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
var SAME = /* @__PURE__ */ new Set([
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
var ClassList = class {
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
var Style = class {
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
var SNode = class _SNode {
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
var text = (v) => Object.assign(new SNode(TEXT), { data: v });
var comment = (v = "") => Object.assign(new SNode(8), { data: v });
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
var ENT = {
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
var decode = (s) => s.indexOf("&") < 0 ? s : s.replace(/&(#x[\da-f]+|#\d+|\w+);/gi, (m, e) => e[0] === "#" ? String.fromCodePoint(e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : +e.slice(1)) : ENT[e] ?? m);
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
				if (RAW.has(name) || RCDATA.has(name)) {
					const end = html.toLowerCase().indexOf(`</${name}`, i);
					const body = html.slice(i, end < 0 ? n : end);
					if (body) el.appendChild(text(RAW.has(name) ? body : decode(body)));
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
var escText = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/ /g, "&nbsp;");
var escAttr = (s) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;");
var hook;
var setElementHook = (h) => hook = h;
var attrs = (el) => {
	let s = "";
	if (el.a) {
		for (const [k, v] of el.a) if (k !== "style") s += v === "" ? ` ${k}` : ` ${k}="${escAttr(v)}"`;
	}
	return s;
};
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
	const r = RAW.has(tag) || RCDATA.has(tag);
	for (let c = node.firstChild; c; c = c.nextSibling) s += r ? RAW.has(tag) ? c.data : escText(c.textContent) : serialize(c);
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
var ext = {};
var cur = null;
var current = () => cur;
var setCurrent = (c) => (cur = c, c);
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
var __defProp = Object.defineProperty;
var __export = (target, all) => {
	for (var name in all) __defProp(target, name, {
		get: all[name],
		enumerable: true
	});
};
export { setCurrent as a, matches as c, setElementHook as d, setProp as f, ext as i, parse as l, context as n, SNode as o, text as p, current as r, comment as s, __export as t, serialize as u };
