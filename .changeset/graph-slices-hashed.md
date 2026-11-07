---
'@qatjs/compiler': minor
'@qatjs/toolchain': minor
'@qatjs/schemas': minor
'@qatjs/graph': minor
---

The program graph's runtime files are named by their content, as the JavaScript chunks are: `dist/graph/chunks/<chunk>-<hash>.json` and `dist/graph/routes/<route>-<hash>.json`, with `dist/graph/index.json` naming each route's slice and each slice naming its parts' files; an edit renames only what it changed, and what a build no longer names is removed. A primitive-only `state<T>` type argument gives its kinds as the value domain (`state<number | null>` → `['number', 'null']`). A route's `catch:` pages are a `catches` edge (not its initial set), a route carries its `page(…, { budget })`, and entry chunks are marked. An incremental `compress` sends the graph worker only the graphs it reads.
