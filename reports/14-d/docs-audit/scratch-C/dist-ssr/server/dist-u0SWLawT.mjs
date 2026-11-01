import { A as signal, C as onCleanup, M as u, N as untrack, T as provide, b as inject, m as batch, v as effect } from "./chunk-4NUU2K3Y-I1nqaecc.mjs";
var seeds;
var resumeLoads = (source) => seeds = source;
var LoadCache = /* @__PURE__ */ Symbol("qat.load.cache");
var createCache = () => /* @__PURE__ */ new Map();
var globalCache = createCache();
var entry = () => ({
	a: signal(void 0),
	b: signal(void 0),
	e: signal(false),
	c: 0,
	f: /* @__PURE__ */ new Set()
});
var keyOf = (key) => JSON.stringify(key, (_, v) => (v = u(v), v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort()) : v));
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
export { resumeLoads as a, keyOf as i, createCache as n, createLoad as r, LoadCache as t };
