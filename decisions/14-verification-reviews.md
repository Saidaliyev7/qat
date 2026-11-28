

- **D361 (2026-11-29) — A new project is given TypeScript 7 (the owner: "use TS 7 as much as
  possible").** TypeScript 7 already ran the type check and `qatjs dts` of a project that has it
  (D121); a project with no TypeScript of its own — what `qatjs init` wrote — was checked by the
  6.x that `@qatjs/language` brings for the classic API. `qatjs init` and its three templates now
  name `typescript: 7.0.2` (released 2026-07-08) as a devDependency. On the app `qatjs init`
  writes: `qatjs check` 0.45 s → 0.16 s, the same diagnostic for a seeded error (TS2322 at the
  same line and column under both). At scale D121 measured 9.0 s against 4.6.
  - **What still needs the classic API, and so the 6.x copy** (24 MB of an install): Volar and
    the language server (TypeScript 7's own has no plugin API), and `typecheck.ts`'s reading of
    tsconfig and of directories (`ts.sys`, `parseJsonConfigFileContent`) on the native path too.
    Taking the copy out means writing those without it: not done. typescript-eslint accepts
    TypeScript below 6.1, so the repository's own lint and typecheck stay on 6.0.3.
  - **Looked at for the same request, and not done:**
    - *A layout's HTML written into index.html by every build* (first paint before the script):
      a shell that reads a store or a session would paint the signed-out header and then change.
      A route's `mode: 'static'` is the designed way to send HTML, chosen by the app; it is what
      the server-render comparison will measure.
    - *The router, form and load trimmed to what an app uses:* read in the minified router, what
      a route table can prove unused (`keep`, `defer`, a lazy table, `prefetch: false`) is about
      0.3 kB of 2.9; with form and load perhaps 0.5 kB in all — not Preact's 1.0 kB lead, for a
      second trimming mechanism in the build. `query`, `guard` and `redirect` are exports and
      already leave an app that does not import them.
    - *esbuild out of the toolchain* (−27 names, −11 MB): seven uses — three transforms, and five
      bundles (CommonJS dependencies for dev, `static()`, the federation boot, `qatjs add`'s
      sizes, the recording bundle). Rolldown can do each; not begun.
