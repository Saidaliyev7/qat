import { useState } from 'react'
import './App.css'

const CUSTOMERS = ['Ada', 'Grace', 'Alan', 'Linus', 'Barbara', 'Ken']
const ORDERS = Array.from({ length: 47 }, (_, i) => ({
  id: 1001 + i,
  customer: CUSTOMERS[i % CUSTOMERS.length],
  total: ((i * 37) % 200) + 10,
}))

function Orders() {
  const [page, setPage] = useState(1)
  const [perPage, setPerPage] = useState(10)
  const pageCount = Math.ceil(ORDERS.length / perPage)
  const go = (n) => setPage(Math.min(Math.max(1, n), pageCount))
  const start = (page - 1) * perPage
  const rows = ORDERS.slice(start, start + perPage)

  return (
    <section className="orders">
      <table data-testid="orders">
        <thead>
          <tr><th>Order</th><th>Customer</th><th>Total</th></tr>
        </thead>
        <tbody>
          {rows.map((o) => (
            <tr key={o.id} data-testid={`order-${o.id}`}>
              <td>#{o.id}</td>
              <td>{o.customer}</td>
              <td className="total">${o.total.toFixed(2)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <nav className="pager" aria-label="Pages">
        <button data-testid="prev" disabled={page === 1} onClick={() => go(page - 1)}>Previous</button>
        <span className="pages">
          {Array.from({ length: pageCount }, (_, i) => i + 1).map((n) => (
            <button key={n} className="page" data-testid={`page-${n}`} aria-label={`Page ${n}`} aria-current={n === page ? 'page' : undefined} onClick={() => go(n)}>
              {n}
            </button>
          ))}
        </span>
        <button data-testid="next" disabled={page === pageCount} onClick={() => go(page + 1)}>Next</button>
      </nav>
      <p data-testid="page-info">Showing {start + 1}–{start + rows.length} of {ORDERS.length}</p>
      <label>
        Rows per page{' '}
        {/* a new page size starts again from page 1 */}
        <select data-testid="page-size" value={perPage} onChange={(e) => (setPerPage(Number(e.target.value)), setPage(1))}>
          <option>5</option>
          <option>10</option>
          <option>20</option>
        </select>
      </label>
    </section>
  )
}

export default function App() {
  return <Orders />
}
