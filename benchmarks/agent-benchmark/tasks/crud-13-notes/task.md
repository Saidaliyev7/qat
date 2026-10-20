# Notes with edit, save and cancel

Category: CRUD

On the home page (`/`), build a notes app kept in the page (no API). It starts with two notes:
id 1, title `Groceries`, body `milk, eggs`; id 2, title `Ideas`, body `a framework`.

- a list `data-testid="notes"` with one `<li data-testid="note-<id>">` per note, in order,
  showing the title in `data-testid="note-title-<id>"`, the body in `data-testid="note-body-<id>"`,
  and a button `data-testid="edit-<id>"`
- clicking `edit-<id>` opens the editor for that note: an input `data-testid="edit-title"` and a
  textarea `data-testid="edit-body"`, filled with the note's current title and body, and two
  buttons, `data-testid="save"` and `data-testid="cancel"`. The editor's place on the page is up to
  you; there is only one editor at a time.
  - `save` stores the edited title (trimmed) and body in the note and closes the editor; it is
    disabled while the edited title is blank
  - `cancel` closes the editor and leaves the note as it was
  - while the editor is open, every `edit-<id>` button and the `add-note` button are disabled
- a button `data-testid="add-note"` adds a note with the title `Untitled` and an empty body at the
  end of the list (ids 3, 4, …) and opens the editor for it. Cancelling that editor keeps the new
  `Untitled` note.
- when the editor is closed, `edit-title` and `edit-body` are not on the page
