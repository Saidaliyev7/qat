# Scale

Measured on a generated app of **103,472 lines in 1,308 files**: 1,000 routes, 300 components (a
tree: every page renders the header, the root of all 300), one store. The generator and the
scripts are in `benchmarks/scale`; numbers from an 11-core Apple Silicon laptop, Node 22.

| | Measured (median) | Target |
|---|---|---|
| `qat dev` cold start (server ready) | **12 ms** (53 ms including Node's own start) | < 300 ms |
| HMR, a leaf component | **18 ms** (9–21) | < 50 ms |
| HMR, the shared header (re-creates its 300-component subtree) | **38 ms** (31–44) | < 50 ms |
| `qat compress` (1,000 route chunks) | **2.8 s** | < 5 s |
| `qat check` (compiler + TypeScript) | **11.1 s** (compiler checks alone: 2.3 s) | < 15 s |
| completion in VS Code on a 2,045-line `.qx`, after an edit | **98 ms** (p95 140 ms; first 68 ms) | < 200 ms |

### The first page in dev (Phase 6)

Phase 5 measured the first page at 870 ms: it loads the header's 300-component subtree as about 300
separate modules, each compiled on its first request. Now (median of 5; "in page" is navigation
to the page's `<h1>` in the DOM, "with driver" adds Playwright's round trips, as in Phase 5):

| First page (`/p500`) | in page | with driver | target |
|---|---|---|---|
| a later `qat dev` start (compiled components kept), HTTP/1.1 | **182 ms** | **216 ms** | < 300 ms |
| the same, HTTP/2 (`--https`) | 189 ms | 226 ms | < 300 ms |
| the first start on a machine (`--force`: nothing kept), HTTP/1.1 | 385 ms | 419 ms | < 300 ms (missed) |
| the same, HTTP/2 | 368 ms | 418 ms | < 300 ms (missed) |

What changed, in the order of the remedy rule (D115):

1. **The compiler, profiled:** 41% of a component's compile was the generic AST walk rebuilding
   every node's child list on each of a dozen passes. Child lists are now computed once per
   compile, and the parser hands over its AST without a JSON round trip (oxc's raw transfer).
   300 components: 539 → 315 ms.
2. **No waterfall:** the page carries `modulepreload` hints for its route's whole module set, and
   the server starts compiling all of them when the page is requested.
3. **A worker pool** (4 workers for this app: past four, each compile slows down on this machine).
4. **Nothing compiled twice:** compiled components are kept in `node_modules/.qat/transform`
   across restarts.
5. **HTTP/2** (`qat dev --https`): measured, it hardly matters on localhost once the server keeps
   up.

The first start on a fresh machine still misses the target: about 130 ms of compiling, 70 ms of
rendering 300 components, and the rest is module evaluation. That stays an open issue; dev is not
bundled.

## The one miss, and why there is no Rust port

`qat check` first measured **22 s**. A CPU profile put 70% of it in TypeScript's checker (relating
JSX attributes to each tag's attribute type), 14% in Qat's compiler, and I/O at noise level — so a
Rust compiler would not have moved it. Two fixes, both in TypeScript:

- each tag's attribute type is one flattened object type instead of an intersection of four
  (about 17% of the checker's time on JSX-heavy files);
- a project of more than 200 files is type-checked in worker threads, each with a program rooted
  at its share of the files (TypeScript loads only what they import); the result is the same as a
  serial check (tested).

**Decision (DECISIONS D98):** no Rust anywhere in the compiler for v1. Bundling already runs in
Rust (Rolldown); the compiler, `check`, the language server and the browser playground are
TypeScript. In one line: *Rust bundler, TypeScript compiler.* Rust stays reserved for a hot spot
that profiling attributes to the compiler itself, ported alone through napi.
