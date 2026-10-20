# Next user, same page

Category: routing

`/users/<id>` shows one user from `GET /api/users/<id>` (`{ id, name, email, role }`; the users
have the ids 1 to 4):

- the name in an `<h1>` and the role in `data-testid="role"`
- a link `data-testid="prev"` to `/users/<id - 1>` and a link `data-testid="next"` to
  `/users/<id + 1>`. There is no `prev` link on user 1 and no `next` link on user 4.
- Following `prev` / `next` shows the other user without reloading the page: its data is fetched
  for the new id, and the old user's name and role are not left on the screen once the new user is
  shown.
- Back and Forward move between the users seen, showing the right one each time.
- `/` has a link `data-testid="first"` to `/users/1`.
