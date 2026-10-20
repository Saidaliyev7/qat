# A quantity field with bounds

Category: forms

On the home page (`/`), build a quantity picker for a product that costs `$12.50`:

- a number input (`type="number"`) labelled `Quantity`, `data-testid="qty"`, with the attributes `min="1"`, `max="10"` and `step="1"`. It starts at `1`.
- a button labelled `Decrease quantity` (`data-testid="minus"`) and a button labelled `Increase quantity` (`data-testid="plus"`) that change the quantity by 1. `minus` is disabled at 1 and `plus` at 10.
- the quantity is valid when it is a whole number from 1 to 10. Whenever it is not (the user typed `0`, `11`, `2.5`, or emptied the field), `data-testid="qty-error"` shows `Enter a whole number from 1 to 10`, and both buttons are disabled. The message updates as the user types (no blur needed) and disappears when the value is valid again.
- `data-testid="total"` shows the quantity × `$12.50` with a `$` and two decimals (`$12.50` at first), or `—` (an em dash) while the quantity is invalid. Any way of changing the value updates it, including the arrow keys in the field.
