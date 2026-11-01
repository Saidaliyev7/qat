## docs/tsx.md

Non-OK: 1

| claim | where in code | verdict | note |
|---|---|---|---|
| Everything imported from `qat` for this (`state`, `derived`, `mount`, `If`, `For`, `emits`, `expose`, …) is a compile target, and the import is removed (:17-19) | compiled scratch-D/ex/tsx-b1.tsx and tsx-b3.tsx | OK | The output imports only `branch, insert, list, on, onMount, signal, template` from `qat`. `emits` becomes a props call and `expose` becomes `props.ref?.(…)`. |
| `.qx` and `.tsx` compile to the same output (:5-6) | tsx-b1.tsx vs tsx-b2.qx | OK | Identical except `likes.update(fn)` vs `likes.set(likes() + 1)`. |
| `tsconfig` `"jsxImportSource": "qat"` (:19) | qat/package.json exports `./jsx-runtime`, `./jsx-dev-runtime` | OK | |
| `<If>/<For>/<Switch>/<Try>` as a whole result or in an array; elsewhere `QX-CONTROL-ROOT` (:47-50) | compiled tsx-ctrl.tsx: A, B and D pass; C (`const x = <If…>`) → QX-CONTROL-ROOT | OK | |
| `import './card.css' with { scope: 'component' }` (:44) | compiler/src/index.ts:149-152 | OK | |
| `Events<E>`, `Ref<H>`, `shallow` types (:29, :35-36, :103) | qat/types/index.d.ts:14, :28 | OK | |
| "write `n.set(v)` or `n.set((prev) => next)`" (:11-12, :27) | the compiler rewrites `x.set(<function literal>)` to `x.update(…)`; the runtime `set` (qat/src/reactive.ts:297) takes no updater | MISSING-LIMIT | Repro scratch-D/ex/tsx-set.tsx: `n.set(inc)` with `const inc = (v) => v + 1` stays `n.set(inc)` and stores the function. `cb.set(() => console.log(1))` on a `state<() => void>` becomes `cb.update((_v) => deep((() => console.log(1))(_v)))`: it calls the arrow and stores `undefined`. The updater form works only as an inline literal, and a function-valued state cannot be set with one. |
