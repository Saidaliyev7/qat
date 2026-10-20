# Register: the server says the email is taken

Category: forms

On the home page (`/`), build a registration form `data-testid="register-form"`:

- an email input labelled `Email`, `data-testid="email"`, and a password input labelled `Password`, `data-testid="password"`.
- a submit button `data-testid="submit"` with the text `Create account`.
- submitting with an empty email or an empty password sends nothing.
- otherwise it sends `POST /api/form/register` with the JSON `{ "email", "password" }`. While the request runs, the button is disabled and its text is `Creating…`; afterwards it is enabled again with its normal text.
  - `201`: the response is `{ id, email }`; show `data-testid="created"` with the text `Account created for <email>`.
  - `409`: the email is already registered; the response is `{ "field": "email", "error": "That email is already registered" }`. Show the response's `error` text in `data-testid="email-error"`, next to the email field, and mark the email input with `aria-invalid="true"`. Nothing is shown in `created`.
- the server's error stays until the user edits the email: then it disappears, and the email input is no longer `aria-invalid="true"`.

(`ada@example.com` and `grace@example.com` are taken.)
