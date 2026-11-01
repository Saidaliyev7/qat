import { A as signal, o as insert, w as onMount } from "./chunk-4NUU2K3Y-I1nqaecc.mjs";
import { o as template } from "./dist-CORexwuR.mjs";
const _tpl$1 = /*#__PURE__*/ template("<main><h1>Worker</h1><p id=\"sum\"></p></main>");
function WorkerPage() {
	const total = signal(null);
	onMount(() => {
		const w = new Worker(new URL("../workers/sum.ts", import.meta.url), { type: "module" });
		w.onmessage = (e) => total.set(e.data);
		w.postMessage(100);
		return () => w.terminate();
	});
	return (() => {
		const _main$1 = _tpl$1();
		const _p$1 = _main$1.firstChild.nextSibling;
		insert(_p$1, () => total() === null ? "adding 1…100 in a worker" : `1 + … + 100 = ${total()}`);
		return _main$1;
	})();
}
export { WorkerPage as default };
