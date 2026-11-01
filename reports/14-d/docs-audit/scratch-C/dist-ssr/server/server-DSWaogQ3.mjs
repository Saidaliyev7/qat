import { A as signal, N as untrack, T as provide, g as computed, h as component, r as dynamic } from "./chunk-4NUU2K3Y-I1nqaecc.mjs";
var page = (c, o = {}) => ({
	c,
	a: o
});
var layout = (c, children, o = {}) => ({
	c,
	a: o,
	b: children
});
var TO = /* @__PURE__ */ Symbol.for("qat.redirect");
var NOT_FOUND = { [/* @__PURE__ */ Symbol.for("qat.notFound")]: true };
var redirect = (to) => ({ [TO]: to });
var cur = null;
var empty = () => ({
	path: "",
	params: {},
	url: new URL("http://localhost/")
});
var route = () => cur?.route ?? empty();
var went;
var navigate = (to) => (to && went?.(to), Promise.resolve());
var navigateHook = (fn) => void (went = fn);
var modOf = async (l) => {
	const m = await l();
	return m.default ?? m;
};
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
var OUTLET = /* @__PURE__ */ Symbol.for("qat.outlet");
function router(table, options = {}) {
	const toward = signal(null);
	const pending = computed(() => !!toward());
	pending.to = toward;
	const slot = (i) => () => {
		const L = cur?.levels[i];
		return L && untrack(() => {
			cur.on?.(i);
			const props = {
				get data() {
					return L.data;
				},
				...L.err
			};
			return component((p) => (L.def.b && !L.err && provide(OUTLET, slot(i + 1)), L.comp(p)), props);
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
var modeIn = (chain) => chain.findLast((x) => x?.a?.mode)?.a.mode;
function serve(res, fn) {
	const prev = cur;
	cur = res;
	try {
		return fn();
	} finally {
		cur = prev;
	}
}
var pageOf = (res) => res.levels[res.levels.length - 1]?.def.a;
var modeOf = (res) => pageOf(res)?.mode ?? modeIn(res.chain);
async function entries(routes) {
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
export { navigate as a, pageOf as c, router as d, serve as f, modeOf as i, peek as l, layout as n, navigateHook as o, levelOf as r, page as s, entries as t, resolve as u };
