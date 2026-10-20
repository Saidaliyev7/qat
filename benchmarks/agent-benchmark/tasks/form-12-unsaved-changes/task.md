# Edit a profile: unsaved changes

Category: forms

On the home page (`/`), build a profile editor:

- it loads the profile from `GET /api/form/profile` (`{ name, bio }`); while it loads, `data-testid="loading"` is shown.
- then a form shows an input labelled `Name` (`data-testid="name"`) and a textarea labelled `Bio` (`data-testid="bio"`), filled with the loaded values.
- `data-testid="dirty"` with the text `Unsaved changes` is shown exactly while the fields differ from the last saved values (at first: the loaded ones). It compares values, not keystrokes: typing a change and then typing the original back hides it again.
- a button `data-testid="save"` (text `Save`), disabled while there are no unsaved changes. Clicking it sends `PUT /api/form/profile` with the JSON `{ "name", "bio" }`; while it runs, its text is `Saving…`. When it succeeds, the sent values are the new saved values (so the warning goes away) and `data-testid="status"` shows `Saved`.
- a button `data-testid="discard"` (text `Discard changes`), disabled while there are no unsaved changes, puts the fields back to the last saved values.
