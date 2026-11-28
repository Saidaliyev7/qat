

- **D362 (2026-11-29) — The same app rendered at build, in five frameworks; what it found in
  Qat's build (the owner: "the server-render comparison, and we look by it"; then "the gap, then
  the files").** `benchmarks/compare/apps/<name>-static`: Qat (`mode: 'static'`), Preact
  (preset-vite's prerender), React (React Router's framework mode), Svelte (SvelteKit's
  prerender), Qwik (its static adapter, the catalog from a route loader). The catalog's 500 rows
  and the order form are HTML; each passes the same suite. `measure/rendered.mjs`: a first visit
  on a slow phone, and a letter typed the moment the search box is there. Vue, Solid and Angular
  were not written.
  - **Measured** (median of 9; README's table): Qat static has the rows there in 256 ms (its
    browser-rendered build 831; Qwik 344, Preact 454, React 469, Svelte 510), paints at 248
    (Qwik 248), answers the letter at 501 (Preact 508, Qwik 730, Svelte 1,155; React never: the
    letter stays in the box and the list unfiltered until the next key). Preact's visit is
    lighter: 26.3 kB in 3 requests against 30.6 in 9.
  - **Found, and fixed in `qatjs compress`:**
    - *A small stylesheet named by index.html is written into the page* (at most 4,096 B
      minified; `INLINE_SHEET`). As a file it was a round trip before any paint: the static
      page's first paint 400 → 248 ms. Not for a sheet with `media=`, one whose text holds
      `</style`, or with `--pwa` (the offline page names the file and holds no inline style).
      The page's policy already allowed an inline style (the entry's own).
    - *The entry and what it imports are named in the head* (`<link rel="modulepreload">`). The
      script is at the end of the body, and at the end of 500 rows it was found when the last
      of the page had arrived: its 95 bytes were a round trip of 155 ms that everything waited
      for. The letter's result 564 → 501 ms. The script stays where it was written.
    - *The chunk plan's layout rule (D360) where a page resumes whole* (`server`, `static`):
      setup runs again for layouts and page alike. Still off where a page resumes in parts
      (`resume: […]`, islands) and in a remote. The static app: 8 files a route → 6.
  - **What a hydrating framework asks of the app:** favorites are in `localStorage`; Preact's
    hydration left the built page's `aria-pressed="false"` beside them and the suite failed,
    until the store was read after hydration (the same written for Svelte and React). Qat's
    check said it before the build: `QX-SERVER-GLOBAL`, with `store.scoped` as the fix.
  - **Repaired on the way:** `create-qatjs`'s test pinned a new project's devDependencies and
    failed since D361 (pushed without the whole suite: my omission); the vault's recovery-code
    test of D358 changed a word of a random code and expected a refusal — one run in sixteen the
    four check bits agree: its bytes are fixed now. `shared/serve.mjs` answers the API to any
    origin (SvelteKit's build refuses one that does not say so) and knows React Router's
    fallback page.
  - **Installed for it** (pinned, `--before 2026-11-14`, `--ignore-scripts`, the app's own
    folder): @react-router/dev 8.5.1, @react-router/node 8.5.1, isbot 5.2.3. The other four
    use what their apps had.
