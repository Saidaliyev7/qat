# A list of phone numbers

Category: forms

On the home page (`/`), build a form `data-testid="phones-form"` where the user enters any number of phone numbers, from 1 to 5:

- a list `data-testid="phones"` with one `<li>` per phone number. Each `<li>` holds a text input labelled `Phone <n>` (`Phone 1`, `Phone 2`, … by position in the list) and a button labelled `Remove phone <n>` that removes that row.
- the list starts with one empty row.
- a button `data-testid="add-phone"` adds an empty row at the end and moves the focus to its input. It is disabled while there are 5 rows.
- the remove buttons are disabled while there is only one row.
- removing a row keeps what was typed in every other row; the labels are renumbered by position.
- a submit button `data-testid="save"`. Submitting shows, in `data-testid="saved"`, the non-empty numbers (trimmed) in list order, separated by `, ` — or `No phone numbers` when they are all empty.
