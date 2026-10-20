# Todos with a filter and a count

Category: CRUD

On the home page (`/`), build a todo list kept in the page (no API). It starts empty.

- a form `data-testid="add-form"` with an input `data-testid="new-todo"` and a submit button:
  submitting adds a todo with that title (trimmed) at the end of the list and empties the input.
  A blank title adds nothing.
- todos get the ids 1, 2, 3, … in the order they are added
- a list `data-testid="todos"` with one `<li data-testid="todo-<id>">` per shown todo, showing its
  title and a checkbox `data-testid="toggle-<id>"` that marks it done or not done; a done todo's
  `<li>` has the class `done`
- three filter buttons, `data-testid="filter-all"`, `filter-active` and `filter-done`: they show all
  todos, only the ones not done, or only the done ones. `all` is the initial filter. The button of
  the current filter has `aria-pressed="true"`, the two others `aria-pressed="false"`.
- `data-testid="remaining"` shows how many todos are not done, whatever the filter, as
  `0 items left`, `1 item left`, `2 items left`, …
