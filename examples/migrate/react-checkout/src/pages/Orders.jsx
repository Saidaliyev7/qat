import React, { useState } from 'react'
import Countdown from '../components/Countdown'
import OrderList from '../components/OrderList'

export default function Orders() {
  const [orders, setOrders] = useState([])
  return (
    <main>
      <Countdown from={30}>{(left) => <p className="countdown">Offer ends in {left}s</p>}</Countdown>
      <OrderList orders={orders} empty="No orders yet" renderOrder={(o) => <span className="order">#{o.id}: ${o.total}</span>} />
      <button onClick={() => setOrders([...orders, { id: orders.length + 1, total: 10 }])}>Add order</button>
    </main>
  )
}
