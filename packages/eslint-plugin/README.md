# @qatjs/eslint-plugin

`qatjs check` through ESLint (9 and later, flat config). The plugin re-implements no check. Its one
rule, `qat/check`, runs the Qat compiler's own diagnostics and reports each one as an ESLint
message:

- **Position:** the diagnostic's start and end.
- **Text:** the Qat code, then the message, e.g.
  ``QX-REACT-ATTR: `className` is React syntax; in Qat write `class` ``.
- **Severity:** the diagnostic's own. A `warning` diagnostic is an ESLint warning even when the
  rule is set to `error`. The rule's level is the most a message can be: `'qat/check': 'warn'`
  makes every message a warning.
- **Fix:** the compiler's fix-it, applied by `eslint --fix`. When a diagnostic has more than one
  fix-it, every one is also offered as a suggestion (in your editor, through the ESLint extension).

```sh
npm install -D eslint @qatjs/eslint-plugin
```

```js
// eslint.config.js
import qat from '@qatjs/eslint-plugin'

export default [...qat.configs.recommended]
```

```sh
npx eslint .
npx eslint --fix .
```

## What it checks

- **`.qx` files:** everything `qatjs check` reports from the compiler:
  - syntax: blocks, `<style>`
  - macros and their placement
  - JSX: React attributes, `on:` modifiers, `bind:` targets, `key`
  - lints such as `QX-REACTIVE-ARG`
  - the cross-file component rules: `on:` events, `bind:` and `ref` on a component are checked
    against the `emits<…>()` and `expose()` of the `.qx`/`.tsx` files it imports by a relative path

  The configuration's parser gives ESLint an empty module for `.qx`. ESLint never sees `.qx`
  syntax, and other rules have nothing to report there.
- **`.tsx`/`.jsx` files that import `@qatjs/core`** (or `qat/…`, or set `@jsxImportSource @qatjs/core`): the same
  diagnostics as for `.qx`, from the compiler's `.tsx` rules. Other `.tsx` files, such as React
  components, are skipped. These files keep your parser: for `.tsx` that is typescript-eslint's
  (`tseslint.configs.recommended` or `languageOptions.parser`).
- **Lint settings:** `qat.lint` in the nearest `package.json`, as `qatjs check` reads it:

  ```json
  { "qat": { "lint": { "reactive-arg": "off", "key-outside-for": "error" } } }
  ```

## Limits

- **No TypeScript diagnostics.** Only the compiler's own diagnostics are reported. Type errors in
  `.qx` (from the shadow TSX) come from `qatjs check` and from the editor (`qatjs lsp`, the VS Code
  extension). One file's type check builds a TypeScript program: about 190–370 ms per file on
  examples/shop, on every lint of every file. That is too slow for a lint rule.
- **No project stylesheet checks.** `QX-CLASS-UNKNOWN` and `QX-TOKEN-UNKNOWN` need the project's
  global stylesheets and Tailwind, which load asynchronously. ESLint rules are synchronous, so
  `qatjs check` reports these. `QX-CSS-UNUSED`, within one file, is reported.
- **No `eslint-disable` comments in `.qx` files**, because the empty module has no comments. Turn a
  lint off in `package.json#qat.lint`, or turn `qat/check` off for a file in `eslint.config.js`.
- **Severity needs the processor.** `qat.configs.recommended` sets the plugin's processor
  (`qat/qat`) on `.qx`, `.tsx` and `.jsx`. If you configure the rule without it, every message
  takes the rule's level.
