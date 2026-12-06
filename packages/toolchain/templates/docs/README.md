# __APP_NAME__

A documentation site. Pages are Markdown files, rendered to HTML at build, and the browser resumes
each page in place. It has a sidebar, "On this page", previous and next links, search with ⌘K, and
an interface in English and Azerbaijani. Built with [Qat](https://github.com/Saidaliyev7/qat) and
its components (qat/ui).

## Run it

```sh
npm install
npm run dev        # http://localhost:5173 — save a page and it updates
```

There is no config file. The files are the configuration.

## Write

Pages are `content/*.md`. A page's file name gives its order and its address:

| File | Address |
|---|---|
| `content/01-introduction.md` | `/` (the first page is the front page) |
| `content/02-getting-started.md` | `/getting-started` |
| `content/03-writing.md` | `/writing` |

A page's first `# heading` is its title, and its first paragraph is its description for search
engines. `##` and `###` headings appear under "On this page". To add a page, create a file:
it shows up in the sidebar and in search.

## What is where

| Path | What it is |
|---|---|
| `content/` | The pages, in Markdown |
| `plugins/content.js` | Turns `content/*.md` into pages (markdown-it), in `dev` and in `build` |
| `src/routes.js` | The routes: `/`, `/:slug` (every page, rendered at build), 404 |
| `src/layouts/site.qx` | The top bar, search, the sidebar |
| `src/pages/doc.qx` | A page: its HTML, "On this page", previous and next |
| `src/ui/` | qat/ui components, copied in. They are your code now: change them freely. |
| `src/app.css` | The theme import and the site's layout |
| `locales/en.json`, `locales/az.json` | The interface's words: English, and Azerbaijani to translate |
| `public/` | Files served as they are: images for your pages, the favicon (a placeholder) |
| `AGENTS.md` | The rules for coding agents (Claude, Copilot, …) |

## Make it yours

1. **Brand.** Replace `public/favicon.svg` and the mark in `src/layouts/site.qx`
   (`class="brand"`). Colours and type are tokens in `src/ui/theme/tokens.css`.
2. **Content.** Replace the four pages in `content/` with your own.
3. **Look.** `src/app.css` holds the layout and the prose styles (`.prose`).

## Words and languages

The interface's words (Search, On this page, Previous, Next) are messages:
`t('toc.title', 'On this page')`. `npm run i18n` (`qatjs i18n extract`) writes new keys into
`locales/en.json` and adds them to every other locale as `TODO`.

- **Translate:** the app is in English and Azerbaijani (`locales/az.json`). A message you add is
  `TODO` in the other locale until you write it, and `npm run check` names each one.
  The language menu switches between
  English and Azerbaijani.
- **Add a language:** create `locales/de.json` with `{}`, run `npm run i18n`, translate, and add an
  `<option>` to the menu in `src/layouts/site.qx`.
- The content itself is in the language you write it in.

## Check, build, deploy

```sh
npm run check      # the compiler's diagnostics; zero is a pass (CI runs it)
npm run build      # dist/: one index.html per page, hashed scripts and styles, 404.html
npm run preview    # serves dist/ as a host would
```

`dist/` is static: GitHub Pages, Netlify, Cloudflare Pages, S3 or nginx serve it as it is.
`.github/workflows/ci.yml` runs `check` and `build` on every push.

## Going further

A page can also be a component: add `src/pages/changelog.qx` and a route
`'/changelog': page('./pages/changelog.qx', { mode: 'static' })` in `src/routes.js`. A component
function runs once. State is `let x = state(0)`, and `x = 1` updates exactly what shows it. The
full docs are at [github.com/Saidaliyev7/qat/tree/main/docs](https://github.com/Saidaliyev7/qat/tree/main/docs).
