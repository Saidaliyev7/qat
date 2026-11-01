# 1 — Quick start: a todo app from the docs only

Reviewer: outside, docs-only. Date 2026-11-01. macOS, Node 22.22.0.
The app is in `reports/14-d/todo-app/`. Run it in Chromium with
`node e2e.mjs http://localhost:<port>`, which checks 15 steps.

## What was built

The app has three routes:

- `/` is the todo list (in a layout `src/layouts/shell.qx`). Its data is one `load` from a fake API
  (`src/api.js`: in memory, a setTimeout delay, abortable). A form with `@qat/form` validates the
  title (required, at least 3 characters). The list supports add, toggle and remove.
- `/about` has a route `load` (stats) and receives `props.data`.
- `*` is a 404 page.

It has two languages through `qat/i18n`: `locales/en.json` and `locales/de.json`, with nested
keys, an ICU plural, and a language `<select>`.

| step | command | time | result |
|---|---|---|---|
| create | `node packages/create-qat/bin/create-qat.js todo-app` (stands in for `npm create qat`, see Q1) | 47 ms | 6 files + AGENTS.md / CLAUDE.md |
| check | `qat check` | 0.8 s | clean after the fixes below |
| dev | `qat dev --port 5191` | 18–25 ms to listen | **15/15 e2e steps pass** once the deps were fixed (Q3) |
| build | `qat compress` | 0.23 s | 9 chunks, initial JS 7.00 kB gzip, core 3.57 kB; per-chunk, per-locale i18n files |
| run built | `qat preview --port 4181` | — | **15/15 e2e steps pass**: same behaviour as dev |
| explore | `qat check --explore` (10 race components) | 11.7 s | 6 of 10 flagged, 5 of them for the intended race (table below) |

The e2e steps are:

1. the list loads (2 items, "1 item left");
2. an empty submit shows "Enter a title";
3. "ab" shows "At least 3 characters";
4. a valid add, after which the input is reset;
5. a toggle;
6. a remove;
7. switching to German changes the headings, the nav and the plural;
8. client navigation to /about runs the route load, rendered in German;
9. Back keeps the locale;
10. 404;
11. a direct load of /about.

## Every stall, misreading, or moment I had to read source (each is a docs bug)

| # | page | what happened | what was missing or wrong | what would have helped |
|---|---|---|---|---|
| Q1 | docs/dev.md:10-16, README status table | `npm create qat my-app` → **404: `create-qat` is not on npm**. `npm install` in the scaffold → **404 for `@qat/router`**. Worse: **the name `qat` on npm belongs to an unrelated package** ("Quickly automate coding tasks", v0.1.0), and the scaffold's package.json depends on `qat@^0.9.0-rc.2` | The docs present `npm create qat` as the way in. Nothing says the packages are unpublished, or how to try Qat from a clone. The npm name `qat` is a supply-chain risk: if its owner publishes a 0.9.x, every scaffolded app installs it | A "Try it from a clone" section (link the workspace, or `pnpm pack` the packages). Before any announcement, secure the npm names `qat` and `create-qat` and the `@qat` scope |
| Q2 | docs/dev.md:30 "(`npm install` first if you are outside this repository.)" | Inside the repository but outside the pnpm workspace globs (e.g. `reports/…`), `qat dev` starts, prints its banner, and serves `{"imports":{}}`. The page is blank, and the only error is in the browser console. The server says nothing about `qat` and `@qat/router` being missing | The sentence implies that inside the repository things just resolve. They resolve only under `packages/*`, `examples/*` or `benchmarks/*` | `qat dev` should warn at start when a dependency in package.json is not installed. Also say which folders are inside the workspace |
| Q3 | docs/load.md, docs/form.md, `qat init` | After linking `qat` and `@qat/router`, the todo page was **blank in dev**: `TypeError: Failed to resolve module specifier "@qat/load"`. The `load` macro compiles to an import of `@qat/load`, and `form` needs `@qat/form`. The scaffold lists neither. **`qat check` passed with 0 errors**, and **`qat compress` built and worked** even with them missing from package.json, because it resolves through node_modules while dev's import map uses only package.json | load.md never says that the `load` macro needs the `@qat/load` package installed. form.md never says to install `@qat/form`. Dev and build disagree on what resolves | Have `qat init` add `@qat/load` (the `load` macro is a core concept). Make `qat check` report `QX-DEP-MISSING` when a macro's package or an import is not a dependency. Make dev and build resolve the same way |
| Q4 | docs/backend.md:194-232 (qat/i18n) | I had to read `packages/qat/dist/i18n.d.ts` to learn how to pass ICU params. The page shows `t(key, default)` and an ICU plural in the catalog, but never a call that passes `{ count }`. The signature is `t(key, params)` or `t(key, default, params)` | The `t()` signature with params; that `setLocale` returns a promise; that the chosen locale is **not persisted** (a reload goes back to `<html lang>`, as the e2e "direct load /about" step shows: English again) | One example: `t('cart.items', { count })` and `t('cart.items', 'Default', { count })`. Then a sentence on persistence ("store it yourself and call `setLocale` at startup") |
| Q5 | docs/form.md + qat/i18n | **Form validation messages do not follow the locale.** `message: { valueMissing: t('todos.required') }` is evaluated once, at setup. After switching to German, an empty submit still shows "Enter a title" (e2e step "validation message after switching to German") | `FieldRule.message` is `string \| Record<flag, string>` only; it cannot take a function or a key. No doc covers forms together with i18n | Accept `message: () => t('…')` or an i18n key, and document the pattern |
| Q6 | docs/styling.md:45 | `qat check` failed with **6 errors** `QX-CLASS-UNKNOWN` on classes used only as hooks (`class="todos"`, `class="remove"`, `class="left"`, used by tests and selectors). The diagnostic is an error, and the page gives no project-level off switch or lint key for it, unlike `token-unknown` | Using classes as test hooks is common (docs/testing.md's own examples select `.likes .count`, `.total`). The page should say that every static class must have a rule, and how to opt out | Make it a warning for classes with no rule anywhere, or document `class-unknown` in `package.json#qat.lint` |
| Q7 | docs/reactivity.md:188 `let rows = state([])` | `let items = state([]); items.push(todo)` is a **TypeScript error in `qat check`**: "Argument of type 'any' is not assignable to parameter of type 'never'". It took trial and error to find that `.qx` accepts `state<Todo[]>([])`, and that a JSDoc cast does not work | The docs use `state([])` without a type argument and never mention the `never[]` inference | Show `state<Item[]>([])`, or make the compiler type an empty array literal as `any[]` / `unknown[]` |
| Q8 | docs/README.md | The front page has no "Getting started": `npm create qat` appears only in the status table, and the first link to dev.md is in "More". Its reserved-names list omits `invariant`, while the scaffold's AGENTS.md includes it | — | A 5-line quick start at the top of the README; a single source for the reserved list |
| Q9 | docs/testing.md:156-180 (explore) | `qat check --explore` run in a folder whose `.qx` files are not under `src/` (`reports/14-d/races/`, with a package.json) prints only the seed line: **no components, no message saying why**. The same files explored at once when moved under the app's `src/` | Which files are explored (apparently `src/**`) is not documented | Print "0 components with invariant() under src/" and document the scope |
| Q10 | docs/testing.md:199-207 ("the calls it awaits are mocked") | **The explorer did not mock my API module.** The generated test has `mock: async () => ({  })`. The explorer drove the *real* fake API: its steps are "timer (+100 ms)", the real setTimeout. So it never fails a call and never reorders answers of equal delay. With a fetch-based module (`reports/14-d/races/probes/api3.js`) it made **2,044 real `fetch` requests** to `localhost:3000`, printed 2,044 ECONNREFUSED stack traces, and reported "0 findings" with exit 0. Against a running backend, those would have been 2,044 real POSTs | The doc says "each call the component awaits from your modules, answered ok or failed, in any order". That did not happen for a plain `export const api = {…}` module, an exported `async function`, or a fetch wrapper. Which modules are mocked (the shop's is a `qat api`-generated `contract/index.ts`) is not documented | Document exactly what is mocked. Never let the explorer reach the network: stub `fetch`/XHR/WebSocket by default, and report un-mocked awaited calls as `QX-INVARIANT-UNMOCKED` |
| Q11 | docs/testing.md "Events: … the unmount" | **Rules are not evaluated after the unmount event**: `unmount(() => { alive = false }); invariant(alive, 'never unmounted')` gives 0 findings (`races/probes/probe-unmount.qx`). The toast race (a 2 s timer never cleared, still armed after unmount) gives 0 findings and `leaks: 0` | The docs name "timers after unmount" and "a cleanup missing on dispose" as patterns the explorer finds, but do not show how to state such a rule. The one natural way does not work | Show the rule shape that works for "outlived the component", or evaluate rules after the unmount step. Count un-cleared timers as `leaks` |
| Q12 | `tests/explore/*.test.ts` written by `--explore` | After explore writes its test, **`qat check` fails** with TS2345 in the generated file: `sequence` imported from JSON has `kind: string`, not the `Step` union | — | Write `import sequence from './x.json' with { type: 'json' }` followed by `as Sequence`, or type `replay()` loosely |
| Q13 | docs/compress.md:734, 791 | "`qat/i18n` will be the first-party one" and "when they exist: `qat/i18n`" are stale: `qat/i18n` exists (backend.md, the package exports), and the app above uses it | — | Update compress.md |
| Q14 | `qat i18n extract` / `qat check` | After `extract` writes `"remove": "TODO"` into de.json, `qat check` and `qat compress` both pass, and German users would see "TODO" | — | Make a `TODO` value `QX-I18N-UNTRANSLATED`, at least a warning |
| Q15 | `QX-I18N-BARE-TEXT` | `aria-label="Title"`, `placeholder="…"` and `alt` prose are not checked; only text children are | The limit is not stated | State it, or check the attributes that hold text |

What worked as documented, without stalls:

- the route table with a layout, `<qat-outlet />` and route `load` → `props.data`;
- plain `<a href>` links routed client-side;
- `form()` with `ref={f.field()}`, `f.errors` and `f.submitting`;
- `load` with `.loading`, `.data`, `.error` and `.mutate()`, `.reload()`;
- `{if}`/`{for}` with `key`;
- `QX-I18N-MISSING-KEY` (names the locale), `qat i18n extract`, `QX-I18N-BARE-TEXT` on text;
- `qat compress`'s per-chunk locale files; `qat preview`;
- `qat test` running the explorer's generated test, which fails while the bug is there, as
  documented.

## The 10 explore races

The race components are in `reports/14-d/races/NN-*.qx`. Each has a one-line comment that names
the race, and each imports the app's API (`../todo-app/src/api.js`). Because `--explore` does not
look outside `src/` (Q9), they were explored as copies in `todo-app/src/races/`, made by
`scratchpad/copyraces.mjs` with the import rewritten. The command, from `reports/14-d/todo-app`, was
`qat check --explore --no-write` (seed 1, depth 5, 2,000 walks).

| # | file | the race | found? | sequence it reported / why not |
|---|---|---|---|---|
| 1 | 01-double-add.qx | second Add click while `api.add` is out | **yes** | `click button.add → click button.add`; `adding = 2` |
| 2 | 02-stale-search.qx | the answer for "a" arrives after the one for "ab" | **no** | The API is not mocked (Q10). Equal real delays answer in order, so the reordering never happens |
| 3 | 03-toast-timer-after-unmount.qx | the toast's `setTimeout` is not cleared on unmount | **no** | Rules are not evaluated after unmount, and `leaks: 0` (Q11) |
| 4 | 04-optimistic-toggle-order.qx | two toggles answered out of order | **yes, but not this race** | It found that one toggle disagrees with the server's initial state (a real bug, a different one). The out-of-order path is not explored (Q10). The fix hint says "a timer fires for a state it was not set for", which is misleading: it is a response |
| 5 | 05-remove-while-toggle.qx | the toggle's answer re-inserts a removed todo | **yes** | `click toggle → click remove → timer (+100 ms)`. The hint calls it a timer, not a stale response |
| 6 | 06-failure-leaves-saving.qx | `api.add` fails and `saving` is never reset | **no** | Calls are never failed, because they are not mocked (Q10) |
| 7 | 07-left-counter-drift.qx | the hand-kept counter is decremented twice on a double click | **yes** | `click → click`; `left = 0` |
| 8 | 08-rename-after-cancel.qx | the rename's answer overwrites the title after Cancel | **yes** | `click rename → click cancel → timer (+150 ms)` |
| 9 | 09-locale-prefs-order.qx | the "de" save answers after the "en" save | **no** | Same as #2: no reordering of real equal-delay answers |
| 10 | 10-load-more-twice.qx | "Load more" twice before page 2 answers | **yes** | `click → click`; `requested = 2` |

The explorer found **5 of 10 intended races, plus 1 unintended real bug.** It finds every race
whose trigger is the user's own event order (#1, #5, #7, #8, #10). It misses every race that needs
the explorer to fail or reorder an async answer (#2, #6, #9, plus #4's intended path), because it
did not mock the app's API module, and the race that needs a rule after unmount (#3). The
documented promise covers all four kinds. `--json` shows `unhandled: 0, leaks: 0` for all ten.

Probes that isolate Q10/Q11 are in `reports/14-d/races/probes/`:

- `probe-fn.qx`, an exported `async function`: not mocked;
- `probe-fetch.qx` + `api3.js`: real network, 2,044 requests;
- `probe-load.qx`: a `load()` call, never failed;
- `probe-unmount.qx`: rules are not evaluated after unmount.

## Counts

15 docs/tool findings (Q1–Q15). Of these, 4 are major (Q1, Q3, Q10, Q11), 7 minor and 4 info.
Explore: 5/10 intended races found (6/10 flagged).
