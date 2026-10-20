# A product list whose page and search live in the URL

Category: routing

`/products` lists products from `GET /api/products?page=<n>&size=5&q=<text>`, which answers
`{ items: [{ id, name, price, category }], total, page, pages }` (`q` filters by name; `page`
starts at 1):

- a list `data-testid="products"` with one `<li>` per item, showing its name
- `data-testid="page-info"` with the text "Page <page> of <pages>"
- buttons `data-testid="prev"` and `data-testid="next"`; `prev` is disabled on the first page,
  `next` on the last one
- a search input `data-testid="search"`: changing it filters the list (it sends `q`) and goes back
  to page 1
- The page number and the search are kept in the URL's query string as `page` and `q` (e.g.
  `/products?page=2`, `/products?q=1&page=2`; on page 1, `page` may be left out, and an empty search
  may be left out). Reloading keeps both; opening `/products?page=3` directly shows page 3, and
  `/products?q=2` fills the search input with "2".
- Moving between pages must not reload the page.
