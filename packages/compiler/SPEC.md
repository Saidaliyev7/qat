# The `.qx` language — specification

Normative for `@qatjs/compiler`. Sources: the project's specification (§4), its corrections (B1/B4/B5/B6/B9 and
A1–A7/A9), and the owner's decisions D1–D10 in `DECISIONS.md`. Decisions made here are recorded there as D11+.

## 1. Files

| Extension | Content |
|---|---|
| `.qx` | TypeScript/JavaScript module with JSX, the block grammar (§5), macros (§3) and at most one top-level `<style>` (§7) |
| `.qx.ts` / `.qx.js` | module with macros (module-scope reactive state), no JSX |
| `.ts` / `.js` | plain modules: no macros; use the runtime API (`signal`, …) |

A `.qx` file is TSX in which the extensions below are recognized. TypeScript syntax is erased;
`enum`, `namespace` and constructor parameter properties are not supported in `.qx`
(`QX-TS-UNSUPPORTED`; move them to a `.ts` module). Output is standard ESM calling only the public
runtime API, readable, with a line-accurate source map.

## 2. Components

A **component** is a function declaration, or a `const`/`let` bound arrow/function expression, whose
name starts with an uppercase letter and whose body returns JSX (or `null`). Exported or not.

- Setup runs once. The single parameter is the props object. A destructured parameter stays
  reactive: `function Card({ title, size = 'm', ...rest })` reads `title` as `props.title`, `size`
  as `(props.size !== undefined ? props.size : 'm')`, and `rest` as `splitProps(props, ['title',
  'size'])[1]` (`@qatjs/core/props`). Nested patterns read through: `{ user: { name } }` → `props.user.name`.
- Assigning to a prop (or a destructured prop) is `QX-PROP-ASSIGN`.
- `async` components and `await` in a component body are `QX-ASYNC-SETUP`.
- The compiler sets `Comp.props = [...]` (top-level destructured names) so `define()` knows them.

## 3. Macros

Macros are compiler globals in `.qx`/`.qx.ts` files. Their names are **reserved** (B5): they cannot
be imported, declared, or shadowed at any scope (`QX-RESERVED`, fix-it: rename / `import { x as y }`):

`state derived load effect watch mount unmount idle visible resize lazy emits emit expose provide
inject raw shallow ref untrack batch defer transition`

`visible resize lazy defer` and `transition(fn)` (the function form) are reserved for later phases
and are `QX-NOT-AVAILABLE` for now. `transition:` as a directive is available (§4).

Declaration macros must initialize a `let` (or `const`) with a single identifier binding:

| Source | Output | Notes |
|---|---|---|
| `let x = state(v)` | `const x = signal(v)` when `v` is a primitive literal (number, string, boolean, bigint, template literal without expressions, `-1`): a plain signal. `state()`, `state(null)`, `state(undefined)`: `const x = signal(v)` that is *deep-capable* — writes go through `deep()` (`@qatjs/core/deep`). Any other `v`: `const x = signal(deep(v))` | Map/Set: when `v`, or any value written to `x`, is `new Map(…)`/`new Set(…)`, `@qatjs/core/deep/collections` is imported too (D9) |
| reads of `x` | `x()` | |
| `x = v` | `x.set(v)` — deep and deep-capable states: `x.set(deep(v))` | |
| `x += v`, `x -= v`, … | `x.set(x() + v)` | all compound operators |
| `x++`, `++x`, `x--`, `--x` (statement, or the body of an `on:` handler) | `x.set(x() + 1)` | in expression position: `(x.set(x() + 1), x())` for prefix, `(x.set(x() + 1), x() - 1)` for postfix |
| `let x = shallow(v)` | `const x = signal(v)` | never deep (D4) |
| `let y = derived(expr)` | `const y = computed(() => expr)` | `derived(() => …)` is `QX-ARROW-SOURCE` (fix-it: the expression); assigning to `y` is `QX-DERIVED-ASSIGN`; side effects in `expr` are `QX-DERIVED-IMPURE` (assignment, `++`/`--`, `delete`, or a call to `fetch`, `console.*`, `alert`, `setTimeout`, `setInterval`, `localStorage.*`, `sessionStorage.*`, `document.*`/`window.*` methods, or a state's `.set`) |
| `let r = load(fn, opts?)` | `const r = createLoad(fn, opts)` (`@qatjs/load`) | `r.loading`, `r.data`, `r.error` → `r.loading()` … ; `r.reload()`, `r.mutate(fn)` unchanged. `fn` and `opts.key` are reactive regions; a `key` written as an expression other than a literal or a function becomes a getter: `{ key: ['user', id] }` → `{ key: () => ['user', props.id] }` (D161) |
| `effect(fn)` | `effect(fn)` | |
| `watch(src, fn)` | `watch(() => src, fn)` | `src` is an expression; `watch(() => x, fn)` is `QX-ARROW-SOURCE` (fix-it: `x`) |
| `mount(fn)` | `onMount(fn)` | a returned function is the cleanup |
| `unmount(fn)` | `onCleanup(fn)` | |
| `idle(fn)` | `onMount(() => requestIdleCallback(fn))` | |
| `provide(T, v)` / `inject(T, fallback?)` | same names from `@qatjs/core` | |
| `untrack(fn)`, `batch(fn)` | same names from `@qatjs/core` | |
| `raw(x)` | `raw(x())` (`@qatjs/core/deep`) | |
| `ref(x)` | `x` (the signal itself) | `x` must be a `state`/`derived`, else `QX-REF-TARGET` |
| `let emit = emits<Events>()` | `const emit = (type, args, options) => props['on:' + type]?.apply(options, args)` | §6.2 |
| `emit('name', a, b)` | `emit('name', [a, b])`; with options: `emit('name', [a], { bubbles: true })` | |
| `expose(obj)` | `props.ref?.(obj)` | §6.4 |

**Placement.** `state`/`shallow`/`derived`/`load`/`emits` are valid at module top level and directly
in a component body (not in nested functions, loops or blocks: `QX-MACRO-PLACEMENT`).
`effect`/`watch`/`mount`/`unmount`/`idle`/`provide` are valid in a component body; `effect`/`watch`
also at module top level. `emits`/`expose` only in a component body.

**Reading reactive values (B1).** Identifiers declared by a macro in this file compile to calls.
Any *other* identifier read inside a reactive position — a JSX expression (including handler
bodies inside it), a `derived` expression, an `effect`/`watch` callback or `watch` source — compiles
to `u(x)` (one property check at run time), unless the compiler can see it is not reactive: it is a
function or class declaration, an import of a known non-reactive module (`qat` itself), a binding
whose initializer is a literal, arrow or function, a loop variable of a `{for}` (handled by §5), the
callee of a call, or a binding declared inside the same reactive expression (callback parameters,
destructuring, locals, loop bindings — plain values).

**A function beside the JSX (D329).** A function written in a component's body — a handler given a
name, a helper — reads and writes as one written inside the JSX does, for what may be a signal or a
store there: a name imported, or a constant a call gave (`const { cart } = useStores()`,
`const q = query('q', '')`). `cart.open` is the value and `cart.open = true` writes it; `q` is its
value, `q.set(v)` and `ref(q)` the signal. A plain `let` there is a variable, read as it is. Code
that setup evaluates directly (not inside a function) reads an import as written: `session.user()`.

**The closure rule.** A reactive identifier inside a closure is read when the closure runs. Passed
as a call argument it passes its value; `ref(x)` passes the signal. Lint `QX-REACTIVE-ARG`
(warning, B9): in code that setup evaluates directly (not inside a closure, not in a reactive
position — those re-read anyway), a `state`/`derived`/`load` identifier passed directly as an
argument to a call other than a macro or a known DOM API (`console.*`, `JSON.*`, `Math.*`, `String`, `Number`, `Boolean`,
`Array.*`, `Object.*`, `structuredClone`, `encodeURIComponent`, `parseInt`, `parseFloat`). Fix-its:
`ref(x)` and `() => x`. Suppress with `// qat-ignore reactive-arg` on the line, or
`"qat": { "lint": { "reactive-arg": "off" } }` in `package.json`.

Lint `QX-PROXY-ESCAPE` (warning, B4): a deep `state` passed directly as an argument to a function
imported from a bare specifier that is not `qat`/`@qatjs/*`. Fix-its: `raw(x)`, `shallow(…)`.

## 4. JSX

Elements: lowercase names are HTML (SVG inside `<svg>`), names containing `-` are custom elements,
PascalCase identifiers and member expressions (`<ui.Button>`) are components. `<Portal>` and
`<Dynamic>` are built-in components (§6.5). There is no fragment syntax (`<>` is `QX-FRAGMENT`);
any expression position may hold several adjacent root elements: they compile to an array.

Attributes on elements:

| Source | Output |
|---|---|
| `name="text"`, `name`, `name={'literal'}` | static, in the template |
| `name={expr}` | `attr(el, 'name', () => expr)`; for `value checked selected muted indeterminate textContent innerHTML innerText` (and any name on a custom element that is not `class`/`style`/`aria-*`/`data-*`): `prop(el, name, () => expr)` |
| `class={expr}` | `prop(el, 'className', () => expr)` (`attr` on SVG) |
| `class:name={expr}` | `toggleClass(el, 'name', () => expr)` |
| `style="…"` | static |
| `style={{ k: v, … }}` (object literal) | one `style(el, 'kebab-k', () => v)` per key |
| `style={expr}` | `attr(el, 'style', () => cssText(expr))` (inline helper) |
| `style:prop={v}` | `style(el, 'prop', () => v)` |
| `on:event={fn}` | `on(el, 'event', fn)`; modifiers `\|prevent \|stop \|self \|once` compile into a wrapper, `\|capture \|passive` into options (D-4) |
| `bind:value={target}` | `prop(el, 'value', () => target)` + `on(el, 'input', (e) => target = e.target.value)`; `type="number"`/`"range"` use `valueAsNumber`; `<select>` uses `change` |
| `bind:checked={target}` | `prop(el, 'checked', …)` + `change` |
| `bind:group={target}` | radio: `checked = target === el.value`, sets `target = el.value`; checkbox: membership in the array `target` |
| `bind:files={target}` | `change` sets `target = el.files` |
| `ref={x}` | `x = el` (identifier); `(expr)(el)` otherwise |
| `transition:name` / `transition:name={params}` | `transition(el, name, params)` (`@qatjs/core/transition`); `name` is `fade`, `slide` or an identifier in scope |
| `{...expr}` on an element | `spread(el, () => expr, [the attributes written after it])` from `@qatjs/core/spread` (D344): each key the binding it would be written out |
| `key={…}` | only on the direct child of `{for}`; elsewhere `QX-KEY-OUTSIDE-FOR` (warning) |
| `className`, `htmlFor`, `onClick` (any `on[A-Z]…`) | `QX-REACT-ATTR` with fix-its `class`, `for`, `on:click` |

Children: JSX text follows the JSX whitespace rules. `{expr}` is reactive content: text updates in
place; nodes/arrays replace. Literals are static. An element whose only child is one `{expr}` binds
it as the element's whole content. `{/* comment */}` is ignored.

## 5. Blocks

Inside JSX children, or as (part of) a component's result — `return ({if (user)}<Profile />{else}<Login />{/if})`,
`return (<h1 /> {for (const x of xs)}<li>{x}</li>{/for})`; the block's output is then the result
(what an early return does in React, reactively):

```
{if (cond)} … {else if (cond)} … {else} … {/if}
{for (const item of iterable)} … {/for}
{for (const [i, item] of entries(iterable))} … {/for}
{switch (expr)} {case A} … {case B} … {default} … {/switch}
{try} … {catch (err)} … {/try}          also {catch (err, retry)}, or {catch} without bindings
```

| Block | Output |
|---|---|
| `if` chain | `branch(() => (c1 ? 0 : c2 ? 1 : … : -1), [() => A, () => B, …])` |
| `switch` | `branch(() => { switch (e) { case A: return 0; … default: return n } return -1 }, […])` |
| `for` | `list(() => iterable, (item, i?) => …, key?)` — `key` comes from `key={expr}` on the block's single direct child element/component: `(item) => expr`. With a key, `item` is an accessor and its reads compile to `item()`; without, items are keyed by identity and `item` is the value. `entries()` declares `i`, a reactive index (`i()`). Destructuring the item is allowed. |
| `try` | `tryCatch(() => …, (err, retry) => …)` (`@qatjs/core/boundary`); `err` reads compile to `err()` |

Errors: `QX-BLOCK-UNCLOSED` (reported at the opening tag), `QX-BLOCK-MISMATCH` (`{/for}` closing an
`{if}`: both locations), `QX-BLOCK-STRAY` (`{else}`/`{case}`/`{catch}` outside its block, `{else}`
after `{else}`), `QX-BLOCK-SYNTAX` (malformed head), `QX-BLOCK-ATTR` (a block in attribute position).

## 6. Component protocol

1. **Props.** `<C a={x} b="s" />` → `component(C, { get a() { return x }, b: 's' })`: expressions are
   getters (lazy, reactive), literals are plain values. `<C {...rest} a={1} />` →
   `component(C, mergeProps(rest, { a: 1 }))` (`@qatjs/core/props`); later sources win.
2. **Events (A2).** `on:name={fn}` on a component → prop `'on:name': fn`. The child declares
   `let emit = emits<{ name: Payload; other: [a: A, b: B] }>()`. A tuple type declares positional
   arguments. Emitting an event that is not declared (when the type is a literal) is
   `QX-EMIT-UNDECLARED`. `on:` on a component whose file declares no `emits` is reported by
   `check` (cross-file) as `QX-EVENT-UNDECLARED`, pointing at the child file.
3. **`bind:prop={x}` on a component (A3)** → `prop={x}` plus `'on:update:prop': (v) => x = v`. The
   child must declare `'update:prop'` in `emits` (`check`: `QX-BIND-UNDECLARED`).
4. **`ref` on a component (A7)** → prop `ref: (v) => x = v`. The child calls `expose({...})`, which
   compiles to `props.ref?.(obj)`. `ref` on a component whose file has no `expose` is `check`'s
   `QX-REF-NO-EXPOSE`.
5. **Children (A1).** Element children of a component compile to `children: () => content`. In the
   child, `{children}` / `{props.children}` inserts them. Children are inserted exactly once; in dev
   builds a second evaluation throws (`children can be inserted once; use a render prop`). A direct
   child with `slot="name"` goes to `slots: { name: () => content }` instead (the attribute is
   removed). A single arrow-function child is a render prop: `children: (row) => content`.
6. **Built-ins.** `<Portal to={target}>` (`@qatjs/core/portal`, default `document.body`) renders its
   children into the target while keeping the owner tree. `<Dynamic component={X} … />` /
   `<Dynamic tag="h2">` (`@qatjs/core/dynamic`) renders a component or tag that may change.

## 7. `<style>` (B6)

At most one top-level `<style>` (`QX-STYLE-DUPLICATE`). The component file gets a hash `h` (FNV-1a
of the file path, base36, 6 chars) and the attribute `q-h`:

- Every element emitted by the file's templates carries `q-h` (child component roots do not).
- Each complex selector gets `[q-h]` on its **last compound selector**, before any pseudo-element
  (`.a .b::before` → `.a .b[q-h]::before`) — Vue's strategy.
- `:global(sel)` → `sel` unscoped (only that part; a last compound outside it is still scoped);
  `:deep(sel)` → the attribute goes on the compound before it (`.a :deep(.b)` → `.a[q-h] .b`).
- CSS nesting: a nested selector without `&` is a descendant, so its last compound is scoped;
  a last compound containing `&` refers to the scoped parent and is unchanged; nested at-rules
  recurse.
- `@keyframes n` → `@keyframes n-h`, and `animation`/`animation-name` values that name `n` are renamed.
- `@media`, `@supports`, `@container`, `@layer` recurse; `@font-face`, `@import` pass through.
- `<style scope="native">` wraps the CSS in `@scope ([q-h]) { … }` without rewriting selectors.

The CSS is registered once per module with `css(id, text)` (`@qatjs/core/style`), which adds a constructed
stylesheet to `document.adoptedStyleSheets`; `qatjs compress` extracts it to a `.css` file.

## 8. Errors (A9)

`{try}` catches errors thrown while creating its content and errors thrown by `effect`, `watch`,
`mount` and `derived` inside it. It does not catch event-handler errors or `load` errors (`load`
errors are values). `retry()` re-creates the content. Uncaught errors go to the handler set with
`onError(fn)` (or `render(fn, root, { onError })`), else `console.error`.

## 9. Auto-imports (D2)

The compiler adds one import per entry point used: `qat` (core), `@qatjs/core/deep` (deep `state`, `raw`),
`@qatjs/core/deep/collections` (side-effect import), `@qatjs/core/boundary` (`{try}`), `@qatjs/core/transition`
(`transition:`), `@qatjs/core/element` (`define()`, a compiler global in `.qx`), `@qatjs/core/props` (spread,
`...rest` props), `@qatjs/core/portal`, `@qatjs/core/dynamic`, `@qatjs/core/style` (`<style>`), `@qatjs/load` (`load`).
Users never import these in `.qx` (`QX-ENTRY-IMPORT`); core API such as `selector` is imported from
`@qatjs/core` as usual. Generated local names are `_name$N`; runtime names the file shadows are aliased; a
runtime name the file already imports from the same entry is reused; unused imports are dropped.

## 10. Diagnostics

Every diagnostic is `{ file, line, col, endLine, endCol, code, severity, message, fix? }` with
1-based line and column; `fix` is `{ message, edits: [{ line, col, endLine, endCol, text }] }`.
`qatjs check --json` prints them under `diagnostics` in `{ $schema, version, diagnostics }` (check
v1, D176); `--json=0` prints the bare array of v0 until 0.10.0. The full list of codes is exported as
`DIAGNOSTICS` from `@qatjs/compiler`.

Lints (warnings) can be turned `off`, kept as `warn` or raised to `error` per project in
`package.json#qat.lint`, by the code without `QX-` in lower case (`"reactive-arg": "off"`,
`"a11y-name": "off"`). A `qat-ignore` comment on the line or the line above suppresses codes there:
`// qat-ignore reactive-arg`, `{/* qat-ignore QX-A11Y-NAME */}` (the code or the lint name; several
may follow). Accessibility (`QX-A11Y-ALT` error; `QX-A11Y-NAME`, `-CLICK`, `-LABEL`, `-TABINDEX`
warnings, each with a fix-it): docs/components.md.
