# __APP_NAME__

A small shop: a front page, a product list with search, product pages, a cart saved in the
browser, a checkout form with validation, and a thank-you page. The catalog is rendered on the
server, and only its interactive parts run in the browser. Built with
[Qat](https://github.com/Saidaliyev7/qat) and its components (qat/ui).

## Run it

```sh
npm install
npm run dev        # http://localhost:5173 — edits show up without a reload, state kept
```

There is no config file. The files are the configuration.

## What is where

| Path | What it is |
|---|---|
| `src/routes.js` | The routes. Each `page()` is its own chunk. `load` fetches a page's data before it shows. |
| `src/layouts/shell.qx` | The top bar and the frame around every page |
| `src/pages/` | One file per page: `home`, `products`, `product`, `cart`, `checkout`, `done`, `404` |
| `src/stores/cart.js` | The cart: a `store()` saved in localStorage, read by any page |
| `src/data.js` | Sample products. Replace the functions with calls to your API. |
| `src/ui/` | qat/ui components, copied in. They are your code now: change them freely. |
| `src/app.css` | The theme import and the shop's layout |
| `locales/en.json`, `locales/az.json` | The messages: English, and Azerbaijani to translate |
| `public/` | Files served as they are (the favicon is a placeholder) |
| `AGENTS.md` | The rules for coding agents (Claude, Copilot, …) |

## Make it yours

1. **Brand.** Replace `public/favicon.svg` and the mark in `src/layouts/shell.qx`
   (`class="brand"`). Colours and type are tokens in `src/ui/theme/tokens.css`.
2. **Products.** `src/data.js`: `products()`, `product(id)` and `order()` are what the pages call.
   Return your own data from them.
3. **A page.** Add `src/pages/about.qx`:

   ```jsx
   export default function About() {
     return <h1>About us</h1>
   }
   ```

   Then add a route inside the layout in `src/routes.js`:
   `'/about': page('./pages/about.qx', { mode: 'island' })`. Links are typed: `href={to.about()}`.
4. **More components.** `npx qatjs add tabs dialog` copies them into `src/ui/`. `npx qatjs add --list`
   lists all of them.

## How the pieces talk

- **The cart** is one store, imported where it is needed: `cart.add(product)`, `cart.count`,
  `cart.total`. It needs no provider and no context. Everything that shows the count updates when it
  changes.
- **Route data** arrives as the page's `data` prop, loaded before the page shows. A missing product
  is a 404 (`notFound()` in `routes.js`).
- **The form** (`src/pages/checkout.qx`) uses the browser's own validation through `form()`. The
  messages are yours. `f.errors.email` shows once the field was left or the form submitted.

## Words and languages

Every text is a message: `t('cart.heading', 'Your cart')`. The English after the key is the default.
`npm run i18n` (`qatjs i18n extract`) writes new keys into `locales/en.json` and adds them to every
other locale as `TODO`.

- **Translate:** the app is in English and Azerbaijani (`locales/az.json`). A message you add is
  `TODO` in the other locale until you write it, and `npm run check` names each one.
  The language menu switches between
  English and Azerbaijani.
- **Add a language:** create `locales/de.json` with `{}`, run `npm run i18n`, translate, and add an
  `<option>` to the menu in `src/layouts/shell.qx`.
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
