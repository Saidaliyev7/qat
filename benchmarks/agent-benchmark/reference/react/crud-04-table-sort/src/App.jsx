import { useMemo, useState } from 'react'

const PEOPLE = [
  { name: 'Dan', age: 52, city: 'Berlin' },
  { name: 'Ada', age: 36, city: 'London' },
  { name: 'Eve', age: 28, city: 'Amsterdam' },
  { name: 'Bob', age: 7, city: 'Paris' },
  { name: 'Cleo', age: 101, city: 'Cairo' },
]
const COLUMNS = ['name', 'age', 'city']

export default function App() {
  const [sort, setSort] = useState(null) // { col, dir: 1 | -1 }
  const rows = useMemo(() => {
    if (!sort) return PEOPLE
    const cmp = (a, b) => (typeof a === 'number' ? a - b : a.localeCompare(b))
    return [...PEOPLE].sort((a, b) => sort.dir * cmp(a[sort.col], b[sort.col]))
  }, [sort])
  const click = (col) => setSort((s) => (s?.col === col ? { col, dir: -s.dir } : { col, dir: 1 }))
  return (
    <table data-testid="people">
      <thead>
        <tr>
          {COLUMNS.map((col) => (
            <th key={col} aria-sort={sort?.col === col ? (sort.dir === 1 ? 'ascending' : 'descending') : undefined}>
              <button data-testid={`sort-${col}`} onClick={() => click(col)}>{col}</button>
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((p) => (
          <tr key={p.name}>
            <td>{p.name}</td>
            <td>{p.age}</td>
            <td>{p.city}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}
