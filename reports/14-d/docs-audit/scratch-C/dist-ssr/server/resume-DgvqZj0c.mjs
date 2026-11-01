import { r as current, t as __export } from "./chunk-MLKGABMK-fYfkaYuw.mjs";
import { h as component$1 } from "./chunk-4NUU2K3Y-I1nqaecc.mjs";
__export({}, {
	app: () => app,
	component: () => component,
	route: () => route,
	routeLoad: () => routeLoad
});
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
var route = (n, loader) => Object.assign(() => loader(), { qn: n });
var routeLoad = (_n, load) => load;
var app = (r) => r;
export { routeLoad as i, component as n, route as r, app as t };
