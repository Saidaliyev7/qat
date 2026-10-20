import { useMemo, useState } from 'react'
import './App.css'

const PEOPLE = [
  { name: 'Mara', age: 34, city: 'Lisbon', joined: '2021-03-14' },
  { name: 'Theo', age: 9, city: 'Berlin', joined: '2023-11-02' },
  { name: 'Ines', age: 41, city: 'Lisbon', joined: '2019-07-30' },
  { name: 'Bruno', age: 27, city: 'Porto', joined: '2022-01-09' },
  { name: 'Alice', age: 102, city: 'Berlin', joined: '2020-05-21' },
  { name: 'Zoe', age: 27, city: 'Amsterdam', joined: '2018-12-01' },
]
const COLUMNS = [
  { key: 'name', label: 'Name' },
  { key: 'age', label: 'Age' },
  { key: 'city', label: 'City' },
  { key: 'joined', label: 'Joined' },
]

function PeopleTable() {
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState({ key: null, dir: 'ascending' }) // key null: the original order

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase()
    const found = PEOPLE.filter((p) => p.name.toLowerCase().includes(q) || p.city.toLowerCase().includes(q))
    if (!sort.key) return found
    // numbers compare as numbers, everything else as text; ties keep the original order (stable sort)
    return [...found].sort((a, b) => {
      const x = a[sort.key]
      const y = b[sort.key]
      const order = typeof x === 'number' ? x - y : String(x).localeCompare(String(y))
      return sort.dir === 'ascending' ? order : -order
    })
  }, [query, sort])

  // the first click on a column sorts it ascending, the next one descending, and so on
  const sortBy = (key) => setSort((s) => ({ key, dir: s.key === key && s.dir === 'ascending' ? 'descending' : 'ascending' }))

  return (
    <section className="people">
      <label>
        Filter <input type="search" data-testid="filter" placeholder="Name or city" value={query} onChange={(e) => setQuery(e.target.value)} />
      </label>
      <table data-testid="table">
        <thead>
          <tr>
            {COLUMNS.map((c) => (
              <th key={c.key} aria-sort={sort.key === c.key ? sort.dir : 'none'}>
                <button data-testid={`sort-${c.key}`} onClick={() => sortBy(c.key)}>{c.label}</button>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((p) => (
            <tr key={p.name}>
              <td>{p.name}</td>
              <td className="num">{p.age}</td>
              <td>{p.city}</td>
              <td>{p.joined}</td>
            </tr>
          ))}
          {rows.length === 0 && (
            <tr className="empty">
              <td colSpan={4}>No matches</td>
            </tr>
          )}
        </tbody>
      </table>
      <p data-testid="row-count">{rows.length === 1 ? '1 person' : `${rows.length} people`}</p>
    </section>
  )
}

export default function App() {
  return <PeopleTable />
}
