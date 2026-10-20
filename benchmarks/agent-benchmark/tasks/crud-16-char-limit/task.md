# A post box with a character limit

Category: CRUD

On the home page (`/`), build a box for short posts kept in the page (no API):

- a textarea `data-testid="message"` and `data-testid="counter"` showing `<length>/140`, where
  `<length>` is the number of characters typed so far (`0/140` at first; it updates on every
  keystroke)
- when the text is longer than 140 characters, the counter has the class `over` (and not
  otherwise), and `data-testid="too-long"` shows by how much: `1 character too many`,
  `2 characters too many`, …; it is not shown otherwise
- a button `data-testid="post"`, disabled while the text is blank (only spaces counts as blank) or
  longer than 140 characters. Clicking it adds the text, trimmed, at the **top** of a list
  `data-testid="posts"` (one `<li>` per post) and empties the textarea.
