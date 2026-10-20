# Users: a list and a detail page

Category: routing

- `/users` lists the users from `GET /api/users` (`[{ id, name, email, role }]`): one link per user, `data-testid="user-link-<id>"`, showing the name and pointing to `/users/<id>`.
- `/users/<id>` shows that user from `GET /api/users/<id>`: the name in an `<h1>`, the email in `data-testid="email"`, and a link `data-testid="back"` to `/users`. For an id the API answers 404, it shows `data-testid="not-found"` instead.
- `/` has a link to `/users` (`data-testid="to-users"`).
- Any other path shows `data-testid="page-404"`.
- Navigating between these pages must not reload the page (client-side routing).
