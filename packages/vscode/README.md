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

## The .vsix

```sh
pnpm -C packages/vscode package      # (or `vsix`)
pnpm -C packages/vscode vsix:test
```

`package` builds `dist/qat-vscode-<version>.vsix` for this machine's platform. It runs `vsce
package` in a staging folder (`dist/vsix-stage`) with a manifest that lists only what the
extension ships. Running `vsce package` by hand does not work: in the repository root it finds
the workspace's `package.json` ("Missing vscode engine compatibility version"), and in
`packages/vscode` it would walk the pnpm symlinks and leave out the native binding. CI packages
the extension on every run (`ci.yml`, job `vsix`, Linux and macOS) and keeps the files as the
run's artifacts. It never publishes them. Nothing in it is
resolved from the pnpm workspace:

- the client
- the language server, bundled with the compiler and Volar
- `oxc-parser`, with its native binding. The binding is why it is a platform package.
- the TypeScript plugin, as one file

TypeScript is VS Code's own. VS Code runs the server and tsserver on Electron's Node. Its V8
sandbox refuses the large buffer that oxc-parser's raw transfer allocates, so the bundles turn raw
transfer off inside Electron (`src/oxc-parser.ts`) and parse through JSON instead.

`vsix:test` downloads VS Code (stable, cached in `.vscode-test`). It then does three
things, with new, empty extensions and user-data folders:

1. Installs the `.vsix` with `code --install-extension` and checks it with `--list-extensions`.
2. Checks the installed files.
3. Runs the end-to-end suite against the installed extension.

Nothing is published.
