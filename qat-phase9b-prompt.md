# Qat — Phase 9b prompt: design system in code (`qat/ui`, docs site, brand), event layer, templates

Second third of Phase 9. Starts after 9a is accepted. Read first: `qat-main-prompt.md` §12 Phase 9, `qat-additions-prompt.md` §6.4 (event layer block) and §5 (styling), `qat-design-prompt.md` (updated: the Claude Design output now governs tokens, type and the brand mark; the old dark-first concept in its §2–3 is superseded where the two differ), `DECISIONS.md`, the 9a report. Standing rules and the report format are those of the 9a prompt.

**Source of truth for everything visual: the exported Claude Design project in `design/` at the repo root.** The owner exports it from Claude Design (project "Qat frontend framework identity") and commits it; the files are static HTML pages plus `ui-tokens.js`, `code.js`, `support.js`, `examples.js` and an `svg/` folder. Do not redesign; implement. Where the design and this prompt disagree on a visual, the design wins; where the design is missing a state the component needs, add it in the design's language and list it in the report. Pages and what each governs:

| File | Governs |
|---|---|
| `UI Kit.dc.html`, `ui-tokens.js` | tokens (light/dark), type scale, spacing, radius, elevation, motion, focus ring, icon set, contrast table, Azerbaijani glyph check |
| `UI Actions and Inputs.dc.html` | buttons, links, segmented control, toggle, menu, command palette, every input, select/combobox, checkbox/radio, chips, slider, rating, file upload, OTP, date/time pickers, form layout |
| `UI Data and Navigation.dc.html` | table (all states, phone card transform), data grid, list, card, KPI, badge, avatar, progress, skeleton, empty, timeline, code block, top bar, sidebar, tabs, breadcrumb, pagination, stepper, accordion, tree |
| `UI Overlays and Feedback.dc.html` | dialog, confirm, sheet, drawer, popover, tooltip, toast, banner, callout, validation, loading, `load()` visual, error boundary, island marker, signal inspector chrome |
| `UI Orders Page.dc.html` | the composed reference page (desktop 1440, phone 390) — becomes `examples/admin` |
| `Home v2.dc.html`, `Docs v2.dc.html`, `Code.dc.html`, `code.js` | the docs site: landing, docs layout, code block highlighting (keywords vs Qat primitives in concept colours) |
| `Brand Mark v2.dc.html`, `svg/` | the mark (three layers forming a Q, bottom layer slid right), wordmark, lockups, favicon, app icon, the one-time signal animation |
| older files (`Home.dc.html`, `Docs.dc.html`, `Components*.dc.html`, `Design System.dc.html`, `Playground.dc.html`, `CodeBlock.dc.html`, `Brand Mark.dc.html`) | superseded; read only if a v2 page lacks something |

Note from the design: in light mode, success/warning/danger and `--text-3` were darkened one step from the brief for 4.5:1 on white and soft surfaces; the contrast table in `UI Kit` records it. Use the design's values, not the brief's.

---

## Part A — carried from 9a
Whatever 9a's report lists for 9b. If nothing, skip.

---

## Part B — 9b items

### B1. Tokens and brand (first; everything else builds on it)

- `packages/ui/theme/tokens.css`: every token from `ui-tokens.js` as CSS custom properties on `:root`, dark under `[data-theme="dark"]` and under `prefers-color-scheme: dark` when no choice is stored; the code-only semantic palette (state/derived/load/effect/error) alongside. One file, generated from `ui-tokens.js` by a script so the two cannot drift (test: regenerate and diff is empty).
- Type: the faces the design uses (Inter / Inter Display, Commit Mono with JetBrains Mono fallback), self-hosted woff2 through the asset pipeline, `font-display: swap`, subset including Azerbaijani glyphs; the glyph test from `UI Kit` runs as a Playwright visual test on the docs site.
- Brand: `svg/` mark and lockups copied to `packages/brand/` (mark, wordmark, horizontal and stacked lockups, mono black/white, favicon set 16/32/180/512, VS Code extension icon 128/256, social 1200×630); the signal animation as one small CSS/SVG snippet used only on the docs landing. The VS Code extension and `qat init` templates use these assets.
- Docs site switches to the new tokens and type now (pages stay as they are until B5); Lighthouse must stay ≥ 95 and the contrast table must pass in both modes (automated with axe on every docs page).

### B2. `qat/ui` — the components (spec: main §12 Phase 9 + the design)

- Headless core + default theme, installed by copy: `qat add <component>` copies the component's `.qx` (and `.tsx` twin — both surfaces, identical output, tested) and its theme CSS into the project; the project owns the code after that; `qat add --update <component>` shows a diff against the current version. No runtime package dependency for consumers beyond `qat`.
- Build every component present on the four UI pages, in the design's anatomy, variants, sizes and states, with the key maps the design lists. Priority order (ship and report in waves): (1) button, link, segmented, toggle, input family, checkbox/radio, select/combobox, menu, dialog/confirm/sheet, tooltip, toast, tabs, table core; (2) date/time pickers, command palette, data grid, list with reorder, accordion/tree, stepper, popover, banner, card/KPI/badge/avatar/progress/skeleton/empty/timeline; (3) file upload, slider/rating, OTP, color, calendar, pagination, breadcrumb, top bar/sidebar, keyboard key, framework-specific (load wrapper, error boundary fallback, island marker, inspector chrome — the last two used by devtools, Phase 8).
- Accessibility: every component tested with axe and keyboard-only Playwright flows (open/close/select/escape, focus trap, roving tabindex where the design's key map says so); ARIA patterns from the WAI-APG for each role; focus ring never removed (lint rule `QX-UI-FOCUS-REMOVED` in the theme CSS check).
- Events: components use the event layer from B3 (`on:outside`, `on:escape`, `|key:`), not ad-hoc listeners — build B3's primitives first where a wave-1 component needs them.
- Sizes: per-component gzip reported; `qat add` prints the size it copies; no single component over 2 kB gzip except table and data grid (≤ 5 kB) and date pickers (≤ 4 kB each). Nothing in frozen packages.
- `custom-elements.json` (9a) emitted for the whole set; Storybook-free: the docs site is the gallery (B5).

### B3. Event layer (spec: additions §6.4 "Event layer" — implement as written)

Parameterized modifiers (`|debounce:300`, `|throttle:100`, `|key:Ctrl+K`, `|long:500`; literal only, no defaults, errors with fix-its), existing modifiers unchanged, synthetic events (`on:outside`, `on:escape`, `on:enter`, `on:long`, `on:swipe:*`, `on:doubletap`, `on:drag`), event-as-signal (`let pos = on:pointermove(el, map)`), forwarding `on:*={props}`, React alias on DOM elements only, the two diagnostics (`QX-EVENT-UNDEBOUNCED`, `QX-EVENT-UNTHROTTLED`), shortcut-conflict warning. Each helper ≈ 40 B, included only when used; zero in core (the compiler emits calls into a new `qat/events` entry point, ≤ 400 B total when everything is used). Corpus and timing tests as in the spec; both surfaces.

### B4. Styling additions still open from §5

Whatever §5.1–5.3 left unfinished after Phases 3–4 (class/token checks against the new token file, variants, Tailwind `@apply` inside `<style>`): close them against `qat/ui`'s own theme — the theme CSS must pass `check` with zero unknown tokens.

### B5. Docs site rebuilt on `qat/ui` (design: `Home v2`, `Docs v2`, `Code`)

- Landing from `Home v2`: headline and copy as designed, hero demo + graph panel, the three numbers (live from the benchmark/SSR result files, never typed), "Write it once" with the mode table, the compiler diagnostic block, `.qx`/`.tsx` side by side, migrate, "built for the long run", footer; dark toggle; `az`/`en` from 9a's i18n.
- Docs layout from `Docs v2`: three columns, top bar, ⌘K palette (B2) over the search index, code blocks from `Code` with the keyword/primitive colouring, callouts, "on this page". Every component of `qat/ui` has a docs page with its live example, props/emits table from `custom-elements.json`, key map, and a copy of the `qat add` command — the docs are the component gallery.
- `examples/admin` built from `UI Orders Page`: the full flow (search, status filter, selection, side sheet, cancel confirm, toast with undo), desktop and phone, server mode, used in e2e.
- Lighthouse ≥ 95 on every page both schemes; axe clean; glyph test green.

### B6. Editor surface — everything the LSP and the extension show, designed once

The editor is a product surface like the docs. Today diagnostics, hovers and inlay hints are functional text; this item gives them one language and applies it to every existing message (Phases 2–9a) and every future one.

- **Templates, enforced by a lint on the diagnostics registry:**
  - Diagnostic: line 1 `QX-CODE` + one sentence "what · where · consequence"; line 2 the fix-its as `→ Action · Action`; related locations listed, never inlined. Sentence case, no exclamation marks, no "error:" prefix (the severity icon says it). `az` and `en` message catalogs (the LSP honors the editor's locale setting).
  - Hover: a Markdown card — title line (the thing's name in mono), a table for facts (readers/writers, locales, cache key, mode), one code block if the value is code, a footer line of links (`Open · Explain · Docs`). No prose paragraphs.
  - Inlay hint: `· text`, ≤ 24 characters, one per node, never stacked; categories: i18n text, reader count, folded `static`, cache key, island.
  - CodeLens (extension): above a component or store — `n readers · explain · golden states`; above a route — `mode · chunk size · budget`.
- **Decorations (extension, not LSP):** `state`/`derived`/`load`/`effect`/`error` and the Qat primitives coloured with the concept palette from `design/code.js`, weight 500, light and dark — the editor matches the docs' code block. Gutter marks: island boundary, invariant, unmodeled rule. Users can switch decorations off per category.
- **Explain and devtools webviews:** built on `qat/ui` tokens and components (B2), same light/dark as the editor theme; the Phase 8 panel's drawer reuses them.
- **Extension chrome:** icon from `design/svg`, README screenshots from the docs site, the same sentence-case copy rules.
- Tests: snapshot tests of every registered diagnostic's rendered message in both locales; a hover and inlay corpus on `examples/shop`; a lint that fails when a new diagnostic lacks a fix-it line or an `az` message.

### B7. Templates

`qat init --template admin | shop | docs` — admin is `examples/admin`, shop is `examples/shop`, docs is a stripped docs site; each with the brand assets replaced by placeholders, i18n wired (`en` + one empty locale), `qat/ui` components copied in, CI config, and a README that is the only documentation a new user needs for the first hour.

---

## Definition of done

- Tokens generated from `ui-tokens.js` with a drift test; brand assets in place and used by the extension and templates.
- All components on the four UI pages implemented in both surfaces, axe + keyboard tests green, sizes reported, `qat add` and `--update` working.
- Event layer complete per spec with corpus; `qat/events` ≤ 400 B.
- Docs site rebuilt on `qat/ui`, every component documented with a live example; `examples/admin` in e2e.
- Editor surface: every diagnostic passes the template lint in `az` and `en`; decorations and webviews on the design tokens; extension packaged (not published) with the new icon.
- Three templates boot in under a minute from `qat init`.
- Frozen packages unchanged to the byte; report in the standard format; carry-overs for 9c listed (anything the test family needs from the components, e.g. golden states for `qat/ui`).
