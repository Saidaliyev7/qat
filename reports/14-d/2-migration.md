# 2 — Migration: `qat migrate --map`, `qat migrate`, build, run

Reviewer: outside, docs-only (docs/migrate.md, docs/why.md, `qat --help`). Date 2026-11-01. Node 22.22.0.

## Status: the main task is BLOCKED; a reduced version was done

**Blocked:** the task asks for one open-source React app and one Angular app, each ≥ 10k lines,
cloned at a pinned commit. The session's permission system **denied cloning external code**
("Code from External"). I did not work around that denial (no tarball downloads, no copying of
external sources by other means). **No external app was cloned, so no SHA is pinned and no ≥ 10k
line count exists.** To unblock: the owner grants permission to clone, for example
`github.com/ng-matero/ng-matero` and a React app of ≥ 10k lines. The docs' own Angular figures
(ng-matero 16.4k lines `d351bf5`, jhipster-sample-app 13.1k lines `6b000b5`) and the
`benchmarks/migrate/angular.mjs` script that repeats them are where I would start.

**Done instead (reduced scope):** the full documented pipeline on the only React input in the
repository, `examples/migrate/react-checkout`. That is 12 source files and **297 lines**, so it is
far below the 10k bar. This sample is the source of docs/migrate.md's "118 of 122" claim, so the
claim can be checked against it. There is no Angular input in the repository, so the Angular side
was not exercised at all.

Everything is reproducible:

- `node reports/14-d/migration/setup.mjs` copies the sample, runs `qat migrate --write-package`,
  times it, and links the workspace packages into the copy's node_modules (the packages are not on
  npm). Add `--to qx` for the `.qx` target.
- `node reports/14-d/migration/idempotence.mjs` shows that a second migrate run is destructive (M2).
- `node reports/14-d/migration/smoke.mjs <url> <paths…>` drives the result in headless Chromium.
- The outputs are in `reports/14-d/migration/react-checkout/` (tsx), `react-checkout-qx/` (qx) and
  `logs/`.

## Steps and timings (react-checkout, 297 lines)

| step | command | wall time | result |
|---|---|---|---|
| map | `qat migrate react-checkout --map` | 53 ms | 7 components, 1 Context, 0 slices, 0 proposals; a Mermaid graph (`logs/map.md`) |
| audit | `qat migrate react-checkout --audit` | 57 ms | 17 dependencies classified (`logs/audit.md`) |
| migrate | `qat migrate react-checkout` | 101 ms | **118 of 122 (97%)**, target tsx: **matches the docs exactly**, file by file |
| migrate + package | `qat migrate <fresh copy> --write-package` | 109 ms (tsx), 120 ms (qx) | the same 118/122; package.json rewritten |
| check | `qat check` | 0.8 s | **tsx: "0 files, 27 errors, 6 warnings"; qx: 8 files, 22 errors, 3 warnings** (M3) |
| build | `qat compress` | 0.25 s / 0.20 s | 8 chunks, initial JS 6.82 kB gzip, for both targets |
| run | `qat preview` (tsx build), `qat dev` (qx) | under 50 ms to start | /cart and /checkout render; "/" is blank (M5); /checkout throws on a failed API call, as the React original does |

## What converted automatically

All of the following matched docs/migrate.md's table:

- `useState` → `state`;
- `memo` → removed;
- `useQuery` → `load(..., { key })`;
- zustand → `store()`;
- styled-components → a `.css` file imported `with { scope: 'component' }`, plus a CSS custom
  property per interpolation;
- `.map` → `<For>`, `&&` → `<If>`;
- render props / children-as-function (Orders.jsx);
- `<Routes>` → a generated `routes.js`, with App as the layout.

Example (Summary.jsx → Summary.tsx):

```jsx
// before
const Row = styled.p` font-weight: ${({ strong }) => (strong ? 700 : 400)}; `
{items.map((item) => (<Row key={item.id}>…</Row>))}
// after
<For each={items} key={(item) => item.id}>{(item) => <p class="row" style={{ '--row-0': (undefined) ? 700 : 400 }}>…
```

The output is correct, but it is not readable: a prop that is absent becomes the literal
`(undefined) ? 700 : 400` instead of `400`.

## What needed hands (the 4 TODO:qat, as documented)

- **`NavLink`, twice:** `// TODO:qat NavLink: an <a href> now; for the active class use the router's route signal (class:active={…})`.
- **`forwardRef`:** `// TODO:qat forwardRef: a parent's ref gets what this component expose()s, not an element — expose({ focus: … })`.
- **A styled interpolation that reads the theme:** the output is
  `style={{ '--button-0': undefined /* TODO:qat (p) => (p.disabled ? '#999' : p.theme.primary) */ }}`.

On top of the 4 TODOs, the "automatic" output still needs hands before `qat check` passes (M3).

## Findings

| ID | impact | where | expected (docs) | what happened | repro |
|---|---|---|---|---|---|
| M1 | blocker (for this task) | session permissions | — | Cloning external open-source apps was denied, so the ≥ 10k-line React and Angular runs could not be done. The docs' claims for large apps (ng-matero 89.5%, jhipster 96.1%, Conduit 97.7–98%) remain **unverified by this review** | — |
| M2 | **major** | `qat migrate` run twice | docs/migrate.md:85 shows `qat migrate react-checkout --write-package --dry` as a follow-up step after the migration, so a user will naturally run `--write-package` on the already-migrated tree | Running migrate on its own output **is not idempotent and destroys work**. It "converts" 14 more constructs ("14 of 14 … 100%"). It **deletes `import './Summary.css' with { scope: 'component' }`** from Summary.tsx, so the extracted styled-components CSS silently stops applying. It also rewrites App.tsx's `return ([…])` to `return () => ([…])`. There is no warning that the input is already Qat | `node reports/14-d/migration/idempotence.mjs` |
| M3 | major | docs/migrate.md:253 "Every converted file compiles with no diagnostics" | `qat check` clean on the result | tsx target: `qat check` says **"0 files, 27 errors, 6 warnings"**. It counts 0 files because check only counts `.qx`, but it still type-checks the `.tsx`. qx target: 22 errors. The errors are 11× `QX-CLASS-UNKNOWN` (classes like `empty`, `error`, `order`, which the React source used without CSS; migrate keeps them, and the lint makes them errors), TS `never[]` errors from `useState([])` → `state([])` (e.g. `Orders.qx:10 Type '{ id; total }' is not assignable to type 'never'`), TS2339 on `{}` props, and TS2554. The claim holds only for "the compiler accepts it", not for the `qat check` a user runs | `cd reports/14-d/migration/react-checkout-qx && node …/qat.js check` |
| M4 | minor | the `qat migrate` default (no flag) | after "the migration", run it (docs/migrate.md "The migration") | Without `--write-package`, package.json keeps React, react-router, vite and the rest, and gains no `qat`/`@qat/*`. The converted code imports `qat`, `@qat/router` and `@qat/store`, so `qat dev` serves an empty import map and the page fails in the browser. Only the Angular section and one sentence at :57 mention `--write-package`; "The migration" section never says it is needed to run the result | `qat migrate <copy>` and then `cat package.json` |
| M5 | minor | generated `routes.js` | the app behaves as before | The React App renders its `<nav>` on every URL, with `<Routes>` inside it. The generated table is `'/': layout('./App.tsx', { '/cart', '/checkout', '/checkout/:step' })` with no `'/'` child and no `'*'`, so **"/" renders a blank page** (no nav) where React showed the nav | `smoke.mjs http://localhost:4190 /` → `""` |
| M6 | minor | `--map` on react-checkout | "each Redux slice …" plus store state | It reports "0 store slices" although the app has a zustand store (`src/store/cart.js`) read by 2 pages. zustand is not part of the state-flow map, and the docs do not say it is excluded | `qat migrate react-checkout --map` |
| M7 | minor | `qat compress` after a failing `qat check` | — | It builds (0.25 s) with 27 check errors. That is fine, but the docs never say that check and compress are independent, and that a green build does not mean a clean migration | see M3 |
| M8 | info | docs/migrate.md:29-31, 49-91 | — | The page reads like a changelog: "after the fixes below", "Since Phase 6", "The owner's three required gaps". A user cannot tell which numbers describe today's tool. The current number for the sample (118/122) is right | — |
| M9 | info | docs/why.md:80, docs/migrate.md:250 | 118 of 122 (97%) | **Holds**, identically, for both targets | `logs/migrate.txt` |

## Did the docs' claims hold?

| claim | verdict |
|---|---|
| react-checkout: 118 of 122 (97%), tsx and qx, per-file breakdown | **holds** (identical output) |
| 4 left by hand: NavLink ×2, forwardRef, a theme interpolation | **holds** |
| "Every converted file compiles with no diagnostics" | **does not hold** for `qat check` (27/22 errors), see M3 |
| `--map` "7 components, Contexts, slices" | holds for Context; zustand ignored (M6) |
| `--write-package` removes React deps and adds Qat's | **holds** (11 removed, 8 added); it kept `next`, `@mui/material` and `recharts` as the audit said |
| migrate takes ~100 ms | holds (101–120 ms for 297 lines) |
| Conduit 97.7–98%, ng-matero 89.5%, jhipster 96.1%, RealWorld Angular 97.8% | **not verified** (M1) |

## Counts

1 blocker (the task itself), 2 major, 4 minor, 2 info.

**Top 3:** M2 (a second `migrate` run silently deletes the converted CSS imports); M3 (the
"compiles with no diagnostics" claim fails `qat check` with 22–27 errors); M1 (the large-app
claims are unverified because cloning was blocked).
