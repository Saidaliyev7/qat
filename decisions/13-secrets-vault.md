# Decisions · Phase 13 — secrets and the vault

Part of the record that [DECISIONS.md](../DECISIONS.md) indexes: `Secret<T>`, `@qat/vault`. Oldest first; every
entry is as it was written.

## Phase 13 — secrets and the vault

- **D318 (2026-10-31) — Phase 13.1: `Secret<T>`, build-time provenance.**
  - **The runtime, `qat/secret` (198 B, limit 200):**
    - `secret(v)` returns a Proxy over a four-key table (toString, toJSON, valueOf,
      Symbol.toPrimitive). Each of those returns `[secret]`; any other key reads through to the
      value. It enumerates and spreads as those four names only, never as the value.
    - A method runs on the wrapper. Array and object methods work; a string's sees `[secret]`, so a
      string is revealed to compute with it (not `bind`, which was bigger and leaked the value).
    - `reveal(s)` is `s?.[S] ?? s`. Built apart; frozen packages unchanged.
  - **The analysis (`compiler/src/secrets.ts`), a program pass over every module of the app:**
    - lexical scopes, imports resolved to their exporters' bindings (re-exports too);
    - flow-insensitive and context-insensitive taint, iterated to a fixed point and memoized per
      round;
    - sources: `secret(…)` and every field of a vault store. Propagation:
      - property, destructuring, template, concatenation, array and object;
      - a call into the app's functions (arguments to parameters, the return to the call);
      - a method given a secret marks its object; a secret's method's callback receives it;
      - closures (a function value carries what it returns);
      - `derived`/`state`/`load`;
      - props (named, or `props`), children, an emit's payload to the parent's handler,
        `provide`→`inject` by token;
      - `{for}` items and `for…of`.
    - The seven sink families, each an error with the path (`token → build() → payload →
      fetch()`); QX-SECRET-IN-SCENARIO (Phase 12's reserved slot) and QX-SECRET-IN-SYNC, now
      enforced.
    - The response of `fetch()` is not a secret.
    - QX-SECRET-ESCAPES-UNCHECKED is a warning that names the boundary: a package's function or
      object, an unknown global, `as any`, a dynamic key on an object the app does not hold, a
      method chosen by name, eval-like code, a bridged or package component's prop.
      `--strict-secrets` (and lint `secret-escapes-unchecked: error`) makes it an error.
      QX-SECRET-REVEALED (info) marks each `reveal()`.
    - qat's macros and the browser's schedulers run the app's own code: no boundary.
  - **Where it runs:**
    - `check()` runs it only when an app has secrets: the compiler's `qat check --no-types`,
      `@qat/language`'s `checkAll` and `qat mcp check`;
    - `qat compress` runs it before Rolldown, and an error stops the build;
    - `qat dev` and `qat compress` compile with `secrets`, so the markup's dynamic text and
      attributes are `() => reveal(x)`: a secret shown in its own view is its value. This is the
      allowed sink, and it changes compiled output only for apps with secrets.
  - **Found by the examples gate, before any example went green:**
    - Function values first carried any secret their body mentioned, even inside `reveal()`. A
      revealed auth header then spread a warning through the admin's whole UI, so a function value
      now carries only what it returns, and the sinks inside it are checked where they are.
    - The analysis was quadratic: `check` on the shop took minutes and a parity test 1,060 s. Per
      round memos (and nothing at all for an app without a secret source) bring the shop to 40 ms,
      admin 34 ms, docs (170 files) 65 ms.
  - **The proof on the examples:**
    - the shop's session token is a secret, sent only in its API client's authorization header,
      revealed there;
    - the admin's credentials are a secret, read at the first request (the module also runs on the
      server), and revealed into that request's header;
    - every app under `examples/*` gives no error and no warning; the two give one
      QX-SECRET-REVEALED each.
    - My reading: "zero secret diagnostics" means no errors or warnings. A token meant for the
      app's own server must be revealed, which is the explicit, info-level act the spec describes.
  - **The corpus (`compiler/test/corpus/secrets.test.ts`):**
    - 87 flows, each with its expected codes: every sink family; every propagation the prompt lists
      (property, template, concat, array, object, return, closure, async/await, derived, store
      field, prop, emit, provide/inject, shared, scenario, bridged prop, third-party, dynamic key,
      `any`); reveal; vault fields;
    - 8 clean cases;
    - false negatives 0; false positives 0 on the clean cases and on `examples/*`.
  - **Surfaces:**
    - `Secret<T>` is branded: a secret is not a `string` to TypeScript, and `reveal` is the one
      `Secret<T> → T`. Tested in `.ts` and `.tsx`; `.qx`'s shadow TSX imports the same types.
    - The LSP hover over a secret is a card: `🔒 secret` and its path, never the value
      (`secretFlows`).
    - devtools and `__qat.explain` show `🔒 secret`: the agent's and the dev client's summaries
      detect the wrapper. Snapshots and `report()` serialize it as `[secret]`.
    - `qat mcp` returns code and graphs only, so never a value.
  - **Docs:** docs/secrets.md (the sink table, verified and not verified, the runtime);
    docs/runtime.md.
- **D319 (2026-11-01) — Phase 13.2: `@qat/vault`, device-encrypted and server-blind stores.**
  - **The API:**
    - `store({ persist: 'vault' })` compiles to `vaultStore` from `@qat/vault` (`vaultStores` in
      compiler/src/cold.ts routes the module's `store` import, as `cold:` and `version:` do; it runs
      before them). With `sync: true` it compiles to `syncStore` from `@qat/vault/sync`.
    - @qat/store is frozen: its source gains only the types `'vault'` and `sync?` (its minified
      bytes are the same size; esbuild swapped two mangled names).
    - `vault` is one controller per origin: `status`, `weak`, `ready`, `passkeys`, `create`,
      `unlock`, `recover`, `lock`; plus `configure({ url, session })`.
  - **The keys — WebCrypto only, no primitive of Qat's own:**
    - The root is 128 random bits, shown once as 12 BIP-39 words. We use the list and its checksum,
      not BIP-39's PBKDF2 seed: the prompt asks for HKDF.
    - Every key is HKDF-SHA-256 from the root (`data:<store>`, `sync:<store>`, a `check` value).
      All are non-extractable AES-256-GCM keys.
    - A passkey's PRF output becomes a KEK, and the KEK wraps the root. `unwrapKey` imports the
      root straight into a non-extractable HKDF key, so the root's bytes never reach JavaScript on
      unlock. They are in memory only on the recovery path: making the vault (to show the words),
      typing the words back, joining the escrow shares. They are zeroed after.
    - The wrapped roots (`keys`) are kept on the server, so the same synced passkey opens the vault
      on another device.
    - A passphrase uses PBKDF2-SHA-256 at 600,000 rounds, and `weak` says so.
      - **My default:** the passphrase-wrapped root stays on its device and is never sent. On the
        server it could be guessed offline, which would weaken server-blind. So a second device
        uses a passkey or the recovery code.
    - The session keeps the root (a non-extractable CryptoKey) in IndexedDB for 12 h by default;
      `lock()` ends it. **My reading** of "per-device session key … unlocked by passkey": unlocking
      with the passkey (or another source) starts the session; the session is not a second key.
    - The nonce is 96 random bits, checked against every nonce this page issued under that key (a
      repeat is drawn again), with a 2^24-per-key ceiling (NIST's bound for random nonces is 2^32).
      The test draws 10^6 under one key and forces a repeat.
    - AAD is the store's id and the blob's version.
    - Any failure fails closed: a wrong key, a changed byte, a relabeled blob. A store that does not
      open fails the whole unlock, and every store closes.
  - **Escrow 2-of-3** (device, recovery code, operator): opt-in, `create({ escrow: { consent: true } })`.
    - **A deviation, recorded:** this is not GF(256) Shamir. WebCrypto has no field arithmetic, and
      "no custom primitives" rules out writing it.
    - The recovery code already holds the whole root (as the prompt specifies), so the only pair it
      does not cover is device + operator. The root is sealed under the device's share (a
      non-extractable key in IndexedDB), then under the operator's (32 bytes the server keeps, and
      reads back only when `release(req)` allows it; default never). That is the same access
      structure, from two AES-GCM seals.
    - Put to the external audit.
  - **The server, `@qat/server/vault`** (built apart; @qat/server frozen):
    - a record is `{ id, blob, version, updatedAt }` per owner, and `owner(req)` is required, with
      no default;
    - a `PUT` carries `base`, the version its writer last saw; if it does not match the stored
      version, the answer is 409 with the current record (compare-and-set);
    - `escrow` is written once; blobs must be base64; size capped at 5 MB.
    - The device merges a 409 field by field: it takes the other device's fields and keeps those it
      changed since the two last agreed (`sync:<id>`, the last agreed record, kept sealed).
    - `qat dev` serves `server/vault.js`, or one developer's records (owner `dev`) in
      node_modules/.qat/vault. `qat preview` serves only `server/vault.js`.
  - **Sync, `@qat/vault/sync`:**
    - qat/sync gains a `socket` factory and a Storage-shaped `persist`: +67 B, 2,237 B of its 3 kB.
    - `sealed(key, room)` seals each operation as `[nonce, ciphertext]`. The relay reads ids only
      (D312), so it is unchanged. Presence is sealed too, and what does not open is dropped.
    - The replica's log and queue are kept sealed in IndexedDB.
    - Locking closes the connection (code 4001, so no reconnect) and every unlock makes a new
      replica.
    - What the relay still sees: the room name, op counts, sizes, times (docs/threat-model.md).
  - **The compiler:**
    - **QX-VAULT-IN-SERVER-RENDER** (error, modes.ts) is reported instead of QX-SERVER-GLOBAL for a
      vault store a server, static or island route reads on the server. A test on
      `vault.status()` from `@qat/vault` (in `{if}`, `?:` or `&&`) is a client-only boundary
      (boundary.ts), like `typeof window`. The server renders the other branch as the skeleton.
    - **QX-VAULT-NO-CSP** (error) applies when an app has a vault store, in `qat check` and
      `qat compress`. It reports: index.html's CSP meta allowing `'unsafe-inline'`, `'unsafe-eval'`,
      `'unsafe-hashes'`, `*`, or a scheme in `script-src` (or `default-src`); inline `on*=`
      handlers; `javascript:` URLs; a foreign script without `integrity`.
      - **My reading of "no CSP":** a policy can be checked only where Qat writes it. So a vault
        build writes its strict policy into index.html as a `<meta>` (`dist/csp.json`'s hashes and
        `'self'`, without `frame-ancestors`, a header-only directive). The page then has a policy
        wherever it is served.
    - Every vault field is a secret (D318): the corpus has a vault field against every sink family
      (TO-SERVER, SEED, CACHE, URL, LOGGED, STORAGE ×2, SYNC, SCENARIO; report()).
    - vaultStore sets `redact` to every field: devtools, `snapshot()`, `report()` and the action
      log list ids, never values.
      - **Deviation from the prompt's "`<secret>` placeholders":** a trace omits the value (Phase
        8's redacted slot) rather than writing a placeholder. A placeholder would be replayed as a
        value.
  - **qat/ui, `<VaultUnlock>` and `<RecoveryCode>`** (.qx and .tsx, byte-identical; en and az):
    - VaultUnlock 1,554 B own, RecoveryCode 659 B (limit 2 kB). All states are in the gallery, and
      axe passes on them.
    - The children are made once and hidden while locked: Qat inserts children once, and a locked
      store holds its initial state.
    - Button's .tsx props type `on:click` (types only).
  - **Sizes:**
    - @qat/vault 2,943 B of 3 kB. The words, setup and escrow load lazily and are not counted; the
      word list is a 6.8 kB chunk.
    - @qat/vault/sync 1,146 B of 1.5 kB.
    - Frozen packages: none grew.
  - **Tests:**
    - packages/vault: 20 (round trip, second device, recovery, wrong keys, passphrase, extractable,
      10^6 nonces, AAD, a moved version, escrow, server blob-only, redaction, SSR; sync: two
      devices, offline convergence, ciphertext-only relay, foreign ops dropped, lock);
    - compiler routing and modes; vault-page; ui (both surfaces); docs-as-tests (6);
    - examples/vault-notes e2e in Chromium: virtual authenticators with PRF; a round trip; a
      second device with its own authenticator through the recovery code; offline edits that
      converge.
  - **Not built: carried to Phase 14 / post-14:** sharing a vault with another user; the client-side
    encrypted search (`@qat/vault/search`); `version`/`migrate` on a vault store.
  - **The wording rule:** "device-encrypted, server-blind". The other name, and its
    abbreviation, appear only on docs/threat-model.md's "what we do not claim" line, enforced by
    scripts/test/vault-docs.test.ts. The six uses of the phrase in the sense of a browser test
    suite are reworded ("browser suite", "e2e"). The owner's own files (CLAUDE.md, the prompts)
    are left as they are.
- **D320 (2026-11-01) — Phase 13 closed: secrets and the vault. The last build phase.**
  - **Built:**
    - 13.1 `Secret<T>` (D318): the corpus has 87 flows with 0 false negatives, and 8 clean cases
      plus every app under `examples/*` with 0 false positives. The shop's session token and the
      admin's auth header are wrapped.
    - 13.2 `@qat/vault` (D319): local, server copy, sync, escrow, `<VaultUnlock>`/`<RecoveryCode>`,
      `examples/vault-notes`, docs/vault.md, docs/threat-model.md.
  - **Sizes, gzip:**
    - qat/secret 198 B of 200; @qat/vault 2,943 B of 3 kB; @qat/vault/sync 1,146 B of 1.5 kB.
    - qat/sync 2,237 B of 3 kB: raised, as measured, from 2.17 kB for the socket and persist hook.
    - VaultUnlock 1,554 B own; RecoveryCode 659 B own.
    - Frozen packages: none grew (14 checked; core 4,131 B, @qat/store 590 B).
  - **Gates at close:**
    - `pnpm typecheck`, `pnpm lint` and `pnpm size` pass;
    - `pnpm test` passes: 5,604 tests, 1 skipped;
    - e2e: examples/vault-notes 2/2 (Chromium virtual authenticators with PRF); examples/sync 4/4;
      ui-gallery axe on the vault states; the docs site's axe and site specs;
    - the no-network test covers every 13 file; the wording test passes.
  - **Carried to Phase 14:** the external audit of the vault (HANDOFF.md lists what the auditor
    receives). The idle-machine window, the CRDT fuzz gate, Vercel Edge SSE in CI and the merge
    gate are carried as before.
  - **After Phase 14:** sharing a vault, `@qat/vault/search`, `version`/`migrate` on a vault
    store, the privacy.json idea (a note only), and 12's open v1 limits (SSR scenario id, keep per
    scope, framework remotes' live switch, per-component markup, concurrent migrations).
    - 12's carry-over "a secret or vault field in a scenario" was built in 13.1
      (QX-SECRET-IN-SCENARIO).
