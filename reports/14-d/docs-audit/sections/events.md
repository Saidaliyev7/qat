## docs/events.md

Non-OK: 0

| claim | where in code | verdict | note |
|---|---|---|---|
| "Every helper together costs 397 B over the core" (:6-7) | scripts/size/over-core.mjs → "qat/events (every helper used): 397 B over the core (limit 400 B)" | OK | |
| Modifiers compile inline: `\|prevent`, `\|key:Ctrl+K` (exact modifiers), `\|debounce:300`, `\|throttle:100\|passive` (:11-31) | compiled scratch-D/ex/events-b1.qx | OK | `\|key:Ctrl+K` compiles to `e.key.toLowerCase()=="k" && e.ctrlKey && !e.shiftKey && !e.altKey && !e.metaKey`. `\|key:Space` compiles to `e.key == " "`. |
| Throttle: "the first at once, the last one kept" (:28) | qat/src/on.ts:44-55 (`debounce(f, ms, 1)`) | OK | |
| `\|debounce` alone is an error with the fix-it `\|debounce:300`; debounce+throttle is an error; `\|prevent` on an event-signal is an error; a bad key is an error (:33-37, :124-125) | QX-MODIFIER-PARAM (fix: "write \|debounce:300"), QX-MODIFIER-CONFLICT, QX-EVENT-SIGNAL, QX-MODIFIER-VALUE | OK | Repro scratch-D/ex/ev-errors.qx. |
| QX-EVENT-UNDEBOUNCED / QX-EVENT-UNTHROTTLED with fix-its (:45-48) | same repro: fixes "add \|debounce:300", "add \|throttle:100" | OK | |
| `(e, el, value)`: `valueAsNumber` for a number input, the element bound by the compiler (:68-74) | events-b2.qx output `(e, _input$1, _input$1.valueAsNumber)` | OK | |
| Gestures: long 500 ms, swipe > 30 px along the axis, doubletap 300 ms, drag `{dx,dy,phase,event}` with capture (:95-102) | on.ts:62-88; events-b3.qx output | OK | |
| Events as signals: `on:scroll\|throttle:100(window, map)`, third arg, `undefined` before the first (:110-125) | events-b4.qx output (`_on$` → `listen`), on.ts:96-100 | OK | |
| `watch(x, fn, { debounce: 300 })` (:38) | compiles to `watch` from `qat/schedule` with the options | OK | |
| React names `onClick`/`onDoubleClick` → `on:click`/`on:dblclick` (:141-142) | compiled ev-react.qx | OK | |
| `.tsx`: `import { state, withModifiers } from 'qat'` is removed; `listen` kept from qat/events (:155-163) | events-b6.tsx output imports only `attr, on, signal, template` and `debounce, listen` | OK | The macro imports do not reach the runtime `qat`, which exports neither. |
| Dev warning for two mounted handlers of one `\|key:` (:105-106) | compiler/src/jsx.ts:988 | OK | Not exercised at run time. |
