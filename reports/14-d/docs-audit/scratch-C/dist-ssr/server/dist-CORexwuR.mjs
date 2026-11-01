import { A as signal, C as onCleanup, D as renderEffect, N as untrack, _ as dispose, a as handle, c as removeNodes, d as toNodes, f as Owner, g as computed, i as fill, j as swapOwner, k as runWithOwner, n as clear, s as range, t as R, u as span, x as mountScope, y as getOwner } from "./chunk-4NUU2K3Y-I1nqaecc.mjs";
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
var str = (v) => v == null || v === false ? null : v === true ? "" : "" + v;
var NONE = {};
var val = (fn) => typeof fn == "function" ? fn() : fn;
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
var Row = class extends Owner {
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
var DELEGATED = /^((dbl)?click|focus(in|out)|input|key(down|up)|(mouse|pointer)(down|move|out|over|up)|touch(end|move|start))$/;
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
export { prop as a, on as i, branch as n, template as o, list as r, toggleClass as s, attr as t };
