# Shipping options: a radio group

Category: forms

On the home page (`/`), build an order summary with a choice of shipping:

- a `<fieldset>` whose `<legend>` is `Shipping`, holding three radio buttons of one group (arrow keys move between them), labelled exactly `Standard`, `Express` and `Pickup`, with `data-testid` `ship-standard`, `ship-express` and `ship-pickup`. `Standard` is checked at first.
- the cost of each: Standard `$5.00`, Express `$15.00`, Pickup free.
- `data-testid="subtotal"` shows `$40.00` (fixed); `data-testid="shipping"` shows the chosen option's cost (`$5.00`, `$15.00`, or `Free` for Pickup); `data-testid="total"` shows subtotal + shipping (`$45.00` at first). Amounts have a `$` and two decimals.
- only while `Pickup` is chosen, a `<select>` labelled `Pickup store`, `data-testid="store"`, is shown, with the options `Choose a store` (value `""`), `Downtown` and `Airport`. It is not in the page otherwise.
- a button `data-testid="place-order"`. Clicking it shows, in `data-testid="result"`:
  - `Standard shipping, total $45.00` or `Express shipping, total $55.00`;
  - with Pickup: `Pickup at <store>, total $40.00` — but if no store is chosen, nothing is shown in `result`; instead `data-testid="store-error"` shows `Choose a pickup store` (it goes away once a store is chosen).
