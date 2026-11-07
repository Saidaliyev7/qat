# @qatjs/server and @qatjs/resume — design (Phase 7a render core)

Qat never hydrates. The server runs setup once and serializes the DOM it built; the client runs
setup again but **claims** the server's nodes instead of cloning templates, and the only data that
crosses the wire is signal values: the results of `load`s (component and route) and the route.

## 1. String renderer

`@qatjs/server` implements the core's `Renderer` over light, DOM-shaped nodes (`SNode`:
`firstChild/nextSibling/parentNode`, attributes, `classList`, `style`, `textContent`,
`cloneNode`). `template(html)` parses once with a small HTML parser that only has to agree with the
browser's `<template>` parse for compiler output (void elements, raw text, `<!>` markers, a
`<tbody>` inserted under `<table>`), then clones. Compiled code walks and binds these nodes exactly
as it does in the browser. `serialize(node)` writes HTML: text escaped, attributes quoted,
properties reflected (`value`, `checked`, `textContent`, …), `style` attributes left out (the
strict CSP of D132 forbids them; the client sets them through the CSSOM on resume, as today).

**Comments are the protocol.** Every comment the runtime creates is written with a one-character
tag so the client can parse structure without a node table:

| written | what |
|---|---|
| `<!---->` | a template marker (`<!>` in a template) |
| `<!--[-->` … `<!--]-->` | a range: `dynamic`, `branch`, `list`, `{try}`, `render` (the renderer sees `fragment(); comment(); comment()`) |
| `<!--\|-->` | a multi-node list row's start |
| `<!--,-->` | before every runtime text node: keeps adjacent texts apart, keeps an empty text, and makes the client re-claim the text through `text()` instead of the in-place fast path |
| `<!--q:a:b-->` … `<!--/q-->` | a deferred component (prioritized resume, island): `a`/`b` are the load counter at its start and end |

Declarative Shadow DOM: `define(tag, C, { shadow: true })` on the server (alias of `@qatjs/core/element`)
renders `C` into `<template shadowrootmode="open">`; light-DOM custom elements are left to the
client (their connected callback takes the initial children as slots).

## 2. Rendering a request

`render(app, { url, request })` runs one **synchronous pass** inside a per-request owner root:
`provide(LoadCache, createCache())`, a route context, and a `<Head>` collector. Setup runs, render
effects (bindings) run, and the pass throws out of the outer `component()` before the mount scope
flushes, so `mount`, `effect` and `idle` never run on the server (they are client behaviour). The
root is disposed when the response ends. `store.scoped` stores are per request because they are
created inside that root; a global `store()` is a process singleton (the Phase 7 check rule).

The router runs first (`@qatjs/router/server`, same table, same `Def`s): guards, then the chain's
loads in parallel (`parent()` as on the client), then the modules. `throw redirect()` → 302 with
`Location`; `notFound()` → the `'*'` route with 404; a failed load → the nearest `catch` page with
500. Then the pass renders the chain with the same node structure as the client router
(`dynamic(slot(0))`, `provide(OUTLET, slot(i + 1))`).

`load()` asks a hook in `@qatjs/load` (`resumeLoads`) for a **seed**: `[0, data, error]` (render the
value), `[1, fn]` (run `fn` now), `[2]` (loading, not run). On the server every load gets a
positional id (creation order in the pass) and its fn is wrapped to record its settlement.

## 3. Per-signal cache (`load(fn, { cache, then, stream })`)

| `cache` | server | client on resume |
|---|---|---|
| none / `'user'` | run per request, never shared; streamed if still pending | value seeded, no fetch |
| `'user'` on a `'static'` route | not run (a build has no user): the skeleton (`loading`) is rendered | runs normally |
| `'static'` | run once (at build for prerendered URLs, else first request), kept forever | value seeded, no fetch |
| `'5m'`, `'30s'`, … | fresh within the duration; after it the stale value is served and revalidated in the background | value seeded |
| `then: 'user'` | the public (`cache`) value is rendered | seeded, then fetched; only its own nodes update |

Entries are keyed by the load's `key` (structural) or, without one, by path + position. The value,
not an HTML string, is cached: the pass is deterministic given its values, so the fragment bound to
the load comes out identical and the split between cached and per-user parts follows from the
binding graph with no annotation.

## 4. Streaming

The response is a `ReadableStream`. Chunk 1 is the whole document: `<head>` (with `<Head>`'s
winners marked `data-qat-head`, the chain's CSS and modulepreloads, the event-queue bootstrap), the
body with the app, `<script type="qat/state">` (route data, settled loads, the chain's module
indices, the ids of pending loads — their markers) and the module scripts with `async` (so they run
before the stream ends). Every load still pending renders its skeleton. Each settles into
`<script type="qat/data" for="<id>" id="qat-d<id>">[data] or [null, error]</script>`, appended in completion order; the
resume runtime resolves the waiting signal when the chunk is parsed. `stream: 'critical'` loads
block chunk 1: the pass is run, the critical loads awaited, and the pass run again with their
values (other loads keep their first-pass request: same ids).

## 5. Resume (`@qatjs/resume`, client)

A **claim renderer** is swapped in before the app renders and stays the renderer afterwards (its
`template()` claims during a pass and clones otherwise). It keeps a stack of frames, each a list of
runs of server siblings still to claim:

- `template(html)()` takes the next element of the current run, checks it against the template
  (tags, static attributes and text), records the template's holes as runs — content in front of a
  marker, or the children of an element empty in the template — and makes the compiled walk see
  the template shape with one-shot `firstChild`/`nextSibling` getters on the few nodes that precede
  hole content (removed at the next renderer call). The node returned is the server's.
- `comment()` after `fragment()` takes a range start and finds its end by bracket matching; the
  range interior becomes a frame. `text(v)` takes the text after a `,` marker (and fixes its data).
- `fragment()` is virtual (it records what is put in it); inserting a claimed node is a no-op;
  removing a claimed node that has not been placed yet is a no-op; removing an unclaimed server node
  dooms it: removed at the end of the pass unless claimed meanwhile. A failed claim clones fresh,
  so a different client value (`persist`, `then: 'user'`) touches only its own nodes.

Serialized: load states, route data, route state (from the URL; the chain's modules) — nothing
else. Component state is setup's own and comes back by running setup; no ids are stored on nodes;
positions are the ids. On resume the router's first navigation runs as on the client: the chain's
modules are preloaded, route loads answer from the state, `transition()`'s task and view
transitions run inline, and the pass ends in the task after the chain's modules arrive. Content
made after that await claims what its block removed while it was empty. `@qatjs/resume/later`
(prioritized resume, islands) and `@qatjs/resume/element` (Declarative Shadow DOM) are separate
entries a build imports only where they are used.

**Prioritized resume** (`page(p, { resume: ['#search'] })`): on the server, components whose DOM
contains no listed element are deferred (`<!--q:a:b-->`); on the client the component wrapper sees
the marker, claims the range without running setup, and resumes it later, in document order, in
≤ 8 ms idle slices (B8's task), under its original owner with the load counter set to `a`.
Interactive elements in deferred ranges carry `aria-busy` until then. An inline bootstrap queues
`click/input/change/keydown/submit` on elements not yet resumed and replays them after.
Without the option the page resumes in one pass, in document order.

## 6. Modes and the adapter

`page(p, { mode: 'client' | 'server' | 'static' | 'island' })`, statically readable; the default is
`'client'` (`QAT_MODE` overrides the default for tests). `client`: the SPA shell. `server`: rendered
per request. `static`: rendered once (at build when the path has no params) and served as is.
`island`: server, and components the compiler marks pure (no state, handlers, effects or context,
plain props) are never resumed.

Adapter interface: `createHandler({ dir })` → `(request: Request) => Promise<Response>`, plus
`serveStatic(dir)` → `(request) => Promise<Response | null>`; `@qatjs/server/node` turns it into an
`http` server (`node dist/server/entry.mjs`). `qatjs compress` writes `dist/server/` next to the
client build when any route is not `client`; `qatjs dev` serves every route client-side.

Deploy adapters (`package.json#qat.adapter`, the toolchain's `src/adapters/`) wrap the same handler:
`node` (the entry above), `edge` (`dist/_worker.js` and `dist/server/fetch.mjs`: one file each, no
Node API, the shell, pages and `'static'` values bundled in) and `static` (no server: every route
rendered to a file with `prerender: true`, which renders a non-client route complete, as a `'static'`
one). Each sets the runtime env (`#qat-env`, `globalThis.__qat_env`) from its platform before the
app's modules run.

## 7. Progressive forms (`@qatjs/server/form`)

A `form(schema)` on a server-rendered route works without JavaScript; one schema and one handler
serve both sides. `@qatjs/form` reports each form a pass creates to a hook (`serverForms`, ~25 B in
the browser; nothing runs there) with its schema, state and field elements, and keeps the handler
`f.submit(handler)` was given. Positions are the ids, as for loads: the n-th form of the pass.

- **Markup** (after the pass): `method="post"` and `action="<page>?qat-form=<n>"` on the field's
  `<form>`, and `name`, `type` and the current value on each field (the constraint attributes are
  `field()`'s own, set on both sides). On resume these are extra attributes the claim keeps.
- **POST `?qat-form=n`:** a cross-site `Origin` is 403, a body that is not a form 415. Then:
  1. A pass with the posted values. When it ends the fields exist, and each is validated from its
     element's attributes (the schema's plus the markup's: what the browser validates), following
     HTML's constraint validation (`validity()`, tested row by row against Chrome's), plus the
     schema's `validate`.
  2. Valid: the handler runs with the plain values (numbers, booleans). `navigate(to)` reports
     through `navigateHook` of `@qatjs/router/server`, scoped to this request with
     `AsyncLocalStorage`, and becomes a 303 to `to`. `f.setError()` errors go to 3. Otherwise
     the answer is a 303 to the page without `qat-form` (POST/redirect/GET).
  3. Invalid: the page is rendered again (422), the form starting with the posted values, the
     messages and `attempted` set, so `f.errors` renders as after a submit in the browser.

## 8. Federation (`@qatjs/server/federate`)

A server build resolves `@qatjs/federate` here. `remote(name, path, { ssr, timeout })` is a layout
with `mode: 'server'` (with `ssr`) or `'client'` (without), so `peek` and `modeOf` decide from the
mount when the remote's pages set no mode.

- **`'import'`:** the remote's server entry (one module, its `qat`/`@qatjs/*` imports bare) is
  fetched once per URL and imported from a `data:` URL. Each bare import is rewritten to a
  `data:` module re-exporting this server's instance from a registry
  (`globalThis[Symbol.for('qat.server-shared')]`): one runtime, one renderer, one pass. The
  remote's `modules` (loader number → client chunk, from its qat.json) feed the page's `m`, CSS
  and (when not federated) preloads, through `ext.module`. If the entry fails to load, the
  router's `{ default, once }` stand-in serves this request and the table is tried again on the
  next one.
- **`'fragment'`:** the stand-in table renders a `Marker`: the comment `qat:remote:<name>`, its
  load position `at = ctx.n`, and a request to the remote's `fragmentHandler`. That handler renders
  `router({ '/': layout(Outlet, table) })` with every load settled and returns the outlet's
  children plus `n` (its loads) and its `l`, `d` and `m`. Once the pass is over
  (`ext.remotes`): a fragment that came in time becomes the marker's markup (`SNode._html`);
  load ids `≥ at` move by `n`, the fragment's ids become `at + i`, and its state is merged
  (`ext.state`). A late or failed remote keeps its marker, and every id `≥ at` is left to the
  browser (dropped from `l` and `p`, not streamed), since the browser will create the remote's
  loads first.
- **Client side:** `@qatjs/federate`'s outlet is a template, so a server-rendered outlet is claimed.
  A resumable `routes.js` gives `remote()` the route wrapper (`__qat_route`) as its fourth
  argument, so resume's first pass waits for the remote's table as for a page module. The remote's
  own build numbers its routes `'<name>:<n>'`.

## 9. Delta navigation (`@qatjs/resume/delta`)

A client-side navigation between server-rendered routes is one request. In a resumable build every
level of the route table gets a load wrapper (`__qat_load(n, load, path)`; `path` is the page's
pattern when it may navigate by delta: rendered on the server, not `keep`, not `speculate`). The
wrappers of one navigation (or hover prefetch) share one `fetch(url, { headers: { accept:
'application/qat-delta', 'x-qat-from': <the page shown>, 'x-qat-have': 'n:hash,…' } })`.

The server (`@qatjs/server/delta`: `withDelta(handler, options)` wraps the handler in `qatjs compress`'s
server entry; the base entry is unchanged) resolves the route, renders the pass as for a full page (the
per-signal cache applies; the loads of the pass are waited for, ≤ 2 s), and answers
`{ v: 1, d, k?, r?, h?, l }`: `d` the route data by loader number, minus what the client has (the
hash of the value's JSON matches); `k` the first level whose instance changes (the router's own
rule: a layout keeps its instance, a page gets one per key); `r: 1` when that level has the same
definition (`/users/1` → `/users/2`), else `h`, the level's HTML in the protocol of §1 (dropped
over 24,000 characters); `l` the loads of level `k`'s subtree by position, counted from its start
(the router marks each level's start, `res.on(i)`). 204 when there is no delta.

The commit is a claim pass inside the router's own transition: `@qatjs/resume/delta` owns
`scheduler.postTask` and runs the task of the navigation it fetched for (the location is its URL,
the page shown is its `x-qat-from`) with claiming on, in place, inside the view transition. The
pass starts from the DOM of level `k` (`r`) or from the parsed `h` inserted before it; the old
nodes of a different definition are never reused (they leave as the pass starts). So that any DOM is claimable again, the claim
renderer tags the comments it makes (`[` `]` `|`, as the server), claims a bare text node, writes an
attribute only when it changes, and removes a direct listener with its owner. During a delta pass:
a frame a template or a range opens ends in a stop (content past it is never claimed), a text that
is all of a range or element is left to the core's in-place update, frames sweep what they leave
unclaimed (what the pass made is kept), and `value`/`checked` are written as the new instance says.
`put` keeps a fragment's record in DOM order (`setPut`; fresh content in a fresh range stays inside
it). Client: `@qatjs/resume/delta`, an opt-in entry (D165), 3,021 B with `@qatjs/resume`.
