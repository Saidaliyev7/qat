import { state } from 'qat'
import Countdown from "../components/Countdown.tsx"
import OrderList from "../components/OrderList.tsx"

export default function Orders() {
  const orders = state([])
  return (
    <main>
      <Countdown from={30}>{(left) => <p class="countdown">Offer ends in {left}s</p>}</Countdown>
      <OrderList orders={orders()} empty="No orders yet" renderOrder={(o) => <span class="order">#{o.id}: ${o.total}</span>} />
      <button onClick={() => orders.set([...orders(), { id: orders().length + 1, total: 10 }])}>Add order</button>
    </main>
  )
}
