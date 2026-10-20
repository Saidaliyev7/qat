# Todos that survive a reload

Category: CRUD

On the home page (`/`), build a todo list that is saved in the browser (`localStorage`, no API):
reloading the page shows the same todos, in the same order, with the same done states. On the
very first visit the list is empty.

- a form `data-testid="add-form"` with an input `data-testid="new-todo"` and a submit button:
  submitting adds a todo with that title (trimmed) at the end and empties the input; a blank title
  adds nothing
- a list `data-testid="todos"` with one `<li>` per todo, showing its title, a checkbox (role
  `checkbox`) that marks it done or not done, and a button with the accessible name `Delete` that
  removes it
- `data-testid="count"` shows the number of todos
