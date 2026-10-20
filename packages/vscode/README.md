# Qat for VS Code

`.qx` support on the TypeScript language service, through `qat lsp` (`@qat/language`):

- **Diagnostics:** TypeScript errors on your `.qx` source, plus the compiler's own errors and lints. Their fix-its appear as quick fixes.
- **Completion and hover:** for state variables, props, macros, components and DOM attributes.
- **Navigation:** go to definition, references and rename, across `.qx`, `.ts` and `.tsx`.
- **Grammar:** TSX plus:
  - the blocks `{if}`/`{for}`/`{switch}`/`{try}`, in JSX children and as a component root. Their heads are TypeScript.
  - the macros
  - `on:`, `bind:`, `class:`, `style:` and `transition:` directives, with `|modifiers`
  - `<style>` as CSS, or as SCSS with `lang="scss"`

  A block tag must be on one line.

In `.ts` and `.tsx` files, imports of `.qx` components are typed. VS Code's own TypeScript loads `@qat/typescript-plugin` (through `typescriptServerPlugins`) to do this.

## Try it from the repository

```sh
pnpm build
code --extensionDevelopmentPath="$PWD/packages/vscode" path/to/a/qat/project
```

The project needs `qat` installed, so that its `jsxImportSource` resolves.

## End-to-end check

```sh
pnpm --filter qat-vscode e2e [path/to/VS Code executable]
```

This starts an isolated VS Code instance with its own user-data and extensions folders, so your installed VS Code is not touched. It opens a sample workspace and prints what the editor features returned: diagnostics, completion, hover, definitions into `.qx` (from `.qx` and from `.tsx`) and code actions.
