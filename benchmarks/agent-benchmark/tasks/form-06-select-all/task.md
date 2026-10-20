# Toppings with "Select all"

Category: forms

On the home page (`/`), build a group of checkboxes in a `<fieldset>` whose `<legend>` is `Toppings`:

- one checkbox per topping, in this order: `Cheese`, `Mushrooms`, `Olives`, `Peppers`, `Onions`. Each is labelled with its name and has `data-testid="topping-<name in lower case>"` (`topping-cheese`, …). At first only `Cheese` is checked.
- above them, a checkbox labelled `Select all`, `data-testid="select-all"`, that reflects the group:
  - checked when every topping is checked;
  - **indeterminate** (the checkbox's `indeterminate` property is `true`, and it is not checked) when some but not all are checked;
  - unchecked and not indeterminate when none is checked.
- clicking `Select all` checks every topping, unless they are all checked already: then it unchecks them all.
- `data-testid="selected"` shows `None selected`, or `<n> selected: <names>` with the checked names in the order above, separated by `, ` (for example `2 selected: Cheese, Olives`).
