import React from 'react'

// a render prop, and an early return for the empty case
export default function OrderList({ orders, renderOrder, empty }) {
  if (!orders.length) return <p className="empty">{empty}</p>
  const total = orders.reduce((n, o) => n + o.total, 0)
  return (
    <section>
      <ul>
        {orders.map((order) => (
          <li key={order.id}>{renderOrder(order)}</li>
        ))}
      </ul>
      <p className="total">Total {total}</p>
    </section>
  )
}
