---
'@qatjs/core': patch
'@qatjs/compiler': patch
'@qatjs/toolchain': patch
'@qatjs/server': patch
'@qatjs/router': patch
'@qatjs/load': patch
'@qatjs/form': patch
'@qatjs/store': patch
'@qatjs/policy': patch
'@qatjs/sync-server': patch
---

Fixes from a review of the packages (D325). `qatjs dev` no longer serves files outside its folders (`/@deps/..%2F…`) and no longer ends on a malformed URL. `serveStatic` never serves `dist/server/`, however the path is spelled, and `listen()` limits a request body (`{ maxBody }`, 10 MiB). An assignment to state used as a value (`a = b = 0`, `if ((x = next()) > 0)`) is the state after the write. A `{for}` row that throws no longer breaks its list. `key in x` on deep state, arrays held in a deep Map or Set, a Portal's later content, and a custom element put back in the page behave as written. A load's retry stops with its load; a form field that left the page no longer blocks submit; a store's saved state that does not parse is ignored; a `$` in `<Head>` is text; the sync relay survives a store that fails to load; on a server, `can()` outside its tree says no.
