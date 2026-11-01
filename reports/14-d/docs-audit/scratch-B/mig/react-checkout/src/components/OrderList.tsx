import { For } from 'qat'

// a render prop, and an early return for the empty case
export default function OrderList({ orders, renderOrder, empty }) {
  return () => {
    if (!orders.length) return <p class="empty">{empty}</p>
    const total = orders.reduce((n, o) => n + o.total, 0)
    return (
      <section>
        <ul>
          <For each={orders} key={(order) => order.id}>{(order) => <li>{renderOrder(order())}</li>}</For>
        </ul>
        <p class="total">Total {total}</p>
      </section>
    )
  }
}
