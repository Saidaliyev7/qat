## docs/styling.md

Non-OK: 4

| claim | where in code | verdict | note |
|---|---|---|---|
| Scoped `<style>`: an attribute on the file's elements and the rules' last selectors (:5-7) | compiled scratch-D/ex/styling-1-badge.qx: `<span class="badge" q-1l8sxl>`, `.badge[q-1l8sxl] {…}` | OK | |
| Variants: a string `class:size={v}` → `size-<v>`, replacing the previous; `true` → bare class (:28-29) | qat/src/bind.ts:47-53 | OK | |
| All style forms go through the CSSOM, never a `style` attribute (:30-32) | compiled style.qx: `el.style.cssText = '…'`, `style(el,'color',…)`, `style.setProperty(…)` | OK | |
| `QX-CSS-UNUSED` for a rule no element matches (:46) | compiled style.qx → "`.gone` matches no element of this file" | OK | `QX-UI-FOCUS-REMOVED` exists (compiler/src/diagnostics.ts). |
| `style={{ color, marginTop: 4 }}` "work[s] too" (:30) | compiler/src/jsx.ts:818 emits `setProperty(kebab(k), '4')`; no `px` is added anywhere (qat/src/bind.ts:60-61) | BROKEN-EXAMPLE | Repro: `<p style={{ color: c, marginTop: 4 }}>` compiles to `_p$2.style.setProperty('margin-top', '4')`. Browsers reject a unitless length, so the margin is silently not applied. React users expect `4px`. |
| `QX-CLASS-UNKNOWN` / `QX-TOKEN-UNKNOWN`: `qat check` checks classes and tokens against the file, globals and Tailwind (:36-47) | compiler/src/styles.ts:187-188, :230-231 (`if (project)`) | MISSING-LIMIT | Both checks are silent in a project with no global stylesheet. Repro: scratch-D/cls with only a `.qx` `<style>` → `class="bdage"` and `var(--nope)` not reported. After adding a `<link rel=stylesheet>` to index.html, both are reported. |
| `QX-VARIANT-UNSTYLED` when the value's type is a string union: "(`state<'s' \| 'l'>`, a typed prop)" (:48) | styles.ts:203-210, `typeOfExpr` :262 | WRONG | Works for `state<'s' \| 'l'>` once it is written (warning "Add .size-l"). It does not fire for a typed prop: `({ tone }: { tone: Tone })` with `type Tone = 'info' \| 'warn'` and only `.tone-info` styled → `0 errors, 0 warnings`. The same holds for `props.tone`. |
| "`true` sets the bare `size`" (:29) | bind.ts:49 (`v ? (typeof v == 'string' ? name+'-'+v : name) : ''`) | MISSING-LIMIT | Any truthy non-string sets the bare class: `class:size={2}` sets `size`, not `size-2`. |
