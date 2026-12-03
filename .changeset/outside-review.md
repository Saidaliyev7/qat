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
'@qatjs/store': patch
'@qatjs/head': patch
'@qatjs/sync-yjs': patch
'@qatjs/tanstack-query': patch
'@qatjs/bridge-angular': patch
'@qatjs/stack': patch
'@qatjs/graph': patch
'@qatjs/ui': patch
'@qatjs/schemas': patch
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

A fourth pass (D367). `@qatjs/core`: rows pushed to a list after `chunked()` showed it whole are
shown. `@qatjs/form`: a plain `<input>` whose schema says `checkbox` starts checked. `@qatjs/sync-yjs`:
a closed room does not reconnect, and removes its handler from a document it was given.
`@qatjs/tanstack-query`: a mutation rejected after the key changed leaves the new key without an
error. `@qatjs/toolchain`: a compile worker that fails rejects its compiles. `@qatjs/stack`: a thrown
BigInt or circular value resolves. `@qatjs/bridge-angular`: a child no slot takes is dropped.
`@qatjs/compiler`: `constructor` as an attribute compiles. `@qatjs/graph`: chunks in an import cycle
are counted whole. `@qatjs/head`: `<meta name="t">` keeps the title. `@qatjs/store`: a version
marker that could not be written does not migrate the state twice. qat/ui: a toast is not
dismissed while focus is inside it.

A fifth pass (D368). `@qatjs/sync-server`: the Postgres store keeps an operation taken while a save
waits for the database. `@qatjs/form`: with a Standard Schema, the handler and the operation are
given the schema's output (a transformed value), not the values as typed. `@qatjs/load/pages`: a
page of the list before a key change is dropped also while the new first page is loading, and no
page is asked with the old cursor. `@qatjs/sync-yjs`: `close()` stops watching the document.

A sixth pass (D369). `@qatjs/sync-server`: a room's saves go one after another, and a save the
store refused is tried again with its operations (they were dropped: with Postgres, lost after a
restart); the Postgres store never lowers a room's version. `@qatjs/load/pages`: a `reload()` that
fails keeps the list's cursors. `@qatjs/form/contract`: with a contract and a schema, the schema's
output is merged over the body, and fields the schema does not name are still sent.

Every order (D370). `@qatjs/vault`: a device that takes another device's version keeps it as its
own record (it saved its older one over the other's writes at the next unlock). `@qatjs/sync-server`:
a client that closed while its room was read is not joined; `flush()` waits for a room being read,
lets go of a room nobody holds and retries a refused save. `@qatjs/server/live`: a session closed, or
a key dropped, during a resolve is not pushed. `@qatjs/sync-yjs`: nothing is handled after `close()`;
the reconnect wait doubles. `@qatjs/load/pages`: a list never takes the previous key's first page.

`qatjs federate check` (D371, `@qatjs/toolchain`, `@qatjs/federate`): before a deploy, whether a
remote's new build fits a shell's build, by what the shell uses. `qatjs federate` writes `consumes`
into a shell's `qat.json` and `required` on a remote's props; `@qatjs/federate/units` exports
`leftOut`.
