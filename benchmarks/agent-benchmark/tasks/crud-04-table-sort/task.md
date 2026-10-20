# A table sorted by column

Category: CRUD

On the home page (`/`), show this data (kept in the page, no API) in a table
`data-testid="people"`, in this order at first:

| name | age | city |
|---|---|---|
| Dan | 52 | Berlin |
| Ada | 36 | London |
| Eve | 28 | Amsterdam |
| Bob | 7 | Paris |
| Cleo | 101 | Cairo |

- the table has a `<thead>` with one `<th>` per column (name, age, city) and a `<tbody>` with one
  `<tr>` per person whose `<td>`s are, in order, the name, the age and the city
- each `<th>` holds a button, `data-testid="sort-name"`, `sort-age` and `sort-city`
- clicking a column's button sorts the rows by that column, ascending; clicking the same button
  again reverses the order (descending), and again (ascending), and so on. Clicking another
  column's button sorts by that column, ascending. Ages sort as numbers, names and cities
  alphabetically.
- the `<th>` of the sorted column has `aria-sort="ascending"` or `aria-sort="descending"`; the
  other `<th>`s have no `aria-sort` attribute (or `aria-sort="none"`). Before any click, no column
  is sorted.
