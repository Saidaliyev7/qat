# Star your favorites

Category: CRUD

On the home page (`/`), show these films (kept in the page, no API), in this order: id 1
`Alien`, id 2 `Brazil`, id 3 `Casablanca`, id 4 `Dune`, id 5 `Fargo`.

- a list `data-testid="films"` with one `<li data-testid="film-<id>">` per shown film, showing its
  title and a star button `data-testid="star-<id>"` that toggles it as a favorite. The button has
  `aria-pressed="true"` when the film is a favorite and `aria-pressed="false"` when not. None is a
  favorite at first.
- `data-testid="fav-count"` shows the number of favorites
- a checkbox `data-testid="only-favs"`: when checked, only the favorite films are shown, in the
  same order; unstarring a film then hides it at once
- when the checkbox is checked and there is no favorite, `data-testid="no-favs"` shows
  `No favorites yet`; it is not shown otherwise
