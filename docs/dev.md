# Developing: `qat init`, `qat dev`, env, plugins

Three commands, no config file: `qat dev` while you work, `qat compress` to ship
([compress.md](compress.md)), `qat check` for diagnostics. The file structure and `package.json`
are the configuration.

## A new app

```sh
qat init my-app
cd my-app
qat dev
```

`qat init` writes `package.json`, `index.html`, `src/main.js`, `src/routes.js`, two pages and a
stylesheet — no config file. (`npm install` first if you are outside this repository.)
`qat init my-shell --shell` and `qat init payments --remote payments` add `qat.federate.js` for
[federation](federation.md).

## `qat dev`

```sh
qat dev --port 5180 --proxy /api=http://localhost:3000
```

- **No bundle.** Each file is transformed when the browser asks for it: `.qx`, `.tsx` and `.jsx`
  through the compiler, `routes.js` through the route compiler (it also writes `routes.d.ts`),
  `.ts` with its types stripped, CSS and assets imported from JS as small modules.
- **node_modules through an import map** in index.html: ESM packages are served as they are;
  CommonJS ones are converted once (esbuild) and cached in `node_modules/.qat/deps` until the
  lockfile changes.
- **`--proxy /api=http://localhost:3000`** forwards a path prefix (repeatable).
- **Errors** show in an overlay with the `.qx` location; the page keeps running the last good
  version, and the fix applies without a reload.
- Cold start on examples/shop: about 15 ms (the target is under 100 ms).

### HMR

Edits apply in place, in a few milliseconds (examples/shop: 4–18 ms from the file write to the DOM).
What happens depends on what changed:

| You changed | What happens | State |
|---|---|---|
| only the `<style>` of a `.qx` | its stylesheet is replaced; nothing re-renders | all kept |
| a component's JSX or setup | each live instance is re-created in place under the same owner; its old effects, `watch`es, loads and listeners are disposed first; `mount` runs again | kept by name (below) |
| a component's props, `emits` or `expose`, or a component added or removed | the nearest parent instance re-renders; a route page (no parent instance) re-renders in place at the outlet | the parent's kept, the child's reset |
| a `.js`/`.ts` module | it re-executes up the import graph to the first module that can take it (a component module, a store module, `routes.js`) | module `signal`s and `store`s kept; a store's actions and derived values are swapped; `persist` is not re-read |
| `routes.js` | the table is swapped and the URL matched again; levels whose definition is unchanged keep their instance (`keep` pages too) | kept where matched |
| a stylesheet | replaced | all kept |
| `index.html`, `.env*`, `package.json`, `qat.federate.js` | a full reload; the overlay then says why | reset |
| a syntax error | the overlay; the previous version keeps running | kept |
| an error while swapping | the overlay, then a full reload when you close it | reset |

A `keep` page that is hidden when its component changes shows the new version when it is shown
again, with its state.

State is kept **by name** and initializer kind: `let n = state(0)` survives an edit while it is
still called `n` and still starts from a number. A renamed or retyped variable starts over, and a
toast names it. This is best effort — never rely on it in tests.

Known limits: in [federation](federation.md#developing-a-remote), the shell's dev import map cannot
remap a remote's newer `qat` minor (versions are still checked); the override token is a switch,
not a secret (set it in staging builds only).

```sh
qat dev --no-hmr
```

reloads the page on every change instead (for debugging HMR itself). Federation remotes in dev
hot-swap inside the shell too: [Developing a remote](federation.md#developing-a-remote).

## Env

`.env`, `.env.local`, `.env.<mode>` and `.env.<mode>.local` (later files win; the mode is
`development` in dev, `production` in compress, or `--mode`):

```sh
qat dev --mode staging
```

```ini
# .env
PUBLIC_API_URL=https://api.example
DATABASE_URL=postgres://… # not public: never reaches the browser
```

```js
const res = await fetch(`${import.meta.env.PUBLIC_API_URL}/users`)
```

- Only `PUBLIC_` variables reach the browser, as `import.meta.env.NAME`, plus `MODE`, `DEV` and
  `PROD`. Reading another one in client code is a compile error (`QX-ENV-PRIVATE`), and so is a name
  that no `.env` file defines (`QX-ENV-UNKNOWN`).
- `env.d.ts` is written from the files, so `import.meta.env` is typed.
- `qat compress` inlines the values and drops dead branches (`if (import.meta.env.DEV)`).

## Plugins

Vite and Rollup plugins run unmodified in `qat dev` and in `qat compress`, listed in
`package.json` (a convention, not a config file):

```json
{
  "qat": {
    "plugins": ["@tailwindcss/vite", ["unplugin-icons/vite", { "compiler": "raw" }]]
  }
}
```

Each entry is a package (or `./path`) whose default export is a plugin factory, with its options.
Supported: `apply`, `enforce`, `config`, `configResolved`, `configureServer`, `resolveId`, `load`,
`transform` (with hook filters), `transformIndexHtml`, and `this.addWatchFile` — a stylesheet a
plugin builds from your sources (Tailwind) is rebuilt when they change. `examples/plugins` runs
Tailwind CSS v4 and unplugin-icons.

## Stylesheets

- `<style lang="scss">` (or `sass`) needs the optional `sass-embedded`; without it the error says
  so. `<style lang="postcss">` runs the project's `postcss.config.js`.
- `@apply` inside `<style>` works when Tailwind v4 is installed — no `@reference` needed.
- Preprocessing runs before scoping, so nesting and mixins are scoped like plain CSS.
- `qat compress` finishes every stylesheet with Lightning CSS: minified, prefixed for the
  project's `browserslist`.
