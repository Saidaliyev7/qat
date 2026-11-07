# The launch recording

A 43-second terminal demo: a new Qat app, a React checkout page before and after `qatjs migrate`, and the commit.
`node launch/record.mjs` runs the whole story for real in a temp dir. It then replays the session as a terminal page and records the replay. Every number on screen comes from that run, and nothing is typed in by hand.

```sh
pnpm install && pnpm build
node launch/record.mjs            # story + launch/out/numbers.json + launch/out/qat-demo.webm (+ .mp4 with ffmpeg)
node launch/record.mjs --replay   # re-record the video from the last out/session.json
```

`{{path}}` below is a field of `out/numbers.json`. The run writes `out/recording.filled.md`, which is this file with this run's numbers filled in. Read the narration from that file.

## What runs, and how it stays local (D116)

- **Temp dir:** `mkdtemp(tmpdir()/qat-demo-*)`. It is deleted afterwards; `--keep` keeps it.
- **Packages:** `node_modules` links to `launch/node_modules`, which holds the workspace's qat packages and pinned React, Vite and Lighthouse. `npm create qatjs` runs with `--offline` and finds `create-qatjs` in it. The new app's `npm install` is therefore skipped, and the "Next:" hint on screen is create-qatjs's own.
- **React page:** `examples/migrate/react-checkout`, the migrate tests' and docs' sample: hooks, react-router, react-query, zustand, styled-components. The `launch/react/` overlay adds:
  - a `vite.config.js`;
  - exact dependency versions;
  - a viewport meta;
  - a stubbed `src/api/client.js`, so the page renders with no backend.
- **Remote:** `origin.git`, a bare repository in the temp dir. The React commit is pushed there before the recording starts.
- **Sizes:** every `.js`, `.css` and `.html` in `dist/`, each gzipped at level 9 and summed; 1 kB = 1000 B.
- **Lighthouse:** 13.5.0, one run per build, performance only, mobile form factor, simulated throttling (Lighthouse's default mobile profile), headless Chrome.
  - React is served by `vite preview`, which gzips.
  - Qat is served by `qatjs preview`, which does not compress.
  - So the comparison favours React.

## Shot list (≈ 43 s, 1280×720)

The pace is set in `record.mjs` (`PACE`, `timeline()`). Typing and waits are sped up, and each command's badge shows its measured time. A wait longer than its slot shows `sped up ×n`.

| # | Time | On screen | Narration |
|---|---|---|---|
| 0 | 0:00–0:02.5 | Title card: **Qat** — "React, finished. One page, measured live." | "This is Qat. Every number you'll see was measured as this was recorded." |
| 1 | 0:02.5–0:09 | Caption **1 · A new app: npm create qatjs**. `npm create qatjs my-app`, then in `my-app` `qatjs compress` and the measured dist size. Callout: **{{kB.newApp}}** "a new Qat app, whole build, gzip". | "One command makes an app. The production build is {{kB.newApp}} gzipped, the whole thing." |
| 2 | 0:09–0:20 | Caption **2 · A React checkout page, built with Vite**. `vite build` and its output. Callout: **{{kB.react}}** "React + router + query + zustand + styled-components, gzip". `vite preview` runs in the background. `lighthouse …/checkout --form-factor=mobile --throttling-method=simulate`. Callout: **{{react.lighthouse.score}}** with LCP. | "Here's a checkout page in React, built with Vite: {{kB.react}}. Lighthouse on a throttled phone: {{react.lighthouse.score}}." |
| 3 | 0:20–0:33 | Caption **3 · qatjs migrate, in place**. `qatjs migrate . --write-package`: per file, "118 of 122 … (97%)", the four constructs left by hand, and the package.json rewrite. `qatjs compress`. Callout: **{{kB.qat}}** "(was {{kB.react}})". `qatjs preview`, then Lighthouse again. Callout: **{{qat.lighthouse.score}}** "(was …)". | "`qatjs migrate` rewrites it in place. {{qat.migrate.percent}}% is automatic, and what's left is marked `TODO:qat`. Same page: {{kB.qat}}. Lighthouse: {{qat.lighthouse.score}}." |
| 4 | 0:33–0:38 | Caption **4 · Commit and push (to a bare repo in the temp dir)**. `git add -A && git commit -m "refactor: the checkout, migrated to Qat"` (the renames show), then `git push origin main` → `main -> main`. | "Commit, push. Same app, a tenth of the bytes." |
| 5 | 0:38–0:43 | End card: a table with gzip and Lighthouse for React + Vite, after `qatjs migrate`, and the new app; then `npm create qatjs my-app`. | "Qat. npm create qatjs." |

The footer of every frame reads: "Recorded by launch/record.mjs on <date> · every number measured in this run, on this machine · waits sped up, durations as measured".

## Notes for the edit

- **Lighthouse ties at 100.** On a page this small, the default mobile profile scores both builds 100, so the difference shows in the bytes and in LCP. The callouts show LCP next to the score. Do not narrate a Lighthouse win unless `numbers.json` shows one.
- **TODO:qat lines.** The four `TODO:qat` lines stay as migrate wrote them: two `NavLink`s, one `forwardRef`, and the styled `Button` whose background reads the theme. Until someone fills `--button-0`, the migrated Pay button has no background: it is white text on white. This is one of the documented TODOs (docs/migrate.md, "Left for you on the sample").
- **The webm is committed** when it is under 5 MB. The mp4 (H.264, written when ffmpeg is installed) stays in `launch/out/` and is ignored.
