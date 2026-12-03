---
'@qatjs/core': patch
'@qatjs/load': patch
'@qatjs/server': patch
'@qatjs/compiler': patch
'@qatjs/router': patch
'@qatjs/resume': patch
'@qatjs/federate': patch
'@qatjs/toolchain': patch
'@qatjs/vault': patch
'@qatjs/sync-server': patch
'@qatjs/form': patch
---

Three fixes from an outside review (D364). `@qatjs/load/optimistic`: a rejected draft takes its own
rows out of an array and leaves what a later draft appended (the array's length was put back, and
those rows went with it). `@qatjs/server/live`: a session resolves its keys one flush at a time (a
change during a slow resolve began a second, and the older value could be pushed last). The core:
an `effect()` or `watch()` stopped by what it returned leaves its owner's list (it stayed there,
with its function, until the owner was disposed).

A second pass (D365). `@qatjs/server`: a shared `cache` value without a `key` is kept for the load
and the whole address (host, path, query) — it was the path and the load's position, and one
visitor could be given another load's value; a load made more than once on a page, or with no
identity, is not shared without a `key`. A load keeps its own request across the passes of one
render. A server whose template is another build's answers with the shell. `@qatjs/router`:
concurrent first requests expand a lazy child table once. `@qatjs/federate`: a remote's units are
checked against the core the page runs, also when it claims a newer one. `@qatjs/compiler`: `new`
on a reactive name, `++`/`--` on floats, BigInts and strings, class fields, and four scope cases.
`@qatjs/core`: `i in list`, `Object.keys` and `for…in` on a deep list follow a deleted or filled
place. `@qatjs/toolchain`: `require('@qatjs/core')` keeps the full core; HMR reloads a store whose
fields changed.

A third pass (D366). `@qatjs/vault`: a conflict's merge keeps what was written while it was being
saved. `@qatjs/sync-server`: a room waits for the save that is running before it is dropped, and a
room whose version moved with no operation is saved. `@qatjs/form/offline`: a submission made
while others of the form are queued goes after them. `@qatjs/core/cold`: a record's parts still
referenced elsewhere come back under their own names. `@qatjs/load`: a BigInt key and a string
that reads the same are two entries.
