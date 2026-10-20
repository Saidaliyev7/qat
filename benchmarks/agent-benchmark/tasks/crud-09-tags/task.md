# A tag input

Category: CRUD

On the home page (`/`), build a tag editor kept in the page (no API). It starts with the tags
`news` and `tech`.

- an input `data-testid="tag-input"`: pressing `Enter` in it adds its text, trimmed and lower-cased,
  as a tag at the end, and empties the input
- a blank text, or a tag that is already there, adds nothing (the input is still emptied for a
  duplicate)
- the tags are shown in a list `data-testid="tags"`, one `<li>` per tag showing the tag's text and
  a button with the accessible name `Remove <tag>` (for example `Remove news`) that removes it
- at most 5 tags: when there are 5, the input is disabled
- `data-testid="tag-count"` shows `<n>/5` (`2/5` at first)
