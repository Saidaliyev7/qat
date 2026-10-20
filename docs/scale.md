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

Not a target, for completeness: the first page in dev takes about 870 ms here, because it loads all
300 components (the header's subtree) as separate modules, each transformed on first request;
later pages reuse them.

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
