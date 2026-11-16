---
'@qatjs/vault': patch
'@qatjs/server': patch
'@qatjs/core': patch
'@qatjs/ui': patch
'@qatjs/toolchain': patch
'@qatjs/language': patch
'@qatjs/devtools-panel': patch
---

What a reading of the vault, the language server and the page `qatjs compress` writes found, and what probing qat/ui and `qatjs migrate` found (D343). `@qatjs/vault`: a save that fails no longer stops the saves after it (reported to `onError`, made again with the next write); `vault.create()` where a vault exists throws (`code: 'exists'`) instead of writing over it; `session: 0` survives a reload; a session past its time is deleted. qat/ui: `<Menu>` closes when an item's `onSelect` throws; `<Combobox>` shows its value's label when the options arrive later, and follows a value set from outside; `<DataGrid>` no longer calls `rowKey(undefined)` after its rows were filtered; `<FileUpload>` is ready again after an `add` handler throws. `qatjs compress`: a stylesheet, an environment value or a plugin's tag with `$&` in it is put into the page as text. `qatjs migrate`: a setter passed to a child, a setter below an early return, a fragment at the root and a functional update are converted right. The language server's class hover takes any class name.
