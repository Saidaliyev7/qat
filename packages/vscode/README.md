# Qat for VS Code

`.qx` support on the TypeScript language service, through `qatjs lsp` (`@qatjs/language`):

- **Diagnostics:** TypeScript errors on your `.qx` source, plus the compiler's own errors and lints. Their fix-its appear as quick fixes.
- **Completion and hover:** for state variables, props, macros, components and DOM attributes.
- **Navigation:** go to definition, references and rename, across `.qx`, `.ts` and `.tsx`.
- **Grammar:** TSX plus:
  - the blocks `{if}`/`{for}`/`{switch}`/`{try}`, in JSX children and as a component root. Their heads are TypeScript.
  - the macros
  - `on:`, `bind:`, `class:`, `style:` and `transition:` directives, with `|modifiers`
  - `<style>` as CSS, or as SCSS with `lang="scss"`

  A block tag must be on one line.

In `.ts` and `.tsx` files, imports of `.qx` components are typed. VS Code's own TypeScript loads `@qatjs/typescript-plugin` (through `typescriptServerPlugins`) to do this.

## Requirements

A Qat project: `npm create qatjs my-app`, then `npm install` in it. The extension works on the
project's own packages; open the project's folder, not a single file.

## Links

- [Documentation](https://saidaliyev7.github.io/docs)
- [Source and issues](https://github.com/Saidaliyev7/qat)

MIT licensed.
