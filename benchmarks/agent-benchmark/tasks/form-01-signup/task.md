# A signup form with validation messages

Category: forms

On the home page (`/`), build a signup form `data-testid="signup"` with three labelled fields and a submit button:

| field | label | input | rule | message when the rule fails |
|---|---|---|---|---|
| name | `Name` | `data-testid="name"` | required | `Name is required` |
| email | `Email` | `data-testid="email"` (type email) | required | `Email is required` |
| | | | must look like an email (`ada@example.com` does, `ada` does not) | `Enter a valid email` |
| password | `Password` | `data-testid="password"` (type password) | at least 8 characters | `Password must be at least 8 characters` |

- Each field's message is shown in `data-testid="<field>-error"` (`name-error`, `email-error`, `password-error`).
- A message is **not** shown while the user has not interacted yet: a field's message appears once that field has lost focus (blur), or once the user tried to submit. From then on it follows the value as the user types: it disappears as soon as the value is valid, and changes when another rule fails.
- Submitting (the button, or Enter in a field) with an invalid field shows every invalid field's message and does nothing else.
- Submitting a valid form shows `data-testid="welcome"` with the text `Welcome, <name>!` (for example `Welcome, Ada!`).
