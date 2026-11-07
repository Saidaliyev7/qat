# 2b — Migration of three ≥ 10k-line apps (the blocked part of report 2)

Done by the main session after the owner granted the clones (ng-matero `d351bf5`,
jhipster-sample-app `6b000b5`, and one React app of the session's choice, pinned). This completes
task 2, which report 2 could not do. Report 2 is left as the reviewer wrote it.

Date 2026-11-07. Node 22.22.0, macOS. Toolchain at `1040939`.

## The apps

| app | commit | lines in `src/` (without tests) | stack |
|---|---|---|---|
| [HospitalRun frontend](https://github.com/HospitalRun/hospitalrun-frontend) | `c45aa1006` | 32,118 (16,758) | React 17, CRA 3, Redux + react-redux, react-query 2, `@hospitalrun/components`, PouchDB |
| [ng-matero](https://github.com/ng-matero/ng-matero) | `d351bf595` | 16,065 (15,368) | Angular 22, Angular Material, @ng-matero/extensions, ngx-permissions, formly |
| [jhipster-sample-app](https://github.com/jhipster/jhipster-sample-app) | `6b000b5d2` | 21,528 (13,335) | Angular 22, ng-bootstrap, ngx-translate, custom esbuild plugins |

How each was run (`migration/large/run-app.sh`; jhipster's hand-written plugin is `migration/large/jhipster-qat-plugin.js`):
1. The clone is copied.
2. Its original dependencies are installed: `npm install --before=2026-10-24 --ignore-scripts
   --legacy-peer-deps`, so every version is at least two weeks old. jhipster has no lockfile, and
   ng-matero only a `yarn.lock`.
3. `qat migrate . --write-package` runs.
4. What package.json then lists is installed. The `@qat/*` packages, not on npm, are linked
   from the workspace.
5. `qat check` and `qat compress` run.
6. The build is served with `qat preview` and opened in Chrome.

## Results

| | HospitalRun | ng-matero | jhipster |
|---|---|---|---|
| converted automatically | 1,531 of 1,709 (**90%**) | 2,829 of 3,179 (**89.0%**) | 2,482 of 2,585 (**96.0%**) |
| docs' figure before this run | — (not in the docs) | 2,740 of 3,061 (89.5%) | 2,480 of 2,581 (96.1%) |
| `qat migrate --write-package` | 0.8 s | 0.6 s | 0.5 s |
| `qat compress` | **passes**: 1.9 s, 137 chunks, 8.1 kB initial JS | **passes**: 3.9 s, 112 chunks, 7.9 kB | **passes**: 1.5 s, 65 chunks, 8.2 kB |
| by hand before `compress` | 6 browser packages for Node built-ins (`compress` named each) | nothing | jhipster's two esbuild plugins as one Rollup plugin (30 lines) |
| `// TODO:qat` left | 184 constructs | 252 lines | 113 lines |
| starts in Chrome | no: the root layout's `useSelector` (a TODO) | no: `inject()` of a library service (a TODO) | no: `inject(NgbModal)` (a TODO) |

**Do the docs' claims hold?**
- **The coverage figures hold**, within a rounding. ng-matero's grew from 3,061 constructs to
  3,179, because a file of two components had counted, and converted, only one (fixed). The docs
  and `benchmarks/migrate/angular-*.json` now carry the new numbers.
- **"The app builds" did not hold before this run.** None of the three apps built:
  - HospitalRun failed on a malformed import;
  - ng-matero needed Sass;
  - jhipster failed on its path aliases.

  Worse, a build that "passed" could still ship bare imports of packages migrate had removed.
  With the fixes below all three pass `qat compress`.
- **"The app runs" holds for none of the three before its TODOs are done.** docs/migrate.md now
  says so for each app, and names what stops it.

## What the run found, and what was fixed (each with a test)

| commit | where | the defect |
|---|---|---|
| `362ddd7` | migrate | `import './index.css'` and `import './i18n'` were dropped; `import * as x` came out as `import { * as x }` (not JavaScript) |
| `867e185` | migrate | `--write-package` removed react-redux while 35 migrated files imported it; the constructs left as React were counted but had no `// TODO:qat` in the file |
| `f5115b8` | compiler | a provider that returns its `children` was not a component: its `state()`/`provide()` were errors and the file lost its exports; React 16/17 islands imported `react-dom/client`, which they don't have |
| `0faf192` | compress | **an import nothing resolves passed silently.** Rolldown left `react`, `events` and `stream` bare in the output, and the built app failed in the browser. Now QX-COMPRESS-UNRESOLVED names what to install. A Node built-in uses its browser package once installed, and `process`/`Buffer` are injected. Five toolchain test apps had broken links that this had hidden |
| `4fbdc22` | migrate | React was removed while a React component library was kept; `process.env.REACT_APP_*` was left (`process` is undefined in the browser) |
| `70617a1` | css, cli | `@use '@angular/material'` did not resolve; a Sass error crashed `compress` with the toolchain's stack |
| `86d4fc2` | migrate (Angular) | a file of several components kept only the last; tsconfig `paths` were not read; barrels' `export * from` kept the old names; a default import became `{ X }`; `const service = inject(S)` renamed the import's path (`../service/` → `../labelService/`), so the import was lost; Toggle and Segmented were imported as named exports; no Sass, no Material for SCSS, no Angular for bridged libraries in package.json; the qat/ui components the output imports were not copied |
| `4159493` | migrate (Angular) | jhipster's catch-all `"*"` path; packages an unconverted directive still imports removed; angular.json's esbuild plugins not mentioned |
| `948919c` | migrate (Angular) | every rxjs import was dropped, so a stream left to a person was a ReferenceError at start; Angular's `signal.asReadonly()` was left on a Qat signal |

## What it takes by hand, per app

- **HospitalRun.**
  - Before the build: `npm i events util assert stream-browserify crypto-browserify process`.
    PouchDB imports Node built-ins, and CRA's webpack 4 used to fill them in.
  - Before it runs: the 184 TODOs. The largest groups:
    - 37 `useHistory`;
    - 34 react-redux imports and their `useSelector`/`useDispatch`;
    - 27 `useQuery` and 18 `useMutation` from react-query 2. migrate knows react-query from
      TanStack Query v4 on, not v2's API;
    - 20 route guard wrappers;
    - 15 `<Route>`s.
  - Its 167 test files stay jest + React Testing Library. `qat check` reports 2,669 errors in
    them (jest globals), plus 1,909 in the source, most from the TODOs above.
- **ng-matero.**
  - Nothing before the build.
  - Before it runs, the 252 TODO lines. The largest groups:
    - 23 unknown RxJS streams;
    - 19 `ng-template`s passed around;
    - Material and @ng-matero/extensions components with no qat/ui counterpart (chip options,
      button toggles, the datetime picker, `mtx-select`);
    - the `inject()` of library services (ngx-permissions, `MatDialog`, `HotToastService`).
  - `qat check`: 0 errors on its 101 `.qx` files.
- **jhipster.**
  - Before the build: the esbuild plugins, ported in `qat-plugins/jhipster.js`:
    - `i18n/<lang>.json` is a `resolveId`/`load` merge of `i18n/<lang>/*.json`;
    - `__VERSION__`, `SERVER_API_URL` and `I18N_HASH` are defined in a `transform`.
  - Before it runs, the 113 TODO lines:
    - 19 RxJS streams;
    - 13 form control objects;
    - ng-bootstrap's modal, progress bar and alert;
    - ngx-translate's `TranslateService`;
    - 7 two-way bindings to a directive.

## Not done here

- No app was run past its first TODO, so no flow was tested in the browser.
- `--keep-unconverted` was measured (benchmarks/migrate/angular-*.json) but not built.
