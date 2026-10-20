# Pagination of a local list

Category: CRUD

On the home page (`/`), show the 23 items `Item 1`, `Item 2`, … `Item 23` (made in the page, no
API), a page at a time:

- a list `data-testid="items"` with one `<li>` per item of the current page, showing its name
- `data-testid="page-info"` shows `Page <n> of <pages>` (`Page 1 of 5` at first)
- buttons `data-testid="prev"` and `data-testid="next"` go to the previous and the next page;
  `prev` is disabled on the first page and `next` on the last one
- a `<select data-testid="per-page">` with the options `5`, `10` and `20` sets how many items a
  page holds (5 at first); changing it goes back to page 1
- a form `data-testid="add-form"` with an input `data-testid="new-item"` and a submit button adds
  an item with that name (trimmed; a blank name adds nothing) at the end of the list, empties the
  input and shows the last page, where the new item is
