# Not found: unknown pages and unknown ids

Category: routing

- `/` lists the todos from `GET /api/todos` (`[{ id, title, done }]`): one link per todo,
  `data-testid="todo-link-<id>"`, showing the title and pointing to `/todos/<id>`.
- `/todos/<id>` shows that todo from `GET /api/todos/<id>`: its title in an `<h1>`, and a link
  `data-testid="home"` to `/`.
- The not-found page: `data-testid="page-404"`, containing the path that was asked for (the URL's
  pathname, e.g. `/todos/42`) in `data-testid="missing-path"`, and a link `data-testid="home"` to
  `/`. It shows for any path that matches no page, and for `/todos/<id>` when the API answers 404
  for that id.
- The URL stays the one that was asked for (no redirect to another address).
- Navigating between these pages must not reload the page (client-side routing).
