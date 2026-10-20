# Create, then go to what you created

Category: routing

- `/` has a link `data-testid="new-todo"` to `/todos/new`.
- `/todos/new` has a form `data-testid="new-form"` with an input `data-testid="title"` and a submit
  button. Submitting `POST`s `/api/todos` with JSON `{ "title": … }` (the response body is the
  created todo, `{ id, title, done }`) and, once it answers, navigates client-side to
  `/todos/<id>` of the created todo.
- An empty (or whitespace-only) title is not sent: the form stays, and `data-testid="title-error"`
  shows a message.
- `/todos/<id>` shows the todo from `GET /api/todos/<id>`: its title in an `<h1>`, and
  `data-testid="status"` with the text "done" or "open".
- Navigating between these pages must not reload the page.
