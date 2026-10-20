# Select several, delete them at once

Category: CRUD

On the home page (`/`), show a list of files kept in the page (no API), at first:
id 1 `report.pdf`, id 2 `photo.jpg`, id 3 `notes.txt`, id 4 `budget.xlsx`, id 5 `song.mp3`.

- a list `data-testid="files"` with one `<li data-testid="file-<id>">` per file, showing its name
  and a checkbox `data-testid="select-<id>"` that selects it
- a checkbox `data-testid="select-all"`: checking it selects every file, unchecking it selects
  none. It is checked exactly when there is at least one file and all of them are selected (so it
  follows the individual checkboxes too).
- `data-testid="selected-count"` shows `<n> selected` (`0 selected` at first)
- a button `data-testid="delete-selected"` deletes all the selected files; it is disabled while
  nothing is selected
- when no file is left, `data-testid="empty"` shows `No files` (and is not shown otherwise)
