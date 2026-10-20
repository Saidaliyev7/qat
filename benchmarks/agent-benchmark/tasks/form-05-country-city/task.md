# Country, then city

Category: forms

On the home page (`/`), build two dependent selects:

- a `<select>` labelled `Country`, `data-testid="country"`. Its first option has the value `""` and the text `Choose a country`; then one option per country from `GET /api/form/countries` (an array of `{ code, name }`): the option's value is the `code`, its text the `name`.
- a `<select>` labelled `City`, `data-testid="city"`. Its first option has the value `""` and the text `Choose a city`; then one option per city of the chosen country, from `GET /api/form/cities?country=<code>` (an array of city names; the option's value and text are the name). It is **disabled** while no country is chosen.
- choosing another country resets the city to `""` and lists that country's cities instead.
- the answers can arrive out of order (some countries answer slowly): the city list must only ever end up with the cities of the country that is currently chosen.
- `data-testid="choice"` shows `<city>, <country name>` (for example `Lyon, France`) when both are chosen, and `Nothing chosen` otherwise.
