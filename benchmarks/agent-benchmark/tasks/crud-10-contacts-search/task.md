# Contacts with a search box

Category: CRUD

On the home page (`/`), show these contacts (kept in the page, no API), in this order:

| id | name | email |
|---|---|---|
| 1 | Ada Lovelace | ada@math.org |
| 2 | Grace Hopper | grace@navy.mil |
| 3 | Alan Turing | alan@bletchley.uk |
| 4 | Katherine Johnson | kj@nasa.gov |
| 5 | Linus Torvalds | linus@kernel.org |
| 6 | Margaret Hamilton | margaret@nasa.gov |

- a list `data-testid="contacts"` with one `<li data-testid="contact-<id>">` per shown contact,
  showing the name and the email
- a search input `data-testid="search"`: as you type, only the contacts whose name **or** email
  contains the text are shown, ignoring case and the text's leading and trailing spaces. An empty
  search shows everyone.
- `data-testid="result-count"` shows `<shown> of 6`
- when nothing matches, `data-testid="no-results"` shows `No contacts match "<text>"` with the
  trimmed text (for example `No contacts match "zzz"`); it is not shown otherwise
- a button `data-testid="clear"` empties the search
