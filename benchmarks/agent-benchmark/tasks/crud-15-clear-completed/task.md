# Server todos: toggle and clear completed

Category: CRUD

On the home page (`/`), show the todos from `GET /api/todos` (an array of `{ id, title, done }`),
and keep the server up to date:

- a list `data-testid="todos"` with one `<li data-testid="todo-<id>">` per todo, in the server's
  order, showing the title and a checkbox `data-testid="toggle-<id>"` that is checked when the todo
  is done
- changing a checkbox sends `PATCH /api/todos/<id>` with the JSON body `{ "done": true }` or
  `{ "done": false }`, and the page shows the new state
- `data-testid="remaining"` shows the number of todos not done (just the number)
- a button `data-testid="clear-done"` deletes every done todo: one `DELETE /api/todos/<id>` per
  done todo; they disappear from the list. It is disabled while no todo is done.
- while the todos load, `data-testid="loading"` is shown; it disappears when they arrive
