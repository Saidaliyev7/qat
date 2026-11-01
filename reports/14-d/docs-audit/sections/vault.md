## docs/vault.md

Non-OK: 1

| claim | where in code | verdict | note |
|---|---|---|---|
| `persist: 'vault'` → `vaultStore` from `@qat/vault`; with `sync: true` → `syncStore` from `@qat/vault/sync` (:51-52) | compiler/src/cold.ts:26-29 (`vaultStores`), applied by toolchain/src/compress.js:90 | OK | Plain `compile()` leaves a `.js` store as written; the toolchain applies the rewrite. |
| API table: `status`, `weak` (signals), `ready`, `passkeys`, `create({ passphrase?, name?, escrow? })`, `unlock`, `recover`, `lock`, `configure({ url?, session? })` default `/__qat/vault` (:93-104) | vault/src/index.ts:147-152, :214-262; setup.ts:51, :68 | OK | |
| `@qat/vault/words` `toWords/fromWords/isWord`; `/escrow` `release()`; `/sync` `syncStore`, `sealed` (:106-110) | words.ts:21-42; escrow.ts:35; sync.ts:27, :80 | OK | |
| Server copy: `vault({ store: file(dir), owner })`, `memory()`, record `{ id, blob, version, updatedAt }`, 401 without an owner, 409 when `base` is stale (:117-131) | server/src/vault.ts:24-28, :46-51, :92, :111-112 | OK | |
| `qat dev` keeps records in `node_modules/.qat/vault`; serves `server/vault.js` at `/__qat/vault/` (:114-115) | toolchain/src/vault-server.js:4, :16-22 | OK | |
| Examples app.qx and notes.qx compile; `examples/vault-notes/e2e/vault.spec.js` exists (:28-50, :156-172) | — | OK | |
| "`<VaultUnlock>` and `<RecoveryCode>` are qat/ui components (`qat add VaultUnlock`)" (:53) | toolchain/src/add.js (by directory name) | BROKEN-EXAMPLE | Repro, in a scratch project: `qat add VaultUnlock` → `qat add: no component VaultUnlock (there are …, vault, virtual, week)`. The working command is `qat add vault`, which copies both components into `src/ui/vault/vault.qx`. |
