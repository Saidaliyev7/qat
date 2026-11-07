# @qatjs/prettier-plugin

Prettier for `.qx` files.

```sh
pnpm add -D prettier @qatjs/prettier-plugin
```

```json
// .prettierrc
{ "plugins": ["@qatjs/prettier-plugin"] }
```

`prettier --write .` then formats `.qx` files too (the parser is `qx`, chosen from the extension).

## What it does

- **Code and JSX** go through Prettier's own TypeScript printer with your options (`printWidth`,
  `semi`, `singleQuote`, `jsxSingleQuote`, `useTabs`, `trailingComma`, …), so a `.qx` file looks
  like a `.tsx` file formatted the same way. Other Prettier plugins you load (a class sorter, for
  example) apply to it too.
- **Blocks** are indented like elements: the content one level inside the tags, each tag on its own
  line once the content takes several lines. A short block around text stays inline
  (`item{if (n !== 1)}s{/if}`). Cases sit one level inside `{switch}`, their content one more.
  Heads are formatted by Prettier, on one line: `{if (a&&b)}` → `{if (a && b)}`.

  ```jsx
  {if (user)}
    <Profile user={user} />
  {else if (loading)}
    <Spinner />
  {else}
    <Login />
  {/if}
  ```

- **Several roots** (`return <h1 /> <p />`) and a **block as the result** are written one root per
  line inside the parentheses Prettier puts around multi-line JSX; where the roots need parentheses
  of their own (an attribute, an argument, an array element) they get them: `header={(` … `)}`.
- **Directives and modifiers** — `on:click|prevent|stop`, `bind:value`, `class:active`,
  `style:color`, `transition:fade`, `ref` — are kept exactly as written.
- **`<style>`** (one, at the top level) is formatted with Prettier's CSS printer, unindented, and
  stays where it is (at the end of the file, by convention). `lang="scss"` and `lang="less"` use
  those printers; a language Prettier cannot print (`lang="sass"`, the indented syntax) is left as
  written.

A file the `.qx` parser rejects (an unclosed `{if}`, a stray `{else}`) is reported as a syntax error
with its location, and left unchanged.

## How

The file is turned into TSX that Prettier can format: each block becomes a placeholder element
(`{else}` and `{catch}` self-closing ones, cases child elements), adjacent roots a wrapper element,
`|` in modifiers a `$`, `<style>` a placeholder statement. Placeholders are as wide as the text
they stand for, so lines break where the final text needs it. After Prettier's TypeScript printer,
the placeholders are written back, and the stylesheet comes from Prettier's CSS printer. The
compiler's scanner (`layout()` from `@qatjs/compiler`) finds the syntax to replace, so the plugin
reads `.qx` exactly as the compiler does.

`formatQx(source, options)` is exported for tools that want the transform without Prettier's file
handling.

## Limits

- Block heads always stay on one line, however long.
- Range formatting (`--range-start`/`--range-end`) formats the whole file; `// prettier-ignore`
  inside JSX keeps the TSX placeholders' layout, not the original text around a block.
- Prettier writes meaningful whitespace in JSX as single spaces or `{" "}`, as it does in `.tsx`
  (`{if (a)} yes {/if}` becomes `{if (a)}{" "}` + `yes{" "}` on separate lines).
