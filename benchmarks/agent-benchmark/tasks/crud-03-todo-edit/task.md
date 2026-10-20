# Todos with inline editing

Category: CRUD

On the home page (`/`), build a todo list kept in the page (no API). It starts with three todos:
id 1 `Buy milk`, id 2 `Walk the dog`, id 3 `Write tests`.

- a list `data-testid="todos"` with one `<li data-testid="todo-<id>">` per todo, in order. Each
  shows its title in `data-testid="title-<id>"`, a button `data-testid="edit-<id>"` and a button
  `data-testid="delete-<id>"` (which removes the todo).
- a form `data-testid="add-form"` with an input `data-testid="new-todo"` and a submit button: it
  adds a todo with that title (trimmed) at the end and empties the input; a blank title adds
  nothing. New todos get the ids 4, 5, …
- **editing:** clicking `edit-<id>` replaces the title of that todo with an input
  `data-testid="edit-input-<id>"` that holds the current title and has the keyboard focus (the
  `title-<id>` element is not shown meanwhile).
  - `Enter` saves the trimmed text as the new title and leaves editing;
  - `Escape` leaves editing and keeps the old title;
  - saving a blank text deletes the todo.
