# Delete with undo

Category: CRUD

On the home page (`/`), show a list kept in the page (no API), at first:
id 1 `Alpha`, id 2 `Bravo`, id 3 `Charlie`, id 4 `Delta`.

- a list `data-testid="items"` with one `<li data-testid="item-<id>">` per item, showing its name
  and a button `data-testid="delete-<id>"` that removes it
- a button `data-testid="undo"` brings back the most recently deleted item, at the position it had
  in the list when it was deleted. Undo can be repeated: each click brings back the next most
  recent deletion, so undoing every deletion restores the list exactly as it was.
- `undo` is shown only while there is a deletion to undo
- `data-testid="undo-label"`, shown with it, says what undo would restore: `Undo delete <name>`
  (for example `Undo delete Bravo`)
