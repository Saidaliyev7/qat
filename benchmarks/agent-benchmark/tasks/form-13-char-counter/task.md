# A composer with a character counter

Category: forms

On the home page (`/`), build a short-message composer with a limit of 140 characters:

- a textarea labelled `Message`, `data-testid="message"`. It must **not** stop the user at 140 characters (no `maxlength`): going over is allowed and shown.
- `data-testid="counter"` shows, live as the user types:
  - `140 characters left` (empty), …, `2 characters left`, `1 character left`, `0 characters left`;
  - over the limit: `1 character over`, `2 characters over`, …;
  - and has the class `over` exactly while the message is over the limit.
- a button `data-testid="post"` (text `Post`), disabled while the message is empty or only whitespace, or over the limit.
- posting adds the message (trimmed) at the **top** of a list `data-testid="posts"` (one `<li>` per post), empties the textarea and puts the counter back to `140 characters left`.
