## docs/security.md

Non-OK: 2

| claim | where in code | verdict | note |
|---|---|---|---|
| Payload test through every binding in `packages/compiler/test/corpus/security.test.ts` (security.md:14-16) | file exists | OK | |
| `innerHTML={…}` with data is a `QX-HTML` warning (security.md:26-27) | compile of `<p innerHTML={html} />` → `QX-HTML` warning "inserts markup as it is, unescaped" | OK | scratch-A/sec.qx |
| `javascript:`/`vbscript:` URLs in `href src action formaction poster cite xlink:href` from data become `about:blank#blocked`, incl. mixed case, leading spaces, control chars, tabs/newlines (security.md:36-40) | `packages/compiler/src/jsx.ts:37` `URL_ATTRS`; emitted `_url$` strips `[\u0000- ]` then tests `/^(javascript|vbscript):/i` | OK | |
| The check is compiled in; runtime `attr()` is not checked (security.md:42-43) | `_url$` helper emitted per module; `packages/qat/src` has none | OK | |
| Static `style="…"` never an inline style attribute (security.md:47-48) | compile: `_div$1.style.cssText = 'color:red'` (CSSOM), not in the template HTML | OK | |
| `dist/csp.json` with hashes, `object-src 'none'`, no `unsafe-*`, nonce variant; `dist/audit.json` (security.md:49-52) | built examples/shop: policy `default-src 'self'; script-src 'self' 'sha256-…'; … object-src 'none'`, `nonce.policy` with `__QAT_CSP_NONCE__`; `audit.json` written (`compress.js:711`); no `eval`/`new Function` in any chunk | OK | |
| "One way to insert HTML: `innerHTML`" — "It is the only way to do that" (security.md:18-27) | `<iframe srcdoc={html}>` compiles to `attr(_iframe$1, 'srcdoc', () => props.html)` with **no diagnostic** | MISSING-LIMIT | `srcdoc` inserts a whole document (scripts run, same origin unless `sandbox`), so markup from data has a second, unflagged way in. Repro: scratch-A/sec3.qx → `DIAG []` |
| URL sinks list is complete for "URLs from data cannot be script" (security.md:36-37) | `URL_ATTRS` lacks `data` (`<object data>`), `srcdoc`, `ping`; `secrets.ts:82` has a wider list | MISSING-LIMIT | `<object data={u}>` compiles to plain `attr(…,'data',…)` with no `_url$`; the doc lists the covered attributes exactly but does not say others (`object data`, `embed`, `iframe srcdoc`) are unchecked |
| Only `PUBLIC_` variables reach the browser; a private one is a compile error (security.md:55-56) | `packages/compiler/src/env.ts:2-3,33` (`QX-ENV-PRIVATE`) | OK | |
