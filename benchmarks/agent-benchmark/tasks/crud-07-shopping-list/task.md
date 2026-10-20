# A shopping list with quantities and a total

Category: CRUD

On the home page (`/`), build a shopping list kept in the page (no API). It starts empty.

- a form `data-testid="add-form"` with an input `data-testid="name"`, a number input
  `data-testid="price"` (the unit price) and a submit button. Submitting adds a line with that
  name (trimmed), that price and quantity 1, at the end, and empties both inputs. Nothing is
  added when the name is blank or the price is empty or negative.
- lines get the ids 1, 2, 3, … in the order they are added
- a list `data-testid="lines"` with one `<li data-testid="line-<id>">` per line, showing the name,
  the quantity in `data-testid="qty-<id>"`, the line total (price × quantity) in
  `data-testid="line-total-<id>"`, and two buttons: `data-testid="inc-<id>"` (+1) and
  `data-testid="dec-<id>"` (−1; decreasing a quantity of 1 removes the line)
- `data-testid="total"` shows the sum of all line totals, and `data-testid="count"` the sum of all
  quantities
- every amount is shown with exactly two decimals and nothing else: `0.00`, `2.50`, `12.75`
