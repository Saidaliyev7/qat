import { f as setProp, i as ext, n as context, o as SNode, r as current, u as serialize } from "./chunk-MLKGABMK-fYfkaYuw.mjs";
import { h as component } from "./chunk-4NUU2K3Y-I1nqaecc.mjs";
import { n as serverForms } from "./chunk-DCAOSPS6-A5lPuc5J.mjs";
import { c as pageOf, i as modeOf, l as peek, o as navigateHook, r as levelOf, t as entries, u as resolve } from "./server-DSWaogQ3.mjs";
import { n as headHTML, r as winners } from "./chunk-SQMJDA4I-DUXgtKFM.mjs";
import { a as markRanges, c as restore, i as lifetime, l as settledOf, n as dump, o as pass, r as json, s as renderApp, t as appHTML, u as stateOf } from "./chunk-KGT36OIX-BGyQqHXK.mjs";
import { AsyncLocalStorage } from "node:async_hooks";
import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { extname, join, normalize, sep } from "node:path";
import { gzipSync } from "node:zlib";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
var NONCE = "__QAT_CSP_NONCE__";
var styled = /* @__PURE__ */ new WeakMap();
var own = Object.getOwnPropertyDescriptor(SNode.prototype, "style");
Object.defineProperty(SNode.prototype, "style", {
	configurable: true,
	get() {
		const ctx = current();
		if (ctx && !this.w) this.w = true, (styled.get(ctx) ?? styled.set(ctx, []).get(ctx)).push(this);
		return own.get.call(this);
	}
});
var top = (n) => {
	while (n.parentNode) n = n.parentNode;
	return n;
};
var SAFE = /^(?!.*url\()[^;{}<>\\]*$/i;
function collect(ctx) {
	const all = styled.get(ctx);
	if (!all?.length) return "";
	const page = top(all[all.length - 1]);
	let n = 0;
	let css = "";
	for (const el of all) {
		if (top(el) !== page) continue;
		const decls = [...own.get.call(el).c].filter(([k, v]) => /^-{0,2}[\w-]+$/.test(k) && SAFE.test(v)).map(([k, v]) => `${k}:${v}`);
		if (!decls.length) continue;
		el.setAttribute("data-qs", String(++n));
		css += `[data-qs="${n}"]:not([style]){${decls.join(";")}}`;
	}
	return css;
}
var hooks = ext.done ? [ext.done] : [];
var done = (ctx) => {
	for (const h of hooks) h(ctx);
	const css = collect(ctx);
	if (css) ctx.css.set(`qs" nonce="${NONCE}`, css);
};
Object.defineProperty(ext, "done", {
	configurable: true,
	get: () => done,
	set: (h) => void hooks.push(h)
});
var RULES = /^(\[data-qs="\d+"\]:not\(\[style\]\)\{-{0,2}[\w-]+:(?!.*url\()[^;{}<>\\]*(;-{0,2}[\w-]+:(?!.*url\()[^;{}<>\\]*)*\})+$/i;
var BLOCK = /<style data-qat-css="qs"[^>]*>([\s\S]*?)<\/style>/;
var MAX = 6e3;
var b64 = (s) => btoa(String.fromCharCode(...new TextEncoder().encode(s))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
var unb64 = (s) => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0)));
var withStyles = (handler, o = {}) => async (request) => {
	const at = (o.base ?? "/") + "__qat/qs/";
	const path = new URL(request.url).pathname;
	if (path.startsWith(at) && path.endsWith(".css")) {
		let css = "";
		try {
			css = unb64(path.slice(at.length, -4));
		} catch {}
		return RULES.test(css) ? new Response(css, { headers: {
			"content-type": "text/css; charset=utf-8",
			"cache-control": "public, max-age=31536000, immutable"
		} }) : new Response("", { status: 404 });
	}
	const res = await handler(request);
	if (!res.body || !res.headers.get("content-type")?.includes("text/html")) return res;
	const reader = res.body.getReader();
	const first = await reader.read();
	if (first.done) return res;
	const text = new TextDecoder().decode(first.value);
	const m = BLOCK.exec(text);
	const head = !m ? text : text.replace(m[0], () => m[1].length > MAX ? "" : `<link rel="stylesheet" href="${at}${b64(m[1])}.css">`);
	const body = new ReadableStream({
		start: (c) => c.enqueue(new TextEncoder().encode(head)),
		pull: async (c) => {
			const r = await reader.read();
			r.done ? c.close() : c.enqueue(r.value);
		},
		cancel: (why) => reader.cancel(why)
	});
	return new Response(body, {
		status: res.status,
		statusText: res.statusText,
		headers: res.headers
	});
};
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
function constraints(el) {
	const a = (k) => el.getAttribute(k);
	return {
		type: el.localName === "input" ? (a("type") ?? "text").toLowerCase() : el.localName,
		required: el.hasAttribute("required"),
		min: a("min"),
		max: a("max"),
		step: a("step"),
		minlength: a("minlength"),
		maxlength: a("maxlength"),
		pattern: a("pattern")
	};
}
var EMAIL = /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*$/;
var FLOAT = /^-?(?:\d+|\d*\.\d+)(?:[eE][-+]?\d+)?$/;
var DATE = /^(\d{4,})-(\d\d)-(\d\d)$/;
var PATTERNED = /* @__PURE__ */ new Set([
	"text",
	"search",
	"url",
	"tel",
	"email",
	"password"
]);
var LENGTHED = /* @__PURE__ */ new Set([
	"text",
	"search",
	"url",
	"tel",
	"email",
	"password",
	"textarea"
]);
var num = (s) => s != null && FLOAT.test(s) ? +s : null;
var day = (s) => {
	const m = s ? DATE.exec(s) : null;
	if (!m) return null;
	const t = Date.UTC(+m[1], +m[2] - 1, +m[3]);
	const d = new Date(t);
	return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3] ? t / 864e5 : null;
};
var int = (s) => s != null && /^\d+$/.test(s) ? +s : null;
function sanitize(type, raw) {
	if (type === "checkbox") return {
		text: raw ? "on" : "",
		value: !!raw
	};
	let s = String(raw);
	if (type === "textarea") s = s.replace(/\r\n?/g, "\n");
	else if (type !== "select") s = s.replace(/[\r\n]/g, "");
	if (type === "email" || type === "url") s = s.replace(/^[\t\n\f\r ]+|[\t\n\f\r ]+$/g, "");
	if (type === "number") return {
		text: s,
		value: FLOAT.test(s) ? +s : void 0
	};
	return {
		text: s,
		value: s
	};
}
function validity(c, raw) {
	const out = /* @__PURE__ */ new Set();
	const { text } = sanitize(c.type, raw);
	const empty = text === "";
	if (c.type === "checkbox") {
		if (c.required && !raw) out.add("valueMissing");
		return out;
	}
	if (c.type === "number" && !empty && !FLOAT.test(text)) return out.add("badInput");
	if (c.type === "date" && !empty && day(text) === null) return out.add("badInput");
	if (c.required && empty) out.add("valueMissing");
	if (empty) return out;
	if (c.type === "email" && !EMAIL.test(text) || c.type === "url" && !URL.canParse(text)) out.add("typeMismatch");
	if (c.pattern != null && PATTERNED.has(c.type)) {
		let re = null;
		try {
			re = new RegExp(`^(?:${c.pattern})$`, "v");
		} catch {}
		if (re && !re.test(text)) out.add("patternMismatch");
	}
	if (LENGTHED.has(c.type)) {
		const max = int(c.maxlength);
		const min = int(c.minlength);
		if (max !== null && text.length > max) out.add("tooLong");
		if (min !== null && text.length < min) out.add("tooShort");
	}
	if (c.type === "number" || c.type === "date") {
		const read = c.type === "number" ? num : day;
		const v = read(text);
		const min = read(c.min);
		const max = read(c.max);
		if (min !== null && v < min) out.add("rangeUnderflow");
		if (max !== null && v > max) out.add("rangeOverflow");
		if ((c.step ?? "").toLowerCase() !== "any") {
			const s = num(c.step);
			const step = s !== null && s > 0 ? s : 1;
			const q = (v - (min ?? 0)) / step;
			if (Math.abs(q - Math.round(q)) > 1e-9) out.add("stepMismatch");
		}
	}
	return out;
}
function defaultMessage(c, flag, text) {
	switch (flag) {
		case "valueMissing": return c.type === "checkbox" ? "Please check this box if you want to proceed." : c.type === "select" ? "Please select an item in the list." : "Please fill out this field.";
		case "typeMismatch": return c.type === "email" ? "Please enter an email address." : "Please enter a URL.";
		case "patternMismatch": return "Please match the requested format.";
		case "tooLong": return `Please shorten this text to ${c.maxlength} characters or less (you are currently using ${text.length} characters).`;
		case "tooShort": return `Please lengthen this text to ${c.minlength} characters or more (you are currently using ${text.length} characters).`;
		case "rangeUnderflow": return `Value must be greater than or equal to ${c.min}.`;
		case "rangeOverflow": return `Value must be less than or equal to ${c.max}.`;
		case "stepMismatch": return "Please enter a valid value.";
		case "badInput": return c.type === "number" ? "Please enter a number." : "Please enter a valid value.";
		default: return "invalid";
	}
}
function validate(r, data) {
	const values = {};
	const texts = {};
	const cons = {};
	for (const [name, el] of r.els) {
		const c = cons[name] = constraints(el);
		if (el.localName === "input" && !el.hasAttribute("type") && r.schema[name]?.type) c.type = r.schema[name].type;
		const s = sanitize(c.type, c.type === "checkbox" ? data.has(name) : String(data.get(name) ?? ""));
		texts[name] = s.text;
		values[name] = s.value;
	}
	const messages = {};
	for (const [name] of r.els) {
		const rule = r.schema[name] ?? {};
		const c = cons[name];
		const flags = validity(c, c.type === "checkbox" ? !!values[name] : texts[name]);
		const custom = rule.validate?.(values[name], values);
		if (typeof custom === "string" || custom === false) flags.add("customError");
		const flag = FLAGS.find((f) => flags.has(f));
		const m = rule.message;
		messages[name] = !flag ? "" : typeof custom === "string" ? custom : typeof m === "string" ? m : m?.[flag] || (flag === "customError" ? "invalid" : defaultMessage(c, flag, texts[name]));
	}
	return {
		messages,
		values
	};
}
serverForms((self, schema, values, messages, forced, attempted, els) => {
	const ctx = current();
	if (!ctx) return;
	const id = (ctx.forms ??= []).push({
		self,
		schema,
		values,
		forced,
		els
	}) - 1;
	const sub = ctx.sub;
	if (sub?.id !== id) return;
	for (const k in schema) {
		const t = schema[k].type ?? "textarea";
		values[k] = sub.values ? sub.values[k] : sanitize(t, t === "checkbox" ? sub.data.has(k) : String(sub.data.get(k) ?? "")).value;
	}
	Object.assign(messages, sub.messages);
	Object.assign(forced, sub.errors);
	attempted.set(true);
});
ext.done = (ctx) => {
	ctx.forms?.forEach((r, id) => {
		const el = r.els.values().next().value?.closest("form");
		if (el) {
			el.hasAttribute("method") || el.setAttribute("method", "post");
			const to = new URL(ctx.url);
			to.searchParams.set("qat-form", String(id));
			el.setAttribute("action", to.pathname + to.search);
		}
		for (const [name, f] of r.els) {
			const rule = r.schema[name] ?? {};
			f.hasAttribute("name") || f.setAttribute("name", name);
			if (f.localName === "input" && rule.type && !f.hasAttribute("type")) f.setAttribute("type", rule.type);
			const type = constraints(f).type;
			const v = r.values[name];
			if (type === "checkbox") v ? f.setAttribute("checked", "") : f.removeAttribute("checked");
			else if (v != null && v !== "" && type !== "password" && type !== "file") setProp(f, "value", v);
			if (ctx.sub?.id === id) f.setAttribute("aria-invalid", String(!!r.self.errors[name]));
		}
	});
};
var nav = new AsyncLocalStorage();
navigateHook((to) => nav.getStore()?.(to));
var see = (to) => new Response(null, {
	status: 303,
	headers: { location: String(to) }
});
ext.post = async (request, url, render, pass) => {
	const origin = request.headers.get("origin");
	if (origin && origin !== "null" && origin !== url.origin) return new Response("Forbidden: a cross-site form post", { status: 403 });
	const id = Number(url.searchParams.get("qat-form"));
	if (!url.searchParams.has("qat-form") || !Number.isInteger(id)) return render();
	const type = request.headers.get("content-type") ?? "";
	if (!/^(application\/x-www-form-urlencoded|multipart\/form-data)/.test(type)) return new Response("Unsupported Media Type", { status: 415 });
	const sub = {
		id,
		data: await request.formData(),
		errors: {}
	};
	const back = new URL(url);
	back.searchParams.delete("qat-form");
	const ctx = context(url, request);
	ctx.sub = sub;
	try {
		await pass(ctx);
		const r = ctx.forms?.[id];
		if (!r) return render();
		Object.assign(sub, validate(r, sub.data));
		if (Object.values(sub.messages).every((m) => !m)) {
			let to;
			if (r.self.qh) await nav.run((t) => void (to ??= t), () => r.self.qh(sub.values));
			for (const [k, v] of Object.entries(r.forced)) if (v) sub.errors[k] = v;
			if (!Object.keys(sub.errors).length) return see(to ? new URL(to, url) : back);
		}
	} finally {
		ctx.dispose?.();
	}
	return render(sub);
};
var BOOT = `(()=>{const q=[];self.__qatq=q;const h=e=>{const r=self.__qatr;if(!r||r(e.target)){q.push(e);e.stopImmediatePropagation();(e.type=="click"||e.type=="submit")&&e.preventDefault()}};for(const t of["click","input","change","keydown","submit"])addEventListener(t,h,true)})()`;
var escAttr = (s) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;");
function page$1(template, p) {
	let html2 = template;
	if (/<title[\s>]/i.test(p.head)) html2 = html2.replace(/<title[\s>][\s\S]*?<\/title>/i, "");
	for (const m of p.head.matchAll(/<meta\s[^>]*?(?:name|property)="([^"]+)"/g)) html2 = html2.replace(new RegExp(`<meta\\s[^>]*?(?:name|property)=["']?${m[1].replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}["']?[^>]*>`, "i"), "");
	const scripts = [];
	html2 = html2.replace(/<script\b(?=[^>]*\btype=["']?module["']?)(?=[^>]*\bsrc=)[^>]*><\/script>/gi, (s) => (scripts.push(s.replace(/<script\b/i, "<script async")), ""));
	let sri = {};
	try {
		sri = JSON.parse(/<script type="importmap"[^>]*>([\s\S]*?)<\/script>/.exec(html2)?.[1] ?? "{}").integrity ?? {};
	} catch {}
	const links = p.css.map((h) => `<link rel="stylesheet" href="${escAttr(h)}">`).join("") + p.preload.filter((h) => !html2.includes(`href="${h}"`)).map((h) => `<link rel="modulepreload" href="${escAttr(h)}"${sri[h] ? ` integrity="${sri[h]}"` : ""}>`).join("");
	html2 = html2.replace(/<\/head>/i, `<script>${BOOT}<\/script>${p.head}${links}${p.extra ?? ""}</head>`);
	const re = new RegExp(`(<([\\w-]+)[^>]*\\bid=["']?${p.root}["']?[^>]*>)\\s*(</\\2>)`, "i");
	if (!re.test(html2)) html2 = html2.replace(/<body([^>]*)>/i, (b) => `${b}<div id="${p.root}"></div>`);
	html2 = html2.replace(re, (_, open, _tag, close) => open + p.app + close);
	const end = html2.search(/<\/body>/i);
	const head = end < 0 ? html2 : html2.slice(0, end);
	const tail = end < 0 ? "" : html2.slice(end);
	return [`${head}<script type="qat/state" id="qat-state">${p.state}<\/script>${scripts.join("")}`, tail];
}
var dataChunk = (id, json2) => `<script type="qat/data" for="${id}" id="qat-d${id}">${json2}<\/script>`;
var isRouter = (a) => typeof a === "function" && "pending" in a && "navigate" in a;
var html = (body, status = 200, headers = {}) => new Response(body, {
	status,
	headers: {
		"content-type": "text/html; charset=utf-8",
		...headers
	}
});
function createHandler(o) {
	if (o.cache) restore(o.cache);
	const root = o.root ?? "app";
	const done = new Map(Object.entries(o.pages ?? {}));
	return (request2) => serve(request2).catch((e) => {
		console.error(e);
		return html("<!doctype html><title>500</title><h1>Internal Server Error</h1>", 500);
	});
	async function serve(request2) {
		const asset = await o.assets?.(request2);
		if (asset) return asset;
		const url = new URL(request2.url);
		if (isRouter(o.app) && (peek(o.app, url)?.mode ?? o.mode ?? "client") === "client") return html(o.template);
		const res = isRouter(o.app) ? await resolve(o.app, url, request2.signal) : null;
		if (res?.location) return new Response(null, {
			status: 302,
			headers: { location: res.location }
		});
		const mode = (res && modeOf(res)) ?? o.mode ?? (res ? "client" : "server");
		if (mode === "client") return html(o.template);
		if (request2.method === "POST" && ext.post) return ext.post(request2, url, async (sub) => {
			const r2 = await renderPage(o, request2, url, res, mode, root, sub);
			return html(r2.stream, sub ? 422 : r2.status);
		}, (ctx) => (ctx.route = res, ctx.mode = mode, renderApp(ctx, viewOf(o.app))));
		if (mode === "static" && done.has(url.pathname)) return html(done.get(url.pathname), res?.status);
		const r = await renderPage(o, request2, url, res, mode, root);
		if (mode !== "static" && !o.prerender) return html(r.stream, r.status);
		const text = await new Response(r.stream).text();
		r.status === 200 && done.set(url.pathname, text);
		return html(text, r.status);
	}
}
var viewOf = (app) => isRouter(app) ? app : () => component(app, {});
async function renderPage(o, request2, url, res, mode, root = "app", sub) {
	const ctx = context(url, request2);
	ctx.route = res;
	ctx.mode = o.prerender ? "static" : mode;
	ctx.sub = sub;
	const view = viewOf(o.app);
	let el = await renderApp(ctx, view);
	for (let i = 0; (mode === "static" || o.prerender) && i < 4; i++) {
		const open = ctx.loads.filter((r) => r.p && !r.done);
		if (!open.length) break;
		await Promise.allSettled(open.map((r) => r.p));
		ctx.dispose?.();
		el = pass(ctx, view);
	}
	const opts = res ? pageOf(res) : void 0;
	if (opts?.resume?.length || mode === "island") markRanges(ctx, el, {
		resume: opts?.resume,
		island: mode === "island"
	});
	ext.done?.(ctx);
	await ext.remotes?.(ctx);
	const modules = [];
	const css = [];
	const preload = /* @__PURE__ */ new Set();
	for (const L of res?.levels ?? []) {
		const m = L.n !== void 0 && (o.modules?.[L.n] ?? ext.module?.(L.n));
		if (!m) continue;
		modules.push([L.n, m.file]);
		css.push(...m.css ?? []);
		if (o.preload !== false) for (const f of [m.file, ...m.imports ?? []]) preload.add(f);
	}
	const state = stateOf(ctx, modules, res);
	ext.state?.(ctx, state, css);
	const parts = {
		app: appHTML(el),
		root,
		head: headHTML(winners(ctx.head)),
		css,
		preload: [...preload],
		state: json({
			r: root,
			...state
		}),
		extra: [...ctx.css].map(([id, t]) => `<style data-qat-css="${id}">${t}</style>`).join("")
	};
	ctx.dispose?.();
	const [first, last] = page$1(o.template, parts);
	const enc = new TextEncoder();
	const late = ctx.loads.map((r, n) => [r, ctx.ids ? ctx.ids(n) : n]).filter(([r, id]) => r.late && id !== null);
	const deferred = (res?.info ?? []).map((d, i) => [d, i]).filter(([d, i]) => d.n !== void 0 && d.load && (d.defer || !res.settled[i]));
	return {
		stream: new ReadableStream({ start(c) {
			c.enqueue(enc.encode(first));
			let open = late.length + deferred.length;
			let closed = false;
			const close = () => {
				if (closed) return;
				closed = true;
				clearTimeout(timer);
				c.enqueue(enc.encode(last));
				c.close();
			};
			const timer = setTimeout(close, o.timeout ?? 1e4);
			const sent = () => --open || close();
			if (!open) return close();
			for (const [r, id] of late) r.p.then(() => 0, () => 0).then(() => closed || (c.enqueue(enc.encode(dataChunk(id, json(settledOf(r))))), sent()));
			for (const [d, i] of deferred) res.data[i].then((v) => [v], (x) => [null, {
				name: x?.name ?? "Error",
				message: x?.message ?? String(x)
			}]).then((v) => closed || (c.enqueue(enc.encode(dataChunk("r" + d.n, json(v)))), sent()));
		} }),
		status: res?.status ?? 200,
		ctx
	};
}
var DELTA_WAIT = 2e3;
function hashOf(json) {
	let h = 0;
	for (let i = 0; i < json.length; i++) h = h * 31 + json.charCodeAt(i) | 0;
	return (h >>> 0).toString(36);
}
var VARY = "accept, x-qat-from, x-qat-have";
var none = () => new Response(null, {
	status: 204,
	headers: { vary: VARY }
});
var isC = (n, d) => n?.nodeType === 8 && n.e === d;
function find(n, tag) {
	for (let c = n.firstChild; c; c = c.nextSibling) {
		if (c.nodeType !== 1) continue;
		if (c.localName === tag) return c;
		const f = find(c, tag);
		if (f) return f;
	}
	return null;
}
function levelNodes(root, k) {
	let c = root;
	for (let i = 0; i < k && c; i++) c = find(c, "qat-outlet");
	if (!c) return null;
	const out = [];
	let n = k ? c.firstChild : c.firstChild?.nextSibling?.nextSibling ?? null;
	for (let d = 0; n; n = n.nextSibling) {
		if (!k && isC(n, "]") && !d--) break;
		if (!k && isC(n, "[")) d++;
		out.push(n);
	}
	return out;
}
async function deltaResponse(o, request, url) {
	const app = o.app;
	if (typeof app !== "function" || !("navigate" in app)) return none();
	const opts = peek(app, url);
	const mode = opts?.mode ?? o.mode ?? "client";
	if (mode === "client" || opts?.speculate || opts?.keep) return none();
	const res = await resolve(app, url, request.signal);
	if (res.status !== 200 || res.location) return none();
	await Promise.allSettled(res.data);
	const from = request.headers.get("x-qat-from");
	const at = from === null ? null : levelOf(app, new URL(from, url), res);
	const ctx = context(url, request);
	ctx.route = res;
	ctx.mode = mode;
	const starts = [];
	res.on = (i) => starts[i] = ctx.n;
	const view = app;
	let el = await renderApp(ctx, view);
	const until = Date.now() + Math.min(o.timeout ?? 1e4, DELTA_WAIT);
	for (let i = 0; i < 4; i++) {
		const open = ctx.loads.filter((r) => r.p && !r.done);
		const left = until - Date.now();
		if (!open.length || left <= 0) break;
		let t;
		await Promise.race([Promise.allSettled(open.map((r) => r.p)), new Promise((r) => t = setTimeout(r, left))]);
		clearTimeout(t);
		ctx.dispose?.();
		el = pass(ctx, view);
	}
	const body = { v: 1 };
	const have = new Map((request.headers.get("x-qat-have") ?? "").split(",").map((x) => x.split(":")));
	const d = {};
	let shared = true;
	res.levels.forEach((L, i) => {
		const s = res.settled[i];
		if (L.n === void 0 || !s) return;
		if (res.info[i]?.load) shared = false;
		if (s.length > 1) return void (d[L.n] = [null, {
			name: s[1]?.name ?? "Error",
			message: s[1]?.message ?? String(s[1])
		}]);
		if (have.get("" + L.n) !== hashOf(JSON.stringify(s[0] ?? null))) d[L.n] = [s[0]];
	});
	body.d = d;
	const l = {};
	if (at) {
		const base = starts[at.k] ?? ctx.n;
		body.k = at.k;
		ctx.loads.forEach((r, id) => {
			if (id < base || !r.done || r.user) return;
			l[id - base] = settledOf(r);
			if (r.options.cache === "user" || lifetime(r.options.cache) === null) shared = false;
		});
		if (at.same) body.r = 1;
		else {
			const h = levelNodes(el, at.k)?.map((n) => serialize(n)).join("");
			if (h !== void 0 && h.length <= 24e3) body.h = h;
		}
	}
	body.l = l;
	ctx.dispose?.();
	return new Response(JSON.stringify(body), { headers: {
		"content-type": "application/qat-delta+json",
		vary: VARY,
		"cache-control": shared && mode === "static" ? "public, max-age=0, must-revalidate" : "private, no-store"
	} });
}
var withDelta = (handler, o) => (request) => request.headers.get("accept")?.includes("application/qat-delta") ? deltaResponse(o, request, new URL(request.url)).catch((e) => (console.error(e), none())) : handler(request);
var SEED_MAX = 5e4;
var LIMIT = ". A load that is already resolved at render time is seeded, not streamed, even with `stream: 'deferred'`: only data still pending when the page is written streams (a database or network call, not a value in memory)";
var kb = (n) => (n / 1e3).toFixed(n < 1e4 ? 1 : 0) + " kB";
var bytes = (s) => new TextEncoder().encode(s).length;
function seedWarning(route, state, max = SEED_MAX) {
	const size = bytes(state);
	if (size <= max) return null;
	let s = {};
	try {
		s = JSON.parse(state);
	} catch {}
	const top = [...Object.entries(s.d ?? {}).map(([n, v]) => ({
		what: `route data #${n}`,
		size: bytes(JSON.stringify(v))
	})), ...Object.entries(s.l ?? {}).map(([n, v]) => ({
		what: `load #${n}`,
		size: bytes(JSON.stringify(v))
	}))].sort((a, b) => b.size - a.size).slice(0, 3);
	const parts = top.map((t) => `${t.what} ${kb(t.size)}`).join(", ") || "the state";
	const hint = top.some((t) => t.what.startsWith("load")) ? LIMIT : "";
	return {
		$schema: "https://qat.dev/schemas/server-warning.v1.json",
		version: 1,
		code: "QX-RESUME-LARGE-SEED",
		severity: "warning",
		route,
		size,
		max,
		top,
		message: `the route \`${route}\` sends ${kb(size)} of seeds for resume (more than ${kb(max)}): ${parts}. Stream what is not needed first (\`stream: 'deferred'\`), send less (chunk or page the data), or leave per-user data to the browser (\`cache: 'user'\`)${hint}`
	};
}
var STATE = /<script type="qat\/state" id="qat-state">([\s\S]*?)<\/script>/;
function withSeedCheck(handler, o = {}) {
	const seen = /* @__PURE__ */ new Set();
	const warn = o.onWarn ?? ((w) => console.warn(`[qat] ${w.code} ${w.message}`));
	return async (request) => {
		const res = await handler(request);
		const path = new URL(request.url).pathname;
		if (!res.body || seen.has(path) || !res.headers.get("content-type")?.startsWith("text/html")) return res;
		let head = "";
		let done = false;
		const dec = new TextDecoder();
		const look = new TransformStream({ transform(chunk, c) {
			c.enqueue(chunk);
			if (done) return;
			head += dec.decode(chunk, { stream: true });
			const m = STATE.exec(head);
			if (!m && head.length < 4e6) return;
			done = true;
			head = "";
			if (!m || seen.has(path)) return;
			seen.add(path);
			const w = seedWarning(path, m[1], o.max);
			if (w) warn(w);
		} });
		return new Response(res.body.pipeThrough(look), {
			status: res.status,
			statusText: res.statusText,
			headers: res.headers
		});
	};
}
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
const EMPTY = "<script type=\"application/json\" id=\"qat-env\">{}<\/script>";
/**
* The values of the runtime names in `source` (process.env, a Worker's `env`): `PUBLIC_X`, or
* `QAT_PUBLIC_X` as in the build (D109). Unset and empty ones are left out (the page reports them).
* @param {string[]} names
* @param {Record<string, unknown> | undefined} source
*/
function runtimeEnv(names, source) {
	/** @type {Record<string, string>} */
	const out = {};
	for (const k of names) {
		const v = source?.[k] ?? source?.["QAT_" + k];
		if (v != null && v !== "") out[k] = String(v);
	}
	return out;
}
/** a page with its `#qat-env` filled (the empty element the build wrote; a filled one is kept) */
const fillEnv = (html, values) => Object.keys(values).length ? html.replace(EMPTY, `<script type="application/json" id="qat-env">${JSON.stringify(values).replace(/</g, "\\u003c")}<\/script>`) : html;
/**
* Set the server's `import.meta.env` (`globalThis.__qat_env`: the build's values and the runtime
* ones) before the app's modules run, and return the runtime values for the pages.
* @param {{ names: string[], build: Record<string, unknown> }} env
* @param {Record<string, unknown> | undefined} source
*/
function setEnv(env, source) {
	const values = runtimeEnv(env.names, source);
	if (env.names.length) /** @type {any} */ globalThis.__qat_env = {
		...env.build,
		...values
	};
	return values;
}
const env = setEnv({
	"names": [],
	"build": {
		"MODE": "production",
		"DEV": false,
		"PROD": true,
		"BASE_URL": "/"
	}
}, process.env);
const { default: routes } = await import("./routes-D-bG3Yla.mjs");
const dist = fileURLToPath(new URL("..", import.meta.url));
const read = (f) => readFileSync(dist + f, "utf8");
const meta = JSON.parse(read("server/routes.json"));
const page = (p) => "server/pages" + (p.endsWith("/") ? p + "index" : p) + ".html";
const assets = serveStatic(dist);
const shell = read("index.html");
const options = {
	app: routes,
	template: fillEnv(shell, env),
	modules: meta.modules,
	mode: process.env.QAT_MODE || meta.mode,
	cache: existsSync(dist + "server/cache.json") ? ((c) => c.version ? c.entries : c)(JSON.parse(read("server/cache.json"))) : void 0,
	pages: Object.fromEntries((meta.pages ?? []).map((p) => [p, fillEnv(read(page(p)), env)])),
	assets
};
const handler = withStyles(withSeedCheck(withDelta(createHandler(options), options)), { base: "/" });
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) listen(handler).then(({ url }) => console.log("qat server on " + url));
export { createHandler, dump as dumpCache, entries, handler, options, routes, shell };
