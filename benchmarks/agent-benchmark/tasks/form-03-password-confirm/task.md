# Change password: the two fields must match

Category: forms

On the home page (`/`), build a form `data-testid="password-form"` to choose a new password:

- a password input labelled `New password`, `data-testid="password"`
- a password input labelled `Confirm password`, `data-testid="confirm"`
- `data-testid="length-error"` with the text `At least 8 characters` is shown while the new password is not empty and shorter than 8 characters
- `data-testid="match-error"` with the text `Passwords do not match` is shown while the confirmation is not empty and differs from the new password. It updates live, as either field changes: changing the *new password* after the confirmation was typed shows or hides it too.
- a submit button `data-testid="save"`. Submitting does nothing unless the new password has at least 8 characters and the confirmation equals it; then it shows `data-testid="saved"` with the text `Password changed` and empties both fields.
