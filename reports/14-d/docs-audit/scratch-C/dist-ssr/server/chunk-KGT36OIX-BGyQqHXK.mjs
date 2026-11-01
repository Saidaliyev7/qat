import { a as setCurrent, c as matches, f as setProp, l as parse, o as SNode, p as text, r as current, s as comment, u as serialize } from "./chunk-MLKGABMK-fYfkaYuw.mjs";
import { O as root, T as provide, h as component, l as setRenderer, o as insert } from "./chunk-4NUU2K3Y-I1nqaecc.mjs";
import { f as serve } from "./server-DSWaogQ3.mjs";
import { a as resumeLoads, i as keyOf, n as createCache, t as LoadCache } from "./dist-u0SWLawT.mjs";
var last = null;
var beforeLast = null;
var made = (n) => (beforeLast = last, last = n, n);
var string = {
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
function container(tag = "div") {
	const el = new SNode(1, tag);
	el.t = true;
	return el;
}
var store = /* @__PURE__ */ new Map();
var UNIT = {
	ms: 1,
	s: 1e3,
	m: 6e4,
	h: 36e5,
	d: 864e5
};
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
var dump = () => Object.fromEntries([...store].filter(([, e]) => e.life === Infinity).map(([k, e]) => [k, {
	data: e.data,
	time: e.time
}]));
var restore = (o) => {
	for (const k in o) store.set(k, {
		data: o[k].data,
		time: o[k].time,
		life: Infinity
	});
};
var STOP = {};
function cacheKey(ctx, o, id) {
	let k = o.key;
	while (typeof k === "function") k = k();
	return k === void 0 ? ctx.url.pathname + "#" + id : "k" + keyOf(k);
}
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
		const run = () => component(() => root((dispose) => {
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
function span(a, b) {
	const out = [];
	for (let n = a; n; n = n.nextSibling) if (out.push(n), n === b) break;
	return out;
}
var within = (nodes, el) => {
	for (let x = el; x; x = x.parentNode) if (nodes.includes(x)) return true;
	return false;
};
var each = (n, fn) => {
	if (n.nodeType === 1) fn(n);
	for (let c = n.firstChild; c; c = c.nextSibling) each(c, fn);
};
var pure = (i, nodes) => {
	if (!i.comp?.qp || !i.first) return false;
	for (const k in i.props) {
		const d = Object.getOwnPropertyDescriptor(i.props, k);
		if (d.get || typeof d.value === "function") return false;
	}
	let ok = true;
	for (const n of nodes) each(n, (el) => el.interactive && (ok = false));
	return ok && i.kids.every((k) => k.first && pure(k, span(k.first, k.last)));
};
function markRanges(ctx, root2, o) {
	const listed = [];
	if (o.resume?.length) each(root2, (el) => o.resume.some((s) => matches(el, s)) && listed.push(el));
	const visit = (list) => {
		for (const i of list) {
			if (!i.first) {
				visit(i.kids);
				continue;
			}
			const nodes = span(i.first, i.last);
			if (o.island && pure(i, nodes)) {
				i.first.f = [
					i.n0,
					i.n1,
					"s"
				];
				i.last.g = true;
				continue;
			}
			if (o.resume?.length && !listed.some((el) => within(nodes, el))) {
				i.first.f = [i.n0, i.n1];
				i.last.g = true;
				for (const n of nodes) each(n, (el) => el.interactive && el.setAttribute("aria-busy", "true"));
				continue;
			}
			visit(i.kids);
		}
	};
	visit(ctx.instances);
}
var errorOf = (x) => ({
	name: x?.name ?? "Error",
	message: x?.message ?? String(x)
});
var json = (v) => JSON.stringify(v ?? null).replace(/</g, "\\u003c").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
var settledOf = (r) => r.done[1] !== void 0 ? [null, errorOf(r.done[1])] : [r.done[0]];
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
export { markRanges as a, restore as c, lifetime as i, settledOf as l, dump as n, pass as o, json as r, renderApp as s, appHTML as t, stateOf as u };
