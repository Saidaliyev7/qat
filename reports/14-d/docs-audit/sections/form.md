## docs/form.md

Non-OK: 4

| claim | where in code | verdict | note |
|---|---|---|---|
| `f.field(name)` sets `type`, `name`, `required`, min/max/step, minlength/maxlength, pattern, and syncs values both ways (numbers, booleans) (:30-32) | form/src/index.ts:124-146 | OK | Repro (scratch-D/form.mjs) → `attrs set: email email true`. `type` is set only when the element has none. |
| Messages per validity flag, else the browser's (:33-36) | index.ts:103-110 | OK | |
| `f.submit(handler)`: prevents the default, shows errors, focuses the first invalid field, ignores a second submit while pending, passes plain values (:40-44) | index.ts:159-172 | OK | |
| Without JS: `action="…?qat-form=0"`, 422 when invalid, 303 PRG, `navigate` = 303 (:84-100) | server/src/form.ts:7-18, :231, :251-262 | OK | `packages/server/test/form-validity.cases.js` exists. |
| Sizes: core 1.21 kB, offline adds ~0.94 kB (:118, :172) | size-limit: @qat/form 1204 B; form+offline 2141 B (Δ 937 B) | OK | |
| Offline: `action`, `method` (POST), `headers`, `offline`, `name` = `${method} ${action}`, `queue`, 409 → `f.error`, `status: 0` without offline (:152-170) | form/src/offline.ts:43-63, :118-160 | OK | Examples signup.qx, apply.qx and contact.qx compile (signup and contact get `QX-A11Y-LABEL` warnings). |
| "A field's error shows once it was blurred or a submit was attempted; the element gets `aria-invalid`" (:36-37) | index.ts:112 sets `aria-invalid` on every check, whether or not the error is shown | MISSING-LIMIT | Repro: a `required` email field, just mounted → `errors.email = ""`, `aria-invalid = "true"`. Screen readers hear "invalid" before the user has typed. |
| "`validate(value, values)` … return a message or `false` when invalid" (:38-39) | index.ts:104, :109 | MISSING-LIMIT | Returning `false` shows the literal message `"invalid"` (repro: `errors.again === "invalid"`) unless the schema gives a `message`. |
| "A post from another site (its `Origin` is not the page's) is refused with 403" (:101) | server/src/form.ts:254-255 | MISSING-LIMIT | A post with no `Origin` header, or with `Origin: null`, is accepted. |
| Offline queue "waits in IndexedDB" (:122-124) | offline.ts:139 (`headers` stored in the queued item) | MISSING-LIMIT | The request's `headers`, including an `Authorization` token, are written to IndexedDB in the clear and replayed later, possibly after the token expired. This deserves a caveat (compare docs/secrets.md). |
