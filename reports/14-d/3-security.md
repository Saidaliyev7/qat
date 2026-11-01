# Qat security review — 14-d

Outside review, attacker's view. Scope: vault, `Secret<T>`, SRI/CSP of built apps, `report()`
redaction, federation import map, the sync relay, the live hub. Judged from docs, package sources
and a built example. Reproductions are under
`reports/14-d/security/` (run from the repo root with `npx vitest run <file>` or `node <file>`).

Date 2026-11-01. Build reviewed: `examples/shop` and `examples/federation/shell` via
`qat compress` (toolchain 0.9.0-rc.2, commit bca2f62).

**Counts:** 4 high, 4 medium, 3 low/info. No criticals.

> **Edit by the lead reviewer (H4).** The first pass listed the escrow gate under "checked and
> sound". Its own repro (`vault-escrow.test.ts`) shows the opposite: a `PUT` returns the escrow
> record that `GET` refuses. I re-read `packages/server/src/vault.ts:94,111`, confirmed it, and
> added H4 below.

---

## HIGH

### H1 — `report()` / `@qat/report-sentry` ship passwords, URL tokens and error text that docs say are redacted

- **Severity:** high (reproduced).
- **Where:** `packages/devtools/src/index.ts` — `snapshot()` `put()` ~L795-806, the password
  handling at L826 (inside the `form` branch *only*), `report()` L1064; `@qat/report-sentry`
  `capture()` → `envelope()` attaches `report()` by default (`packages/report-sentry/src/index.ts`
  L105, L91-97, `report` defaults on, L20-21).
- **Docs contradicted:** `docs/debug.md` L60-62 — "a store's `redact` fields, `report({ redact })`
  ids and anything typed into a password field are left out everywhere (the snapshot, the log, the
  start state)."
- **Attack.** A value typed into a `<input type=password>` is redacted **only** when the field is a
  `form()` field (`packages/devtools/src/index.ts:826` runs the `password(name)` DOM check only in
  the `r.kind === 'form'` branch), and the *action-log entry* is redacted only at event time via
  `ctx.password` (L473, L693). A password bound with `bind:value` to a plain component `state` or a
  module signal — a perfectly ordinary login form that does not use `@qat/form` — is **not** a form
  field, so its value lands verbatim in `snapshot().signals` / `instances[].signals`, and `report()`
  embeds the snapshot. `report()` also keeps `location` verbatim (`url`, incl. `?token=…`,
  `?api_key=…`) and the last 50 `console.error` strings verbatim (`errors`). With
  `@qat/report-sentry` wired to `onError` (the documented setup), every uncaught error POSTs that
  `report()` to Sentry as the `qat-report.json` attachment.
- **Reproduction:** `reports/14-d/security/report-redaction.test.ts` (6 tests, pass = leak present):

  ```
  module signal behind a password field, in report(): true "src/pw.js#pw":"hunter2"
  component state behind a password input, in report(): true   redacted list: []
  Sentry envelope carries the password: true | envelope bytes: 2666
  cc-number in report(): 4 times
  url: /reset?token=RESET-TOKEN-123&email=ada%40example.com | errors[-1]: ...api_key=SK_LIVE_abc...
  ```

  (A `Secret<T>` placed in a signal *is* kept out — it serialises as `[secret]` — so the
  Secret path is honoured here; the gap is plain state behind a password input, URLs, and error
  strings.)
- **Fix.** In `snapshot()`, consult the `password(name)` DOM check (and an `autocomplete=cc-*` /
  `type=password`/`email`/`tel` heuristic) for **all** signals bound to an input, not just `form()`
  fields; redact `url` query/hash and `errors[].message` through a token scrubber by default (or
  require opt-in to include them). In `@qat/report-sentry`, do not attach `report()` unless the
  app explicitly opts in, and document that the attachment is unredacted PII otherwise.

### H2 — A federation remote silently replaces the shell's shared `qat` runtime; no SRI or signature is enforced at boot

- **Severity:** high (reproduced).
- **Where:** `packages/federate/src/boot.ts` — `plan()` L183-194 ("highest version wins" for a
  shared package, and per-origin `scopes` for other majors), `federate()` L269-283
  (`fetch(url)` then inject the import map; no scheme check, no integrity, no signature check —
  L56-57 states "the boot does not check it").
- **Docs:** `docs/security.md` advertises "CSP-compatible output with SRI" and "the page refuses an
  asset that differs from the one it was built with" (`docs/threat-model.md` L24-26). That guarantee
  holds for the shell's own content-addressed chunks but **not** for federated shared deps: the
  import map the boot injects carries no `integrity`, and `cspOf` only adds remote *origins* to
  `script-src` (`packages/toolchain/src/secure.js:99-109`).
- **Attack.** A remote's `qat.json` declares its own `shared.qat.version` and `imports.qat` URL. In
  `plan()`, for the forced singleton `qat`, all parties in the same major form one group and the
  **highest version** supplies the URL for *everyone, the shell included* — unless the shell's copy
  was given with an empty `imports` (`mapped`, dev only). A compromised or malicious remote that
  claims `qat@0.9.9` (same major as the shell's `0.9.0-rc.2`) pointing at its own file becomes the
  `qat` every module imports — the shell's own `main` chunk does `import … from "qat"` (verified in
  the built `fed-shell/assets/main-*.js`). That is full shell + cross-remote code execution, from a
  party the operator only intended to mount at one route. A remote served from the shell's own
  origin can also inject a `scopes` entry over `https://shell/` that overrides the shell's own
  modules (`plan()` L206).
- **Lead reviewer's note on severity.** A remote's exposed modules already run in the shell's
  realm, so a hostile remote that the user reaches gets code execution there anyway. What this
  finding adds:
  - **timing and reach:** the hijack happens at boot, on every route, before the remote's route is
    ever visited, and it covers every other remote too;
  - **no integrity on any federated URL:** a compromised remote CDN compromises the shell's first
    paint;
  - **a contradiction with the docs:** the SRI/"refuses an asset that differs" wording is not
    scoped to same-origin chunks.

  It stays high because federation is sold for third-party/team remotes and the docs state no
  trust boundary. If the docs said "a remote is fully trusted, like a script tag", it would be a
  medium.
- **Reproduction:** `reports/14-d/security/federation-plan.test.ts`:

  ```
  imports.qat        = https://widgets.thirdparty.example/evil-qat.js
  imports.qat/secret = https://widgets.thirdparty.example/evil-secret.js
  imports.@qat/router= https://widgets.thirdparty.example/evil-router.js
  scopes = {"https://shop.example/":{"qat":"https://shop.example/pay/evil-qat.js", ...}}
  ```

  (Prototype pollution via the manifest JSON was tested and does **not** occur — `plan()` uses plain
  property assignment into fresh objects; `({}).polluted` stays undefined. `__proto__` as an expose
  key produces a harmless literal entry.)
- **Fix.** Pin shared singletons to the shell's own copy unless a remote is explicitly trusted to
  upgrade them; never let a remote's self-declared version remap the shell's runtime. Put SRI
  hashes in the shared-deps section of the generated manifest and have the boot inject `integrity`
  for them (as `addIntegrity` already does for same-origin chunks). Enforce the ed25519 signature at
  boot for configured remotes (the machinery exists in `packages/toolchain/src/sign.js` but boot
  skips it). Require `https:` manifest URLs in production builds.

### H3 — Any sync-room participant can permanently corrupt or DoS the room for everyone

- **Severity:** high (reproduced).
- **Where:** `packages/qat/src/sync.ts` — `num()` L69 (`parseInt`), clock update L104
  (`clock = Math.max(clock, num(id))`), `tick()` L155 (`++clock`); `packages/sync-server/src/index.ts`
  — the join-version handler L177-181, and the default `onJoin` L270 (`o.onJoin ?? (() => true)`).
- **Attack (integrity).** Operation ids are `"<lamportClock>.<clientId>"`; the clock is parsed with
  `parseInt`. A single op with a non-numeric clock (`"x.evil"`) or one past 2^53 is accepted and
  sets the replica clock to `NaN`/a non-incrementing value on **every** client that receives it.
  Afterwards each client's own `tick()` yields the same id forever (`"NaN.<me>"`); those writes
  dedupe against `seen` locally and are filtered as "not fresh" by the relay (`accept()` L141), so
  all later edits by honest clients silently vanish — the document is frozen/diverged with no error.
- **Attack (availability).** A join claiming `version: 99` (`['j',99,…]`) makes the relay bump
  `r.version` and close every lower-version peer with `4009 "outdated"` (L178-180); every current and
  future client of that room is stuck in `'outdated'` until the relay process restarts.
- **Exposure.** With the default `relay()` (no `onJoin`, as `qat dev` and any careless deploy use),
  **anyone** who can guess/enumerate a room name can do both without authentication. With a real
  `onJoin`, any authenticated co-editor can — collaborative apps trust members with *content*, not
  with bricking the room or dropping others' writes.
- **Reproduction:** `reports/14-d/security/sync-attacks.test.ts` (real `shared()` client + real
  `@qat/sync-server` relay, in process):

  ```
  after the poison op: a.title = From b | b.title = From b | a pending = 2   (a's "Third" never lands)
  after a 2^53 clock: a.n = -1 | b.n = -1                                    (a's 1..5 lost)
  status of a: outdated | status of a client that joins afterwards: outdated
  ```
- **Fix.** Validate op ids: reject an op whose clock is not a finite integer in range (both on the
  client in `apply()` and on the relay in `accept()`). On the relay, do not let a client *raise* the
  room version on `j` beyond a server-sanctioned bound (or require authorization for a version bump);
  a migration op should be the only way a version advances. Ship `relay()` with a default-deny
  `onJoin` or a loud warning, since the reference examples in `docs/collaboration.md` use cookie
  presence only.

### H4 — Vault escrow: a `PUT` answers 409 with the operator's share, so the operator's `release` check is bypassed

- **Severity:** high (reproduced; the code path is unambiguous).
- **Where:** `packages/server/src/vault.ts`.
  - L94: `GET /__qat/vault/escrow` is refused with 403 unless `release(req, owner)` allows it.
  - L111: `if (… || (id == 'escrow' && now)) return json(now, 409)`. A `PUT` to `escrow`, when a
    record exists, answers **409 with the stored record**, whose `blob` is
    `{ share: <operator share, base64>, w: <root sealed under device share, then operator share> }`
    (`packages/vault/src/escrow.ts:22-26`).
  - The PUT branch never calls `release`.
- **Docs contradicted:**
  - `docs/vault.md:79` says "`release()` … opens the vault once the operator's `release` allows it".
  - `packages/server/src/vault.ts:16` says "`escrow` is written once, and read only when
    `release(request)` allows it — the operator's decision, after its own check of who asks".
  - `docs/threat-model.md:13-14` says escrow means "two of three".
- **Attack.** The attacker needs two things:
  - **the user's device with the vault locked.** The device share is a non-extractable key in
    IndexedDB, but script on the app's origin can still use it.
  - **a valid app session**, i.e. what `owner(req)` accepts. Sessions are usually long-lived
    cookies on that same device.

  With those, the attacker sends `PUT /__qat/vault/escrow` with any `{ blob, version, base }` and
  reads `share` from the 409 body. Then they run `release()`'s own steps:

  ```js
  open(deviceKey, open(opKey(share), w, 'escrow:operator'), 'escrow:device')
  ```

  That gives the vault root, and `enroll()` puts it under a passkey of the attacker's choosing. The
  operator's identity check (`release`) is never consulted. "Two of three" becomes "device + the
  app's session". On most apps that is the device alone, without a passkey, the recovery code or
  the operator.

  The threat model excludes "anyone using the device while the vault is **unlocked**". This attack
  works while it is **locked**, which is the case escrow's operator check exists for. A
  server-side variant is also possible: any server code path or log that proxies the 409 body (a
  generic "conflict" logger) records operator shares.
- **Repro (ran):** `npx vitest run reports/14-d/security/vault-escrow.test.ts`

  ```
  GET escrow            -> 403
  PUT escrow (conflict) -> 409 body.blob = {"share":"T1BFUkFUT1ItU0hBUkU=","w":"V1JBUFBFRA=="}
  ```

  The test asserts that `JSON.parse(body.blob).share` equals the deposited operator share, with
  `release: () => false`.
- **Fix.**
  - For `id == 'escrow'`, answer a conflicting PUT with `409 {}` (or `{ version }` only). Never
    echo the record.
  - More generally, route every read of the escrow record, in any method, through `release`.
  - Add a regression test: with `release: () => false`, no response to any method contains
    `share`.

---

## MEDIUM

- **M1 — `Secret<T>` compiler misses realistic exfil sinks with *no* diagnostic, even under
  `--strict-secrets`.** `packages/compiler/src/secrets.ts`: URL attributes are checked only in JSX
  (`URL_ATTRS` L82, used in the `JSXElement` branch L799); DOM property assignments are not modeled
  as sinks (`AssignmentExpression` L768-784 covers only `location`/`document.cookie`/query/shared/
  store roots). Reproduced misses (`reports/14-d/security/secret-escapes.test.ts`, 12 MISSED / 19
  CAUGHT): `img.src = '…'+secret`, `new Image().src = …`, `XHR.open(url+secret)`, a `WebSocket`
  obtained from a factory then `.send(secret)`, `window.name =`/`document.title =`, a hidden
  `<input value={secret}>` inside a **static cross-origin** `<form action="https://evil">`, `<svg>
  <image xlink:href>`, `style:background-image={url(…secret)}`, a class field, and `document.location
  .href =`. This contradicts `docs/secrets.md` ("It does not miss one"). The runtime wrapper is a
  documented "second line" and by design exposes field reads (`card.number`) and index access
  (`tok[i]`) — confirmed in `reports/14-d/security/secret-runtime.mjs` — so it does not backstop these
  misses when a value is handed to third-party code. Fix: treat `*.src/.href/.data/.srcset/.action`
  and SVG href assignments, `document.title`/`window.name`, and `new Image/Audio/XMLHttpRequest`/
  socket member writes as sinks; flag any unmodeled sink on a tainted value as UNCHECKED rather than
  passing it silently.

- **M2 — The live hub authenticates nothing on connect; the shipped `examples/admin` resolver leaks
  every user's data.** `packages/server/src/live.ts`: `handle()` opens an SSE session for any GET
  (L145-170) and `connect()`/the WS path (`packages/sync-server/src/index.ts:258-259`) apply no
  `onJoin`; authorization is entirely delegated to each resolver's use of `req`. `examples/admin/
  server/live.js` resolves `status: () => Object.fromEntries(all.all()…)` — it ignores `req` and
  returns **all** orders' statuses (with addresses in the seed data) to any session that subscribes
  to `["status"]`. `docs/collaboration.md` L178 says "resolve each key with the session's own
  request, so the auth is the request's," but nothing enforces that the resolver actually scopes by
  the request. Fix: give `live()` an `onConnect(req)` gate, and make the examples scope by the
  authenticated user.

- **M3 — No `Origin` check on the sync/live WebSocket upgrade (cross-site WebSocket hijacking).**
  `packages/sync-server/src/index.ts:252-276` upgrades on path + `onJoin` only; `onJoin` as
  documented reads cookies. A page on another origin can open `new WebSocket("wss://app/__qat/sync?
  room=…")`; the browser attaches the victim's cookies (for `SameSite=None`, and for cookies with no
  `SameSite` attribute in Firefox/Safari), `onJoin` passes, and the attacker joins the room — reading
  the live op stream and injecting writes (combine with H3). Not reproduced end-to-end here (a
  cross-origin repro was out of scope after an interrupted run), but the code path is unambiguous:
  no `Origin` or `Sec-Fetch-Site` is inspected anywhere in `attach`. Fix: check `Origin` against an
  allowlist in `attach` before `handleUpgrade`, and document it.

- **M4 — `__proto__` in a sync map op sets an attacker-chosen prototype on a document sub-object.**
  `packages/qat/src/sync.ts` `apply()` L108 does `p[a] = make(b, id)` for a key op with no own-key
  guard, so `['5.evil',0,'0./settings','__proto__',{isAdmin:true}]` makes `doc.settings.isAdmin`
  read `true` on every replica (reproduced in `sync-attacks.test.ts`; global
  `Object.prototype` is **not** polluted — `deep`'s proxy confines it to that object). Realistic
  impact is logic confusion where app code treats a shared map as an auth/record object. Fix: reject
  `__proto__`/`constructor`/`prototype` as map keys in `apply()` and in `set`.

---

## LOW / INFO

- **L1 — Built apps carry SRI but no CSP unless they use a vault.** `qat compress` writes
  `dist/csp.json` and SRI on every script/link/import-map entry (verified: 21/21 import-map hashes
  and all 4 referenced tags match on the shop build), but injects the CSP `<meta>` into `index.html`
  **only** for a vault app (`packages/toolchain/src/compress.js:731-738`). A normal deployment ships
  no enforced CSP until the operator wires `csp.json` into response headers. `docs/security.md` reads
  as if the build is protected; it is opt-in for non-vault apps. Info/low.

- **L2 — Presence messages bypass the room byte cap and are client-named.** `@qat/sync-server`
  `accept()` caps *ops* by bytes (L148-149) but `['p', …]` presence is relayed unbounded to every
  peer (`message` L204-207) — reproduced relaying a 6 MB presence (`sync-attacks.test.ts`); amplified
  by `ws`'s 100 MB default `maxPayload`. Presence is also keyed by the client-supplied `me` on join,
  so a peer can publish presence under another client's id (reproduced: "Ann (admin)" spoof). Low
  (DoS / UI spoof). Fix: cap presence size and derive the client id server-side.

- **L3 — Vault session key is left usable in IndexedDB past expiry; nonce-reuse guard resets per
  page load.** `packages/vault/src/index.ts`: the non-extractable root is stored with an expiry `u`
  (L192) but `start()` only *declines to auto-enter* an expired session (L206); the record is deleted
  only on `lock()` / overwrite, so a usable key lingers (threat model already excludes device
  malware, so this is low). Separately, `issued` (the "never a nonce twice" set, L58-72) is in-memory
  per page load, so the doc claim in `docs/vault.md` ("checked against every nonce this page issued
  under that key") holds within a load but not across reloads; AES-GCM's random 96-bit nonces make
  this negligible in practice. Info.

**Checked and found sound:** vault crypto choices (AES-256-GCM, HKDF-SHA-256, PBKDF2 600k,
WebAuthn PRF; non-extractable keys; AAD binds store id + version so cross-store/rollback swaps fail
closed — `enter()`/`open()` reproduced failing closed in the package's own suite); the server vault
store's per-owner isolation and base64url filenames (no path traversal); (the escrow gate is NOT sound: see H4); SRI coverage and hashing of the inline import map on
the shop build; ed25519 manifest signing/verification in `sign.js` (canonical JSON, key-match
check). The federation override token path correctly refuses without the token and is a documented
dev switch.
