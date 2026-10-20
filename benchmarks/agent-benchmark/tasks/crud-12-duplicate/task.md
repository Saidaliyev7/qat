# Duplicate an item

Category: CRUD

On the home page (`/`), show a list of documents kept in the page (no API), at first:
id 1 `Report`, id 2 `Slides`.

- a list `data-testid="docs"` with one `<li data-testid="doc-<id>">` per document, in order,
  showing its name in `data-testid="name-<id>"`
- each `<li>` has a button `data-testid="duplicate-<id>"`: it inserts a copy **right after** that
  document, named `<name> (copy)`. Copies get the next free ids: 3, 4, … (an id is never reused).
- each `<li>` has a button `data-testid="delete-<id>"` that removes the document
- `data-testid="doc-count"` shows the number of documents
