# Breadcrumbs

Category: routing

A small shop whose data lives in the app (no API): two categories, `tools` named "Tools" (items
`hammer` "Hammer" and `saw` "Saw") and `books` named "Books" (item `dune` "Dune").

- `/shop` shows an `<h1>` "Shop" and a link per category, `data-testid="cat-<slug>"`, to
  `/shop/<slug>`.
- `/shop/<cat>` shows the category's name in an `<h1>` and a link per item,
  `data-testid="item-<slug>"`, to `/shop/<cat>/<slug>`.
- `/shop/<cat>/<item>` shows the item's name in an `<h1>`.
- Every one of these pages shows a breadcrumb: a `<nav aria-label="Breadcrumb">` with
  `data-testid="breadcrumb"`, containing an `<ol>` with one `<li>` per level: "Shop", then the
  category's name, then the item's name, as deep as the current page. Every entry but the last
  holds a link to its page (`/shop`, `/shop/<cat>`); the last entry holds no link, and its `<li>`
  has `aria-current="page"`.
- `/` has a link `data-testid="to-shop"` to `/shop`.
- Navigating between these pages must not reload the page (client-side routing).
