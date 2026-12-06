# __APP_NAME__

An orders page: search, a status filter, selection, an order's side sheet, a cancel confirm, a
toast with undo. Each request is rendered on the server, and only its interactive parts run in the
browser. It works on a desktop and on a phone. Built with [Qat](https://github.com/Saidaliyev7/qat)
and its components (qat/ui).

## Run it

```sh
npm install
npm run dev        # http://localhost:5173 — edits show up without a reload, state kept
```

There is no config file. The files are the configuration.

## What is where

| Path | What it is |
|---|---|
| `src/routes.js` | The routes. Each `page()` is its own chunk. `mode: 'island'` renders per request on the server. |
| `src/pages/orders.qx` | The page: state, the table, the sheet, the dialogs |
| `src/data.js` | Sample orders. Replace `orders()` with a call to your API. |
| `src/ui/` | qat/ui components, copied in. They are your code now: change them freely. |
| `src/app.css` | The theme import and the page's layout |
| `locales/en.json`, `locales/az.json` | The messages: English, and Azerbaijani to translate |
| `public/` | Files served as they are (the favicon is a placeholder) |
| `AGENTS.md` | The rules for coding agents (Claude, Copilot, …) |

## Make it yours

1. **Brand.** Replace `public/favicon.svg` and the mark in `src/pages/orders.qx` (`class="brand"`).
   Colours and type are tokens in `src/ui/theme/tokens.css`.
2. **Data.** `src/data.js`: return your orders from `orders()`. The route's `load` passes them to
   the page as `data`.
3. **A page.** Add `src/pages/customers.qx`:

   ```jsx
   export default function Customers() {
     let count = state(0)
     return <button on:click={() => count++}>{count}</button>
   }
   ```

   Then add a route in `src/routes.js`: `'/customers': page('./pages/customers.qx', { mode: 'island' })`.
   Links are typed: `import { to } from '../routes.js'` and `href={to.customers()}`.
4. **More components.** `npx qatjs add date tabs` copies them into `src/ui/`. `npx qatjs add --list`
   lists all of them.

## Words and languages

Every text is a message: `t('orders.heading', 'Orders')`. The English after the key is the default.
`npm run i18n` (`qatjs i18n extract`) writes new keys into `locales/en.json` and adds them to every
other locale as `TODO`.

- **Translate:** the app is in English and Azerbaijani (`locales/az.json`). A message you add is
  `TODO` in the other locale until you write it, and `npm run check` names each one.
  The language menu in the top bar switches
  between English and Azerbaijani.
- **Add a language:** create `locales/de.json` with `{}`, run `npm run i18n`, translate, and add an
  `<option>` to the menu.
- The qat/ui components' own words (Close, Loading, …) are in Azerbaijani already.

## Check, build, deploy

```sh
npm run check      # the compiler's diagnostics; zero is a pass (CI runs it)
npm run build      # dist/: hashed chunks, CSS, and dist/server/entry.mjs
npm run preview    # serves the build as production would
node dist/server/entry.mjs   # the server (PORT=3000)
```

`.github/workflows/ci.yml` runs `check` and `build` on every push.

## The five words

| Write | Means |
|---|---|
| `let x = state(0)` | A value. `x = 1` updates every place that shows it, and nothing else. |
| `let y = derived(x * 2)` | Computed from others, kept up to date |
| `let r = load(() => fetch(…))` | Async data: `r.loading`, `r.data`, `r.error` |
| `effect(() => …)` / `watch(x, …)` | Run code when values change |
| `mount(() => …)` | Run code once the component is in the page |

A component function runs once. There are no hooks, no dependency arrays, no re-renders.
`{if}`, `{for}`, `{switch}` and `{try}` are blocks in JSX. The full docs are at
[github.com/Saidaliyev7/qat/tree/main/docs](https://github.com/Saidaliyev7/qat/tree/main/docs).
