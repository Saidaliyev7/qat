# Migrate a sortable, filterable table

Category: migration

The widget below is written in plain DOM JavaScript (its HTML, CSS and script). Rebuild it in this
app's framework, as an idiomatic component, and make it the home page (`/`). It must behave exactly
as the vanilla version does and keep its element contract: the same `data-testid`s, ARIA attributes,
classes and texts. The vanilla code is not in the app; it is only here.

```html
<section class="people">
  <label>Filter <input type="search" data-testid="filter" placeholder="Name or city" /></label>
  <table data-testid="table">
    <thead>
      <tr>
        <th aria-sort="none"><button data-testid="sort-name" data-key="name">Name</button></th>
        <th aria-sort="none"><button data-testid="sort-age" data-key="age">Age</button></th>
        <th aria-sort="none"><button data-testid="sort-city" data-key="city">City</button></th>
        <th aria-sort="none"><button data-testid="sort-joined" data-key="joined">Joined</button></th>
      </tr>
    </thead>
    <tbody></tbody>
  </table>
  <p data-testid="row-count"></p>
</section>
```

```css
.people { max-width: 40rem; margin: 2rem auto; }
table { width: 100%; border-collapse: collapse; margin-top: 1rem; }
th, td { text-align: left; padding: 0.25rem 0.5rem; border-bottom: 1px solid #eee; }
th button { font: inherit; font-weight: bold; border: 0; background: none; cursor: pointer; padding: 0; }
th[aria-sort="ascending"] button::after { content: ' ▲'; }
th[aria-sort="descending"] button::after { content: ' ▼'; }
td.num { text-align: right; }
.empty td { color: #666; font-style: italic; }
```

```js
const PEOPLE = [
  { name: 'Mara', age: 34, city: 'Lisbon', joined: '2021-03-14' },
  { name: 'Theo', age: 9, city: 'Berlin', joined: '2023-11-02' },
  { name: 'Ines', age: 41, city: 'Lisbon', joined: '2019-07-30' },
  { name: 'Bruno', age: 27, city: 'Porto', joined: '2022-01-09' },
  { name: 'Alice', age: 102, city: 'Berlin', joined: '2020-05-21' },
  { name: 'Zoe', age: 27, city: 'Amsterdam', joined: '2018-12-01' },
]

const table = document.querySelector('[data-testid="table"]')
const tbody = table.querySelector('tbody')
const filter = document.querySelector('[data-testid="filter"]')
const rowCount = document.querySelector('[data-testid="row-count"]')
let sortKey = null // null: the original order
let sortDir = 'ascending'

// numbers compare as numbers, everything else as text; ties keep the original order (stable sort)
function compare(a, b) {
  const x = a[sortKey]
  const y = b[sortKey]
  const order = typeof x === 'number' ? x - y : String(x).localeCompare(String(y))
  return sortDir === 'ascending' ? order : -order
}

// the first click on a column sorts it ascending, the next one descending, and so on
table.querySelectorAll('th button').forEach((button) => {
  button.addEventListener('click', () => {
    const key = button.dataset.key
    sortDir = sortKey === key && sortDir === 'ascending' ? 'descending' : 'ascending'
    sortKey = key
    render()
  })
})
filter.addEventListener('input', render)

function render() {
  const q = filter.value.trim().toLowerCase()
  let rows = PEOPLE.filter((p) => p.name.toLowerCase().includes(q) || p.city.toLowerCase().includes(q))
  if (sortKey) rows = [...rows].sort(compare)
  table.querySelectorAll('th').forEach((th) => {
    th.setAttribute('aria-sort', th.querySelector('button').dataset.key === sortKey ? sortDir : 'none')
  })
  tbody.innerHTML = ''
  for (const p of rows) {
    const tr = document.createElement('tr')
    for (const key of ['name', 'age', 'city', 'joined']) {
      const td = document.createElement('td')
      td.textContent = p[key]
      if (key === 'age') td.className = 'num'
      tr.appendChild(td)
    }
    tbody.appendChild(tr)
  }
  if (!rows.length) tbody.innerHTML = '<tr class="empty"><td colspan="4">No matches</td></tr>'
  rowCount.textContent = rows.length === 1 ? '1 person' : `${rows.length} people`
}
render()
```

In short: the rows of `PEOPLE`, in their original order at first. A header button `sort-<key>`
sorts by that column, ascending on the first click and descending on the next (its `<th>` has
`aria-sort="ascending"` / `"descending"`, the others `"none"`); ages sort as numbers, ties keep the
original order. `filter` keeps the rows whose name or city contains its text (any case), sorted as
chosen; with none, one row "No matches" (class `empty`). `row-count` reads "6 people" / "1 person".
