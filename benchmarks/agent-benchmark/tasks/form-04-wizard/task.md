# A three-step checkout wizard

Category: forms

On the home page (`/`), build a wizard in three steps. The current step's title is in `data-testid="step-title"`:

1. `Step 1 of 3: Account` — inputs labelled `Name` (`data-testid="name"`) and `Email` (`data-testid="email"`).
2. `Step 2 of 3: Address` — inputs labelled `City` (`data-testid="city"`) and `ZIP code` (`data-testid="zip"`).
3. `Step 3 of 3: Summary` — the entered values in `data-testid="summary-name"`, `summary-email`, `summary-city` and `summary-zip` (each holds just the value), and a button `data-testid="confirm"`.

Only the current step is rendered (its fields and buttons; the other steps are not in the page).

Navigation:

- Steps 1 and 2 have a button `data-testid="next"`; steps 2 and 3 have a button `data-testid="back"`.
- `next` moves on only if the current step is complete: step 1 needs a non-empty name and an email that looks like an email (`ada@example.com` does, `ada` does not); step 2 needs a non-empty city and a ZIP code of exactly 5 digits. Otherwise it stays and shows `data-testid="step-error"` with the text `Please complete this step`. The message is not shown on a step the user has not yet tried to leave.
- `back` goes to the previous step without any check. Values are never lost: going back and forth shows what was typed.
- `confirm` sends `POST /api/form/orders` with the JSON `{ "name", "email", "city", "zip" }` (strings). The response is the order `{ id, … }`; then the wizard is replaced by `data-testid="confirmation"` with the text `Order <id> confirmed`.
