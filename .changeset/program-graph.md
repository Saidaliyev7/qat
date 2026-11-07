---
'@qatjs/compiler': minor
'@qatjs/toolchain': minor
'@qatjs/schemas': minor
'@qatjs/graph': minor
---

The program graph: `qatjs compress` writes `dist/graph.json` and a slice per route (`dist/graph/`), `qatjs dev` keeps `.qat/graph.json` up to date on every transform, `qatjs graph` prints a route's, a signal's or a component's neighborhood (table or Mermaid), and the new `@qatjs/graph` reads it (`readers`, `writers`, `reach`, `diff`, `merge`). Ids are `<path>#<declaration>`, the same ones `__qat.explain()` reports. The compiler's `compile(…, { program: true })`, `moduleGraph()` and `compileRoutes(…, { program: true })` make each file's part.
