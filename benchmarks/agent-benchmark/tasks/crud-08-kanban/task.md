# A two-column board

Category: CRUD

On the home page (`/`), build a board kept in the page (no API) with two columns, "To do" and
"Done". At first, "To do" holds the cards id 1 `Design` and id 2 `Build`, and "Done" holds id 3
`Plan`.

- the columns are `data-testid="column-todo"` and `data-testid="column-done"`; each has a heading
  with its name and its number of cards in `data-testid="count-todo"` / `data-testid="count-done"`
  (just the number)
- each card is an element `data-testid="card-<id>"` inside its column, in order, showing its title
  and a button `data-testid="move-<id>"`: in "To do" it moves the card to the end of "Done"; in
  "Done" it moves it back to the end of "To do"
- each card also has a button `data-testid="remove-<id>"` that deletes it
- a form `data-testid="add-form"` with an input `data-testid="new-card"` and a submit button adds a
  card with that title (trimmed) at the end of "To do" and empties the input; a blank title adds
  nothing. New cards get the ids 4, 5, …
