# Qat — Design Prompt (docs site, playgrounds, `qat/ui` theme)

This document is the single source for Qat's visual identity. It applies to the docs site and playgrounds (Phase 6b), `qat/ui` and its default theme (Phase 9), the devtools panel (Phase 8), and any page or asset that carries the Qat name. Read it fully before writing any UI. Where it conflicts with a generic convention, this document wins. Where it leaves a choice open, choose the option that is specific to Qat's subject matter, not the one you would produce for any framework site.

---

## 0. Status (2026-10-23) — read before anything below

The visual direction was finalized in Claude Design (project "Qat frontend framework identity") and exported to `design/` at the repo root. **Where this document and the export differ, the export wins.** In particular:

- The direction is now *quiet confidence*, light-first, one accent: warm off-white surfaces, Inter / Inter Display for text, Commit Mono for code, a single accent used only for focus, primary action, selection and the hero's signal moment. §2 ("light as signal, depth as layers") survives as the hero concept and the brand mark; the dark-first base and the Bricolage Grotesque choice in §3 are superseded.
- Tokens come from `design/ui-tokens.js` (light and dark; the light semantic colours and `--text-3` were darkened one step for 4.5:1 — see the contrast table in `design/UI Kit.dc.html`). Do not hand-edit tokens; regenerate.
- The brand mark is `design/Brand Mark v2.dc.html` + `design/svg/`: three layers forming a Q, the bottom layer slid to the right; monochrome first.
- Pages: `Home v2`, `Docs v2`, `Code` govern the site; the five `UI *` pages govern `qat/ui`; `UI Orders Page` is `examples/admin`.
- Implementation is specified in `qat-phase9b-prompt.md`. §4–§9 below remain valid for signature elements, writing rules and definition of done.

## 1. Brief

**What it is.** Qat is a compiler-driven frontend framework: JSX syntax, fine-grained signals, no re-renders, a compiler that sees the whole app (code, styles, routes, federation) and a runtime of 4 kB. Its name means *layer* in Azerbaijani; the architecture is literally layered (runtime → packages → federation → toolchain → bridges).

**Who looks at it.** Frontend developers coming from React, Angular and Vue — sceptical, tired of templated framework sites, able to tell a real demo from a mock. Second audience: engineering leads in government, banking and telecom who need to trust the thing (audit, security, longevity).

**Its job.** Make a sceptical developer try Qat within five minutes of landing: show the one thing no other framework can show live — a change going exactly where it belongs and nowhere else — then get them to the playground or `npm create qat`. Everything else on the site is reference.

**Requested direction, in the client's words:** futuristic, beautiful, colourful. Interpreted for this subject as:
- *futuristic* = instrument precision and depth: a dark base with real hue, light used as data, nothing that glows for decoration;
- *colourful* = a palette where every hue means something (a reactive concept), used generously in code and diagrams and sparingly in chrome;
- *beautiful* = restraint: one memorable element per page, disciplined everything else, and a quality floor that is never announced.

Explicitly not the target: neon gradients, glow blur, grid-and-scanline sci-fi, "AI startup" chrome. Those date in a year; this site should look right in five.

---

## 2. Concept: light as signal, depth as layers

Two ideas carry the whole identity, both taken from what Qat actually does:

1. **Signal.** In Qat a value changes and light travels along the dependency graph to the exact DOM nodes that read it. That path is the hero image, the code-block highlight, the devtools timeline, the loading indicator. Light is always *information* — it shows where an update went — never ambience.
2. **Layer (qat).** Surfaces are strata: each one a step of tone above the base, stacked with a small offset. Depth comes from tone steps, not from drop shadows. The architecture's layers appear in navigation as a stratum indicator, so the structure of the site is the structure of the framework.

Everything else is quiet.

---

## 3. Tokens

Define as CSS custom properties on `:root`, dark by default, light under `[data-theme="light"]`, and honor `prefers-color-scheme` when no choice is stored. The docs site stores the choice with `store({ persist: 'local' })`.

### 3.1 Colour

**Dark (default)**

| Token | Hex | Role |
|---|---|---|
| `--night` | `#0F1B2D` | page base — a deep petrol navy with visible hue; never a tinted near-black |
| `--stratum-1` | `#15243A` | first surface (sidebars, code blocks) |
| `--stratum-2` | `#1C2F4A` | raised surface (menus, dialogs, active panels) |
| `--line` | `#2A4066` | borders — used only where they encode containment |
| `--text` | `#E6EDF7` | body text |
| `--text-2` | `#9FB0C8` | secondary text, captions |

**Semantic accents — the reactive palette.** Each hue is bound to one concept everywhere: in code highlighting, the hero graph, devtools, diagrams, component states. They are never swapped for decoration.

| Token | Hex (dark) | Hex (light) | Means |
|---|---|---|---|
| `--state` | `#3FD3FF` | `#0083B0` | `state`, signals, the thing that changes; also the focus ring |
| `--derived` | `#B49CFF` | `#6B4EE6` | `derived`, computed values |
| `--load` | `#FFB84D` | `#B86A00` | `load`, data in flight, pending |
| `--effect` | `#5CE6A8` | `#148A5C` | effects and DOM nodes being written; also success |
| `--error` | `#FF7A7A` | `#C8373F` | errors, boundaries, failed loads |

**Light**

| Token | Hex |
|---|---|
| `--night` | `#F6F8FB` |
| `--stratum-1` | `#FFFFFF` |
| `--stratum-2` | `#EEF2F8` |
| `--line` | `#D5DEEA` |
| `--text` | `#13202F` |
| `--text-2` | `#4F6076` |

Rules: text contrast ≥ 4.5:1 in both modes (check every accent on every surface it is used on; the light accents above are pre-darkened for this). Colour never carries meaning alone — a legend, a label or an icon accompanies it. Gradients are allowed in exactly one place: the travelling light on a graph edge. No gradient washes on backgrounds or cards.

### 3.2 Type

- **Text and display: Bricolage Grotesque** (variable; axes `opsz`, `wdth`, `wght`). One family for everything except code. Display sizes use the optical-size axis and may use the width axis as the active element of a headline (a wide-set line, a condensed numeral) — the treatment is the whole line, never one word in another colour or weight.
- **Code: Commit Mono** (self-hosted woff2 via the asset pipeline), fallback JetBrains Mono. Used for code and for values that are literally code (a file name, a flag). Not for small UI labels, captions or metadata.
- **Azerbaijani coverage is a hard requirement.** Before adopting either face, render `ə Ə ğ Ğ ı I i İ ö Ö ş Ş ç Ç ü Ü` at display and body sizes and check the glyphs are drawn by the face, not a fallback. If Bricolage lacks the schwa, substitute a face that has it (candidates to test in order: Instrument Sans, Hanken Grotesk, IBM Plex Sans) and record the choice in `DECISIONS.md`.
- **Scale** (body 17 px, ratio 1.2): 12 / 14 / 17 / 20 / 24 / 29 / 35 / 42 / 50 px; display headlines may go to 72–96 px on wide viewports. Body line-height 1.55; headings 1.1–1.2. Measure ≤ 72 characters for prose; code blocks may be wider.
- Sentence case everywhere, including buttons, table headers and navigation. No all-caps labels, no tracked-out small text.

### 3.3 Shape, space, motion

- **Radius by hierarchy:** controls 4 px, panels and code blocks 8 px, sheets and dialogs 14 px. Never one radius for everything.
- **Depth by strata, not shadow.** Surfaces step `--night` → `--stratum-1` → `--stratum-2`. The single exception: floating layers (menus, popovers, dialogs) get one soft shadow `0 12px 32px rgba(5, 12, 24, .45)` (dark) / `rgba(19, 32, 47, .14)` (light).
- **Spacing scale:** 4 / 8 / 12 / 16 / 24 / 32 / 48 / 64 / 96 px. Side gutter 16 px on phones, 32 px from 768 px.
- **Motion:** one orchestrated moment per page at most (the hero graph draws itself once). Everything else moves only in answer to the visitor: a hover highlights bindings, an expand shows what expanded, a successful action confirms in place. Durations 120–240 ms, easing `cubic-bezier(.2,.8,.2,1)`. Under `prefers-reduced-motion` the graph renders complete and still, and highlights switch without transition. No per-section fade-and-slide entrances, no hover lift on cards.

---

## 4. Signature elements

These are the memorable things. Each page uses at most one of them as its centrepiece; the rest of the page is quiet.

### 4.1 The hero: a real update, shown

Not a headline with a stat row. The first thing on the home page is a small real Qat app (a cart: a quantity input, a price, a total, three line items) rendered live on one side, and its reactive graph drawn as SVG on the other — nodes for `qty` (state), `total` (derived), and the DOM text nodes that read them (effect). On page load the graph draws itself once: edges draw in, one pulse travels `qty → total → two text nodes`, the two nodes flash in `--effect`. Then it waits. When the visitor types a quantity, the pulse travels again and a sentence under the demo updates with real numbers from the runtime: *Changed 1 value. Updated 2 nodes. Re-rendered nothing.* The bundle size shown next to it is read from the page's own `performance` entries, not typed in.

The headline sits above or beside this, set in one weight and one colour, large enough to be the second thing seen: **React, finished.** followed by one plain sentence. No accent word. Two actions: *Try it in the playground* and *Create an app* (shows `npm create qat`). Nothing else above the fold.

### 4.2 Live code blocks

Every code example in the docs is three panes that can be shown one at a time on narrow screens: the `.qx` source, the compiled output, and the rendered result. Hovering a reactive identifier in the source highlights its reads in the output and the DOM nodes it drives in the result, using that identifier's semantic colour (`qty` in `--state`, `total` in `--derived`). This is the same highlight the devtools use. Every example compiles in CI (existing rule), so the panes are always real. A code block that is not reactive (config, shell commands) is a single quiet pane.

### 4.3 The stratum indicator

Docs navigation is organised by Qat's layers, named for the reader: *Write* (syntax, components, styles), *State and data*, *Routing*, *Build and deploy*, *Federation*, *Migrate from React or Angular*, *Reference*. A thin vertical stack of seven segments at the left edge of the sidebar shows which layer the current page belongs to; the active segment is `--state`. It encodes where you are in the architecture, which is why it exists; it is not a progress bar.

### 4.4 Real counters

Wherever the site states a number — bundle size, dev start, HMR time, benchmark ratio, migrate percentage — the number is either measured on the visitor's machine right then (and labelled as such) or linked to the published measurement it comes from. Stat tiles with typed-in numbers are not used.

---

## 5. Rules — what is never on a Qat page

- Tracked-out all-caps eyebrow labels above headings; "WORD — fragment" labels; metadata joined with middle dots; an arrow appended to link or button text.
- One word of a headline in another colour, weight or style.
- Identical rounded cards with the same grey shadow; gradient washes; glow blur; grid or scanline backgrounds.
- Tinted near-black backgrounds; a cream base with a serif display and a clay accent.
- Monospace for small labels, captions or metadata.
- Numbered markers on content that is not a sequence. (Migration steps and a release timeline *are* sequences; use numbers there.)
- Autoplaying motion beyond the single hero moment; decorative particles.
- Placeholder copy of any kind in a shipped page.

---

## 6. Docs site — pages and layout

Built with Qat (`examples/docs`), content from `docs/*.md`, AZ and EN, prerendered, Lighthouse ≥ 95 on throttled mobile (Phase 6b definition of done). Alignment: left-aligned throughout; the home hero may centre the demo pair on wide viewports.

**Home**
```
┌──────────────────────────────────────────────────────────┐
│ Qat        Write  State  Routing  Build  Federation  … ⌕ │
├──────────────────────────────────────────────────────────┤
│  React, finished.                                        │
│  The JSX you know. No hooks, no re-renders, 4 kB.        │
│  [Try it in the playground]  [Create an app]             │
│                                                          │
│  ┌───────────────┐      ┌──────────────────────────┐     │
│  │ live cart app │ ───▶ │ reactive graph (SVG)     │     │
│  │ qty [ 2 ]     │      │  qty ● ──▶ total ● ──▶ □ │     │
│  │ total 48 ₼    │      │                      ──▶ □ │     │
│  └───────────────┘      └──────────────────────────┘     │
│  Changed 1 value. Updated 2 nodes. Re-rendered nothing.  │
│  This page: 9.1 kB of JavaScript, measured now.          │
├──────────────────────────────────────────────────────────┤
│  Three short sections, each one live example, no cards:  │
│  Write less (one .qx block) · Ship less (network panel)  │
│  · Move a page, not an app (migrate demo)                │
└──────────────────────────────────────────────────────────┘
```
Below the fold: three sections, each built around one live code block, with a sentence of copy and a link to the relevant doc. Then a quiet footer.

**Docs page**
```
┌──────────┬───────────────────────────────┬────────────┐
│ ▮ Write  │ Title                          │ On this    │
│ ▯ State  │ One-sentence summary           │ page       │
│ ▯ Routing│                                │ …          │
│ ▯ Build  │ Prose ≤ 72ch                   │            │
│ ▯ Feder. │ ┌ live code block ───────────┐ │            │
│ ▯ Migrate│ │ source │ output │ result   │ │            │
│ ▯ Ref    │ └────────────────────────────┘ │            │
│          │ Prose                          │            │
└──────────┴───────────────────────────────┴────────────┘
```
Sidebar on `--stratum-1` with the stratum indicator; content on `--night`; the right column collapses first on narrow screens, then the sidebar becomes a sheet.

**Playground** — editor left (Commit Mono, semantic highlighting with the reactive palette), output tabs right (compiled, rendered, diagnostics), a size readout that updates on every compile. Runs in a Web Worker; typing never blocks.

**Migrate playground** — paste React on the left; `.tsx` and `.qx` results and the dependency audit on the right, the audit as a plain table with four verdicts in words, no coloured badges.

**Benchmark** — the official table, framework names as plain text, Qat's row not highlighted; a link to the method; the visitor's own device can run a reduced version in-page.

**Leaderboard (Agent Benchmark)** — a table; the page explains what was measured before showing numbers.

**Design** (`/design`) — the living version of this document: tokens rendered, type scale, every `qat/ui` component in both themes, the reactive palette with its meanings. This page is how the identity stays consistent after launch.

---

## 7. `qat/ui` — the default theme (Phase 9)

Headless components ship with one default theme built on §3. Rules for the theme:

- Controls: 4 px radius, 40 px minimum touch height, `--line` border at rest, `--state` 2 px focus ring with 2 px offset, visible on keyboard focus only.
- Validation: error text in `--error` with an icon and the message, never colour alone; the field border changes with it.
- Pending: `--load` used for progress, skeletons (the compiler's automatic skeletons, `[data-qat-skeleton]`) in `--stratum-2` with a slow shimmer that respects reduced motion.
- Menus, popovers, dialogs: `--stratum-2`, the single floating shadow, 14 px radius for dialogs, 8 px for menus.
- Tables: no zebra stripes; row separation by `--line` at 1 px; sortable headers in sentence case.
- Toasts: bottom-left on desktop, full-width bottom on mobile, success in `--effect`, error in `--error`, no icons that are only decorative.
- Every component in both themes on `/design`, passing axe.

---

## 8. Writing

Words on a Qat page exist to help someone understand and act. Plain verbs, sentence case, the reader's vocabulary (a developer manages routes, not route-table entries). Buttons say what happens: *Create an app*, *Copy*, *Run*, *Publish*; the same word through the whole flow. Errors say what went wrong and what to do: *The import map could not load from pay.example — check the remote URL in .env.development.* Empty states invite: *No remotes yet. Add one with `federate()`.* Nothing apologises, nothing sells. Azerbaijani copy follows the same rules in Azerbaijani orthography (sentence case, ə and ı intact).

---

## 9. Process and definition of done

Work in two passes before code: write the token system and a one-paragraph layout plan for the page into `examples/docs/DESIGN.md`; then review it against §5 and against what a generic framework site would look like, and change anything that reads as a default. Build. Take screenshots at 375, 768 and 1440 px in both themes and review them — remove one thing from each page before calling it done.

Done means: both themes pass contrast checks on every text/surface pair in use; keyboard navigation reaches everything with a visible `--state` focus ring; `prefers-reduced-motion` tested; Azerbaijani glyphs verified in the chosen faces; the hero demo, live code blocks and counters are real Qat code with real measurements; no item from §5 present; Lighthouse ≥ 95 on throttled mobile for every page; `/design` renders the full token set and every `qat/ui` component.

---

## Placement

| Phase | Uses |
|---|---|
| 6b | docs site, playgrounds, benchmark and leaderboard pages, `/design` with tokens and type |
| 8 | devtools panel — same tokens, the reactive palette for the signal graph and timeline |
| 9 | `qat/ui` default theme, `/design` component gallery |
| Launch assets | video and "Why Qat" page follow the same palette and type |
