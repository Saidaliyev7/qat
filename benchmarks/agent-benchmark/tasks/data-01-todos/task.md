# Todos from the API

Category: data fetching

On the home page (`/`), show the todos from `GET /api/todos` (an array of `{ id, title, done }`):

- while they load, `data-testid="loading"` is shown; it disappears when they arrive
- a list `data-testid="todos"` with one `<li>` per todo; each `<li>` has `data-testid="todo-<id>"` and shows the title; a done todo's `<li>` has the class `done`
- a form `data-testid="add-form"` with an input `data-testid="new-title"` and a submit button: submitting `POST`s `/api/todos` with JSON `{ "title": … }`; the new todo (the response body) appears at the end of the list, and the input is emptied. An empty title is not sent.
- each `<li>` has a button `data-testid="delete-<id>"`: it sends `DELETE /api/todos/<id>` and removes the todo from the list
