# Subscribe: the button waits for a valid form

Category: forms

On the home page (`/`), build a newsletter form `data-testid="subscribe-form"`:

- an email input labelled `Email`, `data-testid="email"`: required, and it must look like an email (`ada@example.com` does, `ada@` does not)
- a checkbox labelled `I agree to receive emails`, `data-testid="agree"`, unchecked at first: it must be checked
- a submit button `data-testid="submit"` with the text `Subscribe`. It is **disabled** while the form is invalid, and enabled as soon as both rules hold (it updates as the user types or clicks, without a blur).
- submitting the valid form shows `data-testid="done"` with the text `Subscribed <email>` (for example `Subscribed ada@example.com`).
