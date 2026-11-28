# The app every framework builds

One small app, written once per framework with that framework's own recommended pieces, and
checked by one Playwright suite (`e2e/app.spec.js`) that no implementation may fail. What is
measured is in `measure/`; the numbers and what they do and do not show are in `results/`.

## What it does

| Route | What is on it |
|---|---|
| `/` | The catalog: 500 items from `GET /api/items`. A search box filters by name as it is typed; a select sorts by name or by price; a line says how many are shown. Each row has the item's name (a link to its page), city, price, and a button that makes it a favorite. |
| `/item/:id` | One item, from `GET /api/items/:id`. Its code is loaded when the route is first visited (a split point). A button makes it a favorite; a link goes back. |
| `/order` | A form: name (required, at least 2 letters), email (required, an email), quantity (1 to 10). Errors show at their fields after a submit. `POST /api/orders` answers 201 with an id, or 422 with `{ errors: { email } }` for an address already used: that error shows at its field. |
| any other | "Not found". |

Above every page: links to the catalog and the order form, and the number of favorites. Favorites
are one shared state, kept in `localStorage` (`favs`) and there again after a reload.

Navigation between routes is the app's own (no document load).

## The contract the suite reads

`#search`, `#sort` (values `name`, `price`), `#count` ("N items"), `.row` (one per shown item,
`data-id`), `.row a.name`, `.row .price`, `.row button.fav` (`aria-pressed`), `#favs` (the number),
the item page's `h1`, `#add`, `a.back`; the form's `#name`, `#email`, `#qty`, `#submit`,
`.error[data-for=name|email|qty]`, `#done`; `#missing` on the page for no route; `#loading`
while a page's data is on its way.

## Rules

- Each implementation uses what its framework's own documentation recommends for routing, data,
  forms and shared state, at the newest release that is at least two weeks old (installed with
  `npm install --before`, `--ignore-scripts`).
- The same stylesheet (`shared/app.css`), the same data and the same server (`shared/serve.mjs`).
- A production build with the framework's default settings. Nothing is tuned for a number.
- No implementation is measured before it passes the suite.

## The same app, rendered ahead of time (`apps/<name>-static`)

For the frameworks whose own tools render pages at build, a second implementation of the same
app, passing the same suite:

- The catalog (with its 500 rows) and the order form are rendered at build and sent as HTML; an
  item's page is still rendered in the browser.
- The catalog's data is asked for at build from the same API (`shared/serve.mjs` running, its
  origin given to the build), by whatever the framework has for it: a load, a loader, a route
  loader. What the page was rendered from goes with it; the browser does not ask again.
- Favorites are a visitor's own (`localStorage`): none are in the page the build made, and each
  implementation reads them once its page is live, in its framework's way.
- Each framework's way of making the page live is its own: Qat resumes, Qwik resumes, Preact,
  React and Svelte hydrate. Defaults, as before: nothing is tuned for a number.

| | how |
|---|---|
| `qat-static` | `page(…, { mode: 'static' })`, `load(…, { cache: 'static' })`, `store.scoped` provided by the shell; `package.json#qat.adapter: 'static'` |
| `preact-static` | `@preact/preset-vite`'s `prerender`, preact-iso's `prerender` and `hydrate` |
| `react-static` | React Router's framework mode: `ssr: false`, `prerender: ['/', '/order']`, the catalog's `loader` |
| `svelte-static` | SvelteKit: `prerender = true` on the two pages, `adapter-static` |
| `qwik-static` | Qwik City's static adapter, the catalog from a `routeLoader$` |

Vue, Solid and Angular have no such implementation here yet (vite-ssg or Nuxt, SolidStart,
`@angular/ssr`): not written, not measured.
