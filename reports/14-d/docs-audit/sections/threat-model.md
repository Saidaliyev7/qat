## docs/threat-model.md

Non-OK: 1

| claim | where in code | verdict | note |
|---|---|---|---|
| The session lasts 12 hours by default; `vault.lock()` ends it (:27) | vault/src/index.ts:147 (`session: 12 * 36e5`), :253-259 | OK | |
| PBKDF2-SHA-256 at 600,000 rounds (:34, :49) | index.ts:101 `ROUNDS = 600_000`, :103 | OK | |
| AES-256-GCM with 96-bit random nonces checked against every nonce issued under the key; HKDF; WebAuthn PRF; non-extractable keys (:48-51) | index.ts:64-97, :109-111 | OK | |
| A blob is bound to its store and version, so the server cannot roll back or swap it (:19-20) | vault/src/index.ts (aad = store id + version, see docs/vault.md:86-88); server/src/vault.ts:111 (409 on a stale base) | OK | |
| Code "about 600 lines with its comments"; tests in packages/vault/test/ and examples/vault-notes/e2e/ (:52-53) | vault/src: 642 lines; test/{sync,vault}.test.ts; e2e/vault.spec.js | OK | |
| The relay (`qat dev`, `@qat/sync-server`) cannot read a sealed operation, and a changed one does not open (:17-18) | vault/src/sync.ts:27 (`sealed`) | UNVERIFIABLE | Not exercised here; vault/test/sync.test.ts covers it. |
