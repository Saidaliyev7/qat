## docs/head.md

Non-OK: 2

Both examples were compiled and run in happy-dom against `packages/head/dist` (scratch-A/head.mjs, head2.mjs).

| claim | where in code | verdict | note |
|---|---|---|---|
| Elements move into `document.head` and stay reactive (head.md:21) | `packages/head/src/index.ts:29-44`; run: title went `Mug · Shop` → `Cup · Shop` on a data change | OK | |
| One `title`; latest mounted wins; unmounting restores index.html's own (head.md:22-24) | `keyOf`/`refresh`, `index.ts:12-27`; run: index `<title>Docs</title>` restored after unmount | OK | restore happens in a microtask (`queueMicrotask(refresh)`), not synchronously on unmount |
| `{if}` inside `<Head>` chooses once; attributes stay reactive (head.md:28-30) | run of doc.qx: canonical stayed `/docs` after `slug` changed to `guide`; title updated | OK | multiple roots (`<Head>` + `<article>`) compile; `QX-HTML` warning on `innerHTML={data.html}` as documented in security.md |
| Dedup: `link` by `rel` + `href`, "the most recently mounted `<Head>` wins — a page's over its layout's" (head.md:22-24), shown with `<link rel="canonical">` (head.md:13) | `index.ts:13` key is `rel + href` | MISSING-LIMIT | two canonicals with different `href` never dedupe: with index.html's `<link rel="canonical" href="https://shop.example/">`, mounting Product leaves both `…/` and `…/p/1` in `<head>` (run output). The page's example therefore produces duplicate canonical links; the doc should say `link` only dedupes identical rel+href (or the key should be `rel` for canonical) |
| Server-rendered winners resumed by the browser's `<Head>` (head.md:26-27) | `@qat/server/head` export exists | UNVERIFIABLE | not run |
